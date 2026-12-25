#!/usr/bin/env bash
# Real Django on isolated SQLite, captured mail, no production secrets or provider calls.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
for file in backend/.env .env .env.local .env.production .env.production.local; do
  [[ ! -e "$file" ]] || { echo "Use a clean checkout without $file." >&2; exit 1; }
done
PY="${PYTHON:-python3}"
if [[ -z "${PYTHON:-}" && -x backend/.venv/bin/python ]]; then PY=backend/.venv/bin/python; fi
API_PORT="${API_PORT:-8417}"
WEB_PORT="${WEB_PORT:-4417}"
api="http://127.0.0.1:$API_PORT"
web="http://127.0.0.1:$WEB_PORT"
state=$(mktemp -d)
mkdir -m 700 "$state/media" "$state/private"
clean=(env -i "PATH=$PATH" "HOME=$HOME" LANG=C.UTF-8)
django_env=("${clean[@]}" DEBUG=1 CONTRACT_TESTS=1 EMAIL_VERIFICATION_REQUIRED=1 AUTH_THROTTLE=600/min
  "DATABASE_URL=sqlite:///$state/test.sqlite3" ALLOWED_HOSTS=127.0.0.1 "ALLOWED_ORIGINS=$web" "SITE_URL=$web"
  "MEDIA_ROOT=$state/media" "PRIVATE_MEDIA_ROOT=$state/private" DIRECT_LESSON_PAYMENTS=1
  ASSISTANT_PHOTO_PROVIDER=stub)
django=("${django_env[@]}" "$PY" backend/manage.py)
pids=()
stop() {
  local status=$?
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  if [[ "$status" == 0 ]]; then rm -rf -- "$state"; else echo "Audit logs retained at $state" >&2; fi
}
trap stop EXIT
"${django[@]}" migrate --noinput -v0
"${django[@]}" seed_demo >/dev/null
# Corresponds to profile-no-availability.spec.ts; only the isolated test DB.
if [[ "${E2E_PROFILE_EMPTY_HTTP:-0}" == 1 ]]; then
  "${django[@]}" shell -c "from tutors.models import Tutor; t=Tutor.objects.get(pk='anna-sokolova'); t.week=[]; t.save(update_fields=['week'])" >/dev/null
fi
# Optional, synthetic regression fixture: a 45-minute slot fits a shorter
# published lesson, not the 60-minute lesson selected in the catalogue.
if [[ "${E2E_SHORT_LESSON_HTTP:-0}" == 1 ]]; then
  "${django[@]}" shell -c "from tutors.models import Tutor; t=Tutor.objects.get(pk='ekaterina-morozova'); t.durations=[45,60]; t.intro_minutes=0; t.week=[{'weekday':d,'intervals':[{'from':'18:00','to':'18:45'}]} for d in range(1,8)]; t.save(update_fields=['durations','intro_minutes','week'])" >/dev/null
fi
if [[ "${E2E_BUNDLED_UNSEEDED:-0}" != 1 ]]; then "${django[@]}" seed_study_demo >/dev/null; fi
"${clean[@]}" "VITE_API_URL=$api" node node_modules/vite/bin/vite.js build --emptyOutDir --outDir "$state/site" >"$state/build.log"
server=("${django[@]}" runserver "127.0.0.1:$API_PORT" --noreload)
if [[ "${E2E_ASSISTANT_FIXTURE:-0}" == 1 ]]; then
  # The real Django/client run as usual. Only the provider transport is replaced, in this child process.
  server=("${django_env[@]}" "ASSISTANT_TEST_STATE=$state" "$PY" backend/scripts/assistant_browser_fixture.py "127.0.0.1:$API_PORT")
fi
"${server[@]}" >"$state/django.log" 2>&1 & pids+=("$!")
"${clean[@]}" node node_modules/vite/bin/vite.js preview --outDir "$state/site" --host 127.0.0.1 --port "$WEB_PORT" --strictPort >"$state/vite.log" 2>&1 & pids+=("$!")
for _ in {1..40}; do
  for pid in "${pids[@]}"; do kill -0 "$pid"; done
  if curl --noproxy '*' -fsS "$web/" >/dev/null 2>&1 && curl --noproxy '*' -fsS "$api/health" >/dev/null 2>&1; then break; fi
  sleep .3
done
curl --noproxy '*' -fsS "$web/" >/dev/null
curl --noproxy '*' -fsS "$api/health" >/dev/null
export E2E_AUTH_CAPTURE_ORIGIN="$api" E2E_API_URL="$api" E2E_BASE_URL="$web" E2E_AUTH_MATRIX="${E2E_AUTH_MATRIX:-1}"
if (( $# )); then "$@"; else node node_modules/@playwright/test/cli.js test e2e/auth-local-flow.spec.ts --project=desktop --workers=1; fi
