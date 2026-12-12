import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections, connection

from assistant.photos import cleanup, process_one
from core.operations import pulse


class Command(BaseCommand):
    help = 'Обработчик фото Ai-репета. Один процесс обслуживает один запрос одновременно.'

    def add_arguments(self, parser):
        parser.add_argument('--once', action='store_true', help='Очистить файлы и обработать до одной задачи')
        parser.add_argument('--cleanup-only', action='store_true', help='Очистить файлы и завершиться')

    def handle(self, *args, **options):
        if not settings.DEBUG and connection.vendor != 'postgresql':
            raise CommandError('Для очереди нужна PostgreSQL')
        next_cleanup = next_pulse = 0
        while True:
            close_old_connections()
            if time.monotonic() >= next_cleanup:
                cleanup()
                next_cleanup = time.monotonic() + 60
            if options['cleanup_only']:
                return
            worked = process_one()
            if time.monotonic() >= next_pulse:
                pulse('photo')
                next_pulse = time.monotonic() + 30
            if options['once']:
                return
            if not worked:
                time.sleep(1)
