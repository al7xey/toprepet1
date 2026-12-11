"""One query-time rule for the catalog and new contacts, never for chat history."""
from datetime import timedelta

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from .models import Tutor, TutorPlacement


def visible_tutors(*, at=None):
    now = at or timezone.now()
    # Existing rows have no term until the owner sets a rollout policy.
    # An expired term is never deleted or treated as an unconfigured one.
    return Tutor.objects.filter(status='published').filter(
        Q(placement__isnull=True)
        | (
            Q(placement__trial_started_at__lte=now)
            & (Q(placement__trial_ends_at__gt=now) | Q(placement__paid_until__gt=now))
        )
    )


def can_receive_new_contacts(tutor, *, at=None):
    return visible_tutors(at=at).filter(pk=tutor.pk).exists()


def start_trial(tutor):
    """Called on first publication, never by a read or a payment."""
    days = settings.PLACEMENT_TRIAL_DAYS
    if tutor.status != 'published' or days <= 0:
        return
    now = timezone.now()
    TutorPlacement.objects.get_or_create(
        tutor=tutor,
        defaults={'trial_started_at': now, 'trial_ends_at': now + timedelta(days=days)},
    )
