"""First student contact: one private in-app reminder; no mail, SMS or provider."""
from datetime import timedelta

from django.conf import settings
from django.db import transaction

from notifications.service import notify
from .models import Conversation


def remind_unanswered(now, *, batch_size=100):
    if not settings.PRO_SANDBOX:
        # Do not enable retroactive mail, pushes or reminders for real users.
        return 0
    eligible = Conversation.objects.filter(
        first_sent_at__lte=now-timedelta(hours=24), first_reply_at__isnull=True,
        first_reply_reminded_at__isnull=True, blocked=False,
        tutor__user__is_active=True, student__is_active=True,
    ).exclude(tutor__user_id=None)
    ids = list(eligible.order_by('first_sent_at', 'pk').values_list('pk', flat=True)[:batch_size])
    count = 0
    for pk in ids:
        with transaction.atomic():
            # Message sends and reports lock this same conversation. Recheck after waiting:
            # a reply, block or another successful worker takes precedence.
            chat = (eligible.select_for_update(of=('self',)).select_related('tutor__user')
                    .filter(pk=pk).first())
            if chat is None:
                continue
            notify(chat.tutor.user, 'message', 'Ученик ждёт ответа',
                   'Прошли сутки с первого сообщения.', f'/tutor/chats/{chat.pk}')
            chat.first_reply_reminded_at = now
            chat.save(update_fields=['first_reply_reminded_at'])
            count += 1
    return count
