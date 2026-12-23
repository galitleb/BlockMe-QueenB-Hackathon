import logging
import re
from typing import Literal, Optional
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field

from auth import get_current_user
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api", tags=["Reports"])
logger = logging.getLogger("uvicorn.error")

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


EVIDENCE_BUCKET = "evidence"
MAX_FILE_SIZE = 5 * 1024 * 1024  # 5MB
SIGNED_URL_SECONDS = 60 * 60  # 1 hour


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


@router.delete("/reports/{report_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_report(report_id: int, current_user=Depends(get_current_user)):
    """Delete one of the user's own reports and its screenshots (see DELETE /api/reports/:id)."""
    # Read the file paths first: deleting the report also deletes its evidence rows
    files = supabase.table("evidence").select("file_url").eq("report_id", report_id).execute().data
    deleted = (
        supabase.table("reports")
        .delete()
        .eq("id", report_id)
        .eq("reporter_id", current_user.id)
        .execute()
        .data
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Report not found")

    if files:
        try:
            supabase.storage.from_(EVIDENCE_BUCKET).remove([f["file_url"] for f in files])
        except Exception:
            # The report is already gone, so this is not an error for the user
            logger.exception("Could not remove the evidence files of report %s", report_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


def detect_image_type(content):
    """Return "png" or "jpeg" by the file's first bytes, or None. A file name can lie."""
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if content.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    return None


@router.post("/reports/{report_id}/evidence", status_code=status.HTTP_201_CREATED)
def upload_evidence(report_id: int, file: UploadFile = File(...), current_user=Depends(get_current_user)):
    """Attach a screenshot to one of the user's own reports (see POST /api/reports/:id/evidence)."""
    found = supabase.table("reports").select("id, reporter_id").eq("id", report_id).execute().data
    if not found:
        raise HTTPException(status_code=404, detail="Report not found")
    if found[0]["reporter_id"] != current_user.id:
        raise HTTPException(status_code=403, detail="This report belongs to another user")

    # Read one byte more than allowed: enough to know the file is too big
    content = file.file.read(MAX_FILE_SIZE + 1)
    if len(content) > MAX_FILE_SIZE:
        raise HTTPException(status_code=400, detail="File is larger than 5MB")
    image_type = detect_image_type(content)
    if image_type is None:
        raise HTTPException(status_code=400, detail="File must be a png or jpeg image")

    # A random name, so files never overwrite each other
    path = f"{report_id}/{uuid4()}.{image_type}"
    bucket = supabase.storage.from_(EVIDENCE_BUCKET)
    bucket.upload(path, content, {"content-type": f"image/{image_type}"})

    try:
        # The table keeps the path. The link is temporary, so it is created on each request.
        evidence = supabase.table("evidence").insert({"report_id": report_id, "file_url": path}).execute().data[0]
    except Exception:
        bucket.remove([path])  # don't leave a file that no report points to
        raise

    return {
        "id": evidence["id"],
        "report_id": evidence["report_id"],
        "file_url": bucket.create_signed_url(path, SIGNED_URL_SECONDS)["signedURL"],
        "created_at": to_utc_iso(evidence["created_at"]),
    }
