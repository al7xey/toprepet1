from conftest import Api
from tutors.models import Tutor


def test_private_revision_note_only_in_owner_and_moderator_view(api, db):
    from accounts.models import User
    from tutors.models import ProfileVersion
    owner = User.objects.create_user('owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    tutor = Tutor.objects.create(user=owner, name='Автор', subjects=['Физика'], status='published', price=1400)
    ProfileVersion.objects.create(tutor=tutor, data={}, state='rejected', note='Личный комментарий модератора')
    public = Api()
    assert 'versionNote' not in public.get_ok('/tutors/' + tutor.pk)
    assert all('versionNote' not in row for row in public.get_ok('/tutors')['items'])
    api.force_authenticate(user=owner)
    assert api.get_ok('/tutor/profile')['versionNote'] == 'Личный комментарий модератора'


def test_editing_version_state_is_private_and_not_inferred_from_legacy_moderation(api, db, settings):
    from accounts.models import User
    from tutors.models import ProfileVersion
    settings.PRO_SANDBOX = True
    owner = User.objects.create_user('version-owner@example.invalid', name='Автор', role='tutor', email_verified=True)
    tutor = Tutor.objects.create(user=owner, name='Автор', subjects=['Физика'], headline='Опубликованное описание', status='published', price=1400)
    api.force_authenticate(user=owner)
    ordinary = api.get_ok('/tutor/profile')
    assert ordinary['moderationPending'] is True  # legacy timestamp is not a staged version
    assert ordinary['editingVersionState'] is None
    version = ProfileVersion.objects.create(tutor=tutor, data={'headline': 'Измененное описание'}, state='pending')
    public = Api()
    for state in ('pending', 'rejected', 'approved'):
        version.state = state
        version.save(update_fields=['state'])
        expected = state if state != 'approved' else None
        own = api.get_ok('/tutor/profile')
        assert own['editingVersionState'] == expected
        assert own['headline'] == ('Измененное описание' if expected else 'Опубликованное описание')
        live = public.get_ok('/tutors/' + tutor.pk)
        assert live['headline'] == 'Опубликованное описание'
        assert 'editingVersionState' not in live
        assert all('editingVersionState' not in row for row in public.get_ok('/tutors')['items'])
