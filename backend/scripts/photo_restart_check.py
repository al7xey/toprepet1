"""Crash a held worker and verify a stock replacement recovers one local stub job."""
import signal
import subprocess
import sys
import time
from datetime import timedelta
from pathlib import Path

from django.test import Client
from django.utils import timezone

from assistant.models import PhotoJob, RemotePhoto
from assistant.photos import sample_image, storage
from scripts.photo_load_worker import require_isolated_stage


def run():
    private = require_isolated_stage()
    manage = [sys.executable, str(Path(__file__).resolve().parents[1] / 'manage.py')]
    client = Client(HTTP_HOST='127.0.0.1', HTTP_ORIGIN='http://127.0.0.1:4417')
    assert client.post('/auth/login', {'email': 'olga@mail.ru', 'password': 'demo'},
                       content_type='application/json').status_code == 200
    response = client.post('/assistant/threads', {}, content_type='application/json')
    assert response.status_code == 201
    thread = response.json()['thread']['id']
    response = client.post(f'/assistant/threads/{thread}/photo', {'file': sample_image()})
    assert response.status_code == 202
    status_url = f'/assistant/threads/{thread}/photo/{response.json()["id"]}'
    assert client.get(status_url).json()['status'] == 'queued'

    with (private.parent / 'worker.log').open('w') as log:
        worker = subprocess.Popen(
            manage + ['shell', '-v0', '-c', 'from scripts.photo_load_worker import run; run()'],
            stdout=log, stderr=subprocess.STDOUT,
        )
        try:
            deadline = time.monotonic() + 8
            while not (private / 'photo-load-running').exists():
                assert worker.poll() is None, 'held worker exited unexpectedly; see worker.log'
                assert time.monotonic() < deadline, 'held worker never reached solve()'
                time.sleep(0.05)
            job = PhotoJob.objects.get()
            original_name = job.photo_name
            assert job.attempts == 1 and job.ready_at > timezone.now()
            assert job.answer_id is None and storage.exists(original_name)
            assert client.get(status_url).json()['status'] == 'running'
        finally:
            # SIGKILL ensures no Python/Django shutdown or finally handlers can finish the job.
            if worker.poll() is None:
                worker.kill()
            worker.wait(timeout=5)
        assert worker.returncode == -signal.SIGKILL

    # A stock replacement must not claim the job while the first lease is still valid.
    def replacement():
        subprocess.run(manage + ['process_photos', '--once'], check=True, timeout=10)

    replacement()
    job.refresh_from_db()
    assert job.status == 'running' and job.attempts == 1 and job.answer_id is None
    assert storage.exists(original_name)

    # Advance only this isolated row's lease deadline (normally 150 s), not job expiry.
    assert PhotoJob.objects.filter(pk=job.pk).update(ready_at=timezone.now() - timedelta(seconds=1)) == 1
    replacement()
    completed = client.get(status_url)
    assert completed.status_code == 200
    result = completed.json()
    assert result['status'] == 'done'
    assert [m['role'] for m in result['messages']] == ['user', 'assistant']
    answer = result['messages'][1]
    assert answer['source'] == 'template' and 'x = 5 − 2 = 3' in answer['text']

    # An additional worker cycle must not publish again; check persisted reply and bytes.
    replacement()
    thread_response = client.get(f'/assistant/threads/{thread}').json()
    assert thread_response['pendingPhotoId'] is None
    assert len(thread_response['messages']) == 3  # greeting, photo, one solution
    assert thread_response['messages'][-1]['id'] == answer['id']
    job.refresh_from_db()
    assert job.status == 'done' and job.attempts == 2 and job.answer_id
    assert job.ready_at is None and job.photo_name == '' and not storage.exists(original_name)
    assert not list((private / 'assistant').glob('*.jpg')) and not RemotePhoto.objects.exists()
    print('PASS: SIGKILL during solve; no early reclaim; resumed on attempt 2; one answer; private photo removed')
