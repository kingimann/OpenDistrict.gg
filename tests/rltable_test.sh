#!/usr/bin/env bash
# Shared roulette tables (101): seats, one spin for the table, betting closing when everyone has bet or on its clock,
# every bet paid by the rules when the ball's number is drawn, the number shown once the ball has stopped, bets taken
# back while betting is open, idle seats.
#
# Usage: DB=openwar_test_d PORT=18097 tests/rltable_test.sh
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
TA=$(reg wheela); TB=$(reg wheelb)
PA=$(PSQL "SELECT id FROM players WHERE username = 'wheela'"); PB=$(PSQL "SELECT id FROM players WHERE username = 'wheelb'")
t() { curl -sS -XPOST $B/api/empire/rltable -H "$J" -H "Authorization: Bearer $1" -d "$2"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $1"; }
PSQL "UPDATE players SET cash = 1000 WHERE id IN ($PA, $PB)" >/dev/null
expire() { PSQL "UPDATE rl_rounds SET deadline = now() - interval '1 second' WHERE id = (SELECT round_id FROM rl_tables WHERE id = 1)" >/dev/null; }
# what a player's bets should have paid on the round's number
want() { PSQL "SELECT coalesce(sum(CASE WHEN r.number = ANY (s.numbers) THEN (e->>'amount')::bigint * (s.pays + 1) ELSE 0 END), 0) FROM rl_bets b JOIN rl_rounds r ON r.id = b.round_id
  CROSS JOIN jsonb_array_elements(b.bets) e JOIN roulette_spots s ON s.id = e->>'spot' WHERE b.player_id = $1 AND b.round_id = $2"; }

ok "$(t $TA '{"action":"tables"}' | jq -c '[(.tables | length), .tables[2].min, .seat]')" '[3,100,null]' "three roulette tables, one of them high stakes"
ok "$(PSQL "SELECT count(*) FROM bj_tables")" "3" "three blackjack tables on the floor"
ok "$(t $TA '{"action":"join","table":1}' | jq -c '[.seat, .round.phase, .can.bet]')" '[1,"betting",true]' "a seat at the table; betting open"
ok "$(t $TB '{"action":"join","table":1}' | jq -c '[.seat, (.seats | length)]')" '[2,2]' "a second player sits down"
ok "$(t $TA '{"action":"bet","bets":[{"spot":"n17","amount":2}]}' | jq -r .error)" 'a bet on one place here goes from $5 to $1000' "the table's limits"
R=$(t $TA '{"action":"bet","bets":[{"spot":"red","amount":100},{"spot":"n17","amount":10}]}')
ok "$(echo "$R" | jq -c '[.round.phase, (.round.left > 0), .can.bet, .can.unbet, .round.number]')" '["betting",true,false,true,null]' "one has bet: betting stays open, on a clock"
ok "$(cash $PA)" "890" "the stakes are taken"
ok "$(t $TA '{"action":"unbet"}' | jq -c '[.can.bet]')|$(cash $PA)" '[true]|1000' "bets taken back while betting is open"
t $TA '{"action":"bet","bets":[{"spot":"red","amount":100},{"spot":"n17","amount":10}]}' >/dev/null
R=$(t $TB '{"action":"bet","bets":[{"spot":"black","amount":50},{"spot":"dozen-2","amount":20}]}')
RID=$(PSQL "SELECT round_id FROM rl_tables WHERE id = 1")
ok "$(echo "$R" | jq -c '[.round.phase, (.round.number != null), (.round.players | length)]')" '["spinning",true,2]' "everyone has bet: no more bets, the ball spins"
WA=$(want $PA $RID); WB=$(want $PB $RID)
ok "$(cash $PA)|$(cash $PB)" "$((1000 - 110 + WA))|$((1000 - 70 + WB))" "every bet paid by the rules"
ok "$(echo "$R" | jq -c '[.round.players[] | .payout]')" "[$WA,$WB]" "each seat's payout on the felt"
ok "$(t $TB '{"action":"bet","bets":[{"spot":"red","amount":10}]}' | jq -r .error)" "no more bets: wait for the next spin" "no bets while the ball runs"
expire; ok "$(t $TA '{"action":"state"}' | jq -r .round.phase)" "done" "the ball stops: the results"
expire; ok "$(t $TA '{"action":"state"}' | jq -c '[.round.phase, (.history | length)]')" '["betting",1]' "a new round; the number in the history"
# alone at a table: it spins as soon as you bet
t $TB '{"action":"leave"}' >/dev/null
ok "$(t $TA '{"action":"bet","bets":[{"spot":"odd","amount":5}]}' | jq -r .round.phase)" "spinning" "alone at the table: it spins at once"
# betting closes on its clock when not everyone bets
expire; t $TA '{"action":"state"}' >/dev/null; expire; t $TA '{"action":"state"}' >/dev/null
t $TB '{"action":"join","table":1}' >/dev/null
t $TA '{"action":"bet","bets":[{"spot":"even","amount":5}]}' >/dev/null
ok "$(t $TA '{"action":"state"}' | jq -r .round.phase)" "betting" "one of two has bet: betting stays open"
expire; ok "$(t $TA '{"action":"state"}' | jq -r .round.phase)" "spinning" "the clock runs out: the ball spins"
PSQL "UPDATE rl_seats SET seen_at = now() - interval '5 minutes' WHERE player_id = $PB" >/dev/null
ok "$(t $TA '{"action":"state"}' | jq -c '[.seats | length]')" '[1]' "a player who stops checking in loses the seat"
ok "$(PSQL "SELECT count(*) FROM roulette_spins WHERE player_id = $PA")" "3" "each spin in the player's history"
echo; echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
