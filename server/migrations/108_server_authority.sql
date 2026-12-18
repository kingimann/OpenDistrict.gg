-- 108: the server has the final say on the last things the page still decided (owner, 2026-12-18: "I want the server
-- to have final say on everything"). Migrations 106 and 107 are held for a city change that is not merged yet; this
-- one and 109 (the detectors) start at 108 so they never collide with it.
--
-- An audit found six places where a page could still say what happened and be believed. Each is closed here, in the
-- database, so it holds whichever server the request came through (the OkayScript server and the SQL API both forward
-- these paths to the same functions; nothing in server/game/*.okay changes):
--
-- 1. The job and training "push" mini-games (056). POST /api/empire/activities/push and /api/train/push took a score
--    from 0 to 1 that the page made up: a perfect score on every push meant about 2.5 times a job's pay an hour and
--    twice the training speed. No page calls them any more (the inside views finish on the clock), so they are gone:
--    both answer 410 and change nothing. A future mini-game should be issued and checked here, as errands are (030).
--
-- 2. People on the street. The page made each person (client/src/street.ts) and told the server their name, their
--    mood and whether they were police ({as: "police"}). Mood decided a threat's guaranteed cash (070) and how hard a
--    pickpocket is (028); "police" unlocked an officer's reward for a report or a tip; and a fresh made-up id was a
--    fresh person, so every once-a-day-per-person limit could be had again at once. Now the server works all of it
--    out from the person's id and the time, with the same small hash the page uses (FNV-1a and mulberry32, ported
--    below as ow_hash and ow_rand, so the page and the server agree to the bit):
--      * mood: street_mood_of(ped): a draw from the id and a time block (the passer-by's own 30-second window, or for
--        a local street.mood_block_s), weighted by the local hour, as the page's moodFor did (without the map tile's
--        details, which the server does not have: the page now draws the same way);
--      * name: street_name_of(ped): the page's own word lists, drawn from the id exactly as the page draws them;
--      * police: only an officer the server knows is there: an id ending in /p0, in a tile and window where
--        ow_rand(tile/window#police) < street.police_share. The page puts its officer there under that id. {as} from
--        the page is thrown away and set from this;
--      * gang members were already the server's (street_gang_of: the turf and the id);
--      * a passer-by's number in its window is at most street.max_ped_index (the page never has more than a few
--        dozen in a tile), and a player deals with at most street.peds_per_window different people in
--        street.peds_window_min minutes (talking, crimes, trade; looking at someone is free). A person met again in
--        the window does not count twice;
--      * threatening the same person again needs street.threat_ped_h hours (it was guaranteed cash every cooldown from
--        someone left scared by the last threat);
--      * a person's remembered mood (street_contacts) goes back to their own mood after street.mood_block_s unless
--        something that happened to them (street_peds: scared by a robbery, angry after an insult) still holds.
--
-- 4. Finds on a walk (075, 076). Every walk had at least walk.events_min (3) finds, even a few metres to the next
--    corner, so short walks over and over paid best. Now the number follows the real length (walk.events_per_km, the
--    minimum only from walk.events_min_trip_m), and the finds a player can take in a day are capped
--    (walk.daily_claims, and walk.daily_cash in coins, notes, wallets and tips).
--
-- 5. Fights (082, 085). {action: "end", result: "won", blows, hits} was believed. The battle is deterministic
--    (client/src/combat/sim.ts, ai.ts: the same seed and the same moves give the same fight), so the server can play
--    it again. A fight with money on it now starts from facts the database gives (fight.setup: a seed it picks, the
--    mode, the arena, the opponent, and the player's own stats, kit, pockets, health and effects read here), and the
--    game server (gameserver/, the same pattern as zombie runs in 102) replays the player's moves with the very same
--    TypeScript (client/src/combat/setup.ts, sim.ts, ai.ts) and settles it with {action: "gs_end"} and its secret.
--    Why the game server and not an SQL port: the AI looks ahead and scores every move; a second copy in PL/pgSQL would
--    drift from the page's the first time either changed, and a fight replayed wrongly is a wrong refund. One copy of
--    the rules, run by the page and by the server, cannot drift.
--      * fight.server_authoritative (default 0, like 102 and 103's switches): at 1 a player's own "won" is refused
--        (403); "lost" and "surrendered" stay theirs (they only cost the player). Flip it once the game server is
--        deployed and config.json has "gameserver";
--      * whatever the switch: a "won" sooner than fight.min_won_s after the start is refused (no fight is won that
--        fast), and the moves are kept with the fight (fights.actions) for review;
--      * {action: "gs_setup", fight, gs} gives the game server the fight's setup; {action: "gs_end", fight, result,
--        blows, hits, gs} ends it exactly as the player's end did (the refund on a win, the wear).
--
-- 6. Who is who in a live room (client/src/room.ts: the map, the yard, duels, the casino floor). Supabase Realtime
--    takes any id and name a page announces, so anyone could appear as anyone. Now a signed-in page asks for a
--    short-lived token (POST /api/ac/presence {}: an HMAC of the player id and its expiry under ac_secret, never the
--    key) and puts it in its presence; the other pages ask POST /api/ac/presence_check {tokens: [...]} which tokens
--    are good and whose they are, and mark anyone whose token is missing, wrong, expired or someone else's as
--    unverified. The limit, said plainly: this makes impersonation visible, it does not stop a forged page from
--    announcing itself; and Broadcast messages (positions, emotes) carry only the sender's self-declared id, so a page
--    that copies someone's id shares their verified mark until it is caught by its missing token in presence. Chat is
--    left to its own work (104 and the chat change): nothing here touches it.
--
-- Hole 3 (the answer keys in the pickpocket, mugging and errand games) and the new detectors are in 109.

INSERT INTO settings (key, value) VALUES
    ('street.mood_block_s', '1800'),        -- a local's mood holds this long; a remembered mood goes back after it
    ('street.police_share', '0.0233'),      -- tile-windows with an officer on foot (the page: POLICE_PER_TILE x 2/GENS)
    ('street.max_ped_index', '40'),         -- a passer-by's number in its tile and window
    ('street.peds_per_window', '40'),       -- different people a player deals with ...
    ('street.peds_window_min', '60'),       -- ... in this many minutes
    ('street.threat_ped_h', '24'),          -- threatening the same person again
    ('walk.events_min_trip_m', '500'),      -- walk.events_min applies only to walks at least this long
    ('walk.daily_claims', '40'),            -- finds taken in a day (UTC)
    ('walk.daily_cash', '300'),             -- coins, notes, wallets and tips in a day
    ('fight.server_authoritative', '0'),
    ('fight.min_won_s', '6'),
    ('fight.actions_max', '2000'),          -- moves kept with a fight
    ('presence.token_minutes', '30')
ON CONFLICT (key) DO NOTHING;

-- ---- 1. the push mini-games ---------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION go_activity_push(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM api_fail(410, 'working harder in person is gone: the job finishes on its own clock');
    RETURN NULL;
END $$;
CREATE OR REPLACE FUNCTION go_train_push(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM api_fail(410, 'pushing a set is gone: training finishes on its own clock');
    RETURN NULL;
END $$;

-- ---- 2. people on the street --------------------------------------------------------------------------------------

-- The page's hash (client/src/street.ts hash: FNV-1a, then a final mix) on unsigned 32-bit numbers held in bigint.
-- ow_imul is Math.imul: the low 32 bits of a product, split so nothing overflows 63 bits.
CREATE OR REPLACE FUNCTION ow_imul(a bigint, b bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT (((a & 4294967295) * (b & 65535)) + ((((a & 4294967295) * ((b >> 16) & 65535)) & 65535) << 16)) & 4294967295
$$;

CREATE OR REPLACE FUNCTION ow_hash(s text) RETURNS bigint
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE h bigint := 2166136261; i integer;
BEGIN
    FOR i IN 1 .. length(s) LOOP
        h := h # ascii(substr(s, i, 1));
        h := ow_imul(h, 16777619);
    END LOOP;
    h := h # (h >> 15);
    h := ow_imul(h, 2246822507);
    h := h # (h >> 13);
    RETURN h;
END $$;

-- The k-th number (1, 2, ...) from the page's rng(seed) (mulberry32), in [0, 1).
CREATE OR REPLACE FUNCTION ow_rand(seed bigint, k integer) RETURNS double precision
LANGUAGE plpgsql IMMUTABLE PARALLEL SAFE AS $$
DECLARE a bigint := seed & 4294967295; t bigint; i integer;
BEGIN
    FOR i IN 1 .. greatest(k, 1) LOOP
        a := (a + 1831565813) & 4294967295;   -- 0x6d2b79f5
        t := a;
        t := ow_imul(t # (t >> 15), t | 1);
        t := t # ((t + ow_imul(t # (t >> 7), t | 61)) & 4294967295);
    END LOOP;
    RETURN ((t # (t >> 14)) & 4294967295)::double precision / 4294967296.0;
END $$;

-- The page's pick(r, list): list[floor(r * n) % n] (1-based here).
CREATE OR REPLACE FUNCTION ow_pick(r double precision, list text[]) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
    SELECT list[1 + (floor(r * cardinality(list))::int % cardinality(list))]
$$;

-- A person's id, read: the tile, the window (null for a local), what follows (L0, 12, g1, p0).
CREATE OR REPLACE FUNCTION street_ped_parts(ped text, OUT tx bigint, OUT ty bigint, OUT win bigint, OUT tail text)
LANGUAGE sql IMMUTABLE AS $$
    SELECT split_part(ped, '/', 1)::bigint, split_part(ped, '/', 2)::bigint,
           CASE WHEN split_part(ped, '/', 3) LIKE 'L%' THEN NULL ELSE split_part(ped, '/', 3)::bigint END,
           CASE WHEN split_part(ped, '/', 3) LIKE 'L%' THEN split_part(ped, '/', 3) ELSE split_part(ped, '/', 4) END
$$;

-- The local hour at a tile's centre at a time (the page's localHour(lon, ms)).
CREATE OR REPLACE FUNCTION street_tile_hour(tx bigint, at_s double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$
    SELECT (((at_s / 3600.0 + (((tx + 0.5) / 131072.0) * 360 - 180) / 15.0)::numeric % 24 + 24) % 24)::double precision
$$;

-- A person's mood, the server's: drawn from their id and a time block, weighted by the hour where they are. The page
-- (client/src/street.ts serverMood) draws the same number the same way, so the dot on the map is the mood here.
CREATE OR REPLACE FUNCTION street_mood_of(ped text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE p record; at_s double precision; block bigint; hr double precision; late boolean; work boolean;
        w double precision[]; moods text[] := ARRAY['happy', 'busy', 'tired', 'angry', 'scared', 'drunk'];
        total double precision := 0; x double precision; i integer;
BEGIN
    SELECT * INTO p FROM street_ped_parts(ped);
    IF p.tail LIKE 'g%' OR p.tail LIKE 'p%' THEN
        RETURN 'busy';
    END IF;
    -- a passer-by: their own window's time; a local: now
    at_s := CASE WHEN p.win IS NOT NULL THEN p.win * 30.0 ELSE extract(epoch FROM now()) END;
    block := floor(at_s / greatest(setting_num('street.mood_block_s', 1800), 30));
    hr := street_tile_hour(p.tx, at_s);
    late := hr >= 22 OR hr < 4;
    work := hr >= 7 AND hr < 19;
    w := ARRAY[3, CASE WHEN work THEN 3.5 ELSE 1 END, CASE WHEN late OR hr < 8 THEN 3 ELSE 1.2 END, 0.8,
               CASE WHEN late THEN 1.6 ELSE 0.5 END, CASE WHEN late THEN 2 ELSE 0 END];
    FOR i IN 1 .. 6 LOOP total := total + w[i]; END LOOP;
    x := ow_rand(ow_hash(ped || '#mood#' || block), 1) * total;
    FOR i IN 1 .. 6 LOOP
        x := x - w[i];
        IF x < 0 THEN RETURN moods[i]; END IF;
    END LOOP;
    RETURN 'happy';
END $$;

-- A person's name, drawn as the page draws it (street.ts spawn and spawnGang: the same lists, the same draws before).
CREATE OR REPLACE FUNCTION street_name_of(ped text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
    first_ text[] := ARRAY['Ada', 'Ben', 'Cleo', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Lena', 'Milo', 'Nia',
        'Otto', 'Pia', 'Ravi', 'Sol', 'Tess', 'Uma', 'Vic', 'Wren', 'Yara', 'Zed', 'Ari', 'Bo', 'Cass', 'Dina', 'Ezra', 'Lou',
        'Mara', 'Noor', 'Omar', 'Rosa', 'Sami', 'Theo', 'Ines', 'Jade', 'Kofi', 'Luca'];
    sur_a text[] := ARRAY['Bran', 'Cor', 'Dal', 'Fen', 'Gar', 'Hal', 'Kes', 'Lor', 'Mor', 'Pell', 'Quin', 'Ros', 'Sten', 'Tal',
        'Var', 'Wex', 'Ash', 'Brook', 'Cald', 'Dun', 'Ell', 'Hart', 'Ock', 'Rid'];
    sur_b text[] := ARRAY['by', 'dale', 'er', 'ford', 'ley', 'man', 'ner', 'ridge', 'ton', 'well', 'wick', 'son', 'more', 'field',
        'holt', 'stead'];
    seed bigint := ow_hash(ped); tail text := (street_ped_parts(ped)).tail; k integer := 0;
BEGIN
    IF tail LIKE 'g%' THEN
        k := 0;                                   -- a gang member: the name comes first
    ELSIF tail LIKE 'p%' THEN
        k := 2;                                   -- an officer: skin and hair, then the name
    ELSE
        -- a walker: (a passer-by's old mood draw), skin, hair, top, the hat roll (and the hat), the bag
        k := CASE WHEN tail LIKE 'L%' THEN 0 ELSE 1 END + 3;
        k := k + 1;
        IF ow_rand(seed, k) < 0.22 THEN k := k + 1; END IF;
        k := k + 1;
    END IF;
    RETURN ow_pick(ow_rand(seed, k + 1), first_) || ' ' || ow_pick(ow_rand(seed, k + 2), sur_a) || ow_pick(ow_rand(seed, k + 3), sur_b);
END $$;

-- An officer on foot is there: the page's officer of a tile and window (id tile/window/p0), when the draw says that
-- tile-window has one.
CREATE OR REPLACE FUNCTION street_is_officer(ped text) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE p record;
BEGIN
    IF coalesce(ped, '') !~ '^[0-9]{1,7}/[0-9]{1,7}/[0-9]{1,12}/p0$' THEN
        RETURN false;
    END IF;
    SELECT * INTO p FROM street_ped_parts(ped);
    RETURN ow_rand(ow_hash(p.tx || '/' || p.ty || '/' || p.win || '#police'), 1) < setting_num('street.police_share', 0.0233);
END $$;

-- The people a player has dealt with lately (the distinct-person limit).
CREATE TABLE IF NOT EXISTS street_ped_seen (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped        text NOT NULL,
    at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, ped)
);
CREATE INDEX IF NOT EXISTS street_ped_seen_at ON street_ped_seen (player_id, at);
ALTER TABLE street_ped_seen ENABLE ROW LEVEL SECURITY;
ALTER TABLE street_contacts ADD COLUMN IF NOT EXISTS threat_at timestamptz;

-- 028's check of a person and their place, then what only the server may say about the id: the officer's id only
-- where an officer is, a gang member's number in a group, a passer-by's number in a window.
ALTER FUNCTION street_check(bigint, jsonb) RENAME TO street_check_028;
CREATE FUNCTION street_check(player bigint, body jsonb) RETURNS geometry
LANGUAGE plpgsql AS $$
DECLARE ped text := coalesce(body->>'ped', ''); pt geometry; tail text;
BEGIN
    IF ped ~ '^[0-9]{1,7}/[0-9]{1,7}/[0-9]{1,12}/p0$' THEN
        pt := street_check_028(player, jsonb_set(body, '{ped}', to_jsonb(regexp_replace(ped, 'p0$', '0'))));
        IF NOT street_is_officer(ped) THEN
            PERFORM api_fail(404, 'there is no officer there');
        END IF;
        RETURN pt;
    END IF;
    pt := street_check_028(player, body);
    tail := (street_ped_parts(ped)).tail;
    IF tail ~ '^[0-9]+$' AND tail::int > setting_num('street.max_ped_index', 40) THEN
        PERFORM api_fail(400, 'who is that?');
    END IF;
    IF tail ~ '^g[0-9]+$' AND substr(tail, 2)::int > 4 THEN
        PERFORM api_fail(400, 'who is that?');
    END IF;
    RETURN pt;
END $$;

-- A player dealing with a person: a new person counts against street.peds_per_window in street.peds_window_min.
CREATE OR REPLACE FUNCTION street_ped_gate(who bigint, person text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer; win interval := make_interval(mins => greatest(setting_num('street.peds_window_min', 60), 1)::int);
BEGIN
    IF coalesce(who, 0) = 0 OR coalesce(person, '') = '' THEN
        RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM street_ped_seen s WHERE s.player_id = who AND s.ped = person AND s.at > now() - win) THEN
        RETURN;
    END IF;
    SELECT count(*) INTO n FROM street_ped_seen s WHERE s.player_id = who AND s.at > now() - win;
    IF n >= setting_num('street.peds_per_window', 40) THEN
        PERFORM api_fail(429, 'people round here have had enough of you for now: give it a while');
    END IF;
    INSERT INTO street_ped_seen AS s (player_id, ped, at) VALUES (who, person, now())
    ON CONFLICT ON CONSTRAINT street_ped_seen_pkey DO UPDATE SET at = now();
    DELETE FROM street_ped_seen s WHERE s.player_id = who AND s.at < now() - win - interval '1 day';
END $$;

-- 025's contact, with the server's name and mood (the page's are ignored). A mood something did to them
-- (street_peds) wins while it lasts; a remembered mood older than street.mood_block_s goes back to their own.
CREATE OR REPLACE FUNCTION street_contact(player bigint, body jsonb) RETURNS street_contacts
LANGUAGE plpgsql AS $$
DECLARE c street_contacts; who text := body->>'ped'; nm text; md text; shared street_peds;
BEGIN
    nm := street_name_of(who);
    md := street_mood_of(who);
    SELECT * INTO shared FROM street_peds WHERE street_peds.ped = who;
    IF shared.mood IS NOT NULL AND shared.mood_until > now() THEN
        md := shared.mood;
    END IF;
    INSERT INTO street_contacts (player_id, ped, name, mood) VALUES (player, who, nm, md)
    ON CONFLICT (player_id, ped) DO UPDATE SET
        mood = CASE WHEN shared.mood_until > now() THEN shared.mood
                    WHEN street_contacts.last_at < now() - make_interval(secs => setting_num('street.mood_block_s', 1800)) THEN md
                    ELSE street_contacts.mood END,
        name = nm, last_at = now()
    RETURNING * INTO c;
    RETURN c;
END $$;

-- What the page sends about a person, made the server's: no name or mood, and {as: "police"} only for an officer
-- the server knows is there.
CREATE OR REPLACE FUNCTION street_clean_body(body jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT (coalesce(body, '{}'::jsonb) - 'mood' - 'name' - 'as')
        || CASE WHEN street_is_officer(body->>'ped') THEN '{"as": "police"}'::jsonb ELSE '{}'::jsonb END
$$;

-- 070's actions: the person cleaned, counted, and the same person not threatened again for street.threat_ped_h.
ALTER FUNCTION street_act(bigint, jsonb) RENAME TO street_act_070;
CREATE FUNCTION street_act(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b jsonb := street_clean_body(body); r jsonb; last_ timestamptz;
BEGIN
    PERFORM street_check(player, b);
    IF b->>'action' IN ('record', 'surrender', 'report', 'tip') AND coalesce(b->>'as', '') <> 'police' THEN
        PERFORM api_fail(400, 'ask a police officer');
    END IF;
    PERFORM street_ped_gate(player, b->>'ped');
    IF b->>'action' = 'threaten' THEN
        SELECT threat_at INTO last_ FROM street_contacts WHERE player_id = player AND ped = b->>'ped';
        IF last_ > now() - make_interval(hours => greatest(setting_num('street.threat_ped_h', 24), 0)::int) THEN
            PERFORM api_fail(409, 'they will not fall for that twice: leave them be');
        END IF;
    END IF;
    r := street_act_070(player, b);
    IF b->>'action' = 'threaten' THEN
        UPDATE street_contacts SET threat_at = now() WHERE player_id = player AND ped = b->>'ped';
    END IF;
    RETURN r;
END $$;

-- 025's crimes and 028's look, with the person cleaned (and a crime counted).
ALTER FUNCTION street_challenge(bigint, jsonb) RENAME TO street_challenge_025;
CREATE FUNCTION street_challenge(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b jsonb := street_clean_body(body);
BEGIN
    IF coalesce(b->>'as', '') = 'police' THEN
        PERFORM api_fail(400, 'not on a police officer');
    END IF;
    PERFORM street_check(player, b);
    PERFORM street_ped_gate(player, b->>'ped');
    RETURN street_challenge_025(player, b);
END $$;

-- (the mood the page shows comes back in the look's contact, as before: the server's now)
ALTER FUNCTION street_look(bigint, jsonb) RENAME TO street_look_028;
CREATE FUNCTION street_look(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    RETURN street_look_028(player, street_clean_body(body));
END $$;

-- 083's trade with someone on the street, the person cleaned and counted.
ALTER FUNCTION street_trade(bigint, jsonb) RENAME TO street_trade_083;
CREATE FUNCTION street_trade(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b jsonb := street_clean_body(body);
BEGIN
    IF coalesce(b->>'action', 'look') <> 'look' THEN
        PERFORM street_check(player, b);
        PERFORM street_ped_gate(player, b->>'ped');
    END IF;
    RETURN street_trade_083(player, b);
END $$;

-- ---- 4. finds on a walk -------------------------------------------------------------------------------------------

-- 075's events, as many as the walk is long: walk.events_per_km of them, walk.events_min only on a walk of
-- walk.events_min_trip_m or more, walk.events_max at most.
CREATE OR REPLACE FUNCTION walk_events(t trips) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE n integer; i integer; r double precision; k text; amt bigint; out jsonb := '[]'::jsonb; at double precision;
BEGIN
    n := floor(coalesce(t.length_m, 0) / 1000.0 * setting_num('walk.events_per_km', 7))::int;
    IF coalesce(t.length_m, 0) >= setting_num('walk.events_min_trip_m', 500) THEN
        n := greatest(n, setting_num('walk.events_min', 3)::int);
    END IF;
    n := least(n, setting_num('walk.events_max', 10)::int);
    IF n <= 0 THEN
        RETURN out;
    END IF;
    FOR i IN 0 .. n - 1 LOOP
        r := walk_rand(t.id, i, 'kind');
        k := CASE WHEN r < 0.20 THEN 'coin' WHEN r < 0.28 THEN 'cash' WHEN r < 0.32 THEN 'wallet' WHEN r < 0.38 THEN 'tourist'
                  WHEN r < 0.44 THEN 'dog' WHEN r < 0.56 THEN 'bin' WHEN r < 0.64 THEN 'item' WHEN r < 0.69 THEN 'busker'
                  WHEN r < 0.80 THEN 'puddle' WHEN r < 0.89 THEN 'works' ELSE 'pigeons' END;
        amt := CASE k WHEN 'coin' THEN 1 + floor(walk_rand(t.id, i, 'amt') * setting_num('walk.coin_max', 6))
                      WHEN 'cash' THEN setting_num('walk.cash_min', 5) + floor(walk_rand(t.id, i, 'amt') * (setting_num('walk.cash_max', 30) - setting_num('walk.cash_min', 5) + 1))
                      WHEN 'wallet' THEN setting_num('walk.wallet_reward', 25)
                      WHEN 'tourist' THEN setting_num('walk.tourist_tip', 8)
                      WHEN 'dog' THEN setting_num('walk.dog_energy', 3)
                      ELSE 0 END;
        at := 0.08 + 0.84 * (i + 0.15 + 0.7 * walk_rand(t.id, i, 'at')) / n;
        IF k IN ('item', 'bin') THEN amt := 1; END IF;
        out := out || jsonb_build_object('i', i, 'kind', k, 'at', round(at::numeric, 4), 'amount', amt,
                                         'side', CASE WHEN walk_rand(t.id, i, 'side') < 0.5 THEN 'left' ELSE 'right' END);
    END LOOP;
    RETURN out;
END $$;

-- 076's claim, within the day's caps.
ALTER FUNCTION walk_claim(bigint, jsonb) RENAME TO walk_claim_076;
CREATE FUNCTION walk_claim(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE n integer; got bigint;
BEGIN
    SELECT count(*) INTO n FROM walk_claims c JOIN trips t ON t.id = c.trip_id
    WHERE t.player_id = player AND c.at >= date_trunc('day', now());
    IF n >= setting_num('walk.daily_claims', 40) THEN
        PERFORM api_fail(429, 'you have found plenty today: the streets have nothing more for you until tomorrow');
    END IF;
    SELECT coalesce(sum(amount), 0) INTO got FROM ledger
    WHERE player_id = player AND kind IN ('walk_coin', 'walk_cash', 'walk_wallet', 'walk_tourist') AND created_at >= date_trunc('day', now());
    IF got >= setting_num('walk.daily_cash', 300) THEN
        PERFORM api_fail(429, 'you have found plenty today: the streets have nothing more for you until tomorrow');
    END IF;
    RETURN walk_claim_076(player, body);
END $$;

-- ---- 5. fights ----------------------------------------------------------------------------------------------------

ALTER TABLE fights ADD COLUMN IF NOT EXISTS seed bigint;
ALTER TABLE fights ADD COLUMN IF NOT EXISTS setup jsonb;
ALTER TABLE fights ADD COLUMN IF NOT EXISTS actions jsonb;
ALTER TABLE fights ADD COLUMN IF NOT EXISTS settled_by text CHECK (settled_by IN ('player', 'server'));
ALTER TABLE fights ADD COLUMN IF NOT EXISTS blows integer;
ALTER TABLE fights ADD COLUMN IF NOT EXISTS hits integer;

-- The player as a fight sees them, read here (the page's battledemo.ts loadReal read the same things from the API):
-- trained stats (agility: the mean of speed and dexterity), what they wear (slot < 0, in slot order) and how worn,
-- what they carry (by kind, in the order first carried; the battle keeps the usable ones), health and effects.
CREATE OR REPLACE FUNCTION fight_facts(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE inv bigint := inv_player(player); v record; e jsonb := '[]'::jsonb;
BEGIN
    SELECT * INTO v FROM vitals_now(player);
    IF v.hunger <= 0 THEN e := e || '"starving"'::jsonb; END IF;
    IF v.thirst <= 0 THEN e := e || '"parched"'::jsonb; END IF;
    IF energy_now(player) < 15 THEN e := e || '"tired"'::jsonb; END IF;
    RETURN jsonb_build_object(
        'name', (SELECT username FROM players WHERE id = player),
        'stats', jsonb_build_object('strength', stat_level(player, 'strength'), 'defense', stat_level(player, 'defense'),
            'agility', floor((stat_level(player, 'speed') + stat_level(player, 'dexterity')) / 2.0 + 0.5)::int,
            'endurance', stat_level(player, 'endurance'), 'stamina', stat_level(player, 'stamina')),
        'equipped', (SELECT coalesce(jsonb_agg(kind ORDER BY slot), '[]'::jsonb) FROM inv_items WHERE inventory_id = inv AND slot < 0),
        'condition', (SELECT coalesce(jsonb_object_agg(kind, item_cond(meta)), '{}'::jsonb) FROM inv_items WHERE inventory_id = inv AND slot < 0),
        'carried', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', kind, 'qty', q) ORDER BY s), '[]'::jsonb)
                    FROM (SELECT kind, sum(qty)::int AS q, min(slot) AS s FROM inv_items WHERE inventory_id = inv AND slot >= 0 GROUP BY kind) x),
        'effects', e,
        'healthShare', greatest(0.05, round(coalesce(v.health, 100))::double precision / 100.0));
END $$;

ALTER FUNCTION fight_request(bigint, jsonb) RENAME TO fight_request_085;
CREATE FUNCTION fight_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r jsonb; f fights; seed_ bigint; setup_ jsonb; mode_ text; acts jsonb;
        lay integer;
BEGIN
    IF act LIKE 'gs\_%' THEN
        IF NOT coalesce(gameserver_ok(body->>'gs'), false) THEN
            PERFORM api_fail(403, 'only the game server can do that');
        END IF;
        BEGIN
            SELECT * INTO f FROM fights WHERE id = (body->>'fight')::bigint AND player_id = player;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'which fight?');
        END;
        IF f.id IS NULL THEN PERFORM api_fail(404, 'no such fight'); END IF;
        IF act = 'gs_setup' THEN
            RETURN jsonb_build_object('fight', f.id, 'status', f.status, 'stake', f.stake, 'setup', f.setup,
                                      'startedAt', f.started_at);
        ELSIF act = 'gs_end' THEN
            IF f.setup IS NULL THEN PERFORM api_fail(409, 'that fight has no setup to replay'); END IF;
            r := fight_request_085(player, (body - 'gs') || jsonb_build_object('action', 'end'));
            UPDATE fights SET settled_by = 'server', blows = (body->>'blows')::int, hits = (body->>'hits')::int,
                              actions = CASE WHEN jsonb_typeof(body->'actions') = 'array' THEN body->'actions' ELSE actions END
            WHERE id = f.id;
            RETURN r || jsonb_build_object('settledBy', 'server');
        END IF;
        PERFORM api_fail(400, 'which game server action?');
    END IF;
    IF act = 'start' THEN
        r := fight_request_085(player, body);
        -- the fight's facts, the server's: a seed it picks, and the player as the database knows them
        mode_ := CASE WHEN body->>'mode' IN ('duel', 'tag', 'outnumbered', 'laststand') THEN body->>'mode' ELSE 'duel' END;
        lay := CASE WHEN coalesce(body->>'layout', '') ~ '^[0-9]{1,2}$' THEN least((body->>'layout')::int, 5) ELSE 1 END;
        seed_ := floor(random() * 2147483647)::bigint;
        setup_ := jsonb_build_object('v', 1, 'seed', seed_, 'mode', mode_, 'layout', lay,
            'opponent', CASE WHEN coalesce(body->>'key', '') ~ '^[a-z]{1,20}$' THEN body->>'key' ELSE 'thug' END,
            'style', CASE WHEN coalesce(body->>'style', '') ~ '^[a-z]{1,20}$' THEN body->>'style' END,
            'near', coalesce((body->>'near')::boolean, false) AND mode_ = 'duel',
            'match', coalesce((body->>'match')::boolean, true),
            'me', fight_facts(player));
        UPDATE fights SET seed = seed_, setup = setup_ WHERE id = (r->>'fight')::bigint;
        RETURN r || jsonb_build_object('setup', setup_, 'authoritative', setting_num('fight.server_authoritative', 0) >= 1);
    END IF;
    IF act = 'end' THEN
        BEGIN
            SELECT * INTO f FROM fights WHERE id = (body->>'fight')::bigint AND player_id = player;
        EXCEPTION WHEN OTHERS THEN
            f := NULL;
        END;
        IF f.id IS NOT NULL AND body->>'result' = 'won' THEN
            IF setting_num('fight.server_authoritative', 0) >= 1 THEN
                PERFORM api_fail(403, 'the game server decides who won: play money fights through it');
            END IF;
            IF now() - f.started_at < make_interval(secs => setting_num('fight.min_won_s', 6)) THEN
                PERFORM api_fail(409, 'nobody wins a fight that fast');
            END IF;
        END IF;
        acts := CASE WHEN jsonb_typeof(body->'actions') = 'array' AND jsonb_array_length(body->'actions') <= setting_num('fight.actions_max', 2000)
                     THEN body->'actions' END;
        r := fight_request_085(player, body);
        IF f.id IS NOT NULL THEN
            UPDATE fights SET settled_by = 'player', actions = acts,
                              blows = CASE WHEN coalesce(body->>'blows', '') ~ '^[0-9]{1,4}$' THEN (body->>'blows')::int END,
                              hits = CASE WHEN coalesce(body->>'hits', '') ~ '^[0-9]{1,4}$' THEN (body->>'hits')::int END
            WHERE id = f.id;
        END IF;
        RETURN r;
    END IF;
    RETURN fight_request_085(player, body);
END $$;

-- ---- 6. who is who in a live room ---------------------------------------------------------------------------------

-- A token for the player's presence: "v1.<id>.<expiry>.<signature>", the signature an HMAC under ac_secret (071).
CREATE OR REPLACE FUNCTION ac_presence_sig(id bigint, exp bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT encode(hmac(convert_to('presence|' || id || '|' || exp, 'UTF8'), (SELECT key FROM ac_secret WHERE id = 1), 'sha256'), 'hex')
$$;

CREATE OR REPLACE FUNCTION ac_presence_token(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE exp bigint;
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    exp := floor(extract(epoch FROM now()) + 60 * setting_num('presence.token_minutes', 30))::bigint;
    RETURN jsonb_build_object('token', 'v1.' || player || '.' || exp || '.' || ac_presence_sig(player, exp),
                              'id', 'p' || player, 'name', (SELECT username FROM players WHERE id = player), 'exp', exp);
END $$;

-- Which tokens are good: for each, {ok, id, name} (the account's name now, to compare with the name shown).
CREATE OR REPLACE FUNCTION ac_presence_check(body jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE t text; parts text[]; out jsonb := '[]'::jsonb; id_ bigint; exp bigint; ok boolean;
BEGIN
    IF jsonb_typeof(body->'tokens') <> 'array' OR jsonb_array_length(body->'tokens') > 60 THEN
        PERFORM api_fail(400, 'tokens: a list of at most 60');
    END IF;
    FOR t IN SELECT jsonb_array_elements_text(body->'tokens') LOOP
        ok := false; id_ := NULL;
        parts := string_to_array(left(coalesce(t, ''), 200), '.');
        IF cardinality(parts) = 4 AND parts[1] = 'v1' AND parts[2] ~ '^[0-9]{1,18}$' AND parts[3] ~ '^[0-9]{1,12}$' AND parts[4] ~ '^[0-9a-f]{64}$' THEN
            id_ := parts[2]::bigint;
            exp := parts[3]::bigint;
            ok := exp > extract(epoch FROM now()) AND parts[4] = ac_presence_sig(id_, exp)
                  AND EXISTS (SELECT 1 FROM players WHERE id = id_ AND coalesce(banned_until <= now(), true));
        END IF;
        out := out || jsonb_build_object('token', left(coalesce(t, ''), 200), 'ok', ok,
            'id', CASE WHEN ok THEN 'p' || id_ END, 'name', CASE WHEN ok THEN (SELECT username FROM players WHERE id = id_) END);
    END LOOP;
    RETURN jsonb_build_object('checked', out);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'ow\_%' OR p.proname LIKE 'street\_%' OR p.proname LIKE 'walk\_%' OR p.proname LIKE 'fight\_%'
                    OR p.proname LIKE 'go\_%' OR p.proname LIKE 'ac\_presence%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
