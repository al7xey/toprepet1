"""Synthetic fixture for restore-drill.sh, not a way to back up real data."""

from pathlib import Path
from stat import S_IMODE

from accounts.models import User
from chats.models import Conversation, Message
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from tutors.models import Tutor

EMAIL = 'restore-student@example.invalid'
OWNER_EMAIL = 'drill-owner@example.invalid'
SUBJECT = 'Математика'
PRICE = 1_200
BOOKING_KEY = 'synthetic-restore-direct-booking'
AVATAR = 'avatars/restore.svg'
AVATAR_BYTES = b'<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>'
ATTACHMENT = 'messages/restore.txt'
ATTACHMENT_BYTES = b'TopRepet synthetic private attachment\n'
MESSAGE = 'Synthetic restore drill message'


def seed():
    student = User.objects.create_user(EMAIL, name='Synthetic Student')
    tutor = Tutor.objects.create(
        name='Synthetic Tutor',
        photo=default_storage.url(default_storage.save(AVATAR, ContentFile(AVATAR_BYTES))),
        status='published',
    )
    conversation = Conversation.objects.create(tutor=tutor, student=student)
    message = Message(conversation=conversation, author=student, text=MESSAGE)
    message.attachment.save('restore.txt', ContentFile(ATTACHMENT_BYTES))


def verify():
    student = User.objects.get(email=EMAIL)
    message = Message.objects.select_related('conversation__tutor').get(author=student, text=MESSAGE)
    assert message.conversation.student_id == student.pk, 'chat is not tied to restored account'
    assert message.conversation.tutor.photo == default_storage.url(AVATAR), 'public file reference changed'
    with default_storage.open(AVATAR, 'rb') as avatar:
        assert avatar.read() == AVATAR_BYTES, 'public bytes changed'
    assert message.attachment.name == ATTACHMENT, 'private file reference changed'
    with message.attachment.open('rb') as attachment:
        assert attachment.read() == ATTACHMENT_BYTES, 'private bytes changed'
    assert S_IMODE(Path(message.attachment.path).stat().st_mode) == 0o600, 'private file permissions changed'
    assert S_IMODE(Path(settings.PRIVATE_MEDIA_ROOT).stat().st_mode) == 0o700, 'private root permissions changed'
    assert not default_storage.exists(ATTACHMENT), 'private attachment found in public storage'


def seed_pair():
    """Only for the isolated restore drill; do not change the historical upgrade fixture."""
    import secrets
    from datetime import timedelta
    from zoneinfo import ZoneInfo

    from core.utils import iso
    from django.utils import timezone

    seed()
    password = secrets.token_urlsafe(24)
    student = User.objects.get(email=EMAIL)
    student.set_password(password)
    student.save(update_fields=['password'])
    owner = User.objects.create_user(OWNER_EMAIL, password + '-tutor', name='Synthetic Tutor', role='tutor')
    tutor = Tutor.objects.get()
    tutor.user = owner
    tutor.subjects, tutor.price, tutor.durations = [SUBJECT], PRICE, [60]
    start = (timezone.localtime(timezone.now(), ZoneInfo(tutor.timezone)) + timedelta(days=2)).replace(
        hour=12, minute=0, second=0, microsecond=0,
    )
    tutor.week = [{'weekday': start.isoweekday(), 'intervals': [{'from': '12:00', 'to': '13:00'}]}]
    tutor.save(update_fields=['user', 'subjects', 'price', 'durations', 'week'])
    conversation = Conversation.objects.get(student=student)
    Message.objects.create(conversation=conversation, author=owner, text='Synthetic response')
    client = login(EMAIL, password, 'student')
    response = client.get(f'/tutors/{tutor.pk}/slots', {'from': iso(start), 'days': 1})
    assert response.status_code == 200 and response.json() == [{'start': iso(start), 'available': True}]
    payload = {'tutorId': tutor.pk, 'kind': 'regular', 'subject': SUBJECT,
               'start': iso(start), 'durationMin': 60, 'expectedPrice': PRICE}
    lesson = book(client, payload)
    assert lesson['status'] == 'confirmed' and lesson['payment'] == 'none' and 'confirmBy' not in lesson
    event = conversation.messages.get(kind='event')
    msk = start.astimezone(ZoneInfo('Europe/Moscow')).strftime('%d.%m.%Y в %H:%M МСК')
    assert event.author_id is None and event.text == f'Запись подтверждена: урок, {msk}.'
    return {'password': password, 'payload': payload, 'lesson': lesson, 'event_id': event.pk, 'event_text': event.text}


def login(email, password, role):
    from rest_framework.test import APIClient

    client = APIClient(enforce_csrf_checks=True, HTTP_HOST='127.0.0.1', HTTP_ORIGIN='http://127.0.0.1:5173')
    response = client.post('/auth/login', {'email': email, 'password': password}, format='json')
    assert response.status_code == 200 and response.json()['role'] == role, f'Login failed for {role}'
    return client


def book(client, payload):
    response = client.post('/bookings', payload, format='json', HTTP_IDEMPOTENCY_KEY=BOOKING_KEY)
    assert response.status_code == 201, f'Direct booking failed: HTTP {response.status_code}'
    return response.json()


def verify_pair(receipt):
    from lessons.models import Lesson
    from payments.models import PaymentRecord

    verify()
    student = User.objects.get(email=EMAIL)
    assert User.objects.count() == 2 and Tutor.objects.filter(status='published').count() == 1
    conversation = Conversation.objects.get(student=student)
    expected = receipt['lesson']
    password = receipt['password']
    learner = login(EMAIL, password, 'student')
    tutor = login(OWNER_EMAIL, password + '-tutor', 'tutor')
    for client in (learner, tutor):
        lesson = client.get(f'/lessons/{expected["id"]}')
        assert lesson.status_code == 200 and lesson.json() == expected, 'Booking changed after restoration'
        chat = client.get(f'/conversations/{conversation.pk}/messages')
        assert chat.status_code == 200
        assert [(m['authorId'], m['kind'], m['text']) for m in chat.json()] == [
            (student.pk, 'text', MESSAGE), (conversation.tutor.user_id, 'text', 'Synthetic response'),
            (None, 'event', receipt['event_text']),
        ], 'Restored chat must show both messages and exactly one system event'
        assert chat.json()[-1]['id'] == receipt['event_id']
    payload = receipt['payload']
    slot = learner.get(f'/tutors/{payload["tutorId"]}/slots', {'from': payload['start'], 'days': 1})
    assert slot.status_code == 200 and slot.json() == [{'start': payload['start'], 'available': False}], \
        'Restored booking must still occupy its slot'
    assert book(learner, payload) == expected, 'Retry did not return the restored booking'
    assert Lesson.objects.count() == 1 and Message.objects.count() == 3, 'Retry duplicated booking or chat event'
    assert not PaymentRecord.objects.exists(), 'Direct booking must not create a platform payment'
