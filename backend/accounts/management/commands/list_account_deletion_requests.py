from django.core.management.base import BaseCommand

from core.models import SecurityEvent


class Command(BaseCommand):
    help = 'List pending account deletion request references without names or email addresses.'

    def handle(self, *args, **options):
        rows = SecurityEvent.objects.filter(action='account.delete_request', outcome='pending').order_by('at', 'pk')
        for pk, at in rows.values_list('pk', 'at').iterator():
            self.stdout.write(f'D-{pk}\t{at.isoformat()}\tpending')
