import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from auth import get_current_user
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api", tags=["Reports"])

COMPLAINT_TYPES = [
    {"id": "harassment", "label": "הטרדה"},
    {"id": "hate", "label": "שנאה"},
    {"id": "threat", "label": "איום"},
    {"id": "sexual_harassment", "label": "הטרדה מינית"},
    {"id": "grooming", "label": "טיפוח קטינים"},
    {"id": "blackmail", "label": "סחיטה"},
    {"id": "self_harm_encouragement", "label": "עידוד לפגיעה עצמית"},
    {"id": "doxxing", "label": "חשיפת פרטים אישיים"},
    {"id": "manipulation", "label": "מניפולציה ושליטה"},
    {"id": "impersonation", "label": "התחזות"},
    {"id": "other", "label": "אחר"},
]

@router.get("/complaint-types")
def get_complaint_types():
    return COMPLAINT_TYPES


class ReportCreate(BaseModel):
    """The body of POST /api/reports."""
    username: str
    platform: Literal["instagram", "tiktok"]
    profile_url: Optional[str] = None
    complaint_type: str
    description: Optional[str] = Field(default=None, max_length=1000)
    is_anonymous: bool = False


def clean_username(username):
    """Remove spaces and a leading "@", and lowercase, so each person is saved once."""
    return username.strip().lstrip("@").lower()


def url_matches_profile(url, platform, username):
    """Check that a profile link points to the same platform and username as the report."""
    path = {"instagram": r"instagram\.com/", "tiktok": r"tiktok\.com/@"}[platform]
    pattern = rf"(https?://)?(www\.)?{path}{re.escape(username)}/?([?#].*)?"
    return re.fullmatch(pattern, url.strip(), re.IGNORECASE) is not None


@router.post("/reports", status_code=status.HTTP_201_CREATED)
def create_report(report: ReportCreate, current_user=Depends(get_current_user)):
    """Create a manual report, and the reported profile if it is new (see POST /api/reports)."""
    username = clean_username(report.username)
    if not re.fullmatch(r"[a-z0-9._]{1,30}", username):
        raise HTTPException(status_code=400, detail="Invalid username")

    if report.complaint_type not in {t["id"] for t in COMPLAINT_TYPES}:
        raise HTTPException(status_code=400, detail="Invalid complaint_type")

    # The link is only checked, not saved: the database builds a clean one from the username.
    if report.profile_url and not url_matches_profile(report.profile_url, report.platform, username):
        raise HTTPException(status_code=400, detail="profile_url does not match username and platform")

    # upsert = create the profile, or return the existing one if it was already reported
    profile = (
        supabase.table("reported_profiles")
        .upsert({"username": username, "platform": report.platform}, on_conflict="username,platform")
        .execute()
    ).data[0]

    created = (
        supabase.table("reports")
        .insert({
            "reporter_id": current_user.id,
            "profile_id": profile["id"],
            "complaint_type": report.complaint_type,
            "description": report.description,
            "is_anonymous": report.is_anonymous,
            "source": "manual",
        })
        .execute()
    ).data[0]

    return {
        "id": created["id"],
        "profile_id": created["profile_id"],
        "created_at": to_utc_iso(created["created_at"]),
    }
