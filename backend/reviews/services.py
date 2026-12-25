from django.db import transaction
from django.db.models import Avg, Count, Q

from core.errors import ApiError, forbidden, not_found
from core.audit import record
from lessons.models import Lesson
from notifications.service import notify, notify_admins
from services.contacts import CONTACTS_MESSAGE, has_contacts

from .models import Review

REVIEW_REPLY_LIMIT = 1000


def _published_review_link(review, *, reply=False):
    # The public list already exposes these published IDs. A legacy ID that
    # cannot serve as a safe literal DOM anchor falls back to the public section.
    from re import fullmatch
    if not fullmatch(r'[A-Za-z0-9_-]{1,40}', review.pk):
        return f'/teachers/{review.tutor_id}#profile-reviews'
    anchor = 'review-reply-' if reply else 'review-'
    return f'/teachers/{review.tutor_id}#{anchor}{review.pk}'


def _review_student(review: Review):
    if review.lesson_id:
        return review.lesson.student
    if review.conversation_id:
        return review.conversation.student
    return None


@transaction.atomic
def create_review(user, lesson_id: str, rating, text: str) -> Review:
    from accounts.models import User
    User.objects.select_for_update().get(pk=user.pk)
    lesson = Lesson.objects.select_for_update(of=('self',)).select_related('tutor', 'student').filter(id=lesson_id, student=user).first()
    if lesson is None:
        raise forbidden('Отзыв оставляет ученик урока')
    if lesson.status != 'completed' or lesson.kind != 'regular':
        raise ApiError('Отзыв можно оставить после проведённого занятия')
    if Review.objects.filter(lesson=lesson).exists():
        raise ApiError('Отзыв уже оставлен', 409, 'review_exists')
    if Review.objects.filter(tutor=lesson.tutor).filter(Q(lesson__student=user) | Q(conversation__student=user)).exists():
        raise ApiError('Вы уже оставили отзыв об этом преподавателе', 409)
    text = validated_review(rating, text)
    review = Review.objects.create(lesson=lesson, tutor=lesson.tutor, author_name=user.name, author_note=lesson.subject, rating=rating, text=text)
    notify_admins('review', 'Отзыв ждёт проверки', f'{user.name} о {lesson.tutor.name}, оценка {rating}', '/admin/reviews')
    return review


def validated_review(rating, text):
    if not isinstance(rating, int) or isinstance(rating, bool) or not 1 <= rating <= 5:
        raise ApiError('Поставьте оценку от 1 до 5')
    text = text.strip() if isinstance(text, str) else ''
    if not text:
        raise ApiError('Напишите отзыв')
    if len(text) > 2000:
        raise ApiError('Отзыв должен быть не длиннее 2000 символов')
    if has_contacts(text):
        raise ApiError(CONTACTS_MESSAGE)
    return text


def _apply_resubmit(user, review, rating, text):
    if not review:
        raise not_found('Отзыв не найден')
    if review.status != 'rejected':
        raise ApiError('Редактировать можно только возвращённый на доработку отзыв', 409, 'review_not_rejected')
    review.text = validated_review(rating, text)
    review.rating = rating
    review.status = 'pending'
    review.rejection_note = ''
    review.revision += 1
    review.save(update_fields=['text', 'rating', 'status', 'rejection_note', 'revision'])
    record(user, 'review.resubmit', review.pk)
    notify_admins('review', 'Исправленный отзыв ждёт проверки', f'{user.name} о {review.tutor.name}', '/admin/reviews')
    return review


@transaction.atomic
def resubmit_review(user, lesson_id, rating, text):
    review = (Review.objects.select_for_update(of=('self',)).select_related('tutor')
              .filter(lesson_id=lesson_id, lesson__student=user).first())
    return _apply_resubmit(user, review, rating, text)


@transaction.atomic
def resubmit_conversation_review(user, conversation_id, rating, text):
    review = (Review.objects.select_for_update(of=('self',)).select_related('tutor')
              .filter(conversation_id=conversation_id, conversation__student=user).first())
    return _apply_resubmit(user, review, rating, text)


def recalc_rating(tutor):
    # Serialize aggregates across distinct reviews; otherwise the last writer can lose a rating.
    type(tutor).objects.select_for_update(no_key=True).get(pk=tutor.pk)
    from django.conf import settings
    if settings._LOCAL_AI_PREVIEW:
        from .vote_policy import comparison
        c = comparison(tutor.pk)
        tutor.reviews_count, tutor.rating = c.votes, c.proposed_rating
    else:
        # Production mass recalculation awaits the owner-approved public vote policy.
        stats = Review.objects.filter(tutor=tutor, status='published').aggregate(avg=Avg('rating'), n=Count('id'))
        tutor.reviews_count = stats['n']
        tutor.rating = round(stats['avg'], 1) if stats['avg'] is not None else None
    tutor.save(update_fields=['rating', 'reviews_count'])


@transaction.atomic
def moderate(review_id: str, approve: bool, *, actor, note='', expected_revision=None) -> Review:
    if not actor.is_authenticated or not actor.is_active or actor.role != 'admin':
        raise forbidden()
    review = Review.objects.select_for_update(of=('self',)).select_related('tutor', 'lesson__student', 'conversation__student').filter(id=review_id).first()
    if review is None:
        raise not_found('Отзыв не найден')
    if expected_revision is not None and (type(expected_revision) is not int or expected_revision != review.revision):
        raise ApiError('Отзыв изменился, обновите очередь', 409, 'review_changed')
    if review.status != 'pending':
        raise ApiError('Отзыв уже проверен')
    if not approve:
        note = note.strip() if isinstance(note, str) else ''
        if not note or len(note) > 500:
            raise ApiError('Объясните, что исправить: до 500 символов')
        if has_contacts(note):
            raise ApiError('Не указывайте контакты в причине')
    review.status = 'published' if approve else 'rejected'
    review.rejection_note = '' if approve else note
    review.save(update_fields=['status', 'rejection_note'])
    record(actor, 'review.moderate', review.pk, review.status)
    student, tutor = _review_student(review), review.tutor
    if approve:
        recalc_rating(tutor)
        if student:
            notify(student, 'review', 'Отзыв опубликован', f'Спасибо! Ваш отзыв о {tutor.name} виден в анкете.', _published_review_link(review))
        notify(tutor.user, 'review', 'Новый отзыв', f'{review.author_name}: оценка {review.rating}', '/tutor/reviews')
    elif student:
        notify(student, 'review', 'Отзыв можно исправить', review.rejection_note, f'/me/lessons/{review.lesson_id}/review' if review.lesson_id else f'/me/chats/{review.conversation_id}')
    return review


@transaction.atomic
def reply(user, review_id: str, text: str) -> Review:
    review = Review.objects.select_for_update(of=('self',)).select_related('tutor', 'lesson__student', 'conversation__student').filter(id=review_id).first()
    if review is None or review.tutor.user_id != user.id:
        raise not_found('Отзыв не найден')
    if review.status != 'published':
        raise ApiError('Отвечать можно на опубликованные отзывы')
    if review.reply:
        raise ApiError('Вы уже ответили на этот отзыв', 409, 'reply_exists')
    text = text.strip()
    if not text:
        raise ApiError('Напишите ответ')
    if has_contacts(text):
        raise ApiError(CONTACTS_MESSAGE)
    if len(text) > REVIEW_REPLY_LIMIT:
        raise ApiError(f'Ответ слишком длинный. Максимум {REVIEW_REPLY_LIMIT} символов.')
    review.reply = text
    review.save(update_fields=['reply'])
    student = _review_student(review)
    if student:
        notify(student, 'review', 'Репетитор ответил на отзыв', f'{review.tutor.name} ответил на ваш отзыв.', _published_review_link(review, reply=True))
    return review


@transaction.atomic
def conversation_review(user, conversation_id, rating, text):
    from accounts.models import User
    User.objects.select_for_update().get(pk=user.pk)
    from chats.models import Conversation
    conversation = Conversation.objects.select_for_update().select_related('tutor').filter(
        pk=conversation_id, student=user,
    ).exclude(tutor__user=user).first()
    if not conversation:
        raise not_found('Диалог не найден')
    if not conversation.messages.filter(author=user, kind='text').exists() or not conversation.messages.filter(
        author_id=conversation.tutor.user_id, kind='text',
    ).exists():
        raise ApiError('Отзыв доступен после двусторонней переписки', 403)
    if Review.objects.filter(tutor=conversation.tutor).filter(
        Q(conversation__student=user) | Q(lesson__student=user)
    ).exists():
        raise ApiError('Вы уже оставили отзыв об этом преподавателе', 409)
    review = Review.objects.create(conversation=conversation, tutor=conversation.tutor,
                                  author_name=user.name, author_note='Общались на TopRepet',
                                  rating=rating, text=validated_review(rating, text))
    notify_admins('review', 'Отзыв ждёт проверки', f'{user.name} о {conversation.tutor.name}', '/admin/reviews')
    return review
