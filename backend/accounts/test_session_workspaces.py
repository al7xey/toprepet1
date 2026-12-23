from secrets import token_urlsafe

import pytest
from django.contrib.auth import get_user_model

from conftest import Api
from notifications.service import notify
from tutors.models import Tutor


@pytest.mark.django_db
def test_two_browsers_keep_separate_roles_and_notification_reads(settings):
    settings.PRO_SANDBOX = True
    password = token_urlsafe(32)
    user = get_user_model().objects.create_user('dual@example.invalid', password, role='student',
                                               email_verified=True, name='Синтетический пользователь')
    browser_a, browser_b = Api(), Api()
    for client in (browser_a, browser_b):
        client.post_ok('/auth/login', {'email': user.email, 'password': password})
    assert browser_a.post_ok('/auth/role', {'role': 'tutor'})['role'] == 'tutor'
    assert browser_a.get_ok('/auth/me')['role'] == 'tutor'
    assert browser_b.get_ok('/auth/me')['role'] == 'student'
    assert browser_a.call('patch','/me',{'timezone':'Europe/Moscow'},200).json()['role'] == 'tutor'
    browser_b.call('get', '/tutor/profile', status=403)
    assert browser_a.get_ok('/tutor/profile')['status'] == 'draft'
    tutor_note = notify(user,'system','Для преподавателя','', '/tutor/profile')
    student_note = notify(user,'system','Для ученика','', '/me/requests')
    assert tutor_note.pk in {x['id'] for x in browser_a.get_ok('/me/notifications')}
    assert student_note.pk not in {x['id'] for x in browser_a.get_ok('/me/notifications')}
    browser_a.call('post','/me/notifications/read',{},204)
    assert any(x['id'] == student_note.pk and not x['read'] for x in browser_b.get_ok('/me/notifications'))
    assert browser_b.post_ok('/auth/role', {'role': 'tutor'})['tutorId'] == browser_a.get_ok('/auth/me')['tutorId']
    browser_a.post_ok('/auth/role', {'role': 'student'})
    assert browser_b.get_ok('/auth/me')['role'] == 'tutor'
    browser_a.call('post','/auth/role',{'role':'admin'},403)
    user.refresh_from_db()
    assert user.role == 'student' and Tutor.objects.filter(user=user).count() == 1
    # A fresh explicit login starts in the account's original workspace.
    assert browser_b.post_ok('/auth/login', {'email': user.email, 'password': password})['role'] == 'student'
    assert browser_b.get_ok('/auth/me')['role'] == 'student'
