from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest

from conftest import Api
from learning.models import PracticePlan
from requests_board.models import StudyRequest


@pytest.mark.django_db
def test_exact_expiry_excludes_candidate_and_retry_does_not_extend_twice(settings,monkeypatch):
    settings.PLUS_PREVIEW=True
    clock=[timezone.now().replace(microsecond=0)]
    monkeypatch.setattr(timezone,'now',lambda:clock[0])
    student=get_user_model().objects.create_user('student@example.invalid',role='student')
    api=Api();api.force_authenticate(student)
    boundary=clock[0]+timedelta(seconds=1)
    plan=PracticePlan.objects.create(student=student,trial_end=boundary)
    old=StudyRequest.objects.create(student=student,subject='История',description='Окно 1',expires_at=boundary)
    later=StudyRequest.objects.create(student=student,subject='Химия',description='Окно 2',expires_at=boundary+timedelta(days=1))
    assert api.get_ok('/requests/'+old.pk)['status']=='open'
    api.post_ok('/me/practice',{'revision':0,'action':'prefer','request':old.pk})
    clock[0]=boundary
    assert api.get_ok('/requests/'+old.pk)['status']=='expired'
    assert api.get_ok('/requests/'+later.pk)['status']=='open'
    api.call('post','/me/practice',{'revision':1,'action':'prefer','request':old.pk},400)
    api.call('post','/requests/'+old.pk+'/renew',{},409)
    later.status='closed';later.save(update_fields=['status'])
    renewed=api.post_ok('/requests/'+old.pk+'/renew')
    clock[0]+=timedelta(seconds=2)
    api.call('post','/requests/'+old.pk+'/renew',{},409)
    assert api.get_ok('/requests/'+old.pk)['expiresAt']==renewed['expiresAt']
    plan.refresh_from_db();assert plan.trial_end==boundary
