#!/usr/bin/env bash
# Each browser gets its own fresh private stage. Do not prepare fixtures on a running user database.
set -euo pipefail
cd "$(dirname "$0")/../.."
engine=${1:-chromium}
[[ $engine == chromium || $engine == webkit ]] || exit 2
fixture=$(cat <<'PY'
from datetime import timedelta
from django.db import transaction
from lessons.models import Lesson
from reviews.models import Review
from reviews.services import recalc_rating

with transaction.atomic():
    lesson = Lesson.objects.get(id="l-4")
    for width in (320, 390, 768, 1024, 1440):
        lesson.id = f"l-test-{width}"
        lesson.start -= timedelta(days=2)
        lesson.save(force_insert=True)
        Review.objects.create(
            lesson=lesson, tutor=lesson.tutor, author_name=lesson.student.name, author_note=lesson.subject,
            status="published", rating=5, text=f"С преподавателем разобрались в грамматике. Пример {width}.",
        )
    recalc_rating(lesson.tutor)
PY
)
bash backend/scripts/staging.sh --run env "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" \
  "E2E_NEW_BROWSER=$engine" E2E_REVIEW_FIXTURES=1 bash -eu -c '
    py=python3
    [[ ! -x backend/.venv/bin/python ]] || py=backend/.venv/bin/python
    "$py" backend/manage.py shell -v0 -c "$1"
    node node_modules/@playwright/test/cli.js test e2e/reply-review.spec.ts \
      --config=playwright.student.config.ts --workers=1 --retries=0
  ' review-check "$fixture"
