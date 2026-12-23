from accounts.serializers import SIGNUP_TERMS_VERSION
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier

import pytest
from conftest import Api
from django.core.management import call_command
from django.db import close_old_connections, connection, connections
from django.utils import timezone as clock
from payments.models import PlacementOrder
from payments.placement import next_month

from tutors.models import Tutor, TutorPlacement
from tutors.placement import can_receive_new_contacts

TUTOR = 'ekaterina-morozova'
PROFILE = '/tutors/' + TUTOR
STATUS = '/tutor/placement'
MOCK = STATUS + '/mock'
TRIAL = timedelta(days=30)


@pytest.fixture
def owner(settings, db):
    settings.DEBUG = True
    settings.PLACEMENT_MODE = 'simulation'
    settings.PLACEMENT_MOCK_PRICE_RUB = 100
    call_command('seed_demo', verbosity=0)
    api = Api()
    api.login_as('ekaterina@toprepet.ru')
    return api


def listed():
    return TUTOR in {t['id'] for t in Api().get_ok('/tutors', {'limit': 50})['items']}


def test_trial_and_moderation_are_independent(owner, monkeypatch):
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    term = TutorPlacement.objects.get(tutor_id=TUTOR)
    assert term.trial_ends_at - term.trial_started_at == TRIAL
    owner.post_ok('/tutor/ready', {'minutes': 30})
    assert any(r['tutor']['id'] == TUTOR for r in Api().get_ok('/ready-tutors'))
    monkeypatch.setattr(clock, 'now', lambda: term.trial_ends_at - timedelta(microseconds=1))
    assert listed() and owner.get_ok(STATUS)['visible']
    assert Api().get_ok(PROFILE)['id'] == TUTOR
    monkeypatch.setattr(clock, 'now', lambda: term.trial_ends_at)
    assert not listed() and not owner.get_ok(STATUS)['visible']
    for path in (PROFILE, PROFILE + '/slots', PROFILE + '/materials'):
        Api().call('get', path, status=404)
    owner.call('post', '/tutor/ready', {'minutes': 30}, 400)
    owner.call('post', '/requests/r-3/responses', {'message': 'Помогу с грамматикой', 'price': 1600}, 400)
    assert owner.get_ok('/tutor/profile')['status'] == 'published'
    admin.post_ok('/admin/profiles/' + TUTOR, {'approve': False, 'note': 'Нужна правка'})
    admin.post_ok('/admin/profiles/' + TUTOR, {'approve': True})
    owner.post_ok('/tutor/profile/submit')
    assert TutorPlacement.objects.get(tutor_id=TUTOR).trial_ends_at == term.trial_ends_at
    assert not listed()


def test_visibility_expired_ready_window_and_old_chat(owner, monkeypatch):
    owner.post_ok('/tutor/ready', {'minutes': 30})
    now = clock.now()
    monkeypatch.setattr(clock, 'now', lambda: now)
    TutorPlacement.objects.filter(tutor_id=TUTOR).update(trial_started_at=now - TRIAL, trial_ends_at=now)
    assert not any(r['tutor']['id'] == TUTOR for r in Api().get_ok('/ready-tutors'))
    student = Api()
    student.login_as('olga@mail.ru')
    chat = student.post_ok('/conversations', {'tutorId': TUTOR})
    url = f"/conversations/{chat['id']}/messages"
    student.post_ok(url, {'text': 'Добрый вечер!'}, 201)
    owner.post_ok(url, {'text': 'Здравствуйте!'}, 201)
    newcomer = Api()
    newcomer.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Пётр', 'email': 'new.pupil@example.com', 'password': 'Strong-local-test-42!'}, 201)
    newcomer.call('post', '/conversations', {'tutorId': TUTOR}, 404)


def test_no_trial_reset_on_republication_and_legacy_unchanged(owner):
    tutor = Tutor.objects.get(pk=TUTOR)
    # Simulate a pre-migration account; read and re-submit cannot start the timer.
    tutor.placement.delete()
    assert listed()
    owner.post_ok('/tutor/profile/submit')
    assert owner.get_ok(STATUS)['endsAt'] is None
    owner.call('post', MOCK, {}, 409)
    Tutor.objects.filter(pk=TUTOR).update(status='draft')
    owner.post_ok('/tutor/profile/submit')
    end = owner.get_ok(STATUS)['trialEndsAt']
    assert end and listed()
    Tutor.objects.filter(pk=TUTOR).update(status='draft')
    owner.post_ok('/tutor/profile/submit')
    assert owner.get_ok(STATUS)['trialEndsAt'] == end


def test_mock_renewal_and_expiry(owner, monkeypatch):
    term = TutorPlacement.objects.get(tutor_id=TUTOR)
    cancel = owner.post_ok(MOCK)['lastOrder']
    assert cancel == owner.post_ok(MOCK)['lastOrder']
    owner.post_ok(MOCK + '/' + cancel['id'], {'status': 'cancelled'})
    owner.call('post', MOCK + '/' + cancel['id'], {'status': 'confirmed'}, 409)
    assert owner.get_ok(STATUS)['endsAt'] == owner.get_ok(STATUS)['trialEndsAt']
    monkeypatch.setattr(clock, 'now', lambda: term.trial_ends_at + timedelta(hours=1))
    owner.login_as('ekaterina@toprepet.ru')  # the session need not outlive a 30-day trial
    assert not listed()
    order = owner.post_ok(MOCK, {'amountRub': 1})['lastOrder']
    assert order['amountRub'] == 100
    assert not listed()
    path = MOCK + '/' + order['id']
    owner.call('post', path, {'status': 'other'}, 400)
    paid = owner.post_ok(path, {'status': 'confirmed'})
    assert listed() and paid['visible']
    assert owner.post_ok(path, {'status': 'confirmed'}) == paid
    deadline = next_month(clock.now(), term.tutor.timezone)
    term.refresh_from_db()
    assert term.paid_until == deadline
    monkeypatch.setattr(clock, 'now', lambda: deadline)
    assert not listed()


def test_mock_authorization_and_production_lock(owner, settings):
    order = owner.post_ok(MOCK)['lastOrder']
    path = MOCK + '/' + order['id']
    other = Api()
    other.login_as('olga@mail.ru')
    other.call('get', STATUS, status=403)
    other.call('post', MOCK, {}, 403)
    other.login_as('anna@toprepet.ru')
    other.call('post', path, {'status': 'confirmed'}, 404)
    settings.DEBUG = False
    assert owner.get_ok(STATUS)['mockPriceRub'] is None
    owner.call('post', path, {'status': 'confirmed'}, 404)
    owner.call('post', MOCK, {}, 404)
    assert PlacementOrder.objects.get(pk=order['id']).status == 'pending'


def test_renewal_preserves_trial_and_does_not_override_moderation(owner):
    term = TutorPlacement.objects.get(tutor_id=TUTOR)
    order = owner.post_ok(MOCK)['lastOrder']
    Tutor.objects.filter(pk=TUTOR).update(status='hidden')
    paid = owner.post_ok(MOCK + '/' + order['id'], {'status': 'confirmed'})
    term.refresh_from_db()
    assert term.paid_until == next_month(term.trial_ends_at, term.tutor.timezone)
    assert not paid['visible'] and not can_receive_new_contacts(term.tutor)


def test_month_boundary():
    assert next_month(datetime(2028, 1, 31, tzinfo=UTC), 'UTC') == datetime(2028, 2, 29, tzinfo=UTC)


@pytest.mark.django_db(transaction=True)
def test_duplicate_confirmation_postgres(owner):
    if connection.vendor != 'postgresql':
        pytest.skip('row lock requires PostgreSQL')
    path = MOCK + '/' + owner.post_ok(MOCK)['lastOrder']['id']
    barrier = Barrier(2)

    def pay():
        close_old_connections()
        try:
            client = Api()
            client.cookies.update(owner.cookies)
            barrier.wait(timeout=10)
            return client.post_ok(path, {'status': 'confirmed'})['endsAt']
        finally:
            connections.close_all()

    with ThreadPoolExecutor(2) as pool:
        results = [pool.submit(pay) for _ in range(2)]
        assert results[0].result(timeout=15) == results[1].result(timeout=15)
    term = TutorPlacement.objects.get(tutor_id=TUTOR)
    assert term.paid_until == next_month(term.trial_ends_at, term.tutor.timezone)


def test_profile_version_keeps_public_snapshot(api, settings):
    from accounts.models import User
    from tutors.models import Tutor, ProfileVersion
    from tutors.serializers import profile_json, tutor_json
    settings.PRO_SANDBOX = True
    user = User.objects.create_user('version@example.invalid', 'demo', name='Автор', role='tutor', email_verified=True)
    tutor = Tutor.objects.create(user=user, name='Автор', subjects=['Математика'], status='published', price=1000)
    api.login_as(user.email)
    data = api.call('patch', '/tutor/profile', {'headline': 'Новая версия'})
    assert data.status_code == 200
    tutor.refresh_from_db()
    assert tutor.headline == ''
    assert tutor_json(tutor)['headline'] == ''
    assert profile_json(tutor)['headline'] == 'Новая версия'
    assert ProfileVersion.objects.get(tutor=tutor).state == 'pending'
