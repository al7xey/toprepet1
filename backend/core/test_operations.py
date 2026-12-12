import json
from datetime import timedelta
from io import StringIO
from unittest.mock import patch
from uuid import uuid4

import pytest
from django.core.management import call_command
from django.db import OperationalError
from django.utils import timezone

from accounts.models import User
from assistant.models import AssistantThread
from assistant.photos import enqueue, sample_image
from core.management.commands import check_operations
from core.models import ProcessPulse
from core.operations import access_metrics, probe, sample, transitions
from requests_board.models import StudyRequest


def test_cutoffs_and_no_duplicate_alerts():
    data = {'jobs_age_s': 119, 'photo_worker_age_s': 209, 'database': True}
    assert transitions(data, set())['open'] == []
    data.update(jobs_age_s=120, photo_worker_age_s=210)
    events = transitions(data, set())
    assert events['open'] == ['jobs_age_s', 'photo_worker_age_s']
    assert transitions(data, set(events['active']))['open'] == []
    assert not transitions({'database': False}, set(events['active']))['closed']
    assert transitions(dict(data, photo_worker_age_s=0, jobs_age_s=0), set(events['active']))['closed'] == events['open']


def test_aggregates_do_not_include_an_access_record():
    logs = ['TR_ACCESS 503 0.1 ' + 'c' * 32] * 3 + ['TR_ACCESS 200 2.150 -', '/login?token=hidden']
    metrics = access_metrics(logs)
    assert metrics == {'responses': 4, 'errors_5xx': 3, 'p95_ms': 2150}
    assert transitions(dict(metrics, jobs_age_s=0, photo_worker_age_s=5), set())['open'] == ['api_5xx', 'api_delay']


@pytest.mark.parametrize('bad', ['http://example.invalid', 'https://x:y@example.invalid', 'https://example.invalid/path'])
def test_probes_require_origin(bad):
    with pytest.raises(ValueError):
        probe(bad, '/ready')


def test_health_and_readiness_independent(client):
    with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('private')):
        assert client.get('/health').status_code == 200
        assert client.get('/ready').status_code == 503


@pytest.mark.django_db(transaction=True)
def test_monitor_full_cycle(tmp_path, settings, monkeypatch):
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    settings.ASSISTANT_PHOTO_PROVIDER = 'stub'
    settings.DEBUG = True
    monkeypatch.setattr(check_operations.shutil, 'disk_usage', lambda _: type('Disk', (), {'free': 75, 'total': 100})())
    state = tmp_path / 'alerts.json'
    student = User.objects.create_user('ops@example.invalid', role='student')
    req = StudyRequest.objects.create(student=student, subject='Math', goal='A', description='Synthetic',
                                      expires_at=timezone.now() - timedelta(seconds=1))
    thread = AssistantThread.objects.create(user=student)
    enqueue(thread, sample_image(), '', uuid4())
    assert sample(timezone.now())['backlog'] == 1

    def report():
        output = StringIO()
        call_command('check_operations', state=state, stdout=output)
        assert 'example.invalid' not in output.getvalue() and 'private' not in output.getvalue()
        return json.loads(output.getvalue())

    assert report()['open'] == ['jobs_age_s', 'photo_worker_age_s']
    assert report()['open'] == []
    call_command('process_photos', once=True)
    call_command('run_jobs')
    req.refresh_from_db()
    assert req.status == 'expired'
    result = report()
    assert result['closed'] == ['jobs_age_s', 'photo_worker_age_s']
    assert result['metrics']['backlog'] == 0
    assert result['metrics']['completed_1h'] == 1
    assert result['metrics']['failed_fraction_1h'] == 0
    assert thread.messages.filter(role='assistant').count() == 1
    monkeypatch.setattr(check_operations, 'sample', lambda _: (_ for _ in ()).throw(OperationalError('private')))
    assert report()['open'] == ['database']
    assert report()['open'] == []
    with patch.object(check_operations.shutil, 'disk_usage', side_effect=FileNotFoundError):
        assert report()['open'] == ['volume']
    assert ProcessPulse.objects.get(name='jobs').at


@pytest.mark.django_db
def test_failed_job_never_reports_success():
    with patch('lessons.management.commands.run_jobs.run_all', side_effect=RuntimeError('test')):
        with pytest.raises(RuntimeError):
            call_command('run_jobs')
    assert not ProcessPulse.objects.exists()
