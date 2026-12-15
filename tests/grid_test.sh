#!/usr/bin/env bash
# The grid inventory (067): things take up more than one cell (item_kinds.w × h, turned with meta.rot), a player's
# inventory is a set of sections (the pockets, and one for each worn thing with room), moves must fit exactly, things
# put in by the game go to the first place they fit, stacks split by a move with a count, and a worn thing with things in
# its section stays on.
# Usage: DB=openwar_test_d PORT=18097 tests/grid_test.sh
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
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

TOK=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"gridder","password":"gridder-password-1"}' | jq -r .token)
SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'gridder'")
INV=$(PSQL "SELECT inv_player($P)")
iv() { curl -sS -XPOST "$B/api/inv/$1" -H "$J" -H "$SA" -d "$2"; }
mv() { iv move "{\"from\":{\"inv\":\"me\",\"slot\":$1},\"to\":{\"inv\":\"me\",\"slot\":$2}${3:+,$3}}"; }
at() { iv me '{}' | jq -c "[.me.items[] | select(.slot == $1) | [.kind, .qty, .w, .h, .rot]] | first"; }
give() { PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, $1, '$2', ${3:-1})" >/dev/null; }

echo "sections and sizes"
R=$(iv me '{}')
ok "$(echo "$R" | jq -c '[.me.sections[] | [.label, .offset, .cols, .rows, .equip]]')" '[["Pockets",0,6,1,null],["Hoodie",200,2,1,"body"],["Jeans",300,2,1,"legs"]]' "the pockets (6×1), and a section for the hoodie and the jeans"
ok "$(echo "$R" | jq -c '.me.slots')" "10" "ten cells in all"
ok "$(echo "$R" | jq -c '[.me.items[] | select(.slot == -2) | [.kind, .w, .h]] | first')" '["hoodie",2,1]' "a hoodie takes two cells"
ok "$(PSQL "SELECT string_agg(code || ':' || w || 'x' || h, ',' ORDER BY code) FROM item_kinds WHERE code IN ('laptop', 'study_books', 'small_backpack', 'large_backpack', 'duffel', 'water')")" \
   "duffel:3x2,laptop:2x1,large_backpack:2x3,small_backpack:2x2,study_books:1x2,water:1x1" "sizes in cells: configurable in item_kinds"
CS=$(PSQL "SELECT slot FROM inv_items WHERE inventory_id = $INV AND kind = 'cash'")
ok "$CS" "301" "your cash is in the last cell there is: the jeans' back pocket"

echo "putting things in: the first place they fit"
give 0 laptop
ok "$(at 0)" '["laptop",1,2,1,false]' "a laptop at the first pocket takes two"
give 0 water 3
ok "$(at 2)" '["water",3,1,1,false]' "water given to a taken cell goes to the next free one"
give 0 study_books
ok "$(at 3)" '["study_books",1,2,1,true]' "books (1×2) fit no one-row section standing up: they are turned to fit"
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV AND kind = 'study_books'" >/dev/null
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT $INV, g, 'energy_bar', 1 FROM unnest(ARRAY[3, 4, 200]) g" >/dev/null
ok "$(PSQL "DO \$\$ BEGIN INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'laptop', 1); EXCEPTION WHEN OTHERS THEN RAISE NOTICE '%', SQLERRM; END \$\$" 2>&1 | grep -o 'no room[^"]*' | head -1)" "no room: your pockets are full" "a second laptop fits nowhere either way: refused, not lost"
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $INV AND kind = 'laptop'")" "1" "(nothing was put anywhere)"
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV AND kind = 'energy_bar'" >/dev/null

echo "moves fit exactly where they are dropped"
ok "$(mv 0 1 | jq -r .error)" "it does not fit there" "a laptop dropped one over runs over the water"
ok "$(mv 0 4 | jq -c '[.error, (.me.items[] | select(.kind == "laptop") | .slot)]')" '[null,4]' "on the last two pockets: fine"
ok "$(mv 4 5 | jq -r .error)" "it does not fit there" "half out of the pockets: no"
ok "$(mv 4 3 | jq -c '[.error, (.me.items[] | select(.kind == "laptop") | .slot)]')" '[null,3]' "shifted one cell over itself: fine"
ok "$(mv 3 300 | jq -r .error)" "it does not fit there" "the jeans have one cell free, not two"
mv 301 5 >/dev/null
ok "$(mv 3 300 | jq -c '[.error, (.me.items[] | select(.kind == "laptop") | .slot)]')" '[null,300]' "with the cash moved out, it goes in"
ok "$(mv 2 299 | jq -r .error)" "no such slot" "a cell no section has: no"
ok "$(mv 300 0 '"rot":true' | jq -r .error)" "it does not fit there" "turned on its end, a laptop does not fit in a row of pockets"

echo "turning"
PSQL "DELETE FROM inv_items WHERE inventory_id = $INV AND slot = -2" >/dev/null
ok "$(iv me '{}' | jq -c '[.me.sections[].label] | join(",")')" '"Pockets,Jeans"' "the hoodie gone: its section goes"
give -2 jacket
ok "$(iv me '{}' | jq -c '[.me.sections[] | select(.equip == "body") | [.label, .offset, .cols, .rows]] | first')" '["Work jacket",200,2,2]' "a work jacket has a 2×2 section"
ok "$(mv 300 200 '"rot":true' | jq -c '[.error, (.me.items[] | select(.kind == "laptop") | [.slot, .w, .h, .rot])]')" '[null,[200,1,2,true]]' "the laptop turned on the way into it: 1×2"
ok "$(mv 2 201 '"qty":1' | jq -c '[.error, (.me.items[] | select(.kind == "water") | .slot)]')" '[null,2,201]' "a water beside it"
ok "$(mv 200 200 '"rot":false' | jq -r .error)" "it does not fit there" "turned back where it lies, it would run over the water"
mv 201 2 >/dev/null
ok "$(mv 200 200 '"rot":false' | jq -c '[.error, (.me.items[] | select(.kind == "laptop") | [.slot, .w, .h, .rot])]')" '[null,[200,2,1,false]]' "with the water gone, it turns back in place"

echo "stacks and splitting"
ok "$(mv 2 3 '"qty":1' | jq -c '[(.me.items[] | select(.kind == "water") | [.slot, .qty])]')" '[[2,2],[3,1]]' "a move with a count splits the stack"
ok "$(mv 3 2 | jq -c '[(.me.items[] | select(.kind == "water") | [.slot, .qty])]')" '[[2,3]]' "dropped back on it: one stack again"
ok "$(mv 2 3 '"qty":9' | jq -c '[(.me.items[] | select(.kind == "water") | [.slot, .qty])]')" '[[3,3]]' "a count over the stack moves all of it"

echo "worn things with things in them"
ok "$(mv -2 0 | jq -r .error)" "empty it first: there are things in it" "a jacket with a laptop in it stays on"
mv 200 0 >/dev/null
mv 3 4 >/dev/null
R=$(mv -2 2)
ok "$(echo "$R" | jq -c '[.error, ([.me.sections[].label] | join(",")), .me.slots]')" '[null,"Pockets,Jeans",8]' "emptied, it comes off to two free pockets, and its section goes"
ok "$(echo "$R" | jq -c '[.me.items[] | select(.kind == "jacket") | [.slot, .w, .h]] | first')" '[2,2,1]' "folded: 2×1"
ok "$(mv 2 -2 | jq -c '[.error, .me.slots]')" '[null,12]' "put back on: four cells again"

echo "worn bags"
give -5 small_backpack
R=$(iv me '{}')
ok "$(echo "$R" | jq -c '[.me.sections[] | select(.equip == "back") | [.offset, .cols, .rows]] | first')" '[500,3,2]' "a small backpack: a 3×2 section at 500"
give 0 study_books
ok "$(PSQL "SELECT slot FROM inv_items WHERE inventory_id = $INV AND kind = 'study_books'")" "200" "now the books (1×2) fit: in the jacket"
ok "$(mv 200 502 | jq -c '[.error, (.me.items[] | select(.kind == "study_books") | .slot)]')" '[null,502]' "into the bag's last column"
ok "$(mv 502 505 | jq -r .error)" "it does not fit there" "but not hanging out of its bottom"

echo "the client's view"
R=$(iv me '{}')
ok "$(echo "$R" | jq -c '[.me.items[] | select(.w == null or .h == null or .rot == null)] | length')" "0" "every thing says its size and whether it is turned"
ok "$(echo "$R" | jq -c '[.me.sections | length, (.[0].offset)]')" '[4,0]' "sections in order: pockets, jacket, jeans, bag"

echo "a starter phone (069)"
PSQL "UPDATE settings SET value = '1' WHERE key = 'phone.starter_tier'" >/dev/null
T2=$(curl -s -XPOST $B/api/register -H "$J" -d '{"username":"newcomer","password":"newcomer-password-1"}' | jq -r .token)
P2=$(PSQL "SELECT id FROM players WHERE username = 'newcomer'")
ok "$(PSQL "SELECT tier || ':' || state || ':' || paid FROM player_phones WHERE player_id = $P2")" "1:held:0" "a new player has a flip phone, free"
ok "$(curl -sS -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $T2" -d '{}' | jq -c '[.me.items[] | select(.kind == "phone_1") | .slot]')" "[0]" "in the first pocket"
ok "$(PSQL "SELECT count(*) FROM phone_texts WHERE player_id = $P2 AND body LIKE 'Welcome! Here is a flip phone%'")" "1" "with a welcome text and their number"
PSQL "SELECT phone_starter($P2)" >/dev/null
ok "$(PSQL "SELECT count(*) FROM player_phones WHERE player_id = $P2")" "1" "only once"
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null
ok "$(PSQL "SELECT count(*) FROM player_phones WHERE player_id = $P")" "0" "none for a player made while it was off (phone.starter_tier 0)"

echo
echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
