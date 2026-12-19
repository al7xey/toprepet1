from django.db import transaction
from django.db.models import Avg, Count

from core.errors import ApiError, forbidden, not_found
from core.audit import record
from lessons.models import Lesson
from notifications.service import notify, notify_admins
from services.contacts import CONTACTS_MESSAGE, has_contacts

from .models import Review

REVIEW_REPLY_LIMIT = 1000


@transaction.atomic
def create_review(user, lesson_id: str, rating, text: str) -> Review:
    lesson = Lesson.objects.select_for_update(of=('self',)).select_related('tutor', 'student').filter(id=lesson_id, student=user).first()
    if lesson is None:
        raise forbidden('Отзыв оставляет ученик урока')
    if lesson.status != 'completed' or lesson.kind != 'regular':
        raise ApiError('Отзыв можно оставить после проведённого занятия')
    if Review.objects.filter(lesson=lesson).exists():
        raise ApiError('Отзыв уже оставлен', 409, 'review_exists')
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


@transaction.atomic
def resubmit_review(user, lesson_id, rating, text):
    review = (Review.objects.select_for_update(of=('self',)).select_related('tutor')
              .filter(lesson_id=lesson_id, lesson__student=user).first())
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


def recalc_rating(tutor):
    # Serialize aggregates across distinct reviews; otherwise the last writer can lose a rating.
    type(tutor).objects.select_for_update(no_key=True).get(pk=tutor.pk)
    stats = Review.objects.filter(tutor=tutor, status='published').aggregate(avg=Avg('rating'), n=Count('id'))
    tutor.reviews_count = stats['n']
    tutor.rating = round(stats['avg'], 1) if stats['avg'] is not None else None
    tutor.save(update_fields=['rating', 'reviews_count'])


@transaction.atomic
def moderate(review_id: str, approve: bool, *, actor, note='', expected_revision=None) -> Review:
    if not actor.is_authenticated or not actor.is_active or actor.role != 'admin':
        raise forbidden()
    review = Review.objects.select_for_update(of=('self',)).select_related('tutor', 'lesson__student').filter(id=review_id).first()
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
    student, tutor = review.lesson.student, review.tutor
    if approve:
        recalc_rating(tutor)
        notify(student, 'review', 'Отзыв опубликован', f'Спасибо! Ваш отзыв о {tutor.name} виден в анкете.', f'/teachers/{tutor.id}')
        notify(tutor.user, 'review', 'Новый отзыв', f'{review.author_name}: оценка {review.rating}', '/tutor/reviews')
    else:
        notify(student, 'review', 'Отзыв можно исправить', review.rejection_note, f'/me/lessons/{review.lesson_id}/review')
    return review


@transaction.atomic
def reply(user, review_id: str, text: str) -> Review:
    review = Review.objects.select_for_update(of=('self',)).select_related('tutor', 'lesson__student').filter(id=review_id).first()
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
    notify(review.lesson.student, 'review', 'Репетитор ответил на отзыв', f'{review.tutor.name} ответил на ваш отзыв.', f'/teachers/{review.tutor_id}')
    return review
