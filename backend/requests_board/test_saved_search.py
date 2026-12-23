from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from conftest import Api
from notifications.models import Notification
from payments.models import ProAccess
from requests_board.models import DigestMatch, StudyRequest
from requests_board.saved_search import process_digests
from tutors.models import Tutor

URL='/tutor/saved-searches'


@pytest.fixture
def market(db,settings,monkeypatch):
    settings.PRO_SANDBOX=True
    now=[datetime(2026,12,23,6,tzinfo=UTC)]
    monkeypatch.setattr(timezone,'now',lambda:now[0])
    def actor(role):
        u=get_user_model().objects.create_user(f'{uuid4()}@example.invalid',role=role)
        api=Api()
        api.force_authenticate(user=u)
        return u,api
    user,teacher=actor('tutor')
    tutor=Tutor.objects.create(user=user,name='Преподаватель',status='published',subjects=['Физика','Математика'])
    student,pupil=actor('student')
    def row(subject='Физика',budget=1000,duration=60,**values):
        return StudyRequest.objects.create(student=student,subject=subject,subjects=[subject],goal='Занятие',description='Отдельная тестовая запись',budget_max=budget,budget_duration_min=duration,expires_at=now[0]+timedelta(days=3),**values)
    return now,tutor,teacher,pupil,row,actor


def test_free_saved_filters_deduplicate_single_daily_opt_in_notice(market):
    now,tutor,teacher,pupil,row,actor=market
    assert not ProAccess.objects.filter(tutor=tutor).exists()
    assert not teacher.get_ok(URL)['digestEnabled']
    a=teacher.post_ok(URL,{'action':'add','subject':'Физика','revision':0})
    a=teacher.post_ok(URL,{'action':'add','subject':'','minBudget':800,'duration':60,'revision':a['revision']})
    a=teacher.post_ok(URL,{'action':'add','subject':'Физика','revision':a['revision']})
    assert len(a['searches'])==2 and not a['digestEnabled']
    assert pupil.call('get',URL).status_code==403
    a=teacher.post_ok(URL,{'action':'digest','enabled':True,'revision':a['revision']})
    first=row()
    ignored=row(subject='Химия')
    row(status='closed')
    # Flexible/unknown durations are not interchangeable with an explicit budget per 60 minutes.
    row(subject='Математика',duration=45)
    assert teacher.get_ok(URL)['matches']==[{'id':first.pk,'subject':'Физика'}]
    assert process_digests(now[0])==0  # before 10:00 Moscow
    now[0]+=timedelta(hours=1)
    assert process_digests(now[0])==1 and process_digests(now[0])==0
    assert DigestMatch.objects.filter(request=first).count()==1
    assert not DigestMatch.objects.filter(request=ignored).exists()
    assert len(teacher.get_ok('/me/notifications'))==1 and pupil.get_ok('/me/notifications')==[]
    assert teacher.get_ok(URL)['lastDigest']==[{'id':first.pk,'subject':'Физика'}]
    _,other=actor('tutor')
    assert other.call('post',URL,{'action':'remove','id':a['searches'][0]['id'],'revision':0}).status_code in (403,404)
    now[0]+=timedelta(days=1)
    assert process_digests(now[0])==0  # already delivered and nothing new
    row()
    a=teacher.post_ok(URL,{'action':'digest','enabled':False,'revision':a['revision']})
    assert process_digests(now[0])==0 and Notification.objects.count()==1


def test_closed_listing_expired_and_no_matches_do_not_generate_a_digest(market):
    now,tutor,teacher,_,row,_=market
    teacher.post_ok(URL,{'action':'add','subject':'Физика','revision':0})
    teacher.post_ok(URL,{'action':'digest','enabled':True,'revision':1})
    now[0]+=timedelta(hours=2)
    study=row()
    Tutor.objects.filter(pk=tutor.pk).update(owner_paused=True)
    assert process_digests(now[0])==0
    assert teacher.get_ok(URL)['paused']
    StudyRequest.objects.filter(pk=study.pk).update(expires_at=now[0])
    Tutor.objects.filter(pk=tutor.pk).update(owner_paused=False)
    assert process_digests(now[0])==0 and not DigestMatch.objects.exists()
    assert not Notification.objects.exists()


def test_budget_requires_duration_and_results_are_pageable(market):
    _,_,teacher,_,row,_=market
    teacher.call('post',URL,{'action':'add','revision':0,'minBudget':500},400)
    teacher.post_ok(URL,{'action':'add','revision':0,'duration':45,'minBudget':500})
    for _ in range(26):
        row(duration=45)
    first=teacher.get_ok(URL)
    second=teacher.get_ok(URL,{'page':'2'})
    assert first['count']==26 and len(first['matches'])==25 and len(second['matches'])==1
    assert {r['id'] for r in first['matches']}.isdisjoint(r['id'] for r in second['matches'])
    teacher.call('post',URL,{'action':'digest','enabled':True,'revision':0},409)
