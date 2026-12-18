#!/usr/bin/env bash
# Clothes to find (091): the wardrobe's hats, tops, trousers and shoes turn up in raid stashes (by each stash kind's
# chance, once a raid) and on searched zombie bodies; each piece says which wardrobe item it is (look), its name and
# rarity; it is kept when you get out and is worn in its place like any other clothes.
#
# Usage: DB=openwar_test_d PORT=18097 tests/wardrobe_test.sh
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

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg wduser1); A="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'wduser1'")
PSQL "UPDATE players SET cash = 1000 WHERE id = $P; UPDATE settings SET value = '0' WHERE key = 'raid.cooldown_s'" >/dev/null
# (103's checks on raids the game server does not run, off here: these tests open stashes and get out at once; 103's
# own rules are tested in tests/raid_authority_test.sh)
PSQL "UPDATE settings SET value = '0' WHERE key IN ('raid.open_gap_s', 'raid.min_out_s', 'raid.min_out_s_place')" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$A" -d '{"lon":-79.3852,"lat":43.6498}'
raid() { curl -sS -XPOST $B/api/empire/raid -H "$J" -H "$A" -d "$1"; }
inv() { curl -sS -XPOST $B/api/inv/$1 -H "$J" -H "$A" -d "$2"; }
me() { curl -sS $B/api/inv/me -H "$A"; }

ok "$(PSQL "SELECT count(*), count(DISTINCT slot) FROM wardrobe_items")" "232|4" "232 pieces of clothing in four places"
ok "$(PSQL "SELECT string_agg(code || ':' || equip, ',' ORDER BY code) FROM item_kinds WHERE code LIKE 'wd\_%'")" "wd_hat:head,wd_legs:legs,wd_shoes:feet,wd_top:body" "the four kinds are worn on the head, body, legs and feet"

# every listed stash gets a piece when its chance is 1
PSQL "UPDATE wardrobe_stash SET chance = 1" >/dev/null
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
want=$(PSQL "SELECT count(*) FROM inventories i JOIN raid_spots s ON s.n = i.raid_spot JOIN wardrobe_stash w ON w.stash = s.kind WHERE i.raid_id = $RID AND (SELECT count(*) FROM inv_items x WHERE x.inventory_id = i.id) > 0")
got=$(PSQL "SELECT count(*) FROM inv_items x JOIN inventories i ON i.id = x.inventory_id WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%'")
ok "$([ "$got" -gt 0 ] && [ "$got" = "$want" ] && echo yes)" "yes" "each stash of a listed kind holds a piece ($got)"
ok "$(PSQL "SELECT count(*) FROM inv_items x JOIN inventories i ON i.id = x.inventory_id LEFT JOIN wardrobe_items w ON w.id = x.meta->>'w'
          WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%' AND (w.id IS NULL OR x.kind <> 'wd_' || w.slot OR x.meta->>'raid' <> '$RID')")" "0" "each piece is a real wardrobe item of its kind, from this raid"
ok "$(PSQL "SELECT count(*) FROM inv_items x JOIN inventories i ON i.id = x.inventory_id JOIN raid_spots s ON s.n = i.raid_spot
          WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%' AND s.kind NOT IN (SELECT stash FROM wardrobe_stash)")" "0" "stashes not listed hold none"
raid '{"action":"start"}' >/dev/null
ok "$(PSQL "SELECT count(*) FROM inv_items x JOIN inventories i ON i.id = x.inventory_id WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%'")" "$got" "asking to start again (the raid is on) adds no more"

# the stash shows the piece's look, name and rarity
SI=$(PSQL "SELECT i.id FROM inventories i JOIN inv_items x ON x.inventory_id = i.id WHERE i.raid_id = $RID AND x.kind = 'wd_top' LIMIT 1")
[ -z "$SI" ] && SI=$(PSQL "SELECT i.id FROM inventories i JOIN inv_items x ON x.inventory_id = i.id WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%' LIMIT 1")
O=$(inv open "{\"inv\":$SI}")
T=$(echo "$O" | jq -c '[.other.items[] | select(.kind | startswith("wd_"))][0]')
LK=$(echo "$T" | jq -r .look); KD=$(echo "$T" | jq -r .kind)
ok "$(PSQL "SELECT name || ' ' || lower(k.label) || '|' || rarity FROM wardrobe_items w, item_kinds k WHERE w.id = '$LK' AND k.code = '$KD'")" "$(echo "$T" | jq -r '.name + "|" + (.rarity|tostring)')" "the stash shows the piece ($LK) by name and rarity"

# take it, get out, keep it, wear it
# (only the piece in the stash, and room for it: take-all fills the pockets in order)
PSQL "DELETE FROM inv_items WHERE inventory_id = $SI AND meta->>'w' IS DISTINCT FROM '$LK'; DELETE FROM inv_items WHERE inventory_id = inv_player($P) AND slot >= 0" >/dev/null
inv take "{\"inv\":$SI}" >/dev/null
E=$(raid "{\"action\":\"end\",\"raid\":$RID,\"out\":true}")
raid "{\"action\":\"cash\",\"raid\":$RID,\"sell\":[]}" >/dev/null
M=$(me)
S=$(echo "$M" | jq --arg l "$LK" '[.me.items[] | select(.look == $l)][0].slot')
ok "$(echo "$M" | jq --arg l "$LK" '[.me.items[] | select(.look == $l)] | length > 0')|$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = inv_player($P) AND meta ? 'raid'")" "true|0" "kept after getting out, and no longer tied to the raid"
U=$(curl -sS -XPOST $B/api/inv/use -H "$J" -H "$A" -d "{\"slot\":$S}")
WS=$(case $KD in wd_hat) echo -1;; wd_top) echo -2;; wd_legs) echo -3;; wd_shoes) echo -4;; esac)
ok "$(me | jq -r --argjson s "$WS" '[.me.items[] | select(.slot == $s)][0].look')" "$LK" "worn in its place ($WS), still that piece"

# chance 0: none; bodies: one roll when first searched
PSQL "UPDATE wardrobe_stash SET chance = 0" >/dev/null
R=$(raid '{"action":"start"}'); RID=$(echo "$R" | jq .raid)
ok "$(PSQL "SELECT count(*) FROM inv_items x JOIN inventories i ON i.id = x.inventory_id WHERE i.raid_id = $RID AND x.kind LIKE 'wd\_%'")" "0" "no clothes when the chances are 0"
PSQL "UPDATE wardrobe_stash SET chance = 1 WHERE stash = 'zombie'" >/dev/null
BI=$(raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":7}" | jq .inv)
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $BI AND kind LIKE 'wd\_%'")" "1" "a searched body can wear something worth taking"
raid "{\"action\":\"body\",\"raid\":$RID,\"zombie\":7}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $BI AND kind LIKE 'wd\_%'")" "1" "searching the same body again adds nothing"

# rarity follows the weights
PSQL "UPDATE wardrobe_rarity SET weight = CASE WHEN rarity = 3 THEN 1000000 ELSE 1 END" >/dev/null
ok "$(PSQL "SELECT count(*) FILTER (WHERE w.rarity = 3) >= 45 FROM generate_series(1, 50) g, LATERAL (SELECT wardrobe_roll(1) AS p) r JOIN wardrobe_items w ON w.id = r.p->'meta'->>'w'")" "t" "rarity weights decide what turns up"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
