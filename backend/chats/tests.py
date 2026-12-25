from accounts.serializers import SIGNUP_TERMS_VERSION
import pytest
from django.core.management import call_command

from conftest import Api


@pytest.fixture
def world(db):
    call_command('seed_demo', verbosity=0)
    clients = {}
    for key, email in (('olga', 'olga@mail.ru'), ('tutor', 'ekaterina@toprepet.ru')):
        clients[key] = Api()
        clients[key].login_as(email)
    return clients


def test_each_side_sees_the_other_as_peer(world):
    olga, tutor = world['olga'], world['tutor']
    mine = olga.get_ok('/me/conversations')
    assert mine[0]['peerName'] == 'Екатерина Морозова' and mine[0]['peerRole'] == 'tutor' and mine[0]['unread'] == 1
    theirs = tutor.get_ok('/me/conversations')
    assert theirs[0]['peerName'] == 'Ольга' and theirs[0]['peerRole'] == 'student' and theirs[0]['peerPhoto'] is None


def test_reading_resets_unread_and_sending_updates_the_dialog(world):
    olga, tutor = world['olga'], world['tutor']
    assert len(olga.get_ok('/conversations/c-1/messages')) == 5
    olga.post_ok('/conversations/c-1/read', {}, 204)
    assert olga.get_ok('/me/conversations')[0]['unread'] == 0
    sent = olga.post_ok('/conversations/c-1/messages', {'text': 'Здравствуйте! Есть время в среду?'}, 201)
    assert sent['kind'] == 'text' and sent['authorId'] == 'u-student'
    conv = tutor.get_ok('/me/conversations')[0]
    assert conv['lastMessage'] == 'Здравствуйте! Есть время в среду?' and conv['unread'] == 1
    assert any(n['title'] == 'Новое сообщение' for n in tutor.get_ok('/me/notifications'))
    assert tutor.get_ok('/conversations/c-1')['peerName'] == 'Ольга'


def test_contacts_are_blocked_in_messages(world):
    olga = world['olga']
    for text in ('Мой телефон 8 (912) 345-67-89', 'Пишите в t.me/someone', 'мой ник @anastasia_best', 'почта test@mail.ru'):
        response = olga.call('post', '/conversations/c-1/messages', {'text': text})
        assert response.status_code == 400 and 'запрещены' in response.json()['message']
    assert olga.call('post', '/conversations/c-1/messages', {'text': '   '}).status_code == 400


def test_foreign_dialogs_are_hidden(world):
    stranger = Api()
    stranger.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Пётр', 'email': 'petr.c@mail.ru', 'password': 'Strong-local-test-42!'}, 201)
    for method, path in (('get', '/conversations/c-1'), ('get', '/conversations/c-1/messages'), ('post', '/conversations/c-1/messages')):
        assert stranger.call(method, path, {'text': 'привет'}).status_code == 404
    assert stranger.get_ok('/me/conversations') == []


def test_open_conversation_is_idempotent_and_needs_a_published_tutor(world):
    olga = world['olga']
    first = olga.post_ok('/conversations', {'tutorId': 'sofia-alekseeva'})
    again = olga.post_ok('/conversations', {'tutorId': 'sofia-alekseeva'})
    assert first['id'] == again['id'] and first['peerRole'] == 'tutor'
    assert olga.call('post', '/conversations', {'tutorId': 'nope'}).status_code == 404
    assert world['tutor'].call('post', '/conversations', {'tutorId': 'sofia-alekseeva'}).status_code == 403


def test_report_with_block_stops_the_dialog(world):
    olga, tutor = world['olga'], world['tutor']
    assert olga.call('post', '/conversations/c-1/report', {'reason': ''}).status_code == 400
    olga.call('post', '/conversations/c-1/report', {'reason': 'Спам', 'block': True}, 201)
    blocked = tutor.call('post', '/conversations/c-1/messages', {'text': 'Здравствуйте'})
    assert blocked.status_code == 403 and 'заблокирован' in blocked.json()['message']
    assert olga.get_ok('/conversations/c-1')['blocked'] is True


def test_message_is_read_after_the_other_side_opens_the_dialog(world):
    olga, tutor = world['olga'], world['tutor']
    sent = olga.post_ok('/conversations/c-1/messages', {'text': 'Здравствуйте! Есть время в среду?'}, 201)
    assert sent['read'] is False
    mine = [m for m in olga.get_ok('/conversations/c-1/messages') if m['id'] == sent['id']][0]
    assert mine['read'] is False  # собеседник ещё не открывал диалог
    tutor.post_ok('/conversations/c-1/read', {}, 204)
    tutor.get_ok('/conversations/c-1/messages')
    mine = [m for m in olga.get_ok('/conversations/c-1/messages') if m['id'] == sent['id']][0]
    assert mine['read'] is True


def test_photo_message(world, settings, tmp_path):
    import io

    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image
    settings.MEDIA_ROOT = tmp_path
    buf = io.BytesIO()
    Image.new('RGB', (8, 8), 'blue').save(buf, 'PNG')
    ok = world['olga'].post('/conversations/c-1/messages', {'file': SimpleUploadedFile('a.png', buf.getvalue(), 'image/png'), 'text': 'Вот задание'}, format='multipart')
    assert ok.status_code == 201
    body = ok.json()
    assert body['kind'] == 'photo' and body['imageUrl'].endswith('/image') and body['text'] == 'Вот задание'
    bad = world['olga'].post('/conversations/c-1/messages', {'file': SimpleUploadedFile('a.png', b'not an image', 'image/png')}, format='multipart')
    assert bad.status_code == 400



def test_user_deletes_only_own_message(world):
    olga, tutor = world['olga'], world['tutor']
    sent = olga.post_ok('/conversations/c-1/messages', {'text': 'Это сообщение удалим'}, 201)
    path = f"/conversations/c-1/messages/{sent['id']}"
    tutor.call('delete', path, status=404)  # чужое сообщение удалить нельзя
    olga.call('delete', path, status=204)
    assert all(m['id'] != sent['id'] for m in olga.get_ok('/conversations/c-1/messages'))
    olga.call('delete', path, status=404)


def test_private_empty_draft_only_becomes_visible_after_a_message(world):
    student, tutor = Api(), world['tutor']
    student.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Маша', 'email': 'new-chat-draft@example.com', 'password': 'Strong-local-test-42!'}, 201)
    chat = student.post_ok('/conversations', {'tutorId': 'ekaterina-morozova'})
    assert student.get_ok('/me/conversations')[0]['id'] == chat['id']
    assert all(c['id'] != chat['id'] for c in tutor.get_ok('/me/conversations'))
    assert student.post_ok('/conversations', {'tutorId': 'ekaterina-morozova'})['id'] == chat['id']
    url = f"/conversations/{chat['id']}/messages"
    student.post_ok(url, {'text': 'Хочу подготовиться к экзамену.'}, 201)
    assert sum(c['id'] == chat['id'] for c in tutor.get_ok('/me/conversations')) == 1


def test_delete_last_unread_does_not_suppress_next_notification(world):
    student, tutor = world['olga'], world['tutor']
    url = '/conversations/c-1/messages'
    tutor.post_ok('/conversations/c-1/read', {}, 204)
    first = student.post_ok(url, {'text': 'Первый текст'}, 201)

    def state():
        unread = tutor.get_ok('/me/conversations')[0]['unread']
        notices = [n for n in tutor.get_ok('/me/notifications') if n['title'] == 'Новое сообщение' and not n['read']]
        return unread, len(notices)

    assert state() == (1, 1)
    student.call('delete', url + '/' + first['id'], status=204)
    assert state() == (0, 0)
    student.post_ok(url, {'text': 'Второй текст'}, 201)
    assert state() == (1, 1)


def test_read_through_older_message_preserves_later_unread(world):
    student, tutor = world['olga'], world['tutor']
    url = '/conversations/c-1/messages'
    first = student.post_ok(url, {'text': 'Открытый текст'}, 201)['id']
    second = student.post_ok(url, {'text': 'Новый текст ниже'}, 201)['id']
    tutor.post_ok('/conversations/c-1/read', {'throughMessageId': first}, 204)
    result = {m['id']: m['read'] for m in student.get_ok(url)}
    assert result[first] and not result[second]
    assert tutor.get_ok('/me/conversations')[0]['unread'] == 1


def test_unreachable_tutor_is_removed_from_new_contacts_but_existing_chat_is_preserved(world):
    from tutors.models import Tutor

    student = world['olga']
    tutor_id = 'ekaterina-morozova'
    tutor = Tutor.objects.get(pk=tutor_id)
    tutor.user.is_active = False
    tutor.user.save(update_fields=['is_active'])
    public = Api()
    assert not any(t['id'] == tutor_id for t in public.get_ok('/tutors')['items'])
    public.call('get', f'/tutors/{tutor_id}', status=404)
    stranger = Api()
    stranger.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Маша', 'email': 'new-unreachable@example.com', 'password': 'Strong-local-test-42!'}, 201)
    stranger.call('post', '/conversations', {'tutorId': tutor_id}, 404)
    assert student.get_ok('/conversations/c-1/messages')
    assert student.post_ok('/conversations', {'tutorId': tutor_id})['id'] == 'c-1'
    error = student.call('post', '/conversations/c-1/messages', {'text': 'Уточните время'}, 409)
    assert error.json()['code'] == 'recipient_unavailable'


def test_fixture_tutors_are_not_public_outside_debug(world, settings):
    public = Api()
    assert public.get_ok('/tutors')['items']
    settings.DEBUG = settings.TESTING = False
    assert public.get_ok('/tutors')['items'] == []
    public.call('get', '/tutors/ekaterina-morozova', status=404)


def test_unstarted_chat_does_not_bypass_a_profile_now_hidden(world):
    from tutors.models import Tutor

    student = Api()
    student.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Маша', 'email': 'hidden-chat@example.com', 'password': 'Strong-local-test-42!'}, 201)
    tutor_id = 'ekaterina-morozova'
    chat = student.post_ok('/conversations', {'tutorId': tutor_id})
    Tutor.objects.filter(pk=tutor_id).update(status='hidden')
    student.call('post', '/conversations', {'tutorId': tutor_id}, 404)
    student.call('post', f"/conversations/{chat['id']}/messages", {'text': 'Добрый день!'}, 409)
    world['olga'].post_ok('/conversations/c-1/messages', {'text': 'Действующий диалог'}, 201)


def test_both_chat_participants_can_report_and_moderator_can_find_claim_and_resolve(world):
    from accounts.models import User

    student, tutor = world['olga'], world['tutor']
    report_url = '/conversations/c-1/report'
    student.call('post', report_url, {'reason': 'а' * 301}, 400)
    first = student.post_ok(report_url, {'reason': 'Навязчивые сообщения', 'block': True}, 201)['id']
    second = tutor.post_ok(report_url, {'reason': 'Нужна проверка переписки'}, 201)['id']
    assert first != second
    assert student.call('get', '/admin/chat-reports', {'id': first}).status_code == 403
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    assert len(admin.get_ok('/admin/chat-reports')['items']) == 2
    case = admin.get_ok('/admin/chat-reports', {'id': first})['items'][0]
    assert case['id'] == first and case['fromRole'] == 'student' and case['blocked']
    assert 'messages' not in case
    assert admin.get_ok('/admin/chat-reports', {'id': second})['items'][0]['fromRole'] == 'tutor'
    decision_url = f'/admin/chat-reports/{first}'
    admin.call('post', decision_url, {'action': 'resolve', 'outcome': 'confirmed'}, 409)
    assert admin.post_ok(decision_url, {'action': 'assign'})['assignedToMe']
    User.objects.create_user(name='Другой модератор', email='second.mod@example.com', password='demo', role='admin', is_staff=True)
    another = Api()
    another.login_as('second.mod@example.com')
    another.call('post', decision_url, {'action': 'assign'}, 409)
    closed = admin.post_ok(decision_url, {'action': 'resolve', 'outcome': 'confirmed'})
    assert closed['outcome'] == 'confirmed' and closed['resolvedAt'] and closed['assigneeName']
    assert [case['id'] for case in admin.get_ok('/admin/chat-reports', {'status': 'resolved'})['items']] == [first]
    assert any(first in n['text'] and n['title'] == 'Жалоба рассмотрена' for n in student.get_ok('/me/notifications'))
    assert tutor.call('post', '/conversations/c-1/messages', {'text': 'Добрый день!'}).status_code == 403


@pytest.mark.parametrize('sender,recipient', [('olga', 'tutor'), ('tutor', 'olga')])
def test_retry_of_committed_text_is_a_receipt_not_another_send(world, sender, recipient):
    from uuid import uuid4

    url = '/conversations/c-1/messages'
    peer, author = world[recipient], world[sender]
    peer.post_ok('/conversations/c-1/read', {}, 204)
    data = {'text': 'Уточним время занятия?', 'clientRequestId': str(uuid4())}
    original = author.post_ok(url, data, 201)
    # A connection can drop after the first transaction has committed.
    replay = author.post_ok(url, data, 200)
    assert replay['id'] == original['id']
    assert peer.get_ok('/conversations/c-1')['unread'] == 1
    assert [m['id'] for m in peer.get_ok(url) if m['text'] == data['text']] == [original['id']]
    peer.post_ok('/conversations/c-1/read', {}, 204)
    assert author.post_ok(url, data)['read'] is True
    assert peer.get_ok('/conversations/c-1')['unread'] == 0
    assert author.call('post', url, {**data, 'text': 'Другой вопрос'}, 409).json()['code'] == 'idempotency_conflict'
    # The same sentence can intentionally be sent twice, or by the other person.
    assert author.post_ok(url, {**data, 'clientRequestId': str(uuid4())}, 201)['id'] != original['id']
    assert peer.post_ok(url, data, 201)['id'] != original['id']


@pytest.mark.django_db(transaction=True)
def test_overlapping_text_retries_commit_one_message():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from uuid import uuid4

    from django.db import connection, connections
    from chats.models import Conversation, Message

    if connection.vendor != 'postgresql':
        pytest.skip('Concurrent row locks require PostgreSQL')
    call_command('seed_demo', verbosity=0)
    url = '/conversations/c-1/messages'
    clients = [Api(), Api()]
    for client in clients:
        client.login_as('olga@mail.ru')
    conversation = Conversation.objects.get(pk='c-1')
    start_unread = conversation.unread_tutor
    data = {'text': 'Уточняем время занятия.', 'clientRequestId': str(uuid4())}
    start = Barrier(2)

    def send(client):
        try:
            start.wait(timeout=10)
            response = client.call('post', url, data)
            return response.status_code, response.json()['id']
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, clients))
    assert sorted(status for status, _ in results) == [200, 201]
    assert len({message_id for _, message_id in results}) == 1
    assert Message.objects.filter(client_request_id=data['clientRequestId']).count() == 1
    conversation.refresh_from_db()
    assert conversation.unread_tutor == start_unread + 1


@pytest.mark.parametrize('block', [False, True])
def test_report_retry_returns_receipt_without_duplicate_or_reblock(world, block):
    from uuid import uuid4

    from chats.models import Conversation, ConversationReport
    from notifications.models import Notification

    student, tutor = world['olga'], world['tutor']
    url = '/conversations/c-1/report'
    data = {'reason': 'Локальная проверка жалобы', 'block': block, 'clientRequestId': str(uuid4())}
    student.call('post', url, {**data, 'clientRequestId': 'invalid'}, 400)
    original = student.post_ok(url, data, 201)
    assert original['blocked'] is block
    assert student.post_ok(url, data, 200) == original
    assert ConversationReport.objects.filter(conversation_id='c-1').count() == 1
    link = '/admin/chat-reports?id=' + original['id']
    count = Notification.objects.filter(link=link).count()
    assert count > 0
    assert student.call('post', url, {**data, 'reason': 'Другая причина'}, 409).json()['code'] == 'idempotency_conflict'
    assert student.call('post', url, {**data, 'block': not block}, 409).json()['code'] == 'idempotency_conflict'
    assert Notification.objects.filter(link=link).count() == count
    # Current conversation state wins over the original requested block; no replay side effects.
    Conversation.objects.filter(pk='c-1').update(blocked=False)
    assert student.post_ok(url, data, 200) == {'id': original['id'], 'blocked': False}
    assert not Conversation.objects.get(pk='c-1').blocked
    assert ConversationReport.objects.filter(conversation_id='c-1').count() == 1
    assert Notification.objects.filter(link=link).count() == count
    # New explicit report or the other participant, even with the same reason, is independent.
    distinct = student.post_ok(url, {**data, 'clientRequestId': str(uuid4()), 'block': False}, 201)
    assert distinct['id'] != original['id']
    other = tutor.post_ok(url, {**data, 'block': False}, 201)
    assert other['id'] != original['id']
    legacy = student.post_ok(url, {'reason': data['reason'], 'block': False}, 201)
    assert legacy['id'] not in {original['id'], distinct['id'], other['id']}
    assert ConversationReport.objects.filter(conversation_id='c-1').count() == 4
    unauthorized = Api()
    unauthorized.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student',
        'name': 'Проверка', 'email': str(uuid4())+'@example.invalid', 'password': 'Strong-local-test-42!'}, 201)
    unauthorized.call('post', url, data, 404)
    assert ConversationReport.objects.filter(conversation_id='c-1').count() == 4


@pytest.mark.django_db(transaction=True)
def test_overlapping_report_attempts_commit_one_case():
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from uuid import uuid4

    from django.db import connection, connections
    from chats.models import ConversationReport
    from notifications.models import Notification

    if connection.vendor != 'postgresql':
        pytest.skip('Concurrent row locks require PostgreSQL')
    call_command('seed_demo', verbosity=0)
    clients = [Api(), Api()]
    for client in clients:
        client.login_as('olga@mail.ru')
    url = '/conversations/c-1/report'
    data = {'reason': 'Проверка одновременного повтора', 'block': True, 'clientRequestId': str(uuid4())}
    start = Barrier(2)

    def send(client):
        try:
            start.wait(timeout=10)
            response = client.call('post', url, data)
            return response.status_code, response.json()['id']
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(send, clients))
    assert sorted(status for status, _ in results) == [200, 201]
    ids = {case_id for _, case_id in results}
    assert len(ids) == 1
    case = ConversationReport.objects.get(conversation_id='c-1')
    assert ids == {case.pk}
    notices = Notification.objects.filter(link='/admin/chat-reports?id='+case.pk)
    assert notices.exists()
    assert notices.count() == notices.values('user_id').distinct().count()
