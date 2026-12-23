from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from chats.models import Conversation
from requests_board.models import StudyRequest,RequestResponse
from tutors.models import Tutor

@pytest.mark.django_db
def test_30_real_responses_visible_in_arrival_order_no_chat_before_choice(settings):
    settings.PRO_SANDBOX=False;settings.DIRECT_LESSON_PAYMENTS=True
    make=get_user_model().objects.create_user
    student=make('student@example.invalid',role='student')
    req=StudyRequest.objects.create(student=student,subject='Физика',subjects=['Физика'],goal='Цель',description='Задача',expires_at=timezone.now()+timedelta(days=4))
    url='/requests/'+req.pk+'/responses'
    expected=[]
    for i in range(30):
        user=make(f't{i}@example.invalid',role='tutor');Tutor.objects.create(user=user,name=f'Преподаватель {i}',status='published',subjects=['Физика'],price=700,durations=[45])
        api=Api();api.force_authenticate(user)
        data={'price':650,'durationMin':45,'message':'Могу помочь.','slots':[]}
        expected.append(api.post_ok(url,data,201)['id'])
    res=api.call('post',url,data);assert res.status_code==409
    owner=Api();owner.force_authenticate(student)
    assert [i['id'] for i in owner.get_ok(url)]==expected
    assert RequestResponse.objects.filter(request=req).count()==30 and not Conversation.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_postgres_simultaneous_same_tutor_replies_are_one_record(settings):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier
    from django.db import connection,connections
    if connection.vendor!='postgresql':pytest.skip('Requires concurrent PostgreSQL transactions')
    settings.PRO_SANDBOX=False
    make=get_user_model().objects.create_user
    student=make('s@example.invalid',role='student')
    owner=make('t@example.invalid',role='tutor');Tutor.objects.create(user=owner,status='published',subjects=['Физика'],durations=[45],price=700)
    req=StudyRequest.objects.create(student=student,subject='Физика',subjects=['Физика'],description='Задача',expires_at=timezone.now()+timedelta(days=3))
    meet=Barrier(2)
    def submit(_):
        try:
            client=Api();client.force_authenticate(get_user_model().objects.get(pk=owner.pk))
            meet.wait(timeout=10)
            return client.call('post','/requests/'+req.pk+'/responses',{'price':600,'durationMin':45,'message':'Могу помочь.','slots':[]}).status_code
        finally:connections.close_all()
    with ThreadPoolExecutor(max_workers=2) as pool:assert sorted(pool.map(submit,range(2)))==[201,409]
    assert RequestResponse.objects.filter(request=req).count()==1 and not Conversation.objects.exists()
