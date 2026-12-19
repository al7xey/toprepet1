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
