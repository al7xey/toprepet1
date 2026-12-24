"""Bounded, non-sensitive diagnostics for a failed disposable release run."""
import re
import sys
from collections import Counter, deque
from pathlib import Path

from psycopg.errors import lookup

# Never copy exception messages, SQL, account/connection details or HTTP payloads.
_DB = re.compile(r'^TR-STAGE\[([A-Z0-9]{5})\] (ERROR|FATAL|PANIC):')
_APP = re.compile(r'\bUnhandled ([A-Za-z0-9_]+) request_id=([0-9a-f]{32})(?: sqlstate=([A-Z0-9]{5}|unknown))?$')


def known_state(value):
    """Only a driver-recognised PostgreSQL code, never arbitrary exception data."""
    if isinstance(value, str) and re.fullmatch(r'[0-9A-Z]{5}', value):
        try:
            return lookup(value).sqlstate or 'unknown'
        except KeyError:
            pass
    return 'unknown'


def report(api_log, pg_log):
    recent = deque(maxlen=8)
    for line in api_log:
        match = _APP.search(line.rstrip('\n'))
        if match:
            kind, rid, state = match.groups()
            detail = f'; SQLSTATE {known_state(state)}' if kind == 'OperationalError' else ''
            recent.append(f'Django: {kind} (request {rid}{detail})')
    states = Counter()
    for line in pg_log:
        if match := _DB.match(line):
            state, level = match.groups()
            states[level, known_state(state)] += 1
    # These server counts apply to the latest cluster run, not necessarily this request.
    return [*recent, *(f'PostgreSQL current run: {level} SQLSTATE {state}, count={n}'
                        for (level, state), n in sorted(states.items()))]


if __name__ == '__main__':
    api_path, pg_path = map(Path, sys.argv[1:])
    if api_path.is_file() and pg_path.is_file():
        with api_path.open(errors='replace') as api, pg_path.open(errors='replace') as pg:
            for item in report(api, pg):
                print(item)
