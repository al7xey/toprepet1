"""Private local measurement. An entrance, a useful result and a real contact are distinct."""
from datetime import timedelta
from functools import wraps
import logging

from django.conf import settings
from django.db import DatabaseError,transaction
from django.db.models import Count,F
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError,not_found
from core.views import PublicAPIView
from .entry import digest
from .models import Conversation,FirstStudentProduct,ProductContact,ProductMilestone,ProductVisit

PRODUCTS=('catalog','request','assistant','test')
CHANNELS=('unmarked','community','search','ad','recommend','unknown')
EVENTS=('profile_view','request_created','assistant_answer','quiz_result','guest_quiz_result')
WINDOW=timedelta(minutes=30)
RETENTION=timedelta(days=30)


def eligible(token,now):
    if not settings.PRO_SANDBOX:
        return None
    key=digest(token)
    if not key:
        return None
    return ProductVisit.objects.filter(pk=key,started_at__gte=now-WINDOW,started_at__lte=now).first()


def member(visit,user):
    if user and user.is_authenticated and user.active_role=='student':
        now=timezone.now()
        FirstStudentProduct.objects.filter(student=user,first_seen__lt=now-RETENTION).update(first_product=visit.first_product,traffic=visit.traffic,first_seen=now)
        row,_=FirstStudentProduct.objects.get_or_create(student=user,defaults={'first_product':visit.first_product,'traffic':visit.traffic})
        return row
    return None


class StartJourney(PublicAPIView):
    def post(self,request):
        if not settings.PRO_SANDBOX:
            raise not_found('Локальная аналитика выключена')
        if request.user.is_authenticated and request.user.active_role!='student':
            return Response(status=204)
        data=request.data
        if set(data)-{'token','product','traffic'} or data.get('product') not in PRODUCTS or data.get('traffic') not in CHANNELS:
            raise ApiError('Неверные признаки входа')
        key=digest(data.get('token'))
        if not key:
            raise ApiError('Некорректный идентификатор посещения')
        with transaction.atomic():
            visit,_=ProductVisit.objects.get_or_create(pk=key,defaults={'first_product':data['product'],'traffic':data['traffic']})
            if visit.started_at >= timezone.now()-WINDOW:
                member(visit,request.user)
        return Response(status=204)


def nonblocking(func):
    @wraps(func)
    def decorated(token,*args,**kwargs):
        if not settings.PRO_SANDBOX or not token:
            return
        try:
            with transaction.atomic():
                return func(token,*args,**kwargs)
        except DatabaseError:
            logging.getLogger(__name__).warning('Optional journey observation unavailable')
    return decorated


@nonblocking
def mark(token,event,*,user=None):
    if event not in EVENTS:
        return
    visit=eligible(token,timezone.now())
    if visit:
        member(visit,user)
        ProductMilestone.objects.get_or_create(visit=visit,event=event)


@nonblocking
def record_contact(token,method,chat,user,now):
    visit=eligible(token,now)
    if not visit:
        return
    if method=='reply':
        from requests_board.models import RequestResponse
        if not RequestResponse.objects.filter(tutor_id=chat.tutor_id,request__student=user,status='accepted').exists():
            method='unknown'
    if method not in ('profile','reply'):
        method='unknown'
    first=member(visit,user)
    ProductContact.objects.get_or_create(conversation=chat,defaults={'visit':visit,'first_product':first.first_product if first else visit.first_product,'traffic':first.traffic if first else visit.traffic,'contact_method':method})


class DisplayedMilestone(PublicAPIView):
    def post(self,request):
        if not settings.PRO_SANDBOX: raise not_found('Локальная аналитика выключена')
        event=request.data.get('event')
        if set(request.data)!={'token','event'} or event not in ('profile_view','guest_quiz_result'): raise ApiError('Недопустимое событие')
        mark(request.data.get('token'),event,user=request.user)
        return Response(status=204)


def report(now):
    visits=ProductVisit.objects.filter(started_at__gte=now-RETENTION,started_at__lte=now)
    rows={}
    for product in PRODUCTS:
        group=visits.filter(first_product=product)
        mature=group.filter(started_at__lte=now-WINDOW)
        contacts=ProductContact.objects.filter(visit__in=group)
        eligible_replies=contacts.filter(conversation__first_sent_at__lte=now-timedelta(days=1))
        timely=eligible_replies.filter(conversation__first_reply_at__gte=F('conversation__first_sent_at'),conversation__first_reply_at__lte=F('conversation__first_sent_at')+timedelta(days=1))
        rows[product]={'visits':group.count(),'mature_visits_30m':mature.count(),'mature_visits_with_contact':mature.filter(contacts__isnull=False).distinct().count(),
                       'milestones':dict(ProductMilestone.objects.filter(visit__in=group).values_list('event').annotate(n=Count('pk'))),
                       'observed_contacts':contacts.count(),'contacts_with_24h_observation':eligible_replies.count(),'first_replies_within_24h':timely.count()}
    all_contacts=ProductContact.objects.filter(visit__in=visits)
    mature_contacts=all_contacts.filter(conversation__first_sent_at__lte=now-timedelta(days=1))
    within_day=mature_contacts.filter(conversation__first_reply_at__gte=F('conversation__first_sent_at'),conversation__first_reply_at__lte=F('conversation__first_sent_at')+timedelta(days=1))
    people={'wrote':all_contacts.values('conversation__student_id').distinct().count(),
            'wrote_with_at_least_one_mature_pair':mature_contacts.values('conversation__student_id').distinct().count(),
            'received_reply_within_24h_in_mature_pair':within_day.values('conversation__student_id').distinct().count()}
    dimensions=list(ProductContact.objects.filter(visit__in=visits).order_by().values('first_product','traffic','contact_method').annotate(dialogs=Count('pk')))
    unattributed=Conversation.objects.filter(first_sent_at__range=(now-RETENTION,now)).exclude(pk__in=ProductContact.objects.values('conversation_id')).count()
    return {'distinct_students':people,'unattributed_contacts':unattributed,'window_days':30,'unit':'consented_visit_30m; contacts are distinct conversations, not bookings','first_visit_product':rows,'known_student_first_product_and_contact_method':dimensions}
