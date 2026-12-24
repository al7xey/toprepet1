from accounts.serializers import SIGNUP_TERMS_VERSION
from datetime import timedelta
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.utils import timezone

from conftest import Api
from lessons import jobs
from lessons.models import Lesson
from payments.models import PaymentRecord

HOUR = timedelta(hours=1)


@pytest.fixture
def demo(db):
    call_command('seed_demo', verbosity=0)


@pytest.fixture
def olga(demo):
    api = Api()
    api.login_as('olga@mail.ru')
    return api


@pytest.fixture
def anastasia(demo):
    api = Api()
    api.login_as('ekaterina@toprepet.ru')
    return api


def free_slot(api, tutor='ekaterina-morozova', skip=0, lead_hours=6):
    slots = api.get_ok(f'/tutors/{tutor}/slots', {'from': (timezone.now() + timedelta(hours=lead_hours)).isoformat(), 'days': 14})
    free = [s for s in slots if s['available']]
    return free[skip]['start']


def book(api, start, tutor='ekaterina-morozova', kind='regular', **extra):
    return api.call('post', '/bookings', {'tutorId': tutor, 'kind': kind, 'subject': api.get_ok(f'/tutors/{tutor}')["subjects"][0], 'start': start, 'durationMin': 60, **extra})


def test_booking_holds_money_and_hides_the_fee_from_the_student(olga):
    response = book(olga, free_slot(olga), topic='Past Simple')
    assert response.status_code == 201
    lesson = response.json()
    assert lesson['status'] == 'pending' and lesson['payment'] == 'hold' and lesson['price'] == 1320
    assert lesson['tutorPrice'] == 1320  # ученик не видит цену репетитора
    assert 'confirmBy' in lesson
    assert lesson['topic'] == 'Past Simple'
    assert Lesson.objects.get(pk=lesson['id']).topic == 'Past Simple'
    assert PaymentRecord.objects.filter(lesson_id=lesson['id'], kind='hold', amount=1320).exists()


def test_tutor_sees_only_his_own_price(olga, anastasia):
    lesson = book(olga, free_slot(olga)).json()
    seen = anastasia.get_ok(f'/lessons/{lesson["id"]}')
    assert seen['price'] == 1200 and seen['tutorPrice'] == 1200


def test_same_slot_cannot_be_booked_twice(olga):
    start = free_slot(olga)
    assert book(olga, start).status_code == 201
    second = book(olga, start)
    assert second.status_code == 409 and 'занято' in second.json()['message']


def test_booking_is_idempotent_with_key(olga):
    start = free_slot(olga)
    first = olga.call('post', '/bookings', {'tutorId': 'ekaterina-morozova', 'kind': 'regular', 'subject': 'Английский язык', 'start': start, 'durationMin': 60}, HTTP_IDEMPOTENCY_KEY='abc123')
    again = olga.call('post', '/bookings', {'tutorId': 'ekaterina-morozova', 'kind': 'regular', 'subject': 'Английский язык', 'start': start, 'durationMin': 60}, HTTP_IDEMPOTENCY_KEY='abc123')
    assert first.json()['id'] == again.json()['id']
    assert Lesson.objects.filter(idempotency_key='abc123').count() == 1


def test_paid_lesson_needs_a_card_and_declined_card_is_reported(olga):
    olga.call('delete', '/me/cards/card-1', status=204)
    assert book(olga, free_slot(olga)).status_code == 402
    card = olga.post_ok('/me/cards', {'number': '2200 0000 0000 0119', 'expiry': '12/30', 'cvc': '123'}, 201)
    assert card['primary'] is True
    declined = book(olga, free_slot(olga))
    assert declined.status_code == 402 and 'отклонил' in declined.json()['message']
    assert Lesson.objects.filter(student__email='olga@mail.ru', start__gt=timezone.now() + 5 * HOUR, status='pending').count() == 1  # только демо-урок l-2


def test_free_intro_is_one_per_pair_and_uses_tutor_duration(olga):
    tutor = olga.get_ok('/tutors/mikhail-orlov')
    assert tutor['introMinutes'] > 0
    first = book(olga, free_slot(olga, 'mikhail-orlov'), 'mikhail-orlov', 'intro')
    assert first.status_code == 201
    lesson = first.json()
    assert lesson['payment'] == 'none' and lesson['price'] == 0 and lesson['durationMin'] == tutor['introMinutes']
    again = book(olga, free_slot(olga, 'mikhail-orlov', 4), 'mikhail-orlov', 'intro')
    assert again.status_code == 409 and 'уже было' in again.json()['message']
    assert not PaymentRecord.objects.filter(lesson_id=lesson['id']).exists()


def test_cancel_free_until_four_hours_then_money_stays(olga, demo):
    free = olga.post_ok(f'/lessons/{book(olga, free_slot(olga)).json()["id"]}/cancel', {'reason': 'Не получается'})
    assert free['status'] == 'cancelled' and free['payment'] == 'refunded'
    Lesson.objects.filter(id='l-1').update(start=timezone.now() + 3 * HOUR)
    late = olga.post_ok('/lessons/l-1/cancel', {'reason': 'Заболела'})
    assert late['payment'] == 'captured'
    assert olga.call('post', '/lessons/l-1/cancel', {'reason': 'ещё раз'}).status_code == 400


def test_tutor_cancel_always_refunds(olga, anastasia):
    Lesson.objects.filter(id='l-1').update(start=timezone.now() + HOUR)
    cancelled = anastasia.post_ok('/lessons/l-1/cancel', {'reason': 'Заболела'})
    assert cancelled['payment'] == 'refunded' and cancelled['cancelledBy'] == 'tutor'
    assert PaymentRecord.objects.filter(lesson_id='l-1', kind='refund').exists()


def test_confirm_captures_and_decline_releases(olga, anastasia):
    pending = book(olga, free_slot(olga)).json()['id']
    confirmed = anastasia.post_ok(f'/lessons/{pending}/confirm')
    assert confirmed['status'] == 'confirmed' and confirmed['payment'] == 'captured' and confirmed['meetingUrl'] is None
    lesson = Lesson.objects.select_related('tutor').get(pk=pending)
    notice = next(n for n in olga.get_ok('/me/notifications') if n['link'] == f'/me/lessons/{pending}')
    expected_start = lesson.start.astimezone(ZoneInfo('Europe/Moscow')).strftime('%d.%m.%Y в %H:%M МСК')
    assert notice['title'] == 'Запись подтверждена'
    assert notice['text'] == f'{lesson.subject} · {lesson.tutor.name} · {expected_start}'

    other = book(olga, free_slot(olga, skip=3)).json()['id']
    declined = anastasia.post_ok(f'/lessons/{other}/decline', {'reason': 'Занята'})
    assert declined['status'] == 'declined' and declined['payment'] == 'refunded'
    assert PaymentRecord.objects.filter(lesson_id=other, kind='release').exists()
    assert olga.call('post', f'/lessons/{other}/confirm').status_code == 403


def test_access_to_foreign_lessons_is_closed(olga, anastasia):
    stranger = Api()
    stranger.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Пётр', 'email': 'petr.t@mail.ru', 'password': 'Strong-local-test-42!'}, 201)
    assert stranger.call('get', '/lessons/l-1').status_code == 404
    assert stranger.call('post', '/lessons/l-1/cancel', {'reason': 'x'}).status_code == 404
    other_tutor = Api()
    other_tutor.login_as('ekaterina@toprepet.ru')
    assert other_tutor.call('get', '/lessons/l-3').status_code == 404  # урок к другому репетитору


def test_unconfirmed_lessons_expire_and_money_is_released(olga):
    lesson = book(olga, free_slot(olga)).json()['id']
    Lesson.objects.filter(id=lesson).update(confirm_by=timezone.now() - HOUR)
    assert jobs.run_all()['expired_lessons'] >= 1
    seen = olga.get_ok(f'/lessons/{lesson}')
    assert seen['status'] == 'expired' and seen['payment'] == 'refunded'


def test_move_needs_free_slot_and_other_side_answer(olga, anastasia):
    new_start = free_slot(olga, skip=6)
    proposed = olga.post_ok('/lessons/l-1/move', {'start': new_start})
    assert proposed['moveProposal'] == {'start': new_start, 'by': 'student'}
    assert olga.call('post', '/lessons/l-1/move/answer', {'accept': True}).status_code == 403
    answered = anastasia.post_ok('/lessons/l-1/move/answer', {'accept': True})
    assert answered['start'] == new_start and answered['moveProposal'] is None
    assert olga.call('post', '/lessons/l-1/move', {'start': timezone.now().isoformat()}).status_code == 409


def test_result_marking_rules(olga, anastasia):
    assert anastasia.call('post', '/lessons/l-1/result', {'result': 'happened'}).status_code == 400  # ещё не начался
    Lesson.objects.filter(id='l-1').update(start=timezone.now() - 2 * HOUR)
    assert olga.call('post', '/lessons/l-1/result', {'result': 'happened'}).status_code == 403
    assert anastasia.post_ok('/lessons/l-1/result', {'result': 'happened'})['status'] == 'completed'
    Lesson.objects.filter(id='l-3').update(start=timezone.now() - 2 * HOUR)
    refunded = olga.post_ok('/lessons/l-3/result', {'result': 'no_show_tutor'})
    assert refunded['status'] == 'no_show_tutor'


def test_problem_dispute_flow_refund_and_pay(olga, anastasia):
    assert olga.call('post', '/lessons/l-5/problem', {'reason': 'Не было связи', 'text': 'Давно было'}).status_code == 400
    dispute = olga.post_ok('/lessons/l-7/problem', {'reason': 'Репетитор не пришёл', 'text': 'Ждали двадцать минут.'}, 201)
    assert olga.get_ok('/lessons/l-7')['disputeId'] == dispute['id'] and olga.get_ok('/lessons/l-7')['status'] == 'disputed'
    assert olga.call('post', '/lessons/l-7/problem', {'reason': 'ещё', 'text': 'ещё раз'}).status_code == 409
    assert olga.call('post', f'/disputes/{dispute["id"]}/reply', {'text': 'Я не ученик, отвечать не могу'}).status_code == 403
    replied = anastasia.post_ok(f'/disputes/{dispute["id"]}/reply', {'text': 'Я была на связи, ученик не подключился.'})
    assert replied['status'] == 'tutor_replied'
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    assert olga.call('post', f'/admin/disputes/{dispute["id"]}/resolve', {'outcome': 'refund'}).status_code == 403
    resolved = admin.post_ok(f'/admin/disputes/{dispute["id"]}/resolve', {'outcome': 'refund'})
    assert resolved['status'] == 'resolved_refund'
    assert olga.get_ok('/lessons/l-7')['payment'] == 'refunded'
    assert any(n['title'] == 'Спор решён' for n in olga.get_ok('/me/notifications'))


def test_payout_waits_for_tutor_requisites(olga, anastasia):
    Lesson.objects.filter(id='l-1').update(start=timezone.now() - 3 * 24 * HOUR, status='completed')
    assert jobs.run_all()['payouts'] == 0 and Lesson.objects.get(id='l-1').payment == 'captured'
    assert anastasia.get_ok('/tutor/finance')['available'] == 1200 + 1200  # l-1 и l-7 ждут выплаты
    bad = anastasia.call('put', '/tutor/payout', {'inn': '123', 'cardNumber': '2200 0000 0000 1111'})
    assert bad.status_code == 400
    ok = anastasia.call('put', '/tutor/payout', {'inn': '123456789012', 'cardNumber': '2200 0000 0000 1111'}, 200).json()
    assert ok == {'inn': '123456789012', 'cardLast4': '1111', 'selfEmployedConfirmed': True}
    assert jobs.run_all()['payouts'] >= 1
    assert Lesson.objects.get(id='l-1').payment == 'paid_out'
    assert anastasia.get_ok('/tutor/finance')['paidThisMonth'] >= 1200


def test_lists_students_and_tutors_and_lesson_scopes(olga, anastasia):
    upcoming = olga.get_ok('/me/lessons', {'scope': 'upcoming'})
    past = olga.get_ok('/me/lessons', {'scope': 'past'})
    assert [lesson['id'] for lesson in upcoming] == ['l-1', 'l-2', 'l-3']
    assert {lesson['id'] for lesson in past} == {'l-4', 'l-5', 'l-6', 'l-7'}
    assert anastasia.get_ok('/tutor/students')[0]['name'] == 'Ольга'
    assert olga.get_ok('/me/tutors')[0]['name'] in ('Екатерина Морозова', 'Анна Соколова')
    assert olga.call('get', '/tutor/students').status_code == 403


def test_roster_shows_distinct_subjects_from_our_completed_lessons(olga):
    lesson = Lesson.objects.get(pk='l-4')
    tutor_id = lesson.tutor_id
    original = lesson.subject
    for index, (subject, status) in enumerate([('Литература', 'completed'), ('Литература', 'completed'), ('Физика', 'cancelled')]):
        lesson.pk = f'roster-multi-{index}'
        lesson.subject, lesson.status = subject, status
        lesson.start -= timedelta(days=1)
        lesson.save(force_insert=True)
    row = next(item for item in olga.get_ok('/me/tutors') if item['tutorId'] == tutor_id)
    assert row['subjects'] == sorted([original, 'Литература'])
    assert 'subject' in row  # Older clients still read the single-subject field.


def test_hidden_tutor_without_chat_has_no_action_to_create_one(olga):
    from chats.models import Conversation

    lesson = Lesson.objects.get(pk='l-6')
    tutor = lesson.tutor
    tutor.status = 'hidden'
    tutor.save(update_fields=['status'])
    row = next(t for t in olga.get_ok('/me/tutors') if t['tutorId'] == tutor.pk)
    assert row['profileVisible'] is False
    assert row['conversationId'] is None
    assert not Conversation.objects.filter(student=lesson.student, tutor=tutor).exists()


def test_direct_booking_confirms_at_once_and_writes_one_shared_event(olga, anastasia, settings):
    from chats.models import Conversation, Message
    from notifications.models import Notification

    settings.DIRECT_LESSON_PAYMENTS = True
    tutor_id = 'ekaterina-morozova'
    student = Lesson.objects.get(id='l-1').student
    # A direct booking may establish the chat without an earlier student message.
    Conversation.objects.filter(tutor_id=tutor_id, student=student).delete()
    start = free_slot(olga)
    before = PaymentRecord.objects.count()
    payload = {'tutorId': tutor_id, 'kind': 'regular', 'subject': 'Английский язык', 'start': start, 'durationMin': 60}
    response = olga.call('post', '/bookings', payload, 201, HTTP_IDEMPOTENCY_KEY='one-instant-booking')
    booking = response.json()
    assert booking['status'] == 'confirmed'
    assert 'confirmBy' not in booking
    lesson = Lesson.objects.get(pk=booking['id'])
    assert lesson.confirm_by is None
    assert lesson.payment == 'none'
    assert lesson.price == lesson.tutor.price
    assert PaymentRecord.objects.count() == before

    replay = olga.call('post', '/bookings', payload, 201, HTTP_IDEMPOTENCY_KEY='one-instant-booking').json()
    assert replay == booking
    assert Lesson.objects.filter(student=student, start=start).count() == 1
    chat = Conversation.objects.get(tutor_id=tutor_id, student=student)
    event = Message.objects.get(conversation=chat)
    assert event.author_id is None and event.kind == 'event'
    assert 'Запись подтверждена' in event.text and 'МСК' in event.text
    assert chat.first_sent_at is None and chat.first_reply_at is None
    for side in (olga, anastasia):
        assert side.get_ok(f'/conversations/{chat.id}/messages')[0]['id'] == event.id
    notice = Notification.objects.get(user=lesson.tutor.user, link=f'/tutor/lessons/{lesson.id}')
    assert 'Подтвердите' not in notice.text and notice.title == 'Запись подтверждена'
    assert anastasia.call('post', f'/lessons/{lesson.id}/confirm').status_code == 400
    olga.post_ok(f'/conversations/{chat.id}/messages', {'text': 'Приготовить учебник к уроку?'}, 201)
    chat.refresh_from_db()
    assert chat.first_sent_at is not None and chat.first_reply_at is None
    anastasia.post_ok(f'/conversations/{chat.id}/messages', {'text': 'Да, пожалуйста.'}, 201)
    chat.refresh_from_db()
    assert chat.first_reply_at is not None
    jobs.expire_unconfirmed(lesson.start)
    lesson.refresh_from_db()
    assert lesson.status == 'confirmed'


def test_direct_booking_rolls_back_if_chat_event_fails(olga, settings, monkeypatch):
    from chats.models import Conversation, Message
    from lessons import services

    settings.DIRECT_LESSON_PAYMENTS = True
    tutor_id = 'ekaterina-morozova'
    student = Lesson.objects.get(id='l-1').student
    Conversation.objects.filter(tutor_id=tutor_id, student=student).delete()
    start = free_slot(olga)
    before = (Lesson.objects.count(), Conversation.objects.count(), Message.objects.count(), PaymentRecord.objects.count())
    original = services.system_message

    def fail_after_write(*args):
        original(*args)
        raise RuntimeError('test chat failure')

    monkeypatch.setattr(services, 'system_message', fail_after_write)
    assert book(olga, start).status_code == 500
    assert (Lesson.objects.count(), Conversation.objects.count(), Message.objects.count(), PaymentRecord.objects.count()) == before
    monkeypatch.setattr(services, 'system_message', original)
    assert book(olga, start).json()['status'] == 'confirmed'


def test_direct_demo_pending_stays_pending_and_can_be_confirmed(olga, anastasia, settings):
    settings.DIRECT_LESSON_PAYMENTS = True
    old = Lesson.objects.get(id='l-2')
    assert old.status == 'pending' and old.confirm_by is not None
    previous_payment, previous_records = old.payment, PaymentRecord.objects.filter(lesson=old).count()
    assert anastasia.post_ok(f'/lessons/{old.id}/confirm')['status'] == 'confirmed'
    old.refresh_from_db()
    assert old.payment == previous_payment
    assert PaymentRecord.objects.filter(lesson=old).count() == previous_records

def test_both_confirmed_lessons_lack_a_shared_room(olga, anastasia, settings):
    settings.DIRECT_LESSON_PAYMENTS = True
    # The historical field is preserved in storage, but it's not a per-lesson room.
    Lesson.objects.filter(id='l-1').update(meeting_url='https://telemost.yandex.ru/')
    assert olga.get_ok('/lessons/l-1')['meetingUrl'] is None
    ids = []
    for _ in range(2):
        confirmed = book(olga, free_slot(olga)).json()
        ids.append(confirmed['id'])
        assert confirmed['status'] == 'confirmed'
        assert confirmed['meetingUrl'] is None
        assert anastasia.get_ok(f'/lessons/{confirmed["id"]}')['meetingUrl'] is None
    assert len(set(ids)) == 2


def test_cancel_admin_timing_does_not_depend_on_payment(olga, anastasia, settings, monkeypatch):
    settings.DIRECT_LESSON_PAYMENTS = True
    booking = book(olga, free_slot(olga)).json()
    start = Lesson.objects.get(id='l-1').start
    Lesson.objects.filter(id=booking['id']).update(start=start + timedelta(minutes=60))
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    monkeypatch.setattr(timezone, 'now', lambda: start - 4 * HOUR)
    olga.post_ok('/lessons/l-1/cancel', {'reason': 'Точно за 4 часа'})
    monkeypatch.setattr(timezone, 'now', lambda: start - 3 * HOUR)
    anastasia.post_ok(f'/lessons/{booking["id"]}/cancel', {'reason': 'Точно за 4 часа'})
    by_id = {c['lessonId']: c for c in admin.get_ok('/admin/cancellations')}
    assert by_id['l-1']['late'] is False
    assert by_id[booking['id']]['late'] is False
    assert by_id['l-6']['late'] is None
    assert Lesson.objects.get(id='l-1').payment != Lesson.objects.get(id=booking['id']).payment
    Lesson.objects.filter(id=booking['id']).update(cancelled_at=timezone.now() + timedelta(seconds=1))
    by_id = {c['lessonId']: c for c in admin.get_ok('/admin/cancellations')}
    assert by_id[booking['id']]['late'] is True


def test_changed_price_requires_another_confirmation_before_create(olga, settings):
    from tutors.models import Tutor

    settings.DIRECT_LESSON_PAYMENTS = True
    tutor_id = 'ekaterina-morozova'
    start = free_slot(olga)
    Tutor.objects.filter(id=tutor_id).update(price=1500)
    payload = {'tutorId': tutor_id, 'kind': 'regular', 'subject': 'Английский язык', 'start': start, 'durationMin': 60}
    from chats.models import Message

    before_messages = Message.objects.count()
    rejected = olga.call('post', '/bookings', {**payload, 'expectedPrice': 1200}, 409)
    assert rejected.json()['code'] == 'price_changed'
    assert not Lesson.objects.filter(tutor_id=tutor_id, start=start).exists()
    assert Message.objects.count() == before_messages
    selected = olga.call('post', '/bookings', {**payload, 'expectedPrice': 1500}, 201, HTTP_IDEMPOTENCY_KEY='new-price').json()
    repeated = olga.call('post', '/bookings', {**payload, 'expectedPrice': 1500}, 201, HTTP_IDEMPOTENCY_KEY='new-price').json()
    assert selected['price'] == 1500 and selected['id'] == repeated['id']
    assert selected['status'] == 'confirmed'
    assert Lesson.objects.filter(tutor_id=tutor_id, start=start).count() == 1
    assert Message.objects.count() == before_messages + 1


def test_move_lost_slot_is_cleared_after_rejected_acceptance(olga, anastasia, settings):
    settings.DIRECT_LESSON_PAYMENTS = True
    original_start = Lesson.objects.get(id='l-1').start
    start = free_slot(olga, skip=4)
    olga.post_ok('/lessons/l-1/move', {'start': start})
    blocker = Api()
    blocker.login_as('irina.demo@mail.ru')
    assert book(blocker, start).status_code == 201
    failed = anastasia.call('post', '/lessons/l-1/move/answer', {'accept': True}, 409)
    assert failed.json()['code'] == 'slot_taken'
    seen = olga.get_ok('/lessons/l-1')
    assert seen['moveProposal'] is None
    assert Lesson.objects.get(id='l-1').start == original_start
    assert olga.post_ok('/lessons/l-1/move', {'start': free_slot(olga, skip=7)})['moveProposal']


@pytest.mark.parametrize('offset,duration,status,should_warn', [
    (-30, 60, 'confirmed', True),
    (30, 60, 'pending', True),
    (-60, 60, 'confirmed', False),
    (60, 60, 'confirmed', False),
    (0, 60, 'cancelled', False),
])
def test_booking_overlap_warns_but_can_accept_for_two_children(olga, settings, offset, duration, status, should_warn):
    from django.utils.dateparse import parse_datetime

    settings.DIRECT_LESSON_PAYMENTS = True
    start = free_slot(olga, skip=2)
    other = Lesson.objects.get(id='l-3')
    other.status = status
    other.start = parse_datetime(start) + timedelta(minutes=offset)
    other.duration_min = duration
    other.save(update_fields=['status', 'start', 'duration_min'])
    payload = {'tutorId': 'ekaterina-morozova', 'kind': 'regular', 'subject': 'Английский язык', 'start': start, 'durationMin': 60, 'expectedPrice': 1200}
    if should_warn:
        assert olga.call('post', '/bookings', payload, 409).json()['code'] == 'student_overlap'
        assert not Lesson.objects.filter(tutor_id='ekaterina-morozova', start=start).exists()
    assert olga.post_ok('/bookings', {**payload, **({'allowOverlap': True} if should_warn else {})}, 201)['status'] == 'confirmed'


@pytest.mark.parametrize('by_tutor', [False, True])
def test_student_move_overlap_requires_confirmation_and_keeps_original_until_answer(olga, anastasia, by_tutor):
    from django.utils.dateparse import parse_datetime

    lesson = Lesson.objects.get(id='l-1')
    start = free_slot(olga, skip=6)
    other = Lesson.objects.get(id='l-3')
    other.status = 'confirmed'
    other.start = parse_datetime(start) + timedelta(minutes=30)
    other.save(update_fields=['status', 'start'])
    propose_url = '/lessons/l-1/move'
    answer_url = propose_url + '/answer'
    if by_tutor:
        anastasia.post_ok(propose_url, {'start': start})
        failed = olga.call('post', answer_url, {'accept': True, 'allowOverlap': False}, 409)
        assert failed.json()['code'] == 'student_overlap'
        assert olga.get_ok('/lessons/l-1')['moveProposal']['start'] == start
    else:
        failed = olga.call('post', propose_url, {'start': start, 'allowOverlap': False}, 409)
        assert failed.json()['code'] == 'student_overlap'
        assert olga.get_ok('/lessons/l-1')['moveProposal'] is None
        olga.post_ok(propose_url, {'start': start, 'allowOverlap': True})
    assert Lesson.objects.get(id='l-1').start == lesson.start
    approved = (olga if by_tutor else anastasia).post_ok(answer_url, {'accept': True, 'allowOverlap': by_tutor})
    assert approved['start'] == start and approved['moveProposal'] is None
