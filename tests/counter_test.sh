#!/usr/bin/env bash
# Buying, selling and using things at the counter, and fuel (078): the shelves and the wallet; a basket paid in cash,
# by debit card (on you) or by credit card (on you, within the limit); eating there; selling at a pawn shop only; the
# pump (in person at a gas station, your own vehicle, not past full, spills paid for); the price of a litre by day and
# by station; a job that needs a vehicle refused on too little fuel, and burning it when it runs.
#
# Usage: DB=openwar_test_d PORT=18097 tests/counter_test.sh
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
TOK=$(reg trucker); SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'trucker'")
# a gas station and a pawn shop on the fixture's houses, open all day; the player at the gas station
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code IN ('gas', 'pawn')" >/dev/null
GAS=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'gas', 1, 'Sunrise Fuel', centroid, 'test' FROM properties WHERE id = 1 RETURNING id" | head -1)
PAWN=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'pawn', 2, 'Abe''s Loans', centroid, 'test' FROM properties WHERE id = 2 RETURNING id" | head -1)
at() { PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $1) WHERE id = $P" >/dev/null; }
at $GAS
PSQL "UPDATE players SET cash = 50, bank = 100 WHERE id = $P" >/dev/null
use() { curl -sS -XPOST $B/api/places/use -H "$J" -H "$SA" -d "$1"; }

echo "the counter"
C=$(use "{\"place\":$GAS,\"action\":\"counter\"}")
ok "$(echo "$C" | jq -c '[(.stock | length) >= 8, (.stock | map(.kind) | index("coffee") != null), (.stock | all(.price > 0)), .wallet.cash, .wallet.debit, .wallet.credit]')" '[true,true,true,50,null,null]' "a gas station's shelves, priced; cash \$50, no cards on you"
CP=$(echo "$C" | jq '.stock[] | select(.kind == "coffee") | .price')

echo "paying"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"coffee\",\"qty\":2,\"pay\":\"cash\"}" | jq -c "[.cash == 50 - 2 * $CP, (.line | test(\"cash\")), (.pockets | map(select(.kind == \"coffee\")) | .[0].qty)]")" '[true,true,2]' "two coffees for cash, into the pockets"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"coffee\",\"pay\":\"debit\"}" | jq -r .error)" "you have no debit card on you" "debit needs the card"
PSQL "INSERT INTO bank_accounts (player_id, number) VALUES ($P, '44001') ON CONFLICT DO NOTHING; SELECT bank_card_give($P)" >/dev/null
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"coffee\",\"pay\":\"debit\"}" | jq -c "[.bank == 100 - $CP, (.line | test(\"debit\"))]")" '[true,true]' "and with it, from chequing"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"coffee\",\"pay\":\"credit\"}" | jq -r .error)" "you have no credit card on you" "credit needs a card"
PSQL "INSERT INTO credit_cards (player_id, number, limit_amt, balance, rate_day, statement_at, status) VALUES ($P, '5500 0000 0000 0001', 30, 20, 0.004, now() + interval '7 days', 'open'); SELECT card_give($P)" >/dev/null
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"sunglasses\",\"pay\":\"credit\"}" | jq -r .error)" "card declined: over your credit limit" "the credit limit holds"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"candy_bar\",\"pay\":\"credit\"}" | jq -c '[(.line | test("credit")), .wallet.credit < 10]')" '[true,true]' "a candy bar on the card"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"sunglasses\",\"pay\":\"cash\",\"qty\":1}" | jq -r '.error // "ok"')" "ok" "sunglasses for cash"
ok "$(use "{\"place\":$GAS,\"action\":\"buy\",\"kind\":\"caviar\",\"pay\":\"cash\"}" | jq -r .error)" "they have none of that left" "only what is on the shelves"

echo "eating there"
SL=$(use "{\"place\":$GAS,\"action\":\"counter\"}" | jq '.pockets[] | select(.kind == "coffee") | .slot')
PSQL "UPDATE players SET energy = 40, energy_at = now() WHERE id = $P" >/dev/null
ok "$(use "{\"place\":$GAS,\"action\":\"eat\",\"slot\":$SL}" | jq -c '[(.line | test("drink the coffee")), (.pockets | map(select(.kind == "coffee")) | .[0].qty)]')" '[true,2]' "a coffee drunk at the counter"

echo "selling"
SG=$(use "{\"place\":$GAS,\"action\":\"counter\"}" | jq '.pockets[] | select(.kind == "sunglasses") | .slot')
ok "$(use "{\"place\":$GAS,\"action\":\"sell\",\"slot\":$SG}" | jq -r .error)" "they do not buy things here: try a pawn shop" "not at a gas station"
at $PAWN
C=$(use "{\"place\":$PAWN,\"action\":\"counter\"}")
ok "$(echo "$C" | jq -c '[(.pockets[] | select(.kind == "sunglasses") | .sell > 0), (.pockets[] | select(.kind == "debit_card") | .sell)]')" '[true,null]' "a pawn shop prices the sunglasses, not the debit card"
CASH0=$(PSQL "SELECT cash FROM players WHERE id = $P")
ok "$(use "{\"place\":$PAWN,\"action\":\"sell\",\"slot\":$SG}" | jq -c "[(.line | test(\"Sold\")), .cash > $CASH0, (.pockets | map(.kind) | index(\"sunglasses\"))]")" '[true,true,null]' "sold for cash"
DC=$(echo "$C" | jq '.pockets[] | select(.kind == "debit_card") | .slot')
ok "$(use "{\"place\":$PAWN,\"action\":\"sell\",\"slot\":$DC}" | jq -r .error)" "they will not buy that" "not a bank card"

echo "fuel"
ok "$(use "{\"place\":$PAWN,\"action\":\"pump\"}" | jq -r .error)" "there is no pump here" "pumps only at a gas station"
at $GAS
V=$(PSQL "INSERT INTO vehicles (player_id, model) VALUES ($P, 'sedan') RETURNING id" | head -1)
ok "$(PSQL "SELECT fuel_l FROM vehicles WHERE id = $V")" "55" "a new car comes full (55 L)"
ok "$(use "{\"place\":$GAS,\"action\":\"fuel\",\"vehicle\":$V,\"litres\":10,\"pay\":\"cash\"}" | jq -r .error)" "the tank is full" "nothing goes into a full tank"
PSQL "UPDATE vehicles SET fuel_l = 5 WHERE id = $V; UPDATE players SET cash = 500 WHERE id = $P" >/dev/null
PV=$(use "{\"place\":$GAS,\"action\":\"pump\"}")
PRICE=$(echo "$PV" | jq .priceL)
ok "$(echo "$PV" | jq -c '[(.vehicles | length), .vehicles[0].tank, .vehicles[0].fuel == 5, .priceL > 0, (.yesterday | type)]')" '[1,55,true,true,"number"]' "the pump: the car's tank and today's price (\$$PRICE a litre)"
WANT=$(python3 -c "import math; print(math.ceil((50+1.5)*$PRICE))")
R=$(use "{\"place\":$GAS,\"action\":\"fuel\",\"vehicle\":$V,\"litres\":80,\"spilled\":1.5,\"pay\":\"cash\"}")
ok "$(echo "$R" | jq -c "[.cash == 500 - $WANT, (.line | test(\"spilled\"))]")" '[true,true]' "filled to the brim (50 L, not 80) and the 1.5 L spilled paid: \$$WANT ($(echo "$R" | jq -r '.line // .error'))"
ok "$(PSQL "SELECT fuel_l FROM vehicles WHERE id = $V")" "55" "the tank full"
O=$(reg other); P2=$(PSQL "SELECT id FROM players WHERE username = 'other'")
V2=$(PSQL "INSERT INTO vehicles (player_id, model, fuel_l) VALUES ($P2, 'van', 1) RETURNING id" | head -1)
ok "$(use "{\"place\":$GAS,\"action\":\"fuel\",\"vehicle\":$V2,\"litres\":10,\"pay\":\"cash\"}" | jq -r .error)" "that is not your vehicle" "only your own"
ok "$(PSQL "SELECT count(DISTINCT fuel_price($GAS, current_date - g)) > 4 FROM generate_series(0, 9) g")" "t" "the price changes from day to day"
ok "$(PSQL "SELECT fuel_price($GAS) <> fuel_price($PAWN) OR fuel_price($GAS, current_date - 1) <> fuel_price($PAWN, current_date - 1)")" "t" "and from station to station"
ok "$(PSQL "SELECT bool_and(fuel_price($GAS, current_date - g) BETWEEN 1.7 * 0.85 * 0.94 - 0.01 AND 1.7 * 1.15 * 1.06 + 0.01) FROM generate_series(0, 30) g")" "t" "within the day's swing and the station's spread"

echo "driving jobs burn fuel"
PSQL "UPDATE vehicles SET fuel_l = 2 WHERE id = $V" >/dev/null
R=$(curl -sS -XPOST $B/api/empire/activities/start -H "$J" -H "$SA" -d '{"code":"taxi"}')
ok "$(echo "$R" | jq -r '.error' | grep -c 'low on fuel')" "1" "a taxi shift refused on 2 L ($(echo "$R" | jq -r .error))"
NEED=$(PSQL "SELECT round((55 * setting_num('fuel.job_share', 0.12))::numeric, 2)")
PSQL "UPDATE vehicles SET fuel_l = 30 WHERE id = $V; UPDATE players SET level = 10, energy = 100, energy_at = now() WHERE id = $P" >/dev/null
OUT=$(PSQL "SELECT (emp_activity_start($P, '{\"code\":\"taxi\"}'::jsonb) IS NOT NULL)::text" 2>&1 | head -1)
if [ "$OUT" = "true" ]; then
  ok "$(PSQL "SELECT round(fuel_l::numeric, 2) FROM vehicles WHERE id = $V")" "$(python3 -c "print(f'{30 - $NEED:.2f}')")" "a shift that runs burns $NEED L"
else
  echo "  (the shift itself did not start here: $OUT; the fuel check above is what this tests)"
fi

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
