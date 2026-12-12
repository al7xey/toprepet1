"""Read-only rehearsal for a future editorial mailbox requirement."""
import json

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError

from accounts.models import User


class Command(BaseCommand):
    help = 'Сверить фактическое подтверждение почты активных редакторов без имён и адресов.'

    def add_arguments(self, parser):
        parser.add_argument('--check', action='store_true',
                            help='Вернуть ошибку, если нет редакторов или чьё-то подтверждение отсутствует.')

    def handle(self, *args, **options):
        total, proved = 0, 0
        try:
            editors = User.objects.filter(role='admin', is_active=True).only(
                'id', 'email', 'mailbox_verified_at', 'mailbox_proof_digest',
            )
            for editor in editors.iterator(chunk_size=500):
                total += 1
                proved += int(editor.has_mailbox_proof())
        except DatabaseError:
            raise CommandError('Не удалось сверить подтверждение почты. Проверьте подключение и миграции.') from None
        self.stdout.write(json.dumps({'activeEditors': total, 'mailboxProved': proved, 'pendingProof': total - proved}))
        if options['check'] and (not total or proved != total):
            raise CommandError('Не у всех редакторов есть фактическое подтверждение почты, либо редакторов нет.')
