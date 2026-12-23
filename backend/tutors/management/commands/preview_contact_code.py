from uuid import UUID
from django.core.management.base import BaseCommand, CommandError
from tutors.contact_preview import deliver_local_code


class Command(BaseCommand):
    help = 'Получить одноразовый код синтетического контакта на изолированном стенде. Не отправляет сообщений.'

    def add_arguments(self, parser):
        parser.add_argument('challenge')

    def handle(self, *args, **opts):
        try:
            return deliver_local_code(UUID(opts['challenge']))
        except ValueError as error:
            raise CommandError(str(error)) from error
