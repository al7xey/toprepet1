from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Exists, OuterRef
from django.utils import timezone
from rest_framework.response import Response
from core.views import APIView

from chats.service import get_or_create_conversation, open_student_conversation
from chats.views import conversation_json
from core.errors import ApiError, forbidden, not_found
from core.perm import my_tutor, require_role, require_user
from core.utils import iso, parse_iso
from notifications.service import notify
from services.contacts import CONTACTS_MESSAGE, has_contacts
from tutors.models import student_price
from tutors.placement import readable_tutors, reachable_tutors
from django.conf import settings
from payments.pro import tier

from .models import RequestResponse, StudyRequest
from .access import available_ids, check_capacity
from .privacy import anonymous_preview, require_contact_free

REQUEST_TERM = timedelta(days=7)
MAX_DESCRIPTION = 3000
MAX_RESPONSE = 2000


def bounded_text(value, label, limit):
    if not isinstance(value, str):
        raise ApiError(f'{label}: ожидается текст')
    value = value.strip()
    if len(value) > limit:
        raise ApiError(f'{label}: не более {limit} символов')
    return value


def effective_status(r) -> str:
    if r.status != 'open':
        return r.status
    now = timezone.now()
    if r.expires_at <= now:
        return 'expired'
    if settings.PLUS_PREVIEW:
        eligible = available_ids(r.student_id, now)
        if eligible is not None and r.pk not in eligible:
            return 'paused'
    return 'open'


def request_subjects(r) -> list:
    """Предметы заявки; у старых заявок только один предмет."""
    return list(r.subjects) if r.subjects else [r.subject]


def request_json(r, short_name: bool = False) -> dict:
    name = r.student.name
    # Reconstruct the display label from canonical fields, not the legacy short column.
    label = ', '.join(filter(None, [*r.subjects, r.custom_subject])) or r.subject
    data = {'id': r.id, 'studentId': r.student_id, 'studentName': name, 'studentPhoto': r.student.photo or None, 'subject': label, 'subjects': request_subjects(r), 'customSubject': r.custom_subject, 'goal': r.goal, 'level': r.level,
            'strictBudget': r.strict_budget, 'budgetDurationMin': r.budget_duration_min, 'budgetMin': r.budget_min, 'budgetMax': r.budget_max, 'schedule': r.schedule, 'description': r.description, 'status': effective_status(r), 'createdAt': iso(r.created_at),
            'expiresAt': iso(r.expires_at), 'responsesCount': r.response_count if hasattr(r, 'response_count') else r.responses.count()}
    return anonymous_preview(data) if short_name else data


def response_json(x) -> dict:
    return {'id': x.id, 'requestId': x.request_id, 'tutorId': x.tutor_id, 'tutorName': x.tutor.name, 'tutorPhoto': x.tutor.photo,
            'tutorRating': float(x.tutor.rating) if x.tutor.rating is not None else None, 'durationMin': x.duration_min, 'price': x.price, 'message': x.message, 'slots': x.slots,
            'status': x.status, 'createdAt': iso(x.created_at)}


def own_request(user, request_id: str) -> StudyRequest:
    r = StudyRequest.objects.select_related('student').filter(id=request_id, student=user).first()
    if r is None:
        raise not_found('Заявка не найдена')
    return r


def tutor_subjects(user) -> list:
    tutor = getattr(user, 'tutor', None)
    return list(tutor.subjects) if tutor else []


def matches_subjects(subject: str, subjects: list) -> bool:
    return any(subject.startswith(name) for name in subjects)


def visible_to_tutor(r, tutor_subs: list) -> bool:
    """Заявку со своим предметом видят все репетиторы; остальные — только по предметам анкеты."""
    return bool(r.custom_subject) or any(matches_subjects(s, tutor_subs) for s in request_subjects(r))


class RequestsView(APIView):
    def get(self, request):
        """Лента открытых заявок, только для вошедших. Репетитор видит заявки по предметам своей анкеты."""
        user = require_user(request)
        subject = request.query_params.get('subject')
        items = StudyRequest.objects.filter(status='open', expires_at__gt=timezone.now()).select_related('student').annotate(response_count=Count('responses'))
        mine = tutor_subjects(user) if user.active_role == 'tutor' else None
        if mine is not None:
            items = items.annotate(responded_by_me=Exists(RequestResponse.objects.filter(request_id=OuterRef('pk'), tutor__user=user)))
        result = []
        for item in items.iterator(chunk_size=100):
            if mine is not None and not visible_to_tutor(item, mine):
                continue
            if subject and subject not in request_subjects(item):
                continue
            card = request_json(item, short_name=True)
            if card['status'] != 'open':
                continue
            if mine is not None:
                card['respondedByMe'] = item.responded_by_me
            result.append(card)
            if len(result) == 100:
                break
        return Response(result)


    @transaction.atomic
    def post(self, request):
        user = require_role(request, 'student')
        d = request.data
        subjects = d.get('subjects')
        if subjects is None and d.get('subject'):
            subjects = [d.get('subject')]
        if not isinstance(subjects, list) or not all(isinstance(s, str) for s in subjects):
            raise ApiError('Выберите предмет')
        if len(subjects) > 1 or (subjects and d.get('customSubject')):
            raise ApiError('Выберите один предмет для заявки')
        subjects = [bounded_text(s, 'Название предмета', 80) for s in subjects if s.strip()]
        custom = bounded_text(d.get('customSubject', ''), 'Название своего предмета', 120)
        description = bounded_text(d.get('description', ''), 'Описание задачи', MAX_DESCRIPTION)
        goal = bounded_text(d.get('goal', ''), 'Цель', 200)
        level = bounded_text(d.get('level', ''), 'Уровень', 120)
        if not subjects and not custom:
            raise ApiError('Выберите предмет или напишите свой')
        if not description:
            raise ApiError('Опишите задачу')
        subject = ', '.join([*subjects, custom] if custom else subjects)
        budget = d.get('budgetMax')
        strict = d.get('strictBudget', False)
        if type(strict) is not bool or (strict and not budget):
            raise ApiError('Укажите верхнюю границу бюджета')
        budget_duration = d.get('budgetDurationMin')
        if budget_duration is not None and (type(budget_duration) is not int or not 15 <= budget_duration <= 240):
            raise ApiError('Укажите длительность урока от 15 до 240 минут')
        if strict and budget_duration is None and settings._LOCAL_AI_PREVIEW:
            raise ApiError('Для строгого бюджета укажите длительность урока')
        budget_min = d.get('budgetMin')
        for value in (budget, budget_min):
            if value is not None and (not isinstance(value, int) or isinstance(value, bool) or not 0 <= value <= 1_000_000):
                raise ApiError('Бюджет — целое число от 0 до 1 000 000 рублей')
        if budget is not None and budget_min is not None and budget_min > budget:
            raise ApiError('Нижняя граница бюджета больше верхней')
        schedule = d.get('schedule') or []
        if not isinstance(schedule, list) or not all(isinstance(s, str) for s in schedule):
            raise ApiError('Неверное удобное время')
        if len(schedule) > 7:
            raise ApiError('Можно выбрать до 7 вариантов удобного времени')
        schedule = [bounded_text(value, 'Название времени', 120) for value in schedule]
        require_contact_free(*subjects, custom, description, goal, level, *schedule)
        from accounts.models import User
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
        if StudyRequest.objects.filter(student=user, status='open', expires_at__gt=timezone.now(),
                                       subject__iexact=subject, description__iexact=description, level=level, goal=goal).exists():
            raise ApiError('Такая заявка уже опубликована', 409, 'duplicate')
        check_capacity(user)
        r = StudyRequest.objects.create(student=user, subject=subject[:120], subjects=subjects, custom_subject=custom, goal=goal, level=level, budget_min=budget_min, budget_max=budget, strict_budget=strict, budget_duration_min=budget_duration,
                                        schedule=schedule, description=description, expires_at=timezone.now() + REQUEST_TERM)
        from chats.journey import mark
        mark(d.get('journeyToken'),'request_created',user=user)
        return Response(request_json(r), status=201)


class MyRequestsView(APIView):
    def get(self, request):
        user = require_role(request, 'student')
        return Response([request_json(r) for r in StudyRequest.objects.filter(student=user).select_related('student').annotate(response_count=Count('responses'))])


class RequestDetailView(APIView):
    def get(self, request, request_id):
        user = require_user(request)
        r = StudyRequest.objects.select_related('student').filter(id=request_id).first()
        if r is None or (user.active_role == 'student' and r.student_id != user.id) or (user.active_role == 'tutor' and (effective_status(r) != 'open' or not visible_to_tutor(r, tutor_subjects(user)))):
            raise not_found('Заявка не найдена')
        data = request_json(r, short_name=user.active_role != 'admin' and r.student_id != user.id)
        # Only the owning student needs a shortcut to their own lesson; never include it in the tutor feed.
        if user.active_role == 'student' and r.student_id == user.id:
            statuses = ('pending',) if data['status'] != 'booked' else ('confirmed', 'completed', 'disputed', 'no_show_student', 'no_show_tutor')
            data['linkedLesson'] = r.lessons.filter(student=user, status__in=statuses).order_by('-created_at').values('id', 'status').first()
        return Response(data)


class RenewRequestView(APIView):
    @transaction.atomic
    def post(self, request, request_id):
        user = require_role(request, 'student')
        from accounts.models import User
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
        r = StudyRequest.objects.select_for_update().filter(pk=request_id, student=user).first()
        if r is None:
            raise not_found('Заявка не найдена')
        if effective_status(r) != 'expired':
            raise ApiError('Продлить можно только истёкшую заявку', 409, 'not_expired')
        now = timezone.now()
        if StudyRequest.objects.filter(student=user, status='open', expires_at__gt=now,
                                       subject__iexact=r.subject, description__iexact=r.description,
                                       level=r.level, goal=r.goal).exists():
            raise ApiError('Такая заявка уже опубликована', 409, 'duplicate')
        check_capacity(user)
        r.expires_at = now + REQUEST_TERM
        r.save(update_fields=['expires_at'])
        return Response(request_json(r))


class CloseRequestView(APIView):
    @transaction.atomic
    def post(self, request, request_id):
        user = require_role(request, 'student')
        r = StudyRequest.objects.select_for_update().filter(pk=request_id, student=user).first()
        if r is None:
            raise not_found('Заявка не найдена')
        if effective_status(r) not in ('open', 'paused'):
            raise ApiError('Заявка уже закрыта')
        r.status = 'closed'
        r.save(update_fields=['status'])
        return Response(request_json(r))


class ResponsesView(APIView):
    def get(self, request, request_id):
        user = require_role(request, 'student')
        r = own_request(user, request_id)
        return Response([response_json(x) for x in r.responses.select_related('tutor')])

    @transaction.atomic
    def post(self, request, request_id):
        tutor = my_tutor(request)
        r = StudyRequest.objects.select_for_update(of=('self',)).select_related('student').filter(id=request_id).first()
        if r is None or r.student_id == tutor.user_id:
            raise not_found('Заявка не найдена')
        if settings.PRO_SANDBOX and tier(getattr(tutor, 'pro_access', None), timezone.now()) == 'free':
            raise ApiError('Для отклика активируйте Pro', 403, 'pro_required')
        if not readable_tutors().filter(pk=tutor.pk).exists():
            raise ApiError('Для отклика нужна видимая анкета')
        from tutors.contact_preview import require_contacts
        require_contacts(tutor)
        if effective_status(r) != 'open':
            raise ApiError('Заявка уже закрыта')
        if not visible_to_tutor(r, tutor.subjects):
            raise forbidden('Эта заявка по другому предмету: откликаться можно только по предметам вашей анкеты')
        message = bounded_text(request.data.get('message', ''), 'Сообщение ученику', MAX_RESPONSE)
        if not message:
            raise ApiError('Напишите ученику сообщение')
        if has_contacts(message):
            raise ApiError(CONTACTS_MESSAGE)
        price = request.data.get('price')
        if not isinstance(price, int) or isinstance(price, bool) or price < 300 or price > 100000:
            raise ApiError('Укажите цену от 300 ₽')
        duration = request.data.get('durationMin', 60)
        if type(duration) is not int or duration <= 0 or duration not in (tutor.durations or [60]):
            raise ApiError('Выберите длительность из анкеты')
        if r.strict_budget and r.budget_duration_min is not None and duration != r.budget_duration_min:
            raise ApiError(f'Бюджет задан за {r.budget_duration_min} мин. Предложите эту длительность')
        if r.strict_budget and r.budget_max is not None and student_price(price) > r.budget_max:
            raise ApiError('Цена выше строгого бюджета ученика')
        if RequestResponse.objects.filter(request=r, tutor=tutor).exists():
            raise ApiError('Вы уже откликнулись на эту заявку', 409, 'already_responded')
        slots = request.data.get('slots') or []
        if not isinstance(slots, list) or not all(isinstance(s, str) for s in slots):
            raise ApiError('Неверное время в отклике')
        if len(slots) > 6:
            raise ApiError('В отклике можно предложить до 6 вариантов времени')
        try:
            slots = [iso(parse_iso(s)) for s in slots]
        except ValueError:
            raise ApiError('Неверное время в отклике') from None
        x = RequestResponse.objects.create(request=r, tutor=tutor, price=student_price(price), tutor_price=price, duration_min=duration, message=message, slots=slots)
        notify(r.student, 'request', 'Новый отклик на заявку', f'Отклик от {tutor.name}', f'/me/requests/{r.id}')
        return Response(response_json(x), status=201)


class AcceptResponseView(APIView):
    @transaction.atomic
    def post(self, request, request_id, response_id):
        student = require_role(request, 'student')
        # Та же блокировка, что при снятии заявки и записи: проверяем состояние после ожидания.
        item = StudyRequest.objects.select_for_update().filter(pk=request_id, student=student).first()
        if item is None:
            raise not_found('Заявка не найдена')
        reply = item.responses.filter(pk=response_id).first()
        if reply is None:
            raise not_found('Отклик не найден')
        if reply.status != 'accepted' and (reply.status != 'sent' or effective_status(item) not in ('open', 'paused', 'expired')):
            raise ApiError('Отклик больше недоступен', 409, 'response_unavailable')
        if reply.tutor.owner_paused:
            # A previously sent offer can still be accepted after recruitment closes.
            if not reachable_tutors().filter(pk=reply.tutor_id, status='published').exists():
                raise not_found('Анкета не найдена')
            conversation = get_or_create_conversation(reply.tutor, student)
        else:
            if reply.status == 'sent' and not readable_tutors().filter(pk=reply.tutor_id).exists():
                raise not_found('Анкета не найдена')
            conversation = open_student_conversation(student, reply.tutor_id)
        if reply.status == 'sent':
            reply.status = 'accepted'
            reply.save(update_fields=['status'])
            notify(reply.tutor.user, 'request', 'Отклик принят', 'Ученик выбрал ваш отклик. Можно обсудить занятие в чате.', f'/tutor/chats/{conversation.id}')
        # Выбор собеседника не закрывает заявку, не бронирует урок и не пишет от имени ученика.
        return Response(conversation_json(conversation, student))


class MyResponsesView(APIView):
    def get(self, request):
        tutor = my_tutor(request)
        items = RequestResponse.objects.filter(tutor=tutor).select_related('tutor', 'request__student').order_by('-created_at')
        return Response([{**response_json(x), 'request': request_json(x.request, short_name=True)} for x in items])
