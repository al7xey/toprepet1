from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from unittest.mock import Mock
from uuid import uuid4

import pytest
from django.core.files.base import ContentFile
from django.core.management import call_command
from django.db import connection, connections, transaction
from django.utils import timezone
from PIL import Image

from conftest import Api

from . import llm, photos
from .models import AssistantMessage, PhotoJob, RemotePhoto


@pytest.fixture
def student(transactional_db, settings, tmp_path, monkeypatch):
    settings.DEBUG = True
    settings.ASSISTANT_PHOTO_PROVIDER = 'stub'
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'
    settings.MEDIA_ROOT = tmp_path / 'public'
    monkeypatch.setattr(llm, '_call', Mock(side_effect=AssertionError('Unexpected provider request')))
    call_command('seed_demo', verbosity=0)
    client = Api()
    client.login_as('olga@mail.ru')
    client.thread = '/assistant/threads/' + client.post_ok('/assistant/threads', status=201)['thread']['id']
    client.photo = client.thread + '/photo'
    return client


def submit(client, image=None, key=None, expected=202, caption=''):
    response = client.post(client.photo, {'file': image or photos.sample_image(), 'text': caption},
                           format='multipart', HTTP_IDEMPOTENCY_KEY=str(key or uuid4()))
    assert response.status_code == expected, response.content
    if expected == 202:
        assert set(response.json()) == {'id'}
        return client.photo + '/' + response.json()['id']


def blank():
    buf = BytesIO()
    exif = Image.Exif()
    exif[315] = 'private-tag'
    Image.new('RGB', (40, 50), 'white').save(buf, 'JPEG', exif=exif)
    return ContentFile(buf.getvalue(), name='original.jpg')


def test_round_trip_restart_and_privacy(student, settings):
    key = uuid4()
    path = submit(student, key=key)
    assert submit(student, key=key) == path
    submit(student, expected=409)
    assert student.get_ok(student.thread)['pendingPhotoId'] == path.split('/')[-1]
    assert student.get_ok(path)['status'] == 'queued'
    local = Path(photos.storage.path(PhotoJob.objects.get().photo_name))
    assert local.is_relative_to(settings.PRIVATE_MEDIA_ROOT) and local.exists()
    assert local.stat().st_mode & 0o777 == 0o600
    with pytest.raises(ValueError):
        photos.storage.url(local.name)
    assert Api().get(path).status_code == 401
    other = Api()
    other.login_as('irina.demo@mail.ru')
    assert other.get(path).status_code == 404
    tutor = Api()
    tutor.login_as('ekaterina@toprepet.ru')
    assert tutor.get(path).status_code == 403
    call_command('process_photos', once=True)
    result = student.get_ok(path)
    assert result['status'] == 'done' and '5 − 2 = 3' in result['messages'][1]['text']
    assert not local.exists() and not settings.MEDIA_ROOT.exists()
    assert other.get(path).status_code == 404
    assert submit(student, key=key) == path
    assert not photos.process_one()
    assert len(student.get_ok(student.thread)['messages']) == 3
    assert not list(local.parent.iterdir())


def test_unreadable_metadata_expiry_and_delete(student):
    path = submit(student, blank())
    job = PhotoJob.objects.get()
    with photos.storage.open(job.photo_name) as file:
        assert b'private-tag' not in file.read()
    assert 'original' not in job.photo_name
    assert photos.process_one()
    assert 'Переснимите' in student.get_ok(path)['messages'][1]['text']
    submit(student)
    job = PhotoJob.objects.get(status='queued')
    student.delete(student.thread)
    assert not photos.storage.exists(job.photo_name)
    assert not photos.process_one()


def test_expiration_removes_temporary_photo_and_handles_orphans(student, settings):
    path = submit(student)
    job = PhotoJob.objects.get()
    PhotoJob.objects.update(expires_at=timezone.now())
    assert photos.process_one()
    assert student.get_ok(path)['status'] == 'failed'
    assert not photos.storage.exists(job.photo_name)
    settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS = 0
    orphan = photos.storage.save('assistant/interrupted.jpg', blank())
    call_command('process_photos', cleanup_only=True)
    assert not photos.storage.exists(orphan)


def test_user_cap_and_global_attempt_cap(student, settings):
    settings.ASSISTANT_PHOTO_HOURLY_LIMIT = 2
    settings.ASSISTANT_PHOTO_DAILY_BUDGET = 1
    submit(student)
    assert photos.process_one()
    path = submit(student)
    assert photos.process_one()
    assert student.get_ok(path)['status'] == 'failed'
    assert PhotoJob.objects.get(status='failed').attempts == 0
    submit(student, expected=429)
    assert not list((settings.PRIVATE_MEDIA_ROOT / 'assistant').glob('*.jpg'))


def test_restart_fences_outdated_worker(student):
    path = submit(student)
    abandoned = photos.claim()
    assert student.get_ok(path)['status'] == 'running'
    assert photos.claim() is None
    PhotoJob.objects.update(ready_at=timezone.now())
    new = photos.claim()
    photos.publish(abandoned, 'stale')
    photos.publish(new, 'accepted')
    photos.publish(new, 'duplicate')
    assert student.get_ok(path)['messages'][1]['text'] == 'accepted'
    assert AssistantMessage.objects.count() == 3


@pytest.fixture
def provider(student, settings, monkeypatch):
    settings.ASSISTANT_PHOTO_PROVIDER = 'gigachat'
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, 'upload_image', Mock(return_value='img'))
    monkeypatch.setattr(llm, 'delete_image', Mock())
    monkeypatch.setattr(llm, 'complete', Mock(return_value='UNREADABLE'))
    return student


def test_no_io_in_web_or_transaction_no_tutor_data(provider):
    client = provider
    client.post_ok(client.thread + '/messages', {'text': 'Подбери репетитора по химии для 9 класса'})
    path = submit(client, caption='Помоги с задачей')
    llm.complete.assert_not_called()
    llm.upload_image.assert_not_called()

    def reply(messages, **kwargs):
        assert not connection.in_atomic_block
        assert len(messages) == 2 and messages[-1] == {'role': 'user', 'content': 'Помоги с задачей', 'attachments': ['img']}
        return 'UNREADABLE'

    llm.complete.side_effect = reply
    assert photos.process_one()
    assert student_reply(client, path) == photos.UNREADABLE
    llm.delete_image.assert_called_once_with('img')
    assert not RemotePhoto.objects.exists()


def student_reply(client, path):
    return client.get_ok(path)['messages'][1]['text']


def test_timeout_bounded_and_cleanup_retried(provider):
    path = submit(provider)
    llm.complete.side_effect = llm.LlmUnavailable('simulated timeout', retryable=True)
    assert photos.process_one()
    assert provider.get_ok(path)['status'] == 'queued'
    assert not photos.process_one()
    PhotoJob.objects.update(ready_at=timezone.now())
    llm.delete_image.side_effect = llm.LlmUnavailable('unconfirmed')
    assert photos.process_one()
    assert student_reply(provider, path) == photos.FAILED
    assert llm.complete.call_count == 2 and not photos.process_one()
    assert RemotePhoto.objects.count() == 1
    RemotePhoto.objects.update(delete_after=timezone.now())
    llm.delete_image.side_effect = None
    photos.cleanup()
    assert not RemotePhoto.objects.exists()
    assert llm.complete.call_count == 2


def test_no_retry_after_quota_exhausted(provider):
    path = submit(provider)
    llm.complete.side_effect = llm.LlmUnavailable('quota', status=429)
    assert photos.process_one()
    assert provider.get_ok(path)['status'] == 'failed'
    assert not photos.process_one()
    llm.delete_image.assert_called_once_with('img')


def test_postgres_skip_locked_claim(student):
    if connection.vendor != 'postgresql':
        pytest.skip('row locks need PostgreSQL')
    submit(student)

    def try_claim():
        try:
            return photos.claim()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        with transaction.atomic():
            PhotoJob.objects.select_for_update().get()
            assert pool.submit(try_claim).result(timeout=3) is None
        jobs = [pool.submit(try_claim), pool.submit(try_claim)]
        assert sum(job.result(timeout=3) is not None for job in jobs) == 1


def test_tls_endpoint_and_quota_handling(monkeypatch, settings):
    import ssl
    import urllib.error
    settings.GIGACHAT_CA_BUNDLE = ''
    assert llm._context().verify_mode == ssl.CERT_REQUIRED and llm._context().check_hostname
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda: 'mock')
    http = Mock(side_effect=urllib.error.HTTPError(llm.CHAT_URL, 429, 'quota', {}, None))
    monkeypatch.setattr(llm.urllib.request, 'urlopen', http)
    with pytest.raises(llm.LlmUnavailable) as caught:
        llm.complete([])
    assert not caught.value.retryable and http.call_count == 1
    assert http.call_args.args[0].full_url == 'https://api.giga.chat/v1/chat/completions'
    fake = Mock(return_value={'deleted': True})
    monkeypatch.setattr(llm, '_call', fake)
    llm.delete_image('img')
    request = fake.call_args.args[0]
    assert request.method == 'POST' and request.full_url == 'https://api.giga.chat/v1/files/img/delete'


def test_remote_file_deleted_if_thread_removed_during_upload(provider):
    path = submit(provider)

    def upload(data):
        provider.delete(provider.thread)
        return 'img'

    llm.upload_image.side_effect = upload
    assert photos.process_one()
    assert provider.get(path).status_code == 404
    llm.complete.assert_not_called()
    llm.delete_image.assert_called_once_with('img')


def test_plain_history_excludes_tutor_search_and_contacts(provider):
    provider.post_ok(provider.thread + '/messages', {'text': 'Подбери репетитора по химии для 9 класса'})
    provider.post_ok(provider.thread + '/messages', {'text': 'Задача example@example.com'})
    history = llm.complete.call_args.args[0]
    assert len(history) == 2 and history[-1]['content'] == 'Задача [почта скрыта]'


def test_block_stub_in_production(student, settings):
    settings.DEBUG = False
    submit(student, expected=503)
    assert not PhotoJob.objects.exists()


def test_followup_uses_solution_without_resending_photo_caption_or_tutor_search(provider):
    from .views import HELP_SYSTEM
    # The thread already contains tutor metadata and an unreadable image. Neither is study context.
    provider.post_ok(provider.thread + '/messages', {'text': 'Подбери репетитора по химии для 9 класса'})
    submit(provider, caption='Первая подпись')
    assert photos.process_one()
    solution = '1. Вычтем 2 из обеих частей. 2. Получим x = 3.'
    llm.complete.return_value = solution
    submit(provider, caption='Новая подпись')
    assert photos.process_one()
    llm.upload_image.reset_mock()
    question = 'Почему во втором шаге?'
    provider.post_ok(provider.thread + '/messages', {'text': question})
    llm.upload_image.assert_not_called()
    assert llm.complete.call_args.args[0] == [
        {'role': 'system', 'content': HELP_SYSTEM},
        {'role': 'assistant', 'content': solution},
        {'role': 'user', 'content': question},
    ]
