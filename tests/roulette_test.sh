#!/usr/bin/env bash
# Roulette (100): the 157 places on the layout and what each pays, the server's spin, stakes out and winnings back,
# the limits, the history.
#
# Usage: DB=openwar_test_d PORT=18097 tests/roulette_test.sh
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

TOK=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"spinner","password":"spinner-password-1"}' | jq -r .token)
P=$(PSQL "SELECT id FROM players WHERE username = 'spinner'")
rl() { curl -sS -XPOST $B/api/empire/roulette -H "$J" -H "Authorization: Bearer $TOK" -d "$1"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $P"; }
PSQL "UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null

ok "$(PSQL "SELECT count(*), count(*) FILTER (WHERE kind = 'straight'), count(*) FILTER (WHERE kind = 'split') FROM roulette_spots")" "157|37|60" "every place on the layout: 37 numbers, 60 splits, 157 in all"
ok "$(PSQL "SELECT string_agg(id || ':' || pays, ',' ORDER BY id) FROM roulette_spots WHERE id IN ('n17', 'split-0-3', 'street-1-2-3', 'trio-0-1-2', 'corner-2-3-5-6', 'first-four-0-1-2-3', 'six-line-1-2-3-4-5-6', 'dozen-1', 'column-1', 'red')")" \
   "column-1:2,corner-2-3-5-6:8,dozen-1:2,first-four-0-1-2-3:8,n17:35,red:1,six-line-1-2-3-4-5-6:5,split-0-3:17,street-1-2-3:11,trio-0-1-2:11" "what each kind of bet pays"
ok "$(PSQL "SELECT rl_color(0) || rl_color(1) || rl_color(2) || rl_color(36)")" "greenredblackred" "the colours of the pockets"
ok "$(rl '{"action":"state"}' | jq -c '[.history, .limits, .cash]')" '[[],{"min":5,"spot":5000,"total":10000},1000]' "no spins yet; the limits"
ok "$(rl '{"action":"spin","bets":[]}' | jq -r .error)" "put a chip on the table first" "no spin without a bet"
ok "$(rl '{"action":"spin","bets":[{"spot":"n99","amount":10}]}' | jq -r .error)" "no such place on the table" "only real places"
ok "$(rl '{"action":"spin","bets":[{"spot":"n1","amount":2}]}' | jq -r .error)" 'a bet on one place goes from $5 to $5000' "the smallest chip"
ok "$(rl '{"action":"spin","bets":[{"spot":"n1","amount":10},{"spot":"n1","amount":10}]}' | jq -r .error)" "one stack per place" "one stack on each place"
ok "$(rl '{"action":"spin","bets":[{"spot":"red","amount":5000},{"spot":"black","amount":5000},{"spot":"n0","amount":5}]}' | jq -r .error)" 'at most $10000 a spin' "a spin's limit"
ok "$(rl '{"action":"spin","bets":[{"spot":"red","amount":900},{"spot":"black","amount":200}]}' | jq -r .error)|$(cash)" "not enough cash on you for those bets|1000" "not more than the cash on you, and nothing taken"

# a spread of bets: whatever the ball does, the pay matches the rules
R=$(rl '{"action":"spin","bets":[{"spot":"red","amount":100},{"spot":"black","amount":100},{"spot":"n0","amount":10},{"spot":"dozen-2","amount":50},{"spot":"split-17-20","amount":20}]}')
N=$(echo "$R" | jq .spin.number)
WANT=$(PSQL "SELECT sum(CASE WHEN $N = ANY (numbers) THEN a * (pays + 1) ELSE 0 END) FROM roulette_spots s JOIN (VALUES ('red', 100), ('black', 100), ('n0', 10), ('dozen-2', 50), ('split-17-20', 20)) v(id, a) USING (id)")
ok "$(echo "$R" | jq '.spin.payout')|$(echo "$R" | jq '.spin.total')|$(echo "$R" | jq -c '.history')" "$WANT|280|[$N]" "the ball lands on $N: paid by the rules"
ok "$(cash)" "$((1000 - 280 + WANT))" "the stakes out, the winnings in"
ok "$(echo "$R" | jq -r '.spin.color')" "$(PSQL "SELECT rl_color($N)")" "the colour of the pocket"
ok "$(echo "$R" | jq -c '[.spin.bets[] | select(.win) | .spot] | sort')" "$(PSQL "SELECT coalesce(json_agg(id ORDER BY id), '[]') FROM roulette_spots WHERE id IN ('red','black','n0','dozen-2','split-17-20') AND $N = ANY (numbers)" | tr -d ' ')" "each bet marked won or lost"

# many spins on one number: 36x the stake back or nothing, and every number turns up
PSQL "UPDATE players SET cash = 100000 WHERE id = $P" >/dev/null
for i in $(seq 40); do rl '{"action":"spin","bets":[{"spot":"n17","amount":5}]}' > /dev/null; done
ok "$(PSQL "SELECT bool_and(payout IN (0, 180) AND (payout = 180) = (number = 17)) FROM roulette_spins WHERE player_id = $P AND total = 5")" "t" "a straight up: 35 to 1 when it hits, nothing when it misses"
ok "$(PSQL "SELECT count(DISTINCT number) > 10 FROM roulette_spins WHERE player_id = $P")" "t" "the ball lands all over the wheel"
ok "$(rl '{"action":"state"}' | jq '.history | length')" "12" "the history shows the last 12"
ok "$(PSQL "SELECT coalesce(sum(amount), 0) FROM ledger WHERE player_id = $P AND kind = 'casino_bet'")" "$(PSQL "SELECT -sum(total) FROM roulette_spins WHERE player_id = $P")" "every stake in the ledger"

echo; echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
