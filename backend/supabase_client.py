import os
from supabase import create_client, Client
from dotenv import load_dotenv

# Load environment variables from a local .env file if present (in Render, env vars are injected by the platform)
load_dotenv()

# Retrieve the Supabase project URL and secret service role key
SUPABASE_URL = os.getenv("SUPABASE_URL")
SUPABASE_SERVICE_ROLE_KEY = os.getenv("SUPABASE_SERVICE_ROLE_KEY")

# Fail fast on startup if required credentials are missing
if not SUPABASE_URL or not SUPABASE_SERVICE_ROLE_KEY:
    raise RuntimeError("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables")

# Create a single shared Supabase client instance to be imported across all routers
supabase: Client = create_client(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)