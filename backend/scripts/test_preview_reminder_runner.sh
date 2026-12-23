#!/usr/bin/env bash
# End-to-end proof of a scheduled tick on a fresh isolated store. No outside accounts.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd -P)
runner="$root/backend/scripts/preview_reminders.sh"
stage=$(bash "$runner" --init)
python=${LOCAL_JOURNEY_PYTHON:-$root/.venv/bin/python}
cd "$stage"
db=(env -i "PATH=$PATH" "HOME=$stage" DEBUG=1 TOPREPET_LOCAL_AI_PREVIEW=1 DATABASE_URL=sqlite:///toprepet-local-preview.sqlite3 "$python" "$root/backend/manage.py" shell -c)
"${db[@]}" "from django.conf import settings
from datetime import timedelta
from django.utils import timezone
from accounts.models import User
from tutors.models import Tutor
from chats.models import Conversation
assert settings._LOCAL_AI_PREVIEW
t=Tutor.objects.create(user=User.objects.create_user('tutor@example.invalid'),name='Преподаватель')
Conversation.objects.create(tutor=t,student=User.objects.create_user('learner@example.invalid'),first_sent_at=timezone.now()-timedelta(hours=25))" >/dev/null
bash "$runner" --once "$stage"
bash "$runner" --once "$stage"
"${db[@]}" "from notifications.models import Notification
from payments.models import PaymentRecord,PreviewSubscriptionOrder
assert Notification.objects.filter(title='Ученик ждёт ответа',user__email='tutor@example.invalid').count()==1
assert not PaymentRecord.objects.exists() and not PreviewSubscriptionOrder.objects.exists()" >/dev/null
if bash "$runner" --once "$root" 2>/dev/null; then exit 1;fi
echo 'Два запуска: одно личное уведомление, ноль платежей. Неподготовленный каталог отклонён.'
