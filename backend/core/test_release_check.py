from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from django.db import OperationalError, connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from accounts.models import User
from assistant import llm, photos
from assistant.models import RemotePhoto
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


def test_accepts_real_db_and_content_without_payment_or_writes(covered_catalog, settings):
    # Upload and completion consume one reservation each on the first attempt.
    settings.ASSISTANT_DAILY_PROVIDER_CALLS = 2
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
    assert all(query['sql'].split(None, 1)[0].upper() == 'SELECT' for query in queries.captured_queries)


def test_release_honors_photo_cleanup_hold_without_revealing_file_ids(covered_catalog):
    threshold = photos.MAX_DELETE_FAILURES
    now = timezone.now()
    first = RemotePhoto.objects.create(file_id='private-first-id', delete_after=now, failures=threshold - 1)
    call_command('check_release', stdout=StringIO())
    first.failures = threshold
    first.save(update_fields=['failures'])

    def expect_blocked():
        output = StringIO()
        with CaptureQueriesContext(connection) as queries:
            with pytest.raises(CommandError, match='загрузка новых фото приостановлена') as error:
                call_command('check_release', stdout=output)
        assert not output.getvalue()
        assert 'private-' not in str(error.value)
        assert queries.captured_queries
        assert all(query['sql'].split(None, 1)[0].upper() == 'SELECT' for query in queries.captured_queries)

    expect_blocked()  # The exact threshold is enough on its own.
    second = RemotePhoto.objects.create(file_id='private-second-id', delete_after=now, failures=threshold + 1)
    expect_blocked()
    first.delete()  # Synthetic record; models an already confirmed deletion.
    expect_blocked()
    assert RemotePhoto.objects.filter(pk=second.pk, failures=threshold + 1).exists()
    second.delete()
    output = StringIO()
    call_command('check_release', stdout=output)
    assert 'прошли проверку' in output.getvalue()


@pytest.mark.parametrize('defect', ['missing_constraint', 'wrong_kind', 'missing_extension'])
def test_release_rejects_incomplete_booking_schema(covered_catalog, defect):
    # PostgreSQL rolls these changes back with the test. Never alter the deployment DB.
    assert connection.in_atomic_block and connection.settings_dict['NAME'].startswith('test_')
    with connection.cursor() as cursor:
        cursor.execute('ALTER TABLE lessons_lesson DROP CONSTRAINT lesson_active_tutor_no_overlap')
        if defect == 'wrong_kind':
            cursor.execute('ALTER TABLE lessons_lesson ADD CONSTRAINT lesson_active_tutor_no_overlap CHECK (true)')
        elif defect == 'missing_extension':
            cursor.execute('DROP EXTENSION btree_gist')
    out = StringIO()
    with pytest.raises(CommandError, match='lesson_active_tutor_no_overlap') as error:
        call_command('check_release', stdout=out)
    assert ('btree_gist' in str(error.value)) == (defect == 'missing_extension')
    assert not out.getvalue()


@pytest.mark.parametrize(('setting', 'value', 'error'), [
    ('DEBUG', True, 'Отключите DEBUG'),
    ('ASSISTANT_PHOTO_PROVIDER', 'stub', 'ASSISTANT_PHOTO_PROVIDER=gigachat'),
    ('ASSISTANT_PHOTO_PROVIDER', 'disabled', 'ASSISTANT_PHOTO_PROVIDER=gigachat'),
    ('GIGACHAT_AUTH_KEY', '', 'GIGACHAT_AUTH_KEY'),
    ('GIGACHAT_AUTH_KEY', '  ', 'GIGACHAT_AUTH_KEY'),
    ('GIGACHAT_VISION_MODEL', '', 'GIGACHAT_VISION_MODEL'),
    ('ASSISTANT_PHOTO_MAX_AGE_SECONDS', 0, 'ASSISTANT_PHOTO_MAX_AGE_SECONDS'),
    ('ASSISTANT_PHOTO_HOURLY_LIMIT', -1, 'ASSISTANT_PHOTO_HOURLY_LIMIT'),
    ('ASSISTANT_ACCOUNT_HOURLY_LIMIT', 0, 'ASSISTANT_ACCOUNT_HOURLY_LIMIT'),
    ('ASSISTANT_PHOTO_DAILY_BUDGET', 0, 'ASSISTANT_PHOTO_DAILY_BUDGET'),
    ('ASSISTANT_DAILY_PROVIDER_CALLS', 0, 'ASSISTANT_DAILY_PROVIDER_CALLS'),
    ('ASSISTANT_DAILY_PROVIDER_CALLS', 1, 'ASSISTANT_DAILY_PROVIDER_CALLS'),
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


@pytest.mark.parametrize('bad_url', [
    'http://www.example.org',
    'https://localhost',
    'https://LOCALHOST.',
    'https://preview.localhost',
    'https://frontend.local',
    'https://127.0.0.1',
    'https://127.1',
    'https://172.16.0.7',
    'https://0x7f000001',
    'https://foo.0x7f',
    'https://[::1]',
    'https://[fd00::7]',
    'https://[::ffff:127.0.0.1]',
    'https://preview',
    'https://www.example.org/reset-password',
    'https://mock-user:synthetic-secret@example.org',
    'https://www.example.org?hide=synthetic-secret',
    'https://www.example.org#',
    'https://www.example.org?',
    'https://www.example.org:0',
    'https://www.example.org:99999',
    'https://www.example.org\\other',
    'https://www.exam\nple.org',
    'https://%6cocalhost',
])
def test_smtp_requires_a_safe_reset_link_base(bad_url, settings, monkeypatch):
    settings.TESTING = False  # Exercise the production setting branch without enabling a mail backend.
    settings.EMAIL_CONFIGURED = True
    settings.EMAIL_VERIFICATION_REQUIRED = False  # Password recovery also uses SMTP when verification is optional.
    settings.SITE_URL = bad_url
    settings.FRONTEND_ORIGINS = ['https://www.example.org']
    monkeypatch.setattr(connection, 'vendor', 'postgresql')

    def unexpected_query(self, problems):
        pytest.fail('check_release must reject URL errors before reading the catalog')

    monkeypatch.setattr(check_release.Command, 'check_publication', unexpected_query)
    with pytest.raises(CommandError, match='SITE_URL как внешний HTTPS') as error:
        call_command('check_release')
    assert bad_url not in str(error.value)
    assert 'synthetic-secret' not in str(error.value)


@pytest.mark.parametrize('allowed', [[], ['https://api.example.org'], ['https://www.example.org:443'], ['https://www.example.org/']])
def test_smtp_requires_the_frontend_origin_used_by_the_browser(allowed, settings, monkeypatch):
    settings.TESTING = False  # Exercise the production setting branch without enabling a mail backend.
    settings.EMAIL_CONFIGURED = True
    settings.SITE_URL = 'https://www.example.org'
    settings.FRONTEND_ORIGINS = allowed
    monkeypatch.setattr(connection, 'vendor', 'postgresql')
    with pytest.raises(CommandError, match='ALLOWED_ORIGINS') as error:
        call_command('check_release')
    assert settings.SITE_URL not in str(error.value)


@pytest.mark.parametrize(('site_url', 'allow'), [
    ('https://WWW.Example.org:443/', 'https://www.example.org'),
    ('https://frontend.example.org:8443', 'https://frontend.example.org:8443'),
])
def test_smtp_accepts_valid_frontend_origin_without_sending_mail(site_url, allow, settings, monkeypatch):
    settings.TESTING = False  # Exercise the production setting branch without enabling a mail backend.
    settings.EMAIL_CONFIGURED = True
    settings.SITE_URL = site_url
    settings.FRONTEND_ORIGINS = [allow]
    monkeypatch.setattr(connection, 'vendor', 'postgresql')
    checked = []
    monkeypatch.setattr(check_release.Command, 'check', lambda self, **kwargs: checked.append('django'))
    monkeypatch.setattr(check_release.Command, 'check_publication', lambda self, problems: checked.append('publication'))

    def unexpected_mail(*args, **kwargs):
        pytest.fail('Release gate must not connect to SMTP')

    monkeypatch.setattr('smtplib.SMTP.connect', unexpected_mail)
    out = StringIO()
    call_command('check_release', stdout=out, skip_checks=False)
    assert checked == ['django', 'publication']
    assert 'прошли проверку' in out.getvalue()
    assert site_url not in out.getvalue()


def test_smtp_origin_check_does_not_echo_a_malformed_url_shared_with_cors(settings):
    settings.TESTING = False
    settings.EMAIL_CONFIGURED = True
    broken = 'https://fixture:include-no-credentials@example.org/path'
    settings.SITE_URL = broken
    settings.FRONTEND_ORIGINS = [broken]
    settings.CORS_ALLOWED_ORIGINS = [broken]
    stderr = StringIO()
    # Enable the normal Django checks, as manage.py does. The sanitized gate must run first.
    with pytest.raises(CommandError, match='SITE_URL как внешний HTTPS') as error:
        call_command('check_release', skip_checks=False, stderr=stderr)
    assert 'include-no-credentials' not in str(error.value)
    assert not stderr.getvalue()


def test_optional_email_without_smtp_does_not_require_a_reset_origin(settings, monkeypatch):
    settings.TESTING = False
    settings.EMAIL_CONFIGURED = False
    settings.EMAIL_VERIFICATION_REQUIRED = False
    settings.SITE_URL = 'http://localhost:5173'
    monkeypatch.setattr(connection, 'vendor', 'postgresql')
    checked = []
    monkeypatch.setattr(check_release.Command, 'check_publication', lambda self, problems: checked.append(True))
    call_command('check_release', stdout=StringIO())
    assert checked == [True]


def test_release_blocks_partially_unapplied_schema_before_catalog_access(covered_catalog):
    from django.db.migrations.recorder import MigrationRecorder

    # Synthetic restore: every catalog table works but one independent leaf migration is missing.
    # This fixture table is unused by study coverage; the previous gate falsely accepted it.
    app, name = 'payments', '0009_preview_support_audit'
    recorder = MigrationRecorder(connection)
    assert (app, name) in recorder.applied_migrations()
    recorder.record_unapplied(app, name)

    output = StringIO()
    with CaptureQueriesContext(connection) as queries:
        with pytest.raises(CommandError, match='неприменённые миграции') as error:
            call_command('check_release', stdout=output)
    assert not output.getvalue()
    assert name not in str(error.value)
    assert all(query['sql'].split(None, 1)[0].upper() == 'SELECT' for query in queries.captured_queries)
    assert not any('tutors_tutor' in query['sql'].lower() for query in queries.captured_queries)
    assert (app, name) not in recorder.applied_migrations()

    # Simulate the operator restoring the migration history, not the gate changing it.
    recorder.record_applied(app, name)
    output = StringIO()
    call_command('check_release', stdout=output)
    assert 'прошли проверку' in output.getvalue()


def test_release_blocks_inconsistent_migration_history(covered_catalog):
    from django.db.migrations.recorder import MigrationRecorder

    recorder = MigrationRecorder(connection)
    app, name = 'payments', '0008_local_period_notices'
    assert (app, name) in recorder.applied_migrations()
    recorder.record_unapplied(app, name)  # Its applied descendant remains recorded.
    with CaptureQueriesContext(connection) as queries:
        with pytest.raises(CommandError, match='Нарушена история миграций Django') as error:
            call_command('check_release')
    assert name not in str(error.value)
    assert all(query['sql'].split(None, 1)[0].upper() == 'SELECT' for query in queries.captured_queries)
    assert not any('tutors_tutor' in query['sql'].lower() for query in queries.captured_queries)
    assert (app, name) not in recorder.applied_migrations()
