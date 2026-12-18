#!/usr/bin/env bash
# Trading with people on the street (083): each person carries 2 to 4 things today (the same all day), sold at the
# store price times street.trade_markup; each bought once a day per player, into the pockets, paid in cash; selling is
# 070's (one a day); gang members and the angry do not trade.
#
# Usage: DB=openwar_test_d PORT=18097 tests/trade_test.sh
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
TOK=$(reg trader1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'trader1'")
PSQL "UPDATE players SET cash = 500 WHERE id = $P; UPDATE settings SET value = '0' WHERE key = 'street.ped_cooldown_s'" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
TILE=$(python3 -c "
import math
lon,lat=-79.3850,43.6498; n=2**17
print(f'{int((lon+180)/360*n)}/{int((1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n)}')")
# someone calm (moods are the server's, 108: street_mood_of; the angry and the scared do not trade)
WIN=$(python3 -c "import time; print(int(time.time() // 30))")
PED=$(PSQL "SELECT '$TILE/$WIN/' || i FROM generate_series(0, 40) i WHERE street_mood_of('$TILE/$WIN/' || i) IN ('happy', 'busy', 'tired') ORDER BY i LIMIT 1")
tr() { curl -sS -XPOST $B/api/empire/street-trade -H "$J" -H "$A" -d "{\"ped\":\"$PED\",\"at\":[-79.3850,43.6498],\"name\":\"Ada Branby\",\"mood\":\"happy\"$1}"; }
inpockets() { PSQL "SELECT coalesce(sum(i.qty), 0) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = '$1' AND i.slot >= 0"; }

R=$(tr ',"action":"look"')
N=$(echo "$R" | jq '.stock | length')
ok "$([ "$N" -ge 2 ] && [ "$N" -le 4 ] && echo yes)|$(echo "$R" | jq -r .line)" "yes|Here's what I've got. Cash only." "a person carries 2 to 4 things to sell"
ok "$(tr ',"action":"look"' | jq -c '[.stock[].code]')" "$(echo "$R" | jq -c '[.stock[].code]')" "the same things all day"
CODE=$(echo "$R" | jq -r '.stock[0].code'); PRICE=$(echo "$R" | jq '.stock[0].price')
STORE=$(PSQL "SELECT price FROM item_kinds WHERE code = '$CODE'")
ok "$PRICE" "$(python3 -c "print(max(1, int($STORE * 1.25 + 0.5)))")" "priced at the store price times street.trade_markup"
BUY=$(tr ",\"action\":\"buy\",\"code\":\"$CODE\"")
ok "$(echo "$BUY" | jq -c '[.bought, .price, .cash]')" "[\"$CODE\",$PRICE,$((500 - PRICE))]" "buy it: paid in cash"
ok "$(inpockets "$CODE")" "1" "it is in the pockets"
ok "$(echo "$BUY" | jq -c "[.stock[] | select(.code == \"$CODE\") | .sold]")" "[true]" "and marked sold"
ok "$(tr ",\"action\":\"buy\",\"code\":\"$CODE\"" | jq -r .line)|$(PSQL "SELECT cash FROM players WHERE id = $P")" "That was the only one.|$((500 - PRICE))" "once a day from each person"
ok "$(tr ',"action":"buy","code":"laptop"' | jq -r .error)" "they do not have that" "only what they carry"
PSQL "UPDATE players SET cash = 0 WHERE id = $P" >/dev/null
C2=$(echo "$R" | jq -r '.stock[1].code'); P2=$(echo "$R" | jq '.stock[1].price')
ok "$(tr ",\"action\":\"buy\",\"code\":\"$C2\"" | jq -r .error)|$(inpockets "$C2")" "that is \$$P2 and you do not have that much cash on you|0" "not without the cash (and nothing given)"
PSQL "UPDATE players SET cash = 500 WHERE id = $P" >/dev/null
SLOT=$(PSQL "SELECT i.slot FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = '$CODE' AND i.slot >= 0")
ok "$(tr ",\"action\":\"sell\",\"slot\":$SLOT" | jq -c '[.sold, (.price > 0), (.stock | length > 0)]')" "[\"$CODE\",true,true]" "sell to them too (070's sale)"
PSQL "UPDATE street_contacts SET mood = 'angry' WHERE player_id = $P" >/dev/null   # (the server keeps their mood; the page cannot claim it)
ok "$(tr ',"action":"look"' | jq -c '[.line, (.stock | length)]')" "[\"I'm not trading with you.\",0]" "the angry do not trade"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $P AND kind = 'street_buy'")|$(PSQL "SELECT count(*) FROM street_trades WHERE player_id = $P")" "1|1" "each purchase in the ledger and in street_trades"
ok "$(PSQL "SELECT relrowsecurity FROM pg_class WHERE relname = 'street_trades'")" "t" "row level security on street_trades"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
