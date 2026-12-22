console.log("BlockMe content.js loaded on:", window.location.hostname);

const SOCIAL_HOSTS = ["instagram.com"];
const STORAGE_KEY = "blockme_blocked_users";
const REPORTS_STORAGE_KEY = "blockme_reports";
const REPORTED_USERS_KEY = "blockme_reported_users";
const PENDING_BLOCK_KEY = "blockme_pending_block";
const SESSION_KEY = "blockme_session";
const UNBLOCKED_USERS_KEY = "blockme_unblocked_users";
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

const autoBlockedUsers = new Set(); // כדי לא לחסום ולהקפיץ חלון פעמיים לאותו משתמש

// חומרה 3: חוסמים אוטומטית ומציעים לחסום גם באינסטגרם
async function autoBlockUser(username) {
  const clean = String(username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean || autoBlockedUsers.has(clean)) return;
  autoBlockedUsers.add(clean);

  // She unblocked this user before, so respect her choice. The message itself stays hidden.
  const stored = await chrome.storage.local.get(UNBLOCKED_USERS_KEY);
  if ((stored[UNBLOCKED_USERS_KEY] || []).includes(clean)) return;

  addToBlocklist(clean).catch(() => {});
  showBlockPrompt(clean, "severe");
}

// חומרה 1: ההודעה נשארת גלויה, ומתחתיה תגית אזהרה קטנה עם כפתור "דווח"
function addWarningTag(element, username, text, detection) {
  if (!element) return;
  const next = element.nextElementSibling;
  if (next && next.classList.contains("blockme-warning-tag")) return;

  const tag = document.createElement("div");
  tag.className = "blockme-warning-tag";
  tag.style.display = "inline-flex";
  tag.style.alignItems = "center";
  tag.style.gap = "8px";
  tag.style.marginTop = "4px";
  tag.style.padding = "3px 10px";
  tag.style.borderRadius = "999px";
  tag.style.background = "#fff6db";
  tag.style.border = "1px solid #f1d58a";
  tag.style.color = "#7a5b00";
  tag.style.fontSize = "11px";
  tag.style.fontWeight = "600";
  tag.style.fontFamily = "system-ui, -apple-system, sans-serif";
  tag.style.direction = "rtl";

  const label = document.createElement("span");
  label.textContent = "⚠️";

  const reportBtn = document.createElement("button");
  reportBtn.type = "button";
  reportBtn.textContent = "דווח";
  reportBtn.style.border = "none";
  reportBtn.style.background = "transparent";
  reportBtn.style.color = "#6f55c7";
  reportBtn.style.fontSize = "11px";
  reportBtn.style.fontWeight = "700";
  reportBtn.style.cursor = "pointer";
  reportBtn.style.textDecoration = "underline";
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
  if (area === "local" && changes[STORAGE_KEY] && !setBlockedUsers(changes[STORAGE_KEY].newValue)) scheduleCheck();

  if (area === "local" && changes[SESSION_KEY]) {
    notLoggedIn = !changes[SESSION_KEY].newValue;
    detectionPausedUntil = 0;
    if (!notLoggedIn) scheduleCheck();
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
  blockedUsers = (Array.isArray(users) ? users : [])
    .map((u) => String(u).trim().replace(/^@+/, ""))
    .filter(Boolean);
  const stillBlocked = new Set(blockedUsers.map((u) => u.toLowerCase()));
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

// חלון גדול באמצע המסך אחרי דיווח: "לחסום גם באינסטגרם?"
function showBlockPrompt(username, reason = "report") {
  const clean = String(username || "").trim().replace(/^@+/, "").toLowerCase();
  if (!clean) return;
  document.getElementById("blockme-block-prompt")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "blockme-block-prompt";
  overlay.style.position = "fixed";
  overlay.style.inset = "0";
  overlay.style.zIndex = "1000000";
  overlay.style.background = "rgba(45, 43, 58, 0.45)";
  overlay.style.display = "flex";
  overlay.style.alignItems = "center";
  overlay.style.justifyContent = "center";

  const card = document.createElement("div");
  card.style.width = "360px";
  card.style.maxWidth = "90vw";
  card.style.background = "linear-gradient(155deg, #ffffff 0%, #eaf6fc 100%)";
  card.style.borderRadius = "20px";
  card.style.padding = "24px 22px 18px";
  card.style.boxShadow = "0 18px 50px rgba(45, 43, 58, 0.35)";
  card.style.fontFamily = "system-ui, -apple-system, sans-serif";
  card.style.direction = "rtl";
  card.style.textAlign = "center";
  card.style.color = "#2d2b3a";

  const badge = document.createElement("div");
  badge.textContent = "BlockMe";
  badge.style.display = "inline-block";
  badge.style.background = "linear-gradient(135deg, #9b74ec, #7ea8f2)";
  badge.style.color = "#ffffff";
  badge.style.fontSize = "12px";
  badge.style.fontWeight = "700";
  badge.style.padding = "3px 10px";
  badge.style.borderRadius = "999px";
  badge.style.marginBottom = "12px";

  const title = document.createElement("div");
  title.textContent = reason === "severe" ? "זוהתה הודעה מסוכנת" : "הדיווח נשלח ✓";
  title.style.fontSize = "20px";
  title.style.fontWeight = "800";
  title.style.marginBottom = "6px";

  const text = document.createElement("div");
  // שם המשתמש בתוך <bdi> כדי שהקו התחתון וה-@ לא יקפצו למקום אחר בעברית
  const nameEl = document.createElement("bdi");
  nameEl.textContent = `@${clean}`;
  text.appendChild(nameEl);
  text.appendChild(document.createTextNode(
    reason === "severe" ? " נחסם ב-BlockMe וההודעות שלו הוסתרו." : " דווח וההודעות שלו הוסתרו."
  ));
  text.style.fontSize = "14px";
  text.style.color = "#4b6587";
  text.style.marginBottom = "16px";

  const question = document.createElement("div");
  question.textContent = "לחסום גם באינסטגרם?";
  question.style.fontSize = "17px";
  question.style.fontWeight = "700";
  question.style.marginBottom = "16px";

  const yesBtn = document.createElement("button");
  yesBtn.type = "button";
  yesBtn.textContent = "כן, לחסימה באינסטגרם";
  yesBtn.style.display = "block";
  yesBtn.style.width = "100%";
  yesBtn.style.padding = "12px";
  yesBtn.style.marginBottom = "8px";
  yesBtn.style.border = "none";
  yesBtn.style.borderRadius = "999px";
  yesBtn.style.background = "#9b74ec";
  yesBtn.style.color = "#ffffff";
  yesBtn.style.fontSize = "15px";
  yesBtn.style.fontWeight = "700";
  yesBtn.style.cursor = "pointer";

  const noBtn = document.createElement("button");
  noBtn.type = "button";
  noBtn.textContent = "לא עכשיו";
  noBtn.style.display = "block";
  noBtn.style.width = "100%";
  noBtn.style.padding = "10px";
  noBtn.style.border = "1px solid #c9bdf7";
  noBtn.style.borderRadius = "999px";
  noBtn.style.background = "#ffffff";
  noBtn.style.color = "#6f55c7";
  noBtn.style.fontSize = "14px";
  noBtn.style.fontWeight = "600";
  noBtn.style.cursor = "pointer";

  const close = () => {
    overlay.remove();
    scheduleCheck(); // עכשיו מסתירים את כל ההודעות בשיחה
  };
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
  // לחיצה מחוץ לחלון סוגרת אותו
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) close();
  });

  card.appendChild(badge);
  card.appendChild(title);
  card.appendChild(text);
  card.appendChild(question);
  card.appendChild(yesBtn);
  card.appendChild(noBtn);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

async function saveReportEntry(reportPayload) {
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

  return sendReportToServer(reportPayload);
}

// שליחת הדיווח לשרת בפורמט של POST /api/reports/auto (החוזה, סעיף 4.3)
async function sendReportToServer(reportPayload) {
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
    addToBlocklist(reportPayload.username).catch(() => {});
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

function findConversationPeerUsername() {
  if (!isMessagesPage()) return "";

  const headerLinks = Array.from(
    document.querySelectorAll('header a[href^="/"], [role="main"] a[href^="/"]')
  );

  for (const link of headerLinks) {
    const rect = link.getBoundingClientRect();
    if (rect.top > 220) continue;

    const fromHref = extractUsernameFromHref(link.getAttribute("href") || "");
    if (fromHref) return fromHref;

    const fromText = cleanUsername(link.innerText || "");
    if (fromText) return fromText;
  }

  const mainText = document.querySelector('[role="main"]')?.innerText || "";
  const lines = mainText.split("\n").map((l) => l.trim()).filter(Boolean);
  for (const line of lines.slice(0, 10)) {
    const igMatch = line.match(/([a-zA-Z0-9._]{2,30})\s*·\s*instagram/i);
    if (igMatch && igMatch[1]) return cleanUsername(igMatch[1]);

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

function isOutgoingMessage(el) {
  if (!el || !isMessagesPage()) return false;

  const rect = el.getBoundingClientRect();
  const chatPaneWidth = window.innerWidth * 0.55;
  if (rect.width <= 0 || chatPaneWidth <= 0) return false;

  const centerRatio = (rect.left + rect.width / 2) / chatPaneWidth;
  return centerRatio < 0.45;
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
  if (lines.length >= 2 && !hasProfileLink && trimmed.length < 180) return true;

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

    const rect = el.getBoundingClientRect();
    // The top of the page holds the chat header. Real messages are inside the scrolling area.
    if (rect.top < 170 && !findChatScrollArea(el)) continue;
    if (rect.left > window.innerWidth * 0.55) continue;
    if (isOutgoingMessage(el)) continue;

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
  placeholder.className = "blockme-blocked-placeholder";
  placeholder.setAttribute("data-blockme-user", String(reportData?.username || "").toLowerCase());
  placeholder.style.display = "flex";
  placeholder.style.alignItems = "center";
  placeholder.style.justifyContent = "center";
  placeholder.style.gap = "10px";
  placeholder.style.padding = "10px 12px";
  placeholder.style.margin = "6px 0";
  placeholder.style.borderRadius = "14px";
  placeholder.style.border = "1px solid #abd8ec";
  placeholder.style.background = "linear-gradient(135deg, #eaf6fc 0%, #c6e8f7 100%)";
  placeholder.style.boxShadow = "0 4px 14px rgba(105, 155, 198, 0.14)";
  placeholder.style.color = "#2d2b3a";
  placeholder.style.fontSize = "12px";
  placeholder.style.fontFamily = "system-ui, -apple-system, sans-serif";
  placeholder.style.direction = "rtl";
  placeholder.style.textAlign = "right";
  placeholder.style.maxWidth = "380px";

  const textWrap = document.createElement("div");
  textWrap.style.display = "flex";
  textWrap.style.flexDirection = "column";
  textWrap.style.gap = "2px";

  const titleEl = document.createElement("span");
  titleEl.innerText = "הודעה מוסתרת";
  titleEl.style.fontWeight = "700";
  titleEl.style.color = "#2d2b3a";
  titleEl.style.lineHeight = "1.35";

  const subEl = document.createElement("span");
  subEl.innerText = ""; // filled only after clicking "report"
  subEl.style.fontSize = "11px";
  subEl.style.fontWeight = "500";
  subEl.style.color = "#4b6587";
  subEl.style.lineHeight = "1.3";

  textWrap.appendChild(titleEl);
  textWrap.appendChild(subEl);

  const actionsWrap = document.createElement("div");
  actionsWrap.style.display = "flex";
  actionsWrap.style.alignItems = "center";
  actionsWrap.style.gap = "6px";
  actionsWrap.style.flexShrink = "0";

  const showBtn = document.createElement("button");
  showBtn.type = "button";
  showBtn.innerText = "הצג בכל זאת";
  showBtn.style.backgroundColor = "#ffffff";
  showBtn.style.color = "#6f55c7";
  showBtn.style.border = "1px solid #c9bdf7";
  showBtn.style.borderRadius = "999px";
  showBtn.style.padding = "5px 10px";
  showBtn.style.fontSize = "11px";
  showBtn.style.fontWeight = "600";
  showBtn.style.cursor = "pointer";
  showBtn.style.whiteSpace = "nowrap";
  showBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    onShowAnyway();
  });

  const reportBtn = document.createElement("button");
  reportBtn.type = "button";
  const alreadyReported = reportedKeys.has(getReportKey(reportData));
  if (alreadyReported) {
    reportBtn.disabled = true;
    reportBtn.innerText = "דווח ✓";
    reportBtn.style.backgroundColor = "#34a878";
    subEl.innerText = "הדיווח נשלח ונשמר";
  } else {
    reportBtn.innerText = "דווח";
    reportBtn.style.backgroundColor = "#9b74ec";
  }
  reportBtn.style.color = "#ffffff";
  reportBtn.style.border = "none";
  reportBtn.style.borderRadius = "999px";
  reportBtn.style.padding = "5px 10px";
  reportBtn.style.fontSize = "11px";
  reportBtn.style.fontWeight = "600";
  reportBtn.style.cursor = alreadyReported ? "default" : "pointer";
  reportBtn.style.whiteSpace = "nowrap";

  reportBtn.addEventListener("click", async (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (reportBtn.disabled) return;

    reportBtn.disabled = true;
    reportBtn.innerText = "דווח ✓";
    reportBtn.style.backgroundColor = "#34a878";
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
      reportBtn.style.cursor = "default";
      subEl.innerText = "הדיווח נשלח ונשמר";
    } else {
      reportBtn.disabled = false;
      reportBtn.innerText = "דווח";
      reportBtn.style.backgroundColor = "#9b74ec";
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
  btn.className = "blockme-hide-again-btn";
  btn.innerText = "הסתר שוב";
  btn.style.display = "inline-block";
  btn.style.marginTop = "4px";
  btn.style.backgroundColor = "#dff3fb";
  btn.style.color = "#5b4b9e";
  btn.style.border = "1px solid #bfe2f1";
  btn.style.borderRadius = "999px";
  btn.style.padding = "2px 8px";
  btn.style.fontSize = "10.5px";
  btn.style.fontWeight = "600";
  btn.style.fontFamily = "system-ui, -apple-system, sans-serif";
  btn.style.lineHeight = "1.3";
  btn.style.cursor = "pointer";
  btn.style.whiteSpace = "nowrap";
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

    // חומרה 0: לא עושים כלום. חומרה 1: רק תגית ⚠️. חומרה 2: מסתירים + באנר. חומרה 3: גם חוסמים אוטומטית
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

      if (detection.severity >= 3 && hasKnownUser && !isBlockedUser) autoBlockUser(cleanUser);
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
    const itemsEl = existingBanner.querySelector("[data-blockme-items-text]");
    if (tagEl) tagEl.innerText = `${labels.length} התאמות`;
    if (itemsEl) itemsEl.innerText = labels.join(", ");
    return;
  }

  const banner = document.createElement("div");
  banner.id = "blockme-banner";
  banner.style.position = "fixed";
  banner.style.bottom = "20px";
  banner.style.right = "20px";
  banner.style.zIndex = "999999";
  banner.style.maxWidth = "340px";
  banner.style.background = "linear-gradient(155deg, #e7f5fc 0%, #b8e2f4 100%)";
  banner.style.color = "#2d2b3a";
  banner.style.border = "1.5px solid #a3d3e9";
  banner.style.borderLeft = "5px solid #9b74ec";
  banner.style.borderRadius = "16px";
  banner.style.padding = "14px 16px";
  banner.style.boxShadow = "0 10px 28px rgba(105, 155, 198, 0.22)";
  banner.style.fontFamily = "system-ui, -apple-system, sans-serif";
  banner.style.direction = "rtl";
  banner.style.textAlign = "right";

  const header = document.createElement("div");
  header.style.display = "flex";
  header.style.alignItems = "center";
  header.style.justifyContent = "space-between";
  header.style.gap = "10px";
  header.style.marginBottom = "8px";

  const titleWrap = document.createElement("div");
  titleWrap.style.display = "flex";
  titleWrap.style.alignItems = "center";
  titleWrap.style.gap = "8px";

  const badge = document.createElement("span");
  badge.innerText = "BlockMe";
  badge.style.background = "linear-gradient(135deg, #9b74ec, #7ea8f2)";
  badge.style.color = "#ffffff";
  badge.style.fontSize = "12px";
  badge.style.fontWeight = "700";
  badge.style.padding = "3px 9px";
  badge.style.borderRadius = "999px";

  const alertTag = document.createElement("span");
  alertTag.setAttribute("data-blockme-alert-tag", "true");
  alertTag.innerText = `${labels.length} התאמות`;
  alertTag.style.backgroundColor = "#bce3f4";
  alertTag.style.color = "#2f4d6d";
  alertTag.style.fontSize = "12px";
  alertTag.style.fontWeight = "600";
  alertTag.style.padding = "2px 8px";
  alertTag.style.borderRadius = "999px";

  titleWrap.appendChild(badge);
  titleWrap.appendChild(alertTag);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.innerText = "×";
  closeBtn.setAttribute("aria-label", "סגור התראה");
  closeBtn.style.background = "#ffffff";
  closeBtn.style.color = "#6f55c7";
  closeBtn.style.border = "1px solid #c9bdf7";
  closeBtn.style.borderRadius = "8px";
  closeBtn.style.width = "26px";
  closeBtn.style.height = "26px";
  closeBtn.style.cursor = "pointer";
  closeBtn.style.fontSize = "16px";
  closeBtn.style.lineHeight = "1";
  closeBtn.style.fontWeight = "700";
  closeBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    dismissedSignature = lastAlertSignature;
    removeExistingBanner();
  });

  header.appendChild(titleWrap);
  header.appendChild(closeBtn);

  const message = document.createElement("div");
  message.innerText = "זוהה שיח פוגעני בהודעה והוסתר:";
  message.style.fontSize = "13px";
  message.style.fontWeight = "600";
  message.style.color = "#2d2b3a";
  message.style.marginBottom = "6px";

  const itemsText = document.createElement("div");
  itemsText.setAttribute("data-blockme-items-text", "true");
  itemsText.innerText = labels.join(", ");
  itemsText.style.fontSize = "13px";
  itemsText.style.color = "#4a4859";
  itemsText.style.backgroundColor = "#f3fafe";
  itemsText.style.border = "1px solid #bfe2f1";
  itemsText.style.padding = "8px 10px";
  itemsText.style.borderRadius = "10px";

  banner.appendChild(header);
  banner.appendChild(message);
  banner.appendChild(itemsText);

  document.body.appendChild(banner);
}

// ---------- הסתרת כל ההודעות בשיחה עם משתמש שדיווחנו עליו (משני הצדדים) ----------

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

function createChatNotice(peer, path) {
  const notice = document.createElement("div");
  notice.id = "blockme-chat-notice";
  notice.style.position = "fixed";
  notice.style.zIndex = "999990";
  notice.style.display = "flex";
  notice.style.flexDirection = "column";
  notice.style.alignItems = "center";
  notice.style.justifyContent = "center";
  notice.style.gap = "10px";
  notice.style.fontFamily = "system-ui, -apple-system, sans-serif";
  notice.style.direction = "rtl";
  notice.style.textAlign = "center";
  notice.style.color = "#2d2b3a";
  notice.style.pointerEvents = "none";

  const card = document.createElement("div");
  card.style.background = "linear-gradient(155deg, #f6f2ff 0%, #dff3fb 100%)";
  card.style.border = "1px solid #c9bdf7";
  card.style.borderRadius = "18px";
  card.style.padding = "18px 22px";
  card.style.boxShadow = "0 8px 24px rgba(105, 155, 198, 0.2)";
  card.style.pointerEvents = "auto";

  const title = document.createElement("div");
  title.style.fontSize = "16px";
  title.style.fontWeight = "800";
  title.style.marginBottom = "6px";
  title.appendChild(document.createTextNode("ההודעות עם "));
  const nameEl = document.createElement("bdi");
  nameEl.textContent = `@${peer}`;
  title.appendChild(nameEl);
  title.appendChild(document.createTextNode(" מוסתרות"));

  const sub = document.createElement("div");
  sub.textContent = "דיווחת על המשתמש הזה, אז BlockMe מסתיר את השיחה.";
  sub.style.fontSize = "13px";
  sub.style.color = "#4b6587";
  sub.style.marginBottom = "12px";

  const showBtn = document.createElement("button");
  showBtn.type = "button";
  showBtn.textContent = "הצג בכל זאת";
  showBtn.style.padding = "7px 18px";
  showBtn.style.border = "1px solid #c9bdf7";
  showBtn.style.borderRadius = "999px";
  showBtn.style.background = "#ffffff";
  showBtn.style.color = "#6f55c7";
  showBtn.style.fontSize = "13px";
  showBtn.style.fontWeight = "600";
  showBtn.style.cursor = "pointer";
  showBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    overlayDismissedFor = path;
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

  const peer = (findConversationPeerUsername() || "").toLowerCase();
  const shouldHide =
    peer &&
    reportedUsers.has(peer) &&
    blockedUsers.some((u) => u.toLowerCase() === peer) &&
    overlayDismissedFor !== path;

  if (!shouldHide) {
    removeConversationOverlay();
    return;
  }

  // נקודת התחלה: הודעה שכבר הוסתרה, או הודעה כלשהי בשיחה
  const anchor =
    document.querySelector('[data-blockme-hidden="true"]') ||
    messages[0]?.element ||
    null;
  const area = anchor ? findChatScrollArea(anchor) : null;
  if (!area) return; // לא מצאנו את אזור ההודעות. ההודעות שלו עדיין מוסתרות אחת-אחת

  ensureChatHiddenStyle();
  area.classList.add(CHAT_HIDDEN_CLASS);

  let notice = document.getElementById("blockme-chat-notice");
  if (!notice) {
    notice = createChatNotice(peer, path);
    document.body.appendChild(notice);
  }
  // ההודעה יושבת בדיוק מעל אזור ההודעות
  const rect = area.getBoundingClientRect();
  notice.style.top = `${rect.top}px`;
  notice.style.left = `${rect.left}px`;
  notice.style.width = `${rect.width}px`;
  notice.style.height = `${rect.height}px`;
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
  if (!isSocialPlatform() || !isMessagesPage()) return;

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
  runCheck(false, false);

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
