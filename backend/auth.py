from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from supabase_client import supabase

# Extracts the "Authorization: Bearer <token>" header from incoming requests.
# Setting auto_error=False lets us return a custom 401 error message instead of FastAPI's default.
security = HTTPBearer(auto_error=False)


def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security)):
    """
    FastAPI dependency for authenticating the logged-in user:
    Extracts the Bearer token from the request, verifies it with Supabase Auth,
    and returns the user object (or raises 401 Unauthorized if missing/invalid).
    """
    # Ensure the client (web app or Chrome extension) included a token
    if credentials is None or not credentials.credentials:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing authentication token",
        )

    token = credentials.credentials
    try:
        # Validate the JWT token with Supabase Auth and fetch the user record
        user_response = supabase.auth.get_user(token)

        # If no valid user is returned, the token is invalid or expired
        if not user_response or not user_response.user:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired token",
            )

        # Return the authenticated user object for use in route handlers (e.g., current_user.id)
        return user_response.user

    except HTTPException:
        # Re-raise our explicit 401 exceptions without overwriting them
        raise
    except Exception:
        # Catch any unexpected token parsing or verification errors and return 401
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )