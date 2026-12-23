"""Emails the parent when the extension reports a severity 3 message.

The address is the optional users.parent_email column in Supabase. No address = no email.
Sent through Brevo's web API (https://www.brevo.com), with these settings in .env:
  BREVO_API_KEY       the secret API key
  ALERT_SENDER_EMAIL  the "from" address, must be a verified sender in Brevo
"""
import logging
import os
from html import escape

import httpx
from dotenv import load_dotenv

from supabase_client import supabase

load_dotenv()

BREVO_URL = "https://api.brevo.com/v3/smtp/email"
ALERT_SEVERITY = 3

# The same Hebrew names as in api-contract.md, section 4.1
LABELS_HE = {
    "harassment": "הטרדה",
    "hate": "שנאה",
    "threat": "איום",
    "sexual_harassment": "הטרדה מינית",
    "grooming": "טיפוח קטינים",
    "blackmail": "סחיטה",
    "self_harm_encouragement": "עידוד לפגיעה עצמית",
    "doxxing": "חשיפת פרטים אישיים",
    "manipulation": "מניפולציה ושליטה",
    "impersonation": "התחזות",
    "other": "אחר",
}

logger = logging.getLogger("uvicorn.error")


def build_alert(child: str, sender: str, snippet: str, label: str) -> dict:
    """The subject and text of the email, in Hebrew."""
    cause = LABELS_HE.get(label, LABELS_HE["other"])
    # Escaped, so a message can't add links or HTML to the email
    child_html, sender_html, snippet_html = escape(child), escape(sender), escape(snippet)
    return {
        "subject": "Block4Me: זוהתה הודעה חמורה",
        # <bdi> keeps English usernames from jumping around inside the Hebrew text
        "htmlContent": (
            '<html><body><div dir="rtl" lang="he" style="text-align:right;font-family:Arial,sans-serif;font-size:16px">'
            f"<p>היי! זוהתה הודעה חמורה בצ'אט של <bdi>{child_html}</bdi> עם <bdi>@{sender_html}</bdi>.</p>"
            f'<p>ההודעה "<bdi>{snippet_html}</bdi>" סומנה כ"{cause}".</p>'
            "<p>Block4Me</p></div></body></html>"
        ),
        # For email apps that don't show HTML
        "textContent": (
            f"היי! זוהתה הודעה חמורה בצ'אט של {child} עם @{sender}.\n\n"
            f'ההודעה "{snippet}" סומנה כ"{cause}".\n\n'
            "Block4Me"
        ),
    }


def send_parent_alert(user_id: str, sender: str, snippet: str, label: str) -> None:
    """Runs in the background after the report. A failure here is only logged, so it never
    breaks the report. The log never contains the address or the message."""
    try:
        rows = supabase.table("users").select("username, parent_email").eq("id", user_id).limit(1).execute().data
        parent_email = ((rows[0].get("parent_email") if rows else None) or "").strip()
        if not parent_email:
            return

        api_key = os.getenv("BREVO_API_KEY")
        from_email = os.getenv("ALERT_SENDER_EMAIL")
        if not api_key or not from_email:
            logger.warning("Parent alert not sent: BREVO_API_KEY or ALERT_SENDER_EMAIL is not set")
            return

        response = httpx.post(
            BREVO_URL,
            headers={"api-key": api_key},
            json={
                "sender": {"name": "Block4Me", "email": from_email},
                "to": [{"email": parent_email}],
                **build_alert(rows[0]["username"], sender, snippet, label),
            },
            timeout=10.0,
        )
        if response.is_error:
            logger.error("Parent alert not sent: Brevo returned %s", response.status_code)
    except Exception as error:
        logger.error("Parent alert not sent: %s", type(error).__name__)
