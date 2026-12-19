import time
from io import StringIO
from unittest.mock import Mock

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError

from . import llm


def test_status_is_local_by_default(settings, monkeypatch):
    settings.GIGACHAT_AUTH_KEY = 'synthetic-only'
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 0
    check = Mock(side_effect=AssertionError('unexpected network'))
    monkeypatch.setattr(llm, 'check_model_access', check)
    output = StringIO()
    call_command('check_gigachat', stdout=output)
    assert 'положительный ASSISTANT_DAILY_PROVIDER_CALLS' in output.getvalue()
    assert 'synthetic-only' not in output.getvalue()
    check.assert_not_called()


def test_live_status_uses_only_oauth_and_the_models_list(settings, monkeypatch):
    settings.GIGACHAT_AUTH_KEY = 'synthetic-only'
    settings.GIGACHAT_MODEL = 'local-model'
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 0
    monkeypatch.setattr(llm, '_token', {'value': '', 'until': 0.0})
    seen = []

    def fixture(request, timeout):
        seen.append((request.get_method(), request.full_url, timeout))
        if request.full_url == llm.OAUTH_URL:
            assert request.headers['Authorization'] == 'Basic synthetic-only'
            return {'access_token': 'local-token', 'expires_at': int(time.time()) + 600}
        assert request.headers['Authorization'] == 'Bearer local-token'
        assert request.data is None
        return {'data': [{'id': 'local-model'}]}

    monkeypatch.setattr(llm, '_call', fixture)
    output = StringIO()
    call_command('check_gigachat', '--live', stdout=output)
    assert seen == [('POST', llm.OAUTH_URL, 8), ('GET', llm.MODELS_URL, 8)]
    assert 'Генерация не запускалась' in output.getvalue()
    for secret in ['synthetic-only', 'local-token']:
        assert secret not in output.getvalue()


@pytest.mark.parametrize('status', (401, 503, None))
def test_error_reports_oauth_stage_without_returning_remote_body(settings, monkeypatch, status):
    settings.GIGACHAT_AUTH_KEY = 'synthetic-only'
    monkeypatch.setattr(llm, '_token', {'value': '', 'until': 0.0})

    def fail(*args, **kwargs):
        raise llm.LlmUnavailable('not-safe-to-print-remote-body', status=status)

    monkeypatch.setattr(llm, '_call', fail)
    with pytest.raises(CommandError, match='OAuth GigaChat') as error:
        call_command('check_gigachat', '--live', stdout=StringIO())
    assert 'not-safe-to-print-remote-body' not in str(error.value)
    if status:
        assert f'HTTP {status}' in str(error.value)


def test_missing_model_reports_config_without_calling_generation(settings, monkeypatch):
    settings.GIGACHAT_AUTH_KEY = 'synthetic-only'
    monkeypatch.setattr(llm, 'check_model_access', lambda: False)
    with pytest.raises(CommandError, match='GIGACHAT_MODEL'):
        call_command('check_gigachat', '--live', stdout=StringIO())


@pytest.mark.parametrize('configured, listed, available', [
    ('GigaChat', 'GigaChat-2', True),
    ('GigaChat-2', 'GigaChat', True),
    ('GigaChat-2-Pro', 'GigaChat-Pro', True),
    ('GigaChat-Pro', 'GigaChat-2-Pro', True),
    ('GigaChat-2-Pro', 'GigaChat-2', False),
])
def test_first_party_model_aliases_accept_only_the_same_tier(settings, monkeypatch, configured, listed, available):
    settings.GIGACHAT_MODEL = configured
    monkeypatch.setattr(llm, '_access_token', lambda timeout: 'local-token')
    monkeypatch.setattr(llm, '_call', lambda request, timeout: {'data': [{'id': listed}]})
    assert llm.check_model_access() is available
