from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from chats.models import Conversation
from chats.reminders import remind_unanswered
from conftest import Api
from notifications.models import Notification
from tutors.models import Tutor


@pytest.fixture
def scene(db, settings):
    settings.PRO_SANDBOX = True
    def new(role):
        return get_user_model().objects.create_user(f'{uuid4()}@example.invalid', role=role)
    tutor_user = new('tutor')
    tutor = Tutor.objects.create(user=tutor_user, name='Преподаватель')
    student = new('student')
    def auth(user):
        api = Api()
        api.force_authenticate(user=user)
        return api
    return tutor, student, auth(student), auth(tutor_user)


def test_first_message_gets_exactly_one_private_reminder_after_24_hours(scene):
    tutor, student, pupil_api, tutor_api = scene
    start = timezone.now()
    chat = Conversation.objects.create(tutor=tutor, student=student, first_sent_at=start)
    chat.messages.create(author=student, text='Этот текст нельзя копировать в напоминание')
    assert remind_unanswered(start + timedelta(hours=24, microseconds=-1)) == 0
    assert remind_unanswered(start + timedelta(hours=24)) == 1
    assert remind_unanswered(start + timedelta(days=3)) == 0
    notes = tutor_api.get_ok('/me/notifications')
    assert len(notes) == 1 and notes[0]['link'] == f'/tutor/chats/{chat.pk}'
    assert notes[0]['title'] == 'Ученик ждёт ответа'
    assert student.email not in str(notes) and 'нельзя копировать' not in str(notes)
    assert pupil_api.get_ok('/me/notifications') == []
    assert tutor_api.get_ok(f'/conversations/{chat.pk}')['studentId'] == student.pk


@pytest.mark.parametrize('state', ['replied', 'blocked', 'draft', 'inactive'])
def test_no_nudge_after_reply_block_or_without_real_contact(scene, state):
    tutor, student, _, tutor_api = scene
    start = timezone.now() - timedelta(days=2)
    chat = Conversation.objects.create(tutor=tutor, student=student, first_sent_at=None if state=='draft' else start)
    if state == 'replied':
        tutor_api.post_ok(f'/conversations/{chat.pk}/messages', {'text':'Обсудим занятие.'}, 201)
        chat.refresh_from_db()
        assert chat.first_reply_at
    elif state == 'blocked':
        Conversation.objects.filter(pk=chat.pk).update(blocked=True)
    elif state == 'inactive':
        get_user_model().objects.filter(pk=tutor.user_id).update(is_active=False)
    assert remind_unanswered(timezone.now()) == 0
    assert not Notification.objects.filter(title='Ученик ждёт ответа').exists()

def test_private_operator_entry_refuses_non_preview_and_delivers_once(scene, settings):
    from django.core.management import call_command
    from django.core.management.base import CommandError
    from io import StringIO
    tutor, student, _, _ = scene
    Conversation.objects.create(tutor=tutor,student=student,first_sent_at=timezone.now()-timedelta(days=2))
    settings.DEBUG=True
    settings.PRO_SANDBOX=False
    with pytest.raises(CommandError):
        call_command('process_preview_reminders',stdout=StringIO())
    assert not Notification.objects.filter(title='Ученик ждёт ответа').exists()
    settings.PRO_SANDBOX=True
    call_command('process_preview_reminders',stdout=StringIO())
    call_command('process_preview_reminders',stdout=StringIO())
    assert Notification.objects.filter(user=tutor.user,title='Ученик ждёт ответа').count()==1
