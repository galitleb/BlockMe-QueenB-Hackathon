const STORAGE_KEY = "blockme_blocked_users";

// כתובת שרת למשתמשים חסומים (אופציונלי — למלא כשיהיה בקאנד)
const BLOCKED_USERS_API_URL = "";

const statusBadge = document.getElementById("status-badge");
const pageStatus = document.getElementById("page-status");
const scanBtn = document.getElementById("scan-btn");
const blockForm = document.getElementById("block-form");
const usernameInput = document.getElementById("username-input");
const blockedListEl = document.getElementById("blocked-list");

function normalizeUsername(raw = "") {
  return raw.trim().replace(/^@+/, "").toLowerCase();
}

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

async function syncBlockedUserToServer(action, username) {
  if (!BLOCKED_USERS_API_URL) return;

  try {
    await fetch(BLOCKED_USERS_API_URL, {
      method: action === "add" ? "POST" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username })
    });
  } catch (err) {
    console.warn("BlockMe failed to sync blocked user to server:", err.message);
  }
}

async function saveBlockedUsers(users, syncAction = null, targetUser = "") {
  const cleanUsers = Array.from(new Set(users.map(normalizeUsername).filter(Boolean)));
  await chrome.storage.local.set({ [STORAGE_KEY]: cleanUsers });

  if (syncAction && targetUser) {
    syncBlockedUserToServer(syncAction, targetUser);
  }

  await notifyActiveTab({
    type: "BLOCKME_BLOCKED_UPDATED",
    blockedUsers: cleanUsers
  });
  return cleanUsers;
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

    const label = document.createElement("span");
    label.innerText = `@${user}`;

    const removeBtn = document.createElement("button");
    removeBtn.type = "button";
    removeBtn.className = "remove-btn";
    removeBtn.innerText = "✕";
    removeBtn.title = "הסר";
    removeBtn.addEventListener("click", async () => {
      const current = await getStoredBlockedUsers();
      const target = normalizeUsername(user);
      const filtered = current.filter((u) => normalizeUsername(u) !== target);
      const updated = await saveBlockedUsers(filtered, "remove", target);
      renderBlockedList(updated);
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
    pageStatus.innerText = "פתחי הודעות באינסטגרם ורענני את הדף.";
    return;
  }

  if (!response.isSupported) {
    statusBadge.innerText = "רק בהודעות";
    pageStatus.innerText = "BlockMe פועל בתוך תיבת ההודעות של Instagram.";
    return;
  }

  if (response.isFlagged) {
    statusBadge.innerText = `${response.count || 0} זוהו`;
    const labelsText = Array.isArray(response.labels) && response.labels.length
      ? response.labels.join(", ")
      : "שיח מסומן";
    pageStatus.innerText = `זוהו התאמות בהודעות: ${labelsText}`;
  } else {
    statusBadge.innerText = "תקין";
    pageStatus.innerText = "לא זוהו התראות חדשות בשיחה הנוכחית.";
  }
}

blockForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const clean = normalizeUsername(usernameInput.value);
  if (!clean) return;

  const current = await getStoredBlockedUsers();
  const updated = await saveBlockedUsers([...current, clean], "add", clean);
  renderBlockedList(updated);
  await refreshPageStatus(false);

  usernameInput.value = "";
  usernameInput.focus();
});

scanBtn.addEventListener("click", async () => {
  await refreshPageStatus(true);
});

(async function initPopup() {
  const users = await getStoredBlockedUsers();
  renderBlockedList(users);
  await refreshPageStatus(false);
})();