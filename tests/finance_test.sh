#!/usr/bin/env bash
# Money and finance (migrations 062 onward): starts openwar-server on its own database, loads the small fixture, and
# checks paying from the bank (purchases, rent and bills take cash first and then the bank, so a player with money in
# the bank is not evicted or refused), the credit score (300 to 850, its factors, its report, what moves it), each
# bank's loan products (terms by the score, the main product as before, other products with their own limits and
# scores, the credit builder), and savings (opened at a bank, interest at the bank's own rate up to the cap, moved on a
# smartphone, counted in net worth).
# Stores (065): each shop its own tier, price level, stock, buyback and daily deal, at the shelf and the goods counter.
# Stocks (066): daily prices from a secret seed, trading at a bank or online, fees, dividends, net worth.
# Usage: DB=openwar_test_f PORT=18095 tests/finance_test.sh
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_f}
PORT=${PORT:-18095}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }
GET() { curl -s "$B/api/empire/$1" -H "Authorization: Bearer $2"; }
POST() { curl -s -XPOST "$B/api/empire/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }
CODE() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B/api/empire/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TA=$(reg alice); TB=$(reg bobby)
id() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
A=$(id alice); BB=$(id bobby)
PSQL "UPDATE players SET cash = 1000, bank = 50000, last_seen_at = now() WHERE id IN ($A, $BB); UPDATE venue_kinds SET opens = 0, closes = 24" >/dev/null
# two banks of different kinds, on the fixture's buildings
mapfile -t P < <(PSQL "SELECT id FROM properties ORDER BY id LIMIT 3")
PSQL "DELETE FROM venues WHERE property_id IN (${P[0]}, ${P[1]}, ${P[2]})" >/dev/null
HOSP=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'hospital', id, 'Test Hospital', centroid, 'test' FROM properties WHERE id = ${P[2]} RETURNING id")
BANK=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', id, 'High Bank', centroid, 'test' FROM properties WHERE id = ${P[0]} RETURNING id")
BANK2=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', id, 'Shire Bank', centroid, 'test' FROM properties WHERE id = ${P[1]} RETURNING id")
PSQL "INSERT INTO bank_terms (venue_id, profile, rate_mult, limit_mult, days, min_credit) VALUES ($BANK, 'high', 1, 1, 7, 0), ($BANK2, 'community', 0.85, 0.6, 10, 0)" >/dev/null
at() { PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $2), loc_at = now(), last_seen_at = now() WHERE id = $1" >/dev/null; }
away() { PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.39, 43.641), 4326), loc_at = now(), last_seen_at = now() WHERE id = $1" >/dev/null; }

echo "paying from the bank (062)"
PSQL "UPDATE players SET cash = 0, bank = 10000000 WHERE id = $A" >/dev/null
PSQL "SELECT api_debit($A, 500000, 'purchase', NULL)" >/dev/null
ok "$(PSQL "SELECT cash || '|' || bank FROM players WHERE id = $A")" "0|9500000" "a purchase bigger than the pockets is paid from the bank"
ok "$(PSQL "DO \$\$ BEGIN PERFORM api_debit($BB, 999999999, 'purchase', NULL); EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'x'; END \$\$" 2>&1 | grep -c x)" "1" "but not more than cash and bank together"
PSQL "INSERT INTO rentals (player_id, property_id, tier, rent_per_hour, paid_until, arrears_since) VALUES ($A, ${P[2]}, 'basic', 100, now() - interval '25 hours', now() - interval '30 hours')" >/dev/null
PSQL "SELECT run_rent(100)" >/dev/null
ok "$(PSQL "SELECT owed || '|' || (ended_at IS NULL) FROM rentals WHERE player_id = $A")" "0|true" "rent comes out of the bank: no arrears, no eviction"
ok "$(PSQL "SELECT bank FROM players WHERE id = $A")" "9497500" "25 hours of rent taken from the bank"
PSQL "UPDATE rentals SET ended_at = now() WHERE player_id = $A; UPDATE players SET cash = 1000, bank = 50000 WHERE id = $A" >/dev/null

echo "the credit score (063)"
at "$A" "$BANK"
R=$(GET bank "$TA")
ok "$(echo "$R" | jq -c '[.credit >= 300, .credit <= 850, .creditBand != null, (.creditReport.factors | length)]')" "[true,true,true,5]" "a score from 300 to 850, a band and five factors"
S0=$(echo "$R" | jq .credit)
ok "$(echo "$R" | jq -r '.creditReport.factors[0].note')" "no record yet: repay a loan on time" "a new player has no record"
ok "$(PSQL "SELECT credit_score($A) = $S0")" "t" "the screen shows the score the banks use"
PSQL "UPDATE players SET created_at = now() - interval '90 days' WHERE id = $A" >/dev/null
ok "$(( $(PSQL "SELECT credit_score($A)") > S0 ))" "1" "an older account scores higher"
PSQL "UPDATE player_empire SET credit = 90 WHERE player_id = $A" >/dev/null
S1=$(PSQL "SELECT credit_score($A)")
ok "$(( S1 > S0 + 50 ))" "1" "a good payment history scores much higher"
ok "$(PSQL "SELECT (credit_factors($A)->>'band')")" "$(PSQL "SELECT CASE WHEN $S1 >= 800 THEN 'Exceptional' WHEN $S1 >= 740 THEN 'Very good' WHEN $S1 >= 670 THEN 'Good' WHEN $S1 >= 580 THEN 'Fair' ELSE 'Poor' END")" "the band follows the score"
PSQL "UPDATE player_empire SET credit = 50 WHERE player_id = $A; UPDATE players SET created_at = now() WHERE id = $A" >/dev/null

echo "loan offers by bank (063)"
R=$(GET bank "$TA")
ok "$(echo "$R" | jq -c '[.terms.offers[].code]')" '["personal","payday"]' "the high street offers a personal loan and a payday advance"
ok "$(echo "$R" | jq -c '[.terms.rateDay == .terms.offers[0].rateDay, .terms.limit == .terms.offers[0].limit, .terms.days == .terms.offers[0].days]')" "[true,true,true]" "the main offer is the bank's own terms"
ok "$(echo "$R" | jq -c '[.terms.offers[1].days, (.terms.offers[1].rateDay > .terms.offers[0].rateDay), (.terms.offers[1].limit < .terms.offers[0].limit)]')" "[3,true,true]" "the payday advance: dearer, smaller, due in 3 days"
ok "$(echo "$R" | jq -c '[.banks[] | .savingsRateDay] | sort')" "[0.0016,0.0023]" "each bank pays its own savings rate"
RD=$(echo "$R" | jq .terms.rateDay)
POST bank/borrow "$TA" '{"amount":500}' >/dev/null
ok "$(PSQL "SELECT product || '|' || (abs(rate_day - $RD) < 0.00001) FROM loans WHERE player_id = $A ORDER BY id DESC LIMIT 1")" "personal|true" "borrowing without a product takes the main one, at its rate"
LP=$(echo "$R" | jq '.terms.offers[1].limit')
ok "$(POST bank/borrow "$TA" "{\"amount\":$((LP + 1000)),\"product\":\"payday\"}" | jq -r .error | grep -c 'lends you up to')" "1" "each product has its own limit"
ok "$(POST bank/borrow "$TA" '{"amount":300,"product":"payday"}' | jq -r .line | grep -c '^Payday advance')" "1" "a payday advance"
ok "$(PSQL "SELECT product || '|' || round(extract(epoch FROM due_at - taken_at) / 86400) FROM loans WHERE player_id = $A ORDER BY id DESC LIMIT 1")" "payday|3" "on its own term"
ok "$(CODE bank/borrow "$TA" '{"amount":300,"product":"premier"}')" "404" "a product another kind of bank offers is not on offer here"
S2=$(GET bank "$TA" | jq .credit)
ok "$(( S2 < S0 ))" "1" "new loans and money owed lower the score ($S0 -> $S2)"
ok "$(GET bank "$TA" | jq -r '.creditReport.factors[4].note')" "2 loans in the last 30 days" "the report counts the applications"
at "$A" "$BANK2"
ok "$(GET bank "$TA" | jq -c '[.terms.offers[].code]')" '["personal","builder"]' "the community bank offers a credit builder"
POST bank/borrow "$TA" '{"amount":200,"product":"builder"}' >/dev/null
L=$(PSQL "SELECT id FROM loans WHERE player_id = $A AND product = 'builder'")
C0=$(PSQL "SELECT credit FROM player_empire WHERE player_id = $A")
POST bank/repay "$TA" "{\"id\":$L}" >/dev/null
ok "$(PSQL "SELECT credit - $C0 FROM player_empire WHERE player_id = $A")" "10" "a credit builder repaid on time adds the usual 6 and 4 more"
ok "$(GET bank "$TA" | jq -r '.creditReport.record[0] | .product + "|" + .status')" "Credit builder|paid" "the record shows it"
PSQL "UPDATE bank_products SET min_score = 850 WHERE profile = 'community' AND code = 'builder'" >/dev/null
ok "$(POST bank/borrow "$TA" '{"amount":200,"product":"builder"}' | jq -r .error | grep -c 'credit score of 850')" "1" "a product can ask for a better score"
PSQL "UPDATE bank_products SET min_score = 300 WHERE profile = 'community' AND code = 'builder'" >/dev/null
PSQL "UPDATE loans SET due_at = now() - interval '1 hour' WHERE player_id = $A AND status = 'open' AND product = 'payday'; UPDATE players SET cash = 0, bank = 0 WHERE id = $A" >/dev/null
GET bank "$TA" >/dev/null
ok "$(GET bank "$TA" | jq -r '.creditReport.factors[0].note')" "1 overdue loan" "an overdue loan shows on the report"

echo "savings (063)"
PSQL "UPDATE loans SET status = 'paid', balance = 0, late = false WHERE player_id = $A; UPDATE players SET bank = 50000 WHERE id = $A" >/dev/null
at "$A" "$BANK"
ok "$(POST bank/save "$TA" '{"amount":10}' | jq -r .error)" "save at least \$50" "a least amount"
ok "$(POST bank/save "$TA" '{"amount":99999999}' | jq -r .error | grep -c 'deposit cash first')" "1" "only what is in the bank"
ok "$(POST bank/save "$TA" '{"amount":20000}' | jq -c '[.bank, .savingsTotal, .savings[0].bank]')" '[30000,20000,"High Bank"]' "money moved into savings at this bank"
PSQL "UPDATE savings_accounts SET accrued_at = now() - interval '10 days' WHERE player_id = $A" >/dev/null
ok "$(GET bank "$TA" | jq '.savingsTotal')" "$(PSQL "SELECT floor(20000 * power(1.0016, 10))")" "ten days of interest at the bank's rate"
PSQL "UPDATE settings SET value = '20000' WHERE key = 'bank.savings_cap'; UPDATE savings_accounts SET balance = 40000, accrued_at = now() - interval '10 days' WHERE player_id = $A" >/dev/null
ok "$(GET bank "$TA" | jq '.savingsTotal')" "$(PSQL "SELECT floor(40000 + 20000 * emp_index() * (power(1.0016, 10) - 1))")" "interest only on savings under the cap"
PSQL "UPDATE settings SET value = '250000' WHERE key = 'bank.savings_cap'" >/dev/null
NW=$(PSQL "SELECT emp_net_worth_063($A)")
ok "$(PSQL "SELECT emp_net_worth($A) - $NW")" "$(PSQL "SELECT floor(sum(balance)) FROM savings_accounts WHERE player_id = $A")" "savings count in net worth"
away "$A"
ok "$(CODE bank/unsave "$TA" "{\"amount\":100,\"venue\":$BANK}")" "403" "away from a bank, without a smartphone: no"
PSQL "INSERT INTO player_phones (player_id, tier, number, paid) VALUES ($A, 3, '555-0101', 300)" >/dev/null
ok "$(POST bank/unsave "$TA" "{\"amount\":1000,\"venue\":$BANK}" | jq -r .line)" "Moved \$1000 from savings to your bank balance." "a smartphone moves savings"
ok "$(CODE bank/save "$TA" "{\"amount\":100,\"venue\":$BANK2}")" "403" "but opens no account"
PSQL "UPDATE bank_terms SET profile = 'street' WHERE venue_id = $BANK2" >/dev/null
at "$A" "$BANK2"
ok "$(POST bank/save "$TA" '{"amount":100}' | jq -r .error)" "this bank keeps no savings accounts" "the easy lender keeps no savings"
ok "$(GET bank "$TA" | jq -r '.creditReport.factors[3].note')" "2 of 4 kinds (loan repaid, home, savings, insurance)" "savings and a loan repaid count in the mix"

echo "insurance from the banks (064)"
PSQL "UPDATE bank_terms SET profile = 'community', rate_mult = 0.85 WHERE venue_id = $BANK2; UPDATE players SET bank = 100000, cash = 1000 WHERE id = $A; DELETE FROM player_phones WHERE player_id = $A" >/dev/null
PSQL "INSERT INTO vehicles (player_id, model, paid) VALUES ($A, 'hatchback', 9000)" >/dev/null
VEH=$(PSQL "SELECT id FROM vehicles WHERE player_id = $A")
away "$A"
R=$(GET bank "$TA")
ok "$(echo "$R" | jq -c '[.insurance.mult, ([.insurance.quotes[].kind] | sort), ([.insurance.quotes[].premium] | unique)]')" '[null,["health","vehicle"],[null]]' "away from a bank: standard quotes only, for health and the car"
ok "$(CODE bank/insure "$TA" '{"kind":"health"}')" "403" "no buying away from a bank without a smartphone"
at "$A" "$BANK"
R=$(GET bank "$TA")
M1=$(echo "$R" | jq .insurance.mult)
M2=$(echo "$R" | jq ".insurance.banks[] | select(.id == $BANK2) | .mult")
ok "$(echo "$R" | jq '[.insurance.banks[].mult] | unique | length')" "2" "the two banks price insurance differently ($M1 and $M2)"
ok "$(echo "$R" | jq -c '.insurance.quotes[] | select(.kind == "vehicle") | .premium == ([1, ((.standard * '"$M1"') | ceil)] | max)')" "true" "a quote here is the standard premium times this bank's price"
PSQL "UPDATE player_empire SET credit = 95 WHERE player_id = $A" >/dev/null
ok "$(PSQL "SELECT ins_price_mult($A, $BANK) < $M1")" "t" "better credit, a cheaper price"
PSQL "UPDATE player_empire SET credit = 60 WHERE player_id = $A" >/dev/null
ok "$(PSQL "SELECT ins_price_mult($A, $BANK) = (SELECT ins_price_mult($BB, $BANK))")" "f" "the price is for this player's credit"
ok "$(CODE bank/insure "$TA" '{"kind":"health","coverage":0.6}')" "400" "only the offered coverages"
ok "$(CODE bank/insure "$TA" "{\"kind\":\"vehicle\",\"id\":999999}")" "404" "only what you own"
B0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
ok "$(POST bank/insure "$TA" '{"kind":"health","coverage":0.9,"deductible":0.05}' | jq -r .line | grep -c '^Health cover insured with High Bank')" "1" "health cover bought at the bank"
PM=$(PSQL "SELECT price_mult FROM insurance_policies WHERE player_id = $A AND kind = 'health'")
PR=$(PSQL "SELECT premium FROM insurance_policies WHERE player_id = $A AND kind = 'health'")
ok "$(( B0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") ))" "$PR" "the first premium is paid"
ok "$(PSQL "SELECT insurer_venue_id = $BANK FROM insurance_policies WHERE player_id = $A AND kind = 'health'")" "t" "the bank is the insurer"
ok "$(CODE bank/insure "$TA" '{"kind":"health"}')" "409" "insured once"
PSQL "UPDATE insurance_policies SET paid_until = now() - interval '1 minute' WHERE player_id = $A AND kind = 'health'" >/dev/null
GET bank "$TA" >/dev/null
ok "$(PSQL "SELECT premium = greatest(1, ceil(emp_ins_premium($A, 'health', $A, insured_value, 0.9, 0.05) * $PM)) FROM insurance_policies WHERE player_id = $A AND kind = 'health'")" "t" "renewed at the price it was sold at"
ok "$(GET bank "$TA" | jq -r '.creditReport.factors[3].note' | cut -c1-6)" "3 of 4" "insurance counts in the credit mix"
echo "  health cover at the hospital"
PSQL "SELECT vitals_add($A, -60, 0, 0)" >/dev/null
at "$A" "$HOSP"
COST=$(curl -s "$B/api/empire/hospital" -H "Authorization: Bearer $TA" | jq .cost)
PAYS=$(curl -s "$B/api/empire/hospital" -H "Authorization: Bearer $TA" | jq .cover.pays)
ok "$(( PAYS > 0 && PAYS < COST ))" "1" "the hospital says what the cover pays ($PAYS of $COST)"
M0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
R=$(curl -s -XPOST "$B/api/empire/hospital/treat" -H "$J" -H "Authorization: Bearer $TA" -d '{}')
ok "$(echo "$R" | jq -r .line | grep -c 'Your health cover paid back')" "1" "treated, and the cover pays back: $(echo "$R" | jq -r '.line // .error')"
ok "$(( M0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") ))" "$(( COST - PAYS ))" "the player pays only the part not covered"
ok "$(PSQL "SELECT claims FROM insurance_policies WHERE player_id = $A AND kind = 'health'")" "1" "the claim is on the policy"
echo "  by smartphone, and cancelling"
away "$A"
PSQL "INSERT INTO player_phones (player_id, tier, number, paid) VALUES ($A, 3, '555-0102', 300)" >/dev/null
ok "$(CODE bank/insure "$TA" "{\"kind\":\"vehicle\",\"id\":$VEH}")" "400" "by phone, the bank has to be named"
ok "$(POST bank/insure "$TA" "{\"kind\":\"vehicle\",\"id\":$VEH,\"insurer\":$BANK2}" | jq -r .line | grep -c 'insured with Shire Bank')" "1" "insured by phone with a bank nearby"
ok "$(PSQL "SELECT abs(price_mult - ins_price_mult($A, $BANK2)) < 0.0001 FROM insurance_policies WHERE player_id = $A AND kind = 'vehicle' AND status = 'active'")" "t" "at that bank's price"
POL=$(PSQL "SELECT id FROM insurance_policies WHERE player_id = $A AND kind = 'vehicle' AND status = 'active'")
ok "$(POST bank/uninsure "$TA" "{\"policy\":$POL}" | jq -r .line)" "Insurance on Hatchback #$VEH cancelled." "a policy cancelled"
ok "$(CODE bank/uninsure "$TA" "{\"policy\":$POL}")" "409" "once"

echo "stores: their own stock and prices (065)"
INV() { curl -s -XPOST "$B/api/inv/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }
# two more shops on copies of a fixture building (a venue needs a building of its own)
mkprop() { PSQL "INSERT INTO properties (osm_type, osm_id, region_id, category, name, footprint, centroid, area_m2, block_key, hood_key, district_key)
  SELECT osm_type, osm_id + $1, region_id, category, name, footprint, ST_Translate(centroid, 0.0001 * $1, 0), area_m2, block_key, hood_key, district_key
  FROM properties WHERE id = ${P[0]} RETURNING id"; }
CHEAP=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', id, 'Cheap Mart', centroid, 'test' FROM properties WHERE id = $(mkprop 900001) RETURNING id")
DEAR=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', id, 'Dear & Co', centroid, 'test' FROM properties WHERE id = $(mkprop 900002) RETURNING id")
PLAIN=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', id, 'Any Store', centroid, 'test' FROM properties WHERE id = $(mkprop 900003) RETURNING id")
PSQL "INSERT INTO store_profiles (venue_id, tier, price_mult, buyback) VALUES ($CHEAP, 'budget', 0.85, 0.94), ($DEAR, 'premium', 1.25, 1.05)" >/dev/null
ok "$(PSQL "SELECT (store_profile($PLAIN)).tier IN ('budget', 'regular', 'premium')")" "t" "a store gets a character the first time it is asked"
ok "$(PSQL "SELECT store_profile($PLAIN) = store_profile($PLAIN) AND (SELECT count(*) FROM store_profiles WHERE venue_id = $PLAIN) = 1")" "t" "and keeps it"
ok "$(PSQL "SELECT price_mult BETWEEN t.price_min AND t.price_max FROM store_profiles p JOIN store_tiers t ON t.code = p.tier WHERE venue_id = $PLAIN")" "t" "its price level is within its tier's range"
at "$A" "$CHEAP"
RC=$(INV open "$TA" "{\"venue\":$CHEAP}")
at "$A" "$DEAR"
RD=$(INV open "$TA" "{\"venue\":$DEAR}")
ok "$(echo "$RC" | jq -c '.other.store | [.tier, .tierLabel, .priceLevel, .buyback]')" '["budget","Budget",0.85,0.94]' "a shop's inventory says what kind of store it is"
ok "$(echo "$RD" | jq -r '.other.store.tier')" "premium" "the dear one is premium"
ok "$(INV me "$TA" '{}' | jq -c '[(.me | has("store")), .me.store]')" "[true,null]" "a player's own inventory has no store"
CK=$(echo "$RC" | jq -r '[.other.items[].kind]'); DK=$(echo "$RD" | jq -r '[.other.items[].kind]')
COMMON=$(jq -nr --argjson c "$CK" --argjson d "$DK" '[$c[] | select(. as $k | $d | index($k))] | map(select(. != null)) | .[]' | while read k; do
  dc=$(echo "$RC" | jq -r --arg k "$k" '.other.store.deal.kind == $k'); dd=$(echo "$RD" | jq -r --arg k "$k" '.other.store.deal.kind == $k')
  [ "$dc" = false ] && [ "$dd" = false ] && echo "$k"; done | head -1)
PC=$(echo "$RC" | jq --arg k "$COMMON" '[.other.items[] | select(.kind == $k) | .price][0]')
PD=$(echo "$RD" | jq --arg k "$COMMON" '[.other.items[] | select(.kind == $k) | .price][0]')
ok "$(( PC < PD ))" "1" "the same thing ($COMMON) costs less at the budget store: $PC against $PD"
ok "$(( $(echo "$DK" | jq length) >= $(echo "$CK" | jq length) ))" "1" "the premium store carries at least as much"
ok "$(PSQL "SELECT count(*) FROM jsonb_array_elements_text('$CK'::jsonb) k WHERE NOT store_carries((SELECT v FROM venues v WHERE v.id = $CHEAP), k)")" "0" "a store only shelves what it carries"
DEAL=$(echo "$RD" | jq -r '.other.store.deal.kind // empty')
if [ -n "$DEAL" ]; then
  DP=$(echo "$RD" | jq --arg k "$DEAL" '[.other.items[] | select(.kind == $k) | .price][0]')
  ok "$(PSQL "SELECT $DP < floor(price * 1.25 * (1 - 0.08)) FROM item_kinds WHERE code = '$DEAL'")" "t" "today's deal ($DEAL, $DP) is sold below the store's lowest price for it"
fi
echo "  the goods counter"
at "$A" "$CHEAP"
MC=$(GET market "$TA"); at "$A" "$DEAR"; MD=$(GET market "$TA")
ok "$(echo "$MC" | jq -r '.counter.name + "|" + .counter.tier')" "Cheap Mart|budget" "the market names the counter the player is at"
G=$(echo "$MC" | jq -r '[.goods[] | select(.legal)][0].code')
AC=$(echo "$MC" | jq --arg g "$G" '.goods[] | select(.code == $g) | .ask'); AD=$(echo "$MD" | jq --arg g "$G" '.goods[] | select(.code == $g) | .ask')
ok "$(jq -n "$AC < $AD")" "true" "goods cost less at the budget counter ($AC against $AD)"
ok "$(echo "$MD" | jq '[.stores[].name] | (index("Cheap Mart") != null and index("Dear & Co") != null)')" "true" "the stores nearby are listed with their rates"
PSQL "UPDATE players SET cash = 100000 WHERE id = $A" >/dev/null
buy() { at "$A" "$1"; local m0; m0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A"); POST market/buy "$TA" "{\"good\":\"$G\",\"qty\":10}" >/dev/null; echo $(( m0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") )); }
sell() { at "$A" "$1"; local m0; m0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A"); POST market/sell "$TA" "{\"good\":\"$G\",\"qty\":10}" >/dev/null; echo $(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - m0 )); }
BC=$(buy "$CHEAP"); BD=$(buy "$DEAR")
ok "$(( BC > 0 && BC < BD ))" "1" "10 $G cost $BC at the budget counter, $BD at the premium one"
SC=$(sell "$CHEAP"); SD=$(sell "$DEAR")
ok "$(( SC > 0 && SC < SD ))" "1" "and sell for $SC at the budget counter, $SD at the premium one"
ok "$(PSQL "SELECT store_rate('buy') || '|' || store_rate('sell')")" "1|1" "the counter's rates end with the trade"
away "$A"
MO=$(GET market "$TA")
ok "$(echo "$MO" | jq -c '[.counter, (.goods[] | select(.code == "'$G'") | .counter)]')" "[null,null]" "online there is no counter: the city's price"

echo "the stock market (066)"
SG() { curl -s "$B/api/empire/stocks" -H "Authorization: Bearer $1"; }
SP() { curl -s -XPOST "$B/api/empire/stocks/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }
SC() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B/api/empire/stocks/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }
at "$A" "$BANK"
PSQL "UPDATE players SET cash = 0, bank = 100000 WHERE id = $A" >/dev/null
R=$(SG "$TA")
ok "$(echo "$R" | jq -c '[(.companies | length), .canTrade, (.companies[0].history | length), (.place.at.id)]')" "[10,true,30,$BANK]" "ten companies, a month of prices, tradeable at a bank"
ok "$(PSQL "SELECT count(DISTINCT day) FROM stock_prices WHERE day = stock_today()")" "1" "today's prices are made the first time they are asked for"
N0=$(PSQL "SELECT count(*) FROM stock_prices"); SG "$TA" >/dev/null
ok "$(PSQL "SELECT count(*) FROM stock_prices")" "$N0" "and only once: everyone sees the same prices"
ok "$(PSQL "SELECT bool_and(abs(ret) <= 0.25 + 1e-9) AND bool_and(price > 0) FROM stock_prices")" "t" "no day moves a price more than the cap"
ok "$(PSQL "SELECT count(DISTINCT round(ret::numeric, 6)) > 200 FROM stock_prices")" "t" "prices move differently each day and company"
ok "$(PSQL "SELECT count(*) FROM stock_prices WHERE news IS NOT NULL AND abs(ret) < 0.06")" "0" "headlines only for big moves"
# the same seed and day give the same move: no one can work it out without the seed
ok "$(PSQL "SELECT stock_z('own:LNBG:2027-01-01') = stock_z('own:LNBG:2027-01-01') AND stock_z('own:LNBG:2027-01-01') <> stock_z('own:LNBG:2027-01-02')")" "t" "the day's move comes from the secret seed"
PRICE=$(echo "$R" | jq '.companies[] | select(.code == "BRWP") | .price')
EXP=$(python3 -c "import math; v=100*$PRICE; print(math.ceil(v) + max(1, math.ceil(v*0.01)))")
R=$(SP buy "$TA" '{"code":"brwp","shares":100}')
ok "$(echo "$R" | jq -r '.line' | grep -c "^Bought 100 shares of Brightwell Power")" "1" "shares bought at a bank: $(echo "$R" | jq -r '.line // .error')"
ok "$(( 100000 - $(PSQL "SELECT bank FROM players WHERE id = $A") ))" "$EXP" "the price plus the 1% fee, paid from the bank"
ok "$(PSQL "SELECT shares || '|' || cost || '|' || (paid_to = stock_today()) FROM stock_holdings WHERE player_id = $A AND code = 'BRWP'")" "100|$EXP|true" "the holding and what it cost"
ok "$(echo "$R" | jq '[.portfolio.value, (.companies[] | select(.code == "BRWP") | .shares)]' | jq -c .)" "[$(python3 -c "print(int(100*$PRICE))"),100]" "the portfolio at today's price"
NW=$(PSQL "SELECT emp_net_worth($A) - emp_net_worth_066($A)")
ok "$NW" "$(python3 -c "print(int(100*$PRICE))")" "shares count in net worth"
B1=$(PSQL "SELECT bank FROM players WHERE id = $A")
R=$(SP sell "$TA" '{"code":"BRWP","shares":40}')
GOT=$(( $(PSQL "SELECT bank FROM players WHERE id = $A") - B1 ))
ok "$GOT" "$(python3 -c "import math; v=40*$PRICE; print(math.floor(v) - max(1, math.ceil(v*0.01)))")" "selling pays the price less the fee into the bank"
ok "$(( GOT < EXP * 40 / 100 ))" "1" "so a same-day round trip loses the fees"
ok "$(PSQL "SELECT shares FROM stock_holdings WHERE player_id = $A AND code = 'BRWP'")" "60" "60 shares left"
ok "$(SC sell "$TA" '{"code":"BRWP","shares":61}')" "409" "not more than you hold"
ok "$(SC buy "$TA" '{"code":"NOPE","shares":1}')" "404" "no such company"
ok "$(SC buy "$TA" '{"code":"BRWP","shares":0}')" "400" "how many shares?"
ok "$(SC buy "$TA" '{"code":"MSBP","shares":5000}')" "402" "not more than you can pay"
ok "$(SC buy "$TA" '{"code":"HRTF","shares":100001}')" "409" "not more than the most one may hold"
ok "$(PSQL "SELECT count(*) FROM stock_trades WHERE player_id = $A")" "2" "the trades are recorded"
echo "  dividends"
PSQL "UPDATE stock_holdings SET paid_to = stock_today() - 3 WHERE player_id = $A" >/dev/null
DIV=$(PSQL "SELECT floor(sum(price) * 0.0018 * 60) FROM stock_prices WHERE code = 'BRWP' AND day > stock_today() - 3 AND day <= stock_today()")
B2=$(PSQL "SELECT bank FROM players WHERE id = $A")
GET overview "$TA" >/dev/null
ok "$(( $(PSQL "SELECT bank FROM players WHERE id = $A") - B2 ))" "$DIV" "three days of dividends paid into the bank when the empire settles"
ok "$(PSQL "SELECT paid_to = stock_today() FROM stock_holdings WHERE player_id = $A")" "t" "and paid up to today"
GET overview "$TA" >/dev/null
ok "$(( $(PSQL "SELECT bank FROM players WHERE id = $A") - B2 ))" "$DIV" "only once"
PSQL "UPDATE stock_holdings SET paid_to = stock_today() - 400 WHERE player_id = $A" >/dev/null
DIV=$(PSQL "SELECT floor(sum(price) * 0.0018 * 60) FROM stock_prices WHERE code = 'BRWP' AND day > stock_today() - 14 AND day <= stock_today()")
B2=$(PSQL "SELECT bank FROM players WHERE id = $A"); GET overview "$TA" >/dev/null
ok "$(( $(PSQL "SELECT bank FROM players WHERE id = $A") - B2 ))" "$DIV" "at most 14 days missed are paid"
echo "  where shares are traded"
away "$A"
ok "$(SG "$TA" | jq -c '[.canTrade, .place.online, (.place.nearest.id)]')" "[false,false,$BANK]" "away from a bank: prices only, and the way to the nearest bank"
ok "$(SC buy "$TA" '{"code":"BRWP","shares":1}')" "403" "no trading"
PSQL "UPDATE player_phones SET tier = 4 WHERE player_id = $A" >/dev/null
ok "$(SG "$TA" | jq -c '[.canTrade, .place.online]')" "[true,true]" "on a smartphone with the market app: trading online"
ok "$(SP buy "$TA" '{"code":"LNBG","shares":10}' | jq -r .line | grep -c 'Lanternbyte')" "1" "bought online"
PSQL "UPDATE players SET jailed_until = now() + interval '1 hour' WHERE id = $A" >/dev/null
ok "$(SC buy "$TA" '{"code":"LNBG","shares":1}')" "423" "not from jail"
ok "$(SG "$TA" | jq '.companies | length')" "10" "but the prices can be looked at"
PSQL "UPDATE players SET jailed_until = NULL WHERE id = $A" >/dev/null
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/empire/stocks")" "401" "signed in only"

echo "housekeeping"
ok "$(PSQL "SELECT count(*) FROM pg_proc WHERE (proname LIKE 'credit\_%' OR proname LIKE 'savings\_%' OR proname LIKE 'ins\_%' OR proname LIKE 'store\_%' OR proname LIKE 'stock\_%' OR proname IN ('money_out', 'api_debit', 'bank_product_offer', 'go_hospital')) AND has_function_privilege('public', oid, 'EXECUTE')")" "0" "functions not executable by PUBLIC"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname IN ('bank_products','savings_accounts','store_tiers','store_stock','store_profiles','stock_companies','stock_seed','stock_prices','stock_holdings','stock_trades') AND c.relrowsecurity")" "10" "row level security on the new tables"
ok "$(grep -c 'ERROR\|panic' "$LOG")" "0" "no server errors in the log"

echo
echo "finance: $pass passed, $fail failed"
[ "$fail" = 0 ]
