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
