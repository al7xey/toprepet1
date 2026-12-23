from django.utils import timezone

from core.errors import not_found
from tutors.placement import contactable_tutors

from .models import Conversation, Message


def has_started(conversation) -> bool:
    from requests_board.models import RequestResponse

    return bool(
        conversation.first_sent_at or conversation.entry_source == 'legacy'
        or conversation.messages.exists()
        or RequestResponse.objects.filter(
            tutor_id=conversation.tutor_id, request__student_id=conversation.student_id, status='accepted',
        ).exists()
    )


def open_student_conversation(student, tutor_id: str) -> Conversation:
    """И из анкеты, и из отклика: старый чат сохраняется, для нового нужна доступная анкета."""
    existing = Conversation.objects.select_related('tutor', 'student').filter(tutor_id=tutor_id, student=student).first()
    from tutors.models import Tutor
    if Tutor.objects.filter(pk=tutor_id, user=student).exists():
        raise not_found('Нельзя написать самому себе')
    if existing and has_started(existing):
        return existing
    tutor = contactable_tutors(student).filter(id=tutor_id).first()
    if tutor is None:
        raise not_found('Анкета не найдена')
    return existing or get_or_create_conversation(tutor, student)


def get_or_create_conversation(tutor, student) -> Conversation:
    conversation, _ = Conversation.objects.get_or_create(tutor=tutor, student=student)
    return conversation


def system_message(tutor, student, text: str):
    """Строка-событие в диалоге («Новая запись: урок, Ольга»)."""
    conversation = get_or_create_conversation(tutor, student)
    message = Message.objects.create(conversation=conversation, author=None, kind='event', text=text)
    conversation.last_message = text
    conversation.updated_at = timezone.now()
    conversation.save(update_fields=['last_message', 'updated_at'])
    return message


def direct_message(tutor, student, author, text: str, card: dict | None = None):
    """Обычное сообщение от участника диалога при записи по отклику."""
    from django.db.models import F
    conversation = get_or_create_conversation(tutor, student)
    message = Message.objects.create(conversation=conversation, author=author, kind='text', text=text, card=card)
    unread = {'unread_student': F('unread_student') + 1} if author.id != student.id else {'unread_tutor': F('unread_tutor') + 1}
    Conversation.objects.filter(id=conversation.id).update(last_message=text[:300], updated_at=timezone.now(), **unread)
    return message
