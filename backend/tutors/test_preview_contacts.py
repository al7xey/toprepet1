from datetime import timedelta
from io import StringIO
from uuid import UUID

from django.contrib.auth import get_user_model
from django.core.management import call_command, CommandError
from django.utils import timezone
import pytest

from conftest import Api
from payments.models import ProAccess
from requests_board.models import StudyRequest
from tutors.models import PreviewContactProof, Tutor

URL = '/tutor/profile/contacts'


def register(address,role):
    account = get_user_model().objects.create_user(address,role=role,name='Автор',email_verified=True)
    client = Api()
    client.force_authenticate(user=account)
    return account,client


def operator(uid):
    output = StringIO()
    call_command('preview_contact_code',str(uid),stdout=output)
    return output.getvalue().strip()


@pytest.mark.django_db
def test_synthetic_contacts_required_for_new_listing_admin_decision_and_paid_offer(settings):
    settings._LOCAL_AI_PREVIEW = settings.PRO_SANDBOX = True
    account,owner = register('one@example.invalid','tutor')
    tutor = Tutor.objects.create(user=account,name='Автор',photo='/media/test.png',subjects=['Физика'],
        price=1000,durations=[45],lesson_format='both')
    other,unrelated = register('two@example.invalid','tutor')
    Tutor.objects.create(user=other,name='Другой')
    requester,_ = register('student@example.invalid','student')
    _,moderator = register('moderator@example.invalid','admin')
    assert owner.get_ok(URL) == {'email':False,'phone':False,'pending':{}}
    owner.call('post','/tutor/profile/submit',{},403)
    owner.call('post',URL,{'action':'issue','channel':'phone','phone':'+123'},400)
    for channel in ('email','phone'):
        payload={'action':'issue','channel':channel}
        if channel == 'phone':
            payload['phone']='+12025550184'
        issued=owner.post_ok(URL,payload,201)
        assert set(issued) == {'challenge'}
        uid=issued['challenge']
        assert UUID(uid) and owner.get_ok(URL)['pending'][channel]==uid
        owner.call('post',URL,payload,429)
        code=operator(uid)
        with pytest.raises(CommandError):
            operator(uid)
        verify={'action':'verify','channel':channel,'challenge':uid,'code':code}
        unrelated.call('post',URL,verify,400)
        assert owner.post_ok(URL,verify)[channel] is True
        owner.call('post',URL,verify,400)
    assert owner.post_ok('/tutor/profile/submit')['status']=='review'
    moderator.post_ok('/admin/profiles/'+tutor.pk,{'approve':True})
    ProAccess.objects.create(tutor=tutor,trial_until=timezone.now()+timedelta(days=1))
    req=StudyRequest.objects.create(student=requester,subject='Физика',expires_at=timezone.now()+timedelta(days=1))
    # Changing the account address invalidates its synthetic proof; clean ORM load as on the next real request.
    account.email='changed@example.invalid'
    account.save(update_fields=['email'])
    owner.force_authenticate(user=get_user_model().objects.get(pk=account.pk))
    assert owner.get_ok(URL)['email'] is False
    owner.call('post','/requests/'+req.pk+'/responses',{'message':'Напишу','price':950,'durationMin':45},403)
    account.refresh_from_db()
    assert account.mailbox_verified_at is None
    assert not account.has_mailbox_proof()


@pytest.mark.django_db
def test_bad_codes_lock_and_real_contacts_stay_disabled(settings):
    settings.PRO_SANDBOX=True
    settings._LOCAL_AI_PREVIEW=False
    user,owner=register('one@example.invalid','tutor')
    tutor=Tutor.objects.create(user=user,name='Автор')
    owner.call('get',URL,status=404)
    settings._LOCAL_AI_PREVIEW=True
    uid=owner.post_ok(URL,{'action':'issue','channel':'phone','phone':'+12025550155'},201)['challenge']
    code=operator(uid)
    wrong=str((int(code)+1)%1_000_000).zfill(6)
    for _ in range(5):
        owner.call('post',URL,{'action':'verify','channel':'phone','challenge':uid,'code':wrong},400)
    owner.call('post',URL,{'action':'verify','channel':'phone','challenge':uid,'code':code},400)
    row=PreviewContactProof.objects.get(tutor=tutor,channel='phone')
    assert row.attempts==5 and not row.code_digest and not row.verified and '+1202' not in row.recipient
    PreviewContactProof.objects.filter(pk=row.pk).update(issued_at=timezone.now()-timedelta(minutes=20))
    uid2=owner.post_ok(URL,{'action':'issue','channel':'phone','phone':'+12025550155'},201)['challenge']
    PreviewContactProof.objects.filter(tutor=tutor).update(issued_at=timezone.now()-timedelta(minutes=20))
    with pytest.raises(CommandError):
        operator(uid2)
    assert uid2 != uid and not owner.get_ok(URL)['phone']
