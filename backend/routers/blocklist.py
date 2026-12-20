"""Backend 2: the user's blocklist (api-contract 4.6).
Used by the extension popup and the app's profile screen.
The service key ignores RLS, so every query filters by current_user.id."""
from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel

from auth import get_current_user
from routers.backend2_helpers import check_platform, clean_username, ensure_user_row, get_or_create_profile
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(prefix="/api/blocklist", tags=["blocklist"])


class BlockRequest(BaseModel):
    username: str
    platform: str = "instagram"


def to_item(profile: dict, created_at) -> dict:
    return {
        "profile_id": profile["id"],
        "username": profile["username"],
        "platform": profile["platform"],
        "created_at": to_utc_iso(created_at),
    }


@router.get("")
def get_blocklist(current_user=Depends(get_current_user)):
    rows = (
        supabase.table("user_blocklist")
        .select("created_at, reported_profiles(id, username, platform)")
        .eq("user_id", current_user.id)
        .order("created_at", desc=True)
        .execute()
        .data
    )
    return [to_item(r["reported_profiles"], r["created_at"]) for r in rows if r.get("reported_profiles")]


@router.post("", status_code=201)
def add_to_blocklist(body: BlockRequest, current_user=Depends(get_current_user)):
    ensure_user_row(current_user)
    profile = get_or_create_profile(clean_username(body.username), check_platform(body.platform))
    exists = (
        supabase.table("user_blocklist")
        .select("profile_id")
        .eq("user_id", current_user.id)
        .eq("profile_id", profile["id"])
        .execute()
        .data
    )
    if exists:
        raise HTTPException(status_code=409, detail="Profile is already blocked")
    row = (
        supabase.table("user_blocklist")
        .insert({"user_id": current_user.id, "profile_id": profile["id"]})
        .execute()
        .data[0]
    )
    return to_item(profile, row["created_at"])


@router.delete("/{profile_id}", status_code=204)
def remove_from_blocklist(profile_id: int, current_user=Depends(get_current_user)):
    deleted = (
        supabase.table("user_blocklist")
        .delete()
        .eq("user_id", current_user.id)
        .eq("profile_id", profile_id)
        .execute()
        .data
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Profile is not in your blocklist")
    return Response(status_code=204)
