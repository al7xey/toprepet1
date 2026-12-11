"""Private, read-only counts. Do not export chat content or identifiers."""
import json

from django.core.management.base import BaseCommand
from django.db.models import Count, Q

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


class Command(BaseCommand):
    help = 'Первые сообщения и ответы по входу с главной, подтверждённые тестовые продления.'

    def handle(self, *args, **options):
        return json.dumps(totals(), indent=2)
