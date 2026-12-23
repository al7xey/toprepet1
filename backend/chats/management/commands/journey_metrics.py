import json
from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone
from chats.journey import RETENTION,report
from chats.models import ProductVisit,FirstStudentProduct


class Command(BaseCommand):
    help='Четыре добровольные продуктовые когорты локального стенда, без личных данных или коммерческих вызовов.'

    def add_arguments(self,parser):
        parser.add_argument('--prune',action='store_true',help='Удалить только записи измерений старше 30 суток.')

    def handle(self,*args,**options):
        if not settings.PRO_SANDBOX:
            raise CommandError('Требуется локальный стенд')
        now=timezone.now()
        if options['prune']:
            ProductVisit.objects.filter(started_at__lt=now-RETENTION).delete()
            FirstStudentProduct.objects.filter(first_seen__lt=now-RETENTION).delete()
        return json.dumps(report(now),ensure_ascii=False,indent=2)
