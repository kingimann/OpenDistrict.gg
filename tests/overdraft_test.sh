#!/usr/bin/env bash
# The bank statement and overdrafts (074): every change to chequing is on the statement, with what it was for;
# an overdraft applied for (the score decides), used by withdrawals and purchases, interest on what is used,
# cancelled only when back at zero; never past the limit.
# Usage: DB=openwar_test_d PORT=18097 tests/overdraft_test.sh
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
TOK=$(reg overdrawn); SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'overdrawn'")
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'bank'" >/dev/null
BANK=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2 RETURNING id")
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $BANK), cash = 300, bank = 0 WHERE id = $P" >/dev/null
use() { curl -sS -XPOST $B/api/places/use -H "$J" -H "$SA" -d "{\"place\":$BANK,\"key\":\"k$RANDOM$RANDOM\",$1}"; }
bank() { curl -sS -XPOST $B/api/empire/bank/$1 -H "$J" -H "$SA" -d "${2:-{\}}"; }
view() { curl -sS $B/api/empire/bank -H "$SA"; }

echo "the statement"
use '"action":"open_account"' >/dev/null
use '"action":"deposit","amount":100' >/dev/null
use '"action":"withdraw","amount":30' >/dev/null
R=$(view)
ok "$(echo "$R" | jq -c '[.statement[] | [.kind, .amount, .balance]]')" '[["bank_withdraw",-30,70],["bank_deposit",100,100]]' "a deposit and a withdrawal, newest first, with the balance after"
ok "$(echo "$R" | jq -c '[.overdraft, .overdraftOffer.limit > 0]')" "[null,true]" "no overdraft; the offer"

echo "no overdraft: never below zero"
ok "$(use '"action":"withdraw","amount":100' | jq -r .error)" "you do not have that much in the bank" "a withdrawal past the balance is refused"
ok "$(PSQL "SELECT money_pay($P, 500, 'test_buy', NULL) IS NULL")" "t" "a purchase past cash and chequing is refused"

echo "applying"
PSQL "UPDATE settings SET value = '900' WHERE key = 'od.min_score'" >/dev/null
ok "$(bank od_apply | jq -r '.error | test("^Declined: your credit score is [0-9]+, and Larkspur Trust needs 900")')" "true" "declined below the score"
PSQL "UPDATE settings SET value = '600' WHERE key = 'od.min_score'; UPDATE player_empire SET credit = 80 WHERE player_id = $P" >/dev/null
LIM=$(PSQL "SELECT od_limit_for(credit_score($P))")
R=$(bank od_apply)
ok "$(echo "$R" | jq -r '.line | test("^Approved! You can go up to")')" "true" "approved ($(echo "$R" | jq -r '.line // .error'))"
ok "$(echo "$R" | jq -c "[.overdraft.limit == $LIM, .overdraft.used, .overdraft.room == $LIM]")" "[true,0,true]" "the limit from the score"
ok "$(bank od_apply | jq -r .error)" "You already have an overdraft." "one overdraft"

echo "using it"
R=$(use '"action":"withdraw","amount":100')
ok "$(echo "$R" | jq -c '[.line, .bank, .cash]')" '["Withdrew $100. You are $30 overdrawn.",-30,330]' "a withdrawal into the overdraft"
ok "$(use "\"action\":\"withdraw\",\"amount\":$LIM" | jq -r '.error | test("^That is more than you have, overdraft included")')" "true" "not past the limit"
PSQL "UPDATE players SET cash = 0 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT money_pay($P, 20, 'test_buy', NULL)")" "0" "a purchase into the overdraft"
ok "$(PSQL "SELECT bank FROM players WHERE id = $P")" "-50" "chequing at -\$50"
ok "$(PSQL "UPDATE players SET bank = -$LIM - 10 WHERE id = $P" 2>&1 | grep -c players_bank_check)" "1" "the database will not go past the limit"
ok "$(bank od_cancel | jq -r .error)" "Pay your account back above zero first." "not cancelled while overdrawn"

echo "interest"
PSQL "UPDATE overdrafts SET limit_amt = 2000 WHERE player_id = $P; UPDATE players SET bank = -1000 WHERE id = $P; UPDATE overdrafts SET accrued_at = now() - interval '1 day' WHERE player_id = $P" >/dev/null
R=$(view)
ok "$(echo "$R" | jq .bank)" "-1003" "a day's interest on \$1,000 overdrawn (0.3%)"
ok "$(echo "$R" | jq -r '.statement[0] | [.kind, .amount] | @csv')" '"overdraft_interest",-3' "on the statement"

echo "back above zero, and cancelled"
PSQL "UPDATE players SET cash = 1500 WHERE id = $P" >/dev/null
ok "$(use '"action":"deposit","amount":1003' | jq .bank)" "0" "paid back"
ok "$(bank od_cancel | jq -c '[.line, .overdraft]')" '["The overdraft is cancelled.",null]' "cancelled"

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
