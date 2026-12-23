"""Local pilot: measure when a listing was available, not how many are visible today."""
from collections import defaultdict
from datetime import timedelta
from django.conf import settings
from django.db import transaction
from django.db.models import Count,F,Q
from django.utils import timezone
from django.utils.crypto import salted_hmac
from chats.models import Conversation
from .models import CatalogObservation,CatalogExposure
from .placement import visible_tutors

PERIOD=timedelta(days=30)
DAY=timedelta(days=1)


def key(tutor_id):
    return salted_hmac('toprepet.local-catalog-exposure',str(tutor_id),algorithm='sha256').hexdigest()


def apply(tutor_key,is_visible,now):
    open_interval=CatalogExposure.objects.filter(tutor_key=tutor_key,closed_at__isnull=True)
    if is_visible:
        if not open_interval.exists():
            CatalogExposure.objects.create(tutor_key=tutor_key,opened_at=now)
            return True
    elif open_interval.update(closed_at=now):
        return True
    return False


@transaction.atomic
def start_or_reconcile(now=None):
    now=now or timezone.now()
    row,created=CatalogObservation.objects.select_for_update().get_or_create(pk=1,defaults={'started_at':now})
    visible={key(p) for p in visible_tutors().values_list('pk',flat=True)}
    active=set(CatalogExposure.objects.filter(closed_at__isnull=True).values_list('tutor_key',flat=True))
    for k in active-visible: apply(k,False,now)
    for k in visible-active: apply(k,True,now)
    if not created and visible!=active:
        # A bulk import or missed change cannot be dated; don't silently call this interval complete.
        row.uncertain_at=now;row.save(update_fields=['uncertain_at'])
    return len(visible)


def schedule_sync(tutor_id):
    if not settings.PRO_SANDBOX or not tutor_id:return
    def committed():
        with transaction.atomic():
            if CatalogObservation.objects.select_for_update().filter(pk=1).first() is None:return
            apply(key(tutor_id),visible_tutors().filter(pk=tutor_id).exists(),timezone.now())
    transaction.on_commit(committed,robust=True)


def on_tutor(sender,instance,raw=False,update_fields=None,**_):
    if not raw and (update_fields is None or {'status','owner_paused','user','user_id'} & set(update_fields)):
        schedule_sync(instance.pk)


def on_access(sender,instance,raw=False,update_fields=None,**_):
    if not raw and (update_fields is None or 'link_only' in update_fields):
        schedule_sync(instance.tutor_id)


def on_user(sender,instance,raw=False,update_fields=None,**_):
    if not settings.PRO_SANDBOX or raw or (update_fields is not None and not {'is_active','role'} & set(update_fields)):return
    from .models import Tutor
    profile=Tutor.objects.filter(user_id=instance.pk).values_list('pk',flat=True).first()
    if profile:schedule_sync(profile)


def tutor_counts(tutor,now):
    # All genuine first messages, even without optional acquisition analytics. No source labels for the tutor.
    group=Conversation.objects.filter(tutor=tutor,first_sent_at__range=(now-PERIOD,now))
    mature=Q(first_sent_at__lte=now-DAY)
    return group.aggregate(newDialogs=Count('pk'),observedForDay=Count('pk',filter=mature),
        answeredInDay=Count('pk',filter=mature&Q(first_reply_at__gte=F('first_sent_at'),first_reply_at__lte=F('first_sent_at')+DAY)))


def catalog_report(now=None):
    now=now or timezone.now()
    coverage=CatalogObservation.objects.filter(pk=1).first()
    if not coverage:return {'status':'not_started','window_days':30,'any_time':None,'all_30_days':None}
    nominal=now-PERIOD
    start=max(nominal,coverage.started_at,coverage.uncertain_at or coverage.started_at)
    full=start<=nominal
    intervals=defaultdict(list)
    for k,a,b in CatalogExposure.objects.filter(opened_at__lt=now).filter(Q(closed_at__isnull=True)|Q(closed_at__gt=start)).values_list('tutor_key','opened_at','closed_at'):
        end=min(b or now,now)
        if end>max(start,a):intervals[k].append((max(start,a),end))
    confirmed=set();unknown=set()
    for tutor,at,method in Conversation.objects.filter(first_sent_at__gte=start,first_sent_at__lt=now).values_list('tutor_id','first_sent_at','productcontact__contact_method').iterator():
        k=key(tutor)
        if k in intervals and any(a<=at<b for a,b in intervals[k]):
            if method=='profile':confirmed.add(k)
            elif method!='reply':unknown.add(k)
    def summarize(keys):
        count=len(keys);yes=len(keys&confirmed);maybe=len((keys&unknown)-confirmed)
        return {'available_tutors':count,'confirmed_profile_contact':yes,'unresolved_source_tutors':maybe,
                'minimum_share':yes/count if count else None,'maximum_share':(yes+maybe)/count if count else None}
    def continuous(segments):
        until=start
        for a,b in sorted(segments):
            if a>until:return False
            until=max(until,b)
        return until>=now
    return {'status':'complete_window' if full else 'partial_window','window_days':30,'observed_from':start.isoformat(),
            'observed_until':now.isoformat(),'any_time':summarize(set(intervals)),
            'all_30_days':summarize({k for k,spans in intervals.items() if continuous(spans)}) if full else None}
