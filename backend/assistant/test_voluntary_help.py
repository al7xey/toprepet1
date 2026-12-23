from uuid import uuid4
import pytest
from django.contrib.auth import get_user_model
from assistant import llm
from assistant.models import AssistantThread
from chats.models import Conversation
from requests_board.models import StudyRequest
from conftest import Api


def pupil():
    user=get_user_model().objects.create_user(f'{uuid4()}@example.invalid',role='student',email_verified=True)
    client=Api();client.force_authenticate(user=user)
    return client


@pytest.mark.django_db
def test_only_request_after_two_answers_offers_help_and_refusal_survives_reopen(monkeypatch):
    calls=[]
    def explain(*args,**kwargs):
        calls.append(1)
        return 'Синтетический разбор с проверкой.'
    monkeypatch.setattr(llm,'complete',explain)
    student,other=pupil(),pupil()
    t=student.post_ok('/assistant/threads',status=201)['thread']['id']
    thread=f'/assistant/threads/{t}'
    help_url=thread+'/study-help'
    assert student.post_ok(help_url,{'action':'not_understood'})['status']=='idle'
    for i in range(2):
        result=student.post_ok(thread+'/messages',{'text':'Как сложить дроби? '+str(i)})
        assert result['messages'][-1]['completedExplanation']
        assert result['thread']['humanHelp']=='idle'
    other.call('post',help_url,{'action':'not_understood'},404)
    assert student.post_ok(help_url,{'action':'not_understood'})['status']=='offered'
    assert student.post_ok(help_url,{'action':'decline'})['status']=='declined'
    assert student.get_ok(thread)['thread']['humanHelp']=='declined'
    assert student.post_ok(help_url,{'action':'not_understood'})['status']=='declined'
    assert student.post_ok(thread+'/messages',{'text':'Покажи другой пример.'})['messages'][-1]['text']=='Синтетический разбор с проверкой.'
    assert len(calls)==3
    assert not Conversation.objects.exists() and not StudyRequest.objects.exists()
    fresh=student.post_ok('/assistant/threads',status=201)['thread']['id']
    assert AssistantThread.objects.get(pk=fresh).human_help=='idle'


@pytest.mark.django_db
def test_only_explicit_topic_labels_are_saved_and_not_shared_with_another_user():
    from assistant.models import DifficultTopic
    a,b=pupil(),pupil()
    a.call('post','/assistant/study-topics',{'title':'Моя тема','transcript':'не хранить'},400)
    private=a.post_ok('/assistant/study-topics',{'title':'  Системы   уравнений '},201)
    assert set(private)=={'id','title'} and private['title']=='Системы уравнений'
    assert a.post_ok('/assistant/study-topics',{'title':'СИСТЕМЫ УРАВНЕНИЙ'})==private
    assert a.get_ok('/assistant/study-topics')==[private] and b.get_ok('/assistant/study-topics')==[]
    b.call('delete','/assistant/study-topics/'+private['id'],status=404)
    a.call('post','/assistant/study-topics',{'title':'x'*101},400)
    assert DifficultTopic.objects.count()==1 and not AssistantThread.objects.exists()
    a.call('delete','/assistant/study-topics/'+private['id'],status=204)
    assert a.get_ok('/assistant/study-topics')==[]
