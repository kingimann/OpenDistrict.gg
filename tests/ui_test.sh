#!/usr/bin/env bash
# Browser tests in headless Chromium (Playwright). Run tests/api_test.sh first: it leaves the openwar_test database
# loaded with the fixture. This frees the fixture's house (P-2), starts the server and drives the client.
set -eu
bash tools/build_client.sh >/dev/null
cd "$(dirname "$0")/.."
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=openwar_test OPENWAR_PORT=18080 \
       OPENWAR_AUTH_BURST=100 OPENWAR_STATIC=client OPENWAR_MIGRATIONS=server/migrations OPENWAR_WORKERS=96   # many pages, each holding a live stream
OUT=${UI_TEST_OUT:-$(mktemp -d)}
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=${CHECK_PASSWORD:-openwar_dev} psql -qtA -h 127.0.0.1 -U openwar openwar_test -c "$1"; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): the browser tests start from no phone
./build/openwar-server > "$OUT/server.log" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 50); do curl -s -m1 http://127.0.0.1:18080/healthz >/dev/null && break; sleep 0.1; done
# the older browser tests buy the fixture's house with the first economy ($250,000, houses from level 1); start.js below
# uses migration 018's ($5,000, renting first)
OLD_ECONOMY="UPDATE settings SET value = '250000' WHERE key = 'economy.starting_cash'; UPDATE categories SET min_level = CASE code WHEN 'house' THEN 1 WHEN 'retail' THEN 1 WHEN 'vacant' THEN 1 WHEN 'apartment' THEN 2 WHEN 'restaurant' THEN 2 WHEN 'office' THEN 3 WHEN 'warehouse' THEN 3 WHEN 'factory' THEN 4 WHEN 'hotel' THEN 5 WHEN 'nightclub' THEN 6 WHEN 'complex' THEN 7 WHEN 'casino' THEN 8 END"
NEW_ECONOMY="UPDATE settings SET value = '5000' WHERE key = 'economy.starting_cash'; UPDATE categories SET min_level = CASE code WHEN 'house' THEN 4 WHEN 'vacant' THEN 5 WHEN 'retail' THEN 5 WHEN 'apartment' THEN 6 WHEN 'restaurant' THEN 6 WHEN 'office' THEN 7 WHEN 'warehouse' THEN 7 WHEN 'factory' THEN 8 WHEN 'hotel' THEN 9 WHEN 'nightclub' THEN 10 WHEN 'complex' THEN 11 WHEN 'casino' THEN 12 END"
PSQL "$OLD_ECONOMY; UPDATE settings SET value = '1' WHERE key = 'start.radius_m'" >/dev/null   # no start screen for the older tests
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id IN (1, 2); UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id IN (1, 2)"
# no places on the map for the older tests (a marker sits on a building's middle, where they click); places.js below
PSQL "DELETE FROM venue_found; DELETE FROM venues; DELETE FROM venue_tiles; UPDATE venue_kinds SET per_tile = -per_tile WHERE per_tile > 0" >/dev/null
node tests/browser/ui.js "$OUT"
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id = 2; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/live.js
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id = 2; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/guest.js
node tests/browser/update.js
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id = 2; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
node tests/browser/ingame.js
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id = 2; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, condition = 100 WHERE id = 2"
node tests/browser/bills.js "$OUT"
PSQL "UPDATE properties SET lien = false, bills_owed = 0, named_at = NULL WHERE id = 1; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 1"
PSQL "UPDATE settings SET value = '2000000' WHERE key = 'economy.starting_cash'; UPDATE categories SET min_level = 1 WHERE code = 'restaurant'" >/dev/null   # the restaurant: over $1M, level 2
node tests/browser/names.js "$OUT"
PSQL "UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 1; UPDATE settings SET value = '250000' WHERE key = 'economy.starting_cash'; UPDATE categories SET min_level = 2 WHERE code = 'restaurant'" >/dev/null
PSQL "UPDATE properties SET lien = false, bills_owed = 0 WHERE id = 2; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id = 2"
PSQL "UPDATE settings SET value = '1' WHERE key = 'start.radius_m'" >/dev/null   # no start city: the "tap a street" start
node tests/browser/move.js "$OUT"
node --no-warnings tests/street_unit.mjs
node --no-warnings tests/figures_unit.mjs   # the people as figures: same person, a walk without crouch or snaps, planted feet
node --no-warnings tests/street_sim.mjs   # ten minutes on real streets: no U-turns, nobody in a building, cars in lane
node tests/browser/street.js "$OUT"
PSQL "DELETE FROM street_peds; UPDATE settings SET value = '0' WHERE key = 'street.crime_cooldown_s'" >/dev/null
node tests/browser/street2.js "$OUT"
PSQL "DELETE FROM street_peds" >/dev/null
node tests/browser/street2.js "$OUT" mug
PSQL "DELETE FROM street_peds" >/dev/null
node tests/browser/street3.js "$OUT"         # 070: a number, selling, the police; officers: your record, reporting
node tests/browser/street3.js "$OUT" phone
node tests/browser/inside.js "$OUT"          # interiors: the bank as a pop-up 2.5D room (teller, ATM, loans desk)
node tests/browser/inside.js "$OUT" phone
node tests/browser/rooms.js "$OUT"           # a room inside every other kind of place (rooms.ts): each counter opens its service
node tests/browser/rooms.js "$OUT" phone
node tests/browser/walkgame.js "$OUT"        # 075: the walk as a mini-game (sides, a find paid once, every trip different)
node tests/browser/walkgame.js "$OUT" phone
node tests/browser/anticheat.js "$OUT"       # 071: a report, the webdriver signal, a suspension and its appeal, the admin page
# places (029): a bank beside the restaurant, everything open (the usual reach: the walk there ends inside, 068)
PSQL "DELETE FROM venue_found; DELETE FROM venues; DELETE FROM venue_tiles; UPDATE venue_kinds SET opens = 0, closes = 24, per_tile = abs(per_tile); UPDATE settings SET value = '40' WHERE key = 'places.reach_m';
  INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2" >/dev/null
node tests/browser/places.js "$OUT"
# the inventory (032): a store beside the restaurant; drag things for real (mouse, then touch)
PSQL "DELETE FROM inventories WHERE kind <> 'player'; DELETE FROM venues WHERE property_id = 2; INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', 2, 'Thimble Store', centroid, 'test' FROM properties WHERE id = 2" >/dev/null
# since 040 cash is notes in the pockets: these start with the game's own $5,000 (one stack), not the old $250,000
# (eight full stacks, no free pocket)
PSQL "UPDATE settings SET value = '5000' WHERE key = 'economy.starting_cash'" >/dev/null
node tests/browser/inventory.js "$OUT"
node tests/browser/police.js "$OUT"   # a call sends officers; a chase; stopped; a bribe
node tests/browser/taps.js "$OUT"   # taps on a phone select people, cars and houses; they stay selected
node tests/browser/mapcache.js "$OUT"   # the map from cached bitmaps on a phone: pixel for pixel, recolours, frames only when needed
node tests/browser/hotbar.js "$OUT"   # the hotbar: pick, drink, wear, drag to and from the inventory; nothing covered
PSQL "UPDATE settings SET value = '250000' WHERE key = 'economy.starting_cash'" >/dev/null
PSQL "UPDATE settings SET value = '40' WHERE key = 'places.reach_m'" >/dev/null
PSQL "UPDATE settings SET value = '120' WHERE key = 'street.crime_cooldown_s'" >/dev/null
node tests/browser/errands.js "$OUT" desktop   # errand mini-games (030), all six kinds played for real
node tests/browser/errands.js "$OUT" phone
node tests/browser/phone.js "$OUT" desktop       # the phone (031): buy, apps, upgrade through all four, dead, smashed
node tests/browser/phone.js "$OUT" phone
node tests/browser/social.js "$OUT"              # friends and parties (035, 037): two players, desktop and phone
node tests/browser/training.js "$OUT"            # character training (039): a gym session, done by the server; home on a phone
node tests/browser/email.js "$OUT"
PSQL "$NEW_ECONOMY; UPDATE properties SET owner_player_id = NULL, acquired_at = NULL WHERE id IN (1, 2, 3); UPDATE settings SET value = '8000' WHERE key = 'start.radius_m'; UPDATE rent_tiers SET share = CASE tier WHEN 'rundown' THEN 100 ELSE 0 END; UPDATE job_kinds SET seconds = 3 WHERE category = 'restaurant'" >/dev/null
node tests/browser/start.js "$OUT"
PSQL "UPDATE settings SET value = '8000' WHERE key = 'start.radius_m'; UPDATE rent_tiers SET share = CASE tier WHEN 'rundown' THEN 40 WHEN 'basic' THEN 30 WHEN 'good' THEN 20 ELSE 10 END; UPDATE job_kinds SET seconds = 25 WHERE category = 'restaurant'" >/dev/null
echo "screenshots in $OUT"
