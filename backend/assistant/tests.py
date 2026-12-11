import pytest
from django.core.management import call_command

from conftest import Api
from requests_board.models import StudyRequest


@pytest.fixture
def world(db):
    call_command('seed_demo', verbosity=0)
    clients = {}
    for key, email in (('olga', 'olga@mail.ru'), ('tutor', 'ekaterina@toprepet.ru'), ('other', 'irina.demo@mail.ru')):
        clients[key] = Api()
        clients[key].login_as(email)
    return clients


def say(client, thread_id, text):
    return client.post_ok(f'/assistant/threads/{thread_id}/messages', {'text': text})


def test_conversation_asks_questions_then_matches_real_tutors(world):
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    first = say(olga, thread['id'], 'Нужен репетитор по математике для 11 класса, готовимся к ЕГЭ, бюджет до 2000 рублей')
    assert first['messages'][1]['tutors'] == [] and first['messages'][1]['source'] == 'rules'
    reply = say(olga, thread['id'], 'Плохо даются задачи с параметром')
    reply = say(olga, thread['id'], 'Будни вечером')
    answer = reply['messages'][1]
    assert answer['tutors'] and answer['tutors'][0]['tutor']['id'] == 'anna-sokolova'
    assert answer['tutors'][0]['reasons'] and answer['draft']['subjects'] == ['Математика']
    assert all(item['tutor']['subjects'] == ['Математика'] for item in answer['tutors'])
    saved = olga.get_ok(f"/assistant/threads/{thread['id']}")
    assert len(saved['messages']) == 7 and saved['thread']['matchedCount'] >= 1
    assert olga.get_ok('/assistant/threads')[0]['id'] == thread['id']


def test_explicit_request_skips_remaining_questions(world):
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    reply = say(olga, thread['id'], 'Подбери репетитора по химии для 9 класса')
    assert reply['messages'][1]['tutors'][0]['tutor']['id'] == 'mikhail-orlov'


def test_threads_are_private_and_students_only(world):
    olga, other, tutor = world['olga'], world['other'], world['tutor']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    say(olga, thread['id'], 'Нужен репетитор по физике')
    assert other.call('get', f"/assistant/threads/{thread['id']}").status_code == 404
    assert other.call('post', f"/assistant/threads/{thread['id']}/messages", {'text': 'привет'}).status_code == 404
    assert other.call('post', f"/assistant/threads/{thread['id']}/request", {'confirm': True}).status_code == 404
    assert other.call('delete', f"/assistant/threads/{thread['id']}").status_code == 404
    assert other.get_ok('/assistant/threads') == []
    assert tutor.call('get', '/assistant/threads').status_code == 403
    assert Api().call('get', '/assistant/threads').status_code == 401


def test_request_is_created_only_after_confirmation_and_only_once(world):
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    say(olga, thread['id'], 'Подбери репетитора по информатике, 10 класс, ЕГЭ')
    before = StudyRequest.objects.count()
    assert olga.call('post', f"/assistant/threads/{thread['id']}/request", {}).status_code == 400
    assert StudyRequest.objects.count() == before
    first = olga.post_ok(f"/assistant/threads/{thread['id']}/request", {'confirm': True}, 201)
    again = olga.post_ok(f"/assistant/threads/{thread['id']}/request", {'confirm': True})
    assert first['id'] == again['id'] and StudyRequest.objects.count() == before + 1
    assert first['subjects'] == ['Информатика'] and first['status'] == 'open'


def test_lesson_plan_is_for_tutors_and_labelled_as_template_without_model(world):
    tutor, olga = world['tutor'], world['olga']
    assert olga.call('post', '/assistant/lesson-plan', {'subject': 'Английский язык', 'topic': 'Past Simple'}).status_code == 403
    assert tutor.call('post', '/assistant/lesson-plan', {'subject': '', 'topic': ''}).status_code == 400
    plan = tutor.post_ok('/assistant/lesson-plan', {'subject': 'Английский язык', 'topic': 'Past Simple', 'minutes': 60})
    assert plan['source'] == 'template' and 'Past Simple' in plan['text']


def test_status_reports_missing_model(world):
    assert world['olga'].get_ok('/assistant/status')['ai'] is False


def test_plain_task_question_goes_to_tutor_mode_not_matching(world):
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    reply = say(olga, thread['id'], 'Как решить уравнение x^2 - 5x + 6 = 0?')
    answer = reply['messages'][1]
    assert answer['tutors'] == [] and answer['draft'] is None and 'нейросетью' in answer['text']


def test_plain_removes_latex_and_markdown():
    from assistant.views import plain
    text = plain('### Ответ:\n$$ x = \\frac{-b \\pm \\sqrt{D}}{2a} $$ **готово**')
    assert text == 'Ответ:\nx = (-b ± √(D))/(2a) готово'


def test_plain_reads_like_school_notation():
    from assistant.views import plain
    text = plain('S = \\frac{1}{2}ab\\sin{\\gamma}, угол $30^\\circ$, $\\frac{a+b}{2}$, $\\alpha + \\beta$, $\\frac{1}{2}\\cdot 4\\cdot 6$')
    assert text == 'S = 1/2 ab sin γ, угол 30°, (a+b)/2, α + β, 1/2 · 4 · 6'
    assert '$' not in text and '\\' not in text and '#' not in text and '**' not in text


def test_plain_handles_real_model_output():
    from assistant.views import plain
    sample = '### Шаг 2\n$$ x_{1,2} = \\frac{-b \\pm \\sqrt{D}}{2a} $$\nОтвет: $x_1 = 2, \\quad x_2 = 3$ \\( \\cdot \\) **готово**\n---'
    text = plain(sample)
    assert 'x_1,2 = (-b ± √(D))/(2a)' in text and 'x_1 = 2, x_2 = 3' in ' '.join(text.split())
    assert not any(mark in text for mark in ('$', '\\', '#', '**', '---'))


def test_photo_requires_a_real_image_and_a_student(world, settings, tmp_path):
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    settings.DEBUG = True
    from io import BytesIO
    from PIL import Image
    olga, tutor = world['olga'], world['tutor']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    path = f"/assistant/threads/{thread['id']}/photo"
    bad = BytesIO(b'not an image'); bad.name = 'x.jpg'
    assert olga.post(path, {'file': bad}, format='multipart').status_code == 400
    good = BytesIO(); Image.new('RGB', (40, 40), 'white').save(good, 'PNG'); good.seek(0); good.name = 'task.png'
    answer = olga.post(path, {'file': good}, format='multipart')
    assert answer.status_code == 202
    status = olga.get_ok(f"{path}/{answer.json()['id']}")
    assert status['status'] == 'queued' and 'messages' not in status
    assert tutor.post(path, {'file': good}, format='multipart').status_code == 403
