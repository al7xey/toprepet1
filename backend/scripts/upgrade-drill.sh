#!/usr/bin/env bash
# Apply current migrations to the pinned pre-release schema; rehearse recovery with synthetic records only.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
baseline=81aa1bf69be7b1b00a680ca01e2717d7970ab3a7
if (( $# != 0 )) || [[ -e backend/.env || -L backend/.env ]]; then
  echo 'Use a clean checkout without backend/.env and no command arguments.' >&2
  exit 2
fi
root=$PWD
py=python3
[[ ! -x backend/.venv/bin/python ]] || py="$root/backend/.venv/bin/python"
for tool in "$py" git initdb pg_ctl pg_dump pg_restore createdb tar sha256sum; do command -v "$tool" >/dev/null; done
state=$(mktemp -d /tmp/toprepet-upgrade.XXXXXXXX)
trap 'exit 130' INT
trap 'exit 143' TERM
clean=(env -i "PATH=$PATH" "HOME=$state" LANG=C.UTF-8)
cleanup() {
  local status=$?
  if [[ -f "$state/pg/postmaster.pid" ]]; then
    "${clean[@]}" pg_ctl -D "$state/pg" -w -m fast stop >/dev/null || {
      echo "Could not stop the disposable cluster; retained $state" >&2
      return 1
    }
  fi
  rm -rf -- "$state"
  return "$status"
}
trap cleanup EXIT
mkdir "$state"/{old,current,baseline-copy,late-copy,snapshots}
mkdir "$state/current"/{public,private}
git archive "$baseline" backend | tar -xf - -C "$state/old"
cp backend/scripts/{restore_drill_fixture,upgrade_drill_fixture}.py "$state/old/backend/scripts/"
password=$("${clean[@]}" "$py" -c 'from secrets import token_hex; print(token_hex(32))')
writer_password=$("${clean[@]}" "$py" -c 'from secrets import token_hex; print(token_hex(32))')
printf '%s\n' "$password" >"$state/password"
printf '%s\n' "$writer_password" >"$state/writer-password"
port=$("${clean[@]}" "$py" -c 'import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])')
"${clean[@]}" initdb -D "$state/pg" -U drill --encoding=UTF8 --locale=C.UTF-8 \
  --auth-host=scram-sha-256 --auth-local=reject --pwfile="$state/password" >/dev/null
"${clean[@]}" pg_ctl -D "$state/pg" -l "$state/postgres.log" -w \
  -o "-h 127.0.0.1 -k '' -p $port" start >/dev/null || { cat "$state/postgres.log" >&2; exit 1; }

manage_as() {
  local checkout=$1 debug=$2 db=$3 media=$4 user=$5 db_password=$6
  shift 6
  (
    cd "$checkout/backend"
    "${clean[@]}" "DATABASE_URL=postgresql://$user:$db_password@127.0.0.1:$port/$db" \
      "DEBUG=$debug" SECRET_KEY=synthetic-local-upgrade-key ALLOWED_HOSTS=testserver \
      SECURE_SSL_REDIRECT=0 "TOPREPET_UPGRADE_DRILL_ROOT=$state" "MEDIA_ROOT=$media/public" "PRIVATE_MEDIA_ROOT=$media/private" \
      "$py" manage.py "$@"
  )
}
manage() {
  local checkout=$1 debug=$2 db=$3 media=$4
  shift 4
  manage_as "$checkout" "$debug" "$db" "$media" drill "$password" "$@"
}

pg_as_operator() {
  local utility=$1
  shift
  "${clean[@]}" "PGPASSWORD=$password" "$utility" -h 127.0.0.1 -p "$port" -U drill "$@"
}
clock_ms() { "${clean[@]}" "$py" -c 'from time import monotonic_ns; print(monotonic_ns() // 1000000)'; }
measure_ms() {
  local label=$1 begin=$2
  printf '%s: %s ms\n' "$label" "$(( $(clock_ms) - begin ))"
}
archive() {
  local dir="$state/snapshots/$1" media=$2
  mkdir "$dir"
  pg_as_operator pg_dump -Fc -f "$dir/database.dump" postgres
  "${clean[@]}" tar -C "$media/public" -cf "$dir/public.tar" .
  "${clean[@]}" tar -C "$media/private" -cf "$dir/private.tar" .
  (cd "$dir" && "${clean[@]}" sha256sum database.dump public.tar private.tar > SHA256SUMS)
}
restore() {
  local dir="$state/snapshots/$1" db=$2 media=$3
  (cd "$dir" && "${clean[@]}" sha256sum -c SHA256SUMS)
  # A fresh database and fresh media directories only; never replace the source.
  mkdir "$media"/{public,private}
  pg_as_operator createdb "$db"
  pg_as_operator pg_restore --dbname="$db" --single-transaction --exit-on-error --no-owner --no-acl "$dir/database.dump"
  "${clean[@]}" tar -C "$media/public" -xpf "$dir/public.tar"
  "${clean[@]}" tar -C "$media/private" -xpf "$dir/private.tar"
}

old="$state/old"
current="$state/current"
baseline_copy="$state/baseline-copy"
late_copy="$state/late-copy"
manifest_code='import json; from scripts.upgrade_drill_fixture import inventory; print(json.dumps(inventory(), sort_keys=True))'
verify_fence_code='import sys; from scripts.upgrade_drill_fixture import verify_write_fence; verify_write_fence(sys.stdin.readline().rstrip())'

echo '[1/5] Seed the old schema; confirm the write gate before backup'
manage "$old" 1 postgres "$current" migrate --noinput -v0
manage "$old" 1 postgres "$current" shell -v0 -c 'from scripts.upgrade_drill_fixture import seed_baseline; seed_baseline()'
manage "$old" 1 postgres "$current" shell -v0 -c 'import sys; from scripts.upgrade_drill_fixture import prepare_writer; prepare_writer(sys.stdin.readline().rstrip())' <"$state/writer-password"
manage "$old" 1 postgres "$current" shell -v0 -c "$verify_fence_code" <"$state/writer-password"
manage "$old" 1 postgres "$current" shell -v0 -c "$manifest_code" >"$state/before"
started=$(clock_ms)
archive before "$current"
measure_ms 'Pre-upgrade backup' "$started"

echo '[2/5] Inspect and migrate to the candidate schema; secure legacy media'
manage "$root" 0 postgres "$current" shell -v0 -c 'from scripts.upgrade_drill_fixture import describe_pending; describe_pending()'
started=$(clock_ms)
manage "$root" 0 postgres "$current" migrate --noinput
measure_ms 'Migration' "$started"
manage "$root" 0 postgres "$current" migrate --check -v0
manage "$root" 0 postgres "$current" makemigrations --check --dry-run -v0
started=$(clock_ms)
manage "$root" 0 postgres "$current" secure_documents
manage "$root" 0 postgres "$current" secure_chat_attachments
measure_ms 'Private attachments preparation' "$started"
manage "$root" 0 postgres "$current" shell -v0 -c '
import json, sys
from django.db import transaction
from scripts.upgrade_drill_fixture import compare_counts, inventory, verify_legacy_files, verify_upgrade

compare_counts(json.load(sys.stdin), inventory())
verify_legacy_files(secured=True)
# Smoke requests exercise new writes without changing the saved production-equivalent checkpoint.
with transaction.atomic():
    verify_upgrade()
    transaction.set_rollback(True)
' <"$state/before"
manage "$root" 0 postgres "$current" shell -v0 -c "$manifest_code" >"$state/readiness-checkpoint"

echo '[3/5] Rehearse a rollback before reopening writes'
started=$(clock_ms)
restore before rollback_before "$baseline_copy"
manage "$old" 1 rollback_before "$baseline_copy" migrate --check -v0
manage "$old" 1 rollback_before "$baseline_copy" shell -v0 -c 'from scripts.upgrade_drill_fixture import verify_legacy_files; verify_legacy_files(secured=False)'
manage "$old" 1 rollback_before "$baseline_copy" shell -v0 -c "$manifest_code" >"$state/rollback-before"
cmp "$state/before" "$state/rollback-before"
measure_ms 'Baseline rollback, including verification' "$started"

echo '[4/5] Reopen, commit a late account, profile and private message, and fence writers again'
manage "$root" 0 postgres "$current" shell -v0 -c 'from scripts.upgrade_drill_fixture import reopen_writer; reopen_writer()'
manage_as "$root" 0 postgres "$current" drill_writer "$writer_password" shell -v0 -c 'from scripts.upgrade_drill_fixture import seed_after_snapshot; seed_after_snapshot()'
manage "$root" 0 postgres "$current" shell -v0 -c "$verify_fence_code" <"$state/writer-password"
manage "$root" 0 postgres "$current" shell -v0 -c "$manifest_code" >"$state/late"
"${clean[@]}" "$py" - "$state/readiness-checkpoint" "$state/late" <<'PY'
import json
import sys
from pathlib import Path

before, after = [json.loads(Path(path).read_text()) for path in sys.argv[1:]]
for key in ('accounts', 'publishedTutors', 'messages', 'PRIVATE_MEDIA_ROOT'):
    assert after[key]['count'] == before[key]['count'] + 1 and after[key]['digest'] != before[key]['digest'], key
    print(f'{key}: {before[key]["count"]} -> {after[key]["count"]}')
print('Rollback to the pre-upgrade snapshot BLOCKED: it would lose post-snapshot writes.')
PY

echo '[5/5] Preserve the late state; restore and verify with the current schema'
started=$(clock_ms)
archive late "$current"
restore late rollback_late "$late_copy"
manage "$root" 0 rollback_late "$late_copy" migrate --check -v0
manage "$root" 0 rollback_late "$late_copy" shell -v0 -c 'from scripts.upgrade_drill_fixture import verify_after_snapshot; verify_after_snapshot()'
# Probe old-schema writes against the fresh clone, not the live source. Roll back the probe.
manage "$old" 1 rollback_late "$late_copy" shell -v0 -c 'from scripts.upgrade_drill_fixture import probe_old_write_on_restored_schema; probe_old_write_on_restored_schema()'
manage "$root" 0 rollback_late "$late_copy" shell -v0 -c "$manifest_code" >"$state/rollback-late"
cmp "$state/late" "$state/rollback-late"
measure_ms 'Late snapshot backup, recovery and verification' "$started"
echo 'PASS: PostgreSQL upgrade, private attachments, pre-write rollback and preservation of late writes'
