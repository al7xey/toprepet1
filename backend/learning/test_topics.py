from accounts.models import User
from accounts.serializers import SIGNUP_TERMS_VERSION
import json
from datetime import timedelta
from io import StringIO
from pathlib import Path
from urllib.parse import urlencode

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from tutors.models import Tutor, TutorPlacement

from .models import StudyTopic, TutorMaterial


def published_tutor(name, subjects, **extra):
    import uuid

    user = User.objects.create_user(email=f'{uuid.uuid4().hex}@example.com', role='tutor', name=name)
    return Tutor.objects.create(name=name, user=user, status='published', subjects=subjects, **extra)


@pytest.fixture
def publish(db, tmp_path):
    reviewer = User.objects.create_user('topic-reviewer@example.com', name='Тестовый редактор',
                                        role='admin', email_verified=True)
    author = published_tutor('Тестовый автор', ['Математика'])
    quiz = tmp_path / 'quiz.json'

    def run(slug='percent', **changes):
        item = {'prompt': '10% от 70?', 'options': ['7', '17'], 'correct': 0, 'explanation': 'Делим на 10.'}
        quiz.write_text(json.dumps([{**item, **changes}]), encoding='utf-8')
        material, _ = TutorMaterial.objects.get_or_create(
            tutor=author, subject='Математика', title=slug, defaults={'body': '10% составляют десятую часть.'})
        call_command('publish_study_topic', material.id, 'math', slug, str(quiz), reviewer=reviewer.email, reason='Сверка учебного примера')
        return material

    return run


def test_public_article_is_free_and_survives_expiry(api, publish, settings):
    m = publish()
    path = '/learn/math/percent'
    assert api.get_ok('/learn') == [{'title': 'percent', 'subject': 'Математика', 'subjectKey': 'math', 'slug': 'percent'}]
    first = api.get_ok(path)
    assert first['body'] == m.body and first['authorId'] == m.tutor_id
    assert first['quiz'][0]['correct'] == 0 and 'reviewed_by' not in first
    now = timezone.now()
    TutorPlacement.objects.create(tutor=m.tutor, trial_started_at=now-timedelta(days=1), trial_ends_at=now)
    assert api.get_ok(path)['authorId'] == m.tutor_id  # no expiry at launch
    settings.DEBUG = True
    settings.PLACEMENT_MODE = 'simulation'
    other = published_tutor('Другой', ['Математика'])
    Tutor.objects.create(name='Скрытый', status='hidden', subjects=['Математика'], help_topics=['percent'])
    published_tutor('Другой предмет', ['История'], help_topics=['percent'])
    after = api.get_ok(path)
    assert after['body'] == first['body'] and after['author'] == first['author']
    assert after['authorId'] is None and after['related'] == [{'id': other.pk, 'name': other.name}]
    StudyTopic.objects.update(published=False)
    assert api.get_ok('/learn') == []
    api.call('get', path, status=404)


@pytest.mark.parametrize('bad', [
    {'correct': 2}, {'correct': True}, {'correct': -1}, {'options': ['7', '7 ']},
    {'options': ['7']}, {'explanation': ''}, {'prompt': 'https://example.com'},
])
def test_review_rejects_bad_quizzes(api, publish, bad):
    with pytest.raises(CommandError):
        publish(**bad)
    assert api.get_ok('/learn') == []


def test_coverage_fails_closed_and_url_survives_revision(publish, api):
    with pytest.raises(CommandError):
        call_command('study_matrix', check=True)
    m = publish()
    with pytest.raises(CommandError):
        call_command('study_matrix', check=True)
    publish(explanation='Одна десятая.')
    assert api.get_ok('/learn/math/percent')['quiz'][0]['explanation'] == 'Одна десятая.'
    assert StudyTopic.objects.count() == 1
    publish('fractions')
    buf = StringIO()
    call_command('study_matrix', check=True, stdout=buf)
    assert json.loads(buf.getvalue())[0]['missing'] == 0
    m.delete()
    api.call('get', '/learn/math/percent', status=404)


def test_confirm_withdrawal_retains_two_versions_notifies_editor_and_restores_same_url(api, settings, tmp_path):
    from django.contrib.auth import get_user_model
    from core.models import SecurityEvent
    from notifications.models import Notification

    settings.DEBUG = False
    user = get_user_model()
    editor = user.objects.create_user('verified.editor@example.com', 'unused-test-pass', name='Проверенный редактор',
                                     role='admin', email_verified=True)
    owner = user.objects.create_user('verified.author@example.com', 'test-author-pass', name='Автор разбора',
                                    role='tutor', email_verified=True)
    tutor = Tutor.objects.create(user=owner, name=owner.name, status='published', subjects=['Математика'])
    material = TutorMaterial.objects.create(tutor=tutor, title='Проценты', subject='Математика', body='Первое проверенное объяснение.')
    quiz = tmp_path / 'quiz.json'
    quiz.write_text(json.dumps([{'prompt': '10% от 70?', 'options': ['7', '17'], 'correct': 0, 'explanation': 'Делим на 10.'}]), encoding='utf-8')
    command = ('publish_study_topic', material.id, 'math', 'percent', str(quiz))
    with pytest.raises(CommandError, match='аккаунт редактора'):
        call_command(*command, reviewer='Непроверенный редактор', reason='Проверил источник')
    with pytest.raises(CommandError, match='основание'):
        call_command(*command, reviewer=editor.email)
    call_command(*command, reviewer=editor.email, reason='Сверили с учебником')
    topic = StudyTopic.objects.get(material=material)
    initial = topic.revisions.get()
    assert initial.reviewer == editor and initial.reason == 'Сверили с учебником'
    body = tmp_path / 'body.txt'
    body.write_text('Второе проверенное объяснение.', encoding='utf-8')
    call_command(*command, reviewer=editor.email, reason='Уточнили шаг', title='Проценты на практике', body_file=body)
    assert topic.revisions.count() == 2
    timeline = StringIO()
    call_command('study_revisions', 'math', 'percent', stdout=timeline)
    assert [row['reason'] for row in json.loads(timeline.getvalue())] == ['Сверили с учебником', 'Уточнили шаг']
    assert editor.email not in timeline.getvalue()
    assert api.get_ok('/learn/math/percent')['body'] == 'Второе проверенное объяснение.'

    api.post_ok('/auth/login', {'email': owner.email, 'password': 'test-author-pass'})
    endpoint = f'/tutor/materials/{material.id}'
    assert api.get_ok('/tutor/materials')[0]['publishedTopicUrl'] == '/learn/math/percent/'
    api.call('delete', endpoint, status=409)
    assert topic.revisions.count() == 2 and api.get_ok('/learn/math/percent')['title'] == 'Проценты на практике'
    api.call('delete', f'{endpoint}?withdraw=1', status=204)
    api.call('delete', f'{endpoint}?withdraw=1', status=204)
    api.call('get', '/learn/math/percent', status=404)
    assert api.get_ok('/tutor/materials') == []
    assert topic.revisions.count() == 2
    assert SecurityEvent.objects.filter(action='study.topic.withdraw', outcome='coverage_gap').count() == 1
    assert Notification.objects.get(user=editor).title == 'Не хватает учебных разборов'
    call_command('study_revisions', 'math', 'percent', restore=initial.id, reviewer=editor.email, reason='Снова нужен первый вариант')
    article = api.get_ok('/learn/math/percent')
    assert article['title'] == 'Проценты' and article['body'] == 'Первое проверенное объяснение.'
    assert topic.revisions.count() == 3


def test_demo_is_idempotent_and_never_accepted_as_coverage(settings, api):
    settings.DEBUG = True
    call_command('seed_demo')
    call_command('seed_study_demo')
    call_command('seed_study_demo')
    fixture = json.loads((Path(__file__).parent / 'fixtures/study_examples.json').read_text(encoding='utf-8'))
    assert len(api.get_ok('/learn')) == len(fixture) == StudyTopic.objects.count()
    assert sum(len(t.quiz) for t in StudyTopic.objects.all()) == sum(len(r['quiz']) for r in fixture)
    assert api.get_ok('/learn/math/percent')['author'] is None
    with pytest.raises(CommandError):
        call_command('study_matrix', check=True)
    # A real-style tutor on a subject with two public demo topics still has zero reviewed topics.
    published_tutor('Тестовый автор', ['Математика'])
    report = StringIO()
    with pytest.raises(CommandError):
        call_command('study_matrix', check=True, stdout=report)
    assert json.loads(report.getvalue()) == [
        {'subject': 'Математика', 'tutors': 1, 'topics': [], 'missing': 2},
    ]
    settings.DEBUG = False
    assert api.get_ok('/learn') == []
    with pytest.raises(CommandError):
        call_command('seed_study_demo')


def test_topic_recommendations_use_subject_while_topic_specialties_remain_editable(api, client_factory, publish):
    m = publish()
    publish('fractions')
    public = client_factory()
    profile_path = '/tutor/profile'
    article_path = '/learn/math/percent'
    key = next(f'{topic["subjectKey"]}/{topic["slug"]}' for topic in public.get_ok('/learn') if topic['slug'] == 'percent')
    api.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'tutor', 'name': 'Тестовый репетитор', 'email': 'study-expert@example.com',
                                'password': 'Strong-local-test-42!'}, 201)
    tutor_id = api.get_ok('/auth/me')['tutorId']
    assert api.get_ok(profile_path)['studyTopicKeys'] == []
    selected = api.call('patch', profile_path, {
        'subjects': ['Математика'], 'about': 'Готовлю школьников к экзаменам', 'price': 1000, 'studyTopicKeys': [key],
    }, 200).json()
    assert selected['studyTopicKeys'] == [key]
    assert api.get_ok(profile_path)['studyTopicKeys'] == [key]
    assert public.get_ok(article_path)['related'] == []  # draft
    api.call('put', '/tutor/schedule', {'days': [{'weekday': 1, 'intervals': [{'from': '10:00', 'to': '14:00'}]}]}, 200)
    assert api.post_ok('/tutor/profile/submit')['studyTopicKeys'] == [key]
    Tutor.objects.filter(pk=m.tutor_id).update(status='hidden')
    Tutor.objects.create(name='Скрытый эксперт', status='hidden', subjects=['Математика'], study_topic_keys=[key])
    published_tutor('Эксперт по истории', ['История'], study_topic_keys=[key])
    subject_peer = published_tutor('Эксперт только по дробям', ['Математика'],
                                   study_topic_keys=['math/fractions'])
    # Topic selection survives a title change, but recommendations are by subject only.
    TutorMaterial.objects.filter(pk=m.pk).update(title='Проценты на практике')
    result = public.get_ok(article_path)
    assert result['title'] == 'Проценты на практике'
    assert result['authorId'] is None and result['author'] == 'Тестовый автор'
    assert {t['id'] for t in result['related']} == {tutor_id, subject_peer.pk}
    catalog = public.get_ok('/tutors?' + urlencode({'subject': 'Математика'}))
    assert {t['id'] for t in catalog['items']} == {tutor_id, subject_peer.pk}
    manual_search = public.get_ok('/tutors?' + urlencode({'query': 'Проценты на практике'}))
    assert tutor_id in {t['id'] for t in manual_search['items']}
    assert subject_peer.pk not in {t['id'] for t in manual_search['items']}

    assert api.call('patch', profile_path, {'headline': 'Подготовка к экзаменам'}, 200).json()['studyTopicKeys'] == [key]
    assert api.call('patch', profile_path, {'subjects': ['Математика', 'История']}, 200).json()['studyTopicKeys'] == [key]
    assert api.call('patch', profile_path, {'subjects': ['История']}, 200).json()['studyTopicKeys'] == []
    assert {t['id'] for t in public.get_ok(article_path)['related']} == {subject_peer.pk}
    api.call('patch', profile_path, {'subjects': ['Математика'], 'studyTopicKeys': [key]}, 200)
    assert api.call('patch', profile_path, {'studyTopicKeys': []}, 200).json()['studyTopicKeys'] == []
    assert {t['id'] for t in public.get_ok(article_path)['related']} == {tutor_id, subject_peer.pk}


def test_tutor_cannot_select_unlisted_or_wrong_subject_topics(api, client_factory, publish, settings):
    public = client_factory()
    settings.DEBUG = True
    visible, hidden, demo = (publish(slug) for slug in ('percent', 'fractions', 'sample'))
    StudyTopic.objects.filter(material=hidden).update(published=False)
    StudyTopic.objects.filter(material=demo).update(demo=True)
    api.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'tutor', 'name': 'Тестовый репетитор', 'email': 'study-expert@example.com',
                                'password': 'Strong-local-test-42!'}, 201)
    profile_path = '/tutor/profile'
    assert [topic['slug'] for topic in public.get_ok('/learn')] == ['percent', 'sample']
    api.call('patch', profile_path, {'subjects': ['История'], 'studyTopicKeys': ['math/percent']}, 400)
    assert api.get_ok(profile_path)['subjects'] == []
    api.call('patch', profile_path, {'subjects': ['Математика'], 'studyTopicKeys': ['math/percent']}, 200)
    settings.DEBUG = False
    assert [topic['slug'] for topic in public.get_ok('/learn')] == ['percent']
    for keys in (['math/fractions'], ['math/sample'], ['math/missing'], ['history/percent'], [' math/percent'],
                 ['math/percent/extra'], [1], None, {'topic': 'math/percent'}, ['math/percent'] * 21):
        api.call('patch', profile_path, {'studyTopicKeys': keys}, 400)
    assert api.get_ok(profile_path)['studyTopicKeys'] == ['math/percent']
    api.call('patch', profile_path, {'subjects': ['История'], 'studyTopicKeys': ['math/percent']}, 400)
    assert api.get_ok(profile_path)['subjects'] == ['Математика']
    StudyTopic.objects.filter(material=visible).update(published=False)
    api.call('patch', profile_path, {'studyTopicKeys': ['math/percent']}, 400)
    assert api.call('patch', profile_path, {'price': 1500}, 200).json()['studyTopicKeys'] == ['math/percent']
    assert public.get_ok('/learn') == []


def test_fixture_refresh_preserves_reviewed_and_withdrawn_work(api, settings, publish):
    settings.DEBUG = True
    reviewed = publish('percent')
    call_command('seed_demo')
    call_command('seed_study_demo')
    sample = StudyTopic.objects.get(subject_key='cs', slug='remainder')
    sample.material.body = 'Демо, без авторской проверки. Устаревший текст'
    sample.material.save(update_fields=['body'])
    hidden = StudyTopic.objects.get(subject_key='physics', slug='density')
    hidden.withdrawn_at = timezone.now()
    hidden.save(update_fields=['withdrawn_at'])
    call_command('seed_study_demo')
    assert api.get_ok('/learn/cs/remainder')['body'].startswith('Демо')
    call_command('seed_study_demo', refresh_examples=True)
    article = api.get_ok('/learn/cs/remainder')
    assert 'Три полных стола' in article['body'] and 'Демо' not in article['body']
    assert [q['options'][q['correct']] for q in article['quiz'][:3]] == ['3', 'n % 7 == 0', '1']
    assert api.get_ok('/learn/math/percent')['body'] == reviewed.body
    api.call('get', '/learn/physics/density', status=404)
    out = StringIO()
    call_command('seed_study_demo', refresh_examples=True, stdout=out)
    assert 'тем: 0. Обновлено: 0.' in out.getvalue()
