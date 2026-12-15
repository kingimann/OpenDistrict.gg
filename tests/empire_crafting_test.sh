#!/usr/bin/env bash
# Crafting and franchises (migration 051): starts openwar-server on its own database, loads the small fixture, and
# checks recipes and their unlocks, the crafting queue (materials taken from a workshop and storage, lazy settlement,
# quality tiers, failure, cancelling, the queue limit), selling a crafted good on the market, and franchises (creating a
# brand, buying a licence to open a branch or to convert a business, royalties taken when business income settles,
# arrears, brand level and its bonus, royalty bounds and rules, leaving, dropping, closing, suspension).
# Usage: DB=openwar_test_c PORT=18093 tests/empire_crafting_test.sh
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_c}
PORT=${PORT:-18093}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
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
TA=$(reg alice); TB=$(reg bobby); TC=$(reg carol)
A=$(PSQL "SELECT id FROM players WHERE username = 'alice'"); BB=$(PSQL "SELECT id FROM players WHERE username = 'bobby'")
PSQL "UPDATE players SET level = 10, cash = 500000, bank = 0 WHERE id IN ($A, $BB)" >/dev/null
# buildings for the test: three warehouses with no home on them
mapfile -t P < <(PSQL "SELECT id FROM properties WHERE id NOT IN (SELECT home_property_id FROM players WHERE home_property_id IS NOT NULL) ORDER BY id LIMIT 3")
PSQL "UPDATE properties SET category = 'warehouse', owner_player_id = NULL WHERE id IN (${P[0]}, ${P[1]}, ${P[2]})" >/dev/null
PSQL "UPDATE properties SET owner_player_id = $A WHERE id IN (${P[0]}, ${P[1]}); UPDATE properties SET owner_player_id = $BB WHERE id = ${P[2]}" >/dev/null
ok "${#P[@]}" "3" "three buildings to work with"

echo "recipes"
V=$(GET crafting "$TA")
ok "$(echo "$V" | jq '.recipes | length')" "9" "nine recipes seeded"
ok "$(PSQL "SELECT count(*) FROM settings WHERE key LIKE 'craft.%' OR key LIKE 'franchise.%'")" "32" "crafting and franchise numbers are settings"
ok "$(echo "$V" | jq -r '.recipes[] | select(.code == "tool_kit") | .missing[0].text')" "research: Workbench" "the tool kit needs the Workbench research"
ok "$(echo "$V" | jq -r '.recipes[] | select(.code == "craft_gin") | .missing[0].key')" "station" "craft gin needs a workshop"
ok "$(echo "$V" | jq -r '[.queueMax, .queued] | @csv')" "2,0" "a queue of two to start with"
ok "$(PSQL "SELECT category || '/' || legal FROM goods WHERE code = 'designer_bag'")" "contraband/false" "crafted contraband is illegal"
ok "$(CODE crafting/start "$TA" '{"recipe":"tool_kit"}')" "403" "locked recipe refused"
ok "$(CODE crafting/start "$TA" '{"recipe":"nope"}')" "404" "unknown recipe refused"

echo "crafting at home"
PSQL "INSERT INTO player_research (player_id, code) VALUES ($A, 'workshop_basics'); UPDATE player_empire SET mods_at = NULL WHERE player_id = $A" >/dev/null
PSQL "INSERT INTO player_goods (player_id, good, qty) VALUES ($A, 'scrap_metal', 12), ($A, 'auto_parts', 2)" >/dev/null
ok "$(GET crafting "$TA" | jq .queueMax)" "3" "the Workbench adds a queue slot (research effect craft.queue)"
ok "$(CODE crafting/start "$TA" '{"recipe":"tool_kit","batches":3}')" "409" "not enough materials for three batches"
ok "$(CODE crafting/start "$TA" '{"recipe":"tool_kit","batches":99}')" "400" "too many batches"
CASH0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
R=$(POST crafting/start "$TA" '{"recipe":"tool_kit"}')
ok "$(echo "$R" | jq -r '.line' | grep -c 'Crafting Tool kit x1')" "1" "job started: $(echo "$R" | jq -r .line)"
ok "$(echo "$R" | jq '.jobs | length')" "1" "one job working"
ok "$(echo "$R" | jq -r '.jobs[0].tier')" "null" "the outcome is not shown before it is done"
ok "$(PSQL "SELECT qty FROM player_goods WHERE player_id = $A AND good = 'scrap_metal'")" "6" "materials taken from storage"
ok "$(( CASH0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") ))" "10" "the recipe's cost paid"
ok "$(PSQL "SELECT round(extract(epoch FROM ends_at - starts_at)) FROM craft_jobs WHERE player_id = $A")" "1800" "30 minutes for one batch"
R=$(POST crafting/start "$TA" '{"recipe":"tool_kit"}')
ok "$(PSQL "SELECT (SELECT starts_at FROM craft_jobs WHERE player_id = $A ORDER BY id DESC LIMIT 1) = (SELECT ends_at FROM craft_jobs WHERE player_id = $A ORDER BY id LIMIT 1)")" "t" "the second job waits for the first"
ok "$(echo "$R" | jq -r '[.jobs[].running] | @csv')" "true,false" "one working, one waiting"
PSQL "UPDATE settings SET value = '0' WHERE key = 'craft.queue_base'" >/dev/null
PSQL "INSERT INTO player_goods (player_id, good, qty) VALUES ($A, 'circuit_boards', 3) ON CONFLICT ON CONSTRAINT player_goods_pkey DO UPDATE SET qty = 3" >/dev/null
ok "$(CODE crafting/start "$TA" '{"recipe":"burner_phone"}')" "409" "a full queue refuses more"
PSQL "UPDATE settings SET value = '2' WHERE key = 'craft.queue_base'" >/dev/null
# cancel the waiting one: everything back
CASH1=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
J2=$(PSQL "SELECT id FROM craft_jobs WHERE player_id = $A ORDER BY id DESC LIMIT 1")
ok "$(POST crafting/cancel "$TA" "{\"id\":$J2}" | jq -r .line)" "Tool kit taken off the queue; materials and costs back." "a waiting job cancelled"
ok "$(PSQL "SELECT qty FROM player_goods WHERE player_id = $A AND good = 'scrap_metal'")" "6" "its materials are back"
ok "$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - CASH1 ))" "10" "and its cost"
# the first one finishes (lazily, on the next request): fine quality
PSQL "UPDATE craft_jobs SET roll_failed = false, roll_tier = 'fine', starts_at = now() - interval '31 minutes', ends_at = now() - interval '1 minute' WHERE player_id = $A AND status = 'queued'" >/dev/null
GET overview "$TA" >/dev/null
ok "$(PSQL "SELECT status || '/' || out_qty FROM craft_jobs WHERE player_id = $A ORDER BY id LIMIT 1")" "done/1.25" "finished on the next request: fine quality makes 1.25"
ok "$(PSQL "SELECT qty FROM player_goods WHERE player_id = $A AND good = 'tool_kit'")" "1.25" "the tool kit is in storage"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = $A AND kind = 'craft.done'")" "1" "a note says so"
V=$(GET crafting "$TA")
ok "$(echo "$V" | jq -r '.recent[] | select(.status == "done") | [.status, .tier, .qty] | @csv')" '"done","fine",1.25' "the finished job shows its tier"
ok "$(echo "$V" | jq .toolKit)" "true" "a tool kit in storage counts for quality"
# a failure saves 40% of the materials
POST crafting/start "$TA" '{"recipe":"tool_kit"}' >/dev/null
PSQL "UPDATE craft_jobs SET roll_failed = true, ends_at = now() - interval '1 second' WHERE player_id = $A AND status = 'queued'" >/dev/null
GET crafting "$TA" >/dev/null
ok "$(PSQL "SELECT status FROM craft_jobs WHERE player_id = $A ORDER BY id DESC LIMIT 1")" "failed" "a failed job"
ok "$(PSQL "SELECT round(qty::numeric, 2) FROM player_goods WHERE player_id = $A AND good = 'scrap_metal'")" "2.40" "40% of its scrap saved"
# a started job stopped: 75% back
POST crafting/start "$TA" '{"recipe":"burner_phone"}' >/dev/null
J3=$(PSQL "SELECT id FROM craft_jobs WHERE player_id = $A AND status = 'queued'")
ok "$(POST crafting/cancel "$TA" "{\"id\":$J3}" | jq -r .line)" "Burner phone stopped; 75% of the materials saved." "a working job stopped"
ok "$(PSQL "SELECT qty FROM player_goods WHERE player_id = $A AND good = 'circuit_boards'")" "2.75" "75% of its circuit board back"
# the quality roll and failure are really random: many rolls land on several tiers
ok "$(PSQL "SELECT count(DISTINCT emp_craft_tier(emp_craft_quality_base($A, 0.5) + random() * 0.5)) >= 2 FROM generate_series(1, 200)")" "t" "quality tiers vary"
ok "$(PSQL "SELECT emp_craft_fail_chance($A, r, 1) < emp_craft_fail_chance($A, r, 0) FROM craft_recipes r WHERE code = 'body_armor'")" "t" "skill lowers the failure chance"

echo "crafting at a workshop"
R=$(POST business/open "$TA" "{\"type\":\"still\",\"property\":${P[0]},\"name\":\"Alice Still\"}")
SA=$(PSQL "SELECT id FROM businesses WHERE property_id = ${P[0]}")
ok "$(echo "$R" | jq -r .line | grep -c 'Alice Still is open')" "1" "alice opens a still"
V=$(GET crafting "$TA")
ok "$(echo "$V" | jq -r '.recipes[] | select(.code == "craft_gin") | [(.missing | length), .workshops[0].id] | @csv')" "0,$SA" "the still is a workshop for craft gin"
NOSKILL=$(echo "$V" | jq -r '.recipes[] | select(.code == "craft_gin") | .failChance')
PSQL "INSERT INTO staff (player_id, name, role, skill, salary, morale, assignment, assign_id) VALUES ($A, 'Ada Test', 'worker', 100, 10, 100, 'business', $SA)" >/dev/null
V=$(GET crafting "$TA")
ok "$(echo "$V" | jq -r '.recipes[] | select(.code == "craft_gin") | [.skill, .staff] | @csv')" '1,"Ada Test"' "the best worker there brings their skill"
ok "$(echo "$V" | jq -r ".recipes[] | select(.code == \"craft_gin\") | .failChance < $NOSKILL")" "true" "and a lower failure chance"
PSQL "SELECT emp_stock_add($SA, 'grain', 6); INSERT INTO player_goods (player_id, good, qty) VALUES ($A, 'grain', 4), ($A, 'produce', 2)" >/dev/null
R=$(POST crafting/start "$TA" "{\"recipe\":\"craft_gin\",\"batches\":2,\"business\":$SA}")
ok "$(echo "$R" | jq -r .line | grep -c 'at Alice Still')" "1" "craft gin at the still: $(echo "$R" | jq -r .line)"
ok "$(PSQL "SELECT emp_stock($SA, 'grain') || '/' || (SELECT qty FROM player_goods WHERE player_id = $A AND good = 'grain')")" "0/2" "the still's grain used first, then storage"
ok "$(PSQL "SELECT round(extract(epoch FROM ends_at - starts_at) / 60) FROM craft_jobs WHERE player_id = $A AND status = 'queued'")" "80" "a skilled worker makes it faster (120 min / 1.5)"
ok "$(CODE crafting/start "$TA" "{\"recipe\":\"tool_kit\",\"business\":$SA}")" "409" "tool kits are not made at a still... and storage is short"
PSQL "UPDATE craft_jobs SET roll_failed = false, roll_tier = 'masterwork', ends_at = now() WHERE player_id = $A AND status = 'queued'" >/dev/null
PSQL "UPDATE settings SET value = '0' WHERE key = 'storage.base'" >/dev/null   # storage full: it goes to the workshop
GET crafting "$TA" >/dev/null
ok "$(PSQL "SELECT round(emp_stock($SA, 'craft_gin')::numeric, 1)")" "3.2" "a masterwork (x1.6) and no room at home: into the still's stock"
PSQL "UPDATE settings SET value = '40' WHERE key = 'storage.base'" >/dev/null

echo "going there (migration 055)"
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code IN ('shop', 'bank', 'jobs')" >/dev/null
mapfile -t V < <(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT k, p.id, n, p.centroid, 'test' FROM (SELECT id, centroid, row_number() OVER (ORDER BY id DESC) r FROM properties) p JOIN (VALUES (1, 'shop', 'Test Store'), (2, 'bank', 'Test Bank'), (3, 'jobs', 'Test Job Board')) x(r, k, n) ON x.r = p.r ORDER BY p.r RETURNING id")
ok "${#V[@]}" "3" "a store, a bank and a job board"
at() { PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $2), loc_at = now() WHERE id = $1" >/dev/null; }
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.41, 43.63), 4326), loc_at = now() WHERE id = $A" >/dev/null
ok "$(CODE market/sell "$TA" '{"good":"tool_kit","qty":1}')" "403" "nothing sold away from a shop"
ok "$(CODE bank/deposit "$TA" '{"amount":10}')" "403" "no deposits away from a bank"
ok "$(GET bank "$TA" | jq -r '.place.nearest.name')" "Test Bank" "the bank screen points to the nearest bank"
ok "$(GET activities "$TA" | jq -r '.activities[] | select(.code == "flyers") | .nearest.name')" "Test Job Board" "a job says where it is done"
ok "$(CODE activities/start "$TA" '{"code":"flyers"}')" "403" "a job is not started away from its place"
at $A ${V[1]}
ok "$(GET bank "$TA" | jq -r '.place.at.name')" "Test Bank" "at the bank"
PSQL "INSERT INTO bank_accounts (player_id, number) SELECT id, lpad(id::text, 8, '0') FROM players ON CONFLICT DO NOTHING" >/dev/null   # (072: an account to bank with)
R=$(POST bank/deposit "$TA" '{"amount":10}')
ok "$(PSQL "SELECT bank >= 10 FROM players WHERE id = $A")" "t" "a deposit at the bank: $(echo "$R" | jq -r '.line // .error')"
# each bank lends on its own terms, only in person (059)
ok "$(GET bank "$TA" | jq -r '[.terms.profile != null, .terms.limit == .limit, (.banks | length) >= 1] | @csv')" "true,true,true" "at a bank: its own terms, and the banks nearby"
PROF=$(GET bank "$TA" | jq -r .terms.profile)
ok "$(PSQL "SELECT count(*) FROM bank_terms bt JOIN bank_profiles bp ON bp.code = bt.profile WHERE bt.venue_id = ${V[1]} AND bp.label = '$PROF'")" "1" "the terms are kept for the bank ($PROF)"
PSQL "UPDATE bank_terms SET profile = 'high', rate_mult = 2, limit_mult = 1, min_credit = 0, days = 9 WHERE venue_id = ${V[1]}" >/dev/null
RD=$(GET bank "$TA" | jq .terms.rateDay)
R=$(POST bank/borrow "$TA" '{"amount":500}')
ok "$(PSQL "SELECT round(extract(epoch FROM due_at - taken_at) / 86400) || '|' || (venue_id = ${V[1]}) || '|' || (abs(rate_day - $RD) < 0.00001) FROM loans WHERE player_id = $A ORDER BY id DESC LIMIT 1")" "9|true|true" "a loan on this bank's term and rate: $(echo "$R" | jq -r '.line // .error')"
PSQL "UPDATE bank_terms SET min_credit = 101 WHERE venue_id = ${V[1]}" >/dev/null
ok "$(POST bank/borrow "$TA" '{"amount":500}' | jq -r .error | grep -c 'credit score')" "1" "a bank that wants better credit says no"
PSQL "UPDATE bank_terms SET min_credit = 0 WHERE venue_id = ${V[1]}" >/dev/null
# phones: online banking on a smartphone, not a flip phone (058); borrowing still at a bank (059)
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.41, 43.63), 4326), loc_at = now() WHERE id = $A" >/dev/null
PSQL "INSERT INTO player_phones (player_id, tier, number, paid) VALUES ($A, 1, '555-0100', 60)" >/dev/null
ok "$(CODE bank/repay "$TA" "{\"id\":$(PSQL "SELECT id FROM loans WHERE player_id = $A AND status = 'open' LIMIT 1")}")" "403" "a flip phone has no online banking"
PSQL "UPDATE player_phones SET tier = 3 WHERE player_id = $A" >/dev/null
ok "$(GET bank "$TA" | jq -c '[.online, .phone]')" '[true,"Slabbit S"]' "a smartphone banks online"
ok "$(POST bank/repay "$TA" "{\"id\":$(PSQL "SELECT id FROM loans WHERE player_id = $A AND status = 'open' LIMIT 1")}" | jq -r .line | grep -c '^Repaid')" "1" "repaying a loan online"
ok "$(POST bank/borrow "$TA" '{"amount":500}' | jq -r .error)" "loans are made at a bank: go to one" "but loans are made at a bank"
ok "$(POST bank/deposit "$TA" '{"amount":10}' | jq -r .error)" "cash goes in and out at a bank: online banking does the rest" "and cash too"
ok "$(CODE market/sell "$TA" '{"good":"flour","qty":1}')" "403" "the smartphone has no market app"
PSQL "UPDATE player_phones SET tier = 4 WHERE player_id = $A; SELECT emp_goods_put($A, 'flour', 2)" >/dev/null
ok "$(POST market/sell "$TA" '{"good":"flour","qty":1}' | jq -r .line | grep -c '^Sold')" "1" "the Glimmer Pro trades legal goods online"
PSQL "DELETE FROM player_phones WHERE player_id = $A" >/dev/null
# vehicles: bikes at a bike shop, the rest at a car dealer (058)
ok "$(POST vehicles/buy "$TA" '{"model":"bicycle"}' | jq -r .error)" "go to a bike shop to buy that" "a bike is bought at a bike shop"
ok "$(POST vehicles/buy "$TA" '{"model":"hatchback"}' | jq -r .error)" "go to a car dealer to buy that" "a car at a car dealer"
PSQL "UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'bikes'; UPDATE venues SET kind = 'bikes', name = 'Test Cycles' WHERE id = ${V[2]}" >/dev/null
at $A ${V[2]}
ok "$(POST vehicles/buy "$TA" '{"model":"bicycle"}' | jq -r .line | grep -c 'bought a Bicycle')" "1" "bought at the bike shop"
PSQL "UPDATE venues SET kind = 'jobs', name = 'Test Job Board' WHERE id = ${V[2]}" >/dev/null
# health, hunger and thirst (057): the hospital
ok "$(GET hospital "$TA" | jq -c '[.vitals.health, .cost]')" '[100,0]' "healthy: nothing to treat"
at $A ${V[2]}
ok "$(CODE activities/start "$TA" '{"code":"flyers"}')" "200" "a job started at the job board"
# working at it in person brings the end nearer (056): a share per push, not too often, capped
R=$(POST activities/push "$TA" '{"score":1}')
ok "$(echo "$R" | jq '.cut > 0')" "true" "a good push takes time off: $(echo "$R" | jq -c '{cut, left}')"
ok "$(POST activities/push "$TA" '{"score":1}' | jq .cut)" "0" "but not twice in a row at once"
PSQL "UPDATE activity_runs SET pushed_at = now() - interval '10 seconds' WHERE player_id = $A AND NOT done" >/dev/null
ok "$(POST activities/push "$TA" '{"score":0}' | jq .cut)" "0" "a bad push takes nothing off"
ok "$(GET here "$TA" | jq -r '.place.name')" "Test Job Board" "here: the place the player stands at"
PSQL "UPDATE venues SET kind = 'school', name = 'Test School' WHERE id = ${V[2]}" >/dev/null   # three buildings in the fixture
ok "$(curl -s "$B/api/train/status" -H "Authorization: Bearer $TA" | jq -r '.nearest.mental.name')" "Test School" "training points to a school for the mind"
ok "$(PSQL "SELECT count(*) FROM training_kinds WHERE place = 'school'")" "1" "schools train"
at $A ${V[0]}

echo "selling crafted goods"
R=$(POST market/sell "$TA" '{"good":"tool_kit","qty":1}')
ok "$(echo "$R" | jq -r .line | grep -c '^Sold 1.0 Tool kit')" "1" "a tool kit sold on the market: $(echo "$R" | jq -r .line)"
ok "$(echo "$R" | jq -r '.goods[] | select(.code == "smartphone") | .mid > 0')" "true" "crafted goods have market prices"
ok "$(POST business/sell "$TA" "{\"id\":$SA,\"good\":\"craft_gin\",\"qty\":3}" | jq -r .line | grep -c 'Craft gin')" "1" "craft gin sold from the still"

echo "jail"
PSQL "UPDATE players SET jailed_until = now() + interval '1 hour' WHERE id = $A" >/dev/null
ok "$(CODE crafting/start "$TA" '{"recipe":"tool_kit"}')" "423" "no crafting in jail"
ok "$(curl -s -o /dev/null -w '%{http_code}' "$B/api/empire/crafting" -H "Authorization: Bearer $TA")" "200" "the page still opens"
PSQL "UPDATE players SET jailed_until = NULL WHERE id = $A" >/dev/null

echo "franchises: a brand"
PSQL "DELETE FROM staff WHERE player_id = $A" >/dev/null   # no salaries moving balances from here on
V=$(GET franchise "$TA")
ok "$(echo "$V" | jq -r '.missing[0].text')" "research: Franchising" "a brand needs the Franchising research"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Moonshine Co"}')" "403" "refused without it"
PSQL "INSERT INTO player_research (player_id, code) VALUES ($A, 'franchising')" >/dev/null
ok "$(GET franchise "$TA" | jq -r '.eligible[0].type')" "still" "alice can franchise her still"
ok "$(CODE franchise/create "$TA" '{"type":"bakery","name":"Buns"}')" "403" "not a type she runs"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Moonshine Co","royalty":50}')" "400" "royalty above the bounds refused"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Moonshine Co","royalty":1.5}')" "400" "royalty below the bounds refused"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Moonshine Co","royalty":10,"fee":100}')" "400" "fee below the minimum refused"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Moonshine Co","royalty":10,"fee":999999}')" "400" "fee above twice the setup cost refused"
R=$(POST franchise/create "$TA" '{"type":"still","name":"Moonshine Co","royalty":10,"fee":20000}')
ok "$(echo "$R" | jq -r .line)" "Moonshine Co is a franchise now: \$20K licence, 10.0% royalty." "brand created"
F=$(PSQL "SELECT id FROM franchises WHERE name = 'Moonshine Co'")
ok "$(echo "$R" | jq -r '.brands[0] | [.level, .branches, .active] | @csv')" "0,0,true" "level 0, no branches, active"
ok "$(CODE franchise/create "$TA" '{"type":"still","name":"Again"}')" "409" "one brand per type"

echo "franchises: a branch"
ok "$(GET franchise "$TB" | jq -r '.offers[0].name')" "Moonshine Co" "bob sees the brand on offer"
ok "$(CODE franchise/join "$TA" "{\"franchise\":$F,\"property\":${P[1]}}")" "409" "the owner cannot buy her own licence"
A0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A"); B0=$(PSQL "SELECT cash + bank FROM players WHERE id = $BB")
SETUP=$(PSQL "SELECT ceil(setup_cost * emp_index()) FROM business_types WHERE code = 'still'")
R=$(POST franchise/join "$TB" "{\"franchise\":$F,\"property\":${P[2]}}")
ok "$(echo "$R" | jq -r .line)" "Moonshine Co is a Moonshine Co branch now (\$20K licence, 10.0% royalty)." "bob opens a branch"
SB=$(PSQL "SELECT id FROM businesses WHERE property_id = ${P[2]}")
ok "$(PSQL "SELECT type || '/' || player_id FROM businesses WHERE id = $SB")" "still/$BB" "a still of bob's"
ok "$(( B0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $BB") ))" "$(( 20000 + SETUP ))" "bob paid the licence and the setup"
ok "$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - A0 ))" "18000" "alice got the fee less 10% tax"
ok "$(PSQL "SELECT royalty || '/' || fee_paid FROM franchise_branches WHERE business_id = $SB")" "0.1/20000" "the branch signed at 10%"
ok "$(GET franchise "$TA" | jq -r '.brands[0] | [.level, .branches] | @csv')" "1,1" "one branch: brand level 1"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = $A AND kind = 'franchise.joined'")" "1" "alice is told"

echo "franchises: royalties when business income settles"
PSQL "UPDATE businesses SET auto_sell = true, auto_restock = true, settled_at = now() - interval '2 hours' WHERE id = $SB;
      INSERT INTO staff (player_id, name, role, skill, salary, morale, assignment, assign_id) VALUES ($BB, 'Bo Test', 'worker', 80, 10, 100, 'business', $SB)" >/dev/null
A1=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
GET overview "$TB" >/dev/null
INC=$(PSQL "SELECT (report->>'revenue')::bigint FROM businesses WHERE id = $SB")
ok "$([ "${INC:-0}" -gt 0 ] && echo yes)" "yes" "bob's branch earned $INC in its settle"
ok "$(PSQL "SELECT paid FROM franchise_branches WHERE business_id = $SB")" "$(( INC / 10 ))" "10% of it paid as royalty"
ok "$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - A1 ))" "$(( INC / 10 ))" "into alice's bank"
ok "$(PSQL "SELECT bonus FROM franchise_branches WHERE business_id = $SB")" "$(( INC * 2 / 100 ))" "the branch got the level-1 brand bonus (2%)"
ok "$(PSQL "SELECT earned FROM franchises WHERE id = $F")" "$(( INC / 10 ))" "the brand's royalties counted"
# the brand owner's own still gets the bonus too
A2=$(PSQL "SELECT bank FROM players WHERE id = $A")
PSQL "SELECT emp_business_income(b, 1000) FROM businesses b WHERE id = $SA" >/dev/null
ok "$(( $(PSQL "SELECT bank FROM players WHERE id = $A") - A2 ))" "20" "alice's own still: 2% brand bonus"
ok "$(PSQL "SELECT emp_franchise_level($F)")" "1" "level from branches"
PSQL "UPDATE settings SET value = '0.25' WHERE key = 'franchise.level_branches'" >/dev/null
ok "$(PSQL "SELECT emp_franchise_level($F)")" "2" "level follows the settings (sqrt of branches / level_branches)"
PSQL "UPDATE settings SET value = '1' WHERE key = 'franchise.level_branches'" >/dev/null

echo "franchises: royalty rules"
PSQL "DELETE FROM staff WHERE player_id = $BB; UPDATE businesses SET auto_sell = false WHERE id = $SB" >/dev/null
R=$(POST franchise/update "$TA" "{\"id\":$F,\"royalty\":12}")
ok "$(echo "$R" | jq -r .line)" "Royalty 12.0%." "royalty raised"
ok "$(PSQL "SELECT royalty FROM franchise_branches WHERE business_id = $SB")" "0.1" "a raise does not bind an existing branch"
ok "$(CODE franchise/update "$TA" "{\"id\":$F,\"royalty\":8}")" "409" "royalty changes have a cooldown"
PSQL "UPDATE franchises SET royalty_at = now() - interval '2 days' WHERE id = $F" >/dev/null
ok "$(CODE franchise/update "$TA" "{\"id\":$F,\"royalty\":20}")" "400" "the upper bound holds on updates"
POST franchise/update "$TA" "{\"id\":$F,\"royalty\":5}" >/dev/null
ok "$(PSQL "SELECT royalty FROM franchise_branches WHERE business_id = $SB")" "0.05" "a cut binds every branch"
ok "$(CODE franchise/update "$TB" "{\"id\":$F,\"royalty\":6}")" "404" "only the owner changes it"

echo "franchises: arrears, dropping, leaving"
PSQL "UPDATE players SET cash = 0, bank = 0 WHERE id = $BB" >/dev/null
PSQL "SELECT emp_business_income(b, 200000) FROM businesses b WHERE id = $SB" >/dev/null
ok "$(PSQL "SELECT arrears FROM franchise_branches WHERE business_id = $SB")" "10000" "royalty bob could not pay becomes arrears"
ok "$(GET franchise "$TA" | jq -r '.brands[0].list[0].dropFree')" "true" "arrears over the limit: the owner may drop the branch for free"
A3=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
ok "$(POST franchise/drop "$TA" "{\"business\":$SB}" | jq -r .line)" "Branch dropped for \$10K in unpaid royalties." "dropped for arrears"
ok "$(PSQL "SELECT count(*) FROM franchise_branches")" "0" "no branch left"
ok "$(PSQL "SELECT count(*) FROM businesses WHERE id = $SB AND player_id = $BB")" "1" "bob keeps his still"
ok "$(PSQL "SELECT cash + bank FROM players WHERE id = $A")" "$A3" "no refund for a branch in arrears"
# convert the still back under the brand, then leave inside the minimum term
PSQL "UPDATE players SET cash = 200000 WHERE id = $BB" >/dev/null
R=$(POST franchise/join "$TB" "{\"franchise\":$F,\"business\":$SB}")
ok "$(echo "$R" | jq -r '.branches[0].business')" "$SB" "an existing still joins the brand"
ok "$(PSQL "SELECT royalty FROM franchise_branches WHERE business_id = $SB")" "0.05" "at today's royalty"
B1=$(PSQL "SELECT cash + bank FROM players WHERE id = $BB"); A4=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
ok "$(echo "$R" | jq -r '.branches[0].exitFee')" "10000" "leaving now costs half the fee"
ok "$(POST franchise/leave "$TB" "{\"business\":$SB}" | jq -r .line)" "Moonshine Co left Moonshine Co (\$10K paid: exit fee and arrears)." "bob leaves inside the term"
ok "$(( B1 - $(PSQL "SELECT cash + bank FROM players WHERE id = $BB") ))/$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - A4 ))" "10000/10000" "the exit fee goes to alice"
# after the minimum term leaving is free
POST franchise/join "$TB" "{\"franchise\":$F,\"business\":$SB}" >/dev/null
PSQL "UPDATE franchise_branches SET joined_at = now() - interval '8 days' WHERE business_id = $SB" >/dev/null
ok "$(GET franchise "$TB" | jq -r '.branches[0].exitFee')" "0" "after the term, leaving is free"
# the owner drops a branch in good standing: half the fee back
B2=$(PSQL "SELECT cash + bank FROM players WHERE id = $BB")
ok "$(POST franchise/drop "$TA" "{\"business\":$SB}" | jq -r .line)" "Branch dropped; \$10K of its fee refunded." "dropped in good standing"
ok "$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $BB") - B2 ))" "10000" "bob refunded half his fee"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE player_id = $BB AND kind = 'franchise.dropped'")" "2" "bob is told each time"
ok "$(CODE franchise/drop "$TB" "{\"business\":$SB}")" "404" "only the brand owner drops branches"

echo "franchises: closed to new branches, suspended, closed"
POST franchise/update "$TA" "{\"id\":$F,\"open\":false}" >/dev/null
ok "$(CODE franchise/join "$TB" "{\"franchise\":$F,\"business\":$SB}")" "409" "a brand not taking branches refuses"
ok "$(GET franchise "$TB" | jq '.offers | length')" "0" "and is not on offer"
POST franchise/update "$TA" "{\"id\":$F,\"open\":true}" >/dev/null
POST franchise/join "$TB" "{\"franchise\":$F,\"business\":$SB}" >/dev/null
POST business/close "$TA" "{\"id\":$SA}" >/dev/null
ok "$(GET franchise "$TA" | jq -r '.brands[0].active')" "false" "alice closed her own still: the brand is suspended"
P0=$(PSQL "SELECT paid FROM franchise_branches WHERE business_id = $SB")
PSQL "SELECT emp_business_income(b, 10000) FROM businesses b WHERE id = $SB" >/dev/null
ok "$(PSQL "SELECT paid FROM franchise_branches WHERE business_id = $SB")" "$P0" "a suspended brand collects no royalty"
ok "$(GET franchise "$TC" | jq '.offers | length')" "0" "and is not on offer"
POST business/open "$TA" "{\"type\":\"still\",\"property\":${P[0]},\"name\":\"Alice Still Two\"}" >/dev/null
ok "$(GET franchise "$TA" | jq -r '.brands[0].active')" "true" "running one again lifts it"
A5=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
ok "$(POST franchise/close "$TA" "{\"id\":$F}" | jq -r .line)" "Moonshine Co closed; \$10K refunded to its branches." "brand closed: branches refunded"
ok "$(PSQL "SELECT count(*) FROM franchises")/$(PSQL "SELECT count(*) FROM franchise_branches")" "0/0" "brand and branches gone"
ok "$(( A5 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") ))" "10000" "alice paid the refund"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname IN ('craft_recipes','craft_jobs','franchises','franchise_branches') AND c.relrowsecurity")" "4" "row level security on the new tables"
ok "$(PSQL "SELECT count(*) FROM pg_proc WHERE proname LIKE 'emp\_craft%' AND has_function_privilege('public', oid, 'EXECUTE')")" "0" "functions not executable by PUBLIC"
ok "$(grep -c 'ERROR\|panic' "$LOG")" "0" "no server errors in the log"

echo
echo "crafting: $pass passed, $fail failed"
[ "$fail" = 0 ]
