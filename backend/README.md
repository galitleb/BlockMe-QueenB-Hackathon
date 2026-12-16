# BlockMe Backend API

FastAPI server for BlockMe: user profile, reporting abusive profiles, evidence uploads and profile search.
This folder is the **Backend 1** part of the project. The full API spec is in [`api-contract.md`](../api-contract.md).

## Tech stack
- **Framework:** FastAPI (Python 3.9+)
- **Database, auth and file storage:** Supabase (PostgreSQL, Supabase Auth, Supabase Storage)
- **Hosting:** Render, deployed from the `main` branch

> **Branches:** work happens on `backend1`. Don't push straight to `main`: Render deploys from it automatically.
> Open a pull request from `backend1` into `main` when a change is ready to go live.

## Local setup

1. **Create a virtual environment and install dependencies:**
   ```bash
   cd backend
   python3 -m venv venv
   source venv/bin/activate
   pip install -r requirements.txt
   ```

2. **Set environment variables:** copy `.env.example` to `.env` and fill in your Supabase values:
   ```bash
   cp .env.example .env
   ```
   | Variable | Where to find it |
   |---|---|
   | `SUPABASE_URL` | Supabase → Project Settings → API |
   | `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API Keys (secret key, never commit it) |

   On Render these are set as environment variables in the service settings, not from a file.

3. **Run the server:**
   ```bash
   uvicorn main:app --reload
   ```
   - API: http://localhost:8000
   - Interactive docs (Swagger): http://localhost:8000/docs

## Endpoints

All endpoints start with `/api`. Logged-in endpoints need the header `Authorization: Bearer <token>`,
where the token comes from Supabase Auth on the frontend. 🔓 = no login needed.

| Endpoint | What it does | Status |
|---|---|---|
| `GET /` 🔓 | Health check | ✅ Done |
| `GET /api/complaint-types` 🔓 | List of complaint types (`id` + Hebrew `label`) | ✅ Done |
| `GET /api/me` | The logged-in user's `id`, `username`, `email` | ✅ Done |
| `GET /api/me/reports` | Reports the logged-in user sent, newest first | ✅ Done |
| `POST /api/reports` | Send a manual report (creates the reported profile if it is new) | ✅ Done |
| `POST /api/reports/:id/evidence` | Upload a png/jpeg screenshot (up to 5MB) to your own report | ✅ Done |
| `GET /api/profiles/search` | Search reported profiles by username (`q`, optional `platform`) | ✅ Done |
| `GET /api/profiles/:id` | Reported profile card: report counts, dates, blocked by me | ✅ Done |

The blocklist (`GET /api/blocklist`), auto reports from the extension, detection and community endpoints belong to **Backend 2**.

### Errors
Every error comes back in the same shape, as the contract requires:
```json
{ "error": "Short message explaining what went wrong" }
```
`401` = missing or invalid token, `400` = invalid request. See the contract for the full list.

## Project structure
```
backend/
├── main.py              # App setup, CORS, error format, health check, router registration
├── auth.py              # get_current_user: checks the Bearer token with Supabase Auth
├── supabase_client.py   # Shared Supabase client (URL + service role key from env)
├── utils.py             # to_utc_iso: dates in the format the contract requires
├── routers/
│   ├── reports.py       # GET /api/complaint-types, POST /api/reports, POST /api/reports/:id/evidence
│   ├── me.py            # GET /api/me, GET /api/me/reports
│   └── profiles.py      # GET /api/profiles/search, GET /api/profiles/:id
├── requirements.txt     # Python dependencies (Render installs these on deploy)
└── .env.example         # Template for the required environment variables
```

### Adding a new endpoint
1. Add it to the right router in `routers/` (or create a new router file and register it in `main.py` with `app.include_router(...)`).
2. For logged-in endpoints, add `current_user=Depends(get_current_user)`. The user id is `current_user.id`. Never take `user_id` from the request body.
3. Match the request and response shape in `api-contract.md` exactly.

## Database (Supabase)
Tables used by this backend: `users`, `reports`, `reported_profiles`, `evidence`, `user_blocklist` (read only).
- `users.id` and `reports.reporter_id` are the Supabase Auth user id (uuid).
- The server uses the service role key, so every query must filter by the logged-in user where needed (for example `reporter_id = current_user.id`).
- Search and the profile card count every report except those with status `Rejected`.
- Similar names (typos, dots, underscores) come from Data 2's `search_profiles` database function. It currently returns only profiles with a `Verified` report.
- Screenshots are saved in the private `evidence` bucket. The table keeps the file path, and the API returns a link that works for one hour.

## Testing locally
Without a token, logged-in endpoints should return `401`:
```bash
curl -i http://localhost:8000/api/me
```
With a real login, first get a token for a Supabase test user (create one in Supabase → Authentication → Users), then:
```bash
curl -H "Authorization: Bearer <access_token>" http://localhost:8000/api/me
curl -H "Authorization: Bearer <access_token>" http://localhost:8000/api/me/reports
```
You can also click **Authorize** in http://localhost:8000/docs, paste the token and try each endpoint there.
