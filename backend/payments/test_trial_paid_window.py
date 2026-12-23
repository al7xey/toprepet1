"""Sandbox subscription boundaries; no external provider, card, email or payment."""
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Barrier
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.db import connection, connections
from django.utils import timezone

from conftest import Api
from payments.models import Card, PaymentRecord, PreviewSubscriptionOrder, ProAccess, ProReceipt
from payments.pro import tier
from tutors.models import Tutor


def setup_tutor(settings):
    settings.PRO_SANDBOX = True
    user = get_user_model().objects.create_user(str(uuid4()) + '@example.invalid', role='tutor')
    tutor = Tutor.objects.create(user=user, status='published', name='Тест периодов', subjects=['Физика'])
    api = Api()
    api.force_authenticate(user)
    return user, tutor, api


@pytest.mark.django_db
def test_day_two_purchase_preserves_twenty_eight_days_and_second_manual_purchase_extends_only_once(settings, monkeypatch):
    _, tutor, api = setup_tutor(settings)
    start = datetime(2028, 2, 28, 22, 30, tzinfo=UTC)
    when = start
    monkeypatch.setattr(timezone, 'now', lambda: when)
    api.post_ok('/tutor/pro', {'action': 'trial', 'revision': 0})
    when = start + timedelta(days=2)
    path = '/me/preview-orders/pro'
    for number in (1, 2):
        request = dict(action='open', key=str(uuid4()), amount=490, currency='RUB')
        order = api.post_ok(path, request, status=201)
        event = dict(action='confirm', order=order['id'], amount=490, currency='RUB')
        confirmed = api.post_ok(path, event)
        assert api.post_ok(path, event) == confirmed
        account = ProAccess.objects.get(tutor=tutor)
        assert account.paid_until == when + timedelta(days=30 * number)
        assert account.trial_until - account.paid_until == timedelta(days=28)
        assert tier(account, account.paid_until - timedelta(microseconds=1)) == 'paid'
        assert tier(account, account.paid_until) == 'trial'
        assert tier(account, account.trial_until) == 'free'
    assert ProReceipt.objects.count() == PreviewSubscriptionOrder.objects.count() == 2
    assert not Card.objects.exists() and not PaymentRecord.objects.exists()


@pytest.mark.django_db(transaction=True)
def test_concurrent_trial_activation_only_one_period_on_postgresql(settings):
    if connection.vendor != 'postgresql':
        pytest.skip('Needs PostgreSQL row-level locking')
    user, tutor, _ = setup_tutor(settings)
    meet = Barrier(2)
    def activate(_):
        try:
            client = Api()
            client.force_authenticate(get_user_model().objects.get(pk=user.pk))
            meet.wait(timeout=10)
            return client.call('post', '/tutor/pro', {'action': 'trial', 'revision': 0}).status_code
        finally:
            connections.close_all()
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert sorted(pool.map(activate, range(2))) == [200, 409]
    account = ProAccess.objects.get(tutor=tutor)
    assert account.revision == 1 and account.trial_until and account.paid_until is None
    assert not PreviewSubscriptionOrder.objects.exists() and not ProReceipt.objects.exists()
