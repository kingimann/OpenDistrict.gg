#!/usr/bin/env bash
# Credit cards (073): applying at a bank (a chequing account first, the credit score decides, the limit grows with it);
# the card in the pockets; a purchase short of cash and chequing goes on it; a cash advance at the ATM; interest;
# a statement's minimum missed; paying it off from chequing; cancelling.
# Usage: DB=openwar_test_d PORT=18097 tests/cards_test.sh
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

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg spender); SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'spender'")
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'bank'" >/dev/null
BANK=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2 RETURNING id")
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $BANK), cash = 300, bank = 0 WHERE id = $P" >/dev/null
use() { curl -sS -XPOST $B/api/places/use -H "$J" -H "$SA" -d "{\"place\":$BANK,\"key\":\"k$RANDOM$RANDOM\",$1}"; }
bank() { curl -sS -XPOST $B/api/empire/bank/$1 -H "$J" -H "$SA" -d "${2:-{\}}"; }
owed() { PSQL "SELECT ceil(balance) FROM credit_cards WHERE player_id = $P AND status = 'open'"; }

echo "applying"
ok "$(curl -sS $B/api/empire/bank -H "$SA" | jq -c '[.card, .cardOffer.approved, .cardOffer.limit > 0]')" "[null,true,true]" "no card yet; the offer is on the bank's screen"
ok "$(bank card_apply | jq -r .error)" "Open a chequing account at the counter first." "a chequing account first"
use '"action":"open_account"' >/dev/null
PSQL "UPDATE settings SET value = '900' WHERE key = 'card.min_score'" >/dev/null
ok "$(bank card_apply | jq -r '.error | test("^Declined: your credit score is [0-9]+, and Larkspur Trust needs 900")')" "true" "declined below the bank's score"
PSQL "UPDATE settings SET value = '580' WHERE key = 'card.min_score'" >/dev/null
SCORE=$(PSQL "SELECT credit_score($P)")
LIM=$(PSQL "SELECT card_limit_for($SCORE)")
R=$(bank card_apply)
ok "$(echo "$R" | jq -r '.line | test("^Approved! A credit card with a \\$[0-9,]+ limit, ending [0-9]{4}")')" "true" "approved ($(echo "$R" | jq -r .line))"
ok "$(echo "$R" | jq -c "[.card.limit == $LIM, .card.owed, .card.onMe]")" "[true,0,true]" "the limit from the score; owes nothing; in the pockets"
ok "$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = 'credit_card'")" "1" "the card is an item"
ok "$(bank card_apply | jq -r .error)" "You already have a credit card." "one card"

echo "paying with it"
PSQL "UPDATE players SET cash = 0, bank = 30 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT money_pay($P, 100, 'test_buy', NULL)")" "0" "a \$100 purchase with \$30: the rest on the card"
ok "$(PSQL "SELECT cash || ',' || bank FROM players WHERE id = $P"),$(owed)" "0,0,70" "chequing emptied, \$70 on the card"
PSQL "UPDATE inv_items SET kind = 'cap', meta = '{}' WHERE kind = 'credit_card'" >/dev/null
ok "$(PSQL "SELECT money_pay($P, 10, 'test_buy', NULL) IS NULL")" "t" "the card not on them: no sale"
PSQL "UPDATE inv_items SET kind = 'credit_card', meta = jsonb_build_object('card', (SELECT id FROM credit_cards WHERE player_id = $P)) WHERE kind = 'cap'" >/dev/null
ok "$(PSQL "SELECT money_pay($P, $LIM, 'test_buy', NULL) IS NULL")" "t" "over the limit: no sale"

echo "a cash advance at the ATM"
R=$(use '"action":"advance","amount":50,"via":"atm"')
ok "$(echo "$R" | jq -c '[.line, .cash, .card.owed]')" '["Cash advance: $50 (fee $3, on the card).",50,123]' "cash in hand, the amount and the fee on the card"
ok "$(use "\"action\":\"advance\",\"amount\":$LIM,\"via\":\"atm\"" | jq -r '.error | test("^Declined: the card has")')" "true" "not past the limit"

echo "interest and statements"
PSQL "UPDATE credit_cards SET accrued_at = now() - interval '1 day' WHERE player_id = $P" >/dev/null
ok "$(curl -sS $B/api/empire/bank -H "$SA" | jq .card.owed)" "$(PSQL "SELECT round(123 * 1.004)")" "a day's interest (0.4%)"
C0=$(PSQL "SELECT credit FROM player_empire WHERE player_id = $P")
PSQL "UPDATE credit_cards SET statement_at = now() - interval '1 minute', accrued_at = now() - interval '1 minute', min_due = 20, paid_since = 0 WHERE player_id = $P" >/dev/null
R=$(curl -sS $B/api/empire/bank -H "$SA")
ok "$(echo "$R" | jq -c '[.card.owed >= 148, .card.late, .card.minDue >= 20]')" "[true,1,true]" "a missed minimum: the late fee, and a new statement"
ok "$(PSQL "SELECT credit < $C0 FROM player_empire WHERE player_id = $P")" "t" "and the credit score falls"

echo "paying it off"
PSQL "UPDATE players SET bank = 0 WHERE id = $P" >/dev/null
ok "$(bank card_pay '{"amount":20}' | jq -r '.error | test("deposit cash first")')" "true" "from chequing only"
PSQL "UPDATE players SET bank = 1000 WHERE id = $P" >/dev/null
ok "$(bank card_pay '{"amount":20}' | jq -c '[.line, .card.minDue]')" '["Paid $20 to the card.",0]' "the minimum paid"
ok "$(bank card_cancel | jq -r '.error | test("^Pay off the")')" "true" "not cancelled while it owes"
ok "$(bank card_pay | jq -r '.line | test("the card is clear")')" "true" "all of it: clear"
ok "$(bank card_cancel | jq -c '[.line, .card]')" '["The card is cancelled.",null]' "cancelled"
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE kind = 'credit_card'")" "0" "the card is gone from the pockets"

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
