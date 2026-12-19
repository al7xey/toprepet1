"""Public text-only endpoint. The browser owns guest history, not the database."""
from django.db import DatabaseError
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from core.client_ip import client_ip
from core.errors import ApiError
from core.views import PublicAPIView

from . import llm, quota, recommendations
from .privacy import redact_contacts
from .prompts import HELP_SYSTEM, UNAVAILABLE


def _text(value):
    if not isinstance(value, str) or not value.strip() or len(value) > 1500:
        raise ApiError('Напишите сообщение длиной от 1 до 1500 символов.', code='invalid')
    return redact_contacts(value.strip())


def _prompt(payload):
    if set(payload) - {'text', 'history'}:
        raise ApiError('Гостевой чат принимает только текст.', code='invalid')
    history = payload.get('history', [])
    if not isinstance(history, list) or len(history) > 6:
        raise ApiError('Можно передать до шести предыдущих сообщений.', code='invalid')
    prompt = [{'role': 'system', 'content': HELP_SYSTEM}]
    for item in history:
        if not isinstance(item, dict) or set(item) != {'role', 'text'} or item['role'] not in ('user', 'assistant'):
            raise ApiError('Некорректное сообщение в истории.', code='invalid')
        prompt.append({'role': item['role'], 'content': _text(item['text'])})
    return [*prompt, {'role': 'user', 'content': _text(payload.get('text'))}]


class GuestMessagesView(PublicAPIView):
    parser_classes = [JSONParser]
    throttle_scope = 'message'

    def post(self, request):
        prompt = _prompt(request.data)
        if not llm.enabled():
            raise ApiError(UNAVAILABLE, 503, 'assistant_unavailable')
        try:
            if not quota.reserve_guest_turn(client_ip(request)):
                raise ApiError('Гостевой лимит на этот час исчерпан. Попробуйте позже.', 429, 'throttled')
            raw = llm.complete(prompt, max_tokens=600, temperature=0.5, guest=True)
            reply, subject = recommendations.study_answer(raw)
            if not reply.strip():
                raise llm.LlmUnavailable('Нет текста ответа')
        except quota.GuestDailyLimit as exc:
            raise ApiError('Дневной лимит гостевого чата исчерпан. Попробуйте завтра.', 429, 'throttled') from exc
        except (DatabaseError, llm.LlmUnavailable) as exc:
            raise ApiError(UNAVAILABLE, 503, 'assistant_unavailable') from exc
        return Response({'text': redact_contacts(reply), 'source': 'gigachat',
                         'subjectCatalogUrl': recommendations.catalog_url(subject)})
