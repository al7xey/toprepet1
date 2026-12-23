"""Run in-app reminders on the explicitly enabled, disposable local preview only."""
import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import close_old_connections
from django.utils import timezone

from chats.reminders import remind_unanswered
from tutors.return_reminders import process_return_reminders
from requests_board.saved_search import process_digests
from payments.period_notices import process_period_notices


class Command(BaseCommand):
    help = 'Личные уведомления локального стенда. Не отправляет письма или SMS и не обрабатывает платежи.'

    def add_arguments(self, parser):
        parser.add_argument('--watch', action='store_true', help='Проверять раз в минуту до остановки процесса.')

    def handle(self, *args, watch=False, **options):
        if not settings.DEBUG or not (settings.PRO_SANDBOX or settings.PLUS_PREVIEW):
            raise CommandError('Требуется отдельный локальный стенд; рабочий сервис не поддерживается.')
        while True:
            # A one-shot call can run inside a caller-owned transaction. Only the
            # long-lived worker owns its connection lifecycle between polling cycles.
            if watch:
                close_old_connections()
            now = timezone.now()
            count = remind_unanswered(now)
            returns = process_return_reminders(now)
            periods = process_period_notices(now)
            digests = process_digests(now)
            self.stdout.write(f'Внутренних напоминаний об ответе: {count}; о наборе: {returns}; сводок: {digests}; напоминаний о сроках и локальных копий писем: {periods}')
            if not watch:
                return
            time.sleep(60)
