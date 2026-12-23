from datetime import timedelta

import pytest
from django.utils import timezone
from chats.models import ChatAppointment,Conversation,Message
from lessons.models import Lesson
from payments.models import PaymentRecord
from payments.test_preview_orders import identity


def fixture():
    s,student=identity('student'); t,teacher=identity('tutor')
    profile=t.tutor
    profile.week=[{'weekday':day,'intervals':[{'from':'09:00','to':'16:00'}]} for day in range(1,8)]
    profile.durations=[45,90];profile.price=1200;profile.lesson_format='both';profile.save()
    chat=Conversation.objects.create(tutor=profile,student=s)
    return profile,student,teacher,chat,'/conversations/'+chat.pk+'/appointment'

def proposal(client,url,revision=0,index=0):
    result=client.get_ok(url+'?minutes=90')
    return {'action':'propose','revision':revision,'subject':'Физика','minutes':90,
            'start':result['slots'][index],'price':1800,'format':'online'}


@pytest.mark.django_db
def test_bilateral_versions_peer_only_price_90_minutes_and_no_money(settings):
    settings.DIRECT_LESSON_PAYMENTS=True
    tutor,student,teacher,chat,url=fixture()
    _,foreign=identity('student');_,admin=identity('admin')
    assert foreign.call('get',url).status_code==404
    assert admin.call('get',url).status_code==403
    assert teacher.call('get',url).status_code==404
    first=proposal(student,url)
    got=student.post_ok(url,first)['offer']
    assert got['mine'] and got['price']==1800 and got['status']=='pending' and not Lesson.objects.exists()
    assert student.call('post',url,{'action':'accept','revision':1}).status_code==403
    chat.refresh_from_db();assert chat.unread_tutor==1
    alternative=proposal(teacher,url,1,1)
    assert teacher.post_ok(url,alternative)['offer']['revision']==2
    assert student.call('post',url,{'action':'accept','revision':1}).status_code==409
    assert foreign.call('post',url,{'action':'accept','revision':2}).status_code==404
    tutor.price=2000;tutor.save(update_fields=['price'])
    stale=student.call('post',url,{'action':'accept','revision':2})
    assert stale.status_code==409 and stale.json()['code']=='price_changed' and not Lesson.objects.exists()
    assert student.call('post',url,{**alternative,'revision':2}).status_code==409
    current={**alternative,'revision':2,'price':3000,'format':'in_person'}
    student.post_ok(url,current)
    accepted=teacher.post_ok(url,{'action':'accept','revision':3})['offer']
    assert accepted['lesson'] and accepted['price']==3000 and accepted['status']=='accepted'
    assert teacher.post_ok(url,{'action':'accept','revision':3})['offer']['lesson']==accepted['lesson']
    lesson=Lesson.objects.get()
    assert student.get_ok('/lessons/'+str(lesson.pk))['agreedFormat']=='in_person'
    assert lesson.duration_min==90 and lesson.price==3000 and lesson.status=='confirmed' and not PaymentRecord.objects.exists()
    assert Message.objects.filter(conversation=chat,kind='event',text__contains='Запись подтверждена').count()==1


@pytest.mark.django_db
def test_taken_and_blocked_offers_do_not_make_a_lesson_and_decline_is_repeatable(settings):
    settings.DIRECT_LESSON_PAYMENTS=True
    profile,s,t,c,url=fixture()
    send=proposal(s,url)
    s.post_ok(url,send)
    assert t.post_ok(url,{'action':'decline','revision':1})['offer']['status']=='declined'
    assert t.post_ok(url,{'action':'decline','revision':1})['offer']['status']=='declined'
    assert t.call('post',url,{'action':'accept','revision':1}).status_code==409
    t.post_ok(url,{**send,'revision':1})
    other,outsider=identity('student')
    outsider.post_ok('/bookings',{'tutorId':profile.pk,'kind':'regular','subject':'Физика','durationMin':90,'start':send['start'],'expectedPrice':1800},status=201)
    assert s.call('post',url,{'action':'accept','revision':2}).json()['code']=='slot_taken'
    assert send['start'] not in s.get_ok(url+'?minutes=90')['slots']
    c.blocked=True;c.save(update_fields=['blocked'])
    assert s.call('post',url,{'action':'accept','revision':2}).status_code==403
    assert s.get_ok(url)['options'] is None and Lesson.objects.count()==1
    assert ChatAppointment.objects.get().status=='pending'
