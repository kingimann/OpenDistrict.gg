#!/usr/bin/env bash
# Money on a fight (082): starting takes the stake from the cash on hand (fight.stake_share, between fight.stake_min
# and fight.stake_max); a win gives it back; a loss or a surrender keeps it; an unfinished fight is lost when the next
# starts and cannot be claimed afterwards; empty pockets stake nothing; a stake given back is not earned money (081).
#
# Usage: DB=openwar_test_d PORT=18097 tests/fights_test.sh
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
TOK=$(reg fighter1); A="Authorization: Bearer $TOK"
TOK2=$(reg fighter2); A2="Authorization: Bearer $TOK2"
P=$(PSQL "SELECT id FROM players WHERE username = 'fighter1'")
fight() { curl -sS -XPOST $B/api/empire/fight -H "$J" -H "$1" -d "$2"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $P"; }
PSQL "UPDATE players SET cash = 2000, bank = 0 WHERE id = $P" >/dev/null
# (these claims come at once; 108 refuses a page's "won" sooner than fight.min_won_s after the start: off here, and
# checked in tests/anticheat_plus_test.sh)
PSQL "UPDATE settings SET value = '0' WHERE key = 'fight.min_won_s'" >/dev/null

R=$(fight "$A" '{"action":"start","opponent":"Bruiser"}'); F=$(echo "$R" | jq .fight)
ok "$(echo "$R" | jq -c '[.stake, .cash]')|$(cash)" "[200,1800]|1800" "starting takes 10 % of the cash on hand as the stake"
ok "$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"won\"}" | jq -c '[.refund, .cash, .line]')" '[200,2000,"You won: your $200 is safe."]' "a win gives the stake back"
ok "$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"won\"}" | jq -r .error)" "that fight is over" "a fight ends once"
ok "$(PSQL "SELECT earned FROM players WHERE id = $P")" "0" "a stake given back is not earned money"
F=$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq .fight)
ok "$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"lost\"}" | jq -c '[.refund, .cash, .line]')" '[0,1800,"You lost $200."]' "a loss keeps the stake"
F=$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq .fight)
ok "$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"surrendered\"}" | jq -c '[.refund, .cash]')" '[0,1620]' "so does a surrender"
F=$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq .fight)
fight "$A" '{"action":"start","opponent":"Thug"}' >/dev/null
ok "$(PSQL "SELECT status FROM fights WHERE id = $F")|$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"won\"}" | jq -r .error)" "abandoned|that fight is over" "a fight never finished is lost, and cannot be claimed later"
ok "$(fight "$A2" "{\"action\":\"end\",\"fight\":$F,\"result\":\"won\"}" | jq -r .error)" "no such fight" "nobody ends someone else's fight"
ok "$(fight "$A" '{"action":"end","fight":1,"result":"draw"}' | jq -r .error)" "won, lost or surrendered?" "a result is won, lost or surrendered"
PSQL "UPDATE players SET cash = 50 WHERE id = $P" >/dev/null
ok "$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq -c '[.stake, .cash]')" "[10,40]" "at least fight.stake_min"
PSQL "UPDATE players SET cash = 100000 WHERE id = $P" >/dev/null
ok "$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq -c '[.stake]')" "[500]" "at most fight.stake_max"
PSQL "UPDATE players SET cash = 0 WHERE id = $P" >/dev/null
ok "$(fight "$A" '{"action":"start","opponent":"Thug"}' | jq -c '[.stake, .cash]')" "[0,0]" "empty pockets: nothing at stake"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $P AND kind = 'fight_stake'")|$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $P AND kind = 'fight_refund'")" "7|1" "every stake and refund is in the ledger"
ok "$(PSQL "SELECT relrowsecurity FROM pg_class WHERE relname = 'fights'")" "t" "row level security on fights"

echo "items in a fight are the real pockets (084)"
INV=$(PSQL "SELECT inv_player($P)")
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV; INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'bandage', 2), ($INV, 1, 'watch', 1); UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
R=$(fight "$A" '{"action":"start","opponent":"Thug"}'); F=$(echo "$R" | jq .fight)
ok "$(echo "$R" | jq .pockets)" "true" "a fight says it uses the real pockets"
ok "$(fight "$A" "{\"action\":\"use\",\"fight\":$F,\"code\":\"bandage\"}" | jq -c '[.code, .left]')" '["bandage",1]' "using a bandage in a fight takes one from the pockets"
fight "$A" "{\"action\":\"use\",\"fight\":$F,\"code\":\"bandage\"}" >/dev/null
ok "$(fight "$A" "{\"action\":\"use\",\"fight\":$F,\"code\":\"bandage\"}" | jq -r .error)|$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $INV AND kind = 'bandage'")" "you have no bandage on you|0" "only what you carry"
ok "$(fight "$A" "{\"action\":\"use\",\"fight\":$F,\"code\":\"watch\"}" | jq -r .error)" "that is no use in a fight" "only food, drink and first aid"
fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"lost\"}" >/dev/null
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'bandage', 1)" >/dev/null
ok "$(fight "$A" "{\"action\":\"use\",\"fight\":$F,\"code\":\"bandage\"}" | jq -r .error)|$(PSQL "SELECT qty FROM inv_items WHERE inventory_id = $INV AND kind = 'bandage'")" "that fight is over|1" "not after the fight"
ok "$(fight "$A2" "{\"action\":\"use\",\"fight\":$F,\"code\":\"bandage\"}" | jq -r .error)" "no such fight" "not in someone else's fight"

echo "clothing and weapons wear in fights; mending (085)"
ok "$(PSQL "SELECT string_agg(code, ',' ORDER BY code) FROM item_kinds WHERE code IN ('brass_knuckles','baseball_bat','pipe','slingshot') AND equip = 'hands'")" "baseball_bat,brass_knuckles,pipe,slingshot" "weapons are things, held in the hands"
ok "$(PSQL "SELECT count(*) FROM store_stock WHERE venue_kind = 'pawn' AND item IN ('brass_knuckles','baseball_bat','pipe','slingshot')")" "4" "pawn shops sell them"
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV; INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, -2, 'hoodie', 1), ($INV, -6, 'baseball_bat', 1), ($INV, 0, 'bandage', 1); UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
ok "$(curl -s $B/api/inv/me -H "$A" | jq -c '[.me.items[] | select(.slot < 0) | [.kind, .cond]]')" '[["baseball_bat",100],["hoodie",100]]' "every thing says its condition (new: 100)"
R=$(fight "$A" '{"action":"start","opponent":"Thug"}'); F=$(echo "$R" | jq .fight)
ok "$(echo "$R" | jq .wear)" "true" "a fight says it wears things"
W=$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"lost\",\"blows\":3,\"hits\":5}")
ok "$(echo "$W" | jq -c '[.wear[] | [.kind, .cond, .wear]] | sort')" '[["baseball_bat",89,11],["hoodie",83,17]]' "a lost fight: the bat wears by its blows (2 + 3 x 3), the hoodie by the hits taken (3 + 2 x 5 + 4)"
ok "$(PSQL "SELECT (meta->>'cond')::int FROM inv_items WHERE inventory_id = $INV AND kind = 'hoodie'")" "83" "kept on the thing"
R=$(fight "$A" '{"action":"start","opponent":"Thug"}'); F=$(echo "$R" | jq .fight)
ok "$(fight "$A" "{\"action\":\"end\",\"fight\":$F,\"result\":\"won\",\"blows\":999,\"hits\":-5}" | jq -c '[.wear[] | [.kind, .wear]] | sort')" '[["baseball_bat",122],["hoodie",3]]' "counts are capped (40 blows at most) and never below nothing; a win wears clothes less"
ok "$(PSQL "SELECT (meta->>'cond')::int FROM inv_items WHERE inventory_id = $INV AND kind = 'baseball_bat'")" "0" "worn down to nothing: broken"
CASH0=$(PSQL "SELECT cash FROM players WHERE id = $P"); HP=$(PSQL "SELECT price FROM item_kinds WHERE code = 'hoodie'")
Q=$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":-2,"quote":true}')
COST=$(python3 -c "import math; print(max(1, math.ceil($HP * (100 - 80) / 100 * 0.6)))")
ok "$(echo "$Q" | jq -c '[.cond, .cost]')|$(PSQL "SELECT cash FROM players WHERE id = $P")" "[80,$COST]|$CASH0" "a quote: the price times the damage times repair.share, nothing paid"
ok "$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":-2}' | jq -c '[.cond, .cost]')|$(PSQL "SELECT cash FROM players WHERE id = $P")|$(PSQL "SELECT (meta->>'cond')::int FROM inv_items WHERE inventory_id = $INV AND kind = 'hoodie'")" "[100,$COST]|$((CASH0 - COST))|100" "mended: paid, as good as new"
ok "$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":-2}' | jq -r .error)" "it is as good as new" "nothing to mend on a new thing"
ok "$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":-6}' | jq -r .error)" "your baseball bat is beyond repair: buy a new one" "a broken thing cannot be mended"
ok "$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":0}' | jq -r .error)" "that does not need mending" "only worn and held things"
PSQL "UPDATE inv_items SET meta = jsonb_build_object('cond', 50) WHERE inventory_id = $INV AND kind = 'hoodie'; UPDATE players SET cash = 0, bank = 0 WHERE id = $P" >/dev/null
C50=$(python3 -c "import math; print(max(1, math.ceil($HP * 50 / 100 * 0.6)))")
ok "$(curl -sS -XPOST $B/api/empire/repair -H "$J" -H "$A" -d '{"slot":-2}' | jq -r .error)" "mending it costs \$$C50 and you do not have that much" "not without the money"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
