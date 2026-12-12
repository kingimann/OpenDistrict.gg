-- Street life, phase 2 (docs/STREET_LIFE.md; owner, 2026-12-12: "i want the player to be able to interact the peds";
-- "for pickpocket or rob they would have to do a mini game or solve a puzzle to be successful").
--
-- People on the street are made in the browser (client/src/street.ts): an id, a name and a mood from the map tile and
-- the time. The server cannot see them, so it checks what it can: the id is well formed and current, the claimed place
-- is a street within reach of where the server knows the player is (the movement rules), and rates and cooldowns.
-- Everything that matters is decided here: lines, hints, money, reputation, tasks, and the crimes, which are played as
-- a short challenge the server issues (seed, difficulty, expiry) and checks (the answer, human timing, not late, once).
-- Two "locals" per map tile keep the same id all day (tx/ty/L0, tx/ty/L1), so meeting them again is consistent; other
-- passers-by have ids for one 30-second window (tx/ty/window/i). Every rate, chance and reward is a setting.

INSERT INTO settings (key, value) VALUES
    ('street.reach_m', '30'),               -- talk, give, rob: within this of the person
    ('street.road_m', '25'),                -- a person is on or by a street
    ('street.ped_cooldown_s', '4'),         -- between two actions with the same person
    ('street.gift_min', '5'),
    ('street.gift_max', '500'),
    ('street.gift_rep_min', '20'),          -- a gift this big raises reputation by 1 ...
    ('street.gift_rep_daily', '10'),        -- ... at most this many times a day
    ('street.hire_share', '0.2'),           -- share of people who have a small job to offer
    ('street.task_pay_min', '40'),
    ('street.task_pay_max', '160'),
    ('street.task_minutes', '15'),
    ('street.task_reach_m', '40'),
    ('street.task_min_m', '150'),           -- an errand's place is at least this far ...
    ('street.task_max_m', '600'),           -- ... and at most this far
    ('street.recruit_rel', '3'),            -- how well you must know someone to recruit them
    ('street.police_call', '0.3'),          -- an insulted angry person calls the police
    ('street.crime_cooldown_s', '120'),     -- between two pickpocket or mug attempts
    ('street.challenge_grace_ms', '2500'),  -- network slack on a challenge's time limit
    ('street.human_ms', '130'),             -- faster than this after a cue is not a person
    ('street.pickpocket.time_ms', '9000'),
    ('street.pickpocket.taps', '3'),
    ('street.pickpocket.window_ms_easy', '950'),
    ('street.pickpocket.window_ms_hard', '380'),
    ('street.pickpocket.loot_min', '10'),
    ('street.pickpocket.loot_max', '120'),
    ('street.mug.time_ms', '9000'),
    ('street.mug.moves_min', '4'),
    ('street.mug.moves_max', '7'),
    ('street.mug.show_ms_easy', '2600'),
    ('street.mug.show_ms_hard', '1500'),
    ('street.mug.gap_ms', '90'),
    ('street.mug.loot_min', '40'),
    ('street.mug.loot_max', '400'),
    ('street.police_base', '0.18'),         -- chance the police get you after a failed attempt ...
    ('street.police_per_wanted', '0.08'),   -- ... plus this per wanted star ...
    ('street.police_success', '0.25'),      -- ... and this share of it after a clean one (a witness)
    ('street.fine_pct', '10'),
    ('street.fine_min', '50'),
    ('street.jail_from_wanted', '3'),       -- caught with this many stars or more: jail instead of a fine
    ('street.jail_minutes_per_star', '4'),
    ('street.wanted_decay_minutes', '10'),  -- one star fades after this long without trouble
    ('street.skill_step', '0.012'),         -- practice: each success makes the next a little easier ...
    ('street.skill_cap', '0.25')            -- ... up to this much
ON CONFLICT (key) DO NOTHING;
INSERT INTO guest_rules (action, allowed, message) VALUES
    ('street_crime', false, 'Create an account to pickpocket or mug')
ON CONFLICT (action) DO NOTHING;
INSERT INTO settings (key, value) VALUES ('detect.weight.BotTiming', '2') ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN wanted smallint NOT NULL DEFAULT 0 CHECK (wanted BETWEEN 0 AND 5);
ALTER TABLE players ADD COLUMN wanted_at timestamptz;
ALTER TABLE players ADD COLUMN jailed_until timestamptz;
ALTER TABLE players ADD COLUMN street_skill integer NOT NULL DEFAULT 0;

-- What a player knows of the people they met (kept 7 days after the last meeting).
CREATE TABLE street_contacts (
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped         text NOT NULL,
    name        text NOT NULL,
    mood        text NOT NULL,
    rel         integer NOT NULL DEFAULT 0,      -- how they feel about the player: -10 .. 10
    recruited   boolean NOT NULL DEFAULT false,
    gift_at     timestamptz,
    last_at     timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, ped)
);
ALTER TABLE street_contacts ENABLE ROW LEVEL SECURITY;

-- What happened to a person, for everyone: a mood that lasts a while, and being on guard after a robbery.
CREATE TABLE street_peds (
    ped         text PRIMARY KEY,
    mood        text,
    mood_until  timestamptz,
    guarded_until timestamptz,
    last_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE street_peds ENABLE ROW LEVEL SECURITY;

-- A small job a person asked for: take something to a place, timed.
CREATE TABLE street_tasks (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped         text NOT NULL,
    kind        text NOT NULL,
    label       text NOT NULL,
    dest        geometry(Point, 4326) NOT NULL,
    pay         bigint NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    done_at     timestamptz
);
CREATE UNIQUE INDEX street_tasks_open ON street_tasks (player_id) WHERE done_at IS NULL;
ALTER TABLE street_tasks ENABLE ROW LEVEL SECURITY;

-- A pickpocket or mugging, as a challenge: the server's seed, difficulty and the game it makes; answered once.
CREATE TABLE street_challenges (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped         text NOT NULL,
    kind        text NOT NULL CHECK (kind IN ('pickpocket', 'mug')),
    difficulty  double precision NOT NULL,
    params      jsonb NOT NULL,
    issued_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    outcome     text
);
CREATE INDEX street_challenges_player ON street_challenges (player_id, issued_at DESC);
ALTER TABLE street_challenges ENABLE ROW LEVEL SECURITY;

-- What people say: our own lines, by mood, and some only at night.
CREATE TABLE street_lines (
    mood  text NOT NULL,
    night boolean NOT NULL DEFAULT false,
    line  text NOT NULL,
    PRIMARY KEY (mood, line)
);
ALTER TABLE street_lines ENABLE ROW LEVEL SECURITY;
INSERT INTO street_lines (mood, night, line) VALUES
    ('happy', false, 'Lovely day for a walk, isn''t it?'),
    ('happy', false, 'Just got good news. Nothing''s going to spoil it.'),
    ('happy', false, 'This neighbourhood''s on the up, you know.'),
    ('happy', true, 'What a night. The city looks great with the lights on.'),
    ('busy', false, 'Sorry, can''t stop, I''m late.'),
    ('busy', false, 'Got a meeting across town in ten minutes.'),
    ('busy', false, 'Walk and talk if you must.'),
    ('busy', true, 'Night shift. Don''t ask.'),
    ('tired', false, 'Long shift. Going home to sleep.'),
    ('tired', false, 'Three jobs and still short on rent.'),
    ('tired', true, 'Is it morning yet? Feels like it should be.'),
    ('angry', false, 'What are you looking at?'),
    ('angry', false, 'Rent went up again. Unbelievable.'),
    ('angry', false, 'Mind your own business.'),
    ('scared', false, 'Did you see that guy back there?'),
    ('scared', false, 'Keep your wallet in your front pocket round here.'),
    ('scared', true, 'I don''t like this street after dark.'),
    ('drunk', true, 'Best night ever! Where''s the party?'),
    ('drunk', true, 'I love this city. I love you. Who are you?'),
    ('drunk', true, 'Which way''s home? Any way''s fine.');

CREATE FUNCTION street_moods() RETURNS text[] LANGUAGE sql IMMUTABLE AS
$$ SELECT ARRAY['happy', 'busy', 'tired', 'angry', 'scared', 'drunk'] $$;

-- A number in [0, 1) from text, the same every time.
CREATE FUNCTION street_hash01(t text) RETURNS double precision LANGUAGE sql IMMUTABLE AS
$$ SELECT (abs(hashtextextended(t, 11)) % 1000000) / 1000000.0 $$;

-- The person and their place, checked: a well-formed id that is current (a local, or a passer-by of this or the last
-- 30-second window), in the map tile of the claimed place or next to it, by a street, within reach of the player.
CREATE FUNCTION street_check(player bigint, body jsonb) RETURNS geometry
LANGUAGE plpgsql AS $$
DECLARE ped text := coalesce(body->>'ped', ''); pt geometry; here geometry; parts text[]; w bigint; tx bigint; ty bigint;
        n double precision := 2 ^ 17; px double precision; py double precision;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
        PERFORM api_fail(423, 'you are in jail until ' || to_char((SELECT jailed_until FROM players WHERE id = player) AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC');
    END IF;
    IF ped !~ '^[0-9]{1,7}/[0-9]{1,7}/(L[01]|[0-9]{1,12}/[0-9]{1,3})$' THEN
        PERFORM api_fail(400, 'who is that?');
    END IF;
    parts := string_to_array(ped, '/');
    IF parts[3] NOT LIKE 'L%' THEN
        w := parts[3]::bigint;
        IF w < floor(extract(epoch FROM now()) / 30) - 2 OR w > floor(extract(epoch FROM now()) / 30) + 1 THEN
            PERFORM api_fail(410, 'they have gone on their way');
        END IF;
    END IF;
    BEGIN
        pt := ST_SetSRID(ST_MakePoint((body->'at'->>0)::double precision, (body->'at'->>1)::double precision), 4326);
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'where?');
    END;
    IF pt IS NULL OR ST_X(pt) NOT BETWEEN -180 AND 180 OR ST_Y(pt) NOT BETWEEN -85 AND 85 THEN
        PERFORM api_fail(400, 'where?');
    END IF;
    tx := parts[1]::bigint;
    ty := parts[2]::bigint;
    px := (ST_X(pt) + 180) / 360 * n;
    py := (1 - ln(tan(radians(ST_Y(pt))) + 1 / cos(radians(ST_Y(pt)))) / pi()) / 2 * n;
    IF abs(floor(px) - tx) > 1 OR abs(floor(py) - ty) > 1 THEN
        PERFORM api_fail(400, 'they are not there');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM roads r WHERE r.geom && ST_Expand(pt, 0.0005)
                   AND ST_DWithin(r.geom::geography, pt::geography, setting_num('street.road_m', 25))) THEN
        PERFORM api_fail(400, 'nobody walks there');
    END IF;
    here := travel_position(player);
    IF here IS NULL THEN
        PERFORM api_fail(409, 'choose where you start first');
    END IF;
    IF NOT ST_DWithin(here::geography, pt::geography, setting_num('street.reach_m', 30)) THEN
        PERFORM api_fail(403, format('walk closer: you have to be within %s m', setting_num('street.reach_m', 30)));
    END IF;
    RETURN pt;
END $$;

-- The player's wanted stars now (they fade one at a time), stored back.
CREATE FUNCTION street_wanted(player bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE w integer; since timestamptz; fade integer;
BEGIN
    SELECT wanted, wanted_at INTO w, since FROM players WHERE id = player FOR UPDATE;
    IF w > 0 AND since IS NOT NULL THEN
        fade := floor(extract(epoch FROM now() - since) / 60 / greatest(setting_num('street.wanted_decay_minutes', 10), 1));
        IF fade > 0 THEN
            w := greatest(0, w - fade);
            UPDATE players SET wanted = w, wanted_at = CASE WHEN w > 0 THEN since + make_interval(mins => fade * setting_num('street.wanted_decay_minutes', 10)::int) END
            WHERE id = player;
        END IF;
    END IF;
    RETURN coalesce(w, 0);
END $$;

CREATE FUNCTION street_add_wanted(player bigint, stars integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE w integer := street_wanted(player);
BEGIN
    w := least(5, w + stars);
    UPDATE players SET wanted = w, wanted_at = now() WHERE id = player;
    RETURN w;
END $$;

-- The person as this player knows them (made on first meeting with the name and mood the page shows; a mood set by
-- something that happened to them wins for a while).
CREATE FUNCTION street_contact(player bigint, body jsonb) RETURNS street_contacts
LANGUAGE plpgsql AS $$
DECLARE c street_contacts; who text := body->>'ped'; nm text := left(regexp_replace(coalesce(body->>'name', ''), '[^[:alpha:] .''-]', '', 'g'), 40);
        md text := coalesce(body->>'mood', 'busy'); shared street_peds;
BEGIN
    IF md <> ALL (street_moods()) THEN
        md := 'busy';
    END IF;
    IF nm = '' THEN
        nm := 'Someone';
    END IF;
    SELECT * INTO shared FROM street_peds WHERE street_peds.ped = who;
    IF shared.mood IS NOT NULL AND shared.mood_until > now() THEN
        md := shared.mood;
    END IF;
    INSERT INTO street_contacts (player_id, ped, name, mood) VALUES (player, who, nm, md)
    ON CONFLICT (player_id, ped) DO UPDATE SET mood = CASE WHEN shared.mood_until > now() THEN shared.mood ELSE street_contacts.mood END,
        last_at = now()
    RETURNING * INTO c;
    RETURN c;
END $$;

-- How a person feels for everyone, for a while.
CREATE FUNCTION street_set_mood(ped text, mood text, minutes integer, guard_minutes integer DEFAULT 0) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO street_peds (ped, mood, mood_until, guarded_until, last_at)
    VALUES (ped, mood, now() + make_interval(mins => minutes), CASE WHEN guard_minutes > 0 THEN now() + make_interval(mins => guard_minutes) END, now())
    ON CONFLICT (ped) DO UPDATE SET mood = EXCLUDED.mood, mood_until = EXCLUDED.mood_until,
        guarded_until = greatest(street_peds.guarded_until, EXCLUDED.guarded_until), last_at = now()
$$;

CREATE FUNCTION street_contact_json(c street_contacts) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('ped', c.ped, 'name', c.name, 'mood', c.mood, 'rel', c.rel, 'recruited', c.recruited)
$$;

-- A place near pt: a property of one of `cats` within `max_m`, by distance (optionally at least min_m away).
CREATE FUNCTION street_place_near(pt geometry, cats text[], max_m double precision, min_m double precision DEFAULT 0,
                                  for_sale boolean DEFAULT false, pick double precision DEFAULT 0) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('kind', p.category, 'label', coalesce(p.name, nullif(concat_ws(' ', p.housenumber, p.street), ''), c.label),
        'lon', round(ST_X(p.centroid)::numeric, 7), 'lat', round(ST_Y(p.centroid)::numeric, 7), 'property', p.id)
    FROM properties p JOIN categories c ON c.code = p.category
    WHERE p.centroid && ST_Expand(pt, max_m / 80000.0) AND p.category = ANY (cats)
      AND ST_DWithin(p.centroid::geography, pt::geography, max_m)
      AND (min_m = 0 OR NOT ST_DWithin(p.centroid::geography, pt::geography, min_m))
      AND (NOT for_sale OR p.owner_player_id IS NULL)
    ORDER BY CASE WHEN pick > 0 THEN street_hash01(p.id::text || pick::text) ELSE 0 END, p.centroid <-> pt
    LIMIT 1
$$;

CREATE FUNCTION street_hour(pt geometry) RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT mod((extract(epoch FROM now()) / 3600 + ST_X(pt) / 15)::numeric + 48, 24)::double precision
$$;

-- What they say: a line by mood and time of day, and sometimes a tip (a property for sale nearby, work, a rumour).
CREATE FUNCTION street_talk(c street_contacts, pt geometry) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE h double precision := street_hour(pt); is_night boolean; line text; roll double precision := random(); hint jsonb;
        road text;
BEGIN
    is_night := h >= 21 OR h < 5;
    SELECT l.line INTO line FROM street_lines l
    WHERE l.mood = c.mood AND (l.night = is_night OR NOT l.night) ORDER BY random() LIMIT 1;
    line := coalesce(line, 'Hm?');
    IF c.mood IN ('angry') AND c.rel < 1 THEN
        RETURN jsonb_build_object('line', line, 'hint', NULL);
    END IF;
    IF roll < 0.25 THEN
        hint := street_place_near(pt, ARRAY['house', 'apartment', 'retail', 'restaurant', 'office', 'warehouse'], 500, 0, true, random());
        IF hint IS NOT NULL THEN
            line := line || ' ' || format('By the way, I heard %s is for sale.', hint->>'label');
        END IF;
    ELSIF roll < 0.45 THEN
        hint := street_place_near(pt, ARRAY['restaurant', 'retail'], 600, 0, false, random());
        IF hint IS NOT NULL THEN
            line := line || ' ' || format('%s is always looking for help, if you need work.', hint->>'label');
        END IF;
    ELSIF roll < 0.55 THEN
        SELECT r.name INTO road FROM roads r WHERE r.name IS NOT NULL AND r.geom && ST_Expand(pt, 0.004)
        ORDER BY random() LIMIT 1;
        IF road IS NOT NULL THEN
            line := line || ' ' || format('Watch your pockets on %s, people say.', road);
        END IF;
    END IF;
    RETURN jsonb_build_object('line', line, 'hint', hint);
END $$;

-- The challenge's game, from its seed and difficulty d (0 easy .. 1 hard). Pickpocket: the target's attention drops in
-- a few windows; reach in during `taps` of them (a tap outside a window is noticed). Mug: a sequence of moves shown
-- for show_ms, then repeated in order before the time is up.
CREATE FUNCTION street_game(kind text, seed bigint, d double precision) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE out jsonb; t double precision; wid double precision; k integer; wins jsonb := '[]'; moves jsonb := '[]';
        len integer; dirs text[] := ARRAY['up', 'right', 'down', 'left']; total double precision;
BEGIN
    IF kind = 'pickpocket' THEN
        total := setting_num('street.pickpocket.time_ms', 9000);
        wid := setting_num('street.pickpocket.window_ms_easy', 950)
             + (setting_num('street.pickpocket.window_ms_hard', 380) - setting_num('street.pickpocket.window_ms_easy', 950)) * d;
        t := 700 + 500 * street_hash01(seed || ':s');
        k := 0;
        WHILE t + wid < total - 200 AND k < 8 LOOP
            wins := wins || jsonb_build_array(jsonb_build_array(round(t), round(t + wid)));
            t := t + wid + 600 + 1100 * street_hash01(seed || ':' || k);
            k := k + 1;
        END LOOP;
        RETURN jsonb_build_object('timeMs', total, 'taps', setting_num('street.pickpocket.taps', 3)::int, 'windows', wins,
            'moves', '[]'::jsonb, 'showMs', 0);
    END IF;
    total := setting_num('street.mug.time_ms', 9000);
    len := round(setting_num('street.mug.moves_min', 4) + (setting_num('street.mug.moves_max', 7) - setting_num('street.mug.moves_min', 4)) * d);
    FOR k IN 1 .. len LOOP
        moves := moves || to_jsonb(dirs[1 + floor(street_hash01(seed || ':m' || k) * 4)::int]);
    END LOOP;
    RETURN jsonb_build_object('timeMs', total, 'taps', 0, 'windows', '[]'::jsonb, 'moves', moves,
        'showMs', round(setting_num('street.mug.show_ms_easy', 2600)
                        + (setting_num('street.mug.show_ms_hard', 1500) - setting_num('street.mug.show_ms_easy', 2600)) * d));
END $$;

-- How hard a crime on this person is now: their mood, the time of day, and the player's practice.
CREATE FUNCTION street_difficulty(player bigint, c street_contacts, pt geometry, kind text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT greatest(0.05, least(0.95,
        0.45
        + CASE c.mood WHEN 'drunk' THEN -0.2 WHEN 'tired' THEN -0.1 WHEN 'busy' THEN -0.05 WHEN 'scared' THEN 0.15
                      WHEN 'angry' THEN 0.1 ELSE 0 END
        + CASE WHEN street_hour(pt) BETWEEN 9 AND 20 THEN 0.05 ELSE -0.05 END
        + CASE WHEN kind = 'mug' THEN 0.05 ELSE 0 END
        - least(setting_num('street.skill_cap', 0.25), setting_num('street.skill_step', 0.012) * (SELECT street_skill FROM players WHERE id = player))))
$$;

CREATE FUNCTION street_task_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', t.id, 'kind', t.kind, 'label', t.label, 'lon', round(ST_X(t.dest)::numeric, 7),
        'lat', round(ST_Y(t.dest)::numeric, 7), 'pay', t.pay, 'expiresAt', t.expires_at)
    FROM street_tasks t WHERE t.player_id = player AND t.done_at IS NULL AND t.expires_at > now()
$$;

CREATE FUNCTION street_reply(player bigint, action text, c street_contacts, line text, hint jsonb, place jsonb) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT jsonb_build_object('action', action, 'contact', street_contact_json(c), 'line', line, 'hint', hint,
        'place', place, 'task', street_task_json(player), 'cash', pl.cash, 'reputation', pl.reputation,
        'wanted', street_wanted(player))
    FROM players pl WHERE pl.id = player
$$;


-- POST /api/street/act {ped, at: [lon, lat], name, mood, action, to?, amount?}: talk, directions, give, compliment,
-- insult, hire, recruit.
CREATE FUNCTION street_act(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry := street_check(player, body); c street_contacts := street_contact(player, body);
        action text := coalesce(body->>'action', ''); said jsonb; place jsonb; amount bigint; bal bigint; line text;
        cats text[]; rep integer := 0; given integer; w integer;
BEGIN
    IF c.last_at > now() - make_interval(secs => setting_num('street.ped_cooldown_s', 4)) AND c.last_at < now() - interval '0.2 s' THEN
        PERFORM api_fail(429, 'give them a moment');
    END IF;
    UPDATE street_contacts SET last_at = now() WHERE player_id = player AND ped = c.ped;
    IF action = 'talk' THEN
        said := street_talk(c, pt);
        UPDATE street_contacts SET rel = least(10, rel + CASE WHEN rel < 2 THEN 1 ELSE 0 END) WHERE player_id = player AND ped = c.ped
        RETURNING * INTO c;
        RETURN street_reply(player, action, c, said->>'line', said->'hint', NULL);
    ELSIF action = 'directions' THEN
        cats := CASE body->>'to' WHEN 'food' THEN ARRAY['restaurant'] WHEN 'shop' THEN ARRAY['retail']
            WHEN 'hotel' THEN ARRAY['hotel'] WHEN 'office' THEN ARRAY['office'] WHEN 'nightlife' THEN ARRAY['nightclub', 'casino']
            WHEN 'work' THEN ARRAY['warehouse', 'factory'] ELSE NULL END;
        IF cats IS NULL THEN
            PERFORM api_fail(400, 'ask for food, shop, hotel, office, nightlife or work');
        END IF;
        place := street_place_near(pt, cats, 2500);
        IF place IS NULL THEN
            RETURN street_reply(player, action, c, 'No idea, sorry. Not round here.', NULL, NULL);
        END IF;
        line := CASE WHEN c.mood = 'angry' AND c.rel < 1 THEN 'Find it yourself.' ELSE format('Try %s, that way.', place->>'label') END;
        IF c.mood = 'angry' AND c.rel < 1 THEN
            place := NULL;
        END IF;
        RETURN street_reply(player, action, c, line, NULL, place);
    ELSIF action = 'give' THEN
        amount := coalesce((body->>'amount')::bigint, 0);
        IF amount < setting_num('street.gift_min', 5) OR amount > setting_num('street.gift_max', 500) THEN
            PERFORM api_fail(400, format('give between $%s and $%s', setting_num('street.gift_min', 5), setting_num('street.gift_max', 500)));
        END IF;
        UPDATE players SET cash = cash - amount WHERE id = player AND cash >= amount RETURNING cash INTO bal;
        IF bal IS NULL THEN
            PERFORM api_fail(402, 'not enough cash');
        END IF;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -amount, bal, 'gift');
        SELECT count(*) INTO given FROM ledger WHERE player_id = player AND kind = 'gift_rep' AND created_at > now() - interval '1 day';
        IF amount >= setting_num('street.gift_rep_min', 20) AND given < setting_num('street.gift_rep_daily', 10)
           AND (c.gift_at IS NULL OR c.gift_at < now() - interval '1 day') THEN
            UPDATE players SET reputation = reputation + 1 WHERE id = player;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, 0, bal, 'gift_rep');
            rep := 1;
        END IF;
        UPDATE street_contacts SET rel = least(10, rel + CASE WHEN amount >= 50 THEN 2 ELSE 1 END), mood = 'happy',
            gift_at = CASE WHEN rep = 1 THEN now() ELSE gift_at END
        WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, CASE WHEN amount >= 100 THEN 'Really? Thank you! I won''t forget this.'
            ELSE 'Oh! That''s kind of you, thanks.' END || CASE WHEN rep = 1 THEN ' (+1 reputation)' ELSE '' END, NULL, NULL);
    ELSIF action = 'compliment' THEN
        UPDATE street_contacts SET rel = least(10, rel + 1), mood = CASE WHEN mood IN ('angry', 'scared') THEN 'busy' ELSE 'happy' END
        WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, CASE c.mood WHEN 'happy' THEN 'Aw, thanks! You made my day.'
            ELSE 'Huh. Well... thanks, I suppose.' END, NULL, NULL);
    ELSIF action = 'insult' THEN
        line := CASE WHEN c.mood = 'angry' THEN 'That''s it, I''m calling the police!' ELSE 'Charming. Get lost.' END;
        IF c.mood = 'angry' AND random() < setting_num('street.police_call', 0.3) THEN
            w := street_add_wanted(player, 1);
            line := line || ' (wanted level ' || w || ')';
        ELSIF c.mood = 'angry' THEN
            line := 'Ugh, not worth my time.';
        END IF;
        UPDATE street_contacts SET rel = greatest(-10, rel - 2), mood = 'angry' WHERE player_id = player AND ped = c.ped
        RETURNING * INTO c;
        PERFORM street_set_mood(c.ped, 'angry', 10);
        RETURN street_reply(player, action, c, line, NULL, NULL);
    ELSIF action = 'hire' THEN
        RETURN street_hire(player, c, pt);
    ELSIF action = 'recruit' THEN
        IF c.recruited THEN
            RETURN street_reply(player, action, c, 'I''m already with you. Call me when you need me.', NULL, NULL);
        END IF;
        IF c.rel < setting_num('street.recruit_rel', 3) OR c.mood IN ('angry', 'scared') THEN
            RETURN street_reply(player, action, c, 'Work for you? I don''t even know you. Maybe some other time.', NULL, NULL);
        END IF;
        UPDATE street_contacts SET recruited = true WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, 'Alright, count me in. You know where to find me.', NULL, NULL);
    END IF;
    PERFORM api_fail(400, 'talk, directions, give, compliment, insult, hire or recruit');
END $$;

-- A small job from a person who has one (about street.hire_share of people, by who they are): take something to a
-- place a few hundred metres away before it expires (POST /api/street/deliver when there).
CREATE FUNCTION street_hire(player bigint, c street_contacts, pt geometry) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE dest jsonb; pay bigint; kind text; label text;
BEGIN
    IF street_task_json(player) IS NOT NULL THEN
        RETURN street_reply(player, 'hire', c, 'You''re already doing something for someone. Finish that first.', NULL, NULL);
    END IF;
    UPDATE street_tasks SET done_at = now() WHERE player_id = player AND done_at IS NULL;   -- expired ones
    IF street_hash01(c.ped || ':hire') >= setting_num('street.hire_share', 0.2) OR c.mood IN ('angry', 'drunk') THEN
        RETURN street_reply(player, 'hire', c, 'Work? No, sorry, I''ve got nothing for you.', NULL, NULL);
    END IF;
    dest := street_place_near(pt, ARRAY['house', 'apartment', 'retail', 'restaurant', 'office', 'hotel'],
        setting_num('street.task_max_m', 600), setting_num('street.task_min_m', 150), false, street_hash01(c.ped));
    IF dest IS NULL THEN
        RETURN street_reply(player, 'hire', c, 'I had something, but it''s too far. Never mind.', NULL, NULL);
    END IF;
    kind := CASE WHEN street_hash01(c.ped || ':kind') < 0.5 THEN 'delivery' ELSE 'moving' END;
    pay := round(setting_num('street.task_pay_min', 40) + (setting_num('street.task_pay_max', 160) - setting_num('street.task_pay_min', 40)) * street_hash01(c.ped || ':pay'));
    label := dest->>'label';
    INSERT INTO street_tasks (player_id, ped, kind, label, dest, pay, expires_at)
    VALUES (player, c.ped, kind, label, ST_SetSRID(ST_MakePoint((dest->>'lon')::double precision, (dest->>'lat')::double precision), 4326),
            pay, now() + make_interval(mins => setting_num('street.task_minutes', 15)::int));
    RETURN street_reply(player, 'hire', c, CASE kind WHEN 'delivery' THEN format('Could you drop this parcel at %s? I''ll pay $%s.', label, pay)
        ELSE format('Help me carry these boxes to %s? $%s in it for you.', label, pay) END, NULL, NULL);
END $$;

-- POST /api/street/deliver: the task is done when the player is at its place in time; paid then.
CREATE FUNCTION street_deliver(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t street_tasks; here geometry := travel_position(player); bal bigint;
BEGIN
    SELECT * INTO t FROM street_tasks WHERE player_id = player AND done_at IS NULL FOR UPDATE;
    IF t.id IS NULL THEN
        PERFORM api_fail(404, 'you have no errand to finish');
    END IF;
    IF t.expires_at < now() THEN
        UPDATE street_tasks SET done_at = now() WHERE id = t.id;
        PERFORM api_fail(410, 'too late: they found someone else');
    END IF;
    IF here IS NULL OR NOT ST_DWithin(here::geography, t.dest::geography, setting_num('street.task_reach_m', 40)) THEN
        PERFORM api_fail(403, 'you are not there yet');
    END IF;
    UPDATE street_tasks SET done_at = now() WHERE id = t.id;
    UPDATE players SET cash = cash + t.pay, xp = xp + 15 WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, t.pay, bal, 'errand');
    UPDATE street_contacts SET rel = least(10, rel + 2) WHERE player_id = player AND ped = t.ped;
    RETURN jsonb_build_object('ok', true);
END $$;

-- POST /api/street/challenge {ped, at, name, mood, kind}: a pickpocket or mugging begins. Not for guests, not on someone
-- already on guard, at most one per street.crime_cooldown_s. The game to play, which the server will check.
CREATE FUNCTION street_challenge(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry; c street_contacts; kind text := coalesce(body->>'kind', ''); d double precision; seed bigint;
        g jsonb; ch street_challenges;
BEGIN
    IF kind NOT IN ('pickpocket', 'mug') THEN
        PERFORM api_fail(400, 'pickpocket or mug');
    END IF;
    IF NOT guest_can(player, 'street_crime') THEN
        PERFORM api_fail(403, guest_message('street_crime'));
    END IF;
    pt := street_check(player, body);
    IF EXISTS (SELECT 1 FROM street_challenges s WHERE s.player_id = player
               AND s.issued_at > now() - make_interval(secs => setting_num('street.crime_cooldown_s', 120))) THEN
        PERFORM api_fail(429, 'lie low for a bit before trying again');
    END IF;
    c := street_contact(player, body);
    IF (SELECT guarded_until > now() FROM street_peds WHERE ped = c.ped) THEN
        PERFORM api_fail(409, 'they are keeping a close eye on their things now');
    END IF;
    d := street_difficulty(player, c, pt, kind);
    seed := floor(random() * 2147483647)::bigint;
    g := street_game(kind, seed, d);
    INSERT INTO street_challenges (player_id, ped, kind, difficulty, params, expires_at)
    VALUES (player, c.ped, kind, d, g, clock_timestamp() + make_interval(secs => ((g->>'timeMs')::double precision
            + setting_num('street.challenge_grace_ms', 2500)) / 1000.0))
    RETURNING * INTO ch;
    RETURN jsonb_build_object('id', ch.id, 'kind', kind, 'difficulty', round(d::numeric, 2), 'timeMs', g->'timeMs',
        'taps', g->'taps', 'windows', g->'windows', 'moves', g->'moves', 'showMs', g->'showMs',
        'expiresAt', ch.expires_at, 'contact', street_contact_json(c));
END $$;

-- POST /api/street/resolve {id, taps: [ms...]} or {id, moves: [{d, t}...]}: the answer, checked once. Times are
-- milliseconds from the start of the game as the page measured them; the server also knows how long it really took.
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch street_challenges; real_ms double precision; ok boolean := true; why text := ''; t double precision;
        prev double precision := -1; last_t double precision := 0; quick integer := 0; hits integer := 0; used jsonb := '[]';
        w jsonb; k integer; n integer; human double precision := setting_num('street.human_ms', 130); loot bigint := 0;
        bal bigint; wanted integer; caught boolean := false; fine bigint := 0; jail timestamptz; p double precision;
        line text; flagged boolean := false; lo double precision; hi double precision;
BEGIN
    BEGIN
        SELECT * INTO ch FROM street_challenges WHERE id = (body->>'id')::uuid AND player_id = player FOR UPDATE;
    EXCEPTION WHEN invalid_text_representation THEN
        PERFORM api_fail(404, 'no such attempt');
    END;
    IF ch.id IS NULL THEN
        PERFORM api_fail(404, 'no such attempt');
    END IF;
    IF ch.used_at IS NOT NULL THEN
        PERFORM api_fail(409, 'that attempt is over');
    END IF;
    real_ms := extract(epoch FROM clock_timestamp() - ch.issued_at) * 1000;
    UPDATE street_challenges SET used_at = clock_timestamp() WHERE id = ch.id;
    IF clock_timestamp() > ch.expires_at THEN
        ok := false;
        why := 'too slow: they noticed';
    ELSIF ch.kind = 'pickpocket' THEN
        n := jsonb_array_length(coalesce(body->'taps', '[]'));
        IF n = 0 OR n > 20 THEN
            ok := false;
            why := 'you never reached in';
        END IF;
        FOR k IN 0 .. n - 1 LOOP
            t := (body->'taps'->>k)::double precision;
            IF t IS NULL OR t < prev OR t > (ch.params->>'timeMs')::double precision THEN
                ok := false;
                why := 'that was not a real try';
                EXIT;
            END IF;
            prev := t;
            last_t := t;
            -- the window this tap fell in, if any, and how soon after it opened
            SELECT x INTO w FROM jsonb_array_elements(ch.params->'windows') x
            WHERE t BETWEEN (x->>0)::double precision AND (x->>1)::double precision LIMIT 1;
            IF w IS NULL THEN
                ok := false;
                why := 'they felt your hand';
                EXIT;
            END IF;
            IF used @> jsonb_build_array(w) THEN
                CONTINUE;   -- a second tap in the same window counts once
            END IF;
            used := used || jsonb_build_array(w);
            hits := hits + 1;
            IF t - (w->>0)::double precision < human THEN
                quick := quick + 1;
            END IF;
        END LOOP;
        IF ok AND hits < (ch.params->>'taps')::int THEN
            ok := false;
            why := 'not quick enough: they walked on';
        END IF;
        IF quick >= 2 THEN
            flagged := true;
        END IF;
    ELSE
        n := jsonb_array_length(coalesce(body->'moves', '[]'));
        IF n <> jsonb_array_length(ch.params->'moves') THEN
            ok := false;
            why := 'they saw through you';
        END IF;
        FOR k IN 0 .. least(n, jsonb_array_length(ch.params->'moves')) - 1 LOOP
            t := (body->'moves'->k->>'t')::double precision;
            IF t IS NULL OR t < prev OR t > (ch.params->>'timeMs')::double precision THEN
                ok := false;
                why := 'that was not a real try';
                EXIT;
            END IF;
            IF k = 0 AND t < (ch.params->>'showMs')::double precision THEN
                ok := false;
                why := 'too soon: they were still sizing you up';
                EXIT;
            END IF;
            IF k > 0 AND t - prev < setting_num('street.mug.gap_ms', 90) THEN
                quick := quick + 1;
            END IF;
            IF k = 0 AND t - (ch.params->>'showMs')::double precision < human THEN
                quick := quick + 1;
            END IF;
            IF body->'moves'->k->>'d' IS DISTINCT FROM ch.params->'moves'->>k THEN
                ok := false;
                why := 'you fumbled it and they ran';
                EXIT;
            END IF;
            prev := t;
            last_t := t;
        END LOOP;
        IF quick >= 2 THEN
            flagged := true;
        END IF;
    END IF;
    -- an answer that claims more time than really passed, or inhumanly quick reactions: not a person playing
    IF last_t > real_ms + 1500 THEN
        flagged := true;
    END IF;
    IF flagged THEN
        ok := false;
        why := 'that was not a real try';
        PERFORM ac_record(player, 'BotTiming', greatest(quick, 1), 1,
            format('street %s: %s quick reactions, claimed %s ms in %s ms', ch.kind, quick, round(last_t), round(real_ms)),
            coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), ''));
    END IF;
    wanted := street_wanted(player);
    IF ok THEN
        lo := setting_num('street.' || ch.kind || '.loot_min', 10);
        hi := setting_num('street.' || ch.kind || '.loot_max', 120);
        loot := round((lo + (hi - lo) * random()) * (1 + 0.5 * ch.difficulty));
        UPDATE players SET cash = cash + loot, street_skill = street_skill + 1, xp = xp + 10 WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, loot, bal, 'street_' || ch.kind);
        PERFORM street_set_mood(ch.ped, 'scared', 30, 60);
        p := (setting_num('street.police_base', 0.18) + setting_num('street.police_per_wanted', 0.08) * wanted) * setting_num('street.police_success', 0.25);
        line := CASE ch.kind WHEN 'pickpocket' THEN format('You lifted $%s without them noticing.', loot)
                ELSE format('They handed over $%s and ran.', loot) END;
        IF random() < p THEN
            wanted := street_add_wanted(player, 1);
            line := line || ' Someone saw you, though.';
        END IF;
    ELSE
        PERFORM street_set_mood(ch.ped, CASE WHEN ch.kind = 'mug' THEN 'scared' ELSE 'angry' END, 20, 60);
        p := setting_num('street.police_base', 0.18) + setting_num('street.police_per_wanted', 0.08) * wanted;
        line := why || '.';
        IF flagged THEN
            p := 0;   -- nothing happened in the street
        END IF;
        IF random() < p THEN
            caught := true;
            IF wanted + 1 >= setting_num('street.jail_from_wanted', 3) THEN
                jail := now() + make_interval(mins => (setting_num('street.jail_minutes_per_star', 4) * (wanted + 1))::int);
                UPDATE players SET jailed_until = jail, wanted = 0, wanted_at = NULL WHERE id = player;
                wanted := 0;
                line := line || ' The police were right there: you are in jail until ' || to_char(jail AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC.';
            ELSE
                SELECT least(cash, greatest(setting_num('street.fine_min', 50)::bigint, round(cash * setting_num('street.fine_pct', 10) / 100)))
                INTO fine FROM players WHERE id = player;
                UPDATE players SET cash = cash - fine, wanted = 0, wanted_at = NULL WHERE id = player RETURNING cash INTO bal;
                INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -fine, bal, 'fine');
                wanted := 0;
                line := line || format(' The police caught you: a $%s fine.', fine);
            END IF;
        ELSIF NOT flagged THEN
            wanted := street_add_wanted(player, CASE WHEN ch.kind = 'mug' THEN 2 ELSE 1 END);
            line := line || ' They are shouting for the police.';
        END IF;
    END IF;
    UPDATE street_challenges SET outcome = CASE WHEN ok THEN 'success' WHEN flagged THEN 'refused' ELSE 'failed' END WHERE id = ch.id;
    RETURN jsonb_build_object('success', ok, 'kind', ch.kind, 'loot', loot, 'line', line, 'wanted', wanted,
        'caught', caught, 'fine', fine, 'jailedUntil', (SELECT jailed_until FROM players WHERE id = player),
        'cash', (SELECT cash FROM players WHERE id = player), 'skill', (SELECT street_skill FROM players WHERE id = player));
END $$;

-- GET /api/street/status: wanted stars, jail, practice, the errand under way and the people the player knows.
CREATE FUNCTION street_status(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT jsonb_build_object('wanted', street_wanted(player),
        'jailedUntil', (SELECT CASE WHEN jailed_until > now() THEN jailed_until END FROM players WHERE id = player),
        'skill', (SELECT street_skill FROM players WHERE id = player), 'task', street_task_json(player),
        'contacts', coalesce((SELECT jsonb_agg(street_contact_json(c) ORDER BY c.recruited DESC, c.rel DESC, c.last_at DESC)
                              FROM (SELECT * FROM street_contacts WHERE player_id = player AND last_at > now() - interval '7 days'
                                    ORDER BY recruited DESC, rel DESC, last_at DESC LIMIT 30) c), '[]'))
$$;

-- /api/street/*: the router both servers use.
CREATE FUNCTION street_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/street/status' AND method = 'GET' THEN
        RETURN street_status(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/street/act' THEN RETURN street_act(player, body);
        WHEN '/api/street/challenge' THEN RETURN street_challenge(player, body);
        WHEN '/api/street/resolve' THEN RETURN street_resolve(player, body);
        WHEN '/api/street/deliver' THEN RETURN street_deliver(player);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- Jail holds: no journeys and no jobs until released.
CREATE FUNCTION street_jail_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE until timestamptz;
BEGIN
    SELECT jailed_until INTO until FROM players WHERE id = NEW.player_id;
    IF until > now() THEN
        PERFORM api_fail(423, 'you are in jail until ' || to_char(until AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trips_jail BEFORE INSERT ON trips FOR EACH ROW EXECUTE FUNCTION street_jail_guard();
CREATE TRIGGER jobs_jail BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION street_jail_guard();

-- Old contacts, challenges and errands go after a week (run by the guest-expiry job's schedule, or any cron).
CREATE FUNCTION street_cleanup() RETURNS void
LANGUAGE sql AS $$
    DELETE FROM street_contacts WHERE last_at < now() - interval '7 days';
    DELETE FROM street_challenges WHERE issued_at < now() - interval '7 days';
    DELETE FROM street_tasks WHERE created_at < now() - interval '7 days';
    DELETE FROM street_peds WHERE last_at < now() - interval '1 day';
$$;

-- api_call as in 022_email_auth.sql, with /api/street/* before the other routes.
CREATE OR REPLACE FUNCTION api_call(method text, path text, query jsonb, body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, extensions, pg_temp AS $$
DECLARE result jsonb; msg text; detail text; state text; ip text; me bigint := 0; key text; kept jsonb;
BEGIN
    ip := coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), '?');
    method := upper(coalesce(method, 'GET'));
    body := coalesce(body, '{}');
    BEGIN
        IF method = 'POST' AND coalesce(token, '') <> '' THEN
            me := api_player_of(token);
            PERFORM ac_before(me);
            key := CASE WHEN jsonb_typeof(body) = 'object' THEN body->>'key' END;
            IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
                kept := idem_get(me, key);
                IF kept IS NOT NULL THEN
                    RETURN jsonb_build_object('status', 200, 'body', kept);
                END IF;
            END IF;
        END IF;
        IF method = 'POST' AND path = '/api/auth/link' THEN
            result := auth_link(body, coalesce(token, ''));
        ELSIF path LIKE '/api/street/%' THEN
            result := street_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSE
            result := api_route(method, coalesce(path, ''), coalesce(query, '{}'), body, coalesce(token, ''), btrim(ip));
        END IF;
        IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
            PERFORM idem_put(me, key, coalesce(path, ''), result);
        END IF;
        RETURN jsonb_build_object('status', 200, 'body', result);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL;
        BEGIN
            IF me = 0 AND coalesce(token, '') <> '' THEN
                me := api_player_of(token);
            END IF;
            PERFORM ac_observe(me, btrim(ip), method, coalesce(path, ''), detail::int, msg);
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- recording evidence never breaks the answer
        END;
        RETURN jsonb_build_object('status', detail::int, 'body', jsonb_build_object('error', msg));
    WHEN serialization_failure OR deadlock_detected THEN
        RETURN jsonb_build_object('status', 503, 'body', jsonb_build_object('error', 'busy, try again'));
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
        RAISE LOG 'openwar api % %: % %', method, path, state, msg;
        RETURN jsonb_build_object('status', 500, 'body', jsonb_build_object('error', 'server error'));
    END;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'street\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
