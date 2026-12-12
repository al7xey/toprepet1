"""Private staging worker for the photo-load probe; no change to the deployed worker."""
import re
import time
from pathlib import Path
from unittest.mock import patch

from django.conf import settings
from django.core.management import call_command
from django.db import connection

from assistant import photos


def require_isolated_stage():
    private = Path(settings.PRIVATE_MEDIA_ROOT).resolve()
    db = connection.settings_dict
    if not (
        settings.DEBUG
        and settings.ASSISTANT_PHOTO_PROVIDER == 'stub'
        and not settings.GIGACHAT_AUTH_KEY
        and connection.vendor == 'postgresql'
        and (db['HOST'], str(db['PORT']), db['USER'], db['NAME']) == ('127.0.0.1', '55431', 'stage', 'postgres')
        and private.name == 'private'
        and private.parent.parent == (Path.home() / '.local/state/toprepet').resolve()
        and re.fullmatch(r'[0-9a-f]{16}-check\.[A-Za-z0-9]{8}', private.parent.name)
    ):
        raise RuntimeError('Photo probe requires fresh isolated local staging')
    return private


def run():
    private = require_isolated_stage()

    real_solve = photos.solve
    gate = private / 'photo-load-release'

    def delayed_solve(job):
        if not gate.exists():
            # process_one has committed the running state. Hold the first provider call
            # (not a DB transaction) until the probe has exercised foreground requests.
            (private / 'photo-load-running').touch()
            expires = time.monotonic() + 30
            while not gate.exists():
                if time.monotonic() >= expires:
                    raise RuntimeError('Photo load probe did not release its worker')
                time.sleep(0.04)
        time.sleep(0.45)  # Synthetic provider wait; real local decode/solve/publish follows.
        return real_solve(job)

    with patch.object(photos, 'solve', delayed_solve):
        (private / 'photo-load-ready').touch(exist_ok=False)
        call_command('process_photos')
