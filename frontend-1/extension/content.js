console.log("BlockMe content.js loaded on:", window.location.hostname);

const SOCIAL_HOSTS = ["instagram.com"];
const STORAGE_KEY = "blockme_blocked_users";
const REPORTS_STORAGE_KEY = "blockme_reports";
const REPORTED_USERS_KEY = "blockme_reported_users";
const PENDING_BLOCK_KEY = "blockme_pending_block";
const SESSION_KEY = "blockme_session";
const HANDLED_MESSAGES_KEY = "blockme_handled_messages";
const BLOCKED_IDS_KEY = "blockme_blocked_ids"; // the list as it was on the server last time
const BLOCKLIST_SYNC_MS = 60000;
const PLATFORM = "instagram";

// מצב בדיקה: כל הודעה מהצד השני מוסתרת עם כפתור "דווח", גם בלי המודל.
// לבדיקת החיבור לשרת בלבד. להחזיר ל-false לפני ההגשה
const TEST_MODE = false;

// מודל מזויף לבדיקה: הודעה שיש בה sev1 / sev2 / sev3 (או "בדיקה 1/2/3") מתנהגת כאילו המודל נתן את החומרה הזו.
// לבדיקה בלבד. להחזיר ל-false לפני ההגשה
const FAKE_MODEL = false;

// השמות בעברית של סוגי הפגיעה שהמודל מחזיר (זהים ל-GET /api/complaint-types)
const LABELS_HE = {
  harassment: "הטרדה",
  hate: "שנאה",
  threat: "איום",
  sexual_harassment: "הטרדה מינית",
  grooming: "טיפוח קטינים",
  blackmail: "סחיטה",
  self_harm_encouragement: "עידוד לפגיעה עצמית",
  doxxing: "חשיפת פרטים אישיים",
  manipulation: "מניפולציה ושליטה",
  impersonation: "התחזות",
  other: "אחר"
};

const MAX_DETECT_BATCH = 50;    // החוזה: עד 50 הודעות בבקשה
const MAX_DETECT_TEXT = 2000;   // החוזה: עד 2000 תווים להודעה
const MAX_CACHE = 2000;
const RETRY_AFTER_MS = 30000;   // אם השרת לא זמין, מנסים שוב אחרי 30 שניות

// תוצאות המודל לכל טקסט שכבר נבדק: text -> { score, is_offensive, label, severity, confidence }
// נשמר רק בזיכרון של הטאב, ונמחק כשסוגרים אותו
const detectionResults = new Map();
const pendingTexts = new Set();
let detectionPausedUntil = 0;
let notLoggedIn = false;

let blockedUsers = [];
let reportedUsers = new Set(); // משתמשים שדיווחנו עליהם: ההודעות שלהם נעלמות לגמרי
let lastAlertSignature = "";
let dismissedSignature = "";
let lastPageKey = "";
let checkTimer = null;
let overlayDismissedFor = ""; // שיחה שבחרו "הצג בכל זאת" עליה

const reportedKeys = new Set();
const activeBannerMatches = new Set();

function getReportKey(reportData = {}) {
  return `${(reportData.username || "").toLowerCase()}::${(reportData.messageSnippet || "").trim()}`;
}

function isSocialPlatform() {
  const host = window.location.hostname.toLowerCase();
  return SOCIAL_HOSTS.some((domain) => host.includes(domain));
}

// בודק שאנחנו אך ורק באזור ההודעות (Direct) באינסטגרם ולא בפיד הציבורי
function isMessagesPage() {
  const host = window.location.hostname.toLowerCase();
  const path = window.location.pathname.toLowerCase();
  if (host.includes("instagram.com")) {
    return path.includes("/direct/");
  }
  return false;
}

// ---------- תקשורת עם השרת (דרך background.js) ----------

function callApi(path, method = "GET", body = null) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage({ type: "BLOCKME_API", path, method, body }, (response) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, status: 0, error: chrome.runtime.lastError.message });
          return;
        }
        resolve(response || { ok: false, status: 0, error: "no response" });
      });
    } catch (err) {
      resolve({ ok: false, status: 0, error: err.message });
    }
  });
}

// שולח למודל רק הודעות שעוד לא נבדקו (POST /api/detect)
async function requestDetection(messages) {
  if (notLoggedIn || Date.now() < detectionPausedUntil) return;

  const texts = [];
  for (const { text } of messages) {
    const clipped = text.slice(0, MAX_DETECT_TEXT);
    if (detectionResults.has(clipped) || pendingTexts.has(clipped) || texts.includes(clipped)) continue;
    texts.push(clipped);
    if (texts.length >= MAX_DETECT_BATCH) break;
  }
  if (!texts.length) return;

  texts.forEach((t) => pendingTexts.add(t));
  const response = await callApi("/api/detect", "POST", {
    platform: PLATFORM,
    messages: texts.map((text, i) => ({ id: `m${i}`, text }))
  });
  texts.forEach((t) => pendingTexts.delete(t));

  if (!response.ok) {
    if (response.status === 401) {
      notLoggedIn = true; // נחכה שהמשתמשת תתחבר ב-popup
    } else {
      console.warn("BlockMe detection failed:", response.error);
      detectionPausedUntil = Date.now() + RETRY_AFTER_MS;
    }
    return;
  }

  const results = response.data?.results || [];
  results.forEach((result) => {
    const index = Number(String(result.id).replace(/^m/, ""));
    if (texts[index] !== undefined) detectionResults.set(texts[index], result);
  });

  // לא לתת לזיכרון לגדול בלי סוף
  while (detectionResults.size > MAX_CACHE) {
    detectionResults.delete(detectionResults.keys().next().value);
  }

  // יש תוצאות חדשות, אז בודקים את הדף שוב כדי להסתיר את מה שצריך
  runCheck(false, false);
}

function getDetection(text = "") {
  if (FAKE_MODEL) {
    const match = text.match(/(?:sev|בדיקה)\s*([0-3])/i);
    if (match) {
      const severity = Number(match[1]);
      return { score: severity ? 0.9 : 0.1, is_offensive: severity > 0, label: severity ? "harassment" : "safe", severity, confidence: 0.9 };
    }
  }
  return detectionResults.get(text.slice(0, MAX_DETECT_TEXT)) || null;
}

// Severe messages that already caused a block: hash -> how many copies were in the chat.
// After she unblocks someone the old message is still there and must not block again,
// but every new severe message does, even one with the same words
let handledSevere = {};
const reviewedAt = new Map(); // user -> when she unblocked them or chose to show their chat
const REVIEW_GRACE_MS = 5000;  // severe messages found right after that are old ones
const MAX_HANDLED = 500;

// Only a hash is saved, never the message text
function hashSevere(username, text) {
  let hash = 5381;
  for (const ch of `${username}\n${text}`) hash = (hash * 33 + ch.codePointAt(0)) >>> 0;
  return hash.toString(36);
}

async function loadHandledSevere() {
  try {
    const stored = await chrome.storage.local.get(HANDLED_MESSAGES_KEY);
    handledSevere = stored[HANDLED_MESSAGES_KEY] || {};
  } catch (_err) {
    handledSevere = {};
  }
}

// Marks the message as handled. Returns true only if it is new and should block its sender
function isNewSevereMessage(element, username, text) {
  if (!element) return false;
  const key = hashSevere(username, text);
  element.setAttribute("data-blockme-severe", key);
  const copies = document.querySelectorAll(`[data-blockme-severe="${key}"]`).length;
  if (copies <= (handledSevere[key] || 0)) return false;

  handledSevere = Object.fromEntries(
    [...Object.entries(handledSevere).filter(([k]) => k !== key), [key, copies]].slice(-MAX_HANDLED)
  );
  chrome.storage.local.set({ [HANDLED_MESSAGES_KEY]: handledSevere }).catch(() => {});
  return Date.now() - (reviewedAt.get(username) || 0) > REVIEW_GRACE_MS;
}

// חומרה 3: אותן פעולות כמו לחיצה על "דווח", בלי לחיצה: חסימה, דיווח לשרת, הסתרת השיחה וחלון החסימה.
// קורה בכל הודעה חדשה, גם אחרי ביטול חסימה
async function autoReportUser(reportData) {
  const clean = String(reportData.username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return;
  overlayDismissedFor = ""; // a new block hides the chat again

  // Block and hide right away. The report can take up to a minute when the server is asleep
  showBlockPrompt(clean, "severe");
  await addToBlocklist(clean).catch(() => {});

  const ok = await saveReportEntry(
    { ...reportData, reportedAt: new Date().toISOString(), url: window.location.href },
    { alreadyBlocked: true }
  );
  if (!ok) return; // the user stays blocked, but we do not say that a report was sent

  reportedKeys.add(getReportKey(reportData));
  // She may have unblocked the user while the report was on its way
  if (!blockedUsers.some((u) => u.toLowerCase() === clean)) return;
  const promptIsOpen = Boolean(document.getElementById("blockme-block-prompt"));
  await markUserReported(clean);
  if (promptIsOpen) showBlockPrompt(clean); // now it says that the report was sent
  scheduleCheck();
}

// The shield above the block prompt. Decorative. Inline SVG, because an <img> near
// messages would confuse isProfileHeaderOrCard
function createShieldIcon() {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 80 80");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "blockme-shield");
  [
    ["M40 0a40 40 0 1 0 0 80 40 40 0 0 0 0-80Z", "blockme-shield-disc"],
    ["M40 18 58 25V39C58 51 50 58 40 62 30 58 22 51 22 39V25Z", "blockme-shield-body"],
    ["M32 40 38 46 49 34", "blockme-shield-check"]
  ].forEach(([d, className]) => {
    const path = document.createElementNS(NS, "path");
    path.setAttribute("d", d);
    path.setAttribute("class", className);
    svg.appendChild(path);
  });
  return svg;
}

// חומרה 1: ההודעה נשארת גלויה, ומתחתיה תגית אזהרה קטנה עם כפתור "דווח"
function addWarningTag(element, username, text, detection) {
  if (!element) return;
  const next = element.nextElementSibling;
  if (next && next.classList.contains("blockme-warning-tag")) return;

  const tag = document.createElement("div");
  tag.className = "blockme-ui blockme-warning-tag";

  const label = document.createElement("span");
  label.textContent = "⚠️";

  const reportBtn = document.createElement("button");
  reportBtn.className = "blockme-link-btn";
  reportBtn.type = "button";
  reportBtn.textContent = "דווח";
  reportBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (reportBtn.disabled || !username) return;
    reportBtn.disabled = true;
    reportBtn.textContent = "שולח...";
    const ok = await saveReportEntry({
      reason: "flagged_content",
      username,
      messageSnippet: text.slice(0, 250),
      complaintType: detection.label,
      detectionScore: detection.score,
      severity: detection.severity,
      modelLabel: detection.label,
      reportedAt: new Date().toISOString(),
      url: window.location.href
    });
    if (ok) {
      tag.remove();
      markUserReported(username);
      showBlockPrompt(username);
    } else {
      reportBtn.disabled = false;
      reportBtn.textContent = notLoggedIn ? "צריך להתחבר" : "נסי שוב";
    }
  });

  tag.appendChild(label);
  if (username) tag.appendChild(reportBtn);
  element.insertAdjacentElement("afterend", tag);
}

// כשהמשתמשת מתחברת או מתנתקת ב-popup, מנסים שוב
chrome.storage.onChanged.addListener((changes, area) => {
  // Keep every open Instagram tab up to date with the saved lists
  if (area === "local" && changes[REPORTED_USERS_KEY]) reportedUsers = new Set(changes[REPORTED_USERS_KEY].newValue || []);
  if (area === "local" && changes[HANDLED_MESSAGES_KEY]) handledSevere = changes[HANDLED_MESSAGES_KEY].newValue || {};
  if (area === "local" && changes[STORAGE_KEY] && !setBlockedUsers(changes[STORAGE_KEY].newValue)) scheduleCheck();

  if (area === "local" && changes[SESSION_KEY]) {
    notLoggedIn = !changes[SESSION_KEY].newValue;
    detectionPausedUntil = 0;
    if (!notLoggedIn) {
      scheduleCheck();
      syncBlocklistFromServer();
    }
  }
});

async function loadBlockedUsers() {
  try {
    if (chrome?.storage?.local) {
      const stored = await chrome.storage.local.get(STORAGE_KEY);
      if (Array.isArray(stored[STORAGE_KEY])) {
        blockedUsers = stored[STORAGE_KEY]
          .map((u) => String(u).trim().replace(/^@+/, ""))
          .filter(Boolean);
        return;
      }
    }
  } catch (err) {
    console.warn("BlockMe storage read fallback:", err.message);
  }

  blockedUsers = [];
}

// Brings the blocklist of the logged-in user from the server, so everyone on it is hidden here too,
// including people she blocked in the web app or on another computer
let syncingBlocklist = false;
async function syncBlocklistFromServer() {
  if (syncingBlocklist || !isMessagesPage()) return;
  syncingBlocklist = true;
  try {
    const keys = [STORAGE_KEY, BLOCKED_IDS_KEY];
    const before = await chrome.storage.local.get(keys);
    const response = await callApi("/api/blocklist");
    if (!response.ok || !Array.isArray(response.data)) return;

    // The list changed here while we waited, so the answer may be old. The next sync will get it
    const now = await chrome.storage.local.get(keys);
    if (JSON.stringify(before) !== JSON.stringify(now)) return;

    const clean = (u) => String(u || "").trim().replace(/^@+/, "").toLowerCase();
    const local = (now[STORAGE_KEY] || []).map(clean).filter(Boolean);
    const lastOnServer = now[BLOCKED_IDS_KEY] || {};
    const ids = {};
    response.data
      .filter((item) => item.platform === PLATFORM && clean(item.username))
      .forEach((item) => { ids[clean(item.username)] = item.profile_id; });

    const next = Array.from(new Set([
      // on the server, unless she just unblocked them here and the server does not know yet
      ...Object.keys(ids).filter((u) => local.includes(u) || !(u in lastOnServer)),
      // just blocked here and not on the server yet
      ...local.filter((u) => !(u in lastOnServer))
    ]));

    const changes = {};
    if ([...next].sort().join() !== [...local].sort().join()) changes[STORAGE_KEY] = next;
    if (JSON.stringify(ids) !== JSON.stringify(lastOnServer)) changes[BLOCKED_IDS_KEY] = ids;
    if (Object.keys(changes).length) await chrome.storage.local.set(changes); // onChanged updates the page
  } catch (err) {
    console.warn("BlockMe blocklist sync failed:", err.message);
  } finally {
    syncingBlocklist = false;
  }
}

function startBlocklistSync() {
  syncBlocklistFromServer();
  setInterval(() => {
    if (document.visibilityState === "visible") syncBlocklistFromServer();
  }, BLOCKLIST_SYNC_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") syncBlocklistFromServer();
  });
}

async function loadReportedUsers() {
  try {
    const stored = await chrome.storage.local.get(REPORTED_USERS_KEY);
    reportedUsers = new Set(Array.isArray(stored[REPORTED_USERS_KEY]) ? stored[REPORTED_USERS_KEY] : []);
  } catch (_err) {
    reportedUsers = new Set();
  }
}

// Messages hidden because their sender is blocked or reported: element -> { user, display }
const hiddenByBlock = new WeakMap();

function rememberHiddenByBlock(element, user) {
  if (!element || hiddenByBlock.has(element)) return;
  hiddenByBlock.set(element, { user, display: element.style.display });
}

// Brings back messages that were hidden because of a block, then checks them again right away,
// so messages the model marked as harmful go back behind their own box before they are seen
function restoreBlockedMessages(shouldRestore) {
  let restored = 0;
  document.querySelectorAll("[data-blockme-hidden]").forEach((element) => {
    const info = hiddenByBlock.get(element);
    if (!info || !shouldRestore(info.user)) return;
    hiddenByBlock.delete(element);

    const next = element.nextElementSibling;
    if (next && (next.classList.contains("blockme-blocked-placeholder") || next.classList.contains("blockme-hide-again-btn"))) {
      next.remove();
    }
    // She already chose "show anyway" for this message, so it is visible
    if (element.getAttribute("data-blockme-revealed") === "true") return;

    element.style.removeProperty("display");
    if (info.display && info.display !== "none") element.style.display = info.display;
    element.removeAttribute("data-blockme-hidden");
    element.removeAttribute("data-blockme-revealed");
    restored += 1;
  });
  if (!restored) return false;

  removeConversationOverlay(); // text under the cover cannot be read; runCheck adds it back if needed
  runCheck(false, false);
  return true;
}

// Saves the new block list, and shows the messages of anyone who is no longer on it
function setBlockedUsers(users) {
  const before = blockedUsers.map((u) => u.toLowerCase());
  blockedUsers = (Array.isArray(users) ? users : [])
    .map((u) => String(u).trim().replace(/^@+/, ""))
    .filter(Boolean);
  const stillBlocked = new Set(blockedUsers.map((u) => u.toLowerCase()));
  before.filter((u) => !stillBlocked.has(u)).forEach((u) => reviewedAt.set(u, Date.now()));
  return restoreBlockedMessages((user) => !stillBlocked.has(user));
}

// מסתיר הודעה לגמרי: בלי קופסה ובלי "הצג בכל זאת"
function hideCompletely(element) {
  if (!element) return;
  element.style.setProperty("display", "none", "important");
  element.setAttribute("data-blockme-hidden", "true");
  const next = element.nextElementSibling;
  if (next && (next.classList.contains("blockme-blocked-placeholder") || next.classList.contains("blockme-hide-again-btn"))) {
    next.remove();
  }
}

// אחרי דיווח: שומרים את המשתמש ומעלימים את כל הקופסאות שלו מהשיחה
async function markUserReported(username) {
  const clean = String(username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return;
  reportedUsers.add(clean);
  overlayDismissedFor = ""; // a new report hides the chat again
  await chrome.storage.local.set({ [REPORTED_USERS_KEY]: Array.from(reportedUsers) });
  document.querySelectorAll(".blockme-blocked-placeholder").forEach((p) => {
    if (p.getAttribute("data-blockme-user") !== clean) return;
    rememberHiddenByBlock(p.previousElementSibling, clean);
    p.remove();
  });
}

// פותח את הפרופיל בטאב חדש. שם התוסף פותח לבד את חלון החסימה של אינסטגרם
function openInstagramBlock(username) {
  chrome.storage.local.set({ [PENDING_BLOCK_KEY]: { username, at: Date.now() } }).then(() => {
    window.open(`https://www.instagram.com/${encodeURIComponent(username)}/`, "_blank", "noopener");
  });
}

// חלון קטן בפינת המסך אחרי דיווח: "לחסום גם באינסטגרם?"
function showBlockPrompt(username, reason = "report") {
  const clean = String(username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return;
  document.getElementById("blockme-block-prompt")?.remove();

  const overlay = document.createElement("div");
  overlay.className = "blockme-ui blockme-prompt";
  overlay.id = "blockme-block-prompt";

  const card = document.createElement("div");
  card.className = "blockme-prompt-card";

  const badge = document.createElement("div");
  badge.className = "blockme-wordmark";
  badge.textContent = "Block4Me";

  const title = document.createElement("div");
  title.className = "blockme-prompt-title";
  title.textContent = reason === "severe" ? "זוהתה הודעה מסוכנת" : "הדיווח נשלח ✓";

  const text = document.createElement("div");
  text.className = "blockme-prompt-text";
  // שם המשתמש בתוך <bdi> כדי שהקו התחתון וה-@ לא יקפצו למקום אחר בעברית
  const nameEl = document.createElement("bdi");
  nameEl.textContent = `@${clean}`;
  text.appendChild(nameEl);
  text.appendChild(document.createTextNode(
    reason === "severe" ? " נחסם ב-Block4Me וההודעות שלו הוסתרו." : " דווח וההודעות שלו הוסתרו."
  ));

  const question = document.createElement("div");
  question.className = "blockme-prompt-question";
  question.textContent = "לחסום גם באינסטגרם?";

  const yesBtn = document.createElement("button");
  yesBtn.className = "blockme-btn blockme-btn-primary";
  yesBtn.type = "button";
  yesBtn.textContent = "כן, לחסימה באינסטגרם";

  const noBtn = document.createElement("button");
  noBtn.className = "blockme-btn blockme-btn-outline";
  noBtn.type = "button";
  noBtn.textContent = "לא עכשיו";

  const close = () => overlay.remove();
  yesBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    close();
    openInstagramBlock(clean);
  });
  noBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    close();
  });

  card.appendChild(badge);
  card.appendChild(createShieldIcon());
  card.appendChild(title);
  card.appendChild(text);
  card.appendChild(question);
  card.appendChild(yesBtn);
  card.appendChild(noBtn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  scheduleCheck(); // מסתירים מיד את כל ההודעות בשיחה, בלי לחכות לתשובה
}

async function saveReportEntry(reportPayload, options = {}) {
  try {
    if (chrome?.storage?.local) {
      const stored = await chrome.storage.local.get(REPORTS_STORAGE_KEY);
      const existing = Array.isArray(stored[REPORTS_STORAGE_KEY]) ? stored[REPORTS_STORAGE_KEY] : [];
      const updated = [reportPayload, ...existing].slice(0, 100);
      await chrome.storage.local.set({ [REPORTS_STORAGE_KEY]: updated });
    }
  } catch (err) {
    console.warn("BlockMe failed to save report locally:", err.message);
  }

  return sendReportToServer(reportPayload, options);
}

// שליחת הדיווח לשרת בפורמט של POST /api/reports/auto (החוזה, סעיף 4.3)
async function sendReportToServer(reportPayload, { alreadyBlocked = false } = {}) {
  if (!reportPayload.username) {
    console.warn("BlockMe cannot report without a username.");
    return false;
  }

  const body = {
    username: reportPayload.username,
    platform: PLATFORM,
    complaint_type: reportPayload.complaintType || "other",
    conversation_snippet: (reportPayload.messageSnippet || "").slice(0, 2000),
    detection_score: reportPayload.detectionScore ?? 0,
    severity: reportPayload.severity ?? null,
    model_label: reportPayload.modelLabel ?? null,
    is_anonymous: false
  };

  const response = await callApi("/api/reports/auto", "POST", body);
  // 409 = כבר דיווחת על הפרופיל הזה מאותה סיבה. מבחינת המשתמשת הדיווח קיים
  if (response.ok || response.status === 409) {
    console.log("BlockMe report sent to server successfully.");
    // ההוספה לרשימת החסומים רצה ברקע, כדי שהחלון יופיע מיד
    if (!alreadyBlocked) addToBlocklist(reportPayload.username).catch(() => {});
    return true;
  }

  console.warn("BlockMe failed to send report to server:", response.error);
  return false;
}

// אחרי דיווח, המשתמש נכנס גם לרשימת החסומים: בשרת וגם בכרום
async function addToBlocklist(username) {
  const clean = String(username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return;

  if (!blockedUsers.some((u) => u.toLowerCase() === clean)) {
    blockedUsers = [...blockedUsers, clean];
    await chrome.storage.local.set({ [STORAGE_KEY]: blockedUsers });
  }

  // 201 = נוסף, 409 = כבר חסום. שניהם בסדר
  await callApi("/api/blocklist", "POST", { username: clean, platform: PLATFORM });
}

function cleanUsername(rawName = "") {
  const cleaned = rawName.trim().replace(/^@+/, "");
  if (!cleaned || cleaned.length > 40) return "";
  if (cleaned.includes(" ") && cleaned.split(" ").length > 3) return "";
  return cleaned;
}

function extractUsernameFromHref(href = "") {
  const lowerHref = href.toLowerCase();

  if (
    lowerHref.startsWith("/p/") ||
    lowerHref.startsWith("/reel/") ||
    lowerHref.startsWith("/reels/") ||
    lowerHref.startsWith("/explore/") ||
    lowerHref.startsWith("/direct/") ||
    lowerHref.startsWith("/accounts/") ||
    lowerHref.startsWith("/tag/") ||
    lowerHref.startsWith("/music/")
  ) {
    return "";
  }

  const normalizedHref = lowerHref.replace(/^\/@/, "/");
  const parts = normalizedHref.split("/").filter(Boolean);

  if (parts.length === 1 && !parts[0].startsWith("video") && !parts[0].startsWith("photo")) {
    return cleanUsername(parts[0]);
  }

  return "";
}

// The usernames this chat may be with, most reliable first
function findConversationPeerCandidates() {
  if (!isMessagesPage()) return [];

  const topLinks = Array.from(
    document.querySelectorAll('header a[href^="/"], [role="main"] a[href^="/"]')
  ).filter((link) => link.getBoundingClientRect().top <= 220);

  const found = topLinks.map((link) => extractUsernameFromHref(link.getAttribute("href") || ""));

  // "name · Instagram" at the top of the chat. textContent also works while the chat is covered
  document.querySelectorAll('[role="main"] span, [role="main"] div').forEach((el) => {
    if (el.childElementCount) return;
    const match = (el.textContent || "").trim().match(/^([a-zA-Z0-9._]{2,30})\s*·\s*instagram$/i);
    if (match) found.push(cleanUsername(match[1]));
  });

  return Array.from(new Set(found.filter(Boolean).map((u) => u.toLowerCase())));
}

function findConversationPeerUsername() {
  if (!isMessagesPage()) return "";

  const [best] = findConversationPeerCandidates();
  if (best) return best;

  const mainText = document.querySelector('[role="main"]')?.innerText || "";
  const lines = mainText.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 10)) {
    const simpleHandle = line.match(/^@?([a-zA-Z0-9._]{2,30})$/);
    if (simpleHandle && simpleHandle[1]) return cleanUsername(simpleHandle[1]);
  }

  return "";
}

function findUsernameNearElement(container) {
  if (!container) return "";

  const links = container.querySelectorAll('a[href^="/"]');
  for (const link of links) {
    const fromText = cleanUsername(link.innerText || "");
    if (fromText) return fromText;

    const fromHref = extractUsernameFromHref(link.getAttribute("href") || "");
    if (fromHref) return fromHref;
  }

  let parent = container.parentElement;
  let depth = 0;

  while (parent && depth < 5) {
    const parentLinks = parent.querySelectorAll('a[href^="/"]');
    for (const parentLink of parentLinks) {
      const fromHref = extractUsernameFromHref(parentLink.getAttribute("href") || "");
      if (fromHref) return fromHref;

      const fromText = cleanUsername(parentLink.innerText || "");
      if (fromText) return fromText;
    }
    parent = parent.parentElement;
    depth += 1;
  }

  return findConversationPeerUsername();
}

function extractProfileUrlNearElement(container) {
  const baseOrigin = "https://www.instagram.com";
  const candidateLinks = [];

  if (container) {
    candidateLinks.push(...container.querySelectorAll('a[href^="/"], a[href^="http"]'));

    let parent = container.parentElement;
    let depth = 0;
    while (parent && depth < 5) {
      candidateLinks.push(...parent.querySelectorAll('a[href^="/"], a[href^="http"]'));
      parent = parent.parentElement;
      depth += 1;
    }
  }

  for (const link of candidateLinks) {
    const rawHref = (link.getAttribute("href") || "").trim();
    if (!rawHref) continue;

    try {
      const url = new URL(rawHref, baseOrigin);
      const pathname = url.pathname.toLowerCase();

      if (
        pathname.startsWith("/p/") ||
        pathname.startsWith("/reel/") ||
        pathname.startsWith("/reels/") ||
        pathname.startsWith("/explore/") ||
        pathname.startsWith("/direct/") ||
        pathname.startsWith("/accounts/") ||
        pathname.startsWith("/tag/") ||
        pathname.startsWith("/music/")
      ) {
        continue;
      }

      const cleanPath = pathname.replace(/^\/@/, "/").split("/").filter(Boolean);
      if (cleanPath.length === 1) {
        return `${baseOrigin}/${cleanPath[0]}/`;
      }
    } catch (_err) {
      // מתעלמים מקישורים לא תקינים
    }
  }

  const peerUsername = findConversationPeerUsername();
  return peerUsername ? `${baseOrigin}/${peerUsername}/` : "";
}

// The chat list and the details panel also scroll, but they are narrow side columns
function isSideColumn(area) {
  const { width } = area.getBoundingClientRect();
  return width <= 420 && width < window.innerWidth / 2;
}

// Her own messages sit at the end side of the chat: left in Hebrew, right in English.
// Measured against the chat area and not the window, so it works at any window size
function isOutgoingMessage(el, area) {
  const rect = el.getBoundingClientRect();
  const areaRect = area.getBoundingClientRect();
  const leftGap = rect.left - areaRect.left;
  const rightGap = areaRect.right - rect.right;
  const isRtl = getComputedStyle(area).direction === "rtl";
  const startGap = isRtl ? rightGap : leftGap;
  const endGap = isRtl ? leftGap : rightGap;
  // Incoming messages have a profile picture before them, so allow for its width.
  // When it is not clear, treat the message as incoming and check it
  return startGap - endGap > 40;
}

// Matches only when the WHOLE text is a date or time, never a sentence that contains one
const TIME_RE = "\\d{1,2}:\\d{2}(?:\\s?(?:am|pm))?";
const AT_TIME_RE = `(?:\\s*(?:,|at|בשעה|ב-?)?\\s*${TIME_RE})?`;
const MONTH_RE =
  "(?:ינואר|פברואר|מרץ|אפריל|מאי|יוני|יולי|אוגוסט|ספטמבר|אוקטובר|נובמבר|דצמבר|" +
  "(?:ינו|פבר|אפר|אוג|ספט|אוק|נוב|דצמ)['׳]|" +
  "jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|" +
  "sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DATE_ONLY_PATTERNS = [
  TIME_RE,
  `\\d{1,2}[./-]\\d{1,2}(?:[./-]\\d{2,4})?${AT_TIME_RE}`,
  `(?:היום|אתמול|שלשום|השבוע|שבוע שעבר|החודש|חודש שעבר|today|yesterday)${AT_TIME_RE}`,
  `(?:יום\\s+)?(?:ראשון|שני|שלישי|רביעי|חמישי|שישי|שבת|[א-ו]['׳])${AT_TIME_RE}`,
  `(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?${AT_TIME_RE}`,
  `(?:\\d{1,2}\\s+ב?${MONTH_RE}|${MONTH_RE}\\s+\\d{1,2})(?:,?\\s+\\d{4})?${AT_TIME_RE}`,
  "(?:פעיל(?:\\/ה|ה)?\\s+)?לפני\\s+(?:\\d+\\s*)?(?:שנייה|שניות|דקה|דקות|דק['׳]|שעה|שעתיים|שעות|שע['׳]|יום|יומיים|ימים|שבוע|שבועיים|שבועות|חודש|חודשיים|חודשים)",
  "(?:active\\s+)?\\d+\\s*(?:m|h|d|w|min|mins|minutes?|hours?|days?|weeks?)(?:\\s*ago)?",
  "active (?:now|today|yesterday)",
  "הודעה\\.\\.\\."
].map((pattern) => new RegExp(`^${pattern}$`, "i"));

function isDateOrTimeText(text = "") {
  const trimmed = text.trim();
  if (!trimmed) return true;
  return DATE_ONLY_PATTERNS.some((pattern) => pattern.test(trimmed));
}

function isProfileHeaderOrCard(el, text = "") {
  const trimmed = text.trim();
  if (!trimmed) return false;

  if (el?.closest("header, h1, h2, h3, h4")) return true;
  if (/·\s*instagram$/i.test(trimmed)) return true;

  const rect = el?.getBoundingClientRect();
  const nearbyText = el?.parentElement?.parentElement?.innerText || "";
  const isInsideProfileCard = /·\s*instagram/i.test(nearbyText);
  const hasImage = Boolean(el?.querySelector("img") || el?.parentElement?.parentElement?.querySelector("img"));

  if (rect && rect.height < 110 && trimmed.length <= 35 && (hasImage || isInsideProfileCard)) {
    return true;
  }

  const directLink = el?.closest('a[href^="/"]');
  if (directLink && rect && rect.height < 70 && trimmed.length <= 35) {
    const href = directLink.getAttribute("href") || "";
    if (extractUsernameFromHref(href)) return true;
  }

  return false;
}

function isGenericUiOrSystemBlock(el, text = "") {
  const trimmed = text.trim();
  if (!trimmed) return true;

  if (isDateOrTimeText(trimmed)) return true;
  if (isProfileHeaderOrCard(el, trimmed)) return true;

  const lines = trimmed.split("\n").map((l) => l.trim()).filter(Boolean);
  const hasProfileLink = Boolean(el?.querySelector('a[href^="/"]'));
  // A message with line breaks is plain text. A UI block is built from inner elements
  const hasInnerBlocks = Boolean(el?.querySelector("div, button, svg"));
  if (lines.length >= 2 && hasInnerBlocks && !hasProfileLink && trimmed.length < 180) return true;

  return false;
}

function hasMeaningfulMessageContent(el, text = "") {
  const trimmed = text.trim();
  if (!trimmed) return false;

  const rect = el?.getBoundingClientRect();
  if (!rect || rect.width < 20 || rect.height < 12) return false;

  const hasOnlyEmojisOrShortNoise = /^[\p{Emoji}\p{P}\s]{1,6}$/u.test(trimmed);
  if (hasOnlyEmojisOrShortNoise) return false;

  return true;
}

function extractConversationMessages() {
  if (!document.body || !isMessagesPage()) return [];

  const seenKeys = new Set();
  const extracted = [];
  const autoDirs = Array.from(document.querySelectorAll('[dir="auto"]'));

  for (const el of autoDirs) {
    if (
      !el ||
      el.closest("#blockme-banner, .blockme-blocked-placeholder, .blockme-hide-again-btn")
    ) {
      continue;
    }

    if (el.getAttribute("data-blockme-revealed") === "true") continue;
    if (el.querySelector('[dir="auto"]')) continue;
    if (el.closest('button, [role="button"], nav, aside, header, h1, h2, h3, h4, [contenteditable="true"]')) {
      continue;
    }

    // Real messages are inside the scrolling area of the chat, not in the header or the chat list
    const belowHeader = el.getBoundingClientRect().top >= 170;
    const area = findChatScrollArea(el) || (belowHeader ? el.closest('[role="main"]') : null);
    if (!area || isSideColumn(area)) continue;
    if (isOutgoingMessage(el, area)) continue;

    const text = (el.innerText || "").trim();
    if (!text || text.length > 1000) continue;
    if (isGenericUiOrSystemBlock(el, text)) continue;
    if (!hasMeaningfulMessageContent(el, text)) continue;

    const username = findUsernameNearElement(el) || "משתמש לא מזוהה";
    const dedupeKey = `${username}::${text}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    extracted.push({
      username,
      text,
      element: el
    });
  }

  return extracted;
}

function createBlockedPlaceholder(titleText, subtitleText, reportData, onShowAnyway) {
  const placeholder = document.createElement("div");
  placeholder.className = "blockme-ui blockme-blocked-placeholder";
  placeholder.setAttribute("data-blockme-user", String(reportData?.username || "").toLowerCase());

  const textWrap = document.createElement("div");
  textWrap.className = "blockme-placeholder-text";

  const titleEl = document.createElement("span");
  titleEl.className = "blockme-placeholder-title";
  titleEl.innerText = "הודעה מוסתרת";

  const subEl = document.createElement("span");
  subEl.className = "blockme-placeholder-sub";
  subEl.innerText = ""; // filled only after clicking "report"

  textWrap.appendChild(titleEl);
  textWrap.appendChild(subEl);

  const actionsWrap = document.createElement("div");
  actionsWrap.className = "blockme-placeholder-actions";

  const showBtn = document.createElement("button");
  showBtn.className = "blockme-btn blockme-btn-outline";
  showBtn.type = "button";
  showBtn.innerText = "הצג בכל זאת";
  showBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onShowAnyway();
  });

  const reportBtn = document.createElement("button");
  reportBtn.className = "blockme-btn blockme-btn-primary";
  reportBtn.type = "button";
  const alreadyReported = reportedKeys.has(getReportKey(reportData));
  if (alreadyReported) {
    reportBtn.disabled = true;
    reportBtn.innerText = "דווח ✓";
    subEl.innerText = "הדיווח נשלח ונשמר";
  } else {
    reportBtn.innerText = "דווח";
  }

  reportBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (reportBtn.disabled) return;

    reportBtn.disabled = true;
    reportBtn.innerText = "דווח ✓";
    subEl.innerText = "שולח דיווח...";

    const ok = await saveReportEntry({
      ...reportData,
      reportedAt: new Date().toISOString(),
      url: window.location.href
    });

    if (ok) {
      reportedKeys.add(getReportKey(reportData));
      // המשתמש נעלם מהשיחה, ומיד קופץ חלון שמציע לחסום גם באינסטגרם
      markUserReported(reportData.username);
      showBlockPrompt(reportData.username);
      subEl.innerText = "הדיווח נשלח ונשמר";
    } else {
      reportBtn.disabled = false;
      reportBtn.innerText = "דווח";
      subEl.innerText = notLoggedIn
        ? "צריך להתחבר בחלון של התוסף"
        : "השליחה נכשלה, נסי שוב";
    }
  });

  actionsWrap.appendChild(showBtn);
  actionsWrap.appendChild(reportBtn);

  placeholder.appendChild(textWrap);
  placeholder.appendChild(actionsWrap);

  return placeholder;
}

function createHideAgainButton(onHideAgain) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "blockme-ui blockme-hide-again-btn";
  btn.innerText = "הסתר שוב";
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onHideAgain();
  });
  return btn;
}

function getItemLabel(item) {
  if (typeof item === "string") return item;
  return item.word || item.term || item.username || item.account || "";
}

function hideElementWithPlaceholder(element, titleText, subtitleText, reportData, forceUpdate = false) {
  if (!element || element === document.body) return false;
  if (
    element.closest("#blockme-banner, .blockme-blocked-placeholder, .blockme-hide-again-btn")
  ) {
    return false;
  }
  if (element.getAttribute("data-blockme-revealed") === "true") return false;

  const existingNext = element.nextElementSibling;
  const alreadyHasPlaceholder =
    existingNext && existingNext.classList.contains("blockme-blocked-placeholder");

  if (alreadyHasPlaceholder && !forceUpdate) return true;
  if (alreadyHasPlaceholder && forceUpdate) existingNext.remove();

  const previousDisplay = element.style.display;
  const previousVisibility = element.style.visibility;
  const previousOpacity = element.style.opacity;
  let hideAgainBtn = null;
  let placeholder = null;

  const applyHiddenState = () => {
    element.style.setProperty("display", "none", "important");
    element.setAttribute("data-blockme-hidden", "true");
    element.setAttribute("data-blockme-revealed", "false");

    if (hideAgainBtn) {
      hideAgainBtn.remove();
      hideAgainBtn = null;
    }

    placeholder = createBlockedPlaceholder(titleText, subtitleText, reportData, () => {
      element.setAttribute("data-blockme-hidden", "false");
      element.setAttribute("data-blockme-revealed", "true");
      element.style.removeProperty("display");
      element.style.removeProperty("visibility");
      element.style.removeProperty("opacity");
      if (previousDisplay && previousDisplay !== "none") element.style.display = previousDisplay;
      if (previousVisibility && previousVisibility !== "hidden") element.style.visibility = previousVisibility;
      if (previousOpacity && previousOpacity !== "0") element.style.opacity = previousOpacity;

      if (placeholder) {
        placeholder.remove();
        placeholder = null;
      }

      hideAgainBtn = createHideAgainButton(() => applyHiddenState());
      element.insertAdjacentElement("afterend", hideAgainBtn);
    });

    element.insertAdjacentElement("afterend", placeholder);
  };

  applyHiddenState();
  return true;
}

// מחליט מה להסתיר: הודעות ממשתמשים חסומים, והודעות שהמודל סימן כפוגעניות
function processMessagesSafety(messages, usersToHide = blockedUsers, forceUpdate = false) {
  const normalizedBlocked = new Set(
    (usersToHide || [])
      .map((u) => String(u).toLowerCase().replace(/^@+/, "").trim())
      .filter(Boolean)
  );

  // She clicked "show anyway" on the cover of this chat
  const chatShownAnyway = overlayDismissedFor === window.location.pathname;

  let hiddenCount = 0;
  let maxSeverity = 0;
  const matchedDetailsMap = new Map();
  const visibleMessages = [];

  messages.forEach(({ username, text, element }) => {
    if (isDateOrTimeText(text) || isProfileHeaderOrCard(element, text)) {
      if (element?.getAttribute("data-blockme-hidden") !== "true") {
        visibleMessages.push({ username, text, element });
      }
      return;
    }

    const cleanUser = (username || "").toLowerCase().replace(/^@+/, "").trim();
    const hasKnownUser = cleanUser && cleanUser !== "משתמש לא מזוהה";
    const userLabel = hasKnownUser ? `@${cleanUser}` : "משתמש לא מזוהה";
    const isBlockedUser = hasKnownUser && normalizedBlocked.has(cleanUser);
    const profileUrl = extractProfileUrlNearElement(element);
    const detection = getDetection(text);

    // משתמש שדיווחנו עליו (ועדיין חסום): ההודעות שלו נעלמות לגמרי
    const hideForBlock = isBlockedUser && !chatShownAnyway;
    if (hideForBlock) rememberHiddenByBlock(element, cleanUser);

    const isNewSevere =
      hasKnownUser && detection?.is_offensive && detection.severity >= 3 &&
      isNewSevereMessage(element, cleanUser, text);

    if (hideForBlock && reportedUsers.has(cleanUser)) {
      hideCompletely(element);
      hiddenCount += 1;
      return;
    }

    if (hideForBlock) {
      const didHide = hideElementWithPlaceholder(
        element,
        `${userLabel} · המשתמש הזה חסום`,
        "הודעה ממשתמש חסום הוסתרה",
        {
          reason: "blocked_user",
          username: cleanUser,
          profileUrl,
          messageSnippet: text.slice(0, 250),
          // אם המודל כבר בדק את ההודעה, שולחים את מה שהוא אמר. אחרת "אחר"
          complaintType: detection?.is_offensive ? detection.label : "other",
          detectionScore: detection ? detection.score : 0,
          severity: detection ? detection.severity : null,
          modelLabel: detection ? detection.label : null
        },
        forceUpdate
      );
      if (didHide) hiddenCount += 1;
      return;
    }

    // חומרה 0: לא עושים כלום. חומרה 1: רק תגית ⚠️. חומרה 2: מסתירים + באנר. חומרה 3: גם חוסמים ומדווחים אוטומטית
    if (detection?.is_offensive && detection.severity === 1) {
      addWarningTag(element, hasKnownUser ? cleanUser : "", text, detection);
      visibleMessages.push({ username, text, element });
      return;
    }

    if (detection?.is_offensive && detection.severity >= 2 && element?.getAttribute("data-blockme-revealed") !== "true") {
      const labelHe = LABELS_HE[detection.label] || detection.label;
      const didHide = hideElementWithPlaceholder(
        element,
        `${userLabel} · הודעה מוסתרת`,
        `זוהה כפוגעני: ${labelHe}`,
        {
          reason: "flagged_content",
          username: hasKnownUser ? cleanUser : "",
          profileUrl,
          messageSnippet: text.slice(0, 250),
          complaintType: detection.label,
          detectionScore: detection.score,
          severity: detection.severity,
          modelLabel: detection.label
        },
        forceUpdate
      );
      if (didHide) hiddenCount += 1;

      // באנר מחומרה 2 ומעלה (החוזה, סעיף 4.5)
      maxSeverity = Math.max(maxSeverity, detection.severity);
      if (!matchedDetailsMap.has(labelHe)) matchedDetailsMap.set(labelHe, new Set());
      if (username) matchedDetailsMap.get(labelHe).add(username);

      if (isNewSevere) {
        autoReportUser({
          reason: "flagged_content",
          username: cleanUser,
          profileUrl,
          messageSnippet: text.slice(0, 250),
          complaintType: detection.label,
          detectionScore: detection.score,
          severity: detection.severity,
          modelLabel: detection.label
        });
      }
      return;
    }

    // מצב בדיקה: כל הודעה מהצד השני מקבלת כפתור "דווח"
    if (TEST_MODE && hasKnownUser && element?.getAttribute("data-blockme-revealed") !== "true") {
      const didHide = hideElementWithPlaceholder(
        element,
        `${userLabel} · מצב בדיקה`,
        "אפשר לדווח על ההודעה הזו",
        {
          reason: "test_mode",
          username: cleanUser,
          profileUrl,
          messageSnippet: text.slice(0, 250),
          complaintType: "other",
          detectionScore: 0,
          severity: null,
          modelLabel: null
        },
        forceUpdate
      );
      if (didHide) hiddenCount += 1;
      return;
    }

    if (element?.getAttribute("data-blockme-hidden") !== "true") {
      visibleMessages.push({ username, text, element });
    }
  });

  const matchedDetails = Array.from(matchedDetailsMap.entries()).map(([term, usersSet]) => ({
    term,
    usernames: Array.from(usersSet)
  }));

  const matches = matchedDetails.map((d) => d.term);

  return {
    isFlagged: matches.length > 0,
    matches,
    matchedDetails,
    messages,
    visibleMessages,
    hiddenCount,
    maxSeverity,
    count: matches.length
  };
}

function buildPageSignature(matches) {
  const pageKey = `${window.location.origin}${window.location.pathname}`;
  const itemsKey = matches
    .map(getItemLabel)
    .filter(Boolean)
    .map((s) => s.toLowerCase())
    .sort()
    .join("|");

  return `${pageKey}::${itemsKey}`;
}

function removeExistingBanner() {
  const existing = document.getElementById("blockme-banner");
  if (existing) existing.remove();
}

function showBlockMeBanner(labelsList) {
  const labels = (labelsList || []).map(getItemLabel).filter(Boolean);
  if (labels.length === 0) return;

  const existingBanner = document.getElementById("blockme-banner");
  if (existingBanner) {
    const tagEl = existingBanner.querySelector("[data-blockme-alert-tag]");
    if (tagEl) tagEl.innerText = `${labels.length} התאמות`;
    return;
  }

  const banner = document.createElement("div");
  banner.className = "blockme-ui blockme-banner";
  banner.id = "blockme-banner";

  const header = document.createElement("div");
  header.className = "blockme-banner-header";

  const titleWrap = document.createElement("div");
  titleWrap.className = "blockme-banner-heading";

  const badge = document.createElement("span");
  badge.className = "blockme-wordmark";
  badge.innerText = "Block4Me";

  const alertTag = document.createElement("span");
  alertTag.className = "blockme-banner-count";
  alertTag.setAttribute("data-blockme-alert-tag", "true");
  alertTag.innerText = `${labels.length} התאמות`;

  titleWrap.appendChild(badge);
  titleWrap.appendChild(alertTag);

  const closeBtn = document.createElement("button");
  closeBtn.className = "blockme-close-btn";
  closeBtn.type = "button";
  closeBtn.innerText = "×";
  closeBtn.setAttribute("aria-label", "סגור התראה");
  closeBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dismissedSignature = lastAlertSignature;
    removeExistingBanner();
  });

  header.appendChild(titleWrap);
  header.appendChild(closeBtn);

  const message = document.createElement("div");
  message.className = "blockme-banner-message";
  message.innerText = "זוהו הודעות בעייתיות והוסתרו";

  banner.appendChild(header);
  banner.appendChild(message);

  document.body.appendChild(banner);
}

// ---------- הסתרת כל ההודעות בשיחה עם משתמש חסום (משני הצדדים) ----------

const CHAT_HIDDEN_CLASS = "blockme-chat-hidden";

function ensureChatHiddenStyle() {
  if (document.getElementById("blockme-chat-hidden-style")) return;
  const style = document.createElement("style");
  style.id = "blockme-chat-hidden-style";
  style.textContent = `.${CHAT_HIDDEN_CLASS} > * { visibility: hidden !important; }`;
  document.head.appendChild(style);
}

// מוצא את האזור שבו גוללים את ההודעות: מתחילים מהודעה ועולים עד לאלמנט שנגלל
function findChatScrollArea(startEl) {
  let el = startEl;
  for (let i = 0; el && i < 30; i += 1) {
    const style = getComputedStyle(el);
    if ((style.overflowY === "auto" || style.overflowY === "scroll") && el.clientHeight > 150) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function removeConversationOverlay() {
  document.getElementById("blockme-chat-notice")?.remove();
  document.querySelectorAll(`.${CHAT_HIDDEN_CLASS}`).forEach((el) => el.classList.remove(CHAT_HIDDEN_CLASS));
}

// Instagram changes pages without reloading. Take the cover away as soon as its chat is gone
function removeStaleConversationOverlay() {
  const notice = document.getElementById("blockme-chat-notice");
  if (!notice) return;
  const chatIsOpen = document.querySelector(`.${CHAT_HIDDEN_CLASS}`);
  if (!chatIsOpen || notice.dataset.path !== window.location.pathname) removeConversationOverlay();
}

// Puts the cover exactly over the messages
function placeChatNotice(notice, area) {
  const rect = area.getBoundingClientRect();
  notice.style.top = `${rect.top}px`;
  notice.style.left = `${rect.left}px`;
  notice.style.width = `${rect.width}px`;
  notice.style.height = `${rect.height}px`;

  // Inside a parent with a transform, "fixed" is not measured from the window. Correct the gap
  const placed = notice.getBoundingClientRect();
  if (placed.top !== rect.top) notice.style.top = `${2 * rect.top - placed.top}px`;
  if (placed.left !== rect.left) notice.style.left = `${2 * rect.left - placed.left}px`;
}

function createChatNotice(peer, path) {
  const notice = document.createElement("div");
  notice.className = "blockme-ui blockme-notice";
  notice.id = "blockme-chat-notice";
  notice.dataset.peer = peer;
  notice.dataset.path = path;

  const card = document.createElement("div");
  card.className = "blockme-notice-card";

  const title = document.createElement("div");
  title.className = "blockme-notice-title";
  title.appendChild(document.createTextNode("ההודעות עם "));
  const nameEl = document.createElement("bdi");
  nameEl.textContent = `@${peer}`;
  title.appendChild(nameEl);
  title.appendChild(document.createTextNode(" מוסתרות"));

  const sub = document.createElement("div");
  sub.className = "blockme-notice-text";
  sub.textContent = "השיחה מוסתרת כי החשבון הזה חסום.";

  const showBtn = document.createElement("button");
  showBtn.className = "blockme-btn blockme-btn-outline";
  showBtn.type = "button";
  showBtn.textContent = "הצג בכל זאת";
  showBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    overlayDismissedFor = path;
    reviewedAt.set(peer, Date.now()); // what is in the chat now is old. A new severe message covers it again
    removeConversationOverlay();
    restoreBlockedMessages((user) => user === peer);
  });

  card.appendChild(title);
  card.appendChild(sub);
  card.appendChild(showBtn);
  notice.appendChild(card);
  return notice;
}

function updateConversationOverlay(messages = []) {
  const path = window.location.pathname;
  // רק בתוך שיחה פתוחה (/direct/t/...), לא ברשימת השיחות
  if (!path.startsWith("/direct/t/")) {
    removeConversationOverlay();
    return;
  }

  let notice = document.getElementById("blockme-chat-notice");
  if (notice && notice.dataset.path !== path) {
    removeConversationOverlay(); // she moved to another chat
    notice = null;
  }

  const isBlocked = (user) => blockedUsers.some((u) => u.toLowerCase() === user);
  let candidates = findConversationPeerCandidates();
  if (!candidates.length) candidates = messages.map((m) => (m.username || "").toLowerCase());
  // The messages cannot be read under the cover, so keep the name it was opened with
  if (!candidates.length && notice) candidates = [notice.dataset.peer];
  const peer = candidates.find(isBlocked);
  const shouldHide = peer && overlayDismissedFor !== path;

  if (!shouldHide) {
    removeConversationOverlay();
    return;
  }

  // נקודת התחלה: הודעה שכבר הוסתרה, או הודעה כלשהי בשיחה
  const anchor =
    document.querySelector('[data-blockme-hidden="true"]') ||
    messages[0]?.element ||
    null;
  // The messages cannot be read under the cover, so keep using the area that is already covered
  const area =
    (anchor && findChatScrollArea(anchor)) || document.querySelector(`.${CHAT_HIDDEN_CLASS}`);
  if (!area) return; // לא מצאנו את אזור ההודעות. ההודעות שלו עדיין מוסתרות אחת-אחת

  ensureChatHiddenStyle();
  area.classList.add(CHAT_HIDDEN_CLASS);

  if (!notice) {
    notice = createChatNotice(peer, path);
  }
  // Next to the messages and not at the end of the page, so Instagram's windows open above it
  if (notice.parentElement !== area.parentElement) area.after(notice);
  placeChatNotice(notice, area);
}

window.addEventListener("resize", () => scheduleCheck());

function runCheck(forceShow = false, forceUpdate = false) {
  if (!isSocialPlatform() || !isMessagesPage()) {
    removeExistingBanner();
    removeConversationOverlay();
    return;
  }

  const currentPageKey = `${window.location.origin}${window.location.pathname}`;
  if (lastPageKey && lastPageKey !== currentPageKey) {
    activeBannerMatches.clear();
    dismissedSignature = "";
    lastAlertSignature = "";
    removeExistingBanner();
  }
  lastPageKey = currentPageKey;

  const messages = extractConversationMessages();

  // שולחים למודל את ההודעות החדשות. כשהתשובה תחזור, runCheck ירוץ שוב
  requestDetection(messages);

  const result = processMessagesSafety(messages, blockedUsers, forceUpdate);
  updateConversationOverlay(messages);
  if (!result.isFlagged) return;

  result.matches.forEach((m) => {
    const label = getItemLabel(m);
    if (label) activeBannerMatches.add(label);
  });

  const combinedLabels = Array.from(activeBannerMatches);
  const signature = buildPageSignature(combinedLabels);

  if (!forceShow && signature === dismissedSignature) return;

  const bannerAlreadyVisible = Boolean(document.getElementById("blockme-banner"));
  if (!forceShow && signature === lastAlertSignature && bannerAlreadyVisible) return;

  lastAlertSignature = signature;
  showBlockMeBanner(combinedLabels);
}

function scheduleCheck() {
  removeStaleConversationOverlay();
  if (!isSocialPlatform() || !isMessagesPage()) {
    removeExistingBanner();
    return;
  }

  clearTimeout(checkTimer);
  checkTimer = setTimeout(() => runCheck(false, false), 700);
}

// ---------- פתיחת חלון החסימה של אינסטגרם ----------
// התוסף לוחץ על ⋯ ואז על "חסימה". את הלחיצה האחרונה ("Block") המשתמשת עושה בעצמה

function waitFor(findFn, timeoutMs = 10000) {
  return new Promise((resolve) => {
    const started = Date.now();
    const timer = setInterval(() => {
      const found = findFn();
      if (found || Date.now() - started > timeoutMs) {
        clearInterval(timer);
        resolve(found || null);
      }
    }, 300);
  });
}

function findOptionsButton() {
  const icon = document.querySelector('header svg[aria-label="Options"], header svg[aria-label="אפשרויות"]');
  return icon ? icon.closest('button, [role="button"]') : null;
}

function findBlockMenuItem() {
  const items = document.querySelectorAll('[role="dialog"] button, [role="dialog"] [role="button"]');
  return Array.from(items).find((el) => {
    const text = (el.innerText || "").trim();
    return text === "Block" || text === "חסימה" || text === "חסום";
  }) || null;
}

async function openInstagramBlockDialogIfRequested() {
  const stored = await chrome.storage.local.get(PENDING_BLOCK_KEY);
  const pending = stored[PENDING_BLOCK_KEY];
  if (!pending) return;

  const pageUser = window.location.pathname.split("/").filter(Boolean)[0] || "";
  const isFresh = Date.now() - pending.at < 60000; // רק אם ביקשו בדקה האחרונה
  if (!isFresh || pageUser.toLowerCase() !== pending.username) {
    if (!isFresh) await chrome.storage.local.remove(PENDING_BLOCK_KEY);
    return;
  }
  await chrome.storage.local.remove(PENDING_BLOCK_KEY);

  const optionsBtn = await waitFor(findOptionsButton);
  if (!optionsBtn) return; // לא מצאנו: הפרופיל פתוח, ואפשר ללחוץ ⋯ ידנית
  optionsBtn.click();

  const blockItem = await waitFor(findBlockMenuItem, 5000);
  if (blockItem) blockItem.click();
}

async function initContentScript() {
  openInstagramBlockDialogIfRequested();
  await loadBlockedUsers();
  await loadReportedUsers();
  await loadHandledSevere();
  runCheck(false, false);
  if (isSocialPlatform()) startBlocklistSync();

  if (isSocialPlatform() && document.body) {
    const observer = new MutationObserver(() => {
      scheduleCheck();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true
    });
  }
}

if (document.readyState === "complete") {
  initContentScript();
} else {
  window.addEventListener("load", initContentScript, { once: true });
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "BLOCKME_BLOCKED_UPDATED") {
    setBlockedUsers(message.blockedUsers);

    dismissedSignature = "";
    lastAlertSignature = "";
    runCheck(true, true);

    const messages = extractConversationMessages();
    const result = processMessagesSafety(messages, blockedUsers, true);
    const labels = result.matches.map(getItemLabel).filter(Boolean);

    sendResponse({
      isSupported: isSocialPlatform() && isMessagesPage(),
      isFlagged: result.isFlagged || result.hiddenCount > 0,
      count: result.count + result.hiddenCount,
      labels
    });
    return true;
  }

  if (message.type === "BLOCKME_GET_STATUS") {
    if (!isSocialPlatform() || !isMessagesPage()) {
      sendResponse({ isSupported: false, isFlagged: false, count: 0, labels: [] });
      return;
    }

    const messages = extractConversationMessages();
    const result = processMessagesSafety(messages, blockedUsers, false);
    const labels = result.matches.map(getItemLabel).filter(Boolean);

    if (message.forceShow && result.isFlagged) {
      result.matches.forEach((m) => {
        const label = getItemLabel(m);
        if (label) activeBannerMatches.add(label);
      });
      const combinedLabels = Array.from(activeBannerMatches);
      dismissedSignature = "";
      lastAlertSignature = buildPageSignature(combinedLabels);
      showBlockMeBanner(combinedLabels);
    }

    sendResponse({
      isSupported: true,
      isFlagged: result.isFlagged || result.hiddenCount > 0,
      count: result.count + result.hiddenCount,
      labels
    });
    return true;
  }
});
