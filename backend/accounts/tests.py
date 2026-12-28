from accounts.serializers import SIGNUP_TERMS_VERSION
import pytest
from django.core import mail

from accounts.models import User
from conftest import Api


@pytest.fixture(autouse=True)
def verification_mode(settings):
    settings.EMAIL_VERIFICATION_REQUIRED = True


def test_signup_without_code_is_immediately_usable(api, settings):
    settings.EMAIL_VERIFICATION_REQUIRED = False
    response = signup(api)
    assert response.status_code == 201
    assert response.json()['emailVerified'] is True
    assert api.get_ok('/auth/me')['emailVerified'] is True
    assert len(mail.outbox) == 0
    assert api.call('get', '/me/lessons').status_code == 200


def signup(api, **kw):
    body = {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Ольга', 'email': 'olga.test@mail.ru', 'password': 'Strong-local-test-42!', **kw}
    return api.call('post', '/auth/signup', body)


def test_signup_logs_in_and_sends_verification(api):
    response = signup(api)
    assert response.status_code == 201
    assert response.json() == {'id': response.json()['id'], 'role': 'student', 'name': 'Ольга', 'email': 'olga.test@mail.ru', 'emailVerified': False, 'timezone': 'Europe/Moscow', 'onboarded': False, 'photo': None, 'notifications': {'lessons': True, 'messages': True, 'reminders': True}}
    assert api.get_ok('/auth/me')['email'] == 'olga.test@mail.ru'
    assert len(mail.outbox) == 1 and 'Код подтверждения: ' in mail.outbox[0].body


@pytest.mark.parametrize('role', ['student', 'tutor'])
def test_signup_with_mandatory_verification_can_retry_after_mail_is_configured(api, settings, role):
    settings.EMAIL_CONFIGURED = False
    response = signup(api, role=role)
    assert response.status_code == 503
    assert response.json()['code'] == 'mail_unavailable'
    assert not User.objects.filter(email='olga.test@mail.ru').exists()

    settings.EMAIL_CONFIGURED = True
    assert signup(api, role=role).status_code == 201
    assert len(mail.outbox) == 1


def test_signup_rejects_duplicate_and_empty_password_but_not_short_one(api):
    signup(api)
    assert signup(api).status_code == 409
    other = Api()
    assert signup(other, email='x@mail.ru', password='').status_code == 400
    assert signup(other, email='y@mail.ru', password='qwe9').status_code in (200, 201)


def test_login_errors_do_not_reveal_which_field_is_wrong(api):
    signup(api)
    api.logout()
    wrong_pass = api.call('post', '/auth/login', {'email': 'olga.test@mail.ru', 'password': 'nope'})
    unknown = api.call('post', '/auth/login', {'email': 'nobody@mail.ru', 'password': 'Strong-local-test-42!'})
    assert wrong_pass.status_code == unknown.status_code == 400
    assert wrong_pass.json()['message'] == unknown.json()['message'] == 'Неверная почта или пароль'
    assert api.call('get', '/auth/me').status_code == 401


def test_login_email_is_case_insensitive_and_logout_clears_session(api):
    signup(api)
    api.logout()
    assert api.call('post', '/auth/login', {'email': ' Olga.Test@Mail.ru ', 'password': 'Strong-local-test-42!'}).status_code == 200
    assert api.call('post', '/auth/logout').status_code == 204
    assert api.call('get', '/auth/me').status_code == 401


def test_verify_email_is_one_time(api):
    signup(api)
    token = mail.outbox[0].body.split('Код подтверждения: ')[1].split()[0]
    assert api.post_ok('/auth/verify', {'token': token})['emailVerified'] is True
    assert api.call('post', '/auth/verify', {'token': token}).status_code == 400
    assert api.call('post', '/auth/verify', {'token': ''}).status_code == 400


def test_password_reset_same_answer_and_works_once(api):
    signup(api)
    mail.outbox.clear()
    assert api.call('post', '/auth/password-reset', {'email': 'ghost@mail.ru'}).status_code == 204
    assert mail.outbox == []
    assert api.call('post', '/auth/password-reset', {'email': 'olga.test@mail.ru'}).status_code == 204
    token = mail.outbox[0].body.split('token=')[1].split()[0]
    assert api.call('post', '/auth/password-reset/confirm', {'token': token, 'password': 'newpassword1'}).status_code == 204
    assert api.call('post', '/auth/password-reset/confirm', {'token': token, 'password': 'another12345'}).status_code == 400
    api.logout()
    assert api.call('post', '/auth/login', {'email': 'olga.test@mail.ru', 'password': 'newpassword1'}).status_code == 200


def test_password_change_invalidates_earlier_reset_but_not_verification(api):
    assert signup(api).status_code == 201
    verification_code = mail.outbox[0].body.split('Код подтверждения: ')[1].split()[0]
    email = 'olga.test@mail.ru'
    recovery = Api()
    assert recovery.call('post', '/auth/password-reset', {'email': email}).status_code == 204
    old_token = mail.outbox[-1].body.split('token=')[1].split()[0]
    other_session = Api()
    other_session.login_as(email, 'Strong-local-test-42!')
    assert api.post_ok('/me/password', {'current': 'Strong-local-test-42!', 'password': 'newpassword1'}) == {'ok': True}
    assert api.get_ok('/auth/me')['email'] == email
    assert other_session.call('get', '/auth/me').status_code == 401
    rejected = recovery.call('post', '/auth/password-reset/confirm', {'token': old_token, 'password': 'another12345'})
    assert rejected.status_code == 400
    assert rejected.json()['code'] == 'token'
    assert api.post_ok('/auth/verify', {'token': verification_code})['emailVerified'] is True
    assert recovery.call('post', '/auth/password-reset', {'email': email}).status_code == 204
    fresh_token = mail.outbox[-1].body.split('token=')[1].split()[0]
    assert recovery.call('post', '/auth/password-reset/confirm', {'token': fresh_token, 'password': 'another12345'}).status_code == 204
    assert api.call('get', '/auth/me').status_code == 401
    assert recovery.call('post', '/auth/login', {'email': email, 'password': 'another12345'}).status_code == 200


def test_onboarding_and_update_me(api):
    signup(api)
    assert api.post_ok('/auth/me' if False else '/me/onboarding', {'forWhom': 'child', 'subjects': ['Математика'], 'goal': 'ОГЭ'})['onboarded'] is True
    patched = api.call('patch', '/me', {'name': 'Ольга П.', 'timezone': 'Asia/Yekaterinburg'}, 200).json()
    assert patched['name'] == 'Ольга П.' and patched['timezone'] == 'Asia/Yekaterinburg'
    assert api.call('patch', '/me', {'timezone': 'Mars/Base'}).status_code == 400


def test_foreign_origin_is_rejected_and_forms_are_not_accepted(api):
    api.credentials()
    evil = Api(HTTP_ORIGIN='https://evil.example')
    assert evil.call('post', '/auth/login', {'email': 'a@b.ru', 'password': 'x'}).status_code == 403
    assert api.post('/auth/login', 'email=a@b.ru&password=x', content_type='application/x-www-form-urlencoded').status_code == 415


def test_tutor_signup_creates_draft_profile(api):
    resp = signup(api, role='tutor', email='tutor.test@mail.ru')
    data = resp.json()
    assert data['role'] == 'tutor' and data['tutorId']
    user = User.objects.get(email='tutor.test@mail.ru')
    assert user.tutor.status == 'draft' and len(user.tutor.week) == 7


def test_yandex_is_not_configured_yet(api):
    assert api.call('post', '/auth/yandex').status_code == 501


def test_change_password_needs_the_current_one_and_keeps_the_session(api):
    signup(api)
    assert api.call('post', '/me/password', {'current': 'wrong-one', 'password': 'newpassword1'}).status_code == 400
    assert api.call('post', '/me/password', {'current': 'Strong-local-test-42!', 'password': ''}).status_code == 400
    api.post_ok('/me/password', {'current': 'Strong-local-test-42!', 'password': 'newpassword1'})
    assert api.get_ok('/me')['email'] == 'olga.test@mail.ru'  # сессия осталась
    other = Api()
    assert other.call('post', '/auth/login', {'email': 'olga.test@mail.ru', 'password': 'newpassword1'}).status_code == 200


def test_notification_settings_are_saved_and_unknown_keys_ignored(api):
    signup(api)
    me = api.call('patch', '/me', {'notifications': {'messages': False, 'unknown': True}}, 200).json()
    assert me['notifications'] == {'lessons': True, 'messages': False, 'reminders': True}


def test_profile_photo_upload(api, settings, tmp_path):
    import io

    from django.core.files.uploadedfile import SimpleUploadedFile
    from PIL import Image
    settings.MEDIA_ROOT = tmp_path
    signup(api)
    buf = io.BytesIO()
    Image.new('RGB', (8, 8), 'blue').save(buf, 'PNG')
    ok = api.post('/me/photo', {'file': SimpleUploadedFile('a.png', buf.getvalue(), 'image/png')}, format='multipart')
    assert ok.status_code == 200 and ok.json()['photo'].endswith('.png')
    bad = api.post('/me/photo', {'file': SimpleUploadedFile('a.png', b'not an image', 'image/png')}, format='multipart')
    assert bad.status_code == 400


def test_verification_code_locks_after_five_wrong_attempts(api):
    from accounts.models import EmailToken
    signup(api)
    code = mail.outbox[-1].body.split('Код подтверждения: ')[1].split()[0]
    wrong = '000000' if code != '000000' else '111111'
    for _ in range(5):
        assert api.call('post', '/auth/verify', {'token': wrong}).status_code == 400
    assert api.call('post', '/auth/verify', {'token': code}).status_code == 400
    assert EmailToken.objects.get(user__email='olga.test@mail.ru', kind='verify').attempts == 5


def test_code_is_scoped_to_the_signed_in_user(api):
    from unittest.mock import patch
    other = Api()
    with patch('accounts.models.secrets.randbelow', side_effect=[123456, 654321]):
        signup(api)
        code = mail.outbox[-1].body.split('Код подтверждения: ')[1].split()[0]
        signup(other, email='other@example.invalid')
    assert other.call('post', '/auth/verify', {'token': code}).status_code == 400
    assert api.post_ok('/auth/verify', {'token': code})['emailVerified']


def test_expired_code_cannot_verify_and_resend_replaces_it(api):
    from datetime import timedelta
    from django.utils import timezone
    from accounts.models import EmailToken
    signup(api)
    code = mail.outbox[-1].body.split('Код подтверждения: ')[1].split()[0]
    EmailToken.objects.filter(kind='verify').update(expires_at=timezone.now() - timedelta(seconds=1))
    assert api.call('post', '/auth/verify', {'token': code}).status_code == 400
    assert api.call('post', '/auth/verify/resend').status_code == 204
    replacement = mail.outbox[-1].body.split('Код подтверждения: ')[1].split()[0]
    assert replacement != code
    assert api.call('post', '/auth/verify', {'token': code}).status_code == 400
    assert api.post_ok('/auth/verify', {'token': replacement})['emailVerified']


def test_code_preserves_leading_zeros_and_requires_a_session(api):
    from unittest.mock import patch
    with patch('accounts.models.secrets.randbelow', return_value=42):
        signup(api)
    assert 'Код подтверждения: 000042' in mail.outbox[-1].body
    assert Api().call('post', '/auth/verify', {'token': '000042'}).status_code == 401
    assert api.post_ok('/auth/verify', {'token': '000042'})['emailVerified']


@pytest.mark.parametrize('length', [128, 129, 1024])
def test_signup_password_length_also_works_for_login_and_change(api, settings, length):
    settings.EMAIL_VERIFICATION_REQUIRED = False
    password = 'Good-local42!' + 'x' * (length - len('Good-local42!'))
    assert signup(api, password=password).status_code == 201
    api.logout()
    assert api.call('post', '/auth/login', {'email': 'olga.test@mail.ru', 'password': password}).status_code == 200
    assert api.call('post', '/me/password', {'current': password, 'password': 'Another-local-test-41!'}).status_code == 200


def test_overlong_password_is_rejected_by_signup_change_and_reset(api, settings):
    settings.EMAIL_VERIFICATION_REQUIRED = False
    password = 'a' * 1025
    assert signup(api, password=password).status_code == 400
    assert not User.objects.filter(email='olga.test@mail.ru').exists()
    assert signup(api).status_code == 201
    assert api.call('post', '/me/password', {'current': 'Strong-local-test-42!', 'password': password}).status_code == 400
    assert api.call('post', '/auth/password-reset/confirm', {'token': 'unused', 'password': password}).status_code == 400


@pytest.mark.parametrize('role', ['student', 'tutor'])
def test_signup_requires_and_records_current_terms_without_analytics(api, settings, role):
    from core.models import SecurityEvent

    settings.EMAIL_VERIFICATION_REQUIRED = False
    data = {'role': role, 'name': 'Пользователь', 'email': 'terms@example.invalid', 'password': 'Strong-local-test-41!'}
    assert api.call('post', '/auth/signup', data).status_code == 400
    assert api.call('post', '/auth/signup', {**data, 'termsVersion': 'obsolete'}).status_code == 400
    assert not User.objects.filter(email=data['email']).exists()
    assert api.call('post', '/auth/signup', {**data, 'termsVersion': SIGNUP_TERMS_VERSION}).status_code == 201
    user = User.objects.get(email=data['email'])
    receipt = SecurityEvent.objects.get(actor=user, action='account.signup_terms')
    assert receipt.object_id == user.pk
    assert receipt.outcome == SIGNUP_TERMS_VERSION
    assert receipt.at >= user.date_joined


@pytest.mark.parametrize('role', ['student', 'tutor'])
def test_private_copy_and_deletion_intake_require_password_and_current_account(api, settings, role):
    from io import StringIO
    from django.core.management import call_command
    from core.models import SecurityEvent

    password = 'Strong-local-test-42!'
    settings.EMAIL_VERIFICATION_REQUIRED = False
    assert api.call('post', '/me/data/export', {'password': password}).status_code in (401, 403)
    assert signup(api, role=role).status_code == 201
    user = User.objects.get(email='olga.test@mail.ru')
    user.onboarding = {'forWhom': 'Для себя', 'subjects': ['Математика'], 'goal': 'ОГЭ', 'other': 'not portable'}
    user.onboarded = True
    user.save(update_fields=['onboarding', 'onboarded'])
    User.objects.create_user('other-learner@example.invalid', password, name='Другой ученик')
    assert api.call('post', '/me/data/delete-request', {'password': 'wrong'}).status_code == 400
    assert SecurityEvent.objects.filter(action='account.delete_request').count() == 0
    response = api.call('post', '/me/data/export', {'password': password}, status=200)
    assert response['Cache-Control'] == 'no-store'
    assert response.json()['account']['email'] == user.email
    assert response.json()['onboarding'] == {'forWhom': 'Для себя', 'subjects': ['Математика'], 'goal': 'ОГЭ'}
    for forbidden in ('password', 'other-learner@example.invalid', 'not portable', user.password):
        assert forbidden.encode() not in response.content
    first = api.post_ok('/me/data/delete-request', {'password': password})
    assert api.post_ok('/me/data/delete-request', {'password': password}) == first
    assert first['status'] == 'pending'
    assert User.objects.filter(pk=user.pk, is_active=True).exists()
    listing = StringIO()
    call_command('list_account_deletion_requests', stdout=listing)
    assert first['requestId'] in listing.getvalue() and user.email not in listing.getvalue()


@pytest.mark.parametrize('role', ['student', 'tutor'])
def test_account_deletion_receipt_can_only_be_recovered_by_the_signed_in_owner(api, client_factory, settings, role):
    from core.models import SecurityEvent

    route = '/me/data/delete-request'
    settings.EMAIL_VERIFICATION_REQUIRED = False
    assert api.call('get', route).status_code in (401, 403)
    assert signup(api, role=role).status_code == 201
    empty = api.call('get', route, status=200)
    assert empty.json() == {'request': None}
    assert empty['Cache-Control'] == 'no-store'
    assert not SecurityEvent.objects.filter(action='account.delete_request').exists()
    assert api.call('get', '/me/data/export').status_code == 405

    password = 'Strong-local-test-42!'
    first = api.post_ok(route, {'password': password})
    api.post_ok('/auth/logout', status=204)
    assert api.call('get', route).status_code in (401, 403)
    api.login_as('olga.test@mail.ru', password)
    restored = api.call('get', route, status=200)
    assert restored.json() == {'request': first}
    assert restored['Cache-Control'] == 'no-store'

    other_user = User.objects.create_user('other-learner@example.invalid', password, name='Другой ученик', role=role)
    other = client_factory()
    other.force_authenticate(user=other_user)
    assert other.get_ok(route, {'requestId': first['requestId']}) == {'request': None}
    assert SecurityEvent.objects.filter(action='account.delete_request').count() == 1

    admin = User.objects.create_user('admin-privacy@example.invalid', password, name='Администратор', role='admin')
    other.force_authenticate(user=admin)
    assert other.call('get', route).status_code == 403


@pytest.mark.parametrize(('password', 'message'), [
    ('12345678901234567', 'Пароль не может состоять только из цифр.'),
    ('Password123', 'Этот пароль слишком распространён. Выберите другой.'),
])
def test_signup_explains_configured_password_validators_in_russian(api, password, message):
    response = signup(api, password=password)
    assert response.status_code == 400
    assert response.json() == {'message': message, 'code': 'invalid_password'}
    assert not mail.outbox
    assert not User.objects.filter(email='olga.test@mail.ru').exists()


def test_onboarding_retains_subject_limit_with_russian_error_and_allows_correction(api):
    assert signup(api).status_code == 201
    token = mail.outbox[0].body.split('Код подтверждения: ')[1].split()[0]
    api.post_ok('/auth/verify', {'token': token})
    subjects = [f'Предмет {i}' for i in range(13)]
    response = api.call('post', '/me/onboarding', {'subjects': subjects})
    assert response.status_code == 400
    assert response.json()['message'] == 'Можно выбрать не больше 12 предметов.'
    assert not api.get_ok('/auth/me')['onboarded']
    assert api.post_ok('/me/onboarding', {'subjects': subjects[:12]})['onboarded']
    assert User.objects.get(email='olga.test@mail.ru').onboarding['subjects'] == subjects[:12]


def test_switch_roles_preserves_public_profile_and_blocks_self_chat(api, settings):
    from tutors.models import Tutor
    from tutors.placement import visible_tutors
    settings.PRO_SANDBOX = True
    user = User.objects.create_user('roles@example.invalid', 'demo', name='Алексей', email_verified=True)
    api.login_as(user.email)
    path = '/auth/role'
    assert api.post_ok(path, {'role': 'tutor'})['role'] == 'tutor'
    tutor = Tutor.objects.get(user=user)
    assert tutor.status == 'draft'
    Tutor.objects.filter(pk=tutor.pk).update(status='published')
    assert api.post_ok(path, {'role': 'student'})['role'] == 'student'
    assert visible_tutors().filter(pk=tutor.pk).exists()
    assert api.call('post', '/conversations', {'tutorId': tutor.pk}).status_code == 404
    assert api.post_ok(path, {'role': 'tutor'})['tutorId'] == tutor.pk
    assert Tutor.objects.filter(user=user).count() == 1
    assert api.call('post', path, {'role': 'admin'}).status_code == 403
    settings.PRO_SANDBOX = False
    assert api.call('post', path, {'role': 'student'}).status_code == 404
