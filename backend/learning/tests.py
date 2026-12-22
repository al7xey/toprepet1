import pytest
from django.core.management import call_command

from conftest import Api


@pytest.fixture
def world(db):
    call_command('seed_demo', verbosity=0)
    clients = {}
    for key, email in (('olga', 'olga@mail.ru'), ('tutor', 'ekaterina@toprepet.ru'), ('other', 'irina.demo@mail.ru'), ('anna', 'anna@toprepet.ru'), ('admin', 'admin@toprepet.ru')):
        clients[key] = Api()
        clients[key].login_as(email)
    return clients


RECORD = {'covered': 'Past Simple и неправильные глаголы', 'difficulties': 'Путает формы глаголов', 'nextTask': 'Составить 10 предложений в Past Simple'}


def test_tutor_writes_record_student_answers_tutor_reviews(world):
    tutor, olga = world['tutor'], world['olga']
    assert olga.call('put', '/lessons/l-4/record', RECORD).status_code == 403
    assert tutor.call('put', '/lessons/l-2/record', RECORD).status_code == 400  # занятие ещё не завершено
    saved = tutor.call('put', '/lessons/l-4/record', RECORD, 200).json()
    assert saved['taskStatus'] == 'assigned' and saved['subject'] == 'Английский язык'
    assert olga.get_ok('/lessons/l-4/record')['covered'] == RECORD['covered']
    assert olga.call('post', '/lessons/l-4/record/review', {'accept': True}).status_code == 403
    answered = olga.post_ok('/lessons/l-4/record/answer', {'text': 'I went to school. She saw a film.'})
    assert answered['taskStatus'] == 'submitted'
    assert tutor.get_ok('/lessons/l-4/record')['studentAnswer'].startswith('I went')
    assert tutor.call('post', '/lessons/l-4/record/review', {'accept': False, 'feedback': ''}).status_code == 400
    assert tutor.post_ok('/lessons/l-4/record/review', {'accept': False, 'feedback': 'Проверьте глагол go'})['taskStatus'] == 'revision'
    assert olga.post_ok('/lessons/l-4/record/answer', {'text': 'I went. She saw.'})['taskStatus'] == 'submitted'
    assert tutor.post_ok('/lessons/l-4/record/review', {'accept': True, 'feedback': 'Верно'})['taskStatus'] == 'checked'
    assert olga.call('post', '/lessons/l-4/record/answer', {'text': 'ещё раз'}).status_code == 400


def test_strangers_cannot_read_or_change_records(world):
    world['tutor'].post_ok('/lessons/l-4/record', RECORD) if False else world['tutor'].call('put', '/lessons/l-4/record', RECORD, 200)
    for client in (world['other'], world['anna']):
        assert client.call('get', '/lessons/l-4/record').status_code == 404
    assert world['other'].call('post', '/lessons/l-4/record/answer', {'text': 'x'}).status_code in (403, 404)
    assert world['anna'].call('put', '/lessons/l-4/record', RECORD).status_code == 404
    assert Api().call('get', '/lessons/l-4/record').status_code == 401


def test_history_summary_and_subject_filter(world):
    tutor, olga = world['tutor'], world['olga']
    tutor.call('put', '/lessons/l-4/record', RECORD, 200)
    history = olga.get_ok('/me/learning-history')
    assert history['subjects'] == ['Английский язык'] and len(history['items']) == 1
    assert olga.get_ok('/me/learning-history', {'subject': 'Физика'})['items'] == []
    summary = olga.get_ok('/me/learning-summary')
    assert summary['tasks']['assigned'] == 1 and summary['completedLessons'] >= 1 and summary['openTasks'][0]['lessonId'] == 'l-4'
    assert world['other'].get_ok('/me/learning-history')['items'] == []


def test_share_is_chosen_by_student_and_can_be_revoked(world):
    tutor, olga, anna = world['tutor'], world['olga'], world['anna']
    record = tutor.call('put', '/lessons/l-4/record', RECORD, 200).json()
    olga.post_ok('/lessons/l-4/record/answer', {'text': 'личный ответ ученика'})
    assert anna.get_ok('/tutor/shared-history') == []
    assert world['other'].call('post', '/me/history-shares', {'tutorId': 'anna-sokolova', 'recordIds': [record['id']]}).status_code == 400
    share = olga.post_ok('/me/history-shares', {'tutorId': 'anna-sokolova', 'recordIds': [record['id']]}, 201)
    shared = anna.get_ok('/tutor/shared-history')
    assert shared[0]['studentName'] == 'Ольга' and shared[0]['records'][0]['covered'] == RECORD['covered']
    assert 'studentAnswer' not in shared[0]['records'][0] and 'plan' not in shared[0]['records'][0]
    active = olga.get_ok('/me/history-shares')[0]
    assert active['id'] == share['id']
    assert active['records'] == [{key: record[key] for key in ('id', 'subject', 'lessonStart')}]
    assert world['other'].call('delete', f"/me/history-shares/{share['id']}").status_code == 404
    olga.call('delete', f"/me/history-shares/{share['id']}", None, 204)
    assert anna.get_ok('/tutor/shared-history') == [] and olga.get_ok('/me/history-shares') == []


def test_plan_is_saved_by_tutor_and_visible_to_student_only_after_sending(world):
    tutor, olga = world['tutor'], world['olga']
    assert olga.call('put', '/lessons/l-1/plan', {'text': 'x', 'share': True}).status_code == 403
    tutor.call('put', '/lessons/l-1/plan', {'text': '1. Повторение\n2. Практика', 'share': False}, 200)
    assert olga.get_ok('/lessons/l-1/record') is None
    assert tutor.get_ok('/lessons/l-1/record')['plan'].startswith('1. Повторение')
    tutor.call('put', '/lessons/l-1/plan', {'text': '1. Повторение\n2. Практика', 'share': True}, 200)
    assert olga.get_ok('/lessons/l-1/record')['plan'].startswith('1. Повторение')


def test_ready_now_has_expiry_and_lists_only_active_published_tutors(world):
    tutor, olga = world['tutor'], world['olga']
    assert Api().get_ok('/ready-tutors') == []
    assert tutor.call('post', '/tutor/ready', {'minutes': 7}).status_code == 400
    assert olga.call('post', '/tutor/ready', {'minutes': 30}).status_code == 403
    until = tutor.post_ok('/tutor/ready', {'minutes': 30})['until']
    ready = Api().get_ok('/ready-tutors')
    assert [row['id'] for row in Api().get_ok('/tutors', {'readyNow': 'true'})['items']] == [row['tutor']['id'] for row in ready]
    assert ready[0]['tutor']['id'] == 'ekaterina-morozova' and ready[0]['until'] == until
    from learning.models import ReadyStatus
    from django.utils import timezone
    from datetime import timedelta
    ReadyStatus.objects.update(until=timezone.now() - timedelta(minutes=1))
    assert Api().get_ok('/ready-tutors') == [] and tutor.get_ok('/tutor/ready')['until'] is None
    tutor.post_ok('/tutor/ready', {'minutes': 60})
    assert tutor.call('delete', '/tutor/ready', None, 200).json()['until'] is None and Api().get_ok('/ready-tutors') == []


def test_materials_are_public_but_only_owner_manages_them(world):
    tutor, anna = world['tutor'], world['anna']
    made = tutor.post_ok('/tutor/materials', {'title': 'Past Simple: шпаргалка', 'subject': 'Английский язык', 'body': 'Правильные глаголы + ed.'}, 201)
    assert Api().get_ok('/tutors/ekaterina-morozova/materials')[0]['title'] == 'Past Simple: шпаргалка'
    assert tutor.call('post', '/tutor/materials', {'title': 'Звоните', 'body': 'пишите в telegram @someone или +7 999 123-45-67'}).status_code == 400
    assert anna.call('delete', f"/tutor/materials/{made['id']}").status_code == 404
    assert world['olga'].call('post', '/tutor/materials', {'title': 'x', 'body': 'y'}).status_code == 403
    tutor.call('delete', f"/tutor/materials/{made['id']}", None, 204)
    assert Api().get_ok('/tutors/ekaterina-morozova/materials') == []


def test_admin_metrics_are_for_admins_only_and_have_no_money(world):
    assert world['olga'].call('get', '/admin/metrics').status_code == 403
    assert world['tutor'].call('get', '/admin/metrics').status_code == 403
    world['tutor'].call('put', '/lessons/l-4/record', RECORD, 200)
    data = world['admin'].get_ok('/admin/metrics')
    assert data['tutors']['published'] == 10 and data['learning']['records'] == 1 and data['learning']['tasks']['assigned'] == 1
    assert data['users']['students'] >= 1 and 'payments' not in data and 'revenue' not in data


def test_metrics_counts_threads_only_after_an_actual_match(world):
    student, admin = world['olga'], world['admin']
    before = admin.get_ok('/admin/metrics')['assistant']['withMatches']
    thread = student.post_ok('/assistant/threads', status=201)['thread']['id']
    path = f'/assistant/threads/{thread}/messages'

    empty = student.post_ok(path, {'text': 'Подбери репетитора по математике, до 1 рубля'})['messages'][1]
    assert empty['draft'] is not None and empty['tutors'] == []
    assert admin.get_ok('/admin/metrics')['assistant']['withMatches'] == before

    for _ in range(2):
        result = student.post_ok(path, {'text': 'Покажи репетиторов по математике до 3 тыс.'})['messages'][1]
        assert result['tutors']
        assert admin.get_ok('/admin/metrics')['assistant']['withMatches'] == before + 1


def test_metrics_counts_the_same_available_tutors_as_the_public_list(world):
    from tutors.models import Tutor

    admin = world['admin']
    world['tutor'].post_ok('/tutor/ready', {'minutes': 30})
    assert len(Api().get_ok('/ready-tutors')) == admin.get_ok('/admin/metrics')['tutors']['readyNow'] == 1

    Tutor.objects.filter(pk='ekaterina-morozova').update(owner_paused=True)
    visible = Api().get_ok('/ready-tutors')
    stats = admin.get_ok('/admin/metrics')['tutors']
    assert len(visible) == stats['readyNow'] == 0
    assert stats['published'] == 9
