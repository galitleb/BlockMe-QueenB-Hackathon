from fastapi import APIRouter, Depends

from auth import get_current_user
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api", tags=["Profile"])


@router.get("/me")
def get_me(current_user=Depends(get_current_user)):
    """Return the logged-in user's details (see GET /api/me in api-contract.md)."""
    email = current_user.email or ""

    # The users table holds the official username. The row is found by the user's UUID.
    rows = supabase.table("users").select("username").eq("id", current_user.id).execute().data
    if rows:
        username = rows[0]["username"]
    else:
        # The database creates the row at signup. If it is missing, use the signup details.
        username = (current_user.user_metadata or {}).get("username") or email.split("@")[0]

    return {
        "id": current_user.id,
        "username": username,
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
