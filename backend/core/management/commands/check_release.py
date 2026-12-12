"""Read-only release gate; checks configuration without calling external services."""
from io import StringIO

from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError, connection
from django.db.models import Q

from assistant import llm
from learning.models import StudyTopic
from tutors.demo import demo_tutor_ids
from tutors.models import Tutor

PHOTO_LIMITS = (
    'ASSISTANT_PHOTO_MAX_AGE_SECONDS',
    'ASSISTANT_PHOTO_HOURLY_LIMIT',
    'ASSISTANT_PHOTO_DAILY_BUDGET',
    'ASSISTANT_DAILY_PROVIDER_CALLS',
)


class Command(BaseCommand):
    help = 'Проверить настройки и опубликованные данные релиза. Ничего не меняет и не вызывает ИИ.'

    def handle(self, *args, **options):
        problems = []
        if settings.DEBUG:
            problems.append('Отключите DEBUG.')
        if connection.vendor != 'postgresql':
            problems.append('Нужна PostgreSQL.')
        if settings.EMAIL_VERIFICATION_REQUIRED and not settings.EMAIL_CONFIGURED:
            problems.append('Для обязательного подтверждения почты настройте EMAIL_URL.')
        if settings.ASSISTANT_PHOTO_PROVIDER != 'gigachat':
            problems.append('Явно включите ASSISTANT_PHOTO_PROVIDER=gigachat вместо заглушки или выключенного режима.')
        elif not llm.configured() or not settings.GIGACHAT_AUTH_KEY.strip() or not settings.GIGACHAT_VISION_MODEL.strip():
            problems.append('Задайте GIGACHAT_AUTH_KEY и GIGACHAT_VISION_MODEL.')
        for name in PHOTO_LIMITS:
            if getattr(settings, name) <= 0:
                problems.append(f'Задайте положительное значение {name}.')
        if problems:
            raise CommandError('\n'.join(problems))

        try:
            self.check_publication(problems)
        except (DatabaseError, OSError, TypeError, ValueError):
            # Driver errors can contain database/login/host details. Do not copy them to output.
            raise CommandError('Не удалось прочитать PostgreSQL или данные проекта. Проверьте подключение, миграции и комплектность сборки.') from None

        if problems:
            raise CommandError('\n'.join(problems))
        self.stdout.write(self.style.SUCCESS('Настройки и данные прошли проверку; доступ к ИИ и сквозной сценарий не проверены.'))

    @staticmethod
    def check_publication(problems):
        # The ORM checks also verify that PostgreSQL is reachable and the schema is usable.
        demo_ids = demo_tutor_ids()
        # Deliberately inspect raw publication, not the public query that hides these rows.
        published = Tutor.objects.filter(status='published')
        if published.filter(pk__in=demo_ids).exists():
            problems.append('Среди опубликованных есть известные демо-анкеты.')
        if published.exclude(pk__in=demo_ids).exclude(user__is_active=True, user__role='tutor').exists():
            problems.append('Есть опубликованные анкеты без активного аккаунта репетитора.')
        if StudyTopic.objects.filter(published=True).filter(Q(demo=True) | Q(material__tutor_id__in=demo_ids)).exists():
            problems.append('Есть опубликованные темы, отмеченные как демо или связанные с демо-анкетами.')
        try:
            # Reuse the coverage rules but keep author and reviewer names out of the release log.
            call_command('study_matrix', check=True, stdout=StringIO())
        except CommandError:
            problems.append('Не хватает покрытия учебными темами или есть некорректный разбор. Для внутренней проверки используйте study_matrix --check.')
