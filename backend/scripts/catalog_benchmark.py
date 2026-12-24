"""Measure the live HTTP application on a disposable, loopback-only PG dataset."""
import json
import math
import time
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from urllib.parse import urlencode
from urllib.request import build_opener, ProxyHandler

from django.db import connection
from django.test import Client

from accounts.models import User
from scripts.photo_load_worker import require_isolated_stage
from tutors.models import Tutor

BROAD_QUERY = {'query': 'МАТЕМАТИКА', 'subject': 'Математика', 'priceMax': 1800,
               'sort': 'price_asc', 'cursor': 120, 'limit': 20}
WORKLOADS = {
    'broad': BROAD_QUERY,
    'selective': {**BROAD_QUERY, 'query': 'Стереометрия', 'cursor': 10},
}
WORKERS = 20


def plan(query, label):
    plans = []

    def capture(execute, sql, params, many, context):
        if sql.startswith('SELECT') and 'FROM "tutors_tutor"' in sql:
            plans.append((sql, params))
        return execute(sql, params, many, context)

    with connection.execute_wrapper(capture):
        response = Client(HTTP_HOST='127.0.0.1').get('/tutors', query)
    if response.status_code != 200 or len(response.json()['items']) != query['limit'] or not plans:
        raise RuntimeError('Catalog query did not yield a full test page')
    with connection.cursor() as cursor:
        for sql, params in plans:
            # Only server-generated SELECTs, parameters remain bound.
            cursor.execute('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql, params)  # nosec B608
            result = cursor.fetchone()[0]
            print(json.dumps({'plan': json.loads(result) if isinstance(result, str) else result, 'workload': label}))
    return response.json()


def run():
    require_isolated_stage()
    n = 0
    for target in (1000, 10000):
        while n < target:
            end = min(n + 500, target)
            users = User.objects.bulk_create([
                User(id=f'bench-u-{i}', email=f'bench-{i}@example.invalid', role='tutor', password='!')
                for i in range(n, end)])
            Tutor.objects.bulk_create([
                Tutor(id=f'bench-t-{i}', name=f'Репетитор {i}', user=user, status='published',
                      headline='Математика для школы: стереометрия' if i % 5 == 0 else 'Математика для школы',
                      subjects=['Математика'], price=900+i % 1800,
                      durations=[60], help_topics=['Проценты', 'Уравнения'])
                for i, user in enumerate(users, n)])
            n = end
        with connection.cursor() as cursor:
            cursor.execute('ANALYZE tutors_tutor')
            cursor.execute('ANALYZE accounts_user')
        for label, query in WORKLOADS.items():
            expected = plan(query, label)
            gate = Barrier(WORKERS, timeout=30)

            def sample(_, gate=gate, query=query, expected=expected):
                opener = build_opener(ProxyHandler({}))
                gate.wait()
                start = time.monotonic()
                try:
                    with opener.open('http://127.0.0.1:8417/tutors?' + urlencode(query), timeout=12) as result:
                        ok = json.load(result) == expected
                except (OSError, KeyError, ValueError):
                    ok = False
                return round((time.monotonic() - start) * 1000, 1), ok

            with ThreadPoolExecutor(max_workers=WORKERS) as pool:
                measurements = list(pool.map(sample, range(3 * WORKERS)))
            p95 = sorted(ms for ms, ok in measurements)[math.ceil(.95 * len(measurements)) - 1]
            errors = sum(not ok for ms, ok in measurements)
            print(json.dumps({'synthetic': target, 'workload': label, 'workers': WORKERS, 'samples': len(measurements),
                              'p95_ms': p95, 'errors': errors, 'within_proposed_budget': p95 <= 500 and not errors}))
            if errors:
                raise RuntimeError('HTTP failures or catalog results differ from the reference page')
