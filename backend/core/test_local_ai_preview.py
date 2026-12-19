"""Local launch defaults must not take precedence over backend/.env or opt in production."""
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest


@pytest.mark.parametrize(('debug', 'local_db', 'preview', 'configured', 'expected'), [
    ('1', True, '1', '', [6, 'GigaChat-2-Pro', 'GIGACHAT_API_PERS']),
    ('1', True, '1', 'ASSISTANT_DAILY_PROVIDER_CALLS=0\n', [0, 'GigaChat-2-Pro', 'GIGACHAT_API_PERS']),
    ('1', True, '1', 'ASSISTANT_DAILY_PROVIDER_CALLS=4\nGIGACHAT_MODEL=selected\nGIGACHAT_SCOPE=GIGACHAT_API_B2B\n',
     [4, 'selected', 'GIGACHAT_API_B2B']),
    ('1', True, '0', '', [0, 'GigaChat', 'GIGACHAT_API_PERS']),
    ('1', False, '1', '', [0, 'GigaChat', 'GIGACHAT_API_PERS']),
    ('0', False, '1', '', [0, 'GigaChat', 'GIGACHAT_API_PERS']),
])
def test_local_preview_settings(tmp_path, debug, local_db, preview, configured, expected):
    config = tmp_path / 'config'
    config.mkdir()
    shutil.copyfile(Path(__file__).resolve().parents[1] / 'config/settings.py', config / 'settings.py')
    (tmp_path / '.env').write_text('GIGACHAT_AUTH_KEY=synthetic-local-only\n' + configured, encoding='utf-8')
    env = {k: os.environ[k] for k in ('PATH', 'SYSTEMROOT', 'WINDIR') if k in os.environ}
    env.update(DEBUG=debug, SECRET_KEY='test-only', TOPREPET_LOCAL_AI_PREVIEW=preview,
               DATABASE_URL='sqlite:///toprepet-local-preview.sqlite3' if local_db else 'postgresql://test:test@localhost/test')
    result = subprocess.run([sys.executable, '-c', '''
import json
from config import settings
assert settings.GIGACHAT_AUTH_KEY == 'synthetic-local-only'
print(json.dumps([settings.ASSISTANT_DAILY_PROVIDER_CALLS, settings.GIGACHAT_MODEL, settings.GIGACHAT_SCOPE]))
'''], env=env, cwd=tmp_path, check=True, capture_output=True, text=True)
    assert json.loads(result.stdout) == expected
