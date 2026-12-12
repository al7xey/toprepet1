from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import OperationalError, connection
from django.test.utils import CaptureQueriesContext

from accounts.models import User
from assistant import llm
from learning.editorial import record
from learning.models import StudyTopic, TutorMaterial
from tutors.models import Tutor

from .management.commands import check_release


@pytest.fixture(autouse=True)
def configured_release(settings, monkeypatch):
    settings.DEBUG = False
    settings.ASSISTANT_PHOTO_PROVIDER = 'gigachat'
    settings.GIGACHAT_AUTH_KEY = 'synthetic-key-do-not-print'
    settings.GIGACHAT_VISION_MODEL = 'GigaChat-Pro'
    settings.ASSISTANT_PHOTO_MAX_AGE_SECONDS = 900
    settings.ASSISTANT_PHOTO_HOURLY_LIMIT = 3
    settings.ASSISTANT_PHOTO_DAILY_BUDGET = 100
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 100
    settings.PAYMENT_PROVIDER = 'disabled'

    def forbidden(*args, **kwargs):
        pytest.fail('check_release must not call the external AI provider')

    monkeypatch.setattr(llm, '_call', forbidden)


@pytest.fixture
def postgres():
    if connection.vendor != 'postgresql':
        pytest.skip('Requires a PostgreSQL test database')


def topic(tutor, slug, **state):
    material = TutorMaterial.objects.create(tutor=tutor, title=slug, subject='Математика', body='Пример разбора.')
    return StudyTopic.objects.create(
        material=material, subject_key='math', slug=slug, author_credit='Не выводить автора',
        reviewed_by='Не выводить проверяющего',
        quiz=[{'prompt': '10% от 70?', 'options': ['7', '17'], 'correct': 0, 'explanation': 'Делим на 10.'}],
        **{'published': True, **state},
    )


def reachable_profile(name, email, subject):
    user = User.objects.create_user(name=name, email=email, role='tutor')
    return Tutor.objects.create(status='published', name=name, subjects=[subject], user=user)


@pytest.fixture
def covered_catalog(postgres, db):
    tutor = reachable_profile('Не выводить имя', 'author.release@example.com', 'Математика')
    reviewer = User.objects.create_user(name='Не выводить проверяющего', role='admin', email_verified=True,
                                        email='editor.release@example.com')
    for slug in ('percent', 'fractions'):
        record(topic(tutor, slug), (reviewer, reviewer.name, 'Проверили материал'))
    return tutor


def test_accepts_real_db_and_content_without_payment_or_writes(covered_catalog):
    # A draft or hidden demo profile alone isn't release-visible.
    demo = Tutor.objects.create(pk='anna-sokolova', status='hidden', name='Демо', subjects=['Математика'])
    topic(demo, 'demo-draft', demo=True, published=False)
    buf = StringIO()
    with CaptureQueriesContext(connection) as queries:
        call_command('check_release', stdout=buf)
    assert 'прошли проверку' in buf.getvalue()
    assert 'не проверены' in buf.getvalue()
    assert 'Не выводить' not in buf.getvalue()
    assert 'synthetic-key' not in buf.getvalue()
    assert queries.captured_queries
    assert all(query['sql'].lstrip().upper().startswith('SELECT ') for query in queries.captured_queries)


@pytest.mark.parametrize(('setting', 'value', 'error'), [
    ('DEBUG', True, 'Отключите DEBUG'),
    ('ASSISTANT_PHOTO_PROVIDER', 'stub', 'ASSISTANT_PHOTO_PROVIDER=gigachat'),
    ('ASSISTANT_PHOTO_PROVIDER', 'disabled', 'ASSISTANT_PHOTO_PROVIDER=gigachat'),
    ('GIGACHAT_AUTH_KEY', '', 'GIGACHAT_AUTH_KEY'),
    ('GIGACHAT_AUTH_KEY', '  ', 'GIGACHAT_AUTH_KEY'),
    ('GIGACHAT_VISION_MODEL', '', 'GIGACHAT_VISION_MODEL'),
    ('ASSISTANT_PHOTO_MAX_AGE_SECONDS', 0, 'ASSISTANT_PHOTO_MAX_AGE_SECONDS'),
    ('ASSISTANT_PHOTO_HOURLY_LIMIT', -1, 'ASSISTANT_PHOTO_HOURLY_LIMIT'),
    ('ASSISTANT_PHOTO_DAILY_BUDGET', 0, 'ASSISTANT_PHOTO_DAILY_BUDGET'),
    ('ASSISTANT_DAILY_PROVIDER_CALLS', 0, 'ASSISTANT_DAILY_PROVIDER_CALLS'),
])
def test_bad_configuration_does_not_read_db(settings, monkeypatch, setting, value, error):
    setattr(settings, setting, value)

    def unexpected_query(self, problems):
        pytest.fail('Invalid configuration must stop before any release database queries')

    monkeypatch.setattr(check_release.Command, 'check_publication', unexpected_query)
    with pytest.raises(CommandError, match=error):
        call_command('check_release')


def test_does_not_accept_sqlite(monkeypatch):
    monkeypatch.setattr(connection, 'vendor', 'sqlite')
    with pytest.raises(CommandError, match='Нужна PostgreSQL'):
        call_command('check_release')


def test_required_verification_needs_smtp(settings, monkeypatch):
    settings.EMAIL_VERIFICATION_REQUIRED = True
    settings.EMAIL_CONFIGURED = False

    def unexpected_query(self, problems):
        pytest.fail('check_release must reject missing SMTP before reading the catalog')

    monkeypatch.setattr(check_release.Command, 'check_publication', unexpected_query)
    with pytest.raises(CommandError, match='настройте EMAIL_URL'):
        call_command('check_release')


def test_database_errors_do_not_print_connection_details(postgres, db, monkeypatch):
    def offline():
        raise OperationalError('private database or credentials')

    with monkeypatch.context() as patch:
        patch.setattr(connection, 'cursor', offline)
        with pytest.raises(CommandError, match='Не удалось прочитать PostgreSQL') as error:
            call_command('check_release')
    assert 'private database or credentials' not in str(error.value)
    assert error.value.__suppress_context__


def test_coverage_rules_require_two_topics_for_every_visible_subject(covered_catalog):
    reachable_profile('Другой предмет', 'history.release@example.com', 'История')
    buf = StringIO()
    with pytest.raises(CommandError, match='Не хватает покрытия'):
        call_command('check_release', stdout=buf)
    assert not buf.getvalue()


@pytest.mark.parametrize('bad_topic', [
    {'quiz': []},
    {'author_credit': ' '},
    {'reviewed_by': ''},
    {'slug': 'не-рабочий-адрес'},
])
def test_does_not_accept_malformed_published_topics(covered_catalog, bad_topic):
    # Simulate old/imported data bypassing the publication command even though
    # there are already enough well-formed topics for the active subject.
    incomplete = topic(covered_catalog, 'incomplete')
    StudyTopic.objects.filter(pk=incomplete.pk).update(**bad_topic)
    buf = StringIO()
    with pytest.raises(CommandError, match='некорректный разбор'):
        call_command('check_release', stdout=buf)
    assert not buf.getvalue()


def test_flags_visible_fixture_even_when_real_coverage_is_sufficient(covered_catalog):
    Tutor.objects.create(pk='anna-sokolova', status='published', name='Демо', subjects=['Математика'])
    with pytest.raises(CommandError, match='демо-анкеты') as error:
        call_command('check_release')
    assert 'Демо' not in str(error.value)


def test_flags_published_demo_marker_and_legacy_demo_attribution(covered_catalog):
    demo = Tutor.objects.create(pk='anna-sokolova', status='hidden', name='Демо', subjects=['Математика'])
    flagged = topic(covered_catalog, 'demo-flag', demo=True)
    with pytest.raises(CommandError, match='отмеченные как демо'):
        call_command('check_release')
    flagged.delete()
    topic(demo, 'demo-legacy')  # The public study URL can survive hiding its author.
    with pytest.raises(CommandError, match='связанные с демо-анкетами'):
        call_command('check_release')



def test_rejects_raw_published_without_active_tutor_account(covered_catalog):
    missing = Tutor.objects.create(status='published', name='Не выводить недоступного', subjects=['Математика'])
    with pytest.raises(CommandError, match='без активного аккаунта') as error:
        call_command('check_release')
    assert missing.name not in str(error.value)


@pytest.mark.parametrize('defect', ['legacy', 'unconfirmed', 'anonymous', 'unexplained', 'changed', 'old_revision'])
def test_release_requires_evidence_for_current_content_only(covered_catalog, defect):
    from learning.topics import published_topics

    article = StudyTopic.objects.get(slug='percent')
    revision = article.revisions.get()
    if defect == 'legacy':
        revision.delete()
    elif defect == 'unconfirmed':
        User.objects.filter(pk=revision.reviewer_id).update(email_verified=False)
    elif defect == 'anonymous':
        article.revisions.update(reviewer=None)
    elif defect == 'unexplained':
        article.revisions.update(reason=' ')
    elif defect == 'changed':
        TutorMaterial.objects.filter(pk=article.material_id).update(body='Исправленный без проверки текст.')
    else:
        article.revisions.create(reviewer=revision.reviewer, reviewer_label=revision.reviewer_label,
                                 reason='Новый вариант', snapshot={**revision.snapshot, 'title': 'Другая редакция'})
    with pytest.raises(CommandError, match='некорректный разбор'):
        call_command('check_release')
    assert published_topics().filter(pk=article.pk).exists()  # A release check must not unpublish.
