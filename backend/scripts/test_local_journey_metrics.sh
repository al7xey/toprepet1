#!/usr/bin/env bash
# Local browser acceptance only: disposable SQLite, synthetic contacts, no external provider or mail.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
stage=$(mktemp -d -t toprepet-private-journeys-XXXXXXXX)
backend_port=${LOCAL_JOURNEY_API_PORT:-8469}
frontend_port=${LOCAL_JOURNEY_WEB_PORT:-4469}
case "$backend_port:$frontend_port" in *[!0-9:]*) exit 2;; esac
api=http://127.0.0.1:$backend_port
web=http://127.0.0.1:$frontend_port
python="${LOCAL_JOURNEY_PYTHON:-$root/.venv/bin/python}"
if [[ -e "$root/backend/.env" ]]; then echo 'Use a clean checkout without backend/.env' >&2; exit 2; fi
cd "$stage"
local_env=(env -i "PATH=$PATH" "HOME=$HOME" DEBUG=1 TOPREPET_LOCAL_AI_PREVIEW=1 DATABASE_URL=sqlite:///toprepet-local-preview.sqlite3 EMAIL_VERIFICATION_REQUIRED=0 ALLOWED_HOSTS=127.0.0.1 "ALLOWED_ORIGINS=$web" "SITE_URL=$web")
if [[ "${1:-}" == guest-message ]]; then local_env+=(EMAIL_VERIFICATION_REQUIRED=1 CONTRACT_TESTS=1); fi
if [[ "${1:-}" == pro-tools || "${1:-}" == requests-flow || "${1:-}" == photo-entitlement || "${1:-}" == request-profile-retry ]]; then local_env+=(ASSISTANT_DAILY_PROVIDER_CALLS=0 ASSISTANT_PHOTO_PROVIDER=stub GIGACHAT_AUTH_KEY=); fi
if [[ "${1:-}" == photo-entitlement ]]; then
  mkdir -m 700 "$stage/media" "$stage/private"
  local_env+=("MEDIA_ROOT=$stage/media" "PRIVATE_MEDIA_ROOT=$stage/private")
fi
if [[ "${1:-}" == requests-flow ]]; then local_env+=(AUTH_THROTTLE=120/min); fi
# Twelve deliberate synthetic submits share the same loopback IP; production throttles stay unchanged.
if [[ "${1:-}" == report-retry ]]; then local_env+=(AUTH_THROTTLE=120/min REPORT_THROTTLE=60/min ASSISTANT_DAILY_PROVIDER_CALLS=0 ASSISTANT_PHOTO_PROVIDER=stub GIGACHAT_AUTH_KEY=); fi
if [[ "${1:-}" == pro-sales-paused ]]; then local_env+=(TOPREPET_PREVIEW_PRO_SALES=0); fi
if [[ "${1:-}" == sales-pause ]]; then local_env+=(TOPREPET_PREVIEW_PLUS_SALES=0); fi
"${local_env[@]}" "$python" "$root/backend/manage.py" migrate --noinput >migrate.log
if [[ "${1:-}" == account-layout || "${1:-}" == requests-flow || "${1:-}" == request-profile-retry || "${1:-}" == report-retry ]]; then
  # Known sample users exist only inside this disposable local database.
  "${local_env[@]}" "$python" "$root/backend/manage.py" seed_demo >/dev/null
  if [[ "${1:-}" == account-layout ]]; then export E2E_LOCAL_ACCOUNT_PREVIEW=1; fi
fi
if [[ "${1:-}" == first-listing || "${1:-}" == requests-flow ]]; then
  E2E_REVIEW_MODERATOR=$("$python" -c 'from secrets import token_urlsafe; print(token_urlsafe(40))')
  export E2E_REVIEW_MODERATOR E2E_CONTACT_TEST_DIR="$stage"
  "${local_env[@]}" E2E_REVIEW_MODERATOR="$E2E_REVIEW_MODERATOR" "$python" "$root/backend/manage.py" shell -c "import os; from accounts.models import User; User.objects.create_user('moderator@example.invalid',password=os.environ['E2E_REVIEW_MODERATOR'],role='admin',email_verified=True)" >moderator.log
fi
if [[ "${1:-}" == photo-entitlement ]]; then
  export E2E_ASSISTANT_IMAGE
  E2E_ASSISTANT_IMAGE=$("${local_env[@]}" "$python" "$root/backend/manage.py" shell -v0 -c 'from assistant.photos import sample_image; import base64; print(base64.b64encode(sample_image().read()).decode())')
fi
pids=()
trap 'if (("${#pids[@]}")); then kill "${pids[@]}" 2>/dev/null || true; wait "${pids[@]}" 2>/dev/null || true; fi' EXIT
"${local_env[@]}" "$python" "$root/backend/manage.py" runserver "127.0.0.1:$backend_port" --noreload >api.log 2>&1 & pids+=("$!")
if [[ "${1:-}" == photo-entitlement ]]; then
  "${local_env[@]}" "$python" "$root/backend/manage.py" process_photos >photo-worker.log 2>&1 & pids+=("$!")
fi
cd "$root"
env -i PATH="$PATH" HOME="$HOME" VITE_LOCAL_JOURNEYS=1 "VITE_API_URL=$api" node node_modules/vite/bin/vite.js --host 127.0.0.1 --port "$frontend_port" --strictPort >"$stage/web.log" 2>&1 & pids+=("$!")
for _ in {1..100}; do
  if curl -fsS "$web/" >/dev/null 2>&1 && curl -fsS "$api/health" >/dev/null 2>&1; then break; fi
  kill -0 "${pids[@]}"
  sleep .3
done
export E2E_JOURNEY_TEST_DIR="$stage" E2E_API_URL="$api" E2E_BASE_URL="$web" E2E_JOURNEY_PYTHON="$python" E2E_JOURNEY_MODE="${1:-outcomes}"
case "${1:-outcomes}" in
  outcomes) specs=(e2e/four-journey-attribution.spec.ts e2e/catalog-observed-outcomes.spec.ts);;
  first-listing) specs=(e2e/first-listing-preview.spec.ts);;
  requests-flow) specs=(e2e/requests.spec.ts);;
  request-profile-retry) specs=(e2e/tutor-request-profile-retry.spec.ts);;
  report-retry) specs=(e2e/report-retry-receipt.spec.ts);;
  long-tutor) specs=(e2e/handoff-long-name.spec.ts);;
  answer-limit) specs=(e2e/assistant-daily-limit-links.spec.ts);;
  photo-entitlement) specs=(e2e/assistant-photo-entitlement.spec.ts);;
  catalog-terms) specs=(e2e/catalog-offered-terms.spec.ts e2e/catalog-strict-duration.spec.ts);;
  legacy-votes) specs=(e2e/review-vote-preview.spec.ts);;
  extra-routes) specs=(e2e/handoff-public-and-editor-links.spec.ts);;
  handoff-routes) specs=(e2e/handoff-direct-routes.spec.ts);;
  home-four) specs=(e2e/home-four-real-entries.spec.ts);;
  booking-prices) specs=(e2e/booking-free-and-paid.spec.ts);;
  guest-message) specs=(e2e/guest-message-verified.spec.ts);;
  quiz-recipient) specs=(e2e/quiz-result-recipient.spec.ts);;
  quiz-claim) specs=(e2e/guest-test-claim.spec.ts);;
  chat-time) specs=(e2e/chat-appointments.spec.ts);;
  personal-goal) specs=(e2e/personal-goal-route.spec.ts e2e/practice-live-recovery.spec.ts e2e/request-choice-workspace.spec.ts e2e/request-choice-focused.spec.ts);;
  operator) specs=(e2e/subscription-support.spec.ts);;
  checkout-routes) specs=(e2e/private-checkout-routes.spec.ts e2e/order-history-return.spec.ts e2e/subscription-cabinet-flow.spec.ts);;
  account-layout) specs=(e2e/handoff04-account-surfaces.spec.ts e2e/quiz-share-search-retry.spec.ts e2e/study-history-timezone.spec.ts e2e/history-lesson-return.spec.ts e2e/problem-delivery-recovery.spec.ts);;
  account-entry) specs=(e2e/catalog-observed-outcomes.spec.ts e2e/plus-entry-paths.spec.ts);;
  pro-eligibility|pro-sales-paused) specs=(e2e/pro-eligibility-and-return.spec.ts);;
  sales-pause) specs=(e2e/sales-pause.spec.ts);;
  subscription-orders) specs=(e2e/subscription-preview-orders.spec.ts);;
  pro-tools) specs=(e2e/pro-catalog-insights.spec.ts e2e/pro-tutor-materials.spec.ts);;
  recommended-test) specs=(e2e/recommended-test.spec.ts);;
  *) echo "Use outcomes, recommended-test, subscription-orders, sales-pause, account-entry, pro-tools or photo-entitlement" >&2; exit 2;;
esac
projects=(--project=desktop --project=phone)
if [[ "${1:-}" == photo-entitlement ]]; then projects=(--config=playwright.student.config.ts); fi
pnpm exec playwright test "${specs[@]}" "${projects[@]}" --workers=1 --retries=0 --output="${LOCAL_JOURNEY_BROWSER_OUTPUT:-$stage/browser}"
