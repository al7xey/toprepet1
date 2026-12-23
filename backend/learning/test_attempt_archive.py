from uuid import uuid4
from importlib import import_module
import pytest
from django.apps import apps
from django.db import connection
from payments.test_preview_orders import identity
from learning.models import StudyAttemptRecord,StudyResult
from learning.study_results import bundled_topics,bundled_quiz_revision


@pytest.mark.django_db
def test_private_history_is_append_only_and_anonymous_handoff_has_one_owner():
    pupil,first=identity('student');_,second=identity('student');_,tutor=identity('tutor')
    q=bundled_topics()[('math','percent')]['quiz']
    path='/me/study-results/math/percent'
    checked={'revision':bundled_quiz_revision(q),'answers':[i['correct'] for i in q],'bundled':True,'attemptId':str(uuid4())}
    record=first.post_ok(path,checked)
    assert first.post_ok(path,checked)==record
    assert second.call('post',path,checked).status_code==409
    another={**checked,'answers':list(checked['answers'])}
    another['answers'][0]=(another['answers'][0]+1)%len(q[0]['options'])
    assert first.call('post',path,another).status_code==409
    first.post_ok(path,{**another,'attemptId':str(uuid4())})
    history=first.get_ok('/me/study-attempts')['items']
    assert len(history)==2 and history[0]['wrongPositions']==[0] and history[1]['wrongPositions']==[]
    assert history[0]['score']==len(q)-1 and history[1]['score']==len(q)
    assert second.get_ok('/me/study-attempts')['items']==[] and tutor.call('get','/me/study-attempts').status_code==403
    assert not any('answers' in r for r in history)
    assert first.get_ok('/me/study-results')[0]['score']==len(q)-1
    assert first.call('get','/me/study-attempts?page=oops').status_code==400


@pytest.mark.django_db
def test_old_seven_out_of_ten_has_no_inferred_error_details():
    owner,_=identity('student')
    row=StudyResult.objects.create(student=owner,subject_key='math',slug='percent',subject='Математика',title='Проценты',score=7,total=10)
    migrate=import_module('learning.migrations.0011_private_attempt_archive').capture_legacy
    class Schema:
        pass
    ctx=Schema();ctx.connection=connection
    migrate(apps,ctx)
    saved=StudyAttemptRecord.objects.get(student=owner)
    assert saved.score==7 and saved.total==10 and saved.wrong_positions is None and saved.checked_at==row.checked_at
