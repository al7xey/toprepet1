#!/usr/bin/env bash
# Private PostgreSQL + Django + React. Never forward these ports to the Internet.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
case "${1:-}" in
  ""|--check) ;;
  --check-photo-load|--check-photo-restart|--check-contract|--check-catalog|--check-probes|--check-speed) [[ $# == 1 ]] || exit 2 ;;
  --check-new|--check-tutor) [[ ${2:-chromium} == chromium || ${2:-} == webkit ]] || exit 2 ;;
  --check-interactions)
    [[ $# == 3 && ($2 == chromium || $2 == webkit) ]] || exit 2
    case "$3" in notifications|history-share|study-resume|catalog-account-disputes|request-close|booking-validation-focus|review-decision|lesson-contact|admin-profile-queue|lesson-plan|student-history-recovery|tutor-owner-profile|student-start-recovery|tutor-wizard-visible-state|chat-actions-recovery) ;; *) exit 2 ;; esac
    ;;
  --run) [[ $# -ge 2 ]] || exit 2 ;;
  *) echo "Usage: bash backend/scripts/staging.sh [--check | --check-contract | --check-catalog | --check-probes | --check-speed | --check-new [chromium|webkit] | --check-tutor [chromium|webkit] | --check-interactions ENGINE SCENARIO | --check-photo-load | --check-photo-restart | --run command ...]" >&2; exit 2 ;;
esac
for file in backend/.env .env .env.local .env.production .env.production.local; do
  [[ ! -e "$file" ]] || { echo "Use a clean checkout without $file" >&2; exit 1; }
done
PY=python3
[[ ! -x backend/.venv/bin/python ]] || PY=backend/.venv/bin/python
for tool in "$PY" initdb pg_ctl node curl; do command -v "$tool" >/dev/null; done
# Private files must also stay outside Vite's *development* document root.
project_id=$("$PY" -c 'import hashlib,os; print(hashlib.sha256(os.getcwd().encode()).hexdigest()[:16])')
state="$HOME/.local/state/toprepet/$project_id"
if [[ $# -gt 0 ]]; then
  mkdir -p "$HOME/.local/state/toprepet"
  state=$(mktemp -d "$state-check.XXXXXXXX")
fi
echo "Private stage state: $state"
web=http://127.0.0.1:4417
api=http://127.0.0.1:8417
clean=(env -i "PATH=$PATH" "HOME=$HOME" LANG=C.UTF-8)
mkdir -p "$state"/{media,private}
chmod 700 "$state" "$state/private"
if [[ ! -f "$state/pg/PG_VERSION" ]]; then
  "$PY" -c 'import secrets; print(secrets.token_hex(32))' >"$state/password"
  "${clean[@]}" initdb -D "$state/pg" -U stage --encoding=UTF8 --locale=C.UTF-8 \
    --auth-host=scram-sha-256 --auth-local=reject --pwfile="$state/password" >/dev/null
fi
# Use only our cluster. Neither a shell DATABASE_URL nor provider credentials get through.
server_env=("${clean[@]}" "DATABASE_URL=postgresql://stage:$(<"$state/password")@127.0.0.1:55431/postgres"
  DEBUG=1 ALLOWED_HOSTS=127.0.0.1 "ALLOWED_ORIGINS=$web" "SITE_URL=$web"
  DIRECT_LESSON_PAYMENTS=1
  ASSISTANT_PHOTO_PROVIDER=stub ASSISTANT_PHOTO_HOURLY_LIMIT=25
  "MEDIA_ROOT=$state/media" "PRIVATE_MEDIA_ROOT=$state/private")
if [[ ${1:-} == --check-contract ]]; then
  # Only this disposable, loopback-only run may expose test email tokens.
  server_env+=(CONTRACT_TESTS=1 AUTH_THROTTLE=100000/min)
elif [[ ${1:-} == --check-new || ${1:-} == --check-tutor || ${1:-} == --check-interactions ]]; then
  # Only these disposable, loopback-only checks share an IP across test users
  # and viewports. Never lift the default login cap in manual staging.
  server_env+=(AUTH_THROTTLE=120/min)
elif [[ ${1:-} == --check-catalog ]]; then
  # The isolated 20-client workload uses a single loopback address.
  server_env+=(ANON_THROTTLE=100000/min)
fi
django=("${server_env[@]}" "$PY" backend/manage.py)
vite=("${clean[@]}" "VITE_API_URL=$api" node node_modules/vite/bin/vite.js)
if [[ ${1:-} != --check-contract && ${1:-} != --check-catalog ]]; then
  "${vite[@]}" build --emptyOutDir --outDir "$PWD/work/staging/site" >"$state/build.log"
fi
pids=()
started=0
stop() {
  for pid in "${pids[@]}"; do kill "$pid" 2>/dev/null || true; done
  for pid in "${pids[@]}"; do wait "$pid" 2>/dev/null || true; done
  pids=()
  if (( started )); then
    "${clean[@]}" pg_ctl -D "$state/pg" -w -m fast stop
    started=0
  fi
}
# A failed browser login can be a real database 500, not just a stalled UI.
# Report only allowlisted metadata and keep the original exit status.
diagnose=0
pg_cycle=0
pg_log="$state/postgres.log"
[[ ${1:-} != --check-new ]] || diagnose=1
finish() {
  local rc=$?
  if (( rc != 0 && diagnose )); then
    "$PY" backend/core/db_diagnostics.py "$state/api.log" "$pg_log" || true
  fi
  stop
  return "$rc"
}
trap finish EXIT
trap 'exit 130' INT TERM
check_processes() {
  for pid in "${pids[@]}"; do
    kill -0 "$pid" 2>/dev/null || { echo "Process failed: see $state/*.log" >&2; exit 1; }
  done
}
check_contact_metrics() {
  # Five Playwright viewports + one new student per entry in each viewport.
  "${django[@]}" contact_metrics | "${clean[@]}" "$PY" -c '
import json
import sys

phase, expected = sys.argv[1], int(sys.argv[2])
report = json.load(sys.stdin)
expected_keys = ("first_messages", "first_replies", "students", "students_replied_to")
for source, n in {"learn": expected, "search": expected, "unknown": 0}.items():
    actual = report["contacts"][source]
    wanted = dict.fromkeys(expected_keys, n)
    if actual != wanted:
        raise SystemExit(f"{phase}: {source} has {actual}, expected {wanted}")
if report["mock_renewals"] != {"orders": 0, "tutors": 0}:
    raise SystemExit(f"{phase}: unexpected test placement order")
print(f"Contact metrics {phase}: {expected} messages and replies per entry; no unknown contacts or placement orders")
' "$1" "$2"
}
start() {
  local pgopts="-h 127.0.0.1 -k '' -p 55431"
  # libpq can return no client SQLSTATE when the server rejects a connection.
  if (( diagnose )); then
    pg_cycle=$((pg_cycle + 1))
    pg_log="$state/postgres-$pg_cycle.log"
    pgopts+=" -c log_line_prefix='TR-STAGE[%e] '"
  fi
  "${clean[@]}" pg_ctl -D "$state/pg" -l "$pg_log" -w \
    -o "$pgopts" start
  started=1
  "${django[@]}" migrate --noinput -v0
  "${django[@]}" seed_demo >/dev/null
  if [[ -f backend/learning/management/commands/seed_study_demo.py ]]; then
    "${django[@]}" seed_study_demo >/dev/null
  fi
  if [[ ${1:-} == --check-catalog ]]; then
    # Match the 3-process image, not runserver's tiny listen queue.
    "${server_env[@]}" "$PY" -m gunicorn --chdir backend config.wsgi:application \
      --bind 127.0.0.1:8417 --workers 3 --timeout 30 >"$state/api.log" 2>&1 &
  else
    "${django[@]}" runserver 127.0.0.1:8417 --noreload >>"$state/api.log" 2>&1 &
  fi
  pids+=("$!")
  if [[ ${1:-} == --check-contract || ${1:-} == --check-catalog ]]; then
    for _ in {1..60}; do
      check_processes
      if curl --noproxy '*' -sf --max-time 2 "$api/ready" >/dev/null; then return; fi
      sleep 0.5
    done
    echo 'Isolated HTTP server did not start.' >&2
    exit 1
  fi
  "${vite[@]}" preview --outDir "$PWD/work/staging/site" --host 127.0.0.1 --port 4417 --strictPort >"$state/web.log" 2>&1 &
  pids+=("$!")
  if [[ ${1:-} == --check-photo-load ]]; then
    "${django[@]}" shell -v0 -c 'from scripts.photo_load_worker import run; run()' >"$state/worker.log" 2>&1 &
    pids+=("$!")
  elif [[ ${1:-} != --check-probes && ${1:-} != --check-photo-restart && -f backend/assistant/management/commands/process_photos.py ]]; then
    "${django[@]}" process_photos >"$state/worker.log" 2>&1 &
    pids+=("$!")
  fi
  for _ in {1..60}; do
    check_processes
    if curl --noproxy '*' -sf --max-time 2 "$api/ready" >/dev/null &&
       curl --noproxy '*' -sf --max-time 2 "$web/teachers" >/dev/null; then
      echo "Local catalog: $web/teachers"
      return
    fi
    sleep 0.5
  done
  echo "Startup timed out: see $state/*.log" >&2
  exit 1
}
start "${1:-}"
case "${1:-}" in
  --check-contract)
    "${clean[@]}" CONTRACT_ORIGIN="$web" CONTRACT_API_URL="$api" \
      node node_modules/vitest/vitest.mjs run frontend/src/new-design/api/http.contract.test.ts
    check_processes
    ;;
  --check-catalog)
    "${django[@]}" shell -v0 -c 'from scripts.catalog_benchmark import run; run()'
    check_processes
    ;;
  --check-speed)
    "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
      "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" node backend/scripts/speed-check.mjs
    check_processes
    ;;
  --check-probes)
    # No worker runs during this probe. Record two successful passes first, then
    # require the independent monitor to open exactly one database incident.
    "${django[@]}" run_jobs >/dev/null
    "${django[@]}" process_photos --once
    check_event() {
      "${django[@]}" check_operations --state "$state/alerts.json" | "${clean[@]}" "$PY" -c '
import json, sys

event = json.load(sys.stdin)
key = sys.argv[1]
for field in ("open", "closed"):
    expected = ["database"] if key == field else []
    if event[field] != expected:
        raise SystemExit(f"{field} expected {expected}, got {event[field]}")
print(f"Monitor: {key}")
' "$1"
    }
    edge=("${clean[@]}" "$PY" scripts/check-release-edge.py --local --frontend "$web" --api "$api")
    "${edge[@]}"
    check_event healthy
    "${clean[@]}" pg_ctl -D "$state/pg" -w -m fast stop
    started=0
    [[ $(curl -s --noproxy '*' --max-time 5 -o /dev/null -w '%{http_code}' "$api/health") == 200 ]]
    [[ $(curl -s --noproxy '*' --max-time 5 -o /dev/null -w '%{http_code}' "$api/ready") == 503 ]]
    # The public frontend and liveness still work; a release must nevertheless be refused.
    if "${edge[@]}"; then echo 'Release probe accepted a stopped DB' >&2; exit 1; fi
    check_event open
    check_event unchanged
    "${clean[@]}" pg_ctl -D "$state/pg" -l "$state/postgres.log" -w -o "-h 127.0.0.1 -k '' -p 55431" start
    started=1
    curl -fsS --noproxy '*' --max-time 5 "$api/ready"
    "${edge[@]}"
    check_event closed
    echo ' PASS: database outage and recovery, same HTTP process'
    check_processes
    ;;
  --check)
    node backend/scripts/staging-check.mjs student "$state/check.json"
    stop
    start
    node backend/scripts/staging-check.mjs tutor "$state/check.json"
    check_processes
    ;;
  --check-tutor)
    # Separate from student fixtures. A fresh Playwright process signs in after
    # restarting the database, API and web server, with no browser state reused.
    for phase in signup restart; do
      if [[ $phase == restart ]]; then
        stop
        start --check-tutor
      fi
      echo "New tutor: $phase (${2:-chromium})"
      "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
        "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" E2E_NEW_PHASE="$phase" \
        E2E_NEW_RUN="${state##*.}" E2E_NEW_BROWSER="${2:-chromium}" \
        node node_modules/@playwright/test/cli.js test --config=playwright.student.config.ts e2e/tutor-persistence.spec.ts --workers=1 --retries=0
      check_processes
      check_contact_metrics "$phase" 0
    done
    # Cover HTTP persistence and hidden tutor history without repeating all demo variants.
    "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
      "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" \
      "E2E_NEW_BROWSER=${2:-chromium}" E2E_NEW_PHASE=my-tutors \
      node node_modules/@playwright/test/cli.js test --config=playwright.student.config.ts \
      e2e/my-tutors.spec.ts e2e/tutor-schedule-edit.spec.ts e2e/tutor-schedule-overlap.spec.ts \
      --grep 'скрытая анкета|после подтверждения нет несохранённых правок|позднее подтверждение выходного' --workers=1 --retries=0
    check_processes
    ;;
  --check-new)
    # Real signup and messages before a full restart; no browser state is reused.
    "${server_env[@]}" "$PY" backend/scripts/check_stage_connections.py
    check_contact_metrics baseline 0
    for phase in signup restart; do
      echo "New student: $phase (${2:-chromium})"
      "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
        "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" E2E_NEW_PHASE="$phase" \
        E2E_NEW_STATE="$state" E2E_NEW_RUN="${state##*.}" E2E_NEW_BROWSER="${2:-chromium}" \
        node node_modules/@playwright/test/cli.js test --config=playwright.student.config.ts e2e/release-smoke.spec.ts --workers=1 --retries=0
      check_processes
      check_contact_metrics "$phase" 5
      if [[ $phase == signup ]]; then
        stop
        start
      fi
    done
    # Exercise booking and delayed student onboarding on both engines against PostgreSQL.
    "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
      "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" \
      E2E_NEW_PHASE=vision-booking "E2E_NEW_BROWSER=${2:-chromium}" node node_modules/@playwright/test/cli.js \
      test --config=playwright.student.config.ts e2e/vision-direct-booking.spec.ts e2e/onboarding-pending.spec.ts --workers=1 --retries=0
    check_processes
    if [[ ${2:-chromium} == chromium ]]; then
      # Check the PostgreSQL-only request path after the restart metrics have
      # been verified. Each width creates its own account on this fixture DB.
      "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
        "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" E2E_NEW_PHASE=request \
        node node_modules/@playwright/test/cli.js test --config=playwright.student.config.ts e2e/requests.spec.ts \
        --grep 'заявка ученика → отклик репетитора' --workers=1 --retries=0
      check_processes
      # Validate the actual private photo worker-to-browser handoff with synthetic data.
      sample=$("${django[@]}" shell -v0 -c 'from assistant.photos import sample_image; import base64; print(base64.b64encode(sample_image().read()).decode())')
      "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
        "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" \
        E2E_NEW_PHASE=vision-photo "E2E_ASSISTANT_IMAGE=$sample" \
        node node_modules/@playwright/test/cli.js test --config=playwright.student.config.ts e2e/assistant-photo.spec.ts \
        --grep 'решение, нечитаемое фото и сбой|Сбой проверки входа не превращает' --workers=1 --retries=0
      check_processes
    fi
    # The admin must keep keyboard focus when a failed metrics request is retried.
    "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
      "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" \
      "E2E_NEW_BROWSER=${2:-chromium}" node node_modules/@playwright/test/cli.js \
      test --config=playwright.student.config.ts e2e/admin-metrics.spec.ts --workers=1 --retries=0
    check_processes
    ;;
  --check-interactions)
    # Do not reuse the long signup/booking run's database or its request budgets.
    # Each invocation uses a fresh loopback fixture.
    phase="$3"
    browser_run=("${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
      "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" \
      "E2E_NEW_PHASE=$phase" "E2E_NEW_BROWSER=$2" node node_modules/@playwright/test/cli.js \
      test --config=playwright.student.config.ts --workers=1 --retries=0)
    if [[ $phase == catalog-account-disputes ]]; then
      # Catalog and account cover five widths. The sample dispute is decided once per fixture.
      "${browser_run[@]}" --project=desktop e2e/catalog-ready-return.spec.ts e2e/account-data-recovery.spec.ts &&
        "${browser_run[@]}" --project=phone-compact e2e/admin-dispute.spec.ts e2e/admin-report-recovery.spec.ts || {
          echo "Recent HTTP requests on the disposable $phase stand:"
          tail -n 40 "$state/api.log"
          exit 1
        }
    elif [[ $phase == lesson-plan ]]; then
      # History sets its five widths explicitly. The two other flows use the project widths.
      "${browser_run[@]}" --project=desktop e2e/assistant-history-focus.spec.ts &&
        "${browser_run[@]}" e2e/tutor-private-plan.spec.ts e2e/document-replacement.spec.ts || {
          echo "Recent HTTP requests on the disposable $phase stand:"
          tail -n 40 "$state/api.log"
          exit 1
        }
    elif [[ $phase == student-history-recovery ]]; then
      # The tests set mobile widths explicitly and share one synthetic lesson.
      "${browser_run[@]}" --project=desktop e2e/student-history-recovery.spec.ts || {
        echo "Recent HTTP requests on the disposable $phase stand:"
        tail -n 40 "$state/api.log"
        exit 1
      }
    elif [[ $phase == chat-actions-recovery ]]; then
      "${browser_run[@]}" --project=phone --project=desktop e2e/chat-actions-recovery.spec.ts || {
        echo "Recent HTTP requests on the disposable $phase stand:"
        tail -n 40 "$state/api.log"
        exit 1
      }
    elif [[ $phase == review-decision ]]; then
      # The seeded finished lesson can only be reviewed once in each fixture.
      "${browser_run[@]}" --project=phone-compact e2e/review-decision.spec.ts || {
        echo "Recent HTTP requests on the disposable $phase stand:"
        tail -n 40 "$state/api.log"
        exit 1
      }
    elif ! "${browser_run[@]}" "e2e/$phase.spec.ts"; then
      echo "Recent HTTP requests on the disposable $phase stand:"
      tail -n 40 "$state/api.log"
      exit 1
    fi
    check_processes
    ;;
  --check-photo-load)
    sample=$("${django[@]}" shell -v0 -c 'from assistant.photos import sample_image; import base64; print(base64.b64encode(sample_image().read()).decode())')
    "${clean[@]}" "PRIVATE_MEDIA_ROOT=$state/private" "PHOTO_LOAD_SAMPLE=$sample" node backend/scripts/photo-load-check.mjs
    check_processes
    ;;
  --check-photo-restart)
    "${django[@]}" shell -v0 -c 'from scripts.photo_restart_check import run; run()'
    check_processes
    ;;
  --run)
    shift
    sample=
    if [[ -f backend/assistant/management/commands/process_photos.py ]]; then
      sample=$("${django[@]}" shell -v0 -c 'from assistant.photos import sample_image; import base64; print(base64.b64encode(sample_image().read()).decode())')
    fi
    "${server_env[@]}" "E2E_BASE_URL=$web" "E2E_API_URL=$api" \
      "E2E_ASSISTANT_IMAGE=$sample" \
      "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" "$@"
    check_processes
    ;;
  *) while true; do sleep 2; check_processes; done ;;
esac

# Only a successful test run reaches this point. Keep manual data and failed runs.
stop
if [[ "$state" == "$HOME/.local/state/toprepet/$project_id-check."???????? ]]; then
  rm -rf -- "$state"
fi
