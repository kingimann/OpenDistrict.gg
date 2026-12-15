#!/usr/bin/env bash
# Crew jobs and gang wars (migrations 060 and 061): starts openwar-server on its own database, loads the small fixture,
# and checks the party's together bonus, crew jobs (party only, leader only, in person at the right kind of place,
# enough of the party there, one at a time, settled once for everyone with pay, notes and a party chat line, level
# gates), and gang wars (an organisation needed, the defender's hold, pacts, one war per area, the stake, hits in person
# with a cooldown, both sides scoring, crew points, settling: winner, influence gained and cut, the stake paid out),
# plus neighbourhood names.
# Usage: DB=openwar_test_e PORT=18094 tests/crews_wars_test.sh
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_e}
PORT=${PORT:-18094}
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
key() { echo "k$RANDOM$RANDOM$RANDOM"; }
SOC() { curl -s -XPOST "$B/api/$1" -H "$J" -H "Authorization: Bearer $2" -d "$3"; }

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
TA=$(reg alice); TB=$(reg bobby); TC=$(reg carol); TD=$(reg dave)
id() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
A=$(id alice); BB=$(id bobby); C=$(id carol); D=$(id dave)
PSQL "UPDATE players SET bank = 200000, last_seen_at = now() WHERE id IN ($A, $BB, $C, $D); UPDATE venue_kinds SET opens = 0, closes = 24" >/dev/null
# two places: a grocer and a bank, on the fixture's buildings
mapfile -t P < <(PSQL "SELECT id FROM properties ORDER BY id LIMIT 2")
PSQL "DELETE FROM venues WHERE property_id IN (${P[0]}, ${P[1]})" >/dev/null
GROCER=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'food', id, 'Test Grocer', centroid, 'test' FROM properties WHERE id = ${P[0]} RETURNING id")
BANK=$(PSQL "INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', id, 'Test Bank', centroid, 'test' FROM properties WHERE id = ${P[1]} RETURNING id")
at() { PSQL "UPDATE players SET loc = (SELECT place FROM venues WHERE id = $2), loc_at = now(), last_seen_at = now() WHERE id = $1" >/dev/null; }
away() { PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.39, 43.641), 4326), loc_at = now(), last_seen_at = now() WHERE id = $1" >/dev/null; }

echo "the party and its together bonus (060)"
SOC friends/request "$TA" "{\"key\":\"$(key)\",\"name\":\"bobby\"}" >/dev/null
SOC friends/accept "$TB" "{\"key\":\"$(key)\",\"id\":$A}" >/dev/null
ok "$(CODE crew/start "$TA" '{"job":"night_restock"}')" "409" "no party: no crew job"
SOC party/create "$TA" "{\"key\":\"$(key)\"}" >/dev/null
SOC party/invite "$TA" "{\"key\":\"$(key)\",\"id\":$BB}" >/dev/null
PID=$(PSQL "SELECT party_id FROM party_members WHERE player_id = $A")
SOC party/accept "$TB" "{\"key\":\"$(key)\",\"party\":$PID}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM party_members WHERE party_id = $PID")" "2" "alice and bobby are a party"
at "$A" "$GROCER"; away "$BB"
ok "$(SOC party/status "$TA" '{}' | jq -c '[.bonus.nearby, .bonus.reward]')" "[0,0]" "apart: no bonus"
at "$BB" "$GROCER"
ok "$(SOC party/status "$TA" '{}' | jq -c '[.bonus.nearby, .bonus.reward, .bonus.success]')" "[1,0.1,0.05]" "together: +10% pay, +5% success"
ok "$(PSQL "SELECT emp_mod($A, 'activity.reward')::numeric(4,2) || '/' || emp_mod($A, 'activity.success')::numeric(4,2)")" "0.10/0.05" "it is an empire modifier"
ok "$(PSQL "SELECT emp_mod($A, 'bank.rate')")" "0" "and only for jobs"
PSQL "UPDATE players SET last_seen_at = now() - interval '1 hour' WHERE id = $BB" >/dev/null
ok "$(PSQL "SELECT party_nearby($A)")" "0" "a member who is offline does not count"
at "$BB" "$GROCER"

echo "crew jobs (061)"
V=$(GET crew "$TA")
ok "$(echo "$V" | jq -c '[.party, .leader, .size, (.jobs | length)]')" "[true,true,2,6]" "six crew jobs for a party of two"
ok "$(echo "$V" | jq -c '.jobs[] | select(.code == "night_restock") | [.here, .present, .levelOk]')" '["Test Grocer",2,true]' "at the grocer, both of them there"
ok "$(echo "$V" | jq -r '.jobs[] | select(.code == "moving_crew") | .here')" "null" "a job board job is not here"
ok "$(CODE crew/start "$TB" '{"job":"night_restock"}')" "403" "only the leader starts one"
ok "$(CODE crew/start "$TA" '{"job":"moving_crew"}')" "403" "not at the right kind of place"
ok "$(CODE crew/start "$TA" '{"job":"stick_up"}')" "403" "a crime needs a higher level"
ok "$(CODE crew/start "$TA" '{"job":"nope"}')" "404" "an unknown job"
away "$BB"
ok "$(POST crew/start "$TA" '{"job":"night_restock"}' | jq -r .error)" "Night restock needs 2 of the party here (within 60 m); 1 is" "not enough of the party there"
at "$BB" "$GROCER"
E0=$(PSQL "SELECT round(energy_now($BB))")
R=$(POST crew/start "$TA" '{"job":"night_restock"}')
ok "$(echo "$R" | jq -r .line)" "Night restock started with 2 of you." "started with both"
ok "$(echo "$R" | jq -c '[.run.status, .run.members]')" '["running",["alice","bobby"]]' "running, both in it"
ok "$(( E0 - $(PSQL "SELECT round(energy_now($BB))") ))" "10" "it took bobby's energy too"
ok "$(CODE crew/start "$TA" '{"job":"night_restock"}')" "409" "one crew job at a time"
ok "$(PSQL "SELECT body FROM party_chat WHERE party_id = $PID ORDER BY id DESC LIMIT 1")" "Night restock started at Test Grocer with alice, bobby. Back in 12 min." "the party chat says so"
CB=$(PSQL "SELECT cash FROM players WHERE id = $BB")
SOC party/status "$TB" '{}' >/dev/null
ok "$(PSQL "SELECT status FROM crew_runs")" "running" "not settled before it ends"
PSQL "UPDATE crew_runs SET ends_at = now() - interval '1 second'" >/dev/null
SOC party/status "$TB" '{}' >/dev/null
ok "$(PSQL "SELECT status IN ('success', 'failed') FROM crew_runs")" "t" "settled when a member looks"
GOT=$(( $(PSQL "SELECT cash FROM players WHERE id = $BB") - CB ))
ok "$([ "$GOT" -gt 0 ] && echo paid)" "paid" "bobby was paid in cash ($GOT)"
ok "$(PSQL "SELECT count(DISTINCT (m->>'pay')) FROM crew_runs, jsonb_array_elements(result->'members') m")" "1" "both made the same"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE kind = 'crew' AND player_id IN ($A, $BB)")" "2" "each got a note"
ok "$(PSQL "SELECT body LIKE 'Night restock%' FROM party_chat WHERE party_id = $PID ORDER BY id DESC LIMIT 1")" "t" "and the chat has the result"
GET crew "$TA" >/dev/null; SOC party/status "$TA" '{}' >/dev/null
ok "$(PSQL "SELECT count(*) FROM crew_runs WHERE settled_at IS NOT NULL")/$(( $(PSQL "SELECT cash FROM players WHERE id = $BB") - CB ))" "1/$GOT" "settled once only"
ok "$(GET crew "$TA" | jq -r '.last.result.ok | type')" "boolean" "the result shows for a while"
# a crime crew: heat on everyone
PSQL "UPDATE players SET level = 5, energy = 100, energy_at = now() WHERE id IN ($A, $BB)" >/dev/null
N0=$(PSQL "SELECT round(notoriety) FROM players WHERE id = $BB")
POST crew/start "$TA" '{"job":"stick_up"}' >/dev/null
PSQL "UPDATE crew_runs SET ends_at = now() - interval '1 second' WHERE status = 'running'" >/dev/null
GET crew "$TB" >/dev/null
ok "$([ "$(PSQL "SELECT round(notoriety) FROM players WHERE id = $BB")" -gt "$N0" ] && echo hot)" "hot" "a crime crew job brings heat"

echo "gang wars (061)"
PSQL "UPDATE players SET jailed_until = NULL WHERE id IN ($A, $BB)" >/dev/null
ok "$(POST org/create "$TA" "{\"name\":\"Grocer Kings\",\"tag\":\"GRK\"}" | jq -r .line)" "Grocer Kings [GRK] is founded." "alice founds an organisation"
POST org/create "$TC" "{\"name\":\"Carol Crew\",\"tag\":\"CRL\"}" >/dev/null
OA=$(PSQL "SELECT id FROM orgs WHERE tag = 'GRK'"); OC=$(PSQL "SELECT id FROM orgs WHERE tag = 'CRL'")
HOOD=$(PSQL "SELECT emp_where($A)->>'hood'")
ok "$([ -n "$HOOD" ] && echo yes)" "yes" "alice stands in a neighbourhood"
ok "$(PSQL "SELECT area_name('$HOOD') ~ '^[A-Z][a-z]+ [A-Z][a-z]+$' AND area_name('$HOOD') = area_name('$HOOD')")" "t" "it has a made-up name, the same every time"
ok "$(GET territory "$TA" | jq -r '.here.hoodName')" "$(PSQL "SELECT area_name('$HOOD')")" "the turf screen names it"
W=$(GET wars "$TA")
ok "$(echo "$W" | jq -c '[.org.tag, .canDeclare, (.targets | length), .stake]')" '["GRK",true,0,2000]' "no other gang holds anything here yet"
ok "$(CODE wars/declare "$TA" "{\"org\":$OC}")" "409" "nothing of theirs to fight over"
PSQL "INSERT INTO influence (player_id, area, points) VALUES ($C, '$HOOD', 50)" >/dev/null
ok "$(GET wars "$TA" | jq -c '[.targets[0].tag, .targets[0].points, .targets[0].pact]')" '["CRL",50.0,false]' "carol's gang has a hold here"
ok "$(CODE wars/declare "$TD" "{\"org\":$OC}")" "409" "no organisation, no war"
ok "$(CODE wars/declare "$TA" "{\"org\":$OA}")" "400" "not on yourself"
PSQL "INSERT INTO org_pacts (kind, org_a, org_b, status, expires_at) VALUES ('nap', $OA, $OC, 'active', now() + interval '1 day')" >/dev/null
ok "$(POST wars/declare "$TA" "{\"org\":$OC}" | jq -r .error)" "you have a pact with them: break it first" "a pact stops a war"
PSQL "DELETE FROM org_pacts" >/dev/null
M0=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
ok "$(POST wars/declare "$TA" "{\"org\":$OC}" | jq -r .line)" "War declared over $(PSQL "SELECT area_name('$HOOD')"). Stake: \$2000." "alice declares war"
ok "$(( M0 - $(PSQL "SELECT cash + bank FROM players WHERE id = $A") ))" "2000" "the stake is paid"
ok "$(CODE wars/declare "$TA" "{\"org\":$OC}")" "409" "one war per neighbourhood"
ok "$(PSQL "SELECT count(*) FROM org_rivals WHERE org_id = $OA AND rival_id = $OC")" "1" "they are rivals now"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE kind = 'war' AND player_id IN ($A, $C)")" "2" "both gangs are told"
WAR=$(PSQL "SELECT id FROM gang_wars")
R=$(POST wars/hit "$TA" "{\"war\":$WAR}")
ok "$(echo "$R" | jq -r '.line | startswith("You hit them for")')" "true" "alice hits"
ok "$(echo "$R" | jq -r '.wars[0].attacker.points > 0')" "true" "the attackers score"
ok "$(CODE wars/hit "$TA" "{\"war\":$WAR}")" "429" "a cooldown between hits"
away "$C"
ok "$(POST wars/hit "$TC" "{\"war\":$WAR}" | jq -r '.error | startswith("go to ")')" "true" "carol must be there to fight"
at "$C" "$GROCER"
ok "$(POST wars/hit "$TC" "{\"war\":$WAR}" | jq -r '.wars[0].defender.points > 0')" "true" "the defenders score"
ok "$(CODE wars/hit "$TD" "{\"war\":$WAR}")" "404" "an outsider cannot fight"
ok "$(PSQL "SELECT war_score($A, '$HOOD', 500, 'crew')")" "t" "a crew job there scores for the gang"
ok "$(PSQL "SELECT attacker_pts > defender_pts FROM gang_wars")" "t" "the attackers lead"
IA=$(PSQL "SELECT coalesce(round(emp_infl_now(points, updated_at)), 0) FROM influence WHERE player_id = $A AND area = '$HOOD'")
M1=$(PSQL "SELECT cash + bank FROM players WHERE id = $A")
PSQL "UPDATE gang_wars SET ends_at = now() - interval '1 second'" >/dev/null
W=$(GET wars "$TA")
ok "$(echo "$W" | jq -c '[(.wars | length), .past[0].winner == .org.id]')" "[0,true]" "the war is over: alice's gang won"
ok "$(( $(PSQL "SELECT round(emp_infl_now(points, updated_at)) FROM influence WHERE player_id = $A AND area = '$HOOD'") > IA ))" "1" "the winner gained influence there"
ok "$(PSQL "SELECT round(emp_infl_now(points, updated_at)) < 25 FROM influence WHERE player_id = $C AND area = '$HOOD'")" "t" "the loser lost most of theirs"
ok "$(( $(PSQL "SELECT cash + bank FROM players WHERE id = $A") - M1 ))" "2000" "the stake came back to the winner"
ok "$(CODE wars/declare "$TA" "{\"org\":$OC}")" "409" "not again so soon"
ok "$(PSQL "SELECT count(*) FROM emp_notes WHERE kind = 'war' AND player_id IN ($A, $C)")" "4" "both told how it ended"

echo "housekeeping"
ok "$(PSQL "SELECT count(*) FROM settings WHERE key LIKE 'crew.%' OR key LIKE 'war.%' OR key LIKE 'party.bonus%'")" "25" "the numbers are settings"
ok "$(PSQL "SELECT count(*) FROM pg_proc WHERE (proname LIKE 'crew\_%' OR proname LIKE 'war\_%' OR proname LIKE 'party\_bonus%' OR proname = 'party_nearby') AND has_function_privilege('public', oid, 'EXECUTE')")" "0" "functions not executable by PUBLIC"
ok "$(PSQL "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'openwar' AND c.relname IN ('crew_jobs','crew_runs','gang_wars','war_hits') AND c.relrowsecurity")" "4" "row level security on the new tables"
ok "$(grep -c 'ERROR\|panic' "$LOG")" "0" "no server errors in the log"

echo
echo "crews and wars: $pass passed, $fail failed"
[ "$fail" = 0 ]
