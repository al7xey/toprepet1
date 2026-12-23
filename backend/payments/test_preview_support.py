from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth.models import Permission
from django.utils import timezone

from .test_preview_orders import identity
from .models import PreviewSubscriptionOrder,PreviewSupportAction,PreviewRefund
from .preview_support import access_for

def support(*codes,staff=True,role='admin'):
    who,client=identity(role)
    who.is_staff=staff
    who.save(update_fields=['is_staff'])
    for code in codes:
        who.user_permissions.add(Permission.objects.get(content_type__app_label='payments',codename=code+'_previewsubscriptionorder'))
    return who,client

def paid(client,product,price):
    path='/me/preview-orders/'+product
    opened=client.post_ok(path,{'action':'open','key':str(uuid4()),'amount':price,'currency':'RUB'},status=201)
    return client.post_ok(path,{'action':'confirm','order':opened['id'],'amount':price,'currency':'RUB'})

def command(verb,days,rev):
    return {'action':verb,'days':days,'reason':'Проверка на стенде','revision':rev,'acknowledge':True,'key':str(uuid4())}

@pytest.mark.django_db
@pytest.mark.parametrize('role,product,amount',[('student','plus',199),('tutor','pro',499)])
def test_scoped_adjustment_bonus_and_refund_never_rewrites_receipts_or_another_order(settings,role,product,amount):
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=True
    owner,user=identity(role)
    first=paid(user,product,amount);second=paid(user,product,amount)
    base='/admin/preview-subscriptions'
    url=base+'/'+first['id']
    staff,admin=support('view','change')
    _,reader=support('view');_,editor=support();_,nonstaff=support('view','change',staff=False)
    assert not reader.get_ok(url)['canEdit']
    for blocked in (editor,nonstaff,user):
        assert blocked.call('get',url).status_code==403
    snapshot=admin.get_ok(url)
    cmd=command('correction',-2,snapshot['revision'])
    assert reader.call('post',url,cmd).status_code==403
    a,b=PreviewSubscriptionOrder.objects.get(pk=first['id']),PreviewSubscriptionOrder.objects.get(pk=second['id'])
    original,end,second_start,second_end=a.ends_at,a.effective_until,b.effective_from,b.effective_until
    assert admin.call('post',url,{**cmd,'reason':' '}).status_code==400
    assert admin.call('post',url,{**cmd,'acknowledge':False}).status_code==400
    assert admin.call('post',url,{**cmd,'days':-30}).status_code==409
    result=admin.post_ok(url,cmd)
    assert len(result['audit'])==1 and result==admin.post_ok(url,cmd)
    assert admin.call('post',url,{**cmd,'key':str(uuid4())}).status_code==409
    assert admin.call('post',url,{**cmd,'days':-1}).status_code==409
    a.refresh_from_db();b.refresh_from_db()
    assert a.ends_at==original and a.effective_until==end-timedelta(days=2)
    assert b.effective_from==second_start-timedelta(days=2) and b.effective_until==second_end-timedelta(days=2)
    bonus=admin.post_ok(url,command('bonus',3,result['revision']))
    pre,field,_=access_for(a)
    assert getattr(pre,field)==second_end+timedelta(days=1)
    r=admin.post_ok(url,command('refund',0,bonus['revision']))
    assert r['order']['status']=='refunded' and len(r['audit'])==3
    pre.refresh_from_db();b.refresh_from_db()
    # Remaining second order stays intact; bonus days are not part of the refund.
    assert b.effective_until-b.effective_from==timedelta(days=30)
    assert getattr(pre,field)==b.effective_until+timedelta(days=3)
    assert PreviewRefund.objects.get(order=a).reason=='support-request-preview'
    assert PreviewSubscriptionOrder.objects.filter(owner=owner).count()==2
    assert PreviewSupportAction.objects.filter(actor=staff).count()==3
    assert 'audit' not in user.get_ok('/me/preview-orders/'+product+'?order='+first['id'])
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=False
    assert admin.call('get',base).status_code==404 and admin.call('get',url).status_code==404


@pytest.mark.django_db
def test_bonus_after_expiry_is_future_only_and_does_not_issue_a_receipt(settings):
    settings.PLUS_PREVIEW=True
    _,client=identity('student');original=paid(client,'plus',199)
    order=PreviewSubscriptionOrder.objects.get(pk=original['id'])
    old=timezone.now()-timedelta(days=6)
    account,field,_=access_for(order)
    setattr(account,field,old);account.save()
    order.effective_until=old;order.effective_from=old-timedelta(days=30);order.save()
    _,admin=support('view','change')
    url='/admin/preview-subscriptions/'+original['id']
    assert admin.call('post',url,command('correction',1,account.revision)).status_code==409
    now=timezone.now()
    result=admin.post_ok(url,command('bonus',2,account.revision))
    account.refresh_from_db()
    assert now+timedelta(days=2)<=getattr(account,field)<=timezone.now()+timedelta(days=2)
    assert result['order']['receipt']==original['receipt'] and account.receipts.count()==1
