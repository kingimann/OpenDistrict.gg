#!/usr/bin/env bash
# Browser tests in headless Chromium (Playwright). Run tests/api_test.sh first: it leaves the openwar_test database
# loaded with the fixture. This frees the fixture's house (P-2), starts the server and drives the client.
set -eu
bash tools/build_client.sh >/dev/null
cd "$(dirname "$0")/.."
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=openwar_test OPENWAR_PORT=18080 \
       OPENWAR_AUTH_BURST=100 OPENWAR_STATIC=client OPENWAR_MIGRATIONS=server/migrations
OUT=${UI_TEST_OUT:-$(mktemp -d)}
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=${CHECK_PASSWORD:-openwar_dev} psql -qtA -h 127.0.0.1 -U openwar openwar_test -c "$1"; }
./build/openwar-server > "$OUT/server.log" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 50); do curl -s -m1 http://127.0.0.1:18080/healthz >/dev/null && break; sleep 0.1; done
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/ui.js "$OUT"
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/live.js
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/guest.js
node tests/browser/update.js
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/ingame.js
node tests/browser/move.js "$OUT"
echo "screenshots in $OUT"
