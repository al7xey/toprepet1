"""Public launch: no timer, checkout or fee, even on a previously used stand."""
from accounts.serializers import SIGNUP_TERMS_VERSION
from datetime import timedelta

import pytest
from conftest import Api
from django.core.management import call_command
from django.utils import timezone
from payments.models import PlacementOrder

from tutors.models import Tutor, TutorPlacement

TUTOR = 'ekaterina-morozova'
STATUS = '/tutor/placement'
FREE = {
    'mode': 'free', 'published': True, 'visible': True,
    'trialEndsAt': None, 'endsAt': None, 'mockPriceRub': None, 'lastOrder': None,
}


@pytest.fixture
def launch(settings, db):
    settings.DEBUG = True
    assert settings.PLACEMENT_MODE == 'free'
    # Even old stand settings must not opt users into a timer.
    settings.PLACEMENT_TRIAL_DAYS = 7
    settings.PLACEMENT_MOCK_PRICE_RUB = 100
    settings.DIRECT_LESSON_PAYMENTS = True
    call_command('seed_demo', verbosity=0)
    assert not TutorPlacement.objects.exists()
    return Api()


def test_new_tutor_publishes_without_trial_or_card(launch):
    account = launch.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION,
        'role': 'tutor', 'name': 'Анна', 'email': 'new.teacher@example.com',
        'password': 'Strong-local-test-42!',
    }, 201)
    assert not launch.get_ok(STATUS)['visible']
    launch.call('patch', '/tutor/profile', {
        'about': 'Занимаюсь подготовкой к экзамену', 'subjects': ['Математика'], 'price': 900,
    }, 200)
    launch.call('put', '/tutor/schedule', {
        'days': [{'weekday': 1, 'intervals': [{'from': '10:00', 'to': '14:00'}]}],
    }, 200)
    for _ in range(2):
        launch.post_ok('/tutor/profile/submit')
        assert launch.get_ok(STATUS) == FREE
    assert Api().get_ok('/tutors/' + account['tutorId'])['studentPrice'] == 900
    assert not TutorPlacement.objects.exists()
    launch.call('post', STATUS + '/mock', {}, 404)
    launch.call('put', '/tutor/payout', {}, 404)
    assert not PlacementOrder.objects.exists()


def test_old_expired_tutor_can_chat_and_respond_without_payment(launch):
    now = timezone.now()
    term = TutorPlacement.objects.create(
        tutor_id=TUTOR, trial_started_at=now - timedelta(days=70),
        trial_ends_at=now - timedelta(days=40), paid_until=now - timedelta(days=10),
    )
    pending = term.orders.create(amount_rub=100)
    launch.login_as('ekaterina@toprepet.ru')
    assert launch.get_ok(STATUS) == FREE
    assert TUTOR in {t['id'] for t in Api().get_ok('/tutors', {'limit': 50})['items']}
    assert Api().get_ok('/tutors/' + TUTOR)['id'] == TUTOR
    launch.post_ok('/requests/r-3/responses', {'message': 'Помогу с грамматикой', 'price': 1600}, 201)
    launch.call('post', STATUS + '/mock/' + pending.pk, {'status': 'confirmed'}, 404)
    assert TutorPlacement.objects.get(pk=term.pk).paid_until == term.paid_until
    assert PlacementOrder.objects.get(pk=pending.pk).status == 'pending'

    student = Api()
    student.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION,
        'role': 'student', 'name': 'Пётр', 'email': 'new.pupil@example.com',
        'password': 'Strong-local-test-42!',
    }, 201)
    student.call('post', '/me/cards', {}, 404)
    chat = student.post_ok('/conversations', {'tutorId': TUTOR})
    messages = f"/conversations/{chat['id']}/messages"
    student.post_ok(messages, {'text': 'Добрый вечер!'}, 201)
    launch.post_ok(messages, {'text': 'Здравствуйте!'}, 201)
    Tutor.objects.filter(pk=TUTOR).update(status='hidden')
    assert not launch.get_ok(STATUS)['visible']
    Api().call('get', '/tutors/' + TUTOR, status=404)
    student.post_ok(messages, {'text': 'Спасибо!'}, 201)


def test_running_site_cannot_enable_checkout_even_in_debug(launch, settings):
    launch.login_as('ekaterina@toprepet.ru')
    settings.PLACEMENT_MODE = 'simulation'
    settings.TESTING = False
    assert launch.get_ok(STATUS) == FREE
    launch.call('post', STATUS + '/mock', {}, 404)


def test_saved_card_can_be_removed_without_touching_history(launch):
    launch.login_as('olga@mail.ru')
    history = launch.get_ok('/me/payments')
    assert history
    launch.call('delete', '/me/cards/card-1', status=204)
    assert launch.get_ok('/me/cards') == []
    assert launch.get_ok('/me/payments') == history
    assert not TutorPlacement.objects.exists()


def test_legacy_booking_can_be_confirmed_without_charging(launch):
    launch.login_as('olga@mail.ru')
    history = launch.get_ok('/me/payments')
    payment = launch.get_ok('/lessons/l-2')['payment']
    tutor = Api()
    tutor.login_as('ekaterina@toprepet.ru')
    assert tutor.post_ok('/lessons/l-2/confirm')['status'] == 'confirmed'
    assert launch.get_ok('/lessons/l-2')['payment'] == payment
    assert launch.get_ok('/me/payments') == history


def test_tutor_pause_filters_new_contacts_but_keeps_existing_chat_and_admin_controls(launch):
    from core.models import SecurityEvent

    existing_student = Api()
    existing_student.login_as('olga@mail.ru')
    chat = existing_student.post_ok('/conversations', {'tutorId': TUTOR})
    messages = f"/conversations/{chat['id']}/messages"
    existing_student.post_ok(messages, {'text': 'Добрый вечер!'}, 201)
    launch.login_as('ekaterina@toprepet.ru')
    assert launch.call('put', '/tutor/profile/visibility', {'paused': True}, 200).json() == {'paused': True, 'visible': False}
    assert launch.get_ok('/tutor/profile')['ownerPaused'] is True
    assert launch.get_ok(STATUS)['visible'] is False
    Api().call('get', f'/tutors/{TUTOR}', status=404)
    assert TUTOR not in {t['id'] for t in Api().get_ok('/tutors', {'limit': 50})['items']}
    new_student = Api()
    newcomer = new_student.post_ok('/auth/signup', {
        'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Пётр',
        'email': 'new.pupil@example.com', 'password': 'Strong-local-test-42!',
    }, 201)
    assert newcomer['role'] == 'student'
    new_student.call('post', '/conversations', {'tutorId': TUTOR}, 404)
    existing_student.post_ok(messages, {'text': 'Спасибо за ответ.'}, 201)
    assert launch.call('put', '/tutor/profile/visibility', {'paused': False}, 200).json()['visible'] is True
    Tutor.objects.filter(pk=TUTOR).update(status='hidden')
    assert launch.call('put', '/tutor/profile/visibility', {'paused': False}, 200).json()['visible'] is False
    assert Tutor.objects.get(pk=TUTOR).status == 'hidden'
    assert SecurityEvent.objects.filter(action='tutor.owner_visibility').count() == 2


def test_old_payment_entries_never_create_active_balances_or_new_cards(launch):
    from lessons import jobs
    from lessons.models import Lesson
    from payments.models import PaymentRecord

    launch.login_as('ekaterina@toprepet.ru')
    archived = launch.get_ok('/tutor/finance')
    assert archived['archiveOnly'] is True
    assert (archived['available'], archived['pending'], archived['paidThisMonth']) == (0, 0, 0)
    assert archived['entries']  # Old records haven't been removed.
    launch.call('put', '/tutor/payout', {}, 404)
    states = dict(Lesson.objects.values_list('pk', 'payment'))
    history = list(PaymentRecord.objects.values_list('pk', 'kind'))
    assert jobs.pay_out(timezone.now() + timedelta(days=30)) == 0
    assert dict(Lesson.objects.values_list('pk', 'payment')) == states
    assert list(PaymentRecord.objects.values_list('pk', 'kind')) == history
