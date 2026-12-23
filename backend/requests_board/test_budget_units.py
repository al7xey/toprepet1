from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from requests_board.models import StudyRequest
from tutors.models import Tutor


@pytest.mark.django_db
def test_strict_offer_is_for_same_lesson_duration_not_profile_rate(settings):
    settings._LOCAL_AI_PREVIEW=True
    settings.DIRECT_LESSON_PAYMENTS=True
    owner=get_user_model().objects.create_user('student@example.invalid',role='student',email_verified=True)
    teacher=get_user_model().objects.create_user('tutor@example.invalid',role='tutor',email_verified=True)
    Tutor.objects.create(user=teacher,name='Учитель',status='published',price=1500,durations=[45,60],subjects=['Физика'])
    student,tutor=Api(),Api()
    student.force_authenticate(user=owner)
    tutor.force_authenticate(user=teacher)
    req={'subject':'Физика','description':'Разобрать задачу','budgetMax':1000,'strictBudget':True}
    student.call('post','/requests',req,400)
    for value in (True,'45',14,241):
        student.call('post','/requests',{**req,'budgetDurationMin':value},400)
    card=student.post_ok('/requests',{**req,'budgetDurationMin':60},201)
    assert card['budgetDurationMin']==60 and card['strictBudget']
    url='/requests/'+card['id']+'/responses'
    offer={'price':950,'message':'Разберём одну тему','durationMin':60}
    tutor.call('post',url,{**offer,'durationMin':45},400)
    tutor.call('post',url,{**offer,'price':1500},400)
    reply=tutor.post_ok(url,offer,201)
    assert (reply['durationMin'],reply['price'])==(60,950)
    flexible=student.post_ok('/requests',{**req,'description':'Другая тема','strictBudget':False,'budgetDurationMin':45},201)
    r=tutor.post_ok('/requests/'+flexible['id']+'/responses',{**offer,'price':1500},201)
    assert r['durationMin']==60 and r['price']==1500
    old=StudyRequest.objects.create(student=owner,subject='Физика',strict_budget=True,budget_max=900,expires_at=timezone.now()+timedelta(days=1))
    assert student.get_ok('/requests/'+old.pk)['budgetDurationMin'] is None
