#!/usr/bin/env bash
# Anti-cheat, phases B and C (071): the whole ladder (ShadowRestrict refuses money actions, Kick ends sessions,
# BanRequest bans for at most a day and only with two server detectors), bans and lifts, the append-only audit,
# appeals from the sign-in screen, player reports, the page's signals (never past Flag), bot timing, round-the-clock
# play, gifts between accounts on one network, and the admin's review.
# Usage: DB=openwar_test_d PORT=18097 tests/anticheat_test.sh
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
PSQL "UPDATE settings SET value = '0' WHERE key = 'phone.starter_tier'" >/dev/null
LOG=$(mktemp)
./build/openwar-server > "$LOG" 2>&1 & SERVER=$!
trap 'kill $SERVER 2>/dev/null; rm -f "$LOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
login() { curl -s -XPOST $B/api/login -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}"; }
pid() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
post() { curl -s -XPOST "$B$1" -H "$J" -H "Authorization: Bearer $2" -d "${3:-{\}}"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST "$B$1" -H "$J" -H "Authorization: Bearer $2" -d "${3:-{\}}"; }
rung() { PSQL "SELECT action FROM ac_risk WHERE player_id = $1"; }

echo "the ladder"
T1=$(reg cheater1); P1=$(pid cheater1)
ok "$(code /api/inv/me "$T1")" "200" "a fresh player plays"
ok "$(PSQL "SELECT count(*) FROM ac_seen WHERE player_id = $P1")" "1" "their network is noted, as a keyed hash"
ok "$(PSQL "SELECT count(*) FROM ac_seen WHERE net LIKE '%127.0.0.1%'")" "0" "never the address itself"
PSQL "SELECT ac_record($P1, 'Teleport', 3, 1, 'test', NULL)" >/dev/null   # 6 x 3 = 18
ok "$(rung $P1)" "Log" "some evidence: Log"
PSQL "SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL); SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL)" >/dev/null   # +48 = 66
ok "$(rung $P1)" "ShadowRestrict" "more: ShadowRestrict"
ok "$(post /api/street/act "$T1" '{"ped":"1/1/L0","action":"talk"}' | jq -r .error)" "busy, try again later" "money actions get a neutral refusal"
ok "$(code /api/inv/me "$T1")" "200" "everything else still works"
ok "$(PSQL "SELECT count(*) FROM ac_audit WHERE subject = $P1 AND action = 'shadowrestrict'")" "1" "and the audit has it"
PSQL "SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL); SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL)" >/dev/null   # 114
ok "$(rung $P1)" "Kick" "more: Kick"
ok "$(code /api/inv/me "$T1")" "401" "signed out everywhere"
ok "$(PSQL "SELECT count(*) FROM sessions WHERE player_id = $P1")" "0" "no sessions left"
PSQL "SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL); SELECT ac_record($P1, 'Teleport', 4, 1, 'test', NULL)" >/dev/null   # 160
ok "$(rung $P1)" "Kick" "one detector alone never bans (Enforcement rule 4): it stops at Kick"
ok "$(PSQL "SELECT count(*) FROM ac_bans WHERE player_id = $P1")" "0" "no ban"
PSQL "SELECT ac_record($P1, 'EconomyDelta', 4, 1, 'test', NULL)" >/dev/null
ok "$(rung $P1)" "BanRequest" "a second server detector: BanRequest"
ok "$(PSQL "SELECT source || ' ' || permanent || ' ' || (until <= now() + interval '24 hours') || ' ' || (reviewed_at IS NULL) FROM ac_bans WHERE player_id = $P1")" \
   "auto false true true" "an automatic ban: temporary, a day at most, waiting for review"
ok "$(login cheater1 | jq -r '.error | startswith("this account is suspended")')" "true" "they cannot sign in"
ok "$(PSQL "SELECT count(*) FROM ac_incidents WHERE subject = '$P1' AND level = 'ban' AND source = 'server'")" "1" "an incident at level ban"
ok "$(PSQL "INSERT INTO ac_bans (player_id, reason, source, until, permanent) VALUES ($P1, 'x', 'auto', NULL, true)" 2>&1 | grep -c ac_bans_auto_short)" "1" "the database refuses a permanent automatic ban"
ok "$(PSQL "UPDATE ac_audit SET action = 'x'" 2>&1 | grep -c append-only)" "1" "the audit cannot be changed"
ok "$(PSQL "DELETE FROM ac_audit" 2>&1 | grep -c append-only)" "1" "or emptied"

echo "client signals never ban"
T2=$(reg botty); P2=$(pid botty)
PSQL "UPDATE settings SET value = '100' WHERE key = 'detect.weight.Client'" >/dev/null
ok "$(post /api/ac/signal "$T2" '{"signal":"webdriver"}' | jq -r .ok)" "true" "a webdriver signal"
ok "$(PSQL "SELECT round(risk) || ' ' || action FROM ac_risk WHERE player_id = $P2")" "25 Flag" "at most Flag, however heavy"
post /api/ac/signal "$T2" '{"signal":"untrusted_input"}' >/dev/null
ok "$(rung $P2)" "Flag" "and more signals keep it there"
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $P2 AND kind = 'Client'")" "2" "each counted"
post /api/ac/signal "$T2" '{"signal":"webdriver"}' >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $P2 AND kind = 'Client'")" "2" "the same signal once an hour"
ok "$(code /api/ac/signal "$T2" '{"signal":"hax"}')" "400" "only known signals"
ok "$(PSQL "SELECT source FROM ac_incidents WHERE subject = '$P2'")" "client" "a client incident"
PSQL "UPDATE settings SET value = '2' WHERE key = 'detect.weight.Client'" >/dev/null

echo "appeals"
ok "$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"nope"}' | jq -r .error)" "wrong username or password" "the password is needed"
R=$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"cheater1-password-1"}')
ok "$(echo "$R" | jq -c '[.ok, (.bans | length), .bans[0].appealsLeft]')" '[true,1,3]' "their suspension, three appeals left"
ok "$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"cheater1-password-1","text":"short"}' | jq -r .error)" "say a little more (10 characters or more)" "say something"
R=$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"cheater1-password-1","text":"I was on a train, the GPS jumped."}')
ok "$(echo "$R" | jq -c '[.bans[0].appeals[0].status, .bans[0].appealsLeft]')" '["open",2]' "an appeal, waiting"
ok "$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"cheater1-password-1","text":"Please look again at this."}' | jq -r .error)" "your appeal is waiting for a moderator" "one open at a time"

echo "reports"
T3=$(reg witness1); P3=$(pid witness1); T4=$(reg witness2); T5=$(reg witness3)
T6=$(reg suspect); P6=$(pid suspect)
ok "$(code /api/ac/report "$T3" "{\"id\":$P3,\"reason\":\"bot\"}")" "400" "not yourself"
ok "$(post /api/ac/report "$T3" "{\"id\":$P6,\"reason\":\"lol\"}" | jq -r .error)" "what for? speed, bot, money, exploit, abuse or other" "a reason from the list"
ok "$(post /api/ac/report "$T3" '{"name":"suspect","reason":"bot","note":"clicks all night"}' | jq -r .line)" "Thanks. A moderator will look at it." "reported by name"
ok "$(code /api/ac/report "$T3" "{\"id\":$P6,\"reason\":\"bot\"}")" "409" "once until it is looked at"
G=$(curl -s -XPOST $B/api/guest -H "$J" | jq -r .token)
ok "$(code /api/ac/report "$G" "{\"id\":$P6,\"reason\":\"bot\"}")" "403" "not guests"
post /api/ac/report "$T4" "{\"id\":$P6,\"reason\":\"speed\"}" >/dev/null
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $P6")" "0" "two reports: no evidence yet"
post /api/ac/report "$T5" "{\"id\":$P6,\"reason\":\"bot\"}" >/dev/null
ok "$(PSQL "SELECT kind || ' ' || value FROM ac_evidence WHERE player_id = $P6")" "PlayerReports 3" "three different players: evidence"
ok "$(PSQL "SELECT ac_ban_allowed($P6)")" "f" "which never counts towards a ban"

echo "bot timing"
T7=$(reg clicker); P7=$(pid clicker)
PSQL "UPDATE settings SET value = '10' WHERE key = 'detect.regularityActions'; UPDATE settings SET value = '/api/inv/me' WHERE key = 'detect.regularityPaths'" >/dev/null
for i in $(seq 11); do curl -s -o /dev/null -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $T7" -d '{}'; sleep 0.5; done
ok "$(PSQL "SELECT kind FROM ac_evidence WHERE player_id = $P7")" "InputRegularity" "eleven actions half a second apart: a machine"
ok "$(PSQL "SELECT cardinality(at) FROM ac_timing WHERE player_id = $P7")" "0" "and the count starts again"
T8=$(reg human); P8=$(pid human)
for s in 0.4 1.3 0.7 2.1 0.5 1.6 0.9 0.4 1.8 0.6 1.1; do curl -s -o /dev/null -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $T8" -d '{}'; sleep $s; done
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $P8")" "0" "a person's uneven clicks: nothing"
ok "$(PSQL "SELECT count(*) FROM ac_activity WHERE player_id = $P8")" "1" "the hour they played in is noted"
PSQL "INSERT INTO ac_activity (player_id, hour) SELECT $P8, date_trunc('hour', now()) - h * interval '1 hour' FROM generate_series(1, 21) h" >/dev/null
R=$(PSQL "SELECT ac_tick()")
ok "$(echo "$R" | jq -r .allDay)" "1" "actions in 22 of 24 hours: round the clock"
ok "$(PSQL "SELECT detail FROM ac_evidence WHERE player_id = $P8")" "actions in 22 of the last 24 hours" "as evidence"
ok "$(PSQL "SELECT ac_tick()->>'allDay'")" "0" "once a day"

echo "gifts between accounts on one network"
T9=$(reg mule); P9=$(pid mule)
curl -s -o /dev/null -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $T9" -d '{}'
PSQL "INSERT INTO party_gives (from_id, to_id, cash, metres) VALUES ($P9, $P8, 5000, 2)" >/dev/null
ok "$(PSQL "SELECT ac_tick()->>'multiAccount'")" "1" "a gift from an account on the same network"
ok "$(PSQL "SELECT kind FROM ac_evidence WHERE player_id = $P8 AND kind = 'MultiAccount'")" "MultiAccount" "on the one who got it"
ok "$(PSQL "SELECT ac_tick()->>'multiAccount'")" "0" "counted once"

echo "the admin's review"
TA=$(reg moderator); PA=$(pid moderator)
ok "$(code /api/ac/admin "$TA")" "403" "admins only"
PSQL "INSERT INTO staff_members (player_id, role) VALUES ($PA, 'admin')" >/dev/null   # (an admin: staff roles, 104)
R=$(post /api/ac/admin "$TA")
ok "$(echo "$R" | jq -c '[(.players | map(.name) | index("cheater1") != null), (.reports | length), (.bans | length), (.appeals | length)]')" '[true,3,1,1]' "players by risk, open reports, bans, appeals"
R=$(post /api/ac/admin/player "$TA" "{\"id\":$P8}")
ok "$(echo "$R" | jq -c '[.name, (.evidence | map(.kind) | sort), (.sameNetwork | index("mule") != null)]')" '["human",["InputRegularity","MultiAccount"],true]' "a player: evidence and accounts on the same network"
REP=$(PSQL "SELECT id FROM ac_reports WHERE subject_id = $P6 ORDER BY id LIMIT 1")
ok "$(post /api/ac/admin/ban "$TA" "{\"id\":$P6,\"hours\":2,\"reason\":\"x\"}" | jq -r .error)" "give a reason (5 characters or more)" "a ban needs a reason"
ok "$(post /api/ac/admin/ban "$TA" "{\"id\":$P6,\"hours\":2,\"reason\":\"botting, confirmed\",\"report\":$REP}" | jq -r .ok)" "true" "banned for two hours, on a report"
ok "$(PSQL "SELECT status FROM ac_reports WHERE id = $REP")" "actioned" "the report is closed"
ok "$(code /api/inv/me "$T6")" "401" "and they are signed out"
BAN=$(PSQL "SELECT id FROM ac_bans WHERE player_id = $P6")
ok "$(post /api/ac/admin/lift "$TA" "{\"id\":$BAN,\"reason\":\"wrong person\"}" | jq -r .ok)" "true" "lifted"
ok "$(login suspect | jq -r '.token | length')" "64" "they sign in again"
ok "$(post /api/ac/admin/ban "$TA" "{\"id\":$P8,\"permanent\":true,\"reason\":\"farm accounts\"}" | jq -r .ok)" "true" "only an admin bans for good"
ok "$(PSQL "SELECT banned_until = 'infinity' FROM players WHERE id = $P8")" "t" "for good"
APP=$(PSQL "SELECT id FROM ac_appeals WHERE player_id = $P1")
ok "$(post /api/ac/admin/appeal "$TA" "{\"id\":$APP,\"accept\":true,\"note\":\"GPS on a train\"}" | jq -r .ok)" "true" "an appeal accepted"
ok "$(login cheater1 | jq -r '.token | length')" "64" "lifts the ban"
R=$(curl -s -XPOST $B/api/ac/appeal -H "$J" -d '{"username":"cheater1","password":"cheater1-password-1"}')
ok "$(echo "$R" | jq -c '[.bans[0].lifted, .bans[0].appeals[0].status, .bans[0].appeals[0].note]')" '[true,"accepted","GPS on a train"]' "and they can see it"
REP2=$(PSQL "SELECT id FROM ac_reports WHERE status = 'open' ORDER BY id LIMIT 1")
ok "$(post /api/ac/admin/report "$TA" "{\"id\":$REP2,\"status\":\"dismissed\",\"note\":\"looks fine\"}" | jq -r .ok)" "true" "a report dismissed"
AB=$(PSQL "SELECT id FROM ac_bans WHERE player_id = $P1")
ok "$(post /api/ac/admin/review "$TA" "{\"id\":$AB}" | jq -r .ok)" "true" "an automatic ban reviewed"
ok "$(PSQL "SELECT string_agg(action, ',' ORDER BY id) FROM ac_audit WHERE actor = $PA")" "ban,report_actioned,lift,ban,appeal_accepted,lift,report_dismissed,review" "every decision in the audit"

echo "the rate limit still halves from RateLimit up"
T10=$(reg spammer); P10=$(pid spammer)
PSQL "SELECT ac_record($P10, 'Teleport', 4, 1, 'test', NULL); SELECT ac_record($P10, 'Teleport', 4, 1, 'test', NULL); UPDATE settings SET value = '6' WHERE key = 'limits.player_per_minute'" >/dev/null
ok "$(rung $P10)" "RateLimit" "on RateLimit"
for i in 1 2 3; do curl -s -o /dev/null -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $T10" -d '{}'; done
ok "$(code /api/inv/me "$T10")" "429" "half the budget"
PSQL "UPDATE settings SET value = '120' WHERE key = 'limits.player_per_minute'" >/dev/null

echo
echo "anti-cheat: $pass passed, $fail failed"
[ "$fail" = 0 ]
