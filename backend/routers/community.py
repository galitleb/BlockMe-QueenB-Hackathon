"""Community endpoints: post templates, posts and comments.

See api-contract.md, section 4.7.
"""
from typing import Dict, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel

from auth import get_current_user
from routers.backend2_helpers import check_platform, clean_username, ensure_user_row, get_or_create_profile
from supabase_client import supabase
from utils import to_utc_iso

router = APIRouter(tags=["community"])



# ---------- Post templates ----------
# Temporary examples from the contract. Data 1 will define the final list.
# The templates used by the app (frontend-1).
TEMPLATES = [
    {
        "id": "warning",
        "name": "אזהרה",
        "requires_profile": False,
        "fields": [
            {"key": "summary", "label": "מה קרה", "type": "text", "required": True, "max_length": 500},
        ],
    },
    {
        "id": "share",
        "name": "שיתוף",
        "requires_profile": False,
        "fields": [
            {"key": "summary", "label": "מה קרה", "type": "text", "required": True, "max_length": 500},
        ],
    },
]




# ---------- Comment options ----------
# Must match the CHECK constraint on comments.content in the database (Data 2).

COMMENT_OPTIONS = [
    "את לא לבד",
    "שולחת לך חיזוק",
    "גם לי זה קרה!",
    "תודה על האזהרה",
    "טוב לדעת, אשים לב",
    "ממליצה לחסום את החשבון",
    "תודה ששיתפת",
]


# ---------- Request shapes ----------

class ProfileRef(BaseModel):
    username: str
    platform: str


class NewPost(BaseModel):
    template_type: str
    content: Dict[str, str]
    profile: Optional[ProfileRef] = None
    is_anonymous: bool = False
    

class NewComment(BaseModel):
    content: str
    is_anonymous: bool = False

# ---------- Reading posts from the database ----------

POST_FIELDS = (
    "id, template_type, content, is_anonymous, created_at, "
    "users(username), reported_profiles(id, username, platform), comments(count)"
)


def author_of(row: dict):
    """The author's username, or None when the row is anonymous.
    For anonymous rows we never send the username to the browser."""
    if row.get("is_anonymous"):
        return None
    user = row.get("users") or {}
    return {"username": user.get("username")}


def to_post(row: dict) -> dict:
    """Turn a row from the database into a post, in the shape of the contract."""
    profile = row.get("reported_profiles")
    comments = row.get("comments") or []
    return {
        "id": row["id"],
        "template_type": row["template_type"],
        "content": row["content"],
        "profile": {
            "id": profile["id"],
            "username": profile["username"],
            "platform": profile["platform"],
        } if profile else None,
        "author": author_of(row),
        "is_anonymous": row["is_anonymous"],
        "comments_count": comments[0]["count"] if comments else 0,
        "created_at": to_utc_iso(row["created_at"]),
    }
    

TEMPLATES_BY_ID = {t["id"]: t for t in TEMPLATES}


def validate_content(template: dict, content: Dict[str, str]) -> Dict[str, str]:
    """Check the post's fields against its template.
    Returns only the fields the template defines (anything else is dropped)."""
    clean = {}
    for field in template["fields"]:
        value = (content.get(field["key"]) or "").strip()
        if field["required"] and not value:
            raise HTTPException(status_code=400, detail=f"Missing field: {field['key']}")
        if len(value) > field["max_length"]:
            raise HTTPException(status_code=400, detail=f"Field is too long: {field['key']}")
        if value:
            clean[field["key"]] = value
    return clean
    

COMMENT_FIELDS = "id, content, is_anonymous, created_at, users(username)"


def to_comment(row: dict) -> dict:
    return {
        "id": row["id"],
        "content": row["content"],
        "author": author_of(row),
        "is_anonymous": row["is_anonymous"],
        "created_at": to_utc_iso(row["created_at"]),
    }


def check_post_exists(post_id: int) -> None:
    found = supabase.table("posts").select("id").eq("id", post_id).execute().data
    if not found:
        raise HTTPException(status_code=404, detail="Post not found")
# ---------- Endpoints ----------

@router.get("/api/templates")
def get_templates():
    return TEMPLATES
    



@router.get("/api/comment-options")
def get_comment_options():
    return COMMENT_OPTIONS

    

PAGE_SIZE = 20


@router.get("/api/posts")
def get_posts(
    template: Optional[str] = None,
    page: int = Query(1, ge=1),
    current_user=Depends(get_current_user),
):
    start = (page - 1) * PAGE_SIZE
    query = supabase.table("posts").select(POST_FIELDS)
    if template:
        query = query.eq("template_type", template)

    # Ask for one extra row: if it comes back, there is another page
    rows = query.order("created_at", desc=True).range(start, start + PAGE_SIZE).execute().data
    return {
        "posts": [to_post(r) for r in rows[:PAGE_SIZE]],
        "page": page,
        "has_more": len(rows) > PAGE_SIZE,
    }
    

@router.post("/api/posts", status_code=201)
def create_post(body: NewPost, current_user=Depends(get_current_user)):
    # 1. Check the template and its fields
    template = TEMPLATES_BY_ID.get(body.template_type)
    if not template:
        raise HTTPException(status_code=400, detail="Unknown template")
    content = validate_content(template, body.content)

    if template["requires_profile"] and not body.profile:
        raise HTTPException(status_code=400, detail="This template needs a profile")

    # 2. Find or create the reported profile, if there is one
    profile_id = None
    if body.profile:
        profile = get_or_create_profile(
            clean_username(body.profile.username),
            check_platform(body.profile.platform),
        )
        profile_id = profile["id"]

    # 3. Save the post
    ensure_user_row(current_user)
    created = (
        supabase.table("posts")
        .insert({
            "user_id": current_user.id,  # from the token, never from the body
            "template_type": body.template_type,
            "content": content,
            "profile_id": profile_id,
            "is_anonymous": body.is_anonymous,
        })
        .execute()
        .data[0]
    )

    # 4. Read it back in the same shape as the feed
    row = supabase.table("posts").select(POST_FIELDS).eq("id", created["id"]).execute().data[0]
    return to_post(row)
    

@router.get("/api/posts/{post_id}/comments")
def get_comments(post_id: int, current_user=Depends(get_current_user)):
    check_post_exists(post_id)
    rows = (
        supabase.table("comments")
        .select(COMMENT_FIELDS)
        .eq("post_id", post_id)
        .order("created_at")  # oldest first: comments read like a conversation
        .execute()
        .data
    )
    return [to_comment(r) for r in rows]


@router.post("/api/posts/{post_id}/comments", status_code=201)
def create_comment(post_id: int, body: NewComment, current_user=Depends(get_current_user)):
    if body.content not in COMMENT_OPTIONS:
        raise HTTPException(status_code=400, detail="Comment must be one of the comment options")

    check_post_exists(post_id)
    ensure_user_row(current_user)
    created = (
        supabase.table("comments")
        .insert({
            "post_id": post_id,
            "user_id": current_user.id,
            "content": body.content,
            "is_anonymous": body.is_anonymous,
        })
        .execute()
        .data[0]
    )
    row = supabase.table("comments").select(COMMENT_FIELDS).eq("id", created["id"]).execute().data[0]
    return to_comment(row)