# BlockMe Chrome extension

Hides harmful messages in Instagram DMs, lets the user report and block, and saves everything to the BlockMe server so it shows in the app.

## Install (for development)

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose this folder.
3. A login tab opens. Log in with your BlockMe account, or click **אין לך חשבון? להרשמה** to sign up. It is the same account as the app.

## Every change needs a new version

Whenever anything in `frontend-1/extension/` changes:

1. Raise `version` in `manifest.json` (last number for a fix, middle number for a new feature). The popup shows it at the bottom (**גרסה**), read from the manifest, so you can tell which build is loaded.
2. Run `npm run pack-extension` in `frontend-1/` to rebuild the zip that the website offers for download.
3. Open `chrome://extensions`, click the reload icon on Block4Me, and refresh the Instagram tab.

## Which server it talks to

In `background.js`:

```js
API_URL: LOCAL_API_URL, // http://localhost:8000 while testing
```

Change it to `RENDER_API_URL` when the server is live. The Supabase publishable key in that file is public by design. Never put the secret (service role) key in the extension.

## What it does in an Instagram chat

The model (through the server's `POST /api/detect`) gives each new message a severity:

| Severity | What the user sees |
|---|---|
| 0 | Nothing |
| 1 | Message stays visible, with a ⚠️ tag and a **דווח** button |
| 2 | Message hidden behind a box (**הצג בכל זאת** / **דווח**) + warning banner |
| 3 | Hidden + banner, the user is blocked automatically, and a window offers to block them on Instagram too |

Other features:

- **Block list** in the popup, saved on the server (`GET/POST/DELETE /api/blocklist`). Messages from blocked users are hidden.
- **דווח** sends `POST /api/reports/auto` (source `extension`) and adds the user to the block list. After reporting, the whole chat with that user is hidden, and a window asks **לחסום גם באינסטגרם?**. Yes opens their profile with Instagram's own Block window. The user confirms it there herself.

## Server endpoints used

All calls go through `background.js`, which adds the login token (`Authorization: Bearer ...`).

- `POST /api/detect`
- `POST /api/reports/auto`
- `GET /api/blocklist`, `POST /api/blocklist`, `DELETE /api/blocklist/{profile_id}`

Login and sign-up go straight to Supabase Auth.

## Testing switches (top of `content.js`)

Both must be `false` in the real version.

- `TEST_MODE`: every incoming message gets a **דווח** button, without the model. Use it to test reporting.
- `FAKE_MODEL`: a message containing `sev1`/`sev2`/`sev3` (or `בדיקה 1/2/3`) acts as if the model gave that severity. Use it to test the severity rules without the model.

## Files

- `manifest.json`: permissions (Instagram, the server, Supabase)
- `background.js`: login, sign-up, token refresh, all server calls
- `content.js`: runs on Instagram, finds messages, hides/warns, report button
- `popup.html` / `popup.css` / `popup.js`: the small window: login/sign-up, status, block list
