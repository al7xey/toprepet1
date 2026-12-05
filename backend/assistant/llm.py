"""Клиент GigaChat (Сбер). Ключ хранится только на сервере (переменная GIGACHAT_AUTH_KEY) и никогда не уходит в браузер.
Если модель недоступна, выбрасывается LlmUnavailable, а помощник отвечает по правилам и честно пишет об этом."""
import json
import ssl
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

from django.conf import settings

OAUTH_URL = 'https://ngw.devices.sberbank.ru:9443/api/v2/oauth'
CHAT_URL = 'https://gigachat.devices.sberbank.ru/api/v1/chat/completions'
_token = {'value': '', 'until': 0.0}
_lock = threading.Lock()


class LlmUnavailable(Exception):
    pass


def configured() -> bool:
    return bool(settings.GIGACHAT_AUTH_KEY)


def _context():
    """Сертификат Сбера выдан российским удостоверяющим центром, которого нет в обычных хранилищах.
    Проверку можно включить (GIGACHAT_VERIFY_SSL=1, путь к сертификату в GIGACHAT_CA_BUNDLE)."""
    if settings.GIGACHAT_VERIFY_SSL:
        return ssl.create_default_context(cafile=settings.GIGACHAT_CA_BUNDLE or None)
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    return context


def _call(request: urllib.request.Request, timeout: int) -> dict:
    try:
        # адреса запросов — константы https модуля, пользовательский ввод в URL не попадает
        with urllib.request.urlopen(request, timeout=timeout, context=_context()) as response:  # nosec B310
            return json.loads(response.read().decode('utf8'))
    except (urllib.error.URLError, TimeoutError, ssl.SSLError, ValueError, OSError) as error:
        raise LlmUnavailable(str(error)) from error


def _access_token() -> str:
    with _lock:
        if _token['value'] and _token['until'] - 60 > time.time():
            return _token['value']
        body = urllib.parse.urlencode({'scope': settings.GIGACHAT_SCOPE}).encode()
        data = _call(urllib.request.Request(OAUTH_URL, data=body, method='POST', headers={
            'Authorization': f'Basic {settings.GIGACHAT_AUTH_KEY}', 'RqUID': str(uuid.uuid4()),
            'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'}), 15)
        token = data.get('access_token')
        if not token:
            raise LlmUnavailable('GigaChat не выдал токен')
        _token['value'] = token
        _token['until'] = float(data.get('expires_at', 0)) / 1000 or time.time() + 1500
        return token


def complete(messages: list[dict], max_tokens: int = 500, temperature: float = 0.4, model: str | None = None) -> str:
    if not configured():
        raise LlmUnavailable('ключ не задан')
    payload = json.dumps({'model': model or settings.GIGACHAT_MODEL, 'messages': messages, 'max_tokens': max_tokens, 'temperature': temperature}).encode()
    for attempt in (1, 2):
        request = urllib.request.Request(CHAT_URL, data=payload, method='POST', headers={
            'Authorization': f'Bearer {_access_token()}', 'Content-Type': 'application/json', 'Accept': 'application/json'})
        try:
            data = _call(request, 40)
            break
        except LlmUnavailable:
            _token['value'] = ''  # токен мог устареть: получим новый и попробуем один раз ещё
            if attempt == 2:
                raise
    try:
        text = data['choices'][0]['message']['content'].strip()
    except (KeyError, IndexError, AttributeError) as error:
        raise LlmUnavailable('пустой ответ модели') from error
    if not text:
        raise LlmUnavailable('пустой ответ модели')
    return text


FILES_URL = 'https://gigachat.devices.sberbank.ru/api/v1/files'


def upload_image(data: bytes, filename: str = 'task.jpg', mime: str = 'image/jpeg') -> str:
    """Загружает картинку в GigaChat и возвращает id файла. Разбирать фото умеют только модели Pro и Max."""
    if not configured():
        raise LlmUnavailable('ключ не задан')
    boundary = uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="purpose"\r\n\r\ngeneral\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"\r\nContent-Type: {mime}\r\n\r\n').encode() + data + f'\r\n--{boundary}--\r\n'.encode()
    request = urllib.request.Request(FILES_URL, data=body, method='POST', headers={
        'Authorization': f'Bearer {_access_token()}', 'Content-Type': f'multipart/form-data; boundary={boundary}', 'Accept': 'application/json'})
    file_id = _call(request, 40).get('id')
    if not file_id:
        raise LlmUnavailable('GigaChat не принял файл')
    return file_id
