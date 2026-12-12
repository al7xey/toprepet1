from datetime import timedelta
from uuid import UUID

from django.db.models import Count, Q
from django.utils import timezone
from django.utils.crypto import salted_hmac
from rest_framework.response import Response

from core.errors import ApiError
from core.views import PublicAPIView

from .models import ContactEntryVisit

WINDOW = timedelta(minutes=30)
RETENTION = timedelta(days=30)
SOURCES = ('learn', 'search')


def digest(value):
    if not isinstance(value, str) or len(value) != 36:
        return None
    try:
        token = UUID(value)
    except ValueError:
        return None
    if token.version != 4 or str(token) != value:
        return None
    return salted_hmac('toprepet.entry-visit', value, algorithm='sha256').hexdigest()


class RecordEntryVisit(PublicAPIView):
    def post(self, request):
        source = request.data.get('source')
        token = digest(request.data.get('visitToken'))
        if source not in SOURCES or not token:
            raise ApiError('Неверные данные входа')
        ContactEntryVisit.objects.get_or_create(token_digest=token, defaults={'source': source})
        return Response(status=204)


def record_conversion(value, source, sent_at):
    token = digest(value) if source in SOURCES else None
    if token:
        ContactEntryVisit.objects.filter(
            token_digest=token, source=source, converted_at__isnull=True,
            started_at__gte=sent_at - WINDOW, started_at__lte=sent_at,
        ).update(converted_at=sent_at)


def entry_report(start, end, *, as_of):
    """Consented tab/source starts, never unique pupils or unqualified clicks."""
    mature = as_of - WINDOW
    rows = (ContactEntryVisit.objects.filter(started_at__gte=max(start, as_of - RETENTION), started_at__lt=end, source__in=SOURCES)
            .values('source').annotate(starts=Count('pk'), eligible=Count('pk', filter=Q(started_at__lte=mature)),
                                       converted=Count('converted_at', filter=Q(started_at__lte=mature))))
    report = {
        source: {'starts': 0, 'eligible_starts': 0, 'converted_starts': 0, 'conversion_rate': None} for source in SOURCES
    }
    for row in rows:
        eligible = row['eligible']
        report[row['source']] = {
            'starts': row['starts'], 'eligible_starts': eligible, 'converted_starts': row['converted'],
            'conversion_rate': round(row['converted'] / eligible, 4) if eligible else None,
        }
    return {'unit': 'consented_tab_source_30min', 'retention_days': RETENTION.days, 'entries': report}


def delete_expired_entry_visits(*, now=None):
    removed, _ = ContactEntryVisit.objects.filter(started_at__lt=(now or timezone.now()) - RETENTION).delete()
    return removed
