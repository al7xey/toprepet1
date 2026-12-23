"""Simulated monthly placement checkout. No production provider or lesson funds."""
from calendar import monthrange
from zoneinfo import ZoneInfo

from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.utils import iso
from core.views import TutorAPIView
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response
from tutors.models import TutorPlacement
from tutors.placement import can_receive_new_contacts, simulating_subscription

from .models import PlacementOrder
from .pro import details


def next_month(instant, zone):
    local = instant.astimezone(ZoneInfo(zone))
    year = local.year + int(local.month == 12)
    month = local.month % 12 + 1
    return local.replace(year=year, month=month, day=min(local.day, monthrange(year, month)[1]))


def mock_enabled():
    return simulating_subscription() and settings.PLACEMENT_MOCK_PRICE_RUB > 0


def snapshot(tutor):
    simulation = simulating_subscription()
    term = TutorPlacement.objects.filter(tutor=tutor).first() if simulation else None
    now = timezone.now()
    until = (term.paid_until or term.trial_ends_at) if term else None
    latest = term.orders.order_by('-created_at').first() if term else None
    return {
        **({'pro': details(tutor)} if settings.PRO_SANDBOX else {}),
        'mode': 'simulation' if simulation else 'free',
        'visible': can_receive_new_contacts(tutor, at=now),
        'published': tutor.status == 'published',
        'trialEndsAt': iso(term.trial_ends_at) if term else None,
        'endsAt': iso(until),
        'mockPriceRub': settings.PLACEMENT_MOCK_PRICE_RUB if mock_enabled() and term and tutor.status == 'published' else None,
        'lastOrder': {'id': latest.pk, 'amountRub': latest.amount_rub, 'status': latest.status} if latest else None,
    }


class PlacementView(TutorAPIView):
    def get(self, request):
        return Response(snapshot(my_tutor(request)))


class MockCheckoutView(TutorAPIView):
    @transaction.atomic
    def post(self, request, order_id=None):
        if not mock_enabled():
            raise not_found('Тестовая оплата отключена')
        tutor = my_tutor(request)
        term = TutorPlacement.objects.select_for_update().filter(tutor=tutor).first()
        if not term:
            raise ApiError('Срок размещения ещё не задан', 409, 'placement_not_started')
        if not order_id:
            if tutor.status != 'published':
                raise ApiError('Анкета не опубликована', 409, 'not_published')
            term.orders.get_or_create(status='pending', defaults={'amount_rub': settings.PLACEMENT_MOCK_PRICE_RUB})
        else:
            order = term.orders.filter(pk=order_id).first()
            if order is None:
                raise not_found('Заказ не найден')
            result = request.data.get('status')
            if result not in ('confirmed', 'cancelled'):
                raise ApiError('Укажите результат тестового платежа')
            if order.status == 'pending':
                apply_mock_result(term, order, result, tutor.timezone)
            elif order.status != result:
                raise ApiError('Этот заказ уже завершён', 409, 'order_resolved')
        return Response(snapshot(tutor))


def apply_mock_result(term: TutorPlacement, order: PlacementOrder, result, zone):
    # The parent term is already locked: retries and distinct orders cannot race.
    now = timezone.now()
    if result == 'confirmed':
        start = max(now, term.paid_until or term.trial_ends_at)
        term.paid_until = next_month(start, zone)
        term.save(update_fields=['paid_until'])
    order.status = result
    order.resolved_at = now
    order.save(update_fields=['status', 'resolved_at'])
