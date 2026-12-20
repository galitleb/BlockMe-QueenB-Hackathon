import re
from collections import Counter
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException

from auth import get_current_user
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api", tags=["Profiles"])


def reported_profiles_query(columns):
    """Select profiles that have at least one report, without the rejected reports."""
    # "!inner" drops profiles with no reports (for example, profiles that were only blocked)
    return (
        supabase.table("reported_profiles")
        .select(f"{columns}, reports!inner(complaint_type, created_at)")
        .neq("reports.status", "Rejected")
    )


@router.get("/profiles/search")
def search_profiles(
    q: str,
    platform: Optional[Literal["instagram", "tiktok"]] = None,
    current_user=Depends(get_current_user),
):
    """Search reported profiles by username (see GET /api/profiles/search)."""
    term = q.strip().lstrip("@").lower()
    if len(term) < 2:
        raise HTTPException(status_code=400, detail="q must be at least 2 characters")
    if not re.fullmatch(r"[a-z0-9._]+", term):
        return []  # usernames never contain other characters, so nothing can match

    # Part of a name: "dani" finds "dani_123". In a pattern "_" means "any character", so escape it.
    pattern = "%" + term.replace("_", r"\_") + "%"
    rows = reported_profiles_query("id, username, platform").ilike("username", pattern).execute().data

    # Typos, dots and underscores: Data 2's database function finds these profiles
    similar = supabase.rpc("search_profiles", {"search_term": term}).execute().data or []
    found_ids = {row["id"] for row in rows}
    missing_ids = [p["id"] for p in similar if p["id"] not in found_ids]
    if missing_ids:
        rows += reported_profiles_query("id, username, platform").in_("id", missing_ids).execute().data

    results = [
        {
            "id": row["id"],
            "username": row["username"],
            "platform": row["platform"],
            "reports_count": len(row["reports"]),
            "complaint_types": sorted({r["complaint_type"] for r in row["reports"]}),
        }
        for row in rows
        if platform is None or row["platform"] == platform
    ]
    # Exact match first, then the most reported
    results.sort(key=lambda p: (p["username"] != term, -p["reports_count"]))
    return results


@router.get("/profiles/{profile_id}")
def get_profile(profile_id: int, current_user=Depends(get_current_user)):
    """Return the card of one reported profile (see GET /api/profiles/:id)."""
    rows = reported_profiles_query("id, username, platform, profile_url").eq("id", profile_id).execute().data
    if not rows:
        # Same answer for "doesn't exist" and "has no reports", so nobody can learn who was blocked
        raise HTTPException(status_code=404, detail="Profile not found")
    profile = rows[0]

    counts = Counter(report["complaint_type"] for report in profile["reports"])
    dates = sorted(to_utc_iso(report["created_at"]) for report in profile["reports"])

    blocked = (
        supabase.table("user_blocklist")
        .select("profile_id")
        .eq("user_id", current_user.id)
        .eq("profile_id", profile_id)
        .execute()
    ).data

    return {
        "id": profile["id"],
        "username": profile["username"],
        "platform": profile["platform"],
        "profile_url": profile["profile_url"],
        "reports_count": len(profile["reports"]),
        "complaint_types": [{"type": t, "count": n} for t, n in counts.most_common()],
        "first_reported_at": dates[0],
        "last_reported_at": dates[-1],
        "is_blocked_by_me": bool(blocked),
    }
