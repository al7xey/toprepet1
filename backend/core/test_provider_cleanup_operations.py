"""Private monitoring evidence for provider cleanup; no external API calls."""
import json
from datetime import datetime, timedelta, timezone
from io import StringIO

import pytest
from django.core.management import call_command
from django.db import OperationalError

from assistant import llm, photos, quota
from assistant.models import RemotePhoto
from core.management.commands import check_operations
from core.models import ProcessPulse


@pytest.fixture
def monitor(tmp_path, settings, monkeypatch):
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    monkeypatch.setattr(check_operations.shutil, 'disk_usage', lambda _: type('Disk', (), {'free': 75, 'total': 100})())
    state = tmp_path / 'alerts.json'

    def report():
        output = StringIO()
        call_command('check_operations', state=state, stdout=output)
        assert 'only-private-provider-file-id' not in output.getvalue() + state.read_text()
        return json.loads(output.getvalue())

    return report


@pytest.mark.django_db
def test_operator_sees_fifth_cleanup_failure_during_retry_delay_and_confirmed_recovery(monitor, settings, monkeypatch, caplog):
    settings.ASSISTANT_PHOTO_PROVIDER = 'gigachat'
    monkeypatch.setattr(llm, 'enabled', lambda: True)
    now = datetime(2026, 12, 12, 12, tzinfo=timezone.utc)
    monkeypatch.setattr(check_operations.timezone, 'now', lambda: now)
    ProcessPulse.objects.bulk_create([ProcessPulse(name=name, at=now) for name in ('jobs', 'photo')])
    record = RemotePhoto.objects.create(file_id='only-private-provider-file-id', delete_after=now, failures=4)

    assert photos.available() and not monitor()['open']

    def failed(_):
        raise llm.LlmUnavailable('simulated delete refusal')

    monkeypatch.setattr(llm, 'delete_image', failed)
    photos.remove_remote(record.pk)
    record.refresh_from_db()
    assert record.delete_after > now and not photos.available()

    notice = monitor()
    assert notice['metrics']['remote_overdue'] == 0
    assert notice['metrics']['remote_cleanup_stalled'] == 1
    assert notice['open'] == ['remote_cleanup'] and monitor()['open'] == []
    assert record.pk not in caplog.text

    monkeypatch.setattr(llm, 'delete_image', lambda _: None)
    photos.remove_remote(record.pk)  # Simulated provider confirmation; not a local override.
    assert photos.available() and monitor()['closed'] == ['remote_cleanup']
    assert monitor()['closed'] == []


@pytest.mark.django_db
def test_unknown_outcome_signal_survives_db_loss_and_daily_rollover_does_not_confirm_cleanup(monitor, monkeypatch):
    now = datetime(2026, 12, 12, 23, 59, tzinfo=timezone.utc)
    monkeypatch.setattr(check_operations.timezone, 'now', lambda: now)
    ProcessPulse.objects.bulk_create([ProcessPulse(name=name, at=now) for name in ('jobs', 'photo')])
    assert not monitor()['open']

    quota.note_unknown_upload()
    quota.note_unknown_upload()
    notice = monitor()
    assert notice['metrics']['remote_unknown_uploads_today'] == 2
    assert notice['open'] == ['remote_unknown_uploads_today'] and monitor()['open'] == []

    def db_unavailable(_):
        raise OperationalError('only-private-provider-file-id')

    with monkeypatch.context() as patch:
        patch.setattr(check_operations, 'sample', db_unavailable)
        notice = monitor()
        assert notice['open'] == ['database'] and not notice['closed']
        assert 'remote_unknown_uploads_today' in notice['active']

    # Only the daily observation bucket rolled over. Known cleanup debt still blocks uploads.
    now += timedelta(minutes=2)
    ProcessPulse.objects.all().update(at=now)
    RemotePhoto.objects.create(file_id='only-private-provider-file-id', delete_after=now, failures=5)
    notice = monitor()
    assert notice['metrics']['remote_unknown_uploads_today'] == 0
    assert notice['closed'] == ['database', 'remote_unknown_uploads_today']
    assert notice['active'] == notice['open'] == ['remote_cleanup']
