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
# * the owner's editor (107); the market (110): for sale, for rent only, not available (buying refused, renting as the
#   status says, an owner keeps their building), a set price, many at once, land plots drawn, checked, bought and owned;
#   undo and redo; 403 for players without map.edit;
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

# ---- what is on the market (migration 110): for sale, for rent only, not available; a set price; land plots
echo "market"
PSQL "UPDATE settings SET value = '1000' WHERE key = 'city.edits_per_minute'" >/dev/null
TC2=$(reg citytenant1); AC2="Authorization: Bearer $TC2"; PC2=$(PSQL "SELECT id FROM players WHERE username = 'citytenant1'"); need PC2 "$PC2"
PSQL "UPDATE players SET level = 20, cash = 50000000 WHERE id = $PC2" >/dev/null
# free houses a flat can be rented in, nobody's anything on them
FREEH="SELECT p.id FROM properties p WHERE p.region_id = $R AND p.category = 'house' AND rent_tier(p) = 'rundown' AND city_property_held(p.id) IS NULL AND p.for_sale AND NOT p.rent_only"
MH=$(PSQL "$FREEH ORDER BY p.id OFFSET 20 LIMIT 1"); MH2=$(PSQL "$FREEH ORDER BY p.id OFFSET 21 LIMIT 1"); MH3=$(PSQL "$FREEH ORDER BY p.id OFFSET 22 LIMIT 1")
need MH "$MH"; need MH2 "$MH2"; need MH3 "$MH3"
ok "$(ed edit "$AB" "{\"op\":\"building.update\",\"id\":$MH,\"market\":\"rent\"}")" "403" "a player without map.edit cannot set a building's market: 403"
ok "$(ed edit "$AB" "{\"op\":\"market.bulk\",\"market\":\"none\",\"ids\":[$MH]}")|$(ed edit "$AB" "{\"op\":\"land.add\",\"ring\":[$X1,$Y1,$X2,$Y1,$X2,$Y]}")" "403|403" "nor set many at once, nor put down land: 403"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$MH,\"market\":\"rent\"}")|$(jq -r .market /tmp/city_body.$$)|$(PSQL "SELECT property_market(p) FROM properties p WHERE id = $MH")" "200|rent|rent" "the editor sets a house for rent only"
ok "$(PSQL "SELECT count(*) FROM admin_audit WHERE admin_id = $PE AND action = 'map.building.update' AND target LIKE '%P-$MH, for rent only'")" "1" "the change is in the admin audit, with the status"
CB=$(PSQL "SELECT cash + bank FROM players WHERE id = $PC2")
ok "$(code /api/properties/$MH/buy "$AC2")|$(jq -r .error /tmp/city_body.$$)" "409|this building is for rent only: it cannot be bought, but you can rent a flat in it" "buying a rent-only building is refused, with a clear message"
ok "$(PSQL "SELECT (cash + bank) || '|' || (SELECT owner_player_id IS NULL FROM properties WHERE id = $MH) FROM players WHERE id = $PC2")" "$CB|true" "nothing is paid and it stays free"
ok "$(curl -s $B/api/places/city/market/$MH | jq -r '[.market, (.price|tostring), (.rent.perHour|tostring)] | join("|")')" "rent|null|15" "the property card is told: for rent, \$15/hour, no price"
ok "$(code /api/travel/rent "$AC2" "{\"property\":$MH}")|$(PSQL "SELECT home_property_id FROM players WHERE id = $PC2")" "200|$MH" "renting a flat in the rent-only house works"
ok "$(curl -s "$B/api/travel/offer?id=$MH" -H "$AC2" | jq -r '.market + "|" + (.rent.home|tostring)')" "rent|true" "the offer card says it is their home, for rent"
# not available
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$MH2,\"market\":\"none\"}")|$(PSQL "SELECT for_sale FROM properties WHERE id = $MH2")" "200|f" "the editor sets a house not available"
ok "$(code /api/properties/$MH2/buy "$AB")|$(jq -r .error /tmp/city_body.$$)" "409|this building is not for sale" "buying it is refused"
ok "$(code /api/travel/rent "$AB" "{\"property\":$MH2}")|$(jq -r .error /tmp/city_body.$$)" "409|this building is not available to rent" "renting in it is refused too"
ok "$(curl -s "$B/api/travel/offer?id=$MH2" -H "$AB" | jq -r '.market + "|" + (.rent|tostring)')" "none|null" "the offer card offers no flat there"
ok "$(curl -s $B/api/places/city/market/$MH2 | jq -r '.market + "|" + (.price|tostring) + "|" + (.rent|tostring)')" "none|null|null" "the property card is told: not available"
# the map's building tiles: the status of free buildings
MAPS=$(PSQL "SELECT string_agg(coalesce(b->>'s', '-') || ':' || (b->>'l'), ',' ORDER BY (b->>'id')::bigint) FROM jsonb_array_elements((SELECT map_buildings_shared(ARRAY[ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)], 17)
        FROM (SELECT ST_Envelope(ST_Collect(footprint)) e FROM properties WHERE id IN ($MH, $MH2, $MH3)) x)->'buildings') b WHERE (b->>'id')::bigint IN ($MH, $MH2, $MH3)")
ok "$MAPS" "r:999,n:999,-:$(PSQL "SELECT min_level FROM categories WHERE code = 'house'")" "map tiles: 'r' for rent only, 'n' not available, neither buyable; for sale as before"
# undo and redo of a status change
ok "$(ed undo "$AE" '{}')|$(PSQL "SELECT property_market(p) FROM properties p WHERE id = $MH2")" "200|sale" "undo: the house is for sale again"
ok "$(ed redo "$AE" '{}')|$(PSQL "SELECT property_market(p) FROM properties p WHERE id = $MH2")" "200|none" "redo: not available again"
# a set price, kept within its shares of the usual price
BASE=$(PSQL "SELECT property_value(p) FROM properties p WHERE id = $MH3")
WANT=$(( BASE * 2 ))
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$MH3,\"market\":\"sale\",\"price\":$WANT}")|$(curl -s $B/api/places/city/market/$MH3 | jq -r '.price|tostring')" "200|$WANT" "a price set in the editor is the price on the card"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$MH3,\"price\":1}")|$(curl -s $B/api/places/city/market/$MH3 | jq -r '.price|tostring')" "200|$(PSQL "SELECT ceil($BASE * greatest(setting_num('market.price_min_share', 0.75), setting_num('economy.sell_back_ratio', 0.7)))::bigint")" "a price below the floor is held at the floor (never below what selling it back pays)"
ok "$(ed undo "$AE" '{}')|$(curl -s $B/api/places/city/market/$MH3 | jq -r '.price|tostring')" "200|$WANT" "undo puts the earlier price back"
ok "$(code /api/properties/$MH3/buy "$AC2")|$(jq -r .amount /tmp/city_body.$$)|$(PSQL "SELECT last_price || '|' || (property_value(p) <> $WANT) FROM properties p WHERE id = $MH3")" "200|$WANT|$WANT|true" "it is bought at the set price; once owned, the usual rules value it"
ok "$(ed edit "$AE" '{"op":"building.update","id":'$MH3',"price":"lots"}')|$(ed edit "$AE" '{"op":"building.update","id":'$MH3',"market":"swap"}')" "400|400" "a price is a number, a status is sale, rent or none"
# an owned building: its status is what happens once it is free; the owner keeps it
OWN="$(PSQL "SELECT owner_player_id || '|' || property_value(p) FROM properties p WHERE id = $HS")"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$HS,\"market\":\"none\"}")|$(jq -r .summary /tmp/city_body.$$ | grep -c 'once it is free')|$(PSQL "SELECT owner_player_id || '|' || property_value(p) FROM properties p WHERE id = $HS")" "200|1|$OWN" "an owned house set not available: the owner keeps it, same value"
ok "$(ed undo "$AE" '{}')|$(PSQL "SELECT property_market(p) || '|' || owner_player_id FROM properties p WHERE id = $HS")" "200|sale|$PB" "undone: for sale again, still theirs"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$HS,\"market\":\"rent\"}")|$(code /api/properties/$HS/sell "$AB")|$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = $HS")|$(code /api/properties/$HS/buy "$AB")" "200|200|t|409" "set for rent while owned: once sold back it is for rent only, and cannot be bought again"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$(PSQL "SELECT id FROM properties WHERE region_id = $R AND category = 'warehouse' AND owner_player_id IS NULL ORDER BY id LIMIT 1"),\"market\":\"rent\"}")|$(jq -r .error /tmp/city_body.$$ | cut -c1-24)" "409|only homes can be rented" "only homes can be for rent (a warehouse has no flats)"
# many at once, in a drawn outline
BOX=$(PSQL "SELECT ST_XMin(c) - 0.0012 || ',' || ST_YMin(c) - 0.0012 || ',' || ST_XMax(c) + 0.0012 || ',' || ST_YMax(c) + 0.0012 FROM (SELECT centroid c FROM properties WHERE id = $MH2) x")
IFS=, read -r BW BS BE BN <<< "$BOX"
INBOX="SELECT count(*) FROM properties p WHERE region_id = $R AND ST_Intersects(centroid, ST_MakeEnvelope($BW, $BS, $BE, $BN, 4326))"
NIN=$(PSQL "$INBOX"); NH=$(PSQL "$INBOX AND rent_tier(p) IS NOT NULL AND NOT (p.for_sale AND p.rent_only)")
SNAP=$(PSQL "SELECT md5(string_agg(id || property_market(p), ',' ORDER BY id)) FROM properties p WHERE region_id = $R AND ST_Intersects(centroid, ST_MakeEnvelope($BW, $BS, $BE, $BN, 4326))")
ok "$(ed edit "$AE" "{\"op\":\"market.bulk\",\"market\":\"rent\",\"rings\":[[$BW,$BS,$BE,$BS,$BE,$BN,$BW,$BN]]}")|$(jq -r '.changed' /tmp/city_body.$$)" "200|$NH" "a drawn outline: every home in it set for rent at once ($NIN buildings, $NH changed)"
ok "$(jq -r .skipped /tmp/city_body.$$)|$(PSQL "$INBOX AND property_market(p) = 'rent'")" "$(PSQL "$INBOX AND rent_tier(p) IS NULL")|$(PSQL "$INBOX AND rent_tier(p) IS NOT NULL")" "the ones that are not homes are skipped and stay as they were"
ok "$(ed undo "$AE" '{}')|$(PSQL "SELECT md5(string_agg(id || property_market(p), ',' ORDER BY id)) FROM properties p WHERE region_id = $R AND ST_Intersects(centroid, ST_MakeEnvelope($BW, $BS, $BE, $BN, 4326))")" "200|$SNAP" "one undo puts all of them back"
ok "$(ed edit "$AE" "{\"op\":\"market.bulk\",\"market\":\"none\",\"ids\":[$MH3,$MH2]}")|$(jq -r .changed /tmp/city_body.$$)|$(PSQL "SELECT owner_player_id FROM properties WHERE id = $MH3")" "200|1|$PC2" "by a list of ids (one already not available); the owned one keeps its owner"
PSQL "UPDATE settings SET value = '2' WHERE key = 'market.bulk_max'" >/dev/null
ok "$(ed edit "$AE" "{\"op\":\"market.bulk\",\"market\":\"sale\",\"rings\":[[$BW,$BS,$BE,$BS,$BE,$BN,$BW,$BN]]}")" "400" "at most market.bulk_max at once"
PSQL "UPDATE settings SET value = '500' WHERE key = 'market.bulk_max'" >/dev/null
# land for sale: a clear spot in the park (no road, building or water within 40 m)
SPOT=$(PSQL "SELECT round(ST_X(q)::numeric, 6) || ',' || round(ST_Y(q)::numeric, 6) FROM (SELECT geom FROM areas WHERE region_id = $R AND kind = 'park' ORDER BY area_m2 DESC LIMIT 1) a,
        LATERAL (SELECT ST_SetSRID(ST_MakePoint(ST_XMin(a.geom) + (ST_XMax(a.geom) - ST_XMin(a.geom)) * i / 40.0, ST_YMin(a.geom) + (ST_YMax(a.geom) - ST_YMin(a.geom)) * j / 40.0), 4326) q
                 FROM generate_series(1, 39) i, generate_series(1, 39) j) g
        WHERE ST_Covers(a.geom, ST_Buffer(q::geography, 45)::geometry)
          AND NOT EXISTS (SELECT 1 FROM roads r WHERE r.region_id = $R AND ST_DWithin(r.geom, q, 0.0005))
          AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.region_id = $R AND ST_DWithin(p.footprint, q, 0.0005))
          AND NOT EXISTS (SELECT 1 FROM areas w WHERE w.region_id = $R AND w.kind = 'water' AND ST_DWithin(w.geom, q, 0.0005))
        ORDER BY random() LIMIT 1"); need SPOT "$SPOT"
LX=${SPOT%,*}; LY=${SPOT#*,}
LX2=$(echo "$LX + 0.0003" | bc -l); LY2=$(echo "$LY + 0.0003" | bc -l)
PLOT="[$LX,$LY,$LX2,$LY,$LX2,$LY2,$LX,$LY2]"
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":$PLOT,\"market\":\"rent\"}")|$(jq -r .error /tmp/city_body.$$)" "409|land cannot be rented: a plot is for sale or not available" "a plot cannot be for rent"
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":$PLOT}")|$(jq -r .market /tmp/city_body.$$)" "200|sale" "a land plot is put down in the park, for sale"
LAND=$(jq -r '.changes[0].id' /tmp/city_body.$$); need LAND "$LAND"
ok "$(PSQL "SELECT category || '|' || levels || '|' || (region_id = $R) || '|' || (round(area_m2) BETWEEN 800 AND 1200) FROM properties WHERE id = $LAND")" "land|1|true|true" "it is a property of kind land, about 30 x 30 m"
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":$PLOT}")|$(jq -r .error /tmp/city_body.$$)" "409|that is on top of another building" "not on top of another plot or building"
RX=$(PSQL "SELECT round(ST_X(ST_LineInterpolatePoint(geom, 0.5))::numeric, 6) || ',' || round(ST_Y(ST_LineInterpolatePoint(geom, 0.5))::numeric, 6) FROM roads WHERE region_id = $R AND kind = 'pedestrian' AND ST_Length(geom::geography) > 60 ORDER BY id LIMIT 1")
QX=${RX%,*}; QY=${RX#*,}
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":[$(echo "$QX - 0.0001" | bc -l),$(echo "$QY - 0.0001" | bc -l),$(echo "$QX + 0.0001" | bc -l),$(echo "$QY - 0.0001" | bc -l),$(echo "$QX + 0.0001" | bc -l),$(echo "$QY + 0.0001" | bc -l),$(echo "$QX - 0.0001" | bc -l),$(echo "$QY + 0.0001" | bc -l)]}")|$(jq -r .error /tmp/city_body.$$)" "409|that is on a road" "not on a road (a footpath either)"
ok "$(ed edit "$AE" '{"op":"land.add","ring":[-79.0,31.0,-79.0004,31.0,-79.0004,31.0004]}')|$(jq -r .error /tmp/city_body.$$)" "400|that goes outside the city" "not outside the city"
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":[$LX,$LY,$(echo "$LX + 0.000002" | bc -l),$LY,$LX,$(echo "$LY + 0.000002" | bc -l)]}")|$(jq -r .error /tmp/city_body.$$ | cut -c1-9)" "400|too small" "the editor's size limits apply"
ok "$(ed edit "$AE" "{\"op\":\"building.update\",\"id\":$LAND,\"category\":\"house\"}")" "409" "a plot does not turn into a building (nor back)"
LP=$(PSQL "SELECT property_value(p) FROM properties p WHERE id = $LAND")
ok "$(curl -s $B/api/places/city/market/$LAND | jq -r '[.market, (.land|tostring), (.price|tostring)] | join("|")')|$(PSQL "SELECT abs($LP - round(area_m2 * setting_num('land.price_per_m2', 150) * (SELECT price_factor FROM regions WHERE id = $R) * property_demand(p) * setting_num('economy.price_scale', 1))) <= 1 FROM properties p WHERE id = $LAND")" "sale|true|$LP|t" "the card: land for sale, priced by its area (land.price_per_m2)"
ok "$(PSQL "SELECT count(*) FROM jsonb_array_elements((SELECT map_buildings_shared(ARRAY[$LX, $LY, $LX2, $LY2], 17))->'buildings') b WHERE (b->>'id')::bigint = $LAND AND b->>'c' = 'land' AND NOT b ? 's'")" "1" "map tiles draw it as land (category land), for sale"
ok "$(code /api/properties/$LAND/buy "$AB")|$(jq -r '.property.owner.id' /tmp/city_body.$$)|$(jq -r .amount /tmp/city_body.$$)" "200|$PB|$LP" "a player buys the plot like a property, at its price"
ok "$(curl -s $B/api/my/properties -H "$AB" | jq -r "[.[] | select(.id == $LAND) | .category] | join(\",\")")" "land" "and owns it: it is in their properties"
ok "$(code /api/properties/$LAND/upgrade "$AB")|$(jq -r .error /tmp/city_body.$$ | cut -c1-41)" "409|an empty plot has nothing to upgrade: ope" "an empty plot has nothing to upgrade"
ok "$(PSQL "SELECT (property_bill_lines(p)->>'utilities')::numeric = 0 AND (property_bill_lines(p)->>'tax')::numeric > 0 FROM properties p WHERE id = $LAND")" "t" "it pays tax but no utilities"
PSQL "INSERT INTO player_empire (player_id) VALUES ($PB) ON CONFLICT DO NOTHING; UPDATE players SET bank = bank + 1000000 WHERE id = $PB" >/dev/null
ok "$(PSQL "SELECT emp_business_action($PB, 'open', '{\"type\":\"auto_salvage\",\"property\":$LAND}')->'business'->>'type'" 2>&1)" "auto_salvage" "something can be built on it: an auto salvage yard (a business on vacant land) opens on the plot"
ok "$(ed edit "$AE" "{\"op\":\"land.add\",\"ring\":[$LX2,$LY,$(echo "$LX2 + 0.0002" | bc -l),$LY,$(echo "$LX2 + 0.0002" | bc -l),$LY2,$LX2,$LY2],\"market\":\"none\",\"price\":99999}")|$(PSQL "SELECT property_market(p) || '|' || price_override FROM properties p WHERE id = $(jq -r '.changes[0].id' /tmp/city_body.$$)")" "200|none|99999" "a plot not available, with a price for later"
ok "$(ed undo "$AE" '{}')|$(ed undo "$AE" '{}')|$(PSQL "SELECT owner_player_id FROM properties WHERE id = $LAND")" "200|409|$PB" "undo takes the second plot away; the bought one cannot be undone away"
ok "$(( $(PSQL "SELECT count(*) FROM city_edits WHERE player_id = $PE AND op IN ('market.bulk', 'building.add', 'building.update') AND (summary LIKE '%for rent%' OR summary LIKE '%land%' OR summary LIKE '%not available%')") >= 4 ))" "1" "every market change is in the editor's history"
ok "$(PSQL "SELECT count(*) FROM admin_audit WHERE admin_id = $PE AND action = 'map.market.bulk'")" "2" "bulk changes are in the admin audit"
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
