#!/usr/bin/env bash
# Staff roles (server/migrations/104_staff_roles.sql): the ladder owner > admin > mod, every permission and rank rule,
# through the API the page uses (/api/ac/staff/*, forwarded by the OkayScript server) and the SQL API's own paths
# (/api/staff/*, /api/report, /api/me through api_call); a ban blocks sign-in and every call until it ends; a mute blocks
# chat through the API (friends' messages and party chat); a kick drops the player from a game-server match; the staff
# log records everything and cannot be changed.
#
# Usage: DB=openwar_staff PORT=19002 GS_PORT=19012 tests/staff_test.sh
#   (the database is migrated, not dropped: every run makes its own players; BIN is the OkayScript server binary,
#    DENO the Deno binary for the game-server part, which is skipped without it)
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_staff}
PORT=${PORT:-19002}
GS_PORT=${GS_PORT:-19012}
BIN=${BIN:-./build/openwar-server}
DENO=${DENO:-deno}
CHECK_PASSWORD=${CHECK_PASSWORD:-openwar_dev}
export OPENWAR_DB_PASSWORD=${OPENWAR_DB_PASSWORD:-openwar_dev} OPENWAR_DB_NAME=$DB OPENWAR_PORT=$PORT OPENWAR_DB_HOST=${OPENWAR_DB_HOST:-127.0.0.1} \
       OPENWAR_DB_TLS=${OPENWAR_DB_TLS:-disable} OPENWAR_DB_USER=${OPENWAR_DB_USER:-openwar} \
       OPENWAR_WORKERS=8 OPENWAR_DB_CONNECTIONS=4 OPENWAR_AUTH_BURST=1000 OPENWAR_MIGRATIONS=server/migrations OPENWAR_STATIC=client
B=http://127.0.0.1:$PORT
J='Content-Type: application/json'
PSQL() { PGOPTIONS="-c search_path=openwar,public,extensions" PGPASSWORD=$CHECK_PASSWORD psql -qtA -h 127.0.0.1 -U openwar "$DB" -c "$1"; }
pass=0; fail=0
ok() { if [ "$1" = "$2" ]; then pass=$((pass+1)); echo "  pass  $3"; else fail=$((fail+1)); echo "  FAIL  $3: got [$1] want [$2]"; fi; }

"$BIN" migrate >/dev/null || { echo "migrate failed"; exit 1; }
LOG=$(mktemp); GSLOG=$(mktemp)
"$BIN" > "$LOG" 2>&1 & SERVER=$!
GS=""
trap 'kill $SERVER $GS 2>/dev/null; rm -f "$LOG" "$GSLOG"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

R=$$$RANDOM
PSQL "UPDATE settings SET value = '30' WHERE key = 'roles.actions_per_minute'" >/dev/null
reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
pid() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
OWN=o$R; ADM=a$R; AD2=b$R; MOD=m$R; MO2=n$R; PLN=p$R; PAL=q$R; VIC=v$R
for u in $OWN $ADM $AD2 $MOD $MO2 $PLN $PAL $VIC; do eval "T_$u=\$(reg $u)"; done
tok() { eval "echo \$T_$1"; }
# the page's way in: POST /api/ac/staff/<name> with the session
st() { curl -s -XPOST $B/api/ac/staff/$2 -H "$J" -H "Authorization: Bearer $(tok $1)" -d "$3"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/staff/$2 -H "$J" -H "Authorization: Bearer $(tok $1)" -d "$3"; }
# the SQL API (Supabase's REST function): api_call(method, path, query, body, token)
sqlapi() { PSQL "SELECT api_call('$1', '$2', '$3'::jsonb, '$4'::jsonb, '$5')" | tail -1; }

echo "-- nobody is staff yet; the public list"
ok "$(curl -s $B/api/ac/staff/list | jq -c 'has("staff") and has("muted") and has("ttl")')" "true" "the staff list is public (no session)"
for e in me players player act grant revoke log reports resolve; do
  ok "$(code $PLN $e '{"target":"'$VIC'","id":"'$VIC'","reason":"no reason at all","action":"warn","role":"mod","q":"a"}')" "403" "a player who is not staff: 403 on $e"
done
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/staff/act -H "$J" -d '{"action":"warn"}')" "401" "signed out: 401"
ok "$(st $PLN status '{}' | jq -c '[.staff, .muted]')" "[null,null]" "status for a player: no role, not muted"
ok "$(sqlapi GET /api/staff/me '{}' '{}' "$(tok $PLN)" | jq -c .status)" "403" "the SQL API's /api/staff/me: 403 for a player too"

echo "-- the owner, set by player id from the database"
PSQL "SELECT staff_set_owner($(pid $OWN))" >/dev/null
ok "$(st $OWN me '{}' | jq -c '[.role, .rank, (.perms | index("staff.grant_admin") != null)]')" '["owner",3,true]' "the owner has every permission"
ok "$(PSQL "SELECT staff_can($(pid $OWN), 'map.edit'), staff_can($(pid $OWN), 'anything.new'), staff_can($(pid $PLN), 'map.edit'), staff_can(0, 'map.edit')")" "t|t|f|f" "staff_can: the owner everything (the map editor's gate too), a player and nobody nothing"
ok "$(PSQL "SELECT count(*) FROM staff_members WHERE role = 'owner'")" "1" "exactly one owner"
ok "$(PSQL "INSERT INTO staff_members (player_id, role) VALUES ($(pid $PLN), 'owner')" 2>&1 | grep -c 'staff_set_owner')" "1" "a second owner cannot be inserted by hand"

echo "-- granting: the owner makes admins, an admin makes mods, nobody grants at or above their own rank"
ok "$(st $OWN grant '{"target":"'$ADM'","role":"admin","reason":"trusted"}' | jq -r .ok)" "true" "the owner makes an admin"
ok "$(st $OWN grant '{"target":"'$AD2'","role":"admin"}' | jq -r .ok)" "true" "and another"
ok "$(code $OWN grant '{"target":"'$PLN'","role":"owner"}')" "422" "nobody grants owner through the API"
ok "$(st $ADM grant '{"target":"'$MOD'","role":"mod"}' | jq -r .ok)" "true" "an admin makes a mod"
ok "$(st $ADM grant '{"target":"'$MO2'","role":"mod"}' | jq -r .ok)" "true" "and another"
ok "$(code $ADM grant '{"target":"'$PLN'","role":"admin"}')" "403" "an admin cannot make an admin"
ok "$(code $MOD grant '{"target":"'$PLN'","role":"mod"}')" "403" "a mod cannot grant at all"
ok "$(code $ADM grant '{"target":"'$OWN'","role":"mod"}')" "403" "an admin cannot change the owner's role"
ok "$(code $ADM grant '{"target":"'$AD2'","role":"mod"}')" "403" "an admin cannot demote another admin"
ok "$(PSQL "SELECT string_agg(is_admin::text, ',' ORDER BY username) FROM players WHERE username IN ('$OWN', '$ADM', '$MOD', '$PLN')")" "true,false,true,false" "players.is_admin follows staff: admin and owner yes, mod and player no (alphabetical: a, m, o, p)"
ok "$(PSQL "SELECT is_admin FROM players WHERE id = $(pid $MOD)")" "f" "a mod is not is_admin"
ok "$(PSQL "SELECT staff_can($(pid $ADM), 'map.edit'), staff_can($(pid $MOD), 'map.edit'), staff_can($(pid $MOD), 'chat.mute')")" "t|f|t" "map.edit is an admin's, chat.mute a mod's"
ok "$(curl -s $B/api/ac/staff/list | jq -c "[.staff[] | select(.name == \"$OWN\" or .name == \"$MOD\") | .role] | sort")" '["mod","owner"]' "the public list carries the roles"

echo "-- a mod"
ok "$(st $MOD act '{"action":"warn","target":"'$PLN'"}' | jq -r .error)" "give a reason (5 characters or more)" "a sanction needs a reason"
ok "$(code $MOD act '{"action":"warn","target":"'$PLN'","reason":"x"}')" "422" "a too-short reason: 422"
ok "$(st $MOD act '{"action":"warn","target":"'$PLN'","reason":"be nice in chat"}' | jq -r .ok)" "true" "a mod warns a player"
ok "$(st $PLN status '{}' | jq -c '[.warnings[0].reason]')" '["be nice in chat"]' "the player sees the warning"
st $PLN status '{"ack":true}' >/dev/null
ok "$(st $PLN status '{}' | jq -c '.warnings | length')" "0" "once seen it is not shown again"
ok "$(code $MOD act '{"action":"mute","target":"'$ADM'","reason":"testing ranks","minutes":5}')" "403" "a mod cannot mute an admin"
ok "$(code $MOD act '{"action":"warn","target":"'$MO2'","reason":"testing ranks"}')" "403" "a mod cannot act on another mod"
ok "$(code $MOD act '{"action":"warn","target":"'$OWN'","reason":"testing ranks"}')" "403" "or the owner"
ok "$(code $MOD act '{"action":"warn","target":"'$MOD'","reason":"testing ranks"}')" "403" "or themselves"
ok "$(code $MOD act '{"action":"ban","target":"'$VIC'","reason":"testing ranks"}')" "403" "a mod cannot ban for good"
ok "$(code $MOD act '{"action":"ban","target":"'$VIC'","reason":"testing ranks","minutes":20000}')" "403" "nor longer than roles.mod_ban_max_minutes (7 days)"
ok "$(st $MOD player '{"id":"'$VIC'"}' | jq -c '[has("economy"), has("reports"), has("chat"), (.can | index("ban") != null), (.can | index("ban_temp") != null)]')" "[false,true,true,false,true]" "a mod's card: no money, reports and chat; temp ban but not ban"
ok "$(st $ADM player '{"id":"'$VIC'"}' | jq -c '[has("economy"), (.economy.cash > 0), (.can | index("ban") != null)]')" "[true,true,true]" "an admin's card: money (read only) and ban"
ok "$(st $MOD player '{"id":"'$ADM'"}' | jq -c .can)" "[]" "a mod's card of an admin offers nothing"
ok "$(st $MOD players '{"q":"'$R'"}' | jq '.players | length')" "8" "search by name"

echo "-- a mute blocks chat through the API"
# friends (direct messages) and a party (party chat), both refused while muted
curl -s -XPOST $B/api/friends/request -H "$J" -H "Authorization: Bearer $(tok $PLN)" -d '{"name":"'$PAL'"}' >/dev/null
curl -s -XPOST $B/api/friends/accept -H "$J" -H "Authorization: Bearer $(tok $PAL)" -d '{"name":"'$PLN'"}' >/dev/null
dm() { curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/friends/send -H "$J" -H "Authorization: Bearer $(tok $PLN)" -d '{"name":"'$PAL'","text":"'$1'"}'; }
ok "$(dm hello-one)" "200" "a friend's message goes before the mute"
curl -s -XPOST $B/api/party/create -H "$J" -H "Authorization: Bearer $(tok $PLN)" -d '{}' >/dev/null
pchat() { curl -s -XPOST $B/api/party/chat -H "$J" -H "Authorization: Bearer $(tok $PLN)" -d '{"text":"'$1'"}'; }
ok "$(pchat party-one | jq -r 'if .error then .error else "ok" end')" "ok" "party chat goes before the mute"
ok "$(st $MOD act '{"action":"mute","target":"'$PLN'","reason":"spamming the chat","minutes":15}' | jq -r .line)" "$PLN is muted for 15 minutes." "a mod mutes for 15 minutes"
ok "$(curl -s -XPOST $B/api/friends/send -H "$J" -H "Authorization: Bearer $(tok $PLN)" -d '{"name":"'$PAL'","text":"hello-two"}' | jq -r .error)" "You are muted for 15 minutes" "a muted player's message is refused with the time left"
ok "$(pchat party-two | jq -r .error)" "You are muted for 15 minutes" "party chat too"
ok "$(st $PLN status '{}' | jq -r .muted.line)" "You are muted for 15 minutes" "the player's status says so"
ok "$(curl -s $B/api/ac/staff/list | jq "[.muted[] | select(. == $(pid $PLN))] | length")" "1" "the public mute list carries them (pages hide their map chat)"
MID=$(PSQL "SELECT id FROM party_chat WHERE player_id = $(pid $PLN) ORDER BY id DESC LIMIT 1")
ok "$(st $MOD act '{"action":"delete_message","kind":"party","message":'$MID',"reason":"rude words here"}' | jq -r .ok)" "true" "a mod deletes a chat line"
ok "$(PSQL "SELECT count(*) FROM party_chat WHERE id = $MID")|$(PSQL "SELECT details->>'body' FROM staff_log WHERE action = 'delete_message' AND target = $(pid $PLN)")" "0|party-one" "gone, and its words kept in the log"
ok "$(st $MOD act '{"action":"unmute","target":"'$PLN'","reason":"served enough"}' | jq -r .ok)" "true" "unmute"
ok "$(dm hello-three)" "200" "and they can chat again"

echo "-- an admin"
ok "$(code $ADM act '{"action":"ban","target":"'$OWN'","reason":"testing ranks"}')" "403" "an admin cannot ban the owner"
ok "$(code $ADM act '{"action":"mute","target":"'$AD2'","reason":"testing ranks","minutes":5}')" "403" "nor another admin"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/admin/ban -H "$J" -H "Authorization: Bearer $(tok $ADM)" -d '{"id":'$(pid $OWN)',"reason":"testing ranks","permanent":true}')" "403" "nor through the anti-cheat review page"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/admin -H "$J" -H "Authorization: Bearer $(tok $MOD)" -d '{}')" "403" "a mod cannot use the anti-cheat page (bans of any length)"
ok "$(code $ADM revoke '{"target":"'$AD2'"}')" "403" "an admin cannot remove an admin"
ok "$(code $ADM revoke '{"target":"'$OWN'"}')" "403" "nobody removes the owner (an admin)"
ok "$(code $OWN revoke '{"target":"'$OWN'"}')" "403" "nobody removes the owner (the owner)"
ok "$(PSQL "DELETE FROM staff_members WHERE role = 'owner'" 2>&1 | grep -c 'the owner cannot be removed')" "1" "nor by hand in the database"
ok "$(st $ADM revoke '{"target":"'$MO2'","reason":"inactive"}' | jq -r .ok)" "true" "an admin removes a mod"
ok "$(st $OWN revoke '{"target":"'$AD2'","reason":"stepping down"}' | jq -r .ok)" "true" "the owner removes an admin"
ok "$(PSQL "SELECT is_admin FROM players WHERE id = $(pid $AD2)")|$(code $AD2 me '{}')" "f|403" "who was removed loses is_admin and the panel"

echo "-- a ban blocks sign-in and every call until it ends"
ok "$(st $MOD act '{"action":"ban","target":"'$VIC'","reason":"duping items","minutes":60}' | jq -r .ok)" "true" "a mod bans for an hour"
ok "$(curl -s -o /dev/null -w '%{http_code}' $B/api/me -H "Authorization: Bearer $(tok $VIC)")" "401" "the banned player's session no longer works (OkayScript server)"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/inv/me -H "$J" -H "Authorization: Bearer $(tok $VIC)" -d '{}')" "401" "for anything"
ok "$(sqlapi GET /api/me '{}' '{}' "$(tok $VIC)" | jq -r '"\(.status) \(.body.error)"' | cut -c1-25)" "403 You are banned until " "the SQL API answers with the ban and its end"
ok "$(curl -s -XPOST $B/api/ac/staff/banned -H "$J" -d '{"token":"'$(tok $VIC)'"}' | jq -r '[.banned, (.line | startswith("You are banned until")), (.line | endswith("Reason: duping items"))] | @csv')" "true,true,true" "the page that held the token is told why (no session needed)"
LOGIN=$(curl -s -XPOST $B/api/login -H "$J" -d '{"username":"'$VIC'","password":"'$VIC'-password-1"}')
ok "$(echo "$LOGIN" | jq -r .error | sed 's/[0-9:-]\+ [0-9:]\+ UTC/T/')" "this account is suspended: duping items (banned until T)" "sign-in is refused, with the reason and the end"
ok "$(code $MOD act '{"action":"unban","target":"'$VIC'","reason":"my mistake"}')" "403" "a mod cannot unban"
PSQL "UPDATE ac_bans SET created_at = created_at - interval '2 hours', until = now() - interval '1 second' WHERE player_id = $(pid $VIC); SELECT ac_sync_ban($(pid $VIC))" >/dev/null
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"'$VIC'","password":"'$VIC'-password-1"}')" "200" "once it ends they sign in again"
ok "$(curl -s -XPOST $B/api/ac/staff/banned -H "$J" -d '{"token":"'$(tok $VIC)'"}' | jq -r .banned)" "false" "and the old page is no longer told it is banned"
ok "$(st $ADM act '{"action":"ban","target":"'$VIC'","reason":"duping again"}' | jq -r .line)" "$VIC is banned for good." "an admin bans for good"
ok "$(PSQL "SELECT banned_until = 'infinity' FROM players WHERE id = $(pid $VIC)")" "t" "in force for good"
ok "$(st $ADM act '{"action":"unban","target":"'$VIC'","reason":"appeal accepted"}' | jq -r .ok)" "true" "an admin unbans"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/login -H "$J" -d '{"username":"'$VIC'","password":"'$VIC'-password-1"}')" "200" "and they sign in"

echo "-- reports"
ok "$(curl -s -XPOST $B/api/ac/report -H "$J" -H "Authorization: Bearer $(tok $PAL)" -d '{"target":"'$PLN'","reason":"spam in party chat","context":"over and over"}' | jq -r .ok)" "true" "a player reports another (target, reason, context)"
ok "$(sqlapi POST /api/report '{}' '{"target":"'$PLN'","reason":"bot"}' "$(tok $MO2)" | jq -c '.status')" "200" "the SQL API's /api/report too"
ok "$(curl -s -XPOST $B/api/ac/report -H "$J" -H "Authorization: Bearer $(tok $PAL)" -d '{"target":"'$PLN'","reason":"again"}' | jq -r .error)" "you already reported them: a moderator will look at it" "one open report per pair"
RID=$(st $MOD reports '{}' | jq "[.reports[] | select(.subject == \"$PLN\" and .by == \"$PAL\")][0].id")
ok "$(st $MOD reports '{}' | jq -r "[.reports[] | select(.id == $RID)][0] | \"\(.reason)|\(.note)\"")" "other|spam in party chat: over and over" "the mod sees it in the queue (a free-text reason kept in the note)"
ok "$(st $MOD resolve '{"id":'$RID',"status":"dismissed","note":"no evidence"}' | jq -r .ok)" "true" "and dismisses it"

echo "-- the staff log: everything, and nothing can change it"
ok "$(PSQL "SELECT string_agg(DISTINCT action, ',' ORDER BY action) FROM staff_log WHERE target IN ($(pid $PLN), $(pid $VIC), $(pid $MO2), $(pid $AD2), $(pid $MOD), $(pid $ADM))")" "ban,delete_message,grant,mute,report_dismissed,revoke,unban,unmute,warn" "grants, revokes and every sanction are logged"
ok "$(st $MOD log '{}' | jq -r '.log[0].who')" "$MOD" "the log through the API, newest first"
ok "$(code $MOD log '{"id":1,"action":"nothing","reason":"edit"}')" "200" "the log endpoint only reads"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XDELETE $B/api/ac/staff/log -H "Authorization: Bearer $(tok $OWN)")" "405" "there is no way to change it through the API (DELETE: 405)"
ok "$(PSQL "UPDATE staff_log SET reason = 'edited'" 2>&1 | grep -c append-only)|$(PSQL "DELETE FROM staff_log" 2>&1 | grep -c append-only)|$(PSQL "TRUNCATE staff_log" 2>&1 | grep -c append-only)" "1|1|1" "not even by hand: update, delete, truncate refused"

echo "-- the SQL API's own paths and /api/me"
ok "$(sqlapi GET /api/me '{}' '{}' "$(tok $MOD)" | jq -c '.body.staff.role')" '"mod"' "/api/me says a mod is a mod (SQL API)"
ok "$(sqlapi GET /api/me '{}' '{}' "$(tok $PLN)" | jq -c '.body | has("staff")')" "false" "and says nothing for a player"
ok "$(sqlapi GET /api/staff/players '{"q":"'$PLN'"}' '{}' "$(tok $MOD)" | jq -c '[.status, .body.players[0].name]')" "[200,\"$PLN\"]" "GET /api/staff/players?q= through the SQL API"
ok "$(sqlapi POST /api/staff/act '{}' '{"action":"warn","target":"'$PLN'","reason":"via the sql api"}' "$(tok $PLN)" | jq -c .status)" "403" "and a player is refused there too"

echo "-- rate limit"
PSQL "UPDATE settings SET value = '3' WHERE key = 'roles.actions_per_minute'; DELETE FROM rate_limits WHERE key LIKE 'staff:act:%'" >/dev/null
for i in 1 2 3; do st $MOD act '{"action":"warn","target":"'$PAL'","reason":"warning number '$i'"}' >/dev/null; done
ok "$(code $MOD act '{"action":"warn","target":"'$PAL'","reason":"one too many"}')" "429" "staff actions are rate limited (roles.actions_per_minute)"
ok "$(PSQL "SELECT count(*) FROM ac_evidence WHERE player_id = $(pid $MOD)")" "0" "and a staff refusal is never anti-cheat evidence"
PSQL "UPDATE settings SET value = '30' WHERE key = 'roles.actions_per_minute'; DELETE FROM rate_limits WHERE key LIKE 'staff:act:%'" >/dev/null

echo "-- no staff action makes money"
ok "$(PSQL "SELECT count(*) FROM ledger WHERE player_id IN ($(pid $PLN), $(pid $VIC), $(pid $PAL)) AND kind <> 'signup'")" "0" "no ledger rows from any of it"

echo "-- a kick drops the player from a game-server match"
if command -v "$DENO" >/dev/null 2>&1; then
  SECRET=staff-test-secret
  PSQL "UPDATE settings SET value = encode(sha256(convert_to('$SECRET', 'UTF8')), 'hex') WHERE key = 'gameserver.secret_sha256'" >/dev/null
  ok "$(curl -s -XPOST $B/api/ac/staff/gs_drops -H "$J" -d '{"gs":"guess","ids":["p1"]}' | jq -r .error)" "only the game server can do that" "gs_drops needs the game server's secret"
  (cd gameserver && PORT=$GS_PORT HOST=127.0.0.1 OPENWAR_API=$B GAMESERVER_SECRET=$SECRET GAMESERVER_DROP_POLL_MS=1000 exec "$DENO" run --allow-net --allow-env src/main.ts > "$GSLOG" 2>&1) & GS=$!
  for i in $(seq 100); do curl -s -m1 http://127.0.0.1:$GS_PORT/health >/dev/null && break; sleep 0.1; done
  # a player plays zombie mode on the game server; meanwhile a mod kicks them
  CLIENT=$(mktemp --suffix=.ts)
  cat > "$CLIENT" <<EOF
const ws = new WebSocket("ws://127.0.0.1:$GS_PORT/ws"); const seen: string[] = []; let t0 = 0;
ws.onopen = () => ws.send(JSON.stringify({ t: "hello", v: 1, token: "$(tok $PAL)", mode: "waves", map: "yard" }));
ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.t === "welcome") { seen.push("welcome"); t0 = Date.now(); console.log("IN"); } if (m.t === "err") { seen.push("err:" + m.code + ":" + m.msg); } };
ws.onclose = () => { console.log(JSON.stringify({ seen, after: t0 ? Date.now() - t0 : -1 })); Deno.exit(0); };
setTimeout(() => { console.log(JSON.stringify({ seen, after: -1 })); Deno.exit(0); }, 15000);
EOF
  OUT=$(mktemp)
  "$DENO" run --allow-net "$CLIENT" > "$OUT" 2>&1 & CL=$!
  for i in $(seq 100); do grep -q IN "$OUT" && break; sleep 0.1; done
  ok "$(head -1 "$OUT")" "IN" "the player is in a match"
  st $MOD act '{"action":"kick","target":"'$PAL'","reason":"griefing the team"}' >/dev/null
  wait $CL
  RES=$(tail -1 "$OUT")
  ok "$(echo "$RES" | jq -r '.seen[-1]')" "err:kick:A moderator removed you from this match: griefing the team" "kicked: dropped from the match with the reason"
  ok "$(echo "$RES" | jq '.after < 8000')" "true" "within the poll (seconds, not minutes)"
  "$DENO" run --allow-net "$CLIENT" > "$OUT" 2>&1
  ok "$(tail -1 "$OUT" | jq -r '.seen[0]')" "err:refused:A moderator removed you from this match: griefing the team" "and refused at the door if they come back before the kick ends"
  rm -f "$CLIENT" "$OUT"
else
  echo "  skip  (no deno: set DENO=/path/to/deno for the game-server part)"
fi

echo
echo "$pass passed, $fail failed"
[ $fail -eq 0 ]
