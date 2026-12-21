from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from django.core.management import call_command

from core.utils import iso
from lessons.models import Lesson


def test_lesson_metrics_report_the_inclusive_observation_window(api):
    call_command('seed_demo', verbosity=0)
    now = datetime(2029, 1, 15, 10, tzinfo=timezone.utc)
    start, end = now - timedelta(days=30), now + timedelta(days=30)
    for lesson_id, when, status in (
        ('l-1', start, 'completed'),
        ('l-2', start - timedelta(seconds=1), 'completed'),
        ('l-3', end, 'confirmed'),
        ('l-4', end + timedelta(seconds=1), 'confirmed'),
    ):
        assert Lesson.objects.filter(id=lesson_id).update(start=when, status=status) == 1

    with patch('django.utils.timezone.now', return_value=now):
        api.login_as('admin@toprepet.ru')
        data = api.get_ok('/admin/metrics')

    assert data['lessonWindow'] == {'from': iso(start), 'to': iso(end)}
    assert data['lessons']['completed'] == 1
    assert data['lessons']['confirmed'] == 1
