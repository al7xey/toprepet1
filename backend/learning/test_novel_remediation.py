from datetime import timedelta
from django.contrib.auth import get_user_model
from django.utils import timezone
import pytest
from conftest import Api
from learning.models import PracticePlan
from learning.practice import bank
from learning.practice_variants import examples
from learning.study_results import bundled_quiz_revision

URL='/me/practice'


def test_every_supported_topic_has_distinct_explained_examples():
    for topic in bank().values():
        extras=examples(topic['slug'])
        originals={q['prompt'].casefold().strip() for q in topic['quiz']}
        assert len(extras)>=2
        assert len({q['prompt'] for q in extras}) == len(extras)
        for q in extras:
            assert q['prompt'].strip().casefold() not in originals
            assert len(set(q['options'])) == len(q['options']) >= 2
            assert q['options'][q['correct']] and q['explanation']


@pytest.mark.django_db
def test_due_failure_uses_unseen_equivalent_example_not_old_answer_or_free_progress(settings):
    settings.PLUS_PREVIEW=True
    u=get_user_model().objects.create_user('student@example.invalid',role='student')
    c=Api()
    c.force_authenticate(user=u)
    c.post_ok(URL,{'action':'trial','revision':0})
    s=c.post_ok(URL,{'action':'choose','topic':'math/percent','revision':1})
    plan=PracticePlan.objects.get(student=u)
    def answer(s,choice,key):
        q=s['practice']['question']
        return {'action':'answer','revision':s['revision'],'version':q['version'],
                'position':q['position'],'choice':choice,'exampleKey':key}
    original=s['practice']['question']
    s=c.post_ok(URL,answer(s,None,None))
    assert s['practice']['seen']==1 and s['practice']['skips']==1
    plan.attempts.update(repeat_at=timezone.now()-timedelta(minutes=1))
    s=c.get_ok(URL)
    alternate=s['practice']['question']
    assert alternate['repeat'] and alternate['prompt']!=original['prompt']
    assert alternate==c.get_ok(URL)['practice']['question']
    c.call('post',URL,answer(s,0,None),409)
    keys=set()
    for _iteration in range(2):
        current=s['practice']['question']
        key=current['exampleKey']
        assert key not in keys
        keys.add(key)
        source=next(x for x in examples('percent') if bundled_quiz_revision([x])==key)
        selected=1-source['correct']
        s=c.post_ok(URL,answer(s,selected,key))
        assert s['feedback']['outcome']=='wrong'
        assert s['feedback']['correct']==source['options'][source['correct']]
        assert s['practice']['newCorrect']==0 and s['practice']['seen']==1
        plan.attempts.filter(position=original['position']).update(repeat_at=timezone.now()-timedelta(minutes=1))
        s=c.get_ok(URL)
    assert s['practice']['repeatBankExhausted'] and s['practice']['nextRepeat'] is None
    assert not s['practice']['question']['repeat'] and s['practice']['errors']==1
    assert plan.attempts.filter(example_key__isnull=False).count()==2
