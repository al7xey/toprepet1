import json

from django.core.management.base import BaseCommand

from assistant.photos import provider_status


class Command(BaseCommand):
    help = 'Обезличенные счётчики очистки внешнего ИИ. Читает БД, не обращается в API.'

    def handle(self, *args, **options):
        self.stdout.write(json.dumps(provider_status(), sort_keys=True))
