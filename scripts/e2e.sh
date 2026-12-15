#!/usr/bin/env bash
# End-to-end tests: `make e2e` (extra Playwright args: make e2e ARGS="--ui").
# Builds the real app, gives it a brand-new database, and lets Playwright start
# and stop the server, so nothing is left running afterwards.
# Expects the environment from scripts/with-env.sh and the db-test service up.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"

: "${E2E_DATABASE_URL:?E2E_DATABASE_URL is not set; run via make e2e}"
db_name="${E2E_DATABASE_URL##*/}"
db_name="${db_name%%\?*}"

compose=(docker compose)
[[ -f .env ]] && compose+=(--env-file .env)
[[ -f .env.local ]] && compose+=(--env-file .env.local)

echo "==> fresh database: $db_name"
"${compose[@]}" exec -T db-test psql -U charsheet -d charsheet -v ON_ERROR_STOP=1 -q \
	-c "DROP DATABASE IF EXISTS \"$db_name\" WITH (FORCE)" \
	-c "CREATE DATABASE \"$db_name\""

echo "==> building API"
cargo build --locked -p charsheet-server

echo "==> building web app"
pnpm --dir web build

echo "==> running Playwright"
pnpm --dir web exec playwright test "$@"
