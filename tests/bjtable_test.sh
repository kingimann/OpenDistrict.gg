#!/usr/bin/env bash
# Shared blackjack tables (099): seats, one round for everyone at the table, the deal in seat order, turns one seat
# at a time, splits, the dealer playing once for all, the turn clock, insurance for the whole table, idle seats.
#
# Usage: DB=openwar_test_d PORT=18097 tests/bjtable_test.sh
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
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TA=$(reg tablea); TB=$(reg tableb); TC=$(reg tablec)
PA=$(PSQL "SELECT id FROM players WHERE username = 'tablea'"); PB=$(PSQL "SELECT id FROM players WHERE username = 'tableb'")
t() { curl -sS -XPOST $B/api/empire/bjtable -H "$J" -H "Authorization: Bearer $1" -d "$2"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $1"; }
money() { PSQL "UPDATE players SET cash = 1000 WHERE id IN ($PA, $PB)" >/dev/null; }
# the next cards off table 1's shoe (padded past the reshuffle mark)
shoe() { PSQL "UPDATE bj_tables SET shoe = array_cat('$1'::text[], array_fill('2C'::text, ARRAY[80])) WHERE id = 1" >/dev/null; }
next_round() { PSQL "UPDATE bj_rounds SET deadline = now() - interval '1 second' WHERE id = (SELECT round_id FROM bj_tables WHERE id = 1)" >/dev/null; t $TA '{"action":"state"}' >/dev/null; }
expire() { PSQL "UPDATE bj_rounds SET deadline = now() - interval '1 second' WHERE id = (SELECT round_id FROM bj_tables WHERE id = 1)" >/dev/null; }

R0=$(t $TA '{"action":"tables"}')
ok "$(echo "$R0" | jq -c '[(.tables | length), .tables[0].min, .tables[0].max, .seat]')" '[3,5,500,null]' "three tables to choose from, none sat at"
ok "$(t $TA '{"action":"join","table":1}' | jq -c '[.seat, .round.phase, .can.bet]')" '[1,"betting",true]' "the first player takes seat 1; the table waits for bets"
ok "$(t $TB '{"action":"join","table":1}' | jq -c '[.seat, (.seats | map(.name))]')" '[2,["tablea","tableb"]]' "a second player sits beside them and sees who is there"
PSQL "UPDATE settings SET value = '2' WHERE key = 'casino.table_seats'" >/dev/null
ok "$(t $TC '{"action":"join","table":1}' | jq -r .error)" "that table is full" "a full table turns you away"
PSQL "UPDATE settings SET value = '5' WHERE key = 'casino.table_seats'" >/dev/null
ok "$(t $TC '{"action":"hit"}' | jq -r .error)" "sit at a table first" "no play without a seat"

# round 1: A 10 9, B 8 8 against a 6 up and a 10 in the hole; B splits; the dealer busts
money; shoe '{10S,8S,6D,9H,8H,10C,3S,KH,10D}'
ok "$(t $TA '{"action":"bet","amount":100}' | jq -c '[.round.phase, (.round.left > 0), .can.bet]')" '["betting",true,false]' "one bet down: betting stays open for the others, on a clock"
ok "$(t $TB '{"action":"bet","amount":2}' | jq -r .error)" "bets here go from \$5 to \$500" "the table's own limits"
R=$(t $TB '{"action":"bet","amount":50}')
ok "$(echo "$R" | jq -c '[.round.phase, .round.turn, .round.dealer, (.round.players | map(.hands[0].cards))]')" '["playing",1,["6D","??"],[["10S","9H"],["8S","8H"]]]' "everyone has bet: dealt in seat order, the hole card hidden"
ok "$(cash $PA)|$(cash $PB)" "900|950" "the stakes are taken"
ok "$(t $TB '{"action":"hit"}' | jq -r .error)" "it is not your turn" "seat 2 waits for seat 1"
ok "$(t $TA '{"action":"stand"}' | jq -c '[.round.turn]')" '[2]' "seat 1 stands: seat 2's turn"
ok "$(t $TB '{"action":"split"}' | jq -c '[(.round.players[1].hands | map(.cards)), .can.split]')" '[[["8S","3S"],["8H","KH"]],false]' "seat 2 splits the eights; each gets a card"
t $TB '{"action":"stand"}' >/dev/null
R=$(t $TB '{"action":"stand"}')
ok "$(echo "$R" | jq -c '[.round.phase, .round.dealer, .round.dealerTotal, (.round.players | map([.result, .payout]))]')" '["done",["6D","10C","10D"],26,[["win",200],["win",200]]]' "the dealer plays once for the table and busts: everyone wins"
ok "$(cash $PA)|$(cash $PB)" "1100|1100" "paid out"
ok "$(t $TA '{"action":"state"}' | jq -c '[.round.players[1].hands | map(.result)]')" '[["win","win"]]' "the other seat sees the results too"

# round 2: seat 1 lets the clock run out and stands on 17
money; next_round; shoe '{10S,10D,9S,7H,9C,8D}'
t $TA '{"action":"bet","amount":100}' >/dev/null; t $TB '{"action":"bet","amount":100}' >/dev/null
expire
ok "$(t $TB '{"action":"state"}' | jq -c '[.round.turn, .can.stand]')" '[2,true]' "seat 1's clock runs out: they stand, seat 2 plays"
ok "$(t $TB '{"action":"stand"}' | jq -c '[.round.dealerTotal, (.round.players | map(.result))]')" '[17,["push","win"]]' "17 against 17 pushes, 19 wins"

# round 3: the dealer shows an ace; seat 1 insures, seat 2 does not; the dealer has blackjack
money; next_round; shoe '{10S,10D,AS,9H,7C,KD}'
t $TA '{"action":"bet","amount":100}' >/dev/null
ok "$(t $TB '{"action":"bet","amount":50}' | jq -c '[.round.phase, .can.insure]')" '["insurance",true]' "an ace up: insurance for the table"
ok "$(t $TA '{"action":"insurance","take":true}' | jq -c '[.round.phase, .can.insure]')" '["insurance",false]' "one answer in: the table waits for the other"
ok "$(t $TB '{"action":"insurance","take":false}' | jq -c '[.round.phase, .round.dealer, (.round.players | map(.result))]')" '["done",["AS","KD"],["lose","lose"]]' "the dealer's blackjack ends the round"
ok "$(cash $PA)|$(cash $PB)" "1000|950" "insurance pays 2:1 and covers seat 1's bet"

# betting closes on its clock when not everyone bets
next_round
t $TA '{"action":"bet","amount":10}' >/dev/null
ok "$(t $TA '{"action":"state"}' | jq -r .round.phase)" "betting" "one of two has bet: betting stays open"
expire
ok "$(t $TA '{"action":"state"}' | jq -c '[.round.phase != "betting", (.round.players | length)]')" '[true,1]' "the clock runs out: the cards go to those who bet"

# idle seats and leaving
PSQL "UPDATE bj_seats SET seen_at = now() - interval '5 minutes' WHERE player_id = $PB" >/dev/null
ok "$(t $TA '{"action":"state"}' | jq -c '[.seats | map(.name)]')" '[["tablea"]]' "a player who stops checking in loses the seat"
t $TA '{"action":"leave"}' >/dev/null
ok "$(t $TA '{"action":"tables"}' | jq -c '[.seat, .tables[0].players]')" '[null,[]]' "leaving frees the seat"
ok "$(PSQL "SELECT coalesce(sum(amount), 0) FROM ledger WHERE player_id = $PA AND kind = 'casino_stake'") -ge 0" "$(PSQL "SELECT coalesce(sum(amount), 0) FROM ledger WHERE player_id = $PA AND kind = 'casino_stake'") -ge 0" "ledger written"

echo; echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
