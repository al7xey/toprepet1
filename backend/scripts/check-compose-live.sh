#!/usr/bin/env bash
# Disposable CI project exclusively. Do not mount existing databases or private media.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e .env && ! -L .env ]] || { echo 'Use a clean checkout.' >&2; exit 1; }
project="tr-ci-$(python3 -c 'import secrets; print(secrets.token_hex(8))')"
compose=(docker compose --project-name "$project" -f docker-compose.yml)
trap '"${compose[@]}" down -v --remove-orphans' EXIT
"${compose[@]}" build api photo-worker jobs
"${compose[@]}" up -d --wait db
"${compose[@]}" run --rm --no-deps api python manage.py migrate --noinput
"${compose[@]}" run --rm --no-deps api python manage.py migrate --check
"${compose[@]}" up -d api
api=("${compose[@]}" exec -T api)
"${api[@]}" python - <<'PY'
from time import sleep
from urllib.request import urlopen
for attempt in range(45):
    try:
        if urlopen("http://127.0.0.1:8000/ready", timeout=2).status == 200:
            break
    except OSError:
        pass
    sleep(1)
else:
    raise SystemExit("API not ready")
PY
"${api[@]}" python manage.py shell -v0 -c '
from uuid import uuid4
from accounts.models import User
from assistant.models import AssistantThread
from assistant.photos import enqueue, sample_image, storage
from django.conf import settings
assert settings.DEBUG and settings.ASSISTANT_PHOTO_PROVIDER == "stub" and not settings.GIGACHAT_AUTH_KEY
user = User.objects.create_user("test@example.invalid", role="student")
job = enqueue(AssistantThread.objects.create(user=user), sample_image(), "", uuid4())
assert job.status == "queued" and storage.exists(job.photo_name)
'
# Only the API has written the file; a different container must decode and remove it.
"${compose[@]}" up -d jobs photo-worker
for service in api jobs photo-worker; do
  test "$("${compose[@]}" exec -T "$service" id -u)" = 10001
done
"${api[@]}" python manage.py shell -v0 -c '
from time import sleep
from assistant.models import PhotoJob, AssistantMessage
from assistant.photos import storage
for attempt in range(45):
    job = PhotoJob.objects.get()
    if job.status == "done" and not storage.listdir("assistant")[1]:
        assert job.answer.payload["source"] == "template"
        assert AssistantMessage.objects.filter(role="assistant").count() == 1
        break
    sleep(1)
else:
    raise SystemExit("Job not completed or file still present")
'
for service in api jobs photo-worker db; do
  printf '%s: ' "$service"
  docker inspect --format '{{.Image}}' "$("${compose[@]}" ps -q "$service")"
done
echo 'PASS: Compose DB, readiness, uid 10001, one synthetic result and private volume cleanup'
