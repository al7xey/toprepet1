from datetime import timedelta

from django.core.management import call_command

from core.utils import iso
from lessons.models import Lesson


def test_cancellations_distinguish_scheduled_start_from_known_cancellation(api):
    call_command('seed_demo', verbosity=0)
    known = Lesson.objects.get(id='l-1')
    known.status = 'cancelled'
    known.cancelled_by = 'tutor'
    known.cancelled_at = known.start - timedelta(minutes=108)
    known.save(update_fields=['status', 'cancelled_by', 'cancelled_at'])

    legacy = Lesson.objects.get(id='l-4')
    legacy.status = 'cancelled'
    legacy.cancelled_by = ''
    legacy.cancelled_at = None
    legacy.save(update_fields=['status', 'cancelled_by', 'cancelled_at'])

    api.login_as('admin@toprepet.ru')
    entries = {item['lessonId']: item for item in api.get_ok('/admin/cancellations')}
    assert entries[known.id]['at'] == iso(known.start)
    assert entries[known.id]['cancelledAt'] == iso(known.cancelled_at)
    assert entries[known.id]['cancelledBy'] == 'tutor'
    assert entries[known.id]['late'] is True
    assert entries[legacy.id]['cancelledBy'] is None
    assert entries[legacy.id]['cancelledAt'] is None
    assert entries[legacy.id]['late'] is None
