#!/usr/bin/env bash
# Apply current migrations to the pinned pre-release schema, with synthetic records only.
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
for tool in "$py" git initdb pg_ctl; do command -v "$tool" >/dev/null; done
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
mkdir "$state"/{old,public,private}
git archive "$baseline" backend | tar -xf - -C "$state/old"
cp backend/scripts/restore_drill_fixture.py "$state/old/backend/scripts/"
password=$("${clean[@]}" "$py" -c 'from secrets import token_hex; print(token_hex(32))')
printf '%s\n' "$password" >"$state/password"
port=$("${clean[@]}" "$py" -c 'import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])')
"${clean[@]}" initdb -D "$state/pg" -U drill --encoding=UTF8 --locale=C.UTF-8 \
  --auth-host=scram-sha-256 --auth-local=reject --pwfile="$state/password" >/dev/null
"${clean[@]}" pg_ctl -D "$state/pg" -l "$state/postgres.log" -w \
  -o "-h 127.0.0.1 -k '' -p $port" start >/dev/null || { cat "$state/postgres.log" >&2; exit 1; }
manage() {
  local checkout=$1 debug=$2
  shift 2
  (
    cd "$checkout/backend"
    "${clean[@]}" "DATABASE_URL=postgresql://drill:$password@127.0.0.1:$port/postgres" \
      "DEBUG=$debug" SECRET_KEY=synthetic-local-upgrade-key ALLOWED_HOSTS=testserver \
      SECURE_SSL_REDIRECT=0 "MEDIA_ROOT=$state/public" "PRIVATE_MEDIA_ROOT=$state/private" \
      "$py" manage.py "$@"
  )
}
manage "$state/old" 1 migrate --noinput -v0
manage "$state/old" 1 shell -v0 -c '
from accounts.models import User
from scripts.restore_drill_fixture import seed
from tutors.models import Tutor

seed()
owner = User.objects.create_user("upgrade-tutor@example.invalid", name="Synthetic Tutor", role="tutor")
Tutor.objects.update(user=owner, price=900)
'
manage "$root" 0 migrate --noinput
manage "$root" 0 migrate --check -v0
manage "$root" 0 makemigrations --check --dry-run -v0
manage "$root" 0 shell -v0 -c 'from scripts.upgrade_drill_fixture import verify_upgrade; verify_upgrade()'
echo 'PASS: pre-release PostgreSQL upgraded; legacy chat, media, free catalog and contact attribution verified'
