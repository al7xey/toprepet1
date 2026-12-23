"""Local synthetic API journeys. No paid calls or real identities."""
from datetime import UTC, datetime, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from conftest import Api
from . import llm, photos, quota
from .models import AssistantMessage


@pytest.fixture
def pupil(db, settings, monkeypatch, tmp_path):
    settings.PLUS_PREVIEW = True
    settings.DEBUG = True
    settings.PRIVATE_MEDIA_ROOT = tmp_path
    settings.ASSISTANT_PHOTO_PROVIDER = 'stub'
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 1
    settings.ASSISTANT_PHOTO_HOURLY_LIMIT = 1
    # Empty responses and timeouts aren't charged; this stub returns one useful answer.
    monkeypatch.setattr(llm, 'complete', lambda *args, **kwargs: 'Результат для учебного стенда')
    user = get_user_model().objects.create_user('pupil@example.invalid', role='student')
    api = Api()
    api.force_authenticate(user=user)
    return user, api


def thread(api):
    return '/assistant/threads/' + api.post_ok('/assistant/threads', status=201)['thread']['id']


def test_201st_normal_answer_then_temporary_pacing_never_blocks_exercises(pupil, monkeypatch):
    user, api = pupil
    moment = datetime(2026, 12, 23, 7, tzinfo=UTC)
    monkeypatch.setattr(timezone, 'now', lambda: moment)
    api.post_ok('/me/practice', {'action': 'trial', 'revision': 0})
    url = thread(api) + '/messages'
    body = {'text': 'Объясни, как сложить дроби'}
    for _ in range(201):
        # 201 ordinary API calls spread over a real-world interval; each response is stored.
        api.post_ok(url, body)
        moment += timedelta(seconds=15)
    assert quota.successful_answers(user.pk, moment) == 201
    for _ in range(20):
        result = api.call('post', url, body)
        if result.status_code == 429:
            break
        assert result.status_code == 200
    assert result.status_code == 429 and result.json()['code'] == 'personal_pace'
    assert 'минут' in result.json()['message']
    saved = quota.successful_answers(user.pk, moment)
    assert saved == AssistantMessage.objects.filter(role='assistant', payload__study=True).count()
    # This denial is scoped strictly to the assistant: opening a new practice still succeeds.
    plan = api.post_ok('/me/practice', {'action':'choose','topic':'math/percent','revision':1})
    assert plan['practice']['question']['prompt']
    moment += timedelta(minutes=1)
    api.post_ok(url, body)
    assert quota.successful_answers(user.pk, moment) == saved + 1


def test_plus_photo_uses_same_personal_guard_without_a_hidden_hourly_cap(pupil):
    user, api = pupil
    url = thread(api) + '/photo'
    other_url = thread(api) + '/photo'
    def upload(where):
        return api.post(where, {'file': photos.sample_image()}, format='multipart')
    assert upload(url).status_code == 403
    api.post_ok('/me/practice', {'action':'trial','revision':0})
    assert upload(url).status_code == 202
    assert upload(other_url).status_code == 409  # only one pending upload per account
    assert photos.process_one()
    assert upload(other_url).status_code == 202
    assert photos.process_one()
    assert quota.successful_answers(user.pk, timezone.now(), photo=True) == 2
    assert quota.successful_answers(user.pk, timezone.now()) == 0

def test_explicit_operator_shutdown_is_not_overridden_by_plus(pupil, settings, monkeypatch):
    _, api = pupil
    api.post_ok('/me/practice', {'action':'trial','revision':0})
    settings.ASSISTANT_ACCOUNT_HOURLY_LIMIT = 0
    def unexpected(*args, **kwargs):
        raise AssertionError('Disabled provider must not be called')
    monkeypatch.setattr(llm, 'complete', unexpected)
    blocked = api.call('post', thread(api) + '/messages', {'text':'Объясни дроби'}, 503)
    assert blocked.json()['code'] == 'assistant_disabled'
    assert api.get_ok('/me/practice')['revision'] == 1
