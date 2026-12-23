from datetime import timedelta
from uuid import uuid4

import pytest
from django.utils import timezone
from learning.models import PracticePlan,StudyResult
from learning.practice_goals import learner_day
from payments.test_preview_orders import identity


@pytest.mark.django_db
def test_goal_move_calendar_progress_expiry_and_private_baseline(settings):
    settings.PLUS_PREVIEW=True
    user,api=identity('student')
    user.timezone='Asia/Kamchatka';user.save(update_fields=['timezone'])
    second,other=identity('student')
    path='/me/practice'
    data=api.get_ok(path)
    day=learner_day(user,timezone.now())
    assert data['schedule']['today']==str(day) and not data['schedule']['progress']
    def submit(action,**fields):
        return api.post_ok(path,{'action':action,'revision':api.get_ok(path)['revision'],**fields})
    assert api.call('post',path,{'action':'goal','revision':0,'goal':'Учиться','target':str(day),'minutes':20}).status_code==403
    active=submit('trial')
    payload={'action':'goal','revision':active['revision'],'goal':'Подготовиться к экзамену','target':str(day+timedelta(days=30)),'minutes':20}
    for k,v in [('goal',' '),('minutes',True),('minutes',241),('target',str(day-timedelta(days=1)))]:
        assert api.call('post',path,{**payload,k:v}).status_code==400
    data=api.post_ok(path,payload)
    first=data['topics'][0]['key'];second_topic=data['topics'][1]['key']
    subject,slug=first.split('/')
    StudyResult.objects.create(student=second,subject_key=subject,slug=slug,subject='Предмет',title='Тема',score=1,total=10,bundled=True)
    state=submit('choose',topic=first);assert state['schedule']['baseline'] is None
    StudyResult.objects.create(student=user,subject_key=subject,slug=slug,subject='Предмет',title='Тема',score=6,total=10,bundled=True)
    q=state['practice']['question']
    data=submit('postpone')
    assert data['schedule']['resumeOn']==str(day+timedelta(days=1)) and 'practice' not in data
    answer={k:q[k] for k in ('position','version','exampleKey')}
    assert api.call('post',path,{'action':'answer','revision':data['revision'],'choice':None,**answer}).status_code==409
    state=submit('resume');assert state['practice']['question']==q
    data=submit('answer',choice=None,**answer)
    assert data['schedule']['baseline']=={'score':6,'total':10}
    row=data['schedule']['progress'][0]
    assert row['fresh']==1 and row['skips']==1 and row['errors']==0 and row['repeats']==0
    submit('choose',topic=second_topic)
    assert api.get_ok(path)['schedule']['progress'][0]['topic']==first
    model=PracticePlan.objects.get(student=user)
    model.trial_end=timezone.now()-timedelta(days=1);model.resume_on=day;model.save()
    data=api.get_ok(path)
    assert not data['active'] and 'practice' not in data and data['schedule']['resumeOn'] is None
    assert data['schedule']['goal']==payload['goal'] and data['schedule']['progress'][0]['skips']==1
    assert other.get_ok(path)['schedule']['progress']==[]


@pytest.mark.django_db
def test_owner_stats_work_without_subscription_and_do_not_expose_attribution(settings):
    settings.PRO_SANDBOX=False
    profile,owner=identity('tutor');other,client=identity('tutor');_,student=identity('student')
    path='/tutor/profile/stats'
    from chats.models import Conversation
    from django.contrib.auth import get_user_model
    pupil=get_user_model().objects.create_user(str(uuid4())+'@example.invalid')
    Conversation.objects.create(tutor=profile.tutor,student=pupil,first_sent_at=timezone.now()-timedelta(days=2))
    measured=owner.get_ok(path)
    assert measured['profileHistory']['fullMonth'] is False
    assert measured['conversations30d']=={'newDialogs':1,'observedForDay':1,'answeredInDay':0}
    assert set(measured)=={'conversations30d','profileHistory'}
    assert client.get_ok(path,{'tutor':profile.tutor.pk})['conversations30d']['newDialogs']==0
    assert student.call('get',path).status_code==403
