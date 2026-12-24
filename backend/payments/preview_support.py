"""Restricted support console for isolated subscriptions; never process a payment."""
from datetime import timedelta
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError, forbidden, not_found
from core.utils import iso
from core.views import AdminAPIView
from learning.models import PracticePlan
from .models import PreviewSubscriptionOrder, PreviewSupportAction, ProAccess
from .preview_orders import public
from .preview_refunds import unused_refund


def permit(actor, editing=False):
    if not settings.PRO_SANDBOX and not settings.PLUS_PREVIEW:
        raise not_found('Стенд отключён')
    if not actor.is_staff or not actor.has_perm('payments.view_previewsubscriptionorder'):
        raise forbidden('Нужно отдельное право просмотра подписок')
    if editing and not actor.has_perm('payments.change_previewsubscriptionorder'):
        raise forbidden('Нет права изменять подписки')


def find_order(ref,lock=False):
    allowed = (['pro'] if settings.PRO_SANDBOX else []) + (['plus'] if settings.PLUS_PREVIEW else [])
    rows=PreviewSubscriptionOrder.objects.filter(product__in=allowed)
    order=(rows.select_for_update() if lock else rows).filter(pk=ref).first()
    if not order:
        raise not_found('Заказ не найден')
    return order


def access_for(order,lock=False):
    model,where,paid,trial=(ProAccess,{'tutor__user_id':order.owner_id},'paid_until','trial_until') if order.product=='pro' else (
        PracticePlan,{'student_id':order.owner_id},'paid_end','trial_end')
    query=model.objects.select_for_update() if lock else model.objects
    return query.filter(**where).first(),paid,trial


def details(order, actor):
    access,paid,_=access_for(order)
    return {'order':public(order),'until':iso(getattr(access,paid,None)), 'revision':access.revision if access else 0,
        'canEdit':actor.has_perm('payments.change_previewsubscriptionorder'),
        'audit':[{'action':e.action,'days':e.days,'reason':e.reason,'at':iso(e.at),'before':iso(e.before),
                  'after':iso(e.after)} for e in order.support_actions.order_by('-at','-pk')[:50]]}


class PreviewSupportView(AdminAPIView):
    def get(self,request,ref=None):
        permit(request.user)
        if ref is None:
            return Response({'canEdit':request.user.has_perm('payments.change_previewsubscriptionorder')})
        return Response(details(find_order(ref),request.user))

    @transaction.atomic
    def post(self,request,ref):
        actor=request.user
        permit(actor,True)
        # Serialize reuse of one operation key, including attempts on two owners.
        get_user_model().objects.select_for_update().get(pk=actor.pk)
        owner_id=find_order(ref).owner_id
        owner=get_user_model().objects.select_for_update().get(pk=owner_id)
        order=find_order(ref,True)
        data=request.data
        reason,action,days=data.get('reason'),data.get('action'),data.get('days',0)
        if not isinstance(reason,str) or not 4<=len(reason.strip())<=240:
            raise ApiError('Укажите причину от 4 до 240 символов')
        reason=reason.strip()
        try:key=UUID(str(data.get('key')))
        except ValueError:raise ApiError('Нужен идентификатор операции') from None
        if action not in ('bonus','correction','refund') or type(days) is not int or not (
            (action=='refund' and days==0) or (action=='bonus' and 1<=days<=30) or (action=='correction' and -30<=days<=30 and days!=0)):
            raise ApiError('Проверьте действие и количество дней')
        if data.get('acknowledge') is not True:
            raise ApiError('Нужно явное подтверждение')
        prior=PreviewSupportAction.objects.filter(actor=actor,key=key).first()
        if prior:
            if (prior.order_id,prior.action,prior.days,prior.reason)!=(order.pk,action,days,reason):
                raise ApiError('Этот ключ уже использован',409)
            return Response(details(order,actor))
        access,paid,trial=access_for(order,True)
        if not access or order.status!='confirmed':
            raise ApiError('Изменение доступно только по подтверждённому тестовому заказу',409)
        if type(data.get('revision')) is not int or data['revision']!=access.revision:
            raise ApiError('Срок уже изменился. Обновите данные.',409)
        now=timezone.now()
        before=getattr(access,paid)
        if action=='refund':
            unused_refund(owner,order,now,reason='support-request-preview')
            order.save(update_fields=['status'])
            access.refresh_from_db()
        else:
            delta=timedelta(days=days)
            if action=='bonus':
                base=max(before or now,now)
            else:
                start,end=order.effective_from or order.starts_at,order.effective_until or order.ends_at
                if not (start and end and before and end>now) or end+delta<max(now,start):
                    raise ApiError('Нельзя задним числом изменить использованный срок или срок другого заказа',409)
                for later in PreviewSubscriptionOrder.objects.select_for_update().filter(owner=owner,product=order.product,status='confirmed').exclude(pk=order.pk):
                    later_start=later.effective_from or later.starts_at
                    if later_start>=end:
                        later.effective_from=later_start+delta
                        later.effective_until=(later.effective_until or later.ends_at)+delta
                        later.save(update_fields=['effective_from','effective_until'])
                order.effective_until=end+delta
                order.save(update_fields=['effective_until'])
                base=before
            setattr(access,paid,base+delta)
            trial_until=getattr(access,trial)
            if trial_until and trial_until>base:
                setattr(access,trial,trial_until+delta)
            access.revision+=1
            access.save(update_fields=[paid,trial,'revision'])
        PreviewSupportAction.objects.create(order=order,actor=actor,key=key,action=action,days=days,reason=reason,
                                           before=before,after=getattr(access,paid))
        return Response(details(order,actor))
