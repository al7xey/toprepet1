"""Private, opt-in listing funnel. No attribution without observed events."""
from collections import Counter, defaultdict
from collections.abc import Mapping
from datetime import datetime, time, timedelta, timezone as utc_zone

from django.conf import settings
from django.db.models import Q
from django.utils import timezone
from rest_framework.response import Response

from chats.journey import CHANNELS, eligible, nonblocking, RETENTION, WINDOW
from chats.models import ProductContact
from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.views import PublicAPIView, TutorAPIView
from .models import TutorListingVisit
from .placement import readable_tutors, visible_tutors


K = 5
DAYS = 14
KEYS = ('impressions', 'views', 'contacts', 'viewsAfterImpression', 'contactsAfterView', 'impressionToView', 'viewToContact')


@nonblocking
def record_observation(token, event, ids, user):
    now = timezone.now()
    visit = eligible(token, now)
    if not visit:
        return
    if user.is_authenticated and user.active_role != 'student':
        return
    # Public catalog impressions must be visible there. Direct-link profiles
    # can be observed if readable, even when excluded from catalog ranking.
    queryset = visible_tutors() if event == 'impression' else readable_tutors()
    field = 'impression_at' if event == 'impression' else 'profile_at'
    for tutor_id in queryset.filter(pk__in=ids).values_list('pk', flat=True):
        row, _ = TutorListingVisit.objects.get_or_create(tutor_id=tutor_id, visit=visit)
        TutorListingVisit.objects.filter(pk=row.pk).filter(
            Q(**{field+'__isnull': True}) | Q(**{field+'__gt': now})
        ).update(**{field: now})


class ObserveTutorStatsView(PublicAPIView):
    def post(self, request):
        if not settings.PRO_SANDBOX:
            raise not_found('Локальная аналитика выключена')
        data = request.data
        if not isinstance(data, Mapping):
            raise ApiError('Некорректное наблюдение анкеты')
        event = data.get('event')
        ids = data.get('tutorIds')
        if (set(data) != {'event', 'token', 'tutorIds'} or event not in ('profile', 'impression')
                or not isinstance(ids, list) or not 1 <= len(ids) <= 50
                or (event == 'profile' and len(ids) != 1)
                or any(not isinstance(i, str) or not 1 <= len(i) <= 64 for i in ids)):
            raise ApiError('Некорректное наблюдение анкеты')
        if not isinstance(data['token'], str):
            raise ApiError('Некорректное наблюдение анкеты')
        record_observation(data['token'], event, set(ids), request.user)
        return Response(status=204)


def stats(tutor, now):
    # UTC, last 28 complete UTC days; all their visits have finished the
    # 30-minute observation window. No rolling current-day extrapolation.
    end = datetime.combine((now - WINDOW).date(), time.min, tzinfo=utc_zone.utc)
    middle = end - timedelta(days=DAYS)
    start = middle - timedelta(days=DAYS)
    rows = TutorListingVisit.objects.filter(
        tutor=tutor, visit__started_at__gte=now-RETENTION,
        visit__started_at__lte=now-WINDOW,
    )
    first = rows.order_by('visit__started_at').values_list('visit__started_at', flat=True).first()
    records = list(rows.filter(visit__started_at__gte=start, visit__started_at__lt=end)
                   .values('visit_id', 'visit__started_at', 'visit__traffic', 'impression_at', 'profile_at'))
    contacts_by_visit = defaultdict(list)
    for visit_id, sent in ProductContact.objects.filter(
        visit_id__in=rows.filter(visit__started_at__gte=start, visit__started_at__lt=end).values('visit_id'),
        conversation__tutor=tutor, contact_method='profile',
        conversation__first_sent_at__isnull=False,
    ).values_list('visit_id', 'conversation__first_sent_at'):
        contacts_by_visit[visit_id].append(sent)

    def has_contact(row):
        view = row['profile_at']
        return bool(view and any(
            view <= at <= row['visit__started_at']+WINDOW
            for at in contacts_by_visit[row['visit_id']]
        ))

    def summarize(group, left, right):
        coverage = 'none' if first is None or first >= right else 'partial' if first > left else 'observed'
        data = {'from': left.isoformat(), 'to': right.isoformat(), 'coverage': coverage}
        if coverage == 'none':
            return {**data, **dict.fromkeys(KEYS)}
        impressions = sum(r['impression_at'] is not None for r in group)
        views = sum(r['profile_at'] is not None for r in group)
        contacts = sum(has_contact(r) for r in group)
        followed = sum(r['impression_at'] is not None and r['profile_at'] is not None
                       and r['impression_at'] <= r['profile_at'] for r in group)
        return {**data, 'impressions': impressions, 'views': views, 'contacts': contacts,
                'viewsAfterImpression': followed, 'contactsAfterView': contacts,
                'impressionToView': followed/impressions if impressions else None,
                'viewToContact': contacts/views if views else None}

    days = defaultdict(list)
    for row in records:
        days[row['visit__started_at'].date()].append(row)
    daily = []
    for offset in range(2*DAYS):
        day = start + timedelta(days=offset)
        daily.append({'date': day.date().isoformat(),
                      **summarize(days[day.date()], day, day+timedelta(days=1))})

    current = [r for r in records if r['visit__started_at'] >= middle]
    previous = [r for r in records if r['visit__started_at'] < middle]
    def channel(row):
        value = row['visit__traffic']
        return value if value in CHANNELS else 'unknown'

    counts = Counter(channel(r) for r in current)
    contacted = Counter(channel(r) for r in current if has_contact(r))
    # Do not publish small sources or small source-contact counts. Suppress
    # all per-source contact counts if subtraction from a total could unmask
    # a small group. No per-day source grouping and no identifiers returned.
    suppress_contacts = any(0 < n < K for n in contacted.values())
    sources = [
        {'source': source, 'visits': count,
         'contacts': None if suppress_contacts else contacted[source]}
        for source, count in sorted(counts.items()) if count >= K
    ]
    return {'unit': 'consented_visit_30m', 'observedFrom': datetime.combine(first.date(), time.min, tzinfo=utc_zone.utc).isoformat() if first else None,
            'observedUntil': end.isoformat(), 'current': summarize(current, middle, end),
            'previous': summarize(previous, start, middle), 'daily': daily, 'sources': sources}


class ProProfileStatsView(TutorAPIView):
    def get(self, request):
        if not settings.PRO_SANDBOX:
            raise not_found('Локальная аналитика выключена')
        from payments.models import ProAccess
        from payments.pro import tier
        tutor = my_tutor(request)
        now = timezone.now()
        if tier(ProAccess.objects.filter(tutor=tutor).first(), now) == 'free':
            raise ApiError('Подробная статистика доступна с Pro', 403, 'pro_required')
        return Response(stats(tutor, now))
