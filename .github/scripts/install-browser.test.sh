#!/usr/bin/env bash
# Offline fixture: replace only pnpm and sleep in the child shell.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export calls="$tmp/calls"
pnpm() {
  echo "$*" >>"$calls"
  if [[ $(wc -l <"$calls") == 1 ]]; then
    echo "$diagnostic" >&2
    return "$first"
  fi
  return "$second"
}
sleep() { [[ $1 == 15 ]]; }
export -f pnpm sleep
check() {
  export diagnostic="$1" first="$2" second="$3"
  : >"$calls"
  local result=0
  bash .github/scripts/install-browser.sh "$6" >/dev/null || result=$?
  [[ $result == "$4" && $(wc -l <"$calls") == "$5" ]]
  [[ $(grep -Fxc "exec playwright install --with-deps $6" "$calls") == "$5" ]]
}
feed='E: Failed to fetch https://packages.microsoft.com/ubuntu/24.04/prod/dists/noble/InRelease'
check '' 0 1 0 1 chromium
check "$feed  403  Forbidden [IP: 192.0.2.1 443]" 1 0 0 2 chromium
check "$feed 403 Forbidden" 1 42 42 2 webkit
check "$feed 404 Not Found" 100 0 100 1 chromium
check "$feed Invalid signature" 100 0 100 1 chromium
check "E: Failed to fetch https://example.org 403 Forbidden" 7 0 7 1 webkit
check 'Browser download failed' 23 0 23 1 chromium
