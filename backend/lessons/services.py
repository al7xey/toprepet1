import hashlib
import json
from datetime import timedelta, timezone as dt_timezone

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from chats.service import system_message
from core.errors import ApiError, forbidden, not_found
from core.audit import record
from notifications.service import notify, notify_admins
from payments import service as money
from services.slots import slots_for

from .models import Dispute, Lesson
from .notification_text import confirmed_notice, lesson_when

HOUR = timedelta(hours=1)
DAY = timedelta(days=1)
FREE_CANCEL = 4 * HOUR


def round_half_up(value: float) -> int:
    return int(value + 0.5)


def visible_lessons(user):
    if not user or not user.is_authenticated or not user.is_active:
        return Lesson.objects.none()
    if user.active_role == 'student':
        return Lesson.objects.filter(student=user)
    if user.active_role == 'tutor':
        return Lesson.objects.filter(tutor__user=user)
    return Lesson.objects.all() if user.active_role == 'admin' else Lesson.objects.none()


def get_lesson(user, lesson_id: str, *, lock: bool = False) -> Lesson:
    query = visible_lessons(user).select_related('tutor', 'student', 'review', 'dispute')
    if lock:
        query = query.select_for_update(of=('self',))
    lesson = query.filter(id=lesson_id).first()
    if lesson is None:
        raise not_found('Урок не найден')
    return lesson


def _is_tutor_of(user, lesson) -> bool:
    return user.active_role == 'tutor' and lesson.tutor.user_id == user.id


def _is_student_of(user, lesson) -> bool:
    return user.active_role == 'student' and lesson.student_id == user.id


def _student_has_overlap(student_id, start, duration_min, *, exclude_id=None) -> bool:
    end = start + timedelta(minutes=duration_min)
    candidates = Lesson.objects.filter(
        student_id=student_id, status__in=Lesson.ACTIVE, start__gt=start - timedelta(minutes=240), start__lt=end,
    ).exclude(pk=exclude_id).only('start', 'duration_min')
    return any(other.end > start for other in candidates)


def _require_overlap_acknowledgement(student_id, start, duration_min, *, exclude_id=None):
    if _student_has_overlap(student_id, start, duration_min, exclude_id=exclude_id):
        # No information about the other appointment leaves the student's account.
        raise ApiError('На это время уже есть запись. Подтвердите совпадающее время или выберите другое.', 409, 'student_overlap')


def _other_party(user, lesson):
    return lesson.tutor.user if user.active_role == 'student' else lesson.student


@transaction.atomic
def create_booking(user, data: dict, idempotency_key: str = '') -> Lesson:
    if user.active_role != 'student':
        raise ApiError('Записываться могут только ученики', 403, 'forbidden')
    return _book_for_student(user,data,idempotency_key)


def _book_for_student(user, data: dict, idempotency_key: str) -> Lesson:
    """Called within a transaction: student checkout or both participants' verified agreement."""
    from requests_board.models import RequestResponse, StudyRequest
    from requests_board.views import request_subjects, matches_subjects, effective_status
    from tutors.models import Tutor

    # Serialize retries even when the same key is submitted for different tutors.
    from accounts.models import User
    User.objects.select_for_update(no_key=True).get(pk=user.pk)
    fingerprint = hashlib.sha256(json.dumps(data, sort_keys=True, default=str).encode()).hexdigest()
    if not user.is_active:
        raise forbidden()
    if idempotency_key:
        existing = Lesson.objects.filter(student=user, idempotency_key=idempotency_key).select_related('tutor', 'student').first()
        if existing:
            if existing.booking_fingerprint and existing.booking_fingerprint != fingerprint:
                raise ApiError('Этот ключ записи уже использован для другого запроса', 409, 'idempotency_conflict')
            return existing
    from tutors.placement import contactable_tutors
    tutor = Tutor.objects.select_for_update(no_key=True).filter(id=data['tutorId']).first()
    if tutor is None or tutor.user_id == user.pk or not contactable_tutors(user).filter(pk=tutor.pk).exists():
        raise not_found('Анкета не найдена')
    start = data['start'].astimezone(dt_timezone.utc).replace(second=0, microsecond=0)
    if data['subject'] not in tutor.subjects:
        raise ApiError('Выберите предмет из анкеты репетитора')
    intro = data['kind'] == 'intro'
    if intro:
        if not tutor.intro_minutes:
            raise ApiError('У этого репетитора нет бесплатного знакомства')
        if Lesson.objects.filter(kind='intro', tutor=tutor, student=user).exclude(status__in=['declined', 'expired', 'cancelled']).exists():
            raise ApiError('Бесплатное знакомство с этим репетитором уже было', 409, 'intro_used')
        duration = tutor.intro_minutes
    else:
        duration = data['durationMin']
        if duration not in (tutor.durations or [60]):
            raise ApiError('Такой длительности урока у репетитора нет')
    slot = next((s for s in slots_for(tutor, start, 1, duration_min=duration) if s['start'] == start), None)
    if slot is None or not slot['available']:
        raise ApiError('Это время уже занято. Выберите другое.', 409, 'slot_taken')
    price = 0 if intro else round_half_up(tutor.student_price * duration / 60)
    tutor_price = 0 if intro else round_half_up(tutor.price * duration / 60)
    study_request = None
    if data.get('requestId'):
        study_request = StudyRequest.objects.select_for_update().filter(id=data['requestId'], student=user, status='open', expires_at__gt=timezone.now()).first()
        response = RequestResponse.objects.filter(request=study_request, tutor=tutor, status__in=('sent', 'accepted')).first() if study_request else None
        if response is None or intro or effective_status(study_request) != 'open':
            raise ApiError('Отклик больше недоступен. Обновите заявку.', 409, 'response_unavailable')
        if not study_request.custom_subject and not any(matches_subjects(item, [data['subject']]) for item in request_subjects(study_request)):
            raise ApiError('Выберите предмет из заявки')
        if Lesson.objects.filter(request=study_request, status='pending').exists():
            raise ApiError('По этой заявке уже ждёт ответа другая запись. Можно написать другим репетиторам.', 409, 'booking_pending')
        price = round_half_up(response.price * duration / response.duration_min)
        tutor_price = round_half_up(response.tutor_price * duration / response.duration_min)
    if 'expectedPrice' in data and data['expectedPrice'] != price:
        raise ApiError('Стоимость изменилась. Проверьте сумму и подтвердите запись ещё раз.', 409, 'price_changed')
    # The current form displays overlaps and asks for an explicit acknowledgement. Existing integrations
    # without a quote keep working. Adjacent slots never overlap, and families may book for two children.
    if 'expectedPrice' in data and not data.get('allowOverlap'):
        _require_overlap_acknowledgement(user.pk, start, duration)
    card = None
    if price and not settings.DIRECT_LESSON_PAYMENTS:
        cards = user.cards.all()
        card = cards.filter(id=data['cardId']).first() if data.get('cardId') else (cards.filter(primary=True).first() or cards.first())
        if card is None:
            raise ApiError('Добавьте карту, чтобы записаться', 402, 'card_required')
    # A published slot is already offered by the tutor. An offered time in a
    # student request is a separate flow; the isolated legacy payment tests
    # also retain their pending/hold/capture rules.
    instant = settings.DIRECT_LESSON_PAYMENTS and study_request is None
    lesson = Lesson(kind=data['kind'], tutor=tutor, student=user, subject=data['subject'], topic=data.get('topic', ''), start=start, duration_min=duration,
                    status='confirmed' if instant else 'pending', price=price, tutor_price=tutor_price,
                    agreed_format=data.get('agreedFormat',''),
                    confirm_by=None if instant else min(start - 2 * HOUR, timezone.now() + DAY),
                    idempotency_key=idempotency_key, booking_fingerprint=fingerprint, request=study_request)
    lesson.save()
    if not settings.DIRECT_LESSON_PAYMENTS:
        money.hold(lesson, card)
        lesson.save(update_fields=['payment'])

    label = 'бесплатное знакомство' if intro else 'урок'
    link = f'/tutor/lessons/{lesson.id}'
    if instant:
        when = lesson_when(start)
        text = f'Запись подтверждена: {label}, {when}.'
        system_message(tutor, user, text)
        notify(tutor.user, 'lesson', 'Запись подтверждена', text, link)
    else:
        system_message(tutor, user, f'Новая запись: {label}, {user.name}')
        notify(tutor.user, 'lesson', 'Новая запись', f'Новая запись от {user.name}. Подтвердите её.', link)
    return lesson


@transaction.atomic
def cancel(user, lesson_id: str, reason: str) -> Lesson:
    lesson = get_lesson(user, lesson_id, lock=True)
    if user.active_role == 'admin':
        raise forbidden()
    if lesson.status not in Lesson.ACTIVE:
        raise ApiError('Этот урок уже нельзя отменить')
    lesson.cancelled_at = timezone.now()
    late = lesson.start - lesson.cancelled_at < FREE_CANCEL
    lesson.status, lesson.cancel_reason, lesson.cancelled_by = 'cancelled', reason, user.active_role
    lesson.move_start, lesson.move_by = None, ''
    free = user.active_role == 'tutor' or not late or lesson.payment == 'hold'
    if lesson.price == 0:
        lesson.payment = 'none'
    elif free:
        money.refund(lesson)
    # поздняя отмена учеником: деньги остаются списанными, репетитор получит выплату
    lesson.save()
    record(user, 'lesson.cancel', lesson.pk, lesson.payment)
    system_message(lesson.tutor, lesson.student, f'Урок отменён: {user.name}')
    notify(_other_party(user, lesson), 'lesson', 'Урок отменён', reason, f'/tutor/lessons/{lesson.id}' if user.active_role == 'student' else f'/me/lessons/{lesson.id}')
    return lesson


def _lock_schedule(user, lesson_id):
    from tutors.models import Tutor
    tutor_id = visible_lessons(user).filter(pk=lesson_id).values_list('tutor_id', flat=True).first()
    if tutor_id is None:
        raise not_found('Урок не найден')
    Tutor.objects.select_for_update(no_key=True).get(pk=tutor_id)


def _slot_free_for(lesson, start) -> bool:
    slots = slots_for(lesson.tutor, start, 1, duration_min=lesson.duration_min)
    for slot in slots:
        if slot['start'] == start:
            if slot['available']:
                return True
            # слот занят самим этим уроком — переносить «на то же время» нет смысла
            return False
    return False


@transaction.atomic
def propose_move(user, lesson_id: str, start, allow_overlap: bool | None = None) -> Lesson:
    _lock_schedule(user, lesson_id)
    lesson = get_lesson(user, lesson_id, lock=True)
    if user.active_role == 'admin':
        raise forbidden()
    if lesson.status not in Lesson.ACTIVE:
        raise ApiError('Перенести можно только предстоящий урок')
    start = start.astimezone(dt_timezone.utc).replace(second=0, microsecond=0)
    if lesson.start <= timezone.now():
        raise ApiError('Начавшийся урок уже нельзя переносить')
    if not _slot_free_for(lesson, start):
        raise ApiError('Это время недоступно. Выберите другое.', 409, 'slot_taken')
    if user.active_role == 'student' and allow_overlap is False:
        _require_overlap_acknowledgement(user.pk, start, lesson.duration_min, exclude_id=lesson.pk)
    lesson.move_start, lesson.move_by = start, user.active_role
    lesson.save(update_fields=['move_start', 'move_by'])
    notify(_other_party(user, lesson), 'lesson', 'Предложен перенос урока', 'Подтвердите или отклоните новое время.', f'/tutor/lessons/{lesson.id}' if user.active_role == 'student' else f'/me/lessons/{lesson.id}')
    return lesson


def answer_move(user, lesson_id: str, accept: bool, allow_overlap: bool | None = None) -> Lesson:
    lesson, stale = _apply_move_answer(user, lesson_id, accept, allow_overlap)
    if stale:
        # Report failure only after committing the discarded proposal.
        raise ApiError('Это время уже занято. Прежняя запись действует. Предложите другое время.', 409, 'slot_taken')
    return lesson


@transaction.atomic
def _apply_move_answer(user, lesson_id: str, accept: bool, allow_overlap: bool | None = None) -> tuple[Lesson, bool]:
    if user.active_role == 'student' and accept and allow_overlap is False:
        from accounts.models import User
        # Same order as create_booking: student before tutor. Keep the conflict check and move together.
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
    _lock_schedule(user, lesson_id)
    lesson = get_lesson(user, lesson_id, lock=True)
    if lesson.status not in Lesson.ACTIVE:
        raise ApiError('Перенести можно только предстоящий урок')
    if not lesson.move_start:
        raise ApiError('Нет предложения о переносе')
    if lesson.move_by == user.active_role or user.active_role == 'admin':
        raise forbidden('Ответить на перенос может другая сторона')
    if lesson.start <= timezone.now():
        raise ApiError('Начавшийся урок уже нельзя переносить')
    if accept:
        if not _slot_free_for(lesson, lesson.move_start):
            lesson.move_start, lesson.move_by = None, ''
            lesson.save(update_fields=['move_start', 'move_by'])
            notify(_other_party(user, lesson), 'lesson', 'Время для переноса занято', 'Прежняя запись действует. Можно предложить другое время.', f'/tutor/lessons/{lesson.id}' if user.active_role == 'student' else f'/me/lessons/{lesson.id}')
            return lesson, True
        if user.active_role == 'student' and allow_overlap is False:
            _require_overlap_acknowledgement(user.pk, lesson.move_start, lesson.duration_min, exclude_id=lesson.pk)
        lesson.start = lesson.move_start
        if lesson.status == 'pending':
            lesson.confirm_by = min(lesson.start - 2 * HOUR, timezone.now() + DAY)
    lesson.move_start, lesson.move_by = None, ''
    lesson.save()
    notify(_other_party(user, lesson), 'lesson', 'Перенос принят' if accept else 'Перенос отклонён', '', f'/tutor/lessons/{lesson.id}' if user.active_role == 'student' else f'/me/lessons/{lesson.id}')
    return lesson, False


@transaction.atomic
def confirm(user, lesson_id: str) -> Lesson:
    lesson = get_lesson(user, lesson_id, lock=True)
    if not _is_tutor_of(user, lesson):
        raise forbidden('Подтверждает запись репетитор')
    if lesson.status != 'pending':
        raise ApiError('Запись уже обработана')
    if lesson.confirm_by and lesson.confirm_by <= timezone.now():
        raise ApiError('Срок подтверждения записи истёк', 409, 'confirmation_expired')
    money.capture(lesson)
    lesson.status = 'confirmed'
    lesson.save()
    if lesson.request_id:
        from requests_board.models import StudyRequest
        # The request remains searchable while a lesson is pending.
        request = StudyRequest.objects.select_for_update().filter(pk=lesson.request_id, status='open').first()
        if request:
            request.status = 'booked'
            request.save(update_fields=['status'])
            request.responses.filter(tutor_id=lesson.tutor_id).update(status='accepted')
            # Keep previously accepted chats available.
            request.responses.exclude(tutor_id=lesson.tutor_id).filter(status='sent').update(status='closed')
    system_message(lesson.tutor, lesson.student, 'Знакомство подтверждено' if lesson.kind == 'intro' else 'Урок подтверждён')
    notify(lesson.student, 'lesson', 'Запись подтверждена', confirmed_notice(lesson), f'/me/lessons/{lesson.id}')
    return lesson


@transaction.atomic
def decline(user, lesson_id: str, reason: str) -> Lesson:
    lesson = get_lesson(user, lesson_id, lock=True)
    if not _is_tutor_of(user, lesson):
        raise forbidden('Отклонить запись может репетитор')
    if lesson.status != 'pending':
        raise ApiError('Запись уже обработана')
    lesson.status, lesson.decline_reason = 'declined', reason
    money.release(lesson)
    lesson.save()
    notify(lesson.student, 'lesson', 'Запись отклонена', reason, f'/me/lessons/{lesson.id}')
    return lesson


@transaction.atomic
def mark_result(user, lesson_id: str, result: str) -> Lesson:
    lesson = get_lesson(user, lesson_id, lock=True)
    if lesson.status != 'confirmed':
        raise ApiError('Итог можно отметить только у подтверждённого урока')
    if timezone.now() < lesson.start:
        raise ApiError('Урок ещё не начался')
    if result in ('happened', 'no_show_student') and not _is_tutor_of(user, lesson):
        raise forbidden('Это отмечает репетитор')
    if result == 'no_show_tutor' and not _is_student_of(user, lesson):
        raise forbidden('Это отмечает ученик')
    if result == 'happened' and timezone.now() < lesson.end:
        raise ApiError('Урок ещё идёт')
    lesson.status = 'completed' if result == 'happened' else result
    if result == 'no_show_tutor':
        money.refund(lesson)
    lesson.save()
    return lesson


@transaction.atomic
def report_problem(user, lesson_id: str, reason: str, text: str) -> Dispute:
    lesson = get_lesson(user, lesson_id, lock=True)
    if not _is_student_of(user, lesson):
        raise forbidden('Сообщить о проблеме может ученик')
    if Dispute.objects.filter(lesson=lesson).exists():
        raise ApiError('По этому уроку уже есть обращение', 409, 'dispute_exists')
    if lesson.status not in ('confirmed', 'completed', 'no_show_tutor', 'no_show_student'):
        raise ApiError('По этому уроку нельзя открыть спор')
    now = timezone.now()
    if now < lesson.start:
        raise ApiError('Урок ещё не начался')
    if now - lesson.start > DAY + timedelta(minutes=lesson.duration_min):
        raise ApiError('Сообщить о проблеме можно в течение 24 часов после окончания урока')
    dispute = Dispute.objects.create(lesson=lesson, reason=reason, text=text)
    lesson.status = 'disputed'
    lesson.save(update_fields=['status'])
    notify(lesson.tutor.user, 'lesson', 'Ученик сообщил о проблеме', f'Урок {lesson.subject}: {reason}. Ответьте, чтобы поддержка разобралась.', f'/tutor/disputes/{dispute.id}')
    notify_admins('lesson', 'Новый спор', f'{lesson.student.name} и {lesson.tutor.name}: {reason}', '/admin/disputes')
    return dispute


def get_dispute(user, dispute_id: str) -> Dispute:
    dispute = Dispute.objects.select_related('lesson__tutor', 'lesson__student').filter(id=dispute_id).first()
    if dispute is None:
        raise not_found('Спор не найден')
    lesson = dispute.lesson
    if user.active_role != 'admin' and not (_is_student_of(user, lesson) or _is_tutor_of(user, lesson)):
        raise not_found('Спор не найден')
    return dispute


@transaction.atomic
def reply_dispute(user, dispute_id: str, text: str) -> Dispute:
    dispute = _locked_dispute(user, dispute_id)
    if not _is_tutor_of(user, dispute.lesson):
        raise forbidden('Отвечает репетитор')
    if dispute.status != 'open':
        raise ApiError('На этот спор уже ответили или он решён')
    dispute.tutor_reply, dispute.status = text, 'tutor_replied'
    dispute.save()
    notify(dispute.lesson.student, 'lesson', 'Репетитор ответил по спору', 'Поддержка рассмотрит ответ и сообщит решение.', f'/me/disputes/{dispute.id}')
    notify_admins('lesson', 'Репетитор ответил по спору', f'{dispute.lesson.student.name} и {dispute.lesson.tutor.name}', '/admin/disputes')
    return dispute


def _locked_dispute(user, dispute_id):
    visible = get_dispute(user, dispute_id)
    # Shared order with payout/cancel/report: lock the lesson before the dispute.
    lesson = get_lesson(user, visible.lesson_id, lock=True)
    dispute = Dispute.objects.select_for_update().get(pk=dispute_id)
    dispute.lesson = lesson
    return dispute


@transaction.atomic
def resolve_dispute(admin, dispute_id: str, outcome: str) -> Dispute:
    if admin.role != 'admin' or outcome not in ('refund', 'pay'):
        raise forbidden()
    dispute = _locked_dispute(admin, dispute_id)
    if dispute.status.startswith('resolved'):
        raise ApiError('Спор уже решён')
    lesson = dispute.lesson
    if settings.DIRECT_LESSON_PAYMENTS:
        # Keep the existing wire statuses. A support decision never moves money.
        dispute.status = 'resolved_refund' if outcome == 'refund' else 'resolved_paid'
        side = 'ученика' if outcome == 'refund' else 'репетитора'
        dispute.resolution = f'Решение в пользу {side}. Оплату и возврат согласуйте напрямую.'
    elif outcome == 'refund':
        dispute.status, dispute.resolution = 'resolved_refund', 'Деньги вернули ученику'
        money.refund(lesson)
    else:
        dispute.status, dispute.resolution = 'resolved_paid', 'Оплата ушла репетитору'
        # деньги остаются списанными; выплату проведёт задание run_jobs, как только у репетитора появятся реквизиты самозанятого
    lesson.save()
    dispute.save()
    record(admin, 'dispute.resolve', dispute.pk, dispute.status)
    notify(lesson.student, 'payment', 'Спор решён', dispute.resolution, f'/me/disputes/{dispute.id}')
    notify(lesson.tutor.user, 'payment', 'Спор решён', dispute.resolution, f'/tutor/disputes/{dispute.id}')
    return dispute
