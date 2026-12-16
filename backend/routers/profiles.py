import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException

from auth import get_current_user
from supabase_client import supabase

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
