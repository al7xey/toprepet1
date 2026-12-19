"""Contract checks against the documented GigaChat wire format, without network calls."""
import io
import json
from urllib.parse import parse_qs
from uuid import UUID

import pytest

from . import llm


@pytest.mark.parametrize('expires_multiplier', [1, 1000], ids=['seconds', 'milliseconds'])
def test_oauth_and_chat_contract_accept_both_expiry_units(settings, monkeypatch, expires_multiplier):
    settings.GIGACHAT_AUTH_KEY = 'synthetic-only'
    settings.GIGACHAT_SCOPE = 'GIGACHAT_API_PERS'
    settings.GIGACHAT_MODEL = 'GigaChat-2'
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
    tick = [1_800_000_000.0]
    monkeypatch.setattr(llm.time, 'time', lambda: tick[0])
    monkeypatch.setattr(llm, '_token', {'value': '', 'until': 0.0})
    monkeypatch.setattr(llm.quota, 'reserve_provider_call', lambda **_: True)
    monkeypatch.setattr(llm.quota, 'lock_interactive', lambda: 'test-lease')
    monkeypatch.setattr(llm.quota, 'unlock_interactive', lambda lease: None)

    messages = [{'role': 'system', 'content': 'Решение по шагам'}, {'role': 'user', 'content': 'Сколько будет 2 + 2?'}]
    seen = []

    def fixture(request, *, timeout, context):
        assert request.get_method() == 'POST'
        assert request.get_header('Accept') == 'application/json'
        assert context.check_hostname
        seen.append(request.full_url)
        if request.full_url == 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth':
            assert request.get_header('Authorization') == 'Basic synthetic-only'
            assert request.get_header('Content-type') == 'application/x-www-form-urlencoded'
            assert UUID(request.get_header('Rquid')).version == 4
            assert parse_qs(request.data) == {b'scope': [b'GIGACHAT_API_PERS']}
            assert timeout == 4
            response = {'access_token': 'local-token', 'expires_at': int(tick[0] + 1800) * expires_multiplier}
        else:
            assert request.full_url == 'https://api.giga.chat/v1/chat/completions'
            assert request.get_header('Authorization') == 'Bearer local-token'
            assert request.get_header('Content-type') == 'application/json'
            assert json.loads(request.data) == {'model': 'GigaChat-2', 'messages': messages,
                                                'max_tokens': 500, 'temperature': 0.4}
            assert timeout == 8
            response = {'choices': [{'message': {'content': '  Ответ: 4.  '}}]}
        return io.BytesIO(json.dumps(response, ensure_ascii=False).encode('utf-8'))

    monkeypatch.setattr(llm.urllib.request, 'urlopen', fixture)
    for _ in range(2):
        assert llm.complete(messages) == 'Ответ: 4.'
        tick[0] += 120
    assert seen == [llm.OAUTH_URL, llm.CHAT_URL, llm.CHAT_URL]
    tick[0] += 1800
    assert llm.complete(messages) == 'Ответ: 4.'
    assert seen[-2:] == [llm.OAUTH_URL, llm.CHAT_URL]


@pytest.mark.parametrize('expires_at', ['nan', 'inf', -1, None])
def test_oauth_does_not_cache_token_with_invalid_expiry(monkeypatch, expires_at):
    monkeypatch.setattr(llm, '_token', {'value': '', 'until': 0.0})
    monkeypatch.setattr(llm, '_call', lambda *_: {'access_token': 'local-token', 'expires_at': expires_at})
    with pytest.raises(llm.LlmUnavailable, match='Некорректный срок токена'):
        llm._access_token()
    assert not llm._token['value']
