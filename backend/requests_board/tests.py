import pytest
from django.core.management import call_command
from django.utils import timezone
from datetime import timedelta

from conftest import Api
from requests_board.models import StudyRequest


@pytest.fixture
def world(db):
    call_command('seed_demo', verbosity=0)
    clients = {}
    for key, email in (('olga', 'olga@mail.ru'), ('tutor', 'ekaterina@toprepet.ru'), ('admin', 'admin@toprepet.ru')):
        clients[key] = Api()
        clients[key].login_as(email)
    return clients


NEW = {'subject': 'Физика', 'goal': 'ЕГЭ', 'level': '11 класс', 'budgetMax': 2000, 'schedule': ['Будни вечером'], 'description': 'Нужна подготовка к ЕГЭ по физике, два раза в неделю.'}


def test_feed_is_for_signed_in_users_only(world):
    Api().call('get', '/requests', None, 401)


def test_feed_hides_surnames_and_filters_tutors_by_subject(world):
    feed = world['olga'].get_ok('/requests')
    assert {r['id'] for r in feed} == {'r-1', 'r-2', 'r-3'} and all(' ' not in r['studentName'] for r in feed)
    assert {r['id'] for r in world['olga'].get_ok('/requests', {'subject': 'Английский язык'})} == {'r-2', 'r-3'}
    # Анастасия преподаёт английский и историю: математика ей не видна
    assert {r['subject'] for r in world['tutor'].get_ok('/requests')} == {'Английский язык'}


def test_create_request_validation_and_limit(world):
    olga = world['olga']
    assert olga.call('post', '/requests', {**NEW, 'description': '   '}).status_code == 400
    assert olga.call('post', '/requests', {**NEW, 'description': 'Звоните мне по телефону +7 912 345 67 89 в любое время'}).status_code == 400
    created = olga.post_ok('/requests', NEW, 201)
    assert created['status'] == 'open' and created['responsesCount'] == 0
    for _ in range(3):
        olga.post_ok('/requests', NEW, 201)
    assert olga.call('post', '/requests', NEW).status_code == 409  # r-1 + четыре новых = пять открытых
    assert world['tutor'].call('post', '/requests', NEW).status_code == 403


def test_tutor_responds_once_and_student_sees_price_with_fee(world):
    tutor, olga = world['tutor'], world['olga']
    body = {'price': 1600, 'message': 'Готова заниматься по вечерам, начнём с диагностики уровня.', 'slots': [(timezone.now() + timedelta(days=2)).isoformat()]}
    response = tutor.post_ok('/requests/r-3/responses', body, 201)
    assert response['price'] == 1760 and response['tutorName'] == 'Екатерина Морозова'
    assert tutor.call('post', '/requests/r-3/responses', body).status_code == 409
    assert tutor.call('post', '/requests/r-3/responses', {**body, 'price': 100}).status_code == 400
    assert tutor.call('post', '/requests/r-2/responses', {**body, 'message': 'Пишите в t.me/anastasia, там отвечу быстрее'}).status_code == 400
    assert olga.call('get', '/requests/r-3/responses').status_code == 404  # заявка другого ученика
    assert [x['id'] for x in olga.get_ok('/requests/r-1/responses')] == ['rr-1', 'rr-2']
    mine = tutor.get_ok('/me/responses')
    assert mine[0]['request']['id'] == 'r-3'


def test_expired_and_closed_requests_do_not_accept_responses(world):
    olga, tutor = world['olga'], world['tutor']
    body = {'price': 1600, 'message': 'Готова заниматься по вечерам, начнём с диагностики уровня.', 'slots': []}
    StudyRequest.objects.filter(id='r-2').update(expires_at=timezone.now() - timedelta(hours=1))
    assert tutor.call('post', '/requests/r-2/responses', body).status_code == 400
    assert olga.get_ok('/requests/r-1')['status'] == 'open'
    assert olga.post_ok('/requests/r-1/close')['status'] == 'closed'
    assert olga.call('post', '/requests/r-1/close').status_code == 400
    assert 'r-1' not in [r['id'] for r in olga.get_ok('/requests')]


def test_booking_from_a_response_closes_the_request(world):
    olga = world['olga']
    slots = olga.get_ok('/tutors/anna-sokolova/slots', {'from': (timezone.now() + timedelta(hours=6)).isoformat(), 'days': 14})
    start = next(s['start'] for s in slots if s['available'])
    lesson = olga.post_ok('/bookings', {'tutorId': 'anna-sokolova', 'kind': 'regular', 'subject': 'Математика', 'start': start, 'durationMin': 60, 'requestId': 'r-1'}, 201)
    assert olga.get_ok('/requests/r-1')['status'] == 'booked'
    statuses = {x['tutorId']: x['status'] for x in olga.get_ok('/requests/r-1/responses')}
    assert statuses['anna-sokolova'] == 'accepted' and [v for k, v in statuses.items() if k != 'anna-sokolova'] == ['closed']
    assert lesson['status'] == 'pending'


def test_request_with_several_subjects_and_a_custom_subject(world):
    olga, tutor = world['olga'], world['tutor']
    several = olga.post_ok('/requests', {**NEW, 'subject': None, 'subjects': ['Математика', 'Английский язык'], 'budgetMax': 1000}, 201)
    assert several['subjects'] == ['Математика', 'Английский язык'] and several['subject'] == 'Математика, Английский язык'
    # Анастасия преподаёт английский: заявка, где он среди предметов, ей видна
    assert several['id'] in {r['id'] for r in tutor.get_ok('/requests')}
    custom = olga.post_ok('/requests', {**NEW, 'subject': None, 'subjects': [], 'customSubject': 'Шахматы'}, 201)
    assert custom['subject'] == 'Шахматы' and custom['customSubject'] == 'Шахматы'
    # заявку со своим предметом видят все репетиторы
    assert custom['id'] in {r['id'] for r in tutor.get_ok('/requests')}
    # а заявку по физике Анастасия не видит и откликнуться на неё не может
    physics = olga.post_ok('/requests', {**NEW, 'subject': None, 'subjects': ['Физика']}, 201)
    assert physics['id'] not in {r['id'] for r in tutor.get_ok('/requests')}
    assert tutor.call('post', f"/requests/{physics['id']}/responses", {'price': 1500, 'message': 'Здравствуйте', 'slots': []}).status_code == 403
    assert olga.call('post', '/requests', {**NEW, 'subject': None, 'subjects': []}).status_code == 400


def test_only_owner_can_accept_response_and_open_one_chat_without_lesson(world):
    from chats.models import Conversation
    from lessons.models import Lesson

    student, tutor = Api(), world['tutor']
    student.post_ok('/auth/signup', {'role': 'student', 'name': 'Маша', 'email': 'new-student@example.com', 'password': 'Strong-local-test-42!'}, 201)
    item = student.post_ok('/requests', {**NEW, 'subject': 'Английский язык'}, 201)
    path = f"/requests/{item['id']}/responses"
    reply = tutor.post_ok(path, {'price': 1800, 'message': 'Помогу с грамматикой'}, 201)
    assert student.get_ok(path) == [reply]
    assert student.get_ok('/me/conversations') == []
    accept = f"{path}/{reply['id']}/accept"
    tutor.call('post', accept, {}, 403)
    world['olga'].call('post', accept, {}, 404)
    student.call('post', f'{path}/rr-1/accept', {}, 404)
    assert student.get_ok(path)[0]['status'] == 'sent'
    chat = student.post_ok(accept)
    assert chat['tutorId'] == reply['tutorId']
    assert student.post_ok(accept)['id'] == chat['id']
    assert student.post_ok('/conversations', {'tutorId': reply['tutorId']})['id'] == chat['id']
    assert student.get_ok(path)[0]['status'] == 'accepted'
    assert student.get_ok(f"/requests/{item['id']}")['status'] == 'open'
    assert Conversation.objects.filter(student_id=item['studentId']).count() == 1
    assert not Lesson.objects.filter(student_id=item['studentId']).exists()
    messages = f"/conversations/{chat['id']}/messages"
    assert student.get_ok(messages) == []
    sent = student.post_ok(messages, {'text': 'Можно обсудить программу?'}, 201)
    assert tutor.get_ok(messages)[0]['id'] == sent['id']
    student.post_ok(f"/requests/{item['id']}/close")
    assert student.post_ok(accept)['id'] == chat['id']


def test_response_does_not_write_to_existing_chat_even_on_acceptance(world):
    olga, tutor = world['olga'], world['tutor']
    before = olga.get_ok('/conversations/c-1/messages')
    item = olga.post_ok('/requests', {**NEW, 'subject': 'Английский язык'}, 201)
    path = f"/requests/{item['id']}/responses"
    reply = tutor.post_ok(path, {'price': 1700, 'message': 'Могу заниматься по средам.'}, 201)
    assert olga.get_ok('/conversations/c-1/messages') == before
    assert olga.post_ok(f"{path}/{reply['id']}/accept")['id'] == 'c-1'
    assert olga.get_ok('/conversations/c-1/messages') == before


@pytest.mark.parametrize('state', ['closed', 'expired', 'declined', 'unpublished'])
def test_unavailable_response_never_opens_chat(world, state):
    from requests_board.models import RequestResponse
    from tutors.models import Tutor

    student = world['olga']
    reply = RequestResponse.objects.get(pk='rr-1')
    before = student.get_ok('/me/conversations')
    if state == 'expired':
        StudyRequest.objects.filter(pk='r-1').update(expires_at=timezone.now())
    elif state == 'closed':
        student.post_ok('/requests/r-1/close')
    elif state == 'declined':
        reply.status = 'declined'
        reply.save(update_fields=['status'])
    else:
        Tutor.objects.filter(pk=reply.tutor_id).update(status='draft')
    student.call('post', '/requests/r-1/responses/rr-1/accept', {}, 404 if state == 'unpublished' else 409)
    reply.refresh_from_db()
    assert reply.status != 'accepted'
    assert student.get_ok('/me/conversations') == before
