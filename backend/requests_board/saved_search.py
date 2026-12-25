"""Owner-only free searches and independently opted-in local inbox digests."""
from datetime import timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from .access import available_ids
from .privacy import preview_text
from core.errors import ApiError, not_found
from core.perm import require_role
from core.utils import iso
from core.views import TutorAPIView
from notifications.service import notify
from tutors.models import Tutor
from .models import DigestMatch, SavedSearchPreferences, StudyRequest
from .views import request_subjects, visible_to_tutor

MOSCOW = ZoneInfo('Europe/Moscow')


def for_owner(tutor, filters, now, *, since=None):
    """Only open matching requests the teacher may see; each request appears once."""
    if not filters:
        return []
    rows = (StudyRequest.objects.filter(status='open', expires_at__gt=now)
            .exclude(student_id=tutor.user_id).exclude(responses__tutor=tutor)
            .only('pk','student_id','subject','subjects','custom_subject','budget_min','budget_max','budget_duration_min','strict_budget','created_at','expires_at')
            .order_by('-created_at','pk'))
    if since:
        rows = rows.filter(created_at__gte=since)
    items = []
    active_by_student = {}
    for row in rows.iterator(chunk_size=500):
        if not visible_to_tutor(row, tutor.subjects):
            continue
        for f in filters:
            if f.subject and not any(s == f.subject for s in request_subjects(row)):
                continue
            if f.duration and row.budget_duration_min != f.duration:
                continue
            if f.min_budget is not None and (row.budget_max is None or row.budget_max < f.min_budget):
                continue
            # Match the public request feed's effective Plus cutoff. A paused
            # request must not be listed or become a daily digest match.
            if settings.PLUS_PREVIEW:
                if row.student_id not in active_by_student:
                    active_by_student[row.student_id] = available_ids(row.student_id, now)
                active = active_by_student[row.student_id]
                if active is not None and row.pk not in active:
                    break
            # Minimal comparison fields already visible in an eligible public
            # preview; never include name, contact, description or student ID.
            items.append({'id':row.pk, 'subject':preview_text(row.subject),
                          'budgetMin':row.budget_min, 'budgetMax':row.budget_max,
                          'budgetDurationMin':row.budget_duration_min, 'strictBudget':row.strict_budget,
                          'expiresAt':iso(row.expires_at)})
            break
    return items


def snapshot(tutor, pref, page=1):
    filters = list(pref.searches.order_by('pk')) if pref else []
    hits = for_owner(tutor, filters, timezone.now())
    recent = set(pref.delivered.filter(delivered_on=pref.last_digest_on).values_list('request_id',flat=True)) if pref and pref.last_digest_on else set()
    last=[i for i in hits if i['id'] in recent]
    offset=(page-1)*25
    return {'page':page,'lastDigestCount':len(last),'revision':pref.revision if pref else 0,'digestEnabled':bool(pref and pref.digest_enabled_at),
            'paused':tutor.owner_paused,'subjects':tutor.subjects,
            'searches':[{'id':f.pk,'subject':f.subject,'minBudget':f.min_budget,'duration':f.duration} for f in filters],
            'count':len(hits),'matches':hits[offset:offset+25],
            'lastDigest':last[offset:offset+25]}


class SavedSearchView(TutorAPIView):
    def owner(self, request):
        if not settings.PRO_SANDBOX:
            raise not_found('Локальный стенд отключён')
        user=require_role(request,'tutor')
        tutor=Tutor.objects.filter(user=user).first()
        if not tutor:
            raise not_found('Анкета не найдена')
        return tutor

    def get(self,request):
        tutor=self.owner(request)
        try:
            page=int(request.query_params.get('page','1'))
            if page<1: raise ValueError
        except ValueError:
            raise ApiError('Некорректный номер страницы') from None
        return Response(snapshot(tutor, SavedSearchPreferences.objects.filter(tutor=tutor).first(),page))

    @transaction.atomic
    def post(self,request):
        tutor=Tutor.objects.select_for_update().get(pk=self.owner(request).pk)
        pref,_=SavedSearchPreferences.objects.select_for_update().get_or_create(tutor=tutor)
        data=request.data
        if type(data.get('revision')) is not int or data['revision']!=pref.revision:
            raise ApiError('Настройки изменились. Обновите список.',409)
        action=data.get('action')
        if action=='add':
            subject=data.get('subject','')
            duration=data.get('duration')
            amount=data.get('minBudget')
            if not isinstance(subject,str) or (subject and subject not in tutor.subjects):
                raise ApiError('Выберите предмет вашей анкеты или все предметы')
            if duration is not None and (type(duration) is not int or duration not in (30,45,60,90,120)):
                raise ApiError('Выберите длительность')
            if amount is not None and (type(amount) is not int or not 1<=amount<=1000000 or duration is None):
                raise ApiError('Укажите бюджет и длительность одного занятия')
            values={'subject':subject,'duration':duration,'min_budget':amount}
            if not pref.searches.filter(**values).exists():
                if pref.searches.count() >= 12:
                    raise ApiError('Можно сохранить до 12 поисков')
                pref.searches.create(**values)
        elif action=='remove' and type(data.get('id')) is int:
            if not pref.searches.filter(pk=data['id']).delete()[0]:
                raise not_found('Поиск не найден')
        elif action=='digest' and type(data.get('enabled')) is bool:
            pref.digest_enabled_at=(pref.digest_enabled_at or timezone.now()) if data['enabled'] else None
        else:
            raise ApiError('Неверное действие')
        pref.revision+=1
        pref.save()
        return Response(snapshot(tutor,pref))


def process_digests(now):
    if not settings.PRO_SANDBOX:
        return 0
    local=now.astimezone(MOSCOW)
    if local.hour<10:
        return 0
    today=local.date()
    ready=SavedSearchPreferences.objects.filter(digest_enabled_at__isnull=False,tutor__owner_paused=False,
            tutor__user__is_active=True, searches__isnull=False).exclude(last_digest_on=today).values_list('tutor_id',flat=True).distinct()
    delivered=0
    for tutor_id in ready.iterator(chunk_size=100):
        with transaction.atomic():
            # Match order of the user's changes: tutor then preferences.
            tutor=Tutor.objects.select_for_update(of=('self',)).select_related('user').filter(pk=tutor_id,owner_paused=False,user__is_active=True).first()
            if not tutor:
                continue
            pref=SavedSearchPreferences.objects.select_for_update().filter(tutor=tutor,digest_enabled_at__isnull=False).first()
            if not pref or pref.last_digest_on==today:
                continue
            matches=for_owner(tutor,list(pref.searches.all()),now,since=max(pref.digest_enabled_at,now-timedelta(days=1)))
            ids=[row['id'] for row in matches]
            known=set(pref.delivered.filter(request_id__in=ids).values_list('request_id',flat=True))
            fresh=[pk for pk in ids if pk not in known]
            if not fresh:
                continue
            DigestMatch.objects.bulk_create([DigestMatch(settings=pref,request_id=pk,delivered_on=today) for pk in fresh])
            notify(tutor.user,'request','Новые заявки по вашим поискам',f'Подходящих заявок: {len(fresh)}.','/tutor/requests?view=saved&digest=latest')
            pref.last_digest_on=today
            pref.save(update_fields=['last_digest_on'])
            delivered+=1
    return delivered
