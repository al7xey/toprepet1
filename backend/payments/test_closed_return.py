from datetime import UTC, datetime, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from conftest import Api
from notifications.models import Notification
from payments.models import ProAccess, ProReceipt
from payments.pro import details
from tutors.return_reminders import process_return_reminders
from requests_board.models import StudyRequest
from tutors.models import Tutor


@pytest.fixture
def owner(db,settings):
    settings.PRO_SANDBOX=True
    user=get_user_model().objects.create_user('test-tutor@example.invalid',role='tutor')
    tutor=Tutor.objects.create(user=user,name='Преподаватель',status='published',subjects=['Физика'])
    api=Api()
    api.force_authenticate(user=user)
    return tutor,api


def test_chosen_moscow_day_reflects_demand_without_reopening_or_purchase(owner,monkeypatch):
    tutor,api=owner
    moment = datetime(2026,12,23,12,tzinfo=UTC)
    monkeypatch.setattr(timezone,'now',lambda:moment)
    url='/tutor/pro'
    assert api.post_ok(url,{'action':'trial','revision':0})['tier']=='trial'
    end=ProAccess.objects.get(tutor=tutor).trial_until
    assert api.post_ok(url,{'action':'closed','revision':1})['returnOn'] is None
    for bad in ['2026-12-22','2026-12-23','bad',False,123,'20261225']:
        api.call('post',url,{'action':'returnDate','revision':2,'returnOn':bad},400)
    assert api.post_ok(url,{'action':'returnDate','revision':2,'returnOn':'2026-12-25'})['returnContext'] is None
    student=get_user_model().objects.create_user('test-pupil@example.invalid',role='student')
    for subject,when,status in [('Физика',3,'open'),('Математика',3,'open'),('Физика',0,'open'),('Физика',3,'closed')]:
        StudyRequest.objects.create(student=student,subject=subject,goal='Помощь',description='Тест',expires_at=moment+timedelta(days=when),status=status)
    moment=datetime(2026,12,24,20,59,tzinfo=UTC)
    assert process_return_reminders(moment)==0
    moment+=timedelta(minutes=1)
    assert process_return_reminders(moment)==1 and process_return_reminders(moment)==0
    tutor.refresh_from_db()
    assert tutor.owner_paused and ProAccess.objects.get(tutor=tutor).trial_until==end and not ProReceipt.objects.exists()
    state=details(tutor)
    assert state['visibility']=='closed' and state['returnContext']=={'openRequests':1,'published':True,'proDaysLeft':29}
    notes=api.get_ok('/me/notifications')
    assert len(notes)==1 and notes[0]['link']=='/tutor/finance'
    assert not Notification.objects.filter(user=student).exists()
    opened=api.post_ok(url,{'action':'link','revision':3})
    assert opened['visibility']=='link' and opened['returnOn'] is None
    assert opened['tier']=='trial' and not ProReceipt.objects.exists()


def test_can_decline_date_and_safely_reopen_from_other_visibility_control(owner):
    tutor,api=owner
    future=(timezone.now()+timedelta(days=4)).date().isoformat()
    url='/tutor/pro'
    api.post_ok(url,{'action':'closed','revision':0})
    api.post_ok(url,{'action':'returnDate','revision':1,'returnOn':future})
    assert api.post_ok(url,{'action':'returnDate','revision':2,'returnOn':None})['returnOn'] is None
    assert not process_return_reminders(timezone.now()+timedelta(days=6))
    api.post_ok(url,{'action':'returnDate','revision':3,'returnOn':future})
    api.call('put','/tutor/profile/visibility',{'paused':False},200)
    assert ProAccess.objects.get(tutor=tutor).return_on is None
    api.call('post',url,{'action':'returnDate','revision':4,'returnOn':future},409)
    assert not process_return_reminders(timezone.now()+timedelta(days=6))
