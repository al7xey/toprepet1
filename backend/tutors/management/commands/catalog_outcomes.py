import json
from django.conf import settings
from django.core.management.base import BaseCommand,CommandError
from django.utils import timezone
from tutors.catalog_outcomes import catalog_report,start_or_reconcile,PERIOD
from tutors.models import CatalogExposure


class Command(BaseCommand):
    help='Локальный отчёт владельца об анкетах, фактически доступных в каталоге за период.'
    def add_arguments(self,parser):
        parser.add_argument('--start-or-reconcile',action='store_true',help='Начать наблюдение с текущего состояния; на следующих запусках отмечает непрослеженные массовые изменения.')
        parser.add_argument('--prune',action='store_true',help='Удалить закрытые интервалы старше 30 дней.')
    def handle(self,*args,**options):
        if not settings.PRO_SANDBOX:raise CommandError('Только локальный стенд')
        now=timezone.now()
        if options['start_or_reconcile']:start_or_reconcile(now)
        if options['prune']:CatalogExposure.objects.filter(closed_at__lt=now-PERIOD).delete()
        return json.dumps(catalog_report(),ensure_ascii=False,indent=2)
