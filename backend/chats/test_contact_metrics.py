from accounts.serializers import SIGNUP_TERMS_VERSION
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
    student.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'student', 'name': 'Пётр', 'email': 'new.m@example.com',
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


def test_period_uses_half_open_cohort_and_comparable_24h_reply_window(pair):
    from datetime import UTC, datetime, timedelta
    from django.utils import timezone
    from tutors.models import Tutor
    from chats.management.commands.contact_metrics import period_contacts

    _, _, url = pair
    student = Conversation.objects.get(pk=url.split('/')[2]).student
    # Fixed window relative to test runtime: CLI rejects future dates.
    end = datetime.now(UTC).replace(microsecond=0) - timedelta(minutes=5)
    start = end - timedelta(days=4)
    day = timedelta(hours=24)
    cases = [
        ('ekaterina-morozova', 'learn', start, day),            # inclusive period start and exactly 24h
        ('anna-sokolova', 'learn', start + day, day + timedelta(seconds=1)),
        ('sofia-alekseeva', 'learn', end - timedelta(hours=3), timedelta(minutes=10)),  # insufficient observation time
        ('alexander-kuznetsov', 'search', end, timedelta(minutes=1)),  # exclusive upper limit
    ]
    for tutor, source, sent, elapsed in cases:
        c, _ = Conversation.objects.get_or_create(tutor=Tutor.objects.get(pk=tutor), student=student)
        Conversation.objects.filter(pk=c.pk).update(entry_source=source, first_sent_at=sent, first_reply_at=sent + elapsed)
    result = period_contacts(start, end, as_of=timezone.now())
    assert result['contacts']['learn'] == {
        'first_messages': 3, 'eligible_for_24h': 2, 'replied_within_24h': 1, 'reply_rate_24h': 0.5,
    }
    assert result['contacts']['search']['first_messages'] == 0
    assert result['contacts']['search']['reply_rate_24h'] is None
    output = StringIO()
    call_command('contact_metrics', '--from', start.isoformat(), '--to', end.isoformat(), stdout=output)
    assert json.loads(output.getvalue())['period']['contacts']['learn'] == result['contacts']['learn']


def test_entry_conversion_dedupes_repeated_starts_and_has_no_chat_identifiers(pair):
    from uuid import uuid4

    from django.utils import timezone
    from chats.entry import WINDOW, RETENTION, delete_expired_entry_visits, digest, entry_report
    from chats.models import ContactEntryVisit

    student, _, url = pair
    public = Api()
    learn, search = str(uuid4()), str(uuid4())
    for _ in range(2):
        public.post_ok('/contact-entry', {'source': 'learn', 'visitToken': learn}, 204)
    public.post_ok('/contact-entry', {'source': 'search', 'visitToken': search}, 204)
    public.call('post', '/contact-entry', {'source': 'learn', 'visitToken': 'raw identifier'}, 400)
    assert ContactEntryVisit.objects.count() == 2

    student.call('post', url, {'text': '   ', 'entrySource': 'learn', 'entryVisit': learn}, 400)
    assert ContactEntryVisit.objects.filter(converted_at__isnull=False).count() == 0
    student.post_ok(url, {'text': 'Хочу подготовиться к экзамену.', 'entrySource': 'learn', 'entryVisit': learn}, 201)
    student.post_ok(url, {'text': 'Подскажите, когда удобно?', 'entrySource': 'search', 'entryVisit': search}, 201)
    assert list(ContactEntryVisit.objects.filter(converted_at__isnull=False).values_list('token_digest', flat=True)) == [digest(learn)]
    now = timezone.now()
    early = entry_report(now - WINDOW, now, as_of=now)
    assert early['entries']['learn'] == {'starts': 1, 'eligible_starts': 0, 'converted_starts': 0, 'conversion_rate': None}
    report = entry_report(now - WINDOW, now, as_of=now + WINDOW)
    assert report['entries']['learn'] == {'starts': 1, 'eligible_starts': 1, 'converted_starts': 1, 'conversion_rate': 1}
    assert report['entries']['search'] == {'starts': 1, 'eligible_starts': 1, 'converted_starts': 0, 'conversion_rate': 0}
    out = StringIO()
    call_command('contact_metrics', '--entries', stdout=out)
    assert json.loads(out.getvalue())['acquisition']['unit'] == 'consented_tab_source_30min'
    assert all(value not in out.getvalue() for value in (learn, search, digest(learn), url, 'Хочу'))
    assert delete_expired_entry_visits(now=now + RETENTION) == 2
