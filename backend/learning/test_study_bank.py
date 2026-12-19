"""Contract for the bundled practice bank, not a coverage claim about reviewed publications."""
import json
from collections import Counter
from pathlib import Path

from accounts.models import User
from django.core.management import call_command

from .quiz import PRACTICE_QUESTION_COUNT, validate_quiz


BANK = json.loads((Path(__file__).parent / 'fixtures/study_examples.json').read_text(encoding='utf-8'))


def test_bundled_topics_are_distinct_practice_sets_in_each_catalog_subject():
    subjects = Counter(row['subjectKey'] for row in BANK)
    assert set(subjects) >= {
        'math', 'cs', 'english', 'russian', 'physics', 'chemistry', 'biology', 'social', 'history', 'primary',
    }
    assert min(subjects.values()) >= 4
    addresses = [(row['subjectKey'], row['slug']) for row in BANK]
    assert len(set(addresses)) == len(addresses)
    assert len({(row['subjectKey'], row['title'].casefold().strip()) for row in BANK}) == len(BANK)
    prompts = set()
    for row in BANK:
        quiz = row['quiz']
        validate_quiz(quiz)  # same schema and contact rules as the editorial publisher
        assert len(quiz) >= PRACTICE_QUESTION_COUNT, row['slug']
        for q in quiz:
            prompt = ' '.join(q['prompt'].casefold().split())
            assert prompt not in prompts, row['slug']
            prompts.add(prompt)


def test_same_bundled_quizzes_can_be_read_completed_and_saved_through_django(api, settings):
    settings.DEBUG = True
    call_command('seed_demo')
    call_command('seed_study_demo')
    User.objects.create_user(email='bank-check@example.invalid', password='demo', role='student',
                             name='Ученик', email_verified=True)
    api.login_as('bank-check@example.invalid')
    for row in BANK:
        address = f"{row['subjectKey']}/{row['slug']}"
        detail = api.get_ok(f'/learn/{address}')
        assert {k: detail[k] for k in row} == row, address
        assert detail['author'] is None, address
        result = api.post_ok(f'/me/study-results/{address}', {
            'answers': [q['correct'] for q in row['quiz']],
            'revision': detail['quizRevision'],
        })
        assert (result['score'], result['total']) == (len(row['quiz']), len(row['quiz'])), address
    assert {(r['subjectKey'], r['slug']) for r in api.get_ok('/me/study-results')} == {
        (r['subjectKey'], r['slug']) for r in BANK
    }
