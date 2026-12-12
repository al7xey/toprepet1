from django.core.management.base import BaseCommand

from core.operations import pulse
from lessons.jobs import run_all


class Command(BaseCommand):
    help = 'Фоновые задания: истёкшие записи, автозавершение уроков, выплаты, истёкшие заявки. Запускать раз в минуту (cron).'

    def handle(self, *args, **options):
        result = run_all()
        pulse('jobs')
        self.stdout.write(str(result))
