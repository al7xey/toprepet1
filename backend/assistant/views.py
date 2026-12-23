import re
from datetime import timedelta
from uuid import UUID, uuid4

from django.conf import settings
from django.db import transaction
from django.db.models import Exists, OuterRef, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework.response import Response

from accounts.models import User
from .answer_window import next_answer_label
from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from learning.practice import has_plus
from core.views import APIView
from requests_board.models import StudyRequest
from requests_board.access import check_capacity
from requests_board.views import REQUEST_TERM, request_json
from tutors.placement import visible_tutors
from tutors.serializers import tutor_json

from . import llm, photos, quota, recommendations, rules
from .models import AssistantMessage, AssistantThread, PhotoJob
from .privacy import redact_contacts
from .prompts import HELP_SYSTEM, UNAVAILABLE

HISTORY_PAGE_SIZE = 50
STUDY_LEASE = timedelta(seconds=30)  # Match the web worker timeout.
FORCE = re.compile(r'подбери|покажи|давай\s+анкет|хватит\s+вопрос|сразу\s+подбор', re.I)
GREETING = 'Привет! Я ИИ-помощник. Помогу разобраться с заданием по школьному предмету или подобрать репетитора. С чего начнём?'
SEARCH = re.compile(r'репетитор|подбер|подобр|преподавател|заниматься|занятия по|найти учител|найти урок', re.I)


def _tutors_by_id(ids):
    return {t.id: t for t in visible_tutors().filter(id__in=ids)}


def message_json(m: AssistantMessage, cache: dict | None = None) -> dict:
    payload = m.payload or {}
    matches = payload.get('matches') or []
    tutors = cache if cache is not None else _tutors_by_id([x['tutorId'] for x in matches])
    budget = (payload.get('draft') or {}).get('budgetMax')
    return {'id': m.id, 'role': m.role, 'text': 'Фото задания' if payload.get('photo') else m.text, 'at': iso(m.created_at), 'source': payload.get('source'),
            'tutors': [{'tutor': tutor_json(tutors[x['tutorId']]), 'reasons': x['reasons']} for x in matches
                       if x['tutorId'] in tutors and (budget is None or tutors[x['tutorId']].student_price <= budget)],
            'draft': payload.get('draft'), 'needsSubject': payload.get('needsSubject', False),
            'completedExplanation':m.role=='assistant' and payload.get('study') is True,
            'subjectCatalogUrl': recommendations.catalog_url(payload.get('catalogSubject')) if m.role == 'assistant' else None}


def thread_json(t: AssistantThread, last: AssistantMessage | None = None) -> dict:
    last = last or t.messages.filter(role='assistant').order_by('-created_at').first()
    matched = {x['tutorId'] for m in t.messages.filter(role='assistant') for x in (m.payload or {}).get('matches', [])}
    return {'id': t.id, 'title': t.title, 'updatedAt': iso(t.updated_at), 'createdAt': iso(t.created_at), 'lastText': (last.text[:140] if last else ''),
            'humanHelp':t.human_help, 'matchedCount': len(matched), 'requestId': (t.state or {}).get('requestId')}


def own_thread(user, thread_id: str, *, lock=False) -> AssistantThread:
    threads = AssistantThread.objects.filter(id=thread_id, user=user)
    thread = (threads.select_for_update() if lock else threads).first()
    if thread is None:
        raise not_found('Разговор не найден')
    return thread


def student_user(request):
    return require_role(request, 'student')


class StatusView(APIView):
    def get(self, request):
        require_role(request, 'student', 'tutor')
        text_available = llm.enabled()
        photo_available = photos.available() and (not settings.PLUS_PREVIEW or has_plus(request.user))
        # Configuration, not a network health check; do not make a paid call from here.
        return Response({'ai': text_available, 'provider': 'GigaChat' if text_available else None,
                         'photo': photo_available, 'matching': True,
                         'photoProvider': settings.ASSISTANT_PHOTO_PROVIDER if photo_available else None,
                         'photoMaxAgeSeconds': settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS if photo_available else None})


class ThreadsView(APIView):
    def get(self, request):
        user = student_user(request)
        threads = AssistantThread.objects.filter(user=user).order_by('-updated_at', '-id')
        cursor = request.query_params.get('cursor')
        if cursor is None:
            # Existing callers expect an array; only an explicit cursor requests a page.
            return Response([thread_json(t) for t in threads[:HISTORY_PAGE_SIZE]])
        if cursor:
            if len(cursor) > 80:
                raise ApiError('Не удалось продолжить загрузку истории', code='invalid_cursor')
            updated, _, thread_id = cursor.partition('|')
            try:
                at = parse_datetime(updated)
            except ValueError:
                at = None
            if at is None or timezone.is_naive(at) or not re.fullmatch(r'at-[a-zA-Z0-9_-]{1,37}', thread_id):
                raise ApiError('Не удалось продолжить загрузку истории', code='invalid_cursor')
            # Store the order key itself so deleting the boundary thread cannot break paging.
            threads = threads.filter(Q(updated_at__lt=at) | Q(updated_at=at, id__lt=thread_id))
        page = list(threads[:HISTORY_PAGE_SIZE + 1])
        more = len(page) > HISTORY_PAGE_SIZE
        page = page[:HISTORY_PAGE_SIZE]
        next_cursor = f'{page[-1].updated_at.isoformat()}|{page[-1].id}' if more else None
        return Response({'items': [thread_json(t) for t in page], 'nextCursor': next_cursor})

    @transaction.atomic
    def post(self, request):
        user = student_user(request)
        thread = AssistantThread.objects.create(user=user)
        AssistantMessage.objects.create(thread=thread, role='assistant', text=GREETING, payload={'source': 'rules'})
        return Response(self_detail(thread), status=201)


def self_detail(thread: AssistantThread) -> dict:
    pending = thread.photos.filter(ready_at__isnull=False).values_list('id', flat=True).first()
    messages = list(thread.messages.all())
    ids = [x['tutorId'] for m in messages for x in (m.payload or {}).get('matches', [])]
    cache = _tutors_by_id(ids)
    return {'thread': thread_json(thread), 'messages': [message_json(m, cache) for m in messages], 'pendingPhotoId': pending}


class ThreadView(APIView):
    def get(self, request, thread_id):
        return Response(self_detail(own_thread(student_user(request), thread_id)))

    @transaction.atomic
    def delete(self, request, thread_id):
        thread = own_thread(student_user(request), thread_id, lock=True)
        # The thread lock excludes new uploads. Never wait here for a photo worker
        # that already holds the active job and needs this thread to publish.
        active = thread.photos.filter(ready_at__isnull=False)
        if active.exists() and not active.select_for_update(skip_locked=True).exists():
            raise ApiError('Фото обрабатывается. Повторите удаление через несколько секунд.', 409, 'photo_busy')
        thread.delete()
        return Response(status=204)


def _history(thread):
    # Keep four complete study turns. Older transcripts can contain an unanswered
    # user message marked "study"; do not send it or an orphan answer as context.
    rows = list(thread.messages.filter(payload__study=True)
                .annotate(from_photo=Exists(PhotoJob.objects.filter(answer_id=OuterRef('pk'))))
                .order_by('-created_at', '-id')[:16])
    selected = set()
    turns = 0
    answer = None
    for row in rows:
        if row.from_photo:
            # Successful photo solutions are allowed alone; the photo and its caption are not.
            selected.add(row.pk)
            turns += 1
        elif row.role == 'assistant':
            answer = row
        elif row.role == 'user' and answer is not None:
            selected.update((row.pk, answer.pk))
            answer = None
            turns += 1
        if turns == 4:
            break
    return [{'role': msg.role, 'content': redact_contacts(msg.text)} for msg in reversed(rows) if msg.pk in selected]


class MessagesView(APIView):
    def post(self, request, thread_id):
        user = student_user(request)
        text = str(request.data.get('text', '')).strip()
        if not text:
            raise ApiError('Напишите сообщение')
        if len(text) > 1500:
            raise ApiError('Сообщение слишком длинное: до 1500 символов')
        with transaction.atomic():
            # Same lock order as confirmation: per-user limit first, conversation second.
            User.objects.select_for_update(no_key=True).get(pk=user.pk)
            thread = own_thread(user, thread_id, lock=True)
            now = timezone.now()
            state = dict(thread.state or {})
            plus = settings.PLUS_PREVIEW and has_plus(user)
            if state.get('searching') or SEARCH.search(text):
                self._reserve_turn(user, plus, now)
                return self._match(thread, text, state)
            # Do not let a second tab include an unanswered question in its context.
            # An interrupted web worker cannot block the conversation indefinitely.
            pending = thread.messages.filter(role='user', payload__pendingStudy=True).first()
            if pending:
                if pending.created_at > now - STUDY_LEASE:
                    raise ApiError('Дождитесь ответа на предыдущий вопрос и отправьте новый ещё раз.', 409, 'study_pending')
                pending.payload = {'study': False}
                pending.save(update_fields=['payload'])
            if settings.PLUS_PREVIEW and not plus:
                pending_count = AssistantMessage.objects.filter(
                    thread__user=user, role='user', payload__pendingStudy=True, created_at__gt=now - STUDY_LEASE,
                ).count()
                successes = quota.successful_answers(user.pk, now)
                if successes + pending_count >= 10:
                    raise ApiError('Дождитесь ответа в другом чате.' if pending_count else
                                   f'Сегодня получено 10 ответов. Следующий бесплатный ответ: {next_answer_label(now, user.timezone)}.',
                                   429, 'daily_answers')
            self._reserve_turn(user, plus, now)
            question = thread.messages.create(role='user', text=text, payload={'pendingStudy': True})
            history = _history(thread)
        return self._help(user, thread_id, question, history, request.data.get('journeyToken'))

    @staticmethod
    def _reserve_turn(user, plus, now):
        if plus:
            if settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT <= 0:
                raise ApiError('Помощник временно недоступен. Упражнения доступны.', 503, 'assistant_disabled')
            if not quota.personal_use_available(user.pk, now):
                raise ApiError('Несколько вопросов пришли слишком быстро. Повторите через минуту. Упражнения доступны.',
                               429, 'personal_pace')
        elif not quota.reserve_account_turn(user.pk):
            raise ApiError('Лимит помощника на этот час исчерпан. Попробуйте позже.', 429, 'throttled')

    def _match(self, thread, text, state):
        user_message = thread.messages.create(role='user', text=text, payload={'study': False})
        state['searching'] = True
        found = rules.extract(text, state.get('awaiting'))
        if state.get('awaiting') == 'goal' and 'goal' not in found:
            found['goal'] = text[:120]
        state = rules.merge(state, found)
        state.pop('awaiting', None)
        question = None if FORCE.search(text) and state.get('subjects') else rules.next_question(state)
        if question:
            state['awaiting'] = question
            state['asked'] = [*dict.fromkeys([*state.get('asked', []), question])]
        matches = [] if question else rules.match(state, visible_tutors())
        tutors = _tutors_by_id([m['tutorId'] for m in matches])
        names = {k: v.name for k, v in tutors.items()}
        reply = rules.rule_reply(state, matches, names, question)
        payload = {'source': 'rules', 'needsSubject': question == 'subject'}
        if not question:
            state['searching'] = False
            payload['matches'] = matches
            payload['draft'] = rules.draft_request(state)
        assistant = AssistantMessage.objects.create(thread=thread, role='assistant', text=reply, payload=payload)
        if thread.title == 'Новый подбор':
            thread.title = ((', '.join(state['subjects']) + (f", {state['goal'][0].lower()}{state['goal'][1:]}" if state.get('goal') else '')) if state.get('subjects') else text[:60])[:120]
        thread.state = state
        thread.save()
        return Response({'messages': [message_json(user_message), message_json(assistant)], 'thread': thread_json(thread, assistant)})

    def _help(self, user, thread_id, question, history, journey_token=None):
        """Keep the provider wait outside both transactions, including its fallback path."""
        prompt = [{'role': 'system', 'content': HELP_SYSTEM}, *history,
                  {'role': 'user', 'content': redact_contacts(question.text)}]
        try:
            reply, subject = recommendations.study_answer(llm.complete(prompt, max_tokens=800, temperature=0.5))
        except llm.LlmUnavailable:
            reply, subject = '', None
        source = 'gigachat' if reply else 'rules'
        if not reply:
            reply, subject = UNAVAILABLE, None
        with transaction.atomic():
            thread = own_thread(user, thread_id, lock=True)
            if not thread.messages.filter(pk=question.pk, payload__pendingStudy=True).update(payload={'study': source == 'gigachat'}):
                raise ApiError('Разговор изменился. Обновите его и повторите вопрос.', 409, 'study_changed')
            if source == 'gigachat':
                from chats.journey import mark
                mark(journey_token,'assistant_answer',user=user)
            if settings.PLUS_PREVIEW and source == 'gigachat':
                quota.successful_answers(user.pk, timezone.now(), record=True)
            assistant = thread.messages.create(role='assistant', text=reply, payload={'source': source, 'study': source == 'gigachat', 'catalogSubject': subject})
            if thread.title == 'Новый подбор':
                thread.title = question.text[:60]
            thread.save(update_fields=['title', 'updated_at'])
            return Response({'messages': [message_json(question), message_json(assistant)], 'thread': thread_json(thread, assistant)})


class PhotoView(APIView):
    def post(self, request, thread_id):
        thread = own_thread(student_user(request), thread_id)
        if settings.PLUS_PREVIEW and not has_plus(request.user):
            raise ApiError('Фото задания доступно с подпиской Plus', 403, 'plus_required')
        upload = request.FILES.get('file')
        if upload is None:
            raise ApiError('Выберите фото')
        try:
            request_id = UUID(request.headers['Idempotency-Key']) if 'Idempotency-Key' in request.headers else uuid4()
        except ValueError as error:
            raise ApiError('Неверный идентификатор отправки') from error
        caption = str(request.data.get('text', '')).strip()
        if len(caption) > 500:
            raise ApiError('Подпись к фото: до 500 символов')
        if redact_contacts(caption) != caption:
            raise ApiError('Уберите контакты из подписи к фото')
        job = photos.enqueue(thread, upload, caption, request_id)
        return Response({'id': job.pk}, status=202)


class PhotoStatusView(APIView):
    def get(self, request, thread_id, job_id):
        thread = own_thread(student_user(request), thread_id)
        job = thread.photos.select_related('question', 'answer').filter(pk=job_id).first()
        if job is None:
            raise not_found('Задание не найдено')
        data = {'id': job.pk, 'status': job.status}
        if job.answer_id:
            data['messages'] = [message_json(job.question), message_json(job.answer)]
        return Response(data)


class ThreadRequestView(APIView):
    """Создаёт заявку из собранных данных только после явного подтверждения ученика."""

    @transaction.atomic
    def post(self, request, thread_id):
        user = student_user(request)
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
        thread = own_thread(user, thread_id, lock=True)
        if request.data.get('confirm') is not True:
            raise ApiError('Подтвердите создание заявки')
        state = thread.state or {}
        if state.get('requestId') and StudyRequest.objects.filter(id=state['requestId'], student=user).exists():
            return Response(request_json(StudyRequest.objects.get(id=state['requestId'])))
        draft = rules.draft_request(state)
        if not draft:
            raise ApiError('Сначала расскажите, по какому предмету нужны занятия')
        from requests_board.privacy import require_contact_free
        require_contact_free(*draft['subjects'], draft['goal'], draft['level'], draft['description'], *draft['schedule'])
        if len(draft['subjects']) != 1:
            raise ApiError('Уточните один предмет для заявки')
        if StudyRequest.objects.filter(student=user, status='open', expires_at__gt=timezone.now(),
                                       subject__iexact=draft['subjects'][0], description__iexact=draft['description'],
                                       level=draft['level'][:120], goal=draft['goal'][:200]).exists():
            raise ApiError('Такая заявка уже опубликована', 409, 'duplicate')
        check_capacity(user)
        r = StudyRequest.objects.create(student=user, subject=', '.join(draft['subjects'])[:120], subjects=draft['subjects'], goal=draft['goal'][:200], level=draft['level'][:120],
                                        budget_max=draft['budgetMax'], schedule=draft['schedule'][:7], description=draft['description'], expires_at=timezone.now() + REQUEST_TERM)
        state['requestId'] = r.id
        thread.state = state
        thread.save()
        return Response(request_json(r), status=201)


PLAN_SYSTEM = ('Ты помогаешь репетитору составить план занятия. Пиши по-русски, коротко: цель, три-четыре этапа с минутами, задание на дом. '
               'Опирайся только на тему и заметку ученика из запроса, не выдумывай факты об ученике. Это черновик, репетитор проверит его сам.')


class LessonPlanView(APIView):
    def post(self, request):
        require_role(request, 'tutor')
        subject = redact_contacts(str(request.data.get('subject', '')).strip())[:80]
        topic = redact_contacts(str(request.data.get('topic', '')).strip())[:300]
        note = redact_contacts(str(request.data.get('studentNote', '')).strip())[:600]
        if not subject or not topic:
            raise ApiError('Укажите предмет и тему занятия')
        minutes = request.data.get('minutes')
        minutes = minutes if isinstance(minutes, int) and 20 <= minutes <= 180 else 60
        try:
            text = llm.complete([{'role': 'system', 'content': PLAN_SYSTEM},
                                 {'role': 'user', 'content': f'Предмет: {subject}\nТема: {topic}\nЗапрос ученика: {note or "не указан"}\nДлительность: {minutes} минут'}], max_tokens=600)
            source = 'gigachat'
        except llm.LlmUnavailable:
            text = (f'Тема: {topic}\n1. Повторить исходные знания ученика ({max(5, minutes // 6)} мин).\n2. Разобрать тему на примерах ({minutes // 3} мин).\n'
                    f'3. Ученик решает задачи сам, преподаватель разбирает ошибки ({minutes // 3} мин).\n4. Подвести итог и дать задание на дом.')
            source = 'template'
        return Response({'text': text, 'source': source})
