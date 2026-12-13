"""Conservative cross-process limits for external model work, not a currency estimate."""
import logging
from datetime import UTC, datetime, timedelta
from uuid import uuid4

from django.conf import settings
from django.db import DatabaseError, transaction
from django.db.models import F
from django.utils import timezone
from django.utils.crypto import salted_hmac

from core.models import RateLimitBucket

log = logging.getLogger(__name__)


def _day_bucket(label):
    day = timezone.now().date()  # Django stores now in UTC.
    key = salted_hmac(label, day.isoformat(), algorithm='sha256').hexdigest()
    return key, datetime.combine(day + timedelta(days=1), datetime.min.time(), UTC)


def reserve_account_turn(user_id) -> bool:
    """One budget per account across text and photo, independent of stored history."""
    limit = settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT
    if limit <= 0:
        return False
    hour = timezone.now().replace(minute=0, second=0, microsecond=0)
    key = salted_hmac('toprepet.assistant.account.hourly', f'{user_id}:{hour.isoformat()}', algorithm='sha256').hexdigest()
    RateLimitBucket.objects.get_or_create(key=key, defaults={'expires_at': hour + timedelta(hours=1)})
    return bool(RateLimitBucket.objects.filter(pk=key, hits__lt=limit).update(hits=F('hits') + 1))


def reserve_provider_call() -> bool:
    limit = settings.ASSISTANT_DAILY_PROVIDER_CALLS
    if limit <= 0:
        return False
    key, until = _day_bucket('toprepet.assistant.provider.daily')
    try:
        # Keep a failed write from poisoning the caller's transaction; do not make a paid
        # request if the shared allowance could not be reserved, even on a transient error.
        with transaction.atomic():
            RateLimitBucket.objects.get_or_create(key=key, defaults={'expires_at': until})
            return bool(RateLimitBucket.objects.filter(pk=key, hits__lt=limit).update(hits=F('hits') + 1))
    except DatabaseError:
        log.warning('External AI quota reservation unavailable; provider request not sent')
        return False


def note_unknown_upload():
    key, until = _day_bucket('toprepet.assistant.provider.unknown-upload')
    RateLimitBucket.objects.get_or_create(key=key, defaults={'expires_at': until})
    RateLimitBucket.objects.filter(pk=key).update(hits=F('hits') + 1)


def unknown_uploads_today():
    key, _ = _day_bucket('toprepet.assistant.provider.unknown-upload')
    return RateLimitBucket.objects.filter(pk=key).values_list('hits', flat=True).first() or 0


def lock_interactive():
    """One direct model call across web workers; photos use separate worker processes."""
    now = timezone.now()
    key = salted_hmac('toprepet.assistant.provider.lease', 'interactive', algorithm='sha256').hexdigest()
    token = uuid4().int % (2**31 - 1) + 1
    deadline = now + timedelta(seconds=30)  # Matches the web worker timeout; releases sooner in finally.
    _, created = RateLimitBucket.objects.get_or_create(key=key, defaults={'expires_at': deadline, 'hits': token})
    if created or RateLimitBucket.objects.filter(pk=key, expires_at__lte=now).update(expires_at=deadline, hits=token):
        return key, token
    return None


def unlock_interactive(lease):
    key, token = lease
    RateLimitBucket.objects.filter(pk=key, hits=token).update(expires_at=timezone.now())
