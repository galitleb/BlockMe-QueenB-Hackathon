from fastapi import APIRouter, Depends

from auth import get_current_user

router = APIRouter(prefix="/api", tags=["Profile"])


@router.get("/me")
def get_me(current_user=Depends(get_current_user)):
    """Return the logged-in user's details (see GET /api/me in api-contract.md)."""
    metadata = current_user.user_metadata or {}
    email = current_user.email or ""

    # There is no users table yet, so the username comes from the signup metadata.
    # Fallback: the part of the email before the "@".
    username = metadata.get("username") or email.split("@")[0]

    return {
        "id": current_user.id,
        "username": username.lower(),
        "email": email,
    }
