"""Opt-in, private subscription reminders for the isolated preview; no SMTP or external transport."""
from datetime import timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from rest_framework.response import Response

from core.errors import ApiError
from core.views import APIView
from learning.models import PracticePlan
from notifications.service import notify
from .models import PreviewNoticePreference, PreviewPeriodNotice, PreviewRefund, ProAccess
from .preview_orders import boundary


class PreviewNoticePreferenceView(APIView):
    def get(self, request, product):
        boundary(request,product)
        allowed = PreviewNoticePreference.objects.filter(owner=request.user,product=product,email_allowed=True).exists()
        return Response({'emailAllowed':allowed})

    @transaction.atomic
    def post(self, request, product):
        boundary(request,product)
        allowed=request.data.get('emailAllowed')
        if type(allowed) is not bool:
            raise ApiError('Выберите настройку письма')
        PreviewNoticePreference.objects.update_or_create(owner=request.user,product=product,defaults={'email_allowed':allowed})
        return Response({'emailAllowed':allowed})


def notify_period(owner,product,kind,end,when,now,next_trial):
    item={'owner':owner,'product':product,'kind':kind,'ends_at':end,'milestone':when}
    name='Pro' if product=='pro' else 'Plus'
    period='оплаченный' if kind=='paid' else 'пробный'
    title=f'{name}: через три дня закончится {period} период' if when=='three-days' else f'{name}: сегодня заканчивается {period} период'
    text='После оплаченного срока продолжится оставшийся пробный период.' if next_trial else 'Автопродления нет. Переписки и уроки сохранятся.'
    changed=0
    if PreviewPeriodNotice.objects.get_or_create(**item,channel='in-app',defaults={'title':title,'body':text})[1]:
        # Keep the workspace prefix: notification visibility depends on it.
        entry = '/tutor/finance' if product == 'pro' else '/me/account'
        notify(owner,'system',title,text,entry+'?section=subscription')
        changed+=1
        # Capture an internal copy only at the time of the three-day notification.
        # Later opt-in must not retroactively dispatch an old reminder.
        if when=='three-days' and PreviewNoticePreference.objects.filter(owner=owner,product=product,email_allowed=True).exists():
            PreviewPeriodNotice.objects.create(**item,channel='captured-email',title=title,body=text)
            changed+=1
    return changed


def process_period_notices(now, *, batch_size=100):
    specs=[('pro',ProAccess,'tutor__user','paid_until','trial_until',settings.PRO_SANDBOX),
           ('plus',PracticePlan,'student','paid_end','trial_end',settings.PLUS_PREVIEW)]
    created=0
    for product,model,relation,paid,trial,enabled in specs:
        if not enabled:continue
        # UTC window allows local-day boundaries from either side of midnight.
        window=(now-timedelta(days=1),now+timedelta(days=4))
        active_user={relation+'__is_active':True}
        rows=model.objects.filter(**active_user).filter(Q(**{paid+'__range':window})|Q(**{trial+'__range':window}))
        handled=0
        for pk in rows.order_by('pk').values_list('pk',flat=True).iterator(chunk_size=250):
            with transaction.atomic():
                row=rows.select_for_update(of=('self',)).select_related(relation).filter(pk=pk).first()
                if not row:continue
                owner=row.tutor.user if product=='pro' else row.student
                try: zone=ZoneInfo(owner.timezone)
                except (ValueError,ZoneInfoNotFoundError): zone=ZoneInfo('Europe/Moscow')
                today=now.astimezone(zone).date()
                paid_end,trial_end=getattr(row,paid),getattr(row,trial)
                for kind,end in [('paid',paid_end),('trial',trial_end)]:
                    if not end or (kind=='trial' and paid_end and trial_end<=paid_end):
                        continue
                    offset=(end.astimezone(zone).date()-today).days
                    if offset not in (0,3):continue
                    # Revoking the last unused paid interval can set its end to now.
                    # The user has already confirmed the reversal: this is not a natural expiry.
                    if kind=='paid' and PreviewRefund.objects.filter(order__owner=owner,order__product=product,recorded_at=end).exists():
                        continue
                    count=notify_period(owner,product,kind,end,'three-days' if offset==3 else 'last-day',now,
                                        kind=='paid' and trial_end and trial_end>paid_end)
                    if count:handled+=1;created+=count
            if handled>=batch_size:break
    return created
