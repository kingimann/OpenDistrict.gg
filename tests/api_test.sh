#!/usr/bin/env bash
# API integration test: starts openwar-server on the openwar_test database, loads the small fixture, and checks
# accounts, map data, search, buying, upgrading, selling, passive income, a concurrent purchase race, and that data
# survives a server restart. Needs: build/openwar-server, build/openwar-import, PostgreSQL with the openwar role.
set -u
cd "$(dirname "$0")/.."
# The server's own database settings may point elsewhere (for example at openwar-pgbridge); the checks below always
# read the test database directly as the openwar role.
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=openwar_test OPENWAR_PORT=18080 \
       OPENWAR_WORKERS=32 OPENWAR_DB_CONNECTIONS=8 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:18080
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar openwar_test -c "$1"; }
pass=0; fail=0
CT=$(mktemp -d)   # server answers saved for the contract check: $CT/<Type>/<n>.json
keep() { mkdir -p "$CT/$1"; cat > "$CT/$1/$(ls "$CT/$1" | wc -l).json"; }
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }
field() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval('d'+sys.argv[1]))" "$1"; }

# OpenWar lives in its own schema (the Supabase project is shared with OkayEngine, which owns `public`).
PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
[ -x build/openwar-mapper ] || { echo "build build/openwar-mapper first"; exit 1; }
PUBLIC_BEFORE=$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'")
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
# The older economy checks below were written for the first economy ($250,000 to start, buying from level 1). Migration
# 018 (the start: $5,000, renting first, buying unlocks later) is checked in its own section, which puts its values back.
OLD_LEVELS="UPDATE categories SET min_level = CASE code WHEN 'house' THEN 1 WHEN 'retail' THEN 1 WHEN 'vacant' THEN 1 WHEN 'apartment' THEN 2 WHEN 'restaurant' THEN 2 WHEN 'office' THEN 3 WHEN 'warehouse' THEN 3 WHEN 'factory' THEN 4 WHEN 'hotel' THEN 5 WHEN 'nightclub' THEN 6 WHEN 'complex' THEN 7 WHEN 'casino' THEN 8 END"
PSQL "UPDATE settings SET value = '250000' WHERE key = 'economy.starting_cash'; $OLD_LEVELS" >/dev/null
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import load test-city tests/fixtures/overpass_small.json >/dev/null
PSQL "UPDATE settings SET value = '5' WHERE key = 'economy.tick_seconds'"

start() { ./build/openwar-server > /tmp/openwar_api_test.log 2>&1 & SERVER=$!; for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && return; sleep 0.1; done; echo "server did not start"; exit 1; }
start
trap 'kill $SERVER 2>/dev/null' EXIT

echo "accounts"
ok "$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"x","password":"short"}' | field '["error"]')" "usernames are 3 to 20 letters, digits, _ or -" "bad username refused"
R=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"alice","password":"alice-password"}')
echo "$R" | keep TokenReply
TA=$(echo "$R" | field '["token"]')
ok "$(echo "$R" | field '["player"]["cash"]+d["player"]["bank"]')" "250000" "starting cash (in the pockets, what does not fit in the bank: 040)"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/register -H "$J" -d '{"username":"ALICE","password":"alice-password"}')" "409" "duplicate name (any case) refused"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"alice","password":"nope-nope"}')" "401" "wrong password refused"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/register -H "$J" -d 'not json')" "400" "bad body refused"
ok "$(curl -s -o /dev/null -w '%{http_code}' $B/api/me -H "Authorization: Bearer 0000")" "401" "bad token refused"
ok "$(PSQL "SELECT split_part(password_hash, '$', 2) || '/' || split_part(password_hash, '$', 3) FROM players WHERE username = 'alice'")" "pbkdf2-sha256/600000" "new passwords hashed with PBKDF2-SHA256, 600,000 rounds (okay.crypto)"
ok "$(PSQL "SELECT count(*) FROM sessions WHERE length(token_hash) = 32")" "1" "only the SHA-256 of the token is stored"
PSQL "INSERT INTO players (username, password_hash) VALUES ('oldtimer', crypt('old-password', gen_salt('bf', 10)))"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"oldtimer","password":"old-password"}')" "200" "an account with a bcrypt hash still signs in"
ok "$(PSQL "SELECT split_part(password_hash, '$', 2) FROM players WHERE username = 'oldtimer'")" "pbkdf2-sha256" "and its hash is replaced by PBKDF2"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"oldtimer","password":"old-password"}')" "200" "and signs in again with the new hash"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"nobody-here","password":"whatever-pw"}')" "401" "unknown user refused"

ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relkind = 'r' AND NOT c.relrowsecurity")" "0" "row level security on every game table"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname = 'properties'")" "1" "game tables are in the openwar schema"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'")" "$PUBLIC_BEFORE" "nothing created in public (OkayEngine's schema)"

echo "map and search"
M=$(curl -s "$B/api/map/buildings?bbox=-79.39,43.645,-79.375,43.655&z=17")
ok "$(echo "$M" | field '["buildings"].__len__()')" "3" "three buildings in the box"
ok "$(echo "$M" | field '["buildings"][0]["rings"][0].__len__()')" "10" "footprint ring as flat lon,lat pairs"
ok "$(curl -s "$B/api/map/roads?bbox=-79.39,43.645,-79.375,43.655&z=17" | field '["roads"][0]["n"]')" "Test Street" "road with its name"
ok "$(curl -s "$B/api/map/buildings?bbox=-79.39,43.645,-79.375,43.655&z=17&enc=q" | python3 -c "
import sys,json
d=json.load(sys.stdin); w,s,e,n=-79.39,43.645,-79.375,43.655; ext=d['extent']
b=[x for x in d['buildings'] if x['id']==1][0]; r=b['rings'][0]; pts=[]
for i in range(0,len(r),2): pts.append((w+r[i]*(e-w)/ext, n-r[i+1]*(n-s)/ext))
print(ext, abs(pts[0][0]+79.385)<0.00001 and abs(pts[0][1]-43.65)<0.00001)")" "4096 True" "enc=q: grid positions decode to the footprint"
A=$(curl -s "$B/api/map/areas?bbox=-79.40,43.64,-79.38,43.65&z=16")
ok "$(echo "$A" | field '["areas"]' | python3 -c 'import sys,ast; print([a["k"] for a in ast.literal_eval(sys.stdin.read())])')" "['water', 'park']" "lake (relation) and park (way), largest first"
ok "$(echo "$A" | field '["areas"][0]["rings"].__len__()')" "2" "lake built from two outer ways, with the island as a hole"
ok "$(curl -s "$B/api/map/areas?bbox=-79.40,43.64,-79.392,43.6425&z=17" | python3 -c "import sys,json; r=json.load(sys.stdin)['areas'][0]['rings'][0]; print(max(r[0::2]) <= -79.392 + 0.001)")" "True" "large areas clipped to the box"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/map/buildings?bbox=-80,43,-79,44")" "400" "too large a box refused"
ok "$(curl -s "$B/api/map/roads?bbox=-79.40,43.64,-79.37,43.66&z=17" | jq -c '[.roads[] | select(.n == "Test Street") | .o] | unique')" "[1]" "a one-way road says which way it goes (024, oneway=yes)"
ok "$(PSQL "SELECT count(*) FROM roads WHERE oneway <> 0 AND name IS DISTINCT FROM 'Test Street'")" "0" "two-way roads stay two-way"
ok "$(curl -s "$B/api/search?q=silver%20l" | field '[0]["label"]')" "Silver Ladle Diner" "search by a business's made-up name (023)"
ok "$(curl -s "$B/api/search?q=test%20d" | field '.__len__()')" "0" "OpenStreetMap's real name is not kept or found"
ok "$(curl -s "$B/api/search?q=10%20Test%20Street" | field '[0]["id"]')" "1" "search by address"
ok "$(curl -s "$B/api/search?q=P-3" | field '[0]["id"]')" "3" "search by property code"
ok "$(curl -s "$B/api/search?q=Testv" | field '[0]["kind"]')" "place" "search by place"
ok "$(curl -s "$B/api/search?q=barc" | python3 -c "import sys,json; c=[h for h in json.load(sys.stdin) if h['kind']=='city']; print(c[0]['label'])")" "Barcelona, Cataluña, Spain" "any city in the world, most populous first"
ok "$(curl -s "$B/api/search?q=sao%20pa" | python3 -c "import sys,json; print([h['label'].split(',')[0] for h in json.load(sys.stdin) if h['kind']=='city'][0])")" "São Paulo" "found without accents"

echo "buying, upgrading, selling"
P2=$(curl -s $B/api/properties/2)
V2=$(echo "$P2" | field '["value"]')
R=$(curl -s -XPOST $B/api/properties/2/buy -H "Authorization: Bearer $TA")
echo "$R" | keep ActionReply
curl -s "$B/api/properties/2" -H "Authorization: Bearer $TA" | keep Property
curl -s "$B/api/my/properties" -H "Authorization: Bearer $TA" | keep "List<OwnedProperty>"
ok "$(echo "$R" | field '["amount"]')" "$V2" "paid the listed value"
ok "$(echo "$R" | field '["property"]' | python3 -c "import sys,ast; p=ast.literal_eval(sys.stdin.read().replace('null','None').replace('true','True').replace('false','False')); print(3*24 <= p['value']/(p['incomePerHour']-p['expensesPerHour']) <= 9*24)")" "True" "balance: a house pays back in about a week of play (021; it was 2 days)"
ok "$(echo "$R" | field '["player"]["cash"]+d["player"]["bank"]')" "$((250000 - V2))" "money went down by the price (cash on hand first, then the bank: 040)"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/2/buy -H "Authorization: Bearer $TA")" "409" "cannot buy twice"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/3/buy -H "Authorization: Bearer $TA")" "403" "warehouse locked below level 3"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/2/buy)" "401" "buying needs sign-in"
U=$(curl -s -XPOST $B/api/properties/2/upgrade -H "Authorization: Bearer $TA")
echo "$U" | keep ActionReply
ok "$(echo "$U" | field '["property"]["upgradeLevel"]')" "1" "upgrade raises the level"
ok "$(PSQL "SELECT sum(amount) FROM ledger WHERE player_id = 1")" "$(PSQL "SELECT cash FROM players WHERE id = 1")" "ledger adds up to cash"

echo "passive income"
PSQL "UPDATE properties SET income_paid_at = now() - interval '10 hours' WHERE id = 2"
before=$(PSQL "SELECT cash FROM players WHERE id = 1")
for i in $(seq 80); do n=$(PSQL "SELECT count(*) FROM ledger WHERE player_id = 1 AND kind IN ('income','upkeep')"); [ "$n" != "0" ] && break; sleep 0.1; done
after=$(PSQL "SELECT cash FROM players WHERE id = 1")
ok "$([ "$n" != "0" ] && echo yes)" "yes" "income job paid or charged the owner"
ok "$(PSQL "SELECT sum(amount) FROM ledger WHERE player_id = 1")" "$after" "ledger still adds up after income"

echo "leaderboard"
L=$(curl -s "$B/api/leaderboard?limit=5")
ok "$(echo "$L" | field '[0]["username"]')" "alice" "owner of a property leads"
ok "$(echo "$L" | field '[0]["properties"]')" "1" "leaderboard counts properties"
ok "$(curl -s "$B/api/leaderboard?limit=1" | field '.__len__()')" "1" "limit respected"

echo "selling (watched by an event stream)"
SSE=$(mktemp)
curl -sN -m 3 "$B/api/stream?token=$TA" -D "$SSE.head" > "$SSE" &
CURL=$!
sleep 0.5
S=$(curl -s -XPOST $B/api/properties/2/sell -H "Authorization: Bearer $TA")
ok "$(echo "$S" | field '["property"]["owner"]')" "None" "sold property has no owner"
ok "$(PSQL "SELECT sum(amount) FROM ledger WHERE player_id = 1")" "$(PSQL "SELECT cash FROM players WHERE id = 1")" "ledger adds up after the sale"
wait $CURL
ok "$(grep -ci '^content-type: text/event-stream' "$SSE.head")" "1" "stream is text/event-stream"
ok "$(grep -c '^event: hello' "$SSE")" "1" "stream says hello"
ok "$(grep '^data: {"id"' "$SSE" | grep -c '"kind" : "property.owner"')" "1" "sale pushed as it happened"
ok "$(grep -B1 '"kind" : "property.owner"' "$SSE" | head -1 | cut -d' ' -f2)" "$(PSQL "SELECT max(id) FROM events")" "event id sent as the SSE id"
ok "$(curl -s -m 2 -H 'Last-Event-ID: 0' "$B/api/stream" | grep -c '"kind" : "property.owner"')" "$(PSQL "SELECT count(*) FROM events WHERE player_id IS NULL")" "Last-Event-ID replays missed public events"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/stream?token=0000")" "401" "stream with a bad token refused"
rm -f "$SSE" "$SSE.head"

echo "concurrent purchase race (20 players, one building)"
for i in $(seq 20); do curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"racer$i\",\"password\":\"racer-password\"}" | field '["token"]'; done > /tmp/openwar_tokens
codes=$(while read t; do curl -s -o /dev/null -w '%{http_code}\n' -XPOST $B/api/properties/2/buy -H "Authorization: Bearer $t" & done < /tmp/openwar_tokens; wait)
ok "$(echo "$codes" | grep -c '^200$')" "1" "exactly one buyer wins"
ok "$(echo "$codes" | grep -c '^409$')" "19" "the other 19 are told it is owned"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE kind = 'purchase' AND ref_id = 2 AND player_id <> 1")" "1" "one purchase in the ledger"
ok "$(PSQL "SELECT count(*) FROM players WHERE cash <> (SELECT sum(amount) FROM ledger l WHERE l.player_id = players.id)")" "0" "every player's ledger adds up"

echo "streaming the world (a Paris tile through a fake Overpass server and openwar-mapper)"
PX=8299; PY=5636
python3 tests/fake_overpass.py 18090 tests/fixtures/overpass_paris_tile.json & FAKE=$!
for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/18090) 2>/dev/null && break; sleep 0.1; done   # the fake Overpass is listening
W=$(curl -s -XPOST "$B/api/map/want?tiles=14/$PX/$PY,99/1/1,14/$PX/$PY")
echo "$W" | keep MapTiles
ok "$(echo "$W" | field '["tiles"].__len__()')" "1" "only valid tiles are taken, once each"
ok "$(echo "$W" | field '["tiles"][0]["state"]')" "wanted" "an unknown tile is wanted"
OPENWAR_DB_PORT=5432 OPENWAR_DB_HOST=127.0.0.1 OPENWAR_DB_TLS=disable OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD \
  OPENWAR_OVERPASS_URL=http://127.0.0.1:18090/api/interpreter OPENWAR_MAPPER_GAP_MS=0 ./build/openwar-mapper once >/dev/null
kill $FAKE
ok "$(curl -s -XPOST "$B/api/map/want?tiles=14/$PX/$PY" | field '["tiles"][0]["state"]')" "done" "the mapper loaded it"
PSQL "INSERT INTO map_tiles (z, x, y, requested_at) VALUES (14, 1, 1, now() - interval '5 minutes'), (14, 2, 2, now() - interval '4 minutes'), (14, 3, 3, now() - interval '2 hours')"
curl -s -XPOST "$B/api/map/want?tiles=14/1/1" >/dev/null
python3 tests/fake_overpass.py 18090 tests/fixtures/overpass_paris_tile.json & FAKE=$!
for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/18090) 2>/dev/null && break; sleep 0.1; done   # the fake Overpass is listening
OPENWAR_DB_PORT=5432 OPENWAR_DB_HOST=127.0.0.1 OPENWAR_DB_TLS=disable OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD \
  OPENWAR_OVERPASS_URL=http://127.0.0.1:18090/api/interpreter OPENWAR_MAPPER_GAP_MS=0 ./build/openwar-mapper once >/dev/null
kill $FAKE
ok "$(PSQL "SELECT string_agg(x::text, ',' ORDER BY done_at) FROM map_tiles WHERE x IN (1, 2, 3) AND state = 'done'")" "1,2" "the tile asked for again goes first, a stale one waits"
# small pieces (027): zoom 16, about 500 m; inside a loaded zoom-14 tile they are done already
P16X=$((PX * 4 + 1)); P16Y=$((PY * 4 + 2))
ok "$(curl -s -XPOST "$B/api/map/want?tiles=16/$P16X/$P16Y" | jq -r '.tiles[0].state')" "done" "a zoom-16 piece inside a loaded zoom-14 tile is there already"
ok "$(curl -s -XPOST "$B/api/map/want?tiles=16/41/43,16/99999999/1,15/3/3" | jq -c '[.tiles[] | [.z, .x, .y, .state]]')" '[[16,41,43,"wanted"]]' "a new zoom-16 piece is wanted; other zooms and impossible tiles are not"
python3 tests/fake_overpass.py 18090 tests/fixtures/overpass_paris_tile.json & FAKE=$!
for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/18090) 2>/dev/null && break; sleep 0.1; done
OPENWAR_DB_PORT=5432 OPENWAR_DB_HOST=127.0.0.1 OPENWAR_DB_TLS=disable OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD \
  OPENWAR_OVERPASS_URL=http://127.0.0.1:18090/api/interpreter OPENWAR_MAPPER_GAP_MS=0 OPENWAR_MAPPER_MAX=1 ./build/openwar-mapper once >/dev/null
kill $FAKE
ok "$(PSQL "SELECT state FROM map_tiles WHERE z = 16 AND x = 41 AND y = 43")" "done" "the mapper loads a zoom-16 piece (one per run with OPENWAR_MAPPER_MAX=1)"
ok "$(curl -s "$B/api/map/buildings?bbox=2.351,48.856,2.354,48.857&z=17" | python3 -c "import sys,json; print(len(json.load(sys.stdin)['buildings']) > 0)")" "True" "its building is on the map"
# the tile cache (tools/tile_cache.py): pieces cut from a city extract, read before Overpass (here: none answering)
CACHE=$(mktemp -d)
python3 tools/tile_cache.py build tests/fixtures/cache_city.osm "$CACHE" --radius-km 0.5 --centre 4.835,45.760 >/dev/null
ok "$(jq -c '[.tiles, .relations]' "$CACHE/source.json")" "[4,1]" "a city extract is cut into zoom-16 pieces and large shapes"
(cd "$CACHE" && exec python3 -m http.server 18091 --bind 127.0.0.1 >/dev/null 2>&1) & CACHED=$!
for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/18091) 2>/dev/null && break; sleep 0.1; done
curl -s -XPOST "$B/api/map/want?tiles=16/33648/23377,16/33647/23377" >/dev/null
OUTM=$(OPENWAR_DB_PORT=5432 OPENWAR_DB_HOST=127.0.0.1 OPENWAR_DB_TLS=disable OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD \
  OPENWAR_TILE_CACHE=http://127.0.0.1:18091 OPENWAR_OVERPASS_URL=http://127.0.0.1:9/api/interpreter OPENWAR_MAPPER_GAP_MS=0 OPENWAR_MAPPER_MAX=2 ./build/openwar-mapper once 2>&1)
kill $CACHED
ok "$(echo "$OUTM" | grep -c 'from the tile cache')" "2" "the mapper takes cached pieces from the cache"
ok "$(PSQL "SELECT string_agg(state, ',' ORDER BY x) FROM map_tiles WHERE z = 16 AND y = 23377 AND x IN (33647, 33648)")" "done,done" "without Overpass (none answering), both pieces are done, the empty one too"
ok "$(PSQL "SELECT count(*) FROM properties WHERE osm_id = 910001")" "1" "the cached building is loaded"
ok "$(PSQL "SELECT count(*) FROM areas WHERE osm_id = 920001")" "1" "and the park's shape, from the cache's large shapes"
ok "$(PSQL "SELECT r.slug FROM properties p JOIN regions r ON r.id = p.region_id WHERE p.osm_id = 800001")" "world" "streamed buildings belong to the world region"
ok "$(curl -s "$B/api/events?after=0" | python3 -c "import sys,json; e=[x['payload'] for x in json.load(sys.stdin) if x['kind']=='map.tile']; print({'x': $PX, 'y': $PY, 'z': 14} in e)")" "True" "a map.tile event tells open maps"
curl -s "$B/api/events?after=0" | python3 -c "import sys,json; print(json.dumps([x for x in json.load(sys.stdin) if x['kind']=='map.tile'][-1]['payload']))" | keep TileLoaded

echo "contract (answers read into the OkayScript message types, strict)"
curl -s "$B/api/me" -H "Authorization: Bearer $TA" | keep Player
curl -s "$B/api/my/ledger" -H "Authorization: Bearer $TA" | keep "List<LedgerEntry>"
curl -s "$B/api/regions" | keep "List<Region>"
curl -s "$B/api/properties/1" | keep Property
curl -s "$B/api/map/buildings?bbox=-79.39,43.645,-79.375,43.655&z=17" -H "Authorization: Bearer $TA" | keep MapBuildings
curl -s "$B/api/map/roads?bbox=-79.39,43.645,-79.375,43.655&z=17" | keep MapRoads
curl -s "$B/api/map/areas?bbox=-79.40,43.64,-79.38,43.65&z=16" | keep MapAreas
for q in "test%20d" "10%20Test%20Street" "P-3" "Testv"; do curl -s "$B/api/search?q=$q" | keep "List<SearchHit>"; done
curl -s "$B/api/leaderboard" | keep "List<LeaderRow>"
curl -s "$B/api/events?after=0" | keep "List<GameEvent>"
curl -s "$B/api/events?after=0" | python3 -c "import sys,json; print(json.dumps([x for x in json.load(sys.stdin) if x['kind']=='property.owner'][-1]['payload']))" | keep OwnerChange
curl -s -m 1 "$B/api/stream" | grep -m1 '^data: {"player"' | cut -c7- | keep StreamHello
curl -s -XPOST $B/api/logout -H "Authorization: Bearer $(curl -s -XPOST $B/api/login -H "$J" -d '{"username":"racer1","password":"racer-password"}' | field '["token"]')" | keep OkReply
curl -s "$B/api/properties/999999" | keep ErrorReply
curl -s -XPOST $B/api/register -H "$J" -d 'nope' | keep ErrorReply

echo "restart keeps data"
owner=$(PSQL "SELECT owner_player_id FROM properties WHERE id = 2")
kill $SERVER; wait $SERVER 2>/dev/null
start
ok "$(curl -s $B/api/properties/2 | field '["owner"]["id"]')" "$owner" "owner survives restart"
ok "$(curl -s -o /dev/null -w '%{http_code}' $B/api/me -H "Authorization: Bearer $TA")" "200" "session survives restart"

echo "guests"
G=$(curl -s -XPOST $B/api/guest)
echo "$G" | keep TokenReply
TG=$(echo "$G" | field '["token"]')
GN=$(echo "$G" | field '["player"]["username"]')
ok "$(echo "$GN" | grep -cE '^Guest-[0-9]{4}$')" "1" "one click makes a guest with a generated name"
ok "$(echo "$G" | field '["player"]["guest"]')" "True" "the profile says guest"
ok "$(echo "$G" | field '["player"]["cash"]')" "25000" "a guest starts with the starting cash, up to the guest cap"
GID=$(echo "$G" | field '["player"]["id"]')
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/1/buy -H "Authorization: Bearer $TG")" "403" "a guest plays by the same rules (level lock)"
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
GB=$(curl -s -w ' %{http_code}' -XPOST $B/api/properties/2/buy -H "Authorization: Bearer $TG")
ok "${GB##* }|$(echo "${GB% *}" | field '["error"]')" "403|Create an account to buy property" "a guest cannot buy property (guest_rules)"
ok "$(echo "$G" | field '["player"]["cashCap"]')|$(echo "$G" | field '["player"]["levelCap"]')" "25000|5" "the profile carries the guest caps"
ok "$(curl -s "$B/api/leaderboard?limit=500" | python3 -c "import sys,json; print(any(r['id']==$GID for r in json.load(sys.stdin)))")" "False" "a guest is not on the leaderboard"
PSQL "UPDATE players SET cash = 20000, xp = 0, level = 1 WHERE id = $GID"
PSQL "UPDATE players SET cash = 31000 WHERE id = $GID"
ok "$(PSQL "SELECT cash FROM players WHERE id = $GID")" "25000" "a guest's cash stops at the cap"
PSQL "UPDATE players SET xp = 20000, level = 9 WHERE id = $GID"
ok "$(PSQL "SELECT level FROM players WHERE id = $GID")" "5" "a guest's level stops at the cap (XP keeps counting)"
PSQL "UPDATE players SET cash = 250000 WHERE id = $GID; UPDATE players SET is_guest = true WHERE id = $GID"
ok "$(PSQL "SELECT cash FROM players WHERE id = $GID")" "25000" "and cannot be raised past it"
PSQL "UPDATE guest_rules SET allowed = true WHERE action = 'buy_property'; UPDATE settings SET value = '1000000' WHERE key = 'guest.cash_cap'"
PSQL "UPDATE players SET cash = 250000 WHERE id = $GID"
ok "$(curl -s -XPOST $B/api/properties/2/buy -H "Authorization: Bearer $TG" | field '["property"]["mine"]')" "True" "the rules are a table: an admin can open buying to guests"
PSQL "UPDATE guest_rules SET allowed = false WHERE action = 'buy_property'; UPDATE settings SET value = '25000' WHERE key = 'guest.cash_cap'"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d "{\"username\":\"$GN\",\"password\":\"!\"}")" "401" "a guest cannot sign in with a password"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/register -H "$J" -d '{"username":"Guest-1234","password":"guest-password"}')" "400" "Guest- names are not for sign-up"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/claim -H "Authorization: Bearer $TG" -H "$J" -d '{"username":"alice","password":"saved-password"}')" "409" "saving under a taken name is refused"
C=$(curl -s -XPOST $B/api/claim -H "Authorization: Bearer $TG" -H "$J" -d '{"username":"vito","password":"saved-password"}')
echo "$C" | keep Player
ok "$(echo "$C" | field '["username"]') $(echo "$C" | field '["guest"]') $(echo "$C" | field '["properties"]')" "vito False 1" "saving progress keeps the player and what it owns"
ok "$(echo "$C" | field '["level"]')|$(echo "$C" | field '["cashCap"]')" "9|None" "saving lifts the caps: the level catches up with the XP"
PSQL "UPDATE players SET cash = 20000 WHERE id = $GID; UPDATE players SET cash = 120000 WHERE id = $GID"
ok "$(PSQL "SELECT cash FROM players WHERE id = $GID")" "120000" "and cash grows past the guest cap"
ok "$(curl -s -o /dev/null -w '%{http_code}' $B/api/me -H "Authorization: Bearer $TG")" "200" "the guest's session goes on"
ok "$(curl -s -XPOST $B/api/login -H "$J" -d '{"username":"vito","password":"saved-password"}' | field '["player"]["id"]')" "$GID" "and the saved account signs in by name"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/claim -H "Authorization: Bearer $TG" -H "$J" -d '{"username":"vito2","password":"saved-password"}')" "409" "an account is saved once"
ok "$(curl -s "$B/api/leaderboard?limit=200" | python3 -c "import sys,json; print(any(r['username']=='vito' for r in json.load(sys.stdin)))")" "True" "after saving, the player is on the leaderboard under its name"
G2=$(curl -s -XPOST $B/api/guest)
G2ID=$(echo "$G2" | field '["player"]["id"]')
PSQL "UPDATE properties SET owner_player_id = $G2ID WHERE id = 3"
PSQL "UPDATE players SET last_seen_at = now() - interval '31 days' WHERE id = $G2ID"
ok "$(PSQL "SELECT cleanup_guests(30)")" "1" "an idle guest is cleaned up after 30 days"
ok "$(PSQL "SELECT count(*) FROM players WHERE id = $G2ID")|$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = 3")" "0|t" "and its property is back on the market"
ok "$(PSQL "SELECT cleanup_guests(30)")" "0" "saved players are never cleaned up"

echo "map blocks (migration 017: few, cacheable requests)"
BXY=$(python3 -c "
import math
z=15; n=2**z; lon,lat=-79.384,43.65
x=int((lon+180)/360*n); y=int((1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n)
print(x//2, y//2, x//4, y//4)")
read BBX BBY RBX RBY <<< "$BXY"
MB=$(curl -s -D /tmp/openwar_block_headers "$B/api/map/block?layer=buildings&z=15&bx=$BBX&by=$BBY&detail=17"); echo "$MB" | keep MapBlock
ok "$(echo "$MB" | python3 -c "
import sys,json; b=json.load(sys.stdin); t=b['tiles']
ids={x['id'] for tile in t for x in tile['d']['buildings']}
names={x['n'] for tile in t for x in tile['d']['buildings']}
print(len(t), len(t[0]['box']), 1 in ids and 2 in ids, names)")" "4 4 True {None}" "a building block is 4 tiles with their boxes, has the fixture's buildings, and no names"
ok "$(grep -i '^cache-control' /tmp/openwar_block_headers | tr -d '\r' | cut -d' ' -f2-)" "public, max-age=120, stale-while-revalidate=600" "blocks may be cached"
RB=$(curl -s "$B/api/map/block?layer=roads&z=15&bx=$RBX&by=$RBY&detail=15"); echo "$RB" | keep MapBlock
ok "$(echo "$RB" | python3 -c "import sys,json; b=json.load(sys.stdin); print(len(b['tiles']), any(r['n']=='Test Street' for t in b['tiles'] for r in t['d']['roads']))")" "16 True" "a road block is 16 tiles"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/map/block?layer=people&z=15&bx=1&by=1&detail=17")|$(curl -s -o /dev/null -w '%{http_code}' "$B/api/map/block?layer=roads&z=20&bx=1&by=1&detail=17")" "400|400" "unknown layers and zooms are refused"
ok "$(curl -s "$B/api/map/buildings?bbox=-79.40,43.64,-79.37,43.66&z=17&enc=q" | python3 -c "import sys,json; print({b['n'] for b in json.load(sys.stdin)['buildings']})")" "{None}" "the per-tile answer has no building names either"

echo "movement (docs/MOVEMENT.md, migration 016)"
TW=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"walker","password":"walker-password"}' | field '["token"]')
WID=$(curl -s $B/api/me -H "Authorization: Bearer $TW" | field '["id"]')
AW="Authorization: Bearer $TW"
post() { curl -s -w ' %{http_code}' -XPOST "$B$1" -H "$AW" -H "$J" -d "$2"; }
code() { echo "${1##* }"; }
body() { echo "${1% *}"; }
S0=$(curl -s $B/api/travel -H "$AW"); echo "$S0" | keep TravelState
ok "$(echo "$S0" | field '["loc"]')|$(echo "$S0" | field '["trip"]')" "None|None" "a new player has no place yet"
ok "$(curl -s -o /dev/null -w '%{http_code}' $B/api/travel)" "401" "travel needs a player"
R=$(post /api/travel '{"mode":"walk","points":[[-79.385,43.6498],[-79.384,43.6498]],"key":"nowhere-0001"}')
ok "$(code "$R")" "409" "no walking before having a place"
ok "$(code "$(post /api/travel/place '{"lon":0.1,"lat":0.1}')")" "409" "a place needs streets nearby"
R=$(post /api/travel/place '{"lon":-79.3855,"lat":43.6501}')
ok "$(code "$R")|$(body "$R" | field '["loc"]')" "200|[-79.3855, 43.6498]" "the start is moved onto the street"
ok "$(code "$(post /api/travel/place '{"lon":-79.381,"lat":43.6498}')")" "409" "the place is chosen once (no teleporting by placing again)"
M=$(curl -s $B/api/travel/modes -H "$AW"); echo "$M" | keep "List<TravelMode>"
ok "$(echo "$M" | python3 -c "import sys,json; m={x['mode']:x for x in json.load(sys.stdin)}; print(m['walk']['available'], m['walk']['baseCost'], m['jet']['available'])")" "True 0 False" "walking is open and free; jets are not open yet"
R=$(post /api/travel '{"mode":"walk","points":[[-79.381,43.6498],[-79.3805,43.6498]],"to":{"lon":-79.3805,"lat":43.6498},"key":"teleport-0001"}')
ok "$(code "$R")|$(body "$R" | field '["error"]')" "409|the route does not start where you are" "a route from somewhere else is refused (teleport)"
R=$(post /api/travel '{"mode":"walk","points":[[-79.3855,43.6498],[-79.3855,43.6520]],"key":"offroad-0001"}')
ok "$(code "$R")|$(body "$R" | field '["error"]')" "409|the route leaves the streets" "a route across the blocks is refused"
R=$(post /api/travel '{"mode":"walk","points":[[-79.3855,43.6498],[-79.3830,43.6498]],"to":{"property":2},"key":"wrongend-001"}')
ok "$(code "$R")" "409" "a route that stops short of the building is refused"
FAR=$(python3 -c "import json; print(json.dumps({'mode':'walk','points':[[-79.3855,43.6498]]+[[-79.380 if i%2==0 else -79.3859,43.6498] for i in range(20)],'key':'toofar-00001'}))")
R=$(post /api/travel "$FAR"); ok "$(code "$R")" "400" "walking is limited to 8 km"
R=$(post /api/travel '{"mode":"walk","points":[[-79.3855,43.6498],[-79.3840,43.6498]],"to":{"property":2},"key":"walk-key-0001"}')
echo "$(body "$R")" | keep TravelState
T1=$(body "$R" | field '["trip"]["id"]')
ok "$(code "$R")|$(body "$R" | python3 -c "
import sys,json,datetime as d
t=json.load(sys.stdin)['trip']; f=lambda s: d.datetime.fromisoformat(s)
print(t['mode'], t['cost'], round(t['lengthM']), round((f(t['arriveAt'])-f(t['departAt'])).total_seconds(), 1))")" "200|walk 0 121 6.1" "a walk of 121 m: free, 6.1 s at walking speed (server-timed)"
ok "$(code "$(post /api/travel '{"mode":"walk","points":[[-79.3855,43.6498],[-79.3850,43.6498]],"key":"second-trip-01"}')")" "409" "one journey at a time"
R=$(post /api/travel '{"mode":"walk","points":[[-79.3855,43.6498],[-79.3840,43.6498]],"to":{"property":2},"key":"walk-key-0001"}')
ok "$(code "$R")|$(body "$R" | field '["trip"]["id"]')|$(PSQL "SELECT count(*) FROM trips WHERE player_id = $WID")" "200|$T1|1" "the same request again returns the same journey (no second trip)"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/travel/inspect?id=2" -H "$AW")" "403" "no inspecting on the way"
sleep 2
R=$(post /api/travel/cancel '{}')
ok "$(code "$R")|$(body "$R" | field '["trip"]')|$(body "$R" | python3 -c "import sys,json; l=json.load(sys.stdin)['loc'][0]; print(-79.3855 < l < -79.3840)")" "200|None|True" "cancelling stops part way along the route"
ok "$(PSQL "SELECT status FROM trips WHERE id = $T1")" "cancelled" "and the journey is recorded as cancelled"
HERE=$(curl -s $B/api/travel -H "$AW" | field '["loc"]' | tr -d ' ')
R=$(post /api/travel "{\"mode\":\"walk\",\"points\":[$HERE,[-79.3840,43.6498]],\"to\":{\"property\":2},\"key\":\"walk-key-0002\"}")
T2=$(body "$R" | field '["trip"]["id"]')
PSQL "UPDATE trips SET depart_at = now() - interval '1 hour', arrive_at = now() - interval '59 minutes' WHERE id = $T2"
ok "$(PSQL "SELECT travel_settle_all()")" "1" "the sweep settles journeys of players who are away"
R=$(curl -s $B/api/travel -H "$AW")
ok "$(echo "$R" | field '["trip"]')|$(echo "$R" | field '["loc"]')" "None|[-79.384, 43.6498]" "an offline player arrives at the end of the route"
ok "$(PSQL "SELECT count(*) FROM events WHERE player_id = $WID AND kind = 'travel.arrived'")" "1" "with a private arrival event"
I=$(curl -s "$B/api/travel/inspect?id=2" -H "$AW"); echo "$I" | keep Inspection
ok "$(echo "$I" | python3 -c "import sys,json; i=json.load(sys.stdin); print(i['id'], len(i['notes']))")" "2 3" "in person, a property can be inspected"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/travel/inspect?id=3" -H "$AW")" "403" "but not one down the street"
# a paid mode: the price is the server's, a repeated request is not charged twice, a cancel refunds the unused distance
PSQL "UPDATE travel_modes SET enabled = true WHERE mode = 'taxi'"
CASH0=$(PSQL "SELECT cash FROM players WHERE id = $WID")
R=$(post /api/travel '{"mode":"taxi","points":[[-79.3840,43.6498],[-79.3810,43.6498]],"key":"taxi-key-0001"}')
post /api/travel '{"mode":"taxi","points":[[-79.3840,43.6498],[-79.3810,43.6498]],"key":"taxi-key-0001"}' >/dev/null
ok "$(code "$R")|$(body "$R" | field '["trip"]["cost"]')|$(( CASH0 - $(PSQL "SELECT cash FROM players WHERE id = $WID") ))|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $WID AND kind = 'travel'")" "200|16|16|1" "a taxi costs the server's fare (15 base + 4 per km × 0.24 km), charged once for a repeated request"
R=$(post /api/travel/cancel '{}')
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $WID AND kind = 'travel_refund'")" "0" "a cancelled taxi keeps the base fare (the unused distance part, under one dollar, rounds to nothing)"
PSQL "UPDATE travel_modes SET enabled = false WHERE mode = 'taxi'"
ok "$(code "$(post /api/travel '{"mode":"jet","points":[[-79.3840,43.6498],[-79.3810,43.6498]],"key":"jet-key-00001"}')")" "400" "modes that are not open are refused"
ok "$(code "$(post /api/travel '{"mode":"walk","points":"nonsense","key":"bad-body-0001"}')")|$(code "$(post /api/travel 'not json')")" "400|400" "bad bodies are refused"

echo "anti-cheat (OkayGuard phase A, migration 020, docs/ANTICHEAT.md)"
TC=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"cheater","password":"cheater-password"}' | field '["token"]')
CID=$(curl -s $B/api/me -H "Authorization: Bearer $TC" | field '["id"]')
AC="Authorization: Bearer $TC"
cpost() { curl -s -w ' %{http_code}' -XPOST "$B$1" -H "$AC" -H "$J" -d "$2"; }
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2" >/dev/null
R1=$(cpost /api/properties/2/buy '{"key":"buy-key-0000001"}'); R2=$(cpost /api/properties/2/buy '{"key":"buy-key-0000001"}')
ok "$(code "$R1")|$(code "$R2")|$(body "$R2" | field '["amount"]')|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $CID AND kind = 'purchase'")" "200|200|$(body "$R1" | field '["amount"]')|1" "a buy sent twice with the same key is done once and answered the same"
ok "$(code "$(cpost /api/properties/2/buy '{"key":"buy-key-0000002"}')")" "409" "a new key is a new request (already owned)"
S1=$(cpost /api/properties/2/sell '{"key":"sell-key-000001"}'); S2=$(cpost /api/properties/2/sell '{"key":"sell-key-000001"}')
ok "$(code "$S1")|$(code "$S2")|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $CID AND kind = 'sale'")" "200|200|1" "a sale sent twice is paid once"
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3855, 43.6498), 4326) WHERE id = $CID" >/dev/null
for i in 1 2 3 4 5 6 7; do cpost /api/travel "{\"mode\":\"walk\",\"points\":[[-79.381,43.6498],[-79.3805,43.6498]],\"key\":\"teleport-try-$i\"}" >/dev/null; done
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $CID AND kind = 'Teleport'")|$(PSQL "SELECT action FROM ac_risk WHERE player_id = $CID")|$(PSQL "SELECT round(risk) >= 40 FROM ac_risk WHERE player_id = $CID")" "7|RateLimit|t" "teleport attempts are evidence; the risk climbs the ladder to RateLimit"
ok "$(PSQL "SELECT string_agg(level || ':' || rule, ',' ORDER BY id) FROM ac_incidents WHERE subject = '$CID'")" "log:srv.teleport,log:srv.teleport,warn:srv.teleport" "each step up the ladder is an incident (Log, Flag, RateLimit)"
ok "$(PSQL "SELECT count(*) FROM ac_incidents WHERE subject = '$CID' AND (prev_hash IS NULL OR prev_hash <> record_hash) AND record_hash ~ '^[0-9a-f]{64}$'")" "3" "incidents are hash-chained"
PSQL "UPDATE settings SET value = '4' WHERE key = 'limits.player_per_minute'; DELETE FROM rate_limits WHERE key = 'player:$CID'" >/dev/null
C1=$(code "$(cpost /api/travel/cancel '{}')"); C2=$(code "$(cpost /api/travel/cancel '{}')"); C3=$(code "$(cpost /api/travel/cancel '{}')")
ok "$C1|$C2|$C3" "200|200|429" "on the RateLimit rung the budget is halved (4 a minute -> 2)"
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $CID AND kind = 'MessageBurst'")" "1" "and going over it is evidence too"
PSQL "UPDATE settings SET value = '120' WHERE key = 'limits.player_per_minute'; UPDATE ac_risk SET updated_at = now() - interval '2 hours' WHERE player_id = $CID" >/dev/null
ok "$(PSQL "SELECT round(ac_risk_now($CID)) < 4")" "t" "risk decays with its half-life (30 minutes)"
ok "$(PSQL "INSERT INTO ac_incidents (subject, rule, category, severity, source, level, why, record_hash) VALUES ('1', 'web.devtools', 'Debugger', 1, 'client', 'ban', 'x', 'x')" 2>&1 | grep -c ac_incidents_no_client_ban)" "1" "a client finding can never ban (OkayGuard's constraint)"
PSQL "INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES ($CID, 900000, 900000, 'income', 2)" >/dev/null
ok "$(PSQL "SELECT ac_scan_economy() >= 1")|$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $CID AND kind = 'EconomyDelta'")" "t|1" "income far above what a player's properties pay is EconomyDelta evidence"
ok "$(code "$(cpost /api/travel '{"mode":"walk","points":"x","key":"malformed-001"}')")|$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $CID AND kind = 'Malformed'")" "400|1" "malformed requests are refused and counted"

echo "property bills and decline (migration 021, docs/PROGRESSION.md section 7)"
TB=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"landlord","password":"landlord-password"}' | field '["token"]')
LID=$(curl -s $B/api/me -H "Authorization: Bearer $TB" | field '["id"]')
AB="Authorization: Bearer $TB"
bpost() { curl -s -w ' %{http_code}' -XPOST "$B$1" -H "$AB" -H "$J" -d "$2"; }
bills() { curl -s "$B/api/properties/2/bills" -H "$AB"; }
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, condition = 100 WHERE id = 2; UPDATE players SET cash = 1000000 WHERE id = $LID" >/dev/null
ok "$(code "$(bpost /api/properties/2/buy '{"key":"bills-buy-00001"}')")" "200" "the landlord buys the house"
BL=$(bills); echo "$BL" | keep PropertyBills
ok "$(echo "$BL" | python3 -c "import sys,json; b=json.load(sys.stdin); print(sorted(b['lines']), b['perHour'] > 0, b['owed'], b['overdueSince'])")" "['fees', 'insurance', 'maintenance', 'tax', 'utilities'] True 0 None" "a property has bills by kind, per hour"
P=$(curl -s "$B/api/properties/2" -H "$AB")
ok "$(echo "$P" | python3 -c "
import sys,json; p=json.load(sys.stdin); net=p['incomePerHour']-p['expensesPerHour']-$(echo "$BL" | field '["perHour"]')
print(4 <= p['value']/net/24 <= 9)")" "True" "rebalanced: a house pays for itself in about a week of play (was 2 days)"
ok "$(code "$(curl -s -w ' %{http_code}' "$B/api/properties/2/bills" -H "$AC")")" "403" "only the owner sees the bills"
PH=$(echo "$BL" | field '["perHour"]')
PSQL "UPDATE properties SET bills_paid_until = now() - interval '2 hours' WHERE id = 2" >/dev/null
CASH1=$(PSQL "SELECT cash FROM players WHERE id = $LID"); PSQL "SELECT run_bills(100)" >/dev/null; PSQL "SELECT run_bills(100)" >/dev/null
ok "$(python3 -c "print(abs(($CASH1 - $(PSQL "SELECT cash FROM players WHERE id = $LID")) - 2 * $PH) <= 2)")|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $LID AND kind = 'bills'")" "True|1" "two hours of bills are paid from cash, once (a second run charges nothing)"
# nothing in the pockets or the bank (bills are paid from either: 062)
PSQL "UPDATE players SET cash = 0, bank = 0 WHERE id = $LID; UPDATE properties SET bills_paid_until = now() - interval '3 hours' WHERE id = 2" >/dev/null
PSQL "SELECT run_bills(100)" >/dev/null
ok "$(PSQL "SELECT bills_owed > 0, overdue_since IS NOT NULL, condition FROM properties WHERE id = 2")|$(PSQL "SELECT count(*) FROM events WHERE player_id = $LID AND kind = 'bills.overdue'")" "t|t|94|1" "unpaid: the bill is owed, the condition falls (2 an hour) and the owner is warned"
PSQL "UPDATE properties SET overdue_since = now() - interval '7 hours', bills_paid_until = now() - interval '2 minutes' WHERE id = 2" >/dev/null
PSQL "SELECT run_bills(100)" >/dev/null
ok "$(PSQL "SELECT utilities_off FROM properties WHERE id = 2")|$(curl -s "$B/api/properties/2" -H "$AB" | field '["incomePerHour"]')|$(PSQL "SELECT count(*) FROM events WHERE player_id = $LID AND kind = 'bills.cutoff'")" "t|0.0|1" "6 hours overdue: the utilities are cut off and it earns nothing"
ok "$(curl -s "$B/api/map/block?layer=buildings&z=15&bx=$BBX&by=$BBY&detail=17" | python3 -c "import sys,json; b=json.load(sys.stdin); print([x['x'] for t in b['tiles'] for x in t['d']['buildings'] if x['id']==2][0])")" "off" "the map marks it as cut off"
PSQL "UPDATE properties SET overdue_since = now() - interval '49 hours', bills_paid_until = now() - interval '2 minutes' WHERE id = 2" >/dev/null
PSQL "SELECT run_bills(100)" >/dev/null
PSQL "UPDATE players SET cash = 1000000 WHERE id = $LID" >/dev/null
ok "$(PSQL "SELECT lien FROM properties WHERE id = 2")|$(code "$(bpost /api/properties/2/sell '{"key":"bills-sell-0001"}')")|$(code "$(bpost /api/properties/2/upgrade '{"key":"bills-upg-00001"}')")" "t|409|409" "48 hours overdue: a tax lien; it cannot be sold or upgraded"
PSQL "UPDATE players SET cash = 1000000 WHERE id = $LID" >/dev/null
R=$(bpost /api/properties/2/pay '{"key":"bills-pay-00001"}')
ok "$(code "$R")|$(body "$R" | python3 -c "import sys,json; b=json.load(sys.stdin); print(b['owed'], b['lien'], b['utilitiesOff'])")" "200|0 False False" "paying what is owed lifts the lien and turns the utilities back on"
PSQL "UPDATE players SET cash = 0, bank = 0 WHERE id = $LID; UPDATE properties SET bills_owed = 500, overdue_since = now() - interval '73 hours', bills_paid_until = now() - interval '2 minutes' WHERE id = 2" >/dev/null
PSQL "SELECT run_bills(100)" >/dev/null
ok "$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = 2")|$(PSQL "SELECT count(*) FROM property_seizures WHERE player_id = $LID")|$(PSQL "SELECT count(*) FROM events WHERE player_id = $LID AND kind = 'property.seized'")" "t|1|1" "72 hours overdue: the city seizes it"
# repair and renovate: in person, cost money and time
PSQL "UPDATE players SET cash = 1000000, loc = NULL WHERE id = $LID; UPDATE properties SET condition = 60 WHERE id = 2" >/dev/null
bpost /api/properties/2/buy '{"key":"bills-buy-00002"}' >/dev/null
ok "$(code "$(bpost /api/properties/2/repair '{}')")" "403" "repairs are done in person"
PSQL "UPDATE players SET loc = door_of(2) WHERE id = $LID" >/dev/null
R=$(bpost /api/properties/2/repair '{}')
ok "$(code "$R")|$(body "$R" | python3 -c "import sys,json; b=json.load(sys.stdin); print(b['condition'], b['worksUntil'] is not None)")|$(curl -s "$B/api/properties/2" -H "$AB" | field '["incomePerHour"]')" "200|70 True|0.0" "a repair adds 10 condition; the building earns nothing while the works last"
ok "$(code "$(bpost /api/properties/2/renovate '{}')")" "409" "one works at a time"
PSQL "UPDATE properties SET works_until = now() - interval '1 second' WHERE id = 2" >/dev/null
R=$(bpost /api/properties/2/renovate '{}')
ok "$(code "$R")|$(body "$R" | field '["condition"]')" "200|90" "renovating brings it to 90"
R=$(bpost /api/properties/2/insure '{"on":true}')
ok "$(body "$R" | python3 -c "import sys,json; b=json.load(sys.stdin); print(b['insured'], b['lines']['insurance'] > 0)")" "True True" "insurance is a bill line when taken"
PSQL "UPDATE properties SET works_until = NULL, bills_owed = 300 WHERE id = 2; UPDATE players SET cash = 1000 WHERE id = $LID" >/dev/null
bpost /api/properties/2/sell '{"key":"bills-sell-0002"}' >/dev/null
ok "$(PSQL "SELECT -amount FROM ledger WHERE player_id = $LID AND kind = 'bills' ORDER BY id DESC LIMIT 1")" "300" "selling first pays the bills still owed (no escaping them by selling)"

echo "the start, homes, rent, odd jobs, the guest deadline (migration 018, docs/PROGRESSION.md)"
PSQL "UPDATE settings SET value = '5000' WHERE key = 'economy.starting_cash';
      UPDATE categories SET min_level = CASE code WHEN 'house' THEN 4 WHEN 'vacant' THEN 5 WHEN 'retail' THEN 5 WHEN 'apartment' THEN 6 WHEN 'restaurant' THEN 6 WHEN 'office' THEN 7 WHEN 'warehouse' THEN 7 WHEN 'factory' THEN 8 WHEN 'hotel' THEN 9 WHEN 'nightclub' THEN 10 WHEN 'complex' THEN 11 WHEN 'casino' THEN 12 END;
      UPDATE settings SET value = '8000' WHERE key = 'start.radius_m';
      UPDATE rent_tiers SET share = CASE tier WHEN 'rundown' THEN 100 ELSE 0 END;
      UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2;
      INSERT INTO properties (osm_type, osm_id, region_id, category, footprint, centroid, area_m2, levels, block_key, hood_key, district_key)
      SELECT 'w', 999002, region_id, 'house', ST_Translate(footprint, 0.0004, 0), ST_Translate(centroid, 0.0004, 0), area_m2, 1, block_key, hood_key, district_key
      FROM properties WHERE id = 2" >/dev/null
P5=$(PSQL "SELECT id FROM properties WHERE osm_id = 999002")
TS=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"starter","password":"starter-password"}' | field '["token"]')
SID=$(curl -s $B/api/me -H "Authorization: Bearer $TS" | field '["id"]')
AS="Authorization: Bearer $TS"
spost() { curl -s -w ' %{http_code}' -XPOST "$B$1" -H "$AS" -H "$J" -d "$2"; }
ok "$(curl -s $B/api/me -H "$AS" | field '["cash"]')" "5000" "a new player starts with 5,000"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/2/buy -H "$AS")" "403" "and cannot buy a house yet (renting first)"
CITIES=$(curl -s $B/api/travel/cities); echo "$CITIES" | keep "List<StartCity>"
TOR=$(echo "$CITIES" | python3 -c "import sys,json; print([c['id'] for c in json.load(sys.stdin) if c['name']=='Toronto'][0])")
ok "$(echo "$CITIES" | python3 -c "import sys,json; l=json.load(sys.stdin); print(len(l) >= 1, all(c['name']!='Paris' for c in l))")" "True True" "start cities are the ones with starter flats loaded"
R=$(spost /api/travel/start "{\"city\":$TOR}")
ok "$(code "$R")|$(body "$R" | python3 -c "import sys,json; s=json.load(sys.stdin); print(s['home']['id'] in (2, $P5), s['home']['rentPerHour'], s['loc'] is not None)")" "200|True 15 True" "starting in a city rents a run-down flat and puts you at its door"
echo "$(body "$R")" | keep TravelState
HOME=$(body "$R" | field '["home"]["id"]')
ok "$(code "$(spost /api/travel/start "{\"city\":$TOR}")")" "409" "you start once"
O=$(curl -s "$B/api/travel/offer?id=1" -H "$AS"); echo "$O" | keep PlaceOffer
ok "$(echo "$O" | python3 -c "import sys,json; o=json.load(sys.stdin); print(o['rent'], o['job']['label'], o['job']['pay'], o['job']['blocked'])")" "None Wash dishes 110 you have to be there: walk to it first" "a restaurant offers odd work, in person only"
PSQL "UPDATE players SET loc = door_of(1) WHERE id = $SID" >/dev/null
R=$(spost /api/travel/job '{"property":1,"key":"job-key-00001"}')
ok "$(code "$R")|$(body "$R" | python3 -c "
import sys,json,datetime as d
j=json.load(sys.stdin)['job']; f=lambda s: d.datetime.fromisoformat(s)
print(j['label'], j['pay'], round((f(j['doneAt'])-f(j['startedAt'])).total_seconds()))")" "200|Wash dishes 110 25" "at the restaurant: a 25 s job for 110"
ok "$(code "$(spost /api/travel '{"mode":"walk","points":[[-79.3848,43.6498],[-79.3840,43.6498]],"key":"walk-while-job"}')")" "409" "no walking away while working"
spost /api/travel/job '{"property":1,"key":"job-key-00001"}' >/dev/null
ok "$(PSQL "SELECT count(*) FROM jobs WHERE player_id = $SID")" "1" "the same request again starts no second job"
PSQL "UPDATE jobs SET done_at = now() - interval '1 second' WHERE player_id = $SID" >/dev/null
R=$(curl -s $B/api/travel -H "$AS")
ok "$(echo "$R" | field '["job"]')|$(curl -s $B/api/me -H "$AS" | python3 -c "import sys,json; p=json.load(sys.stdin); print(p['cash'], p['xp'])")" "None|5110 25" "a finished job pays and gives XP"
ok "$(curl -s "$B/api/travel/offer?id=1" -H "$AS" | field '["job"]["blocked"]')" "no more work here for 10 min" "the same place has work again only after 10 minutes"
ok "$(code "$(spost /api/travel/job '{"property":2,"key":"job-key-00002"}')")" "409" "homes have no odd work"
# going home: free and at once, then once every 30 minutes
R=$(spost /api/travel/home '{}')
ok "$(code "$R")|$(body "$R" | python3 -c "import sys,json; s=json.load(sys.stdin); print(s['home']['freeReturnAt'] is not None)")" "200|True" "back home for free, at once"
R=$(spost /api/travel/home '{}')
ok "$(code "$R")|$(body "$R" | field '["error"]')" "429|you can go home for free again in 30 min" "and again only after 30 minutes"
# rent: charged by the minute job; a better flat needs the level
PSQL "UPDATE rentals SET paid_until = now() - interval '2 hours' WHERE player_id = $SID" >/dev/null
ok "$(PSQL "SELECT run_rent(100) > 0")|$(curl -s $B/api/me -H "$AS" | field '["cash"]')|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $SID AND kind = 'rent'")" "t|5080|1" "rent is charged: 2 hours at 15"
PSQL "UPDATE rent_tiers SET share = CASE tier WHEN 'basic' THEN 100 ELSE 0 END" >/dev/null
OTHER=$(( HOME == 2 ? P5 : 2 ))
ok "$(curl -s "$B/api/travel/offer?id=$OTHER" -H "$AS" | python3 -c "import sys,json; r=json.load(sys.stdin)['rent']; print(r['label'], r['blocked'])")" "Basic unlocks at level 2" "a better flat is greyed out until level 2"
ok "$(code "$(spost /api/travel/rent "{\"property\":$OTHER}")")" "403" "and cannot be rented before"
PSQL "UPDATE players SET xp = 250, level = 2 WHERE id = $SID" >/dev/null
R=$(spost /api/travel/rent "{\"property\":$OTHER}")
ok "$(code "$R")|$(body "$R" | python3 -c "import sys,json; h=json.load(sys.stdin)['home']; print(h['id'], h['rentPerHour'])")|$(PSQL "SELECT count(*) FROM rentals WHERE player_id = $SID AND ended_at IS NULL")" "200|$OTHER 45|1" "at level 2 the player moves to a basic flat (one lease at a time)"
PSQL "UPDATE players SET cash = 0 WHERE id = $SID; UPDATE rentals SET paid_until = now() - interval '1 hour', arrears_since = now() - interval '25 hours' WHERE player_id = $SID AND ended_at IS NULL" >/dev/null
PSQL "SELECT run_rent(100)" >/dev/null
ok "$(curl -s $B/api/travel -H "$AS" | field '["home"]')|$(PSQL "SELECT end_reason FROM rentals WHERE player_id = $SID ORDER BY id DESC LIMIT 1")|$(PSQL "SELECT count(*) FROM events WHERE player_id = $SID AND kind = 'home.evicted'")" "None|evicted|1" "a day of unpaid rent ends the lease"
# the guest deadline
G3=$(curl -s -XPOST $B/api/guest); G3ID=$(echo "$G3" | field '["player"]["id"]')
ok "$(echo "$G3" | python3 -c "
import sys,json,datetime as d
p=json.load(sys.stdin)['player']; print(p['cash'], round((d.datetime.fromisoformat(p['guestExpiresAt'])-d.datetime.now(d.timezone.utc)).total_seconds()/3600))")" "5000 24" "a guest starts with 5,000 and has 24 hours to save"
PSQL "UPDATE properties SET owner_player_id = $G3ID WHERE id = 3; INSERT INTO rentals (player_id, property_id, tier, rent_per_hour) VALUES ($G3ID, 2, 'rundown', 15)" >/dev/null
ok "$(PSQL "SELECT expire_guests()")" "0" "nothing happens before the deadline"
PSQL "UPDATE players SET created_at = now() - interval '25 hours' WHERE id = $G3ID" >/dev/null
ok "$(PSQL "SELECT expire_guests()")|$(PSQL "SELECT count(*) FROM players WHERE id = $G3ID")|$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = 3")|$(PSQL "SELECT count(*) FROM rentals WHERE player_id = $G3ID")" "1|0|t|0" "after 24 hours an unsaved guest's property and flat go back on the market"
PSQL "UPDATE rent_tiers SET share = CASE tier WHEN 'rundown' THEN 40 WHEN 'basic' THEN 30 WHEN 'good' THEN 20 ELSE 10 END; UPDATE settings SET value = '8000' WHERE key = 'start.radius_m'" >/dev/null

echo "CORS (the page may be on GitHub Pages, the API on Supabase)"
ok "$(curl -s -o /dev/null -w '%{http_code}' -X OPTIONS $B/api/me)" "204" "preflight answered"
ok "$(curl -s -D - -o /dev/null -X OPTIONS $B/api/me | grep -ci '^access-control-allow-headers: Authorization, Content-Type')" "1" "preflight allows the token header"
ok "$(curl -s -D - -o /dev/null $B/api/regions | grep -ci '^access-control-allow-origin: \*')" "1" "answers allow any origin"

echo "business names (023_business_names.sql): made up, never OpenStreetMap's; owners rename theirs"
NT=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"namer","password":"namer-password"}' | jq -r .token)
NID=$(curl -s $B/api/me -H "Authorization: Bearer $NT" | jq .id)
PSQL "UPDATE players SET cash = 10000000, level = 12 WHERE id = $NID; UPDATE properties SET owner_player_id = NULL, lien = false, bills_owed = 0 WHERE id = 1" >/dev/null
ok "$(PSQL "SELECT count(*) FROM properties WHERE name ILIKE '%test diner%' OR name ILIKE '%boulangerie%'")" "0" "no OpenStreetMap name is kept"
ok "$(curl -s $B/api/properties/1 | jq -r .name)" "Silver Ladle Diner" "a restaurant has a made-up name"
ok "$(curl -s $B/api/properties/2 | jq -r .name)" "null" "a house has none (shown by address)"
PSQL "UPDATE properties SET name = 'Real Brand Burgers' WHERE id = 1" >/dev/null
ok "$(PSQL "SELECT name FROM properties WHERE id = 1")" "Silver Ladle Diner" "an importer's name is not taken"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"Mine Now"}')" "403" "only the owner renames"
curl -s -o /dev/null -XPOST $B/api/properties/1/buy -H "$J" -H "Authorization: Bearer $NT" -d '{}'
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"x"}')" "400" "too short a name refused"
ok "$(curl -s -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"visit www.spam.example"}' | jq -r .error)" "choose another name" "a link refused"
ok "$(curl -s -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"<b>Bold</b>"}' | jq -r .error)" "use letters, digits, spaces and & ' . , - only" "markup refused"
ok "$(curl -s -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"Shithole Grill"}' | jq -r .error)" "choose another name" "a blocked word refused"
ok "$(curl -s -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"  Namer'"'"'s   Noodle House "}' | jq -c .)" '{"ok":true}' "the owner names their restaurant"
ok "$(curl -s $B/api/properties/1 | jq -r .name)" "Namer's Noodle House" "everyone sees the new name, spaces tidied"
ok "$(curl -s "$B/api/search?q=namer" | jq -r '[.[] | select(.kind == "property")][0].label')" "Namer's Noodle House" "and can search for it"
ok "$(curl -s -XPOST $B/api/properties/1/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"Another One"}' | jq -r .error)" "you renamed it a moment ago; try again later" "renaming again waits (names.cooldown_minutes)"
curl -s -o /dev/null -XPOST $B/api/properties/1/sell -H "$J" -H "Authorization: Bearer $NT" -d '{}'
ok "$(curl -s $B/api/properties/1 | jq -r .name)" "Silver Ladle Diner" "sold: the made-up name comes back"
PSQL "UPDATE properties SET owner_player_id = $NID WHERE id = 2" >/dev/null
ok "$(curl -s -XPOST $B/api/properties/2/name -H "$J" -H "Authorization: Bearer $NT" -d '{"name":"My House"}' | jq -r .error)" "homes and empty lots have no business name" "a home cannot be named"
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id IN (1, 2)" >/dev/null

echo "street life, phase 2 (025_street_interactions.sql): people, errands, pickpocket and mugging challenges"
ST=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"streeter","password":"streeter-pass"}' | jq -r .token); SA="Authorization: Bearer $ST"
SID=$(curl -s $B/api/me -H "$SA" | jq .id)
PSQL "UPDATE players SET cash = 5000 WHERE id = $SID" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$SA" -d '{"lon":-79.3852,"lat":43.6498}'
TILE=$(python3 -c "
import math
lon,lat=-79.3850,43.6498; n=2**17
print(f'{int((lon+180)/360*n)}/{int((1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n)}')")
WIN() { python3 -c "import time; print(int(time.time() // 30))"; }
PED="$TILE/L0"
st() { curl -sS -XPOST "$B/api/street/$1" -H "$J" -H "$SA" -d "$2"; }
# errand games (030): play one as a person (good, bad) or a script (quick); errand_finish waits until the claimed time
errand_solve() {
    local extra=""
    case $(echo "$2" | jq -r .game) in
        pipes) extra=$(PSQL "SELECT params->'sol' FROM errand_games WHERE id = '$(echo "$2" | jq -r .id)'") ;;
        sort) extra=$(PSQL "SELECT jsonb_object_agg(word, kind) FROM errand_words WHERE kind <> 'item'") ;;
    esac
    echo "$2" | python3 tests/errand_solve.py "$1" "$extra"
}
errand_finish() {
    sleep "$(python3 -c "print(max(0, ($(echo "$2" | jq .lastMs) - $(echo "$1" | jq .elapsedMs) - 1000) / 1000))")"
    st errand/finish "$(echo "$2" | jq -c --arg id "$(echo "$1" | jq -r .id)" '.answer + {id: $id}')"
}
act() { st act "{\"ped\":\"$PED\",\"at\":[-79.3850,43.6498],\"name\":\"Ada Branby\",\"mood\":\"happy\",\"action\":\"$1\"${2:-}}"; }
# (108: a player deals with at most street.peds_per_window different people an hour; this file meets many more)
PSQL "UPDATE settings SET value = '0' WHERE key = 'street.ped_cooldown_s'; UPDATE settings SET value = '1000' WHERE key = 'street.peds_per_window'" >/dev/null
# a person's name and mood are the server's (108: street_name_of, street_mood_of), whatever the page says
PEDNAME=$(PSQL "SELECT street_name_of('$PED')")
# someone who will hire (not angry or drunk: 025's street_hire), a passer-by numbered $1 or later in this window
hirer() { PSQL "SELECT i FROM generate_series($1, 40) i WHERE street_mood_of('$TILE/$(WIN)/' || i) NOT IN ('angry', 'drunk') ORDER BY i LIMIT 1"; }
R=$(act talk); echo "$R" | keep StreetReply
ok "$(echo "$R" | jq -c '[.action, .contact.name, .contact.rel, (.line | length > 3)]')" "[\"talk\",\"$PEDNAME\",1,true]" "talk to a local: a line, and they remember you"
ok "$(st act "{\"ped\":\"$TILE/$(WIN)/2\",\"at\":[-79.3830,43.6498],\"action\":\"talk\"}" | jq -r .error)" "walk closer: you have to be within 30 m" "only in person (within street.reach_m)"
ok "$(st act "{\"ped\":\"$TILE/12/2\",\"at\":[-79.3850,43.6498],\"action\":\"talk\"}" | jq -r .error)" "they have gone on their way" "a passer-by from long ago is gone"
OLDW=$(( $(WIN) - 10 ))
ok "$(st act "{\"ped\":\"$TILE/$OLDW/1\",\"at\":[-79.3850,43.6498],\"name\":\"Kit Calder\",\"mood\":\"busy\",\"action\":\"talk\"}" | jq -r .action)" "talk" "someone out for 5 minutes can still be talked to (026, street.ped_max_age_s)"
ok "$(st act "{\"ped\":\"not-a-person\",\"at\":[-79.3850,43.6498],\"action\":\"talk\"}" | jq -r .error)" "who is that?" "a made-up id is refused"
ok "$(st act "{\"ped\":\"$PED\",\"at\":[-79.3850,43.6501],\"action\":\"talk\"}" | jq -r .error)" "nobody walks there" "nobody stands off the street"
ok "$(st act "{\"ped\":\"1/1/L0\",\"at\":[-79.3850,43.6498],\"action\":\"talk\"}" | jq -r .error)" "they are not there" "a person from another tile is not here"
R=$(act directions ',"to":"food"')
ok "$(echo "$R" | jq -c '[.place.label, .place.kind]')" '["Silver Ladle Diner","restaurant"]' "directions to food: the nearest restaurant, to show the route"
ok "$(act give ',"amount":3' | jq -r .error)" 'give between $5 and $500' "a gift too small"
R=$(act give ',"amount":50'); echo "$R" | keep StreetReply
ok "$(echo "$R" | jq -c '[.cash, .reputation, .contact.rel, .contact.mood]')" '[4950,1,3,"happy"]' "give \$50: cash, +1 reputation, a happier friend"
ok "$(act give ',"amount":50' | jq -c '[.reputation]')" '[1]' "reputation from the same person once a day"
ok "$(act compliment | jq -c '[.contact.rel, .contact.mood]')" '[6,"happy"]' "a compliment"
R=$(act recruit); ok "$(echo "$R" | jq -c '[.contact.recruited]')" '[true]' "someone who likes you can be recruited"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '1' ELSE '20' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null   # the fixture is small
R=$(act hire); echo "$R" | keep StreetReply
ok "$(echo "$R" | jq -c '[(.task.pay > 0), (.task.label | length > 2)]')" '[true,true]' "some people have an errand: a place and pay"
ok "$(st deliver '{}' | jq -r .error)" "you are not there yet" "an errand is done in person"
PSQL "UPDATE players SET loc = (SELECT dest FROM street_tasks WHERE player_id = $SID AND done_at IS NULL) WHERE id = $SID" >/dev/null
PAY=$(echo "$R" | jq .task.pay); C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
# 030: at the place, the errand's game begins; played well, it is done and paid in full
G=$(st deliver '{}'); echo "$G" | keep ErrandGame
ok "$(echo "$G" | jq -c '[(.id | length), .pay, (.timeMs > 0)]')" "[36,$PAY,true]" "at the place: the errand's game begins (030)"
R=$(errand_finish "$G" "$(errand_solve good "$G")"); echo "$R" | keep ErrandResult
ok "$(echo "$R" | jq -c '[.success, .score, .pay]')" "[true,1,$PAY]" "played well: errand done"
ok "$(curl -s $B/api/me -H "$SA" | jq .cash)" "$((C0 + PAY))" "and paid"
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$SA" -d '{"lon":-79.3852,"lat":43.6498}'
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = $SID; UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '0.2' ELSE '150' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null
R=$(act insult); ok "$(echo "$R" | jq -c '[.contact.mood, .contact.rel]')" '["angry",7]' "an insult: angry, and they like you less (6 + 3 for a perfect errand, - 2)"
R=$(curl -s $B/api/street/status -H "$SA"); echo "$R" | keep StreetStatus
ok "$(echo "$R" | jq -c '[.contacts[0].name, .contacts[0].recruited, .skill]')" "[\"$PEDNAME\",true,0]" "status: the people you know"

echo "errand mini-games (030_errand_games.sql): issued and checked by the server, pay by difficulty and score"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '1' ELSE '20' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null
errand() {   # a new errand of kind $1 from a new passer-by, with the player at its place; prints the game
    EN=$(hirer $(( $(cat "$CT/errand_n" 2>/dev/null || echo 0) + 1 ))); echo $EN > "$CT/errand_n"
    curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$SA" -d '{"lon":-79.3852,"lat":43.6498}'
    PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = $SID" >/dev/null
    st act "{\"ped\":\"$TILE/$(WIN)/$EN\",\"at\":[-79.3850,43.6498],\"name\":\"Errand Giver\",\"mood\":\"happy\",\"action\":\"hire\"}" >/dev/null
    PSQL "UPDATE street_tasks SET kind = '$1', difficulty = ${2:-0.5} WHERE player_id = $SID AND done_at IS NULL;
          UPDATE players SET loc = (SELECT dest FROM street_tasks WHERE player_id = $SID AND done_at IS NULL) WHERE id = $SID" >/dev/null
    st errand/start '{}'
}
for K in delivery shopping fixit dogwalk paperwork moving; do
    G=$(errand $K); echo "$G" | keep ErrandGame
    TP=$(PSQL "SELECT pay FROM street_tasks WHERE player_id = $SID AND done_at IS NULL")
    C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
    R=$(errand_finish "$G" "$(errand_solve good "$G")"); echo "$R" | keep ErrandResult
    ok "$(echo "$R" | jq -c '[.game, .success, .score, .pay]')" "[\"$(echo "$G" | jq -r .game)\",true,1,$TP]" "$K: the $(echo "$G" | jq -r .game) game played well pays in full"
    ok "$(curl -s $B/api/me -H "$SA" | jq .cash)" "$((C0 + TP))" "$K: the pay is in your cash"
done
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $SID AND kind = 'errand'")" "7" "errand pay is earned money in the ledger (kind errand)"
ok "$(PSQL "SELECT errand_skill FROM players WHERE id = $SID")" "7" "each errand done well is practice"
ok "$(echo "$G" | jq -c '[.parcels, .shelf, .pipes, .sort, (.timing.rounds | length > 3)]')" '[null,null,null,null,true]' "a game is sent under its own key only"
G=$(errand fixit); ok "$(echo "$G" | jq -c '[(.pipes | has("sol")), (.pipes.pieces | length) == (.pipes.n * .pipes.n)]')" '[false,true]' "the pipe's solution stays on the server"
ok "$(errand_finish "$G" "$(errand_solve bad "$G")" | jq -c '[.success, .pay]')" '[false,0]' "a pipe that does not get through: no pay"
G=$(errand paperwork 0.4); ok "$(echo "$G" | jq -c '[(.sort.papers[0] | type), (.sort.trays | length)]')" '["string",3]' "the papers' trays stay on the server (3 trays at medium)"
EP=$(PSQL "SELECT ped FROM street_tasks WHERE player_id = $SID ORDER BY id DESC LIMIT 1")
REL0=$(PSQL "SELECT rel FROM street_contacts WHERE player_id = $SID AND ped = '$EP'")
R=$(errand_finish "$G" "$(errand_solve bad "$G")")
ok "$(echo "$R" | jq -c '[.success, .score, .pay]')" '[false,0,0]' "papers in the wrong trays: a fail, no pay"
ok "$(PSQL "SELECT rel - $REL0 || ' ' || (SELECT mood FROM street_peds WHERE ped = '$EP') FROM street_contacts WHERE player_id = $SID AND ped = '$EP'")" "-2 angry" "a failed errand annoys the person"
ok "$(errand_finish "$G" "$(errand_solve good "$G")" | jq -r .error)" "that errand is over" "a game is answered once (a replay is refused)"
G=$(errand delivery 0.0)
ok "$(echo "$G" | jq -c '[(.parcels | length), (.parcels[0].doors | length), .level]')" '[3,4,"easy"]' "easy: 3 parcels, 4 doors"
PSQL "UPDATE street_tasks SET done_at = now() WHERE player_id = $SID AND done_at IS NULL" >/dev/null
G=$(errand delivery 1.0)
ok "$(echo "$G" | jq -c '[(.parcels | length), (.parcels[0].doors | length), .level]')" '[5,8,"hard"]' "hard: 5 parcels, 8 look-alike doors"
G3=$(st errand/start '{}'); ok "$(echo "$G3" | jq -c "[.id == $(echo "$G" | jq .id), .elapsedMs >= 0]")" '[true,true]' "asked again, the same game goes on"
PSQL "UPDATE errand_games SET expires_at = now() - interval '1 s' WHERE id = $(echo "$G" | jq .id | tr '"' "'")" >/dev/null
R=$(st errand/start '{}'); echo "$R" | keep ErrandGame
ok "$(echo "$R" | jq -c '[.result.success, .result.pay, .result.line]')" '[false,0,"You walked off halfway. They found someone else, and they are not happy."]' "a game left to run out is a fail"
ok "$(PSQL "SELECT outcome FROM street_tasks WHERE player_id = $SID ORDER BY id DESC LIMIT 1")" "failed" "and the errand is over"
G=$(errand shopping)
R=$(st errand/finish "$(echo "$G" | jq -c '{id, picks: [{item: 0, t: 300}]}')")
ok "$(echo "$R" | jq -c '[.success, .line]')" '[false,"That was not a real try. They did it themselves."]' "picking from the shelf before it is shown: impossible, refused"
B0=$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $SID AND kind = 'BotTiming' AND detail LIKE 'errand timing%'")
G=$(errand dogwalk)
R=$(errand_finish "$G" "$(errand_solve quick "$G")")
ok "$(echo "$R" | jq -c '[.success, .pay]')" '[false,0]' "taps a few ms after each cue: a script, refused, no pay"
ok "$(PSQL "SELECT count(*) > $B0 FROM ac_evidence WHERE player_id = $SID AND kind = 'BotTiming' AND detail LIKE 'errand timing%'")" "t" "... and noted for anti-cheat (BotTiming)"
G=$(errand delivery)
R=$(st errand/finish "$(echo "$G" | jq -c '{id, picks: [.parcels | to_entries[] | {door: 0, t: ((.key + 1) * 9000)}]}')")
ok "$(echo "$R" | jq -r .line)" "That was not a real try. They did it themselves." "claiming more time than really passed is refused"
PSQL "UPDATE settings SET value = CASE key WHEN 'errand.parcels.round_ms' THEN '300' ELSE '100' END WHERE key IN ('errand.parcels.round_ms', 'street.challenge_grace_ms')" >/dev/null
G=$(errand delivery); sleep 1.5
ok "$(st errand/finish "$(echo "$G" | jq -c '{id, picks: []}')" | jq -c '[.success, .pay]')" '[false,0]' "too late: a fail"
PSQL "UPDATE settings SET value = CASE key WHEN 'errand.parcels.round_ms' THEN '5000' ELSE '2500' END WHERE key IN ('errand.parcels.round_ms', 'street.challenge_grace_ms')" >/dev/null
G=$(errand shopping 0.2); S=$(errand_solve good "$G" | jq -c '.answer.picks |= .[0:2]')   # half the list right
R=$(errand_finish "$G" "$S"); TP=$(PSQL "SELECT pay FROM street_tasks WHERE player_id = $SID ORDER BY id DESC LIMIT 1")
ok "$(echo "$R" | jq -c "[.success, .score, .pay]")" "[true,0.5,$(python3 -c "print(int($TP * 0.75 + 0.5))")]" "half the list right passes with part of the pay (0.5 + 0.5 × score)"
ok "$(curl -s -XPOST $B/api/street/errand/start -H "$J" -H "Authorization: Bearer $(curl -s -XPOST $B/api/guest | jq -r .token)" -d '{}' | jq -r .error)" "you have no errand to finish" "no errand, no game"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '0.2' ELSE '150' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = $SID" >/dev/null   # back by the street
# the script-timing checks above raised streeter's OkayGuard risk on purpose; put it back so later sections are not
# rate-limited by it (their own checks add evidence of their own)
PSQL "UPDATE ac_risk SET risk = 0, action = 'None' WHERE player_id = $SID" >/dev/null

echo "the phone (031_phone.sql, 033_phone_items.sql): models, a phone shop, battery and charging, apps by phone, lost and broken, an inventory item"
# a phone shop (029's places) on the fixture's shop building, open all day for the test
PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'phone', 4, 'Handset Line', centroid, 'test' FROM properties WHERE id = 4
      ON CONFLICT (property_id) DO UPDATE SET kind = 'phone'; UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'phone'" >/dev/null
PH=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"caller","password":"caller-pass1"}' | jq -r .token); PA="Authorization: Bearer $PH"
PID=$(curl -s $B/api/me -H "$PA" | jq .id)
ph() { curl -sS -XPOST "$B/api/phone/$1" -H "$J" -H "$PA" -d "$2"; }
at() { PSQL "UPDATE players SET loc = (SELECT centroid FROM properties WHERE id = $1) WHERE id = $PID" >/dev/null; }
R=$(curl -s $B/api/phone/status -H "$PA"); echo "$R" | keep PhoneStatus
ok "$(echo "$R" | jq -c '[.phone, [.models[] | .tier], [.models[] | .apps | length], (.models[0].price < .models[3].price)]')" '[null,[1,2,3,4],[2,4,8,11],true]' "no phone at first; four models, more apps each tier"
ok "$(echo "$R" | jq -c '[.models[] | .apps] | [.[0] - .[1], .[1] - .[2], .[2] - .[3]] | map(length)')" '[0,0,0]' "each tier keeps the apps of the one below"
ok "$(curl -s $B/api/phone/status | jq -r .error)" "sign in first" "not without signing in"
PSQL "UPDATE players SET cash = 5000, loc = NULL WHERE id = $PID" >/dev/null
ok "$(ph buy '{"tier":1}' | jq -r .error)" "go to a phone shop first (find one with the places button)" "phones are bought in person"
at 1; ok "$(ph buy '{"tier":1}' | jq -r .error)" "go to a phone shop first (find one with the places button)" "only at a phone shop"
at 4; R=$(ph buy '{"tier":1}'); echo "$R" | keep PhoneBought
ok "$(echo "$R" | jq -c '[.phone.name, .phone.apps, .paid, .cash, (.phone.number | test("^555-[0-9]{4}$"))]')" '["Clamby Flip",["calls","texts"],60,4940,true]' "a flip phone: calls and texts, paid in cash"
ok "$(PSQL "SELECT kind || ' ' || amount FROM ledger WHERE player_id = $PID ORDER BY id DESC LIMIT 1")" "phone -60" "in the ledger"
ok "$(ph app '{"app":"map"}' | jq -r .error)" "the Clamby Flip has no map app: a better phone does" "a flip phone has no map"
R=$(ph app '{"app":"texts"}'); echo "$R" | keep PhoneReply
ok "$(echo "$R" | jq -c '[.items[0].title, (.items[0].sub | startswith("Welcome! Your number is"))]')" '["Network",true]' "a welcome text with the number"
R=$(ph app '{"app":"calls"}'); ok "$(echo "$R" | jq -c '[.items[] | .id]')" '["police","taxi"]' "calls: the police and a taxi"
ok "$(ph app '{"app":"calls","do":"call","to":"police"}' | jq -r .line)" '"Police, non-emergency. Thanks for calling. Keep your eyes open out there."' "call the police"
PSQL "UPDATE players SET wanted = 2, wanted_at = now() WHERE id = $PID" >/dev/null
ok "$(ph app '{"app":"calls","do":"call","to":"police"}' | jq -r .line | grep -c "2 stars")" "1" "a wanted caller is recognised"
PSQL "UPDATE players SET wanted = 0 WHERE id = $PID" >/dev/null
ok "$(ph app '{"app":"calls","do":"call","to":"taxi"}' | jq -r .line)" '"City cabs. Sorry, no cars running in your part of town yet."' "a taxi (none running yet)"
B1=$(PSQL "SELECT battery FROM player_phones WHERE player_id = $PID AND state = 'held'")
ok "$(python3 -c "print(76.9 < $B1 < 77.01)")" "True" "calls use the battery (1 % a call)"
ok "$(PSQL "SELECT i.kind || ' ' || (i.meta->>'phone' = p.id::text) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id JOIN player_phones p ON p.player_id = $PID AND p.state = 'held' WHERE v.player_id = $PID AND i.kind LIKE 'phone%'")" "phone_1 true" "the phone is a thing in your pockets (033)"
ok "$(curl -s $B/api/inv/me -H "$PA" | jq -c '[.me.weightG]')" "[$(PSQL "SELECT 110 + sum(k.weight_g) + coalesce(ceil(sum(i.qty) FILTER (WHERE i.kind IN ('cash', 'dirty_cash')) / 100.0), 0)::int FROM inv_items i JOIN inventories v ON v.id = i.inventory_id JOIN item_kinds k ON k.code = i.kind WHERE v.player_id = $PID AND i.kind NOT LIKE 'phone%'")]" "and it weighs something"
ok "$(ph buy '{"tier":1}' | jq -r .error)" "you already have that phone" "the same phone twice"
R=$(ph buy '{"tier":3}')
ok "$(echo "$R" | jq -c '[.phone.name, .credit, .paid, (.phone.apps | index("bank") != null)]')" '["Slabbit S",15,635,true]' "upgrade: part exchange for the old one (25 % of \$60), the number kept"
ok "$(PSQL "SELECT string_agg(state, ',' ORDER BY id) || ' ' || count(DISTINCT number) FROM player_phones WHERE player_id = $PID")" "traded,held 1" "the old phone is traded in"
ok "$(PSQL "SELECT string_agg(i.kind, ',') FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $PID AND i.kind LIKE 'phone%'")" "phone_3" "and leaves your pockets; the new one is in them"
R=$(ph app '{"app":"bank"}'); ok "$(echo "$R" | jq -c '[.line, .items[0].title, .items[0].value]')" '["Balance: $4305","Phone","-$635"]' "the bank app: balance and payments"
ok "$(ph app '{"app":"notes","do":"add","text":"Buy the <b>corner</b> shop"}' | jq -c '[.items[0].title]')" '["Buy the bcorner/b shop"]' "notes: written, markup dropped"
NID=$(ph app '{"app":"notes"}' | jq -r .items[0].id)
ok "$(ph app "{\"app\":\"notes\",\"do\":\"delete\",\"id\":$NID}" | jq -c .items)" "[]" "and deleted"
PSQL "UPDATE players SET home_property_id = 2 WHERE id = $PID" >/dev/null
R=$(ph app '{"app":"map"}'); ok "$(echo "$R" | jq -c '[.places[] | .id]')" '["me","home"]' "the map: where you are and home"
at 2; ok "$(ph app '{"app":"jobs"}' | jq -c '[.items[0].value, (.items | length > 1)]')" '["$110",true]' "jobs nearby: pay and where"
ok "$(ph app '{"app":"market"}' | jq -r .error)" "the Slabbit S has no market app: a better phone does" "no market on an early smartphone"
PSQL "UPDATE player_phones SET battery = 0.2 WHERE player_id = $PID AND state = 'held'" >/dev/null
ph app '{"app":"jobs"}' >/dev/null
R=$(ph app '{"app":"bank"}'); ok "$(echo "$R" | jq -r .error)" "the battery is dead: charge it at home" "a dead battery: nothing works"
ok "$(curl -s $B/api/phone/status -H "$PA" | jq -c '[.phone.battery, .phone.apps]')" '[0,[]]' "and no apps show"
at 1; ok "$(ph charge '{"property":1}' | jq -r .error)" "charge it at home or at a place you own" "charging only at home or at your own place"
ok "$(ph charge '{}' | jq -r .error)" "go home (or to a place you own) to charge it" "no home here to charge it"
at 2; R=$(ph charge '{}'); echo "$R" | keep PhoneCharged
ok "$(echo "$R" | jq -c '[.phone.charging]')" '[true]' "on the charger at home"
PSQL "UPDATE player_phones SET battery_at = now() - interval '10 minutes', charging_since = now() - interval '10 minutes' WHERE player_id = $PID AND state = 'held'" >/dev/null
ok "$(curl -s $B/api/phone/status -H "$PA" | jq -c '[.phone.battery, .phone.charging]')" '[16,true]' "10 minutes on the charger: +16 % (1.6 % a minute)"
PSQL "INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, status, idem_key)
      SELECT $PID, 'walk', ST_MakeLine(centroid, centroid), 1, centroid, centroid, 'x', now() - interval '5 minutes', now() - interval '4 minutes', 'arrived', 'phone-test'
      FROM properties WHERE id = 2;
      UPDATE player_phones SET battery = 0, battery_at = now() - interval '10 minutes', charging_since = now() - interval '10 minutes' WHERE player_id = $PID AND state = 'held'" >/dev/null
ok "$(curl -s $B/api/phone/status -H "$PA" | jq -c '[.phone.battery, .phone.charging]')" '[7.7,false]' "walking off ends the charge: 5 minutes charged, then 5 running down"
PSQL "UPDATE player_phones SET battery = 50, battery_at = now() - interval '2 hours' WHERE player_id = $PID AND state = 'held'" >/dev/null
ok "$(curl -s $B/api/phone/status -H "$PA" | jq .phone.battery)" "43" "off the charger it runs down (3.5 % an hour)"
R=$(curl -s -XPOST $B/api/phone/unplug -H "$J" -H "$PA" -d '{}'); echo "$R" | keep PhoneStatus
PSQL "UPDATE settings SET value = '1' WHERE key = 'phone.lose_chance'" >/dev/null
ok "$(PSQL "SELECT phone_knock($PID, 'run')")" "You dropped your phone running away." "running from a failed crime can lose it"
R=$(curl -s $B/api/phone/status -H "$PA"); echo "$R" | keep PhoneStatus
ok "$(echo "$R" | jq -c '[.phone, .gone]')" '[null,"Dropped while running away."]' "gone: no phone, and why"
ok "$(ph app '{"app":"calls"}' | jq -r .error)" "you have no phone: buy one at a phone shop" "no phone, no calls"
PSQL "UPDATE settings SET value = '0.08' WHERE key = 'phone.lose_chance'; UPDATE settings SET value = '1' WHERE key = 'phone.drop_chance'; UPDATE players SET cash = 5000 WHERE id = $PID" >/dev/null
at 4; ok "$(ph buy '{"tier":4}' | jq -c '[.phone.name, .credit, .paid, (.phone.apps | length)]')" '["Glimmer Pro",0,1600,11]' "a new modern phone (nothing to trade in)"
ok "$(ph app '{"app":"news"}' | jq -r '.items | length > 0')" "true" "news"
ok "$(ph app '{"app":"camera"}' | jq -c '[.line, (.places[0].id)]')" '["Click.","me"]' "the camera"
ok "$(PSQL "SELECT phone_knock($PID, 'drop') || ' ' || phone_knock($PID, 'drop') || ' ' || phone_knock($PID, 'drop') || ' ' || phone_knock($PID, 'drop')")" "Your phone got knocked about. Your phone got knocked about. Your phone got knocked about. Your phone smashed: get it repaired at a phone shop." "dropped four times: broken"
ok "$(ph app '{"app":"news"}' | jq -r .error)" "the screen is smashed: get it repaired at a phone shop" "a broken phone does nothing"
at 2; ok "$(ph repair '{}' | jq -r .error)" "go to a phone shop first (find one with the places button)" "repairs at a phone shop"
at 4; R=$(ph repair '{}'); echo "$R" | keep PhoneBought
ok "$(echo "$R" | jq -c '[.phone.state, .phone.condition, .paid]')" '["held",100,560]' "repaired at a shop: 35 % of the price for a wreck"
PSQL "UPDATE settings SET value = '0.3' WHERE key = 'phone.drop_chance'" >/dev/null
# an errand giver texts the details, and can be called for more time
PSQL "UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '1' ELSE '20' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$PA" -d '{"lon":-79.3852,"lat":43.6498}'
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = $PID" >/dev/null
MO=$(hirer 30); MONAME=$(PSQL "SELECT street_name_of('$TILE/$(WIN)/$MO')")
curl -s -o /dev/null -XPOST "$B/api/street/act" -H "$J" -H "$PA" -d "{\"ped\":\"$TILE/$(WIN)/$MO\",\"at\":[-79.3850,43.6498],\"action\":\"hire\"}"
R=$(ph app '{"app":"texts"}'); ok "$(echo "$R" | jq -c --arg n "$MONAME" '[.items[0].title == $n, (.items[0].sub | startswith("It'"'"'s " + $n + ". The place is"))]')" '[true,true]' "the errand giver texts the details"
R=$(ph app '{"app":"calls"}'); ok "$(echo "$R" | jq -c --arg n "$MONAME" '[.items[2].title == $n, .items[2].value]')" '[true,"errand"]' "and can be called"
E0=$(PSQL "SELECT expires_at FROM street_tasks WHERE player_id = $PID AND done_at IS NULL")
ok "$(ph app "{\"app\":\"calls\",\"do\":\"more_time\",\"to\":\"$TILE/$(WIN)/$MO\"}" | jq -r .line)" '"Fine, 5 more minutes. Don'"'"'t let me down."' "ask for more time ..."
ok "$(PSQL "SELECT round(extract(epoch FROM expires_at - '$E0'::timestamptz)) FROM street_tasks WHERE player_id = $PID AND done_at IS NULL")" "300" "... 5 minutes more"
ok "$(ph app "{\"app\":\"calls\",\"do\":\"more_time\",\"to\":\"$TILE/$(WIN)/$MO\"}" | jq -r .line)" '"I already gave you more time. Hurry up!"' "once an errand"
ok "$(ph app "{\"app\":\"texts\",\"do\":\"send\",\"to\":\"$TILE/$(WIN)/$MO\",\"say\":\"omw\"}" | jq -c '[.items[0].sub, .items[1].title]')" "[\"Great, see you soon.\",\"To $MONAME\"]" "text someone you know: they answer"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.hire_share' THEN '0.2' ELSE '150' END WHERE key IN ('street.hire_share', 'street.task_min_m')" >/dev/null
# the phone as a thing: dropped it does nothing, picked up it works, found by someone with none it becomes theirs
at 4
SLOT=$(PSQL "SELECT i.slot FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $PID AND i.kind LIKE 'phone%'")
curl -s -o /dev/null -XPOST $B/api/inv/drop -H "$J" -H "$PA" -d "{\"slot\":$SLOT}"
ok "$(ph app '{"app":"news"}' | jq -r .error)" "your phone is not on you: it is not in your pockets" "dropped on the ground, it does nothing"
ok "$(curl -s $B/api/phone/status -H "$PA" | jq -c '[.phone.state, .phone.apps]')" '["away",[]]' "and shows as not on you"
GID=$(PSQL "SELECT inventory_id FROM inv_items WHERE kind LIKE 'phone%' AND meta->>'phone' = (SELECT id::text FROM player_phones WHERE player_id = $PID AND state = 'held')")
curl -s -o /dev/null -XPOST $B/api/inv/take -H "$J" -H "$PA" -d "{\"inv\":$GID}"
ok "$(ph app '{"app":"news"}' | jq -r '.phone.state')" "held" "picked up again, it works"
curl -s -o /dev/null -XPOST $B/api/inv/drop -H "$J" -H "$PA" -d "{\"slot\":$SLOT}"
FT=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"finder","password":"finder-pass1"}' | jq -r .token)
FID=$(curl -s $B/api/me -H "Authorization: Bearer $FT" | jq .id)
PSQL "UPDATE players SET loc = (SELECT loc FROM players WHERE id = $PID) WHERE id = $FID" >/dev/null
curl -s -o /dev/null -XPOST $B/api/inv/take -H "$J" -H "Authorization: Bearer $FT" -d "{\"inv\":$GID}"
ok "$(curl -s $B/api/phone/status -H "Authorization: Bearer $FT" | jq -c '[.phone.name, .phone.state]')" '["Glimmer Pro","held"]' "someone with no phone who picks one up makes it theirs"
ok "$(curl -s $B/api/phone/status -H "$PA" | jq -c '.phone')" "null" "and it is no longer the first owner's"
PSQL "UPDATE players SET cash = 5000 WHERE id = $PID" >/dev/null
INV=$(PSQL "SELECT id FROM inventories WHERE player_id = $PID")
# every free cell of the grid (067)
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT $INV, q.off + g, 'energy_bar', 1 FROM inv_sections($INV) q, generate_series(0, q.cols * q.nrows - 1) g
      WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = $INV AND i.slot = q.off + g)" >/dev/null
ok "$(ph buy '{"tier":1}' | jq -r .error)" "no room in your pockets for a phone: make some first" "full pockets: no phone bought ..."
ok "$(curl -s $B/api/me -H "$PA" | jq .cash)" "5000" "... and nothing paid"
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV AND kind = 'energy_bar'" >/dev/null
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname LIKE 'phone%' AND c.relkind = 'r' AND NOT c.relrowsecurity")" "0" "phone tables have row level security"
PSQL "DELETE FROM venues WHERE property_id = 4 AND tile = 'test'; UPDATE venue_kinds SET opens = 10, closes = 20 WHERE code = 'phone'" >/dev/null

echo "friends and parties (035_friends.sql, 037_party.sql)"
mk() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-pass-1\"}" | jq -r .token; }
TA1=$(mk amigo1); TA2=$(mk amigo2); TA3=$(mk amigo3)
A1="Authorization: Bearer $TA1"; A2="Authorization: Bearer $TA2"; A3="Authorization: Bearer $TA3"
I1=$(curl -s $B/api/me -H "$A1" | jq .id); I2=$(curl -s $B/api/me -H "$A2" | jq .id); I3=$(curl -s $B/api/me -H "$A3" | jq .id)
fr() { curl -sS -XPOST "$B/api/friends/$2" -H "$J" -H "$1" -d "$3"; }
pt() { curl -sS -XPOST "$B/api/party/$2" -H "$J" -H "$1" -d "$3"; }
R=$(fr "$A1" request '{"name":"AMIGO2"}'); echo "$R" | keep FriendsList
ok "$(echo "$R" | jq -c '[.line, [.outgoing[].name]]')" '["Friend request sent to amigo2.",["amigo2"]]' "a friend request by name (any case)"
ok "$(fr "$A1" request '{"name":"amigo2"}' | jq -r .error)" "you already asked them" "asked once"
ok "$(fr "$A1" request '{"name":"nobody-at-all"}' | jq -r .error)" "nobody by that name" "an unknown name"
ok "$(fr "$A1" request '{"name":"amigo1"}' | jq -r .error)" "that is you" "not yourself"
GT=$(curl -s -XPOST $B/api/guest | jq -r .token)
ok "$(fr "Authorization: Bearer $GT" request '{"name":"amigo1"}' | jq -r .error)" "Create an account to add friends" "guests cannot use friends"
GN=$(curl -s $B/api/me -H "Authorization: Bearer $GT" | jq -r .username)
ok "$(fr "$A1" request "{\"name\":\"$GN\"}" | jq -r .error)" "$GN is a guest: they need an account first" "nor be asked"
ok "$(curl -s $B/api/friends/list -H "$A2" | jq -c '[.incoming[].name]')" '["amigo1"]' "the other sees the request"
R=$(fr "$A2" accept "{\"id\":$I1}"); ok "$(echo "$R" | jq -c '[.line, [.friends[].name], .friends[0].online]')" '["You and amigo1 are friends now.",["amigo1"],true]' "accepted: friends, online"
fr "$A3" request '{"name":"amigo2"}' >/dev/null
ok "$(fr "$A2" decline "{\"id\":$I3}" | jq -c '[.line, .incoming]')" '["Request declined.",[]]' "a request declined"
R=$(fr "$A3" request '{"name":"amigo1"}'); R=$(fr "$A1" request '{"name":"amigo3"}')
ok "$(echo "$R" | jq -c '[.line]')" '["You and amigo3 are friends now."]' "asking someone who asked you makes you friends"
ok "$(curl -s $B/api/friends/list -H "$A1" | jq -c '[.friends[].area]')" '[null,null]' "where friends are: hidden unless they share it"
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id IN ($I1, $I2, $I3)" >/dev/null
fr "$A2" privacy '{"shareLocation":true}' >/dev/null
ok "$(curl -s $B/api/friends/list -H "$A1" | jq -r '.friends[] | select(.name == "amigo2") | .area')" "Toronto, Canada" "a friend who shares it: the city they are in"
fr "$A3" request '{"name":"amigo2"}' >/dev/null
R=$(fr "$A1" profile '{"name":"amigo2"}'); echo "$R" | keep FriendProfile
ok "$(echo "$R" | jq -c '[.name, .friend, .mutual, .notoriety, .properties]')" '["amigo2",true,0,"unknown",0]' "a profile card"
fr "$A2" accept "{\"id\":$I3}" >/dev/null
ok "$(fr "$A1" profile '{"name":"amigo2"}' | jq .mutual)" "1" "mutual friends"
# messages
R=$(fr "$A1" send "{\"id\":$I2,\"text\":\"  meet at   the corner  \"}"); echo "$R" | keep FriendThread
ok "$(echo "$R" | jq -c '[.messages[-1].body, .messages[-1].mine, .canSend]')" '["meet at the corner",true,true]' "a message to a friend"
ok "$(fr "$A1" send "{\"id\":$I2,\"text\":\"meet at the corner\"}" | jq -r .error)" "you just said that" "the same twice"
ok "$(fr "$A1" send "{\"id\":$I2,\"text\":\"see www.example.com\"}" | jq -r .error)" "no links, please" "no links"
ok "$(fr "$A1" send "{\"id\":$I2,\"text\":\"what the fuck\"}" | jq -r '.messages[-1].body')" "what the ****" "rude words masked"
ok "$(fr "$A1" send "{\"id\":$I2,\"text\":\"$(printf 'x%.0s' $(seq 301))\"}" | jq -r .error)" "at most 300 characters" "length-limited"
ok "$(curl -s $B/api/friends/list -H "$A2" | jq -c '[.unread, (.friends[] | select(.name == "amigo1") | .unread)]')" '[2,2]' "unread for the other"
ok "$(fr "$A2" messages "{\"id\":$I1}" | jq -c '[(.messages | length), .messages[0].mine]')" '[2,false]' "they read the thread ..."
ok "$(curl -s $B/api/friends/list -H "$A2" | jq .unread)" "0" "... and it is read"
PSQL "UPDATE settings SET value = '3' WHERE key = 'dm.per_minute'" >/dev/null
fr "$A1" send "{\"id\":$I2,\"text\":\"one\"}" >/dev/null
ok "$(fr "$A1" send "{\"id\":$I2,\"text\":\"two\"}" | jq -r .error)" "slow down a little" "rate-limited"
PSQL "UPDATE settings SET value = '10' WHERE key = 'dm.per_minute'" >/dev/null
ok "$(fr "$A1" send "{\"id\":\"$GN\",\"text\":\"hi\"}" | jq -r .error)" "who?" "a message needs a player"
# parties
R=$(pt "$A1" create '{}'); echo "$R" | keep PartyStatus
ok "$(echo "$R" | jq -c '[(.party.leader == '"$I1"'), [.party.members[].name], .party.chat[0].body]')" '[true,["amigo1"],"amigo1 started the party."]' "a party: you lead it"
ok "$(pt "$A1" invite '{"name":"caller"}' | jq -r .error)" "you can only invite your friends" "only friends are invited"
R=$(pt "$A1" invite "{\"id\":$I2}"); ok "$(echo "$R" | jq -c '[.line, [.party.invited[].name]]')" '["Invited amigo2.",["amigo2"]]' "invite a friend"
ok "$(curl -s $B/api/party/status -H "$A2" | jq -c '[.invites[0].from, .invites[0].members]')" '["amigo1",1]' "they see the invite"
PID1=$(echo "$R" | jq .party.id)
ok "$(pt "$A2" accept "{\"party\":$PID1}" | jq -c '[.party.members[].name]')" '["amigo1","amigo2"]' "accepted: in the party"
ok "$(pt "$A2" invite "{\"id\":$I3}" | jq -r .error)" "only the leader invites" "only the leader invites"
pt "$A1" invite "{\"id\":$I3}" >/dev/null
ok "$(pt "$A3" decline "{\"party\":$PID1}" | jq -c '.party')" "null" "an invite declined"
ok "$(curl -s $B/api/party/status -H "$A1" | jq -r '.party.chat[-1].body')" "amigo3 said no." "the party hears it"
R=$(curl -s $B/api/party/status -H "$A2"); ok "$(echo "$R" | jq -c '[.party.members[] | [.name, (.lon != null)]]')" '[["amigo1",true],["amigo2",true]]' "members see where each other are"
ok "$(pt "$A2" chat '{"text":"on my way"}' | jq -c '[.party.chat[-1].name, .party.chat[-1].body, .party.chat[-1].mine]')" '["amigo2","on my way",true]' "party chat"
ok "$(pt "$A1" waypoint '{"lon":-79.384,"lat":43.6501,"label":"The <b>corner</b>"}' | jq -c '[.party.waypoint.label, .party.waypoint.by]')" '["The bcornerb","amigo1"]' "a shared meeting point"
ok "$(curl -s $B/api/party/status -H "$A2" | jq -c '.party.waypoint.lon')" "-79.384" "the others see it"
# giving, in person
PSQL "UPDATE players SET cash = 1000 WHERE id IN ($I1, $I2); UPDATE players SET created_at = now() - interval '30 days' WHERE id IN ($I1, $I2)" >/dev/null
# 081: only money earned can be given, never the starting money
ok "$(PSQL "SELECT earned FROM players WHERE id = $I1")" "0" "the starting money is not counted as earned"
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":10}" | jq -r .error)" "you can only give money you have earned: the money you started with stays yours" "the starting money cannot be given away"
PSQL "SELECT api_credit($I1, 600, 'job', NULL); SELECT money_to_bank($I1, 400, 'income', NULL); SELECT money_to_bank($I1, 900, 'loan', NULL); SELECT api_credit($I1, 50, 'gift_in', NULL); UPDATE players SET cash = 1000 WHERE id = $I1" >/dev/null
ok "$(PSQL "SELECT earned FROM players WHERE id = $I1")" "1000" "wages and income count as earned (cash and bank), a loan and a gift do not"
ok "$(curl -s $B/api/party/status -H "$A1" | jq .giftable)" "1000" "the party says how much may be given"
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":1001}" | jq -r .error)" 'you can only give money you have earned: $1000 more at most (the money you started with stays yours)' "no more than was earned"
PSQL "UPDATE players SET earned = 6000 WHERE id = $I1" >/dev/null
R=$(pt "$A1" give "{\"to\":$I2,\"cash\":250}"); echo "$R" | keep PartyStatus
ok "$(echo "$R" | jq -c '[.line, .cash]')" '["You gave amigo2 $250.",750]' "cash to a party member in person"
ok "$(curl -s $B/api/me -H "$A2" | jq .cash)" "1250" "they have it"
ok "$(PSQL "SELECT count(*) FROM party_gives WHERE from_id = $I1 AND to_id = $I2 AND cash = 250")" "1" "every gift is logged"
ok "$(echo "$R" | jq .giftable)" "5750" "what was given comes off what may be given"
ok "$(PSQL "SELECT earned FROM players WHERE id = $I2")" "0" "money received is not earned: it cannot be passed on"
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":5001}" | jq -r .error)" 'at most $5000 at a time' "capped per gift"
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":800}" | jq -r .error)" "you do not have that much on you" "only what you have"
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3830, 43.6498), 4326) WHERE id = $I2" >/dev/null
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":10}" | jq -r .error)" "hand it over in person: you have to be within 15 m of them" "in person only"
ok "$(pt "$A1" give "{\"to\":$I3,\"cash\":10}" | jq -r .error)" "they are not in your party" "party members only"
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = $I2" >/dev/null
INV1=$(PSQL "SELECT inv_player($I1)"); PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV1, 0, 'watch', 1)" >/dev/null
ok "$(pt "$A1" give "{\"to\":$I2,\"slot\":0}" | jq -r .line)" "You gave amigo2 Wristwatch." "a thing from your pockets"
ok "$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $I2 AND i.kind = 'watch'")" "1" "now in theirs"
PSQL "UPDATE settings SET value = '100' WHERE key = 'give.new_account_flag'; UPDATE players SET created_at = now(), earned = 1000 WHERE id = $I2" >/dev/null
pt "$A2" give "{\"to\":$I1,\"cash\":150}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $I2 AND kind = 'EconomyDelta' AND detail LIKE 'new account gave%'")" "1" "a new account handing out money: noted for anti-cheat"
PSQL "UPDATE settings SET value = '2000' WHERE key = 'give.new_account_flag'; UPDATE settings SET value = '300' WHERE key = 'give.daily_cash'" >/dev/null
ok "$(pt "$A1" give "{\"to\":$I2,\"cash\":100}" | jq -r .error)" 'you can give at most $300 a day' "a daily cap"
PSQL "UPDATE settings SET value = '20000' WHERE key = 'give.daily_cash'" >/dev/null
# leading, kicking, leaving
ok "$(pt "$A1" lead "{\"id\":$I2}" | jq -c '[(.party.leader == '"$I2"')]')" '[true]' "the lead handed over"
ok "$(pt "$A1" kick "{\"id\":$I2}" | jq -r .error)" "only the leader can do that" "only the leader kicks"
ok "$(pt "$A2" kick "{\"id\":$I1}" | jq -c '[.party.members[].name]')" '["amigo2"]' "kicked"
ok "$(pt "$A2" leave '{}' | jq -c .party)" "null" "the last to leave ends it"
ok "$(PSQL "SELECT count(*) FROM parties WHERE id = $PID1")" "0" "and it is gone"
# blocking
fr "$A1" block '{"name":"amigo3"}' >/dev/null
ok "$(fr "$A3" send "{\"id\":$I1,\"text\":\"hey\"}" | jq -r .error)" "you can only message your friends" "a block stops messages"
ok "$(fr "$A3" request '{"name":"amigo1"}' | jq -r .error)" "you cannot add them" "and requests"
ok "$(curl -s $B/api/friends/list -H "$A1" | jq -c '[[.friends[].name], [.blocked[].name]]')" '[["amigo2"],["amigo3"]]' "and the friendship"
ok "$(fr "$A1" unblock '{"name":"amigo3"}' | jq -c '.blocked')" "[]" "unblocked"
ok "$(fr "$A1" remove "{\"id\":$I2}" | jq -c '[.line, .friends]')" '["amigo2 is no longer your friend.",[]]' "a friend removed"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname IN ('friends','friend_requests','player_blocks','direct_messages','parties','party_members','party_invites','party_chat','party_gives') AND c.relrowsecurity")" "9" "row level security on the social tables"

echo "character training (039_training.sql): stats, energy, sessions timed by the server, places, owners, effects"
TT=$(mk trainee1); TA="Authorization: Bearer $TT"; TI=$(curl -s $B/api/me -H "$TA" | jq .id)
TO=$(mk gymowner); OA="Authorization: Bearer $TO"; OI=$(curl -s $B/api/me -H "$OA" | jq .id)
tr() { curl -sS -XPOST "$B/api/train/$2" -H "$J" -H "$1" -d "$3"; }
PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'gym', 3, 'Granite Gym', centroid, 'test' FROM properties WHERE id = 3
      ON CONFLICT (property_id) DO UPDATE SET kind = 'gym', name = 'Granite Gym'; UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'gym'" >/dev/null
GYM=$(PSQL "SELECT id FROM venues WHERE property_id = 3")
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326), cash = 10000 WHERE id IN ($TI, $OI)" >/dev/null
R=$(curl -s $B/api/train/status -H "$TA"); echo "$R" | keep TrainingStatus
ok "$(echo "$R" | jq -c '[(.stats | length), ([.stats[].level] | unique), .energy, .energyMax, .regenPerHour, .places]')" '[17,[1],100,100,24,[]]' "seventeen stats at level 1 (twelve, and driving, negotiation, stealth, construction, logistics from 043), full energy (+30, -6 an hour)"
ok "$(echo "$R" | jq -c '[.intensities[] | [.code, .energy, .minutes, .xp]]')" '[["light",5,1,5],["normal",15,5,20],["intensive",30,15,50],["extreme",50,30,90]]' "the four intensities"
ok "$(tr "$TA" start "{\"place\":$GYM,\"stat\":\"strength\",\"intensity\":\"light\"}" | jq -r .error)" "walk there first: you have to be within 40 m" "training in person"
PSQL "UPDATE players SET loc = (SELECT centroid FROM properties WHERE id = 3) WHERE id IN ($TI, $OI)" >/dev/null
ok "$(curl -s $B/api/train/status -H "$TA" | jq -c '[.places[0].name, .places[0].stats, .places[0].fee, .places[0].mine]')" '["Granite Gym",["strength","defense","speed","stamina","dexterity","endurance","stealth","construction"],20,false]' "a gym in reach (055: every physical stat but driving): what it trains and its fee"
ok "$(tr "$TA" start "{\"place\":$GYM,\"stat\":\"charisma\",\"intensity\":\"light\"}" | jq -r .error)" "a gym does not train charisma" "a gym trains the body"
R=$(tr "$TA" start "{\"place\":$GYM,\"stat\":\"strength\",\"intensity\":\"light\"}"); echo "$R" | keep TrainingStatus
ok "$(echo "$R" | jq -c '[.line, .session.stat, .session.xp, .energy]')" '["Light training at Granite Gym: back in 1 min (+5 XP).","strength",5,95]' "a light session: energy paid, back in a minute"
ok "$(curl -s $B/api/me -H "$TA" | jq .cash)" "9980" "the fee paid"
ok "$(tr "$TA" start "{\"place\":$GYM,\"stat\":\"stamina\",\"intensity\":\"light\"}" | jq -r .error)" "you are already training" "one session at a time"
ok "$(PSQL "INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, idem_key) SELECT $TI, 'walk', ST_MakeLine(centroid, centroid), 1, centroid, centroid, 'x', now(), now() + interval '1 minute', 'train-test' FROM properties WHERE id = 3" 2>&1 | grep -o -m1 'you are training until' | head -1)" "you are training until" "no walking off while training"
ok "$(curl -s $B/api/train/status -H "$TA" | jq -c '[.stats[0].xp, .finished]')" '[0,null]' "the server's clock decides: not done yet"
PSQL "UPDATE training_sessions SET ends_at = now() - interval '1 second' WHERE player_id = $TI AND done_at IS NULL" >/dev/null
R=$(curl -s $B/api/train/status -H "$TA"); echo "$R" | keep TrainingStatus
ok "$(echo "$R" | jq -c '[.finished, .stats[0].xp, .session]')" '[{"xp":5,"stat":"strength","level":1,"levelUp":false},5,null]' "done when the time is up (while away too): +5 XP"
PSQL "UPDATE player_stats SET xp = 45 WHERE player_id = $TI AND stat = 'strength'" >/dev/null
tr "$TA" start "{\"place\":$GYM,\"stat\":\"strength\",\"intensity\":\"light\"}" >/dev/null
PSQL "UPDATE training_sessions SET ends_at = now() - interval '1 second' WHERE player_id = $TI AND done_at IS NULL" >/dev/null
ok "$(PSQL "SELECT training_settle_all()")" "1" "the sweep settles sessions of players who are away"
ok "$(curl -s $B/api/train/status -H "$TA" | jq -c '[.stats[0].level, .stats[0].xp, .stats[0].levelXp, .stats[0].nextXp]')" '[2,50,50,150]' "level 2 at 50 XP (25 L (L-1)); level 3 at 150"
PSQL "UPDATE players SET energy = 50, energy_at = now() - interval '1 hour' WHERE id = $TI" >/dev/null
ok "$(curl -s $B/api/train/status -H "$TA" | jq .energy)" "74" "energy comes back: +30 an hour, less 6 of 036's drain"
PSQL "UPDATE players SET energy = 3, energy_at = now() WHERE id = $TI" >/dev/null
ok "$(tr "$TA" start "{\"place\":$GYM,\"stat\":\"strength\",\"intensity\":\"light\"}" | jq -r .error)" "not enough energy: it takes 5 and you have 3" "no energy, no training"
PSQL "UPDATE players SET energy = 100, energy_at = now() WHERE id = $TI" >/dev/null
tr "$TA" start "{\"place\":$GYM,\"stat\":\"stamina\",\"intensity\":\"extreme\"}" >/dev/null
ok "$(tr "$TA" stop '{}' | jq -c '[.line, .session, .energy]')" '["You stopped training. No progress this time.",null,50]' "stopping: no XP, the energy is spent"
ok "$(PSQL "SELECT coalesce((SELECT xp FROM player_stats WHERE player_id = $TI AND stat = 'stamina'), 0)")" "0" "and nothing learned"
# at home
PSQL "UPDATE players SET home_property_id = 2, loc = (SELECT centroid FROM properties WHERE id = 2), energy = 100, energy_at = now() WHERE id = $TI" >/dev/null
ok "$(curl -s $B/api/train/status -H "$TA" | jq -c '[(.home.stats | sort), .home.kit]')" '[["awareness","business","endurance","intelligence","logistics","speed","stamina","strength"],null]' "at home: basic training"
ok "$(tr "$TA" start '{"place":"home","stat":"charisma","intensity":"light"}' | jq -r .error)" "you cannot train that at home: find the right place" "charisma needs company"
ok "$(tr "$TA" start '{"place":"home","stat":"strength","intensity":"light"}' | jq -c '[.session.place, .session.xp]')" '["Home",3]' "home with nothing: half the gain"
PSQL "UPDATE training_sessions SET ends_at = now() - interval '1 second' WHERE player_id = $TI AND done_at IS NULL;
      INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (inv_player($TI), 3, 'dumbbells', 1)" >/dev/null
ok "$(tr "$TA" start '{"place":"home","stat":"strength","intensity":"light"}' | jq -c '[.session.xp]')" '[4]' "with dumbbells in your pockets: 0.8"
PSQL "UPDATE training_sessions SET ends_at = now() - interval '1 second' WHERE player_id = $TI AND done_at IS NULL" >/dev/null
# owning a gym
PSQL "UPDATE properties SET owner_player_id = $OI WHERE id = 3; UPDATE players SET loc = (SELECT centroid FROM properties WHERE id = 3), energy = 100, energy_at = now() WHERE id IN ($TI, $OI)" >/dev/null
ok "$(tr "$TA" fee "{\"place\":$GYM,\"fee\":5}" | jq -r .error)" "only the owner can do that: buy the building first" "only the owner sets the fee"
ok "$(tr "$OA" fee "{\"place\":$GYM,\"fee\":40}" | jq -r .line)" 'The fee at Granite Gym is $40 now.' "the owner sets the fee"
ok "$(tr "$OA" fee "{\"place\":$GYM,\"fee\":999}" | jq -r .error)" 'a fee from $0 to $200' "within limits"
C0=$(curl -s $B/api/me -H "$OA" | jq .cash)
tr "$TA" start "{\"place\":$GYM,\"stat\":\"endurance\",\"intensity\":\"normal\"}" >/dev/null
ok "$(curl -s $B/api/me -H "$OA" | jq .cash)" "$((C0 + 40))" "members pay the owner"
ok "$(PSQL "SELECT kind FROM ledger WHERE player_id = $OI ORDER BY id DESC LIMIT 1")" "membership" "as membership"
R=$(tr "$OA" upgrade "{\"place\":$GYM}"); ok "$(echo "$R" | jq -c '[.line, .places[0].equipment, .places[0].upgradeCost]')" '["New equipment at Granite Gym (level 2).",2,8000]' "the owner upgrades the equipment"
ok "$(tr "$OA" trainer "{\"place\":$GYM}" | jq -c '[.places[0].trainer]')" '[true]' "and hires a personal trainer for a day"
ok "$(tr "$OA" start "{\"place\":$GYM,\"stat\":\"strength\",\"intensity\":\"normal\"}" | jq -c '[.session.xp, (.places[0].income > 0)]')" '[26,true]' "better gains (20 x 1.12 x 1.15), free for the owner; town members pay too"
I3P=$(PSQL "SELECT round(training_income(p)) FROM properties p WHERE id = 3")
PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'gym', 1, 'Forge Fitness', centroid, 'test' FROM properties WHERE id = 1 ON CONFLICT (property_id) DO UPDATE SET kind = 'gym';
      INSERT INTO training_venues (venue_id, fee) SELECT id, 10 FROM venues WHERE property_id = 1 ON CONFLICT (venue_id) DO UPDATE SET fee = 10" >/dev/null
ok "$(PSQL "SELECT round(training_income(p)) < $I3P FROM properties p WHERE id = 3")" "t" "a cheaper gym nearby takes customers"
# the stats at work
PSQL "INSERT INTO player_stats (player_id, stat, xp) SELECT $TI, s, 9500 FROM unnest(ARRAY['strength','speed','dexterity','charisma','intelligence','business','luck','defense','stamina']) s
      ON CONFLICT (player_id, stat) DO UPDATE SET xp = 9500" >/dev/null
ok "$(PSQL "SELECT round(stat_bonus($TI, 'strength')::numeric, 3) || ' ' || round(stat_bonus($TI, 'speed')::numeric, 3)")" "0.235 0.094" "level 20: strength +23 % carrying, speed +9 % (cap x (1 - e^(-19/30)))"
ok "$(PSQL "SELECT inv_carry(i) - inv_carry_032(i) FROM inventories i WHERE player_id = $TI")" "2815" "strength: you carry more"
ok "$(PSQL "SELECT round((inv_player_speed($TI) / inv_player_speed_036($TI))::numeric, 3)")" "1.094" "speed: you walk faster"
ok "$(PSQL "SELECT round((police_bribe_price_034($TI) - police_bribe_price($TI))::numeric / police_bribe_price_034($TI), 2)")" "0.14" "charisma: bribes cost less"
ok "$(curl -s $B/api/train/status -H "$TA" | jq -c '.intensities[3].energy')" "43" "stamina: training costs less energy"
PSQL "UPDATE player_stats SET xp = 999999999 WHERE player_id = $TI AND stat = 'strength'" >/dev/null
ok "$(PSQL "SELECT stat_level($TI, 'strength') || ' ' || (stat_bonus($TI, 'strength') <= 0.5)")" "100 true" "a stat stops at level 100, its effect below its cap"
PSQL "DELETE FROM venues WHERE tile = 'test' AND kind = 'gym'; UPDATE properties SET owner_player_id = NULL WHERE id IN (3); UPDATE venue_kinds SET opens = 6, closes = 23 WHERE code = 'gym'" >/dev/null

# the challenges: short for the test, no cooldown, no police unless asked
PSQL "UPDATE settings SET value = CASE key WHEN 'street.crime_cooldown_s' THEN '0' WHEN 'street.pickpocket.taps' THEN '2' WHEN 'street.police_base' THEN '0' WHEN 'street.police_per_wanted' THEN '0' ELSE value END WHERE key LIKE 'street.%'" >/dev/null
GUEST=$(curl -s -XPOST $B/api/guest | jq -r .token)
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "Authorization: Bearer $GUEST" -d '{"lon":-79.3852,"lat":43.6498}'
ok "$(curl -s -XPOST $B/api/street/challenge -H "$J" -H "Authorization: Bearer $GUEST" -d "{\"ped\":\"$TILE/L1\",\"at\":[-79.3850,43.6498],\"kind\":\"pickpocket\"}" | jq -r .error)" "Create an account to pickpocket or mug" "not for guests"
chal() { st challenge "{\"ped\":\"$TILE/L1\",\"at\":[-79.3850,43.6498],\"name\":\"Bo Hartley\",\"mood\":\"drunk\",\"kind\":\"$1\"}"; }
# (moods are the server's, 108: this one has had a few, as the server keeps it in street_peds)
PSQL "DELETE FROM street_peds; INSERT INTO street_peds (ped, mood, mood_until, last_at) VALUES ('$TILE/L1', 'drunk', now() + interval '30 minutes', now())" >/dev/null
CH=$(chal pickpocket); echo "$CH" | keep StreetChallenge
ok "$(echo "$CH" | jq -c '[.kind, .taps, (.windows | length >= 2), (.difficulty < 0.6)]')" '["pickpocket",2,true,true]' "a pickpocket challenge: windows to reach in (a drunk is easier)"
TAPS=$(echo "$CH" | jq -c '[.windows[0:2][] | ((.[0] + .[1]) / 2 | floor)]')
sleep $(echo "$TAPS" | jq '.[1] / 1000 + 0.2')
C0=$(curl -s $B/api/me -H "$SA" | jq .dirtyCash)
R=$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":$TAPS}"); echo "$R" | keep StreetOutcome
[ "$(echo "$R" | jq -r .success)" = "true" ] || echo "    (resolve said: $R)"
ok "$(echo "$R" | jq -c '[.success, (.loot > 0), .skill]')" '[true,true,1]' "taps in the windows: lifted cash, a little more practised"
ok "$(curl -s $B/api/me -H "$SA" | jq .dirtyCash)" "$((C0 + $(echo "$R" | jq .loot)))" "the loot is in your pockets, as dirty cash (040)"
ok "$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":$TAPS}" | jq -r .error)" "that attempt is over" "an attempt is answered once (a replay is refused)"
ok "$(chal pickpocket | jq -r .error)" "they are keeping a close eye on their things now" "a robbed person is on guard"
PSQL "DELETE FROM street_peds" >/dev/null
CH=$(chal pickpocket); sleep 1
R=$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":[5]}")
ok "$(echo "$R" | jq -c '[.success, .loot, .wanted]')" '[false,0,1]' "a tap outside a window: noticed, a wanted star"
PSQL "DELETE FROM street_peds; UPDATE settings SET value = '1000' WHERE key = 'street.pickpocket.time_ms'; UPDATE settings SET value = '200' WHERE key = 'street.challenge_grace_ms'" >/dev/null
CH=$(chal pickpocket); sleep 1.5
ok "$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":[800]}" | jq -c '[.success, .line]')" '[false,"too slow: they noticed. They are shouting for the police."]' "too late: fails"
PSQL "DELETE FROM street_peds; UPDATE settings SET value = '9000' WHERE key = 'street.pickpocket.time_ms'; UPDATE settings SET value = '2500' WHERE key = 'street.challenge_grace_ms'" >/dev/null
CH=$(chal pickpocket)
QUICK=$(echo "$CH" | jq -c '[.windows[0:2][] | (.[0] + 5)]')
R=$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":$QUICK}")
ok "$(echo "$R" | jq -c '[.success, .line]')" '[false,"that was not a real try."]' "an instant, inhumanly quick answer is refused ..."
ok "$(PSQL "SELECT count(*) > 0 FROM ac_evidence WHERE player_id = $SID AND kind = 'BotTiming'")" "t" "... and noted for anti-cheat (BotTiming)"
PSQL "DELETE FROM street_peds" >/dev/null
CH=$(chal mug); echo "$CH" | keep StreetChallenge
ok "$(echo "$CH" | jq -c '[.kind, (.moves | length >= 4), (.showMs > 1000)]')" '["mug",true,true]' "a mugging: moves to repeat"
MOVES=$(echo "$CH" | jq -c '. as $c | [range(0; $c.moves | length) as $i | {d: $c.moves[$i], t: ($c.showMs + 300 + 250 * $i)}]')
sleep $(echo "$MOVES" | jq '.[-1].t / 1000 + 0.2')
R=$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"moves\":$MOVES}")
ok "$(echo "$R" | jq -c '[.success, (.loot >= 40)]')" '[true,true]' "the moves repeated in order: they hand over cash"
PSQL "DELETE FROM street_peds" >/dev/null
CH=$(chal mug); sleep 0.5
ok "$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"moves\":[{\"d\":\"up\",\"t\":10}]}" | jq -c '[.success]')" '[false]' "the wrong moves fail"
# caught with stars: jail, and jail holds you
PSQL "DELETE FROM street_peds; UPDATE settings SET value = '1' WHERE key = 'street.police_base'; UPDATE players SET wanted = 2, wanted_at = now() WHERE id = $SID" >/dev/null
CH=$(chal pickpocket); R=$(st resolve "{\"id\":$(echo "$CH" | jq .id),\"taps\":[5]}")
ok "$(echo "$R" | jq -c '[.success, .caught, (.jailedUntil != null), .wanted]')" '[false,true,true,0]' "caught with a third star: jail"
ok "$(curl -s -XPOST $B/api/travel -H "$J" -H "$SA" -d '{"mode":"walk","points":[[-79.3852,43.6498],[-79.3850,43.6498]],"to":{"lon":-79.3850,"lat":43.6498},"key":"jailwalk-0001"}' | jq -r .error | cut -c1-22)" "you are in jail until " "no walking out of jail"
ok "$(act talk | jq -r .error | cut -c1-22)" "you are in jail until " "or talking to people"
PSQL "UPDATE players SET jailed_until = NULL, wanted = 1, wanted_at = now() - interval '11 minutes' WHERE id = $SID" >/dev/null
ok "$(curl -s $B/api/street/status -H "$SA" | jq .wanted)" "0" "a star fades after street.wanted_decay_minutes"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.crime_cooldown_s' THEN '120' WHEN 'street.pickpocket.taps' THEN '3' WHEN 'street.police_base' THEN '0.18' WHEN 'street.police_per_wanted' THEN '0.08' WHEN 'street.ped_cooldown_s' THEN '4' ELSE value END WHERE key LIKE 'street.%'" >/dev/null
CH=$(chal pickpocket); ok "$(chal pickpocket | jq -r .error)" "lie low for a bit before trying again" "one attempt per street.crime_cooldown_s"

echo "smarter street (028): profiles, notoriety, recognition, witness calls, police, gangs"
PSQL "UPDATE players SET jailed_until = NULL, wanted = 0 WHERE id = $SID; DELETE FROM street_peds; UPDATE settings SET value = '0' WHERE key = 'street.ped_cooldown_s'" >/dev/null
R=$(st look "{\"ped\":\"$TILE/L1\",\"at\":[-79.3850,43.6498],\"name\":\"Bo Hartley\",\"mood\":\"busy\"}"); echo "$R" | keep StreetLook
ok "$(echo "$R" | jq -c '[(.occupation | length > 3), (.risk | test("low|medium|high")), (.reward | test("low|medium|high")), (.carrying | type)]')" '[true,true,true,"array"]' "look: who they seem to be, with risk and reward"
ok "$(st look "{\"ped\":\"$TILE/L1\",\"at\":[-79.3850,43.6498],\"name\":\"Bo Hartley\",\"mood\":\"busy\"}" | jq -c '[.occupation, .wealth, .alertness]')" "$(echo "$R" | jq -c '[.occupation, .wealth, .alertness]')" "the same person looks the same every time"
R=$(curl -s $B/api/street/status -H "$SA"); echo "$R" | keep StreetStatus
ok "$(echo "$R" | jq '.notoriety > 0')" "true" "the crimes above made you notorious"
PSQL "UPDATE players SET notoriety = 40, notoriety_at = now() - interval '6 days' WHERE id = $SID" >/dev/null
ok "$(curl -s $B/api/street/status -H "$SA" | jq .notoriety)" "10.0" "notoriety halves every 3 days of staying clean"
# a known criminal is recognised (the same people every time) and they may call the police
PSQL "DELETE FROM police_reports WHERE player_id = $SID; UPDATE players SET notoriety = 100, notoriety_at = now() WHERE id = $SID; UPDATE settings SET value = '1' WHERE key = 'street.recognised_call'" >/dev/null
KNOWN=""
for i in 0 1 2 3 4 5 6 7; do
  P="$TILE/$(WIN)/$i"
  if [ "$(PSQL "SELECT street_recognises($SID, '$P', ST_SetSRID(ST_MakePoint(-79.385, 43.6498), 4326))")" = "t" ]; then KNOWN=$P; break; fi
done
R=$(st act "{\"ped\":\"$KNOWN\",\"at\":[-79.3850,43.6498],\"name\":\"Ari Fenby\",\"mood\":\"happy\",\"action\":\"talk\"}")
ok "$(echo "$R" | jq -r .line)" "I know who you are. Stay away from me. (they are calling the police)" "someone who recognises you will not talk, and calls the police"
R=$(curl -s $B/api/street/status -H "$SA")
ok "$(echo "$R" | jq -c '[.report.reason, (.report.dueAt != null)]')" '["recognised",true]' "a police report at the place, with the time they arrive"
# the police (034): real officers come, see, chase and stop; you can lose them, pay them off, or go quietly
PSQL "UPDATE police_units SET state = 'done' WHERE player_id = $SID AND report_id IS DISTINCT FROM (SELECT max(id) FROM police_reports WHERE player_id = $SID)" >/dev/null
R=$(curl -s $B/api/street/status -H "$SA"); echo "$R" | keep StreetStatus
ok "$(echo "$R" | jq -c '[(.units | length), (.units[0].state), (.units[0].route | length > 2)]')" '[1,"responding",true]' "a witness's call sends an officer, on a route along the streets"
ok "$(PSQL "SELECT abs(extract(epoch FROM u.arrive_at - r.due_at)) < 2 FROM police_units u JOIN police_reports r ON r.id = u.report_id WHERE u.player_id = $SID")" "t" "timed to arrive when the report says"
PSQL "UPDATE police_units SET state = 'done' WHERE player_id = $SID; UPDATE police_reports SET settled_at = now() WHERE player_id = $SID; UPDATE players SET wanted = 1, wanted_at = now() WHERE id = $SID" >/dev/null
PSQL "SELECT street_report($SID, 'x', ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), 'mug')" >/dev/null
R=$(curl -s $B/api/street/status -H "$SA")
ok "$(echo "$R" | jq -c '[.units[].kind]')" '["foot","car"]' "a wanted player gets more: an officer on foot and a car"
# they get there, the player is in plain sight: stopped
PSQL "UPDATE police_units SET depart_at = now() - interval '1 minute', arrive_at = now() - interval '1 second', from_pt = target, route = ST_MakeLine(target, target) WHERE player_id = $SID AND state <> 'done'" >/dev/null
R=$(curl -s $B/api/street/status -H "$SA")
ok "$(echo "$R" | jq -c '[(.stopped.officer | startswith("Officer ")), (.stopped.bribe > 0)]')" '[true,true]' "they see you and stop you, with the price of looking the other way"
PSQL "UPDATE settings SET value = '0' WHERE key IN ('police.bribe_refuse', 'police.bribe_refuse_per_notoriety', 'police.bribe_big_refuse')" >/dev/null   # no chance of a refusal: deterministic
C0=$(curl -s $B/api/me -H "$SA" | jq .cash); PRICE=$(echo "$R" | jq .stopped.bribe)
R=$(curl -s -XPOST $B/api/street/police -H "$J" -H "$SA" -d '{"action":"bribe"}'); echo "$R" | keep PoliceAnswer
ok "$(echo "$R" | jq -c "[(.line | test(\"looks the other way\")), .wanted, .cash == $C0 - $PRICE]")" '[true,0,true]' "a bribe: paid, the wanted level cleared"
ok "$(curl -s $B/api/street/status -H "$SA" | jq -c '[(.units | length), .stopped]')" '[0,null]' "and the police go"
# an honest officer: the bribe is refused, a crime of its own
PSQL "UPDATE players SET wanted = 1, wanted_at = now() WHERE id = $SID; SELECT street_report($SID, 'x', ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), 'mug')" >/dev/null
curl -s $B/api/street/status -H "$SA" >/dev/null
PSQL "UPDATE police_units SET depart_at = now() - interval '1 minute', arrive_at = now() - interval '1 second', from_pt = target, route = ST_MakeLine(target, target) WHERE player_id = $SID AND state <> 'done'; UPDATE settings SET value = '1' WHERE key = 'police.bribe_refuse'" >/dev/null
curl -s $B/api/street/status -H "$SA" >/dev/null
R=$(curl -s -XPOST $B/api/street/police -H "$J" -H "$SA" -d '{"action":"bribe"}')
ok "$(echo "$R" | jq -c '[(.line | test("will not take your money")), (.line | test("fine|Jail"))]')" '[true,true]' "refused: another star, and you are taken in"
ok "$(PSQL "SELECT outcome FROM police_reports WHERE player_id = $SID ORDER BY id DESC LIMIT 1")" "arrested" "the report closes with an arrest"
PSQL "UPDATE players SET jailed_until = NULL, wanted = 0 WHERE id = $SID; UPDATE settings SET value = '0.12' WHERE key = 'police.bribe_refuse'; UPDATE settings SET value = '0.004' WHERE key = 'police.bribe_refuse_per_notoriety'; UPDATE settings SET value = '0.2' WHERE key = 'police.bribe_big_refuse'" >/dev/null
# line of sight: a building between them hides you
ok "$(PSQL "SELECT police_sees(ST_SetSRID(ST_MakePoint(-79.38485, 43.6507), 4326), ST_SetSRID(ST_MakePoint(-79.38485, 43.6498), 4326), 200)")" "f" "a building in between: not seen"
ok "$(PSQL "SELECT police_sees(ST_SetSRID(ST_MakePoint(-79.3842, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), 200)")" "t" "an open street: seen"
# losing them: they lost sight of you, look round where they last saw you, and give up
PSQL "UPDATE players SET wanted = 1, wanted_at = now() WHERE id = $SID; SELECT street_report($SID, 'x', ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), 'mug')" >/dev/null
curl -s $B/api/street/status -H "$SA" >/dev/null
PSQL "UPDATE police_units SET state = 'chasing', last_seen = ST_SetSRID(ST_MakePoint(-79.3815, 43.6498), 4326), target = ST_SetSRID(ST_MakePoint(-79.3815, 43.6498), 4326),
      from_pt = ST_SetSRID(ST_MakePoint(-79.3815, 43.6498), 4326), route = ST_MakeLine(ST_SetSRID(ST_MakePoint(-79.3815, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3815, 43.6498), 4326)),
      route_wanted = false, depart_at = now() - interval '1 minute', arrive_at = now() - interval '1 second' WHERE player_id = $SID AND state <> 'done'" >/dev/null
ok "$(curl -s $B/api/street/status -H "$SA" | jq -c '[.units[].state] | unique')" '["searching"]' "out of sight where they last saw you: they search there"
PSQL "UPDATE police_units SET search_until = now() - interval '1 second', route_wanted = false, arrive_at = now() - interval '1 second' WHERE player_id = $SID AND state <> 'done'" >/dev/null
R=$(curl -s $B/api/street/status -H "$SA")
ok "$(echo "$R" | jq -c '[(.units | length), .police]')" '[0,"The police gave up looking for you."]' "and give up: you lost them"
ok "$(PSQL "SELECT outcome FROM police_reports WHERE player_id = $SID ORDER BY id DESC LIMIT 1")" "gone" "the report is settled"
PSQL "UPDATE settings SET value = CASE key WHEN 'street.recognised_call' THEN '0.35' WHEN 'street.police_catch_base' THEN '0.35' ELSE '4' END WHERE key IN ('street.recognised_call', 'street.police_catch_base', 'street.ped_cooldown_s'); UPDATE players SET notoriety = 0 WHERE id = $SID" >/dev/null
# gangs: our own names and colours, turf in 2 km tiles, members known by their ids
R=$(st gangs '{"lon":-79.3850,"lat":43.6498}'); echo "$R" | keep StreetGangs
ok "$(echo "$R" | jq -c '[(.gangs | length), (.gangs[0].name | startswith("The ")), (.gangs[0].colour | test("^#"))]')" '[3,true,true]' "three made-up gangs per area, each with a colour"
TURF=$(PSQL "SELECT x || ' ' || y FROM generate_series(4570, 4600) x, generate_series(5970, 6000) y WHERE street_turf(x, y) IS NOT NULL LIMIT 1")
TX=${TURF% *}; TY=${TURF#* }
GP=$(PSQL "SELECT ST_AsText(ST_SetSRID(ST_MakePoint(($TX + 0.5) / 16384.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * ($TY + 0.5) / 16384.0))))), 4326))")
ok "$(PSQL "SELECT street_profile('1/1/5/g0', ST_GeomFromText('$GP', 4326))->>'occupation'")" "gang member" "on turf, a gN id is a gang member"
ok "$(PSQL "SELECT street_profile('1/1/5/3', ST_GeomFromText('$GP', 4326))->>'occupation' <> 'gang member'")" "t" "an ordinary id there is not"

echo "places players can visit (029): stores, banks, police stations, job boards; hidden ones once found"
pl() { curl -sS -XPOST "$B/api/places/$1" -H "$J" -H "$SA" -d "$2"; }
PSQL "UPDATE players SET jailed_until = NULL, wanted = 0 WHERE id = $SID; UPDATE venue_kinds SET opens = 0, closes = 24" >/dev/null
R=$(pl kinds '{}'); echo "$R" | keep PlaceKinds
ok "$(echo "$R" | jq -c '[(.kinds | length), ([.kinds[] | select(.hidden) | .code] | join(","))]')" '[21,"chop,black"]' "21 kinds of place (039 adds six training places, 055 schools, 058 bike shops), two hidden until found"
R=$(curl -sS -XPOST $B/api/places/near -H "$J" -d '{"lon":-79.3850,"lat":43.6498}'); echo "$R" | keep Places
ok "$(echo "$R" | jq -c '[.places[] | select(.kind == "food" or .kind == "gas") | .kind]')" '["food","gas"]' "made from the buildings there: the restaurant sells food, the warehouse is a gas station"
FOOD=$(echo "$R" | jq '.places[] | select(.kind == "food") | .id')
ok "$(PSQL "SELECT property_id FROM venues WHERE id = $FOOD")" "1" "on a real building (the restaurant)"
ok "$(curl -sS -XPOST $B/api/places/near -H "$J" -d '{"lon":-79.3850,"lat":43.6498}' | jq -c '[.places[].id]')" "$(echo "$R" | jq -c '[.places[].id]')" "the same places every time"
ok "$(echo "$R" | jq -r '.places[0].name' | grep -c ' ')" "1" "a made-up name of two parts"
# a part of the map asked for before its buildings had loaded gets its places once they arrive (036)
GT=$(PSQL "SELECT tile FROM venues WHERE kind = 'gas' LIMIT 1")
PSQL "DELETE FROM venues WHERE kind = 'gas' AND tile = '$GT'" >/dev/null
ok "$(curl -sS -XPOST $B/api/places/near -H "$J" -d '{"lon":-79.3850,"lat":43.6498}' | jq -c '[.places[] | select(.kind == "gas")] | length')" "0" "no new buildings: the part is not made again"
PSQL "UPDATE venue_tiles SET props = 0 WHERE tile = '$GT'" >/dev/null   # as when it was first asked for with no buildings in yet
ok "$(curl -sS -XPOST $B/api/places/near -H "$J" -d '{"lon":-79.3850,"lat":43.6498}' | jq -c '[([.places[] | select(.kind == "gas")] | length), ([.places[] | select(.kind == "food")] | length)]')" "[1,1]" "buildings arrived: its places are made, topped up to each kind's number (no second restaurant)"
# a hidden place: not listed until the player has been near it
PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'black', 9, 'The Cellar Trade', centroid, 'test' FROM properties WHERE id = 9" >/dev/null
BLACK=$(PSQL "SELECT id FROM venues WHERE property_id = 9")
ok "$(pl near '{"lon":-79.3850,"lat":43.6498}' | jq "[.places[] | select(.id == $BLACK)] | length")" "0" "a black market nobody has found is not on the map"
PSQL "UPDATE settings SET value = '200' WHERE key = 'places.discover_m'" >/dev/null
ok "$(pl near '{"lon":-79.3850,"lat":43.6498}' | jq "[.places[] | select(.id == $BLACK)] | length")" "1" "walk near it and it is found, and stays on your map"
ok "$(curl -sS -XPOST $B/api/places/near -H "$J" -d '{"lon":-79.3850,"lat":43.6498}' | jq "[.places[] | select(.id == $BLACK)] | length")" "0" "but not on anyone else's"
# using a place: in person, open, the service it offers
PSQL "UPDATE settings SET value = '100' WHERE key = 'places.reach_m'" >/dev/null
R=$(pl use "{\"place\":$FOOD,\"action\":\"look\"}"); echo "$R" | keep PlaceUse
ok "$(echo "$R" | jq -r .line | cut -c1-30)" "Shelves of snacks and drinks. " "look round a store"
ok "$(pl use "{\"place\":$FOOD,\"action\":\"deposit\",\"amount\":5}" | jq -r .error)" "they do not do that here" "only what the place offers"
PSQL "UPDATE venue_kinds SET opens = (floor(street_hour(ST_SetSRID(ST_MakePoint(-79.385, 43.65), 4326)))::int + 2) % 24, closes = (floor(street_hour(ST_SetSRID(ST_MakePoint(-79.385, 43.65), 4326)))::int + 3) % 24 WHERE code = 'food'" >/dev/null
ok "$(pl use "{\"place\":$FOOD,\"action\":\"look\"}" | jq -r .error | cut -c1-6)" "closed" "closed outside its hours"
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24; UPDATE settings SET value = '1' WHERE key = 'places.reach_m'" >/dev/null
ok "$(pl use "{\"place\":$FOOD,\"action\":\"look\"}" | jq -r .error | cut -c1-15)" "walk there firs" "you have to be there"
PSQL "UPDATE settings SET value = '300' WHERE key = 'places.reach_m'" >/dev/null
ok "$(curl -sS -XPOST $B/api/places/use -H "$J" -d "{\"place\":$FOOD,\"action\":\"look\"}" | jq -r .error)" "sign in first" "signed in only"
# a bank: money in the bank is safe; the ledger still adds up
PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2" >/dev/null
BANK=$(PSQL "SELECT id FROM venues WHERE property_id = 2")
PSQL "INSERT INTO bank_accounts (player_id, number) SELECT id, lpad(id::text, 8, '0') FROM players ON CONFLICT DO NOTHING" >/dev/null   # (072: an account to bank with)
C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
R=$(pl use "{\"place\":$BANK,\"action\":\"deposit\",\"amount\":100,\"key\":\"dep-$RANDOM-1\"}")
ok "$(echo "$R" | jq -c "[.cash == $C0 - 100, .bank]")" "[true,100]" "deposit: cash into the bank"
ok "$(pl use "{\"place\":$BANK,\"action\":\"withdraw\",\"amount\":101}" | jq -r .error)" "you do not have that much in the bank" "no more out than in"
ok "$(pl use "{\"place\":$BANK,\"action\":\"withdraw\",\"amount\":40}" | jq -c '[.bank, .line]')" '[60,"Withdrew $40."]' "withdraw"
ok "$(PSQL "SELECT sum(amount) || ' ' || (SELECT bank FROM players WHERE id = $SID) FROM ledger WHERE player_id = $SID AND kind LIKE 'bank_%'")" "-60 60" "both in the ledger: \$60 out of pocket, \$60 in the bank"
# a police station: pay the fine, the wanted level goes
PSQL "UPDATE venues SET kind = 'police' WHERE id = $BANK; UPDATE players SET wanted = 2, wanted_at = now() WHERE id = $SID" >/dev/null
C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
R=$(pl use "{\"place\":$BANK,\"action\":\"pay\"}")
ok "$(echo "$R" | jq -c "[.cash == $C0 - 300, .line]")" '[true,"You paid a $300 fine. Your record is clean for now."]' "a fine per star clears the wanted level"
ok "$(curl -s $B/api/street/status -H "$SA" | jq .wanted)" "0" "nobody is looking for you"
# a job board: an errand, as from a person
PSQL "UPDATE venues SET kind = 'jobs' WHERE id = $BANK; UPDATE street_tasks SET done_at = now() WHERE player_id = $SID; UPDATE settings SET value = '0' WHERE key = 'street.task_min_m'" >/dev/null
R=$(pl use "{\"place\":$BANK,\"action\":\"errand\"}")
ok "$(echo "$R" | jq -c '[(.task.pay >= 40), (.task.label | length > 0)]')" "[true,true]" "a job board gives an errand"
PSQL "UPDATE settings SET value = '150' WHERE key = 'street.task_min_m'; UPDATE settings SET value = '40' WHERE key = 'places.reach_m'; UPDATE settings SET value = '60' WHERE key = 'places.discover_m'; UPDATE street_tasks SET done_at = now() WHERE player_id = $SID" >/dev/null
R=$(pl nearest '{"kind":"food"}'); echo "$R" | keep PlaceNearest
ok "$(echo "$R" | jq -c "[.id, (.metres < 100)]")" "[$FOOD,true]" "the nearest food place, and how far"
ok "$(pl nearest '{"kind":"hospital"}' | jq -r .error)" "none near here" "none of a kind near: said so"

echo "the inventory (032): pockets, clothes and bags, weight, buying and selling, dropping and taking"
iv() { curl -sS -XPOST "$B/api/inv/$1" -H "$J" -H "$SA" -d "$2"; }
PSQL "UPDATE settings SET value = '300' WHERE key = 'places.reach_m'; UPDATE venue_kinds SET opens = 0, closes = 24; UPDATE venues SET kind = 'shop' WHERE id = $BANK" >/dev/null
# a store at the usual prices with no per-item difference and no deal (each store has its own: 065, checked in finance_test)
PSQL "INSERT INTO store_profiles (venue_id, tier, price_mult, buyback) VALUES ($BANK, 'regular', 1, 1) ON CONFLICT (venue_id) DO UPDATE SET tier = 'regular', price_mult = 1, buyback = 1;
      UPDATE settings SET value = '0' WHERE key IN ('store.item_spread', 'store.deal_off')" >/dev/null
R=$(iv kinds '{}'); echo "$R" | keep ItemKinds
ok "$(echo "$R" | jq -c '[(.kinds | length > 20), ([.kinds[] | select(.equip == "back") | .code] | join(","))]')" '[true,"small_backpack,large_backpack"]' "our own kinds of things, bags worn on the back"
R=$(iv me '{}'); echo "$R" | keep InvView
ok "$(echo "$R" | jq -c '[.me.slots, .me.carryG, .me.speed, ([.me.items[] | .kind] | join(","))]')" '[10,12000,1,"sneakers,jeans,hoodie,cash"]' "you start in a hoodie, jeans and sneakers: 6 pockets plus 2 and 2 (and your cash, in the last one: 040)"
ok "$(echo "$R" | jq -c '[.me.sections[] | [.label, .offset, .cols, .rows]]')" '[["Pockets",0,6,1],["Hoodie",200,2,1],["Jeans",300,2,1]]' "the grid (067): the pockets, and a section for each worn thing with room"
R=$(iv open "{\"venue\":$BANK}")
SHOP=$(echo "$R" | jq .other.id)
ok "$(echo "$R" | jq -c '[.other.kind, (.other.items | length > 5), ([.other.items[] | select(.kind == "small_backpack") | .price] | first)]')" '["shop",true,40]' "a store's shelves, with prices"
BAGSLOT=$(echo "$R" | jq '[.other.items[] | select(.kind == "small_backpack") | .slot] | first')
WATERSLOT=$(echo "$R" | jq '[.other.items[] | select(.kind == "water") | .slot] | first')
C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
ok "$(iv move "{\"from\":{\"inv\":$SHOP,\"slot\":$BAGSLOT},\"to\":{\"inv\":\"me\",\"slot\":0},\"qty\":1}" | jq -r .error)" "it does not fit there" "a 2×2 backpack does not fit in a row of pockets (067)"
ok "$(curl -s $B/api/me -H "$SA" | jq ".cash == $C0")" "true" "and nothing is paid"
R=$(iv move "{\"from\":{\"inv\":$SHOP,\"slot\":$BAGSLOT},\"to\":{\"inv\":\"me\",\"slot\":-5},\"qty\":1}")
ok "$(echo "$R" | jq -c "[.cash == $C0 - 40, .line, (.me.items[] | select(.slot == -5) | .kind)]")" '[true,"Bought Small backpack for $40.","small_backpack"]' "dragged off the shelf onto your back: bought and worn"
ok "$(iv move '{"from":{"inv":"me","slot":-5},"to":{"inv":"me","slot":-1}}' | jq -r .error)" "that is not worn there" "a bag is not a hat"
R=$(iv me '{}')
ok "$(echo "$R" | jq -c '[.me.slots, .me.carryG, (.me.sections[] | select(.equip == "back") | [.offset, .cols, .rows])]')" '[16,18000,[500,3,2]]' "wearing the bag: a 3×2 section, six more kilos"
R=$(iv move "{\"from\":{\"inv\":$SHOP,\"slot\":$WATERSLOT},\"to\":{\"inv\":\"me\",\"slot\":1},\"qty\":3}")
ok "$(echo "$R" | jq -c '[.me.items[] | select(.slot == 1) | .qty]')" '[3]' "three bottles in one slot"
ok "$(iv move '{"from":{"inv":"me","slot":1},"to":{"inv":"me","slot":2},"qty":1}' | jq -c '[.me.items[] | select(.slot == 1 or .slot == 2) | .qty]')" '[2,1]' "split a stack"
ok "$(iv move '{"from":{"inv":"me","slot":2},"to":{"inv":"me","slot":1}}' | jq -c '[.me.items[] | select(.slot >= 0 and .kind != "cash") | [.slot, .qty]]')" '[[1,3]]' "and put it back together"
PSQL "UPDATE settings SET value = '100' WHERE key = 'inv.base_carry_g'" >/dev/null
ok "$(iv move "{\"from\":{\"inv\":$SHOP,\"slot\":$WATERSLOT},\"to\":{\"inv\":\"me\",\"slot\":3},\"qty\":6}" | jq -r .error)" "too heavy: you cannot carry that much" "not more than you can carry"
ok "$(curl -s $B/api/me -H "$SA" | jq ".cash == $C0 - 46")" "true" "and not charged for it"
PSQL "UPDATE settings SET value = '1000' WHERE key = 'inv.base_carry_g'" >/dev/null
ok "$(iv me '{}' | jq '.me.speed < 1 and .me.speed >= 0.6')" "true" "carrying near the limit slows you down"
# and the server's walking time stretches to match (the same route, light and loaded)
HERE=$(curl -s $B/api/travel -H "$SA" | jq -c .loc)
walk() { curl -s -XPOST $B/api/travel -H "$J" -H "$SA" -d "{\"mode\":\"walk\",\"points\":[$HERE,[-79.3810,43.6498]],\"key\":\"$1\"}" >/dev/null; PSQL "SELECT round(extract(epoch FROM arrive_at - depart_at)::numeric, 2) FROM trips WHERE player_id = $SID ORDER BY id DESC LIMIT 1"; curl -s -XPOST $B/api/travel/cancel -H "$J" -H "$SA" -d '{}' >/dev/null; }
PSQL "UPDATE settings SET value = '-1500' WHERE key = 'inv.base_carry_g'" >/dev/null   # with the bag's 6 kg: 4.5 kg to carry
SPEED=$(iv me '{}' | jq .me.speed)
LOADED=$(walk "heavy-$RANDOM-1")
PSQL "UPDATE settings SET value = '12000' WHERE key = 'inv.base_carry_g'" >/dev/null
LIGHT=$(walk "light-$RANDOM-1")
ok "$(python3 -c "print(abs($LOADED * $SPEED - $LIGHT) <= 0.3 and $LOADED > $LIGHT)")" "True" "a loaded walk takes longer, by the speed shown ($LIGHT s light, $LOADED s at $SPEED)"
iv move '{"from":{"inv":"me","slot":1},"to":{"inv":"me","slot":500}}' >/dev/null
ok "$(iv drop '{"slot":-5}' | jq -r .error)" "empty it first: there are things in it" "a bag with things in it stays on"
ok "$(iv move '{"from":{"inv":"me","slot":500},"to":{"inv":"me","slot":506}}' | jq -r .error)" "no such slot" "no cell past the bag's"
ok "$(iv move "{\"from\":{\"inv\":\"me\",\"slot\":500},\"to\":{\"inv\":$SHOP,\"slot\":15}}" | jq -r .error)" "they do not buy things here: try a pawn shop" "a store does not buy"
PSQL "UPDATE venues SET kind = 'pawn' WHERE id = $BANK; INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 5, 'watch', 1 FROM inventories WHERE player_id = $SID" >/dev/null
C0=$(curl -s $B/api/me -H "$SA" | jq .cash)
R=$(iv move "{\"from\":{\"inv\":\"me\",\"slot\":5},\"to\":{\"inv\":$SHOP,\"slot\":15}}")
ok "$(echo "$R" | jq -c "[.cash == $C0 + 48, .line]")" '[true,"Sold Wristwatch for $48."]' "a pawn shop pays 40% of what it is worth"
# the ground: dropped things stay a while; anyone near can take them
R=$(iv drop '{"slot":500,"qty":2}')
ok "$(echo "$R" | jq -c '[.other.kind, (.other.items[0].qty), ([.me.items[] | select(.slot == 500) | .qty] | first)]')" '["ground",2,1]' "drop two bottles on the ground"
R=$(iv near '{}'); echo "$R" | keep InvNear
GROUND=$(echo "$R" | jq '[.containers[] | select(.kind == "ground") | .id] | first')
ok "$(iv take "{\"inv\":$GROUND}" | jq -c '[(.other.items | length), ([.me.items[] | select(.kind == "water") | .qty] | add)]')" '[0,3]' "take all: back in your pockets"
PSQL "UPDATE settings SET value = '1' WHERE key = 'places.reach_m'; UPDATE settings SET value = '1' WHERE key = 'inv.reach_m'" >/dev/null
ok "$(iv open "{\"venue\":$BANK}" | jq -r .error)" "walk closer first" "only within reach"
PSQL "UPDATE settings SET value = '40' WHERE key = 'places.reach_m'; UPDATE settings SET value = '15' WHERE key = 'inv.reach_m'" >/dev/null
ok "$(curl -sS -XPOST $B/api/inv/me -H "$J" -d '{}' | jq -r .error)" "sign in first" "signed in only"

echo "the hotbar (036): energy; tapping the picked slot eats, drinks, puts on or takes off"
PSQL "DELETE FROM rate_limits WHERE key = 'player:$SID'" >/dev/null   # a fresh minute's budget: the sections before used it up
R=$(iv me '{}'); echo "$R" | keep InvView
ok "$(echo "$R" | jq -c '[.energy, .energySpeed]')" '[100,1]' "full energy, no slower"
WS=$(echo "$R" | jq '[.me.items[] | select(.kind == "water") | .slot] | first')
WQ=$(echo "$R" | jq "[.me.items[] | select(.slot == $WS) | .qty] | first")
PSQL "UPDATE settings SET value = '0' WHERE key = 'energy.use_gap_ms'" >/dev/null
ok "$(iv use "{\"slot\":$WS}" | jq -r .line)" "You are not thirsty." "nothing drunk when full (057: thirst and energy both full)"
PSQL "UPDATE players SET energy = 10, energy_at = now() WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq -c '[.energy, .energySpeed]')" '[10,0.76]' "low energy: walking slower (a setting)"
R=$(iv use "{\"slot\":$WS}")
ok "$(echo "$R" | jq -c "[.line, .energy, ([.me.items[] | select(.slot == $WS) | .qty] | first) == $WQ - 1]")" '["You drink the bottle of water: energy 30.",30,true]' "drink a bottle: energy back, one bottle fewer"
PSQL "UPDATE settings SET value = '60000' WHERE key = 'energy.use_gap_ms'" >/dev/null
ok "$(iv use "{\"slot\":$WS}" | jq -r .error)" "One thing at a time." "not faster than the server allows"
PSQL "UPDATE settings SET value = '0' WHERE key = 'energy.use_gap_ms'; UPDATE settings SET value = '0' WHERE key = 'energy.regen_per_hour'; UPDATE players SET energy_at = now() - interval '2 hours' WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq .energy)" "18" "energy runs down by the hour (6 an hour: a setting; 039's regeneration off for this check)"
PSQL "UPDATE settings SET value = '30' WHERE key = 'energy.regen_per_hour'" >/dev/null
# health, hunger and thirst (migration 057)
R=$(iv me '{}'); echo "$R" | keep InvView
ok "$(echo "$R" | jq -c '[.vitals.health, .vitals.hunger, .vitals.thirst]')" '[100,100,100]' "a new player is healthy, fed and watered"
PSQL "UPDATE players SET vitals_at = now() - interval '5 hours' WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq -c '[.vitals.health, .vitals.hunger, .vitals.thirst]')" '[100,80,70]' "five hours: hunger 4 and thirst 6 an hour (settings)"
PSQL "UPDATE players SET health = 50, hunger = 60, thirst = 60, vitals_at = now() - interval '2 hours' WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq -c '[.vitals.health, .vitals.healing]')" '[62,true]' "fed and watered: health heals 6 an hour"
PSQL "UPDATE players SET health = 50, hunger = 0, thirst = 50, vitals_at = now() - interval '2 hours' WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq -c '[.vitals.health, .vitals.starving]')" '[34,true]' "starving: health falls 8 an hour"
PSQL "UPDATE players SET health = 3, hunger = 0, thirst = 0, vitals_at = now() - interval '10 hours' WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq .vitals.health)" "3" "starving does not kill: no lower than the floor"
PSQL "UPDATE players SET health = 10, hunger = 50, thirst = 20, vitals_at = now(), energy = 100, energy_at = now() WHERE id = $SID" >/dev/null
ok "$(iv me '{}' | jq .walkSpeed)" "0.82" "badly hurt: walking slower"
ok "$(iv use "{\"slot\":$WS}" | jq -c '[.line, .vitals.thirst]')" '["You drink the bottle of water: thirst 55.",55]' "water: +35 thirst"
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 5, 'bandage', 2 FROM inventories WHERE player_id = $SID" >/dev/null
ok "$(iv use '{"slot":5}' | jq -c '[.line, .vitals.health]')" '["You use the bandage: health 25.",25]' "a bandage: +15 health"
ok "$(curl -s $B/api/inv/kinds | jq -c '[.kinds[] | select(.code == "first_aid") | [.use, .health]] | first')" '["heal",45]' "first aid kits heal 45"
ok "$(curl -s -XPOST $B/api/empire/hospital/treat -H "$J" -H "$SA" -d '{}' | jq -r .error)" "go to a hospital first" "treatment is in person"
ok "$(curl -s $B/api/empire/hospital -H "$SA" | jq .cost)" "225" "treatment costs \$3 a missing point (a setting)"
PSQL "UPDATE players SET health = 100, hunger = 100, thirst = 100, vitals_at = now() WHERE id = $SID" >/dev/null
# level titles (migration 058)
ok "$(curl -s $B/api/empire/levels | jq -c '[(.titles | length), .titles[0].title, .titles[49].title]')" '[50,"Drifter","Kingpin"]' "a title for each of 50 levels"
ok "$(PSQL "SELECT level_title(1) || '|' || level_title(52)")" "Drifter|Kingpin 3" "past 50: the last title and a number"
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 3, 'cap', 1 FROM inventories WHERE player_id = $SID; INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 4, 'screwdriver', 1 FROM inventories WHERE player_id = $SID" >/dev/null
ok "$(iv use '{"slot":3}' | jq -c '[.me.items[] | select(.kind == "cap") | .slot]')" '[-1]' "a cap from the hotbar goes on your head"
ok "$(iv use '{"slot":-1}' | jq -c '[.me.items[] | select(.kind == "cap") | .slot >= 0]')" '[true]' "and comes off into a free slot"
ok "$(iv use '{"slot":4}' | jq -r .line)" "Nothing to do with the screwdriver here." "a tool does nothing on its own (yet)"
ok "$(iv use '{"slot":13}' | jq -r .error)" "Nothing there." "an empty slot"
ok "$(iv use '{"slot":"x"}' | jq -r .error)" "use what?" "nonsense is refused"
PSQL "UPDATE players SET jailed_until = now() + interval '1 minute' WHERE id = $SID" >/dev/null
ok "$(iv use "{\"slot\":$WS}" | jq -r .error)" "Not in a cell." "not in jail"
PSQL "UPDATE players SET jailed_until = NULL, energy = 100, energy_at = now() WHERE id = $SID; UPDATE settings SET value = '600' WHERE key = 'energy.use_gap_ms'" >/dev/null
ok "$(curl -sS -XPOST $B/api/inv/use -H "$J" -d '{"slot":0}' | jq -r .error)" "sign in first" "signed in only"

echo "physical cash (040): banknotes in the pockets, 25k a stack, dirty cash, the bank, arrests"
PSQL "DELETE FROM rate_limits WHERE key = 'player:$SID'" >/dev/null
me() { curl -s $B/api/me -H "$SA"; }
stacks() { PSQL "SELECT coalesce(string_agg(i.qty::text, ',' ORDER BY i.qty DESC), '') FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $SID AND i.kind = '$1'"; }
total() { PSQL "SELECT cash + bank + dirty_cash FROM players WHERE id = $SID"; }
R=$(me); echo "$R" | keep Player
ok "$(echo "$R" | jq -c '[.cash == ([.cash] | add), (.dirtyCash | type), (.bank | type)]')" '[true,"number","number"]' "the profile has cash, dirty cash and the bank"
ok "$(PSQL "SELECT cash = coalesce((SELECT sum(i.qty) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $SID AND i.kind = 'cash'), 0) FROM players WHERE id = $SID")" "t" "cash on hand is the banknotes in the pockets"
NEWBIE=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"noteholder","password":"noteholder-pass1"}' | jq -r .token)
NID=$(curl -s $B/api/me -H "Authorization: Bearer $NEWBIE" | jq .id)
ok "$(PSQL "SELECT p.cash || ' ' || coalesce((SELECT sum(i.qty) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = p.id AND i.kind = 'cash'), 0) FROM players p WHERE p.id = $NID")" "$(PSQL "SELECT value || ' ' || value FROM settings WHERE key = 'economy.starting_cash'")" "a new player's starting cash is in their pockets"
# put the test player's stacks in order: just $1,000 on hand
PSQL "UPDATE players SET cash = 1000, bank = 0, dirty_cash = 0 WHERE id = $SID" >/dev/null
T0=$(total)
PSQL "UPDATE players SET cash = cash + 59000 WHERE id = $SID" >/dev/null
ok "$(stacks cash)" "25000,25000,10000" "\$60,000 is three stacks: 25k, 25k, 10k"
ok "$(( $(iv me '{}' | jq .me.weightG) - $(PSQL "SELECT inv_weight_032(id) FROM inventories WHERE player_id = $SID") ))" "600" "money weighs something: \$60,000 is 600 g (a setting)"
# more than the pockets hold: the rest goes to the bank, nothing lost
PSQL "UPDATE players SET cash = cash + 1000000 WHERE id = $SID" >/dev/null
ok "$(PSQL "SELECT (cash < 1060000) || ' ' || (bank > 0) || ' ' || (cash + bank = 1060000) FROM players WHERE id = $SID")" "true true true" "what does not fit goes to the bank, nothing lost"
ok "$(PSQL "SELECT max(i.qty) <= 25000 FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $SID AND i.kind = 'cash'")" "t" "no stack over \$25,000"
PSQL "UPDATE players SET cash = 1000, bank = 0 WHERE id = $SID" >/dev/null
ok "$(stacks cash)" "1000" "spending takes the stacks away (smallest first)"
# drop money on the ground and pick it up: the number follows the notes
SLOT=$(iv me '{}' | jq '[.me.items[] | select(.kind == "cash") | .slot] | first')
R=$(iv drop "{\"slot\":$SLOT,\"qty\":400}")
ok "$(echo "$R" | jq -c '[.cash, (.other.items[0].kind), (.other.items[0].qty)]')" '[600,"cash",400]' "drop \$400 on the ground: \$600 left on you"
GR=$(echo "$R" | jq .other.id)
ok "$(iv take "{\"inv\":$GR}" | jq .cash)" "1000" "and pick it up again"
# a store does not buy money
ok "$(iv move "{\"from\":{\"inv\":\"me\",\"slot\":$SLOT},\"to\":{\"inv\":$SHOP,\"slot\":20}}" | jq -r .error)" "A store does not buy money." "a store does not buy money"
# the bank: deposit and withdraw round to the dollar
PSQL "UPDATE venues SET kind = 'bank' WHERE id = $BANK; UPDATE settings SET value = '100000' WHERE key = 'places.reach_m'" >/dev/null
PSQL "INSERT INTO bank_accounts (player_id, number) SELECT id, lpad(id::text, 8, '0') FROM players ON CONFLICT DO NOTHING" >/dev/null   # (072: an account to bank with)
R=$(pl use "{\"place\":$BANK,\"action\":\"deposit\",\"amount\":777}")
ok "$(echo "$R" | jq -r .error)" "null" "deposit at the bank ($(echo "$R" | jq -r '.line // .error'))"
ok "$(PSQL "SELECT cash || ' ' || bank FROM players WHERE id = $SID") $(stacks cash)" "223 777 223" "\$777 in, \$223 left in the pocket"
pl use "{\"place\":$BANK,\"action\":\"withdraw\",\"amount\":777}" >/dev/null
ok "$(PSQL "SELECT cash || ' ' || bank FROM players WHERE id = $SID") $(stacks cash)" "1000 0 1000" "and out again: exactly as before"
PSQL "UPDATE players SET bank = 10000000 WHERE id = $SID" >/dev/null
ok "$(pl use "{\"place\":$BANK,\"action\":\"withdraw\",\"amount\":9000000}" | jq -r .error | grep -c 'You can only carry')" "1" "a withdrawal must fit in your pockets"
PSQL "UPDATE players SET bank = 0 WHERE id = $SID" >/dev/null
# crime money is dirty: kept apart, the bank will not take it, an arrest takes it
PSQL "SELECT cash_dirty_add($SID, 30000)" >/dev/null
ok "$(stacks dirty_cash) $(me | jq .dirtyCash)" "25000,5000 30000" "dirty cash: its own stacks, on the profile"
ok "$(pl use "{\"place\":$BANK,\"action\":\"deposit\",\"amount\":2000}" | jq -r .error)" "you do not have that much on you" "the bank will not take dirty cash (only clean is counted)"
ok "$(PSQL "SELECT police_arrest($SID, 'You are under arrest.')" | grep -c 'take the \$30000 in dirty money')" "1" "an arrest takes the dirty money ..."
ok "$(stacks dirty_cash) $(PSQL "SELECT dirty_cash || ' ' || (SELECT kind FROM ledger WHERE player_id = $SID ORDER BY id DESC LIMIT 1) FROM players WHERE id = $SID")" " 0 confiscated" "... all of it, on the ledger"
PSQL "SELECT cash_dirty_add($SID, 500); UPDATE players SET jailed_until = now() + interval '5 minutes' WHERE id = $SID" >/dev/null
ok "$(PSQL "SELECT dirty_cash FROM players WHERE id = $SID")" "0" "so does being jailed, whatever the way"
PSQL "UPDATE players SET jailed_until = NULL, wanted = 0 WHERE id = $SID" >/dev/null
# a robbery pays dirty cash (the street's loot, turned dirty by the wrapper)
# (116 wraps it to keep each answer's timing: the paying one is street_resolve_040 then)
ok "$(PSQL "SELECT bool_or(prosrc LIKE '%dirty_cash = dirty_cash + loot%') FROM pg_proc WHERE proname IN ('street_resolve', 'street_resolve_040') AND pronamespace = 'openwar'::regnamespace")" "t" "street_resolve pays its loot as dirty cash"
# moving in from before: every player's cash into stacks, nothing gained or lost
PSQL "SELECT set_config('openwar.cash_sync', 'on', false); DELETE FROM inv_items i USING inventories v WHERE v.id = i.inventory_id AND v.player_id IN ($SID, $NID) AND i.kind = 'cash'; UPDATE players SET cash = 900000 WHERE id = $SID; SELECT set_config('openwar.cash_sync', 'off', false)" >/dev/null
TB=$(PSQL "SELECT sum(cash + bank) FROM players")
ok "$(PSQL "SELECT cash_backfill()" | grep -c 'kept')" "1" "the move to physical cash ($(PSQL "SELECT count(*) FROM players") players) ..."
ok "$(PSQL "SELECT sum(cash + bank) FROM players")" "$TB" "... keeps every dollar (cash and bank together)"
ok "$(PSQL "SELECT count(*) FROM players p WHERE p.cash <> coalesce((SELECT sum(i.qty) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = p.id AND i.kind = 'cash'), 0)")" "0" "... and everyone's cash is notes in their pockets"
PSQL "UPDATE players SET cash = 5000, bank = 0 WHERE id = $SID; UPDATE settings SET value = '40' WHERE key = 'places.reach_m'" >/dev/null

echo "email sign-in through Supabase Auth (022_email_auth.sql; claims as Supabase's REST layer sets them after checking the token)"
# On Supabase pgcrypto is in schema `extensions`, which the SQL API's search path names; a local PostgreSQL has it in
# `public`. The same functions, in `extensions`, for this test database only.
if [ "$(PSQL "SELECT count(*) FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace WHERE e.extname = 'pgcrypto' AND n.nspname = 'extensions'")" = 0 ]; then
  PSQL "CREATE SCHEMA IF NOT EXISTS extensions;
    CREATE OR REPLACE FUNCTION extensions.gen_random_bytes(int) RETURNS bytea LANGUAGE sql AS 'SELECT public.gen_random_bytes(\$1)';
    CREATE OR REPLACE FUNCTION extensions.digest(text, text) RETURNS bytea LANGUAGE sql AS 'SELECT public.digest(\$1, \$2)';
    CREATE OR REPLACE FUNCTION extensions.digest(bytea, text) RETURNS bytea LANGUAGE sql AS 'SELECT public.digest(\$1, \$2)'" >/dev/null
fi
LINK() { PSQL "SELECT set_config('request.jwt.claims', '$1', false); SELECT api_call('POST', '/api/auth/link', '{}', '$2'::jsonb, '$3')" | tail -1; }
UA=11111111-2222-3333-4444-555555555555; UB=22222222-2222-3333-4444-555555555555; UC=33333333-2222-3333-4444-555555555555
AUTHED() { echo "{\"role\":\"authenticated\",\"sub\":\"$1\",\"email\":\"someone@example.test\"}"; }
ok "$(LINK '' '{}' '' | jq -c '[.status, .body.error]')" '[401,"sign in with your email first"]' "no Auth token: refused"
ok "$(LINK '{"role":"anon"}' '{}' '' | jq .status)" "401" "the publishable key alone: refused"
ok "$(LINK "{\"role\":\"authenticated\",\"sub\":\"$UA\",\"is_anonymous\":true}" '{}' '' | jq .status)" "401" "an anonymous Auth user: refused"
ok "$(LINK "$(AUTHED $UA)" '{}' '' | jq -c '[.status, .body.error]')" '[404,"choose a player name"]' "a new Auth user is asked for a player name"
R=$(LINK "$(AUTHED $UA)" '{"username":"Mailer1"}' '')
ok "$(echo "$R" | jq -c '[.status, .body.player.username, .body.player.guest, (.body.token | length)]')" '[200,"Mailer1",false,64]' "a new player made for the Auth user, with a game session"
MID=$(echo "$R" | jq .body.player.id)
ok "$(curl -s $B/api/me -H "Authorization: Bearer $(echo "$R" | jq -r .body.token)" | jq -r .username)" "Mailer1" "that session works on the game API"
ok "$(LINK "$(AUTHED $UA)" '{}' '' | jq -c '[.status, .body.player.id]')" "[200,$MID]" "signing in again finds the same player, no name needed"
GT=$(curl -s -XPOST $B/api/guest | jq -r .token); GID=$(curl -s $B/api/me -H "Authorization: Bearer $GT" | jq .id)
ok "$(LINK "$(AUTHED $UB)" '{"username":"Saved1"}' "$GT" | jq -c '[.status, .body.player.id, .body.player.username, .body.player.guest]')" "[200,$GID,\"Saved1\",false]" "a guest saved with email keeps its player"
ok "$(PSQL "SELECT auth_user FROM players WHERE id = $GID")" "$UB" "and is tied to the Auth user"
ok "$(LINK "$(AUTHED $UC)" '{"username":"mailer1"}' '' | jq -c '[.status, .body.error]')" '[409,"that player name is taken"]' "a taken name is refused"
ok "$(LINK "$(AUTHED $UC)" '{"username":"Guest-77"}' '' | jq .status)" "400" "guest names are kept for guests"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/auth/link -H "$J" -d '{}')" "501" "the OkayScript server says email sign-in is on the hosted game"

echo "one-thread mode (as on a Supabase Edge Function: OPENWAR_THREADS=0)"
OPENWAR_THREADS=0 OPENWAR_PORT=18085 ./build/openwar-server > /tmp/openwar_single.log 2>&1 & SINGLE=$!
for i in $(seq 50); do curl -s -m1 http://127.0.0.1:18085/healthz >/dev/null && break; sleep 0.1; done
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST http://127.0.0.1:18085/api/login -H "$J" -d '{"username":"alice","password":"alice-password"}')" "200" "sign-in works on one thread"
ok "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18085/api/stream)" "501" "the event stream is left to Supabase Realtime"
ok "$(grep -c 'on one thread' /tmp/openwar_single.log)" "1" "started without worker threads"
kill $SINGLE
# A database that cannot be reached at start must not end the program (on an Edge Function an ended main ends the
# isolate's server for good): requests get 503 and it carries on. A local forwarder stands in for the database.
python3 -c '
import socket,threading,sys,os
l=socket.socket(); l.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1); l.bind(("127.0.0.1",15433)); l.listen(16)
def pipe(a,b):
    try:
        while (d:=a.recv(65536)): b.sendall(d)
    except OSError: pass
    for s in (a,b):
        try: s.close()
        except OSError: pass
live=[]
def watch():
    import time
    while True:
        time.sleep(0.1)
        if not os.path.exists("/tmp/openwar_db_up"):
            for s in live:
                try: s.shutdown(socket.SHUT_RDWR); s.close()
                except OSError: pass
            live.clear()
threading.Thread(target=watch,daemon=True).start()
while True:
    c,_=l.accept()
    if not os.path.exists("/tmp/openwar_db_up"): c.close(); continue
    u=socket.create_connection(("127.0.0.1",5432)); live.extend([c,u])
    threading.Thread(target=pipe,args=(c,u),daemon=True).start(); threading.Thread(target=pipe,args=(u,c),daemon=True).start()
' & FWD=$!
rm -f /tmp/openwar_db_up
for i in $(seq 50); do (exec 3<>/dev/tcp/127.0.0.1/15433) 2>/dev/null && break; sleep 0.1; done   # the forwarder is listening
OPENWAR_THREADS=0 OPENWAR_PORT=18086 OPENWAR_DB_PORT=15433 OPENWAR_DB_CONNECTIONS=1 ./build/openwar-server > /tmp/openwar_single2.log 2>&1 & SINGLE=$!
for i in $(seq 50); do curl -s -m1 http://127.0.0.1:18086/healthz >/dev/null && break; sleep 0.1; done
ok "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18086/api/regions)" "503" "one thread, database down at start: 503, not an exit"
ok "$(kill -0 $SINGLE 2>/dev/null && echo running)" "running" "and the program is still serving"
touch /tmp/openwar_db_up
ok "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18086/api/regions)" "200" "the database back: answers again"
# connections dropped while idle (a database restart): the next request finds out before using them
rm -f /tmp/openwar_db_up; sleep 6
ok "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18086/api/regions)" "503" "pooled connections dropped while idle, database down: 503, not 500"
touch /tmp/openwar_db_up; curl -s -o /dev/null http://127.0.0.1:18086/api/regions
rm -f /tmp/openwar_db_up; sleep 0.5; touch /tmp/openwar_db_up; sleep 5.5
ok "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:18086/api/regions)" "200" "dropped while idle, database back: reconnects and answers 200"
kill $SINGLE $FWD; rm -f /tmp/openwar_db_up

echo "no real brands in anything the game makes up (tests/brands.txt)"
ok "$(python3 tests/brand_check.py env PGOPTIONS='-c search_path=openwar,public' PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar openwar_test | tail -1 | grep -c REAL)" "0" "every generated name, gang, person and line checked against the brand list"

echo "the message contract: every answer saved above read back into its type (server/game/messages.okay)"
for d in "$CT"/*/; do
  t=$(basename "$d")
  ok "$(./build/openwar-contract-check "$t" "$d"*.json && echo ok)" "ok" "$t ($(ls "$d" | wc -l) answers)"
done
rm -rf "$CT"

echo "$pass passed, $fail failed"
[ $fail = 0 ]
