#!/usr/bin/env bash
# Only Ontario is open (095): starting, placing yourself and travelling are refused outside play_areas, with a plain
# message; start_cities lists only cities inside; opening another area is a row.
#
# Usage: DB=openwar_test_d PORT=18097 tests/play_area_test.sh
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_d}
PORT=${PORT:-18097}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg pauser1); A="Authorization: Bearer $TOK"
code() { curl -s -o /tmp/pa_body.$$ -w "%{http_code}" -XPOST $B$1 -H "$J" -H "$A" -d "$2"; }

ok "$(PSQL "SELECT play_open(-79.38, 43.65), play_open(-75.69, 45.42), play_open(-73.57, 45.5), play_open(-83.05, 42.35), play_open(2.35, 48.85)")" "t|t|f|f|f" "Toronto and Ottawa are open; Montreal, Detroit and Paris are locked"
ok "$(code /api/travel/place '{"lon":-73.57,"lat":45.5}')|$(jq -r .error /tmp/pa_body.$$)" "403|Only Ontario is open for now. The rest of the world is coming soon." "placing yourself in Montreal: refused, with the reason"
ok "$(code /api/travel/place '{"lon":-79.3852,"lat":43.6498}')" "200" "placing yourself in Toronto: fine"
ok "$(code /api/travel '{"mode":"walk","points":[[-79.3852,43.6498],[-73.57,45.5]],"to":{"lon":-73.57,"lat":45.5},"key":"k1"}')" "403" "a journey that ends outside Ontario: refused"
ok "$(PSQL "SELECT count(*) FROM jsonb_array_elements(start_cities()) e WHERE NOT play_open((e->>'lon')::float8, (e->>'lat')::float8)")" "0" "the start list has only cities inside"
PSQL "UPDATE play_areas SET open = false" >/dev/null
ok "$(PSQL "SELECT play_open(2.35, 48.85)")" "t" "with no open area at all, everywhere is open (a row decides)"
PSQL "UPDATE play_areas SET open = true" >/dev/null
rm -f /tmp/pa_body.$$

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
