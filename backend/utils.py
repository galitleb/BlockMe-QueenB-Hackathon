import re
from datetime import datetime, timezone


def to_utc_iso(value):
    """Convert a Postgres timestamp string to ISO 8601 in UTC with a Z suffix."""
    if not value:
        return value
    # Drop fractional seconds: Python 3.9 can't parse every length Postgres returns
    cleaned = re.sub(r"\.\d+", "", value).replace("Z", "+00:00")
    parsed = datetime.fromisoformat(cleaned)
    return parsed.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
