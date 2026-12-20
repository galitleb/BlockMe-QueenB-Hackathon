"""Helpers for the Backend 2 routers (blocklist, extension).
Kept in their own file so Backend 1's files stay untouched."""
from fastapi import HTTPException

from supabase_client import supabase

PLATFORMS = {"instagram", "tiktok"}


def clean_username(raw: str) -> str:
    """'@Dani_123 ' -> 'dani_123' (contract: lowercase, no @)."""
    name = (raw or "").strip().lstrip("@").lower()
    if not name or len(name) > 60:
        raise HTTPException(status_code=400, detail="Invalid username")
    return name


def check_platform(platform: str) -> str:
    platform = (platform or "").strip().lower()
    if platform not in PLATFORMS:
        raise HTTPException(status_code=400, detail="Invalid platform")
    return platform


def get_or_create_profile(username: str, platform: str) -> dict:
    """The reported_profiles row for (username, platform), created if it is new."""
    found = (
        supabase.table("reported_profiles")
        .select("*")
        .eq("username", username)
        .eq("platform", platform)
        .limit(1)
        .execute()
    )
    if found.data:
        return found.data[0]
    return (
        supabase.table("reported_profiles")
        .insert({"username": username, "platform": platform})
        .execute()
        .data[0]
    )


def ensure_user_row(current_user) -> None:
    """reports and user_blocklist point at users(id), so the logged-in user needs a row there.
    If it is missing (a user who never opened the app), create one with a username from the email."""
    found = supabase.table("users").select("id").eq("id", current_user.id).limit(1).execute().data
    if found:
        return
    base = (getattr(current_user, "email", None) or "user").split("@")[0].lower()
    username, n = base, 1
    while supabase.table("users").select("id").eq("username", username).execute().data:
        n += 1
        username = f"{base}{n}"
    supabase.table("users").insert({"id": current_user.id, "username": username}).execute()
