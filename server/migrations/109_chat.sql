-- 109_chat: chat that the server decides (owner, 2026-12-18: better chat features, "a chat filter and moderation",
-- and the server has the final say on what is sent). Numbered 109: 105 is free on main, 106 and 107 are the city's and
-- 108 is held for an anti-cheat helper.
--
-- Before this, the map's chat ("say" over Supabase Realtime, client/src/maplive.ts) never reached a server: names and
-- ids were whatever a page announced, and a muted player with a modified page could still be heard. Now every chat line
-- goes through one judge here, chat_judge(), whichever way it came:
--   * live chat (local, global and match channels) is carried by the game server's /chat socket (gameserver/src/
--     chat.ts). The game server knows who a socket is from the player's session token (asked here, never what the page
--     says), keeps the fast limits (a token bucket per channel kind), and asks POST /api/ac/chat/gs_send with its
--     secret and the player's token for each line. That call is the judge, the mute check, the strike count and the
--     write to chat_messages at once, and only an accepted line is fanned out to the channel's members. One round trip
--     per accepted line (the game server's limits bound how many) keeps a single filter, in SQL, for everything;
--   * party chat and direct messages stay in their own tables (party_chat, direct_messages). Both old endpoints
--     (/api/party/chat, /api/friends/send) and the new /api/ac/chat/send go through the same judge, and a trigger on
--     both tables refuses anything blocked that some other code path might insert;
--   * profanity is not refused but masked when it is read, for each reader by their own setting (chat_prefs,
--     default masked), so the same line can show "****" to one player and the word to another who chose to see it.
--
-- The filter is data, in tables staff edit from the Staff panel (permission chat.filter, admins and the owner):
--   chat_filter_kinds     each kind of trouble and what it does: hate (block, strike), profanity (mask), scam (block,
--                         strike), pii (block, no strike: a gentle note, it is for the player's own safety), link
--                         (block, strike), spam (block, strike). The action, the strike and the line shown are editable.
--   chat_filter_terms     words, matched on the normalised text (below) as a whole word, a word start ("prefix") or
--                         anywhere ("contains")
--   chat_filter_patterns  regular expressions for phrases (scams: "give me your password"; personal details: phone
--                         numbers, emails, home addresses; spam), on the normalised text or the raw text
--   chat_filter_allow     words that are never a match (the "Scunthorpe" list: scunthorpe, cockpit, assassin ...)
--
-- The normaliser, chat_norm(text): lower case; homoglyphs (Cyrillic and Greek look-alikes, fullwidth letters, the
-- mathematical, circled, squared and regional-indicator letters) and accents to plain letters; leetspeak (0 o, 1 i,
-- 3 e, 4 a, 5 s, 7 t, 8 b, 9 g, @ a, $ s, ! i, | i, + t); zero-width characters, soft hyphens and combining marks to an
-- ignorable character. It maps every character to exactly one character, so a match found in the normalised text is
-- at the same place in what the player wrote, and only those letters are masked. A term is turned into a pattern that
-- also takes repeated letters ("fuuuuck") and letters spaced out evenly ("f u c k", "f.u.c.k"); word and prefix terms
-- need a non-letter before them, which is what keeps "Scunthorpe" and "assassin" clean.
--
-- Links are allowed only to the game's own domains (chat.link_allow); everything else that looks like an address,
-- written out or spelled ("dot com"), is refused. Spam: the same line again within chat.repeat_seconds, a wall of
-- capitals (chat.caps_min_letters letters, chat.caps_ratio of them capitals: written in lower case, or refused if
-- chat.caps_action is 'block'), a run of one character (cut to four), and flooding (the game server's limits; repeated
-- flooding counts as a spam strike through gs_strike).
--
-- Escalation, all settings: a refused line whose kind has `strike` is a strike (chat_strikes). chat.strikes_to_mute
-- strikes within chat.strike_window_minutes mute the player automatically for chat.automute_minutes, times
-- chat.automute_growth for each automatic mute in the last chat.automute_memory_hours, at most chat.automute_max_minutes.
-- The mute is a player_sanctions row with no by_id (shown as "the system") and a staff_log row with no who and
-- details.by = 'system'. Never a ban: nothing here calls ac_ban.
--
-- Moderation:
--   * staff with chat.delete see recent lines per channel (/api/ac/chat/recent) and delete any of them; a live line is
--     kept with deleted_at (its words stay in the staff log, as 104 does for party and direct messages). The game server
--     removes a deleted line from every page at once (it is told through the socket by the moderator's page, and it
--     reads the staff log every few seconds for deletes made elsewhere: /api/ac/chat/gs_deleted);
--   * a player reports a line (/api/ac/chat/report {message}): the report goes to 071's ac_reports with the line and
--     the lines before it in that channel in the new ac_reports.context, which the Staff panel's Reports tab shows;
--   * mute from chat is 104's staff act (chat.mute, with a reason): this file adds nothing for it.
--
-- Every path is /api/ac/chat/<name>, forwarded by both the OkayScript server and the SQL API through ac_request, like
-- 104's /api/ac/staff/*: no server rebuild.
--   player:      history, dms, send (party and dm), report, prefs
--   staff:       recent (chat.delete), filter, filter_edit, filter_test (chat.filter)
--   game server: gs_hello, gs_send, gs_strike, gs_member (with the player's token) and gs_where, gs_deleted (secret only)

INSERT INTO settings (key, value) VALUES
    ('chat.max_length', '200'),             -- characters in a live line (party and direct messages keep dm.max_length)
    ('chat.history', '50'),                 -- lines of history a page gets per channel
    ('chat.keep_days', '30'),               -- how long live lines are kept (for history, reports and moderation)
    ('chat.local_metres', '500'),           -- "local": players within this distance on the map (server-side positions)
    ('chat.local_history_minutes', '60'),   -- how far back local history goes
    ('chat.global_gap_seconds', '8'),       -- the game server: one global line per this many seconds
    ('chat.local_per_10s', '5'),            -- the game server: local and match lines per 10 seconds
    ('chat.party_per_10s', '5'),            -- party lines per 10 seconds
    ('chat.dm_per_10s', '6'),               -- direct messages per 10 seconds
    ('chat.flood_strike_after', '4'),       -- the game server: refusals for flooding in a minute that make a spam strike
    ('chat.repeat_seconds', '60'),          -- the same line again within this is spam
    ('chat.caps_min_letters', '12'),        -- a wall of capitals: at least this many letters ...
    ('chat.caps_ratio', '0.7'),             -- ... and this share of them capitals
    ('chat.caps_action', 'lower'),          -- 'lower' (written in lower case) or 'block'
    ('chat.strike_window_minutes', '10'),
    ('chat.strikes_to_mute', '3'),
    ('chat.automute_minutes', '5'),
    ('chat.automute_growth', '3'),
    ('chat.automute_max_minutes', '240'),
    ('chat.automute_memory_hours', '24'),
    ('chat.link_allow', 'opendistrict.gg'), -- comma-separated domains links may point at (and their subdomains)
    ('chat.link_tlds', 'com,net,org,io,gg,ly,me,co,xyz,ru,tk,app,dev,link,site,shop,info,biz,tv,us,uk,de,fr,nl,cc,top,online,live,store,club,page,ws,to,sh,gl,su,cn,ga,ml,cf,gq,pw,win,bid,icu,cam,lol,fun'),
    ('chat.report_context', '10'),          -- lines before a reported line kept with the report
    ('chat.recent_limit', '100')            -- lines a moderator sees per page of /recent
ON CONFLICT (key) DO NOTHING;

-- ---- tables -------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS chat_filter_kinds (
    kind    text PRIMARY KEY CHECK (kind ~ '^[a-z]{2,16}$'),
    action  text NOT NULL CHECK (action IN ('block', 'mask', 'off')),
    strike  boolean NOT NULL DEFAULT false,
    rank    integer NOT NULL,              -- the order kinds are checked in (the first that blocks says why)
    line    text NOT NULL                  -- what the sender is told
);
INSERT INTO chat_filter_kinds (kind, action, strike, rank, line) VALUES
    ('hate', 'block', true, 1, 'That message breaks the chat rules (hate or harassment), so it was not sent.'),
    ('scam', 'block', true, 2, 'That looks like a scam, so it was not sent. Staff will never ask for your password.'),
    ('pii', 'block', false, 3, 'For your safety, personal details like phone numbers, emails and home addresses can''t be shared in chat.'),
    ('link', 'block', true, 4, 'Links to other sites can''t be posted in chat.'),
    ('spam', 'block', true, 5, 'That looks like spam, so it was not sent.'),
    ('profanity', 'mask', false, 6, 'Please keep it clean.')
ON CONFLICT (kind) DO NOTHING;

CREATE TABLE IF NOT EXISTS chat_filter_terms (
    id        bigserial PRIMARY KEY,
    term      text NOT NULL CHECK (length(term) BETWEEN 2 AND 40),
    kind      text NOT NULL REFERENCES chat_filter_kinds(kind) ON DELETE CASCADE,
    mode      text NOT NULL DEFAULT 'word' CHECK (mode IN ('word', 'prefix', 'contains')),
    enabled   boolean NOT NULL DEFAULT true,
    note      text,
    added_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    added_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (term, kind)
);

CREATE TABLE IF NOT EXISTS chat_filter_patterns (
    id        bigserial PRIMARY KEY,
    kind      text NOT NULL REFERENCES chat_filter_kinds(kind) ON DELETE CASCADE,
    target    text NOT NULL DEFAULT 'norm' CHECK (target IN ('norm', 'raw')),
    pattern   text NOT NULL CHECK (length(pattern) BETWEEN 2 AND 400),
    line      text,                        -- overrides the kind's line
    enabled   boolean NOT NULL DEFAULT true,
    note      text,
    added_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    added_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (kind, pattern)
);

CREATE TABLE IF NOT EXISTS chat_filter_allow (
    id        bigserial PRIMARY KEY,
    word      text NOT NULL UNIQUE CHECK (word ~ '^[a-z]{3,40}$'),
    note      text,
    added_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    added_at  timestamptz NOT NULL DEFAULT now()
);

-- the terms of each kind and mode as one regular expression, rebuilt whenever terms change
CREATE TABLE IF NOT EXISTS chat_filter_cache (
    kind  text NOT NULL,
    mode  text NOT NULL,
    core  text NOT NULL,                   -- the alternation of the terms' patterns (no boundaries)
    re    text NOT NULL,                   -- with the mode's boundaries
    PRIMARY KEY (kind, mode)
);

-- the normaliser's map (one row): translate(lower(text), src, dst)
CREATE TABLE IF NOT EXISTS chat_norm_map (
    one  boolean PRIMARY KEY DEFAULT true CHECK (one),
    src  text NOT NULL,
    dst  text NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id             bigserial PRIMARY KEY,
    channel        text NOT NULL,           -- 'global', 'local', 'match:<id>', 'table:bj:<id>', 'table:rl:<id>'
    kind           text NOT NULL CHECK (kind IN ('global', 'local', 'match')),
    player_id      bigint REFERENCES players(id) ON DELETE SET NULL,
    name           text NOT NULL,
    body           text NOT NULL,           -- what was said (after the judge: capitals walls lowered, runs cut)
    masked         text,                    -- the same with profanity masked (null: nothing to mask)
    norm           text NOT NULL,           -- for the repeat check
    pos            geometry(Point, 4326),   -- where the sender was (local)
    at             timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz,
    deleted_by     bigint REFERENCES players(id) ON DELETE SET NULL,
    delete_reason  text
);
CREATE INDEX IF NOT EXISTS chat_messages_channel ON chat_messages (channel, id DESC);
CREATE INDEX IF NOT EXISTS chat_messages_player ON chat_messages (player_id, id DESC);
CREATE INDEX IF NOT EXISTS chat_messages_at ON chat_messages (at);

CREATE TABLE IF NOT EXISTS chat_strikes (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind       text NOT NULL,
    body       text,
    at         timestamptz NOT NULL DEFAULT now(),
    used       boolean NOT NULL DEFAULT false   -- counted into an automatic mute already
);
CREATE INDEX IF NOT EXISTS chat_strikes_player ON chat_strikes (player_id, at DESC);

CREATE TABLE IF NOT EXISTS chat_prefs (
    player_id       bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    show_profanity  boolean NOT NULL DEFAULT false,
    updated_at      timestamptz NOT NULL DEFAULT now()
);

-- a report from chat carries the line and what came before it
ALTER TABLE ac_reports ADD COLUMN IF NOT EXISTS context jsonb;

-- admins and the owner edit the filter
INSERT INTO staff_perms (role, perm) VALUES ('admin', 'chat.filter') ON CONFLICT DO NOTHING;

DO $$
DECLARE r text; t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['chat_filter_kinds', 'chat_filter_terms', 'chat_filter_patterns', 'chat_filter_allow',
                             'chat_filter_cache', 'chat_norm_map', 'chat_messages', 'chat_strikes', 'chat_prefs'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON %I FROM %I', t, r);
            END IF;
        END LOOP;
    END LOOP;
END $$;

-- ---- the normaliser -----------------------------------------------------------------------------------------------

-- The map, built once: pairs of (look-alike, plain letter). Every source is one character and so is every target.
DO $$
DECLARE src text := ''; dst text := ''; pairs text[] := ARRAY[
    -- leetspeak
    '0o', '1i', '3e', '4a', '5s', '7t', '8b', '9g', '@a', '$s', '€e',
    -- Cyrillic look-alikes (after lower case)
    'аa', 'вb', 'еe', 'ёe', 'кk', 'мm', 'нh', 'оo', 'пn', 'рp', 'сc', 'тt', 'уy', 'хx', 'шw', 'ьb', 'іi', 'їi', 'јj',
    'ѕs', 'ԁd', 'ԛq', 'ԝw', 'үy', 'ɡg',
    -- Greek look-alikes
    'αa', 'βb', 'γy', 'δd', 'εe', 'ζz', 'ηn', 'ιi', 'κk', 'μu', 'νv', 'οo', 'πn', 'ρp', 'σo', 'ςs', 'τt', 'υu', 'χx', 'ωw',
    -- accents
    'àa', 'áa', 'âa', 'ãa', 'äa', 'åa', 'āa', 'ăa', 'ąa', 'çc', 'ćc', 'čc', 'ďd', 'đd', 'èe', 'ée', 'êe', 'ëe', 'ēe',
    'ėe', 'ęe', 'ěe', 'ğg', 'ìi', 'íi', 'îi', 'ïi', 'īi', 'įi', 'ıi', 'ľl', 'łl', 'ñn', 'ńn', 'ňn', 'òo', 'óo', 'ôo',
    'õo', 'öo', 'øo', 'ōo', 'őo', 'řr', 'śs', 'šs', 'şs', 'ßs', 'ťt', 'ùu', 'úu', 'ûu', 'üu', 'ūu', 'ůu', 'űu', 'ųu',
    'ýy', 'ÿy', 'źz', 'żz', 'žz',
    -- fullwidth digits
    '０o', '１i', '３e', '４a', '５s', '７t', '８b', '９g'];
    p text; base integer; i integer;
BEGIN
    FOREACH p IN ARRAY pairs LOOP
        src := src || substr(p, 1, 1); dst := dst || substr(p, 2, 1);
    END LOOP;
    -- fullwidth a-z (lower case: lower() turns the fullwidth capitals into these), circled letters (both cases),
    -- squared and regional-indicator letters, and the mathematical alphabets (bold, italic, script, fraktur, double-
    -- struck, sans, monospace: 52 letters each, capitals first; a reserved hole maps harmlessly)
    FOR i IN 0..25 LOOP
        src := src || chr(65345 + i) || chr(9424 + i) || chr(9398 + i) || chr(127280 + i) || chr(127462 + i);
        dst := dst || repeat(chr(97 + i), 5);
    END LOOP;
    FOREACH base IN ARRAY ARRAY[119808, 119860, 119912, 119964, 120016, 120068, 120120, 120172, 120224, 120276, 120328,
                                120380, 120432] LOOP
        FOR i IN 0..51 LOOP
            src := src || chr(base + i); dst := dst || chr(97 + i % 26);
        END LOOP;
    END LOOP;
    -- ignorable: zero-width characters, the soft hyphen, the combining grapheme joiner, combining marks, variation
    -- selectors: all to chr(1), which a term's pattern lets sit between its letters
    FOREACH i IN ARRAY ARRAY[8203, 8204, 8205, 8288, 65279, 173, 847] LOOP
        src := src || chr(i); dst := dst || chr(1);
    END LOOP;
    FOR i IN 768..879 LOOP src := src || chr(i); dst := dst || chr(1); END LOOP;
    FOR i IN 65024..65039 LOOP src := src || chr(i); dst := dst || chr(1); END LOOP;
    INSERT INTO chat_norm_map (one, src, dst) VALUES (true, src, dst)
    ON CONFLICT (one) DO UPDATE SET src = EXCLUDED.src, dst = EXCLUDED.dst;
END $$;

-- The normalised text, character for character (the same length as the text).
-- (! | and + are letters only in front of a letter: "sh!t" is "shit", but "dick!" keeps its "!", so the word still ends)
CREATE OR REPLACE FUNCTION chat_norm(raw text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT regexp_replace(regexp_replace(translate(lower(coalesce(raw, '')), m.src, m.dst), '[!|](?=[a-z])', 'i', 'g'), '[+](?=[a-z])', 't', 'g')
    FROM chat_norm_map m
$$;

-- For phrase patterns: the normalised text with the ignorable characters gone and everything that is not a letter or
-- a digit as single spaces.
CREATE OR REPLACE FUNCTION chat_norm_words(n text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT btrim(regexp_replace(replace(coalesce(n, ''), chr(1), ''), '[^a-z0-9]+', ' ', 'g'))
$$;

-- The same with every run of a letter cut to one ("freeee moneyyy" -> "fre money"), for patterns cut the same way.
CREATE OR REPLACE FUNCTION chat_squeeze(t text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT regexp_replace(coalesce(t, ''), '([a-z])\1+', '\1', 'g')
$$;

-- A pattern with its runs of literal letters cut to one (a letter after a backslash is an escape, never cut).
CREATE OR REPLACE FUNCTION chat_squeeze_pattern(p text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT regexp_replace(coalesce(p, ''), '(^|[^\\])([a-z])\2+', '\1\2', 'g')
$$;

-- The allowed words ("Scunthorpe") blanked out of normalised text, keeping its length.
CREATE OR REPLACE FUNCTION chat_allow_strip(n text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE w text; p integer; guard integer;
BEGIN
    FOR w IN SELECT word FROM chat_filter_allow LOOP
        guard := 0;
        LOOP
            p := strpos(n, w);
            EXIT WHEN p = 0 OR guard > 20;
            n := overlay(n PLACING repeat(' ', length(w)) FROM p FOR length(w));
            guard := guard + 1;
        END LOOP;
    END LOOP;
    RETURN n;
END $$;

-- A term's pattern: its letters (normalised), each taking repeats ("u+"), either together (with ignorable characters
-- between them) or each separated from the next by non-letters ("f u c k", "f.u.c.k"; terms of 3+ letters only, so
-- "a s" is not "as"). An "l" also takes an "i" (a "1" was normalised to "i").
CREATE OR REPLACE FUNCTION chat_term_core(term text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE letters text := regexp_replace(chat_norm(term), '[^a-z]', '', 'g'); tight text := ''; spaced text := ''; c text; i integer;
BEGIN
    IF length(letters) < 2 THEN
        RETURN NULL;
    END IF;
    FOR i IN 1..length(letters) LOOP
        c := substr(letters, i, 1);
        c := CASE WHEN c = 'l' THEN '[li]+' ELSE c || '+' END;
        tight := tight || CASE WHEN i > 1 THEN chr(1) || '*' ELSE '' END || c;
        spaced := spaced || CASE WHEN i > 1 THEN '[^a-z]+' ELSE '' END || c;
    END LOOP;
    RETURN '(?:' || tight || CASE WHEN length(letters) >= 3 THEN '|' || spaced ELSE '' END || ')';
END $$;

CREATE OR REPLACE FUNCTION chat_mode_re(core text, mode text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE mode WHEN 'word' THEN '(?:^|[^a-z])(?:' || core || ')(?:[^a-z]|$)'
                     WHEN 'prefix' THEN '(?:^|[^a-z])(?:' || core || ')'
                     ELSE '(?:' || core || ')' END
$$;

CREATE OR REPLACE FUNCTION chat_filter_rebuild() RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM chat_filter_cache;
    INSERT INTO chat_filter_cache (kind, mode, core, re)
    SELECT kind, mode, string_agg(core, '|' ORDER BY length(core) DESC), chat_mode_re(string_agg(core, '|' ORDER BY length(core) DESC), mode)
    FROM (SELECT kind, mode, chat_term_core(term) AS core FROM chat_filter_terms WHERE enabled) t
    WHERE core IS NOT NULL
    GROUP BY kind, mode;
END $$;

CREATE OR REPLACE FUNCTION chat_filter_rebuild_trigger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM chat_filter_rebuild();
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS chat_filter_terms_changed ON chat_filter_terms;
CREATE TRIGGER chat_filter_terms_changed AFTER INSERT OR UPDATE OR DELETE OR TRUNCATE ON chat_filter_terms
    FOR EACH STATEMENT EXECUTE FUNCTION chat_filter_rebuild_trigger();

-- Whether normalised text holds a term of this kind.
CREATE OR REPLACE FUNCTION chat_has_term(n text, k text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM chat_filter_cache WHERE kind = k AND n ~ re)
$$;

-- The first enabled pattern of this kind that matches (its line, or the kind's), or null.
CREATE OR REPLACE FUNCTION chat_pattern_hit(raw text, n text, k text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE w text := chat_norm_words(n); ws text; r text := lower(coalesce(raw, '')); p chat_filter_patterns;
BEGIN
    ws := chat_squeeze(w);
    FOR p IN SELECT * FROM chat_filter_patterns WHERE kind = k AND enabled ORDER BY id LOOP
        BEGIN
            IF (p.target = 'raw' AND r ~ p.pattern) OR (p.target = 'norm' AND (w ~ p.pattern OR ws ~ chat_squeeze_pattern(p.pattern))) THEN
                RETURN coalesce(nullif(p.line, ''), (SELECT line FROM chat_filter_kinds WHERE kind = k));
            END IF;
        EXCEPTION WHEN invalid_regular_expression THEN
            NULL;   -- (a broken pattern is skipped; filter_edit refuses new ones)
        END;
    END LOOP;
    RETURN NULL;
END $$;

-- Links: every address-like thing in the text whose host is not one of chat.link_allow (or under one) is a hit. Written
-- out (https://..., www..., name.tld for the TLDs in chat.link_tlds) or spelled ("name dot com", "discord gg").
CREATE OR REPLACE FUNCTION chat_link_hit(raw text, n text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE r text := lower(coalesce(raw, '')); w text := chat_norm_words(n);
        tlds text := replace(regexp_replace(coalesce((SELECT value FROM settings WHERE key = 'chat.link_tlds'), 'com,net,org'), '[^a-z,]', '', 'g'), ',', '|');
        allow text[] := string_to_array(regexp_replace(lower(coalesce((SELECT value FROM settings WHERE key = 'chat.link_allow'), '')), '\s', '', 'g'), ',');
        h text; m text[];
BEGIN
    FOR m IN SELECT regexp_matches(r, '(?:https?://|www\.)([a-z0-9.-]+)', 'g') UNION ALL
             SELECT regexp_matches(r, '((?:[a-z0-9-]+\.)+(?:' || tlds || '))(?![a-z0-9])', 'g') UNION ALL
             SELECT regexp_matches(w, '(?:^| )([a-z0-9]+ (?:dot )?(?:' || tlds || '))(?= |$)', 'g') LOOP
        h := regexp_replace(regexp_replace(m[1], '^www\.', ''), ' (dot )?', '.', 'g');
        h := btrim(h, '.');
        IF h = '' THEN CONTINUE; END IF;
        -- "name dot com" spelled out: only when it said "dot" or is a known invite ("discord gg")
        IF m[1] ~ ' ' AND m[1] !~ ' dot ' AND m[1] !~ '^discord ' THEN CONTINUE; END IF;
        IF NOT EXISTS (SELECT 1 FROM unnest(allow) a WHERE a <> '' AND (h = a OR h LIKE '%.' || a)) THEN
            RETURN true;
        END IF;
    END LOOP;
    RETURN false;
END $$;

-- The text with profanity masked (the kinds whose action is 'mask'): the letters of each match, and the rest of the
-- word it starts ("fucking" -> "*******"), become asterisks; what is not a letter stays ("f.u.c.k" -> "*.*.*.*"). Null when there is nothing to mask.
CREATE OR REPLACE FUNCTION chat_mask(raw text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE n text; out text := raw; c chat_filter_cache; off integer; m text[]; s integer; e integer; i integer; guard integer; hit boolean := false;
BEGIN
    IF raw IS NULL OR raw = '' THEN RETURN NULL; END IF;
    n := chat_allow_strip(chat_norm(raw));
    IF length(n) <> length(raw) THEN
        -- (lower case changed the length: cannot place matches; mask the whole line's letters if anything matches)
        IF EXISTS (SELECT 1 FROM chat_filter_cache f JOIN chat_filter_kinds k ON k.kind = f.kind WHERE k.action = 'mask' AND n ~ f.re) THEN
            RETURN regexp_replace(raw, '[^\s]', '*', 'g');
        END IF;
        RETURN NULL;
    END IF;
    FOR c IN SELECT f.* FROM chat_filter_cache f JOIN chat_filter_kinds k ON k.kind = f.kind WHERE k.action = 'mask' LOOP
        off := 1; guard := 0;
        LOOP
            guard := guard + 1;
            EXIT WHEN guard > 60 OR off > length(n);
            m := regexp_match(substr(n, off), '^(.*?)(' || CASE WHEN c.mode = 'contains' THEN '' ELSE '^|[^a-z]' END || ')(' || c.core || ')'
                 || CASE WHEN c.mode = 'word' THEN '(?=[^a-z]|$)' ELSE '' END);
            EXIT WHEN m IS NULL;
            s := off + length(m[1]) + length(m[2]);
            e := s + length(m[3]);                       -- one past the match
            WHILE e <= length(n) AND substr(n, e, 1) ~ ('[a-z0-9' || chr(1) || ']') LOOP e := e + 1; END LOOP;
            -- (only what reads as a letter: "f.u.c.k" keeps its dots)
            FOR i IN s..e - 1 LOOP
                IF substr(n, i, 1) ~ '[a-z0-9]' THEN out := overlay(out PLACING '*' FROM i FOR 1); END IF;
            END LOOP;
            hit := true;
            off := greatest(e, s + 1);
        END LOOP;
    END LOOP;
    RETURN CASE WHEN hit THEN out END;
END $$;

-- What a reader sees of a line: the words, or masked unless they chose to see profanity.
CREATE OR REPLACE FUNCTION chat_shown(viewer bigint, body text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN coalesce((SELECT show_profanity FROM chat_prefs WHERE player_id = viewer), false) THEN body
                ELSE coalesce(chat_mask(body), body) END
$$;

-- ---- the judge ----------------------------------------------------------------------------------------------------

-- A strike, and an automatic mute when there are enough (never a ban). Returns the mute's end, or null.
CREATE OR REPLACE FUNCTION chat_strike(player bigint, k text, body text) RETURNS timestamptz
LANGUAGE plpgsql AS $$
DECLARE n integer; prev integer; mins double precision; until_ timestamptz; sid bigint; kinds text;
BEGIN
    IF coalesce(player, 0) = 0 THEN RETURN NULL; END IF;
    INSERT INTO chat_strikes (player_id, kind, body) VALUES (player, k, left(body, 300));
    SELECT count(*), string_agg(DISTINCT kind, ', ') INTO n, kinds FROM chat_strikes
    WHERE player_id = player AND NOT used AND at > now() - setting_num('chat.strike_window_minutes', 10) * interval '1 minute';
    IF n < setting_num('chat.strikes_to_mute', 3) THEN
        RETURN NULL;
    END IF;
    SELECT count(*) INTO prev FROM player_sanctions
    WHERE player_id = player AND kind = 'mute' AND by_id IS NULL AND reason LIKE 'Automatic:%'
      AND created_at > now() - setting_num('chat.automute_memory_hours', 24) * interval '1 hour';
    mins := least(setting_num('chat.automute_max_minutes', 240),
                  setting_num('chat.automute_minutes', 5) * power(greatest(setting_num('chat.automute_growth', 3), 1), prev));
    until_ := greatest(now(), coalesce(staff_muted_until(player), now())) + mins * interval '1 minute';
    UPDATE chat_strikes SET used = true WHERE player_id = player AND NOT used;
    INSERT INTO player_sanctions (player_id, kind, reason, until, by_id)
    VALUES (player, 'mute', format('Automatic: %s blocked messages in %s minutes (%s)', n, setting_num('chat.strike_window_minutes', 10)::int, kinds), until_, NULL)
    RETURNING id INTO sid;
    PERFORM staff_log_add(NULL, 'auto_mute', player, format('Automatic mute: %s blocked messages (%s)', n, kinds),
        jsonb_build_object('by', 'system', 'minutes', mins, 'strikes', n, 'kinds', kinds, 'sanction', sid, 'previous', prev, 'until', until_));
    RETURN until_;
END $$;

-- The judge. `ctx` says where the line is going ('live', 'party', 'dm'); `scope` is what a repeat is compared with
-- (the channel for live lines, the party id or the other player for the rest). With `record` false (the backstop
-- triggers), nothing is written: no strike, no mute.
--   {ok: true, body, masked}  or  {ok: false, code, line, until?}
-- Codes: guest, muted, empty, long, hate, scam, pii, link, spam (and any kind staff add).
CREATE OR REPLACE FUNCTION chat_judge(player bigint, raw text, ctx text, scope text, record boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t text; n text; w text; u timestamptz; k chat_filter_kinds; hit text; letters integer; caps integer;
        max_len integer := CASE WHEN ctx = 'live' THEN setting_num('chat.max_length', 200) ELSE setting_num('dm.max_length', 300) END::int;
        rep boolean := false; mute_at timestamptz;
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF NOT guest_can(player, 'chat') THEN
        RETURN jsonb_build_object('ok', false, 'code', 'guest', 'line', guest_message('chat'));
    END IF;
    u := staff_muted_until(player);
    IF u IS NOT NULL THEN
        RETURN jsonb_build_object('ok', false, 'code', 'muted', 'line', staff_mute_words(u), 'until', u);
    END IF;
    t := btrim(regexp_replace(regexp_replace(coalesce(raw, ''), '[[:cntrl:]]+', ' ', 'g'), '\s+', ' ', 'g'));
    IF t = '' THEN
        RETURN jsonb_build_object('ok', false, 'code', 'empty', 'line', 'Write something first.');
    END IF;
    IF length(t) > max_len THEN
        RETURN jsonb_build_object('ok', false, 'code', 'long', 'line', format('At most %s characters.', max_len));
    END IF;
    -- a run of one character, cut to four ("noooooooo" -> "noooo"; digits are left alone: $1000000 is money)
    t := regexp_replace(t, '([^0-9])\1{4,}', '\1\1\1\1', 'g');
    -- a wall of capitals
    letters := length(regexp_replace(t, '[^[:alpha:]]', '', 'g'));
    caps := length(regexp_replace(t, '[^[:upper:]]', '', 'g'));
    IF letters >= setting_num('chat.caps_min_letters', 12) AND caps >= letters * setting_num('chat.caps_ratio', 0.7) THEN
        IF (SELECT value FROM settings WHERE key = 'chat.caps_action') = 'block' THEN
            hit := 'Easy on the capitals.';
            IF record AND (SELECT strike FROM chat_filter_kinds WHERE kind = 'spam') THEN mute_at := chat_strike(player, 'spam', t); END IF;
            RETURN jsonb_strip_nulls(jsonb_build_object('ok', false, 'code', 'spam', 'line', hit, 'until', mute_at,
                'muted', CASE WHEN mute_at IS NOT NULL THEN staff_mute_words(mute_at) END));
        END IF;
        t := upper(left(lower(t), 1)) || substr(lower(t), 2);
    END IF;
    n := chat_allow_strip(chat_norm(t));
    w := chat_squeeze(chat_norm_words(n));
    -- the same line again
    IF ctx = 'live' THEN
        rep := EXISTS (SELECT 1 FROM chat_messages WHERE player_id = player AND norm = w AND channel = scope
                       AND at > now() - setting_num('chat.repeat_seconds', 60) * interval '1 second');
    ELSIF ctx = 'party' THEN
        rep := EXISTS (SELECT 1 FROM party_chat WHERE player_id = player AND party_id::text = scope
                       AND chat_squeeze(chat_norm_words(chat_norm(body))) = w AND at > now() - setting_num('chat.repeat_seconds', 60) * interval '1 second');
    ELSIF ctx = 'dm' THEN
        rep := EXISTS (SELECT 1 FROM direct_messages WHERE from_id = player AND to_id::text = scope
                       AND chat_squeeze(chat_norm_words(chat_norm(body))) = w AND at > now() - setting_num('chat.repeat_seconds', 60) * interval '1 second');
    END IF;
    FOR k IN SELECT * FROM chat_filter_kinds WHERE action = 'block' ORDER BY rank LOOP
        hit := NULL;
        IF chat_has_term(n, k.kind) THEN
            hit := k.line;
        END IF;
        IF hit IS NULL THEN
            hit := chat_pattern_hit(t, n, k.kind);
        END IF;
        IF hit IS NULL AND k.kind = 'link' AND chat_link_hit(t, n) THEN
            hit := k.line;
        END IF;
        IF hit IS NULL AND k.kind = 'spam' AND rep THEN
            hit := 'You just said that.';
        END IF;
        IF hit IS NOT NULL THEN
            IF record AND k.strike THEN
                mute_at := chat_strike(player, k.kind, t);
            END IF;
            RETURN jsonb_strip_nulls(jsonb_build_object('ok', false, 'code', k.kind, 'line', hit, 'until', mute_at,
                'muted', CASE WHEN mute_at IS NOT NULL THEN staff_mute_words(mute_at) || ' for repeated blocked messages' END));
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'body', t, 'masked', chat_mask(t), 'norm', w);
END $$;

-- The backstop on party_chat and direct_messages: whatever inserts a player's line, a blocked one is refused (with
-- the reason) and the stored words are the judge's. chat_send() and the endpoints below judge first (with strikes)
-- and say so for their own insert, so a line is never judged twice.
CREATE OR REPLACE FUNCTION chat_filter_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE who bigint; v jsonb;
BEGIN
    IF coalesce(current_setting('openwar.chat_judged', true), '') = 'on' THEN
        RETURN NEW;
    END IF;
    -- (two IFs: a CASE would look up both fields, and each table has only one of them)
    IF TG_TABLE_NAME = 'direct_messages' THEN
        who := NEW.from_id;
    ELSE
        who := NEW.player_id;
    END IF;
    IF who IS NULL THEN
        RETURN NEW;   -- (the game's own lines: joined, left ...)
    END IF;
    v := chat_judge(who, NEW.body, 'backstop', '', false);
    IF NOT (v->>'ok')::boolean THEN
        PERFORM api_fail(CASE WHEN v->>'code' = 'muted' THEN 403 ELSE 422 END, v->>'line');
    END IF;
    NEW.body := v->>'body';
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS chat_filter_check ON direct_messages;
CREATE TRIGGER chat_filter_check BEFORE INSERT ON direct_messages FOR EACH ROW EXECUTE FUNCTION chat_filter_check();
DROP TRIGGER IF EXISTS chat_filter_check ON party_chat;
CREATE TRIGGER chat_filter_check BEFORE INSERT ON party_chat FOR EACH ROW EXECUTE FUNCTION chat_filter_check();

-- ---- lines as pages see them --------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION chat_line(viewer bigint, id_ text, ch text, author bigint, name text, body text, masked text, at timestamptz, deleted boolean)
RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', id_, 'ch', ch,
        'from', CASE WHEN author IS NULL THEN NULL ELSE jsonb_build_object('id', author, 'name', name, 'role', staff_role(author)) END,
        'body', CASE WHEN deleted THEN '' WHEN masked IS NOT NULL AND NOT coalesce((SELECT show_profanity FROM chat_prefs WHERE player_id = viewer), false) THEN masked ELSE body END,
        'at', at, 'mine', author = viewer) || CASE WHEN deleted THEN '{"deleted": true}'::jsonb ELSE '{}'::jsonb END
$$;

-- ---- sending party and direct messages ----------------------------------------------------------------------------

-- POST /api/ac/chat/send {kind: "party" | "dm", to?, text}: the same rules as /api/party/chat and /api/friends/send
-- (a party to be in; a friend not blocked either way; the old per-minute limits), then the judge. A refused line is
-- an answer, not an error ({ok: false, code, line}), so its strike is kept.
--   {ok: true, line: {...}, to: [player ids who should see it live]}
CREATE OR REPLACE FUNCTION chat_send(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE k text := coalesce(args->>'kind', ''); pid bigint; other players; v jsonb; n integer; new_id bigint; at_ timestamptz; nm text;
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    SELECT username INTO nm FROM players WHERE id = player;
    IF k = 'party' THEN
        pid := party_of(player);
        IF pid IS NULL THEN
            PERFORM api_fail(404, 'you are not in a party');
        END IF;
        SELECT count(*) INTO n FROM party_chat WHERE player_id = player AND at > now() - interval '1 minute';
        IF n >= setting_num('party.chat_per_minute', 12) THEN
            PERFORM api_fail(429, 'slow down a little');
        END IF;
        v := chat_judge(player, args->>'text', 'party', pid::text, true);
        IF NOT (v->>'ok')::boolean THEN
            RETURN v;
        END IF;
        PERFORM set_config('openwar.chat_judged', 'on', true);
        PERFORM party_say(pid, player, v->>'body');
        PERFORM set_config('openwar.chat_judged', '', true);
        SELECT id, at INTO new_id, at_ FROM party_chat WHERE party_id = pid AND player_id = player ORDER BY id DESC LIMIT 1;
        RETURN jsonb_build_object('ok', true, 'line', chat_line(player, 'p' || new_id, 'party', player, nm, v->>'body', v->>'masked', at_, false),
            'body', v->>'body', 'masked', v->'masked',
            'to', (SELECT coalesce(jsonb_agg(player_id), '[]') FROM party_members WHERE party_id = pid));
    ELSIF k = 'dm' THEN
        IF NOT guest_can(player, 'chat') THEN
            PERFORM api_fail(403, guest_message('chat'));
        END IF;
        other := social_other(player, jsonb_build_object('id', args->'to'));
        IF NOT social_are_friends(player, other.id) OR social_blocked(player, other.id) THEN
            PERFORM api_fail(403, 'you can only message your friends');
        END IF;
        SELECT count(*) INTO n FROM direct_messages WHERE from_id = player AND at > now() - interval '1 minute';
        IF n >= setting_num('dm.per_minute', 10) THEN
            PERFORM api_fail(429, 'slow down a little');
        END IF;
        v := chat_judge(player, args->>'text', 'dm', other.id::text, true);
        IF NOT (v->>'ok')::boolean THEN
            RETURN v;
        END IF;
        PERFORM set_config('openwar.chat_judged', 'on', true);
        INSERT INTO direct_messages (from_id, to_id, body) VALUES (player, other.id, v->>'body') RETURNING id, at INTO new_id, at_;
        PERFORM set_config('openwar.chat_judged', '', true);
        DELETE FROM direct_messages WHERE least(from_id, to_id) = least(player, other.id) AND greatest(from_id, to_id) = greatest(player, other.id)
          AND id <= (SELECT id FROM direct_messages WHERE least(from_id, to_id) = least(player, other.id) AND greatest(from_id, to_id) = greatest(player, other.id)
                     ORDER BY id DESC OFFSET setting_num('dm.keep', 200)::int LIMIT 1);
        RETURN jsonb_build_object('ok', true, 'line', chat_line(player, 'd' || new_id, 'dm:' || other.id, player, nm, v->>'body', v->>'masked', at_, false)
                || jsonb_build_object('peer', jsonb_build_object('id', other.id, 'name', other.username)),
            'body', v->>'body', 'masked', v->'masked', 'to', jsonb_build_array(player, other.id));
    END IF;
    PERFORM api_fail(422, 'which chat? kind "party" or "dm"');
    RETURN NULL;
END $$;

-- 035's /api/friends/send and 037's /api/party/chat through the same judge. They answer as before (the thread, the
-- party); a refused line adds {blocked: <the line>, code} to that answer instead of an error, so the strike is kept and
-- the page says why.
-- (a mute, a guest, an empty or too long line stay errors on the old endpoints, as they were: nothing to keep)
CREATE OR REPLACE FUNCTION chat_old_refusal(r jsonb) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT (r->>'ok')::boolean AND r->>'code' IN ('muted', 'guest', 'empty', 'long') THEN
        PERFORM api_fail(CASE WHEN r->>'code' IN ('muted', 'guest') THEN 403 ELSE 400 END, r->>'line');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION friends_send(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body); r jsonb;
BEGIN
    r := chat_send(player, jsonb_build_object('kind', 'dm', 'to', p.id, 'text', body->>'text'));
    PERFORM chat_old_refusal(r);
    RETURN friends_messages(player, jsonb_build_object('id', p.id))
        || CASE WHEN (r->>'ok')::boolean THEN '{}'::jsonb ELSE jsonb_build_object('blocked', r->>'line', 'code', r->>'code') END;
END $$;

CREATE OR REPLACE FUNCTION party_chat_send(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    r := chat_send(player, jsonb_build_object('kind', 'party', 'text', body->>'text'));
    PERFORM chat_old_refusal(r);
    RETURN party_status(player)
        || CASE WHEN (r->>'ok')::boolean THEN '{}'::jsonb ELSE jsonb_build_object('blocked', r->>'line', 'code', r->>'code') END;
END $$;

-- Reading them: profanity masked for each reader by their own setting (037's party status and 035's thread).
ALTER FUNCTION party_status(bigint) RENAME TO party_status_109;
CREATE FUNCTION party_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := party_status_109(player);
BEGIN
    IF jsonb_typeof(r->'party'->'chat') = 'array' THEN
        r := jsonb_set(r, '{party,chat}', (SELECT coalesce(jsonb_agg(CASE WHEN c->>'name' = '' THEN c ELSE c || jsonb_build_object('body', chat_shown(player, c->>'body')) END ORDER BY o), '[]')
                                           FROM jsonb_array_elements(r->'party'->'chat') WITH ORDINALITY x(c, o)));
    END IF;
    RETURN r;
END $$;

ALTER FUNCTION friends_thread(bigint, bigint) RENAME TO friends_thread_109;
CREATE FUNCTION friends_thread(player bigint, other bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(m || jsonb_build_object('body', chat_shown(player, m->>'body')) ORDER BY o), '[]')
    FROM jsonb_array_elements(friends_thread_109(player, other)) WITH ORDINALITY x(m, o)
$$;

-- ---- history ------------------------------------------------------------------------------------------------------

-- POST /api/ac/chat/history {channel}: the last chat.history lines of a channel, oldest first.
--   global; local (near where the server has the player now, chat.local_metres, the last chat.local_history_minutes);
--   party (the player's party); dm:<id> (a friend: marked read); table:bj:<id> / table:rl:<id> (a casino table the
--   player sits at). A game-server match's lines come from the game server itself, which knows who is in it.
CREATE OR REPLACE FUNCTION chat_history(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch text := coalesce(args->>'channel', ''); lim integer := setting_num('chat.history', 50)::int; pid bigint; other players;
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF ch IN ('global', 'local') OR ch ~ '^table:(bj|rl):[0-9]{1,9}$' THEN
        IF ch ~ '^table:' AND NOT chat_member(player, ch) THEN
            PERFORM api_fail(403, 'you are not at that table');
        END IF;
        -- (no geometry variable here: PostGIS's schema differs between the two servers, so it is only named in the
        -- statement that needs it)
        IF ch = 'local' THEN
            RETURN jsonb_build_object('channel', ch, 'lines', (SELECT coalesce(jsonb_agg(chat_line(player, 'c' || m.id, ch, m.player_id, m.name, m.body, m.masked, m.at, false) ORDER BY m.id), '[]')
                FROM (SELECT c.* FROM chat_messages c, (SELECT travel_position(player) AS here) h
                      WHERE c.channel = 'local' AND c.deleted_at IS NULL AND c.at > now() - setting_num('chat.local_history_minutes', 60) * interval '1 minute'
                        AND (h.here IS NULL OR c.pos IS NULL OR ST_DWithin(c.pos::geography, h.here::geography, setting_num('chat.local_metres', 500)))
                      ORDER BY c.id DESC LIMIT lim) m));
        END IF;
        RETURN jsonb_build_object('channel', ch, 'lines', (SELECT coalesce(jsonb_agg(chat_line(player, 'c' || m.id, ch, m.player_id, m.name, m.body, m.masked, m.at, false) ORDER BY m.id), '[]')
            FROM (SELECT * FROM chat_messages c WHERE c.channel = ch AND c.deleted_at IS NULL ORDER BY c.id DESC LIMIT lim) m));
    ELSIF ch = 'party' THEN
        pid := party_of(player);
        IF pid IS NULL THEN
            RETURN jsonb_build_object('channel', ch, 'lines', '[]'::jsonb, 'party', null);
        END IF;
        RETURN jsonb_build_object('channel', ch, 'party', pid, 'lines', (SELECT coalesce(jsonb_agg(
                CASE WHEN c.player_id IS NULL THEN jsonb_build_object('id', 'p' || c.id, 'ch', 'party', 'from', null, 'body', c.body, 'at', c.at, 'system', true)
                     ELSE chat_line(player, 'p' || c.id, 'party', c.player_id, p.username, c.body, chat_mask(c.body), c.at, false) END ORDER BY c.id), '[]')
            FROM (SELECT * FROM party_chat WHERE party_id = pid ORDER BY id DESC LIMIT lim) c LEFT JOIN players p ON p.id = c.player_id));
    ELSIF ch ~ '^dm:[0-9]{1,18}$' THEN
        other := social_other(player, jsonb_build_object('id', substr(ch, 4)));
        UPDATE direct_messages SET read_at = now() WHERE from_id = other.id AND to_id = player AND read_at IS NULL;
        RETURN jsonb_build_object('channel', ch, 'peer', jsonb_build_object('id', other.id, 'name', other.username, 'role', staff_role(other.id)),
            'canSend', social_are_friends(player, other.id) AND NOT social_blocked(player, other.id),
            'lines', (SELECT coalesce(jsonb_agg(chat_line(player, 'd' || d.id, ch, d.from_id, p.username, d.body, chat_mask(d.body), d.at, false) ORDER BY d.id), '[]')
                FROM (SELECT * FROM direct_messages WHERE least(from_id, to_id) = least(player, other.id) AND greatest(from_id, to_id) = greatest(player, other.id)
                      ORDER BY id DESC LIMIT lim) d JOIN players p ON p.id = d.from_id));
    END IF;
    PERFORM api_fail(422, 'which channel? global, local, party, dm:<id> or table:<game>:<id>');
    RETURN NULL;
END $$;

-- POST /api/ac/chat/dms: the friends a player can message, with the last line and how many are unread, newest first.
CREATE OR REPLACE FUNCTION chat_dms(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('dms', coalesce(jsonb_agg(x ORDER BY x->>'at' DESC NULLS LAST, x->>'name'), '[]')) FROM (
        SELECT jsonb_build_object('id', p.id, 'name', p.username, 'role', staff_role(p.id), 'online', social_online(p),
            'unread', (SELECT count(*) FROM direct_messages d WHERE d.from_id = p.id AND d.to_id = player AND d.read_at IS NULL),
            'last', (SELECT chat_shown(player, d.body) FROM direct_messages d WHERE least(d.from_id, d.to_id) = least(player, p.id) AND greatest(d.from_id, d.to_id) = greatest(player, p.id) ORDER BY d.id DESC LIMIT 1),
            'at', (SELECT max(d.at) FROM direct_messages d WHERE least(d.from_id, d.to_id) = least(player, p.id) AND greatest(d.from_id, d.to_id) = greatest(player, p.id))) AS x
        FROM friends f JOIN players p ON p.id = CASE WHEN f.a = player THEN f.b ELSE f.a END
        WHERE (f.a = player OR f.b = player) AND NOT social_blocked(player, p.id)) q
$$;

-- POST /api/ac/chat/prefs {showProfanity?}: the player's chat settings (read, or changed).
CREATE OR REPLACE FUNCTION chat_prefs_of(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF args ? 'showProfanity' THEN
        INSERT INTO chat_prefs (player_id, show_profanity) VALUES (player, coalesce((args->>'showProfanity')::boolean, false))
        ON CONFLICT (player_id) DO UPDATE SET show_profanity = EXCLUDED.show_profanity, updated_at = now();
    END IF;
    RETURN jsonb_build_object('showProfanity', coalesce((SELECT show_profanity FROM chat_prefs WHERE player_id = player), false));
END $$;

-- Whether a player is in a channel the database can answer for (a casino table they sit at).
CREATE OR REPLACE FUNCTION chat_member(player bigint, ch text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN ch ~ '^table:bj:[0-9]{1,9}$' THEN EXISTS (SELECT 1 FROM bj_seats WHERE table_id = substr(ch, 10)::int AND player_id = player)
        WHEN ch ~ '^table:rl:[0-9]{1,9}$' THEN EXISTS (SELECT 1 FROM rl_seats WHERE table_id = substr(ch, 10)::int AND player_id = player)
        ELSE false END
$$;

-- ---- reports ------------------------------------------------------------------------------------------------------

-- A line by its page id ("c12", "p34", "d56"): who wrote it, where, the words, and whether this reporter could see it.
CREATE OR REPLACE FUNCTION chat_find(player bigint, mid text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE n bigint := CASE WHEN mid ~ '^[cpd][0-9]{1,18}$' THEN substr(mid, 2)::bigint END; c chat_messages; pc party_chat; dm direct_messages;
BEGIN
    IF n IS NULL THEN RETURN NULL; END IF;
    IF mid LIKE 'c%' THEN
        SELECT * INTO c FROM chat_messages WHERE id = n;
        IF c.id IS NULL THEN RETURN NULL; END IF;
        RETURN jsonb_build_object('id', mid, 'kind', 'chat', 'channel', c.channel, 'author', c.player_id, 'name', c.name, 'body', c.body, 'at', c.at,
            'visible', true, 'n', c.id, 'pos', CASE WHEN c.pos IS NULL THEN NULL ELSE jsonb_build_array(ST_X(c.pos), ST_Y(c.pos)) END);
    ELSIF mid LIKE 'p%' THEN
        SELECT * INTO pc FROM party_chat WHERE id = n;
        IF pc.id IS NULL OR pc.player_id IS NULL THEN RETURN NULL; END IF;
        RETURN jsonb_build_object('id', mid, 'kind', 'party', 'channel', 'party:' || pc.party_id, 'author', pc.player_id,
            'name', (SELECT username FROM players WHERE id = pc.player_id), 'body', pc.body, 'at', pc.at, 'n', pc.id, 'party', pc.party_id,
            'visible', party_of(player) = pc.party_id OR staff_can(player, 'chat.delete'));
    ELSE
        SELECT * INTO dm FROM direct_messages WHERE id = n;
        IF dm.id IS NULL THEN RETURN NULL; END IF;
        RETURN jsonb_build_object('id', mid, 'kind', 'dm', 'channel', 'dm', 'author', dm.from_id, 'to', dm.to_id,
            'name', (SELECT username FROM players WHERE id = dm.from_id), 'body', dm.body, 'at', dm.at, 'n', dm.id,
            'visible', player IN (dm.from_id, dm.to_id) OR staff_can(player, 'chat.delete'));
    END IF;
END $$;

-- The lines before a line in its channel (for a report), oldest first.
CREATE OR REPLACE FUNCTION chat_context(m jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE lim integer := setting_num('chat.report_context', 10)::int; n bigint := (m->>'n')::bigint;
BEGIN
    IF m->>'kind' = 'chat' THEN
        RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'c' || id, 'name', name, 'authorId', player_id, 'body', body, 'at', at) ORDER BY id), '[]')
                FROM (SELECT * FROM chat_messages WHERE channel = m->>'channel' AND id < n AND at > (m->>'at')::timestamptz - interval '30 minutes'
                      ORDER BY id DESC LIMIT lim) x);
    ELSIF m->>'kind' = 'party' THEN
        RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'p' || x.id, 'name', coalesce(p.username, 'the game'), 'authorId', x.player_id, 'body', x.body, 'at', x.at) ORDER BY x.id), '[]')
                FROM (SELECT * FROM party_chat WHERE party_id = (m->>'party')::bigint AND id < n ORDER BY id DESC LIMIT lim) x LEFT JOIN players p ON p.id = x.player_id);
    ELSE
        RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'd' || x.id, 'name', p.username, 'authorId', x.from_id, 'body', x.body, 'at', x.at) ORDER BY x.id), '[]')
                FROM (SELECT * FROM direct_messages WHERE least(from_id, to_id) = least((m->>'author')::bigint, (m->>'to')::bigint)
                        AND greatest(from_id, to_id) = greatest((m->>'author')::bigint, (m->>'to')::bigint) AND id < n ORDER BY id DESC LIMIT lim) x
                JOIN players p ON p.id = x.from_id);
    END IF;
END $$;

-- POST /api/ac/chat/report {message, reason?, note?}: a line goes to the staff with what came before it (071's
-- ac_reports, with its limits; reason "abuse" unless said). A second line from the same player while the first report
-- is open is added to that report instead.
CREATE OR REPLACE FUNCTION chat_report(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE m jsonb := chat_find(player, coalesce(args->>'message', '')); why text := lower(coalesce(nullif(args->>'reason', ''), 'abuse'));
        note_ text := left(btrim(coalesce(args->>'note', '')), 300); r jsonb; rid bigint; ctx jsonb;
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF m IS NULL OR NOT (m->>'visible')::boolean THEN
        PERFORM api_fail(404, 'no such message');
    END IF;
    IF (m->>'author')::bigint = player THEN
        PERFORM api_fail(400, 'you cannot report yourself');
    END IF;
    IF why NOT IN ('speed', 'bot', 'money', 'exploit', 'abuse', 'other') THEN
        why := 'abuse';
    END IF;
    ctx := jsonb_build_object('source', 'chat', 'message', m - 'visible' - 'n', 'before', chat_context(m));
    SELECT id INTO rid FROM ac_reports WHERE reporter_id = player AND subject_id = (m->>'author')::bigint AND status = 'open'
        AND created_at > now() - interval '1 day' ORDER BY id DESC LIMIT 1;
    IF rid IS NOT NULL THEN
        UPDATE ac_reports SET context = CASE WHEN context IS NULL THEN ctx
                ELSE context || jsonb_build_object('more', coalesce(context->'more', '[]'::jsonb) || jsonb_build_array(ctx)) END,
            note = left(note || CASE WHEN note <> '' THEN ' | ' ELSE '' END || format('Chat: "%s"', m->>'body'), 500)
        WHERE id = rid;
        RETURN jsonb_build_object('ok', true, 'line', 'Added to your report. A moderator will look at it.', 'report', rid);
    END IF;
    r := ac_report(player, jsonb_build_object('id', m->>'author', 'reason', why,
        'note', left(format('Chat (%s): "%s"', m->>'channel', m->>'body') || CASE WHEN note_ <> '' THEN ' | ' || note_ ELSE '' END, 500)));
    SELECT id INTO rid FROM ac_reports WHERE reporter_id = player AND subject_id = (m->>'author')::bigint ORDER BY id DESC LIMIT 1;
    UPDATE ac_reports SET context = ctx WHERE id = rid;
    RETURN r || jsonb_build_object('report', rid);
END $$;

-- 104's report queue, with the chat context.
CREATE OR REPLACE FUNCTION staff_reports(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE st text := coalesce(nullif(args->>'status', ''), 'open');
BEGIN
    PERFORM staff_need(player, 'reports.view');
    PERFORM staff_limit(player, 'read');
    IF st NOT IN ('open', 'dismissed', 'actioned', 'all') THEN
        PERFORM api_fail(422, 'status: open, dismissed, actioned or all');
    END IF;
    RETURN jsonb_build_object('reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at, 'reason', x.reason,
            'note', x.note, 'status', x.status, 'by', u.username, 'byId', x.reporter_id, 'subject', v.username, 'subjectId', x.subject_id,
            'subjectRole', staff_role(x.subject_id), 'reviewNote', x.review_note, 'reviewedBy', (SELECT username FROM players WHERE id = x.reviewed_by),
            'context', x.context)
            ORDER BY x.id DESC), '[]')
        FROM (SELECT * FROM ac_reports WHERE st = 'all' OR status = st ORDER BY id DESC LIMIT 100) x
        JOIN players u ON u.id = x.reporter_id JOIN players v ON v.id = x.subject_id));
END $$;

-- ---- moderation ---------------------------------------------------------------------------------------------------

-- 104's player card, with their recent live lines too (chat.delete).
ALTER FUNCTION staff_player(bigint, jsonb) RENAME TO staff_player_109;
CREATE FUNCTION staff_player(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := staff_player_109(player, args);
BEGIN
    IF staff_can(player, 'chat.delete') THEN
        r := jsonb_set(r, '{chat}', (SELECT coalesce(jsonb_agg(c ORDER BY c->>'at' DESC), '[]') FROM (
            SELECT jsonb_array_elements(coalesce(r->'chat', '[]')) AS c
            UNION ALL
            SELECT jsonb_build_object('kind', 'chat', 'id', m.id, 'body', m.body, 'at', m.at, 'to', m.channel)
            FROM (SELECT * FROM chat_messages WHERE player_id = (r->>'id')::bigint AND deleted_at IS NULL ORDER BY id DESC LIMIT 15) m) q));
    END IF;
    RETURN r;
END $$;

-- 104's staff act, with delete_message for a live line (kind "chat"): kept, marked deleted, its words in the log.
-- Also takes a page id ("c12", "p34", "d56") as the message, which is what the chat panel holds.
ALTER FUNCTION staff_act(bigint, jsonb) RENAME TO staff_act_109;
CREATE FUNCTION staff_act(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mid text := coalesce(args->>'message', ''); c chat_messages; why text;
BEGIN
    IF lower(coalesce(args->>'action', '')) = 'delete_message' AND mid ~ '^[cpd][0-9]{1,18}$' THEN
        args := args || jsonb_build_object('kind', CASE left(mid, 1) WHEN 'c' THEN 'chat' WHEN 'p' THEN 'party' ELSE 'dm' END, 'message', substr(mid, 2));
    END IF;
    IF lower(coalesce(args->>'action', '')) <> 'delete_message' OR coalesce(args->>'kind', '') <> 'chat' THEN
        RETURN staff_act_109(player, args);
    END IF;
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    PERFORM staff_need(player, 'chat.delete');
    PERFORM staff_limit(player, 'act');
    SELECT * INTO c FROM chat_messages WHERE id = CASE WHEN coalesce(args->>'message', '') ~ '^[0-9]{1,18}$' THEN (args->>'message')::bigint END;
    IF c.id IS NULL OR c.deleted_at IS NOT NULL THEN
        PERFORM api_fail(404, 'no such message');
    END IF;
    why := staff_reason(args);
    IF c.player_id IS NOT NULL THEN
        PERFORM staff_need_outrank(player, c.player_id);
    END IF;
    UPDATE chat_messages SET deleted_at = now(), deleted_by = player, delete_reason = why WHERE id = c.id;
    PERFORM staff_log_add(player, 'delete_message', c.player_id, why, jsonb_build_object('kind', 'chat', 'message', c.id, 'channel', c.channel, 'body', c.body));
    RETURN jsonb_build_object('ok', true, 'line', 'Message deleted.', 'id', 'c' || c.id);
END $$;

-- POST /api/ac/chat/recent {channel?, before?}: the latest lines for a moderator (chat.delete), deleted ones marked.
-- channel: global, local, match (every match and table), party (every party), dm (every direct message), or all live.
CREATE OR REPLACE FUNCTION chat_recent(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch text := coalesce(nullif(args->>'channel', ''), 'live'); lim integer := setting_num('chat.recent_limit', 100)::int;
        before_ bigint := CASE WHEN args->>'before' ~ '^[0-9]{1,18}$' THEN (args->>'before')::bigint END;
BEGIN
    PERFORM staff_need(player, 'chat.delete');
    PERFORM staff_limit(player, 'read');
    IF ch IN ('live', 'global', 'local', 'match') THEN
        RETURN jsonb_build_object('channel', ch, 'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'c' || m.id, 'n', m.id, 'ch', m.channel,
                'from', jsonb_build_object('id', m.player_id, 'name', m.name, 'role', staff_role(m.player_id)), 'body', m.body, 'at', m.at,
                'deleted', m.deleted_at IS NOT NULL, 'deletedBy', (SELECT username FROM players WHERE id = m.deleted_by), 'deleteReason', m.delete_reason) ORDER BY m.id DESC), '[]')
            FROM (SELECT * FROM chat_messages WHERE (ch = 'live' OR kind = ch) AND (before_ IS NULL OR id < before_) ORDER BY id DESC LIMIT lim) m));
    ELSIF ch = 'party' THEN
        RETURN jsonb_build_object('channel', ch, 'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'p' || c.id, 'n', c.id, 'ch', 'party:' || c.party_id,
                'from', jsonb_build_object('id', c.player_id, 'name', p.username, 'role', staff_role(c.player_id)), 'body', c.body, 'at', c.at, 'deleted', false) ORDER BY c.id DESC), '[]')
            FROM (SELECT * FROM party_chat WHERE player_id IS NOT NULL AND (before_ IS NULL OR id < before_) ORDER BY id DESC LIMIT lim) c JOIN players p ON p.id = c.player_id));
    ELSIF ch = 'dm' THEN
        RETURN jsonb_build_object('channel', ch, 'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', 'd' || d.id, 'n', d.id, 'ch', 'dm to ' || t.username,
                'from', jsonb_build_object('id', d.from_id, 'name', p.username, 'role', staff_role(d.from_id)), 'body', d.body, 'at', d.at, 'deleted', false) ORDER BY d.id DESC), '[]')
            FROM (SELECT * FROM direct_messages WHERE before_ IS NULL OR id < before_ ORDER BY id DESC LIMIT lim) d JOIN players p ON p.id = d.from_id JOIN players t ON t.id = d.to_id));
    END IF;
    PERFORM api_fail(422, 'which channel? live, global, local, match, party or dm');
    RETURN NULL;
END $$;

-- ---- the filter, for staff ----------------------------------------------------------------------------------------

-- POST /api/ac/chat/filter: every list (chat.filter).
CREATE OR REPLACE FUNCTION chat_filter_lists(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM staff_need(player, 'chat.filter');
    PERFORM staff_limit(player, 'read');
    RETURN jsonb_build_object(
        'kinds', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'action', action, 'strike', strike, 'rank', rank, 'line', line) ORDER BY rank), '[]') FROM chat_filter_kinds),
        'terms', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'term', t.term, 'kind', t.kind, 'mode', t.mode, 'enabled', t.enabled, 'note', t.note,
                    'by', p.username, 'at', t.added_at) ORDER BY t.kind, t.term), '[]') FROM chat_filter_terms t LEFT JOIN players p ON p.id = t.added_by),
        'patterns', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', x.kind, 'target', x.target, 'pattern', x.pattern, 'line', x.line,
                    'enabled', x.enabled, 'note', x.note, 'by', p.username, 'at', x.added_at) ORDER BY x.kind, x.id), '[]') FROM chat_filter_patterns x LEFT JOIN players p ON p.id = x.added_by),
        'allow', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'word', a.word, 'note', a.note) ORDER BY a.word), '[]') FROM chat_filter_allow a),
        'settings', (SELECT jsonb_object_agg(key, value) FROM settings WHERE key LIKE 'chat.%'));
END $$;

-- POST /api/ac/chat/filter_edit {op, list, ...} (chat.filter), each change in the staff log:
--   {op: "add", list: "term", term, kind, mode?, note?}     {op: "add", list: "pattern", kind, pattern, target?, line?, note?}
--   {op: "add", list: "allow", word, note?}                  {op: "remove" | "enable" | "disable", list, id}
--   {op: "kind", kind, action?, strike?, line?}              {op: "setting", key: "chat.<name>", value}
CREATE OR REPLACE FUNCTION chat_filter_edit(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE op text := lower(coalesce(args->>'op', '')); lst text := lower(coalesce(args->>'list', '')); id_ bigint; v text; k text; n integer;
        what jsonb;
BEGIN
    PERFORM staff_need(player, 'chat.filter');
    PERFORM staff_limit(player, 'act');
    id_ := CASE WHEN args->>'id' ~ '^[0-9]{1,18}$' THEN (args->>'id')::bigint END;
    k := lower(coalesce(args->>'kind', ''));
    IF op = 'add' AND lst = 'term' THEN
        v := lower(btrim(coalesce(args->>'term', '')));
        IF length(regexp_replace(chat_norm(v), '[^a-z]', '', 'g')) < 2 OR length(v) > 40 THEN
            PERFORM api_fail(422, 'a term needs two or more letters (at most 40 characters)');
        END IF;
        IF NOT EXISTS (SELECT 1 FROM chat_filter_kinds WHERE kind = k) THEN
            PERFORM api_fail(422, 'which kind?');
        END IF;
        IF coalesce(args->>'mode', 'word') NOT IN ('word', 'prefix', 'contains') THEN
            PERFORM api_fail(422, 'mode: word, prefix or contains');
        END IF;
        INSERT INTO chat_filter_terms (term, kind, mode, note, added_by) VALUES (v, k, coalesce(args->>'mode', 'word'), nullif(left(args->>'note', 200), ''), player)
        ON CONFLICT (term, kind) DO UPDATE SET mode = EXCLUDED.mode, enabled = true, note = coalesce(EXCLUDED.note, chat_filter_terms.note)
        RETURNING id INTO id_;
        what := jsonb_build_object('term', v, 'kind', k, 'mode', coalesce(args->>'mode', 'word'));
    ELSIF op = 'add' AND lst = 'pattern' THEN
        v := btrim(coalesce(args->>'pattern', ''));
        IF length(v) < 2 OR length(v) > 400 THEN
            PERFORM api_fail(422, 'a pattern of 2 to 400 characters');
        END IF;
        BEGIN
            PERFORM '' ~ v;
        EXCEPTION WHEN invalid_regular_expression THEN
            PERFORM api_fail(422, 'that pattern is not a valid regular expression');
        END;
        IF NOT EXISTS (SELECT 1 FROM chat_filter_kinds WHERE kind = k) THEN
            PERFORM api_fail(422, 'which kind?');
        END IF;
        INSERT INTO chat_filter_patterns (kind, target, pattern, line, note, added_by)
        VALUES (k, CASE WHEN args->>'target' = 'raw' THEN 'raw' ELSE 'norm' END, v, nullif(left(btrim(coalesce(args->>'line', '')), 200), ''), nullif(left(args->>'note', 200), ''), player)
        ON CONFLICT (kind, pattern) DO UPDATE SET enabled = true RETURNING id INTO id_;
        what := jsonb_build_object('pattern', v, 'kind', k);
    ELSIF op = 'add' AND lst = 'allow' THEN
        v := lower(btrim(coalesce(args->>'word', '')));
        IF v !~ '^[a-z]{3,40}$' THEN
            PERFORM api_fail(422, 'an allowed word is 3 to 40 plain letters');
        END IF;
        INSERT INTO chat_filter_allow (word, note, added_by) VALUES (v, nullif(left(args->>'note', 200), ''), player)
        ON CONFLICT (word) DO UPDATE SET note = coalesce(EXCLUDED.note, chat_filter_allow.note) RETURNING id INTO id_;
        what := jsonb_build_object('word', v);
    ELSIF op IN ('remove', 'enable', 'disable') AND lst IN ('term', 'pattern', 'allow') THEN
        IF lst = 'term' THEN
            SELECT to_jsonb(t) INTO what FROM chat_filter_terms t WHERE id = id_;
            IF op = 'remove' THEN DELETE FROM chat_filter_terms WHERE id = id_; ELSE UPDATE chat_filter_terms SET enabled = (op = 'enable') WHERE id = id_; END IF;
        ELSIF lst = 'pattern' THEN
            SELECT to_jsonb(t) INTO what FROM chat_filter_patterns t WHERE id = id_;
            IF op = 'remove' THEN DELETE FROM chat_filter_patterns WHERE id = id_; ELSE UPDATE chat_filter_patterns SET enabled = (op = 'enable') WHERE id = id_; END IF;
        ELSE
            IF op <> 'remove' THEN PERFORM api_fail(422, 'allowed words are added or removed'); END IF;
            SELECT to_jsonb(t) INTO what FROM chat_filter_allow t WHERE id = id_;
            DELETE FROM chat_filter_allow WHERE id = id_;
        END IF;
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n = 0 THEN
            PERFORM api_fail(404, 'no such entry');
        END IF;
    ELSIF op = 'kind' THEN
        IF NOT EXISTS (SELECT 1 FROM chat_filter_kinds WHERE kind = k) THEN
            PERFORM api_fail(404, 'which kind?');
        END IF;
        IF args ? 'action' AND coalesce(args->>'action', '') NOT IN ('block', 'mask', 'off') THEN
            PERFORM api_fail(422, 'action: block, mask or off');
        END IF;
        UPDATE chat_filter_kinds SET action = coalesce(args->>'action', action), strike = coalesce((args->>'strike')::boolean, strike),
            line = coalesce(nullif(left(btrim(coalesce(args->>'line', '')), 200), ''), line)
        WHERE kind = k;
        what := (SELECT to_jsonb(x) FROM chat_filter_kinds x WHERE kind = k);
    ELSIF op = 'setting' THEN
        v := coalesce(args->>'key', '');
        IF NOT EXISTS (SELECT 1 FROM settings WHERE key = v AND key LIKE 'chat.%') THEN
            PERFORM api_fail(404, 'no such chat setting');
        END IF;
        IF v NOT IN ('chat.link_allow', 'chat.link_tlds', 'chat.caps_action') AND coalesce(args->>'value', '') !~ '^[0-9]+(\.[0-9]+)?$' THEN
            PERFORM api_fail(422, 'a number');
        END IF;
        what := jsonb_build_object('key', v, 'from', (SELECT value FROM settings WHERE key = v), 'to', left(args->>'value', 2000));
        UPDATE settings SET value = left(args->>'value', 2000) WHERE key = v;
    ELSE
        PERFORM api_fail(422, 'which change? add, remove, enable, disable, kind or setting');
    END IF;
    PERFORM staff_log_add(player, 'filter_' || op, NULL, NULL, jsonb_build_object('list', nullif(lst, ''), 'id', id_) || coalesce(what, '{}'));
    RETURN chat_filter_lists(player) || jsonb_build_object('ok', true, 'line', 'Filter updated.');
END $$;

-- POST /api/ac/chat/filter_test {text}: what the judge would say about a line (nothing is written).
CREATE OR REPLACE FUNCTION chat_filter_test(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t text := coalesce(args->>'text', ''); v jsonb; k chat_filter_kinds; hits jsonb := '[]';
BEGIN
    IF NOT (staff_can(player, 'chat.filter') OR staff_can(player, 'chat.delete')) THEN
        PERFORM staff_need(player, 'chat.filter');
    END IF;
    PERFORM staff_limit(player, 'read');
    FOR k IN SELECT * FROM chat_filter_kinds ORDER BY rank LOOP
        IF chat_has_term(chat_allow_strip(chat_norm(t)), k.kind) OR chat_pattern_hit(t, chat_allow_strip(chat_norm(t)), k.kind) IS NOT NULL
           OR (k.kind = 'link' AND chat_link_hit(t, chat_norm(t))) THEN
            hits := hits || to_jsonb(k.kind);
        END IF;
    END LOOP;
    RETURN jsonb_build_object('normalised', replace(chat_norm(t), chr(1), '·'), 'hits', hits, 'masked', chat_mask(t));
END $$;

-- ---- the game server ----------------------------------------------------------------------------------------------

-- The limits the game server enforces before it asks anything (settings, so they change without a redeploy).
CREATE OR REPLACE FUNCTION chat_limits() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('maxLength', setting_num('chat.max_length', 200), 'globalGapSeconds', setting_num('chat.global_gap_seconds', 8),
        'localPer10s', setting_num('chat.local_per_10s', 5), 'partyPer10s', setting_num('chat.party_per_10s', 5),
        'dmPer10s', setting_num('chat.dm_per_10s', 6), 'floodStrikeAfter', setting_num('chat.flood_strike_after', 4),
        'localMetres', setting_num('chat.local_metres', 500), 'history', setting_num('chat.history', 50))
$$;

CREATE OR REPLACE FUNCTION chat_gs_need(args jsonb) RETURNS void
LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF NOT coalesce(gameserver_ok(args->>'gs'), false) THEN
        PERFORM api_fail(403, 'only the game server can do that');
    END IF;
END $$;

-- gs_hello (the player's token): who this socket is, as the database knows them.
CREATE OR REPLACE FUNCTION chat_gs_hello(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; u timestamptz;
BEGIN
    PERFORM chat_gs_need(args);
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    SELECT * INTO pl FROM players WHERE id = player;
    u := staff_muted_until(player);
    RETURN jsonb_build_object('id', pl.id, 'name', pl.username, 'role', staff_role(pl.id), 'perms', CASE WHEN staff_role(pl.id) IS NULL THEN '[]'::jsonb ELSE staff_perms_of(staff_role(pl.id)) END,
        'guest', NOT guest_can(pl.id, 'chat'), 'guestLine', CASE WHEN NOT guest_can(pl.id, 'chat') THEN guest_message('chat') END,
        'showProfanity', coalesce((SELECT show_profanity FROM chat_prefs WHERE player_id = pl.id), false),
        'party', party_of(pl.id),
        'muted', CASE WHEN u IS NULL THEN NULL ELSE jsonb_build_object('until', u, 'line', staff_mute_words(u)) END,
        'limits', chat_limits());
END $$;

-- gs_send {gs, channel, text} (the player's token): a live line judged, and written if it passes.
CREATE OR REPLACE FUNCTION chat_gs_send(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch text := coalesce(args->>'channel', ''); k text; v jsonb; c chat_messages;
BEGIN
    PERFORM chat_gs_need(args);
    k := CASE WHEN ch = 'global' THEN 'global' WHEN ch = 'local' THEN 'local' WHEN ch ~ '^(match:[a-z0-9_-]{1,40}|table:(bj|rl):[0-9]{1,9})$' THEN 'match' END;
    IF k IS NULL THEN
        PERFORM api_fail(422, 'which channel?');
    END IF;
    v := chat_judge(player, args->>'text', 'live', ch, true);
    IF NOT (v->>'ok')::boolean THEN
        RETURN v;
    END IF;
    INSERT INTO chat_messages (channel, kind, player_id, name, body, masked, norm, pos)
    VALUES (ch, k, player, (SELECT username FROM players WHERE id = player), v->>'body', v->>'masked', v->>'norm',
            CASE WHEN k = 'local' THEN travel_position(player) END)
    RETURNING * INTO c;
    -- (now and then, the old lines go)
    IF random() < 0.01 THEN
        DELETE FROM chat_messages WHERE at < now() - setting_num('chat.keep_days', 30) * interval '1 day';
    END IF;
    RETURN jsonb_build_object('ok', true, 'id', 'c' || c.id, 'body', c.body, 'masked', c.masked, 'at', c.at, 'name', c.name,
        'role', staff_role(player), 'from', player);
END $$;

-- gs_strike {gs, kind} (the player's token): a strike the game server saw (flooding), which can mute.
CREATE OR REPLACE FUNCTION chat_gs_strike(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u timestamptz;
BEGIN
    PERFORM chat_gs_need(args);
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    u := chat_strike(player, CASE WHEN args->>'kind' ~ '^[a-z]{2,16}$' THEN args->>'kind' ELSE 'spam' END, 'flooding');
    RETURN jsonb_build_object('ok', true, 'muted', CASE WHEN u IS NULL THEN NULL ELSE jsonb_build_object('until', u, 'line', staff_mute_words(u)) END);
END $$;

-- gs_member {gs, channel} (the player's token): whether they may hear a casino table's chat.
CREATE OR REPLACE FUNCTION chat_gs_member(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM chat_gs_need(args);
    RETURN jsonb_build_object('member', coalesce(player, 0) > 0 AND chat_member(player, coalesce(args->>'channel', '')));
END $$;

-- gs_where {gs, ids}: where the server has each player now (for "local"), as {"p12": [lon, lat]}.
CREATE OR REPLACE FUNCTION chat_gs_where(args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ids bigint[]; i bigint; x double precision; y double precision; out jsonb := '{}';
BEGIN
    PERFORM chat_gs_need(args);
    SELECT coalesce(array_agg(DISTINCT substring(v FROM '([0-9]{1,18})$')::bigint), '{}') INTO ids
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(args->'ids') = 'array' THEN args->'ids' ELSE '[]' END) v
    WHERE v ~ '^p?[0-9]{1,18}$';
    IF coalesce(array_length(ids, 1), 0) > 2000 THEN
        PERFORM api_fail(422, 'at most 2000 players at a time');
    END IF;
    FOREACH i IN ARRAY ids LOOP
        SELECT round(ST_X(p)::numeric, 6)::float8, round(ST_Y(p)::numeric, 6)::float8 INTO x, y FROM (SELECT travel_position(i) AS p) q;
        IF x IS NOT NULL THEN
            out := out || jsonb_build_object('p' || i, jsonb_build_array(x, y));
        END IF;
    END LOOP;
    RETURN jsonb_build_object('where', out);
END $$;

-- gs_deleted {gs, after?}: lines deleted since staff log id `after` (as page ids), and the newest id to ask from next.
CREATE OR REPLACE FUNCTION chat_gs_deleted(args jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE after_ bigint := CASE WHEN args->>'after' ~ '^[0-9]{1,18}$' THEN (args->>'after')::bigint END;
BEGIN
    PERFORM chat_gs_need(args);
    IF after_ IS NULL THEN
        RETURN jsonb_build_object('ids', '[]'::jsonb, 'last', (SELECT coalesce(max(id), 0) FROM staff_log));
    END IF;
    RETURN jsonb_build_object(
        'ids', (SELECT coalesce(jsonb_agg(CASE details->>'kind' WHEN 'chat' THEN 'c' WHEN 'party' THEN 'p' ELSE 'd' END || (details->>'message') ORDER BY id), '[]')
                FROM (SELECT * FROM staff_log WHERE id > after_ AND action = 'delete_message' ORDER BY id LIMIT 500) l),
        'last', greatest(after_, (SELECT coalesce(max(id), 0) FROM (SELECT id FROM staff_log WHERE id > after_ ORDER BY id LIMIT 500) l)));
END $$;

-- ---- the router ---------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION chat_request(player bigint, method text, path text, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE name text := regexp_replace(path, '^/api/(ac/)?chat/', '');
BEGIN
    player := coalesce(player, 0);
    args := CASE WHEN jsonb_typeof(args) = 'object' THEN args ELSE '{}' END;
    IF upper(coalesce(method, '')) <> 'POST' THEN
        PERFORM api_fail(405, 'use POST');
    END IF;
    CASE name
        WHEN 'history' THEN RETURN chat_history(player, args);
        WHEN 'dms' THEN IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF; RETURN chat_dms(player);
        WHEN 'send' THEN RETURN chat_send(player, args);
        WHEN 'report' THEN RETURN chat_report(player, args);
        WHEN 'prefs' THEN RETURN chat_prefs_of(player, args);
        WHEN 'recent' THEN RETURN chat_recent(player, args);
        WHEN 'filter' THEN RETURN chat_filter_lists(player);
        WHEN 'filter_edit' THEN RETURN chat_filter_edit(player, args);
        WHEN 'filter_test' THEN RETURN chat_filter_test(player, args);
        WHEN 'gs_hello' THEN RETURN chat_gs_hello(player, args);
        WHEN 'gs_send' THEN RETURN chat_gs_send(player, args);
        WHEN 'gs_strike' THEN RETURN chat_gs_strike(player, args);
        WHEN 'gs_member' THEN RETURN chat_gs_member(player, args);
        WHEN 'gs_where' THEN RETURN chat_gs_where(args);
        WHEN 'gs_deleted' THEN RETURN chat_gs_deleted(args);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- 104's /api/ac/* router, with /api/ac/chat/*.
ALTER FUNCTION ac_request(bigint, text, text, jsonb) RENAME TO ac_request_109;
CREATE FUNCTION ac_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/ac/chat/%' THEN
        RETURN chat_request(coalesce(player, 0), method, path, body);
    END IF;
    RETURN ac_request_109(player, method, path, body);
END $$;

-- ---- the starting lists -------------------------------------------------------------------------------------------
-- A starting point the staff extend in the panel. Hate and slurs are blocked (prefix: the word and what is built on it;
-- word: only alone, where it is also part of innocent words); profanity is masked; the allow list keeps the usual
-- innocent words clear.

INSERT INTO chat_filter_terms (term, kind, mode, note) VALUES
    ('nigger', 'hate', 'prefix', NULL), ('nigga', 'hate', 'prefix', NULL), ('niggas', 'hate', 'word', NULL),
    ('faggot', 'hate', 'prefix', NULL), ('fag', 'hate', 'word', NULL), ('fags', 'hate', 'word', NULL),
    ('kike', 'hate', 'word', NULL), ('spic', 'hate', 'word', NULL), ('chink', 'hate', 'word', NULL),
    ('tranny', 'hate', 'word', NULL), ('retard', 'hate', 'prefix', NULL), ('wetback', 'hate', 'prefix', NULL),
    ('gook', 'hate', 'word', NULL), ('raghead', 'hate', 'prefix', NULL), ('towelhead', 'hate', 'prefix', NULL),
    ('coon', 'hate', 'word', NULL), ('kys', 'hate', 'word', 'kill yourself'),
    ('fuck', 'profanity', 'contains', NULL), ('shit', 'profanity', 'contains', NULL), ('cunt', 'profanity', 'prefix', NULL),
    ('bitch', 'profanity', 'prefix', NULL), ('asshole', 'profanity', 'prefix', NULL), ('ass', 'profanity', 'word', NULL),
    ('dick', 'profanity', 'word', NULL), ('dickhead', 'profanity', 'word', NULL), ('cock', 'profanity', 'word', NULL),
    ('pussy', 'profanity', 'word', NULL), ('bastard', 'profanity', 'prefix', NULL), ('wanker', 'profanity', 'prefix', NULL),
    ('twat', 'profanity', 'prefix', NULL), ('bollocks', 'profanity', 'word', NULL), ('prick', 'profanity', 'word', NULL),
    ('slut', 'profanity', 'prefix', NULL), ('whore', 'profanity', 'prefix', NULL), ('crap', 'profanity', 'word', NULL),
    ('piss', 'profanity', 'prefix', NULL), ('bullshit', 'profanity', 'word', NULL), ('wtf', 'profanity', 'word', NULL),
    ('stfu', 'profanity', 'word', NULL)
ON CONFLICT (term, kind) DO NOTHING;

INSERT INTO chat_filter_allow (word, note) VALUES
    ('scunthorpe', 'a town'), ('penistone', 'a town'), ('cockburn', 'a name'), ('hancock', 'a name'), ('peacock', NULL),
    ('cockpit', NULL), ('cocktail', NULL), ('cockroach', NULL), ('shiitake', NULL), ('shitake', NULL), ('assassin', NULL),
    ('retardant', NULL), ('retardation', NULL), ('pissarro', 'a painter'), ('dickens', 'a writer'), ('spicy', NULL),
    ('spice', NULL), ('raccoon', NULL), ('cocoon', NULL), ('therapist', NULL), ('analysis', NULL), ('bitchute', NULL),
    ('mishit', NULL), ('cumshaw', NULL)
ON CONFLICT (word) DO NOTHING;

INSERT INTO chat_filter_patterns (kind, target, pattern, line, note) VALUES
    -- hate and harassment phrases
    ('hate', 'norm', '\m(kill|hang|neck) (your ?self|urself|yourselves)\M', NULL, 'telling someone to kill themselves'),
    ('hate', 'norm', '\mheil (hitler|h)\M|\msieg heil\M|\m1488\M|\mwhite power\M', NULL, 'nazi slogans'),
    -- scams
    ('scam', 'norm', '\mfree (money|cash|coins|gold|items|skins|robux|vbucks|v bucks|nitro)\M', NULL, NULL),
    ('scam', 'norm', '\m(give|send|tell|dm|pm) (me )?(your|ur|yo|you|u) (pass|password|passwd|pw|login|log in|account|acc|token|2fa)\M', NULL, 'asking for a password'),
    ('scam', 'norm', '\m(what s|what is|whats|wats) (your|ur) (pass|password|pw|login)\M', NULL, NULL),
    ('scam', 'norm', '\m(password|passwd|pw|login) (pls|plz|please|pliz)\M', NULL, NULL),
    ('scam', 'norm', '\mdouble (your|ur) (money|cash|coins|gold)\M', NULL, NULL),
    ('scam', 'norm', '\m(sell|selling|buy|buying|cheap) (accounts?|accs?|gold|cash|money|coins)\M.*\m(paypal|bitcoin|btc|crypto|gift ?cards?|venmo|cashapp|real money)\M', NULL, 'real-money trading'),
    ('scam', 'norm', '\m(verify|confirm) (your|ur) (account|acc|identity)\M', NULL, NULL),
    ('scam', 'norm', '\m(i am|im|i m) (an? )?(admin|mod|moderator|staff|developer|dev)\M.*\m(password|pass|pw|login|verify|account)\M', NULL, 'pretending to be staff'),
    -- personal details
    ('pii', 'raw', '[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}', NULL, 'an email address'),
    ('pii', 'norm', '\m(at|@) ?(gmail|googlemail|yahoo|hotmail|outlook|icloud|aol|protonmail|proton|gmx|live|msn)( dot)?( com| co uk| net)?\M', NULL, 'an email address, spelled'),
    ('pii', 'raw', '(^|[^$0-9.,])\+?[0-9]([ ().-]?[0-9]){8,}', NULL, 'a phone number (9+ digits, not after a $)'),
    ('pii', 'raw', '\m[0-9]{1,5}[a-z]? +([a-z]+ +){0,3}(street|st|avenue|ave|road|rd|lane|ln|drive|dr|boulevard|blvd|court|ct|close|crescent|terrace|way)\M', NULL, 'a street address'),
    ('pii', 'norm', '\m(my|our) (home |house )?address (is|=)\M|\mi live (at|on) [0-9]', NULL, NULL),
    ('pii', 'norm', '\m(my|our) (phone|cell|mobile|phone number|snap|snapchat|insta|instagram|whatsapp) (is|=)\M', NULL, 'sharing a contact'),
    -- links (beyond addresses, which chat_link_hit finds)
    ('link', 'norm', '\mdiscord (gg|dot gg|com invite)\M', NULL, 'a Discord invite'),
    ('link', 'raw', 't\.me/|bit\.ly/|tinyurl', NULL, 'short links'),
    -- spam
    ('spam', 'norm', '\m(sub|subscribe|follow) (to )?(me|my) (on )?(channel|youtube|yt|twitch|tiktok|insta|instagram|twitter)\M', NULL, 'self-promotion'),
    ('spam', 'norm', '\mcheck out my (channel|stream|youtube|twitch|tiktok)\M', NULL, 'self-promotion')
ON CONFLICT (kind, pattern) DO NOTHING;

SELECT chat_filter_rebuild();

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'chat\_%' OR p.proname IN ('ac_request', 'ac_request_109',
                    'friends_send', 'party_chat_send', 'party_status', 'party_status_109', 'friends_thread', 'friends_thread_109',
                    'staff_reports', 'staff_player', 'staff_player_109', 'staff_act', 'staff_act_109')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
