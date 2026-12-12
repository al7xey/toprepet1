#!/usr/bin/env bash
# Only synthetic data in two fresh, loopback-only PostgreSQL clusters.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."

if (( $# != 0 )); then
  echo "Usage: bash backend/scripts/restore-drill.sh (no database or path arguments)" >&2
  exit 2
fi
if [[ -e backend/.env || -L backend/.env ]]; then
  echo "Use a clean checkout without backend/.env; Django reads that file." >&2
  exit 1
fi

py=python3
[[ ! -x backend/.venv/bin/python ]] || py=backend/.venv/bin/python
for tool in "$py" initdb pg_ctl pg_dump pg_restore tar sha256sum; do command -v "$tool" >/dev/null; done

# Do not use TMPDIR or an existing media directory.
state=$(mktemp -d /tmp/toprepet-restore.XXXXXXXX)
trap 'exit 130' INT
trap 'exit 143' TERM
# No inherited DATABASE_URL, PG*, provider credentials, media roots, or user config.
clean=(env -i "PATH=$PATH" "HOME=$state" LANG=C.UTF-8)
active_pg=
cleanup() {
  local status=$?
  if [[ -n "$active_pg" && -f "$active_pg/postmaster.pid" ]]; then
    "${clean[@]}" pg_ctl -D "$active_pg" -w -m fast stop >/dev/null || {
      echo "Could not stop the disposable cluster: $active_pg (work directory retained)" >&2
      return 1
    }
  fi
  rm -rf -- "$state"
  return "$status"
}
trap cleanup EXIT
mkdir "$state/backup"
password=$("${clean[@]}" "$py" -c 'from secrets import token_hex; print(token_hex(32))')
printf '%s\n' "$password" >"$state/password"

start_cluster() {
  local root=$1
  mkdir -p "$root"/{public,private}
  port=$("${clean[@]}" "$py" -c 'import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])')
  "${clean[@]}" initdb -D "$root/pg" -U drill --encoding=UTF8 --locale=C.UTF-8 \
    --auth-host=scram-sha-256 --auth-local=reject --pwfile="$state/password" >"$root/initdb.log" || { cat "$root/initdb.log" >&2; return 1; }
  active_pg="$root/pg"
  # If another process claims the port before start, pg_ctl fails and the drill aborts.
  "${clean[@]}" pg_ctl -D "$active_pg" -l "$root/postgres.log" -w \
    -o "-h 127.0.0.1 -k '' -p $port" start >/dev/null || { cat "$root/postgres.log" >&2; return 1; }
}
django() {
  local root=$1
  shift
  "${clean[@]}" "DATABASE_URL=postgresql://drill:$password@127.0.0.1:$port/postgres" \
    DEBUG=1 "MEDIA_ROOT=$root/public" "PRIVATE_MEDIA_ROOT=$root/private" \
    "$py" backend/manage.py "$@"
}
backup="$state/backup"
src="$state/src"
dst="$state/dst"

echo '[1/3] Migrating and writing synthetic accounts, chat, media, and direct booking'
start_cluster "$src"
django "$src" migrate --noinput -v0
django "$src" shell -v0 -c 'import json; from scripts.restore_drill_fixture import seed_pair; print(json.dumps(seed_pair()))' >"$state/receipt.json"

echo '[2/3] Backing up PostgreSQL and both media directories'
snapshot_start=$SECONDS
# There are no writers after seed exits. DB snapshot and media archives match.
"${clean[@]}" "PGPASSWORD=$password" pg_dump -h 127.0.0.1 -p "$port" -U drill -Fc -f "$backup/database.dump" postgres
"${clean[@]}" tar -C "$src/public" -cf "$backup/public.tar" .
"${clean[@]}" tar -C "$src/private" -cf "$backup/private.tar" .
(cd "$backup" && sha256sum database.dump public.tar private.tar > SHA256SUMS)
echo "Backup: $((SECONDS-snapshot_start)) s"
"${clean[@]}" pg_ctl -D "$src/pg" -w -m fast stop >/dev/null
active_pg=
rm -rf -- "$src"

echo '[3/3] Restoring into an empty cluster and verifying through Django'
restore_start=$SECONDS
(cd "$backup" && sha256sum -c SHA256SUMS)
start_cluster "$dst"
"${clean[@]}" "PGPASSWORD=$password" pg_restore -h 127.0.0.1 -p "$port" -U drill --dbname=postgres \
  --single-transaction --exit-on-error --no-owner --no-acl "$backup/database.dump"
"${clean[@]}" tar -C "$dst/public" -xpf "$backup/public.tar"
"${clean[@]}" tar -C "$dst/private" -xpf "$backup/private.tar"
django "$dst" migrate --check -v0
django "$dst" shell -v0 -c 'import json, sys; from scripts.restore_drill_fixture import verify_pair; verify_pair(json.load(sys.stdin))' <"$state/receipt.json"
echo "Recovery: $((SECONDS-restore_start)) s; 2 logins, 1 published tutor, 2 messages, 1 confirmed booking and 1 chat event"
echo 'PASS: PostgreSQL migrations, account/chat, public and private media, direct booking and harmless retry'
