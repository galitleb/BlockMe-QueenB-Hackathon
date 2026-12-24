# Block4Me

Block4Me (originally BlockMe) helps people stay safe from abusive messages online. It has two parts that share one account:

- **A web app** (in Hebrew) for reporting abusive Instagram profiles, searching existing reports, and sharing warnings with a community.
- **A Chrome extension** that checks messages in Instagram DMs and warns, hides or blocks when a chat turns harmful.

Built by a team at the QueenB Hackathon, December 2026. It is a prototype, not a finished safety product, and the detection makes mistakes.

> **Content warning:** `detection/` contains example messages with threats, hate, sexual harassment and encouragement of self-harm, in Hebrew. They are synthetic, written to train and test the model.

## What is in this repo

| Folder | What it holds |
|---|---|
| [`frontend-1/`](frontend-1/) | The web app (React + Vite) |
| [`frontend-1/extension/`](frontend-1/extension/) | The Chrome extension |
| [`backend/`](backend/) | The API server (FastAPI) |
| [`data2/`](data2/) | The database schema and search functions (Supabase / Postgres) |
| [`detection/`](detection/) | Our own Hebrew detection model: data, training code and results |
| [`demo/`](demo/) | Demo videos and the project that builds them. The chat in them is staged |
| [`api-contract.md`](api-contract.md) | The API contract between all the parts (in Hebrew) |

## Privacy: where messages go

The extension reads the messages the other side sends in the open Instagram chat. With the default settings:

- **Message text is sent to our server, and from there to OpenAI**, an outside company, to be rated. The sender's username is not added, but personal details written inside a message are sent with it.
- Our server does not save messages that were only checked. What OpenAI keeps depends on its own policy.
- **When a message is reported, part of its text is saved** in our database. The user can report with a button, and a severity 3 message is reported automatically.
- If the user added a parent's email, a report on a severity 3 message also emails that text to the parent, through Brevo.

## Run the web app

```bash
cd frontend-1
npm install
npm run dev
```

Then open http://localhost:5173. It uses the live server and the shared database, so reports you send are really saved.

To run the server yourself, see [`backend/README.md`](backend/README.md).

## Install the extension (for development)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `frontend-1/extension` folder.
3. A login tab opens. Log in with your Block4Me account, or click **אין לך חשבון? להרשמה** to sign up. It is the same account as the web app.

### What it does in an Instagram chat

Each new message gets a severity from the server's `POST /api/detect`:

| Severity | What the user sees |
|---|---|
| 0 | Nothing |
| 1 | Message stays visible, with a ⚠️ tag and a **דווח** (report) button |
| 2 | Message hidden behind a box (**הצג בכל זאת** / **דווח**) + warning banner |
| 3 | The sender is blocked in Block4Me and reported automatically, the chat is hidden, and a window offers to block them on Instagram too |

- **Block list** in the popup, saved on the server. Messages from blocked users are hidden.
- **דווח** sends a report and blocks the sender in Block4Me. Blocking on Instagram itself is always confirmed by the user there.

### Settings in the code

In `background.js`:

- `API_URL` and `DETECTION_API_URL`: the live server by default. Use `LOCAL_API_URL` to test with a server on your computer.
- `USE_SERVER_DETECTION`: `true` checks messages through the server and OpenAI. `false` uses a model inside the extension, which needs model files that are too large for this repo.

The Supabase publishable key in that file is public by design. Never put the secret (service role) key in the extension.

In `content.js`, two testing switches that must be `false` in the real version:

- `TEST_MODE`: every incoming message gets a **דווח** button, without the model.
- `FAKE_MODEL`: a message containing `sev1`/`sev2`/`sev3` (or `בדיקה 1/2/3`) acts as if the model gave that severity.

### Every change needs a new version

Whenever anything in `frontend-1/extension/` changes:

1. Raise `version` in `manifest.json` (last number for a fix, middle number for a new feature). The popup shows it at the bottom (**גרסה**), read from the manifest, so you can tell which build is loaded.
2. Run `npm run pack-extension` in `frontend-1/` to rebuild the zip that the website offers for download.
3. Open `chrome://extensions`, click the reload icon on Block4Me, and refresh the Instagram tab.

### Files

- `manifest.json`: version and permissions (Instagram, the server, Supabase)
- `background.js`: login, sign-up, token refresh, all server calls
- `content.js`: runs on Instagram, finds messages, hides/warns, report button
- `popup.html` / `popup.css` / `popup.js`: the small window: login/sign-up, status, block list
- `offscreen.html` / `offscreen.js` / `lib/`: the optional model inside the extension, off by default
