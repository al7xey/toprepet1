#!/usr/bin/env bash
# Backward-compatible entry point; pnpm build runs the same policy.
set -euo pipefail
exec node "$(dirname "$0")/release-build.mjs" "$@"
