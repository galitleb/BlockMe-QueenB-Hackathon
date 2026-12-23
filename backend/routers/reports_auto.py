"""POST /api/reports/auto: a report sent from the Chrome extension (api-contract 4.3).
(POST /api/detect lives in routers/detect.py on the backend2/detect branch.)
"""
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from auth import get_current_user
from parent_alert import ALERT_SEVERITY, send_parent_alert
from routers.backend2_helpers import check_platform, clean_username, ensure_user_row, get_or_create_profile
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api", tags=["reports from the extension"])


# ---------- POST /api/reports/auto ----------

class AutoReport(BaseModel):
    username: str
    platform: str
    complaint_type: str
    conversation_snippet: str = Field(min_length=1, max_length=2000)
    detection_score: float = Field(ge=0, le=1)
    severity: Optional[int] = Field(default=None, ge=0, le=3)
    model_label: Optional[str] = None
    is_anonymous: bool = False


@router.post("/reports/auto", status_code=201)
def auto_report(body: AutoReport, background: BackgroundTasks, current_user=Depends(get_current_user)):
    known = supabase.table("complaint_types").select("key").eq("key", body.complaint_type).execute().data
    if not known:
        raise HTTPException(status_code=400, detail="Invalid complaint_type")

    ensure_user_row(current_user)
    profile = get_or_create_profile(clean_username(body.username), check_platform(body.platform))
    row = {
        "reporter_id": current_user.id,  # from the token, never from the body
        "profile_id": profile["id"],
        "complaint_type": body.complaint_type,
        "conversation_snippet": body.conversation_snippet,
        "detection_score": body.detection_score,
        "severity": body.severity,
        "model_label": body.model_label,
        "is_anonymous": body.is_anonymous,
        "source": "extension",  # set by the server (contract 4.3)
    }
    if body.severity == ALERT_SEVERITY:
        # Runs only after the response is sent, so the extension doesn't wait for the email
        background.add_task(
            send_parent_alert,
            current_user.id,
            profile["username"],
            body.conversation_snippet,
            body.model_label or body.complaint_type,
        )
    try:
        created = supabase.table("reports").insert(row).execute().data[0]
    except Exception as e:
        # UNIQUE (reporter_id, profile_id, complaint_type)
        if "23505" in str(e) or "duplicate" in str(e).lower():
            # Returned and not raised: raising would cancel the parent email, and this is still a new message
            return JSONResponse(status_code=409, content={"error": "You already reported this profile for this reason"})
        raise
    return {
        "id": created["id"],
        "profile_id": created["profile_id"],
        "created_at": to_utc_iso(created["created_at"]),
    }
