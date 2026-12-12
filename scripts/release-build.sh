#!/usr/bin/env bash
# Reproducible, offline content step. Sync is separate: pnpm sync:blog → review → commit.
set -euo pipefail
cd "$(dirname "$0")/.."
node scripts/verify-release-bundle.mjs --input
node node_modules/vite/bin/vite.js build
node node_modules/vite/bin/vite.js build --ssr src/app/entry-server.tsx --outDir dist-server
node scripts/prerender.mjs
node scripts/verify-seo.mjs
node scripts/verify-release-bundle.mjs
