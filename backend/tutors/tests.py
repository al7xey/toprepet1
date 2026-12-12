from accounts.serializers import SIGNUP_TERMS_VERSION
import io

import pytest
from django.core.management import call_command
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from PIL import Image

from conftest import Api
from tutors.models import student_price


@pytest.fixture
def demo(db):
    call_command('seed_demo', verbosity=0)


def test_student_price_matches_frontend_rounding():
    assert student_price(2000) == 2200
    assert student_price(1600) == 1760
    assert student_price(1333) == round(1333 * 1.1)
    assert student_price(5) == 6  # половина округляется вверх, как Math.round


def test_catalog_filters_sorting_and_pagination(api, demo):
    page = api.get_ok('/tutors', {'limit': 4})
    assert page['total'] == 10 and len(page['items']) == 4 and page['nextCursor'] == '4'
    assert page['items'][0]['id'] == 'anna-sokolova' and page['items'][0]['studentPrice'] == 1650
    second = api.get_ok('/tutors', {'limit': 4, 'cursor': page['nextCursor']})
    assert second['items'][0]['id'] != page['items'][0]['id']
    assert api.get_ok('/tutors', {'query': 'АНГЛИЙСК', 'limit': 50})['total'] >= 1
    assert api.get_ok('/tutors', {'priceMax': 800, 'limit': 50})['total'] == 0
    assert api.get_ok('/tutors', {'priceMin': 100000, 'limit': 50})['total'] == 0
    assert api.get_ok('/tutors', {'priceMin': 1, 'limit': 50})['total'] > 0
    assert all(t['introMinutes'] > 0 for t in api.get_ok('/tutors', {'hasIntro': 'true', 'limit': 50})['items'])
    prices = [t['studentPrice'] for t in api.get_ok('/tutors', {'sort': 'price_desc', 'limit': 50})['items']]
    assert prices == sorted(prices, reverse=True)
    assert api.call('get', '/tutors', {'limit': 'abc'}).status_code == 400
    subjects = ['Английский язык', 'Физика']
    combined = api.get_ok('/tutors', {'subjects': subjects, 'limit': 50})
    separate = [api.get_ok('/tutors', {'subject': subject, 'limit': 50}) for subject in subjects]
    expected_ids = {t['id'] for result in separate for t in result['items']}
    assert len(expected_ids) > 1
    assert {t['id'] for t in combined['items']} == expected_ids


def test_draft_profile_is_not_public_but_visible_to_its_owner(api, demo):
    api.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'tutor', 'name': 'Ирина', 'email': 'irina.t@mail.ru', 'password': 'Strong-local-test-42!'}, 201)
    tutor_id = api.get_ok('/auth/me')['tutorId']
    assert api.get_ok(f'/tutors/{tutor_id}')['status'] == 'draft'
    assert tutor_id not in [t['id'] for t in api.get_ok('/tutors', {'limit': 50})['items']]
    anonymous = Api()
    assert anonymous.call('get', f'/tutors/{tutor_id}').status_code == 404
    assert anonymous.call('get', '/tutors/nope').status_code == 404


def test_slots_follow_week_exceptions_and_booked_lessons(api, demo):
    api.login_as('ekaterina@toprepet.ru')
    slots = api.get_ok('/tutors/ekaterina-morozova/slots', {'from': timezone.now().isoformat(), 'days': 14})
    free = [s for s in slots if s['available']]
    assert free and all(s['start'].endswith('Z') for s in slots)
    day = free[0]['start'][:10]
    assert api.call('put', f'/tutor/schedule/exceptions/{day}', {'kind': 'off', 'intervals': []}, 200)
    after = api.get_ok('/tutors/ekaterina-morozova/slots', {'from': free[0]['start'], 'days': 1})
    assert [s for s in after if s['start'][:10] == day and s['available']] == []
    api.call('delete', f'/tutor/schedule/exceptions/{day}', status=200)
    assert len(api.get_ok('/tutors/ekaterina-morozova/slots', {'from': free[0]['start'], 'days': 1})) >= 1


def test_week_validation_and_normalisation(api, demo):
    api.login_as('ekaterina@toprepet.ru')
    bad = api.call('put', '/tutor/schedule', {'days': [{'weekday': 1, 'intervals': [{'from': '21:00', 'to': '18:00'}]}]})
    assert bad.status_code == 400
    ok = api.call('put', '/tutor/schedule', {'days': [{'weekday': 2, 'intervals': [{'from': '10:00', 'to': '12:00'}]}]}, 200).json()
    assert len(ok['days']) == 7 and ok['days'][1]['intervals'] == [{'from': '10:00', 'to': '12:00'}] and ok['days'][0]['intervals'] == []


def test_profile_edit_rejects_contacts_and_stays_public(api, demo):
    api.login_as('ekaterina@toprepet.ru')
    assert api.call('patch', '/tutor/profile', {'about': 'Пишите мне в t.me/anastasia'}).status_code == 400
    profile = api.call('patch', '/tutor/profile', {'headline': 'Английский для школьников', 'price': 1500, 'introMinutes': 15, 'subjects': ['Английский', 'История']}, 200).json()
    assert profile['status'] == 'published' and profile['price'] == 1500
    assert Api().call('get', '/tutors/ekaterina-morozova').status_code == 200
    admin = Api()
    admin.login_as('admin@toprepet.ru')
    admin.post_ok('/admin/profiles/ekaterina-morozova', {'approve': True})
    card = api.get_ok('/tutors/ekaterina-morozova')
    assert card['studentPrice'] == 1650 and card['cardSubjects'] == 'Английский / История' and card['introMinutes'] == 15


def test_new_profile_is_published_immediately_and_needs_schedule(api, demo):
    api.post_ok('/auth/signup', {'termsVersion': SIGNUP_TERMS_VERSION, 'role': 'tutor', 'name': 'Ирина', 'email': 'irina.t@mail.ru', 'password': 'Strong-local-test-42!'}, 201)
    assert 'Заполните' in api.call('post', '/tutor/profile/submit').json()['message']
    api.call('patch', '/tutor/profile', {'headline': 'Математика', 'about': 'Преподаю математику десять лет', 'subjects': ['Математика'], 'price': 1500, 'introMinutes': 15}, 200)
    assert 'расписании' in api.call('post', '/tutor/profile/submit').json()['message']
    api.call('put', '/tutor/schedule', {'days': [{'weekday': 1, 'intervals': [{'from': '10:00', 'to': '14:00'}]}]}, 200)
    assert api.post_ok('/tutor/profile/submit')['status'] == 'published'
    assert api.get_ok('/auth/me')['onboarded'] is True


def test_only_tutors_reach_cabinet_endpoints(api, demo):
    api.login_as('olga@mail.ru')
    assert api.call('get', '/tutor/profile').status_code == 403
    assert Api().call('get', '/tutor/profile').status_code == 401


def png(size=(20, 20)):
    buf = io.BytesIO()
    Image.new('RGB', size, 'orange').save(buf, 'PNG')
    return buf.getvalue()


def test_photo_and_document_upload_rules(api, demo, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    api.login_as('ekaterina@toprepet.ru')
    ok = api.post('/tutor/photo', {'file': SimpleUploadedFile('a.png', png(), 'image/png')}, format='multipart')
    assert ok.status_code == 200 and ok.json()['url'].endswith('.png')
    fake = api.post('/tutor/photo', {'file': SimpleUploadedFile('a.png', b'not an image', 'image/png')}, format='multipart')
    assert fake.status_code == 400
    doc = api.post('/tutor/documents', {'title': 'Диплом магистра', 'file': SimpleUploadedFile('d.pdf', b'%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF', 'application/pdf')}, format='multipart')
    assert doc.status_code == 201 and doc.json()['status'] == 'checking'
    assert any(d['title'] == 'Диплом магистра' for d in api.get_ok('/tutor/documents'))
    exe = api.post('/tutor/documents', {'title': 'Вирус', 'file': SimpleUploadedFile('d.exe', b'MZ', 'application/octet-stream')}, format='multipart')
    assert exe.status_code == 400


def test_overlapping_week_and_extra_intervals_give_each_slot_once(api, demo):
    from datetime import timedelta

    from django.utils import timezone

    from services.slots import slots_for
    from tutors.models import ScheduleException, Tutor

    tutor = Tutor.objects.first()
    day = (timezone.now() + timedelta(days=5)).date()
    ScheduleException.objects.update_or_create(tutor=tutor, date=day, defaults={'kind': 'extra', 'intervals': [{'from': '10:00', 'to': '23:00'}]})
    starts = [s['start'] for s in slots_for(tutor, timezone.now(), 8)]
    assert len(starts) == len(set(starts))

def test_admin_can_hide_published_profile_and_owner_cannot_republish(api, demo):
    from tutors.models import Tutor
    api.login_as('admin@toprepet.ru')
    assert any(item['tutorId'] == 'ekaterina-morozova' for item in api.get_ok('/admin/profiles'))
    assert api.post_ok('/admin/profiles/ekaterina-morozova', {'approve': False, 'note': 'Проверьте данные'})['status'] == 'hidden'
    assert Api().call('get', '/tutors/ekaterina-morozova').status_code == 404
    api.login_as('ekaterina@toprepet.ru')
    assert api.call('post', '/tutor/profile/submit').status_code == 400
    assert Tutor.objects.get(pk='ekaterina-morozova').status == 'hidden'
    api.login_as('admin@toprepet.ru')
    assert api.post_ok('/admin/profiles/ekaterina-morozova', {'approve': True})['status'] == 'published'
    assert Api().call('get', '/tutors/ekaterina-morozova').status_code == 200


def test_date_replace_differs_from_extra_and_keeps_confirmed_lesson(api, demo):
    from datetime import datetime, time, timedelta
    from zoneinfo import ZoneInfo
    from lessons.models import Lesson

    api.login_as('ekaterina@toprepet.ru')
    msk = ZoneInfo('Europe/Moscow')
    day = timezone.now().astimezone(msk).date() + timedelta(days=5)
    params = {'from': datetime.combine(day, time(0), tzinfo=msk).isoformat(), 'days': 1}
    schedule_url = f'/tutor/schedule/exceptions/{day}'
    week = [{'weekday': day.isoweekday(), 'intervals': [{'from': '10:00', 'to': '12:00'}]}]
    api.call('put', '/tutor/schedule', {'days': week}, 200)
    lesson = Lesson.objects.get(pk='l-1')
    lesson.start = datetime.combine(day, time(10), tzinfo=msk)
    lesson.save(update_fields=['start'])
    baseline = api.get_ok(f'/lessons/{lesson.pk}')
    slot_url = '/tutors/ekaterina-morozova/slots'
    intervals = [{'from': '18:00', 'to': '20:00'}]
    api.call('put', schedule_url, {'kind': 'extra', 'intervals': intervals}, 200)
    assert len(api.get_ok(slot_url, params)) == 4
    api.call('put', schedule_url, {'kind': 'replace', 'intervals': intervals}, 200)
    assert [s['start'][11:16] for s in api.get_ok(slot_url, params)] == ['15:00', '16:00']
    api.call('put', schedule_url, {'kind': 'off', 'intervals': []}, 200)
    assert api.get_ok(slot_url, params) == []
    assert api.get_ok(f'/lessons/{lesson.pk}') == baseline


def test_catalog_search_uses_public_specialties_and_all_terms(api, settings, db):
    from django.utils import timezone
    from learning.models import StudyTopic, TutorMaterial
    from tutors.models import Tutor

    settings.DEBUG = False
    from accounts.models import User

    split_owner = User.objects.create_user('search-match-1@example.invalid', role='tutor')
    exact_owner = User.objects.create_user('search-match-2@example.invalid', role='tutor')
    split = Tutor.objects.create(user=split_owner, name='Первая анкета', headline='Физика 8–11 класс', intro='Готовлю к ЕГЭ и ОГЭ', status='published', sort_order=1)
    exact = Tutor.objects.create(user=exact_owner, name='Вторая анкета', headline='Физика ЕГЭ', status='published', sort_order=30)
    author = Tutor.objects.create(name='Автор', status='draft')
    material = TutorMaterial.objects.create(tutor=author, title='Закон Ома', subject='Физика', body='Пример задачи')
    StudyTopic.objects.create(material=material, subject_key='phys', slug='ohm', quiz=[], published=True)
    split.study_topic_keys = ['phys/ohm']
    split.save(update_fields=['study_topic_keys'])
    material2 = TutorMaterial.objects.create(tutor=author, title='Секретная термодинамика', subject='Физика', body='Черновик')
    StudyTopic.objects.create(material=material2, subject_key='phys', slug='draft', quiz=[], published=False)
    split.study_topic_keys.append('phys/draft')
    split.save(update_fields=['study_topic_keys'])

    def search(query):
        return [r['id'] for r in api.get_ok('/tutors', {'query': query})['items']]

    assert search('ФИЗИКА   ЕГЭ') == [exact.id, split.id]
    assert set(search('егэ физика')) == {exact.id, split.id}
    assert search('егэ ома') == [split.id]
    assert search('термодинамика') == []
    StudyTopic.objects.filter(material=material).update(withdrawn_at=timezone.now())
    assert search('егэ ома') == []
    StudyTopic.objects.filter(material=material).update(withdrawn_at=None, demo=True)
    assert search('егэ ома') == []


def test_publication_is_marked_pending_until_review_and_hidden_revision_is_reviewed(api, demo):
    from datetime import timedelta

    from django.utils import timezone
    from tutors.models import Tutor

    owner, admin = api, Api()
    owner.login_as('ekaterina@toprepet.ru')
    admin.login_as('admin@toprepet.ru')
    public = Api()
    tutor_id = 'ekaterina-morozova'
    path = f'/admin/profiles/{tutor_id}'

    assert public.get_ok(f'/tutors/{tutor_id}')['moderationPending']
    assert admin.post_ok(path, {'approve': True})['moderationPending'] is False
    current = owner.get_ok('/tutor/profile')
    payload = {'headline': current['headline']}
    assert owner.call('patch', '/tutor/profile', payload, 200).json()['moderationPending'] is False

    hidden = admin.post_ok(path, {'approve': False, 'note': 'Уточните описание'})
    assert hidden['status'] == 'hidden'
    owner.call('post', '/tutor/profile/submit', {}, 400)
    owner.call('patch', '/tutor/profile', {'headline': 'Английский для старшеклассников'}, 200)
    assert owner.post_ok('/tutor/profile/submit')['status'] == 'review'
    assert owner.post_ok('/tutor/profile/submit')['status'] == 'review'
    assert sum(n['title'] == 'Анкета повторно на проверке' for n in admin.get_ok('/me/notifications')) == 1
    public.call('get', f'/tutors/{tutor_id}', status=404)
    item = next(i for i in admin.get_ok('/admin/profiles') if i['tutorId'] == tutor_id)
    assert item['profile']['status'] == 'review' and item['profile']['moderationPending']
    outdated = item['submittedAt']
    Tutor.objects.filter(pk=tutor_id).update(submitted_at=timezone.now() + timedelta(seconds=1))
    admin.call('post', path, {'approve': True, 'expectedSubmittedAt': outdated}, 409)
    public.call('get', f'/tutors/{tutor_id}', status=404)
    Tutor.objects.filter(pk=tutor_id).update(submitted_at=timezone.now())
    assert admin.post_ok(path, {'approve': True})['status'] == 'published'
    assert public.get_ok(f'/tutors/{tutor_id}')['moderationPending'] is False
    assert any(n['title'] == 'Анкета опубликована' for n in owner.get_ok('/me/notifications'))


def test_filtered_catalog_keeps_exact_total_and_term_boundaries(api, demo):
    from tutors.models import Tutor

    # Legacy short-form subjects match the start of the requested name only.
    Tutor.objects.filter(pk='ekaterina-morozova').update(subjects=['Английский'], help_topics=['Грамматика'])
    filtered = {'query': 'английск', 'subject': 'Английский язык', 'limit': 1}
    first = api.get_ok('/tutors', filtered)
    assert first['total'] >= 1
    assert first['items'][0]['id'] == 'ekaterina-morozova'
    past_end = api.get_ok('/tutors', {**filtered, 'cursor': first['total']})
    assert past_end == {'items': [], 'total': first['total'], 'nextCursor': None}
    empty = api.get_ok('/tutors', {**filtered, 'query': 'Несуществующая тема Зоология'})
    assert empty == {'items': [], 'total': 0, 'nextCursor': None}
    topic_matches = api.get_ok('/tutors', {'subject': 'Грамматика'})
    assert 'ekaterina-morozova' in [item['id'] for item in topic_matches['items']]
    # Do not accept substrings or SQL pattern markers as array member matches.
    for bad_subject in ('нглийский', 'Грамматик', 'Англ%'):
        assert api.get_ok('/tutors', {'subject': bad_subject})['total'] == 0
