"""Synthetic fixture for restore-drill.sh, not a way to back up real data."""

from pathlib import Path
from stat import S_IMODE

from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from accounts.models import User
from chats.models import Conversation, Message
from tutors.models import Tutor

EMAIL = 'restore-student@example.invalid'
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

    seed()
    password = secrets.token_urlsafe(24)
    student = User.objects.get(email=EMAIL)
    student.set_password(password)
    student.save(update_fields=['password'])
    owner = User.objects.create_user('drill-owner@example.invalid', name='Synthetic Tutor', role='tutor')
    tutor = Tutor.objects.get()
    tutor.user = owner
    tutor.save(update_fields=['user'])
    Message.objects.create(conversation=Conversation.objects.get(), author=owner, text='Synthetic response')
    return password


def verify_pair(password):
    from django.contrib.auth import authenticate

    verify()
    student = authenticate(email=EMAIL, password=password)
    assert student is not None, 'Restored login failed'
    assert User.objects.count() == 2 and Tutor.objects.filter(status='published').count() == 1
    conversation = Conversation.objects.get(student=student)
    assert list(conversation.messages.values_list('author_id', 'text')) == [
        (student.pk, MESSAGE), (conversation.tutor.user_id, 'Synthetic response')]
    assert Message.objects.count() == 2
