from concurrent.futures import ThreadPoolExecutor
from io import BytesIO
from pathlib import Path
from threading import Event
from time import perf_counter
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


def test_regular_jobs_fail_expired_upload_without_photo_worker(student):
    path = submit(student)
    abandoned = photos.claim()
    assert abandoned.status == 'running'
    PhotoJob.objects.filter(pk=abandoned.pk).update(expires_at=timezone.now())
    call_command('run_jobs')
    call_command('run_jobs')
    finished = student.get_ok(path)
    assert finished['status'] == 'failed' and finished['messages'][1]['text'] == photos.FAILED
    assert student.get_ok(student.thread)['pendingPhotoId'] is None
    assert not photos.storage.exists(abandoned.photo_name)
    photos.publish(abandoned, 'Старый ответ')
    assert student.get_ok(path) == finished
    assert AssistantMessage.objects.filter(role='assistant').count() == 2  # greeting and terminal answer
    submit(student)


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
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 100
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, 'upload_image', Mock(return_value='img'))
    monkeypatch.setattr(llm, 'delete_image', Mock())
    monkeypatch.setattr(llm, 'complete', Mock(return_value='UNREADABLE'))
    return student


def test_photo_response_preserves_formula_code_and_excel(provider):
    from assistant.tests import FORMAT_EXPECTED, FORMAT_INPUT

    llm.complete.return_value = FORMAT_INPUT
    path = submit(provider)
    assert photos.process_one()
    assert provider.get_ok(path)['messages'][1]['text'] == FORMAT_EXPECTED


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


def test_tls_endpoint_and_quota_handling(db, monkeypatch, settings):
    import ssl
    import urllib.error
    settings.GIGACHAT_CA_BUNDLE = ''
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 10
    assert llm._context().verify_mode == ssl.CERT_REQUIRED and llm._context().check_hostname
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda *args: 'mock')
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


def test_shared_call_cap_includes_model_retries_without_blocking_cleanup(student, settings, monkeypatch):
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda *args: 'mock')
    result = {'choices': [{'message': {'content': 'Решение'}}]}
    fake = Mock(side_effect=[llm.LlmUnavailable('Ожидаемый сбой', status=401), result, {'deleted': True}])
    monkeypatch.setattr(llm, '_call', fake)
    assert llm.complete([]) == 'Решение'
    with pytest.raises(llm.LlmUnavailable, match='лимит'):
        llm.upload_image(b'fake')
    with pytest.raises(llm.LlmUnavailable, match='лимит'):
        llm.complete([], model='vision')
    assert fake.call_count == 2
    llm.delete_image('img')
    assert fake.call_count == 3
    reply = student.post_ok(student.thread + '/messages', {'text': 'Подбери репетитора по химии'})
    assert reply['messages'][1]['tutors'] and fake.call_count == 3


def test_interactive_calls_are_capped_while_photo_path_is_independent(db, settings, monkeypatch):
    from assistant import quota

    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 10
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda *args: 'mock')
    result = {'choices': [{'message': {'content': 'Решение'}}]}
    adapter = Mock(return_value=result)
    monkeypatch.setattr(llm, '_call', adapter)
    busy = quota.lock_interactive()
    assert busy is not None
    with pytest.raises(llm.LlmUnavailable, match='занят'):
        llm.complete([])
    adapter.assert_not_called()
    assert llm.complete([], model='vision') == 'Решение'
    assert adapter.call_args.args[1] == 40
    quota.unlock_interactive(busy)
    assert llm.complete([]) == 'Решение'
    assert adapter.call_args.args[1] == 8


def test_slow_text_adapter_does_not_hold_catalog_or_chat_on_postgres(student, settings, monkeypatch):
    if connection.vendor != 'postgresql':
        pytest.skip('worker concurrency needs PostgreSQL')
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 10
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda *args: 'mock')
    entered, finish = Event(), Event()

    def wait_for_finish(*args):
        entered.set()
        assert finish.wait(10)
        return {'choices': [{'message': {'content': 'Решение'}}]}

    monkeypatch.setattr(llm, '_call', wait_for_finish)

    def submit_text():
        try:
            return student.post_ok(student.thread + '/messages', {'text': 'Как решить уравнение?'})
        finally:
            connections.close_all()

    second = Api()
    second.login_as('irina.demo@mail.ru')
    thread_id = second.post_ok('/assistant/threads', status=201)['thread']['id']
    with ThreadPoolExecutor(max_workers=1) as pool:
        queued = pool.submit(submit_text)
        try:
            assert entered.wait(5)
            # A second web request never waits for the busy model lease.
            reply = second.post_ok(f'/assistant/threads/{thread_id}/messages', {'text': 'Объясни корни уравнения'})
            assert reply['messages'][1]['source'] == 'rules'
            measurements = []
            for path in ('/tutors', '/me/conversations') * 5:
                started = perf_counter()
                second.get_ok(path)
                measurements.append(perf_counter() - started)
            assert not queued.done() and max(measurements) < 2
        finally:
            finish.set()
        assert queued.result(timeout=5)['messages'][1]['text'] == 'Решение'


def test_stalled_remote_cleanup_disables_new_upload_and_releases_without_ids(provider, caplog):
    remote = RemotePhoto.objects.create(file_id='unprinted-synthetic-identifier', delete_after=timezone.now(), failures=4)
    llm.delete_image.side_effect = llm.LlmUnavailable('симуляция сбоя удаления')
    photos.remove_remote(remote.pk)
    assert provider.get_ok('/assistant/status')['photo'] is False
    submit(provider, expected=503)
    receipt = photos.provider_status()
    assert receipt['stalledDeletes'] == 1 and receipt['newPhotoUploadsPaused']
    assert 'uploads paused' in caplog.text and remote.pk not in caplog.text
    llm.delete_image.side_effect = None
    photos.remove_remote(remote.pk)  # confirmed deletion clears the hold
    assert provider.get_ok('/assistant/status')['photo'] is True


def test_unknown_upload_is_counted_without_logging_photo(db, settings, monkeypatch, caplog):
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
    monkeypatch.setattr(llm, 'configured', lambda: True)
    monkeypatch.setattr(llm, '_access_token', lambda *args: 'mock')
    monkeypatch.setattr(llm, '_call', Mock(side_effect=llm.LlmUnavailable('симуляция неопределённой загрузки')))
    with pytest.raises(llm.LlmUnavailable):
        llm.upload_image(b'private synthetic bytes')
    assert photos.provider_status()['uploadsWithUnknownOutcomeToday'] == 1
    assert 'outcome unconfirmed' in caplog.text and 'private synthetic bytes' not in caplog.text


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


def test_study_and_lesson_plan_redact_contacts_but_preserve_math(provider):
    contact = 'test@example.org, +7 (900) 000-00-00, @demo_handle, t.me/demo_chat, телефон: 89123456789'
    math = '123456789012345 + 10 000 000 000 + 5 = ?'
    provider.post_ok(provider.thread + '/messages', {'text': f'Задача {math}\n{contact}'})
    history = llm.complete.call_args.args[0][-1]['content']
    assert history.startswith(f'Задача {math}')
    from django.core.management import call_command

    call_command('seed_demo', verbosity=0)
    tutor = Api()
    tutor.login_as('ekaterina@toprepet.ru')
    tutor.post_ok('/assistant/lesson-plan', {'subject': f'Математика {contact}', 'topic': f'{math} {contact}', 'studentNote': contact})
    note = llm.complete.call_args.args[0][-1]['content']
    for payload in (history, note):
        assert math in payload
        for value in ('test@example.org', '+7 (900)', 'demo_handle', 't.me/demo_chat', '89123456789'):
            assert value not in payload


def test_legacy_photo_caption_strips_contacts_before_provider(provider):
    path = submit(provider, caption='Простая задача')
    AssistantMessage.objects.filter(role='user').update(text='Фото задания. Пример 123456789012345, test@example.org, @demo_user')
    assert photos.process_one()
    assert provider.get_ok(path)['status'] == 'done'
    assert llm.complete.call_args.args[0][-1]['content'] == 'Пример 123456789012345, [почта скрыта], [контакт скрыт]'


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


def test_photo_answer_catalog_link_and_only_text_history(student):
    from urllib.parse import parse_qs, urlsplit

    caption = 'Приватная подпись к задаче'
    path = submit(student, caption=caption)
    job = PhotoJob.objects.get()
    assert photos.storage.exists(job.photo_name)
    assert photos.process_one()
    answer = student.get_ok(path)['messages'][1]
    link = urlsplit(answer['subjectCatalogUrl'])
    assert link.path == '/teachers/' and parse_qs(link.query) == {'subject': ['Математика']}
    assert caption not in str(student.get_ok(student.thread))
    assert caption not in str(student.get_ok(path))
    assert not photos.storage.exists(job.photo_name)


def test_photo_recommendation_does_not_trust_invalid_subject(provider):
    llm.complete.return_value = 'SUBJECT: Математика&query=приватное\nТолько объяснение.'
    path = submit(provider)
    assert photos.process_one()
    answer = provider.get_ok(path)['messages'][1]
    assert answer['text'] == 'Только объяснение.'
    assert answer.get('subjectCatalogUrl') is None and not answer['needsSubject']


def test_text_and_photos_share_account_cap_without_charging_photo_retry(student, settings, monkeypatch):
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 2
    monkeypatch.setattr(llm, 'complete', Mock(return_value='Тестовое объяснение.'))
    student.post_ok(student.thread + '/messages', {'text': 'Разбери пример'})
    key = uuid4()
    path = submit(student, key=key)
    assert photos.process_one()
    assert submit(student, key=key) == path  # one upload, one account turn
    submit(student, expected=429)
    another_tid = student.post_ok('/assistant/threads', status=201)['thread']['id']
    response = student.call('post', f'/assistant/threads/{another_tid}/messages', {'text': 'Ещё пример'})
    assert response.status_code == 429 and response.json()['code'] == 'throttled'
    assert PhotoJob.objects.count() == 1


def test_concurrent_text_and_photo_take_at_most_one_account_turn(student, settings, monkeypatch):
    from threading import Barrier

    if connection.vendor != 'postgresql':
        pytest.skip('compare concurrent quota updates in PostgreSQL')
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 1
    monkeypatch.setattr(llm, 'complete', Mock(return_value='Тестовое объяснение.'))
    second = Api()
    second.login_as('olga@mail.ru')
    tid = second.post_ok('/assistant/threads', status=201)['thread']['id']
    ready = Barrier(2)

    def send(photo):
        try:
            ready.wait(timeout=5)
            if photo:
                return student.post(student.photo, {'file': photos.sample_image()}, format='multipart').status_code
            return second.call('post', f'/assistant/threads/{tid}/messages', {'text': 'Объясни пример'}).status_code
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = sorted(pool.map(send, [True, False]))
    assert results in ([200, 429], [202, 429])
