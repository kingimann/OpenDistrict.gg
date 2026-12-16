#!/usr/bin/env bash
# Two in the hands (089): slot -6 is the primary, -7 the secondary (anything held in the hands). "Wear" fills the
# secondary when the primary is taken; taking off either finds a place its size fits; things that are not worn at all
# go in no worn place.
#
# Usage: DB=openwar_test_d PORT=18097 tests/hands_test.sh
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
TOK=$(reg hand1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'hand1'")
PSQL "UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
worn() { PSQL "SELECT coalesce(string_agg(i.slot || ':' || i.kind, ',' ORDER BY i.slot), '') FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.slot IN (-7, -6)"; }
slot_of() { PSQL "SELECT min(i.slot) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = '$1' AND i.slot >= 0"; }

# two weapons from the supply truck (a zombie run), into the pockets
RID=$(raid '{"action":"start","mode":"waves"}' | jq .raid)
raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"pistol\"}" >/dev/null
raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"brass_knuckles\"}" >/dev/null
raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"bandage\"}" >/dev/null
inv use "{\"slot\":$(slot_of pistol)}" >/dev/null
ok "$(worn)" "-6:pistol" "the first weapon worn goes in the primary"
inv use "{\"slot\":$(slot_of brass_knuckles)}" >/dev/null
ok "$(worn)" "-7:brass_knuckles,-6:pistol" "the second goes in the secondary"
ok "$(inv move "{\"from\":{\"inv\":\"me\",\"slot\":$(slot_of bandage)},\"to\":{\"inv\":\"me\",\"slot\":-7}}" | jq -r .error)" "that is not worn there" "a bandage is not held in the secondary"
ok "$(inv move "{\"from\":{\"inv\":\"me\",\"slot\":$(slot_of bandage)},\"to\":{\"inv\":\"me\",\"slot\":-1}}" | jq -r .error)" "that is not worn there" "nor worn on the head (it used to slip through)"
inv move '{"from":{"inv":"me","slot":-7},"to":{"inv":"me","slot":-6}}' >/dev/null
ok "$(worn)" "-7:pistol,-6:brass_knuckles" "dragging one hand onto the other swaps them"
inv use '{"slot":-6}' >/dev/null
ok "$(worn)" "-7:pistol" "taking off the primary"
inv use '{"slot":-7}' >/dev/null
ok "$(worn)|$(slot_of pistol)" "|$(slot_of pistol)" "taking off the 2-wide pistol finds room for it"
ok "$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = 'pistol'")" "1" "and keeps it"

echo "hands: $pass passed, $fail failed"
[ "$fail" = 0 ]
