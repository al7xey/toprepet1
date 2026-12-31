"""Read-only release gate; checks configuration without calling external services."""
from io import StringIO
from ipaddress import ip_address
from urllib.parse import urlsplit

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.management import call_command
from django.core.management.base import BaseCommand, CommandError
from django.core.validators import URLValidator
from django.db import DatabaseError, connection
from django.db.migrations.exceptions import InconsistentMigrationHistory
from django.db.migrations.executor import MigrationExecutor
from django.db.models import Q

from assistant import llm, photos
from learning.models import StudyTopic
from tutors.demo import demo_tutor_ids
from tutors.models import Tutor

ASSISTANT_LIMITS = (
    'ASSISTANT_ACCOUNT_HOURLY_LIMIT',
    'ASSISTANT_PHOTO_MAX_AGE_SECONDS',
    'ASSISTANT_PHOTO_HOURLY_LIMIT',
    'ASSISTANT_PHOTO_DAILY_BUDGET',
)


def _email_site_origin(value: str) -> str | None:
    # Normalize as the browser does before checking exact frontend origin equality.
    if not isinstance(value, str) or not value.isascii() or any(ord(char) <= 32 or ord(char) == 127 for char in value):
        return None
    if any(char in value for char in ('?', '#', '\\', '%')):
        return None
    try:
        URLValidator(schemes=['https'])(value)
        parts = urlsplit(value)
        port = parts.port
    except (ValidationError, ValueError):
        return None
    if parts.username is not None or parts.path not in ('', '/') or port == 0:
        return None
    host = parts.hostname
    if not host or host.endswith('.') or host == 'localhost' or host.endswith(('.localhost', '.local')):
        return None
    try:
        address = ip_address(host)
    except ValueError:
        # A browser may interpret an alternate numeric hostname as IPv4. Accept only DNS names here.
        if '.' not in host or not host.rsplit('.', 1)[-1][0].isalpha():
            return None
    else:
        if not address.is_global or address.is_multicast or address.is_reserved:
            return None
        host = f'[{address.compressed}]' if address.version == 6 else str(address)
    return f'https://{host}' + (f':{port}' if port is not None and port != 443 else '')


def _check_booking_schema(problems):
    # After an incomplete restore, django_migrations may still say lessons.0003 ran.
    # Inspect the relation Django actually resolves, not a namesake in another schema.
    with connection.cursor() as cursor:
        cursor.execute("""
            SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_extension WHERE extname = 'btree_gist'),
                   EXISTS (
                       SELECT 1
                       FROM pg_catalog.pg_constraint c
                       JOIN pg_catalog.pg_index i ON i.indexrelid = c.conindid
                       WHERE c.conrelid = pg_catalog.to_regclass('lessons_lesson')
                         AND c.conname = 'lesson_active_tutor_no_overlap'
                         AND c.contype = 'x' AND c.convalidated
                         AND c.condeferrable AND c.condeferred
                         AND i.indisexclusion AND i.indisvalid AND i.indisready AND i.indislive
                   )
        """)
        has_extension, has_constraint = cursor.fetchone()
    if not has_extension:
        problems.append('В PostgreSQL нет расширения btree_gist.')
    if not has_constraint:
        problems.append('Проверьте защиту от пересечения занятий: lesson_active_tutor_no_overlap.')


class Command(BaseCommand):
    help = 'Проверить настройки и опубликованные данные релиза. Ничего не меняет и не вызывает ИИ.'

    def execute(self, *args, **options):
        # Validate before Django's built-in checks, which may quote an invalid ALLOWED_ORIGINS
        # entry if the same malformed SITE_URL was pasted into both settings.
        # Outside the dev/test mail fallbacks, EMAIL_CONFIGURED means EMAIL_URL configured SMTP.
        if not settings.DEBUG and not settings.TESTING and settings.EMAIL_CONFIGURED:
            origin = _email_site_origin(settings.SITE_URL)
            if not origin:
                raise CommandError('Для SMTP задайте SITE_URL как внешний HTTPS-адрес сайта без пути, параметров и учётных данных.')
            if origin not in settings.FRONTEND_ORIGINS:
                raise CommandError('Добавьте точный HTTPS origin сайта из SITE_URL в ALLOWED_ORIGINS для подтверждения сброса пароля.')
        return super().execute(*args, **options)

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
        for name in ASSISTANT_LIMITS:
            if getattr(settings, name) <= 0:
                problems.append(f'Задайте положительное значение {name}.')
        if settings.ASSISTANT_DAILY_PROVIDER_CALLS < photos.MIN_PROVIDER_CALLS_PER_PHOTO:
            problems.append(
                f'Задайте ASSISTANT_DAILY_PROVIDER_CALLS не менее {photos.MIN_PROVIDER_CALLS_PER_PHOTO}: '
                'даже без повторов одному фото нужны загрузка и запрос решения.'
            )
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
        # A partial restore may satisfy all publication queries while missing a future
        # operation's table. Treat incomplete or inconsistent history as a release error,
        # without applying any migration or exposing schema/connection details.
        executor = MigrationExecutor(connection)
        try:
            executor.loader.check_consistent_history(connection)
        except InconsistentMigrationHistory:
            problems.append('Нарушена история миграций Django. Сверьте восстановленную схему и историю миграций.')
            return
        if executor.migration_plan(executor.loader.graph.leaf_nodes()):
            problems.append('Есть неприменённые миграции Django. Проверьте план миграций целевой сборки.')
            return
        _check_booking_schema(problems)
        if photos.has_cleanup_hold():
            problems.append(
                'Очистка файлов у ИИ-провайдера требует проверки: загрузка новых фото приостановлена. '
                'Проверьте сводку assistant_provider_status.'
            )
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
