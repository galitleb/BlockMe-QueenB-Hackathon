"""Community endpoints: post templates, posts and comments.

See api-contract.md, section 4.7.
"""
from fastapi import APIRouter

router = APIRouter()



# ---------- Post templates ----------
# Temporary examples from the contract. Data 1 will define the final list.

TEMPLATES = [
    {
        "id": "me_too",
        "name": "גם לי זה קרה עם המשתמש הזה",
        "requires_profile": True,
        "fields": [
            {"key": "what_happened", "label": "מה קרה", "type": "text", "required": True, "max_length": 300},
        ],
    },
    {
        "id": "warning",
        "name": "אזהרה",
        "requires_profile": True,
        "fields": [
            {"key": "warning", "label": "ממה להיזהר", "type": "text", "required": True, "max_length": 300},
        ],
    },
    {
        "id": "question",
        "name": "שאלה",
        "requires_profile": False,
        "fields": [
            {"key": "question", "label": "השאלה שלי", "type": "text", "required": True, "max_length": 300},
        ],
    },
]



# ---------- Endpoints ----------

@router.get("/api/templates")
def get_templates():
    return TEMPLATES