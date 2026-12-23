"""Render the next UTC quota rollover in the account's time zone."""
from datetime import UTC, datetime, time, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError


def next_answer_label(now, timezone_name):
    reset = datetime.combine(now.astimezone(UTC).date() + timedelta(days=1), time.min, UTC)
    try:
        zone = ZoneInfo(timezone_name or 'UTC')
    except (ValueError, TypeError, ZoneInfoNotFoundError):
        zone = ZoneInfo('UTC')
    local = reset.astimezone(zone)
    return f'{local:%d.%m.%Y в %H:%M} ({zone.key})'
