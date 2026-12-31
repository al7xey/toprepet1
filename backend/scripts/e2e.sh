#!/usr/bin/env bash
# Сквозной тест в браузере против настоящего Django: сайт собирается с VITE_API_URL, сервер идёт на чистой базе с демо-данными.
# Запуск из корня репозитория: bash backend/scripts/e2e.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
API_PORT="${API_PORT:-8766}"
WEB_PORT="${WEB_PORT:-4174}"
umask 077
export E2E_FIXTURE_DIR="$(mktemp -d -t toprepet-e2e-XXXXXXXX)"
DB="$E2E_FIXTURE_DIR/e2e.sqlite3"
stop_api() {
  if [[ -n "${API:-}" ]]; then
    kill "$API" 2>/dev/null || true
    wait "$API" 2>/dev/null || true
    unset API
  fi
}
stop_web() {
  if [[ -n "${WEB:-}" ]]; then
    kill "$WEB" 2>/dev/null || true
    wait "$WEB" 2>/dev/null || true
    unset WEB
  fi
}
cleanup() {
  stop_api
  stop_web
  rm -f -- "$E2E_FIXTURE_DIR/accounts.json"
}
trap cleanup EXIT
export MEDIA_ROOT="$E2E_FIXTURE_DIR/media" PRIVATE_MEDIA_ROOT="$E2E_FIXTURE_DIR/private"
export ASSISTANT_PHOTO_PROVIDER=stub EMAIL_BACKEND=django.core.mail.backends.locmem.EmailBackend
cd "$ROOT/backend"
[ -f .venv/bin/activate ] && . .venv/bin/activate
export DATABASE_URL="sqlite:///$DB" DEBUG=1 AUTH_THROTTLE=100000/min ALLOWED_ORIGINS="http://127.0.0.1:$WEB_PORT"
python manage.py migrate -v0
python manage.py seed_demo >/dev/null
python manage.py shell < "$ROOT/backend/scripts/real_browser_accounts.py" >/dev/null
python manage.py runserver "127.0.0.1:$API_PORT" --noreload >"$E2E_FIXTURE_DIR/api.log" 2>&1 &
API=$!
cd "$ROOT"
VITE_API_URL="http://127.0.0.1:$API_PORT" pnpm exec vite build --emptyOutDir --outDir "$ROOT/dist-real" >/dev/null
node node_modules/vite/bin/vite.js preview --outDir "$ROOT/dist-real" --host 127.0.0.1 --port "$WEB_PORT" --strictPort >"$E2E_FIXTURE_DIR/web.log" 2>&1 &
WEB=$!
for _ in $(seq 1 40); do
  kill -0 "$API" && kill -0 "$WEB" || exit 1
  curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && curl -sf "http://127.0.0.1:$WEB_PORT/" >/dev/null && break
  sleep 0.5
done
kill -0 "$API" && kill -0 "$WEB" || exit 1
curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null
curl -sf "http://127.0.0.1:$WEB_PORT/" >/dev/null
export E2E_API_URL="http://127.0.0.1:$API_PORT" E2E_BASE_URL="http://127.0.0.1:$WEB_PORT"
pnpm exec playwright test e2e/real-backend.spec.ts --project=desktop
# Subsequent compatibility suites use their own freshly seeded DB, never the rotated identities.
stop_api
rm -f -- "$E2E_FIXTURE_DIR/accounts.json"
export DATABASE_URL="sqlite:///$E2E_FIXTURE_DIR/visibility.sqlite3"
python backend/manage.py migrate -v0
python backend/manage.py seed_demo >/dev/null
python backend/manage.py runserver "127.0.0.1:$API_PORT" --noreload >"$E2E_FIXTURE_DIR/visibility.log" 2>&1 &
API=$!
for _ in $(seq 1 40); do
  kill -0 "$API" && kill -0 "$WEB" || exit 1
  curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && break
  sleep 0.5
done
kill -0 "$API" && kill -0 "$WEB" || exit 1
curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null
pnpm exec playwright test e2e/http-visibility.spec.ts e2e/catalog-http-regressions.spec.ts e2e/study-journey-regression.spec.ts

# These regressions need a fresh database and captured mail, not the existing release fixture.
# Explicit API_PORT/WEB_PORT overrides are inherited by the next harness.
# Release both ports before it starts so its health probe cannot see the previous fixture.
stop_api
stop_web
bash backend/scripts/frontend-audit.sh node node_modules/@playwright/test/cli.js test \
  e2e/auth-audit-fixes.spec.ts e2e/chat-delivery-retry.spec.ts e2e/chat-draft-retry.spec.ts e2e/workspace-feedback.spec.ts e2e/handoff04-request-chat-layout.spec.ts \
  --project=desktop --project=phone --workers=1
