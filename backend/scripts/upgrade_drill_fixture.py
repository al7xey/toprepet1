"""Synthetic update, write-fence and recovery fixtures for upgrade-drill.sh."""

from hashlib import sha256
import os
from pathlib import Path
from stat import S_IMODE

import psycopg
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.db import connections
from django.db.migrations.executor import MigrationExecutor
from rest_framework.test import APIClient

from accounts.models import User
from chats.models import Conversation, Message
from scripts.restore_drill_fixture import EMAIL, seed, verify
from tutors.models import Tutor, TutorDocument


def verify_upgrade():
    _require_drill()
    from chats.management.commands.contact_metrics import totals
    from payments.models import PlacementOrder
    from tutors.models import TutorPlacement

    verify()
    student = User.objects.get(email=EMAIL)
    legacy = Conversation.objects.get(student=student)
    tutor = legacy.tutor
    # The original published row is still public, without placement rows or charges.
    anonymous = APIClient()
    catalog = anonymous.get('/tutors')
    detail = anonymous.get(f'/tutors/{tutor.pk}')
    assert catalog.status_code == detail.status_code == 200
    assert {row['id'] for row in catalog.json()['items']} == {tutor.pk}
    assert detail.json()['id'] == tutor.pk and tutor.status == 'published'
    assert detail.json()['studentPrice'] == 900
    owner = APIClient()
    owner.force_authenticate(user=tutor.user)
    placement = owner.get('/tutor/placement')
    assert placement.status_code == 200 and placement.json() == {
        'mode': 'free', 'published': True, 'visible': True, 'trialEndsAt': None,
        'endsAt': None, 'mockPriceRub': None, 'lastOrder': None,
    }
    assert owner.post('/tutor/placement/mock').status_code == 404
    assert not TutorPlacement.objects.exists() and not PlacementOrder.objects.exists()

    empty = totals()
    assert all(v['first_messages'] == v['first_replies'] == 0 for v in empty['contacts'].values())
    assert legacy.entry_source == 'legacy'
    assert legacy.first_sent_at is None and legacy.first_reply_at is None

    client = APIClient()
    client.force_authenticate(user=student)
    sent = client.post(f'/conversations/{legacy.pk}/messages',
                        {'text': 'Synthetic continuation', 'entrySource': 'learn'}, format='json')
    assert sent.status_code == 201, sent.json()
    response = owner.post(f'/conversations/{legacy.pk}/messages',
                          {'text': 'Synthetic answer in legacy chat'}, format='json')
    assert response.status_code == 201, response.json()
    assert totals() == empty
    legacy.refresh_from_db()
    assert legacy.entry_source == 'legacy'
    assert legacy.first_sent_at is None and legacy.first_reply_at is None

    fresh = User.objects.create_user('upgrade-new@example.invalid', name='Synthetic New Student')
    client.force_authenticate(user=fresh)
    chat = client.post('/conversations', {'tutorId': tutor.pk}, format='json')
    assert chat.status_code == 200, chat.json()
    url = f"/conversations/{chat.json()['id']}/messages"
    sent = client.post(url,
                        {'text': 'Synthetic first message', 'entrySource': 'learn'}, format='json')
    assert sent.status_code == 201, sent.json()
    response = owner.post(url, {'text': 'Synthetic answer'}, format='json')
    assert response.status_code == 201, response.json()
    assert totals()['contacts']['learn'] == {
        'first_messages': 1, 'first_replies': 1, 'students': 1, 'students_replied_to': 1,
    }
    assert not TutorPlacement.objects.exists() and not PlacementOrder.objects.exists()


LEGACY_FILES = 12
LEGACY_MESSAGES = 1_000
LATE_NAME = 'Synthetic post-snapshot message'
LATE_BODY = b'Synthetic private bytes created after the pre-upgrade snapshot.'
LATE_PATH = 'messages/after-cutoff.txt'


def legacy_document(index):
    return f'documents/upgrade-drill-{index}.pdf', b'%PDF-1.4\n' + bytes([index]) * 65536


def legacy_photo(index):
    # Deterministic, valid small PNG: migration checks byte equality, not rendering.
    import io
    from PIL import Image

    output = io.BytesIO()
    Image.new('RGB', (32, 32), (index, 110, 75)).save(output, format='PNG')
    return f'photos/{index:032x}.png', output.getvalue()


def seed_baseline():
    _require_drill()
    seed()
    owner = User.objects.create_user('upgrade-tutor@example.invalid', name='Synthetic Tutor', role='tutor')
    tutor = Tutor.objects.get()
    tutor.user = owner
    tutor.price = 900
    tutor.save(update_fields=['user', 'price'])
    chat = Conversation.objects.get(tutor=tutor)
    User.objects.bulk_create([
        User(email=f'upgrade-synthetic-{index}@example.invalid', name=f'Synthetic Student {index}', role='student', password='!')
        for index in range(24)
    ])
    Message.objects.bulk_create([
        Message(conversation=chat, author=owner, text=f'Synthetic legacy batch {index}')
        for index in range(LEGACY_MESSAGES)
    ], batch_size=250)
    for index in range(LEGACY_FILES):
        document, pdf = legacy_document(index)
        TutorDocument.objects.create(tutor=tutor, title=f'Synthetic document {index}',
                                     file=default_storage.save(document, ContentFile(pdf)))
        photo, png = legacy_photo(index)
        Message.objects.create(conversation=chat, author=owner, kind='photo',
                               image=default_storage.url(default_storage.save(photo, ContentFile(png))))


def inventory():
    """Only for this drill's disposable data: hashes detect edits as well as additions."""
    import json

    _require_drill()
    rows = {
        'accounts': User.objects.order_by('pk').values_list('pk', 'email', 'name', 'is_active', 'role'),
        'publishedTutors': Tutor.objects.filter(status='published').order_by('pk').values_list('pk', 'user_id', 'name', 'price'),
        'messages': Message.objects.order_by('pk').values_list('pk', 'conversation_id', 'author_id', 'text', 'image', 'attachment'),
        'documents': TutorDocument.objects.order_by('pk').values_list('pk', 'file', 'status'),
    }
    details = {}
    for kind, queryset in rows.items():
        data = list(queryset)
        details[kind] = {'count': len(data), 'digest': sha256(json.dumps(data).encode()).hexdigest()}
    for key in ('MEDIA_ROOT', 'PRIVATE_MEDIA_ROOT'):
        base = Path(getattr(settings, key))
        files = sorted(path for path in base.rglob('*') if path.is_file())
        data = [[str(path.relative_to(base)), S_IMODE(path.stat().st_mode), sha256(path.read_bytes()).hexdigest()] for path in files]
        details[key] = {'count': len(data), 'digest': sha256(json.dumps(data).encode()).hexdigest()}
    return details


def compare_counts(before, after):
    for key in ('accounts', 'publishedTutors', 'messages', 'documents'):
        assert after[key]['count'] == before[key]['count'], f'Unexpected {key} count after upgrade'


def verify_legacy_files(*, secured):
    verify()
    for index in range(LEGACY_FILES):
        document, pdf = legacy_document(index)
        doc = TutorDocument.objects.get(file=document)
        photo, png = legacy_photo(index)
        if secured:
            with doc.file.open('rb') as handle:
                assert handle.read() == pdf
            message = Message.objects.get(attachment=photo.replace('photos/', 'messages/'))
            assert not message.image
            with message.attachment.open('rb') as handle:
                assert handle.read() == png
            assert S_IMODE(Path(doc.file.path).stat().st_mode) == 0o600
            assert S_IMODE(Path(message.attachment.path).stat().st_mode) == 0o600
            assert not default_storage.exists(document) and not default_storage.exists(photo)
        else:
            assert Message.objects.filter(image=default_storage.url(photo)).exists()
            with default_storage.open(document, 'rb') as handle:
                assert handle.read() == pdf
            with default_storage.open(photo, 'rb') as handle:
                assert handle.read() == png


def seed_after_snapshot():
    _require_drill()
    chat = Conversation.objects.get(student__email=EMAIL)
    owner = User.objects.create_user('after-cutoff-tutor@example.invalid', name='Synthetic Late Owner', role='tutor')
    Tutor.objects.create(name=owner.name, user=owner, price=1200, subjects=['Математика'], status='published')
    message = Message(conversation=chat, author=chat.student, kind='photo', text=LATE_NAME)
    message.attachment.save('after-cutoff.txt', ContentFile(LATE_BODY))


def verify_after_snapshot():
    verify_legacy_files(secured=True)
    message = Message.objects.get(text=LATE_NAME, attachment=LATE_PATH)
    assert message.author == message.conversation.student
    with message.attachment.open('rb') as handle:
        assert handle.read() == LATE_BODY
    assert S_IMODE(Path(message.attachment.path).stat().st_mode) == 0o600
    assert not default_storage.exists(LATE_PATH)
    assert Tutor.objects.filter(user__email='after-cutoff-tutor@example.invalid', status='published').exists()


def describe_pending():
    """Separate DB reversibility from deciding whether a rollback preserves data."""
    _require_drill()
    executor = MigrationExecutor(connections['default'])
    for migration, backwards in executor.migration_plan(executor.loader.graph.leaf_nodes()):
        assert not backwards
        for operation in migration.operations:
            if not operation.reversible:
                reversible = 'irreversible'
            elif hasattr(operation, 'noop') and getattr(operation, 'reverse_code', None) is operation.noop:
                reversible = 'reverse-noop; data restoration not provided'
            elif operation.__class__.__name__ in {'CreateModel', 'AddField'}:
                reversible = 'schema reversible; reverse can discard new data'
            elif operation.__class__.__name__ in {'RunPython', 'RunSQL', 'RemoveField', 'DeleteModel', 'AlterField'}:
                reversible = 'schema reversible; check data impact'
            else:
                reversible = 'schema reversible'
            print(f'{migration.app_label}.{migration.name}: {operation.describe()} [{reversible}]')


def _require_drill():
    state = Path(os.environ.get('TOPREPET_UPGRADE_DRILL_ROOT', '')).resolve()
    # This validates mktemp's disposable workspace; it does not create a shared file.
    assert state.parent == Path('/tmp') and state.name.startswith('toprepet-upgrade.')  # nosec B108
    assert (state / 'pg' / 'PG_VERSION').is_file(), 'Use upgrade-drill.sh, not a connected database'
    db = connections['default'].settings_dict
    assert (db['HOST'], db['USER']) in {('127.0.0.1', 'drill'), ('127.0.0.1', 'drill_writer')}
    for key in ('MEDIA_ROOT', 'PRIVATE_MEDIA_ROOT'):
        assert Path(getattr(settings, key)).resolve().is_relative_to(state)


def _isolated_db():
    _require_drill()
    db = connections['default'].settings_dict
    assert db['HOST'] == '127.0.0.1' and db['USER'] == 'drill' and db['NAME'] == 'postgres'
    return db, {'host': db['HOST'], 'port': db['PORT'], 'dbname': db['NAME']}


def prepare_writer(password):
    from psycopg import sql

    db, address = _isolated_db()
    with psycopg.connect(**address, user=db['USER'], password=db['PASSWORD'], autocommit=True) as operator:
        operator.execute(sql.SQL("CREATE ROLE drill_writer LOGIN PASSWORD {}").format(sql.Literal(password)))
        operator.execute('GRANT SELECT ON ALL TABLES IN SCHEMA public TO drill_writer')
        operator.execute('GRANT INSERT, UPDATE ON accounts_user, tutors_tutor, chats_message TO drill_writer')


def reopen_writer():
    db, address = _isolated_db()
    with psycopg.connect(**address, user=db['USER'], password=db['PASSWORD'], autocommit=True) as operator:
        operator.execute('ALTER ROLE drill_writer LOGIN')


def verify_write_fence(password):
    """Only a role in the disposable loopback DB created by this script."""
    db, address = _isolated_db()
    with psycopg.connect(**address, user=db['USER'], password=db['PASSWORD'], autocommit=True) as operator:
        with psycopg.connect(**address, user='drill_writer', password=password, autocommit=True) as writer:
            writer.execute('UPDATE chats_message SET text = text WHERE false')
            writer_pid = writer.info.backend_pid
            operator.execute('ALTER ROLE drill_writer NOLOGIN')
            stopped, = operator.execute(
                'SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity '
                'WHERE datname = current_database() AND usename = %s AND pid = %s',
                ('drill_writer', writer_pid),
            ).fetchone()
            assert stopped is True, 'Existing writer did not drain'
            try:
                writer.execute('UPDATE chats_message SET text = text WHERE false')
            except psycopg.OperationalError:
                pass
            else:
                raise AssertionError('The fenced connection can still write')
        try:
            with psycopg.connect(**address, user='drill_writer', password=password):
                pass
        except psycopg.OperationalError:
            pass
        else:
            raise AssertionError('New writer connected despite the fence')
        assert operator.execute("SELECT rolcanlogin FROM pg_roles WHERE rolname = %s", ('drill_writer',)).fetchone() == (False,)
    print('Write gate: existing writer terminated, new connections rejected')


def probe_old_write_on_restored_schema():
    """Called with the *old* checkout, only in the throwaway copy of late state."""
    from django.db import IntegrityError, transaction

    _require_drill()
    assert connections['default'].settings_dict['NAME'] == 'rollback_late'
    try:
        with transaction.atomic():
            owner = Tutor.objects.get(user__email='upgrade-tutor@example.invalid')
            extra = User.objects.create_user('rollback-compatibility@example.invalid', name='Synthetic Probe')
            Conversation.objects.create(tutor=owner, student=extra)
            transaction.set_rollback(True)
    except IntegrityError as error:
        # Only the database error code and column name, never query parameters.
        cause = error.__cause__
        print(f'Old writer incompatible with latest schema: {getattr(cause, "sqlstate", None)} '
              f'{getattr(getattr(cause, "diag", None), "column_name", None)}')
    else:
        print('Old writer passed one rolled-back probe; broader compatibility is not established')
