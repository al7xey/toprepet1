import json
import re
from datetime import timedelta

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from core.views import APIView
from requests_board.models import StudyRequest
from requests_board.views import MAX_OPEN, request_json
from services.contacts import CONTACTS_MESSAGE, has_contacts
from tutors.models import Tutor
from tutors.serializers import tutor_json

from . import llm, rules
from .models import AssistantMessage, AssistantThread

HOURLY_LIMIT = 40
FORCE = re.compile(r'подбери|покажи|давай\s+анкет|хватит\s+вопрос|сразу\s+подбор', re.I)
GREETING = 'Привет! Я Ai-репет. Помогу разобраться с заданием по школьному предмету или подобрать репетитора. С чего начнём?'
SEARCH = re.compile(r'репетитор|подбер|подобр|преподавател|заниматься|занятия по|найти учител|найти урок', re.I)
HELP_SYSTEM = ('Ты Ai-репет, добрый и терпеливый репетитор сервиса TopRepet. Помогай ученику разобраться с заданием: объясняй по шагам, показывай ход решения, задавай наводящие вопросы и проверяй его решение. '
               'Если просят готовый ответ на контрольную или экзамен, объясни метод и разбери пример, но не пиши работу за ученика целиком. Пиши по-русски, ясно и коротко, без эмодзи. '
               'Не используй LaTeX и разметку Markdown: формулы пиши обычным текстом, например x^2 - 5x + 6 = 0. Если ученику нужен живой репетитор, предложи написать «подбери репетитора».')
UNAVAILABLE = 'Сейчас не получается связаться с нейросетью. Попробуйте написать чуть позже.'
SYSTEM = ('Ты Ai-репет, помощник сервиса TopRepet, который подбирает репетиторов. Пиши по-русски, дружелюбно и коротко, не больше четырёх предложений, без эмодзи и без списков. '
          'Не выдумывай репетиторов, цены, результаты и обещания: используй только данные из блока «Данные». Не обещай рост знаний или баллов. Не утверждай, что расписание репетитора подходит ученику: оно не проверялось. Не проси телефон, почту и ссылки.')


def _tutors_by_id(ids):
    return {t.id: t for t in Tutor.objects.filter(id__in=ids, status='published')}


def message_json(m: AssistantMessage, cache: dict | None = None) -> dict:
    payload = m.payload or {}
    matches = payload.get('matches') or []
    tutors = cache if cache is not None else _tutors_by_id([x['tutorId'] for x in matches])
    return {'id': m.id, 'role': m.role, 'text': m.text, 'at': iso(m.created_at), 'source': payload.get('source'),
            'tutors': [{'tutor': tutor_json(tutors[x['tutorId']]), 'reasons': x['reasons']} for x in matches if x['tutorId'] in tutors],
            'draft': payload.get('draft')}


def thread_json(t: AssistantThread, last: AssistantMessage | None = None) -> dict:
    last = last or t.messages.filter(role='assistant').order_by('-created_at').first()
    matched = {x['tutorId'] for m in t.messages.filter(role='assistant') for x in (m.payload or {}).get('matches', [])}
    return {'id': t.id, 'title': t.title, 'updatedAt': iso(t.updated_at), 'createdAt': iso(t.created_at), 'lastText': (last.text[:140] if last else ''),
            'matchedCount': len(matched), 'requestId': (t.state or {}).get('requestId')}


def own_thread(user, thread_id: str) -> AssistantThread:
    thread = AssistantThread.objects.filter(id=thread_id, user=user).first()
    if thread is None:
        raise not_found('Разговор не найден')
    return thread


def student_user(request):
    return require_role(request, 'student')


class StatusView(APIView):
    def get(self, request):
        require_role(request, 'student', 'tutor')
        return Response({'ai': llm.configured(), 'provider': 'GigaChat' if llm.configured() else None})


class ThreadsView(APIView):
    def get(self, request):
        user = student_user(request)
        return Response([thread_json(t) for t in AssistantThread.objects.filter(user=user)[:50]])

    @transaction.atomic
    def post(self, request):
        user = student_user(request)
        thread = AssistantThread.objects.create(user=user)
        AssistantMessage.objects.create(thread=thread, role='assistant', text=GREETING, payload={'source': 'rules'})
        return Response(self_detail(thread), status=201)


def self_detail(thread: AssistantThread) -> dict:
    messages = list(thread.messages.all())
    ids = [x['tutorId'] for m in messages for x in (m.payload or {}).get('matches', [])]
    cache = _tutors_by_id(ids)
    return {'thread': thread_json(thread), 'messages': [message_json(m, cache) for m in messages]}


class ThreadView(APIView):
    def get(self, request, thread_id):
        return Response(self_detail(own_thread(student_user(request), thread_id)))

    def delete(self, request, thread_id):
        own_thread(student_user(request), thread_id).delete()
        return Response(status=204)


GREEK = dict(zip('alpha beta gamma delta varepsilon epsilon theta lambda mu pi rho sigma tau varphi phi omega Delta Omega'.split(), 'αβγδεεθλμπρστφφωΔΩ'))


def _fraction(match: re.Match) -> str:
    # простая дробь без скобок (\frac{1}{2} → 1/2), составная — в скобках ((a+b)/2)
    return '/'.join(part if re.fullmatch(r'\d+(?:[.,]\d+)?|[^\W\d_]', part.strip()) else f'({part})' for part in match.groups())


def plain(text: str) -> str:
    """Убирает остатки LaTeX и Markdown, чтобы формулы читались в обычном чате, как в тетради."""
    for _ in range(3):
        text = re.sub(r'\\[dt]?frac\{([^{}]*)\}\{([^{}]*)\}', _fraction, text)
        text = re.sub(r'\\sqrt\{([^{}]*)\}', r'√(\1)', text)
        text = re.sub(r'\\(?:text|mathrm|mathbf|operatorname)\{([^{}]*)\}', r'\1', text)
    text = re.sub(r'\^\{([^{}]*)\}', r'^\1', text)
    text = re.sub(r'_\{([^{}]*)\}', r'_\1', text)
    for tex, char in (('\\pm', '±'), ('\\cdot', '·'), ('\\times', '×'), ('\\leq', '≤'), ('\\le ', '≤ '), ('\\geq', '≥'), ('\\ge ', '≥ '), ('\\neq', '≠'), ('\\approx', '≈'),
                      ('\\infty', '∞'), ('\\Rightarrow', '⇒'), ('\\rightarrow', '→'), ('\\left', ''), ('\\right', ''), ('\\quad', ' '), ('\\,', ' '), ('\\;', ' '), ('\\ ', ' '),
                      ('\\(', ''), ('\\)', ''), ('\\[', ''), ('\\]', ''), ('\\\\', '\n')):
        text = text.replace(tex, char)
    text = re.sub(r'\^\s*\\circ', '°', text).replace('\\circ', '°').replace('\\angle', '∠').replace('\\triangle', '△')
    text = re.sub(r'\\(' + '|'.join(GREEK) + r')\b', lambda m: GREEK[m[1]], text)
    # функции отделяем пробелами: ab\sin\gamma → ab sin γ
    text = re.sub(r'\s*\\(arcsin|arccos|arctg|arctan|sin|cos|tg|tan|ctg|cot|log|ln|lg|lim|max|min)\b\s*', r' \1 ', text)
    text = re.sub(r'\\([a-zA-Z]+)', r'\1', text)
    text = re.sub(r'\{([^{}]*)\}', r'\1', text)
    text = re.sub(r'(\d/\d+)(?=[^\W\d_])', r'\1 ', text)  # 1/2ab → 1/2 ab
    text = re.sub(r'[ \t]*([·×])[ \t]*', r' \1 ', text)  # 1/2· 4 → 1/2 · 4
    text = re.sub(r'\$+', '', text)
    text = re.sub(r'^#{1,6}\s*', '', text, flags=re.M)
    text = re.sub(r'^\s*---+\s*$', '', text, flags=re.M)
    text = text.replace('**', '').replace('`', '')
    # пробелы, оставшиеся от убранной разметки: в начале строки и двойные внутри
    text = re.sub(r'(?<=\S)[ \t]{2,}', ' ', re.sub(r'^[ \t]+', '', text, flags=re.M))
    return re.sub(r'\n{3,}', '\n\n', re.sub(r'[ \t]+\n', '\n', text)).strip()


def _history(thread, limit=6):
    rows = list(thread.messages.order_by('-created_at')[:limit])[::-1]
    return [{'role': m.role, 'content': m.text} for m in rows]


def _model_reply(state, question, matches, tutors, history) -> str:
    if question:
        facts = {'уточнено': {k: state[k] for k in ('subjects', 'goal', 'level', 'difficulty', 'schedule', 'budgetMax') if state.get(k)}, 'следующий вопрос': rules.QUESTIONS[question]}
        task = 'Коротко подтверди, что понял, и задай ровно один следующий вопрос из блока «Данные», своими словами.'
    else:
        facts = {'уточнено': {k: state[k] for k in ('subjects', 'goal', 'level', 'difficulty', 'schedule', 'budgetMax') if state.get(k)},
                 'подобранные анкеты': [{'имя': tutors[m['tutorId']].name, 'почему': m['reasons']} for m in matches] or 'подходящих анкет нет'}
        task = 'Кратко объясни выбор анкет (или скажи, что подходящих нет, и предложи оформить заявку). Назови имена только из блока «Данные».'
    return llm.complete([{'role': 'system', 'content': SYSTEM}, *history[:-1],
                         {'role': 'user', 'content': f'{task}\nДанные: {json.dumps(facts, ensure_ascii=False)}\nПоследнее сообщение ученика: {history[-1]["content"]}'}], max_tokens=350)


class MessagesView(APIView):
    def post(self, request, thread_id):
        user = student_user(request)
        thread = own_thread(user, thread_id)
        text = str(request.data.get('text', '')).strip()
        if not text:
            raise ApiError('Напишите сообщение')
        if len(text) > 1500:
            raise ApiError('Сообщение слишком длинное: до 1500 символов')
        since = timezone.now() - timedelta(hours=1)
        if AssistantMessage.objects.filter(thread__user=user, role='user', created_at__gte=since).count() >= HOURLY_LIMIT:
            raise ApiError('Слишком много сообщений помощнику за час. Попробуйте чуть позже.', 429, 'throttled')
        user_message = AssistantMessage.objects.create(thread=thread, role='user', text=text)
        state = dict(thread.state or {})
        if not state.get('searching') and not SEARCH.search(text):
            return self._help(thread, user_message, state)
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
        matches = [] if question else rules.match(state, Tutor.objects.filter(status='published'))
        tutors = _tutors_by_id([m['tutorId'] for m in matches])
        names = {k: v.name for k, v in tutors.items()}
        source = 'rules'
        try:
            reply = _model_reply(state, question, matches, tutors, _history(thread) + [{'role': 'user', 'content': text}]) if llm.configured() else None
            if reply:
                source = 'gigachat'
        except llm.LlmUnavailable:
            reply = None
        if not reply:
            reply = rules.rule_reply(state, matches, names, question)
        payload = {'source': source}
        if not question:
            state['searching'] = False
            payload['matches'] = matches
            payload['draft'] = rules.draft_request(state)
        assistant = AssistantMessage.objects.create(thread=thread, role='assistant', text=reply, payload=payload)
        if thread.title == 'Новый подбор':
            thread.title = (', '.join(state['subjects']) + (f", {state['goal'][0].lower()}{state['goal'][1:]}" if state.get('goal') else '')) if state.get('subjects') else text[:60]
        thread.state = state
        thread.save()
        return Response({'messages': [message_json(user_message), message_json(assistant)], 'thread': thread_json(thread, assistant)})


    def _help(self, thread, user_message, state):
        """Обычный вопрос по предмету: отвечает Ai-репет, подбор не запускается."""
        try:
            reply, source = plain(llm.complete([{'role': 'system', 'content': HELP_SYSTEM}, *_history(thread, 10)], max_tokens=800, temperature=0.5)), 'gigachat'
        except llm.LlmUnavailable:
            reply, source = UNAVAILABLE, 'rules'
        assistant = AssistantMessage.objects.create(thread=thread, role='assistant', text=reply, payload={'source': source})
        if thread.title == 'Новый подбор':
            thread.title = user_message.text[:60]
        thread.save()
        return Response({'messages': [message_json(user_message), message_json(assistant)], 'thread': thread_json(thread, assistant)})


MAX_PHOTO = 8 * 1024 * 1024


def prepare_photo(upload) -> bytes:
    """Проверяет, что это настоящая картинка, уменьшает её и отдаёт как JPEG."""
    from io import BytesIO
    from PIL import Image, UnidentifiedImageError
    if upload.size > MAX_PHOTO:
        raise ApiError('Фото слишком большое: до 8 МБ')
    try:
        image = Image.open(upload)
        image.verify()
        upload.seek(0)
        image = Image.open(upload).convert('RGB')
    except (UnidentifiedImageError, OSError, ValueError):
        raise ApiError('Это не похоже на фото. Пришлите JPG, PNG или WEBP')
    image.thumbnail((1600, 1600))
    out = BytesIO()
    image.save(out, 'JPEG', quality=85)
    return out.getvalue()


class PhotoView(APIView):
    """Фото задания: Ai-репет читает его и объясняет решение. Само фото на сервере не хранится."""

    def post(self, request, thread_id):
        user = student_user(request)
        thread = own_thread(user, thread_id)
        upload = request.FILES.get('file')
        if upload is None:
            raise ApiError('Выберите фото')
        caption = str(request.data.get('text', '')).strip()[:500]
        since = timezone.now() - timedelta(hours=1)
        if AssistantMessage.objects.filter(thread__user=user, role='user', created_at__gte=since).count() >= HOURLY_LIMIT:
            raise ApiError('Слишком много сообщений за час. Попробуйте чуть позже.', 429, 'throttled')
        data = prepare_photo(upload)
        label = f'Фото задания. {caption}' if caption else 'Фото задания'
        user_message = AssistantMessage.objects.create(thread=thread, role='user', text=label, payload={'photo': True})
        try:
            file_id = llm.upload_image(data)
            history = [m for m in _history(thread, 8)[:-1]]
            ask = caption or 'Прочитай задание на фото и помоги его решить: объясни ход решения по шагам.'
            reply = plain(llm.complete([{'role': 'system', 'content': HELP_SYSTEM}, *history, {'role': 'user', 'content': ask, 'attachments': [file_id]}],
                                       max_tokens=900, temperature=0.4, model=settings.GIGACHAT_VISION_MODEL))
            source = 'gigachat'
        except llm.LlmUnavailable:
            reply, source = 'Сейчас не получается разобрать фото. Попробуйте ещё раз чуть позже или напишите задание текстом.', 'rules'
        assistant = AssistantMessage.objects.create(thread=thread, role='assistant', text=reply, payload={'source': source})
        if thread.title == 'Новый подбор':
            thread.title = 'Фото задания'
        thread.save()
        return Response({'messages': [message_json(user_message), message_json(assistant)], 'thread': thread_json(thread, assistant)})


class ThreadRequestView(APIView):
    """Создаёт заявку из собранных данных только после явного подтверждения ученика."""

    @transaction.atomic
    def post(self, request, thread_id):
        user = student_user(request)
        thread = own_thread(user, thread_id)
        if request.data.get('confirm') is not True:
            raise ApiError('Подтвердите создание заявки')
        state = thread.state or {}
        if state.get('requestId') and StudyRequest.objects.filter(id=state['requestId'], student=user).exists():
            return Response(request_json(StudyRequest.objects.get(id=state['requestId'])))
        draft = rules.draft_request(state)
        if not draft:
            raise ApiError('Сначала расскажите, по какому предмету нужны занятия')
        if has_contacts(draft['description']):
            raise ApiError(CONTACTS_MESSAGE)
        from accounts.models import User
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
        if StudyRequest.objects.filter(student=user, status='open', expires_at__gt=timezone.now()).count() >= MAX_OPEN:
            raise ApiError(f'Одновременно можно держать до {MAX_OPEN} открытых заявок. Закройте ненужные.', 409, 'too_many')
        r = StudyRequest.objects.create(student=user, subject=', '.join(draft['subjects'])[:120], subjects=draft['subjects'], goal=draft['goal'][:200], level=draft['level'][:120],
                                        budget_max=draft['budgetMax'], schedule=draft['schedule'][:7], description=draft['description'], expires_at=timezone.now() + timedelta(days=14))
        state['requestId'] = r.id
        thread.state = state
        thread.save()
        return Response(request_json(r), status=201)


PLAN_SYSTEM = ('Ты помогаешь репетитору составить план занятия. Пиши по-русски, коротко: цель, три-четыре этапа с минутами, задание на дом. '
               'Опирайся только на тему и заметку ученика из запроса, не выдумывай факты об ученике. Это черновик, репетитор проверит его сам.')


class LessonPlanView(APIView):
    def post(self, request):
        require_role(request, 'tutor')
        subject = str(request.data.get('subject', '')).strip()[:80]
        topic = str(request.data.get('topic', '')).strip()[:300]
        note = str(request.data.get('studentNote', '')).strip()[:600]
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
