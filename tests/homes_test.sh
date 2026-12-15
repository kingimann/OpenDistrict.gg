#!/usr/bin/env bash
# Inside properties and cheaper property (080): anyone looks inside any property; only its owner furnishes it
# (furniture paid for, inside the room, moved and turned, sold back for decor.refund, walls and floor painted from the
# lists, at decor.paint_cost); property values scaled by economy.price_scale, income by the same.
#
# Usage: DB=openwar_test_d PORT=18097 tests/homes_test.sh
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
TOK=$(reg homeowner); SA="Authorization: Bearer $TOK"
TOK2=$(reg visitor); SB="Authorization: Bearer $TOK2"
P=$(PSQL "SELECT id FROM players WHERE username = 'homeowner'")
H=$(PSQL "SELECT id FROM properties WHERE category = 'house' AND owner_player_id IS NULL ORDER BY id LIMIT 1")
F=$(PSQL "SELECT id FROM properties WHERE owner_player_id IS NULL AND id <> $H ORDER BY id LIMIT 1")
PSQL "UPDATE properties SET owner_player_id = $P, acquired_at = now() WHERE id = $H; UPDATE players SET cash = 2000, bank = 0 WHERE id = $P" >/dev/null
decor() { curl -sS -XPOST $B/api/empire/decor -H "$J" -H "$1" -d "$2"; }

echo "prices"
ok "$(PSQL "SELECT setting_num('economy.price_scale', 1)")" "0.1" "values at a tenth"
RATIO=$(PSQL "SELECT round((property_value(p)::numeric / greatest(1, (property_floor_area(p) * c.price_per_m2 * r.price_factor * property_demand(p) * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level)))::numeric), 2) FROM properties p JOIN categories c ON c.code = p.category JOIN regions r ON r.id = p.region_id WHERE p.id = $H")
ok "$RATIO" "0.10" "a house's value is a tenth of what it was"

echo "looking inside"
V=$(decor "$SB" "{\"property\":$F,\"action\":\"view\"}")
ok "$(echo "$V" | jq -c '[.mine, .owned, .furnished, (.w >= 7), (.d >= 6), (.catalog | length) >= 20, .value > 0]')" '[false,false,false,true,true,true,true]' "anyone sees a property for sale: its room, the catalog, the price"
ok "$(decor "$SB" "{\"property\":$H,\"action\":\"view\"}" | jq -c '[.mine, .owned, .owner]')" '[false,true,"homeowner"]' "and someone's home"
ok "$(decor "$SB" "{\"property\":$H,\"action\":\"place\",\"kind\":\"sofa\",\"x\":1,\"y\":1}" | jq -r .error)" "only its owner can change it" "a visitor cannot furnish it"

echo "furnishing"
R=$(decor "$SA" "{\"property\":$H,\"action\":\"place\",\"kind\":\"sofa\",\"x\":1,\"y\":1,\"r\":0}")
ok "$(echo "$R" | jq -c '[(.items | length), .items[0].k, .cash]')" '[1,"sofa",1700]' "a sofa placed, \$300 paid"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"place\",\"kind\":\"bed\",\"x\":30,\"y\":1}" | jq -r .error)" "it does not fit there" "not outside the room"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"place\",\"kind\":\"pool_table\",\"x\":1,\"y\":3}" | jq -c '[(.items | length), .cash]')" '[2,500]' "a pool table, \$1,200"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"place\",\"kind\":\"safe\",\"x\":4,\"y\":1}" | jq -r .error)" "a safe costs \$900" "not without the money"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"move\",\"i\":0,\"x\":2,\"y\":1.5,\"r\":1}" | jq -c '.items[0] | [.x, .y, .r]')" '[2.00,1.50,1]' "moved and turned, free"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"remove\",\"i\":1}" | jq -c '[(.items | length), .cash]')" '[1,1100]' "the pool table sold back for half"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"paint\",\"wall\":\"#ff00ff\"}" | jq -r .error)" "not a colour we have" "only the colours on offer"
ok "$(decor "$SA" "{\"property\":$H,\"action\":\"paint\",\"wall\":\"#dfe8ee\",\"floor\":\"marble\"}" | jq -c '[.wall, .floor, .cash, .furnished]')" '["#dfe8ee","marble",950,true]' "walls and floor painted for \$150"
ok "$(decor "$SB" "{\"property\":$H,\"action\":\"view\"}" | jq -c '[.wall, (.items | length)]')" '["#dfe8ee",1]' "a visitor sees it as it is"

echo "passed: $pass, failed: $fail"
[ "$fail" -eq 0 ]
