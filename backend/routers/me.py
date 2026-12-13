import re
from datetime import datetime, timezone

from fastapi import APIRouter, Depends

from auth import get_current_user
from supabase_client import supabase

router = APIRouter(prefix="/api", tags=["Profile"])


def to_utc_iso(value):
    """Convert a Postgres timestamp string to ISO 8601 in UTC with a Z suffix."""
    if not value:
        return value
    # Drop fractional seconds: Python 3.9 can't parse every length Postgres returns
    cleaned = re.sub(r"\.\d+", "", value).replace("Z", "+00:00")
    parsed = datetime.fromisoformat(cleaned)
    return parsed.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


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


@router.get("/me/reports")
def get_my_reports(current_user=Depends(get_current_user)):
    """Return the reports the logged-in user sent, newest first (see GET /api/me/reports)."""
    result = (
        supabase.table("reports")
        .select(
            "id, complaint_type, description, is_anonymous, source, created_at, "
            "profile:reported_profiles(id, username, platform), evidence(count)"
        )
        .eq("reporter_id", current_user.id)
        .order("created_at", desc=True)
        .execute()
    )

    reports = []
    for row in result.data or []:
        profile = row.get("profile") or {}
        evidence = row.get("evidence") or []
        reports.append({
            "id": row["id"],
            "profile": {
                "id": profile.get("id"),
                "username": profile.get("username"),
                "platform": profile.get("platform"),
            },
            "complaint_type": row["complaint_type"],
            "description": row.get("description"),
            "is_anonymous": row["is_anonymous"],
            "source": row.get("source"),
            "evidence_count": evidence[0]["count"] if evidence else 0,
            "created_at": to_utc_iso(row["created_at"]),
        })
    return reports
