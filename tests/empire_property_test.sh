#!/usr/bin/env bash
# Property market test (migration 049): tenants (listing, arrival, rent, late payment, catching up, skipping out,
# eviction, unlisting), auctions (city and player listings, minimum increments, escrow and refunds, anti-sniping,
# settlement on access and by the sweep, the seller's fee) and insurance (premiums, lapses, coverage and deductible,
# automatic claims on fires, raids, theft and crashes, the premium rising after a claim, the old insured flag).
# Starts its own server on its own database: DB (openwar_test_a) and PORT (18091).
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_a}
PORT=${PORT:-18091}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar $DB -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }
field() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval('d'+sys.argv[1]))" "$1"; }
GET() { curl -s "$B/api/empire/$1" -H "Authorization: Bearer $2"; }
POST() { curl -s -XPOST "$B/api/empire/$1" -H "Authorization: Bearer $2" -H "$J" -d "$3"; }
CODE() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B/api/empire/$1" -H "Authorization: Bearer $2" -H "$J" -d "$3"; }
SET() { PSQL "UPDATE settings SET value = '$2' WHERE key = '$1'" >/dev/null; }
money() { PSQL "SELECT cash + bank FROM players WHERE id = $1"; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD OPENWAR_DB_NAME=$DB ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
# no income job while the money checks run (rent and payouts are compared to the dollar)
PSQL "UPDATE settings SET value = '100000' WHERE key = 'economy.tick_seconds'" >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

# deterministic: no random incidents, arrivals or move-outs unless a check asks for them
for k in fire_day burglary_day robbery_day raid_day vehicle_theft_day vehicle_crash_day arrival_hour moveout_period; do SET property.$k 0; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password\"}" | field '["token"]'; }
TA=$(reg alice); TB=$(reg bobby); TC=$(reg carol)
A=$(PSQL "SELECT id FROM players WHERE username = 'alice'"); BO=$(PSQL "SELECT id FROM players WHERE username = 'bobby'"); C=$(PSQL "SELECT id FROM players WHERE username = 'carol'")
PSQL "UPDATE players SET level = 20, cash = 50000, bank = 2000000 WHERE id IN ($A, $BO, $C)" >/dev/null
REGION=$(PSQL "SELECT id FROM regions WHERE slug = 'test-city'")
PSQL "UPDATE players SET home_region_id = $REGION WHERE id IN ($A, $BO, $C)" >/dev/null
# the small fixture has only a few buildings: copies of them (other OSM ids) leave some for the city's auctions
PSQL "INSERT INTO properties (osm_type, osm_id, region_id, category, name, street, housenumber, footprint, centroid, area_m2, levels, block_key, hood_key, district_key)
      SELECT osm_type, osm_id + g * 100000000, region_id, category, name, street, housenumber, footprint, centroid, area_m2 * 0.5, levels, block_key, hood_key, district_key
      FROM properties, generate_series(1, 3) g WHERE region_id = $REGION" >/dev/null
# alice owns the three biggest houses/apartments/shops
read P1 P2 P3 <<<"$(PSQL "SELECT string_agg(id::text, ' ') FROM (SELECT id FROM properties WHERE region_id = $REGION AND category <> 'vacant' ORDER BY area_m2 DESC LIMIT 3) x")"
PSQL "UPDATE properties SET owner_player_id = $A, acquired_at = now(), income_paid_at = now(), condition = 90 WHERE id IN ($P1, $P2, $P3)" >/dev/null

echo "view"
V=$(GET property $TA)
ok "$(echo "$V" | field '["properties"].__len__()')" "3" "the tab lists alice's three properties"
ok "$(echo "$V" | field '["auctions"].__len__()')" "1" "a city auction is put up on the first visit"
GET auctions $TB >/dev/null; GET insurance $TC >/dev/null
ok "$(PSQL "SELECT count(*) FROM property_auctions WHERE seller_id IS NULL AND status = 'open'")" "3" "city auctions topped up to auction.system_open (3)"
ok "$(echo "$V" | field '["insurance"]["insurable"].__len__()')" "3" "three things alice could insure"
ok "$(CODE property/lease $TB "{\"property\":$P1,\"rent\":100}")" "403" "renting out someone else's property refused"
ok "$(CODE property/lease $TA "{\"property\":$P1,\"rent\":0}")" "400" "a rent of 0 refused"
ok "$(CODE property/bogus $TA "{}")" "404" "unknown action 404"

echo "tenancy"
MR=$(PSQL "SELECT emp_market_rent(p) FROM properties p WHERE id = $P1")
INC0=$(PSQL "SELECT round(property_income(p)) > 0 FROM properties p WHERE id = $P1")
ok "$INC0" "t" "the building earns its own income before it is listed"
R=$(POST property/lease $TA "{\"property\":$P1,\"rent\":$MR}")
ok "$(echo "$R" | field '["line"]' | grep -c 'up for rent')" "1" "listed: $(echo "$R" | field '["line"]')"
ok "$(PSQL "SELECT status || '/' || rent FROM property_leases WHERE property_id = $P1")" "listed/$MR" "listed at the market rent"
ok "$(PSQL "SELECT property_income(p) FROM properties p WHERE id = $P1")" "0" "a listed building's own income stops"
SET property.arrival_hour 0.15
ok "$(PSQL "SELECT round(emp_tenant_rate(p, $MR)::numeric, 3) > round(emp_tenant_rate(p, $((MR * 3 / 2)))::numeric, 3) FROM properties p WHERE id = $P1")" "t" "a dearer rent draws tenants more slowly"
ok "$(PSQL "SELECT emp_tenant_rate(p, $((MR * 3))) FROM properties p WHERE id = $P1")" "0" "nobody comes above property.max_rent_ratio"
# a run-down building draws fewer tenants
Q1=$(PSQL "SELECT emp_tenant_rate(p, $MR) FROM properties p WHERE id = $P1")
PSQL "UPDATE properties SET condition = 30 WHERE id = $P1" >/dev/null
Q2=$(PSQL "SELECT emp_tenant_rate(p, emp_market_rent(p)) FROM properties p WHERE id = $P1")
PSQL "UPDATE properties SET condition = 90 WHERE id = $P1" >/dev/null
ok "$(python3 -c "print($Q1 > $Q2)")" "True" "quality matters: condition 90 draws $Q1/h, condition 30 draws $Q2/h"
SET property.arrival_hour 1000
PSQL "UPDATE property_leases SET checked_at = now() - interval '1 hour' WHERE property_id = $P1" >/dev/null
V=$(GET property $TA)
ok "$(PSQL "SELECT status FROM property_leases WHERE property_id = $P1")" "leased" "a tenant arrives"
TEN=$(PSQL "SELECT tenant FROM property_leases WHERE property_id = $P1")
ok "$(PSQL "SELECT reliability BETWEEN 0.2 AND 0.98 FROM property_leases WHERE property_id = $P1")" "t" "$TEN has a reliability"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = $A AND kind = 'property.tenant'")" "1" "the owner is told"
SET property.arrival_hour 0
PSQL "UPDATE property_leases SET reliability = 1, paid_until = now() - interval '36 hours 1 minute' WHERE property_id = $P1" >/dev/null
M0=$(money $A)
GET property $TA >/dev/null
ok "$(PSQL "SELECT paid_total FROM property_leases WHERE property_id = $P1")" "$((MR * 3))" "three 12 h periods of rent paid"
ok "$(( $(money $A) - M0 ))" "$((MR * 3))" "rent credited to the owner"
ok "$(PSQL "SELECT amount || '/' || (detail->>'periods') FROM property_lease_log WHERE property_id = $P1 AND kind = 'paid' ORDER BY id DESC LIMIT 1")" "$((MR * 3))/3" "history shows the payment"
ok "$(PSQL "SELECT sum(amount) FROM emp_flows WHERE player_id = $A AND category = 'rent'")" "$((MR * 3))" "rent in the finance flows"
# late, then caught up with a fee
PSQL "UPDATE property_leases SET reliability = 0, paid_until = now() - interval '12 hours 1 minute' WHERE property_id = $P1" >/dev/null
GET property $TA >/dev/null
ok "$(PSQL "SELECT arrears || '/' || late_count FROM property_leases WHERE property_id = $P1")" "$MR/1" "an unreliable tenant falls behind"
PSQL "UPDATE property_leases SET reliability = 1, paid_until = now() - interval '12 hours 1 minute' WHERE property_id = $P1" >/dev/null
M0=$(money $A)
GET property $TA >/dev/null
FEE=$(python3 -c "import math; print(math.ceil($MR * 0.1))")
ok "$(( $(money $A) - M0 ))" "$((MR + MR + FEE))" "caught up: the period, the arrears and a 10% late fee"
ok "$(PSQL "SELECT arrears FROM property_leases WHERE property_id = $P1")" "0" "no arrears left"
# skips out after 3 periods behind
PSQL "UPDATE property_leases SET reliability = 0, paid_until = now() - interval '48 hours 1 minute' WHERE property_id = $P1" >/dev/null
GET property $TA >/dev/null
ok "$(PSQL "SELECT status || '/' || coalesce(tenant, '-') FROM property_leases WHERE property_id = $P1")" "listed/-" "3 periods behind: the tenant skips out, the property is vacant again"
ok "$(PSQL "SELECT count(*) FROM property_lease_log WHERE property_id = $P1 AND kind = 'skipped'")" "1" "the skip is in the history"
# eviction
SET property.arrival_hour 1000
PSQL "UPDATE property_leases SET checked_at = now() - interval '1 hour' WHERE property_id = $P1" >/dev/null
GET property $TA >/dev/null
SET property.arrival_hour 0
ok "$(CODE property/unlist $TA "{\"property\":$P1}")" "409" "cannot take a let property off the market"
ok "$(CODE property/lease $TA "{\"property\":$P1,\"rent\":5}")" "409" "cannot change the rent of a running lease"
R=$(POST property/evict $TA "{\"property\":$P1}")
ok "$(PSQL "SELECT -sum(amount) FROM emp_flows WHERE player_id = $A AND category = 'eviction'")" "$MR" "evicting a tenant who pays costs one period's rent"
ok "$(PSQL "SELECT status FROM property_leases WHERE property_id = $P1")" "listed" "evicted: vacant again"
ok "$(CODE property/evict $TA "{\"property\":$P1}")" "409" "nobody left to evict"
R=$(POST property/lease $TA "{\"property\":$P1,\"rent\":$((MR + 7))}")
ok "$(PSQL "SELECT rent FROM property_leases WHERE property_id = $P1")" "$((MR + 7))" "vacant: the asking rent can change"
POST property/unlist $TA "{\"property\":$P1}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM property_leases WHERE property_id = $P1")" "0" "taken off the market"
ok "$(PSQL "SELECT property_income(p) > 0 FROM properties p WHERE id = $P1")" "t" "its own income runs again"
ok "$(GET property $TA | field '["rentLog"].__len__() >= 8')" "True" "the rent history is in the view"
# a lease ends when the property is sold
POST property/lease $TA "{\"property\":$P3,\"rent\":50}" >/dev/null
PSQL "UPDATE properties SET owner_player_id = NULL WHERE id = $P3" >/dev/null
GET property $TA >/dev/null
ok "$(PSQL "SELECT count(*) FROM property_leases WHERE property_id = $P3")/$(PSQL "SELECT kind FROM property_lease_log WHERE property_id = $P3 ORDER BY id DESC LIMIT 1")" "0/ended" "the lease ends with the ownership"

echo "auctions"
VAL2=$(PSQL "SELECT property_value(p) FROM properties p WHERE id = $P2")
ok "$(CODE auctions/list $TA "{\"property\":$P2,\"start\":10,\"hours\":2}")" "400" "a starting price below auction.min_start_share refused"
ok "$(CODE auctions/list $TA "{\"property\":$P2,\"start\":$VAL2,\"hours\":100}")" "400" "longer than auction.max_hours refused"
START=$((VAL2 / 2))
R=$(POST auctions/list $TA "{\"property\":$P2,\"start\":$START,\"hours\":2}")
AU=$(PSQL "SELECT id FROM property_auctions WHERE property_id = $P2 AND status = 'open'")
LFEE=$(python3 -c "import math; print(math.ceil($START * 0.01))")
ok "$(PSQL "SELECT -sum(amount) FROM emp_flows WHERE player_id = $A AND category = 'auction_fee'")" "$LFEE" "1% listing fee"
ok "$(CODE property/lease $TA "{\"property\":$P2,\"rent\":50}")" "409" "a property up for auction cannot be rented out"
ok "$(CODE auctions/bid $TA "{\"auction\":$AU,\"amount\":$START}")" "409" "no bidding on your own auction"
ok "$(CODE auctions/bid $TB "{\"auction\":$AU,\"amount\":$((START - 1))}")" "409" "a bid below the start refused"
MB=$(money $BO)
POST auctions/bid $TB "{\"auction\":$AU,\"amount\":$START}" >/dev/null
ok "$(( MB - $(money $BO) ))" "$START" "bobby's bid is held in escrow"
ok "$(CODE auctions/cancel $TA "{\"auction\":$AU}")" "409" "an auction with a bid cannot be called off"
INC=$(python3 -c "import math; print(max(math.ceil($START * 0.05), 100))")
ok "$(CODE auctions/bid $TC "{\"auction\":$AU,\"amount\":$((START + INC - 1))}")" "409" "a bid under the minimum increment refused"
MC=$(money $C)
POST auctions/bid $TC "{\"auction\":$AU,\"amount\":$((START + INC))}" >/dev/null
ok "$(money $BO)" "$MB" "outbid: bobby gets his money back"
ok "$(( MC - $(money $C) ))" "$((START + INC))" "carol's bid is held"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = $BO AND text LIKE 'You were outbid%'")" "1" "bobby is told he was outbid"
HIGH=$(( (START + INC) * 21 / 20 + 1000 ))
POST auctions/bid $TC "{\"auction\":$AU,\"amount\":$HIGH}" >/dev/null
ok "$(( MC - $(money $C) ))" "$HIGH" "raising her own bid takes only the difference"
ok "$(GET auctions $TC | field '["escrow"]')" "$HIGH" "the view shows what is held"
# anti-sniping
PSQL "UPDATE property_auctions SET ends_at = now() + interval '30 seconds' WHERE id = $AU" >/dev/null
MB=$(money $BO)
BOBBID=$((HIGH * 21 / 20 + 1))
POST auctions/bid $TB "{\"auction\":$AU,\"amount\":$BOBBID}" >/dev/null
ok "$(PSQL "SELECT ends_at > now() + interval '100 seconds' FROM property_auctions WHERE id = $AU")" "t" "a late bid extends the auction"
ok "$(money $C)" "$MC" "carol refunded in full"
# settlement on access
PSQL "UPDATE property_auctions SET ends_at = now() - interval '1 second' WHERE id = $AU" >/dev/null
MA=$(money $A)
GET property $TC >/dev/null
SFEE=$(python3 -c "import math; print(math.ceil($BOBBID * 0.05))")
ok "$(PSQL "SELECT status || '/' || fee FROM property_auctions WHERE id = $AU")" "sold/$SFEE" "the auction is settled when anyone opens the tab"
ok "$(PSQL "SELECT owner_player_id || '/' || last_price FROM properties WHERE id = $P2")" "$BO/$BOBBID" "bobby owns it, at his price"
ok "$(( $(money $A) - MA >= BOBBID - SFEE ))" "1" "alice gets the price less a 5% fee"
ok "$(( MB - $(money $BO) ))" "$BOBBID" "bobby paid his bid, no more"
ok "$(CODE auctions/bid $TC "{\"auction\":$AU,\"amount\":$((BOBBID * 2))}")" "409" "no bids after the end"
# a city auction, settled by the sweep
SA=$(PSQL "SELECT id FROM property_auctions WHERE seller_id IS NULL AND status = 'open' ORDER BY id LIMIT 1")
SP=$(PSQL "SELECT start_price FROM property_auctions WHERE id = $SA")
SPROP=$(PSQL "SELECT property_id FROM property_auctions WHERE id = $SA")
POST auctions/bid $TC "{\"auction\":$SA,\"amount\":$SP}" >/dev/null
PSQL "UPDATE property_auctions SET ends_at = now() - interval '1 second' WHERE id = $SA" >/dev/null
PSQL "SELECT emp_sweep()" >/dev/null
ok "$(PSQL "SELECT status FROM property_auctions WHERE id = $SA")/$(PSQL "SELECT owner_player_id FROM properties WHERE id = $SPROP")" "sold/$C" "the sweep settles a city auction: carol owns the building"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE kind = 'auction_sale' AND ref_id = $SPROP")" "0" "a city auction's money goes to no one"
# no bids, cancellation
POST auctions/list $TB "{\"property\":$P2,\"start\":$START,\"hours\":1}" >/dev/null
AU2=$(PSQL "SELECT id FROM property_auctions WHERE property_id = $P2 AND status = 'open'")
POST auctions/cancel $TB "{\"auction\":$AU2}" >/dev/null
ok "$(PSQL "SELECT status FROM property_auctions WHERE id = $AU2")" "cancelled" "the seller calls off an auction nobody bid on"
POST auctions/list $TB "{\"property\":$P2,\"start\":$START,\"hours\":1}" >/dev/null
AU3=$(PSQL "SELECT id FROM property_auctions WHERE property_id = $P2 AND status = 'open'")
PSQL "UPDATE property_auctions SET ends_at = now() - interval '1 second' WHERE id = $AU3" >/dev/null
GET property $TB >/dev/null
ok "$(PSQL "SELECT status FROM property_auctions WHERE id = $AU3")/$(PSQL "SELECT owner_player_id FROM properties WHERE id = $P2")" "unsold/$BO" "no bids: unsold, the seller keeps it"
# the property goes away under a bid: called off and refunded
POST auctions/list $TB "{\"property\":$P2,\"start\":$START,\"hours\":1}" >/dev/null
AU4=$(PSQL "SELECT id FROM property_auctions WHERE property_id = $P2 AND status = 'open'")
MC=$(money $C)
POST auctions/bid $TC "{\"auction\":$AU4,\"amount\":$START}" >/dev/null
PSQL "UPDATE properties SET owner_player_id = NULL WHERE id = $P2; UPDATE property_auctions SET ends_at = now() - interval '1 second' WHERE id = $AU4" >/dev/null
GET property $TC >/dev/null
ok "$(PSQL "SELECT status FROM property_auctions WHERE id = $AU4")/$(money $C)" "cancelled/$MC" "a seller who no longer owns it: called off, the bid refunded"

echo "insurance"
VAL1=$(PSQL "SELECT property_value(p) FROM properties p WHERE id = $P1")
ok "$(CODE insurance/buy $TA "{\"kind\":\"property\",\"id\":$P1,\"coverage\":0.8,\"deductible\":0.1}")" "400" "only the offered coverages"
ok "$(CODE insurance/buy $TB "{\"kind\":\"property\",\"id\":$P1,\"coverage\":0.9,\"deductible\":0.05}")" "404" "cannot insure what you do not own"
M0=$(money $A)
POST insurance/buy $TA "{\"kind\":\"property\",\"id\":$P1,\"coverage\":0.9,\"deductible\":0.05}" >/dev/null
POL=$(PSQL "SELECT id FROM insurance_policies WHERE kind = 'property' AND ref_id = $P1 AND status = 'active'")
PREM=$(PSQL "SELECT premium FROM insurance_policies WHERE id = $POL")
EXP=$(python3 -c "import math; print(max(1, math.ceil($VAL1 * 0.0015 * 1 * 0.9 * (1 - 0.05 * 2))))")
ok "$PREM" "$EXP" "premium: value x 0.15%/day x 90% cover x (1 - 2 x 5% deductible)"
ok "$(( M0 - $(money $A) ))" "$PREM" "the first period is paid up front"
ok "$(CODE insurance/buy $TA "{\"kind\":\"property\",\"id\":$P1,\"coverage\":0.5,\"deductible\":0.2}")" "409" "insured once only"
# periodic premiums, settled lazily
PSQL "UPDATE insurance_policies SET paid_until = now() - interval '25 hours' WHERE id = $POL" >/dev/null
GET insurance $TA >/dev/null
ok "$(PSQL "SELECT premiums_paid = 3 * premium AND paid_until > now() FROM insurance_policies WHERE id = $POL")" "t" "two overdue periods charged on the next visit"
# a fire: paid automatically
SET property.fire_day 100000
PSQL "UPDATE player_property SET incidents_at = now() - interval '1 hour' WHERE player_id = $A" >/dev/null
M0=$(money $A)
GET insurance $TA >/dev/null
SET property.fire_day 0
ok "$(PSQL "SELECT count(*) FROM asset_incidents WHERE player_id = $A AND cause = 'fire' AND kind = 'property' AND ref_id = $P1")" "1" "a fire at the insured building"
LOSS=$(PSQL "SELECT loss FROM asset_incidents WHERE player_id = $A AND cause = 'fire' AND ref_id = $P1")
IV=$(PSQL "SELECT insured_value FROM insurance_policies WHERE id = $POL")
PAID=$(python3 -c "import math; print(int(math.floor(max(0, min($LOSS, $IV) - math.ceil($IV * 0.05)) * 0.9)))")
ok "$(PSQL "SELECT paid || '/' || cover FROM asset_incidents WHERE player_id = $A AND cause = 'fire' AND ref_id = $P1")" "$PAID/policy" "paid: 90% of the loss ($LOSS) above the deductible"
ok "$(( $(money $A) - M0 ))" "$PAID" "the payout reaches the bank"
ok "$(PSQL "SELECT condition < 90 FROM properties WHERE id = $P1")" "t" "the fire damaged the building"
ok "$(PSQL "SELECT claims || '/' || (premium > $PREM) FROM insurance_policies WHERE id = $POL")" "1/true" "the claim raises the premium"
ok "$(GET insurance $TA | field '["insurance"]["incidents"][0]["cause"]')" "fire" "the claim is in the view"
# the old insured flag (021) counts as basic cover
PSQL "UPDATE properties SET owner_player_id = $A WHERE id = $P3; UPDATE properties SET insured = true WHERE id = $P3" >/dev/null
ok "$(PSQL "SELECT emp_insurance_claim($A, 'property', $P3, 1000000, 'flood') > 0")" "t" "another system's loss on a flagged property pays"
ok "$(PSQL "SELECT cover FROM asset_incidents WHERE ref_id = $P3 AND cause = 'flood'")" "legacy" "as legacy cover"
# a vehicle: stolen while uninsured, crashed while insured
PSQL "INSERT INTO vehicles (player_id, model, paid) SELECT $A, code, price FROM vehicle_models ORDER BY price LIMIT 2" >/dev/null
read V1 V2 <<<"$(PSQL "SELECT string_agg(id::text, ' ' ORDER BY id) FROM vehicles WHERE player_id = $A")"
POST insurance/buy $TA "{\"kind\":\"vehicle\",\"id\":$V2,\"coverage\":0.75,\"deductible\":0.05}" >/dev/null
SET property.vehicle_theft_day 100000
PSQL "UPDATE vehicles SET parts = '{}' WHERE id = $V2; UPDATE player_property SET incidents_at = now() - interval '1 hour' WHERE player_id = $A" >/dev/null
GET insurance $TA >/dev/null
SET property.vehicle_theft_day 0
ok "$(PSQL "SELECT count(*) FROM vehicles WHERE player_id = $A")" "0" "both vehicles stolen"
ok "$(PSQL "SELECT paid FROM asset_incidents WHERE kind = 'vehicle' AND ref_id = $V1")" "0" "the uninsured one: nothing paid"
ok "$(PSQL "SELECT paid > 0 FROM asset_incidents WHERE kind = 'vehicle' AND ref_id = $V2")" "t" "the insured one: paid"
ok "$(PSQL "SELECT status FROM insurance_policies WHERE kind = 'vehicle' AND ref_id = $V2")" "ended" "a stolen vehicle's policy ends"
PSQL "INSERT INTO vehicles (player_id, model, paid) SELECT $A, code, price FROM vehicle_models ORDER BY price DESC LIMIT 1" >/dev/null
V3=$(PSQL "SELECT id FROM vehicles WHERE player_id = $A")
POST insurance/buy $TA "{\"kind\":\"vehicle\",\"id\":$V3,\"coverage\":0.9,\"deductible\":0.05}" >/dev/null
SET property.vehicle_crash_day 100000
PSQL "UPDATE player_property SET incidents_at = now() - interval '1 hour' WHERE player_id = $A" >/dev/null
GET insurance $TA >/dev/null
SET property.vehicle_crash_day 0
ok "$(PSQL "SELECT (condition < 100)::text || '/' || (SELECT count(*) FROM asset_incidents WHERE kind = 'vehicle' AND ref_id = $V3 AND cause = 'crash') FROM vehicles WHERE id = $V3")" "true/1" "a crash damages the vehicle and is claimed"
# a police raid on a criminal business, likelier in a crackdown: paid at half
PSQL "INSERT INTO businesses (player_id, property_id, type, name, invested) VALUES ($A, $P3, 'still', 'Back room', 40000)" >/dev/null
BIZ=$(PSQL "SELECT id FROM businesses WHERE property_id = $P3")
PSQL "INSERT INTO business_stock (business_id, good, qty) VALUES ($BIZ, 'grain', 100)" >/dev/null
POST insurance/buy $TA "{\"kind\":\"business\",\"id\":$BIZ,\"coverage\":0.9,\"deductible\":0.05}" >/dev/null
BPREM=$(PSQL "SELECT premium FROM insurance_policies WHERE kind = 'business' AND ref_id = $BIZ AND status = 'active'")
ok "$(python3 -c "print($BPREM >= int(40000 * 0.002 * 0.9 * 0.9 * 2))")" "True" "a criminal business costs double to insure ($BPREM)"
PSQL "INSERT INTO world_events (kind, region_id, ends_at) VALUES ('crackdown', $REGION, now() + interval '1 hour')" >/dev/null
ok "$(PSQL "SELECT emp_event_on($REGION, 'crackdown')")" "t" "a crackdown is on"
SET property.raid_day 100000
PSQL "UPDATE player_property SET incidents_at = now() - interval '1 hour' WHERE player_id = $A" >/dev/null
GET insurance $TA >/dev/null
SET property.raid_day 0
ok "$(PSQL "SELECT count(*) FROM asset_incidents WHERE kind = 'business' AND ref_id = $BIZ AND cause = 'raid'")" "1" "the business was raided"
ok "$(PSQL "SELECT coalesce(sum(qty), 0) FROM business_stock WHERE business_id = $BIZ")" "0" "the stock was seized"
RL=$(PSQL "SELECT loss FROM asset_incidents WHERE kind = 'business' AND ref_id = $BIZ AND cause = 'raid'")
RIV=$(PSQL "SELECT insured_value FROM insurance_policies WHERE kind = 'business' AND ref_id = $BIZ AND status = 'active'")
ok "$(PSQL "SELECT paid FROM asset_incidents WHERE kind = 'business' AND ref_id = $BIZ AND cause = 'raid'")" "$(python3 -c "import math; print(int(math.floor(max(0, min($RL, $RIV) - math.ceil($RIV * 0.05)) * 0.9 * 0.5)))")" "a raid is paid at insurance.raid_cover (50%)"
# a robbery below the deductible pays nothing
ok "$(PSQL "SELECT emp_insurance_claim($A, 'business', $BIZ, 10, 'robbery')")" "0" "a loss below the deductible pays nothing"
# lapse: no money for the premium
PSQL "UPDATE players SET cash = 0, bank = 0 WHERE id = $A; UPDATE insurance_policies SET paid_until = now() - interval '1 minute' WHERE id = $POL" >/dev/null
GET insurance $TA >/dev/null
ok "$(PSQL "SELECT status FROM insurance_policies WHERE id = $POL")" "lapsed" "an unpaid premium lapses the policy"
PSQL "UPDATE players SET bank = 1000000 WHERE id = $A" >/dev/null
P4=$(PSQL "SELECT id FROM insurance_policies WHERE kind = 'vehicle' AND ref_id = $V3")
POST insurance/cancel $TA "{\"policy\":$P4}" >/dev/null
ok "$(PSQL "SELECT status FROM insurance_policies WHERE id = $P4")" "cancelled" "a policy can be cancelled"
ok "$(CODE insurance/cancel $TA "{\"policy\":$P4}")" "409" "and only once"
# a business on the property: no renting it out
ok "$(CODE property/lease $TA "{\"property\":$P3,\"rent\":100}")" "409" "a building with a business cannot be rented out"
ok "$(PSQL "SELECT count(*) FROM emp_audit WHERE action = 'settle.error'")" "0" "no settlement errors"
ok "$(grep -c 'ERROR' "$LOG")" "0" "no server errors"

echo "property: $pass passed, $fail failed"
[ $fail -eq 0 ]
