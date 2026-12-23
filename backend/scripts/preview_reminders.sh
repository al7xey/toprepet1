#!/usr/bin/env bash
# Isolated scheduler entry point. Does not call the lesson/payment worker.
set -euo pipefail
umask 077
root=$(cd "$(dirname "$0")/../.." && pwd -P)
python=${LOCAL_JOURNEY_PYTHON:-$root/.venv/bin/python}
if [[ -e "$root/backend/.env" ]]; then
  echo 'Отказ: для изолированного планировщика нужна отдельная копия проекта без backend/.env.' >&2; exit 2
fi
mode=${1:-help}
case "$mode" in
  --init) stage=$(mktemp -d /tmp/toprepet-reminders-XXXXXXXX);;
  --once|--watch)
    stage=${2:-}
    if [[ ! "$stage" =~ ^/tmp/toprepet-reminders-[a-zA-Z0-9]{8}$ || -L "$stage" || ! -d "$stage" || ! -O "$stage" || ! -f "$stage/.synthetic-reminders" || -L "$stage/.synthetic-reminders" || ! -f "$stage/toprepet-local-preview.sqlite3" || -L "$stage/toprepet-local-preview.sqlite3" ]]; then
      echo 'Отказ: укажите собственный каталог, созданный --init.' >&2; exit 2
    fi;;
  *) echo 'preview_reminders.sh --init | --once КАТАЛОГ | --watch КАТАЛОГ' >&2;exit 2;;
esac
cd "$stage"
run=(env -i "PATH=$PATH" "HOME=$stage" DEBUG=1 TOPREPET_LOCAL_AI_PREVIEW=1 DATABASE_URL=sqlite:///toprepet-local-preview.sqlite3 EMAIL_URL= ASSISTANT_DAILY_PROVIDER_CALLS=0 ASSISTANT_PHOTO_PROVIDER=stub "$python" "$root/backend/manage.py")
if [[ "$mode" == --init ]]; then
  "${run[@]}" migrate --noinput >&2
  printf '%s\n' 'Isolated synthetic reminders only.' > .synthetic-reminders
  printf '%s\n' "$stage"
else
  args=(process_preview_reminders)
  [[ "$mode" != --watch ]] || args+=(--watch)
  exec "${run[@]}" "${args[@]}"
fi
