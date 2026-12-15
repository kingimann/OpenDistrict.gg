#!/usr/bin/env bash
# Diplomacy between organisations (migration 050, /api/empire/alliances): proposals, accept/decline/withdraw, ranks,
# limits, trust, breaking and its cooldown, expiry, rivals and joint wars, and the effects on territory (allies cannot
# take each other's turf, non-aggression costs a big share of the gain, rivals' turf gives more, allies share the
# territory bonus) and on the market (trade agreements give the fee back). Starts its own server on its own database.
# Needs: build/openwar-server, build/openwar-import, PostgreSQL with the openwar role.
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_b}
PORT=${PORT:-18092}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar $DB -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }
field() { python3 -c "import sys,json; d=json.load(sys.stdin); print(eval('d'+sys.argv[1]))" "$1"; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

declare -A TOK ID
reg() {
  local r; r=$(curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password\"}")
  TOK[$1]=$(echo "$r" | field '["token"]'); ID[$1]=$(curl -s $B/api/me -H "Authorization: Bearer ${TOK[$1]}" | field '["id"]')
}
get() { curl -s "$B/api/empire/$2" -H "Authorization: Bearer ${TOK[$1]}"; }
post() { curl -s -XPOST "$B/api/empire/$2" -H "Authorization: Bearer ${TOK[$1]}" -H "$J" -d "${3:-{\}}"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B/api/empire/$2" -H "Authorization: Bearer ${TOK[$1]}" -H "$J" -d "${3:-{\}}"; }
trust() { PSQL "SELECT round(trust::numeric, 1) FROM org_relations WHERE org_lo = least($1, $2) AND org_hi = greatest($1, $2)"; }

echo "setup: four organisations"
for u in lead_a offi_a memb_a lead_b lead_c lead_d solo_x; do reg $u; done
PSQL "UPDATE players SET cash = 2000000, level = 10 WHERE username IN ('lead_a','offi_a','memb_a','lead_b','lead_c','lead_d','solo_x')" >/dev/null
post lead_a org/create '{"name":"Alpha Crew","tag":"ALP"}' >/dev/null
post lead_b org/create '{"name":"Bravo Boys","tag":"BRV"}' >/dev/null
post lead_c org/create '{"name":"Charlie Co","tag":"CHL"}' >/dev/null
post lead_d org/create '{"name":"Delta Dealers","tag":"DLT"}' >/dev/null
OA=$(PSQL "SELECT id FROM orgs WHERE tag = 'ALP'"); OB=$(PSQL "SELECT id FROM orgs WHERE tag = 'BRV'")
OC=$(PSQL "SELECT id FROM orgs WHERE tag = 'CHL'"); OD=$(PSQL "SELECT id FROM orgs WHERE tag = 'DLT'")
for u in offi_a memb_a; do post lead_a org/invite "{\"username\":\"$u\"}" >/dev/null; post $u org/join "{\"org\":$OA}" >/dev/null; done
post lead_a org/promote "{\"player\":${ID[offi_a]}}" >/dev/null
ok "$(PSQL "SELECT string_agg(p.username || ':' || m.role, ',' ORDER BY p.username) FROM org_members m JOIN players p ON p.id = m.player_id WHERE m.org_id = $OA")" "lead_a:leader,memb_a:member,offi_a:officer" "org Alpha: leader, officer, member"

echo "view and permissions"
ok "$(get solo_x alliances | field '["org"]')" "None" "no organisation: nothing to negotiate"
ok "$(code solo_x alliances/propose '{"kind":"nap","tag":"BRV"}')" "409" "no organisation: proposing refused"
V=$(get lead_a alliances)
ok "$(echo "$V" | field '["org"]["tag"]')/$(echo "$V" | field '["canNegotiate"]')/$(echo "$V" | field '["canBreak"]')" "ALP/True/True" "leader can negotiate and break"
ok "$(get memb_a alliances | field '["canNegotiate"]')" "False" "a member cannot negotiate"
ok "$(code memb_a alliances/propose '{"kind":"alliance","tag":"BRV"}')" "403" "a member's proposal refused"
ok "$(code lead_a alliances/propose '{"kind":"war","tag":"BRV"}')" "400" "unknown pact kind refused"
ok "$(code lead_a alliances/propose '{"kind":"alliance","tag":"ALP"}')" "400" "no pact with yourself"
ok "$(code lead_a alliances/propose '{"kind":"alliance","tag":"NOPE"}')" "404" "unknown organisation"

echo "alliance: propose and accept"
R=$(post lead_a alliances/propose '{"kind":"alliance","tag":"brv","message":"Together we rule"}')
ok "$(echo "$R" | field '["line"]')" "Offered [BRV] Bravo Boys an alliance." "alliance offered (by tag, any case)"
ok "$(echo "$R" | field '["outgoing"].__len__()')" "1" "it is in our offers"
ok "$(code lead_a alliances/propose '{"kind":"alliance","tag":"BRV"}')" "409" "the same offer twice refused"
ok "$(code lead_b alliances/propose '{"kind":"alliance","tag":"ALP"}')" "409" "a crossing offer of the same kind refused"
VB=$(get lead_b alliances)
ok "$(echo "$VB" | field '["incoming"][0]["message"]')" "Together we rule" "they see the offer with its message"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = ${ID[lead_b]} AND kind = 'alliance.proposed'")" "1" "their leader gets a note"
PACT=$(echo "$VB" | field '["incoming"][0]["id"]')
ok "$(code lead_a alliances/accept "{\"pact\":$PACT}")" "404" "the proposer cannot accept its own offer"
R=$(post lead_b alliances/accept "{\"pact\":$PACT}")
ok "$(echo "$R" | field '["line"]')" "Alliance signed with [ALP] Alpha Crew." "alliance accepted"
ok "$(PSQL "SELECT status FROM org_pacts WHERE id = $PACT")" "active" "pact active"
ok "$(trust $OA $OB)" "5.0" "signing builds trust (+5)"
ok "$(PSQL "SELECT value FROM player_counters WHERE player_id = ${ID[memb_a]} AND counter = 'alliances_formed'")" "1" "every member's alliances_formed counter grows"
get lead_a overview >/dev/null
ok "$(PSQL "SELECT count(*) FROM player_achievements WHERE player_id = ${ID[lead_a]} AND code = 'diplomat'")" "1" "achievement: Diplomat"
ok "$(get lead_a overview | field '["diplomacy"]["allies"]')" "1" "overview counts allies"
ok "$(get memb_a alliances | field '["pacts"][0]["other"]["tag"]')" "BRV" "a member sees the pact"

echo "limits"
PSQL "UPDATE settings SET value = '1' WHERE key = 'alliance.max_allies'" >/dev/null
ok "$(code lead_a alliances/propose '{"kind":"alliance","tag":"CHL"}')" "409" "alliance limit (alliance.max_allies = 1)"
post lead_c alliances/propose '{"kind":"alliance","tag":"ALP"}' >/dev/null
P2=$(PSQL "SELECT id FROM org_pacts WHERE org_a = $OC AND kind = 'alliance' AND status = 'proposed'")
ok "$(code lead_a alliances/accept "{\"pact\":$P2}")" "409" "cannot accept over the limit either"
post lead_a alliances/decline "{\"pact\":$P2}" >/dev/null
PSQL "UPDATE settings SET value = '3' WHERE key = 'alliance.max_allies'" >/dev/null

echo "officers, decline, non-aggression pact"
ok "$(trust $OA $OC)" "-1.0" "a declined offer costs trust (-1)"
R=$(post offi_a alliances/propose '{"kind":"nap","tag":"CHL"}')
ok "$(echo "$R" | field '["line"]')" "Offered [CHL] Charlie Co a non-aggression pact." "an officer offers a non-aggression pact"
P3=$(PSQL "SELECT id FROM org_pacts WHERE kind = 'nap' AND status = 'proposed'")
post lead_c alliances/accept "{\"pact\":$P3}" >/dev/null
ok "$(PSQL "SELECT status FROM org_pacts WHERE id = $P3")" "active" "non-aggression pact signed"
ok "$(trust $OA $OC)" "4.0" "trust -1 + 5"

echo "trade agreement and the market"
post lead_a alliances/propose '{"kind":"trade","tag":"DLT"}' >/dev/null
P4=$(PSQL "SELECT id FROM org_pacts WHERE kind = 'trade' AND status = 'proposed'")
post lead_d alliances/accept "{\"pact\":$P4}" >/dev/null
ok "$(PSQL "SELECT status FROM org_pacts WHERE id = $P4")" "active" "trade agreement signed"
PSQL "SELECT emp_goods_put(${ID[lead_d]}, 'flour', 50)" >/dev/null
# trading happens at a shop counter (migration 055): open a store all day and walk the traders there
SHOP=$(PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'shop'; INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'shop', id, 'Test Store', centroid, 'test' FROM properties ORDER BY id LIMIT 1 RETURNING id")
ok "$(code lead_d market/list '{"good":"flour","qty":1,"price":1}')" "403" "nobody trades away from a shop"
PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $SHOP), loc_at = now() WHERE id IN (${ID[lead_a]}, ${ID[lead_c]}, ${ID[lead_d]})" >/dev/null
ok "$(get lead_d market | python3 -c "import sys,json; print(json.load(sys.stdin)['place']['shop']['name'])")" "Test Store" "the market knows the trader is at a shop"
MID=$(get lead_d market | python3 -c "import sys,json; print([g['mid'] for g in json.load(sys.stdin)['goods'] if g['code']=='flour'][0])")
post lead_d market/list "{\"good\":\"flour\",\"qty\":40,\"price\":$MID}" >/dev/null
ORD=$(PSQL "SELECT id FROM market_orders WHERE seller_id = ${ID[lead_d]} AND status = 'open'")
BANK0=$(PSQL "SELECT cash + bank FROM players WHERE id = ${ID[lead_a]}")
post lead_a market/fill "{\"order\":$ORD,\"qty\":20}" >/dev/null
FEE=$(PSQL "SELECT fee FROM market_trades WHERE buyer_id = ${ID[lead_a]}")
COST=$(PSQL "SELECT ceil(qty * price)::bigint FROM market_trades WHERE buyer_id = ${ID[lead_a]}")
BANK1=$(PSQL "SELECT cash + bank FROM players WHERE id = ${ID[lead_a]}")
ok "$([ "$FEE" -gt 0 ] && echo yes)" "yes" "the trade had a market fee ($FEE)"
ok "$((BANK0 - BANK1))" "$((COST - FEE / 2))" "the buyer got half the fee back as a discount"
ok "$(PSQL "SELECT (detail->>'buyer_back')::int + (detail->>'seller_back')::int FROM emp_audit WHERE action = 'alliance.trade'")" "$FEE" "buyer and seller together got exactly the fee back (no money made)"
ok "$(PSQL "SELECT sum(amount) FROM emp_flows WHERE player_id = ${ID[lead_d]} AND category = 'trade_pact'")" "$((FEE - FEE / 2))" "the seller got the rest"
ok "$(trust $OA $OD)" "5.2" "trade under the agreement builds trust (+0.2)"
# a trade without an agreement: no refund
PSQL "SELECT emp_goods_put(${ID[lead_c]}, 'flour', 20)" >/dev/null
post lead_c market/list "{\"good\":\"flour\",\"qty\":10,\"price\":$MID}" >/dev/null
ORD2=$(PSQL "SELECT id FROM market_orders WHERE seller_id = ${ID[lead_c]} AND status = 'open'")
post lead_a market/fill "{\"order\":$ORD2,\"qty\":5}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM emp_audit WHERE action = 'alliance.trade'")" "1" "no refund without a trade agreement"

echo "territory"
PSQL "INSERT INTO influence (player_id, area, region_id, points) VALUES (${ID[lead_b]}, 'bravo-hood', 1, 500), (${ID[lead_c]}, 'charlie-hood', 1, 500), (${ID[lead_d]}, 'delta-hood', 1, 500)" >/dev/null
ok "$(PSQL "SELECT (emp_area_holder('bravo-hood')->>'controls')")" "true" "Bravo holds bravo-hood"
PSQL "SELECT emp_influence_add(${ID[lead_a]}, '{\"hood\":\"bravo-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[lead_a]} AND area = 'bravo-hood'")" "0.0" "allies cannot take each other's turf (alliance.ally_area_gain 0)"
PSQL "SELECT emp_influence_add(${ID[lead_a]}, '{\"hood\":\"delta-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[lead_a]} AND area = 'delta-hood'")" "20.0" "a trade agreement does not protect turf"
PSQL "SELECT emp_influence_add(${ID[lead_a]}, '{\"hood\":\"charlie-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[lead_a]} AND area = 'charlie-hood'")" "5.0" "non-aggression: only 25% of the gain on the partner's turf"
ok "$(trust $OA $OC)" "2.0" "and it costs trust (-2)"
PSQL "SELECT emp_influence_add(${ID[lead_a]}, '{\"hood\":\"charlie-hood\",\"region\":1}', 20)" >/dev/null
ok "$(trust $OA $OC)" "2.0" "trust is lost at most once an hour"
ok "$(PSQL "SELECT count(*) FROM org_diplomacy_log WHERE org_id = $OC AND kind = 'contest'")" "1" "the partner's log says who is working their turf"
ok "$(PSQL "SELECT emp_territory_bonus(${ID[lead_a]}, '{\"hood\":\"bravo-hood\"}', 'sales')")" "0.075" "half the territory bonus where an ally holds the area"
ok "$(PSQL "SELECT emp_territory_bonus(${ID[lead_b]}, '{\"hood\":\"bravo-hood\"}', 'sales')")" "0.15" "the holder keeps the full bonus"
ok "$(PSQL "SELECT emp_territory_bonus(${ID[lead_d]}, '{\"hood\":\"bravo-hood\"}', 'sales')")" "0" "no bonus for others"
ok "$(get lead_a alliances | field '["allyAreas"][0]["area"]')" "bravo-hood" "the view lists allied turf"

echo "breaking, cooldown, rivals, joint war"
ok "$(code lead_a alliances/rival '{"tag":"CHL"}')" "409" "no rivalry with a pact partner"
ok "$(code offi_a alliances/break "{\"pact\":$P3}")" "403" "an officer cannot break a pact (alliance.officers_break 0)"
R=$(post lead_a alliances/break "{\"pact\":$P3}")
ok "$(echo "$R" | field '["line"]')" "The non-aggression pact with [CHL] Charlie Co is over." "the leader breaks the non-aggression pact"
ok "$(trust $OA $OC)" "-13.0" "breaking costs trust (-15)"
ok "$(PSQL "SELECT cooldown_until > now() + interval '71 hours' FROM org_relations WHERE org_lo = least($OA, $OC) AND org_hi = greatest($OA, $OC)")" "t" "a 72 hour cooldown"
ok "$(code lead_a alliances/propose '{"kind":"nap","tag":"CHL"}')" "409" "no new pact during the cooldown"
ok "$(code lead_c alliances/propose '{"kind":"trade","tag":"ALP"}')" "409" "for either side"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = ${ID[memb_a]} AND kind = 'alliance.broken'")" "1" "members hear of the break"
R=$(post lead_a alliances/rival '{"tag":"CHL"}')
ok "$(echo "$R" | field '["line"]')" "[CHL] Charlie Co is now your rival." "Charlie named a rival"
ok "$(trust $OA $OC)" "-23.0" "rivalry costs trust (-10)"
ok "$(code lead_a alliances/rival '{"tag":"CHL"}')" "409" "a rival only once"
PSQL "SELECT emp_influence_add(${ID[offi_a]}, '{\"hood\":\"charlie-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[offi_a]} AND area = 'charlie-hood'")" "22.0" "a rival's turf: +10% influence"
post lead_b alliances/rival "{\"org\":$OC}" >/dev/null
ok "$(get lead_a alliances | field '["rivals"][0]["joint"][0]')" "[BRV] Bravo Boys" "a joint war: our ally named the same rival"
PSQL "SELECT emp_influence_add(${ID[memb_a]}, '{\"hood\":\"charlie-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[memb_a]} AND area = 'charlie-hood'")" "27.0" "joint war: +35% influence on the common rival's turf"
ok "$(code lead_c alliances/propose '{"kind":"alliance","tag":"DLT"}')" "200" "Charlie can still offer others an alliance"
ok "$(code lead_b alliances/propose '{"kind":"alliance","tag":"CHL"}')" "409" "rivals cannot ally"
R=$(post lead_b alliances/propose '{"kind":"nap","tag":"CHL"}')
P5=$(PSQL "SELECT id FROM org_pacts WHERE org_a = $OB AND org_b = $OC AND kind = 'nap' AND status = 'proposed'")
post lead_c alliances/accept "{\"pact\":$P5}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM org_rivals WHERE (org_id = $OB AND rival_id = $OC) OR (org_id = $OC AND rival_id = $OB)")" "0" "a signed non-aggression pact ends rivalry"
post lead_a alliances/unrival "{\"org\":$OC}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM org_rivals WHERE org_id = $OA")" "0" "rivalry dropped"
post lead_a alliances/break "{\"pact\":$PACT}" >/dev/null
ok "$(PSQL "SELECT status || '/' || broken_by FROM org_pacts WHERE id = $PACT")" "broken/$OA" "alliance broken"
PSQL "SELECT emp_influence_add(${ID[memb_a]}, '{\"hood\":\"bravo-hood\",\"region\":1}', 20)" >/dev/null
ok "$(PSQL "SELECT round(points::numeric, 1) FROM influence WHERE player_id = ${ID[memb_a]} AND area = 'bravo-hood'")" "20.0" "former allies' turf can be taken again"
ok "$(PSQL "SELECT emp_territory_bonus(${ID[lead_a]}, '{\"hood\":\"bravo-hood\"}', 'sales')")" "0" "and the shared bonus is gone"

echo "withdraw, expiry, log"
post lead_a alliances/propose '{"kind":"nap","tag":"DLT"}' >/dev/null
P6=$(PSQL "SELECT id FROM org_pacts WHERE org_a = $OA AND org_b = $OD AND kind = 'nap' AND status = 'proposed'")
ok "$(code lead_d alliances/withdraw "{\"pact\":$P6}")" "404" "only the proposer withdraws"
post lead_a alliances/withdraw "{\"pact\":$P6}" >/dev/null
ok "$(PSQL "SELECT status FROM org_pacts WHERE id = $P6")" "withdrawn" "offer withdrawn"
post lead_a alliances/propose '{"kind":"alliance","tag":"DLT"}' >/dev/null
PSQL "UPDATE org_pacts SET expires_at = now() - interval '1 minute' WHERE org_a = $OA AND org_b = $OD AND kind = 'alliance' AND status = 'proposed'" >/dev/null
ok "$(get lead_d alliances | python3 -c "import sys,json; print(len([p for p in json.load(sys.stdin)['incoming'] if p['other']['tag']=='ALP']))")" "0" "an unanswered offer runs out"
ok "$(PSQL "SELECT count(*) FROM org_pacts WHERE org_a = $OA AND org_b = $OD AND kind = 'alliance' AND status = 'expired'")" "1" "marked expired"
L=$(get memb_a alliances)
ok "$(echo "$L" | python3 -c "import sys,json; l=json.load(sys.stdin)['log']; print(any('broke our alliance' in x['text'] for x in l) and any('ran out' in x['text'] for x in l))")" "True" "a member reads the diplomacy log"
ok "$(PSQL "SELECT count(*) FROM org_diplomacy_log WHERE org_id = $OB AND text LIKE '%broke their alliance%'")" "1" "the other side's log too"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relkind = 'r' AND c.relname IN ('org_pacts','org_relations','org_rivals','org_diplomacy_log') AND c.relrowsecurity")" "4" "row level security on the new tables"
ok "$(PSQL "SELECT count(*) FROM settings WHERE key LIKE 'alliance.%'")" "28" "settings: alliance.*"
post lead_a org/leave >/dev/null; post offi_a org/leave >/dev/null; post memb_a org/leave >/dev/null
ok "$(PSQL "SELECT count(*) FROM org_pacts WHERE org_a = $OA OR org_b = $OA")" "0" "a disbanded organisation's pacts go with it"

echo
echo "alliances: $pass passed, $fail failed"
[ $fail -eq 0 ]
