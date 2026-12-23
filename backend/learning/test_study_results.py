import pytest
from accounts.models import User
from learning.models import StudyResult, StudyTopic, TutorMaterial
from tutors.models import Tutor

pytestmark = pytest.mark.django_db

MINE = '/me/study-results'
CHECK = MINE + '/math/percent'


@pytest.fixture
def topic():
    tutor = Tutor.objects.create(name='Автор', subjects=['Математика'], status='published')
    material = TutorMaterial.objects.create(tutor=tutor, title='Проценты', subject='Математика', body='Пример.')
    return StudyTopic.objects.create(material=material, subject_key='math', slug='percent', published=True,
                                     quiz=[{'prompt': '10% от 70?', 'options': ['7', '17'], 'correct': 0, 'explanation': 'Делим на 10.'}])


def sign_in(api, name, role='student'):
    email = f'{name}@example.invalid'
    User.objects.create_user(email=email, password='demo', name=name, role=role, email_verified=True)
    api.login_as(email)


def test_private_results_are_graded_by_server_and_retake_replaces_one_topic(api, topic):
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    sign_in(api, 'one')
    assert api.get_ok(MINE) == []
    first = api.post_ok(CHECK, {'answers': [1], 'revision': revision, 'score': 999})
    assert (first['score'], first['total'], first['title']) == (0, 1, 'Проценты')
    second = api.post_ok(CHECK, {'answers': [0], 'revision': revision})
    assert (second['score'], second['total']) == (1, 1)
    assert api.get_ok(MINE) == [second]
    sign_in(api, 'two')
    assert api.get_ok(MINE) == []
    assert 'answers' not in second


def test_results_require_student_and_current_complete_quiz(api, topic):
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    api.call('get', MINE, status=401)
    api.call('post', CHECK, {'answers': [0], 'revision': revision}, 401)
    sign_in(api, 'tutor', 'tutor')
    api.call('get', MINE, status=403)
    api.call('post', CHECK, {'answers': [0], 'revision': revision}, 403)
    sign_in(api, 'pupil')
    for invalid in [[], [False], [-1], [2], [0, 1], {}, None]:
        api.call('post', CHECK, {'answers': invalid, 'revision': revision}, 400)
    topic.quiz[0]['correct'] = 1
    topic.save()
    api.call('post', CHECK, {'answers': [0], 'revision': revision}, 409)
    topic.published = False
    topic.save()
    api.call('post', CHECK, {'answers': [0], 'revision': revision}, 404)
    assert not StudyResult.objects.exists()


def test_bundled_result_works_on_empty_catalogue_and_uses_server_answer_key(api):
    from learning.study_results import bundled_quiz_revision, bundled_topics

    row = bundled_topics()[('math', 'percent')]
    revision = bundled_quiz_revision(row['quiz'])
    data = {'revision': revision, 'answers': [q['correct'] for q in row['quiz']], 'bundled': True, 'score': 999}
    api.call('post', CHECK, data, 401)
    sign_in(api, 'teacher', 'tutor')
    api.call('post', CHECK, data, 403)
    sign_in(api, 'student-local')
    api.call('get', '/learn/math/percent', status=404)
    api.call('post', CHECK, {**data, 'revision': 'stale'}, 409)
    api.call('post', CHECK, {**data, 'answers': []}, 400)
    result = api.post_ok(CHECK, data)
    assert (result['bundled'], result['score'], result['total']) == (True, len(row['quiz']), len(row['quiz']))
    assert api.get_ok(MINE) == [result]
    api.call('post', MINE + '/math/not-a-bundled-topic', data, 404)
    sign_in(api, 'other-local')
    assert api.get_ok(MINE) == []


def test_bundled_variant_does_not_replace_a_different_published_quiz(api, topic):
    from learning.study_results import bundled_quiz_revision, bundled_topics

    practice = bundled_topics()[('math', 'percent')]['quiz']
    sign_in(api, 'learner')
    published = api.get_ok('/learn/math/percent')
    first = api.post_ok(CHECK, {'revision': published['quizRevision'], 'answers': [1]})
    second = api.post_ok(CHECK, {'revision': bundled_quiz_revision(practice), 'answers': [q['correct'] for q in practice], 'bundled': True})
    assert (first['bundled'], first['score'], second['bundled'], second['score']) == (False, 0, True, len(practice))
    assert api.get_ok(MINE) == [second, first]


def test_bundled_result_updates_identical_live_quiz_instead_of_duplicating_it(api, topic):
    from learning.study_results import bundled_quiz_revision, bundled_topics

    practice = bundled_topics()[('math', 'percent')]['quiz']
    topic.quiz = practice
    topic.save()
    sign_in(api, 'learner-same')
    published = api.get_ok('/learn/math/percent')
    api.post_ok(CHECK, {'revision': published['quizRevision'],
                        'answers': [(q['correct'] + 1) % len(q['options']) for q in practice]})
    updated = api.post_ok(CHECK, {'revision': bundled_quiz_revision(practice), 'answers': [q['correct'] for q in practice], 'bundled': True})
    assert (updated['bundled'], updated['score']) == (False, len(practice))
    assert api.get_ok(MINE) == [updated]


def test_rejected_retake_preserves_existing_score_and_completion_time(api, topic):
    sign_in(api, 'retake-validation')
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    saved = api.post_ok(CHECK, {'revision': revision, 'answers': [0]})

    topic.quiz[0]['explanation'] = '70 × 0,1 = 7.'
    topic.save(update_fields=['quiz'])
    changed = api.get_ok('/learn/math/percent')['quizRevision']
    assert changed != revision
    api.call('post', CHECK, {'revision': revision, 'answers': [1]}, 409)
    api.call('post', CHECK, {'revision': changed, 'answers': [0.0]}, 400)
    api.call('post', CHECK, {'revision': changed, 'answers': ['0']}, 400)

    assert api.get_ok(MINE) == [saved]
    assert StudyResult.objects.get().score == 1


def test_reordering_choices_requires_reload_and_grades_new_indices(api, topic):
    sign_in(api, 'quiz-order')
    old = api.get_ok('/learn/math/percent')
    current_question = topic.quiz[0]
    # Same correct answer text, but a different choice index.
    current_question['options'].reverse()
    current_question['correct'] = 1
    topic.save(update_fields=['quiz'])
    new = api.get_ok('/learn/math/percent')
    assert old['quiz'][0]['options'][0] == new['quiz'][0]['options'][1] == '7'
    assert new['quizRevision'] != old['quizRevision']

    api.call('post', CHECK, {'revision': old['quizRevision'], 'answers': [0]}, 409)
    assert api.get_ok(MINE) == []
    wrong = api.post_ok(CHECK, {'revision': new['quizRevision'], 'answers': [0]})
    correct = api.post_ok(CHECK, {'revision': new['quizRevision'], 'answers': [1]})
    assert [wrong['score'], correct['score']] == [0, 1]
    assert api.get_ok(MINE) == [correct]


def test_result_history_orders_by_last_completion_including_zero_score(api, topic):
    from datetime import datetime, timedelta, timezone
    from unittest.mock import patch

    second_material = TutorMaterial.objects.create(
        tutor=topic.material.tutor, title='Составление пропорций', subject='Математика', body='Пример.',
    )
    StudyTopic.objects.create(material=second_material, subject_key='math', slug='ratio-check',
                              published=True, quiz=topic.quiz)
    second_check = MINE + '/math/ratio-check'
    sign_in(api, 'latest-first')
    revision = api.get_ok('/learn/math/percent')['quizRevision']

    now = datetime.now(timezone.utc)

    def submit_at(seconds, path, answer):
        with patch('django.utils.timezone.now', return_value=now + timedelta(seconds=seconds)):
            return api.post_ok(path, {'revision': revision, 'answers': [answer]})

    first = submit_at(1, CHECK, 0)
    second = submit_at(2, second_check, 0)
    assert api.get_ok(MINE) == [second, first]

    latest = submit_at(3, CHECK, 1)
    assert latest['score'] == 0
    assert api.get_ok(MINE) == [latest, second]
    assert StudyResult.objects.count() == 2


def test_withdrawn_topic_cannot_be_submitted_but_preserves_private_result(api, topic):
    from django.utils import timezone

    sign_in(api, 'withdrawn-after-attempt')
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    saved = api.post_ok(CHECK, {'revision': revision, 'answers': [0]})
    # A withdrawn date must block both routes even if a legacy publish flag remains set.
    topic.withdrawn_at = timezone.now()
    topic.save(update_fields=['withdrawn_at'])

    assert all(row['slug'] != 'percent' for row in api.get_ok('/learn'))
    api.call('get', '/learn/math/percent', status=404)
    api.call('post', CHECK, {'revision': revision, 'answers': [1]}, 404)
    assert api.get_ok(MINE) == [saved]


def test_production_hides_debug_quiz_without_disabling_explicit_practice(api, topic, settings):
    from learning.study_results import bundled_quiz_revision, bundled_topics

    settings.DEBUG = True
    topic.demo = True
    topic.save(update_fields=['demo'])
    sign_in(api, 'no-debug-topic')
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    settings.DEBUG = False
    api.call('get', '/learn/math/percent', status=404)
    api.call('post', CHECK, {'revision': revision, 'answers': [0]}, 404)

    quiz = bundled_topics()[('math', 'percent')]['quiz']
    practice = api.post_ok(CHECK, {'revision': bundled_quiz_revision(quiz),
                                    'answers': [q['correct'] for q in quiz], 'bundled': True})
    assert practice['bundled'] is True
    assert practice['title'] != topic.material.title
    assert api.get_ok(MINE) == [practice]


def test_private_result_response_is_not_cached_or_added_to_lesson_history(api, topic):
    sign_in(api, 'private-validation')
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    result = api.call('post', CHECK, {'revision': revision, 'answers': [1]}, 200)
    listing = api.call('get', MINE, status=200)

    assert result.headers['Cache-Control'] == listing.headers['Cache-Control'] == 'no-store'
    assert set(result.json()) == {'subjectKey', 'slug', 'subject', 'title', 'score', 'total', 'checkedAt', 'bundled'}
    assert listing.json() == [result.json()]
    assert api.get_ok('/me/learning-history')['items'] == []
    summary = api.get_ok('/me/learning-summary')
    assert summary['completedLessons'] == 0 and summary['openTasks'] == []


def test_removing_student_erases_only_their_test_results(api, topic):
    revision = api.get_ok('/learn/math/percent')['quizRevision']
    sign_in(api, 'remove-learner')
    api.post_ok(CHECK, {'revision': revision, 'answers': [0]})
    sign_in(api, 'keep-learner')
    kept = api.post_ok(CHECK, {'revision': revision, 'answers': [1]})

    # Exercise the actual database deletion, not the pending deletion request.
    User.objects.get(email='remove-learner@example.invalid').delete()

    assert StudyResult.objects.count() == 1
    assert api.get_ok(MINE) == [kept]


def test_private_practice_loop(api, settings):
    from datetime import timedelta
    from django.utils import timezone
    from learning.models import PracticePlan
    settings.PLUS_PREVIEW = True
    sign_in(api, 'learner')
    path = '/me/practice'
    assert not api.get_ok(path)['active']
    assert api.call('post', path, {'revision': 0, 'action': 'choose', 'topic': 'math/percent'}).status_code == 403
    trial = api.post_ok(path, {'revision': 0, 'action': 'trial'})
    assert trial['active'] and trial['trialEnd']
    data = api.post_ok(path, {'revision': 1, 'action': 'choose', 'topic': 'math/percent'})
    for choice, outcome in [(1, 'wrong'), (None, 'skipped')]:
        q = data['practice']['question']
        payload = {'revision': data['revision'], 'action': 'answer', 'choice': choice,
                   'position': q['position'], 'version': q['version']}
        data = api.post_ok(path, payload)
        assert data['feedback']['outcome'] == outcome
        assert api.call('post', path, payload).status_code == 409
    assert data['practice']['skips'] == data['practice']['errors'] == 1
    plan = PracticePlan.objects.get()
    plan.attempts.update(repeat_at=timezone.now() - timedelta(minutes=1))
    q = api.get_ok(path)['practice']['question']
    assert q['repeat']
    purchase = api.post_ok(path, {'revision': 4, 'action': 'sandbox', 'price': 199})
    assert purchase['receipt']['amount'] == 199
    sign_in(api, 'another')
    assert 'practice' not in api.get_ok(path)
    assert not api.get_ok(path)['active']
