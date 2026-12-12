"""Shared external-call guard: real route and queue logic, no network/credentials."""
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from unittest.mock import Mock, call

import pytest
from django.core.management import call_command
from django.db import OperationalError, connection, connections
from django.utils import timezone

from conftest import Api

from . import llm, photos, quota
from .models import PhotoJob


@pytest.fixture
def assistant_world(transactional_db, settings, tmp_path, monkeypatch):
    settings.DEBUG = True
    settings.ASSISTANT_PHOTO_PROVIDER = 'gigachat'
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'
    settings.MEDIA_ROOT = tmp_path / 'public'
    settings.GIGACHAT_AUTH_KEY = 'test-only-not-a-credential'
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 0
    monkeypatch.setattr(llm, '_access_token', Mock(return_value='synthetic-token'))
    adapter = Mock(side_effect=AssertionError('Unexpected provider request'))
    monkeypatch.setattr(llm, '_call', adapter)
    call_command('seed_demo', verbosity=0)
    call_command('seed_study_demo', verbosity=0)
    student, tutor = Api(), Api()
    student.login_as('olga@mail.ru')
    tutor.login_as('ekaterina@toprepet.ru')
    thread = '/assistant/threads/' + student.post_ok('/assistant/threads', status=201)['thread']['id']
    return student, tutor, thread, adapter


def text_reply(student, thread):
    return student.post_ok(thread + '/messages', {'text': 'Как решить уравнение?'})['messages'][1]


def lesson_plan(tutor):
    return tutor.post_ok('/assistant/lesson-plan', {'subject': 'Математика', 'topic': 'Уравнение'})


def post_photo(student, thread, status=202):
    route = thread + '/photo'
    response = student.post(route, {'file': photos.sample_image()}, format='multipart')
    assert response.status_code == status, response.content
    return route + '/' + response.json()['id'] if status == 202 else None


def test_default_zero_blocks_external_work_even_when_key_is_configured(assistant_world):
    student, tutor, thread, adapter = assistant_world
    assert text_reply(student, thread)['source'] == 'rules'
    assert lesson_plan(tutor)['source'] == 'template'
    post_photo(student, thread, status=503)
    llm._access_token.assert_not_called()
    adapter.assert_not_called()


def test_exhausted_total_limits_all_three_scenarios_and_retries_not_cleanup(assistant_world, settings):
    student, tutor, thread, adapter = assistant_world
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 4
    answer = {'choices': [{'message': {'content': 'Решение'}}]}
    adapter.side_effect = [
        answer, answer, {'id': 'synthetic-image'}, llm.LlmUnavailable('Тестовый 401', status=401), {'deleted': True},
    ]
    assert text_reply(student, thread)['source'] == 'gigachat'
    assert lesson_plan(tutor)['source'] == 'gigachat'
    first = post_photo(student, thread)
    assert photos.process_one()
    assert student.get_ok(first)['status'] == 'failed'  # 401 could retry, but no permit remains.
    calls = [args[0].full_url for args, _ in adapter.call_args_list]
    assert calls == [llm.CHAT_URL, llm.CHAT_URL, llm.FILES_URL, llm.CHAT_URL, f'{llm.FILES_URL}/synthetic-image/delete']
    assert llm._access_token.call_args_list == [call(4), call(4), call(), call(15), call()]
    assert text_reply(student, thread)['source'] == 'rules'
    assert lesson_plan(tutor)['source'] == 'template'
    second = post_photo(student, thread)
    assert photos.process_one() and student.get_ok(second)['status'] == 'failed'
    result = student.post_ok(thread + '/messages', {'text': 'Подбери репетитора по химии'})
    assert result['messages'][1]['source'] == 'rules' and result['messages'][1]['tutors']
    guest = Api()
    topics = guest.get_ok('/learn')
    assert topics
    sample = topics[0]
    content = guest.get_ok(f"/learn/{sample['subjectKey']}/{sample['slug']}")
    assert content['body'] and content['quiz']
    assert adapter.call_count == len(calls)


def test_quota_write_failure_uses_fallback_without_outbound_calls(assistant_world, settings, monkeypatch, caplog):
    student, tutor, thread, adapter = assistant_world
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
    bucket = Mock(side_effect=OperationalError('private synthetic database details'))
    # Only the daily provider bucket fails; the separate interactive lock and normal requests still work.
    original = quota.RateLimitBucket.objects.get_or_create

    def broken_provider_reservation(*args, **kwargs):
        key, _ = quota._day_bucket('toprepet.assistant.provider.daily')
        return (bucket if kwargs.get('key') == key else original)(*args, **kwargs)

    monkeypatch.setattr(quota.RateLimitBucket.objects, 'get_or_create', broken_provider_reservation)
    assert text_reply(student, thread)['source'] == 'rules'
    assert lesson_plan(tutor)['source'] == 'template'
    photo = post_photo(student, thread)
    assert photos.process_one() and student.get_ok(photo)['status'] == 'failed'
    assert bucket.call_count == 3
    assert 'provider request not sent' in caplog.text
    assert 'private synthetic database details' not in caplog.text
    llm._access_token.assert_not_called()
    adapter.assert_not_called()


def test_postgres_does_not_overrun_one_budget_with_concurrent_workers(transactional_db, settings):
    if connection.vendor != 'postgresql':
        pytest.skip('Independent connection racing requires PostgreSQL')
    workers = 8
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 3
    start = Barrier(workers)

    def try_reservation():
        try:
            start.wait(timeout=10)
            return quota.reserve_provider_call()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = [pool.submit(try_reservation) for _ in range(workers)]
        assert sum(future.result(timeout=15) for future in futures) == 3
    assert quota.reserve_provider_call() is False


def test_photo_worker_retry_uses_the_same_remnant_as_lesson_plan(assistant_world, settings):
    student, tutor, thread, adapter = assistant_world
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 3
    adapter.side_effect = [
        {'id': 'first-synthetic'},
        llm.LlmUnavailable('Тестовый 503', status=503, retryable=True),
        {'deleted': True},
        {'choices': [{'message': {'content': 'Решение'}}]},
    ]
    job = post_photo(student, thread)
    assert photos.process_one()
    assert student.get_ok(job)['status'] == 'queued'
    # The lesson plan uses the last available permit before the photo job gets retried.
    assert lesson_plan(tutor)['source'] == 'gigachat'
    PhotoJob.objects.filter(pk=job.split('/')[-1]).update(ready_at=timezone.now())
    assert photos.process_one()
    assert student.get_ok(job)['status'] == 'failed'
    assert adapter.call_count == 4  # One upload, two completions attempted, one privacy deletion.
    assert PhotoJob.objects.filter(status='failed').count() == 1


@pytest.mark.django_db
def test_provider_allowance_returns_at_the_next_utc_day(settings, monkeypatch):
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 1
    end = datetime(2031, 1, 16, 23, 59, 59, tzinfo=UTC)
    monkeypatch.setattr(quota.timezone, 'now', lambda: end)
    assert quota.reserve_provider_call()
    assert not quota.reserve_provider_call()
    monkeypatch.setattr(quota.timezone, 'now', lambda: end + timedelta(seconds=1))
    assert quota.reserve_provider_call()
    assert not quota.reserve_provider_call()
