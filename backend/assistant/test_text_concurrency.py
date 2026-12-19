"""Interleave real API requests inside a deterministic local text-provider stub."""

from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier

import pytest
from django.core.management import call_command
from django.db import connection, connections, transaction
from django.utils import timezone

from conftest import Api
from requests_board.models import StudyRequest

from . import llm
from .models import AssistantMessage, AssistantThread, PhotoJob


@pytest.fixture
def conversation(transactional_db):
    call_command('seed_demo', verbosity=0)
    first, second = Api(), Api()
    for client in (first, second):
        client.login_as('olga@mail.ru')
    thread_id = first.post_ok('/assistant/threads', status=201)['thread']['id']
    return first, second, f'/assistant/threads/{thread_id}'


@pytest.mark.parametrize('fallback', [False, True])
def test_delete_wins_over_late_text_response(conversation, monkeypatch, fallback):
    first, second, path = conversation

    def slow(*args, **kwargs):
        assert not connection.in_atomic_block
        second.call('delete', path, status=204)
        if fallback:
            raise llm.LlmUnavailable('synthetic timeout')
        return 'Запоздалый ответ'

    monkeypatch.setattr(llm, 'complete', slow)
    response = first.call('post', path + '/messages', {'text': 'Как решить уравнение?'})
    assert response.status_code == 404 and response.json()['code'] == 'not_found'
    assert not AssistantThread.objects.filter(pk=path.split('/')[-1]).exists()
    assert not AssistantMessage.objects.filter(thread_id=path.split('/')[-1]).exists()


def test_matching_and_confirmed_request_survive_slow_study_answer(conversation, monkeypatch):
    first, second, path = conversation
    before = StudyRequest.objects.count()
    accepted = {}

    def slow(*args, **kwargs):
        assert not connection.in_atomic_block
        matched = second.post_ok(path + '/messages', {'text': 'Подбери репетитора по химии'})
        accepted['title'] = matched['thread']['title']
        accepted['requestId'] = second.post_ok(path + '/request', {'confirm': True}, status=201)['id']
        return 'Запоздалый ответ'

    monkeypatch.setattr(llm, 'complete', slow)
    result = first.post_ok(path + '/messages', {'text': 'Сколько будет два плюс два?'})
    assert result['messages'][1]['text'] == 'Запоздалый ответ'
    for thread in (result['thread'], first.get_ok(path)['thread']):
        assert thread['requestId'] == accepted['requestId']
        assert thread['title'] == accepted['title']
    assert first.post_ok(path + '/request', {'confirm': True})['id'] == accepted['requestId']
    assert StudyRequest.objects.count() == before + 1


def test_overlapping_study_question_can_be_retried_without_duplicate(conversation, monkeypatch):
    first, second, path = conversation
    sent = []
    first_question, second_question = 'Сколько будет два плюс два?', 'А три плюс три?'

    def slow(messages, **kwargs):
        assert not connection.in_atomic_block
        sent.append(messages[-1]['content'])
        if len(sent) == 1:
            response = second.call('post', path + '/messages', {'text': second_question})
            assert response.status_code == 409 and response.json()['code'] == 'study_pending'
            return 'Четыре'
        return 'Шесть'

    monkeypatch.setattr(llm, 'complete', slow)
    first.post_ok(path + '/messages', {'text': first_question})
    second.post_ok(path + '/messages', {'text': second_question})
    assert sent == [first_question, second_question]
    assert [m['text'] for m in first.get_ok(path)['messages'][1:]] == [
        first_question, 'Четыре', second_question, 'Шесть',
    ]


def test_expired_turn_cannot_answer_after_recovery(conversation, monkeypatch):
    first, second, path = conversation
    later = []

    def interrupted(messages, **kwargs):
        later.append(messages[-1]['content'])
        if len(later) == 1:
            later_time = timezone.now() + timedelta(minutes=1)
            with monkeypatch.context() as clock:
                clock.setattr(timezone, 'now', lambda: later_time)
                second.post_ok(path + '/messages', {'text': 'Сколько будет трижды три?'})
            return 'Запоздалый ответ'
        assert len(messages) == 2  # System and the retry, no unfinished study context.
        return 'Девять'

    monkeypatch.setattr(llm, 'complete', interrupted)
    response = first.call('post', path + '/messages', {'text': 'Сколько будет дважды два?'})
    assert response.status_code == 409 and response.json()['code'] == 'study_changed'
    assert [m['text'] for m in first.get_ok(path)['messages'][1:] if m['role'] == 'assistant'] == ['Девять']


def test_concurrent_confirmation_creates_exactly_one_request(conversation):
    if connection.vendor != 'postgresql':
        pytest.skip('row locks need PostgreSQL')
    first, second, path = conversation
    first.post_ok(path + '/messages', {'text': 'Подбери репетитора по химии'})
    before = StudyRequest.objects.count()
    start = Barrier(2)

    def confirm(client):
        try:
            start.wait(timeout=5)
            response = client.call('post', path + '/request', {'confirm': True})
            return response.status_code, response.json()['id']
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(confirm, (first, second)))
    assert sorted(status for status, _ in results) == [200, 201]
    assert {pk for _, pk in results} == {first.get_ok(path)['thread']['requestId']}
    assert StudyRequest.objects.count() == before + 1


def test_delete_retries_instead_of_waiting_for_worker_holding_photo_job(conversation):
    from uuid import uuid4

    if connection.vendor != 'postgresql':
        pytest.skip('row locks need PostgreSQL')
    first, second, path = conversation
    thread = AssistantThread.objects.get(pk=path.split('/')[-1])
    question = thread.messages.create(role='user', text='Фото задания', payload={'photo': True})
    now = timezone.now()
    job = thread.photos.create(question=question, request_id=uuid4(), provider='stub',
                               ready_at=now, expires_at=now + timedelta(minutes=5))

    def remove():
        try:
            return second.call('delete', path)
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=1) as pool:
        with transaction.atomic():
            PhotoJob.objects.select_for_update().get(pk=job.pk)
            response = pool.submit(remove).result(timeout=3)
            assert response.status_code == 409 and response.json()['code'] == 'photo_busy'
    first.call('delete', path, status=204)
    assert not PhotoJob.objects.filter(pk=job.pk).exists()


def test_unanswered_turn_does_not_repeat_in_provider_context(conversation, monkeypatch):
    client, _, path = conversation
    attempts = []

    def interrupted_then_recovered(messages, **kwargs):
        attempts.append(messages)
        if len(attempts) == 1:
            raise llm.LlmUnavailable('local outage')
        return 'Теперь получается.'

    monkeypatch.setattr(llm, 'complete', interrupted_then_recovered)
    value = 'Как складывать дроби?'
    for _ in range(2):
        client.post_ok(path + '/messages', {'text': value})
    assert [m['role'] for m in attempts[-1]] == ['system', 'user']
    assert attempts[-1][-1]['content'] == value
    assert len(client.get_ok(path)['messages']) == 5  # local transcript still includes the failed turn


def test_long_study_context_starts_at_a_complete_turn(conversation, monkeypatch):
    client, _, path = conversation
    prompts = []

    def explanation(messages, **kwargs):
        prompts.append(messages)
        return 'Решение'

    monkeypatch.setattr(llm, 'complete', explanation)
    for i in range(7):
        client.post_ok(path + '/messages', {'text': f'Вопрос {i}'})
    context = prompts[-1][1:-1]
    assert [m['role'] for m in context] == ['user', 'assistant'] * 4
    assert context[0]['content'] == 'Вопрос 2'
