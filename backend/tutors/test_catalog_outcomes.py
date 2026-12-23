from datetime import timedelta
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone
from chats.models import Conversation,ProductContact,ProductVisit
from payments.models import ProAccess
from tutors.catalog_outcomes import apply,catalog_report,key,start_or_reconcile,tutor_counts
from tutors.models import CatalogExposure,CatalogObservation,Tutor
from conftest import Api


def account(role):
    return get_user_model().objects.create_user(uuid4().hex+'@example.invalid',role=role,email_verified=True)


@pytest.mark.django_db(transaction=True)
def test_real_visibility_changes_not_current_state_or_backdated(settings):
    settings.PRO_SANDBOX=True
    teacher=account('tutor');t=Tutor.objects.create(user=teacher,status='published',name='Учебный преподаватель')
    assert catalog_report()['status']=='not_started'
    start_or_reconcile()
    assert CatalogExposure.objects.filter(tutor_key=key(t.pk),closed_at__isnull=True).count()==1
    client=Api();client.force_authenticate(user=teacher)
    url='/tutor/pro'; rev=0
    for mode in ['link','catalog','closed','catalog']:
        a=client.post_ok(url,{'action':mode,'revision':rev});rev=a['revision']
        assert CatalogExposure.objects.filter(tutor_key=key(t.pk),closed_at__isnull=True).exists()==(mode=='catalog')
    assert CatalogExposure.objects.filter(tutor_key=key(t.pk)).count()==3
    teacher.is_active=False;teacher.save(update_fields=['is_active'])
    assert not CatalogExposure.objects.filter(closed_at__isnull=True).exists()
    r=catalog_report();assert r['status']=='partial_window' and r['all_30_days'] is None
    assert r['any_time']['available_tutors']==1 and r['any_time']['confirmed_profile_contact']==0
    # A manual bulk change has no historical clock. Reconciling starts fresh coverage instead of inventing it.
    get_user_model().objects.filter(pk=teacher.pk).update(is_active=True)
    start_or_reconcile();assert CatalogObservation.objects.get().uncertain_at is not None
    settings.PRO_SANDBOX=False
    with pytest.raises(CommandError):call_command('catalog_outcomes')


@pytest.mark.django_db
def test_equal_30_day_windows_distinct_tutors_and_unknown_sources(settings):
    # Inject dated *synthetic* observation records, never infer the past from today's listing.
    settings.PRO_SANDBOX=True
    now=timezone.now();start=now-timedelta(days=30);a,b,c=[Tutor.objects.create(user=account('tutor'),status='published') for i in range(3)]
    CatalogObservation.objects.create(pk=1,started_at=start-timedelta(days=1))
    apply(key(a.pk),True,start-timedelta(days=1));apply(key(b.pk),True,start+timedelta(days=29));apply(key(c.pk),True,start);apply(key(c.pk),False,start+timedelta(days=1))
    visit=ProductVisit.objects.create(token_digest='test-only-locally',first_product='request',traffic='unmarked')
    def contact(tutor,when,method):
        dialog=Conversation.objects.create(student=account('student'),tutor=tutor,first_sent_at=when)
        if method:ProductContact.objects.create(conversation=dialog,visit=visit,first_product='request',traffic='unmarked',contact_method=method)
        return dialog
    contact(a,start+timedelta(days=2),'profile');contact(a,start+timedelta(days=3),'profile')
    unanswered=contact(b,now-timedelta(hours=4),None)
    contact(c,now-timedelta(days=2),'profile') # Closed at the time; not catalog acquisition.
    contact(c,start+timedelta(hours=5),'reply') # Existing offer, not a catalogue inquiry.
    r=catalog_report(now)
    assert r['status']=='complete_window'
    assert r['any_time']=={'available_tutors':3,'confirmed_profile_contact':1,'unresolved_source_tutors':1,'minimum_share':1/3,'maximum_share':2/3}
    assert r['all_30_days']=={'available_tutors':1,'confirmed_profile_contact':1,'unresolved_source_tutors':0,'minimum_share':1,'maximum_share':1}
    assert tutor_counts(b,now)=={'newDialogs':1,'observedForDay':0,'answeredInDay':0}
    unanswered.first_sent_at=now-timedelta(hours=27);unanswered.first_reply_at=now-timedelta(hours=26);unanswered.save(update_fields=['first_sent_at','first_reply_at'])
    assert tutor_counts(b,now)=={'newDialogs':1,'observedForDay':1,'answeredInDay':1}
    for label in ['profile','reply','unknown',b.user.email,key(a.pk)]:
        assert label not in str(tutor_counts(b,now))
