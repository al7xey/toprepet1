import json
from datetime import timedelta
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.utils import timezone

from tutors.models import Tutor, TutorPlacement

from .models import StudyTopic, TutorMaterial


@pytest.fixture
def publish(db, tmp_path):
    author = Tutor.objects.create(name='Тестовый автор', status='published', subjects=['Математика'])
    quiz = tmp_path / 'quiz.json'

    def run(slug='percent', **changes):
        item = {'prompt': '10% от 70?', 'options': ['7', '17'], 'correct': 0, 'explanation': 'Делим на 10.'}
        quiz.write_text(json.dumps([{**item, **changes}]), encoding='utf-8')
        material, _ = TutorMaterial.objects.get_or_create(
            tutor=author, subject='Математика', title=slug, defaults={'body': '10% составляют десятую часть.'})
        call_command('publish_study_topic', material.id, 'math', slug, str(quiz), reviewer='Тестовый редактор')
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
    other = Tutor.objects.create(name='Другой', status='published', subjects=['Математика'], help_topics=['percent'])
    Tutor.objects.create(name='Скрытый', status='hidden', subjects=['Математика'], help_topics=['percent'])
    Tutor.objects.create(name='Другой предмет', status='published', subjects=['История'], help_topics=['percent'])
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


def test_demo_is_idempotent_and_never_accepted_as_coverage(settings, api):
    settings.DEBUG = True
    call_command('seed_demo')
    call_command('seed_study_demo')
    call_command('seed_study_demo')
    assert len(api.get_ok('/learn')) == 20
    assert api.get_ok('/learn/math/percent')['author'] is None
    with pytest.raises(CommandError):
        call_command('study_matrix', check=True)
    # A real-style tutor on a subject with two public demo topics still has zero reviewed topics.
    Tutor.objects.create(name='Тестовый автор', status='published', subjects=['Математика'])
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
