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
# Usage: DB=openwar_city_t PORT=18911 tests/city_test.sh   (needs deno: DENO=/path/to/deno)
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
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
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
PA=$(PSQL "SELECT id FROM players WHERE username = 'cityowner1'"); PB=$(PSQL "SELECT id FROM players WHERE username = 'cityrenter1'")
PSQL "UPDATE players SET level = 20, cash = 50000000 WHERE id IN ($PA, $PB)" >/dev/null
OSM=$(PSQL "SELECT id FROM properties WHERE region_id <> $R AND category <> 'house' ORDER BY area_m2 DESC LIMIT 1")
code() { curl -s -o /tmp/city_body.$$ -w "%{http_code}" -XPOST "$B$1" -H "$J" -H "$2" -d "${3:-{\}}"; }
ok "$(code /api/properties/$OSM/buy "$AA")" "200" "before the switch: a real-world building is bought"
code /api/properties/$OSM/upgrade "$AA" >/dev/null; code /api/properties/$OSM/upgrade "$AA" >/dev/null
HOME=$(PSQL "SELECT id FROM properties WHERE region_id <> $R AND rent_tier(properties) IS NOT NULL AND owner_player_id IS NULL LIMIT 1")
PSQL "SELECT rent_home($PB, $HOME); UPDATE players SET loc = door_of($HOME) WHERE id = $PB" >/dev/null
VEN=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', id, 'Test Savings', centroid, 'x' FROM properties
            WHERE region_id <> $R AND owner_player_id IS NULL AND id <> $HOME LIMIT 1 RETURNING id")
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
LOT=$(PSQL "SELECT id FROM properties WHERE region_id = $R AND category = 'house' AND owner_player_id IS NULL ORDER BY id LIMIT 1")
ok "$(code /api/properties/$LOT/buy "$AB")|$(jq -r '.property.owner.id' /tmp/city_body.$$)" "200|$PB" "a generated house is bought through the API"
ok "$(code /api/properties/$LOT/sell "$AB")|$(PSQL "SELECT owner_player_id IS NULL FROM properties WHERE id = $LOT")" "200|t" "and sold again"
SHED=$(PSQL "UPDATE properties SET for_sale = false WHERE id = (SELECT id FROM properties WHERE region_id = $R AND owner_player_id IS NULL AND category = 'house' ORDER BY id OFFSET 5 LIMIT 1) RETURNING id")
ok "$(code /api/properties/$SHED/buy "$AB")|$(jq -r .error /tmp/city_body.$$)" "409|this building is not for sale" "a building that is not for sale cannot be bought"

# ---- a new player starts in the city
TC=$(curl -s -XPOST $B/api/guest | jq -r .token); AC="Authorization: Bearer $TC"
ok "$(curl -s $B/api/travel/cities -H "$AC" | jq -r 'length|tostring' )|$(curl -s $B/api/travel/cities -H "$AC" | jq -r '.[0].name')" "1|Port Calder" "the only start city is Port Calder"
CID=$(curl -s $B/api/travel/cities -H "$AC" | jq -r '.[0].id')
ok "$(code /api/travel/start "$AC" "{\"city\":$CID}")|$(PSQL "SELECT ST_Intersects(loc, city_bounds()) FROM players WHERE id = (SELECT max(id) FROM players)")" "200|t" "a new player starts in the city, in a rented flat"
ok "$(code /api/travel/place "$AC" '{"lon":-79.385,"lat":43.65}')" "403" "nobody can go back to the real map"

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
