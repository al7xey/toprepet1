"""Демо-данные: те же репетиторы, пользователи и ID, что в моке фронтенда (frontend/src/new-design/api/mock.ts)."""
import json
from datetime import datetime, timedelta, timezone as dt_timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from chats.models import Conversation, Message
from lessons.models import Lesson
from lessons.notification_text import confirmed_notice
from notifications.models import Notification
from payments.models import Card, PaymentRecord, PlacementOrder
from reviews.models import Review
from reviews.services import recalc_rating
from tutors.placement import start_trial
from requests_board.models import RequestResponse, StudyRequest
from tutors.models import Tutor, TutorDocument

FIXTURE = Path(__file__).resolve().parents[2] / 'fixtures' / 'demo_tutors.json'
MSK = ZoneInfo('Europe/Moscow')
HOUR, DAY = timedelta(hours=1), timedelta(days=1)
DEFAULT_WEEK = [{'weekday': d, 'intervals': [{'from': '17:00', 'to': '21:00'}] if d <= 5 else [{'from': '10:00', 'to': '14:00'}] if d == 6 else []} for d in range(1, 8)]


def at(days: int, hour: int) -> datetime:
    day = (timezone.now().astimezone(MSK) + timedelta(days=days)).date()
    return datetime(day.year, day.month, day.day, hour, tzinfo=MSK).astimezone(dt_timezone.utc)


def set_time(model, pk, **fields):
    """auto_now_add нельзя задать при создании, поэтому правим время запросом."""
    model.objects.filter(pk=pk).update(**fields)


class Command(BaseCommand):
    help = 'Заполняет базу демо-данными. --reset стирает существующие данные.'

    def add_arguments(self, parser):
        parser.add_argument('--reset', action='store_true')

    @transaction.atomic
    def handle(self, *args, **opts):
        if not settings.DEBUG and not settings.TESTING:
            raise CommandError('Демо-аккаунты разрешены только при DEBUG=1')
        if User.objects.filter(email='olga@mail.ru').exists():
            if not opts['reset']:
                self.stdout.write('Демо-данные уже есть (используйте --reset, чтобы пересоздать).')
                return
            for model in (Review, Message, Conversation, PlacementOrder, PaymentRecord, Card, Notification, RequestResponse, StudyRequest, Lesson, TutorDocument, Tutor, User):
                model.objects.all().delete()
        now = timezone.now()
        student = User.objects.create_user('olga@mail.ru', 'demo', id='u-student', name='Ольга', role='student', email_verified=True, onboarded=True)
        tutor_user = User.objects.create_user('ekaterina@toprepet.ru', 'demo', id='u-tutor', name='Екатерина Морозова', role='tutor', email_verified=True, onboarded=True)
        User.objects.create_user('admin@toprepet.ru', 'demo', id='u-admin', name='Поддержка', role='admin', email_verified=True, onboarded=True, is_staff=True)
        other = [User.objects.create_user('irina.demo@mail.ru', 'demo', id='u-other', name='Ирина', role='student', email_verified=True, onboarded=True),
                 User.objects.create_user('sergey.demo@mail.ru', 'demo', id='u-other2', name='Сергей', role='student', email_verified=True, onboarded=True)]

        tutors = []
        for item in json.loads(FIXTURE.read_text(encoding='utf8')):
            tutors.append(Tutor.objects.create(
                id=item['id'], name=item['name'], photo=item['photo'], photo_srcset=item.get('photoSrcSet', ''), headline=item['headline'],
                subjects=item['subjects'], card_subjects=item['cardSubjects'], help_topics=item['helpTopics'], experience=item['experience'],
                intro=item['intro'], approach=item['approach'], achievements=item['achievements'], price=item['price'],
                intro_minutes=item['introMinutes'], status='published', timezone=item['timezone'], week=DEFAULT_WEEK, sort_order=item['sortOrder'],
                durations=[60],
            ))
        for tutor in tutors:
            start_trial(tutor)
        anastasia = next(t for t in tutors if t.id == 'ekaterina-morozova')
        anastasia.user = tutor_user
        anastasia.save(update_fields=['user'])
        for tutor in (t for t in tutors if t is not anastasia):  # у каждого тестового репетитора свой вход: <имя>@toprepet.ru, пароль demo
            tutor.user = User.objects.create_user(f'{tutor.id.split("-")[0]}@toprepet.ru', 'demo', id=f'u-{tutor.id}', name=tutor.name, role='tutor', email_verified=True, onboarded=True)
            tutor.save(update_fields=['user'])
        TutorDocument.objects.create(id='d-1', tutor=anastasia, title='Диплом бакалавра', status='approved')
        TutorDocument.objects.create(id='d-2', tutor=anastasia, title='Сертификат Cambridge FCE', status='checking')
        for tutor in (t for t in tutors if t is not anastasia):  # у остальных проверен диплом: на анкете видна метка «Документы проверены»
            TutorDocument.objects.create(id=f'd-{tutor.id}', tutor=tutor, title='Диплом', status='approved')

        def lesson(pk, tutor, start, status, **extra):
            payment = {'pending': 'hold', 'confirmed': 'captured', 'completed': 'paid_out'}.get(status, 'refunded')
            fields = dict(id=pk, kind='regular', tutor=tutor, student=student, subject=tutor.subjects[0], start=start, duration_min=60, status=status,
                          price=tutor.student_price, tutor_price=tutor.price, payment=payment, meeting_url='')
            if status == 'pending':
                fields['confirm_by'] = min(start - 2 * HOUR, now + DAY)
            fields.update(extra)
            if fields['payment'] == 'paid_out':
                fields['paid_out_at'] = start + 2 * DAY
            return Lesson.objects.create(**fields)

        first_confirmed = lesson('l-1', anastasia, at(1, 19), 'confirmed', meeting_url='https://telemost.yandex.ru/')
        lesson('l-2', anastasia, at(3, 19), 'pending')
        lesson('l-3', tutors[1], at(5, 17), 'confirmed', kind='intro', price=0, tutor_price=0, payment='none', duration_min=tutors[1].intro_minutes, subject=tutors[1].subjects[0])
        lesson('l-4', anastasia, at(-2, 19), 'completed')
        lesson('l-5', anastasia, at(-9, 19), 'completed')
        lesson('l-7', anastasia, now - 3 * HOUR, 'completed', payment='captured')
        lesson('l-6', tutors[5], at(-5, 16), 'cancelled', cancelled_by='student', cancel_reason='Заболел ребёнок', payment='refunded')

        Card.objects.create(id='card-1', user=student, brand='МИР', last4='4417', primary=True)
        for pk, lesson_id, kind, ago, tutor in (('p-1', 'l-2', 'hold', 3 * HOUR, anastasia), ('p-2', 'l-1', 'charge', DAY, anastasia), ('p-3', 'l-6', 'refund', 5 * DAY, tutors[5])):
            PaymentRecord.objects.create(id=pk, user=student, lesson_id=lesson_id, title=f'Урок с {tutor.name}', amount=tutor.student_price, kind=kind, card_last4='4417')
            set_time(PaymentRecord, pk, at=now - ago)

        for pk, tutor, last, unread, ago in (('c-1', anastasia, 'Отлично, тогда до четверга!', 1, 2 * HOUR), ('c-2', tutors[1], 'Здравствуйте! Знакомство подтверждено.', 0, DAY)):
            # c-1 already contains a student message predating the demo session.
            Conversation.objects.create(id=pk, tutor=tutor, student=student, last_message=last,
                                        unread_student=unread, entry_source='legacy' if pk == 'c-1' else '')
            set_time(Conversation, pk, updated_at=now - ago)
        for pk, conv, author, text, ago, kind in (
            ('m-1', 'c-1', None, 'Новая запись: урок английского, Ольга', 26 * HOUR, 'event'),
            ('m-2', 'c-1', student, 'Здравствуйте! Хотим подтянуть грамматику перед контрольной.', 25 * HOUR, 'text'),
            ('m-3', 'c-1', tutor_user, 'Здравствуйте! Хорошо, начнём с повторения времён. Пришлите, пожалуйста, тему контрольной.', 24 * HOUR, 'text'),
            ('m-4', 'c-1', None, 'Урок подтверждён', 23 * HOUR, 'event'),
            ('m-5', 'c-1', tutor_user, 'Отлично, тогда до четверга!', 2 * HOUR, 'text'),
            ('m-6', 'c-2', None, 'Новая запись: бесплатное знакомство, Ольга', 30 * HOUR, 'event'),
            ('m-7', 'c-2', tutors[1].user, 'Здравствуйте! Знакомство подтверждено.', DAY, 'text'),
        ):
            Message.objects.create(id=pk, conversation_id=conv, author=author, text=text, kind=kind)
            set_time(Message, pk, at=now - ago)

        base = dict(level='9 класс', budget_max=1800, schedule=['Будни вечером'], status='open')
        StudyRequest.objects.create(id='r-1', student=student, subject='Математика', goal='Подготовка к ОГЭ', description='Нужно подтянуть геометрию и вторую часть ОГЭ. Удобно 2 раза в неделю.', expires_at=now + 12 * DAY, **base)
        StudyRequest.objects.create(id='r-2', student=other[0], subject='Английский язык', goal='Разговорный английский', level='Взрослый, A2', budget_max=2000, schedule=['Выходные'],
                                    description='Хочу свободнее говорить на работе, нужна разговорная практика.', expires_at=now + 10 * DAY, status='open')
        StudyRequest.objects.create(id='r-3', student=other[1], subject='Английский язык', goal='Домашние задания', level='6 класс', budget_max=None, schedule=['Будни днём'],
                                    description='Помогите сыну с домашними заданиями по английскому.', expires_at=now + 14 * DAY, status='open')
        for pk, ago in (('r-1', 2 * DAY), ('r-2', DAY), ('r-3', 5 * HOUR)):
            set_time(StudyRequest, pk, created_at=now - ago)
        ervan = next((t for t in tutors if 'Математика' in t.subjects), tutors[0])
        daria = next((t for t in tutors if t.id == 'alexander-kuznetsov'), tutors[1])
        for pk, tutor, text, ago in (('rr-1', ervan, 'Готовлю к ОГЭ третий год. Начнём с диагностики и составим план по геометрии.', 20 * HOUR),
                                     ('rr-2', daria, 'Могу два раза в неделю вечером. Разберём вторую часть на примерах прошлых лет.', 6 * HOUR)):
            RequestResponse.objects.create(id=pk, request_id='r-1', tutor=tutor, price=tutor.student_price, tutor_price=tutor.price, message=text, slots=[at(2, 18).isoformat(), at(4, 18).isoformat()])
            set_time(RequestResponse, pk, created_at=now - ago)

        for pk, user, kind, title, text, ago, link, read in (
            ('n-1', student, 'lesson', 'Урок подтверждён', confirmed_notice(first_confirmed), 23 * HOUR, '/me/lessons/l-1', False),
            ('n-2', student, 'request', 'Новый отклик на заявку', 'По заявке «Математика» откликнулись 2 репетитора', 6 * HOUR, '/me/requests/r-1', False),
            ('n-3', student, 'message', 'Новое сообщение', 'Анастасия: Отлично, тогда до четверга!', 2 * HOUR, '/me/chats/c-1', False),
            ('n-4', tutor_user, 'lesson', 'Новая запись', 'Новая запись от Ольги. Подтвердите до срока.', 3 * HOUR, '/tutor/lessons/l-2', False),
            ('n-5', tutor_user, 'request', 'Новая заявка по вашему предмету', 'Английский язык, разговорная практика', DAY, '/tutor/requests/r-2', True),
        ):
            Notification.objects.create(id=pk, user=user, kind=kind, title=title, text=text, link=link, read=read)
            set_time(Notification, pk, at=now - ago)

        if not settings.TESTING:
            seed_demo_reviews(tutors, now)

        self.stdout.write(self.style.SUCCESS('Демо-данные созданы: olga@mail.ru (ученик), ekaterina@toprepet.ru и ещё 9 репетиторов <имя>@toprepet.ru, admin@toprepet.ru (пароль demo).'))


DEMO_REVIEWS = {
    'anna-sokolova': [
        ('Марина', 'ЕГЭ по математике', 5, 'Анна объясняет параметры и стереометрию так, что дочка наконец перестала их бояться. За три месяца пробник вырос с 64 до 84 баллов.', 'Спасибо, Марина! Очень рада прогрессу и целеустремлённости на каждом занятии.'),
        ('Алексей', '11 класс', 5, 'Спокойный темп, чёткий план на каждый месяц и понятный разбор домашних заданий. Никакой воды.'),
        ('Светлана', 'Профильный ЕГЭ', 5, 'Начали с диагностики и сразу закрыли пробелы по тригонометрии. Сын ждёт уроки с интересом.'),
        ('Егор', '10 класс', 5, 'Отличный преподаватель: разбираем задачи разными способами, чтобы точно понимать логику.'),
        ('Наталья', 'Подготовка к ЕГЭ', 5, 'Занимаемся полгода, оценка по алгебре и геометрии стабильно 5.'),
    ],
    'dmitry-volkov': [
        ('Кирилл', 'ЕГЭ по информатике', 5, 'Дмитрий научил писать чистый код на Python и спокойно решать 24–27 задания. За месяц разобрали больше, чем за год в школе.', 'Кирилл, отличная работа! Уверенно идём к 90+ баллам.'),
        ('Татьяна', 'Python с нуля', 5, 'Сын начал программировать с нуля, теперь сам пишет небольшие проекты и решает олимпиадные задачи.'),
        ('Максим', 'ЕГЭ, Python', 5, 'Очень структурные занятия, всегда даёт практические задачи с реальных вариантов.'),
        ('Иван', 'Алгоритмы', 4, 'Понятно объясняет сложные алгоритмы и рекурсию, задаёт много полезной практики.'),
    ],
    'ekaterina-morozova': [
        ('Алина', 'Разговорный английский', 5, 'Через месяц занятий пропал страх говорить на созвонах на работе. Екатерина мягко поправляет и даёт живые выражения.', 'Алина, спасибо за доверие! Ваш прогресс в разговорной речи заметен каждую неделю.'),
        ('Денис', 'ОГЭ по английскому', 5, 'Подтянули аудирование и письмо, сдал пробный ОГЭ на максимальный балл.'),
        ('Юлия', 'Грамматика', 5, 'Наконец разобралась со всеми временами. Всё на понятных примерах, без скучной зубрёжки.'),
        ('Полина', 'Разговорная практика', 5, 'Очень комфортная атмосфера на уроках, время пролетает незаметно.'),
    ],
    'alexander-kuznetsov': [
        ('Роман', 'ЕГЭ по физике', 5, 'Александр объясняет физический смысл каждого закона на примерах из жизни — формулы запоминаются сами.', 'Спасибо, Роман! Главное — видеть физику за формулами.'),
        ('Елена', 'Олимпиады, 10 класс', 5, 'Сын стал призёром регионального этапа. Огромное спасибо за системную подготовку!'),
        ('Артём', 'ЕГЭ по физике', 5, 'Научился решать задачи второй части по механике и электродинамике без подсказок.'),
        ('Дарья', '9–11 класс', 5, 'Очень сильный и терпеливый преподаватель, всегда отвечает на все вопросы.'),
        ('Никита', 'Решение задач', 4, 'Хороший темп и качественные подборки задач на дом.'),
    ],
    'maria-lebedeva': [
        ('Виктория', 'ЕГЭ по русскому языку', 5, 'Мария научила писать сочинение строго по критериям. На пробнике получила 21 из 21 за сочинение!', 'Виктория, вы большая молодец! Так держать.'),
        ('Анна', 'ОГЭ, 9 класс', 5, 'Пунктуация и орфография стали понятными за пару месяцев, оценки в школе заметно выросли.'),
        ('Сергей', 'Сочинение', 5, 'Подробная письменная обратная связь по каждому тексту, сразу видно, что улучшить.'),
    ],
    'mikhail-orlov': [
        ('Ксения', 'ЕГЭ по химии', 5, 'Раньше просто зубрила реакции, а с Михаилом начала понимать логику. 34-ю задачу теперь решаю уверенно.'),
        ('Павел', '10 класс', 5, 'Отлично объясняет органику и расчётные задачи, очень интересные занятия.'),
        ('Валерия', '8–11 класс', 4, 'Понятно и структурно, помог закрыть долги по неорганической химии.'),
    ],
    'viktoria-pavlova': [
        ('Анастасия', 'Поступление в медвуз', 5, 'Схемы и конспекты Виктории — настоящее спасение. Генетика и анатомия разложились по полочкам.', 'Анастасия, спасибо! Успешного поступления!'),
        ('Олег', 'ЕГЭ по биологии', 5, 'Регулярные мини-тесты не дают забывать пройденное, результат на пробнике 88 баллов.'),
        ('Мария', 'ЕГЭ по биологии', 5, 'Очень внимательный преподаватель, разбираем самые каверзные вопросы второй части.'),
        ('Софья', '11 класс', 5, 'Материал подаётся наглядно и системно, заниматься одно удовольствие.'),
    ],
    'artem-nikitin': [
        ('Диана', 'ЕГЭ по обществознанию', 5, 'Артём привязывает каждую тему к реальным примерам, поэтому планы и аргументы пишутся легко.'),
        ('Глеб', 'ОГЭ по обществознанию', 5, 'Разобрали структуру экзамена и ловушки в тестах, уверенно сдал пробник на 5.'),
    ],
    'olga-vasilyeva': [
        ('Екатерина', '3 класс', 5, 'Ребёнок сам садится за уроки и ждёт занятий с Ольгой. Подтянули чтение, письмо и математику.', 'Спасибо, Екатерина! Очень приятно заниматься с вашим сыном.'),
        ('Андрей', '2 класс', 5, 'Очень добрая и терпеливая учительница, умеет увлечь ребёнка без давления.'),
        ('Людмила', '4 класс', 5, 'Спокойно подготовились к ВПР, ребёнок стал намного увереннее на уроках в школе.'),
        ('Оксана', '1 класс', 5, 'Помогла мягко адаптироваться к школе и полюбить чтение.'),
        ('Вера', 'Начальные классы', 5, 'Прекрасный педагог с огромным опытом, рекомендую всем родителям.'),
    ],
    'sofia-alekseeva': [
        ('Алиса', 'ЕГЭ по истории', 5, 'Хронологическая лента и разбор карт помогли запомнить все периоды без путаницы.'),
        ('Даниил', 'ОГЭ по истории', 4, 'Очень понятный разбор причинно-следственных связей и работы с источниками.'),
    ],
}


def seed_demo_reviews(tutors, now):
    """Создаёт реалистичные опубликованные отзывы для демо-репетиторов (не затрагивает u-student)."""
    reviewer_pool = []
    for idx in range(1, 6):
        email = f'reviewer{idx}.demo@mail.ru'
        user, _ = User.objects.get_or_create(
            email=email,
            defaults={
                'id': f'u-rev-{idx}',
                'name': f'Ученик {idx}',
                'role': 'student',
                'email_verified': True,
                'onboarded': True,
            },
        )
        reviewer_pool.append(user)

    tutor_map = {t.id: t for t in tutors}
    for tutor_id, entries in DEMO_REVIEWS.items():
        tutor = tutor_map.get(tutor_id)
        if not tutor:
            continue
        for idx, entry in enumerate(entries):
            author_name, author_note, rating, text = entry[:4]
            reply = entry[4] if len(entry) > 4 else ''
            reviewer = reviewer_pool[idx % len(reviewer_pool)]
            lesson_pk = f'l-rv-{tutor_id[:8]}-{idx + 1}'
            review_pk = f'rv-demo-{tutor_id[:8]}-{idx + 1}'
            if Review.objects.filter(pk=review_pk).exists():
                continue
            start = now - timedelta(days=10 + idx * 9)
            lesson, _ = Lesson.objects.get_or_create(
                id=lesson_pk,
                defaults={
                    'kind': 'regular',
                    'tutor': tutor,
                    'student': reviewer,
                    'subject': tutor.subjects[0] if tutor.subjects else 'Занятие',
                    'start': start,
                    'duration_min': 60,
                    'status': 'completed',
                    'price': tutor.student_price,
                    'tutor_price': tutor.price,
                    'payment': 'paid_out',
                    'paid_out_at': start + 2 * DAY,
                    'meeting_url': '',
                },
            )
            Review.objects.create(
                id=review_pk,
                lesson=lesson,
                tutor=tutor,
                author_name=author_name,
                author_note=author_note,
                rating=rating,
                text=text,
                status='published',
                reply=reply,
            )
            set_time(Review, review_pk, created_at=start + DAY)
        recalc_rating(tutor)
