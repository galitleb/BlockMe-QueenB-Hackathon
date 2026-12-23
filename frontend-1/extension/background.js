// BlockMe background service worker
// כל התקשורת עם השרת ועם Supabase עוברת דרך הקובץ הזה.
// content.js ו-popup.js לא פונים לשרת בעצמם: הם שולחים הודעה לכאן, וכאן מוסיפים את הטוקן.

// The server address. While testing on your Mac use the local one.
// When the server is live on Render, switch to the Render line.
const LOCAL_API_URL = "http://localhost:8000";
const RENDER_API_URL = "https://blockme-queenb-hackathon-server.onrender.com";

const CONFIG = {
  API_URL: RENDER_API_URL, // change to RENDER_API_URL to use the live server
  SUPABASE_URL: "https://zuclegvfrrlxhbbtcryu.supabase.co",
  // מפתח ציבורי (publishable). מותר שיהיה בקוד של התוסף. את המפתח הסודי (service_role) לעולם לא שמים כאן.
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_98iMYKLlkxcYAb4TPMwsfA_ovq32AUk"
};

const SESSION_KEY = "blockme_session";

// Everything saved for the logged-in user. Deleted when she clicks "logout".
const USER_DATA_KEYS = [
  "blockme_blocked_users",
  "blockme_blocked_ids",
  "blockme_reported_users",
  "blockme_reports",
  "blockme_unblocked_users", // from older versions
  "blockme_handled_messages"
];

// Where messages are checked:
// true  = the model server on this Mac (uvicorn service.app:app --port 8000)
// false = the model inside the extension (offscreen.html)
const USE_MODEL_SERVER = false;
const MODEL_SERVER_URL = "http://localhost:8000";

console.log("BlockMe background service worker active");

chrome.runtime.onInstalled.addListener((details) => {
  console.log("BlockMe extension installed/updated");
  // Right after installing, open the login screen in a tab so the user logs in immediately
  if (details.reason === "install") {
    chrome.tabs.create({ url: "popup.html" });
  }
});

// ---------- התחברות (Supabase Auth) ----------

async function getSession() {
  const stored = await chrome.storage.local.get(SESSION_KEY);
  return stored[SESSION_KEY] || null;
}

async function saveSession(data) {
  const session = {
    access_token: data.access_token,
    refresh_token: data.refresh_token,
    // expires_in בשניות. שומרים מתי הטוקן פג
    expires_at: Date.now() + (data.expires_in || 3600) * 1000,
    email: data.user?.email || ""
  };
  await chrome.storage.local.set({ [SESSION_KEY]: session });
  return session;
}

async function supabaseAuth(grantType, body) {
  const response = await fetch(`${CONFIG.SUPABASE_URL}/auth/v1/token?grant_type=${grantType}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: CONFIG.SUPABASE_PUBLISHABLE_KEY
    },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error_description || data.msg || "ההתחברות נכשלה");
  }
  return saveSession(data);
}

async function login(email, password) {
  return supabaseAuth("password", { email, password });
}

// הרשמה: יוצרים חשבון חדש ב-Supabase (אותו חשבון שעובד גם באפליקציה)
async function signup(email, password) {
  const response = await fetch(`${CONFIG.SUPABASE_URL}/auth/v1/signup`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: CONFIG.SUPABASE_PUBLISHABLE_KEY
    },
    body: JSON.stringify({ email, password })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error_description || data.msg || "ההרשמה נכשלה");
  }
  // אם אין צורך באישור במייל, Supabase מחזיר טוקן ואנחנו מחוברים מיד
  if (data.access_token) return { session: await saveSession(data), needsConfirm: false };
  return { session: null, needsConfirm: true };
}

async function logout() {
  await chrome.storage.local.remove(SESSION_KEY);
}

// מחזיר טוקן בתוקף. אם הוא עומד לפוג, מחדשים אותו עם ה-refresh_token
async function getValidToken() {
  const session = await getSession();
  if (!session) return null;
  if (Date.now() < session.expires_at - 60 * 1000) return session.access_token;
  try {
    const renewed = await supabaseAuth("refresh_token", { refresh_token: session.refresh_token });
    return renewed.access_token;
  } catch (_err) {
    await logout();
    return null;
  }
}

// ---------- המודל (רץ במחשב של המשתמשת, בדף המוסתר offscreen.html) ----------

let creatingOffscreen = null;

async function ensureOffscreen() {
  if (!creatingOffscreen) {
    creatingOffscreen = (async () => {
      if (await chrome.offscreen.hasDocument()) return;
      await chrome.offscreen.createDocument({
        url: "offscreen.html",
        reasons: ["WORKERS"],
        justification: "Runs the BlockMe message safety model on this computer"
      });
    })().finally(() => { creatingOffscreen = null; });
  }
  await creatingOffscreen;
}

async function detectLocally(body) {
  try {
    if (USE_MODEL_SERVER) {
      const response = await fetch(`${MODEL_SERVER_URL}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      });
      const data = await response.json();
      return { ok: response.ok, status: response.status, data, error: response.ok ? null : data.error };
    }
    await ensureOffscreen();
    return await chrome.runtime.sendMessage({ target: "offscreen", type: "BLOCKME_DETECT", body });
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

// ---------- קריאה לשרת ----------

// מחזיר תמיד { ok, status, data, error } כדי שהצד השני לא יצטרך לטפל בחריגות
async function callApi(path, method = "GET", body = null) {
  // Messages are checked on this computer, not on the server
  if (path === "/api/detect") return detectLocally(body);

  const token = await getValidToken();
  if (!token) {
    return { ok: false, status: 401, error: "not_logged_in" };
  }
  try {
    const response = await fetch(`${CONFIG.API_URL}${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`
      },
      body: body ? JSON.stringify(body) : undefined
    });
    const data = response.status === 204 ? null : await response.json().catch(() => null);
    if (response.status === 401) await logout();
    return {
      ok: response.ok,
      status: response.status,
      data,
      error: response.ok ? null : data?.error || `HTTP ${response.status}`
    };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

// ---------- הודעות מ-popup.js ומ-content.js ----------

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "BLOCKME_LOGIN") {
    login(message.email, message.password)
      .then((s) => sendResponse({ ok: true, email: s.email }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // התשובה תגיע אחר כך (async)
  }

  if (message.type === "BLOCKME_SIGNUP") {
    signup(message.email, message.password)
      .then((r) => sendResponse({ ok: true, email: r.session?.email || "", needsConfirm: r.needsConfirm }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }

  if (message.type === "BLOCKME_LOGOUT") {
    logout()
      .then(() => chrome.storage.local.remove(USER_DATA_KEYS))
      .then(() => sendResponse({ ok: true }));
    return true;
  }

  if (message.type === "BLOCKME_GET_SESSION") {
    getSession().then((s) => sendResponse({ loggedIn: Boolean(s), email: s?.email || "" }));
    return true;
  }

  if (message.type === "BLOCKME_API") {
    callApi(message.path, message.method, message.body).then(sendResponse);
    return true;
  }
});
