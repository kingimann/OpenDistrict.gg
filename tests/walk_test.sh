#!/usr/bin/env bash
# Walking into places (068): a route may end with a short leg from the street into a building and begin with one out of
# a building to the street; any other point off the streets is refused, and so is a leg that is too long
# (travel.door_m) or ends away from a building (travel.door_near_m). A walk to a place ends inside it, near enough to
# use it (places.reach_m) and to be "there" for the building (presence.metres).
# Usage: DB=openwar_test_d PORT=18097 tests/walk_test.sh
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
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

TOK=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"walker","password":"walker-password-1"}' | jq -r .token)
SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'walker'")
# Test Street runs along 43.6498; P-2 (a house) is set back 28 m north of it at -79.38395, P-3 (a warehouse) 67 m at -79.3826
stand() { PSQL "UPDATE trips SET status = 'arrived' WHERE player_id = $P AND status = 'moving'; UPDATE players SET loc = ST_SetSRID(ST_MakePoint($1, $2), 4326) WHERE id = $P" >/dev/null; }
walk() { curl -sS -XPOST $B/api/travel -H "$J" -H "$SA" -d "{\"mode\":\"walk\",\"points\":$1,\"to\":$2,\"key\":\"walk-test-$RANDOM$RANDOM\"}"; }
arrive() { PSQL "UPDATE trips SET depart_at = now() - interval '1 hour', arrive_at = now() - interval '1 second' WHERE player_id = $P AND status = 'moving'" >/dev/null; curl -sS $B/api/travel -H "$SA" >/dev/null; }
here() { PSQL "SELECT round(ST_X(loc)::numeric, 5) || ',' || round(ST_Y(loc)::numeric, 5) FROM players WHERE id = $P"; }

echo "into a building"
stand -79.3852 43.6498
R=$(walk '[[-79.3852,43.6498],[-79.38395,43.6498],[-79.38395,43.65005]]' '{"property":2}')
ok "$(echo "$R" | jq -c '[(.trip.route | length), (.trip.lengthM | floor)]')" "[6,128]" "the street, then 28 m up to the house: three points, 128 m"
ok "$(echo "$R" | jq -r '.trip.toLabel')" "$(PSQL "SELECT travel_label(centroid, 2) FROM properties WHERE id = 2")" "named for the house"
arrive
ok "$(here)" "-79.38395,43.65005" "arrived: inside the house, not on the street outside"
ok "$(PSQL "SELECT travel_near($P, 2, setting_num('presence.metres', 60))")" "t" "there, for the house"
ok "$(PSQL "SELECT ST_DWithin(loc::geography, ST_SetSRID(ST_MakePoint(-79.38395, 43.65005), 4326)::geography, setting_num('places.reach_m', 40)) FROM players WHERE id = $P")" "t" "near enough to use a place in it"

echo "out of one building and into another"
R=$(walk '[[-79.38395,43.65005],[-79.38395,43.6498],[-79.3826,43.6498],[-79.3826,43.6504]]' '{"property":3}')
ok "$(echo "$R" | jq -c '[(.trip.route | length), (.trip.lengthM | floor)]')" "[8,203]" "out to the street, along it, in to the warehouse"
arrive
ok "$(here)" "-79.38260,43.65040" "in the warehouse"
echo "  a street to a street, as before"
stand -79.3852 43.6498
R=$(walk '[[-79.3852,43.6498],[-79.3826,43.6498]]' '{"lon":-79.3826,"lat":43.6498}')
ok "$(echo "$R" | jq -c '.trip.route | length')" "4" "a route on the street"

echo "refused"
stand -79.3852 43.6498
ok "$(walk '[[-79.3852,43.6498],[-79.3826,43.6498],[-79.3826,43.6495]]' '{"lon":-79.3826,"lat":43.6495}' | jq -r .error)" "the route leaves the streets" "an end off the streets that is not at a building"
ok "$(walk '[[-79.3852,43.6498],[-79.38395,43.65005],[-79.3826,43.6498]]' '{"lon":-79.3826,"lat":43.6498}' | jq -r .error)" "the route leaves the streets" "a short cut through a building in the middle"
ok "$(walk '[[-79.3852,43.6498],[-79.38395,43.6498],[-79.38395,43.65005],[-79.3826,43.6504]]' '{"property":3}' | jq -r .error)" "the route leaves the streets" "only one leg at each end: not building to building"
PSQL "UPDATE settings SET value = '30' WHERE key = 'travel.door_m'" >/dev/null
ok "$(walk '[[-79.3852,43.6498],[-79.3826,43.6498],[-79.3826,43.6504]]' '{"property":3}' | jq -r .error)" "the route leaves the streets" "a leg longer than travel.door_m (set to 30 m: the warehouse is 67 m back)"
ok "$(walk '[[-79.3852,43.6498],[-79.38395,43.6498],[-79.38395,43.65005]]' '{"property":2}' | jq -c '.trip.lengthM | floor')" "128" "the house, 28 m back, still in reach"
PSQL "UPDATE settings SET value = '150' WHERE key = 'travel.door_m'" >/dev/null
stand -79.3826 43.6504
ok "$(walk '[[-79.3826,43.6504],[-79.38395,43.65005],[-79.38395,43.6498]]' '{"lon":-79.38395,"lat":43.6498}' | jq -r .error)" "the route leaves the streets" "out of a building: to the street, not through the next one"

echo
echo "walk: $pass passed, $fail failed"
[ "$fail" = 0 ]
