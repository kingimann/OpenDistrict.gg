#!/usr/bin/env bash
# Zombie runs (088): zombie mode with the game's own inventory. A run is a raid of mode 'waves' (stashes from the
# server, finds tagged); kills pay real cash (capped by the run's time); the supply truck sells real things into the
# pockets; barricades are paid in cash; fired rounds leave the 9mm ammo; dying loses only the run's finds.
#
# Usage: DB=openwar_test_d PORT=18097 tests/zombie_run_test.sh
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
TOK=$(reg zed1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'zed1'")
PSQL "UPDATE players SET cash = 1000 WHERE id = $P" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
cash() { PSQL "SELECT cash FROM players WHERE id = $P"; }
has() { PSQL "SELECT coalesce(sum(i.qty), 0) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = '$1' AND i.slot >= 0"; }

R=$(raid '{"action":"start","mode":"waves"}')
RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.mode, .state, (.stashes | length), (.shop | length > 5), .builds.wood]')" '["waves","on",44,true,90]' "a zombie run: 44 stashes, the truck's goods and the build prices"
ok "$(PSQL "SELECT mode, round(extract(epoch FROM ends_at - started_at) / 60) FROM raids WHERE id = $RID" | tr '|' ' ')" "waves 180" "a run's limit is zombie.run_minutes"
ok "$(raid '{"action":"start","mode":"waves"}' | jq .raid)" "$RID" "starting again answers the same run"
K=$(raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":1}")
ok "$(echo "$K" | jq -c '[.pay, .wave]')|$(cash)" "[13,1]|1013" "a kill on wave 1 pays \$13 in cash"
ok "$(raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":50}" | jq .wave)" "3" "the wave claimed is capped by the run's time"
for i in $(seq 9); do raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":1}" >/dev/null; done
ok "$(raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":1}" | jq -r .error)" "slow down" "kills are capped by the run's time too"
C0=$(cash)
BUY=$(raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"pistol\"}")
ok "$(echo "$BUY" | jq -c '[.bought, .price]')|$(has pistol)|$(cash)" "[\"pistol\",500]|1|$((C0 - 500))" "the truck sells a real pistol for cash, into the pockets"
raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"ammo_9mm\"}" >/dev/null
ok "$(has ammo_9mm)" "24" "a box of 24 rounds"
ok "$(raid "{\"action\":\"ammo\",\"raid\":$RID,\"used\":10}" | jq -c '[.used, .ammo]')|$(has ammo_9mm)" "[10,14]|14" "rounds fired leave the ammo"
ok "$(raid "{\"action\":\"build\",\"raid\":$RID,\"kind\":\"wood\"}" | jq .price)" "90" "a wooden barricade costs \$90 cash"
ok "$(raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"laptop\"}" | jq -r .error)" "the truck does not sell that" "only what the truck sells"
PSQL "UPDATE players SET cash = 5 WHERE id = $P" >/dev/null
ok "$(raid "{\"action\":\"buy\",\"raid\":$RID,\"code\":\"first_aid\"}" | jq -r .error)|$(has first_aid)" "that is \$180 and you do not have that much cash on you|0" "not without the cash"
# finds from a stash, then dying: the finds go, what was bought stays
inv take "{\"inv\":$(echo "$R" | jq '.stashes[3].inv')}" >/dev/null
N=$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.meta ? 'raid'")
D=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":false}")
ok "$(echo "$D" | jq -c '[.state, .lost]')|$(has pistol)|$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.meta ? 'raid'")" "[\"dead\",$N]|1|0" "dying loses only the run's finds; the pistol bought stays"
# leaving alive keeps the finds (086's keep or sell)
PSQL "UPDATE settings SET value = '0' WHERE key = 'raid.cooldown_s'" >/dev/null   # (between runs: raid.cooldown_s)
R2=$(raid '{"action":"start","mode":"waves"}'); R2ID=$(echo "$R2" | jq .raid)
inv take "{\"inv\":$(echo "$R2" | jq '.stashes[0].inv')}" >/dev/null
ok "$(raid "{\"action\":\"end\",\"raid\":$R2ID,\"out\":true}" | jq -r .state)" "out" "leaving alive: keep or sell the finds"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id = $P AND kind = 'zombie_kill'")|$(PSQL "SELECT relrowsecurity FROM pg_class WHERE relname = 'zombie_shop'")" "11|t" "kills in the ledger; row level security on zombie_shop"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
