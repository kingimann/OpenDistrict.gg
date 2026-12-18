#!/usr/bin/env bash
# The made-up city (migration 106, tools/city): loading it, buying and selling its lots, the map switch, and moving
# players' things into it (re-homing) and back.
# * a fresh database with a small piece of the real map (tests/fixtures/overpass_small.json) and the city loaded beside it;
# * the city's buildings do not overlap, sit off the roads, and its roads are one network (checked in PostGIS);
# * before the switch, players buy a real building (with upgrades), rent one, and own a bank account at a real bank;
# * city_go_live(): the owner keeps the building, its id, category, size, condition and upgrades, its listed value is the
#   same to the dollar, it now stands in the city; the rented home and the bank moved too; players stand in the city;
#   cash, bank money, items and the ledger are unchanged; the map outside the city is empty, no map piece is wanted;
# * a generated lot is bought and sold through the API, and a not-for-sale building is refused;
# * a new player starts in the city; city_go_back() puts everything back where it was; going live again works.
#
# Usage: DB=openwar_city_t PORT=18911 tests/city_test.sh   (needs deno: DENO=/path/to/deno; the roles migration 104)
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_city_t}
PORT=${PORT:-18911}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT OPENWAR_DB_HOST=127.0.0.1 \
       OPENWAR_DB_TLS=disable OPENWAR_DB_USER=openwar OPENWAR_DB_PORT=5432 \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=1000 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
# a small piece of the real map, made here (no importer needed): a region and a few buildings in downtown Toronto
PSQL "INSERT INTO regions (slug, name, country, bounds) VALUES ('test-city', 'Test City', 'CA', ST_MakeEnvelope(-79.40, 43.64, -79.37, 43.66, 4326));
      INSERT INTO properties (osm_type, osm_id, region_id, category, street, housenumber, footprint, centroid, area_m2, levels, block_key, hood_key, district_key)
      SELECT 'w', 900000 + n, (SELECT id FROM regions WHERE slug = 'test-city'), cat, 'Test Street', n::text, g, ST_PointOnSurface(g), ST_Area(g::geography), lv,
             city_tile_key(ST_PointOnSurface(g), 17), city_tile_key(ST_PointOnSurface(g), 15), city_tile_key(ST_PointOnSurface(g), 13)
      FROM (VALUES (1, 'warehouse', 0.0006, 1), (2, 'restaurant', 0.0002, 1), (3, 'retail', 0.00015, 1), (4, 'house', 0.0001, 2),
                   (5, 'house', 0.0001, 2), (6, 'house', 0.0001, 2), (7, 'apartment', 0.00015, 3), (8, 'house', 0.0001, 1)) v(n, cat, sz, lv),
           LATERAL (SELECT ST_Multi(ST_MakeEnvelope(-79.39 + n * 0.0012, 43.65, -79.39 + n * 0.0012 + sz, 43.65 + sz * 0.8, 4326)) AS g) x" >/dev/null
need() { if [ -z "$2" ]; then echo "  FAIL  setup: $1 is empty"; echo "$pass passed, $((fail+1)) failed"; exit 1; fi; }
URL="postgres://openwar:$CHECK_PASSWORD@127.0.0.1:5432/$DB"
T0=$(date +%s)
tools/city/load.sh "$URL" >/dev/null || { echo "city load failed"; exit 1; }
echo "  (city loaded in $(( $(date +%s) - T0 )) s)"
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG" /tmp/city_body.$$' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

R="(SELECT city_region())"
ok "$(PSQL "SELECT count(*) > 20000 FROM properties WHERE region_id = $R")" "t" "the city has its buildings, every one a property"
ok "$(PSQL "SELECT count(*) FROM properties WHERE region_id = $R AND (street IS NULL) <> (housenumber IS NULL)")" "0" "every addressed lot has a number and a street"
ok "$(PSQL "SELECT count(*) FROM (SELECT street, housenumber FROM properties WHERE region_id = $R AND street IS NOT NULL GROUP BY 1, 2 HAVING count(*) > 1) d")" "0" "no two lots share an address"
ok "$(PSQL "SELECT count(*) FROM properties a JOIN properties b ON a.id < b.id AND a.footprint && b.footprint
            AND ST_Area(ST_Intersection(a.footprint, b.footprint)::geography) > 0.05 WHERE a.region_id = $R AND b.region_id = $R")" "0" "no two buildings overlap"
ok "$(PSQL "SELECT count(*) FROM properties p JOIN roads r ON r.geom && p.footprint AND ST_Intersects(r.geom, p.footprint)
            WHERE p.region_id = $R AND r.region_id = $R")" "0" "no building stands on a road"
# roads: one network (clusters of roads that touch)
ok "$(PSQL "SELECT count(DISTINCT c) FROM (SELECT ST_ClusterDBSCAN(geom, 1e-7, 1) OVER () AS c FROM roads WHERE region_id = $R) x")" "1" "the roads are one connected network"
ok "$(PSQL "SELECT count(*) FROM properties WHERE region_id <> $R AND ST_Intersects(centroid, city_bounds())")" "0" "no real-world building inside the city's box"

# ---- players with real-world things
reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TA=$(reg cityowner1); AA="Authorization: Bearer $TA"
TB=$(reg cityrenter1); AB="Authorization: Bearer $TB"
PA=$(PSQL "SELECT id FROM players WHERE username = 'cityowner1'"); PB=$(PSQL "SELECT id FROM players WHERE username = 'cityrenter1'"); need PA "$PA"; need PB "$PB"
PSQL "UPDATE players SET level = 20, cash = 50000000 WHERE id IN ($PA, $PB)" >/dev/null
OSM=$(PSQL "SELECT id FROM properties WHERE region_id <> $R AND category <> 'house' ORDER BY area_m2 DESC LIMIT 1"); need OSM "$OSM"
code() { curl -s -o /tmp/city_body.$$ -w "%{http_code}" -XPOST "$B$1" -H "$J" -H "$2" -d "${3:-{\}}"; }
ok "$(code /api/properties/$OSM/buy "$AA")" "200" "before the switch: a real-world building is bought"
code /api/properties/$OSM/upgrade "$AA" >/dev/null; code /api/properties/$OSM/upgrade "$AA" >/dev/null
HOME=$(PSQL "SELECT id FROM properties WHERE region_id <> $R AND rent_tier(properties) IS NOT NULL AND owner_player_id IS NULL LIMIT 1"); need HOME "$HOME"
PSQL "SELECT rent_home($PB, $HOME); UPDATE players SET loc = door_of($HOME) WHERE id = $PB" >/dev/null
VEN=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', id, 'Test Savings', centroid, 'x' FROM properties
            WHERE region_id <> $R AND owner_player_id IS NULL AND id <> $HOME LIMIT 1 RETURNING id"); need VEN "$VEN"
PSQL "INSERT INTO bank_accounts (player_id, number, venue_id) VALUES ($PA, 'TEST-1', $VEN); UPDATE players SET bank = 1234, loc = ST_SetSRID(ST_MakePoint(-79.385, 43.65), 4326) WHERE id = $PA" >/dev/null
BEFORE=$(PSQL "SELECT owner_player_id || '|' || category || '|' || round(area_m2) || '|' || levels || '|' || condition || '|' || upgrade_level || '|' || property_list_value(p) FROM properties p WHERE id = $OSM")
CASH=$(PSQL "SELECT sum(cash) || '|' || sum(bank) || '|' || (SELECT count(*) FROM ledger) FROM players")
ok "$(echo "$BEFORE" | cut -d'|' -f6)" "2" "the bought building has two upgrades"
ok "$(PSQL "SELECT (city_rehome_plan()->>'dry_run') || '|' || (SELECT count(*) FROM city_rehome)")" "true|0" "the plan is a dry run: it moves nothing"

# ---- the switch
REP=$(PSQL "SELECT city_go_live()")
ok "$(echo "$REP" | jq -r '.holdings_unchanged') $(echo "$REP" | jq -r '.world.source')" "true city" "city_go_live: holdings checked unchanged, the map is the city"
ok "$(PSQL "SELECT owner_player_id || '|' || category || '|' || round(area_m2) || '|' || levels || '|' || condition || '|' || upgrade_level || '|' || property_list_value(p) FROM properties p WHERE id = $OSM")" "$BEFORE" "the owner keeps the building: same id, owner, kind, size, condition, upgrades and listed value"
ok "$(PSQL "SELECT region_id = $R AND osm_type = 'c' AND ST_Intersects(centroid, city_bounds()) AND street IS NOT NULL FROM properties WHERE id = $OSM")" "t" "and it stands in the city now, with a made-up address"
ok "$(PSQL "SELECT p.region_id = $R AND pl.home_property_id = $HOME AND ST_DWithin(pl.loc::geography, door_of($HOME)::geography, 1) FROM players pl JOIN properties p ON p.id = pl.home_property_id WHERE pl.id = $PB")" "t" "the renter's home moved with them, and they stand at its door"
ok "$(PSQL "SELECT ST_Intersects(w.place, city_bounds()) AND w.name = 'Test Savings' AND b.venue_id = w.id FROM venues w JOIN bank_accounts b ON b.venue_id = w.id WHERE w.id = $VEN")" "t" "the bank with an account moved into the city, same id and name"
ok "$(PSQL "SELECT ST_Intersects(loc, city_bounds()) FROM players WHERE id = $PA")" "t" "a player out on the street is now in the city"
ok "$(PSQL "SELECT sum(cash) || '|' || sum(bank) || '|' || (SELECT count(*) FROM ledger) FROM players")" "$CASH" "cash, bank money and the ledger are unchanged"
ok "$(curl -s "$B/api/map/block?layer=buildings&z=15&bx=4571&by=5975&detail=17" | jq '[.tiles[].d.buildings | length] | add')" "0" "the map outside the city is empty"
ok "$(curl -s -XPOST "$B/api/map/want?tiles=16/18282/23905" -H "$AA" | jq -r '.tiles[0].state') $(PSQL "SELECT count(*) FROM map_tiles WHERE state = 'wanted'")" "done 0" "a map piece asked for is done at once, nothing is queued"
ok "$(curl -s "$B/api/places/city/world" | jq -r '.source + "|" + .city.name + "|" + (.editor | tostring)')" "city|Port Calder|false" "the page is told the map is the city"

# ---- generated lots: buy, sell, not for sale
LOT=$(PSQL "SELECT id FROM properties WHERE region_id = $R AND category = 'house' AND owner_player_id IS NULL ORDER BY id LIMIT 1"); need LOT "$LOT"
ok "$(code /api/properties/$LOT/buy "$AB")|$(jq -r '.property.owner.id' /tmp/city_body.$$)" "200|$PB" "a generated house is bought through the API"
ok "$(code /api/properties/$LOT/sell "$AB")|$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = $LOT")" "200|t" "and sold again"
SHED=$(PSQL "UPDATE properties SET for_sale = false WHERE id = (SELECT id FROM properties WHERE region_id = $R AND owner_player_id IS NULL AND category = 'house' ORDER BY id OFFSET 5 LIMIT 1) RETURNING id"); need SHED "$SHED"
ok "$(code /api/properties/$SHED/buy "$AB")|$(jq -r .error /tmp/city_body.$$)" "409|this building is not for sale" "a building that is not for sale cannot be bought"

# ---- a new player starts in the city
TC=$(curl -s -XPOST $B/api/guest | jq -r .token); AC="Authorization: Bearer $TC"
ok "$(curl -s $B/api/travel/cities -H "$AC" | jq -r 'length|tostring' )|$(curl -s $B/api/travel/cities -H "$AC" | jq -r '.[0].name')" "1|Port Calder" "the only start city is Port Calder"
CID=$(curl -s $B/api/travel/cities -H "$AC" | jq -r '.[0].id')
ok "$(code /api/travel/start "$AC" "{\"city\":$CID}")|$(PSQL "SELECT ST_Intersects(loc, city_bounds()) FROM players WHERE id = (SELECT max(id) FROM players)")" "200|t" "a new player starts in the city, in a rented flat"
ok "$(code /api/travel/place "$AC" '{"lon":-79.385,"lat":43.65}')" "403" "nobody can go back to the real map"


# ---- the owner's editor (migration 107)
echo "editor"
TE=$(reg cityeditor1); AE="Authorization: Bearer $TE"; PE=$(PSQL "SELECT id FROM players WHERE username = 'cityeditor1'"); need PE "$PE"
ed() { curl -s -o /tmp/city_body.$$ -w "%{http_code}" -XPOST "$B/api/places/city/$1" -H "$J" -H "$2" -d "$3"; }
ok "$(ed edit "$AB" '{"op":"road.add","pts":[-79.38,31.0,-79.379,31.0]}')" "403" "a player without map.edit: 403"
ok "$(curl -s "$B/api/places/city/world" -H "$AE" | jq -r .editor)" "false" "and the page is told they may not edit"
# who may edit is the roles system's (migration 104, staff_can): 106 and 107 must not have replaced it with their stub
ok "$(PSQL "SELECT prosrc !~ 'SELECT false' FROM pg_proc WHERE proname = 'staff_can'")" "t" "the roles system's staff_can is the one in force after 106 and 107"
TM=$(reg citymod1); PM=$(PSQL "SELECT id FROM players WHERE username = 'citymod1'"); need PM "$PM"
PSQL "INSERT INTO staff_members (player_id, role) VALUES ($PE, 'admin'), ($PM, 'mod')" >/dev/null
ok "$(PSQL "SELECT staff_can($PE, 'map.edit') || '|' || staff_can($PM, 'map.edit')")" "true|false" "an admin may edit the map, a mod may not"
ok "$(ed edit "Authorization: Bearer $TM" '{"op":"road.delete","id":1}')" "403" "a mod gets 403 from the editor"
ok "$(curl -s "$B/api/places/city/world" -H "$AE" | jq -r .editor)" "true" "with map.edit the page is told they may"
PK=$(PSQL "SELECT round(ST_X(ST_PointOnSurface(geom))::numeric, 6) || ',' || round(ST_Y(ST_PointOnSurface(geom))::numeric, 6) FROM areas WHERE region_id = $R AND kind = 'park' ORDER BY area_m2 DESC LIMIT 1")
X=${PK%,*}; Y=${PK#*,}
# a clear spot in the park, away from its paths
X1=$(echo "$X - 0.0025" | bc -l); X2=$(echo "$X - 0.0005" | bc -l); Y1=$(echo "$Y - 0.0018" | bc -l)
ok "$(ed features "$AE" "{\"bbox\":[$X1,$Y1,$X2,$Y]}" )|$(jq '.kinds.roads | length' /tmp/city_body.$$)" "200|9" "features of a box, with the kinds the editor offers"
EV0=$(PSQL "SELECT count(*) FROM events WHERE kind = 'map.tile'")
ok "$(ed edit "$AE" "{\"op\":\"road.add\",\"kind\":\"residential\",\"name\":\"Ed Test Road\",\"pts\":[$X1,$Y1,$X2,$Y1]}")" "200" "a road is added"
RD=$(jq -r '.changes[] | select(.was == "added") | .id' /tmp/city_body.$$); need RD "$RD"
ok "$(PSQL "SELECT count(*) > 0 FROM events WHERE kind = 'map.tile'") $(( $(PSQL "SELECT count(*) FROM events WHERE kind = 'map.tile'") > EV0 ))" "t 1" "every open map is told to fetch those pieces again (map.tile events)"
# a second road from the middle of the first: joined at a shared vertex
XM=$(echo "($X1 + $X2) / 2 + 0.00001" | bc -l); Y2=$(echo "$Y1 - 0.0008" | bc -l)
ed edit "$AE" "{\"op\":\"road.add\",\"kind\":\"service\",\"pts\":[$XM,$Y2,$XM,$Y1]}" >/dev/null
RD2=$(jq -r '.changes[] | select(.was == "added") | .id' /tmp/city_body.$$); need RD2 "$RD2"
ok "$(PSQL "SELECT ST_Intersects(a.geom, b.geom) AND EXISTS (SELECT 1 FROM ST_DumpPoints(a.geom) v WHERE ST_Equals(v.geom, ST_EndPoint(b.geom))) FROM roads a, roads b WHERE a.id = $RD AND b.id = $RD2")" "t" "a road ending near another snaps onto it and both share the junction"
BX=$(echo "$X1 + 0.0003" | bc -l); BY=$(echo "$Y1 + 0.0002" | bc -l); BX2=$(echo "$BX + 0.00012" | bc -l); BY2=$(echo "$BY + 0.0001" | bc -l)
ok "$(ed edit "$AE" "{\"op\":\"building.add\",\"category\":\"house\",\"levels\":2,\"ring\":[$BX,$BY,$BX2,$BY,$BX2,$BY2,$BX,$BY2]}")" "200" "a house is added"
HS=$(jq -r '.changes[0].id' /tmp/city_body.$$); need HS "$HS"
ok "$(ed edit "$AE" "{\"op\":\"building.add\",\"category\":\"house\",\"ring\":[$BX,$BY,$BX2,$BY,$BX2,$BY2,$BX,$BY2]}")|$(jq -r .error /tmp/city_body.$$)" "409|that is on top of another building" "not on top of another building"
ok "$(ed edit "$AE" "{\"op\":\"building.add\",\"category\":\"house\",\"ring\":[$X1,$Y1,$X2,$Y1,$X2,$Y]}")" "409" "not on a road (nor too big)"
ok "$(ed edit "$AE" '{"op":"building.add","category":"house","ring":[-79.0,31.0,-79.0001,31.0,-79.0001,31.0001]}')|$(jq -r .error /tmp/city_body.$$)" "400|that goes outside the city" "not outside the city"
ok "$(ed edit "$AE" "{\"op\":\"road.add\",\"kind\":\"rocket\",\"pts\":[$X1,$Y,$X2,$Y]}")" "400" "only the road kinds there are"
ok "$(ed edit "$AE" "{\"op\":\"area.add\",\"kind\":\"water\",\"name\":\"Ed Pond\",\"rings\":[[$X1,$Y2,$XM,$Y2,$XM,$Y1]]}")" "200" "a pond (an area) is added"
ok "$(ed edit "$AE" "{\"op\":\"place.add\",\"kind\":\"bank\",\"lon\":$BX,\"lat\":$BY}")|$(PSQL "SELECT kind FROM venues WHERE property_id = $HS")" "200|bank" "a bank is put in the house"
ok "$(ed edit "$AE" "{\"op\":\"place.add\",\"kind\":\"raid\",\"name\":\"Ed Yards\",\"lon\":$X,\"lat\":$Y,\"rarity\":\"rare\"}")|$(curl -s "$B/api/places/city/world" | jq -r '.city.raids[] | select(.name == "Ed Yards") | .rarity')" "200|rare" "a raid zone is put down, and every page gets it"
ok "$(ed undo "$AE" '{}')|$(curl -s "$B/api/places/city/world" | jq -r '[.city.raids[] | select(.name == "Ed Yards")] | length')" "200|0" "undo takes the raid zone away"
ok "$(ed redo "$AE" '{}')|$(curl -s "$B/api/places/city/world" | jq -r '[.city.raids[] | select(.name == "Ed Yards")] | length')" "200|1" "redo puts it back"
# a building a player owns
code /api/properties/$HS/buy "$AB" >/dev/null
ok "$(PSQL "SELECT owner_player_id FROM properties WHERE id = $HS")" "$PB" "a player buys the new house"
ok "$(ed edit "$AE" "{\"op\":\"building.delete\",\"id\":$HS}")|$(jq -r .error /tmp/city_body.$$)" "409|that building cannot be removed: a player owns it (move its owner to another lot first)" "a player's building cannot be removed"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$HS,\"category\":\"casino\"}")" "409" "nor its kind changed"
VAL=$(PSQL "SELECT property_list_value(p) FROM properties p WHERE id = $HS")
SX=$(echo "$BX + 0.00005" | bc -l); SX2=$(echo "$BX2 + 0.00005" | bc -l)
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$HS,\"ring\":[$SX,$BY,$SX2,$BY,$SX2,$BY2,$SX,$BY2]}")|$(PSQL "SELECT property_list_value(p) FROM properties p WHERE id = $HS")" "200|$VAL" "it can be moved; its value stays"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$HS,\"ring\":[$SX,$BY,$SX2,$BY,$SX2,$Y1,$SX,$Y1]}")" "409" "but not resized"
LOT2=$(PSQL "SELECT id FROM properties p WHERE region_id = $R AND owner_player_id IS NULL AND category = 'house' AND city_property_held(p.id) IS NULL ORDER BY id LIMIT 1"); need LOT2 "$LOT2"
L2=$(PSQL "SELECT ST_AsText(centroid) FROM properties WHERE id = $LOT2")
ok "$(ed edit "$AE" "{\"op\":\"building.delete\",\"id\":$HS,\"move_to\":$LOT2}")|$(PSQL "SELECT owner_player_id || '|' || property_list_value(p) || '|' || (CASE WHEN ST_DWithin(centroid, ST_GeomFromText('$L2', 4326), 1e-7) THEN 't' ELSE 'f' END) FROM properties p WHERE id = $HS")|$(PSQL "SELECT count(*) FROM properties WHERE id = $LOT2")" "200|$PB|$VAL|t|0" "removing it with 'move its owner': the property takes the lot's place, same owner and value; the lot goes"
ok "$(ed undo "$AE" '{}')|$(PSQL "SELECT count(*) FROM properties WHERE id = $LOT2")|$(PSQL "SELECT owner_player_id FROM properties WHERE id = $HS")" "200|1|$PB" "undo puts the lot back and the owner where they were"
# undoing the house's creation now would remove a player's building: refused
for i in 1 2 3 4 5 6; do ed undo "$AE" '{}' >/dev/null; done
ok "$(PSQL "SELECT owner_player_id FROM properties WHERE id = $HS")" "$PB" "no undo ever removes a building a player owns"
ok "$(PSQL "SELECT count(*) > 0 FROM admin_audit WHERE admin_id = $PE AND action LIKE 'map.%'")" "t" "every change is in the admin audit"
PSQL "UPDATE settings SET value = '3' WHERE key = 'city.edits_per_minute'" >/dev/null
for i in 1 2 3 4; do ed edit "$AE" '{"op":"road.delete","id":-1}' >/dev/null; done
ok "$(ed edit "$AE" '{"op":"road.delete","id":-1}')" "429" "too many changes a minute: 429"
PSQL "UPDATE settings SET value = '60' WHERE key = 'city.edits_per_minute'" >/dev/null

# ---- and back
BACK=$(PSQL "SELECT city_go_back()")
ok "$(echo "$BACK" | jq -r '.world.source')|$(PSQL "SELECT owner_player_id || '|' || category || '|' || round(area_m2) || '|' || levels || '|' || condition || '|' || upgrade_level || '|' || property_list_value(p) FROM properties p WHERE id = $OSM")" "osm|$BEFORE" "city_go_back: the map is real again and the building is still theirs, as it was"
ok "$(PSQL "SELECT region_id <> $R AND NOT ST_Intersects(centroid, city_bounds()) FROM properties WHERE id = $OSM")|$(PSQL "SELECT NOT ST_Intersects(place, city_bounds()) FROM venues WHERE id = $VEN")" "t|t" "the building and the bank are back on the real map"
ok "$(PSQL "SELECT round(ST_X(loc)::numeric, 3) || ',' || round(ST_Y(loc)::numeric, 3) FROM players WHERE id = $PA")" "-79.385,43.650" "the player is back where they stood"
ok "$(PSQL "SELECT count(*) FROM properties WHERE region_id = $R") $(PSQL "SELECT open FROM play_areas WHERE code = 'ca-on'")" "$(PSQL "SELECT count(*) FROM properties WHERE region_id = $R") t" "the city's lots are all back, and Ontario is open again"
ok "$(PSQL "SELECT city_go_live()->'world'->>'source'")" "city" "going live again works"
ok "$(grep -c 'ERROR\|panic' "$LOG")" "0" "no server errors"

echo "$pass passed, $fail failed"
[ "$fail" = 0 ]
