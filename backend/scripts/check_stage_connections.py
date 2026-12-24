"""Verify DB lifetime across ordinary idle HTTP sockets on our disposable PostgreSQL stage."""
import http.client
import os
import time
from contextlib import ExitStack
from urllib.parse import urlsplit

import psycopg


def run():
    db = os.environ['DATABASE_URL']
    url = urlsplit(db)
    if (url.scheme, url.hostname, url.port, url.username, url.path) != (
        'postgresql', '127.0.0.1', 55431, 'stage', '/postgres'
    ):
        raise SystemExit('Requires the disposable local PostgreSQL stage')
    with psycopg.connect(db, autocommit=True) as observer, ExitStack() as clients:
        def idle():
            return observer.execute("""
                SELECT count(*) FROM pg_stat_activity
                WHERE datname = current_database() AND pid <> pg_backend_pid()
                AND backend_type = 'client backend' AND state = 'idle'
            """).fetchone()[0]

        baseline = idle()
        # Normal browser concurrency, not a load test: six sequential completed
        # reads, with their HTTP/1.1 sockets left reusable as in a browser.
        for _ in range(6):
            client = http.client.HTTPConnection('127.0.0.1', 8417, timeout=8)
            clients.callback(client.close)
            client.request('GET', '/tutors')
            response = client.getresponse()
            response.read()
            if response.status != 200 or response.will_close:
                raise SystemExit(f'Expected a reusable HTTP 200 catalog connection, got {response.status}')
        # Observe after response teardown rather than in its final write.
        deadline = time.monotonic() + 2
        while (held := idle()) > baseline + 1 and time.monotonic() < deadline:
            time.sleep(.05)
        print(f'DB idle before/after 6 completed catalog reads: {baseline}/{held}')
        if held > baseline + 1:  # permit the independent worker to become idle
            raise SystemExit('Idle HTTP sockets are retaining PostgreSQL connections')


if __name__ == '__main__':
    run()
