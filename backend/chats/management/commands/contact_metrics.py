"""Private, read-only counts. Do not export chat content or identifiers."""
import json
from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db.models import Count, F, Q
from django.utils import timezone
from core.utils import iso, parse_iso

from chats.entry import entry_report
from chats.models import Conversation
from payments.models import PlacementOrder


def totals():
    entries = {
        source: {'first_messages': 0, 'first_replies': 0, 'students': 0, 'students_replied_to': 0}
        for source in ('learn', 'search', 'unknown')
    }
    contacts = Conversation.objects.filter(first_sent_at__isnull=False).order_by().values('entry_source').annotate(
        first_messages=Count('pk'),
        first_replies=Count('first_reply_at'),
        students=Count('student_id', distinct=True),
        students_replied_to=Count('student_id', distinct=True, filter=Q(first_reply_at__isnull=False)),
    )
    for row in contacts:
        entries[row.pop('entry_source')] = row
    renewals = PlacementOrder.objects.filter(status='confirmed', resolved_at__isnull=False).aggregate(
        orders=Count('pk'), tutors=Count('placement__tutor_id', distinct=True),
    )
    return {'contacts': entries, 'mock_renewals': renewals}


def period_contacts(start, end, *, as_of):
    """Cohort by first send, with an equal 24h observation window."""
    entries = {
        source: {'first_messages': 0, 'eligible_for_24h': 0, 'replied_within_24h': 0, 'reply_rate_24h': None}
        for source in ('learn', 'search', 'unknown')
    }
    age = timedelta(hours=24)
    eligible = Q(first_sent_at__lte=as_of - age)
    rows = (Conversation.objects
            .filter(first_sent_at__gte=start, first_sent_at__lt=end)
            .order_by().values('entry_source').annotate(
                first_messages=Count('pk'),
                eligible_for_24h=Count('pk', filter=eligible),
                replied_within_24h=Count('pk', filter=eligible & Q(first_reply_at__gte=F('first_sent_at'), first_reply_at__lte=F('first_sent_at') + age)),
            ))
    for row in rows:
        source = row.pop('entry_source')
        denominator = row['eligible_for_24h']
        row['reply_rate_24h'] = round(row['replied_within_24h'] / denominator, 4) if denominator else None
        entries[source if source in entries else 'unknown'] = row
    return {'from': iso(start), 'to_exclusive': iso(end), 'as_of': iso(as_of), 'contacts': entries}


class Command(BaseCommand):
    help = 'Первые сообщения и ответы по входу с главной, подтверждённые тестовые продления.'

    def add_arguments(self, parser):
        parser.add_argument('--from', dest='period_start', metavar='ISO')
        parser.add_argument('--to', dest='period_end', metavar='ISO')
        parser.add_argument('--entries', action='store_true', help='Добавить 30-дневные данные входов с согласием на аналитику.')

    def handle(self, *args, period_start=None, period_end=None, entries=False, **options):
        now = timezone.now()
        report = totals()
        start, end = now - timedelta(days=30), now
        if period_start or period_end:
            if not period_start or not period_end:
                raise CommandError('Для отчёта по периоду укажите --from и --to в ISO 8601 с часовым поясом.')
            try:
                start, end = parse_iso(period_start), parse_iso(period_end)
            except ValueError:
                raise CommandError('Неверные даты или часовой пояс. Пример: 2026-01-01T00:00:00Z.') from None
            if not start < end <= now:
                raise CommandError('Начало должно предшествовать концу, а конец не может быть в будущем.')
            report['period'] = period_contacts(start, end, as_of=now)
        if entries:
            report['acquisition'] = entry_report(start, end, as_of=now)
        return json.dumps(report, indent=2)
