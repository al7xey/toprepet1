import pytest
from accounts.models import User
from tutors.models import SavedTutor, Tutor


@pytest.fixture
def people(db):
    def user(tag, role):
        return User.objects.create_user(f'{tag}@example.invalid', name=tag, role=role, email_verified=True)
    owner = user('profile', 'tutor')
    tutor = Tutor.objects.create(user=owner, name='Репетитор', status='published')
    return user('reader', 'student'), user('second', 'student'), owner, tutor


def test_private_shortlist_is_idempotent_and_independent(api, people):
    student, other, _, tutor = people
    endpoint = '/me/favorites/' + tutor.pk
    api.force_authenticate(user=student)
    assert api.get_ok('/me/favorites') == []
    for _ in range(2):
        api.call('put', endpoint, {}, 204)
    assert SavedTutor.objects.count() == 1
    assert [t['id'] for t in api.get_ok('/me/favorites')] == [tutor.pk]
    api.force_authenticate(user=other)
    assert api.get_ok('/me/favorites') == []
    api.call('delete', endpoint, status=204)
    assert SavedTutor.objects.count() == 1
    api.force_authenticate(user=student)
    for _ in range(2):
        api.call('delete', endpoint, status=204)
    assert api.get_ok('/me/favorites') == []


def test_unpublished_profiles_not_exposed(api, people):
    student, _, _, tutor = people
    api.force_authenticate(user=student)
    api.call('put', '/me/favorites/' + tutor.pk, {}, 204)
    tutor.owner_paused = True
    tutor.save(update_fields=['owner_paused'])
    assert api.get_ok('/me/favorites') == []
    api.call('put', '/me/favorites/' + tutor.pk, {}, 404)
    api.call('delete', '/me/favorites/' + tutor.pk, status=204)
    assert not SavedTutor.objects.exists()


def test_only_student_can_access_shortlist(api, people):
    _, _, owner, tutor = people
    for actor in [None, owner]:
        api.force_authenticate(user=actor)
        for method, path in [('get', '/me/favorites'), ('put', '/me/favorites/' + tutor.pk), ('delete', '/me/favorites/' + tutor.pk)]:
            assert api.call(method, path, {}).status_code in (401, 403)
    assert not SavedTutor.objects.exists()


def test_export_contains_only_owners_saved_ids_not_private_profile_data(api, people):
    student, other, owner, tutor = people
    student.set_password('Local-only-password!')
    student.save(update_fields=['password'])
    other.set_password('Local-only-password!')
    other.save(update_fields=['password'])
    api.force_authenticate(user=student)
    api.call('put', '/me/favorites/' + tutor.pk, {}, 204)
    tutor.owner_paused = True
    tutor.moderation_note = 'Private moderation test note'
    tutor.save(update_fields=['owner_paused', 'moderation_note'])
    assert api.get_ok('/me/favorites') == []
    export = api.call('post', '/me/data/export', {'password': 'Local-only-password!'}, 200)
    assert export.json()['favoriteTutorIds'] == [tutor.pk]
    assert export['Cache-Control'] == 'no-store'
    assert b'Private moderation test note' not in export.content
    assert owner.email.encode() not in export.content
    api.force_authenticate(user=other)
    assert api.post_ok('/me/data/export', {'password': 'Local-only-password!'})['favoriteTutorIds'] == []
    api.force_authenticate(user=student)
    api.call('delete', '/me/favorites/' + tutor.pk, status=204)
    assert api.post_ok('/me/data/export', {'password': 'Local-only-password!'})['favoriteTutorIds'] == []
