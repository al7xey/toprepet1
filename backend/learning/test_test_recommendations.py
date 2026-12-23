from uuid import uuid4
import pytest
from django.contrib.auth import get_user_model
from conftest import Api
from learning.models import StudyRecommendation,StudyResult
from learning.study_results import bundled_topics,bundled_quiz_revision
from tutors.models import Tutor


def actor(role):
    u=get_user_model().objects.create_user(uuid4().hex+'@example.invalid',role=role,email_verified=True)
    api=Api();api.force_authenticate(user=u)
    return u,api


@pytest.mark.django_db
def test_public_test_recommendation_is_neither_authorship_nor_access_to_an_attempt(settings):
    settings.PRO_SANDBOX=True
    u,teacher=actor('tutor');_,student=actor('student');guest=Api()
    tutor=Tutor.objects.create(user=u,status='published',name='Преподаватель из примера')
    (key,slug),topic=next((item for item in bundled_topics().items() if item[1]['quiz']))
    path=f'/learn/{key}/{slug}/recommendation'
    student.call('post',path,{'bundled':True},403)
    teacher.call('post',path,{'bundled':True,'student':'не сохранять'},400)
    result=teacher.post_ok(path,{'bundled':True});assert teacher.post_ok(path,{'bundled':True})==result
    shared=path+'/'+result['id']+'?variant=library'
    assert guest.get_ok(shared)=={'id':tutor.pk,'name':tutor.name}
    guest.call('get',path+'/'+result['id'],status=404)
    guest.call('get','/learn/other/other/recommendation/'+result['id']+'?variant=library',status=404)
    quiz=topic['quiz'];study='/me/study-results/'+key+'/'+slug
    s=student.post_ok(study,{'bundled':True,'revision':bundled_quiz_revision(quiz),'answers':[r['correct'] for r in quiz]})
    assert s['score']==s['total'] and StudyResult.objects.count()==1
    teacher.call('get','/me/study-results',status=403)
    assert set(guest.get_ok(shared))=={'id','name'} and StudyRecommendation.objects.count()==1
    tutor.owner_paused=True;tutor.save(update_fields=['owner_paused'])
    guest.call('get',shared,status=404);teacher.call('post',path,{'bundled':True},409)
    assert student.get_ok('/me/study-results')[0]['slug']==slug
