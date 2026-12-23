"""Local checkout only. Production never grants rights from sandbox receipts."""
from datetime import date, timedelta
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework.response import Response

from core.errors import ApiError, not_found
from core.perm import my_tutor
from core.utils import iso
from core.views import TutorAPIView
from tutors.models import Tutor
from tutors.return_reminders import return_context
from tutors.catalog_outcomes import tutor_counts

from .models import ProAccess
from .preview_sales import accepting, require_sales

TERM = timedelta(days=30)
PRICE = 490


def tier(access, now):
    if access and access.paid_until and access.paid_until > now:
        return 'paid'
    if access and access.trial_until and access.trial_until > now:
        return 'trial'
    return 'free'


def details(tutor):
    access = ProAccess.objects.filter(tutor=tutor).first()
    now = timezone.now()
    receipt = access.receipts.order_by('-revision').first() if access else None
    return {
        'revision': access.revision if access else 0, 'price': PRICE, 'salesOpen': accepting('pro'),
        'conversations30d':tutor_counts(tutor,now),
        # Age bounds available conversation history; it is not evidence of catalog exposure.
        'profileHistory': {'createdAt':iso(tutor.created_at),'fullMonth':tutor.created_at<=now-timedelta(days=30)},
        'tier': tier(access, now),
        'trialUntil': iso(access.trial_until) if access else None,
        'paidUntil': iso(access.paid_until) if access else None,
        'visibility': 'closed' if tutor.owner_paused else 'link' if access and access.link_only else 'catalog',
        'returnOn': access.return_on.isoformat() if access and access.return_on else None,
        'returnContext': return_context(access, tutor, now),
        'receipt': {'id': receipt.pk, 'amount': receipt.amount, 'endsAt': iso(receipt.ends_at)} if receipt else None,
    }


class ProView(TutorAPIView):
    @transaction.atomic
    def post(self, request):
        if not settings.PRO_SANDBOX:
            raise not_found('Тестовый стенд отключён')
        tutor = Tutor.objects.select_for_update().get(pk=my_tutor(request).pk)
        if tutor.status != 'published':
            raise ApiError('Дождитесь одобрения анкеты', 403)
        access, _ = ProAccess.objects.select_for_update().get_or_create(tutor=tutor)
        action = request.data.get('action')
        revision = request.data.get('revision')
        if type(revision) is not int or revision != access.revision:
            raise ApiError('Условия изменились. Обновите страницу.', 409)
        now = timezone.now()
        if action in ('trial','sandbox'):
            require_sales('pro')
        if action == 'trial':
            if access.trial_until or tier(access, now) == 'paid':
                raise ApiError('Пробный период недоступен', 409)
            access.trial_until = now + TERM
        elif action == 'sandbox':
            if request.data.get('price') != PRICE:
                raise ApiError('Проверьте стоимость Pro', 409)
            from .preview_orders import legacy_confirm
            legacy_confirm(access, request.user, 'pro', now)
            return Response(details(tutor))
        elif action == 'returnDate':
            if not tutor.owner_paused:
                raise ApiError('Дата напоминания доступна при закрытом наборе', 409)
            if 'returnOn' not in request.data:
                raise ApiError('Укажите дату или откажитесь от напоминания')
            value = request.data['returnOn']
            try:
                selected = date.fromisoformat(value) if isinstance(value,str) else None
            except ValueError:
                raise ApiError('Выберите корректную дату') from None
            if value is not None and (selected is None or value != selected.isoformat() or selected <= now.astimezone(ZoneInfo('Europe/Moscow')).date()):
                raise ApiError('Выберите будущую дату по Москве')
            if access.return_on != selected:
                access.return_on, access.return_notified_at = selected, None
        elif action in ('catalog', 'link', 'closed'):
            tutor.owner_paused = action == 'closed'
            tutor.save(update_fields=['owner_paused'])
            access.link_only = action == 'link'
            if action != 'closed':
                access.return_on, access.return_notified_at = None, None
        else:
            raise ApiError('Неизвестное действие')
        access.revision += 1
        access.save()
        return Response(details(tutor))
