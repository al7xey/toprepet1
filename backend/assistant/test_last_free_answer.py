from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
import pytest
from django.contrib.auth import get_user_model
from django.db import connection,connections
from django.utils import timezone
from conftest import Api
from assistant import llm, quota


def scenario(settings):
    settings.PLUS_PREVIEW=True
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT=100
    user=get_user_model().objects.create_user('s@example.invalid',role='student')
    client=Api();client.force_authenticate(user)
    paths=['/assistant/threads/'+client.post_ok('/assistant/threads',status=201)['thread']['id']+'/messages' for _ in range(2)]
    for _ in range(9):quota.successful_answers(user.pk,timezone.now(),record=True)
    return user,client,paths


@pytest.mark.django_db
def test_last_free_answer_is_shared_across_two_threads_and_failure_remains_retryable(settings,monkeypatch):
    user,client,paths=scenario(settings)
    peer=Api();peer.force_authenticate(user)
    def in_flight(*a,**kw):
        other=peer.call('post',paths[1],{'text':'Как найти площадь прямоугольника?'})
        assert other.status_code==429 and other.json()['code']=='daily_answers'
        raise llm.LlmUnavailable("Технический отказ локального источника")
    monkeypatch.setattr(llm,'complete',in_flight)
    result=client.call('post',paths[0],{'text':'Как найти площадь треугольника?'})
    assert result.status_code == 200
    assert quota.successful_answers(user.pk,timezone.now())==9
    monkeypatch.setattr(llm,'complete',lambda *a,**kw:'Умножьте длину на ширину.')
    peer.post_ok(paths[1],{'text':'Как найти площадь прямоугольника?'})
    assert quota.successful_answers(user.pk,timezone.now())==10
    assert client.call('post',paths[0],{'text':'Что такое площадь?'}).json()['code']=='daily_answers'


@pytest.mark.django_db(transaction=True)
def test_postgres_two_sessions_take_at_most_one_remaining_daily_answer(settings,monkeypatch):
    if connection.vendor!='postgresql':pytest.skip('Requires concurrent PostgreSQL transactions')
    user,_,paths=scenario(settings)
    monkeypatch.setattr(llm,'complete',lambda *a,**kw:'Умножьте длину на ширину.')
    meet=Barrier(2)
    def send(path):
        try:
            api=Api();api.force_authenticate(get_user_model().objects.get(pk=user.pk))
            meet.wait(timeout=10)
            return api.call('post',path,{'text':'Как найти площадь прямоугольника?'}).status_code
        finally:connections.close_all()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(send,paths))==[200,429]
    assert quota.successful_answers(user.pk,timezone.now())==10


def test_rollover_uses_real_utc_window_in_local_time_even_across_year_boundary():
    from datetime import UTC, datetime
    from .answer_window import next_answer_label
    now = datetime(2026, 12, 31, 21, 1, tzinfo=UTC)
    assert next_answer_label(now, 'Europe/Moscow') == '01.01.2027 в 03:00 (Europe/Moscow)'
    assert next_answer_label(now, 'America/New_York') == '31.12.2026 в 19:00 (America/New_York)'
    assert next_answer_label(now, 'invalid') == '01.01.2027 в 00:00 (UTC)'
