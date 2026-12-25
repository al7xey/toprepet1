from secrets import token_urlsafe
from accounts.models import User
from accounts.serializers import SIGNUP_TERMS_VERSION
import pytest
from django.core.management import call_command

from conftest import Api


@pytest.fixture
def world(db):
    call_command('seed_demo', verbosity=0)
    clients = {}
    for key, pk in (('olga', 'u-student'), ('tutor', 'u-tutor'), ('admin', 'u-admin')):
        clients[key] = Api()
        clients[key].force_authenticate(user=User.objects.get(pk=pk))
    return clients


TEXT = 'Очень понятно объясняет, после урока всё стало ясно.'


def second_reviewer():
    # Each learner can review this tutor once across contact and lesson entry points.
    from lessons.models import Lesson
    student = User.objects.create_user('second-learner@example.invalid', name='Второй ученик', role='student', email_verified=True)
    Lesson.objects.filter(pk='l-5').update(student=student)
    client = Api()
    client.force_authenticate(user=student)
    return client


def test_review_goes_through_moderation_and_changes_rating(world):
    olga, tutor, admin = world['olga'], world['tutor'], world['admin']
    review = olga.post_ok('/lessons/l-4/review', {'rating': 5, 'text': TEXT}, 201)
    assert review['status'] == 'pending'
    assert olga.get_ok('/tutors/ekaterina-morozova/reviews') == []
    assert tutor.get_ok('/me/reviews') == []
    queue = admin.get_ok('/admin/reviews')
    assert [r['id'] for r in queue] == [review['id']]
    assert queue[0]['tutorName'] == olga.get_ok('/tutors/ekaterina-morozova')['name']
    assert admin.post_ok(f'/admin/reviews/{review["id"]}', {'approve': True})['status'] == 'published'
    assert olga.get_ok('/tutors/ekaterina-morozova/reviews')[0]['text'] == TEXT
    assert any(n['link'] == f"/teachers/ekaterina-morozova#review-{review['id']}"
               for n in olga.get_ok('/me/notifications'))
    card = olga.get_ok('/tutors/ekaterina-morozova')
    assert card['rating'] == 5.0 and card['reviewsCount'] == 1
    assert olga.call('post', '/lessons/l-5/review', {'rating': 4, 'text': TEXT}).status_code == 409
    other = second_reviewer().post_ok('/lessons/l-5/review', {'rating': 4, 'text': 'Хорошо, но хотелось бы больше практики.'}, 201)
    admin.post_ok(f'/admin/reviews/{other["id"]}', {'approve': True})
    assert olga.get_ok('/tutors/ekaterina-morozova')['rating'] == 4.5
    assert admin.call('post', f'/admin/reviews/{other["id"]}', {'approve': False}).status_code == 400


def test_review_rules(world):
    olga, tutor = world['olga'], world['tutor']
    assert olga.call('post', '/lessons/l-4/review', {'rating': 5, 'text': '   '}).status_code == 400
    assert olga.call('post', '/lessons/l-4/review', {'rating': 7, 'text': TEXT}).status_code == 400
    assert olga.call('post', '/lessons/l-4/review', {'rating': 5, 'text': 'Пишите мне на почту contact@example.invalid, всё объясню'}).status_code == 400
    assert olga.call('post', '/lessons/l-1/review', {'rating': 5, 'text': TEXT}).status_code == 400  # урок ещё не прошёл
    assert tutor.call('post', '/lessons/l-4/review', {'rating': 5, 'text': TEXT}).status_code == 403
    olga.post_ok('/lessons/l-4/review', {'rating': 5, 'text': TEXT}, 201)
    assert olga.call('post', '/lessons/l-4/review', {'rating': 5, 'text': TEXT}).status_code == 409


def test_rejected_review_stays_hidden_and_tutor_replies_once(world):
    olga, tutor, admin = world['olga'], world['tutor'], world['admin']
    review = olga.post_ok('/lessons/l-4/review', {'rating': 1, 'text': 'Ужасный урок, не советую никому.'}, 201)
    assert tutor.call('post', f'/reviews/{review["id"]}/reply', {'text': 'Спасибо'}).status_code == 400  # ещё не опубликован
    admin.post_ok(f'/admin/reviews/{review["id"]}', {'approve': False, 'note': 'Опишите конкретные замечания о занятии.'})
    assert olga.get_ok('/tutors/ekaterina-morozova/reviews') == [] and Api().call('get', f'/reviews/{review["id"]}').status_code == 404
    assert olga.call('post', '/lessons/l-5/review', {'rating': 4, 'text': TEXT}).status_code == 409
    other = second_reviewer().post_ok('/lessons/l-5/review', {'rating': 5, 'text': 'Всё отлично, заниматься одно удовольствие.'}, 201)
    admin.post_ok(f'/admin/reviews/{other["id"]}', {'approve': True})
    assert tutor.post_ok(f'/reviews/{other["id"]}/reply', {'text': 'Спасибо большое!'})['reply'] == 'Спасибо большое!'
    assert tutor.call('post', f'/reviews/{other["id"]}/reply', {'text': 'Ещё раз'}).status_code == 409
    assert olga.call('post', f'/reviews/{other["id"]}/reply', {'text': 'Ответ ученика'}).status_code == 403


def test_reply_length_is_checked_before_publication(world):
    olga, tutor, admin = world['olga'], world['tutor'], world['admin']
    review = olga.post_ok('/lessons/l-4/review', {'rating': 5, 'text': TEXT}, 201)
    admin.post_ok(f'/admin/reviews/{review["id"]}', {'approve': True})
    path = f'/reviews/{review["id"]}/reply'
    supported = 'а' * 999 + '👍'
    before = olga.get_ok('/me/notifications')
    result = tutor.call('post', path, {'text': supported + 'Б'}, 400)
    assert '1000' in result.json()['message']
    assert tutor.get_ok(f'/reviews/{review["id"]}')['reply'] is None
    assert olga.get_ok('/me/notifications') == before
    assert tutor.post_ok(path, {'text': supported})['reply'] == supported
    assert any(n['link'] == f"/teachers/ekaterina-morozova#review-reply-{review['id']}"
               for n in olga.get_ok('/me/notifications'))
    assert tutor.call('post', path, {'text': 'Да'}, 409).json()['code'] == 'reply_exists'


def test_admin_endpoints_are_admin_only(world):
    for client in (world['olga'], world['tutor'], Api()):
        for path in ('/admin/disputes', '/admin/cancellations', '/admin/reviews', '/admin/profiles'):
            assert client.call('get', path).status_code in (401, 403)


def test_admin_does_not_infer_old_cancellation_time_from_payment(world):
    rows = world['admin'].get_ok('/admin/cancellations')
    assert rows[0]['lessonId'] == 'l-6' and rows[0]['by'] == 'student' and rows[0]['late'] is None


def test_profile_moderation_cycle(world):
    newbie = Api()
    newbie.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'tutor', 'name': 'Ирина', 'email': 'new-tutor@example.invalid', 'password': token_urlsafe(32)}, 201)
    newbie.call('patch', '/tutor/profile', {'headline': 'Математика', 'about': 'Преподаю математику десять лет', 'subjects': ['Математика'], 'price': 1500, 'introMinutes': 15}, 200)
    newbie.call('put', '/tutor/schedule', {'days': [{'weekday': 1, 'intervals': [{'from': '10:00', 'to': '14:00'}]}]}, 200)
    tutor_id = newbie.post_ok('/tutor/profile/submit')['slug']
    admin = world['admin']
    assert tutor_id in [q['tutorId'] for q in admin.get_ok('/admin/profiles') if q['profile']['status'] == 'published']
    assert admin.call('post', f'/admin/profiles/{tutor_id}', {'approve': False}).status_code == 400
    back = admin.post_ok(f'/admin/profiles/{tutor_id}', {'approve': False, 'note': 'Загрузите фото'})
    assert back['status'] == 'hidden' and back['moderationNote'] == 'Загрузите фото'
    assert newbie.get_ok('/tutor/profile')['moderationNote'] == 'Загрузите фото'
    assert newbie.call('post', '/tutor/profile/submit').status_code == 400
    assert admin.post_ok(f'/admin/profiles/{tutor_id}', {'approve': True})['status'] == 'published'
    assert tutor_id in [t['id'] for t in Api().get_ok('/tutors', {'limit': 50})['items']]
    assert any(n['title'] == 'Анкета опубликована' for n in newbie.get_ok('/me/notifications'))


def test_rejected_review_can_be_corrected_in_place_and_only_published_revision_counts(world):
    author, tutor, admin = world['olga'], world['tutor'], world['admin']
    original = author.post_ok('/lessons/l-4/review', {'rating': 1, 'text': TEXT}, 201)
    moderation = f"/admin/reviews/{original['id']}"
    admin.call('post', moderation, {'approve': False}, 400)
    note = 'Расскажите о содержании занятия без личных замечаний.'
    rejected = admin.post_ok(moderation, {'approve': False, 'note': note, 'expectedRevision': 1})
    assert rejected['status'] == 'rejected' and rejected['rejectionNote'] == note
    assert author.get_ok(f"/reviews/{original['id']}")['rejectionNote'] == note
    tutor.call('get', f"/reviews/{original['id']}", status=404)
    assert any(n['link'] == '/me/lessons/l-4/review' and n['text'] == note for n in author.get_ok('/me/notifications'))
    stranger = Api()
    stranger.force_authenticate(user=User.objects.get(pk='u-other'))
    url = '/lessons/l-4/review'
    updated = {'rating': 4, 'text': 'Упражнения помогли лучше понять окончания и порядок слов.'}
    stranger.call('patch', url, updated, 404)
    author.call('patch', url, {'rating': 4, 'text': ' '}, 400)
    sent = author.call('patch', url, updated, 200).json()
    assert sent['id'] == original['id'] and sent['revision'] == 2 and sent['status'] == 'pending'
    author.call('patch', url, updated, 409)
    assert author.get_ok('/tutors/ekaterina-morozova/reviews') == []
    admin.call('post', moderation, {'approve': True, 'expectedRevision': 1}, 409)
    published = admin.post_ok(moderation, {'approve': True, 'expectedRevision': 2})
    assert published['text'] == updated['text'] and published['rejectionNote'] is None
    all_published = author.get_ok('/tutors/ekaterina-morozova/reviews')
    assert [r['id'] for r in all_published] == [original['id']]
    card = author.get_ok('/tutors/ekaterina-morozova')
    assert (card['rating'], card['reviewsCount']) == (4.0, 1)


def test_conversation_review_needs_both_participants(world):
    from chats.models import Conversation, Message
    from reviews.models import Review
    from reviews import services
    from accounts.models import User
    student = world['olga']
    # Use the same seeded participants as the lesson review fixtures.
    tutor = User.objects.get(pk='u-tutor').tutor
    learner = User.objects.get(pk='u-student')
    chat, _ = Conversation.objects.get_or_create(tutor=tutor, student=learner)
    url = f'/conversations/{chat.pk}/review'
    Review.objects.filter(tutor=tutor).delete()
    Message.objects.filter(conversation=chat).delete()
    body = {'rating': 5, 'text': 'Ответили подробно, договорились о занятиях.'}
    assert student.call('post', url, body).status_code == 403
    Message.objects.create(conversation=chat, author=learner, kind='text', text='Здравствуйте')
    assert student.call('post', url, body).status_code == 403
    Message.objects.create(conversation=chat, author=tutor.user, kind='text', text='Добрый день')
    data = student.post_ok(url, body, 201)
    assert data['lessonId'] is None and data['authorNote'] == 'Общались на TopRepet'
    assert student.call('post', url, body).status_code == 409
    admin = User.objects.get(pk='u-admin')
    services.moderate(data['id'], True, actor=admin)
    assert student.get_ok(url)['status'] == 'published'


def test_conversation_review_resubmit_rejects_non_rejected_and_handles_orphaned_review(world):
    from chats.models import Conversation, Message
    from core.models import SecurityEvent
    from reviews.models import Review
    from reviews import services

    student, admin_api = world['olga'], world['admin']
    tutor = User.objects.get(pk='u-tutor').tutor
    learner = User.objects.get(pk='u-student')
    admin_user = User.objects.get(pk='u-admin')
    chat, _ = Conversation.objects.get_or_create(tutor=tutor, student=learner)
    url = f'/conversations/{chat.pk}/review'
    Review.objects.filter(tutor=tutor).delete()
    Message.objects.filter(conversation=chat).delete()
    Message.objects.create(conversation=chat, author=learner, kind='text', text='Здравствуйте')
    Message.objects.create(conversation=chat, author=tutor.user, kind='text', text='Добрый день')

    created = student.post_ok(url, {'rating': 4, 'text': 'Хорошее общение.'}, 201)
    # Non-rejected conversation review must return 409 (not crash with 500 NameError).
    conflict = student.call('patch', url, {'rating': 5, 'text': 'Правка до модерации.'}, 409)
    assert conflict.json()['code'] == 'review_not_rejected'

    # Author can inspect own pending conversation review; stranger cannot.
    assert student.get_ok(f"/reviews/{created['id']}")['id'] == created['id']
    stranger = Api()
    stranger.force_authenticate(user=User.objects.get(pk='u-other'))
    stranger.call('get', f"/reviews/{created['id']}", status=404)

    # Reject, then resubmit in place: revision increments and audit event is recorded.
    admin_api.post_ok(f"/admin/reviews/{created['id']}", {'approve': False, 'note': 'Добавьте подробности.'})
    resubmitted = student.call('patch', url, {'rating': 5, 'text': 'Ответили быстро и подробно.'}, 200).json()
    assert resubmitted['id'] == created['id']
    assert resubmitted['status'] == 'pending'
    assert resubmitted['revision'] == 2
    assert resubmitted['rejectionNote'] is None
    assert SecurityEvent.objects.filter(action='review.resubmit', object_id=created['id']).count() == 1

    # Orphaned review (both lesson and conversation removed via SET_NULL) must not crash GET / moderate / reply.
    orphaned = Review.objects.create(tutor=tutor, author_name='Удалённый', rating=5, text='Текст без привязки.')
    student.call('get', f'/reviews/{orphaned.pk}', status=404)
    assert admin_api.get_ok(f'/reviews/{orphaned.pk}')['id'] == orphaned.pk
    services.moderate(orphaned.pk, True, actor=admin_user)
    assert world['tutor'].post_ok(f'/reviews/{orphaned.pk}/reply', {'text': 'Спасибо за отзыв!'})['reply'] == 'Спасибо за отзыв!'
