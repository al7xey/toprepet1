"""Owner-selected local reminders. No checkout, payment, or automatic reopening."""
from math import ceil
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import transaction

from payments.models import ProAccess

def return_context(access, tutor, now):
    if not access or not tutor.owner_paused or not access.return_on or access.return_on > now.astimezone(ZoneInfo('Europe/Moscow')).date():
        return None
    from requests_board.models import StudyRequest
    from requests_board.views import visible_to_tutor
    rows = (StudyRequest.objects.filter(status='open', expires_at__gt=now)
            .exclude(student_id=tutor.user_id).only('subject', 'subjects', 'custom_subject').iterator(chunk_size=500))
    deadline = max((end for end in (access.paid_until, access.trial_until) if end), default=now)
    return {'openRequests':sum(1 for row in rows if visible_to_tutor(row, tutor.subjects)),
            'published':tutor.status=='published','proDaysLeft':max(0, ceil((deadline-now).total_seconds()/86400))}


def process_return_reminders(now, *, batch_size=100):
    """Only an internal notice; never reopen a listing or change a purchase."""
    if not settings.PRO_SANDBOX:
        return 0
    from notifications.service import notify
    today = now.astimezone(ZoneInfo('Europe/Moscow')).date()
    due = ProAccess.objects.filter(tutor__owner_paused=True, tutor__user__is_active=True,
                                   return_on__lte=today, return_notified_at__isnull=True)
    ids = list(due.order_by('return_on','pk').values_list('pk',flat=True)[:batch_size])
    sent = 0
    for pk in ids:
        with transaction.atomic():
            row = due.select_for_update(of=('self',)).select_related('tutor__user').filter(pk=pk).first()
            if row is None:
                continue
            notify(row.tutor.user, 'system', 'Проверить набор учеников',
                   'Вы выбрали эту дату. Набор по-прежнему закрыт.', '/tutor/finance')
            row.return_notified_at = now
            row.save(update_fields=['return_notified_at'])
            sent += 1
    return sent
