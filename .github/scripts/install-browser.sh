#!/usr/bin/env bash
# Hosted Ubuntu runners sometimes get a transient 403 on this preinstalled
# feed. Retry the full install once; never bypass apt or its signature checks.
set -euo pipefail
log=$(mktemp)
trap 'rm -f "$log"' EXIT
if pnpm exec playwright install --with-deps "$1" 2>&1 | tee "$log"; then
  exit 0
else
  status=$?
fi
if ! grep -Eq '^E: Failed to fetch https://packages\.microsoft\.com/ubuntu/24\.04/prod/dists/noble/InRelease[[:space:]]+403[[:space:]]+Forbidden' "$log"; then
  exit "$status"
fi
echo 'Microsoft Ubuntu feed returned 403. Retrying browser installation once in 15 seconds.'
sleep 15
pnpm exec playwright install --with-deps "$1"
