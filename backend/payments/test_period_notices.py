from datetime import UTC,datetime,timedelta

import pytest

from learning.models import PracticePlan
from notifications.models import Notification
from .models import PreviewPeriodNotice,ProAccess
from .period_notices import process_period_notices
from .test_preview_orders import identity


@pytest.mark.django_db
@pytest.mark.parametrize('product,role',[('pro','tutor'),('plus','student')])
def test_reminders_check_current_period_timezone_consent_and_channel_once(settings,product,role):
    settings.PRO_SANDBOX=settings.PLUS_PREVIEW=True
    user,api=identity(role)
    user.timezone='Asia/Tokyo';user.save(update_fields=['timezone'])
    opposite,other=identity('student' if role=='tutor' else 'tutor')
    now=datetime(2030,8,1,16,tzinfo=UTC) # Aug 2 after midnight in Tokyo
    end=datetime(2030,8,4,17,tzinfo=UTC) # Aug 5 in Tokyo
    path='/me/preview-period-notices/'+product
    assert api.get_ok(path)=={'emailAllowed':False}
    assert other.call('post',path,{'emailAllowed':True}).status_code==403
    assert api.post_ok(path,{'emailAllowed':True})['emailAllowed']
    if product=='pro':
        row=ProAccess.objects.create(tutor=user.tutor,paid_until=end,trial_until=end+timedelta(days=15))
        field='paid_until'
    else:
        row=PracticePlan.objects.create(student=user,paid_end=end,trial_end=end+timedelta(days=15));field='paid_end'
    assert process_period_notices(now)==2 and process_period_notices(now)==0
    label='Plus' if product=='plus' else 'Pro'
    title=f'{label}: через три дня закончится оплаченный период'
    assert Notification.objects.filter(user=user,title=title,text__contains='пробный').count()==1
    assert list(PreviewPeriodNotice.objects.filter(owner=user,title=title).order_by('channel').values_list('channel',flat=True))==['captured-email','in-app']
    assert PreviewPeriodNotice.objects.filter(owner=user,channel='captured-email').count()==1
    assert not Notification.objects.filter(user=opposite).exists()
    # The purchase changed its end date before the old last-day notice.
    new_end=end+timedelta(days=30)
    setattr(row,field,new_end)
    trial='trial_until' if product=='pro' else 'trial_end'
    setattr(row,trial,new_end+timedelta(days=15))
    row.save()
    assert process_period_notices(end)==0
    assert not api.post_ok(path,{'emailAllowed':False})['emailAllowed']
    assert process_period_notices(new_end-timedelta(days=3))==1
    assert process_period_notices(new_end)==1 and process_period_notices(new_end)==0
    assert PreviewPeriodNotice.objects.filter(owner=user,channel='captured-email').count()==1
    assert Notification.objects.filter(user=user).count()==3


@pytest.mark.django_db
def test_no_retroactive_mail_or_duplicate_for_expired_trial_and_stopped_product(settings):
    settings.PRO_SANDBOX=False;settings.PLUS_PREVIEW=True
    user,api=identity('student')
    t,_=identity('tutor')
    end=datetime(2030,8,20,12,tzinfo=UTC)
    PracticePlan.objects.create(student=user,trial_end=end,paid_end=end)
    ProAccess.objects.create(tutor=t.tutor,trial_until=end)
    assert process_period_notices(end-timedelta(days=3))==1
    api.post_ok('/me/preview-period-notices/plus',{'emailAllowed':True})
    assert process_period_notices(end-timedelta(days=3))==0
    assert not PreviewPeriodNotice.objects.filter(channel='captured-email').exists()
    assert process_period_notices(end)==1
    assert not Notification.objects.filter(user=t).exists()

@pytest.mark.django_db
def test_explicit_refund_does_not_masquerade_as_an_expiry_notice(settings):
    from uuid import uuid4
    from .models import PreviewRefund,PreviewSubscriptionOrder
    settings.PRO_SANDBOX=True
    user,_=identity('tutor');now=datetime(2030,3,4,12,tzinfo=UTC)
    ProAccess.objects.create(tutor=user.tutor,paid_until=now)
    order=PreviewSubscriptionOrder.objects.create(owner=user,product='pro',offer_version='pro-30-v1',amount=490,key=uuid4(),status='refunded')
    PreviewRefund.objects.create(order=order,unused_service=timedelta(days=20),recorded_at=now,reason='owner-request-preview')
    assert process_period_notices(now)==0 and not Notification.objects.exists()


@pytest.mark.django_db
def test_subscription_notices_preserve_role_prefix_and_independent_reads(settings):
    from secrets import token_urlsafe

    from conftest import Api
    from django.contrib.auth import get_user_model
    from tutors.models import Tutor

    settings.PRO_SANDBOX = settings.PLUS_PREVIEW = True
    password = token_urlsafe(32)
    user = get_user_model().objects.create_user(
        'dual-notice@example.invalid', password, role='student', email_verified=True)
    pupil, teacher = Api(), Api()
    for client in (pupil, teacher):
        client.post_ok('/auth/login', {'email': user.email, 'password': password})
    teacher.post_ok('/auth/role', {'role': 'tutor'})
    tutor = Tutor.objects.get(user=user)
    now = datetime(2030, 8, 1, 12, tzinfo=UTC)
    end = now + timedelta(days=3)
    PracticePlan.objects.create(student=user, paid_end=end)
    ProAccess.objects.create(tutor=tutor, paid_until=end)
    assert tutor.status != 'published'
    assert process_period_notices(now) == 2

    student_notes = pupil.get_ok('/me/notifications')
    tutor_notes = teacher.get_ok('/me/notifications')
    assert [n['link'] for n in student_notes] == ['/me/account?section=subscription']
    assert [n['link'] for n in tutor_notes] == ['/tutor/finance?section=subscription']
    teacher.call('post', '/me/notifications/read', {}, 204)
    assert teacher.get_ok('/me/notifications')[0]['read']
    assert not pupil.get_ok('/me/notifications')[0]['read']
