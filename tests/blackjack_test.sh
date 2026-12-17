#!/usr/bin/env bash
# Blackjack (097, 098: as in a real casino): the server deals and keeps the hole card; stakes come out of your cash;
# blackjack 3:2, win 1:1, push; dealer stands on 17 and peeks; double, split (aces one card), insurance 2:1, late
# surrender; one round at a time; the stake back is not earnings, the winnings are.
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

ok "$(PSQL "SELECT (bj_total('{AS,KH}')).total, (bj_total('{AS,AD,9C}')).total, (bj_total('{KS,QH,5D}')).total, (bj_total('{AS,6H,KD}')).soft")" "21|21|25|f" "totals: aces 11 or 1, soft or hard"
ok "$(bj '{"action":"deal","bet":2}' | jq -r .error)" "bet from \$5 to \$5000" "bets within the table's limits"
D=$(bj '{"action":"deal","bet":100}')
ok "$(echo "$D" | jq -c '[(.round.dealer[1] == "??" or .round.phase == "done"), (.round.hands[0].cards | length)]')|$(PSQL "SELECT cash < 1000 OR (SELECT phase FROM blackjack_hands WHERE player_id = $P ORDER BY id DESC LIMIT 1) = 'done' FROM players WHERE id = $P")" "[true,2]|t" "a deal: the hole card hidden, two cards, the stake taken"
[ "$(echo "$D" | jq -r .round.phase)" != "done" ] && ok "$(bj '{"action":"deal","bet":100}' | jq -r .error)" "finish the hand you are playing first" "one round at a time" || { pass=$((pass+1)); echo "  pass  (the deal ended at once)"; }

# rounds with known cards
round() {   # round '<shoe>' '<player cards>' '<dealer cards>' [phase]
  PSQL "DELETE FROM blackjack_hands WHERE player_id = $P; UPDATE players SET cash = 1000 WHERE id = $P;
        INSERT INTO blackjack_hands (player_id, bet, shoe, hand, dealer, hands, phase) VALUES ($P, 100, '$1', '{}', '$3',
          jsonb_build_array(jsonb_build_object('cards', to_jsonb('$2'::text[]), 'bet', 100, 'doubled', false, 'done', false, 'split', false, 'aces', false, 'result', NULL, 'payout', 0)), '${4:-playing}')" >/dev/null; }
r() { bj "$1" | jq -c "$2"; }
round '{5S,2C}' '{10S,9H}' '{10D,7C}'
ok "$(r '{"action":"stand"}' '[.round.result, .round.payout, .cash]')" '["win",200,1200]' "19 against 17: a win pays 1:1"
round '{5S,2C}' '{10S,9H}' '{10D,6C}'
ok "$(r '{"action":"stand"}' '[.round.result, .round.dealerTotal, .cash]')" '["lose",21,1000]' "the dealer draws from 16 to 21: a loss"
round '{2S,2C}' '{10S,7H}' '{10D,7C}'
ok "$(r '{"action":"stand"}' '[.round.result, .cash]')" '["push",1100]' "17 against 17: the stake back"
round '{KS,2C}' '{10S,6H}' '{10D,7C}'
ok "$(r '{"action":"hit"}' '[.round.result, .round.hands[0].total, .cash]')" '["bust",26,1000]' "hitting 16 into a king: bust"
round '{9S,9C}' '{6S,5H}' '{10D,7C}'
ok "$(r '{"action":"double"}' '[.round.result, .round.hands[0].doubled, .round.hands[0].total, .round.payout, .cash]')" '["win",true,20,400,1300]' "a double: one card (20), twice the stake"
# split: 8s against a dealer 17; the first hand draws 3 (11) then hits a 10 (21), the second draws 10 (18)
round '{3S,10C,10H,2D,4C}' '{8S,8H}' '{10D,7C}'
S=$(bj '{"action":"split"}')
ok "$(echo "$S" | jq -c '[(.round.hands | length), .round.active, .round.hands[0].cards, .round.hands[1].cards, .cash]')" '[2,0,["8S","3S"],["8H","10C"],900]' "a split: two hands, a second card each, a second stake"
ok "$(r '{"action":"hit"}' '[.round.active, .round.hands[0].total, .round.hands[0].done]')" '[1,21,true]' "21 on the first hand finishes it: on to the second"
ok "$(r '{"action":"stand"}' '[.round.phase, [.round.hands[].result], .round.payout, .cash]')" '["done",["win","win"],400,1300]' "both hands beat the dealer's 17 (21 after a split is not a blackjack)"
# split aces: one card each, no more
round '{KS,9C,5D}' '{AS,AH}' '{10D,7C}'
ok "$(r '{"action":"split"}' '[.round.phase, [.round.hands[].total], [.round.hands[].result], .cash]')" '["done",[21,20],["win","win"],1300]' "split aces get one card each (21 counts as 21, not blackjack)"
# insurance: the dealer shows an ace and has blackjack
round '{5S}' '{10S,9H}' '{AD,KC}' insurance
ok "$(r '{"action":"state"}' '[.round.phase, .round.can.insure, .round.dealer[1]]')" '["insurance",true,"??"]' "an ace showing: insurance offered, the hole card still hidden"
ok "$(r '{"action":"insurance","take":true}' '[.round.phase, .round.insurance, .round.result, .round.payout, .cash]')" '["done",50,"lose",150,1100]' "insured against a dealer blackjack: the hand lost, insurance 2:1 (paid 150, net even)"
round '{5S,2C}' '{10S,9H}' '{AD,7C}' insurance
ok "$(r '{"action":"insurance","take":false}' '[.round.phase, .round.insurance]')|$(r '{"action":"stand"}' '[.round.result, .cash]')" '["playing",0]|["win",1200]' "insurance declined, no dealer blackjack: play on and win"
# the peek: a ten showing and a dealer blackjack ends the round at once (a player blackjack pushes)
PSQL "DELETE FROM blackjack_hands WHERE player_id = $P; UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT id FROM blackjack_hands WHERE player_id = $P" | wc -l)" "0" "(clean table)"
round '{5S}' '{AS,KH}' '{QD,9C}'
ok "$(PSQL "SELECT (bj2_after_deal((SELECT id FROM blackjack_hands WHERE player_id = $P))).result")|$(PSQL "SELECT cash FROM players WHERE id = $P")" "blackjack|1250" "a player blackjack against no dealer blackjack: 3:2 at once"
round '{5S}' '{10S,9H}' '{KD,AC}'
ok "$(PSQL "SELECT (bj2_after_deal((SELECT id FROM blackjack_hands WHERE player_id = $P))).result")" "lose" "the dealer peeks: blackjack under a king ends the round"
# surrender
round '{5S}' '{10S,6H}' '{10D,9C}'
ok "$(r '{"action":"surrender"}' '[.round.result, .round.payout, .cash]')" '["surrender",50,1050]' "surrender: half the bet back"
round '{3S,4C}' '{8S,8H}' '{10D,7C}'
bj '{"action":"split"}' >/dev/null
ok "$(r '{"action":"surrender"}' '.error')" '"you can surrender only on your first two cards"' "no surrender after a split"
ok "$(PSQL "SELECT earned = (SELECT coalesce(sum(amount), 0) FROM ledger WHERE player_id = $P AND kind = 'casino_win') FROM players WHERE id = $P")" "t" "only the winnings count as earnings"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
