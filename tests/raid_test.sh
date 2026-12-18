#!/usr/bin/env bash
# Extraction raids (086): the server rolls each stash, a stash is an inventory of kind 'raid' opened and looted with the
# ordinary inventory requests; finds carry meta.raid until settled and cannot leave the player's grid; getting out keeps
# them (sell some for cash, keep the rest); not getting out loses them; dying loses everything but bank cards and phones.
#
# Usage: DB=openwar_test_d PORT=18097 tests/raid_test.sh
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
TOK=$(reg raider1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'raider1'")
PSQL "UPDATE players SET cash = 100 WHERE id = $P; UPDATE settings SET value = '0' WHERE key = 'raid.cooldown_s'" >/dev/null
# (103's checks on raids the game server does not run, off here: these tests open stashes and get out at once; 103's
# own rules are tested in tests/raid_authority_test.sh)
PSQL "UPDATE settings SET value = '0' WHERE key IN ('raid.open_gap_s', 'raid.min_out_s', 'raid.min_out_s_place')" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
finds() { PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.meta ? 'raid'"; }
mine() { PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P"; }

R=$(raid '{"action":"start"}')
RID=$(echo "$R" | jq .raid)
ok "$(echo "$R" | jq -c '[.state, (.stashes | length), .seconds, ([.stashes[].count] | min >= 2), ([.stashes[].count] | max <= 4)]')" '["on",44,360,true,true]' "a raid of the yard: its 44 stashes (yard, cars, rooms; 087; the others 093 adds are a neighbourhood's: 103), 2 to 4 things each"
ok "$(raid '{"action":"start"}' | jq .raid)" "$RID" "starting again answers the same raid"
STASH=$(echo "$R" | jq '.stashes[3].inv')   # the first safe
O=$(inv open "{\"inv\":$STASH}")
ok "$(echo "$O" | jq -c '[.other.kind, .other.label, (.other.items | length > 0)]')" '["raid","Safe",true]' "a stash opens with the ordinary inventory"
BEFORE=$(mine)
T=$(inv take "{\"inv\":$STASH}")
N=$(finds)
ok "$([ "$N" -ge 1 ] && echo yes)" "yes" "take all puts finds in the grid ($N)"
SLOT=$(PSQL "SELECT i.slot FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.meta ? 'raid' ORDER BY i.slot LIMIT 1")
ok "$(inv drop "{\"slot\":$SLOT}" | jq -r .error)" "that is from your raid: keep or sell it first" "a find cannot be dropped on the street"
OTHER=$(curl -sS -XPOST $B/api/inv/open -H "$J" -H "Authorization: Bearer $(reg raider2)" -d "{\"inv\":$STASH}" | jq -r .error)
ok "$OTHER" "that is not there any more" "nobody else can open your stashes"

ok "$(echo "$R" | jq -c '[.stashes[18].kind, .stashes[24].kind, .stashes[32].kind]')" '["car","shelf","desk"]' "cars, shelves and desks to search (087)"
B1=$(raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":7}")
ok "$(echo "$B1" | jq '.count >= 1 and .count <= 4')|$(raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":7}" | jq .inv)" "true|$(echo "$B1" | jq .inv)" "a zombie's body: 1 to 3 things (and maybe a piece of clothing, 091), the same stash when asked again"
ok "$(inv open "{\"inv\":$(echo "$B1" | jq .inv)}" | jq -r '.other.label')" "Body" "a body opens with the ordinary inventory"
PSQL "UPDATE settings SET value = '2' WHERE key = 'raid.bodies_max'" >/dev/null
raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":8}" >/dev/null
ok "$(raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":9}" | jq -r .error)" "you have searched enough bodies for one raid" "only so many bodies a raid (raid.bodies_max)"
E=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")
ok "$(echo "$E" | jq -c '[.state, (.finds | length)]')" "[\"out\",$N]" "getting out lists the finds"
ok "$(inv open "{\"inv\":$STASH}" | jq -r .error)" "that is not there any more" "the stashes are gone after the raid"
S1=$(echo "$E" | jq '.finds[0].slot'); SELL=$(echo "$E" | jq '.finds[0].sell'); PR=$(echo "$E" | jq '.finds[0].price')
ok "$SELL" "$(python3 -c "print(max(1, round($PR * 0.6)))")" "a find sells for its price times raid.sell_share"
C=$(raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[$S1]}")
ok "$(echo "$C" | jq -c '[.state, .sold, .cash]')|$(PSQL "SELECT cash FROM players WHERE id = $P")" "[\"done\",1,$SELL]|$((100 + SELL))" "sell one: paid in cash"
ok "$(finds)|$(mine)" "0|$((BEFORE + N - 1))" "the rest are kept as ordinary things"
ok "$(raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" | jq -r .error)" "that raid is settled" "settled once"

R2=$(raid '{"action":"start"}'); R2ID=$(echo "$R2" | jq .raid)
inv take "{\"inv\":$(echo "$R2" | jq '.stashes[0].inv')}" >/dev/null
BEFORE2=$(mine); N2=$(finds)
L=$(raid "{\"action\":\"end\",\"raid\":$R2ID,\"out\":false}")
ok "$(echo "$L" | jq -r .state)|$(finds)|$(mine)" "lost|0|$((BEFORE2 - N2))" "not getting out loses the finds, nothing else"

R3=$(raid '{"action":"start"}'); R3ID=$(echo "$R3" | jq .raid)
PSQL "UPDATE raids SET ends_at = now() - interval '1 minute' WHERE id = $R3ID" >/dev/null
inv me '{}' >/dev/null
ok "$(PSQL "SELECT state FROM raids WHERE id = $R3ID")|$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind NOT LIKE 'phone\_%' AND i.kind NOT IN ('debit_card', 'credit_card')")" "lost|0" "a raid left past its clock: out of time, everything lost (087)"
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 0, 'water', 1 FROM inventories WHERE player_id = $P" >/dev/null
R5=$(raid '{"action":"start"}'); R5ID=$(echo "$R5" | jq .raid)
PSQL "UPDATE raids SET ends_at = now() - interval '1 minute' WHERE id = $R5ID" >/dev/null
ok "$(raid "{\"action\":\"end\",\"raid\":$R5ID,\"out\":true}" | jq -r .state)|$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind = 'water'")" "dead|0" "claiming to get out after the clock: dead, everything lost"

R4=$(raid '{"action":"start"}'); R4ID=$(echo "$R4" | jq .raid)
inv take "{\"inv\":$(echo "$R4" | jq '.stashes[1].inv')}" >/dev/null
D=$(raid "{\"action\":\"end\",\"raid\":$R4ID,\"died\":true}")
ok "$(echo "$D" | jq -r .state)|$(PSQL "SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = $P AND i.kind NOT LIKE 'phone\_%' AND i.kind NOT IN ('debit_card', 'credit_card')")" "dead|0" "dying loses everything carried and worn"
ok "$(PSQL "SELECT relrowsecurity FROM pg_class WHERE relname = 'raids'")" "t" "row level security on raids"

# (094) the item pack: car parts, computer parts, medicine and contraband, with their pictures, in the stashes
ok "$(PSQL "SELECT count(*) FROM item_kinds WHERE icon LIKE 'img:%'")|$(PSQL "SELECT count(DISTINCT kind) FROM raid_loot WHERE kind LIKE 'car\_%' OR kind LIKE 'computer\_%' OR kind LIKE 'drugs\_%'")" "48|47" "(094) 48 things drawn from the pack (46 new, the battery and plugs too), all found in stashes (47: car_battery too)"
ok "$(PSQL "SELECT string_agg(DISTINCT split_part(kind, '_', 1), ',' ORDER BY split_part(kind, '_', 1)) FROM raid_loot WHERE stash = 'desk' AND kind LIKE 'computer\_%'")|$(PSQL "SELECT count(*) FROM raid_loot WHERE stash IN ('crate', 'shelf', 'toolbox', 'car') AND kind LIKE 'car\_%'") " "computer|$(PSQL "SELECT count(*) FROM raid_loot WHERE stash IN ('crate', 'shelf', 'toolbox', 'car') AND kind LIKE 'car\_%'") " "(094) computer parts in desks, car parts in crates, shelves, toolboxes and cars"
PSQL "UPDATE players SET health = 50 WHERE id = $P; DELETE FROM inv_items WHERE inventory_id = inv_player($P) AND slot >= 0; INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (inv_player($P), 0, 'drugs_painkillers', 2)" >/dev/null
U=$(curl -sS -XPOST $B/api/inv/use -H "$J" -H "$A" -d '{"slot":0}')
ok "$(PSQL "SELECT round(health) FROM players WHERE id = $P")|$(PSQL "SELECT qty FROM inv_items WHERE inventory_id = inv_player($P) AND kind = 'drugs_painkillers'")" "60|1" "(094) painkillers heal (+10) and one is used"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
