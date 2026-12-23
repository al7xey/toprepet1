from datetime import timedelta
from payments.models import ProAccess
from requests_board.models import StudyRequest
from secrets import token_urlsafe
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from tutors.models import Tutor


@pytest.mark.django_db
def test_no_catalog_or_replies_before_first_review_without_fixed_schedule(settings):
    settings.PRO_SANDBOX = True
    account = get_user_model().objects.create_user('tutor@example.invalid', token_urlsafe(32), role='tutor', email_verified=True, name='Автор')
    tutor = Tutor.objects.create(user=account,name=account.name)
    owner,admin,public = Api(),Api(),Api()
    owner.force_authenticate(user=account)
    admin.force_authenticate(user=get_user_model().objects.create_user('moderator@example.invalid', role='admin', email_verified=True))
    assert owner.get_ok('/tutor/profile')['publicationPolicy'] == 'moderated'
    owner.call('post','/tutor/profile/submit',{},400)
    owner.call('patch','/tutor/profile',{'subjects':['Физика'],'price':1500,'durations':[45],'lessonFormat':'online','photo':'/media/test-only.webp'},200)
    for _ in range(2):
        assert owner.post_ok('/tutor/profile/submit')['status'] == 'review'
    assert owner.get_ok('/tutor/profile')['about'] == '' and tutor.week == []
    assert sum(row['tutorId']==tutor.pk for row in admin.get_ok('/admin/profiles')) == 1
    public.call('get','/tutors/'+tutor.pk,status=404)
    assert not public.get_ok('/tutors')['items']
    # Even active local Pro cannot bypass the publication gate.
    student = get_user_model().objects.create_user('student@example.invalid', role='student')
    req = StudyRequest.objects.create(student=student,subject='Физика',expires_at=timezone.now()+timedelta(days=3))
    ProAccess.objects.create(tutor=tutor,trial_until=timezone.now()+timedelta(days=1))
    reply_url = '/requests/'+req.pk+'/responses'
    offer = {'message':'Помогу с задачей', 'price':1500, 'durationMin':45}
    owner.force_authenticate(user=get_user_model().objects.get(pk=account.pk))
    owner.call('post',reply_url,offer,400)
    assert not req.responses.exists()
    owner.call('patch','/tutor/profile',{'durations':[]},200)
    admin.call('post','/admin/profiles/'+tutor.pk,{'approve':True},400)
    public.call('get','/tutors/'+tutor.pk,status=404)
    admin.post_ok('/admin/profiles/'+tutor.pk,{'approve':False,'note':'Укажите длительность'})
    admin.call('post','/admin/profiles/'+tutor.pk,{'approve':True},400)
    owner.call('patch','/tutor/profile',{'durations':[45]},200)
    assert owner.post_ok('/tutor/profile/submit')['status'] == 'review'
    admin.post_ok('/admin/profiles/'+tutor.pk,{'approve':True})
    owner.call('post',reply_url,offer,201)
    card = public.get_ok('/tutors/'+tutor.pk)
    assert card['lessonFormat']=='online' and card['durations']==[45]
    assert public.get_ok('/tutors/'+tutor.pk+'/slots', {'from':timezone.now().isoformat(),'days':7,'durationMin':45}) == []
