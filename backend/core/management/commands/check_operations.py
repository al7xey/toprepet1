"""A separate scheduler runs this command every minute; JSON events feed the operator."""
import json
import shutil
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError
from django.utils import timezone

from core.operations import access_metrics, probe, sample, transitions


class Command(BaseCommand):
    help = 'Приватная проверка API, процессов и очереди. Без данных пользователей и внешней рассылки.'
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument('--state', type=Path, required=True, help='Отдельный файл состояния в закрытом каталоге')
        parser.add_argument('--frontend', help='HTTPS origin сайта')
        parser.add_argument('--api', help='HTTPS origin API')
        parser.add_argument('--access-window', type=Path, help='Последняя минута журнала TR_ACCESS')

    def handle(self, state, frontend, api, access_window, **options):
        if bool(frontend) != bool(api):
            raise CommandError('Укажите оба HTTPS-адреса либо ни одного.')
        now = timezone.now()
        metrics = {}
        if frontend:
            try:
                metrics.update(homepage=probe(frontend, '/'), health=probe(api, '/health'), ready=probe(api, '/ready'))
            except ValueError:
                raise CommandError('Нужны HTTPS-адреса без пути, токенов или реквизитов.') from None
        try:
            metrics.update(sample(now), database=True)
        except DatabaseError:
            metrics['database'] = False
        if access_window:
            try:
                with access_window.open(encoding='utf-8', errors='replace') as lines:
                    metrics.update(access_metrics(lines), access_window=True)
            except OSError:
                # A rotated or inaccessible file must not interrupt the other probes or leak its path.
                metrics['access_window'] = False
        try:
            disk = shutil.disk_usage(settings.PRIVATE_MEDIA_ROOT)
            metrics['free_percent'] = round(100 * disk.free / disk.total, 2)
        except OSError:
            metrics['volume'] = False
        previous = set(json.loads(state.read_text())) if state.exists() else set()
        events = transitions(metrics, previous)
        tmp = state.with_suffix(state.suffix + '.new')
        tmp.write_text(json.dumps(events['active']))
        tmp.replace(state)
        return json.dumps({'at': now.isoformat(), 'metrics': metrics, **events})
