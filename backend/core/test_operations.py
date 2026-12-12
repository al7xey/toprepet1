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


@pytest.fixture
def local_monitor(tmp_path, settings, monkeypatch):
    """Run the actual command against a fresh state file, without any outgoing requests."""
    settings.DEBUG = True
    settings.ASSISTANT_PHOTO_PROVIDER = 'stub'
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    state = tmp_path / 'alerts.json'
    window = tmp_path / 'access.log'
    disk = type('Disk', (), {'free': 75, 'total': 100})()
    monkeypatch.setattr(check_operations.shutil, 'disk_usage', lambda _: disk)

    def poll(*, lines=(), free=75, forbidden=()):
        disk.free = free
        window.write_text('\n'.join(lines))
        output = StringIO()
        call_command('check_operations', state=state, access_window=window, stdout=output)
        raw = output.getvalue()
        assert not any(term in raw or term in state.read_text() for term in forbidden)
        event = json.loads(raw)
        assert json.loads(state.read_text()) == event['active']
        return event

    return poll


@pytest.mark.django_db(transaction=True)
def test_stopped_photo_worker_alerts_then_recovers_once(local_monitor, settings):
    settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS = 900
    student = User.objects.create_user('ops-photo@example.invalid', role='student')
    thread = AssistantThread.objects.create(user=student)
    start = timezone.now()
    with patch.object(timezone, 'now', return_value=start) as clock:
        call_command('process_photos', once=True)
        job = enqueue(thread, sample_image(), 'synthetic-caption', uuid4())
        forbidden = [student.email, student.pk, thread.pk, job.pk, str(job.request_id), job.photo_name, 'synthetic-caption']
        for seconds in (60, 120, 180, 240, 300):
            clock.return_value = start + timedelta(seconds=seconds)
            if seconds == 60:
                # A second question expires while the worker is down. Jobs can still clean it up.
                settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS = 80
                second = AssistantThread.objects.create(user=student)
                enqueue(second, sample_image(), '', uuid4())
                settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS = 900
            call_command('run_jobs', stdout=StringIO())  # Scheduler stays healthy.
            event = local_monitor(forbidden=forbidden)
            metrics = event['metrics']
            assert metrics['jobs_age_s'] == 0
            assert metrics['backlog'] == (2 if seconds <= 120 else 1)
            assert metrics['oldest_s'] == metrics['photo_worker_age_s'] == seconds
            assert event['open'] == (['backlog', 'photo_worker_age_s'] if seconds == 240 else [])
        call_command('process_photos', once=True)
        call_command('process_photos', once=True)
        event = local_monitor(forbidden=forbidden)
        assert event['closed'] == ['backlog', 'photo_worker_age_s']
        assert not event['active'] and not local_monitor()['closed']
        assert thread.messages.filter(role='assistant').count() == 1
        assert event['metrics']['backlog'] == 0 and event['metrics']['oldest_s'] is None
        assert second.messages.filter(role='assistant').count() == 1
        assert event['metrics']['completed_1h'] == 2
        assert event['metrics']['mean_total_s_1h'] == 210  # (300 + 120) / 2
        assert event['metrics']['failed_fraction_1h'] == 0.5


@pytest.mark.django_db(transaction=True)
def test_two_missed_job_intervals_while_worker_is_healthy(local_monitor):
    start = timezone.now()
    with patch.object(timezone, 'now', return_value=start) as clock:
        call_command('run_jobs', stdout=StringIO())
        student = User.objects.create_user('ops-scheduled@example.invalid', role='student')
        req = StudyRequest.objects.create(student=student, subject='Math', goal='A', description='Synthetic',
                                          expires_at=start + timedelta(seconds=50))
        for seconds in (60, 120, 180):
            clock.return_value = start + timedelta(seconds=seconds)
            call_command('process_photos', once=True)
            event = local_monitor()
            assert event['metrics']['photo_worker_age_s'] == 0
            assert event['metrics']['jobs_age_s'] == seconds
            assert event['open'] == (['jobs_age_s'] if seconds == 120 else [])
        req.refresh_from_db()
        assert req.status == 'open'
        call_command('run_jobs', stdout=StringIO())
        req.refresh_from_db()
        assert req.status == 'expired'
        assert local_monitor()['closed'] == ['jobs_age_s']
        assert not local_monitor()['closed']


@pytest.mark.django_db
def test_one_aggregate_event_per_burst_and_no_private_input(local_monitor):
    for name in ('jobs', 'photo'):
        ProcessPulse.objects.create(name=name, at=timezone.now())
    marker = 'c' * 32
    forbidden = [marker, 'synthetic-secret', 'private.jpg', 'private-caption']
    errors = [f'TR_ACCESS 503 2.150 {marker}'] * 3
    lines = [*errors, '/reset?token=synthetic-secret', 'private.jpg private-caption']
    alerts = ['api_5xx', 'api_delay', 'disk']
    event = local_monitor(lines=lines, free=9, forbidden=forbidden)
    assert event['open'] == alerts
    assert event['metrics']['responses'] == event['metrics']['errors_5xx'] == 3
    assert event['metrics']['p95_ms'] == 2150
    repeat = local_monitor(lines=lines, free=9, forbidden=forbidden)
    assert repeat['active'] == alerts and not repeat['open'] and not repeat['closed']
    recovered = local_monitor(lines=['TR_ACCESS 200 2.000 -'], free=10, forbidden=forbidden)
    assert recovered['closed'] == alerts and not recovered['active']
    assert not local_monitor()['closed']


@pytest.mark.django_db
def test_unobserved_minute_does_not_close_or_reopen_api_incidents(local_monitor):
    for name in ('jobs', 'photo'):
        ProcessPulse.objects.create(name=name, at=timezone.now())
    assert local_monitor()['active'] == []  # Quiet startup isn't a failure.
    errors = ['TR_ACCESS 503 2.150 -'] * 3
    alerts = ['api_5xx', 'api_delay']
    assert local_monitor(lines=errors)['open'] == alerts
    for lines in ([], ['unknown synthetic-secret'], errors):
        result = local_monitor(lines=lines, forbidden=['synthetic-secret'])
        assert result['active'] == alerts
        assert not result['open'] and not result['closed']
    assert local_monitor(lines=['TR_ACCESS 200 0.1 -'])['closed'] == alerts
    assert not local_monitor()['closed']


@pytest.mark.django_db
def test_missing_log_and_omitted_probes_do_not_claim_recovery(tmp_path, monkeypatch, settings):
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    monkeypatch.setattr(check_operations.shutil, 'disk_usage', lambda _: type('Disk', (), {'free': 75, 'total': 100})())
    for name in ('jobs', 'photo'):
        ProcessPulse.objects.create(name=name, at=timezone.now())
    state = tmp_path / 'alerts.json'
    window = tmp_path / 'secret-log-path'
    state.write_text(json.dumps(['api_5xx', 'api_delay', 'homepage', 'health', 'ready']))

    def poll(**kwargs):
        out = StringIO()
        call_command('check_operations', state=state, stdout=out, **kwargs)
        assert window.name not in out.getvalue() + state.read_text()
        return json.loads(out.getvalue())

    missing = poll(access_window=window)
    assert missing['open'] == ['access_window'] and not missing['closed']
    skipped = poll()
    assert not skipped['open'] and not skipped['closed']
    window.write_text('TR_ACCESS 200 0.10 -')
    assert poll(access_window=window)['closed'] == ['access_window', 'api_5xx', 'api_delay']
    monkeypatch.setattr(check_operations, 'probe', lambda origin, path: True)
    healthy = poll(frontend='https://front.invalid', api='https://api.invalid')
    assert healthy['closed'] == ['health', 'homepage', 'ready']
    assert not healthy['active']
