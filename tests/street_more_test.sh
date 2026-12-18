#!/usr/bin/env bash
# More ways to deal with people and the police, and smarter police (070): ask for a number (a text), sell something,
# threaten, ask about the police; to an officer: am I in trouble, turn yourself in, report another player's crime,
# inform on a gang; a patrol spotting a wanted player.
# Usage: DB=openwar_test_d PORT=18097 tests/street_more_test.sh
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_test_d}
PORT=${PORT:-18097}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=100 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null   # no starter phone (069): these start from no phone
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done


reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
TOK=$(reg streetwise); SA="Authorization: Bearer $TOK"
P=$(PSQL "SELECT id FROM players WHERE username = 'streetwise'")
PSQL "UPDATE players SET cash = 1000 WHERE id = $P; UPDATE settings SET value = '0' WHERE key = 'street.ped_cooldown_s'" >/dev/null
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$SA" -d '{"lon":-79.3852,"lat":43.6498}'
TILE=$(python3 -c "
import math
lon,lat=-79.3850,43.6498; n=2**17
print(f'{int((lon+180)/360*n)}/{int((1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n)}')")
WIN=$(python3 -c "import time; print(int(time.time() // 30))")
act() { curl -sS -XPOST $B/api/street/act -H "$J" -H "${3:-$SA}" -d "{\"ped\":\"$TILE/$1\",\"at\":[-79.3850,43.6498],\"name\":\"Ada Branby\",$2}"; }
# People's moods are the server's now (108: street_mood_of, from the id and the time; what the page says is ignored):
# a person in one of these moods, "window/number", the $2-th found (0 first), from this window and the last few.
pick() { PSQL "SELECT w || '/' || i FROM generate_series(0, 15) d, LATERAL (SELECT $WIN - d AS w) x, generate_series(0, 40) i
               WHERE street_mood_of('$TILE/' || w || '/' || i) = ANY (string_to_array('$1', ',')) ORDER BY d, i OFFSET ${2:-0} LIMIT 1"; }
CALM=happy,busy,tired
P_NUM=$(pick $CALM 0); P_SELL=$(pick $CALM 1); P_ASK=$(pick $CALM 2); P_ANGRY=$(pick angry 0); P_SCARED=$(pick scared,drunk 0); P_ANGRY2=$(pick angry 1)
# an officer: the server says where they are (108: street_is_officer); here, in every tile and window
PSQL "UPDATE settings SET value = '1' WHERE key = 'street.police_share'" >/dev/null
COP=$WIN/p0

echo "a number"
ok "$(act $P_NUM '"mood":"happy","action":"number"' | jq -r .line)" "My number? We've only just met." "a stranger does not give it"
act $P_NUM '"mood":"happy","action":"compliment"' >/dev/null; act $P_NUM '"mood":"happy","action":"compliment"' >/dev/null
R=$(act $P_NUM '"mood":"happy","action":"number"')
ok "$(echo "$R" | jq -r '.line | test("^Sure, it.s 555-[0-9]{4}")')" "true" "someone who likes you gives it"
ok "$(PSQL "SELECT count(*) FROM phone_texts WHERE player_id = $P AND who LIKE 'ped:%' AND body LIKE 'Hey, it''s ' || street_name_of('$TILE/$P_NUM') || '%'")" "1" "and texts you, so they are in your phone (under the name the server gives them)"
ok "$(act $P_NUM '"mood":"happy","action":"number"' | jq -r .line)" "You've already got it. Text me!" "once"

echo "selling"
INV=$(PSQL "SELECT inv_player($P)")
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'cap', 1)" >/dev/null
ok "$(act $P_ANGRY '"mood":"angry","action":"sell","slot":0' | jq -r .line)" "I'm not buying anything from you." "not to someone angry"
R=$(act $P_SELL '"mood":"busy","action":"sell","slot":0')
ok "$(echo "$R" | jq -c '[.sold, (.price > 0), (.line | test("Cap for"))]')" '["cap",true,true]' "a cap sold to a passer-by"
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $INV AND kind = 'cap'")" "0" "it is gone from your pockets"
ok "$(PSQL "SELECT amount FROM ledger WHERE player_id = $P AND kind = 'street_sale'")" "$(echo "$R" | jq .price)" "paid, on the ledger"
ok "$(act $P_SELL '"mood":"busy","action":"sell","slot":0' | jq -r .line)" "I already bought something off you today." "once a day per person"
ok "$(act $P_ASK '"mood":"busy","action":"sell","slot":5' | jq -r .error)" "sell what? pick something from your pockets" "nothing there"

echo "asking about the police"
ok "$(act $P_ASK '"mood":"happy","action":"ask_police"' | jq -r .line)" "No cops round here right now." "none about"

echo "threatening"
PSQL "UPDATE settings SET value = '0' WHERE key = 'street.threat_call'" >/dev/null
C0=$(PSQL "SELECT cash FROM players WHERE id = $P")
R=$(act $P_SCARED '"mood":"scared","action":"threaten"')
ok "$(echo "$R" | jq -r '.line | test("^Okay, okay! Take it!")')" "true" "someone scared hands it over"
ok "$(( $(PSQL "SELECT cash FROM players WHERE id = $P") > C0 ))" "1" "you have more cash"
ok "$(PSQL "SELECT notoriety > 0 FROM players WHERE id = $P")" "t" "and a name for it (notoriety)"
ok "$(act $P_ANGRY2 '"mood":"angry","action":"threaten"' | jq -r .error)" "lie low a little before the next one" "the crime cooldown"
PSQL "UPDATE players SET street_threat_at = NULL WHERE id = $P" >/dev/null
R=$(act $P_ANGRY2 '"mood":"angry","action":"threaten"')
ok "$(echo "$R" | jq -c '[(.line | test("report someone")), .wanted]')" '[true,1]' "someone angry calls the police: a wanted star"
ok "$(PSQL "SELECT reason FROM police_reports WHERE player_id = $P AND settled_at IS NULL")" "threaten" "and a report"

echo "officers"
OFF=$(reg goodcitizen); OA="Authorization: Bearer $OFF"
O=$(PSQL "SELECT id FROM players WHERE username = 'goodcitizen'")
curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "$OA" -d '{"lon":-79.3852,"lat":43.6498}'
ok "$(act $P_ASK '"mood":"busy","action":"record"' "$OA" | jq -r .error)" "ask a police officer" "only officers answer for the law"
ok "$(act $COP '"as":"police","action":"threaten"' "$OA" | jq -r .error)" "an officer will not do that" "and they do not take threats"
ok "$(act $COP '"as":"police","action":"record"' "$OA" | jq -r .line)" "Clean as a whistle. Have a good day." "a clean record"
R=$(act $COP '"as":"police","action":"report"' "$OA")
ok "$(echo "$R" | jq -r '.line | test("We.re on our way")')" "true" "report the threat you saw: a reward"
ok "$(PSQL "SELECT count(*) FROM street_witnesses WHERE player_id = $O")" "1" "recorded"
ok "$(act $COP '"as":"police","action":"report"' "$OA" | jq -r .line)" "Report what? Nothing's been called in round here." "once per crime"
ok "$(act $COP '"as":"police","action":"report"' | jq -r .line)" "Report what? Nothing's been called in round here." "not your own crime"
PSQL "UPDATE police_reports SET settled_at = now() WHERE player_id = $P; UPDATE police_units SET state = 'done' WHERE player_id = $P; UPDATE players SET wanted = 1, wanted_at = now() WHERE id = $P" >/dev/null
R=$(act $COP '"as":"police","action":"surrender"')
ok "$(echo "$R" | jq -c '[(.line | test("fine")), .wanted]')" '[true,0]' "turn yourself in: a smaller fine, the slate clean"
PSQL "UPDATE players SET wanted = 3, wanted_at = now() WHERE id = $P" >/dev/null
R=$(act $COP '"as":"police","action":"surrender"')
ok "$(PSQL "SELECT round(extract(epoch FROM jailed_until - now()) / 60) FROM players WHERE id = $P")" "8" "at three stars: jail, half the 16 minutes"
PSQL "UPDATE players SET jailed_until = NULL WHERE id = $P" >/dev/null
ok "$(act $COP '"as":"police","action":"tip"' "$OA" | jq -r .line)" "A gang? Round here? Not that I know of." "no gang turf here: nothing to tell"

echo "a patrol spots a wanted player"
PSQL "UPDATE players SET wanted = 2, wanted_at = now(), police_spot_at = now() - interval '5 minutes' WHERE id = $P; UPDATE settings SET value = '0.9' WHERE key = 'police.spot_per_min'" >/dev/null
R=$(curl -s $B/api/street/status -H "$SA")
ok "$(PSQL "SELECT reason FROM police_reports WHERE player_id = $P AND settled_at IS NULL")" "patrol" "spotted on the street: a report, with officers sent"
ok "$(PSQL "SELECT count(*) > 0 FROM police_units WHERE player_id = $P AND state = 'responding'")" "t" "officers on their way"
PSQL "UPDATE police_reports SET settled_at = now() WHERE player_id = $P; UPDATE police_units SET state = 'done' WHERE player_id = $P; UPDATE players SET police_spot_at = now() - interval '5 minutes', loc = (SELECT centroid FROM properties WHERE id = 2) WHERE id = $P" >/dev/null
curl -s -o /dev/null $B/api/street/status -H "$SA"
ok "$(PSQL "SELECT count(*) FROM police_reports WHERE player_id = $P AND settled_at IS NULL")" "0" "not inside a building"
PSQL "UPDATE players SET wanted = 0 WHERE id = $P; UPDATE settings SET value = '0.08' WHERE key = 'police.spot_per_min'" >/dev/null

echo
echo "street more: $pass passed, $fail failed"
[ "$fail" = 0 ]
