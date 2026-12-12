import json
import os
from pathlib import Path
import subprocess
import sys

import pytest


def read_smtp_config(url):
    env = {**os.environ, 'DEBUG': '1', 'EMAIL_URL': url, 'DJANGO_SETTINGS_MODULE': 'config.settings'}
    code = """
import json
from django.core.mail import get_connection

smtp = get_connection()
print(json.dumps([smtp.host, smtp.port, smtp.use_tls, smtp.use_ssl]))
"""
    return subprocess.run(
        [sys.executable, '-c', code],
        cwd=Path(__file__).resolve().parents[1],
        env=env,
        capture_output=True,
        text=True,
        check=False,
        timeout=15,
    )


@pytest.mark.parametrize(('url', 'expected'), [
    ('smtp://mail.example.invalid', ['mail.example.invalid', 587, True, False]),
    ('smtps://mail.example.invalid', ['mail.example.invalid', 465, False, True]),
    ('smtps://mail.example.invalid:2465', ['mail.example.invalid', 2465, False, True]),
])
def test_smtp_transport_defaults_and_explicit_port(url, expected):
    result = read_smtp_config(url)
    assert result.returncode == 0, result.stderr
    assert json.loads(result.stdout) == expected


@pytest.mark.parametrize('url', [
    'http://user:example-secret@mail.example.invalid',
    'smtp://user:example-secret@mail.example.invalid:not-a-port',
    'smtp://user:example-secret@mail.example.invalid:0',
    'smtps://',
])
def test_invalid_email_url_does_not_log_credentials(url):
    result = read_smtp_config(url)
    assert result.returncode != 0
    assert 'EMAIL_URL must use smtp:// or smtps://' in result.stderr
    assert 'example-secret' not in result.stderr
