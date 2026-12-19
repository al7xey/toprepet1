"""Loopback-only test server for e2e/assistant-provider-flow.spec.ts. Never imported by Django."""
import io
import json
import os
import re
import sys
import time
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

BACKEND = Path(__file__).resolve().parents[1]
state = Path(os.environ['ASSISTANT_TEST_STATE']).resolve()
if not (
    len(sys.argv) == 2 and re.fullmatch(r'127\.0\.0\.1:[0-9]+', sys.argv[1])
    and os.environ.get('DEBUG') == '1' and os.environ.get('CONTRACT_TESTS') == '1'
    and os.environ.get('DATABASE_URL') == f'sqlite:///{state}/test.sqlite3'
    and (state / 'test.sqlite3').is_file() and not (BACKEND / '.env').exists()
):
    raise SystemExit('Only run via frontend-audit.sh with its temporary local test database.')
os.environ.update(DJANGO_SETTINGS_MODULE='config.settings', GIGACHAT_AUTH_KEY='synthetic-key',
                  ASSISTANT_DAILY_PROVIDER_CALLS='48', ASSISTANT_PHOTO_PROVIDER='disabled')
sys.path.insert(0, str(BACKEND))
import django
django.setup()
from accounts.models import User
from assistant import llm
from django.core.management import call_command

# These two students exist only inside this runner's disposable database.
for email in ('reader-a@example.invalid', 'reader-b@example.invalid'):
    User.objects.create_user(email=email, password='only-for-isolated-browser-test', name='Ученик',
                             role='student', email_verified=True, onboarded=True)

attempted = set()


def transport(req, *, timeout, context):
    """Intercept before the network, after the real request and TLS context are built."""
    if req.full_url == llm.OAUTH_URL:
        assert req.get_header('Authorization') == 'Basic synthetic-key'
        result = {'access_token': 'local-only', 'expires_at': int((time.time() + 1800) * 1000)}
    elif req.full_url == llm.CHAT_URL:
        assert req.get_header('Authorization') == 'Bearer local-only'
        payload = json.loads(req.data)
        assert payload['model'] and payload['messages'][0]['role'] == 'system'
        last = payload['messages'][-1]['content']
        if last.startswith('Повтор:') and last not in attempted:
            attempted.add(last)
            raise HTTPError(req.full_url, 503, 'Local test outage', {}, None)
        response = 'SUBJECT: Математика\n' + f'Ответ стенда: {last}'
        result = {'choices': [{'message': {'content': response}}]}
    else:
        raise AssertionError('Unexpected outgoing request in isolated browser test')
    return io.BytesIO(json.dumps(result).encode())


with patch('urllib.request.urlopen', transport):
    call_command('runserver', sys.argv[1], use_reloader=False)
