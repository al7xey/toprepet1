from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from django.db import OperationalError

from assistant import llm
from chats.journey import mark,report
from chats.models import FirstStudentProduct,ProductVisit,ProductMilestone,ProductContact
from conftest import Api
from tutors.models import Tutor


def actor(role):
    u=get_user_model().objects.create_user(f'{uuid4()}@example.invalid',role=role)
    api=Api();api.force_authenticate(user=u)
    return u,api


@pytest.mark.django_db
def test_four_intents_and_contact_cohorts_never_double_count_or_export_content(settings,monkeypatch):
    settings.PRO_SANDBOX=True
    start=timezone.now(); pupil,client=actor('student'); t,teacher=actor('tutor')
    tutor=Tutor.objects.create(user=t,name='Учебная анкета',status='published',subjects=['Физика'])
    guest=Api()
    tokens={product:str(uuid4()) for product in ('assistant','catalog','request','test')}
    for product,token in tokens.items():
        guest.post_ok('/local-journeys/start',{'product':product,'token':token,'traffic':'community' if product=='assistant' else 'unmarked'},204)
    # Register the earliest known product after login; changing the browser's proposed source cannot replace it.
    client.post_ok('/local-journeys/start',{'product':'catalog','traffic':'ad','token':tokens['assistant']},204)
    assert FirstStudentProduct.objects.get(student=pupil).first_product=='assistant'
    guest.call('post','/local-journeys/start',{'product':'test','traffic':'unknown','token':str(uuid4()),'url':'private'},400)
    guest.call('post','/local-journeys/value',{'token':tokens['test'],'event':'assistant_answer'},400)
    for _ in range(2): guest.post_ok('/local-journeys/value',{'token':tokens['test'],'event':'guest_quiz_result'},204)
    monkeypatch.setattr(llm,'complete',lambda *args,**kwargs:'Синтетическое решение')
    thread=client.post_ok('/assistant/threads',status=201)['thread']['id']
    client.post_ok(f'/assistant/threads/{thread}/messages',{'text':'Как проверить ответ?','journeyToken':tokens['assistant']})
    conversation=client.post_ok('/conversations',{'tutorId':tutor.pk})['id']
    for token,method in [(tokens['assistant'],'profile'),(tokens['test'],'reply')]:
        client.post_ok(f'/conversations/{conversation}/messages',{'text':'Учебная реплика.','journeyToken':token,'contactMethod':method},201)
    teacher.post_ok(f'/conversations/{conversation}/messages',{'text':'Преподаватель ответил.'},201)
    for _ in range(2):
        client.post_ok('/local-journeys/value',{'token':tokens['catalog'],'event':'profile_view'},204)
    now=start+timedelta(days=2)
    data=report(now)
    assert len(data['first_visit_product'])==4 and ProductVisit.objects.count()==4
    assert data['first_visit_product']['assistant']['observed_contacts']==1
    assert data['first_visit_product']['assistant']['first_replies_within_24h']==1
    assert data['first_visit_product']['test']['milestones']=={'guest_quiz_result':1}
    assert data['first_visit_product']['assistant']['milestones']=={'assistant_answer':1}
    assert data['first_visit_product']['catalog']['milestones']=={'profile_view':1}
    assert data['known_student_first_product_and_contact_method']==[{'first_product':'assistant','traffic':'community','contact_method':'profile','dialogs':1}]
    for sensitive in [pupil.email,tutor.pk,conversation,'Учебная реплика','Синтетическое решение',*tokens.values()]:
        assert sensitive not in str(data)
    assert ProductContact.objects.count()==1


@pytest.mark.django_db
def test_expired_visits_unattributed_and_analytics_failure_does_not_break_product(settings,monkeypatch):
    settings.PRO_SANDBOX=True
    token=str(uuid4());guest=Api()
    guest.post_ok('/local-journeys/start',{'product':'request','token':token,'traffic':'unknown'},204)
    ProductVisit.objects.update(started_at=timezone.now()-timedelta(minutes=31))
    mark(token,'request_created')
    assert not ProductMilestone.objects.exists()
    ProductVisit.objects.update(started_at=timezone.now())
    def unavailable(*args,**kwargs): raise OperationalError('synthetic accounting outage')
    monkeypatch.setattr(ProductMilestone.objects,'get_or_create',unavailable)
    mark(token,'request_created')
    assert not ProductMilestone.objects.exists()
    settings.PRO_SANDBOX=False
    assert guest.call('post','/local-journeys/start',{'product':'request','token':token,'traffic':'unknown'}).status_code==404


@pytest.mark.django_db
def test_actual_request_and_complete_quiz_are_counted_without_prior_contacts(settings):
    from learning.study_results import bundled_topics,bundled_quiz_revision
    settings.PRO_SANDBOX=True
    pupil,client=actor('student')
    tokens={p:str(uuid4()) for p in ('request','test')}
    for p,token in tokens.items():
        client.post_ok('/local-journeys/start',{'product':p,'token':token,'traffic':'unmarked'},204)
    client.post_ok('/requests',{'subject':'Физика','description':'Разобрать задачу','journeyToken':tokens['request']},201)
    (key,slug),topic=next(iter(bundled_topics().items()))
    quiz=topic['quiz']
    payload={'answers':[r['correct'] for r in quiz],'revision':bundled_quiz_revision(quiz),'bundled':True,'journeyToken':tokens['test']}
    client.call('post',f'/me/study-results/{key}/{slug}',{**payload,'answers':[]},400)
    for _ in range(2):
        checked=client.post_ok(f'/me/study-results/{key}/{slug}',payload)
        assert checked['score']==checked['total']==len(quiz)
    r=report(timezone.now())
    assert r['unattributed_contacts']==0
    assert r['first_visit_product']['request']['milestones']=={'request_created':1}
    assert r['first_visit_product']['test']['milestones']=={'quiz_result':1}


@pytest.mark.django_db
def test_local_report_readonly_unless_cleanup_explicit(settings):
    from django.core.management import call_command
    from io import StringIO
    settings.PRO_SANDBOX=True
    token=str(uuid4());u,client=actor('student')
    client.post_ok('/local-journeys/start',{'product':'catalog','token':token,'traffic':'search'},204)
    old=timezone.now()-timedelta(days=31)
    ProductVisit.objects.update(started_at=old);FirstStudentProduct.objects.update(first_seen=old)
    call_command('journey_metrics',stdout=StringIO())
    assert ProductVisit.objects.count()==FirstStudentProduct.objects.count()==1
    call_command('journey_metrics','--prune',stdout=StringIO())
    assert not ProductVisit.objects.exists() and not FirstStudentProduct.objects.exists()


@pytest.mark.django_db
def test_two_tutors_replying_to_one_student_do_not_count_as_two_students(settings):
    settings.PRO_SANDBOX=True
    pupil,student=actor('student'); token=str(uuid4())
    student.post_ok('/local-journeys/start',{'product':'catalog','token':token,'traffic':'search'},204)
    for method in ('profile','reply'):
        teacher,tutor_client=actor('tutor');tutor=Tutor.objects.create(user=teacher,status='published',name='Учебный репетитор')
        chat_id=student.post_ok('/conversations',{'tutorId':tutor.pk})['id']
        student.post_ok(f'/conversations/{chat_id}/messages',{'text':'Учебный вопрос','journeyToken':token,'contactMethod':method},201)
        tutor_client.post_ok(f'/conversations/{chat_id}/messages',{'text':'Учебный ответ'},201)
    final=report(timezone.now()+timedelta(hours=25))
    assert final['distinct_students']=={'wrote':1,'wrote_with_at_least_one_mature_pair':1,'received_reply_within_24h_in_mature_pair':1}
    assert final['first_visit_product']['catalog']['first_replies_within_24h']==2
    assert {item['contact_method'] for item in final['known_student_first_product_and_contact_method']}=={'profile','unknown'}
