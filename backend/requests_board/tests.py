from accounts.serializers import SIGNUP_TERMS_VERSION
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


def test_create_request_validation_and_renewal(world):
    olga = world['olga']
    assert olga.call('post', '/requests', {**NEW, 'description': '   '}).status_code == 400
    assert olga.call('post', '/requests', {**NEW, 'description': 'Звоните мне по телефону +7 912 345 67 89 в любое время'}).status_code == 400
    created = olga.post_ok('/requests', NEW, 201)
    assert created['status'] == 'open' and created['responsesCount'] == 0
    assert olga.call('post', '/requests', NEW).status_code == 409
    for i in range(6):
        olga.post_ok('/requests', {**NEW, 'description': f'Задача {i}'}, 201)
    pk = created['id']
    url = f'/requests/{pk}/renew'
    assert olga.call('post', url, {}).status_code == 409
    row = StudyRequest.objects.get(pk=pk)
    assert timedelta(days=6, hours=23) < row.expires_at - timezone.now() <= timedelta(days=7)
    StudyRequest.objects.filter(pk=pk).update(expires_at=timezone.now() - timedelta(minutes=1))
    assert world['tutor'].call('post', url, {}).status_code == 403
    assert olga.post_ok(url, {})['status'] == 'open'
    assert olga.call('post', url, {}).status_code == 409
    assert world['tutor'].call('post', '/requests', NEW).status_code == 403


@pytest.mark.parametrize('entry', ['manual', 'renew', 'assistant'])
def test_cyrillic_duplicate_request_uses_same_rule_at_each_entry(world, entry):
    from assistant.models import AssistantThread

    client = world['olga']
    # Keep goal and level unchanged: only subject and description ignore case.
    draft = {'subject': 'Физика', 'description': 'Разобрать задачу', 'goal': 'Разобрать задачу', 'level': '11 класс'}
    approved = client.post_ok('/requests', {**draft, 'subject': 'ФИЗИКА', 'description': 'РАЗОБРАТЬ ЗАДАЧУ'}, 201)
    active = StudyRequest.objects.get(pk=approved['id'])
    if entry == 'manual':
        path, payload = '/requests', draft
    elif entry == 'renew':
        expired = StudyRequest.objects.create(student=active.student, **draft, expires_at=timezone.now() - timedelta(days=1))
        path, payload = f'/requests/{expired.pk}/renew', {}
    else:
        thread = AssistantThread.objects.create(user=active.student, state={'subjects': ['Физика'], 'goal': draft['goal'], 'level': draft['level']})
        path, payload = f'/assistant/threads/{thread.pk}/request', {'confirm': True}
    count = StudyRequest.objects.filter(student=active.student, expires_at__gt=timezone.now()).count()
    response = client.call('post', path, payload)
    assert (response.status_code, response.json().get('code')) == (409, 'duplicate')
    assert StudyRequest.objects.filter(student=active.student, expires_at__gt=timezone.now()).count() == count


def test_distinct_and_closed_requests_are_not_duplicates(world):
    client = world['olga']
    first = client.post_ok('/requests', NEW, 201)
    # A different subject or a different task on the same subject is not a duplicate.
    client.post_ok('/requests', {**NEW, 'subject': 'Информатика'}, 201)
    client.post_ok('/requests', {**NEW, 'description': 'Разобрать механику'}, 201)
    client.post_ok(f"/requests/{first['id']}/close", {})
    client.post_ok('/requests', {**NEW, 'description': NEW['description'].upper()}, 201)


def test_tutor_responds_once_and_student_sees_price_with_fee(world):
    tutor, olga = world['tutor'], world['olga']
    body = {'price': 1600, 'message': 'Готова заниматься по вечерам, начнём с диагностики уровня.', 'slots': [(timezone.now() + timedelta(days=2)).isoformat()]}
    response = tutor.post_ok('/requests/r-3/responses', body, 201)
    by_id = {r['id']: r for r in tutor.get_ok('/requests')}
    assert by_id['r-3']['respondedByMe'] is True
    assert by_id['r-2']['respondedByMe'] is False
    assert all('respondedByMe' not in r for r in olga.get_ok('/requests'))
    assert response['price'] == 1760 and response['tutorName'] == 'Екатерина Морозова'
    assert tutor.call('post', '/requests/r-3/responses', body).status_code == 409
    assert tutor.call('post', '/requests/r-3/responses', {**body, 'price': 100}).status_code == 400
    assert tutor.call('post', '/requests/r-2/responses', {**body, 'message': 'Пишите в t.me/anastasia, там отвечу быстрее'}).status_code == 400
    assert olga.call('get', '/requests/r-3/responses').status_code == 404  # заявка другого ученика
    assert [x['id'] for x in olga.get_ok('/requests/r-1/responses')] == ['rr-1', 'rr-2']
    mine = tutor.get_ok('/me/responses')
    assert mine[0]['request']['id'] == 'r-3'



@pytest.mark.parametrize('pro_enabled',[False,True])
def test_published_but_paused_tutor_cannot_submit_response(world,settings,pro_enabled):
    from requests_board.models import RequestResponse
    from tutors.models import Tutor

    settings.PRO_SANDBOX=pro_enabled
    api=world['tutor']
    if pro_enabled:
        assert api.post_ok('/tutor/pro',{'action':'trial','revision':0})['tier']=='trial'
    tutor=Tutor.objects.get(user__email='ekaterina@toprepet.ru')
    tutor.owner_paused=True
    tutor.save(update_fields=['owner_paused'])
    assert tutor.status=='published'
    assert api.get_ok('/tutor/placement')['visible'] is False
    before=RequestResponse.objects.filter(tutor=tutor).count()
    response=api.call('post','/requests/r-3/responses',{'price':1600,'message':'Помогу с темой','slots':[]},400)
    assert response.json()['message']=='Для отклика нужна видимая анкета'
    assert RequestResponse.objects.filter(tutor=tutor).count()==before


def test_expired_and_closed_requests_do_not_accept_responses(world):
    olga, tutor = world['olga'], world['tutor']
    body = {'price': 1600, 'message': 'Готова заниматься по вечерам, начнём с диагностики уровня.', 'slots': []}
    StudyRequest.objects.filter(id='r-2').update(expires_at=timezone.now() - timedelta(hours=1))
    assert tutor.call('post', '/requests/r-2/responses', body).status_code == 400
    assert olga.get_ok('/requests/r-1')['status'] == 'open'
    assert olga.post_ok('/requests/r-1/close')['status'] == 'closed'
    assert olga.call('post', '/requests/r-1/close').status_code == 400
    assert 'r-1' not in [r['id'] for r in olga.get_ok('/requests')]


def test_booking_from_a_response_closes_the_request_only_after_confirmation(world):
    from lessons import jobs
    from lessons.models import Lesson

    olga = world['olga']
    anna = Api()
    anna.login_as('anna@toprepet.ru')
    tutor = 'anna-sokolova'
    slots = olga.get_ok(f'/tutors/{tutor}/slots', {'from': (timezone.now() + timedelta(hours=6)).isoformat(), 'days': 14})
    start, second_start, third_start = [s['start'] for s in slots if s['available']][:3]
    payload = {'tutorId': tutor, 'kind': 'regular', 'subject': 'Математика', 'start': start, 'durationMin': 60, 'requestId': 'r-1'}
    first = olga.post_ok('/bookings', payload, 201)
    statuses = {x['tutorId']: x['status'] for x in olga.get_ok('/requests/r-1/responses')}
    assert first['status'] == 'pending' and olga.get_ok('/requests/r-1')['status'] == 'open'
    assert olga.get_ok('/requests/r-1')['linkedLesson'] == {'id': first['id'], 'status': 'pending'}
    assert 'linkedLesson' not in anna.get_ok('/requests/r-1')
    assert 'linkedLesson' not in world['admin'].get_ok('/requests/r-1')
    from accounts.models import User
    User.objects.create_user('other-qa@example.invalid', 'demo', id='qa-other-student', name='Другой ученик', role='student', email_verified=True, onboarded=True)
    other = Api()
    other.login_as('other-qa@example.invalid')
    assert other.call('get', '/requests/r-1').status_code == 404

    assert all(value == 'sent' for value in statuses.values())
    assert olga.call('post', '/bookings', {**payload, 'start': second_start}, 409).json()['code'] == 'booking_pending'
    assert anna.post_ok(f'/lessons/{first["id"]}/decline', {'reason': 'Не получается'})['status'] == 'declined'
    assert olga.get_ok('/requests/r-1')['linkedLesson'] is None
    second = olga.post_ok('/bookings', {**payload, 'start': second_start}, 201)
    Lesson.objects.filter(id=second['id']).update(confirm_by=timezone.now() - timedelta(minutes=1))
    jobs.expire_unconfirmed(timezone.now())
    assert olga.get_ok(f'/lessons/{second["id"]}')['status'] == 'expired'
    assert olga.get_ok('/requests/r-1')['status'] == 'open'
    third = olga.post_ok('/bookings', {**payload, 'start': third_start}, 201)
    assert anna.post_ok(f'/lessons/{third["id"]}/confirm')['status'] == 'confirmed'
    assert olga.get_ok('/requests/r-1')['status'] == 'booked'
    assert olga.get_ok('/requests/r-1')['linkedLesson'] == {'id': third['id'], 'status': 'confirmed'}
    statuses = {x['tutorId']: x['status'] for x in olga.get_ok('/requests/r-1/responses')}
    assert statuses[tutor] == 'accepted' and [v for k, v in statuses.items() if k != tutor] == ['closed']


def test_booking_from_a_response_cannot_change_its_subject(world):
    from tutors.models import Tutor

    olga = world['olga']
    tutor = 'anna-sokolova'
    Tutor.objects.filter(pk=tutor).update(subjects=['Математика', 'Физика'])
    StudyRequest.objects.filter(id='r-1').update(subject='Физика', subjects=['Физика'])
    slots = olga.get_ok(f'/tutors/{tutor}/slots', {'from': (timezone.now() + timedelta(hours=6)).isoformat(), 'days': 14})
    start = next(s['start'] for s in slots if s['available'])
    payload = {'tutorId': tutor, 'kind': 'regular', 'subject': 'Математика', 'start': start, 'durationMin': 60, 'requestId': 'r-1'}
    assert olga.call('post', '/bookings', payload, 400).json()['message'] == 'Выберите предмет из заявки'
    assert olga.post_ok('/bookings', {**payload, 'subject': 'Физика'}, 201)['subject'] == 'Физика'


def test_request_with_several_subjects_and_a_custom_subject(world):
    olga, tutor = world['olga'], world['tutor']
    assert olga.call('post', '/requests', {**NEW, 'subjects': ['Математика', 'Английский язык']}).status_code == 400
    assert olga.call('post', '/requests', {**NEW, 'subjects': ['Математика'], 'customSubject': 'Шахматы'}).status_code == 400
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
    student.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Маша', 'email': 'new-student@example.com', 'password': 'Strong-local-test-42!'}, 201)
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
    notifications = [n for n in tutor.get_ok('/me/notifications') if n['title'] == 'Отклик принят']
    assert len(notifications) == 1 and notifications[0]['link'] == f"/tutor/chats/{chat['id']}"
    assert any(c['id'] == chat['id'] for c in tutor.get_ok('/me/conversations'))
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


@pytest.mark.parametrize('state', ['closed', 'declined', 'unpublished'])
def test_unavailable_response_never_opens_chat(world, state):
    from requests_board.models import RequestResponse
    from tutors.models import Tutor

    student = world['olga']
    reply = RequestResponse.objects.get(pk='rr-1')
    before = student.get_ok('/me/conversations')
    if state == 'closed':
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


@pytest.mark.parametrize('state', ['expired', 'paused'])
def test_owner_can_contact_received_offer_without_renewal_or_booking(world, settings, state):
    from requests_board.models import RequestResponse
    from lessons.models import Lesson
    student, tutor = world['olga'], world['tutor']
    item = StudyRequest.objects.get(pk='r-1')
    if state == 'expired':
        StudyRequest.objects.filter(pk=item.pk).update(expires_at=timezone.now())
    else:
        settings.PLUS_PREVIEW = True
        # A newer open request occupies the free plan's only live slot.
        StudyRequest.objects.create(student=item.student, subject='Биология', description='Новая задача',
                                    expires_at=timezone.now() + timedelta(days=7))
    assert student.get_ok('/requests/r-1')['status'] == state
    assert 'r-1' not in {r['id'] for r in tutor.get_ok('/requests')}
    before = Lesson.objects.count()
    chat = student.post_ok('/requests/r-1/responses/rr-1/accept')
    messages = student.get_ok(f"/conversations/{chat['id']}/messages")
    assert student.post_ok('/requests/r-1/responses/rr-1/accept')['id'] == chat['id']
    assert student.get_ok(f"/conversations/{chat['id']}/messages") == messages
    assert RequestResponse.objects.get(pk='rr-1').status == 'accepted'
    assert student.get_ok('/requests/r-1')['status'] == state and Lesson.objects.count() == before


def test_length_limits_reject_without_truncating_the_request_or_response(world):
    student, tutor = world['olga'], world['tutor']
    description = 'а' * 3000
    student.call('post', '/requests', {**NEW, 'description': description + 'б'}, 400)
    valid = student.post_ok('/requests', {**NEW, 'description': description}, 201)
    assert valid['description'] == description
    path = '/requests/r-3/responses'
    message = 'я' * 2000
    data = {'price': 1800, 'message': message}
    tutor.call('post', path, {**data, 'message': message + 'б'}, 400)
    assert tutor.post_ok(path, data, 201)['message'] == message


def test_pro_preview_and_no_double_charge(world, settings):
    settings.PRO_SANDBOX = True
    tutor = world['tutor']
    from payments.models import ProAccess, ProReceipt
    from tutors.placement import visible_tutors
    body = {'price': 1600, 'message': 'Помогу разобраться с темой', 'slots': []}
    assert tutor.call('post', '/requests/r-3/responses', body).status_code == 403
    data = tutor.post_ok('/tutor/pro', {'action': 'trial', 'revision': 0})
    assert data['tier'] == 'trial'
    access = ProAccess.objects.get(tutor__user__email='ekaterina@toprepet.ru')
    trial_end = access.trial_until
    buy = {'action': 'sandbox', 'price': 499, 'revision': 1}
    assert tutor.post_ok('/tutor/pro', buy)['tier'] == 'paid'
    assert tutor.call('post', '/tutor/pro', buy).status_code == 409
    assert ProReceipt.objects.filter(access=access).count() == 1
    access.refresh_from_db()
    assert access.trial_until == trial_end + timedelta(days=30)
    assert tutor.get_ok('/tutor/placement')['pro']['tier'] == 'paid'
    assert tutor.get_ok('/tutors')['items'][0]['id'] == access.tutor_id
    tutor.post_ok('/tutor/pro', {'action': 'link', 'revision': 2})
    assert not visible_tutors().filter(pk=access.tutor_id).exists()
    assert Api().get_ok('/tutors/' + access.tutor_id)['canContact'] is False
    tutor.post_ok('/requests/r-3/responses', body, 201)
    tutor.post_ok('/tutor/pro', {'action': 'catalog', 'revision': 3})
    ProAccess.objects.filter(pk=access.pk).update(paid_until=timezone.now(), trial_until=timezone.now())
    assert visible_tutors().filter(pk=access.tutor_id).exists()
    assert tutor.get_ok('/tutor/placement')['pro']['tier'] == 'free'
    assert tutor.call('post', '/tutor/pro', {'action': 'trial', 'revision': 4}).status_code == 409


def test_pro_sandbox_disabled(world, settings):
    settings.PRO_SANDBOX = False
    assert world['tutor'].call('post', '/tutor/pro', {'action': 'sandbox', 'price': 499, 'revision': 0}).status_code == 404


def test_strict_budget_and_duration(world, settings):
    settings.DIRECT_LESSON_PAYMENTS = True
    item = world['olga'].post_ok('/requests', {**NEW, 'subject': 'Английский язык', 'budgetMax': 1000, 'strictBudget': True}, 201)
    url = f"/requests/{item['id']}/responses"
    tutor = world['tutor']
    offer = {'message': 'Разберём грамматику', 'durationMin': 60, 'price': 1000}
    assert tutor.call('post', url, {**offer, 'price': 1001}).status_code == 400
    assert tutor.call('post', url, {**offer, 'durationMin': -1}).status_code == 400
    reply = tutor.post_ok(url, offer, 201)
    assert reply['durationMin'] == 60 and reply['price'] == 1000


def test_closed_recruitment_preserves_existing_offer(world, settings):
    from requests_board.models import RequestResponse
    settings.PRO_SANDBOX = True
    reply = RequestResponse.objects.get(pk='rr-1')
    reply.tutor.owner_paused = True
    reply.tutor.save(update_fields=['owner_paused'])
    world['olga'].post_ok('/requests/r-1/responses/rr-1/accept', {})
    reply.refresh_from_db()
    assert reply.status == 'accepted'


def test_plus_request_choice(world, settings):
    from learning.models import PracticePlan
    settings.PLUS_PREVIEW = True
    student = world['olga']
    assert student.call('post', '/requests', NEW).status_code == 409
    student.post_ok('/me/practice', {'revision': 0, 'action': 'trial'})
    item = student.post_ok('/requests', NEW, 201)
    student.post_ok('/me/practice', {'revision': 1, 'action': 'prefer', 'request': 'r-1'})
    PracticePlan.objects.update(trial_end=timezone.now())
    assert student.get_ok('/requests/' + item['id'])['status'] == 'paused'
    assert student.get_ok('/requests/r-1')['status'] == 'open'
    assert item['id'] not in {x['id'] for x in student.get_ok('/requests')}
