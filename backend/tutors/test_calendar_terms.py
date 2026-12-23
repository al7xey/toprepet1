from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from conftest import Api
from lessons.models import Lesson
from tutors.models import Tutor


@pytest.mark.django_db
def test_hourly_comparison_is_not_a_schedule_or_permission_for_an_hour_lesson(settings):
    settings.DIRECT_LESSON_PAYMENTS = True
    week = [{'weekday':n, 'intervals':[{'from':'09:00','to':'18:00'}]} for n in range(1,8)]
    a = Tutor.objects.create(user=get_user_model().objects.create_user('t1@example.invalid',role='tutor'),name='45 минут',status='published',week=week,price=1200,durations=[45],intro_minutes=20)
    b = Tutor.objects.create(user=get_user_model().objects.create_user('t2@example.invalid',role='tutor'),name='60 минут',status='published',week=week,price=1100,durations=[60])
    public = Api()
    assert [r['id'] for r in public.get_ok('/tutors',{'sort':'price_asc'})['items']] == [b.pk,a.pk]
    assert [r['id'] for r in public.get_ok('/tutors',{'sort':'price_desc'})['items']] == [a.pk,b.pk]
    url=f'/tutors/{a.pk}/slots'
    params={'from':(timezone.now()+timedelta(days=1)).isoformat(),'days':2}
    assert public.get_ok(url,{**params,'durationMin':45})
    assert not public.get_ok(url,{**params,'durationMin':60})
    assert not public.get_ok(url,{**params,'durationMin':20})
    assert public.get_ok(url,{**params,'durationMin':20,'kind':'intro'})
    assert not public.get_ok(url,{**params,'durationMin':45,'kind':'intro'})
    student=get_user_model().objects.create_user('one@example.invalid',role='student')
    other=get_user_model().objects.create_user('two@example.invalid',role='student')
    lesson=Lesson.objects.create(kind='regular',student=student,tutor=a,subject='Тест',duration_min=60,start=timezone.now()+timedelta(days=5),status='confirmed')
    original={**params,'durationMin':60,'lessonId':lesson.pk}
    assert not public.get_ok(url,original)
    stranger=Api();stranger.force_authenticate(other)
    assert not stranger.get_ok(url,original)
    owner=Api();owner.force_authenticate(student)
    assert owner.get_ok(url,original)
    assert not owner.get_ok(url,{**original,'durationMin':45})


@pytest.mark.django_db
def test_draft_calendar_and_profile_follow_current_workspace_not_original_role():
    create=get_user_model().objects.create_user
    owner=create('owner@example.invalid',role='tutor')
    tutor=Tutor.objects.create(user=owner,name='Черновик')
    client=Api()
    url=f'/tutors/{tutor.pk}'
    for role,expected in [('student',404),('tutor',200)]:
        owner._session_role=role
        client.force_authenticate(owner)
        client.call('get',url,status=expected)
        client.call('get',url+'/slots',{'durationMin':60},expected)
    other=create('other@example.invalid',role='tutor')
    client.force_authenticate(other)
    client.call('get',url,status=404)
    moderator=create('admin@example.invalid',role='admin')
    client.force_authenticate(moderator)
    client.call('get',url,status=200)
