import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import StringIO
from threading import Barrier, Event
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import connection, connections, transaction
from django.utils import timezone

from accounts.mail import send_verification
from accounts.models import EmailToken, User
from accounts.serializers import SIGNUP_TERMS_VERSION
from conftest import Api

pytestmark = pytest.mark.django_db

PASSWORD = 'Synthetic-mailbox-test-42!'


def new_user(email='learner@example.invalid', **extra):
    return User.objects.create_user(email, PASSWORD, name='Тест', **extra)


def assert_no_proof(user):
    user.refresh_from_db()
    assert user.mailbox_verified_at is None
    assert user.mailbox_proof_digest is None
    assert not user.has_mailbox_proof()


def test_optional_signup_and_login_admit_without_proof(api, settings, mailoutbox):
    settings.EMAIL_VERIFICATION_REQUIRED = False
    response = api.post_ok('/auth/signup', {
        'name': 'Тест', 'role': 'student', 'email': 'learner@example.invalid',
        'password': PASSWORD, 'termsVersion': SIGNUP_TERMS_VERSION,
    }, status=201)
    user = User.objects.get(pk=response['id'])
    assert response['emailVerified']
    assert_no_proof(user)
    api.logout()
    # also exercise the compatibility update on LoginView, with no change to the API
    User.objects.filter(pk=user.pk).update(email_verified=False)
    login = api.login_as(user.email, PASSWORD)
    assert login['emailVerified'] and api.get_ok('/auth/me')['emailVerified']
    assert not any(key.startswith('mailbox') for key in login)
    assert mailoutbox == []
    assert_no_proof(user)


def test_code_marks_proof_only_after_success_and_only_once(api, settings, mailoutbox):
    settings.EMAIL_VERIFICATION_REQUIRED = settings.EMAIL_CONFIGURED = True
    user = new_user()
    api.login_as(user.email, PASSWORD)
    assert api.call('post', '/auth/verify/resend').status_code == 204
    code = mailoutbox[0].body.split('Код подтверждения: ')[1].split()[0]
    wrong_code = f'{(int(code) + 1) % 1_000_000:06d}'
    assert api.call('post', '/auth/verify', {'token': wrong_code}).status_code == 400
    assert_no_proof(user)

    response = api.post_ok('/auth/verify', {'token': code})
    assert response['emailVerified'] and not any(key.startswith('mailbox') for key in response)
    user.refresh_from_db()
    assert user.has_mailbox_proof() and user.mailbox_proof_digest != user.email
    timestamp = user.mailbox_verified_at
    assert api.call('post', '/auth/verify', {'token': code}).status_code == 400
    user.refresh_from_db()
    assert user.mailbox_verified_at == timestamp


def test_stale_delivery_uses_original_recipient_and_needs_new_challenge(api, settings, mailoutbox):
    settings.EMAIL_VERIFICATION_REQUIRED = settings.EMAIL_CONFIGURED = True
    old = new_user('old@example.invalid')
    new = 'new@example.invalid'
    User.objects.filter(pk=old.pk).update(email=new)
    old_code = EmailToken.issue(old, EmailToken.VERIFY, 24)
    send_verification(old, old_code)
    assert mailoutbox[0].to == ['old@example.invalid']
    api.login_as(new, PASSWORD)
    assert api.call('post', '/auth/verify', {'token': old_code}).status_code == 400
    assert_no_proof(old)
    assert not old.email_verified
    assert api.call('post', '/auth/verify/resend').status_code == 204
    assert mailoutbox[-1].to == [new]
    code = mailoutbox[-1].body.split('Код подтверждения: ')[1].split()[0]
    assert api.post_ok('/auth/verify', {'token': code})['emailVerified']
    old.refresh_from_db()
    assert old.has_mailbox_proof()
    User.objects.filter(pk=old.pk).update(email='another@example.invalid')
    old.refresh_from_db()
    assert old.email_verified and not old.has_mailbox_proof()


@pytest.mark.parametrize('expires_or_legacy', ['expired', 'legacy', 'superseded'])
def test_legacy_or_outdated_challenge_never_records_proof(expires_or_legacy):
    user = new_user(email_verified=True)
    code = EmailToken.issue(user, EmailToken.VERIFY, 24)
    if expires_or_legacy == 'legacy':
        user.tokens.update(verify_recipient_digest=None)
    if expires_or_legacy == 'expired':
        user.tokens.update(expires_at=timezone.now() - timedelta(seconds=1))
    if expires_or_legacy == 'superseded':
        EmailToken.issue(user, EmailToken.VERIFY, 24)
    assert EmailToken.verify_code(user, code) is None
    assert_no_proof(user)
    assert user.email_verified


@pytest.mark.parametrize('current_address_matches', [True, False])
def test_link_consumer_records_proof_only_for_bound_address(current_address_matches):
    user = new_user()
    # The current mail template issues codes. Exercise the retained link consumer
    # with a synthetic bound challenge, without adding a link emitter.
    token = 'synthetic-link-fixture'
    EmailToken.objects.create(user=user, kind=EmailToken.VERIFY, token_hash=EmailToken.digest(token),
                              verify_recipient_digest=user.mailbox_address_digest(),
                              expires_at=timezone.now() + timedelta(minutes=5))
    if not current_address_matches:
        User.objects.filter(pk=user.pk).update(email='new@example.invalid')
    response = Api().call('post', '/auth/verify', {'token': token})
    assert response.status_code == (200 if current_address_matches else 400)
    if current_address_matches:
        user.refresh_from_db()
        assert response.json()['emailVerified'] and user.has_mailbox_proof()
    else:
        assert_no_proof(user)
    assert EmailToken.consume(token, EmailToken.VERIFY) is None


def test_password_reset_does_not_count_as_mailbox_confirmation(api):
    user = new_user()
    token = EmailToken.issue(user, EmailToken.RESET, 2)
    assert user.tokens.get().verify_recipient_digest is None
    assert api.call('post', '/auth/password-reset/confirm', {'token': token, 'password': PASSWORD}).status_code == 204
    assert_no_proof(user)


@pytest.mark.django_db(transaction=True)
def test_two_concurrent_submissions_record_one_proof():
    if connection.vendor != 'postgresql':
        pytest.skip('Требуется блокировка строк PostgreSQL')
    user = new_user()
    code = EmailToken.issue(user, EmailToken.VERIFY, 24)
    start = Barrier(2, timeout=5)

    def submit():
        try:
            start.wait()
            return EmailToken.verify_code(user, code) is not None
        finally:
            connections.close_all()

    with ThreadPoolExecutor(max_workers=2) as pool:
        tasks = [pool.submit(submit) for _ in range(2)]
        assert sorted(task.result(timeout=10) for task in tasks) == [False, True]
    user.refresh_from_db()
    assert user.has_mailbox_proof()
    assert user.tokens.get().attempts == 1


@pytest.mark.django_db(transaction=True)
def test_password_change_wins_over_pending_reset_on_another_connection():
    if connection.vendor != 'postgresql':
        pytest.skip('Требуется блокировка строк PostgreSQL')
    user = new_user()
    token = EmailToken.issue(user, EmailToken.RESET, 2)
    owner = Api()
    owner.login_as(user.email, PASSWORD)
    started = Event()
    consume = EmailToken.consume

    def observe_consume(*args):
        started.set()
        return consume(*args)

    def try_reset():
        try:
            return Api().call('post', '/auth/password-reset/confirm', {'token': token, 'password': 'Attempted-recovery-42!'}).status_code
        finally:
            connections.close_all()

    with patch.object(EmailToken, 'consume', side_effect=observe_consume), ThreadPoolExecutor(max_workers=1) as pool:
        # Keep the user's lock until the normal password-change API finishes.
        # The concurrently submitted reset must not win when that lock releases.
        with transaction.atomic():
            User.objects.select_for_update(no_key=True).get(pk=user.pk)
            result = pool.submit(try_reset)
            assert started.wait(timeout=5)
            owner.post_ok('/me/password', {'current': PASSWORD, 'password': 'Changed-by-owner-42!'})
        assert result.result(timeout=10) == 400
    user.refresh_from_db()
    assert user.check_password('Changed-by-owner-42!')


def test_opt_in_editor_report_never_prints_addresses_or_account_ids():
    pending = new_user('editor-pending@example.invalid', role='admin', email_verified=True)
    proved = new_user('editor-done@example.invalid', role='admin')
    assert EmailToken.verify_code(proved, EmailToken.issue(proved, EmailToken.VERIFY, 24))
    new_user('editor-inactive@example.invalid', role='admin', is_active=False)
    new_user('ordinary@example.invalid')

    output = StringIO()
    call_command('mailbox_proof_report', stdout=output)
    assert json.loads(output.getvalue()) == {'activeEditors': 2, 'mailboxProved': 1, 'pendingProof': 1}
    for private in (pending.email, pending.pk, proved.email, proved.pk):
        assert private not in output.getvalue()
    with pytest.raises(CommandError):
        call_command('mailbox_proof_report', check=True, stdout=StringIO())
    assert EmailToken.verify_code(pending, EmailToken.issue(pending, EmailToken.VERIFY, 24))
    call_command('mailbox_proof_report', check=True, stdout=StringIO())
