#!/usr/bin/env bash
# Smoke-test a running server over HTTP: the same checks for the container in CI
# and for the live site after a deploy (docs/RTM.md OPS-3).
#
#   scripts/smoke.sh <base-url> [expected-release]
#
# With an expected release it first waits (up to SMOKE_WAIT seconds, default
# 600) until /version reports it, which covers Render's deploy and cold start.
set -euo pipefail

base=${1:?usage: smoke.sh <base-url> [expected-release]}
expected=${2:-}
wait_secs=${SMOKE_WAIT:-600}
fail() { echo "✖ $*" >&2; exit 1; }
ok() { echo "✔ $*"; }

if [[ -n "$expected" ]]; then
  deadline=$((SECONDS + wait_secs))
  until [[ "$(curl -fsS --max-time 30 "$base/version" 2>/dev/null || true)" == "$expected" ]]; do
    (( SECONDS < deadline )) || fail "release $expected not live at $base after ${wait_secs}s (now: $(curl -fsS --max-time 30 "$base/version" 2>/dev/null || echo unreachable))"
    sleep 10
  done
  ok "release $expected is live"
fi

[[ "$(curl -fsS --max-time 30 "$base/healthz")" == ok ]] || fail "/healthz is not ok (database?)"
ok "/healthz: server and database up"

headers=$(curl -sS --max-time 30 -o /dev/null -D - "$base/")
grep -qiE '^HTTP/[0-9.]+ 303' <<<"$headers" || fail "/ should redirect signed-out visitors"
grep -qiE '^location: /login\?next=' <<<"$headers" || fail "/ should redirect to the login page"
ok "/ redirects signed-out visitors to /login"

login_headers=$(curl -sS --max-time 30 -o /tmp/smoke-login.$$ -D - "$base/login")
trap 'rm -f /tmp/smoke-login.$$' EXIT
grep -qiE '^HTTP/[0-9.]+ 200' <<<"$login_headers" || fail "/login did not load"
grep -q 'autocomplete="current-password"' /tmp/smoke-login.$$ || fail "/login is not the password-manager-friendly form"
for h in "content-security-policy: default-src 'self'" "x-content-type-options: nosniff" "x-frame-options: DENY" "cache-control: no-store"; do
  grep -qiF "$h" <<<"$login_headers" || fail "missing header: $h"
done
if [[ "$base" == https://* ]]; then
  grep -qi '^strict-transport-security:' <<<"$login_headers" || fail "missing HSTS on https"
fi
ok "/login loads with the security headers"

api=$(curl -sS --max-time 30 -o /dev/null -w '%{http_code}' "$base/api/v1/me")
[[ "$api" == 401 ]] || fail "/api/v1/me should be 401 when signed out (got $api)"
ok "API refuses signed-out requests"

echo "Smoke test passed: $base"
