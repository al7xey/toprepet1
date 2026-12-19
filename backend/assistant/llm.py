"""Клиент GigaChat (Сбер). Ключ хранится только на сервере (переменная GIGACHAT_AUTH_KEY) и никогда не уходит в браузер.
Если модель недоступна, выбрасывается LlmUnavailable, а помощник отвечает по правилам и честно пишет об этом."""
import json
import logging
import math
import re
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from http.client import HTTPException

from django.conf import settings

from . import quota

OAUTH_URL = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth'
CHAT_URL = 'https://api.giga.chat/v1/chat/completions'
MODELS_URL = 'https://api.giga.chat/v1/models'
_token = {'value': '', 'until': 0.0}
_lock = threading.Lock()
log = logging.getLogger(__name__)


class LlmUnavailable(Exception):
    def __init__(self, message, *, status=None, retryable=False):
        super().__init__(message)
        self.status = status
        self.retryable = retryable


def configured() -> bool:
    return bool(settings.GIGACHAT_AUTH_KEY.strip())


def enabled() -> bool:
    return configured() and settings.ASSISTANT_DAILY_PROVIDER_CALLS > 0


def _context():
    return ssl.create_default_context(cafile=settings.GIGACHAT_CA_BUNDLE or None)


def _call(request: urllib.request.Request, timeout: int) -> dict:
    try:
        # Только фиксированные HTTPS-адреса API; проверка TLS обязательна.
        with urllib.request.urlopen(request, timeout=timeout, context=_context()) as response:  # nosec B310
            data = json.loads(response.read().decode('utf8'))
            if not isinstance(data, dict):
                raise ValueError
            return data
    except urllib.error.HTTPError as error:
        # 429 может означать исчерпание купленных токенов, а не временную перегрузку.
        raise LlmUnavailable('Ошибка API', status=error.code, retryable=error.code in (502, 503, 504)) from error
    except urllib.error.URLError as error:
        raise LlmUnavailable('Нет ответа', retryable=isinstance(error.reason, (TimeoutError, ConnectionError))) from error
    except (TimeoutError, ConnectionError, HTTPException) as error:
        raise LlmUnavailable('Нет ответа', retryable=True) from error
    except (ValueError, OSError) as error:
        raise LlmUnavailable('Ошибка подключения к модели') from error


def _access_token(timeout: int = 15) -> str:
    with _lock:
        if _token['value'] and _token['until'] - 60 > time.time():
            return _token['value']
        body = urllib.parse.urlencode({'scope': settings.GIGACHAT_SCOPE}).encode()
        data = _call(urllib.request.Request(OAUTH_URL, data=body, method='POST', headers={
            'Authorization': f'Basic {settings.GIGACHAT_AUTH_KEY}', 'RqUID': str(uuid.uuid4()),
            'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'}), timeout)
        token = data.get('access_token')
        if not isinstance(token, str) or not token:
            raise LlmUnavailable('GigaChat не выдал токен')
        try:
            expires = float(data.get('expires_at', 0))
            if not math.isfinite(expires) or expires < 0:
                raise ValueError
            # The provider documents both Unix seconds and Unix milliseconds.
            if expires >= 100_000_000_000:
                expires /= 1000
            now = time.time()
            _token['until'] = min(expires, now + 1800) if expires else now + 1500
        except (OverflowError, ValueError, TypeError) as error:
            raise LlmUnavailable('Некорректный срок токена') from error
        _token['value'] = token
        return token


def check_model_access() -> bool:
    """Check OAuth and a read-only model list without generating or disclosing tokens."""
    try:
        token = _access_token(timeout=8)
    except LlmUnavailable as error:
        raise LlmUnavailable('OAuth GigaChat', status=error.status) from error
    try:
        data = _call(urllib.request.Request(MODELS_URL, method='GET', headers={
            'Authorization': f'Bearer {token}', 'Accept': 'application/json',
        }), timeout=8)
        models = data.get('data')
        if not isinstance(models, list):
            raise LlmUnavailable('Некорректный список моделей GigaChat')
        model_ids = {item['id'] for item in models if isinstance(item, dict) and isinstance(item.get('id'), str)}
        configured_model = settings.GIGACHAT_MODEL.strip()
        # The provider lists aliases for the same model tier, never interchange Lite and Pro.
        tiers = ({'GigaChat', 'GigaChat-2'}, {'GigaChat-Pro', 'GigaChat-2-Pro'})
        accepted = next((aliases for aliases in tiers if configured_model in aliases), {configured_model})
        return bool(model_ids & accepted)
    except LlmUnavailable as error:
        raise LlmUnavailable('Список моделей GigaChat', status=error.status) from error


def complete(messages: list[dict], max_tokens: int = 500, temperature: float = 0.4, model: str | None = None, *, guest: bool = False) -> str:
    if not enabled():
        raise LlmUnavailable('Модель не включена')
    if model is not None:
        return _complete(messages, max_tokens, temperature, model, 40, 15, guest=guest)
    lease = quota.lock_interactive()
    if not lease:
        raise LlmUnavailable('Помощник занят. Попробуйте чуть позже.')
    try:
        # Two attempts (only on 401), each at most 4s for OAuth + 8s for completion.
        return _complete(messages, max_tokens, temperature, settings.GIGACHAT_MODEL, 8, 4, guest=guest)
    finally:
        quota.unlock_interactive(lease)


def _complete(messages, max_tokens, temperature, model, request_timeout, auth_timeout, *, guest=False):
    payload = json.dumps({'model': model or settings.GIGACHAT_MODEL, 'messages': messages, 'max_tokens': max_tokens, 'temperature': temperature}).encode()
    for attempt in (1, 2):
        if not quota.reserve_provider_call(guest=guest):
            raise LlmUnavailable('Дневной лимит помощника исчерпан')
        request = urllib.request.Request(CHAT_URL, data=payload, method='POST', headers={
            'Authorization': f'Bearer {_access_token(auth_timeout)}', 'Content-Type': 'application/json', 'Accept': 'application/json'})
        try:
            data = _call(request, request_timeout)
            break
        except LlmUnavailable as error:
            if error.status != 401 or attempt == 2:
                raise
            _token['value'] = ''
    try:
        text = data['choices'][0]['message']['content'].strip()
    except (KeyError, IndexError, AttributeError, TypeError) as error:
        raise LlmUnavailable('пустой ответ модели') from error
    if not text:
        raise LlmUnavailable('пустой ответ модели')
    return text


FILES_URL = 'https://api.giga.chat/v1/files'


def upload_image(data: bytes, filename: str = 'task.jpg', mime: str = 'image/jpeg') -> str:
    """Загружает картинку в GigaChat и возвращает id файла. Разбирать фото умеют только модели Pro и Max."""
    if not enabled() or not quota.reserve_provider_call():
        raise LlmUnavailable('Дневной лимит помощника исчерпан или модель не включена')
    boundary = uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\ngeneral\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n').encode() + data + f'\r\n--{boundary}--\r\n'.encode()
    request = urllib.request.Request(FILES_URL, data=body, method='POST', headers={
        'Authorization': f'Bearer {_access_token()}', 'Content-Type': f'multipart/form-data; boundary={boundary}', 'Accept': 'application/json'})
    try:
        file_id = _call(request, 40).get('id')
    except LlmUnavailable as error:
        if error.status == 401:
            _token['value'] = ''
        if error.status is None or error.status >= 500:
            quota.note_unknown_upload()
            log.warning('Assistant external upload outcome unconfirmed; reconcile project storage')
        raise
    if not isinstance(file_id, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', file_id):
        quota.note_unknown_upload()
        log.warning('Assistant external upload did not return a usable id; reconcile project storage')
        raise LlmUnavailable('GigaChat не принял файл')
    return file_id


def delete_image(file_id: str) -> None:
    if not configured() or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', file_id):
        raise LlmUnavailable('Нет доступа к файлу')
    request = urllib.request.Request(f'{FILES_URL}/{file_id}/delete', data=b'', method='POST', headers={
        'Authorization': f'Bearer {_access_token()}', 'Accept': 'application/json'})
    try:
        result = _call(request, 15)
    except LlmUnavailable as error:
        if error.status == 404:
            return
        if error.status == 401:
            _token['value'] = ''
        raise
    if not result.get('deleted') and result.get('status') != 'deleted':
        raise LlmUnavailable('Удаление файла не подтверждено')
