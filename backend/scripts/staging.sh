#!/usr/bin/env bash
# Private PostgreSQL + Django + React. Never forward these ports to the Internet.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
case "${1:-}" in
  ""|--check) ;;
  --check-photo-load|--check-photo-restart) [[ $# == 1 ]] || exit 2 ;;
  --check-new) [[ ${2:-chromium} == chromium || ${2:-} == webkit ]] || exit 2 ;;
  --run) [[ $# -ge 2 ]] || exit 2 ;;
  *) echo "Usage: bash backend/scripts/staging.sh [--check | --check-new [chromium|webkit] | --check-photo-load | --check-photo-restart | --run command ...]" >&2; exit 2 ;;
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
django=("${server_env[@]}" "$PY" backend/manage.py)
vite=("${clean[@]}" "VITE_API_URL=$api" node node_modules/vite/bin/vite.js)
"${vite[@]}" build --outDir work/staging/site >"$state/build.log"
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
trap stop EXIT
trap 'exit 130' INT TERM
check_processes() {
  for pid in "${pids[@]}"; do
    kill -0 "$pid" 2>/dev/null || { echo "Process failed: see $state/*.log" >&2; exit 1; }
  done
}
check_contact_metrics() {
  # Three Playwright viewports + one new student per entry in each viewport.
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
  "${clean[@]}" pg_ctl -D "$state/pg" -l "$state/postgres.log" -w \
    -o "-h 127.0.0.1 -k '' -p 55431" start
  started=1
  "${django[@]}" migrate --noinput -v0
  "${django[@]}" seed_demo >/dev/null
  if [[ -f backend/learning/management/commands/seed_study_demo.py ]]; then
    "${django[@]}" seed_study_demo >/dev/null
  fi
  "${django[@]}" runserver 127.0.0.1:8417 --noreload >>"$state/api.log" 2>&1 &
  pids+=("$!")
  "${vite[@]}" preview --outDir work/staging/site --host 127.0.0.1 --port 4417 --strictPort >"$state/web.log" 2>&1 &
  pids+=("$!")
  if [[ ${1:-} == --check-photo-load ]]; then
    "${django[@]}" shell -v0 -c 'from scripts.photo_load_worker import run; run()' >"$state/worker.log" 2>&1 &
    pids+=("$!")
  elif [[ ${1:-} != --check-photo-restart && -f backend/assistant/management/commands/process_photos.py ]]; then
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
  --check)
    node backend/scripts/staging-check.mjs student "$state/check.json"
    stop
    start
    node backend/scripts/staging-check.mjs tutor "$state/check.json"
    check_processes
    ;;
  --check-new)
    # Real signup and messages before a full restart; no browser state is reused.
    check_contact_metrics baseline 0
    for phase in signup restart; do
      echo "New student: $phase (${2:-chromium})"
      "${clean[@]}" "PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-}" \
        "LD_LIBRARY_PATH=${LD_LIBRARY_PATH:-}" E2E_BASE_URL="$web" E2E_API_URL="$api" E2E_NEW_PHASE="$phase" \
        E2E_NEW_RUN="${state##*.}" E2E_NEW_BROWSER="${2:-chromium}" \
        node node_modules/@playwright/test/cli.js test e2e/release-smoke.spec.ts --workers=1 --retries=0
      check_processes
      check_contact_metrics "$phase" 3
      if [[ $phase == signup ]]; then
        stop
        start
      fi
    done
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
