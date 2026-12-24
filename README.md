# Block4Me

Block4Me helps people stay safe from abusive messages online. It has two parts that share one account:

- **A web app** (in Hebrew) for reporting abusive Instagram profiles, searching existing reports, and sharing warnings with a community.
- **A Chrome extension** that checks messages in Instagram DMs and warns, hides or blocks when a chat turns harmful.

Built as a prototype at the QueenB Hackathon, December 2026. Detection is automated, so it can miss harmful messages or flag harmless ones. See [what's next](#whats-next).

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
- What OpenAI keeps depends on its own policy.
- **Reports include evidence.** When a message is reported, by the user or automatically at severity 3, an excerpt is stored with the report so it can be reviewed. Messages that aren't reported are not stored on our server.
- If the user added a parent's email, a report on a severity 3 message also emails that text to the parent, through Brevo.

## Run the web app

```bash
cd frontend-1
npm install
npm run dev
```

Then open http://localhost:5173. It connects to the live server, so reports you send are stored in the live database.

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

### Configuration

In `background.js`:

- `API_URL` and `DETECTION_API_URL`: the live server by default. Use `LOCAL_API_URL` to test with a server on your computer.
- `USE_SERVER_DETECTION`: `true` checks messages through the server and OpenAI. `false` uses a model inside the extension, which needs model files that are too large for this repo.

The Supabase publishable key in that file is public by design. Never put the secret (service role) key in the extension.

In `content.js`, two development flags, both off by default:

- `TEST_MODE`: shows a **דווח** button on every incoming message, to test reporting without the model.
- `FAKE_MODEL`: simulates a severity for messages containing `sev1`, `sev2` or `sev3`, to test each response.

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

## What's next

Our team of six designed, built and deployed Block4Me during the QueenB Hackathon. It works end to end: the extension detects a harmful message in a live Instagram chat, responds by severity, files the report and alerts a parent, and the report appears in the web app.

With more time, we would take it further:

| Today | Next |
|---|---|
| The extension works on Instagram | Support more platforms: TikTok, WhatsApp and Telegram |
| A sender is blocked after a harmful message arrives | Suggest blocking suspicious profiles in advance, based on existing reports |
| A Chrome extension for the computer | A mobile app, for protection on the phone too |
