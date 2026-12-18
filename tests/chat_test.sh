#!/usr/bin/env bash
# Chat (server/migrations/109_chat.sql, gameserver/src/chat.ts): the normaliser and the filter (obfuscation caught,
# innocent words left alone), direct messages and party chat through the same judge (the new /api/ac/chat/send, the old
# /api/friends/send and /api/party/chat, and a trigger for anything else), masking on read by each player's setting,
# strikes and the automatic mute (growing, never a ban, logged as the system), reports from chat with the lines before
# them, the staff-only filter lists, the moderator's recent lines and deletes, the game server's gs_* calls; and, with
# Deno, the real game server's /chat socket against this API: identity from the token, a line reaching another player,
# a muted player refused, a mod's delete taken off the other page.
#
# Usage: DB=openwar_chat PORT=19802 GS_PORT=19812 tests/chat_test.sh
#   (the database is migrated, not dropped: every run makes its own players; BIN is the OkayScript server binary,
#    DENO the Deno binary for the game-server part, which is skipped without it)
set -u
cd "$(dirname "$0")/.."
DB=${DB:-openwar_chat}
PORT=${PORT:-19802}
GS_PORT=${GS_PORT:-19812}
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
LOG=$(mktemp); GSLOG=$(mktemp); OUT=$(mktemp); CLIENT=$(mktemp --suffix=.ts)
"$BIN" > "$LOG" 2>&1 & SERVER=$!
GS=""
trap 'kill $SERVER $GS 2>/dev/null; rm -f "$LOG" "$GSLOG" "$OUT" "$CLIENT"' EXIT
for i in $(seq 50); do curl -s -m1 $B/healthz >/dev/null && break; sleep 0.1; done

SECRET=chat-test-secret-$$
PSQL "UPDATE settings SET value = encode(sha256(convert_to('$SECRET', 'UTF8')), 'hex') WHERE key = 'gameserver.secret_sha256'" >/dev/null
PSQL "UPDATE settings SET value = '60' WHERE key = 'roles.actions_per_minute'" >/dev/null
PSQL "UPDATE settings SET value = '100' WHERE key = 'chat.strikes_to_mute'" >/dev/null   # (no automatic mutes until that part)

# ---- the normaliser and the filter, straight in SQL ----------------------------------------------------------------
mask() { PSQL "SELECT coalesce(chat_mask(\$t\$$1\$t\$), '(clean)')"; }
kind() { PSQL "SELECT coalesce((SELECT string_agg(k.kind, ',' ORDER BY k.rank) FROM chat_filter_kinds k
  WHERE chat_has_term(chat_allow_strip(chat_norm(\$t\$$1\$t\$)), k.kind) OR chat_pattern_hit(\$t\$$1\$t\$, chat_allow_strip(chat_norm(\$t\$$1\$t\$)), k.kind) IS NOT NULL
     OR (k.kind = 'link' AND chat_link_hit(\$t\$$1\$t\$, chat_norm(\$t\$$1\$t\$)))), 'clean')"; }

echo "-- the normaliser"
ok "$(PSQL "SELECT chat_norm('H3ll0 W0RLD')")" "hello world" "leetspeak and capitals"
ok "$(PSQL "SELECT chat_norm('sh!t | dick! +ea')")" "shit | dick! tea" "! | + are letters only in front of a letter"
ok "$(PSQL "SELECT chat_norm('рауре')")" "paype" "Cyrillic look-alikes"
ok "$(PSQL "SELECT chat_norm('ｆｕｌｌ 𝐛𝐨𝐥𝐝 ⓒⓘⓡⓒⓛⓔ')")" "full bold circle" "fullwidth, mathematical bold and circled letters"
ok "$(PSQL "SELECT chat_norm('café naïve')")" "cafe naive" "accents"
ok "$(PSQL "SELECT replace(chat_norm(E'f\u200bu\u00adc\u0301k'), chr(1), '_')")" "f_u_c_k" "zero-width, soft hyphen and combining marks become ignorable"
ok "$(PSQL "SELECT bool_and(length(chat_norm(t)) = length(t)) FROM unnest(ARRAY['Ünïcödé ｗｉｄｅ', E'a\u200bb', '𝓈𝒸𝓇𝒾𝓅𝓉', '\$\$\$ !!! 123']) t")" "t" "one character for one character (so a match is masked in place)"
ok "$(PSQL "SELECT chat_squeeze('freeee moneyyy')")" "fre money" "runs of a letter squeezed for phrase patterns"

echo "-- caught, however it is written (false negatives)"
ok "$(mask 'what the fuck')" "what the ****" "a plain word"
ok "$(mask 'FUCK')" "****" "in capitals"
ok "$(mask 'fuuuuuck')" "********" "repeated letters"
ok "$(mask 'f u c k off')" "* * * * off" "spaced out"
ok "$(mask 'f.u.c.k')" "*.*.*.*" "dotted"
ok "$(mask 'sh1t happens')" "**** happens" "leetspeak"
ok "$(mask 'ｆｕｃｋ')" "****" "fullwidth"
ok "$(mask 'fυck')" "****" "a Greek look-alike"
ok "$(PSQL "SELECT chat_mask(E'fu\\u200bck') = E'**\\u200b**'")" "t" "a zero-width space inside (masked around it)"
ok "$(mask 'motherfucker')" "mother******" "inside a longer word (a contains term)"
ok "$(mask 'you dick!')" "you ****!" "a word followed by punctuation"
ok "$(mask 'bitches be like')" "******* be like" "a prefix term takes its endings"
ok "$(kind 'you n1gg3r')" "hate" "a slur in leetspeak is hate"
ok "$(kind 'n i g g e r')" "hate" "a slur spaced out"
ok "$(kind 'kill yourself')" "hate" "a hateful phrase"
ok "$(kind 'FREE MONEY click here')" "scam" "a scam"
ok "$(kind 'freeee moneyyy')" "scam" "a scam with stretched words"
ok "$(kind 'give me ur passw0rd')" "scam" "asking for a password"
ok "$(kind 'mail me: bob.smith@example.com')" "pii,link" "an email address (personal details come first: the line says so)"
ok "$(kind 'bob at gmail dot com')" "pii,link" "an email spelled out"
ok "$(kind 'call me 07700 900123')" "pii" "a phone number"
ok "$(kind 'I live at 221 Baker Street')" "pii" "a home address"
ok "$(kind 'go to evil.com')" "link" "a link to another site"
ok "$(kind 'https://free-stuff.example/x')" "link" "a full address"
ok "$(kind 'evilsite dot com')" "link" "an address spelled out"
ok "$(kind 'join discord.gg/abc')" "link" "a Discord invite"
ok "$(kind 'sub to my channel')" "spam" "self-promotion"

echo "-- left alone (false positives)"
for t in "Scunthorpe United won" "I passed the class" "an assassin in the cockpit" "Hancock had a cocktail" "grab some shiitake" \
         "therapists do analysis" "spicy raccoon" "I have \$1000000000 cash" "meet at the bank at 5" "opendistrict.gg is the best" \
         "www.opendistrict.gg/play" "e.g. this, i.e. that" "wave 12 done" "lol.ok" "glass of water" "pass me the shotgun" \
         "dickens wrote books" "the retardant foam" "I'll kill you in the arena" "my number is 7"; do
  ok "$(kind "$t")|$(mask "$t")" "clean|(clean)" "\"$t\""
done

# ---- players -----------------------------------------------------------------------------------------------------
R=$$$RANDOM
reg() { curl -s -XPOST $B/api/register -H "$J" -d "{\"username\":\"$1\",\"password\":\"$1-password-1\"}" | jq -r .token; }
pid() { PSQL "SELECT id FROM players WHERE username = '$1'"; }
ADM=a$R; MOD=m$R; ALI=x$R; BOB=y$R; CAT=z$R; OWN=o$R
for u in $OWN $ADM $MOD $ALI $BOB $CAT; do eval "T_$u=\$(reg $u)"; done
tok() { eval "echo \$T_$1"; }
post() { curl -s -XPOST $B$2 -H "$J" -H "Authorization: Bearer $(tok $1)" -d "$3"; }
code() { curl -s -o /dev/null -w '%{http_code}' -XPOST $B$2 -H "$J" -H "Authorization: Bearer $(tok $1)" -d "$3"; }
chat() { post $1 /api/ac/chat/$2 "$3"; }
PSQL "SELECT staff_set_owner($(pid $OWN))" >/dev/null
post $OWN /api/ac/staff/grant '{"target":"'$ADM'","role":"admin","reason":"chat test"}' >/dev/null
post $ADM /api/ac/staff/grant '{"target":"'$MOD'","role":"mod","reason":"chat test"}' >/dev/null
post $ALI /api/friends/request '{"name":"'$BOB'"}' >/dev/null; post $BOB /api/friends/accept '{"name":"'$ALI'"}' >/dev/null
post $ALI /api/party/create '{}' >/dev/null
PARTY=$(post $ALI /api/party/status '' | jq -r .party.id)
post $ALI /api/party/invite '{"name":"'$BOB'"}' >/dev/null; post $BOB /api/party/accept '{"party":'$PARTY'}' >/dev/null

echo "-- direct messages through the judge"
ok "$(chat $ALI send '{"kind":"dm","to":'$(pid $BOB)',"text":"hey, ready for the raid?"}' | jq -c '[.ok, (.line.id | test("^d[0-9]+$")), .to == ['$(pid $ALI)','$(pid $BOB)']]')" "[true,true,true]" "a clean message goes, with its page id and who should see it live"
ok "$(chat $ALI send '{"kind":"dm","to":'$(pid $BOB)',"text":"what the fuck happened"}' | jq -r .ok)" "true" "profanity is not refused"
ok "$(chat $BOB history '{"channel":"dm:'$(pid $ALI)'"}' | jq -r '.lines[-1].body')" "what the **** happened" "it is masked for a reader by default"
ok "$(chat $BOB prefs '{"showProfanity":true}' | jq -r .showProfanity)" "true" "a player chooses to see profanity"
ok "$(chat $BOB history '{"channel":"dm:'$(pid $ALI)'"}' | jq -r '.lines[-1].body')" "what the fuck happened" "and then sees the words"
ok "$(post $BOB /api/friends/messages '{"id":'$(pid $ALI)'}' | jq -r '.messages[-1].body')" "what the fuck happened" "the old thread follows the same setting"
ok "$(post $ALI /api/friends/messages '{"id":'$(pid $BOB)'}' | jq -r '.messages[-1].body')" "what the **** happened" "while the sender (default) sees it masked"
B0=$(PSQL "SELECT count(*) FROM direct_messages WHERE from_id = $(pid $ALI)")
ok "$(chat $ALI send '{"kind":"dm","to":'$(pid $BOB)',"text":"my email is a.b@example.com"}' | jq -c '[.ok, .code]')" '[false,"pii"]' "personal details are refused with a gentle note"
ok "$(post $ALI /api/friends/send '{"id":'$(pid $BOB)',"text":"free money at evil.com"}' | jq -c '[.blocked != null, .code, (.messages | length > 0)]')" '[true,"scam",true]' "the old /api/friends/send: refused, the thread still comes back, with why"
ok "$(PSQL "SELECT count(*) FROM direct_messages WHERE from_id = $(pid $ALI)")" "$B0" "neither was stored"
ok "$(chat $CAT send '{"kind":"dm","to":'$(pid $BOB)',"text":"hi"}' | jq -r .error)" "you can only message your friends" "friends only, as before"
ok "$(PSQL "INSERT INTO direct_messages (from_id, to_id, body) VALUES ($(pid $ALI), $(pid $BOB), 'kill yourself')" 2>&1 | grep -c 'hate or harassment')" "1" "the backstop trigger refuses a blocked line written any other way"

echo "-- party chat through the judge"
ok "$(chat $ALI send '{"kind":"party","text":"to the bank, crew"}' | jq -c '[.ok, (.to | length)]')" "[true,2]" "a party line goes to both members"
ok "$(post $ALI /api/party/chat '{"text":"to the bank, crew"}' | jq -r '.code')" "spam" "the same line again (old endpoint) is spam"
ok "$(post $ALI /api/party/chat '{"text":"go to scamsite dot ru"}' | jq -c '[.blocked != null, .code, (.party.chat | length > 0)]')" '[true,"link",true]' "a link in party chat is refused, the party comes back"
ok "$(post $BOB /api/party/chat '{"text":"you are a bitch"}' | jq -r '.party.chat[-1].body')" "you are a bitch" "Bob (who shows profanity) sees his own line"
ok "$(post $ALI /api/party/status '' | jq -r '.party.chat[-1].body')" "you are a *****" "Alice sees it masked"
ok "$(chat $ALI history '{"channel":"party"}' | jq -r '.lines[-1] | "\(.body)|\(.from.name)|\(.id | test("^p"))"')" "you are a *****|$BOB|true" "party history, masked for her"

echo "-- strikes and the automatic mute (never a ban)"
PSQL "UPDATE settings SET value = '3' WHERE key = 'chat.strikes_to_mute'" >/dev/null
PSQL "UPDATE chat_strikes SET used = true WHERE player_id = $(pid $ALI)" >/dev/null   # (the spam and the link above were strikes too)
ok "$(chat $ALI send '{"kind":"party","text":"n1gg3r"}' | jq -r .code)" "hate" "strike one"
ok "$(chat $ALI send '{"kind":"party","text":"f@ggot"}' | jq -r .code)" "hate" "strike two"
R3=$(chat $ALI send '{"kind":"party","text":"free money pls"}')
ok "$(echo "$R3" | jq -r '"\(.code)|\(.muted)"')" "scam|You are muted for 5 minutes for repeated blocked messages" "strike three mutes for chat.automute_minutes"
ok "$(PSQL "SELECT by_id IS NULL, reason LIKE 'Automatic:%', round(extract(epoch FROM until - created_at) / 60) FROM player_sanctions WHERE player_id = $(pid $ALI) AND kind = 'mute' ORDER BY id DESC LIMIT 1")" "t|t|5" "a player_sanctions mute by nobody (the system), 5 minutes"
ok "$(PSQL "SELECT who IS NULL, details->>'by' FROM staff_log WHERE action = 'auto_mute' AND target = $(pid $ALI) ORDER BY id DESC LIMIT 1")" "t|system" "logged in staff_log as the system"
ok "$(chat $ALI send '{"kind":"party","text":"hello?"}' | jq -c '[.ok, .code, (.line | test("^You are muted for [0-9]+ minutes?$"))]')" '[false,"muted",true]' "a muted player is told \"You are muted for N minutes\""
ok "$(post $ALI /api/party/chat '{"text":"hello?"}' | jq -r .error | grep -c '^You are muted for')" "1" "the old endpoint still answers a mute as an error"
ok "$(curl -s $B/api/ac/staff/list | jq -r "[.muted[] | select(. == $(pid $ALI))] | length")" "1" "on the public mute list"
# the mute lifted, three more strikes: three times as long
PSQL "UPDATE player_sanctions SET until = now() - interval '1 second' WHERE player_id = $(pid $ALI) AND kind = 'mute'" >/dev/null
for t in "kys" "kill yourself" "retard"; do chat $ALI send '{"kind":"party","text":"'"$t"'"}' >/dev/null; done
ok "$(PSQL "SELECT round(extract(epoch FROM until - created_at) / 60) FROM player_sanctions WHERE player_id = $(pid $ALI) AND kind = 'mute' ORDER BY id DESC LIMIT 1")" "15" "the second automatic mute grows (x chat.automute_growth)"
PSQL "UPDATE player_sanctions SET until = now() - interval '1 second' WHERE player_id = $(pid $ALI) AND kind = 'mute'" >/dev/null
PSQL "UPDATE settings SET value = '20' WHERE key = 'chat.automute_max_minutes'" >/dev/null
for t in "kys" "kill yourself" "retard"; do chat $ALI send '{"kind":"party","text":"'"$t"'"}' >/dev/null; done
ok "$(PSQL "SELECT round(extract(epoch FROM until - created_at) / 60) FROM player_sanctions WHERE player_id = $(pid $ALI) AND kind = 'mute' ORDER BY id DESC LIMIT 1")" "20" "and stops at chat.automute_max_minutes"
ok "$(PSQL "SELECT count(*) FROM ac_bans WHERE player_id = $(pid $ALI)")|$(PSQL "SELECT banned_until IS NULL FROM players WHERE id = $(pid $ALI)")" "0|t" "never a ban"
ok "$(chat $ALI send '{"kind":"party","text":"pii: 07700 900123"}' | jq -r .code)" "muted" "(still muted)"
PSQL "UPDATE player_sanctions SET until = now() - interval '1 second' WHERE player_id = $(pid $ALI) AND kind = 'mute'" >/dev/null
PSQL "UPDATE settings SET value = '240' WHERE key = 'chat.automute_max_minutes'" >/dev/null
for i in 1 2 3; do chat $ALI send '{"kind":"party","text":"call me on 07700 90012'$i'"}' >/dev/null; done
ok "$(chat $ALI send '{"kind":"party","text":"all good now"}' | jq -r .ok)" "true" "personal details refused three times: no strikes (a gentle note), no mute"

echo "-- the game server's calls"
gs() { curl -s -XPOST $B/api/ac/chat/$1 -H "$J" ${3:+-H "Authorization: Bearer $(tok $3)"} -d "$2"; }
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/chat/gs_send -H "$J" -H "Authorization: Bearer $(tok $BOB)" -d '{"channel":"global","text":"hi"}')" "403" "gs_send needs the game server's secret"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/chat/gs_send -H "$J" -H "Authorization: Bearer $(tok $BOB)" -d '{"gs":"wrong","channel":"global","text":"hi"}')" "403" "and the right one"
ok "$(gs gs_hello '{"gs":"'$SECRET'"}' $MOD | jq -c '[.name, .role, (.perms | index("chat.delete") != null), .guest, .muted]')" "[\"$MOD\",\"mod\",true,false,null]" "gs_hello: who the token is, from the database"
ok "$(curl -s -o /dev/null -w '%{http_code}' -XPOST $B/api/ac/chat/gs_hello -H "$J" -d '{"gs":"'$SECRET'"}')" "401" "gs_hello with no token: 401"
G1=$(gs gs_send '{"gs":"'$SECRET'","channel":"global","text":"anyone up for a heist? shit yeah"}' $BOB)
ok "$(echo "$G1" | jq -c '[.ok, (.id | test("^c[0-9]+$")), .body, .masked, .name]')" "[true,true,\"anyone up for a heist? shit yeah\",\"anyone up for a heist? **** yeah\",\"$BOB\"]" "gs_send: judged, kept, with the masked words for readers who want them"
GID=$(echo "$G1" | jq -r .id)
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"global","text":"go to evil.com"}' $BOB | jq -r .code)" "link" "gs_send refuses what the filter refuses"
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"global","text":"HEY EVERYONE WHERE IS THE BANK"}' $BOB | jq -r .body)" "Hey everyone where is the bank" "a wall of capitals is written in lower case"
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"secret-room","text":"x"}' $BOB | jq -r .error)" "which channel?" "only known channels"
ok "$(chat $CAT history '{"channel":"global"}' | jq -r "[.lines[] | select(.id == \"$GID\")][0].body")" "anyone up for a heist? **** yeah" "global history (masked for Cat)"
LH=tag$((RANDOM % 1000))
gs gs_send '{"gs":"'$SECRET'","channel":"local","text":"local hello '$LH'"}' $BOB >/dev/null
ok "$(chat $CAT history '{"channel":"local"}' | jq -r '[.lines[] | select(.body == "local hello '$LH'")] | length')" "1" "local history"
PSQL "UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-0.1276, 51.5072), 4326) WHERE id = $(pid $BOB)" >/dev/null
ok "$(gs gs_where '{"gs":"'$SECRET'","ids":["p'$(pid $BOB)'","p'$(pid $CAT)'"]}' | jq -c ".where[\"p$(pid $BOB)\"]")" "[-0.1276,51.5072]" "gs_where: the server's position of a player"
ok "$(gs gs_member '{"gs":"'$SECRET'","channel":"table:bj:1"}' $BOB | jq -r .member)" "false" "gs_member: not at a casino table"
ok "$(chat $CAT history '{"channel":"table:bj:1"}' | jq -r .error)" "you are not at that table" "a table's history only for who sits there"
post $CAT /api/empire/bjtable '{"action":"join","table":1}' >/dev/null
ok "$(gs gs_member '{"gs":"'$SECRET'","channel":"table:bj:1"}' $CAT | jq -r .member)" "true" "gs_member: sitting at a blackjack table, a member of its chat"
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"table:bj:1","text":"hit me"}' $CAT | jq -r .ok)|$(chat $CAT history '{"channel":"table:bj:1"}' | jq -r '.lines[-1].body')" "true|hit me" "a table line, and the table's history for who sits there"
post $CAT /api/empire/bjtable '{"action":"leave"}' >/dev/null
ok "$(gs gs_strike '{"gs":"'$SECRET'","kind":"spam"}' $CAT | jq -r .ok)" "true" "gs_strike: a flood counted"

echo "-- reports from chat"
ok "$(chat $CAT report '{"message":"'$GID'","note":"rude"}' | jq -r .ok)" "true" "a player reports a live line"
ok "$(PSQL "SELECT reason, context->>'source', context->'message'->>'body', context->'message'->>'channel', jsonb_typeof(context->'before') FROM ac_reports WHERE reporter_id = $(pid $CAT) ORDER BY id DESC LIMIT 1")" "abuse|chat|anyone up for a heist? shit yeah|global|array" "it is in ac_reports with the line and the lines before it"
ok "$(chat $CAT report '{"message":"'$GID'"}' | jq -r .line)" "Added to your report. A moderator will look at it." "a second line while the report is open is added to it"
DM1=$(PSQL "SELECT 'd' || id FROM direct_messages WHERE from_id = $(pid $ALI) ORDER BY id DESC LIMIT 1")
ok "$(chat $CAT report '{"message":"'$DM1'"}' | jq -r .error)" "no such message" "nobody reports a direct message they were not in"
ok "$(chat $BOB report '{"message":"'$DM1'","reason":"abuse"}' | jq -r .ok)" "true" "the recipient can"
ok "$(PSQL "SELECT jsonb_array_length(context->'before') > 0 FROM ac_reports WHERE reporter_id = $(pid $BOB) ORDER BY id DESC LIMIT 1")" "t" "with the conversation before it"
ok "$(chat $BOB report '{"message":"'$GID'"}' | jq -r .error)" "you cannot report yourself" "not your own line"
ok "$(post $MOD /api/ac/staff/reports '{}' | jq -r "[.reports[] | select(.subject == \"$BOB\" and .context.source == \"chat\")][0].context.message.body")" "anyone up for a heist? shit yeah" "the Staff panel's queue carries the context"

echo "-- moderation: recent lines and deletes"
ok "$(code $CAT /api/ac/chat/recent '{}')" "403" "a player cannot read the moderator's view"
ok "$(chat $MOD recent '{"channel":"global"}' | jq -r "[.lines[] | select(.id == \"$GID\")][0].from.name")" "$BOB" "a mod sees recent global lines"
ok "$(chat $MOD recent '{"channel":"party"}' | jq -r '.lines | length > 0')" "true" "and party lines"
LAST=$(gs gs_deleted '{"gs":"'$SECRET'"}' | jq -r .last)
ok "$(post $CAT /api/ac/staff/act '{"action":"delete_message","message":"'$GID'","reason":"rude words"}' | jq -r .error)" "staff only" "a player cannot delete"
ok "$(post $MOD /api/ac/staff/act '{"action":"delete_message","message":"'$GID'","reason":"rude words"}' | jq -c '[.ok, .id]')" "[true,\"$GID\"]" "a mod deletes a live line by its page id"
ok "$(PSQL "SELECT deleted_at IS NOT NULL, delete_reason FROM chat_messages WHERE id = ${GID#c}")" "t|rude words" "kept, marked deleted, with the reason"
ok "$(chat $CAT history '{"channel":"global"}' | jq -r "[.lines[] | select(.id == \"$GID\")] | length")" "0" "gone from history"
ok "$(gs gs_deleted '{"gs":"'$SECRET'","after":'$LAST'}' | jq -c ".ids")" "[\"$GID\"]" "gs_deleted tells the game server (to take it off every page)"
PL=$(PSQL "SELECT 'p' || id FROM party_chat WHERE player_id = $(pid $BOB) ORDER BY id DESC LIMIT 1")
ok "$(post $MOD /api/ac/staff/act '{"action":"delete_message","message":"'$PL'","reason":"rude words"}' | jq -r .ok)" "true" "a party line by its page id (104's delete)"
ok "$(gs gs_deleted '{"gs":"'$SECRET'","after":'$LAST'}' | jq -c ".ids")" "[\"$GID\",\"$PL\"]" "and the game server hears of it too"
ok "$(post $MOD /api/ac/staff/player '{"id":'$(pid $BOB)'}' | jq -r '[.chat[] | select(.kind == "chat")] | length > 0')" "true" "a player's card shows their live lines too"

echo "-- the filter lists: staff-only, admins edit"
ok "$(code $CAT /api/ac/chat/filter '{}')" "403" "a player cannot read the lists"
ok "$(code $MOD /api/ac/chat/filter_edit '{"op":"add","list":"term","term":"zorbo","kind":"profanity"}')" "403" "a mod cannot edit them (chat.filter)"
ok "$(chat $ADM filter '{}' | jq -c '[(.terms | length > 10), (.patterns | length > 5), (.allow | index({}) == null), ([.kinds[].kind] | index("hate") != null)]')" "[true,true,true,true]" "an admin reads every list"
ok "$(chat $ADM filter_edit '{"op":"add","list":"term","term":"zorbo","kind":"profanity","mode":"prefix"}' | jq -r .ok)" "true" "an admin adds a word"
ok "$(PSQL "SELECT chat_mask('you zorbos')")" "you ******" "it is masked at once (the cache is rebuilt)"
ZID=$(chat $ADM filter '{}' | jq -r '.terms[] | select(.term == "zorbo") | .id')
ok "$(chat $ADM filter_edit '{"op":"disable","list":"term","id":'$ZID'}' | jq -r .ok)|$(PSQL "SELECT coalesce(chat_mask('you zorbos'), 'clean')")" "true|clean" "disabled: no longer masked"
ok "$(chat $ADM filter_edit '{"op":"remove","list":"term","id":'$ZID'}' | jq -r '[.terms[] | select(.term == "zorbo")] | length')" "0" "removed"
ok "$(chat $ADM filter_edit '{"op":"add","list":"pattern","kind":"scam","pattern":"(unclosed"}' | jq -r .error)" "that pattern is not a valid regular expression" "a broken pattern is refused"
ok "$(chat $ADM filter_edit '{"op":"add","list":"pattern","kind":"scam","pattern":"\\mcheap gold\\M","line":"No gold selling."}' | jq -r .ok)" "true" "a phrase pattern is added"
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"global","text":"cheap g0ld here"}' $CAT | jq -r .line)" "No gold selling." "and refuses with its own line"
ok "$(chat $ADM filter_edit '{"op":"add","list":"allow","word":"cockatoo"}' | jq -r .ok)" "true" "an allowed word is added"
ok "$(chat $ADM filter_edit '{"op":"kind","kind":"profanity","action":"block"}' | jq -r '.kinds[] | select(.kind == "profanity") | .action')" "block" "a kind's action changes (profanity blocked)"
ok "$(gs gs_send '{"gs":"'$SECRET'","channel":"global","text":"oh shit"}' $CAT | jq -r .code)" "profanity" "and the judge follows it"
chat $ADM filter_edit '{"op":"kind","kind":"profanity","action":"mask"}' >/dev/null
ok "$(chat $ADM filter_edit '{"op":"setting","key":"chat.local_metres","value":"800"}' | jq -r '.settings["chat.local_metres"]')" "800" "a chat setting changes"
ok "$(chat $ADM filter_edit '{"op":"setting","key":"roles.mute_max_minutes","value":"1"}' | jq -r .error)" "no such chat setting" "only chat settings"
ok "$(chat $ADM filter_test '{"text":"fr33 m0ney at evil.com"}' | jq -c .hits)" '["scam","link"]' "filter_test says what a line would hit"
ok "$(PSQL "SELECT count(*) FROM staff_log WHERE who = $(pid $ADM) AND action LIKE 'filter_%'")" "8" "every change is in the staff log"

# ---- the real game server against this API -----------------------------------------------------------------------
if command -v "$DENO" >/dev/null 2>&1; then
  echo "-- the game server's /chat"
  (cd gameserver && PORT=$GS_PORT HOST=127.0.0.1 OPENWAR_API=$B GAMESERVER_SECRET=$SECRET exec "$DENO" run --allow-net --allow-env src/main.ts > "$GSLOG" 2>&1) & GS=$!
  for i in $(seq 100); do curl -s -m1 http://127.0.0.1:$GS_PORT/health >/dev/null && break; sleep 0.1; done
  PSQL "UPDATE player_sanctions SET until = now() - interval '1 second' WHERE player_id = $(pid $ALI) AND kind = 'mute'" >/dev/null
  post $MOD /api/ac/staff/act '{"action":"mute","target":"'$CAT'","minutes":15,"reason":"testing the mute"}' >/dev/null
  cat > "$CLIENT" <<EOF
const url = "ws://127.0.0.1:$GS_PORT/chat";
const open = (token: string, extra: Record<string, unknown> = {}): Promise<{ ws: WebSocket; got: any[] }> => new Promise((res) => {
  const ws = new WebSocket(url), got: any[] = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); got.push(m); if (m.t === "welcome" || m.t === "err") res({ ws, got }); };
  ws.onopen = () => ws.send(JSON.stringify({ t: "hello", v: 1, token, ...extra }));
});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bob = await open("$(tok $BOB)", { name: "Admin", role: "owner" }), ali = await open("$(tok $ALI)"), cat = await open("$(tok $CAT)"), mod = await open("$(tok $MOD)"), bad = await open("nope");
const w = bob.got.find((m) => m.t === "welcome");
console.log("identity", w.you.name === "$BOB" && w.you.role === null);
console.log("badtoken", bad.got.some((m) => m.t === "err" && m.msg === "sign in to chat"));
console.log("catmuted", (cat.got.find((m) => m.t === "welcome").muted?.line ?? "").startsWith("You are muted for"));
bob.ws.send(JSON.stringify({ t: "say", ch: "global", text: "evening all, damn fine night", n: 1 }));
await wait(1200);
const line = ali.got.find((m) => m.t === "msg")?.m;
console.log("delivered", line?.from?.name === "$BOB" && line?.body === "evening all, damn fine night");
cat.ws.send(JSON.stringify({ t: "say", ch: "global", text: "let me talk", n: 2 }));
await wait(800);
const no = cat.got.find((m) => m.t === "no");
console.log("mutedrefused", no?.code === "muted" && /^You are muted for \d+ minutes?$/.test(no.line) && !ali.got.some((m) => m.t === "msg" && m.m.body === "let me talk"));
bob.ws.send(JSON.stringify({ t: "say", ch: "local", text: "free money at evil.com", n: 3 }));
await wait(800);
console.log("blocked", bob.got.some((m) => m.t === "no" && m.n === 3 && m.code === "scam") && !ali.got.some((m) => m.t === "msg" && /evil/.test(m.m.body)));
ali.ws.send(JSON.stringify({ t: "say", ch: "dm:$(pid $BOB)", text: "psst, the vault", n: 4 }));
await wait(1200);
const dm = bob.got.find((m) => m.t === "msg" && m.m.ch === "dm:$(pid $ALI)");
console.log("dm", dm?.m.body === "psst, the vault" && !cat.got.some((m) => m.t === "msg" && m.m.body === "psst, the vault"));
mod.ws.send(JSON.stringify({ t: "del", id: line?.id, reason: "testing deletes" }));
await wait(1200);
console.log("deleted", ali.got.some((m) => m.t === "del" && m.id === line?.id) && bob.got.some((m) => m.t === "del" && m.id === line?.id));
for (const s of [bob, ali, cat, mod]) s.ws.close();
Deno.exit(0);
EOF
  "$DENO" run --allow-net "$CLIENT" > "$OUT" 2>&1
  for k in identity badtoken catmuted delivered mutedrefused blocked dm deleted; do
    ok "$(grep "^$k " "$OUT" | cut -d' ' -f2)" "true" "game server: $k"
  done
  [ "$fail" -gt 0 ] && { echo "client:"; cat "$OUT"; echo "game server:"; tail -20 "$GSLOG"; }
else
  echo "  skip  (no deno: set DENO=/path/to/deno for the game-server part)"
fi

echo
echo "chat: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
