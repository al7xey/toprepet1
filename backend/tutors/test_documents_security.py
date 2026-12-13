from pathlib import Path

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command, CommandError

from conftest import Api
from accounts.models import User
from core.models import SecurityEvent
from tutors.models import TutorDocument

PDF = b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'


@pytest.fixture
def documents(db, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path / 'public'
    settings.PRIVATE_MEDIA_ROOT = tmp_path / 'private'
    call_command('seed_demo', verbosity=0)
    tutor = Api()
    tutor.login_as('ekaterina@toprepet.ru')
    return tutor


def upload(tutor, name='d.pdf', data=PDF):
    return tutor.post('/tutor/documents', {'title': 'Диплом', 'file': SimpleUploadedFile(name, data, 'application/pdf')}, format='multipart')


@pytest.mark.django_db(transaction=True)
def test_private_file_has_owner_admin_access_only(documents, settings):
    response = upload(documents)
    assert response.status_code == 201
    doc = TutorDocument.objects.get(pk=response.json()['id'])
    assert doc.file.path.startswith(str(settings.PRIVATE_MEDIA_ROOT))
    assert not list(Path(settings.MEDIA_ROOT).rglob('*.pdf'))
    with pytest.raises(ValueError):
        _ = doc.file.url
    path = f'/documents/{doc.pk}/file'
    assert Api().call('get', path).status_code == 401
    stranger = Api()
    stranger.login_as('olga@mail.ru')
    assert stranger.call('get', path).status_code == 404
    foreign_tutor = Api()
    foreign_tutor.force_login(User.objects.get(email='anna@toprepet.ru'))
    assert foreign_tutor.call('get', path).status_code == 404
    for client in [documents, stranger]:
        if client is stranger:
            client.login_as('admin@toprepet.ru')
        download = client.call('get', path)
        assert download.status_code == 200
        assert download['Content-Disposition'].startswith('attachment;')
        assert b''.join(download.streaming_content) == PDF


@pytest.mark.parametrize('name,data', [('d.pdf', b'MZ binary'), ('d.pdf', b'%PDF-truncated'), ('d.html', PDF), ('d.png', b'not-image')])
def test_disguised_or_truncated_documents_rejected(documents, name, data):
    assert upload(documents, name, data).status_code == 400


def test_document_file_is_required_and_cannot_be_moderated_by_owner(documents):
    assert documents.post('/tutor/documents', {'title': 'No file'}, format='multipart').status_code == 400
    doc = upload(documents).json()
    path = '/admin/documents/' + doc['id']
    assert documents.call('post', path, {'approve': True}).status_code == 403
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    for approve in (True, False):
        unversioned = admin.call('post', path, {'approve': approve, 'reason': 'unreadable'}, 409)
        assert unversioned.json()['code'] == 'document_changed'
    assert admin.post_ok(path, {'approve': True, 'expectedRevision': doc['revision']})['status'] == 'approved'
    assert admin.call('post', path, {'approve': False, 'expectedRevision': doc['revision']}, 409).json()['code'] == 'document_processed'
    assert SecurityEvent.objects.filter(action='document.moderate', object_id=doc['id'], actor__role='admin', outcome='approved').count() == 1


def test_legacy_document_copy_is_verified_before_public_removal(documents, settings, django_capture_on_commit_callbacks):
    doc = upload(documents).json()
    stored = TutorDocument.objects.get(pk=doc['id'])
    public = Path(settings.MEDIA_ROOT) / stored.file.name
    public.parent.mkdir(parents=True)
    public.write_bytes(PDF)
    with django_capture_on_commit_callbacks(execute=True):
        call_command('secure_documents')
    assert not public.exists() and Path(stored.file.path).read_bytes() == PDF
    # A mismatching existing destination must leave the public original intact.
    public.write_bytes(b'other content')
    with pytest.raises(CommandError):
        call_command('secure_documents')
    assert public.exists()


def test_private_root_must_not_be_inside_public_root(documents, settings):
    from core.checks import private_storage_check
    settings.PRIVATE_MEDIA_ROOT = Path(settings.MEDIA_ROOT) / 'private'
    assert private_storage_check(None)[0].id == 'core.E001'


def test_new_document_of_published_tutor_is_visible_to_moderators(documents):
    doc = upload(documents).json()
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    queue = admin.get_ok('/admin/profiles')
    item = next(item for item in queue if any(d['id'] == doc['id'] for d in item['documents']))
    assert item['profile']['status'] == 'published'
    admin.post_ok('/admin/documents/' + doc['id'], {'approve': True, 'expectedRevision': doc['revision']})
    from tutors.models import Tutor
    assert Tutor.objects.get(pk=item['tutorId']).status == 'published'
    assert TutorDocument.objects.get(pk=doc['id']).status == 'approved'


def test_owner_deletion_is_private_and_cleans_file_after_commit(documents, django_capture_on_commit_callbacks):
    doc_id = upload(documents).json()['id']
    doc = TutorDocument.objects.get(pk=doc_id)
    filename = Path(doc.file.path)
    stranger = Api()
    stranger.force_login(User.objects.get(email='anna@toprepet.ru'))
    assert stranger.call('delete', '/tutor/documents/' + doc_id).status_code == 404
    assert Api().call('delete', '/tutor/documents/' + doc_id).status_code == 401
    with django_capture_on_commit_callbacks(execute=True):
        documents.call('delete', '/tutor/documents/' + doc_id, status=204)
        assert filename.exists()  # Never remove the file before its row commits.
    assert not filename.exists()
    assert SecurityEvent.objects.filter(action='document.delete', object_id=doc_id).exists()
    assert documents.call('get', f'/documents/{doc_id}/file').status_code == 404


def test_deleting_shared_legacy_path_keeps_other_document_file(documents, django_capture_on_commit_callbacks):
    doc = TutorDocument.objects.get(pk=upload(documents).json()['id'])
    second = TutorDocument.objects.create(tutor=doc.tutor, file=doc.file.name, title='Legacy duplicate')
    filename = Path(doc.file.path)
    with django_capture_on_commit_callbacks(execute=True):
        documents.call('delete', '/tutor/documents/' + doc.pk, status=204)
    assert filename.exists()
    with django_capture_on_commit_callbacks(execute=True):
        documents.call('delete', '/tutor/documents/' + second.pk, status=204)
    assert not filename.exists()


def test_deletion_releases_quota_and_revokes_last_verification(documents):
    tutor = User.objects.get(email='ekaterina@toprepet.ru').tutor
    tutor.documents.all().delete()
    docs = [TutorDocument(tutor=tutor, title='Old', status='approved') for _ in range(20)]
    TutorDocument.objects.bulk_create(docs)
    assert upload(documents).status_code == 409
    assert Api().get_ok('/tutors/ekaterina-morozova')['documentsVerified']
    for doc in docs:
        documents.call('delete', '/tutor/documents/' + doc.pk, status=204)
    assert not Api().get_ok('/tutors/ekaterina-morozova')['documentsVerified']
    assert upload(documents).status_code == 201


def test_failed_file_cleanup_is_retried_durably(documents, django_capture_on_commit_callbacks):
    from unittest.mock import patch
    from tutors.models import DocumentFileDeletion
    from tutors.documents import cleanup_document_files
    doc = TutorDocument.objects.get(pk=upload(documents).json()['id'])
    filename = Path(doc.file.path)
    with patch.object(doc.file.storage, 'delete', side_effect=OSError('temporary storage failure')):
        with django_capture_on_commit_callbacks(execute=True):
            documents.call('delete', '/tutor/documents/' + doc.pk, status=204)
    assert filename.exists() and DocumentFileDeletion.objects.filter(name=doc.file.name).exists()
    assert cleanup_document_files() == 1
    assert not filename.exists() and not DocumentFileDeletion.objects.exists()


def test_delete_rolls_back_without_removing_file_if_enqueue_fails(documents):
    from unittest.mock import patch
    doc = TutorDocument.objects.get(pk=upload(documents).json()['id'])
    filename = Path(doc.file.path)
    with patch('tutors.documents.DocumentFileDeletion.objects.create', side_effect=RuntimeError('database write failed')):
        documents.call('delete', '/tutor/documents/' + doc.pk, status=500)
    assert TutorDocument.objects.filter(pk=doc.pk).exists() and filename.exists()


def test_rejection_gives_specific_instruction_and_owner_replaces_same_document(documents, django_capture_on_commit_callbacks):
    tutor = documents
    doc = upload(tutor).json()
    path = '/admin/documents/' + doc['id']
    old_file = TutorDocument.objects.get(pk=doc['id']).file
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    admin.call('post', path, {'approve': False, 'expectedRevision': doc['revision']}, 400)
    admin.call('post', path, {'approve': False, 'expectedRevision': doc['revision'], 'reason': 'other'}, 400)
    result = admin.post_ok(path, {'approve': False, 'expectedRevision': doc['revision'], 'reason': 'unreadable', 'comment': 'На второй странице видны блики.'})
    assert result['status'] == 'rejected' and result['rejectionReason'] == 'unreadable'
    owner_view = next(d for d in tutor.get_ok('/tutor/documents') if d['id'] == doc['id'])
    assert owner_view['rejectionComment'] == 'На второй странице видны блики.'
    notice = next(n for n in tutor.get_ok('/me/notifications') if n['title'] == 'Нужно заменить документ')
    assert notice['link'] == f"/tutor/documents#replace-{doc['id']}" and 'бликов' in notice['text']
    url = f"/tutor/documents/{doc['id']}/replace"
    foreign = Api()
    foreign.login_as('anna@toprepet.ru')
    foreign.call('post', url, {}, 404)
    tutor.call('post', url, {}, 400)
    with django_capture_on_commit_callbacks(execute=True):
        replacement = SimpleUploadedFile('clear-version.pdf', PDF, 'application/pdf')
        response = tutor.post(url, {'file': replacement}, format='multipart')
    assert response.status_code == 200 and response.json()['id'] == doc['id']
    assert response.json()['status'] == 'checking' and response.json()['rejectionReason'] is None
    assert not old_file.storage.exists(old_file.name)
    assert doc['revision'] == 1 and response.json()['revision'] == 2
    latest = next(d for d in admin.get_ok('/admin/documents')['items'] if d['id'] == doc['id'])
    assert latest['revision'] == 2
    # Another tab may still be open on the previous file. No stale approval or rejection.
    for approve in (True, False):
        for version in ({}, {'expectedRevision': 1}, {'expectedRevision': None}, {'expectedRevision': '2'}):
            stale = admin.call('post', path, {'approve': approve, 'reason': 'unreadable', **version}, 409)
            assert stale.json()['code'] == 'document_changed'
    assert TutorDocument.objects.get(pk=doc['id']).status == 'checking'
    assert SecurityEvent.objects.filter(action='document.moderate', object_id=doc['id']).count() == 1
    assert admin.post_ok(path, {'approve': True, 'expectedRevision': latest['revision']})['status'] == 'approved'


def test_reading_document_status_does_not_consume_upload_quota(documents, settings):
    from copy import deepcopy
    from unittest.mock import patch
    config = deepcopy(settings.REST_FRAMEWORK)
    config['DEFAULT_THROTTLE_RATES']['upload'] = '1/min'
    settings.REST_FRAMEWORK = config
    # Keep one fixed quota window even across the minute boundary.
    with patch('core.throttling.time.time', return_value=1797170700):
        documents.get_ok('/tutor/documents')
        assert upload(documents).status_code == 201
        documents.get_ok('/tutor/documents')
        assert upload(documents).status_code == 429
        documents.get_ok('/tutor/documents')
