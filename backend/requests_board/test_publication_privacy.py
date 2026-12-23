from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from conftest import Api
from requests_board.models import StudyRequest
from tutors.models import Tutor


@pytest.fixture
def actors(db):
    make=get_user_model().objects.create_user
    student=make('student@example.invalid', role='student', name='Ученица Примера')
    tutor=make('tutor@example.invalid', role='tutor')
    Tutor.objects.create(user=tutor,status='published',subjects=['Физика'])
    student_api,tutor_api=Api(),Api()
    student_api.force_authenticate(student);tutor_api.force_authenticate(tutor)
    return student,tutor_api,student_api


def test_custom_request_no_budget_no_time_retry_is_anonymous(actors):
    student,teacher,api=actors
    body={'subjects':[],'customSubject':'История архитектуры','description':'Разбор стилей'}
    created=api.post_ok('/requests',body,201)
    assert created['studentId']==student.pk
    assert api.call('post','/requests',body).status_code==409
    assert StudyRequest.objects.count()==1
    for row in [teacher.get_ok('/requests')[0], teacher.get_ok('/requests/'+created['id'])]:
        assert row['subject']=='История архитектуры' and row['description']=='Разбор стилей'
        assert row['budgetMin'] is None and row['budgetMax'] is None and row['schedule']==[]
        assert row['studentName']=='Ученица' and row['studentId']=='' and 'studentPhoto' not in row


@pytest.mark.parametrize('key',['subjects','customSubject','goal','level','schedule','description'])
def test_only_contact_free_fields_publish(actors,key):
    _,_,api=actors
    value='пишите example@example.invalid'
    data={'subjects':['Физика'],'description':'Подготовка'}
    if key=='customSubject':data['subjects']=[]
    data[key]=[value] if key in ('schedule','subjects') else value
    assert api.call('post','/requests',data).status_code==400
    assert not StudyRequest.objects.exists()


def test_old_private_text_hidden_in_read_model_not_destroyed(actors):
    student,teacher,owner=actors
    value='Справки example@example.invalid'
    row=StudyRequest.objects.create(student=student,subject='Физика',subjects=['Физика'],goal=value,level=value,schedule=[value],description=value,expires_at=timezone.now()+timedelta(days=2))
    assert owner.get_ok('/requests/'+row.pk)['description']==value
    for item in (teacher.get_ok('/requests')[0],teacher.get_ok('/requests/'+row.pk)):
        assert item['description']==item['level']==item['goal']=='Контакт скрыт'
        assert item['schedule']==['Контакт скрыт']
    row.refresh_from_db();assert row.goal==row.description==value


def test_draft_and_expiry_do_not_consume_capacity_and_retry_never_extends_twice(actors,settings,monkeypatch):
    student,teacher,api=actors
    settings.PLUS_PREVIEW=True
    clock=timezone.now();monkeypatch.setattr(timezone,'now',lambda:clock)
    StudyRequest.objects.create(student=student,status='draft',subject='История',subjects=['История'],description='Ещё выбираю',expires_at=clock+timedelta(days=7))
    created=api.post_ok('/requests',{'subject':'Физика','description':'Задача'},201);url='/requests/'+created['id']
    row=StudyRequest.objects.get(pk=created['id'])
    assert row.expires_at==clock+timedelta(days=7)
    clock=row.expires_at
    assert all(item['id']!=row.pk for item in teacher.get_ok('/requests'))
    assert api.get_ok(url)['status']=='expired'
    other=api.post_ok('/requests',{'subject':'Физика','description':'Другая опубликованная задача'},201)
    assert api.call('post',url+'/renew',{}).status_code==409
    api.post_ok('/requests/'+other['id']+'/close')
    assert api.post_ok(url+'/renew')['status']=='open'
    row.refresh_from_db();expected=clock+timedelta(days=7);assert row.expires_at==expected
    assert api.call('post',url+'/renew',{}).status_code==409
    row.refresh_from_db();assert row.expires_at==expected
    assert StudyRequest.objects.filter(student=student,status='draft').count()==1
