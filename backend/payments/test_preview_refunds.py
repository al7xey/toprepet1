from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from uuid import uuid4

import pytest

from learning.models import PracticePlan
from .models import PreviewRefund, PreviewSubscriptionOrder, ProAccess
from .test_preview_orders import identity


@pytest.mark.django_db
@pytest.mark.parametrize('product,role,amount',[('pro','tutor',499),('plus','student',199)])
def test_reverse_only_unused_part_of_chosen_order_across_stacked_terms(settings,product,role,amount):
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=True
    start=datetime(2030,4,1,12,tzinfo=UTC)
    user,api=identity(role)
    other,other_api=identity(role)
    route='/me/preview-orders/'+product
    if role=='tutor':
        plan=ProAccess.objects.create(tutor=user.tutor,trial_until=start+timedelta(days=10))
        paid,trial='paid_until','trial_until'
    else:
        plan=PracticePlan.objects.create(student=user,trial_end=start+timedelta(days=10))
        paid,trial='paid_end','trial_end'
    def buy(t):
        with patch('payments.preview_orders.timezone.now',return_value=t):
            order=api.post_ok(route,{'action':'open','amount':amount,'currency':'RUB','key':str(uuid4())},status=201)
            return api.post_ok(route,{'action':'confirm','order':order['id'],'amount':amount,'currency':'RUB'})
    one,two=buy(start),buy(start+timedelta(days=1))
    refund={'action':'refund','order':one['id'],'acknowledge':True}
    assert other_api.call('post',route,refund).status_code==404
    assert api.call('post',route,{**refund,'acknowledge':False}).status_code==409
    middle=start+timedelta(days=5)
    with patch('payments.preview_orders.timezone.now',return_value=middle):
        out=api.post_ok(route,refund)
        assert out['status']=='refunded'
        assert api.post_ok(route,refund)==out
        # An old confirmation or cancellation cannot undo a refund.
        assert api.call('post',route,{'action':'confirm','order':one['id'],'amount':amount,'currency':'RUB'}).status_code==409
        assert api.call('post',route,{'action':'cancel','order':one['id']}).status_code==409
    plan.refresh_from_db()
    assert getattr(plan,paid)==middle+timedelta(days=30)
    assert getattr(plan,trial)==middle+timedelta(days=40)
    second=PreviewSubscriptionOrder.objects.get(pk=two['id'])
    # Original purchase terms remain immutable while the next period moves forward.
    assert second.starts_at==start+timedelta(days=30)
    assert second.effective_from==middle and second.effective_until==middle+timedelta(days=30)
    assert PreviewRefund.objects.get(order_id=one['id']).unused_service==timedelta(days=25)
    later=middle+timedelta(days=3)
    with patch('payments.preview_orders.timezone.now',return_value=later):
        assert api.post_ok(route,{**refund,'order':two['id']})['status']=='refunded'
    plan.refresh_from_db()
    assert getattr(plan,paid)==later and getattr(plan,trial)==later+timedelta(days=10)
    assert PreviewRefund.objects.get(order_id=two['id']).unused_service==timedelta(days=27)
    assert plan.receipts.count()==2 and PreviewRefund.objects.count()==2
