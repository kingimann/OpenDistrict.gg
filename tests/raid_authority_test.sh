#!/usr/bin/env bash
# The game server's final say on raids (103): with raid.server_authoritative at 1 a yard or farm raid is the game
# server's (only it unlocks a stash, holds it open and locks it, searches bodies, says out or dead; the raider's own
# claims answer 403); whatever the switch says, the raids it does not run (district, place, and yard or farm with the
# switch at 0) open only their kind's stashes, one new stash at a time, keep finds only after raid.min_out_s, and have
# their bodies capped by kind; a raid gone wrong pays XP only when it lasted. Zombie runs are untouched.
#
# Usage: DB=openwar_test_d PORT=18097 tests/raid_authority_test.sh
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

SECRET=test-gs-secret
PSQL "UPDATE settings SET value = encode(sha256(convert_to('$SECRET', 'UTF8')), 'hex') WHERE key = 'gameserver.secret_sha256';
      UPDATE settings SET value = '0' WHERE key = 'raid.cooldown_s'" >/dev/null
reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg authraider); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'authraider'")
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST $B$1 -H "$J" -H "$A" -d "$2"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
spot() { PSQL "SELECT id FROM inventories WHERE raid_id = $1 AND raid_spot = $2"; }
xp() { PSQL "SELECT xp FROM players WHERE id = $P"; }
switch() { PSQL "UPDATE settings SET value = '$1' WHERE key = 'raid.server_authoritative'" >/dev/null; }
old() { PSQL "UPDATE raids SET started_at = started_at - interval '$2 seconds' WHERE id = $1" >/dev/null; }

echo "-- the switch at 0: a yard raid the database guards by itself"
switch 0
R=$(raid '{"action":"start","kind":"yard"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.kind, .served, (.stashes | length)]')" '["yard",false,44]' "a yard raid: its own 44 stashes, not run by the game server"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 50)}")" "404" "a stash the yard does not have (a neighbourhood's spot 50) is not there"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")" "429" "no stash opens the moment the raid starts"
sleep 1.3
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")" "200" "after the search time, one opens"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 4)}")" "429" "a second new one right after it does not"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")" "200" "the one already opened opens again"
inv take "{\"inv\":$(spot $RID 3)}" >/dev/null
X0=$(xp)
E=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")
ok "$(echo "$E" | jq -c '[.state, (.finds | length), (.xp // 0)]')|$(($(xp) - X0))" '["lost",0,0]|0' "out at once keeps nothing (and a raid that short pays no XP)"

echo "-- the switch at 1: a yard raid is the game server's"
switch 1
R=$(raid '{"action":"start","kind":"yard"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.kind, .served]')" '["yard",true]' "a new yard raid is run by the game server"
sleep 1.3
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")" "403" "the raider cannot open a stash the server has not unlocked"
ok "$(code /api/empire/raid "{\"action\":\"gs_open\",\"raid\":$RID,\"spot\":3,\"gs\":\"guess\"}")" "403" "posing as the game server with a wrong secret: refused"
G=$(raid "{\"action\":\"gs_raid\",\"raid\":$RID,\"gs\":\"$SECRET\"}")
ok "$(echo "$G" | jq -c '[.mode, .kind, .served, (.leftS > 300), (.stashes | length), (.stashes | map(select(.unlocked)) | length), .bodies]')" '["raid","yard",true,true,44,0,[]]' "gs_raid: the raid as the server needs it"
O=$(raid "{\"action\":\"gs_open\",\"raid\":$RID,\"spot\":3,\"gs\":\"$SECRET\"}")
ok "$(echo "$O" | jq -c '[.n, .inv]')" "[3,$(spot $RID 3)]" "gs_open unlocks spot 3 and holds it open"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")|$(code /api/inv/open "{\"inv\":$(spot $RID 4)}")" "200|403" "that stash opens for the raider; any other still does not"
ok "$(code /api/inv/take "{\"inv\":$(spot $RID 3)}")" "200" "and it can be emptied"
raid "{\"action\":\"gs_close\",\"raid\":$RID,\"gs\":\"$SECRET\"}" >/dev/null
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 3)}")" "403" "walked away (gs_close): locked again"
ok "$(code /api/empire/raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")|$(code /api/empire/raid "{\"action\":\"end\",\"raid\":$RID,\"died\":true}")|$(code /api/empire/raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":4}")" "403|403|403" "the raider's own out, death and body are refused"
BD=$(raid "{\"action\":\"gs_body\",\"raid\":$RID,\"zombie\":4,\"gs\":\"$SECRET\"}")
ok "$(code /api/inv/open "{\"inv\":$(echo "$BD" | jq .inv)}")" "200" "a body the server searched opens for the raider"
N=$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = inv_player($P) AND meta->>'raid' = '$RID'")
E=$(raid "{\"action\":\"gs_end\",\"raid\":$RID,\"out\":true,\"gs\":\"$SECRET\"}")
ok "$(echo "$E" | jq -c '[.state, (.finds | length)]')" "[\"out\",$N]" "out, as the server says: the finds are listed to keep or sell"
ok "$(raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" | jq -r .state)" "done" "and the raider keeps them (cash)"

echo "-- the farm too; the server's death"
R=$(raid '{"action":"start","kind":"farm"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.kind, .served, (.stashes | length)]')" '["farm",true,44]' "a farm raid is the game server's"
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv_player($P), inv_place(inv_player($P), 1, 1, NULL), 'duct_tape', 1, '{}'::jsonb)" >/dev/null
TAPE=$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = inv_player($P) AND kind = 'duct_tape'")
ok "$(code /api/empire/raid "{\"action\":\"end\",\"raid\":$RID,\"died\":true}")|$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = inv_player($P) AND kind = 'duct_tape'")" "403|$TAPE" "a death the raider's page claims takes nothing"
E=$(raid "{\"action\":\"gs_end\",\"raid\":$RID,\"died\":true,\"gs\":\"$SECRET\"}")
ok "$(echo "$E" | jq -r .state)|$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = inv_player($P) AND kind = 'duct_tape'")" "dead|0" "the server's death takes what the raider carried"

echo "-- with the switch at 1, the kinds the server does not run keep the database's own checks"
R=$(raid '{"action":"start","kind":"district"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.kind, .served, (.stashes | length)]')" '["district",false,77]' "a neighbourhood raid is not the server's: its 77 possible stashes"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 14)}")" "404" "a spot no neighbourhood lays out is not there"
sleep 1.3
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 47)}")" "200" "one of its own opens (a raider's own word, as before)"
for z in $(seq 1 15); do raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":$z}" >/dev/null; done
ok "$(code /api/empire/raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":16}")|$(code /api/empire/raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":3}")" "429|200" "bodies: no more than its guards and police (raid.bodies_max_district); one already searched opens again"
inv take "{\"inv\":$(spot $RID 47)}" >/dev/null
old $RID 50
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}" | jq -c '[.state, (.finds | length > 0)]')" '["out",true]' "after raid.min_out_s, getting out keeps the finds"
raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" >/dev/null
R=$(raid '{"action":"start","kind":"place"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.kind, .served, (.stashes | length)]')" '["place",false,28]' "a place raid: the spots its blueprints use"
for z in 1 2 3 4; do raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":$z}" >/dev/null; done
ok "$(code /api/empire/raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":5}")" "429" "a place has as many bodies as guards"
old $RID 10
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}" | jq -r .state)" "lost" "out after 10 s of a place keeps nothing (raid.min_out_s_place)"
X0=$(xp)
R=$(raid '{"action":"start","kind":"place"}'); RID=$(echo "$R" | jq .raid)
old $RID 25
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}" | jq -r .state)" "out" "after 25 s it does"
raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" >/dev/null
R=$(raid '{"action":"start","kind":"place"}'); RID=$(echo "$R" | jq .raid)
X0=$(xp); raid "{\"action\":\"end\",\"raid\":$RID}" >/dev/null
ok "$(($(xp) - X0))" "0" "a raid left at once pays no XP"
R=$(raid '{"action":"start","kind":"place"}'); RID=$(echo "$R" | jq .raid); old $RID 60
X0=$(xp); raid "{\"action\":\"end\",\"raid\":$RID}" >/dev/null
ok "$(($(xp) - X0))" "$(PSQL "SELECT value FROM settings WHERE key = 'xp.raid_try'")" "one that lasted pays xp.raid_try"

echo "-- zombie runs are untouched"
R=$(raid '{"action":"start","mode":"waves"}'); RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -r .mode)|$(PSQL "SELECT mode || ' ' || served FROM raids WHERE id = $RID")" "waves|waves false" "a zombie run starts as before"
ok "$(code /api/inv/open "{\"inv\":$(spot $RID 50)}")" "200" "and its stashes open as before (102)"
switch 0

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
