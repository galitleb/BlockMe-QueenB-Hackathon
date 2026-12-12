from fastapi import APIRouter, Depends, HTTPException, status

from auth import get_current_user
from supabase_client import supabase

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
