"""One query-time rule for the catalog and new contacts, never for chat history."""
from datetime import timedelta

from django.conf import settings
from django.db.models import Q
from django.utils import timezone

from .demo import demo_tutor_ids
from .models import Tutor, TutorPlacement


def simulating_subscription():
    return settings.TESTING and settings.DEBUG and settings.PLACEMENT_MODE == 'simulation'


def reachable_tutors():
    tutors = Tutor.objects.filter(user__is_active=True).exclude(user__role='admin')
    return tutors if settings.DEBUG or settings.TESTING else tutors.exclude(pk__in=demo_tutor_ids())


def visible_tutors(*, at=None):
    published = reachable_tutors().filter(status='published', owner_paused=False)
    if settings.PRO_SANDBOX:
        return published.exclude(pro_access__link_only=True)
    if not simulating_subscription():
        # No trial clock on launch, even for migrated profiles with expired test data.
        return published
    now = at or timezone.now()
    # Existing rows have no term until the owner sets a rollout policy.
    # An expired term is never deleted or treated as an unconfigured one.
    return published.filter(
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
    if not simulating_subscription() or tutor.status != 'published':
        return
    now = timezone.now()
    TutorPlacement.objects.get_or_create(
        tutor=tutor,
        defaults={'trial_started_at': now, 'trial_ends_at': now + timedelta(days=30)},
    )


def readable_tutors():
    if not settings.PRO_SANDBOX:
        return visible_tutors()
    return reachable_tutors().filter(status='published', owner_paused=False)


def contactable_tutors(student):
    if not settings.PRO_SANDBOX or not getattr(student, 'is_authenticated', False):
        return visible_tutors()
    from chats.models import Conversation
    from requests_board.models import RequestResponse
    contacted = Conversation.objects.filter(student=student, messages__isnull=False)
    proposals = RequestResponse.objects.filter(request__student=student, status__in=['sent', 'accepted'])
    return readable_tutors().exclude(user=student).filter(
        ~Q(pro_access__link_only=True) | Q(pk__in=contacted.values('tutor_id'))
        | Q(pk__in=proposals.values('tutor_id'))
    )
