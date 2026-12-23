from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from conftest import Api
from learning.models import PracticePlan, PlusReceipt
from payments.models import PreviewSubscriptionOrder, ProAccess, ProReceipt
from tutors.models import Tutor


def identity(role):
    user = get_user_model().objects.create_user(str(uuid4())+'@example.invalid', role=role)
    if role == 'tutor':
        Tutor.objects.create(user=user, name='Репетитор стенда', status='published', subjects=['Физика'])
    api = Api()
    api.force_authenticate(user=user)
    return user, api


@pytest.mark.django_db
@pytest.mark.parametrize('role,product,price', [('tutor','pro',499),('student','plus',199)])
def test_pending_delayed_confirm_receipt_failure_and_replay(settings,role,product,price):
    settings.PRO_SANDBOX = settings.PLUS_PREVIEW = True
    owner,api=identity(role)
    stranger,other=identity(role)
    path='/me/preview-orders/'+product
    initial=timezone.now()+timedelta(days=10)
    if product=='pro':
        account=ProAccess.objects.create(tutor=owner.tutor,trial_until=initial)
        initial_until='trial_until'; paid='paid_until'; receipts=ProReceipt.objects
    else:
        account=PracticePlan.objects.create(student=owner,trial_end=initial)
        initial_until='trial_end'; paid='paid_end'; receipts=PlusReceipt.objects
    opened={'action':'open','key':str(uuid4()),'amount':price,'currency':'RUB'}
    first=api.post_ok(path,opened,status=201)
    assert api.post_ok(path,opened)['id']==first['id']
    assert api.call('post',path,{**opened,'key':str(uuid4())}).status_code==409
    assert first['status']=='pending' and not receipts.exists()
    event={'action':'confirm','order':first['id'],'amount':price,'currency':'RUB'}
    assert other.call('post',path,event).status_code==404
    assert api.call('post',path,{**event,'currency':'USD'}).status_code==409
    assert api.call('post',path,{**event,'amount':price+1}).status_code==409
    account.refresh_from_db()
    assert getattr(account,paid) is None and getattr(account,initial_until)==initial
    if product=='pro':
        Tutor.objects.filter(pk=owner.tutor.pk).update(owner_paused=True)
    paid_order=api.post_ok(path,event)
    assert paid_order['status']=='confirmed' and paid_order['receiptStatus']=='pending'
    account.refresh_from_db()
    end=getattr(account,paid)
    assert end and getattr(account,initial_until)==initial+timedelta(days=30)
    assert api.post_ok(path,event)==paid_order
    assert api.call('post',path,{**event,'action':'cancel'}).status_code==409
    assert api.post_ok(path,{**event,'action':'receipt-failure'})['receiptStatus']=='failed'
    delivered=api.post_ok(path,{**event,'action':'receipt-retry'})
    assert delivered['receipt']==paid_order['receipt'] and delivered['receiptStatus']=='delivered'
    assert api.post_ok(path,{**event,'action':'receipt-failure'})==delivered
    assert receipts.count()==1 and PreviewSubscriptionOrder.objects.count()==1
    saved=PreviewSubscriptionOrder.objects.get()
    assert (saved.offer_version,saved.days,saved.amount,saved.currency)==(('pro-30-v2' if product=='pro' else 'plus-30-v1'),30,price,'RUB')
    assert list(saved.history.order_by('pk').values_list('event',flat=True))==['opened','confirmed','receipt-failed','receipt-delivered']
    account.refresh_from_db()
    assert getattr(account,paid)==end and account.revision==1
    if product=='pro':
        assert Tutor.objects.get(pk=owner.tutor.pk).owner_paused
    empty=other.call('get',path)
    assert empty.status_code==204 and not empty.content


@pytest.mark.django_db
@pytest.mark.parametrize('product,role,price',[('pro','tutor',499),('plus','student',199)])
def test_cancel_terminal_retry_new_key_and_disabled_in_production(settings,product,role,price):
    owner,api=identity(role)
    path='/me/preview-orders/'+product
    data={'action':'open','key':str(uuid4()),'amount':price,'currency':'RUB'}
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=False
    assert api.call('post',path,data).status_code==404
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=True
    _,opposite=identity('student' if role=='tutor' else 'tutor')
    assert opposite.call('post',path,data).status_code==403
    first=api.post_ok(path,data,status=201)
    event={'action':'cancel','order':first['id'],'amount':price,'currency':'RUB'}
    assert api.post_ok(path,event)['status']=='cancelled'
    assert api.post_ok(path,data)['status']=='cancelled'
    assert api.call('post',path,{**event,'action':'confirm'}).status_code==409
    assert api.call('post',path,{**event,'action':'receipt-retry'}).status_code==409
    assert api.post_ok(path,{**data,'key':str(uuid4())},status=201)['id']!=first['id']
    assert not ProReceipt.objects.exists() and not PlusReceipt.objects.exists()

@pytest.mark.django_db
def test_legacy_callback_cannot_skip_pending_order_or_extend_twice(settings):
    settings.PRO_SANDBOX=True
    owner,api=identity('tutor')
    path='/me/preview-orders/pro'
    opened=api.post_ok(path,{'action':'open','key':str(uuid4()),'amount':499,'currency':'RUB'},status=201)
    assert api.call('post','/tutor/pro',{'action':'sandbox','revision':0,'price':499}).status_code==409
    assert not ProReceipt.objects.exists()
    paid=api.post_ok(path,{'action':'confirm','order':opened['id'],'amount':499,'currency':'RUB'})
    assert paid['status']=='confirmed'
    assert api.call('post','/tutor/pro',{'action':'sandbox','revision':0,'price':499}).status_code==409
    assert ProReceipt.objects.count()==1


@pytest.mark.django_db
def test_pro_price_change_preserves_historical_paid_and_pending_orders(settings):
    settings.PRO_SANDBOX = True
    owner,api = identity('tutor')
    path = '/me/preview-orders/pro'
    now=timezone.now()
    access=ProAccess.objects.create(tutor=owner.tutor,paid_until=now+timedelta(days=20),revision=1)
    historical_receipt=ProReceipt.objects.create(access=access,revision=0,amount=490,product='pro-30-v1',
        starts_at=now-timedelta(days=10),ends_at=access.paid_until)
    old_paid = PreviewSubscriptionOrder.objects.create(
        owner=owner,product='pro',offer_version='pro-30-v1',amount=490,key=uuid4(),status='confirmed',
        currency='RUB',receipt_state='delivered',receipt_id=historical_receipt.pk,
        starts_at=historical_receipt.starts_at,ends_at=historical_receipt.ends_at,
        effective_from=historical_receipt.starts_at,effective_until=historical_receipt.ends_at
    )
    old_pending = PreviewSubscriptionOrder.objects.create(
        owner=owner,product='pro',offer_version='pro-30-v1',amount=490,key=uuid4()
    )
    old_pending.history.create(event='opened')
    def open_form(key,amount):
        return {'action':'open','key':str(key),'amount':amount,'currency':'RUB'}
    assert api.get_ok('/tutor/placement')['pro']['price']==499
    assert api.get_ok(path,{'order':str(old_paid.pk)})['amount']==490
    assert api.post_ok(path,open_form(old_paid.key,490))['id']==str(old_paid.pk)
    assert api.post_ok(path,open_form(old_pending.key,490))['id']==str(old_pending.pk)
    assert api.call('post',path,open_form(old_pending.key,499)).status_code==409
    assert api.call('post',path,open_form(uuid4(),490)).status_code==409
    confirm={'action':'confirm','order':str(old_pending.pk),'amount':490,'currency':'RUB'}
    assert api.call('post',path,{**confirm,'amount':499}).status_code==409
    paid=api.post_ok(path,confirm)
    assert paid['amount']==490 and paid['status']=='confirmed'
    assert api.post_ok(path,confirm)==paid
    old_receipt=ProReceipt.objects.get(pk=paid['receipt'])
    assert (old_receipt.amount,old_receipt.product)==(490,'pro-30-v1')
    assert api.call('post',path,open_form(uuid4(),490)).status_code==409
    key=uuid4()
    new=api.post_ok(path,open_form(key,499),status=201)
    assert new['amount']==499
    assert api.post_ok(path,open_form(key,499))==new
    assert PreviewSubscriptionOrder.objects.get(pk=new['id']).offer_version=='pro-30-v2'
    event={'action':'confirm','order':new['id'],'amount':499,'currency':'RUB'}
    assert api.call('post',path,{**event,'amount':490}).status_code==409
    assert api.post_ok(path,event)['amount']==499
    assert api.post_ok(path,event)['status']=='confirmed'
    assert set(ProReceipt.objects.values_list('amount','product'))=={(490,'pro-30-v1'),(499,'pro-30-v2')}
    assert PreviewSubscriptionOrder.objects.get(pk=old_paid.pk).amount==490
    assert PreviewSubscriptionOrder.objects.get(pk=old_pending.pk).amount==490
    assert PreviewSubscriptionOrder.objects.count()==3
    assert ProReceipt.objects.count()==3
    historical_receipt.refresh_from_db()
    assert historical_receipt.amount==490 and historical_receipt.product=='pro-30-v1'
