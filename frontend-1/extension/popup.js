const STORAGE_KEY = "blockme_blocked_users";
// שם משתמש -> profile_id בשרת. צריך את ה-id כדי למחוק (DELETE /api/blocklist/:profileId)
const BLOCKED_IDS_KEY = "blockme_blocked_ids";
const PLATFORM = "instagram";

const statusBadge = document.getElementById("status-badge");
const pageStatus = document.getElementById("page-status");
// const scanBtn = document.getElementById("scan-btn");
const blockForm = document.getElementById("block-form");
const usernameInput = document.getElementById("username-input");
const blockedListEl = document.getElementById("blocked-list");

const loginCard = document.getElementById("login-card");
const loginForm = document.getElementById("login-form");
const emailInput = document.getElementById("email-input");
const passwordInput = document.getElementById("password-input");
const parentEmailGroup = document.getElementById("parent-email-group");
const parentEmailInput = document.getElementById("parent-email-input");
const loginError = document.getElementById("login-error");
const loginTitle = document.getElementById("login-title");
// const loginHint = document.getElementById("login-hint");
const loginSubmit = document.getElementById("login-submit");
const toggleSignupBtn = document.getElementById("toggle-signup");
const accountCard = document.getElementById("account-card");
const accountEmail = document.getElementById("account-email");
const logoutBtn = document.getElementById("logout-btn");

let isLoggedIn = false;
let isSignupMode = false; // false = התחברות, true = הרשמה

function normalizeUsername(raw = "") {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

// שולח הודעה ל-background.js ומחכה לתשובה
function sendToBackground(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    } catch (_err) {
      resolve(null);
    }
  });
}

function callApi(path, method = "GET", body = null) {
  return sendToBackground({ type: "BLOCKME_API", path, method, body });
}

// ---------- התחברות ----------

function renderLoginState(loggedIn, email = "") {
  isLoggedIn = loggedIn;
  loginCard.classList.toggle("hidden", loggedIn);
  accountCard.classList.toggle("hidden", !loggedIn);
  accountEmail.innerText = loggedIn ? `מחוברת: ${email}` : "";
}

// מחליף בין מסך התחברות למסך הרשמה
function setSignupMode(on) {
  isSignupMode = on;
  loginError.innerText = "";
  loginTitle.innerText = on ? "Block4Me הרשמה" : "Block4Me התחברות";
  loginSubmit.innerText = on ? "הרשמה" : "התחברות";
  passwordInput.autocomplete = on ? "new-password" : "current-password";
  parentEmailGroup.classList.toggle("hidden", !on);
  parentEmailInput.disabled = !on;
  toggleSignupBtn.innerText = on ? "כבר יש לך חשבון? להתחברות" : "אין לך חשבון? להרשמה";
}

// אותן הודעות שגיאה כמו בהרשמה באתר (src/AuthPage.jsx)
function signupErrorText(error = "") {
  const msg = error.toLowerCase();
  if (msg.includes("user already registered")) return "כבר קיים חשבון עם כתובת האימייל הזו.";
  if (msg.includes("password")) return "הסיסמה חייבת להכיל לפחות 6 תווים.";
  return "אירעה שגיאה, נסי שוב.";
}

toggleSignupBtn.addEventListener("click", () => setSignupMode(!isSignupMode));

loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  loginError.innerText = "";

  if (isSignupMode && passwordInput.value.length < 6) {
    loginError.innerText = "הסיסמה צריכה להיות לפחות 6 תווים.";
    return;
  }

  const message = {
    type: isSignupMode ? "BLOCKME_SIGNUP" : "BLOCKME_LOGIN",
    email: emailInput.value.trim(),
    password: passwordInput.value
  };
  if (isSignupMode) message.parentEmail = parentEmailInput.value.trim();

  const response = await sendToBackground(message);
  if (!response || !response.ok) {
    loginError.innerText = isSignupMode
      ? signupErrorText(response?.error)
      : "ההתחברות נכשלה. בדקי את האימייל והסיסמה.";
    return;
  }
  parentEmailInput.value = "";
  if (response.needsConfirm) {
    setSignupMode(false);
    loginError.innerText = "נשלח אלייך מייל לאישור. אחרי האישור אפשר להתחבר כאן.";
    return;
  }
  setSignupMode(false);
  passwordInput.value = "";
  renderLoginState(true, response.email);
  await syncBlockedFromServer();
});

logoutBtn.addEventListener("click", async () => {
  await sendToBackground({ type: "BLOCKME_LOGOUT" });
  renderLoginState(false);
  renderBlockedList(await saveBlockedUsers([]));
});

// ---------- רשימת החסומים ----------

async function getStoredBlockedUsers() {
  try {
    const data = await chrome.storage.local.get(STORAGE_KEY);
    if (Array.isArray(data[STORAGE_KEY])) {
      return data[STORAGE_KEY].map(normalizeUsername).filter(Boolean);
    }
    return [];
  } catch (_err) {
    return [];
  }
}

async function getStoredIds() {
  const data = await chrome.storage.local.get(BLOCKED_IDS_KEY);
  return data[BLOCKED_IDS_KEY] || {};
}

// שומר את הרשימה מקומית ומעדכן את הטאב הפתוח באינסטגרם
async function saveBlockedUsers(users) {
  const cleanUsers = Array.from(new Set(users.map(normalizeUsername).filter(Boolean)));
  await chrome.storage.local.set({ [STORAGE_KEY]: cleanUsers });

  await notifyActiveTab({
    type: "BLOCKME_BLOCKED_UPDATED",
    blockedUsers: cleanUsers
  });
  return cleanUsers;
}

// מביא את הרשימה מהשרת (GET /api/blocklist). כשמחוברים, השרת הוא המקור.
// חסומים שנוספו מקומית לפני ההתחברות נשלחים לשרת.
async function syncBlockedFromServer() {
  if (!isLoggedIn) return getStoredBlockedUsers();

  const response = await callApi("/api/blocklist");
  if (!response || !response.ok) return getStoredBlockedUsers();

  const items = response.data.filter((item) => item.platform === PLATFORM);

  const ids = {};
  items.forEach((item) => {
    ids[item.username] = item.profile_id;
  });
  await chrome.storage.local.set({ [BLOCKED_IDS_KEY]: ids });
  const updated = await saveBlockedUsers(items.map((item) => item.username));
  renderBlockedList(updated);
  return updated;
}

async function addBlockedUser(username) {
  const current = await getStoredBlockedUsers();
  const updated = await saveBlockedUsers([...current, username]);
  renderBlockedList(updated);

  if (isLoggedIn) {
    // 201 = נוסף, 409 = כבר חסום. בשני המקרים מרעננים מהשרת כדי לקבל את ה-profile_id
    await callApi("/api/blocklist", "POST", { username, platform: PLATFORM });
    await syncBlockedFromServer();
  }
}

async function removeBlockedUser(username) {
  const target = normalizeUsername(username);
  const current = await getStoredBlockedUsers();
  const updated = await saveBlockedUsers(current.filter((u) => u !== target));
  renderBlockedList(updated);

  if (isLoggedIn) {
    let profileId = (await getStoredIds())[target];
    // משתמש שנוסף מכפתור "דווח" עוד לא נמצא אצלנו עם id, אז שואלים את השרת
    if (!profileId) {
      const response = await callApi("/api/blocklist");
      const match = response?.ok
        ? response.data.find((item) => item.platform === PLATFORM && item.username === target)
        : null;
      profileId = match?.profile_id;
    }
    if (profileId) {
      await callApi(`/api/blocklist/${profileId}`, "DELETE");
    }
    await syncBlockedFromServer();
  }
}

async function getActiveTab() {
  try {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  } catch (_err) {
    return null;
  }
}

async function notifyActiveTab(payload) {
  const tab = await getActiveTab();
  if (!tab || !tab.id) return null;

  return new Promise((resolve) => {
    try {
      chrome.tabs.sendMessage(tab.id, payload, (response) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response || null);
      });
    } catch (_err) {
      resolve(null);
    }
  });
}

function renderBlockedList(users) {
  blockedListEl.innerHTML = "";

  if (!users.length) {
    const emptyItem = document.createElement("li");
    emptyItem.className = "status-text";
    emptyItem.innerText = "אין כרגע משתמשים חסומים.";
    blockedListEl.appendChild(emptyItem);
    return;
  }

  users.forEach((user) => {
    const li = document.createElement("li");
    li.className = "blocked-item";

    const label = document.createElement("bdi");
    label.className = "blocked-name";
    label.dir = "ltr"; // keeps the @ before the name in the Hebrew layout
    label.innerText = `@${user}`;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-btn";
    removeBtn.innerText = "✕";
    removeBtn.title = "הסר";
    removeBtn.addEventListener("click", async () => {
      await removeBlockedUser(user);
      await refreshPageStatus(false);
    });

    li.appendChild(label);
    li.appendChild(removeBtn);
    blockedListEl.appendChild(li);
  });
}

async function refreshPageStatus(forceShow = false) {
  statusBadge.innerText = "בודק...";
  const response = await notifyActiveTab({
    type: "BLOCKME_GET_STATUS",
    forceShow
  });

  if (!response) {
    statusBadge.innerText = "לא פעיל כאן";
    pageStatus.innerText = "";
    // pageStatus.innerText = "פתחי הודעות באינסטגרם ורענני את הדף.";
    
    return;
  }

  if (!response.isSupported) {
    statusBadge.innerText = "רק בהודעות";
    pageStatus.innerText = "Block4Me פועל בתוך תיבת ההודעות של Instagram.";
    
    return;
  }

  if (!isLoggedIn) {
    pageStatus.innerText = "";
        // pageStatus.innerText = "התחברי כדי שהמודל יבדוק את ההודעות.";

  }

  if (response.isFlagged) {
    statusBadge.innerText = `${response.count || 0} זוהו`;
    const labelsText = Array.isArray(response.labels) && response.labels.length
      ? response.labels.join(", ")
      : "שיח מסומן";
    pageStatus.innerText = `זוהו התאמות בהודעות: ${labelsText}`;
  } else {
    statusBadge.innerText = "תקין";
    if (isLoggedIn) pageStatus.innerText = "לא זוהו התראות חדשות בשיחה הנוכחית.";
  }
}

blockForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const clean = normalizeUsername(usernameInput.value);
  if (!clean) return;

  await addBlockedUser(clean);
  await refreshPageStatus(false);

  usernameInput.value = "";
  usernameInput.focus();
});

// scanBtn.addEventListener("click", async () => {
//   await refreshPageStatus(true);
// });

document.getElementById("version").innerText = `גרסה ${chrome.runtime.getManifest().version}`;

(async function initPopup() {
  const session = await sendToBackground({ type: "BLOCKME_GET_SESSION" });
  renderLoginState(Boolean(session?.loggedIn), session?.email || "");

  renderBlockedList(await getStoredBlockedUsers());
  await syncBlockedFromServer();
  await refreshPageStatus(false);
})();
