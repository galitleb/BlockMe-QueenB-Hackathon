# Block4Me web app

The web app (React + Vite, in Hebrew): report a profile, search reports, community posts and a personal profile. The Chrome extension is in [`extension/`](extension/).

## Run it

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Runs the app and reloads on every change |
| `npm run build` | Builds the app into `dist/` |
| `npm run lint` | Checks the code style |
| `npm run pack-extension` | Rebuilds `public/blockme-extension.zip`, the extension the site offers for download |

The server address is `API_BASE_URL` in `src/api.js`. It points to the live server.

More about the project, privacy and the extension: [main README](../README.md).
