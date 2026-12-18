#!/usr/bin/env bash
# Experience from raids, zombie runs and extraction; levels up to 100 (090): getting out of a raid pays xp.raid_out
# (when it lasted xp.raid_min_s) plus xp.raid_find a find; a raid gone wrong pays xp.raid_try; a zombie down pays
# xp.zombie_kill plus xp.zombie_kill_per_wave a wave; the level follows the XP (one rule, a trigger), never past
# level.max, guests stop at their cap; the profile has xpFloor / xpNext; titles to level 100.
#
# Usage: DB=openwar_test_d PORT=18097 tests/xp_test.sh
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
TOK=$(reg xpuser1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'xpuser1'")
PSQL "UPDATE players SET cash = 1000 WHERE id = $P; UPDATE settings SET value = '0' WHERE key = 'raid.cooldown_s'" >/dev/null
# (103's checks on raids the game server does not run, off here: these tests open stashes and get out at once; 103's
# own rules are tested in tests/raid_authority_test.sh)
PSQL "UPDATE settings SET value = '0' WHERE key IN ('raid.open_gap_s', 'raid.min_out_s', 'raid.min_out_s_place')" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
xp() { PSQL "SELECT xp FROM players WHERE id = $P"; }

# the level rule, and everyone owed levels gets them
ok "$(PSQL "SELECT level_for_xp(0), level_for_xp(249), level_for_xp(250), level_for_xp(1000), level_for_xp((250 * 99 * 99)::bigint), level_for_xp(1000000000000::bigint)")" "1|1|2|3|100|100" "level = 1 + floor(sqrt(xp / 250)), at most 100"
PSQL "UPDATE players SET xp = 2250 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT level FROM players WHERE id = $P")" "4" "the level follows the XP whatever gives it (2250 XP: level 4)"
PSQL "UPDATE players SET xp = 0 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT level FROM players WHERE id = $P")" "4" "a level is never lost"
PSQL "UPDATE players SET xp = 0, level = 1 WHERE id = $P" >/dev/null
ok "$(PSQL "SELECT count(*), max(level) FROM level_titles")|$(PSQL "SELECT level_title(51), level_title(100)")" "100|100|Ghost|Kingpin Supreme" "titles to level 100"
ok "$(PSQL "SELECT api_profile($P)->>'xpFloor', api_profile($P)->>'xpNext', api_profile($P)->>'levelMax', api_profile($P)->>'levelTitle'")" "0|250|100|Drifter" "the profile (the SQL API's) has where this level starts and the next begins"

# a raid: getting out at once pays only its finds; one that lasted pays the out bonus too
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
inv take "{\"inv\":$(echo "$R" | jq '.stashes[3].inv')}" >/dev/null
E=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")
N=$(echo "$E" | jq '.finds | length')
ok "$(echo "$E" | jq -c '[.state, .xp]')|$(xp)" "[\"out\",$((15 * N))]|$((15 * N))" "out at once: 15 XP a find, no out bonus ($N finds)"
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}" | jq '.xp // 0')|$(xp)" "0|$((15 * N))" "only the first end of a raid pays"
raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" >/dev/null
PSQL "UPDATE settings SET value = '0' WHERE key = 'xp.raid_min_s'; UPDATE players SET xp = 200 WHERE id = $P" >/dev/null
X0=$(xp)
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
inv take "{\"inv\":$(echo "$R" | jq '.stashes[3].inv')}" >/dev/null
E=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")
N=$(echo "$E" | jq '.finds | length')
ok "$(echo "$E" | jq -c '[.xp, .level, .levelUp, (.levelTitle | length > 0)]')|$(xp)" "[$((120 + 15 * N)),2,true,true]|$((X0 + 120 + 15 * N))" "out: 120 XP and 15 a find; level 2, levelUp, its title"
ok "$(echo "$E" | jq -c '[.unlocked[] | .level] | unique')|$(echo "$E" | jq -r '[.unlocked[] | .name] | index("Basic flats") != null')" "[2]|true" "(092) a level up says what it unlocked: level 2's things (Basic flats)"
L=$(curl -sS $B/api/empire/levels -H "$A")
ok "$(echo "$L" | jq -c '[(.unlocks | length > 30), ([.unlocks[] | select(.name == "Casino")][0] | [.level, .kind])]')" "[true,[12,\"property\"]]" "(092) the levels list has every level's unlocks (the casino at 12)"
raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" >/dev/null
X0=$(xp)
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"died\":true}" | jq -c '[.state, .xp, .levelUp]')|$(xp)" "[\"dead\",20,false]|$((X0 + 20))" "a raid gone wrong still pays 20 XP"
X0=$(xp)
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":false}" | jq -c '[.state, .xp]')|$(xp)" "[\"lost\",20]|$((X0 + 20))" "not getting out (caught, out of time) pays 20 XP"

# a zombie run: each kill pays XP, more each wave; ending the run pays nothing more
X0=$(xp)
R=$(raid '{"action":"start","mode":"waves"}'); RID=$(echo "$R" | jq .raid)
K=$(raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":1}")
ok "$(echo "$K" | jq -c '[.pay, .wave, .xp]')|$(xp)" "[13,1,5]|$((X0 + 5))" "a kill on wave 1: \$13 and 5 XP"
ok "$(raid "{\"action\":\"kill\",\"raid\":$RID,\"wave\":3}" | jq -c '[.wave, .xp, has("unlocked")]')" "[3,7,false]" "wave 3: 7 XP a kill (no level up: no unlocked list)"
X0=$(xp)
ok "$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":false}" | jq '.xp // 0')|$(xp)" "0|$X0" "ending a zombie run pays no more (its kills did)"

# a guest stops at the guests' level cap
GT=$(curl -s -XPOST $B/api/guest -H "$J" -d '{}' | jq -r .token)
G=$(PSQL "SELECT id FROM players WHERE is_guest ORDER BY id DESC LIMIT 1")
PSQL "UPDATE players SET xp = 250 * 30 * 30 WHERE id = $G" >/dev/null
ok "$(PSQL "SELECT level FROM players WHERE id = $G")" "$(PSQL "SELECT value FROM settings WHERE key = 'guest.level_cap'")" "a guest's level stops at guest.level_cap"
[ -n "$GT" ] || true

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
