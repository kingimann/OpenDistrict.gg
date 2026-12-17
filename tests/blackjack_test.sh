#!/usr/bin/env bash
# Blackjack (097): the server deals and keeps the hole card; the stake comes out of your cash; blackjack 3:2, win
# 1:1, push the stake back; the dealer stands on 17; double on two cards; one hand at a time; the stake back is not
# earnings, the winnings are.
#
# Usage: DB=openwar_test_d PORT=18097 tests/blackjack_test.sh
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
TOK=$(reg bjuser1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'bjuser1'")
bj() { curl -sS -XPOST $B/api/empire/blackjack -H "$J" -H "$A" -d "$1"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $P"; }
PSQL "UPDATE players SET cash = 1000, earned = 0 WHERE id = $P" >/dev/null

ok "$(PSQL "SELECT (bj_total('{AS,KH}')).total, (bj_total('{AS,KH}')).soft, (bj_total('{AS,AD,9C}')).total, (bj_total('{KS,QH,5D}')).total, (bj_total('{AS,6H,KD}')).total, (bj_total('{AS,6H,KD}')).soft")" "21|t|21|25|17|f" "totals: aces 11 or 1, soft or hard"
ok "$(PSQL "SELECT cardinality(bj_shoe()), (SELECT count(DISTINCT c) FROM unnest(bj_shoe()) c)")" "312|52" "a shoe: six decks of 52, shuffled"
ok "$(bj '{"action":"deal","bet":2}' | jq -r .error)|$(bj '{"action":"deal","bet":99999}' | jq -r .error)" "bet from \$5 to \$5000|bet from \$5 to \$5000" "bets within the table's limits"
D=$(bj '{"action":"deal","bet":100}')
ST=$(echo "$D" | jq -r .hand.state)
if [ "$ST" = "playing" ]; then
  ok "$(echo "$D" | jq -c '[.hand.dealer[1], (.hand.cards | length), .cash]')" '["??",2,900]' "a deal: the hole card hidden, two cards each, the stake taken"
  ok "$(bj '{"action":"deal","bet":100}' | jq -r .error)" "finish the hand you are playing first" "one hand at a time"
  E=$(bj '{"action":"stand"}')
else
  E=$D; pass=$((pass+2)); echo "  pass  (a natural ended the deal at once)"
fi
ok "$(echo "$E" | jq -r '.hand.state')|$(echo "$E" | jq -r '.hand.dealer | map(select(. == "??")) | length')|$(cash)" "done|0|$((900 + $(echo "$E" | jq .hand.payout)))" "standing ends it: the dealer's cards shown, the cash is 900 plus the payout"

# hands with known cards: each outcome and its money
set_hand() { PSQL "SET openwar.inv_exact = '1'; DELETE FROM blackjack_hands WHERE player_id = $P; INSERT INTO blackjack_hands (player_id, bet, shoe, hand, dealer) VALUES ($P, 100, '$1', '$2', '$3')" >/dev/null; PSQL "UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null; }
set_hand '{5S,2C}' '{10S,9H}' '{10D,7C}'
ok "$(bj '{"action":"stand"}' | jq -c '[.hand.result, .hand.payout, .cash]')" '["win",200,1200]' "19 against 17: a win pays 1:1"
set_hand '{5S,2C}' '{10S,9H}' '{10D,6C}'
ok "$(bj '{"action":"stand"}' | jq -c '[.hand.result, .hand.dealerTotal, .cash]')" '["lose",21,1000]' "the dealer draws from 16 (to 21): a loss"
set_hand '{2S,2C}' '{10S,7H}' '{10D,7C}'
ok "$(bj '{"action":"stand"}' | jq -c '[.hand.result, .hand.payout, .cash]')" '["push",100,1100]' "17 against 17: the stake back"
set_hand '{KS,2C}' '{10S,6H}' '{10D,7C}'
ok "$(bj '{"action":"hit"}' | jq -c '[.hand.result, .hand.total, .cash]')" '["bust",26,1000]' "hitting 16 into a king: bust, the stake lost"
set_hand '{9S,9C}' '{6S,5H}' '{10D,7C}'
ok "$(bj '{"action":"double"}' | jq -c '[.hand.result, .hand.doubled, .hand.total, .hand.payout, .cash]')" '["win",true,20,400,1300]' "a double: one card (20) and stand, twice the stake (900 after, +400)"
PSQL "SET openwar.inv_exact = '1'; DELETE FROM blackjack_hands WHERE player_id = $P; INSERT INTO blackjack_hands (player_id, bet, shoe, hand, dealer) VALUES ($P, 100, '{5S}', '{AS,KH}', '{10D,7C}')" >/dev/null
PSQL "UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT (bj_settle((SELECT id FROM blackjack_hands WHERE player_id = $P AND state = 'playing'), true)).payout")|$(cash)" "250|1250" "blackjack pays 3:2 (stake 100: 250 back)"
ok "$(PSQL "SELECT earned = (SELECT coalesce(sum(amount), 0) FROM ledger WHERE player_id = $P AND kind = 'casino_win') FROM players WHERE id = $P")|$(PSQL "SELECT count(*) > 0 FROM ledger WHERE player_id = $P AND kind = 'casino_stake'")" "t|t" "only the winnings count as earnings; the stakes back (there were some) do not"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
