from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from assistant import llm


class Command(BaseCommand):
    help = 'Проверяет настройки GigaChat. С --live проверяет OAuth и список моделей без генерации текста.'

    def add_arguments(self, parser):
        parser.add_argument('--live', action='store_true', help='Обратиться к официальному API GigaChat.')

    def handle(self, *args, **options):
        if not llm.configured():
            raise CommandError('Серверу не задан GIGACHAT_AUTH_KEY.')
        if not options['live']:
            self.stdout.write('Ключ задан. Для проверки доступа к GigaChat запустите с --live.')
            if not llm.enabled():
                self.stdout.write('Для чата задайте положительный ASSISTANT_DAILY_PROVIDER_CALLS.')
            return

        try:
            available = llm.check_model_access()
        except llm.LlmUnavailable as error:
            status = f'HTTP {error.status}' if error.status is not None else 'нет корректного ответа'
            hint = (
                'Проверьте ключ и тип доступа GIGACHAT_SCOPE.'
                if error.status in (400, 401, 403)
                else 'Проверьте сеть и доверенные сертификаты сервера.'
            )
            raise CommandError(f'{error}: {status}. {hint}') from None

        if not available:
            raise CommandError('OAuth работает, но настроенная GIGACHAT_MODEL не найдена в списке моделей проекта.')
        self.stdout.write('OAuth и доступность настроенной модели подтверждены. Генерация не запускалась.')
        if settings.ASSISTANT_DAILY_PROVIDER_CALLS <= 0:
            self.stdout.write('Для чата задайте положительный ASSISTANT_DAILY_PROVIDER_CALLS.')
