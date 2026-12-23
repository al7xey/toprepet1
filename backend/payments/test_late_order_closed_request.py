from datetime import timedelta
from uuid import uuid4
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from learning.models import PlusReceipt
from requests_board.models import StudyRequest

@pytest.mark.django_db
def test_delayed_subscription_and_retry_receipt_do_not_reopen_student_request(settings):
    settings.PLUS_PREVIEW=True
    user=get_user_model().objects.create_user('owner@example.invalid',role='student')
    api=Api();api.force_authenticate(user)
    item=StudyRequest.objects.create(student=user,subject='Физика',description='Стенд',expires_at=timezone.now()+timedelta(days=1))
    path='/me/preview-orders/plus'
    order=api.post_ok(path,{'action':'open','key':str(uuid4()),'amount':199,'currency':'RUB'},201)
    api.post_ok('/requests/'+item.pk+'/close')
    event={'order':order['id'],'amount':199,'currency':'RUB'}
    paid=api.post_ok(path,dict(event,action='confirm'));api.post_ok(path,dict(event,action='receipt-failure'))
    again=api.post_ok(path,dict(event,action='confirm'));assert paid['id']==again['id']
    sent=api.post_ok(path,dict(event,action='receipt-retry'))
    assert sent['receiptStatus']=='delivered' and PlusReceipt.objects.filter(plan__student=user).count()==1
    assert api.get_ok('/requests/'+item.pk)['status']=='closed'
