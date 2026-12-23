from datetime import datetime, timedelta, timezone as tz
from uuid import uuid4

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIRequestFactory, force_authenticate

from chats.entry import digest
from chats.models import Conversation, ProductContact, ProductVisit
from payments.models import ProAccess
from tutors.models import Tutor, TutorListingVisit
from tutors.pro_stats import ObserveTutorStatsView, ProProfileStatsView, stats

pytestmark = pytest.mark.django_db


def user(role='student'):
    return get_user_model().objects.create_user(email=f'{uuid4()}@example.invalid', role=role)


def teacher():
    return Tutor.objects.create(user=user('tutor'), name='Синтетическая анкета', status='published')


def visit(at, traffic='search'):
    token = str(uuid4())
    row = ProductVisit.objects.create(pk=digest(token), first_product='catalog', traffic=traffic)
    ProductVisit.objects.filter(pk=row.pk).update(started_at=at)
    row.refresh_from_db()
    return token, row


def send(token, tutor, event='impression', as_user=None):
    req = APIRequestFactory().post('/tutor-stats/observe', {
        'token': token, 'event': event, 'tutorIds': [tutor.pk],
    }, format='json')
    if as_user:
        force_authenticate(req, user=as_user)
    return ObserveTutorStatsView.as_view()(req)


def test_tracking_requires_consent_and_deduplicates_visible_tutors(settings):
    settings.PRO_SANDBOX = True
    tutor = teacher()
    now = timezone.now()
    token, row = visit(now - timedelta(minutes=1))
    assert send(str(uuid4()), tutor).status_code == 204
    assert not TutorListingVisit.objects.exists()
    assert send(token, tutor, as_user=tutor.user).status_code == 204
    assert not TutorListingVisit.objects.exists()
    assert send(token, tutor).status_code == 204
    assert send(token, tutor).status_code == 204
    assert send(token, tutor, 'profile').status_code == 204
    listing = TutorListingVisit.objects.get()
    assert listing.visit == row and listing.profile_at >= listing.impression_at
    tutor.status = 'hidden'
    tutor.save()
    other, _ = visit(now)
    assert send(other, tutor).status_code == 204
    assert send(other, tutor, 'profile').status_code == 204
    stale, _ = visit(now - timedelta(minutes=31))
    assert send(stale, tutor).status_code == 204
    assert TutorListingVisit.objects.count() == 1
    row.delete()
    assert not TutorListingVisit.objects.exists()
    settings.PRO_SANDBOX = False
    assert send(token, tutor).status_code == 404


def test_reports_are_server_gated_and_owned(settings):
    settings.PRO_SANDBOX = True
    t = teacher()
    def get(account):
        req = APIRequestFactory().get('/tutor/profile/stats/pro')
        force_authenticate(req, user=account)
        return ProProfileStatsView.as_view()(req)
    assert get(t.user).status_code == 403
    assert get(user()).status_code == 403
    access = ProAccess.objects.create(tutor=t, trial_until=timezone.now()+timedelta(days=1))
    response = get(t.user)
    assert response.status_code == 200 and response.data['current']['views'] is None
    access.trial_until = timezone.now() - timedelta(seconds=1)
    access.save()
    assert get(t.user).status_code == 403
    access.paid_until = timezone.now()+timedelta(days=1)
    access.save()
    assert get(t.user).status_code == 200
    settings.PRO_SANDBOX = False
    assert get(t.user).status_code == 404


def test_funnel_matches_order_tutor_contact_and_period_with_privacy(settings):
    settings.PRO_SANDBOX = True
    teacher1, teacher2 = teacher(), teacher()
    now = datetime(2026, 12, 23, 12, tzinfo=tz.utc)
    at = now-timedelta(days=2)
    def line(*, traffic='search', impression=True, profile=True, contact=None, reverse=False,
             owner=teacher1, started=at):
        _, row = visit(started, traffic)
        view_at = started+timedelta(minutes=1)
        impression_at = started+timedelta(minutes=2 if reverse else 0)
        TutorListingVisit.objects.create(tutor=owner, visit=row, impression_at=impression_at if impression else None,
                                         profile_at=view_at if profile else None)
        if contact:
            sent = started+timedelta(minutes=3 if contact != 'early' else 0)
            conversation = Conversation.objects.create(tutor=owner, student=user(),
                                                       first_sent_at=sent)
            ProductContact.objects.create(visit=row,conversation=conversation,first_product='catalog',
                                          traffic=traffic,contact_method='reply' if contact=='reply' else 'profile')
        return row
    line(contact='profile')
    line(profile=False)
    line(impression=False)
    line(reverse=True, contact='early')
    line(contact='reply')
    line(traffic='ad')
    line(owner=teacher2, contact='profile')
    line(started=now-timedelta(days=19), profile=False)
    result = stats(teacher1, now)
    c = result['current']
    assert (c['impressions'],c['views'],c['contacts']) == (5,5,1)
    assert (c['viewsAfterImpression'],c['contactsAfterView']) == (3,1)
    assert c['impressionToView'] == 3/5 and c['viewToContact'] == 1/5
    assert result['previous']['coverage']=='partial'
    assert result['previous']['views']==0 and result['previous']['viewToContact'] is None
    assert result['daily'][0]['views'] is None
    assert result['observedFrom'].endswith('T00:00:00+00:00')
    assert result['sources']==[{'source':'search','visits':5,'contacts':None}]
    assert 'visit_id' not in str(result) and teacher1.pk not in str(result)


def test_http_paths_with_opt_in_and_basic_stats_unchanged(settings):
    from conftest import Api
    settings.PRO_SANDBOX = True
    tutor = teacher()
    public = Api()
    token = str(uuid4())
    payload = {'token':token, 'event':'impression', 'tutorIds':[tutor.pk]}
    public.post_ok('/tutor-stats/observe',payload,status=204)
    assert not TutorListingVisit.objects.exists()
    public.post_ok('/local-journeys/start',{'token':token,'product':'catalog','traffic':'search'},status=204)
    public.post_ok('/tutor-stats/observe',payload,status=204)
    public.call('post','/tutor-stats/observe',{**payload,'tutorIds':list('x'*51)},status=400)
    public.call('post','/tutor-stats/observe',[payload],status=400)
    assert TutorListingVisit.objects.count()==1
    owner = Api()
    owner.force_authenticate(user=tutor.user)
    before = owner.get_ok('/tutor/profile/stats')
    assert before['conversations30d']=={'newDialogs':0,'observedForDay':0,'answeredInDay':0}
    owner.call('get','/tutor/profile/stats/pro',status=403)
    ProAccess.objects.create(tutor=tutor,trial_until=timezone.now()+timedelta(days=1))
    assert owner.get_ok('/tutor/profile/stats/pro')['current']['views'] is None
    assert owner.get_ok('/tutor/profile/stats') == before


def test_complete_comparison_and_safe_source_threshold(settings):
    settings.PRO_SANDBOX = True
    tutor = teacher()
    now = datetime(2026, 12, 23, 12, tzinfo=tz.utc)
    def observed(started, traffic, contacted=False):
        _, row = visit(started, traffic)
        TutorListingVisit.objects.create(tutor=tutor, visit=row, impression_at=started, profile_at=started+timedelta(minutes=1))
        if contacted:
            conversation = Conversation.objects.create(tutor=tutor, student=user(),
                                                       first_sent_at=started+timedelta(minutes=2))
            ProductContact.objects.create(visit=row,conversation=conversation,first_product='catalog',
                                          traffic=traffic,contact_method='profile')
    # The first visit is outside the displayed period but within retention.
    observed(now-timedelta(days=29),'search')
    observed(now-timedelta(days=19),'search')
    for _ in range(5):
        observed(now-timedelta(days=3),'search',True)
    observed(now-timedelta(days=2),'ad')
    result=stats(tutor,now)
    assert result['current']['coverage']==result['previous']['coverage']=='observed'
    assert result['current']['impressions']==6 and result['previous']['impressions']==1
    assert result['current']['viewToContact']==5/6
    assert result['sources']==[{'source':'search','visits':5,'contacts':5}]
    assert len(result['daily'])==28
