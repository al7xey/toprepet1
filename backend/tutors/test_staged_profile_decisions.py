from datetime import timedelta

from conftest import Api
from django.utils import timezone
from accounts.models import User
from tutors.models import ProfileVersion, Tutor


def test_staged_profile_decision_revision_guards_repeated_and_same_millisecond_decisions(api, db, settings, monkeypatch):
    settings.PRO_SANDBOX = True
    owner_user = User.objects.create_user('staged-owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    admin_user = User.objects.create_user('staged-admin@example.invalid', name='Модератор', role='admin', email_verified=True)
    reviewed = timezone.now() - timedelta(days=1)
    tutor = Tutor.objects.create(user=owner_user, name='Автор', subjects=['Физика'], levels=['Взрослые'],
                                 headline='Опубликованное описание', status='published', price=1400,
                                 submitted_at=reviewed, moderation_reviewed_at=reviewed)
    api.force_authenticate(user=owner_user)
    admin = Api()
    admin.force_authenticate(user=admin_user)
    public = Api()
    path = '/admin/profiles/' + tutor.pk

    def row():
        return next(item for item in admin.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)

    def patch(data):
        return api.call('patch', '/tutor/profile', data, 200).json()

    def decision(item, approve, note=''):
        return {'approve': approve, 'note': note, 'expectedSubmittedAt': item['submittedAt'],
                'expectedDecisionRevision': item['decisionRevision']}

    current = row()
    assert current['profile']['editingVersionState'] is None
    instant = timezone.now()
    monkeypatch.setattr(timezone, 'now', lambda: instant)
    assert patch({'levels': ['1–4 класс']})['editingVersionState'] == 'pending'
    first = row()
    assert first['profile']['moderationPending'] is True
    assert first['submittedAt'] != current['submittedAt']
    assert first['decisionRevision'] != current['decisionRevision']
    assert patch({'levels': ['5–9 класс']})['editingVersionState'] == 'pending'
    second = row()
    # The historic millisecond timestamp intentionally collides; exact versions must not.
    assert second['submittedAt'] == first['submittedAt']
    assert second['decisionRevision'] != first['decisionRevision']
    assert ProfileVersion.objects.filter(tutor=tutor).count() == 2
    patch({'levels': ['5–9 класс']})
    assert ProfileVersion.objects.filter(tutor=tutor).count() == 2
    assert row()['decisionRevision'] == second['decisionRevision']
    admin.call('post', path, decision(first, True), 409)
    admin.call('post', path, {'approve': False, 'note': 'Нужны правки'}, 409)
    assert row()['decisionRevision'] == second['decisionRevision']
    result = admin.post_ok(path, decision(second, False, 'Уточните описание'))
    assert result['status'] == 'published' and result['editingVersionState'] == 'rejected'
    rejected = row()
    assert rejected['decisionRevision'] != second['decisionRevision']
    # A second moderator with the stale sheet must not hide the live listing.
    admin.call('post', path, decision(second, False, 'Другая причина'), 409)
    admin.call('post', path, decision(rejected, True), 409)
    assert public.get_ok('/tutors/' + tutor.pk)['headline'] == 'Опубликованное описание'
    assert patch({'levels': ['5–9 класс']})['editingVersionState'] == 'rejected'
    assert row()['decisionRevision'] == rejected['decisionRevision']
    assert ProfileVersion.objects.filter(tutor=tutor).count() == 2
    # A real correction creates a new review; approving only this revision publishes it.
    assert patch({'headline': 'Исправленное описание'})['editingVersionState'] == 'pending'
    corrected = row()
    result = admin.post_ok(path, decision(corrected, True))
    assert result['status'] == 'published' and result['editingVersionState'] is None
    tutor.refresh_from_db()
    assert tutor.levels == ['5–9 класс']
    assert public.get_ok('/tutors/' + tutor.pk)['headline'] == 'Исправленное описание'
    assert 'decisionRevision' not in public.get_ok('/tutors/' + tutor.pk)
    assert 'decisionRevision' not in api.get_ok('/tutor/profile')
    api.call('get', '/admin/profiles', status=403)
    assert 'decisionRevision' not in public.get_ok('/tutors')['items'][0]


def test_reverting_staged_changes_retires_the_candidate_without_moderating_live(api, db, settings):
    settings.PRO_SANDBOX = True
    owner_user = User.objects.create_user('revert-owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    admin_user = User.objects.create_user('revert-admin@example.invalid', name='Модератор', role='admin', email_verified=True)
    reviewed = timezone.now() - timedelta(days=1)
    tutor = Tutor.objects.create(user=owner_user, name='Автор', subjects=['Физика'],
                                 headline='Действующая версия', status='published', price=1400,
                                 submitted_at=reviewed, moderation_reviewed_at=reviewed)
    api.force_authenticate(user=owner_user)
    admin = Api()
    admin.force_authenticate(user=admin_user)
    api.call('patch', '/tutor/profile', {'headline': 'Новая версия'}, 200)
    staged = next(item for item in admin.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    result = api.call('patch', '/tutor/profile', {'headline': 'Действующая версия'}, 200).json()
    assert result['editingVersionState'] is None and not result['moderationPending']
    assert result['headline'] == 'Действующая версия'
    assert ProfileVersion.objects.get(tutor=tutor).state == 'superseded'
    admin.call('post', '/admin/profiles/' + tutor.pk, {'approve': True,
               'expectedSubmittedAt': staged['submittedAt'], 'expectedDecisionRevision': staged['decisionRevision']}, 409)
    assert Api().get_ok('/tutors/' + tutor.pk)['headline'] == 'Действующая версия'


def test_second_moderator_never_hides_live_listing_after_first_reject(api, db, settings):
    settings.PRO_SANDBOX = True
    owner_user = User.objects.create_user('two-sheets-owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    admin_user = User.objects.create_user('two-sheets-admin@example.invalid', name='Модератор', role='admin', email_verified=True)
    second_user = User.objects.create_user('two-sheets-admin2@example.invalid', name='Модератор 2', role='admin', email_verified=True)
    reviewed = timezone.now() - timedelta(days=1)
    tutor = Tutor.objects.create(user=owner_user, name='Автор', subjects=['Физика'], headline='Действующая версия',
                                 status='published', price=1400, submitted_at=reviewed, moderation_reviewed_at=reviewed)
    api.force_authenticate(user=owner_user)
    admin, other = Api(), Api()
    admin.force_authenticate(user=admin_user)
    other.force_authenticate(user=second_user)
    api.call('patch', '/tutor/profile', {'headline': 'Кандидат'}, 200)
    first_sheet = next(item for item in admin.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    second_sheet = next(item for item in other.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    path = '/admin/profiles/' + tutor.pk
    def payload(item):
        return {'approve': False, 'note': 'Уточните описание', 'expectedSubmittedAt': item['submittedAt'],
                'expectedDecisionRevision': item.get('decisionRevision')}
    result = admin.post_ok(path, payload(first_sheet))
    assert result['status'] == 'published'
    # The second request uses the exact sheet opened before the first decision.
    conflict = other.call('post', path, payload(second_sheet))
    tutor.refresh_from_db()
    assert tutor.status == 'published', 'A stale rejection must never become a live listing hide'
    assert conflict.status_code == 409
    assert Api().get_ok('/tutors/' + tutor.pk)['headline'] == 'Действующая версия'
    # A deliberate new moderation target can still hide the live listing.
    current_sheet = next(item for item in other.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    hidden = other.post_ok(path, {**payload(current_sheet), 'note': 'Нарушение в действующей анкете'})
    assert hidden['status'] == 'hidden'
    Api().call('get', '/tutors/' + tutor.pk, status=404)


def test_ordinary_initial_review_decision_revision_changes_with_untracked_fields(api, db, settings, monkeypatch):
    settings.PRO_SANDBOX = True
    owner_user = User.objects.create_user('initial-owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    admin_user = User.objects.create_user('initial-admin@example.invalid', name='Модератор', role='admin', email_verified=True)
    instant = timezone.now()
    tutor = Tutor.objects.create(user=owner_user, name='Автор', subjects=['Физика'], levels=['Взрослые'],
                                 headline='Первая анкета', status='review', price=1400, submitted_at=instant)
    api.force_authenticate(user=owner_user)
    admin = Api()
    admin.force_authenticate(user=admin_user)
    monkeypatch.setattr(timezone, 'now', lambda: instant)
    initial = next(item for item in admin.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    api.call('patch', '/tutor/profile', {'levels': ['5–9 класс']}, 200)
    changed = next(item for item in admin.get_ok('/admin/profiles') if item['tutorId'] == tutor.pk)
    assert initial['submittedAt'] == changed['submittedAt']
    assert initial['decisionRevision'] != changed['decisionRevision']
    admin.call('post', '/admin/profiles/' + tutor.pk, {'approve': True,
               'expectedSubmittedAt': initial['submittedAt'], 'expectedDecisionRevision': initial['decisionRevision']}, 409)
    tutor.refresh_from_db()
    assert tutor.status == 'review'
