from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone

from chats.models import Conversation
from learning.models import PracticePlan
from .models import ProAccess
from .test_preview_orders import identity


@pytest.mark.django_db
@pytest.mark.parametrize('role,product,amount',[('student','plus',199),('tutor','pro',499)])
def test_independent_sale_pause_keeps_existing_rights_and_allows_settlement(settings,monkeypatch,role,product,amount):
    from .preview_sales import accepting
    settings.PLUS_PREVIEW=settings.PRO_SANDBOX=True
    user,api=identity(role)
    orders='/me/preview-orders/'+product
    key={'action':'open','key':str(uuid4()),'amount':amount,'currency':'RUB'}
    order=api.post_ok(orders,key,status=201)
    monkeypatch.setenv('TOPREPET_PREVIEW_'+product.upper()+'_SALES','0')
    assert not accepting(product) and accepting('plus' if product=='pro' else 'pro')
    assert api.post_ok(orders,key)['id']==order['id'] # same request can be reconciled during pause
    assert api.call('post',orders,{**key,'key':str(uuid4())}).status_code==409
    control='/tutor/pro' if product=='pro' else '/me/practice'
    assert api.call('post',control,{'action':'trial','revision':0}).status_code==409
    assert api.call('post',control,{'action':'sandbox','revision':0,'price':amount}).status_code==409
    assert api.post_ok(orders,{'action':'confirm','order':order['id'],'amount':amount,'currency':'RUB'})['status']=='confirmed'
    state=api.get_ok('/tutor/placement')['pro'] if product=='pro' else api.get_ok('/me/practice')
    assert state['salesOpen'] is False and (state['tier']=='paid' if product=='pro' else state['active'])
    assert api.post_ok(orders,{'action':'receipt-retry','order':order['id']})['receiptStatus']=='delivered'
    expires=(ProAccess.objects.get(tutor=user.tutor).paid_until if product=='pro' else PracticePlan.objects.get(student=user).paid_end)
    assert expires>timezone.now()+timedelta(days=29) and not Conversation.objects.exists()
    monkeypatch.setenv('TOPREPET_PREVIEW_'+product.upper()+'_SALES','1')
    assert api.post_ok(orders,{**key,'key':str(uuid4())},status=201)['status']=='pending'

@pytest.mark.parametrize('pro,plus,database,expected',[
    ('1','0','toprepet-local-preview.sqlite3','1,0'),
    ('0','1','toprepet-local-preview.sqlite3','0,1'),
    ('1','1','ordinary.sqlite3','0,0'),
])
def test_real_settings_never_enable_products_on_an_ordinary_database(tmp_path,pro,plus,database,expected):
    import os,sys,subprocess
    from pathlib import Path
    source=str(Path(__file__).resolve().parents[1])
    cmd=[sys.executable,'-c',
         "import django;django.setup();from django.conf import settings as s;print(int(s.PRO_SANDBOX),int(s.PLUS_PREVIEW),sep=',')"]
    env={'PATH':os.environ['PATH'],'HOME':os.environ['HOME'],'PYTHONPATH':source,'DJANGO_SETTINGS_MODULE':'config.settings',
         'DEBUG':'1','TOPREPET_LOCAL_AI_PREVIEW':'1','TOPREPET_PREVIEW_PRO':pro,'TOPREPET_PREVIEW_PLUS':plus,'DATABASE_URL':'sqlite:///'+database}
    actual=subprocess.run(cmd,cwd=tmp_path,env=env,check=True,capture_output=True,text=True)
    assert actual.stdout.strip()==expected
