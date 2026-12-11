'''# BlockMe Backend API

FastAPI server providing REST endpoints for user authentication, reporting abusive profiles, evidence uploads, profile lookup, blocklist management, and abusive text detection.

## Tech Stack & Infrastructure
- **Framework:** FastAPI (Python)
- **Database & Auth:** Supabase (PostgreSQL + Auth + Storage)
- **Cloud Hosting:** Render (\`Root Directory: backend\`, Branch: \`main\`)

## Local Setup

1. **Navigate to the backend directory and create a virtual environment:**
   \`\`\`bash
   cd backend
   python3 -m venv venv
   source venv/bin/activate
   \`\`\`

2. **Install dependencies:**
   \`\`\`bash
   pip install -r requirements.txt
   \`\`\`

3. **Configure environment variables:**
   Copy \`.env.example\` to \`.env\` and fill in your Supabase credentials:
   \`\`\`bash
   cp .env.example .env
   \`\`\`
   Required variables:
   - \`SUPABASE_URL\`
   - \`SUPABASE_SERVICE_ROLE_KEY\`

4. **Run the server locally:**
   \`\`\`bash
   uvicorn main:app --reload
   \`\`\`
   The API will be available at \`http://127.0.0.1:8000\` and the interactive Swagger documentation at \`http://127.0.0.1:8000/docs\`.

## Project Structure
- \`main.py\` — FastAPI app initialization, CORS configuration, root health check (\`GET /\`), and router registration.
- \`supabase_client.py\` — Shared Supabase client initialized with the project URL and Service Role Key.
- \`auth.py\` — \`get_current_user\` dependency for verifying Bearer JWT tokens via Supabase Auth.
- \`routers/profile.py\` — Endpoints for user profile (\`GET /api/me\`), submitted reports (\`GET /api/me/reports\`), and personal blocklist management (\`GET /api/me/blocklist\`, \`POST /api/blocklist\`, \`DELETE /api/blocklist/{profile_id}\`).
- \`requirements.txt\` — Python dependencies installed by Render during deployment.
- \`.env.example\` — Template showing required environment variables.
''')