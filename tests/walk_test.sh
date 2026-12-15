#!/usr/bin/env bash
# The walk as a mini-game (075): a walk's events come from the trip (the same each time, different each trip);
# a find is paid only on foot, under way, when the player has reached it, once; obstacles pay nothing.
#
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
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg thirsty); SA="Authorization: Bearer $TOK"

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg rambler); SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'rambler'")
PSQL "UPDATE players SET cash = 100, loc = ST_SetSRID(ST_MakePoint(-79.3870, 43.6498), 4326) WHERE id = $P" >/dev/null
trip() {   # a walk of $1 metres, $2 seconds long, started $3 seconds ago; mode $4
  PSQL "UPDATE trips SET status = 'cancelled' WHERE player_id = $P AND status = 'moving';
        INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, idem_key)
        SELECT $P, '${4:-walk}', ST_SetSRID(ST_MakeLine(ST_MakePoint(-79.3870, 43.6498), ST_MakePoint(-79.3800, 43.6498)), 4326), $1,
          ST_SetSRID(ST_MakePoint(-79.3870, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3800, 43.6498), 4326), 'There',
          now() - make_interval(secs => $3), now() - make_interval(secs => $3) + make_interval(secs => $2), 'w' || floor(random() * 1e9)
        RETURNING id"; }
claim() { curl -sS -XPOST $B/api/travel/claim -H "$J" -H "$SA" -d "{\"trip\":$1,\"i\":$2}"; }

echo "the events"
ok "$(curl -sS $B/api/travel/walk -H "$SA" | jq -c .trip)" "null" "nothing when not walking"
T=$(trip 600 600 0)
W=$(curl -sS $B/api/travel/walk -H "$SA")
ok "$(echo "$W" | jq -c "[.trip == $T, (.events | length) >= 3, (.events | all(.at > 0.05 and .at < 0.95)), (.streets | index(\"Test Street\") != null)]")" "[true,true,true,true]" "a walk's events, spread along the way, and its streets"
ok "$(curl -sS $B/api/travel/walk -H "$SA" | jq -c .events)" "$(echo "$W" | jq -c .events)" "the same each time it is asked"
DIFF=0; for k in 1 2 3 4 5; do T2=$(trip 600 600 0); [ "$(curl -sS $B/api/travel/walk -H "$SA" | jq -c '[.events, .style, .weather]')" != "$(echo "$W" | jq -c '[.events, .style, .weather]')" ] && DIFF=$((DIFF+1)); done
ok "$DIFF" "5" "different on every trip"

echo "claiming"
# a trip with a paying event; put the player at it
for k in $(seq 30); do
  T=$(trip 600 600 0); E=$(PSQL "SELECT x FROM trips t, jsonb_array_elements(walk_events(t)) x WHERE t.id = $T AND x->>'kind' IN ('coin', 'cash', 'wallet', 'tourist') LIMIT 1")
  [ -n "$E" ] && break
done
I=$(echo "$E" | jq .i); AT=$(echo "$E" | jq .at); AMT=$(echo "$E" | jq .amount)
ok "$(claim $T $I | jq -r .error)" "you are not there yet" "not before one could have walked there"
PSQL "UPDATE trips SET depart_at = now() - make_interval(secs => 600 * $AT), arrive_at = now() - make_interval(secs => 600 * $AT) + interval '600 seconds' WHERE id = $T" >/dev/null
R=$(claim $T $I)
ok "$(echo "$R" | jq -c "[.cash == 100 + $AMT, (.line | length > 0)]")" "[true,true]" "reached: paid ($(echo "$R" | jq -r '.line // .error'))"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $P AND kind LIKE 'walk_%'")" "1" "on the ledger"
ok "$(claim $T $I | jq -r .error)" "already done" "once"
ok "$(claim $T 99 | jq -r .error)" "nothing there" "no such event"
O=$(PSQL "SELECT x->>'i' FROM trips t, jsonb_array_elements(walk_events(t)) x WHERE t.id = $T AND x->>'kind' IN ('puddle', 'works', 'busker', 'pigeons') LIMIT 1")
[ -n "$O" ] && ok "$(claim $T $O | jq -r .error)" "nothing there" "an obstacle pays nothing"
PSQL "UPDATE trips SET depart_at = now() - interval '590 seconds', arrive_at = now() + interval '10 seconds' WHERE id = $T" >/dev/null
J2=$(PSQL "SELECT x->>'i' FROM trips t, jsonb_array_elements(walk_events(t)) x WHERE t.id = $T AND x->>'kind' IN ('coin', 'cash', 'wallet', 'tourist', 'dog') AND (x->>'at')::float < 0.8 AND (x->>'i')::int <> $I LIMIT 1")
# (076: walked freely) one passed earlier can be walked back to and taken, while the trip is under way
[ -n "$J2" ] && ok "$(claim $T $J2 | jq -c '[.error, (.line | length > 0)]')" '[null,true]' "walked back for one passed earlier"
ok "$(claim 999999 0 | jq -r .error)" "you are not on that walk any more" "not someone else's trip, nor an old one"
T=$(trip 600 600 300 bus 2>/dev/null)
[ -n "$T" ] && ok "$(claim $T 0 | jq -r .error)" "only on foot" "not on a bus"

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
