#!/usr/bin/env bash
# Things to use inside places (072): a bank's water cooler (thirst) and bench (energy), in person, once in a while;
# not where a place has none; the counters as before.
# Usage: DB=openwar_test_d PORT=18097 tests/inside_test.sh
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
P=$(PSQL "SELECT id FROM players WHERE username = 'thirsty'")
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code IN ('bank', 'shop')" >/dev/null   # open whatever the hour
BANK=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2 RETURNING id")
SHOP=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', 1, 'Corner Grocer', centroid, 'test' FROM properties WHERE id = 1 RETURNING id")
use() { curl -sS -XPOST $B/api/places/use -H "$J" -H "$SA" -d "{\"place\":$1,\"action\":\"$2\",\"key\":\"k$RANDOM$RANDOM\"}"; }

echo "in person only"
ok "$(use $BANK water | jq -r '.error | test("walk there first")')" "true" "from afar: refused"
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $BANK) WHERE id = $P" >/dev/null

echo "the water cooler"
ok "$(use $BANK water | jq -r .error)" "You are not thirsty." "not when not thirsty"
PSQL "UPDATE players SET thirst = 40, vitals_at = now() WHERE id = $P" >/dev/null
R=$(use $BANK water)
ok "$(echo "$R" | jq -r .line)" "A cup of cold water. Thirst 55." "a cup of water: thirst +15"
ok "$(echo "$R" | jq -c '[.cash != null, .bank != null]')" "[true,true]" "the usual answer (cash and bank)"
ok "$(PSQL "SELECT round(thirst) FROM players WHERE id = $P")" "55" "kept by the server"
ok "$(use $BANK water | jq -r '.error | test("^You had a drink not long ago: try again in 10 minutes")')" "true" "not again straight away"
PSQL "UPDATE inside_uses SET at = now() - interval '11 minutes' WHERE player_id = $P AND what = 'water'" >/dev/null
ok "$(use $BANK water | jq -r .line)" "A cup of cold water. Thirst 70." "again, ten minutes on"

echo "the bench"
PSQL "UPDATE players SET energy = 50, energy_at = now() WHERE id = $P" >/dev/null
ok "$(use $BANK rest | jq -r .line)" "You sit a while. Energy 58." "a rest: energy +8"
ok "$(use $BANK rest | jq -r '.error | test("^You rested not long ago")')" "true" "not again straight away"
PSQL "UPDATE inside_uses SET at = now() - interval '1 hour' WHERE player_id = $P; UPDATE players SET energy = 99.8, energy_at = now() WHERE id = $P" >/dev/null
ok "$(use $BANK rest | jq -r .error)" "You are not tired." "not when not tired"

echo "only where there is one"
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $SHOP), thirst = 30 WHERE id = $P" >/dev/null
ok "$(use $SHOP water | jq -r .error)" "there is no water here" "a shop has no cooler"
ok "$(use $SHOP rest | jq -r .error)" "there is nowhere to sit here" "nor a bench"

echo "a bank account and its card"
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $BANK), cash = 100, bank = 0 WHERE id = $P" >/dev/null
dep() { curl -sS -XPOST $B/api/places/use -H "$J" -H "$SA" -d "{\"place\":$BANK,\"action\":\"$1\",\"amount\":$2,\"key\":\"k$RANDOM$RANDOM\"$3}"; }
ok "$(use $BANK account | jq -c '[.line, .account]')" '["You do not have an account with us yet.",null]' "no account to begin with"
ok "$(dep deposit 40 '' | jq -r .error)" "You need a bank account first: open one at the counter." "no deposit without an account"
ok "$(dep withdraw 10 '' | jq -r .error)" "You need a bank account first: open one at the counter." "nor a withdrawal"
R=$(use $BANK open_account)
ok "$(echo "$R" | jq -r '.line | test("^Account opened. Here is your debit card, ending [0-9]{4}")')" "true" "an account opened at the counter"
ok "$(echo "$R" | jq -c '[(.account.number | test("^•••• [0-9]{4}$")), .account.card]')" '[true,true]' "the answer says so, with the card"
ok "$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = 'debit_card' AND i.meta->>'account' = (SELECT number FROM bank_accounts WHERE player_id = $P)")" "1" "the card is in their pockets, with the account's number"
ok "$(use $BANK open_account | jq -r .error)" "You already have an account with us." "one account"
ok "$(dep deposit 40 '' | jq -c '[.line, .bank]')" '["Deposited $40.",40]' "now a deposit at the counter"
ok "$(dep withdraw 10 ',"via":"atm"' | jq -c '[.line, .bank]')" '["Withdrew $10.",30]' "the ATM, with the card"
ok "$(use $BANK new_card | jq -r .error)" "You still have your card." "no new card while they have it"
PSQL "DELETE FROM inv_items WHERE kind = 'debit_card'" >/dev/null
ok "$(dep withdraw 10 ',"via":"atm"' | jq -r .error)" "You need your debit card for the ATM." "no card: no ATM"
ok "$(dep withdraw 10 '' | jq -r .line)" 'Withdrew $10.' "the counter still pays out"
R=$(use $BANK new_card)
ok "$(echo "$R" | jq -c '[.line, .bank, .account.card]')" '["Here is your new card. $5 was taken from your account.",15,true]' "a new card, for the fee"
ok "$(dep withdraw 5 ',"via":"atm"' | jq -r .line)" 'Withdrew $5.' "and the ATM again"

echo "accounts kept for money already in the bank"
TOK2=$(reg saver); S2="Authorization: Bearer $TOK2"
P2=$(PSQL "SELECT id FROM players WHERE username = 'saver'")
PSQL "INSERT INTO bank_accounts (player_id, number) VALUES ($P2, '12345678'); UPDATE players SET bank = 50, loc = (SELECT place FROM venues WHERE id = $BANK) WHERE id = $P2" >/dev/null
ok "$(curl -sS -XPOST $B/api/places/use -H "$J" -H "$S2" -d "{\"place\":$BANK,\"action\":\"new_card\",\"key\":\"n1\"}" | jq -c '[.line, .bank]')" '["Here is your card.",50]' "their first card is free"

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
