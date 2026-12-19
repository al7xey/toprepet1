#!/usr/bin/env bash
# Build the HTTP client, serve only its assets, and leave the API port closed.
set -euo pipefail
cd "$(dirname "$0")/.."
state=$(mktemp -d)
web="http://127.0.0.1:${WEB_PORT:-4430}"
api="http://127.0.0.1:${API_PORT:-49191}"
pid=
cleanup() {
  [[ -z "$pid" ]] || { kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; }
  rm -rf -- "$state"
}
trap cleanup EXIT
node -e 'fetch(process.argv[1], {signal: AbortSignal.timeout(1000)}).then(() => process.exit(1)).catch(e => { if (e.cause?.code !== "ECONNREFUSED") process.exit(1) })' "$api/" ||
  { echo 'Choose an unused local API_PORT before running the offline check.' >&2; exit 1; }
VITE_API_URL="$api" node node_modules/vite/bin/vite.js build --outDir "$state/site" >"$state/build.log" ||
  { cat "$state/build.log"; exit 1; }
node node_modules/vite/bin/vite.js preview --outDir "$state/site" --host 127.0.0.1 --port "${WEB_PORT:-4430}" --strictPort >"$state/web.log" 2>&1 &
pid=$!
for _ in {1..40}; do
  kill -0 "$pid" || { cat "$state/web.log"; exit 1; }
  curl --noproxy '*' -fsS "$web/" >/dev/null 2>&1 && break
  sleep .2
done
curl --noproxy '*' -fsS "$web/" >/dev/null
E2E_BASE_URL="$web" E2E_OFFLINE_API_URL="$api" node node_modules/@playwright/test/cli.js test \
  e2e/study-without-api.spec.ts e2e/study-practice-bank.spec.ts --project=desktop --workers=2 "$@"
