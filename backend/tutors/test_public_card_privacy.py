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
