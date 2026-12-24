"""Isolated subscription checkout. No card data, money movement, fiscal service or external callbacks."""
from datetime import timedelta
from uuid import UUID, uuid4

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError, not_found
from core.perm import my_tutor, require_role
from core.utils import iso
from core.views import APIView
from learning.models import PracticePlan
from tutors.models import Tutor

from .models import PreviewSubscriptionOrder, ProAccess
from .offers import PRODUCTS
from .preview_sales import require_sales

def new_order(owner, product, key):
    order = PreviewSubscriptionOrder.objects.create(owner=owner, product=product,
        offer_version=PRODUCTS[product][2], days=30, amount=PRODUCTS[product][1], key=key)
    order.history.create(event='opened')
    return order


def boundary(request, product):
    if product not in PRODUCTS or not (settings.PRO_SANDBOX if product == 'pro' else settings.PLUS_PREVIEW):
        raise not_found('Локальная проверка отключена')
    require_role(request, PRODUCTS[product][0])


def public(order):
    if not order:
        return None
    return {'id': str(order.pk), 'product': order.product, 'status': order.status, 'amount': order.amount,
            'currency': order.currency, 'receiptStatus': order.receipt_state, 'until': iso(order.ends_at),
            'receipt': order.receipt_id or None}


def apply_right(owner, product, order, now):
    if product == 'pro':
        # Match the locking order in the tutor controls before reading dates.
        tutor = Tutor.objects.select_for_update().get(user=owner)
        access, _ = ProAccess.objects.select_for_update().get_or_create(tutor=tutor)
        paid, trial = 'paid_until', 'trial_until'
    else:
        access, _ = PracticePlan.objects.select_for_update().get_or_create(student=owner)
        paid, trial = 'paid_end', 'trial_end'
    grant_access(access, paid, trial, order, now)


def grant_access(access, paid, trial, order, now):
    start = max(now, getattr(access, paid) or now)
    term = timedelta(days=order.days)
    until = start + term
    remaining_trial = getattr(access, trial)
    setattr(access, paid, until)
    if remaining_trial and remaining_trial > start:
        setattr(access, trial, remaining_trial + term)
    receipt_data = {'revision':access.revision,'amount':order.amount,'starts_at':start,'ends_at':until}
    if order.product == 'pro':
        receipt_data['product'] = order.offer_version
    receipt = access.receipts.create(**receipt_data)
    access.revision += 1
    access.save(update_fields=[paid, trial, 'revision'])
    order.starts_at, order.ends_at, order.receipt_id = start, until, str(receipt.pk)
    order.effective_from, order.effective_until = start, until
    order.status, order.receipt_state = 'confirmed', 'pending'
    order.history.get_or_create(event='confirmed')


def legacy_confirm(access, owner, product, now):
    """Earlier preview clients sent one synthetic confirmation rather than opening UI first."""
    # Existing endpoints have already locked the access row and checked its exact revision.
    if PreviewSubscriptionOrder.objects.filter(owner=owner, product=product, status='pending').exists():
        raise ApiError('Сначала завершите ранее созданный заказ', 409)
    order = new_order(owner, product, uuid4())
    paid, trial = ('paid_until', 'trial_until') if product == 'pro' else ('paid_end', 'trial_end')
    grant_access(access, paid, trial, order, now)
    order.save()
    return order


class PreviewHistoryView(APIView):
    def get(self, request, product):
        boundary(request, product)
        try:
            page = int(request.query_params.get('page', '1'))
            if not 1 <= page <= 100000:
                raise ValueError
        except ValueError:
            raise ApiError('Неверный номер страницы') from None
        offset = (page - 1) * 15
        rows = list(PreviewSubscriptionOrder.objects.filter(owner=request.user, product=product)
                    .order_by('-created_at', '-pk')[offset:offset + 16])
        return Response({'hasNext': len(rows) > 15, 'items': [
            {**public(order), 'createdAt': iso(order.created_at)} for order in rows[:15]]})


class PreviewOrderView(APIView):
    def get(self, request, product):
        boundary(request, product)
        rows = PreviewSubscriptionOrder.objects.filter(owner=request.user, product=product)
        selected = request.query_params.get('order')
        if selected is not None:
            try:
                item = rows.filter(pk=UUID(selected)).first()
            except ValueError:
                item = None
            if not item:
                raise not_found('Заказ не найден')
            return Response(public(item))
        item = rows.order_by('-created_at', '-pk').first()
        return Response(public(item)) if item else Response(status=204)

    @transaction.atomic
    def post(self, request, product):
        boundary(request, product)
        owner = get_user_model().objects.select_for_update().get(pk=request.user.pk)
        price = PRODUCTS[product][1]
        data, now = request.data, timezone.now()
        action = data.get('action')
        if action == 'open':
            try:
                key = UUID(str(data.get('key')))
            except ValueError:
                raise ApiError('Нужен идентификатор попытки') from None
            prior = PreviewSubscriptionOrder.objects.filter(owner=owner, product=product, key=key).first()
            expected_amount = prior.amount if prior else price
            expected_currency = prior.currency if prior else 'RUB'
            if type(data.get('amount')) is not int or data['amount'] != expected_amount or data.get('currency') != expected_currency:
                raise ApiError('Проверьте стоимость и валюту', 409)
            if prior:
                return Response(public(prior))
            if product == 'pro' and my_tutor(request).status != 'published':
                raise ApiError('Дождитесь одобрения анкеты', 403)
            require_sales(product)
            pending = PreviewSubscriptionOrder.objects.filter(owner=owner, product=product, status='pending').first()
            if pending:
                raise ApiError('Уже открыт другой тестовый заказ. Обновите страницу.', 409)
            order = new_order(owner, product, key)
            return Response(public(order), status=201)
        try:
            order_id = UUID(str(data.get('order')))
        except ValueError:
            raise not_found('Заказ не найден') from None
        order = PreviewSubscriptionOrder.objects.select_for_update().filter(pk=order_id, owner=owner, product=product).first()
        if not order:
            raise not_found('Заказ не найден')
        if action == 'confirm':
            if type(data.get('amount')) is not int or data['amount'] != order.amount or data.get('currency') != order.currency:
                raise ApiError('Сумма или валюта не совпадает с заказом', 409)
            if order.status in ('cancelled', 'refunded'):
                raise ApiError('Закрытый заказ нельзя подтвердить повторно', 409)
            if order.status == 'pending':
                apply_right(owner, product, order, now)
        elif action == 'cancel':
            if order.status not in ('pending', 'cancelled'):
                raise ApiError('Этот заказ нельзя отменить как неоплаченный', 409)
            order.status = 'cancelled'
            order.history.get_or_create(event='cancelled')
        elif action == 'refund':
            if order.status not in ('confirmed', 'refunded'):
                raise ApiError('Можно вернуть только подтверждённый тестовый заказ', 409)
            if data.get('acknowledge') is not True:
                raise ApiError('Подтвердите отзыв остатка тестового периода', 409)
            from .preview_refunds import unused_refund
            unused_refund(owner, order, now)
        elif action in ('receipt-failure', 'receipt-retry'):
            if order.status not in ('confirmed', 'refunded'):
                raise ApiError('Чек появляется после подтверждения заказа', 409)
            # A late error must never undo a successfully delivered preview.
            if order.receipt_state != 'delivered':
                order.receipt_state = 'failed' if action == 'receipt-failure' else 'delivered'
                order.history.get_or_create(event='receipt-'+order.receipt_state)
        else:
            raise ApiError('Неизвестное действие')
        order.save()
        return Response(public(order))
