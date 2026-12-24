"""Private teaching templates. No external model, student history or contact data."""
from uuid import UUID
from django.db import transaction
from django.conf import settings
from django.utils import timezone
from rest_framework.response import Response
from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.views import TutorAPIView
from core.utils import iso
from payments.models import ProAccess
from payments.pro import tier
from services.contacts import has_contacts
from .models import Tutor
from .pro_material_model import ProMaterialDraft
from .pro_material_bank import subject_template

DRAFT_LIMIT = 50
KINDS = {
    'plan': 'План занятия', 'tasks': 'Практические задания', 'test': 'Проверочная работа',
    'homework': 'Домашняя работа', 'explain': 'Объяснение темы', 'errors': 'Разбор ошибок',
}


def text(data, name, maximum):
    value = data.get(name)
    if not isinstance(value, str) or not value.strip() or len(value.strip()) > maximum:
        raise ApiError(f'Заполните поле (не более {maximum} символов)')
    value = value.strip()
    if has_contacts(value):
        raise ApiError('Не вводите контакты или ссылки в учебные черновики.')
    return value


def template(kind, topic, level, goal):
    # These are genuine scaffolds for tutors, not invented questions/answers or personalised diagnoses.
    head = f'{KINDS[kind]}\nТема: {topic}\nУровень: {level}\nЦель: {goal}\n\n'
    concrete = subject_template(kind, topic)
    if concrete is not None:
        return head + concrete
    head += 'Каркас для самостоятельного заполнения.\n\n'
    blocks = {
        'plan': [
            '5 мин — актуализация. Попросите ученика объяснить знакомый пример по теме своими словами.',
            '10 мин — объяснение. Покажите один новый пример, назовите правило и объясните его применимость.',
            '20 мин — практика. Один пример с подсказкой, второй самостоятельно, третий в новом контексте.',
            '5 мин — обратная связь. Сравните результат с целью занятия.',
            '5 мин — закрепление. Попросите сформулировать правило и выберите одно домашнее задание.',
            'Итого: 45 минут. Настройте время под занятие.',
        ],
        'tasks': [
            f'1. Вспомни основные понятия темы «{topic}». Сформулируй их без подсказки.',
            '2. Найди один простой пример применения. Объясни каждый шаг.',
            '3. Измени одно условие примера. Предскажи, как изменится результат, затем проверь.',
            '4. Сравни два способа решения (или две возможные трактовки). Выбери подходящий и объясни почему.',
            '5. Придумай свой пример, который проверяет достижение цели.',
            'Перед выдачей: добавьте предметные условия, исходные данные и проверенные ответы там, где они требуются.',
        ],
        'test': [
            f'1. Назови ключевое понятие темы «{topic}» и объясни его одним предложением. (1 балл)',
            '2. Приведи подходящий пример и контрпример. (2 балла)',
            '3. Опиши порядок действий на конкретном примере, который даст преподаватель. (2 балла)',
            '4. Найди ошибку в предложенном преподавателем решении и объясни исправление. (2 балла)',
            '5. Реши новую задачу и объясни ход решения. (3 балла)',
            'Всего 10 баллов. Добавьте конкретные условия и эталонные ответы до выдачи; оцените полноту ответа и обоснование.',
        ],
        'homework': [
            'Повтори правило: запиши его своими словами и найди пример из занятия.',
            'Выполни две короткие задачи: первую по образцу, вторую с изменённым условием.',
            'Реши одну самостоятельную задачу по цели занятия. Объясни каждый шаг.',
            'Через день без подсказки вернись к наиболее сложному примеру.',
            'Проверка: приложи ход решения и отметь место, где возник вопрос. Преподаватель подбирает конкретные задачи и ответы.',
        ],
        'explain': [
            f'Что означает «{topic}»? Начните с короткого определения и простого примера, знакомого ученику.',
            'Почему это работает? Выделите исходное правило и объясните связь между шагами.',
            'Когда правило неприменимо? Подберите один контрпример.',
            'Как проверить понимание? Попросите повторить объяснение на другом примере без подсказки.',
            'До занятия впишите точное определение, проверенные примеры и пояснения.',
        ],
        'errors': [
            'Возьмите обезличенный пример ошибки, не добавляя данные ученика.',
            'Уточните, что ожидалось и что получилось в решении.',
            'Найдите первый неверный шаг. Отделите непонимание правила от арифметики или невнимательности.',
            'Попросите объяснить исправление и повторить задачу с изменённым условием.',
            'Проверьте через день новый пример без подсказки.',
            'Диагноз не определяется автоматически: заполните причины только после проверки работы.',
        ],
    }
    return head + '\n\n'.join(blocks[kind])


def as_json(draft):
    return {'id': draft.pk, 'kind': draft.kind, 'topic': draft.topic, 'level': draft.level,
            'goal': draft.goal, 'body': draft.body, 'createdAt': iso(draft.created_at),
            'updatedAt': iso(draft.updated_at)}


def can_edit(tutor):
    return settings.PRO_SANDBOX and tier(ProAccess.objects.filter(tutor=tutor).first(), timezone.now()) != 'free'


def require_edit(tutor):
    if not can_edit(tutor):
        raise ApiError('Создание и редактирование черновиков доступно с Pro.', 403, 'pro_required')


class ProMaterialsView(TutorAPIView):
    def get(self, request):
        tutor = my_tutor(request)
        return Response({'available': settings.PRO_SANDBOX, 'canCreate': can_edit(tutor),
                         'drafts': [as_json(draft) for draft in tutor.pro_material_drafts.all()[:DRAFT_LIMIT]]})

    @transaction.atomic
    def post(self, request):
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        require_edit(tutor)
        kind = request.data.get('kind')
        if not isinstance(kind, str) or kind not in KINDS:
            raise ApiError('Выберите вид материала')
        topic, level, goal = text(request.data, 'topic', 120), text(request.data, 'level', 80), text(request.data, 'goal', 240)
        try:
            request_key = UUID(request.data.get('requestId', ''))
        except (ValueError, TypeError, AttributeError):
            raise ApiError('Обновите форму перед отправкой.') from None
        existing = tutor.pro_material_drafts.filter(request_key=request_key).first()
        if existing:
            if (existing.kind,existing.topic,existing.level,existing.goal) != (kind,topic,level,goal):
                raise ApiError('Изменились условия черновика. Отправьте форму снова.',409)
            return Response(as_json(existing))
        if tutor.pro_material_drafts.count() >= DRAFT_LIMIT:
            raise ApiError('Можно сохранить до 50 черновиков. Удалите один, чтобы создать новый.', 409, 'too_many')
        draft = ProMaterialDraft.objects.create(tutor=tutor, request_key=request_key, kind=kind, topic=topic, level=level,
                                               goal=goal, body=template(kind, topic, level, goal))
        return Response(as_json(draft), status=201)


class ProMaterialView(TutorAPIView):
    @transaction.atomic
    def patch(self, request, draft_id):
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        draft = tutor.pro_material_drafts.select_for_update().filter(pk=draft_id).first()
        if draft is None:
            raise not_found('Черновик не найден')
        require_edit(tutor)
        draft.body = text(request.data, 'body', 8000)
        draft.save(update_fields=['body', 'updated_at'])
        return Response(as_json(draft))

    @transaction.atomic
    def delete(self, request, draft_id):
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        draft = tutor.pro_material_drafts.select_for_update().filter(pk=draft_id).first()
        if draft is None:
            raise not_found('Черновик не найден')
        draft.delete()
        return Response(status=204)
