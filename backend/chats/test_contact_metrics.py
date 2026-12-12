import json
from importlib import import_module
from io import StringIO
from types import SimpleNamespace

import pytest
from conftest import Api
from django.apps import apps
from django.core.management import call_command
from django.db import connection

from chats.management.commands.contact_metrics import totals
from chats.models import Conversation
from chats.service import system_message


@pytest.fixture
def pair(db, settings):
    settings.DEBUG = True
    call_command('seed_demo', verbosity=0)
    student, tutor = Api(), Api()
    student.post_ok('/auth/signup', {'role': 'student', 'name': 'Пётр', 'email': 'new.m@example.com',
                                    'password': 'Strong-local-test-42!'}, 201)
    tutor.login_as('ekaterina@toprepet.ru')
    conversation = student.post_ok('/conversations', {'tutorId': 'ekaterina-morozova'})
    return student, tutor, '/conversations/' + conversation['id'] + '/messages'


@pytest.mark.parametrize('given,source', [
    ('learn', 'learn'), ('search', 'search'), (None, 'unknown'), ('private text', 'unknown'), ([], 'unknown'),
])
def test_first_real_student_send_and_first_later_reply(pair, given, source):
    student, tutor, url = pair
    empty = totals()
    assert all(row['first_messages'] == 0 for row in empty['contacts'].values())
    conversation = Conversation.objects.get(pk=url.split('/')[2])
    system_message(conversation.tutor, conversation.student, 'Уведомление')
    tutor.post_ok(url, {'text': 'Добрый день!'}, 201)
    student.call('post', url, {'text': ' ', 'entrySource': 'search'}, 400)
    assert totals() == empty
    sent = student.post_ok(url, {'text': 'Хочу подготовиться к экзамену.', 'entrySource': given}, 201)
    assert 'entrySource' not in sent
    student.call('delete', url + '/' + sent['id'], status=204)
    student.post_ok(url, {'text': 'Начнём?', 'entrySource': 'search'}, 201)
    assert totals()['contacts'][source] == {
        'first_messages': 1, 'first_replies': 0, 'students': 1, 'students_replied_to': 0,
    }
    for text in ['Да.', 'Сегодня удобно?']:
        tutor.post_ok(url, {'text': text, 'entrySource': 'learn'}, 201)
    output = StringIO()
    call_command('contact_metrics', stdout=output)
    report = json.loads(output.getvalue())
    assert report['contacts'][source] == {
        'first_messages': 1, 'first_replies': 1, 'students': 1, 'students_replied_to': 1,
    }
    assert sum(row['first_messages'] for row in report['contacts'].values()) == 1
    assert all(item not in output.getvalue() for item in [conversation.pk, 'экзамену', 'private text', 'Пётр'])


def test_migration_does_not_count_existing_correspondence_as_new(pair):
    student, tutor, url = pair
    migration = import_module('chats.migrations.0005_contact_milestones')
    Conversation.objects.filter(pk='c-1').update(entry_source='')
    migration.exclude_prior_contacts(apps, SimpleNamespace(connection=connection))
    assert Conversation.objects.get(pk='c-1').entry_source == 'legacy'
    assert Conversation.objects.get(pk=url.split('/')[2]).entry_source == ''
    existing = Api()
    existing.login_as('olga@mail.ru')
    existing.post_ok('/conversations/c-1/messages', {'text': 'Снова здравствуйте!', 'entrySource': 'learn'}, 201)
    tutor.post_ok('/conversations/c-1/messages', {'text': 'Здравствуйте!'}, 201)
    assert totals()['contacts']['learn']['first_messages'] == 0
    student.post_ok(url, {'text': 'Мой первый вопрос.'}, 201)
    assert totals()['contacts']['unknown']['first_messages'] == 1


def test_only_confirmed_mock_renewals_count_once_per_order(settings, request):
    settings.PLACEMENT_MODE = 'simulation'
    settings.PLACEMENT_MOCK_PRICE_RUB = 100
    _, tutor, _ = request.getfixturevalue('pair')
    checkout = '/tutor/placement/mock'
    cancelled = tutor.post_ok(checkout)['lastOrder']['id']
    tutor.post_ok(checkout + '/' + cancelled, {'status': 'cancelled'})
    for previous in [0, 1]:
        pending = tutor.post_ok(checkout)['lastOrder']['id']
        assert totals()['mock_renewals']['orders'] == previous
        for _ in range(2):
            tutor.post_ok(checkout + '/' + pending, {'status': 'confirmed'})
        assert totals()['mock_renewals'] == {'orders': previous + 1, 'tutors': 1}
