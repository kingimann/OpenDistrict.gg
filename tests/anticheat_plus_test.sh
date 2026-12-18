#!/usr/bin/env bash
# The server's final say (server/migrations/108_server_authority.sql) and the anti-cheat's new eyes and hands
# (109_anticheat_detect.sql), through the API the page uses (the OkayScript server) and, for the game server's part,
# the Deno game server:
#   * every hole is closed: the push mini-games are gone; a person's mood, name and whether they are police are the
#     server's (a forged mood, name or {as: "police"} changes nothing); made-up people are capped; the same person is
#     not threatened twice; a walk's finds follow its length and a day's finds are capped; a fight's result is the
#     game server's replay (a forged "won" is refused), and its facts are the server's; presence tokens tell real
#     players from impostors;
#   * every detector fires on a scripted cheater and stays quiet on a scripted ordinary player;
#   * the automatic actions (the review queue, a freeze of earnings) are logged as the system and never ban for good;
#   * an ordinary session scores low.
# Usage: DB=openwar_acx PORT=19701 GS_PORT=19711 DENO=deno tests/anticheat_plus_test.sh   (the database is dropped)
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_acx}
PORT=${PORT:-19701}
GS_PORT=${GS_PORT:-19711}
DENO=${DENO:-deno}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT OPENWAR_DB_HOST=${OPENWAR_DB_HOST:-127.0.0.1} \
       OPENWAR_DB_TLS=${OPENWAR_DB_TLS:-disable} OPENWAR_DB_USER=${OPENWAR_DB_USER:-openwar} \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=1000 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
GSB=http://127.0.0.1:$GS_PORT
J='Content-Type: application/json'
SECRET=local-test-secret
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }

PSQL "DROP SCHEMA IF EXISTS openwar CASCADE" 2>/dev/null
./build/openwar-server migrate >/dev/null || { echo "migrate failed"; exit 1; }
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier';
      UPDATE settings SET value = encode(sha256(convert_to('$SECRET', 'UTF8')), 'hex') WHERE key = 'gameserver.secret_sha256';
      UPDATE settings SET value = '0' WHERE key = 'street.ped_cooldown_s';
      UPDATE settings SET value = '1000' WHERE key = 'limits.player_per_minute'" >/dev/null
IMP="env OPENWAR_DB_PORT=5432 OPENWAR_DB_USER=openwar OPENWAR_DB_PASSWORD=$CHECK_PASSWORD ./build/openwar-import"
$IMP region test-city "Test City" CA -79.40 43.64 -79.37 43.66 >/dev/null
$IMP load test-city tests/fixtures/overpass_small.json >/dev/null
LOG=$(mktemp); GSLOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
GS=""
trap 'kill $SERVER $GS 2>/dev/null; [ -n "${KEEP_LOGS:-}" ] && cp "$LOG" /tmp/ac_api.log && cp "$GSLOG" /tmp/ac_gs.log; rm -f "$LOG" "$GSLOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
pid() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
post() { curl -s -XPOST "$B$1" -H "$J" -H "Authorization: Bearer $2" -d "${3:-{\}}"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B$1" -H "$J" -H "Authorization: Bearer $2" -d "${3:-{\}}"; }
place() { curl -s -o /dev/null -XPOST $B/api/travel/place -H "$J" -H "Authorization: Bearer $1" -d '{"lon":-79.3852,"lat":43.6498}'; }
risk() { PSQL "SELECT round(ac_risk_now($1)::numeric, 1)"; }
kinds() { PSQL "SELECT coalesce(string_agg(DISTINCT kind, ',' ORDER BY kind), '') FROM ac_evidence WHERE player_id = $1"; }
TILE=$(python3 -c "
import math
lon,lat=-79.3850,43.6498; n=2**17
print(f'{int((lon+180)/360*n)}/{int((1-math.log(math.tan(math.radians(lat))+1/math.cos(math.radians(lat)))/math.pi)/2*n)}')")
WIN() { python3 -c "import time; print(int(time.time() // 30))"; }
# a person on the street: ped $1 (after the tile), the rest of the body $2, token $3
act() { curl -sS -XPOST $B/api/street/act -H "$J" -H "Authorization: Bearer $3" -d "{\"ped\":\"$TILE/$1\",\"at\":[-79.3850,43.6498],$2}"; }
look() { curl -sS -XPOST $B/api/street/look -H "$J" -H "Authorization: Bearer $3" -d "{\"ped\":\"$TILE/$1\",\"at\":[-79.3850,43.6498]${2:+,$2}}"; }

echo "1. the push mini-games are gone"
TA=$(reg pusher1); A=$(pid pusher1)
ok "$(code /api/empire/activities/push "$TA" '{"score":1}')" "410" "a job's push answers 410 (gone)"
ok "$(code /api/train/push "$TA" '{"score":1}')" "410" "a training push answers 410 (gone)"
ok "$(grep -rl "activities/push\|train/push" client/src | wc -l | tr -d ' ')" "0" "no page calls them"

echo "2. people on the street are the server's"
TS=$(reg streeter1); S=$(pid streeter1); place "$TS"
PSQL "UPDATE players SET cash = 1000 WHERE id = $S; UPDATE settings SET value = '0' WHERE key = 'street.threat_call'" >/dev/null
W=$(WIN)
# the page's word on mood and name is thrown away
R=$(look "$W/3" '"name":"Fake Name","mood":"scared"' "$TS")
ok "$(echo "$R" | jq -r .contact.mood)" "$(PSQL "SELECT street_mood_of('$TILE/$W/3')")" "a person's mood is the server's, whatever the page says"
ok "$(echo "$R" | jq -r .contact.name)" "$(PSQL "SELECT street_name_of('$TILE/$W/3')")" "and their name"
# the page draws the same people the server knows (client/dist/street.js against street_name_of, street_mood_of, street_is_officer)
NOW=$(date +%s%3N); node tests/street_identity.mjs $NOW 2>/dev/null > /tmp/ac_peds.$$.jsonl
SAME=$(PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" <<EOF | tail -1
CREATE TEMP TABLE pj (j jsonb);
\copy pj FROM '/tmp/ac_peds.$$.jsonl'
SELECT count(*) > 50 AND count(*) = count(*) FILTER (WHERE street_name_of(j->>'id') = j->>'name' AND (j->>'kind' <> 'walker' OR street_mood_of(j->>'id') = j->>'mood')
       AND (j->>'kind' = 'police') = street_is_officer(j->>'id')) FROM pj;
EOF
)
rm -f /tmp/ac_peds.$$.jsonl
ok "$SAME" "t" "the page and the server draw the same names, moods and officers for every person"
# a threat: someone the server says is not scared or drunk does not hand over cash, whatever the page claims
P=""; for i in $(seq 0 40); do m=$(PSQL "SELECT street_mood_of('$TILE/$W/$i')"); [ "$m" = "busy" ] || [ "$m" = "happy" ] && { P=$i; break; }; done
C0=$(PSQL "SELECT cash FROM players WHERE id = $S")
R=$(act "$W/$P" '"mood":"scared","action":"threaten"' "$TS")
ok "$(echo "$R" | jq -r '.line | test("Take it")')" "false" "a forged 'scared' gets no cash from someone who is not ($(PSQL "SELECT street_mood_of('$TILE/$W/$P')"))"
ok "$(PSQL "SELECT cash FROM players WHERE id = $S")" "$C0" "no cash came in"
PSQL "UPDATE players SET street_threat_at = NULL WHERE id = $S" >/dev/null
ok "$(act "$W/$P" '"action":"threaten"' "$TS" | jq -r .error)" "they will not fall for that twice: leave them be" "the same person is not threatened again (street.threat_ped_h)"
# police: {as: "police"} is ignored; an officer is only where the server puts one
ok "$(act "$W/5" '"as":"police","action":"record"' "$TS" | jq -r .error)" "ask a police officer" "a forged {as: police} on a passer-by is refused"
PSQL "UPDATE settings SET value = '0' WHERE key = 'street.police_share'" >/dev/null
ok "$(act "$W/p0" '"action":"record"' "$TS" | jq -r .error)" "there is no officer there" "an officer's id where there is none: refused"
PSQL "UPDATE settings SET value = '1' WHERE key = 'street.police_share'" >/dev/null
ok "$(act "$W/p0" '"action":"record"' "$TS" | jq -r .line)" "Clean as a whistle. Have a good day." "an officer the server knows is there answers"
ok "$(act "$W/p0" '"action":"threaten"' "$TS" | jq -r .error)" "an officer will not do that" "and is still an officer"
PSQL "UPDATE settings SET value = '0.0233' WHERE key = 'street.police_share'" >/dev/null
# made-up people
ok "$(act "$W/41" '"action":"talk"' "$TS" | jq -r .error)" "who is that?" "a passer-by numbered past street.max_ped_index: refused"
ok "$(act "$W/g7" '"action":"talk"' "$TS" | jq -r .error)" "who is that?" "a gang member past a group's size: refused"
TL=$(reg talker1); L=$(pid talker1); place "$TL"
PSQL "UPDATE settings SET value = '3' WHERE key = 'street.peds_per_window'" >/dev/null
for i in 10 11 12; do act "$W/$i" '"action":"talk"' "$TL" >/dev/null; done
ok "$(act "$W/13" '"action":"talk"' "$TL" | jq -r .error)" "people round here have had enough of you for now: give it a while" "a fourth new person in the window: refused"
ok "$(act "$W/10" '"action":"talk"' "$TL" | jq -r '.error // "ok"')" "ok" "someone already met in the window is fine"
ok "$(look "$W/14" '' "$TL" | jq -r '.error // "ok"')" "ok" "looking at someone is free"
PSQL "UPDATE settings SET value = '40' WHERE key = 'street.peds_per_window'" >/dev/null

echo "3. finds on a walk"
TW=$(reg walker1); WP=$(pid walker1); place "$TW"
trip() { PSQL "UPDATE trips SET status = 'cancelled' WHERE player_id = $WP AND status = 'moving';
        INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, idem_key)
        SELECT $WP, 'walk', ST_SetSRID(ST_MakeLine(ST_MakePoint(-79.3870, 43.6498), ST_MakePoint(-79.3800, 43.6498)), 4326), $1,
          ST_SetSRID(ST_MakePoint(-79.3870, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3800, 43.6498), 4326), 'There',
          now() - make_interval(secs => 600), now() + interval '60 seconds', 'w' || floor(random() * 1e9) RETURNING id"; }
evn() { PSQL "SELECT jsonb_array_length(walk_events(t)) FROM trips t WHERE id = $1"; }
ok "$(evn "$(trip 80)")" "0" "an 80 m walk has no finds (it had 3)"
ok "$(evn "$(trip 300)")" "2" "300 m: 2 (walk.events_per_km)"
ok "$(( $(evn "$(trip 900)") >= 3 ))" "1" "900 m: at least walk.events_min"
T=$(trip 1500)
PSQL "UPDATE settings SET value = '1' WHERE key = 'walk.daily_claims'" >/dev/null
IDX=$(PSQL "SELECT string_agg(x->>'i', ' ') FROM trips t, jsonb_array_elements(walk_events(t)) x WHERE t.id = $T AND x->>'kind' IN ('coin', 'cash', 'wallet', 'tourist', 'dog')")
set -- $IDX
if [ $# -ge 2 ]; then
  ok "$(post /api/travel/claim "$TW" "{\"trip\":$T,\"i\":$1}" | jq -r '.error // "ok"')" "ok" "the first find of the day"
  ok "$(post /api/travel/claim "$TW" "{\"trip\":$T,\"i\":$2}" | jq -r .error)" "you have found plenty today: the streets have nothing more for you until tomorrow" "past walk.daily_claims: refused"
else echo "  (skip: no two paying finds on this walk)"; fi
PSQL "UPDATE settings SET value = '40' WHERE key = 'walk.daily_claims'" >/dev/null

echo "4. fights: the server's facts, and only the game server says who won"
TF=$(reg fighter1); F=$(pid fighter1)
PSQL "UPDATE players SET cash = 2000 WHERE id = $F" >/dev/null
fight() { post /api/empire/fight "$TF" "$1"; }
R=$(fight '{"action":"start","opponent":"Thug","key":"thug","mode":"duel","layout":2}')
FID=$(echo "$R" | jq .fight)
ok "$(echo "$R" | jq -c '[(.setup.seed > 0), .setup.mode, .setup.layout, .setup.opponent, (.setup.me.stats | keys), (.setup.me.name == "fighter1")]')" \
   '[true,"duel",2,"thug",["agility","defense","endurance","stamina","strength"],true]' "a fight starts from the server's facts: a seed, the player's own stats"
ok "$(PSQL "SELECT seed = ($(echo "$R" | jq .setup.seed)) FROM fights WHERE id = $FID")" "t" "kept with the fight"
ok "$(fight "{\"action\":\"end\",\"fight\":$FID,\"result\":\"won\"}" | jq -r .error)" "nobody wins a fight that fast" "a win sooner than fight.min_won_s: refused"
PSQL "UPDATE fights SET started_at = now() - interval '1 minute' WHERE id = $FID; UPDATE settings SET value = '1' WHERE key = 'fight.server_authoritative'" >/dev/null
ok "$(fight "{\"action\":\"end\",\"fight\":$FID,\"result\":\"won\",\"blows\":9}" | jq -r .error)" "the game server decides who won: play money fights through it" "server-authoritative: a player's own 'won' is refused"
ok "$(fight "{\"action\":\"gs_setup\",\"fight\":$FID,\"gs\":\"wrong\"}" | jq -r .error)" "only the game server can do that" "gs_setup needs the secret"
ok "$(fight "{\"action\":\"gs_setup\",\"fight\":$FID,\"gs\":\"$SECRET\"}" | jq -r '.setup.seed > 0')" "true" "the game server reads the facts"
ok "$(fight "{\"action\":\"end\",\"fight\":$FID,\"result\":\"lost\",\"actions\":[]}" | jq -r .result)" "lost" "a loss is still the player's to say"
ok "$(PSQL "SELECT status || ' ' || settled_by FROM fights WHERE id = $FID")" "lost player" "recorded as settled by the player"

echo "5. presence tokens"
PT=$(post /api/ac/presence "$TS" | jq -r .token)
CHK() { post /api/ac/presence_check "$TL" "{\"tokens\":[\"$1\"]}" | jq -c '.checked[0] | [.ok, .id, .name]'; }
ok "$(CHK "$PT")" "[true,\"p$S\",\"streeter1\"]" "a real token: good, whose it is, and their name"
FORGED=$(echo "$PT" | awk -F. '{print $1"."'$L'"."$3"."$4}')
ok "$(CHK "$FORGED")" "[false,null,null]" "the same signature on someone else's id: not good"
EXP=$(echo "$PT" | awk -F. '{print $1"."$2"."($3+60)"."$4}')
ok "$(CHK "$EXP")" "[false,null,null]" "a longer expiry with the old signature: not good"
OLDEXP=$(( $(date +%s) - 10 )); OLDSIG=$(PSQL "SELECT ac_presence_sig($S, $OLDEXP)")
ok "$(CHK "v1.$S.$OLDEXP.$OLDSIG")" "[false,null,null]" "an expired token: not good"
ok "$(code /api/ac/presence_check "" '{"tokens":[]}')" "401" "signed-in players only"

echo "6. devices"
TD1=$(reg device1); D1=$(pid device1); TD2=$(reg device2); D2=$(pid device2)
DEV=$(echo -n "browser-id-123" | sha256sum | cut -d' ' -f1); FP=$(echo -n "fp" | sha256sum | cut -d' ' -f1)
post /api/ac/device "$TD1" "{\"d\":\"$DEV\",\"f\":\"$FP\"}" >/dev/null; post /api/ac/device "$TD2" "{\"d\":\"$DEV\",\"f\":\"$FP\"}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_devices WHERE player_id IN ($D1, $D2)")" "4" "each browser kept as two hashes"
ok "$(PSQL "SELECT count(*) FROM ac_devices WHERE hash IN ('$DEV', '$FP')")" "0" "keyed again: never what the page sent"
ok "$(PSQL "SELECT 'device' = ANY (ac_linked($D1, $D2))")" "t" "the two accounts are linked by the device"
ok "$(kinds $D1)$(kinds $D2)" "" "sharing a device alone is not evidence"

echo "7. the detectors: cheaters and ordinary players"
mk() { reg "$1" >/dev/null; pid "$1"; }
ledger() { PSQL "INSERT INTO ledger (player_id, amount, balance, kind, created_at) VALUES ($1, $2, 0, '$3', now() - interval '${4:-10} minutes')" >/dev/null; }
# a population of ordinary players earning street sales
for k in 1 2 3 4 5 6; do N=$(mk "normal$k"); eval "N$k=$N"; ledger $N $((100 + k * 20)) street_sale; ledger $N 60 walk_coin; done
E=$(mk earner1); ledger $E 6000 street_sale
WJ=$(mk jumper1); PSQL "UPDATE players SET cash = 12500, bank = 0 WHERE id = $WJ" >/dev/null; ledger $WJ 12000 job
PSQL "SELECT ac_tick()" >/dev/null
ok "$(kinds $E)" "EarnRate" "EarnRate: \$6000 of street sales in an hour against a median of about \$170"
ok "$(kinds $WJ)" "WealthJump" "WealthJump: \$12000 in an hour from \$500"
ok "$(kinds $N1)$(kinds $N3)$(kinds $N6)" "" "the ordinary earners: nothing"
# money funnelled into one account, and guests feeding a main
FU=$(mk funnel1); GOOD=$(mk gooduser1); FR=$(mk friend1)
for k in 1 2 3; do G=$(mk "feeder$k"); PSQL "INSERT INTO party_gives (from_id, to_id, cash) VALUES ($G, $FU, 2100)" >/dev/null; done
PSQL "INSERT INTO party_gives (from_id, to_id, cash) VALUES ($FR, $GOOD, 500)" >/dev/null
MAIN=$(mk mainacct1)
for k in 1 2; do G=$(mk "alt$k"); PSQL "UPDATE players SET is_guest = true WHERE id = $G;
    INSERT INTO ac_devices (player_id, kind, hash) VALUES ($G, 'id', 'samebrowser'), ($MAIN, 'id', 'samebrowser') ON CONFLICT DO NOTHING;
    INSERT INTO party_gives (from_id, to_id, cash) VALUES ($G, $MAIN, 800)" >/dev/null; done
PSQL "SELECT ac_tick()" >/dev/null
ok "$(kinds $FU)" "MoneyFlow" "MoneyFlow: \$6300 from three new accounts"
ok "$(kinds $MAIN)" "AltFarm" "AltFarm: two guests on the same browser fed \$1600 to one account"
ok "$(kinds $GOOD)" "" "one friend's gift: nothing"
# what cannot happen
JL=$(mk jailbird1); PSQL "UPDATE players SET jailed_until = now() + interval '10 minutes' WHERE id = $JL" >/dev/null
PSQL "BEGIN; SELECT set_config('openwar.ac_player', '$JL', true); INSERT INTO ledger (player_id, amount, balance, kind) VALUES ($JL, 40, 40, 'street_pickpocket'); COMMIT;" >/dev/null
ok "$(kinds $JL)" "Impossible" "Impossible: street earnings while in jail"
TWO=$(mk twoplaces1)
PSQL "BEGIN; SELECT set_config('openwar.ac_player', '$TWO', true); INSERT INTO ledger (player_id, amount, balance, kind) VALUES ($TWO, 5, 5, 'zombie_kill'); INSERT INTO ledger (player_id, amount, balance, kind) VALUES ($TWO, 50, 55, 'street_sale'); COMMIT;" >/dev/null
ok "$(kinds $TWO)" "Impossible" "Impossible: a street sale while in a zombie match"
PSQL "BEGIN; SELECT set_config('openwar.ac_player', '$N2', true); INSERT INTO ledger (player_id, amount, balance, kind) VALUES ($N2, 50, 50, 'street_sale'); COMMIT;" >/dev/null
ok "$(kinds $N2)" "" "an ordinary street sale: nothing"
# no sleep
NS=$(mk nosleep1); SL=$(mk sleeper1)
PSQL "INSERT INTO ac_activity (player_id, hour) SELECT $NS, date_trunc('hour', now()) - make_interval(hours => g) FROM generate_series(0, 45) g;
      INSERT INTO ac_activity (player_id, hour) SELECT $SL, date_trunc('hour', now()) - make_interval(hours => g) FROM generate_series(0, 47) g WHERE g % 24 < 16" >/dev/null
PSQL "SELECT ac_tick()" >/dev/null
ok "$(kinds $NS | tr ',' '\n' | grep -c NoSleep)" "1" "NoSleep: 46 hours in a row"
ok "$(kinds $SL | tr ',' '\n' | grep -c NoSleep)" "0" "a player who sleeps 8 hours a night: no NoSleep"
# win rates
WR=$(mk winner1); HU=$(mk human1)
PSQL "INSERT INTO street_challenges (player_id, ped, kind, difficulty, params, issued_at, expires_at, used_at, outcome)
      SELECT $WR, 'x', 'pickpocket', 0.5, '{}', now() - make_interval(mins => g), now(), now(), 'success' FROM generate_series(1, 30) g;
      INSERT INTO street_challenges (player_id, ped, kind, difficulty, params, issued_at, expires_at, used_at, outcome)
      SELECT $HU, 'x', 'pickpocket', 0.5, '{}', now() - make_interval(mins => g), now(), now(), CASE WHEN g % 5 < 3 THEN 'success' ELSE 'failed' END FROM generate_series(1, 30) g;
      INSERT INTO fights (player_id, opponent, stake, status, started_at) SELECT $WR, 'x', 0, 'won', now() - make_interval(mins => g) FROM generate_series(1, 20) g;
      INSERT INTO fights (player_id, opponent, stake, status, started_at) SELECT $HU, 'x', 0, CASE WHEN g % 2 = 0 THEN 'won' ELSE 'lost' END, now() - make_interval(mins => g) FROM generate_series(1, 20) g" >/dev/null
PSQL "SELECT ac_tick()" >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $WR AND kind = 'WinRate'")" "2" "WinRate: every street crime and every fight won"
ok "$(kinds $HU)" "" "60% of crimes, half the fights: nothing"
# reaction times (hole 3): a script taps the same time after every cue; a person does not
react() {   # player $1, tap offset expression $2 (ms after each window opens), 5 attempts
  for a in 1 2 3 4 5; do
    CH=$(PSQL "INSERT INTO street_challenges (player_id, ped, kind, difficulty, params, issued_at, expires_at)
               VALUES ($1, '$TILE/L0', 'pickpocket', 0.4, '{\"timeMs\": 9000, \"taps\": 3, \"windows\": [[800, 1600], [2600, 3400], [4400, 5200]]}',
               clock_timestamp() - interval '8 seconds', clock_timestamp() + interval '5 seconds') RETURNING id")
    TAPS=$(python3 -c "import random; o=[$2 for _ in range(3)]; print(','.join(str(round(w+x)) for w,x in zip([800,2600,4400],o)))")
    PSQL "SELECT street_resolve($1, '{\"id\": \"$CH\", \"taps\": [$TAPS]}'::jsonb)" >/dev/null
  done; }
BT=$(mk tapbot1); HT=$(mk taphuman1)
react $BT "300"
react $HT "random.uniform(170, 560)"
ok "$(PSQL "SELECT count(*) > 0 FROM ac_evidence WHERE player_id = $BT AND kind = 'BotTiming' AND detail LIKE '%vary by only%'")" "t" "BotTiming: the same reaction time after every cue"
ok "$(PSQL "SELECT count(*) > 0 FROM ac_evidence WHERE player_id = $BT AND kind = 'BotTiming' AND detail LIKE '%same answer%'")" "t" "BotTiming: the same answer, to 5 ms, again and again"
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $HT AND kind = 'BotTiming'")" "0" "a person's varied reactions: nothing"
ok "$(PSQL "SELECT count(*) FROM ac_reactions WHERE player_id = $HT")" "5" "every answer's timing is kept"

echo "8. the game server's refusals"
SP=$(mk speeder1); LG=$(mk lagger1)
gss() { curl -s -XPOST $B/api/ac/gs_signals -H "$J" -d "$1"; }
ok "$(gss "{\"gs\":\"wrong\",\"reports\":[{\"id\":\"p$SP\",\"speed\":40}]}" | jq -r .error)" "only the game server can do that" "needs the game server's secret"
ok "$(gss "{\"gs\":\"$SECRET\",\"reports\":[{\"id\":\"p$SP\",\"speed\":40,\"fire\":0,\"reach\":9,\"inputs\":900,\"match\":\"m1\"},{\"id\":\"p$LG\",\"speed\":2,\"fire\":3,\"reach\":1,\"inputs\":900,\"match\":\"m1\"}]}" | jq .recorded)" "2" "a batch: two pieces of evidence"
ok "$(kinds $SP)" "ServerReach,ServerSpeed" "ServerSpeed and ServerReach for the speeder"
ok "$(kinds $LG)" "" "a few refusals from lag: nothing"

echo "9. acting on its own"
AU=$(reg autouser1); AP=$(pid autouser1); place "$AU"
PSQL "SELECT ac_record($AP, 'EarnRate', 3, 1, 'test', NULL)" >/dev/null    # 15
ok "$(PSQL "SELECT count(*) FROM ac_review WHERE player_id = $AP")" "0" "risk 15: not on the review queue"
PSQL "SELECT ac_record($AP, 'WinRate', 4, 1, 'test', NULL)" >/dev/null     # 27
ok "$(PSQL "SELECT status FROM ac_review WHERE player_id = $AP")" "open" "risk 27: on the review queue (ac.auto_flag_at)"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who IS NULL AND action = 'ac.auto_flag' AND target = $AP AND details->>'by' = 'system'")" "1" "logged as the system"
PSQL "SELECT ac_record($AP, 'Impossible', 4, 1, 'test', NULL); SELECT ac_record($AP, 'ServerSpeed', 4, 1, 'test', NULL)" >/dev/null   # 27 + 24 + 16 = 67
PSQL "SELECT ac_record($AP, 'WealthJump', 2, 1, 'test', NULL)" >/dev/null  # 75
ok "$(PSQL "SELECT kind || ' ' || auto || ' ' || (until <= created_at + interval '72 hours') FROM player_sanctions WHERE player_id = $AP AND kind = 'freeze'")" "freeze true true" "extreme risk with several detectors: earnings frozen automatically, for a time"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who IS NULL AND action = 'ac.auto_freeze' AND target = $AP")" "1" "logged as the system"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who IS NULL AND action = 'ac.auto_shadowrestrict' AND target = $AP")" "1" "the ladder's own step is in the staff log too"
INV=$(PSQL "SELECT inv_player($AP)")
PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'cap', 1); UPDATE ac_risk SET risk = 0, action = 'None' WHERE player_id = $AP" >/dev/null
SELLP=""; for i in $(seq 15 40); do m=$(PSQL "SELECT street_mood_of('$TILE/$(WIN)/$i')"); [ "$m" != "angry" ] && [ "$m" != "scared" ] && { SELLP=$i; break; }; done
ok "$(act "$(WIN)/$SELLP" '"action":"sell","slot":0' "$AU" | jq -r .error)" "your earnings are on hold while a moderator reviews your account" "frozen: a sale that would pay them is refused"
ok "$(PSQL "SELECT count(*) FROM inv_items WHERE inventory_id = $INV AND kind = 'cap'")" "1" "and nothing changed (the cap is still theirs)"
ok "$(code /api/inv/me "$AU")" "200" "everything else works"
# staff lift it (104's ranks: an admin acting on a player)
TM=$(reg staffer1); M=$(pid staffer1); PSQL "INSERT INTO staff_members (player_id, role) VALUES ($M, 'admin')" >/dev/null
ok "$(post /api/ac/staff/act "$TM" "{\"action\":\"unfreeze\",\"target\":$AP,\"reason\":\"checked: a test\"}" | jq -r .line)" "autouser1 can earn again." "an admin unfreezes them"
ok "$(act "$(WIN)/$SELLP" '"action":"sell","slot":0' "$AU" | jq -r '.sold')" "cap" "and the sale goes through"
PSQL "SELECT ac_record($AP, 'EarnRate', 4, 1, 't', NULL); SELECT ac_record($AP, 'Impossible', 4, 1, 't', NULL);
      SELECT ac_record($AP, 'ServerSpeed', 4, 1, 't', NULL); SELECT ac_record($AP, 'WealthJump', 4, 1, 't', NULL)" >/dev/null
ok "$(risk $AP | cut -d. -f1)$(PSQL "SELECT count(*) FROM player_sanctions WHERE player_id = $AP AND kind = 'freeze' AND auto")" "$(risk $AP | cut -d. -f1)1" "past ac.auto_freeze_at again, but a person lifted the freeze: the system does not freeze again"
ok "$(post /api/ac/staff/act "$TM" "{\"action\":\"freeze\",\"target\":$AP,\"reason\":\"looking into it\",\"minutes\":60}" | jq -r .line)" "autouser1's earnings are frozen for 60 minutes." "an admin freezes earnings by hand, with a reason"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who = $M AND action IN ('freeze', 'unfreeze') AND target = $AP")" "2" "both in the staff log"
ok "$(post /api/ac/staff/act "$TA" "{\"action\":\"freeze\",\"target\":$AP,\"reason\":\"no right to\"}" | jq -r .error)" "staff only" "a player who is not staff cannot"
# never a permanent ban
BN=$(mk banme1)
PSQL "SELECT ac_record($BN, 'Teleport', 4, 1, 't', NULL) FROM generate_series(1, 5); SELECT ac_record($BN, 'EconomyDelta', 4, 1, 't', NULL)" >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_bans WHERE player_id = $BN AND source = 'auto' AND NOT permanent AND until <= created_at + interval '24 hours'")" "1" "the worst case: a temporary automatic ban, a day at most"
ok "$(PSQL "SELECT count(*) FROM ac_bans WHERE source = 'auto' AND permanent")" "0" "no automatic ban is permanent"
ok "$(PSQL "SELECT count(*) FROM player_sanctions WHERE auto AND (until IS NULL OR until > created_at + interval '72 hours')")" "0" "no automatic sanction is longer than 72 hours"
ok "$(PSQL "INSERT INTO player_sanctions (player_id, kind, reason, until, auto) VALUES ($BN, 'freeze', 'x', now() + interval '30 days', true)" 2>&1 | grep -c player_sanctions_auto_short)" "1" "the database refuses a long automatic freeze"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who IS NULL AND action = 'ac.auto_banrequest' AND target = $BN")" "1" "the automatic ban is in the staff log as the system"
PSQL "SELECT ac_lift((SELECT id FROM ac_bans WHERE player_id = $BN AND source = 'auto'), $M, 'checked: a test account')" >/dev/null
ok "$(PSQL "SELECT (lifted_at IS NOT NULL) || ' ' || auto FROM player_sanctions WHERE player_id = $BN AND kind = 'ban'")" "true true" "lifting the automatic ban lifts its sanction row too"

echo "10. an ordinary session scores low"
TN=$(reg ordinary1); NP=$(pid ordinary1); place "$TN"
PSQL "UPDATE players SET cash = 500 WHERE id = $NP" >/dev/null
INV=$(PSQL "SELECT inv_player($NP)"); PSQL "INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES ($INV, 0, 'cap', 1)" >/dev/null
W=$(WIN)
for i in 2 3 4; do look "$W/$i" '' "$TN" >/dev/null; sleep 0.$((RANDOM % 9 + 1)); act "$W/$i" '"action":"talk"' "$TN" >/dev/null; sleep 0.$((RANDOM % 9 + 1)); done
act "$W/6" '"action":"compliment"' "$TN" >/dev/null
post /api/ac/device "$TN" "{\"d\":\"$(echo -n ordinary-browser | sha256sum | cut -d' ' -f1)\",\"f\":\"$FP\"}" >/dev/null
post /api/ac/presence "$TN" >/dev/null
R=$(post /api/empire/fight "$TN" '{"action":"start","opponent":"Thug","key":"thug"}'); NF=$(echo "$R" | jq .fight)
post /api/empire/fight "$TN" "{\"action\":\"end\",\"fight\":$NF,\"result\":\"lost\",\"blows\":3,\"hits\":5}" >/dev/null
for k in 1 2 3; do PSQL "INSERT INTO ledger (player_id, amount, balance, kind) VALUES ($NP, 25, 525, 'walk_coin')" >/dev/null; done
PSQL "SELECT ac_tick()" >/dev/null
ok "$(( $(echo "$(risk $NP) < 10" | bc) ))" "1" "an ordinary session: risk $(risk $NP), under Log (10)"
ok "$(PSQL "SELECT count(*) FROM ac_review WHERE player_id = $NP")$(PSQL "SELECT count(*) FROM player_sanctions WHERE player_id = $NP")" "00" "not on the review queue, no sanction"
ok "$(PSQL "SELECT count(*) FROM ac_review r JOIN players p ON p.id = r.player_id WHERE p.username LIKE 'normal%' OR p.username IN ('ordinary1', 'sleeper1', 'human1', 'taphuman1', 'lagger1', 'gooduser1', 'friend1')")" "0" "no ordinary player is on the review queue"

echo "11. the anti-cheat page"
R=$(post /api/ac/admin "$TM")
ok "$(echo "$R" | jq -c '[(.queue | length > 0), (.frozen | map(.player) | index("autouser1") != null)]')" "[true,true]" "the overview has the review queue and the frozen"
R=$(post /api/ac/admin/player "$TM" "{\"id\":$MAIN}")
ok "$(echo "$R" | jq -c '[(.timeline | length > 0), (.linked | map(select(.via | index("device"))) | length), (.economy | has("hours")), (.can | index("freeze") != null)]')" "[true,2,true,true]" "a player: risk timeline, linked accounts, money, the actions"
QID=$(echo "$(post /api/ac/admin "$TM")" | jq ".queue[] | select(.playerId == $AP) | .id")
ok "$(post /api/ac/admin/queue "$TM" "{\"id\":$QID,\"note\":\"a test account\"}" | jq -r .ok)" "true" "a review done"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who = $M AND action = 'ac.review_closed' AND target = $AP")" "1" "in the staff log"
ok "$(code /api/ac/admin "$TN")" "403" "a player who is not staff: no page"

echo "12. the game server replays a fight and settles it (and reports refusals)"
if command -v "$DENO" >/dev/null 2>&1; then
  (cd gameserver && PORT=$GS_PORT HOST=127.0.0.1 OPENWAR_API=$B GAMESERVER_SECRET=$SECRET GAMESERVER_SIGNAL_MS=0 exec "$DENO" run --allow-net --allow-env src/main.ts) > "$GSLOG" 2>&1 & GS=$!
  for i in $(seq 100); do curl -s -m1 $GSB/health >/dev/null && break; sleep 0.2; done
  PSQL "UPDATE players SET cash = 3000 WHERE id = $F" >/dev/null
  WON=""; LOST=""
  for k in $(seq 1 40); do
    # (each start abandons the fight before it, so a fight kept for the game server is started last of its kind)
    R=$(fight "{\"action\":\"start\",\"opponent\":\"Thug\",\"key\":\"thug\",\"mode\":\"duel\",\"layout\":$((k % 6))}")
    FID=$(echo "$R" | jq .fight)
    PLAY=$(echo "$R" | jq -c .setup | "$DENO" run --config gameserver/deno.json tests/fight_play.ts 2>/dev/null)
    RES=$(echo "$PLAY" | jq -r .result)
    if [ "$RES" = "won" ] && [ -z "$WON" ]; then
      R2=$(curl -s -XPOST $GSB/fight -H "$J" -d "{\"token\":\"$TF\",\"fight\":$FID,\"moves\":$(echo "$PLAY" | jq -c .moves)}"); WON="$FID|$PLAY|$R2"
    elif [ "$RES" = "lost" ] && [ -z "$LOST" ]; then
      R2=$(curl -s -XPOST $GSB/fight -H "$J" -d "{\"token\":\"$TF\",\"fight\":$FID,\"moves\":$(echo "$PLAY" | jq -c .moves)}"); LOST="$FID|$PLAY|$R2"
    else
      fight "{\"action\":\"end\",\"fight\":$FID,\"result\":\"lost\"}" >/dev/null
    fi
    [ -n "$WON" ] && [ -n "$LOST" ] && break
  done
  gsfight() { curl -s -XPOST $GSB/fight -H "$J" -d "{\"token\":\"$TF\",\"fight\":$1,\"moves\":$2}"; }
  if [ -n "$WON" ]; then
    IFS='|' read -r FID PLAY R <<< "$WON"
    ok "$(echo "$R" | jq -r '.replay.result + " " + .result')" "won won" "a fight won: the game server's replay says won, and the database settles it"
    ok "$(PSQL "SELECT status || ' ' || settled_by || ' ' || blows || ' ' || hits FROM fights WHERE id = $FID")" "won server $(echo "$PLAY" | jq -r '"\(.blows) \(.hits)"')" "settled by the server, with the replay's blows and hits"
    ok "$(echo "$R" | jq '.refund > 0')" "true" "the stake came back"
  else echo "  (skip: no won fight in 40)"; fi
  if [ -n "$LOST" ]; then
    IFS='|' read -r FID PLAY R <<< "$LOST"
    ok "$(echo "$R" | jq -r '.replay.result + " " + .result')" "lost lost" "a fight lost is settled lost, whatever the page would claim"
    ok "$(gsfight $FID "$(echo "$PLAY" | jq -c .moves)" | jq -r .error)" "that fight is over" "and only once"
  else echo "  (skip: no lost fight in 40)"; fi
  R=$(fight '{"action":"start","opponent":"Thug","key":"thug"}'); FID=$(echo "$R" | jq .fight)
  ok "$(gsfight $FID '[{"n":0,"a":{"type":"attack","unit":"you","target":"npc"}}]' | jq -r '.replay.result + " " + .result')" "invalid lost" "forged moves (an attack from across the arena): a loss"
  ok "$(curl -s -XPOST $GSB/fight -H "$J" -d "{\"token\":\"nope\",\"fight\":$FID,\"moves\":[]}" | jq -r .error)" "no such fight" "a page that is not signed in settles nothing (the token reaches nobody's fight)"
  PSQL "UPDATE settings SET value = '0' WHERE key = 'fight.server_authoritative'" >/dev/null
else
  echo "  (skip: no deno)"
fi

echo
echo "anticheat plus: $pass passed, $fail failed"
[ "$fail" = 0 ]
