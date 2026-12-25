"""Synthetic HTTP and PostgreSQL contract for material creation receipts."""
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from time import monotonic, sleep

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, close_old_connections, connection, connections, transaction

from conftest import Api
from learning.models import StudyTopic, TutorMaterial
from tutors.models import Tutor

PASSWORD = 'Material-local-test-42!'
PATH = '/tutor/materials'
KEY = 'local-material:creation-1'
PAYLOAD = {'title': 'Локальная учебная тема', 'body': 'Пример решения учебной задачи.', 'subject': 'Математика'}


def make_tutor(number):
    user = get_user_model().objects.create_user(f'material-{number}@example.invalid', PASSWORD,
                                                name=f'Локальный автор {number}', role='tutor', email_verified=True)
    tutor = Tutor.objects.create(user=user, name=user.name, status='published', subjects=['Математика'], price=1000)
    return tutor


def client_for(tutor):
    client = Api()
    client.login_as(tutor.user.email, PASSWORD)
    return client


@pytest.fixture
def owner(db):
    return make_tutor(1)


def post(client, payload=PAYLOAD, key=KEY, status=None):
    extra = {} if key is None else {'HTTP_IDEMPOTENCY_KEY': key}
    return client.call('post', PATH, payload, status, **extra)


def lookup(client, key=KEY, status=200):
    return client.call('get', PATH, {'creationKey': key}, status).json()


def test_normalized_replay_creates_one_public_material(owner):
    client = client_for(owner)
    padded = {field: '  ' + value + ' \n' for field, value in PAYLOAD.items()}
    first = post(client, padded, status=201).json()
    # The first response may have been lost. Only the same key identifies this action.
    replay = post(client_for(owner), PAYLOAD, status=201).json()
    assert replay == first
    assert lookup(client) == {'status': 'created', 'material': first}
    assert [item['id'] for item in client.get_ok(PATH)] == [first['id']]
    assert Api().get_ok(f'/tutors/{owner.pk}/materials') == [first]
    assert TutorMaterial.objects.filter(tutor=owner).count() == 1
    from learning.models import TutorMaterialCreationReceipt
    receipt = TutorMaterialCreationReceipt.objects.get(tutor=owner, key=KEY)
    assert receipt.material_id == first['id'] and len(receipt.payload_hash) == 64
    assert receipt.payload_hash not in str(lookup(client))


def test_mismatched_payload_conflicts_and_missing_subject_equals_empty(owner):
    client = client_for(owner)
    first = post(client, {k: v for k, v in PAYLOAD.items() if k != 'subject'}, status=201).json()
    assert post(client, {**PAYLOAD, 'subject': '  '}, status=201).json() == first
    for payload in ({**PAYLOAD, 'subject': 'Физика'}, {**PAYLOAD, 'subject': '', 'title': 'Другая тема'},
                    {**PAYLOAD, 'subject': '', 'body': 'Другой текст'}):
        conflict = post(client, payload, status=409).json()
        assert conflict['code'] == 'idempotency_conflict'
        assert first['id'] not in str(conflict)
    assert lookup(client) == {'status': 'created', 'material': first}
    assert TutorMaterial.objects.filter(tutor=owner).count() == 1


def test_physical_deletion_keeps_receipt_and_does_not_resurrect(owner):
    client = client_for(owner)
    first = post(client, status=201).json()
    client.call('delete', f'{PATH}/{first["id"]}', status=204)
    from learning.models import TutorMaterialCreationReceipt
    receipt = TutorMaterialCreationReceipt.objects.get(tutor=owner, key=KEY)
    assert receipt.material_id is None
    assert lookup(client) == {'status': 'removed'}
    assert post(client, status=409).json()['code'] == 'material_deleted'
    assert post(client, {**PAYLOAD, 'title': 'Новая тема'}, status=409).json()['code'] == 'idempotency_conflict'
    assert client.get_ok(PATH) == Api().get_ok(f'/tutors/{owner.pk}/materials') == []
    replacement = post(client, key='a-new-intent', status=201).json()
    assert replacement['id'] != first['id']
    assert lookup(client) == {'status': 'removed'}
    assert [item['id'] for item in client.get_ok(PATH)] == [replacement['id']]


def test_withdrawn_reviewed_material_stays_removed_for_same_key(owner):
    client = client_for(owner)
    first = post(client, status=201).json()
    topic = StudyTopic.objects.create(material_id=first['id'], subject_key='math', slug='local-topic',
                                      author_credit='Локальный автор', reviewed_by='Локальный редактор',
                                      quiz=[{'prompt': '1 + 1?', 'options': ['2', '3'], 'correct': 0, 'explanation': 'Сложение.'}],
                                      published=True)
    client.call('delete', f'{PATH}/{first["id"]}', status=409)
    assert lookup(client)['status'] == 'created'
    client.call('delete', f'{PATH}/{first["id"]}?withdraw=1', status=204)
    topic.refresh_from_db()
    assert not topic.published and topic.withdrawn_at is not None
    assert lookup(client) == {'status': 'removed'}
    assert post(client, status=409).json()['code'] == 'material_deleted'
    assert client.get_ok(PATH) == Api().get_ok(f'/tutors/{owner.pk}/materials') == []
    assert TutorMaterial.objects.get(pk=first['id']).tutor_id == owner.pk


def test_lookup_scope_permissions_and_legacy_no_key(owner):
    client = client_for(owner)
    other = make_tutor(2)
    other_client = client_for(other)
    assert lookup(client) == {'status': 'not_found'}
    first = post(client, status=201).json()
    assert lookup(other_client) == {'status': 'not_found'}
    independent = post(other_client, key=KEY, status=201).json()
    assert independent['id'] != first['id']
    assert lookup(other_client) == {'status': 'created', 'material': independent}
    assert lookup(client) == {'status': 'created', 'material': first}
    for role in ('student', 'admin'):
        user = get_user_model().objects.create_user(f'material-{role}@example.invalid', PASSWORD,
                                                    name='Локальный пользователь', role=role, email_verified=True)
        caller = Api(); caller.login_as(user.email, PASSWORD)
        assert post(caller, status=403).json()['code'] == 'forbidden'
        assert lookup(caller, status=403)['code'] == 'forbidden'
    anonymous = Api()
    post(anonymous, status=401)
    lookup(anonymous, status=401)
    one = post(client, key=None, status=201).json()
    two = post(client, key=None, status=201).json()
    assert one['id'] != two['id'] != first['id']
    assert {item['id'] for item in client.get_ok(PATH)} == {first['id'], one['id'], two['id']}
    from learning.models import TutorMaterialCreationReceipt
    assert TutorMaterialCreationReceipt.objects.filter(tutor=owner).count() == 1


@pytest.mark.parametrize('bad_key', ['', ' spaces', 'кириллица', 'a,b', 'x' * 65, 'bad/key'])
def test_invalid_key_rejects_without_creating(owner, bad_key):
    client = client_for(owner)
    assert post(client, key=bad_key, status=400).json()['code'] == 'invalid_idempotency_key'
    assert lookup(client, bad_key, status=400)['code'] == 'invalid_idempotency_key'
    assert not TutorMaterial.objects.filter(tutor=owner).exists()


def test_duplicate_lookup_parameter_is_invalid(owner):
    client = client_for(owner)
    assert client.call('get', PATH + '?creationKey=one&creationKey=two', status=400).json()['code'] == 'invalid_idempotency_key'


def test_cap_checks_replay_before_count_and_failed_attempt_does_not_reserve_key(owner):
    client = client_for(owner)
    first = post(client, status=201).json()
    TutorMaterial.objects.bulk_create([TutorMaterial(tutor=owner, title=f'Ранее добавлено {i}', body='Материал') for i in range(19)])
    assert len(client.get_ok(PATH)) == 20
    assert post(client, status=201).json() == first
    assert post(client, key='blocked', status=409).json()['code'] == 'too_many'
    assert lookup(client, 'blocked') == {'status': 'not_found'}
    assert post(client, key=None, status=409).json()['code'] == 'too_many'
    older = TutorMaterial.objects.filter(tutor=owner).exclude(pk=first['id']).first()
    client.call('delete', f'{PATH}/{older.pk}', status=204)
    added = post(client, key='blocked', status=201).json()
    assert added['id'] != first['id']
    assert len(client.get_ok(PATH)) == 20


def test_validation_failure_does_not_reserve_key(owner):
    client = client_for(owner)
    post(client, {**PAYLOAD, 'title': ''}, status=400)
    assert lookup(client) == {'status': 'not_found'}
    post(client, {**PAYLOAD, 'body': 'Напишите в telegram @private-contact'}, status=400)
    assert lookup(client) == {'status': 'not_found'}
    post(client, {**PAYLOAD, 'subject': 'contact@example.invalid'}, status=400)
    assert lookup(client) == {'status': 'not_found'}
    assert not TutorMaterial.objects.filter(tutor=owner).exists()
    assert post(client, status=201).json()['title'] == PAYLOAD['title']



def test_legacy_subject_contact_is_hidden_publicly_but_owner_keeps_original(owner):
    client = client_for(owner)
    legacy = TutorMaterial.objects.create(tutor=owner, title=PAYLOAD['title'], body=PAYLOAD['body'],
                                          subject='local-audit@example.invalid')
    public = Api().get_ok(f'/tutors/{owner.pk}/materials')
    assert public[0]['id'] == legacy.id and public[0]['subject'] == ''
    own = client.get_ok(PATH)
    assert own[0]['subject'] == 'local-audit@example.invalid'
    legacy.refresh_from_db()
    assert legacy.subject == 'local-audit@example.invalid'


def test_failure_creating_receipt_rolls_back_material(owner, monkeypatch):
    from learning.models import TutorMaterialCreationReceipt
    client = client_for(owner)

    def fail_receipt(**_kwargs):
        raise IntegrityError('synthetic receipt persistence failure')

    with monkeypatch.context() as patch:
        patch.setattr(TutorMaterialCreationReceipt.objects, 'create', fail_receipt)
        post(client, status=500)
    assert lookup(client) == {'status': 'not_found'}
    assert not TutorMaterial.objects.filter(tutor=owner).exists()
    assert post(client, status=201).json()['title'] == PAYLOAD['title']


def test_receipt_never_returns_material_if_ownership_is_inconsistent(owner):
    from learning.models import TutorMaterialCreationReceipt
    client = client_for(owner)
    own = post(client, status=201).json()
    other = make_tutor(2)
    other_client = client_for(other)
    foreign = post(other_client, key='independent-key', status=201).json()
    # Model-level repair/import corruption is not an allowed API operation.
    TutorMaterialCreationReceipt.objects.filter(tutor=owner, key=KEY).update(material_id=foreign['id'])
    assert lookup(client) == {'status': 'removed'}
    conflict = post(client, status=409).json()
    assert conflict['code'] == 'material_deleted' and foreign['id'] not in str(conflict)
    assert lookup(other_client, 'independent-key') == {'status': 'created', 'material': foreign}
    assert [item['id'] for item in client.get_ok(PATH)] == [own['id']]

def locked_parallel_posts(owner, intents, while_locked=None):
    """Two independent real API sessions reach the same locked Tutor row before release."""
    barrier = Barrier(len(intents) + 1)
    pids = []

    def send(intent):
        close_old_connections()
        try:
            # Never share a connection or authentication context across the threads.
            client = client_for(Tutor.objects.select_related('user').get(pk=owner.pk))
            with connection.cursor() as cursor:
                cursor.execute('SELECT pg_backend_pid()')
                pids.append(cursor.fetchone()[0])
            barrier.wait(timeout=15)
            result = post(client, intent[0], intent[1])
            return result.status_code, result.json()
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=len(intents)) as pool:
        with transaction.atomic():
            Tutor.objects.select_for_update().get(pk=owner.pk)
            futures = [pool.submit(send, intent) for intent in intents]
            barrier.wait(timeout=15)
            # The old implementation reaches the FK insert lock only after its count;
            # the fixed implementation is blocked before the receipt/count lookup.
            deadline = monotonic() + 10
            while monotonic() < deadline:
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_stat_clear_snapshot()")
                    cursor.execute("SELECT count(*) FROM pg_stat_activity WHERE pid = ANY(%s) AND wait_event_type = 'Lock'", [pids])
                    if cursor.fetchone()[0] == len(intents):
                        break
                sleep(0.02)
            else:
                raise AssertionError('All concurrent API requests must reach the database lock')
            if while_locked is not None:
                while_locked()
        return [future.result(timeout=20) for future in futures]


@pytest.mark.django_db(transaction=True)
def test_postgresql_simultaneous_same_key_is_one_creation():
    if connection.vendor != 'postgresql':
        pytest.skip('PostgreSQL actual row-lock test')
    owner = make_tutor(1)
    results = locked_parallel_posts(owner, [(PAYLOAD, KEY), (PAYLOAD, KEY)])
    assert [status for status, _ in results] == [201, 201]
    assert results[0][1] == results[1][1]
    assert TutorMaterial.objects.filter(tutor=owner).count() == 1
    assert lookup(client_for(owner)) == {'status': 'created', 'material': results[0][1]}


@pytest.mark.django_db(transaction=True)
def test_postgresql_same_key_different_payload_is_one_creation_and_one_conflict():
    if connection.vendor != 'postgresql':
        pytest.skip('PostgreSQL actual row-lock test')
    owner = make_tutor(1)
    results = locked_parallel_posts(owner, [(PAYLOAD, KEY), ({**PAYLOAD, 'body': 'Другой вариант.'}, KEY)])
    assert sorted(status for status, _ in results) == [201, 409]
    assert next(data for status, data in results if status == 409)['code'] == 'idempotency_conflict'
    assert TutorMaterial.objects.filter(tutor=owner).count() == 1


@pytest.mark.django_db(transaction=True)
def test_postgresql_cap_prevents_two_distinct_creations_including_legacy():
    if connection.vendor != 'postgresql':
        pytest.skip('PostgreSQL actual row-lock test')
    owner = make_tutor(1)
    TutorMaterial.objects.bulk_create([TutorMaterial(tutor=owner, title=f'Ранее добавлено {i}', body='Материал') for i in range(19)])
    results = locked_parallel_posts(owner, [(PAYLOAD, KEY), ({**PAYLOAD, 'title': 'Другая тема'}, None)])
    assert sorted(status for status, _ in results) == [201, 409]
    assert next(data for status, data in results if status == 409)['code'] == 'too_many'
    assert TutorMaterial.objects.filter(tutor=owner, study_topic__withdrawn_at__isnull=True).count() == 20


@pytest.mark.django_db(transaction=True)
def test_postgresql_read_during_inflight_create_does_not_reserve_or_duplicate():
    if connection.vendor != 'postgresql':
        pytest.skip('PostgreSQL actual row-lock test')
    owner = make_tutor(1)

    def check_while_post_waits():
        def read():
            close_old_connections()
            try:
                return lookup(client_for(Tutor.objects.select_related('user').get(pk=owner.pk)))
            finally:
                connections.close_all()
        with ThreadPoolExecutor(max_workers=1) as pool:
            assert pool.submit(read).result(timeout=8) == {'status': 'not_found'}

    [(status, material)] = locked_parallel_posts(owner, [(PAYLOAD, KEY)], while_locked=check_while_post_waits)
    assert status == 201
    assert post(client_for(owner), status=201).json() == material
    assert TutorMaterial.objects.filter(tutor=owner).count() == 1
