import logging
from types import SimpleNamespace

import psycopg
import pytest
from django.db import OperationalError

from core.db_diagnostics import report
from core.errors import exception_handler

RID = 'a' * 32


@pytest.mark.parametrize('driver,expected', [
    (psycopg.errors.DeadlockDetected, '40P01'),
    (psycopg.errors.TooManyConnections, '53300'),
    (psycopg.OperationalError, 'unknown'),  # libpq connection failure without server code
])
def test_db_failure_keeps_response_generic_and_links_private_diagnosis(driver, expected, caplog):
    try:
        raise driver('private connection detail')
    except psycopg.Error as exc:
        wrapped = OperationalError('private query detail')
        wrapped.__cause__ = exc
    with caplog.at_level(logging.ERROR, logger='security'):
        response = exception_handler(wrapped, {'request': SimpleNamespace(request_id=RID)})
    assert response.status_code == 500 and response.data['code'] == 'internal_error'
    assert expected not in str(response.data) and 'private' not in str(response.data)
    assert 'private' not in caplog.text
    assert report(caplog.messages, []) == [f'Django: OperationalError (request {RID}; SQLSTATE {expected})']


def test_stage_summary_does_not_reprint_arbitrary_log_contents():
    pg = ['TR-STAGE[53300] FATAL:  synthetic private identity', 'TR-STAGE[53300] FATAL: more private text',
          'TR-STAGE[00000] LOG: connection', 'TR-STAGE[XXXXX] ERROR: arbitrary',
          'DETAIL: query or private address', 'not a prefix TR-STAGE[40P01] ERROR: private']
    apps = [f'Unhandled OperationalError request_id={RID} sqlstate=08006',
            f'Unhandled ValueError request_id={RID}',
            'Unhandled OperationalError request_id=private sqlstate=08006']
    assert report(apps, pg) == [f'Django: OperationalError (request {RID}; SQLSTATE 08006)',
                                f'Django: ValueError (request {RID})',
                                'PostgreSQL current run: ERROR SQLSTATE unknown, count=1',
                                'PostgreSQL current run: FATAL SQLSTATE 53300, count=2']
