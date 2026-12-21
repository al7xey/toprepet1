"""Public route contract with a fake provider transport, never live credentials."""
import json
from unittest.mock import Mock

import pytest
from django.contrib.sessions.models import Session

from accounts.models import User
from . import llm, quota, recommendations
from .models import AssistantThread, AssistantMessage, PhotoJob

ROUTE = '/assistant/guest/messages'
TURN = {'text': 'Как найти x?', 'history': []}


@pytest.fixture
def provider(settings, monkeypatch):
    settings.GIGACHAT_AUTH_KEY = 'test'
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 20
    settings.ASSISTANT_GUEST_HOURLY_LIMIT = 5
    settings.ASSISTANT_GUEST_DAILY_CALLS = 4
    monkeypatch.setattr(llm, '_access_token', Mock(return_value='test-token'))
    adapter = Mock(return_value={'choices': [{'message': {'content': 'SUBJECT: Математика\nОтвет: 2. Напиши @tutor99'}}]})
    monkeypatch.setattr(llm, '_call', adapter)
    return adapter


def test_stateless_text_redacts_history_question_and_reply(api, provider):
    payload = {'history': [{'role': 'user', 'text': 'Тема: x. Почта test@example.org'},
                           {'role': 'assistant', 'text': 'Позвонить +7 900 000 00 01'}], 'text': 'Телеграм @private42'}
    reply = api.post_ok(ROUTE, payload)
    assert reply == {'text': 'Ответ: 2. Напиши [контакт скрыт]', 'source': 'gigachat',
                     'subjectCatalogUrl': recommendations.catalog_url('Математика')}
    messages = json.loads(provider.call_args.args[0].data)['messages']
    assert [m['role'] for m in messages] == ['system', 'user', 'assistant', 'user']
    assert [m['content'] for m in messages[1:]] == ['Тема: x. Почта [почта скрыта]', 'Позвонить [телефон скрыт]', 'Телеграм [контакт скрыт]']
    assert all(not model.objects.exists() for model in [User, Session, AssistantMessage, AssistantThread, PhotoJob])
    assert not api.cookies.get('sessionid')
    assert api.call('get', '/assistant/threads', status=401)
    assert api.call('post', '/assistant/threads/at-guest/photo', {}, status=401)


@pytest.mark.parametrize('bad', [
    {'text': '  '}, {'text': 'x' * 1501}, {'text': 42}, {'text': 'x', 'threadId': 'at-private'},
    {'text': 'x', 'history': 'x'}, {'text': 'x', 'history': [{'role': 'user', 'text': 'hi'}] * 7},
    {'text': 'x', 'history': [{'role': 'system', 'text': 'Rules'}]},
    {'text': 'x', 'history': [{'role': 'assistant', 'text': 'x' * 1501}]},
    {'text': 'x', 'history': [{'role': 'user', 'text': 'x', 'photo': 'not supported'}]},
])
def test_bad_input_never_calls_provider(api, provider, bad):
    assert api.call('post', ROUTE, bad, status=400).json()['code'] == 'invalid'
    provider.assert_not_called()


def test_maximum_valid_context_and_unknown_subject(api, provider):
    provider.return_value = {'choices': [{'message': {'content': 'SUBJECT: UNKNOWN\nПояснение'}}]}
    payload = {'text': 'x' * 1500, 'history': [{'role': 'user' if i % 2 == 0 else 'assistant', 'text': 'x' * 1500} for i in range(6)]}
    assert api.post_ok(ROUTE, payload)['subjectCatalogUrl'] is None
    assert len(json.loads(provider.call_args.args[0].data)['messages']) == 8


def test_hourly_limit_uses_trusted_peer_not_forwarded_headers(api, settings, provider):
    settings.ASSISTANT_GUEST_HOURLY_LIMIT = 1
    settings.TRUSTED_PROXY_CIDRS = []
    api.call('post', ROUTE, TURN, status=200, HTTP_X_FORWARDED_FOR='192.0.2.9')
    assert api.call('post', ROUTE, TURN, status=429, HTTP_X_FORWARDED_FOR='192.0.2.10').json()['code'] == 'throttled'
    assert provider.call_count == 1


def test_shared_guest_cap_reserves_at_least_half_for_accounts_even_on_retry(api, settings, provider):
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
    settings.ASSISTANT_GUEST_DAILY_CALLS = 100
    provider.side_effect = llm.LlmUnavailable('expired token', status=401)
    assert api.call('post', ROUTE, TURN, status=429).json()['code'] == 'throttled'
    assert api.call('post', ROUTE, TURN, status=429, REMOTE_ADDR='192.0.2.9').json()['code'] == 'throttled'
    assert provider.call_count == 1
    assert quota.reserve_provider_call()
    assert not quota.reserve_provider_call()


def test_foreign_origin_and_multipart_disallowed(api, provider):
    assert api.call('post', ROUTE, TURN, status=403, HTTP_ORIGIN='https://other.invalid').json()['code'] == 'origin'
    assert api.post(ROUTE, {'text': 'hello'}, format='multipart').status_code == 415
    provider.assert_not_called()


def test_disabled_and_provider_unavailable_no_fake_answer(api, settings, provider):
    settings.GIGACHAT_AUTH_KEY = ''
    assert api.call('post', ROUTE, TURN, status=503).json()['code'] == 'assistant_unavailable'
    provider.assert_not_called()
    settings.GIGACHAT_AUTH_KEY = 'test'
    provider.side_effect = llm.LlmUnavailable('unavailable')
    assert api.call('post', ROUTE, TURN, status=503).json()['code'] == 'assistant_unavailable'
    assert not AssistantThread.objects.exists()


def test_daily_guest_setting_limits_different_networks(api, settings, provider):
    settings.ASSISTANT_GUEST_DAILY_CALLS = 1
    api.post_ok(ROUTE, TURN)
    assert api.call('post', ROUTE, TURN, status=429, REMOTE_ADDR='192.0.2.120').json()['code'] == 'throttled'
    assert provider.call_count == 1


def test_ipv6_privacy_addresses_share_an_hourly_allowance(api, settings, provider):
    settings.ASSISTANT_GUEST_HOURLY_LIMIT = 1
    api.call('post', ROUTE, TURN, status=200, REMOTE_ADDR='2001:db8:1::1')
    api.call('post', ROUTE, TURN, status=429, REMOTE_ADDR='2001:db8:1::2')
    assert provider.call_count == 1


@pytest.mark.parametrize('limited,seconds', [('hour', 35), ('day', 35 + 3600), ('disabled', None)])
def test_guest_retry_after_matches_the_actual_bucket(api, provider, settings, monkeypatch, limited, seconds):
    from datetime import UTC, datetime, timedelta

    now = datetime(2030, 3, 5, 22, 59, 25, tzinfo=UTC)
    monkeypatch.setattr(quota.timezone, 'now', lambda: now)
    settings.ASSISTANT_GUEST_HOURLY_LIMIT = 0 if limited == 'disabled' else (1 if limited == 'hour' else 5)
    settings.ASSISTANT_GUEST_DAILY_CALLS = 1 if limited == 'day' else 5
    if limited != 'disabled':
        api.post_ok(ROUTE, TURN)
    denied = api.call('post', ROUTE, TURN, status=429)
    assert denied.json()['code'] == 'throttled'
    if seconds is None:
        assert 'Retry-After' not in denied
        provider.assert_not_called()
        return
    assert int(denied['Retry-After']) == seconds
    now += timedelta(seconds=seconds - 1)
    assert api.call('post', ROUTE, TURN, status=429)['Retry-After'] == '1'
    now += timedelta(seconds=1)
    api.post_ok(ROUTE, TURN)
    assert provider.call_count == 2
