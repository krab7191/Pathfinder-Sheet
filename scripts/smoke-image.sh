#!/usr/bin/env bash
# Run the production image against the test database and smoke-test it, then
# remove the container whatever happens. Used by `make image-smoke` and CI.
#
#   scripts/smoke-image.sh <image> <release>
set -euo pipefail

image=${1:?usage: smoke-image.sh <image> <release>}
release=${2:?usage: smoke-image.sh <image> <release>}
port=${SMOKE_PORT:-8020}
name="charsheet-smoke-$$"

docker compose exec -T db-test psql -q -U charsheet -d charsheet \
  -c 'DROP DATABASE IF EXISTS charsheet_smoke WITH (FORCE)' -c 'CREATE DATABASE charsheet_smoke' >/dev/null

trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT
# Join the compose project's network and reach the test DB by service name.
# (Host networking isn't the real host on Docker Desktop, so it isn't portable.)
network=$(docker inspect --format '{{range $k, $_ := .NetworkSettings.Networks}}{{$k}}{{end}}' \
  "$(docker compose ps -q db-test)")
docker run -d --name "$name" --network "$network" -p "127.0.0.1:$port:$port" \
  -e DATABASE_URL="postgres://charsheet:charsheet@db-test:5432/charsheet_smoke" \
  -e PORT="$port" -e COOKIE_SECURE=false \
  "$image" >/dev/null

for _ in $(seq 1 30); do
  curl -fsS --max-time 2 "http://127.0.0.1:$port/healthz" >/dev/null 2>&1 && break
  sleep 1
done
if ! scripts/smoke.sh "http://127.0.0.1:$port" "$release"; then
  echo "--- container logs ---" >&2
  docker logs "$name" >&2 || true
  exit 1
fi
