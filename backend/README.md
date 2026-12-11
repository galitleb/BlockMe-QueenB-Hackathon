# BlockMe Backend API

FastAPI server providing REST endpoints for user authentication, reporting abusive profiles, evidence uploads, profile lookup, blocklist management, and abusive text detection.

## Tech Stack & Infrastructure
- **Framework:** FastAPI (Python)
- **Database & Auth:** Supabase (PostgreSQL + Auth + Storage)
- **Cloud Hosting:** Render (, Branch: )

## Local Setup

1. **Navigate to the backend directory and create a virtual environment:**
   

2. **Install dependencies:**
   

3. **Configure environment variables:**
   Copy  to  and fill in your Supabase credentials:
   
   Required variables:
   - 
   - 

4. **Run the server locally:**
   
   The API will be available at  and the interactive Swagger documentation at .

## Project Structure
-  — FastAPI app initialization, CORS configuration, root health check (), and router registration.
-  — Shared Supabase client initialized with the project URL and Service Role Key.
-  —  dependency for verifying Bearer JWT tokens via Supabase Auth.
-  — Endpoints for user profile (), submitted reports (), and personal blocklist management (, , ).
-  — Python dependencies installed by Render during deployment.
-  — Template showing required environment variables.
