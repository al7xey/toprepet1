#!/usr/bin/env python3
"""Measure local HTTP p95 with and without a stalled text-model adapter (TR-057)."""

import http.client
import json
import math
import os
import shutil
import socket
import statistics
import subprocess
import sys
import tempfile
import threading
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from http.cookies import SimpleCookie
from pathlib import Path
from urllib.parse import urlencode

BACKEND = Path(__file__).resolve().parents[1]
# Use the existing TR-099 catalog criterion and operational alert for chat.
P95_LIMIT_MS = {'catalog': 500, 'chat_send': 2_000, 'chat_read': 2_000}
PAIRS = 3
SAMPLES_PER_PAIR = 12
# Each pair gets a fresh test deployment: 2 * (4 + 2 * 12) = 56 GET/POSTs
# across both chat participants, below the unchanged 60/min shared IP limit.
WARM_UP = 4
CONTENDERS = 4
HOLD_SECONDS = 3
CHAT = '/conversations/c-1/messages'
CATALOG = '/tutors?' + urlencode({
    'query': 'математика', 'subject': 'Математика',
    'priceMax': 100000, 'sort': 'price_asc', 'limit': 5,
})

# Replace only the provider transport, not llm.complete(), the database lease,
# token reservation, serialization, middleware, or web worker configuration.
WSGI = """
import os
import time
from pathlib import Path
from config.wsgi import application
from assistant import llm

root = Path(os.environ['TEXT_LATENCY_ROOT'])
hold = int(os.environ['TEXT_LATENCY_HOLD_SECONDS'])
def transport(request, timeout):
    if request.full_url == llm.OAUTH_URL:
        assert timeout == 4
        return {'access_token': 'local-synthetic-only', 'expires_at': int((time.time() + 60 * 60) * 1000)}
    if request.full_url != llm.CHAT_URL:
        raise AssertionError('An unexpected model transport was blocked')
    assert timeout == 8
    # Exclusive create catches a second worker entering the adapter.
    with (root / 'entered').open('x') as file:
        file.write(str(os.getpid()))
    started = time.monotonic()
    while not (root / 'release').exists() or time.monotonic() - started < hold:
        if time.monotonic() - started >= timeout - .25:
            raise llm.LlmUnavailable('Synthetic adapter timed out')
        time.sleep(.02)
    return {'choices': [{'message': {'content': 'Синтетическое локальное объяснение'}}]}
llm._call = transport
"""

GUNICORN_CONFIG = """
import os
from pathlib import Path
def when_ready(server):
    listener = server.LISTENERS[0].sock
    host, port = listener.getsockname()
    assert host == '127.0.0.1'
    (Path(os.environ['TEXT_LATENCY_ROOT']) / 'http-port').write_text(str(port))
"""


def eventually(probe, *, seconds=10):
    deadline = time.monotonic() + seconds
    while time.monotonic() < deadline:
        result = probe()
        if result:
            return result
        time.sleep(.02)
    raise RuntimeError('The local benchmark did not reach a required checkpoint')


def request(port, path, *, status=200, data=None, cookie=''):
    assert path.startswith('/') and not path.startswith('//')
    headers = {'Origin': f'http://127.0.0.1:{port}'}
    if cookie:
        headers['Cookie'] = cookie
    if data is not None:
        headers['Content-Type'] = 'application/json'
    started = time.perf_counter()
    # Connecting directly to loopback avoids environment proxies and redirects.
    conn = http.client.HTTPConnection('127.0.0.1', port, timeout=12)
    try:
        conn.request('POST' if data is not None else 'GET', path,
                     body=json.dumps(data).encode() if data is not None else None, headers=headers)
        response = conn.getresponse()
        raw = response.read()
        elapsed = (time.perf_counter() - started) * 1000
        if response.status != status:
            raise AssertionError(f'Unexpected HTTP {response.status} for {path}; expected {status}')
        return json.loads(raw), elapsed, response.headers
    finally:
        conn.close()


def login(port, email, expected_role):
    data, _, headers = request(port, '/auth/login', data={'email': email, 'password': 'demo'})
    assert data['role'] == expected_role
    cookie = SimpleCookie()
    for header in headers.get_all('Set-Cookie') or []:
        cookie.load(header)
    assert cookie
    value = '; '.join(f'{key}={item.value}' for key, item in cookie.items())
    assert request(port, '/auth/me', cookie=value)[0]['role'] == expected_role
    return value


def new_thread(port, cookie):
    thread, _, _ = request(port, '/assistant/threads', status=201, data={}, cookie=cookie)
    return thread['thread']['id']


def measure(port, student, tutor, executor, count=SAMPLES_PER_PAIR):
    rows = {key: [] for key in ('catalog', 'chat_send', 'chat_read')}
    for index in range(count):
        sender, reader = (student, tutor) if index % 2 == 0 else (tutor, student)
        text = f"Тест задержки {uuid.uuid4().hex.translate(str.maketrans('0123456789', 'abcdefabcd'))}"
        catalog = executor.submit(request, port, CATALOG)
        sent, send_ms, _ = request(port, CHAT, status=201, data={'text': text}, cookie=sender)
        replies, read_ms, _ = request(port, f"{CHAT}?limit=5", cookie=reader)
        tutors, catalog_ms, _ = catalog.result(timeout=12)
        assert tutors['items'], 'The filtered catalog unexpectedly returned no matches'
        assert sent['text'] == text and any(m['id'] == sent['id'] and m['text'] == text for m in replies)
        for key, duration in (('catalog', catalog_ms), ('chat_send', send_ms), ('chat_read', read_ms)):
            rows[key].append(duration)
    return rows


def summary(rows):
    return {key: {'n': len(values), 'p50_ms': round(statistics.median(values), 2),
                  'p95_ms': round(sorted(values)[math.ceil(.95 * len(values)) - 1], 2),
                  'max_ms': round(max(values), 2)} for key, values in rows.items()}


def exercise(port, state):
    student = login(port, 'olga@mail.ru', 'student')
    tutor = login(port, 'ekaterina@toprepet.ru', 'tutor')
    other = login(port, 'irina.demo@mail.ru', 'student')
    busy = []
    entered, release = state / 'entered', state / 'release'

    def ask(cookie, thread):
        data, ms, _ = request(port, f'/assistant/threads/{thread}/messages',
                              data={'text': 'Как решать квадратные уравнения?'}, cookie=cookie)
        return data['messages'][-1]['source'], ms

    with ThreadPoolExecutor(max_workers=CONTENDERS + 2) as pool:
        measure(port, student, tutor, pool, count=WARM_UP)
        thread = new_thread(port, student)
        other_threads = [new_thread(port, other) for _ in range(CONTENDERS)]
        baseline = measure(port, student, tutor, pool)
        occupied = pool.submit(ask, student, thread)
        try:
            eventually(entered.exists, seconds=4)
            start = threading.Barrier(CONTENDERS)

            def contend(thread_id):
                start.wait(timeout=4)
                return ask(other, thread_id)

            contenders = [pool.submit(contend, t) for t in other_threads]
            loaded = measure(port, student, tutor, pool)
            for contender in contenders:
                src, ms = contender.result(timeout=4)
                assert src == 'rules', 'The second interactive worker did not fall back'
                busy.append(ms)
            assert not occupied.done(), 'The measured traffic did not overlap the slow model call'
        finally:
            release.touch()
        src, slow = occupied.result(timeout=12)
        assert src == 'gigachat' and slow >= HOLD_SECONDS * 1000, 'Synthetic slow study response did not complete'
    return baseline, loaded, busy, slow


def stage():
    with tempfile.TemporaryDirectory(prefix='tr-text-http-') as name:
        state = Path(name)
        with socket.socket() as reservation:
            reservation.bind(('127.0.0.1', 0))
            postgres_port = reservation.getsockname()[1]
        db_password = uuid.uuid4().hex + uuid.uuid4().hex
        (state / 'pg-password').write_text(db_password)
        (state / 'fake_wsgi.py').write_text(WSGI)
        (state / 'gunicorn.conf.py').write_text(GUNICORN_CONFIG)
        database = f'postgresql://stage:{db_password}@127.0.0.1:{postgres_port}/postgres'
        # No shell credentials, proxy settings, API keys, or externally supplied DATABASE_URL survive.
        env = {
            'PATH': os.environ['PATH'], 'HOME': name, 'LANG': 'C.UTF-8',
            'PYTHONPATH': os.pathsep.join(filter(None, (name, os.environ.get('PYTHONPATH')))),
            'DEBUG': '1', 'ALLOWED_HOSTS': '127.0.0.1', 'DATABASE_URL': database,
            'PRIVATE_MEDIA_ROOT': str(state / 'private'), 'MEDIA_ROOT': str(state / 'media'),
            'ASSISTANT_PHOTO_PROVIDER': 'disabled', 'TEXT_LATENCY_ROOT': name,
            'TEXT_LATENCY_HOLD_SECONDS': str(HOLD_SECONDS),
            'SECRET_KEY': 'local-generated-test-' + uuid.uuid4().hex,
            'GIGACHAT_AUTH_KEY': 'local-synthetic-only', 'ASSISTANT_DAILY_PROVIDER_CALLS': '10',
            'PYTHONUNBUFFERED': '1',
        }
        def command(*args, **kwargs):
            return subprocess.run(args, cwd=BACKEND, env=env, check=True, **kwargs)
        for program in ('initdb', 'pg_ctl', 'postgres'):
            if not shutil.which(program):
                raise SystemExit(f'Add PostgreSQL binaries to PATH: {program}')
        command('initdb', '-D', str(state / 'pg'), '-U', 'stage', '--encoding=UTF8', '--locale=C.UTF-8',
                '--auth-local=reject', '--auth-host=scram-sha-256', '--pwfile', str(state / 'pg-password'), stdout=subprocess.DEVNULL)
        try:
            command('pg_ctl', '-D', str(state / 'pg'), '-l', str(state / 'pg.log'), '-w',
                    '-o', f"-h 127.0.0.1 -k '' -p {postgres_port}", 'start', stdout=subprocess.DEVNULL)
        except subprocess.CalledProcessError:
            if (state / 'pg.log').exists():
                print((state / 'pg.log').read_text(), file=sys.stderr)
            raise
        try:
            def manage(*args):
                command(sys.executable, 'manage.py', *args, stdout=subprocess.DEVNULL)
            manage('migrate', '--noinput', '-v0')
            manage('seed_demo')
            with (state / 'gunicorn.log').open('w+') as log:
                with subprocess.Popen([
                    sys.executable, '-m', 'gunicorn', '-c', str(state / 'gunicorn.conf.py'),
                    'fake_wsgi:application', '--bind', '127.0.0.1:0', '--workers', '3', '--timeout', '30',
                    '--no-control-socket',
                ], cwd=BACKEND, env=env, stdout=log, stderr=log) as gunicorn:
                    try:
                        port = eventually(lambda: int((state / 'http-port').read_text())
                                          if (state / 'http-port').is_file() else None)
                        result = exercise(port, state)
                    except Exception:
                        log.seek(0)
                        print(log.read(), file=sys.stderr)
                        raise
                    finally:
                        gunicorn.terminate()
            versions = {
                'postgresql': command('postgres', '--version', capture_output=True, text=True).stdout.strip(),
                'gunicorn': command(sys.executable, '-m', 'gunicorn', '--version', capture_output=True, text=True).stdout.strip(),
                'django': command(sys.executable, '-m', 'django', '--version', capture_output=True, text=True).stdout.strip(),
            }
            return result, versions
        finally:
            command('pg_ctl', '-D', str(state / 'pg'), '-w', '-m', 'fast', 'stop', stdout=subprocess.DEVNULL)


def main():
    if not __debug__:
        raise SystemExit('Run without python -O; benchmark assertions are required')
    if any((folder / '.env').exists() for folder in (BACKEND, BACKEND.parent)):
        raise SystemExit('Use a clean checkout without an .env file')
    before = {key: [] for key in P95_LIMIT_MS}
    during = {key: [] for key in before}
    busy, slow, pairs = [], [], []
    for _ in range(PAIRS):
        (baseline, loaded, responded, elapsed), versions = stage()
        pairs.append({'baseline': summary(baseline), 'loaded': summary(loaded)})
        for key in before:
            before[key].extend(baseline[key])
            during[key].extend(loaded[key])
        busy.extend(responded)
        slow.append(round(elapsed, 2))

    result = {
        **versions, 'paired_runs': pairs, 'baseline': summary(before), 'loaded': summary(during),
        'successful_busy_fallbacks': len(busy), 'busy_fallback_max_ms': round(max(busy), 2),
        'synthetic_slow_reply_ms': slow, 'http_or_invariant_errors': 0, 'p95_limits_ms': P95_LIMIT_MS,
    }
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if any(row['p95_ms'] > P95_LIMIT_MS[key] for phase in ('baseline', 'loaded') for key, row in result[phase].items()):
        raise SystemExit('An existing local API p95 threshold was exceeded')


if __name__ == '__main__':
    main()
