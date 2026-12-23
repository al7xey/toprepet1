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


@pytest.mark.parametrize(('text', 'amount'), [
    ('до 2 тыс.', 2000), ('бюджет: до 2,5 тысячи', 2500), ('максимум 2\u202f000 ₽', 2000),
    ('не больше 2.000 руб.', 2000), ('1600 ₽', 1600), ('до 2к', 2000),
    ('учится в 9 классе', None), ('до 11 класса', None), ('бюджет ' + '9' * 310, None),
])
def test_budget_amounts(text, amount):
    from assistant.rules import extract

    assert extract(text).get('budgetMax') == amount


def test_budget_excludes_more_expensive_tutors(world):
    from tutors.models import Tutor

    Tutor.objects.filter(pk='anna-sokolova').update(price=2500)
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    response = say(olga, thread['id'], 'Подбери репетитора по математике, до 2 тыс.')['messages'][1]
    assert response['draft']['budgetMax'] == 2000
    assert all(match['tutor']['studentPrice'] <= 2000 for match in response['tutors'])
    assert 'anna-sokolova' not in [match['tutor']['id'] for match in response['tutors']]
    increased = say(olga, thread['id'], 'Покажи репетиторов по математике до 3 тыс.')['messages'][1]
    assert any(match['tutor']['id'] == 'anna-sokolova' for match in increased['tutors'])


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


def test_history_cursor_keeps_equal_timestamps_private_and_survives_deletion(world):
    from django.utils import timezone

    from accounts.models import User
    from assistant.models import AssistantThread

    owner = User.objects.get(email='olga@mail.ru')
    other = User.objects.get(email='irina.demo@mail.ru')
    ids = [f'at-history-{i:03d}' for i in range(104)]
    AssistantThread.objects.bulk_create([AssistantThread(id=thread_id, user=owner) for thread_id in ids])
    AssistantThread.objects.create(id='at-other-student', user=other)
    # Force duplicate timestamps to exercise the ID tie-break, with microseconds.
    AssistantThread.objects.all().update(updated_at=timezone.now().replace(microsecond=123456))
    client = world['olga']
    first = client.get_ok('/assistant/threads', {'cursor': ''})
    legacy = client.get_ok('/assistant/threads')
    assert first['items'] == legacy
    assert [item['id'] for item in legacy] == ids[54:][::-1]
    assert first['nextCursor']

    # A stable cursor does not require the boundary row to exist.
    client.call('delete', f'/assistant/threads/{ids[54]}', status=204)
    middle = client.get_ok('/assistant/threads', {'cursor': first['nextCursor']})
    last = client.get_ok('/assistant/threads', {'cursor': middle['nextCursor']})
    assert [item['id'] for item in middle['items'] + last['items']] == ids[:54][::-1]
    assert last['nextCursor'] is None
    assert client.get_ok(f'/assistant/threads/{ids[0]}')['thread']['id'] == ids[0]

    assert world['other'].get_ok('/assistant/threads', {'cursor': first['nextCursor']}) == {
        'items': [], 'nextCursor': None,
    }
    world['other'].call('get', f'/assistant/threads/{ids[0]}', status=404)
    world['tutor'].call('get', '/assistant/threads', {'cursor': ''}, status=403)
    client.call('get', '/assistant/threads', {'cursor': 'bad-date|at-history-042'}, status=400)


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


def test_status_reports_missing_model(world, settings):
    settings.ASSISTANT_PHOTO_PROVIDER = 'disabled'
    status = world['olga'].get_ok('/assistant/status')
    assert status['ai'] is False and status['photo'] is False and status['matching'] is True


def test_every_catalog_subject_is_recognized_without_substitution():
    from assistant.rules import SUBJECTS, extract

    for subject, aliases in SUBJECTS.items():
        if aliases:
            assert extract(f'Подбери репетитора: {subject}')['subjects'] == [subject]


def test_plain_task_question_goes_to_tutor_mode_not_matching(world):
    olga = world['olga']
    thread = olga.post_ok('/assistant/threads', status=201)['thread']
    reply = say(olga, thread['id'], 'Как решить уравнение x^2 - 5x + 6 = 0?')
    answer = reply['messages'][1]
    assert answer['tutors'] == [] and answer['draft'] is None and 'нейросетью' in answer['text']


def test_plain_removes_latex_and_markdown():
    from assistant.formatting import plain
    text = plain('### Ответ:\n$$ x = \\frac{-b \\pm \\sqrt{D}}{2a} $$ **готово**')
    assert text == 'Ответ:\nx = (-b ± √(D))/(2a) готово'


def test_plain_reads_like_school_notation():
    from assistant.formatting import plain
    text = plain('S = \\frac{1}{2}ab\\sin{\\gamma}, угол $30^\\circ$, $\\frac{a+b}{2}$, $\\alpha + \\beta$, $\\frac{1}{2}\\cdot 4\\cdot 6$')
    assert text == 'S = 1/2 ab sin γ, угол 30°, (a+b)/2, α + β, 1/2 · 4 · 6'
    assert '$' not in text and '\\' not in text and '#' not in text and '**' not in text


def test_plain_handles_real_model_output():
    from assistant.formatting import plain
    sample = '### Шаг 2\n$$ x_{1,2} = \\frac{-b \\pm \\sqrt{D}}{2a} $$\nОтвет: $x_1 = 2, \\quad x_2 = 3$ \\( \\cdot \\) **готово**\n---'
    text = plain(sample)
    assert 'x_1,2 = (-b ± √(D))/(2a)' in text and 'x_1 = 2, x_2 = 3' in ' '.join(text.split())
    assert not any(mark in text for mark in ('$', '\\', '#', '**', '---'))


FORMAT_INPUT = 'Степень: $x^{n+1}$\nExcel: `=$A$2*B3`\n\n```python\nfor x in [2]:\n    print(x**3)\n```\nБез ограды: print(2**3)\n=$A$2*B3'
FORMAT_EXPECTED = 'Степень: x^(n+1)\nExcel: =$A$2*B3\n\nfor x in [2]:\n    print(x**3)\nБез ограды: print(2**3)\n=$A$2*B3'


def test_study_response_preserves_formula_code_and_excel(world, monkeypatch):
    from assistant import llm

    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: FORMAT_INPUT)
    client = world['olga']
    thread = client.post_ok('/assistant/threads', status=201)['thread']
    assert say(client, thread['id'], 'Объясни, как работает формула')['messages'][1]['text'] == FORMAT_EXPECTED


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


def test_study_answer_recommends_only_canonical_subject(world, monkeypatch):
    from urllib.parse import parse_qs, urlsplit

    from assistant import llm

    responses = iter([
        'SUBJECT: Математика\nПримените определение логарифма.',
        'SUBJECT: Математика&topic=логарифмы\nОтвет без достоверного предмета.',
        'SUBJECT: UNKNOWN\nОбъяснение.',
    ])
    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: next(responses))
    client = world['olga']
    thread = client.post_ok('/assistant/threads', status=201)['thread']
    tid = thread['id']
    answer = say(client, tid, 'Как решить логарифмы?')['messages'][1]
    url = urlsplit(answer['subjectCatalogUrl'])
    assert url.path == '/teachers/' and not url.netloc and not url.fragment
    assert parse_qs(url.query) == {'subject': ['Математика']}
    assert answer['text'] == 'Примените определение логарифма.'
    for expected in ('Ответ без достоверного предмета.', 'Объяснение.'):
        response = say(client, tid, 'Объясни это задание')['messages'][1]
        assert response['text'] == expected
        assert response.get('subjectCatalogUrl') is None and not response['needsSubject']
        assert not response['tutors'] and response['draft'] is None
    history = client.get_ok(f'/assistant/threads/{tid}')['messages']
    assert history[2]['subjectCatalogUrl'] == answer['subjectCatalogUrl']


def test_study_quota_is_per_account_and_survives_history_deletion(world, monkeypatch, settings):
    from assistant import llm

    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 2
    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: 'Тестовый ответ')
    client = world['olga']
    first = client.post_ok('/assistant/threads', status=201)['thread']['id']
    say(client, first, 'Объясни первое задание')
    assert client.call('delete', f'/assistant/threads/{first}').status_code == 204
    second = client.post_ok('/assistant/threads', status=201)['thread']['id']
    say(client, second, 'Объясни второе задание')
    # A fresh authenticated client uses the same durable account bucket.
    another_session = Api()
    another_session.login_as('olga@mail.ru')
    third = another_session.post_ok('/assistant/threads', status=201)['thread']['id']
    assert another_session.call('post', f'/assistant/threads/{third}/messages',
                                {'text': 'Объясни третье задание'}).status_code == 429
    other = world['other']
    other_tid = other.post_ok('/assistant/threads', status=201)['thread']['id']
    say(other, other_tid, 'Объясни задание')


def test_guest_cannot_send_text_or_photo(world):
    client = world['olga']
    tid = client.post_ok('/assistant/threads', status=201)['thread']['id']
    guest = Api()
    assert guest.call('post', f'/assistant/threads/{tid}/messages', {'text': 'Объясни'}).status_code == 401
    assert guest.call('post', f'/assistant/threads/{tid}/photo', {}).status_code == 401


def test_daily_successes_exclude_provider_errors(world, monkeypatch, settings):
    from assistant import llm, quota
    from django.utils import timezone
    from accounts.models import User

    settings.PLUS_PREVIEW = True
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 100
    client = world['olga']
    uid = User.objects.get(email='olga@mail.ru').pk
    thread = client.post_ok('/assistant/threads', status=201)['thread']['id']
    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: '')
    say(client, thread, 'Объясни задание')
    assert quota.successful_answers(uid, timezone.now()) == 0
    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: 'Тестовый ответ')
    for _ in range(10):
        say(client, thread, 'Объясни задачу')
    assert client.call('post', f'/assistant/threads/{thread}/messages', {'text': 'Ещё вопрос'}).status_code == 429
    client.post_ok('/me/practice', {'action': 'trial', 'revision': 0})
    say(client, thread, 'Объясни ещё раз')
