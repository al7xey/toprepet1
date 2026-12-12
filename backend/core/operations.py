"""Private service checks. Never expose these aggregates or traces through a public endpoint."""
import http.client
import json
import math
import re
from datetime import timedelta
from urllib.parse import urlsplit

from django.db.models import Avg, Count, F, Min, Q
from django.utils import timezone

from assistant import quota
from assistant.models import PhotoJob, RemotePhoto
from assistant.photos import MAX_DELETE_FAILURES
from core.models import ProcessPulse


def pulse(name):
    ProcessPulse.objects.update_or_create(name=name, defaults={'at': timezone.now()})


def sample(now):
    def age(when):
        return max(0, int((now - when).total_seconds())) if when else None

    heartbeats = dict(ProcessPulse.objects.values_list('name', 'at'))
    pending = PhotoJob.objects.filter(ready_at__isnull=False).aggregate(
        backlog=Count('pk'), oldest=Min('question__created_at'))
    recent = PhotoJob.objects.filter(answer__created_at__gte=now - timedelta(hours=1)).aggregate(
        jobs=Count('pk'), failed=Count('pk', filter=Q(status='failed')),
        duration=Avg(F('answer__created_at') - F('question__created_at')))
    remote = RemotePhoto.objects.aggregate(
        overdue=Count('pk', filter=Q(delete_after__lt=now - timedelta(minutes=5))),
        stalled=Count('pk', filter=Q(failures__gte=MAX_DELETE_FAILURES)),
    )
    return {
        'photo_worker_age_s': age(heartbeats.get('photo')),
        'jobs_age_s': age(heartbeats.get('jobs')),
        'backlog': pending['backlog'], 'oldest_s': age(pending['oldest']),
        'completed_1h': recent['jobs'],
        'failed_fraction_1h': recent['failed'] / recent['jobs'] if recent['jobs'] else None,
        'mean_total_s_1h': recent['duration'].total_seconds() if recent['duration'] is not None else None,
        'remote_overdue': remote['overdue'], 'remote_cleanup_stalled': remote['stalled'],
        'remote_unknown_uploads_today': quota.unknown_uploads_today(),
    }


def probe(origin, path):
    parts = urlsplit(origin)
    if (parts.scheme != 'https' or not parts.hostname or parts.path not in ('', '/')
            or parts.username is not None or parts.query or parts.fragment):
        raise ValueError('Expected an HTTPS origin without path or credentials')
    # No automatic redirects, credentials or application-supplied headers.
    conn = http.client.HTTPSConnection(parts.hostname, parts.port, timeout=4)
    try:
        conn.request('GET', path)
        response = conn.getresponse()
        if response.status != 200:
            return False
        if path == '/':
            return response.getheader('Content-Type', '').startswith('text/html')
        return json.loads(response.read(256)).get('ok') is True
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return False
    finally:
        conn.close()


def access_metrics(lines):
    # Input: a single observation window of TR_ACCESS <status> <seconds> <request_id>.
    # Ignore all other records; never reprint input or incorporate arbitrary strings in an alert.
    delays, failures = [], 0
    for line in lines:
        match = re.fullmatch(r'TR_ACCESS ([1-5]\d\d) (\d{1,5}(?:\.\d{1,9})?) ([0-9a-f]{32}|-)', line.strip())
        if match:
            delays.append(float(match[2]) * 1000)
            failures += match[1].startswith('5')
    return {'responses': len(delays), 'errors_5xx': failures,
            'p95_ms': sorted(delays)[math.ceil(.95 * len(delays)) - 1] if delays else None}


def incidents(metrics):
    active = set()
    for key in ('homepage', 'health', 'ready', 'database', 'volume', 'access_window'):
        if metrics.get(key) is False:
            active.add(key)
    if metrics.get('database') is not False:
        for key, threshold in [('jobs_age_s', 120), ('photo_worker_age_s', 210)]:
            if metrics.get(key) is None or metrics[key] >= threshold:
                active.add(key)
        if (metrics.get('oldest_s') or 0) >= 210:
            active.add('backlog')
        if metrics.get('remote_overdue') or metrics.get('remote_cleanup_stalled'):
            active.add('remote_cleanup')
        if metrics.get('remote_unknown_uploads_today'):
            active.add('remote_unknown_uploads_today')
    if metrics.get('errors_5xx', 0) >= 3:
        active.add('api_5xx')
    if (metrics.get('p95_ms') or 0) > 2000:
        active.add('api_delay')
    if metrics.get('free_percent', 100) < 10:
        active.add('disk')
    return active


def transitions(metrics, previous):
    active = incidents(metrics)
    # Optional observations may be skipped. Silence is neither failure nor recovery.
    for key in ('homepage', 'health', 'ready', 'access_window'):
        if key in previous and key not in metrics:
            active.add(key)
    if not metrics.get('responses'):
        active.update(previous & {'api_5xx', 'api_delay'})
    # Loss of the database does not mean an existing worker incident recovered.
    if metrics.get('database') is False:
        active.update(previous & {
            'jobs_age_s', 'photo_worker_age_s', 'backlog', 'remote_cleanup', 'remote_unknown_uploads_today',
        })
    if metrics.get('volume') is False:
        active.update(previous & {'disk'})
    return {'open': sorted(active - previous), 'closed': sorted(previous - active), 'active': sorted(active)}
