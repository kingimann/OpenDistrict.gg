#!/usr/bin/env bash
# Money and finance (migrations 062 onward): starts openwar-server on its own database, loads the small fixture, and
# checks paying from the bank (purchases, rent and bills take cash first and then the bank, so a player with money in
# the bank is not evicted or refused), the credit score (300 to 850, its factors, its report, what moves it), each
# bank's loan products (terms by the score, the main product as before, other products with their own limits and
# scores, the credit builder), and savings (opened at a bank, interest at the bank's own rate up to the cap, moved on a
# smartphone, counted in net worth).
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
PSQL "DELETE FROM venues WHERE property_id IN (${P[0]}, ${P[1]})" >/dev/null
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

echo "housekeeping"
ok "$(PSQL "SELECT count(*) FROM pg_proc WHERE (proname LIKE 'credit\_%' OR proname LIKE 'savings\_%' OR proname IN ('money_out', 'api_debit', 'bank_product_offer')) AND has_function_privilege('public', oid, 'EXECUTE')")" "0" "functions not executable by PUBLIC"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname IN ('bank_products','savings_accounts') AND c.relrowsecurity")" "2" "row level security on the new tables"
ok "$(grep -c 'ERROR\|panic' "$LOG")" "0" "no server errors in the log"

echo
echo "finance: $pass passed, $fail failed"
[ "$fail" = 0 ]
