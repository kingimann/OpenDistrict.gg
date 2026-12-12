-- Errand mini-games (owner, 2026-12-12: "for run errands make the player do mini games"; docs/STREET_LIFE.md).
--
-- An errand from someone on the street (025's street_hire) is now one of six kinds, each finished with a short game
-- when the player is at the place: delivery (match the parcel to the right door), shopping (remember the list, then
-- pick the items off a shelf), fix-it (turn the pipe pieces until the water gets through), dog walk and carrying
-- (tap when the marker is in the zone), paperwork (sort each paper into its tray).
--
-- Like the pickpocket and mug games (025), the server issues the game (a seed, the difficulty stored on the errand,
-- an expiry), keeps it, and checks the answer once: not late, every time in order and within the game, no reaction
-- quicker than a person could make it after the cue (street.human_ms; reading games errand.read_ms), and no claim of
-- more time than really passed. An impossible answer is refused, pays nothing, and is recorded as OkayGuard
-- `BotTiming` evidence. Pay scales with the difficulty and the score; a fail pays a little or nothing and annoys the
-- person. Pay is earned money (ledger kind 'errand'), like a job's. Every number is a setting.

INSERT INTO settings (key, value) VALUES
    ('errand.read_ms', '250'),             -- reading a new label and tapping: faster than this is not a person
    ('errand.pass', '0.5'),                -- a score at least this passes
    ('errand.fail_pay', '0.1'),            -- a fail with a score of at least errand.fail_floor pays this share
    ('errand.fail_floor', '0.25'),
    ('errand.hard_bonus', '0.6'),          -- pay offered: base × (1 + hard_bonus × difficulty)
    ('errand.skill_step', '0.01'),         -- each errand done well makes the next a little easier ...
    ('errand.skill_cap', '0.2'),           -- ... up to this much
    ('errand.annoy_minutes', '15'),        -- a failed errand leaves the person angry this long
    ('errand.parcels.round_ms', '5000'),
    ('errand.shelf.pick_ms', '2600'),
    ('errand.pipes.time_ms', '40000'),
    ('errand.timing.round_ms', '3600'),
    ('errand.sort.paper_ms', '2800')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN errand_skill integer NOT NULL DEFAULT 0;
ALTER TABLE street_tasks ADD COLUMN difficulty double precision NOT NULL DEFAULT 0.4;
ALTER TABLE street_tasks ADD COLUMN outcome text;
ALTER TABLE street_tasks ADD COLUMN earned bigint;

-- The game played for an errand: one per errand, answered once.
CREATE TABLE errand_games (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    task_id     bigint NOT NULL UNIQUE REFERENCES street_tasks(id) ON DELETE CASCADE,
    game        text NOT NULL CHECK (game IN ('parcels', 'shelf', 'pipes', 'timing', 'sort')),
    difficulty  double precision NOT NULL,
    params      jsonb NOT NULL,
    issued_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    score       double precision,
    outcome     text
);
CREATE INDEX errand_games_player ON errand_games (player_id, issued_at DESC);
ALTER TABLE errand_games ENABLE ROW LEVEL SECURITY;

-- Our own words for the games: shop items, and papers by tray. No brands (tests/brand_check.py reads these).
CREATE TABLE errand_words (
    kind  text NOT NULL,           -- 'item' or a tray name
    word  text NOT NULL,
    PRIMARY KEY (kind, word)
);
ALTER TABLE errand_words ENABLE ROW LEVEL SECURITY;
INSERT INTO errand_words (kind, word) VALUES
    ('item', 'Bread'), ('item', 'Milk'), ('item', 'Eggs'), ('item', 'Apples'), ('item', 'Rice'), ('item', 'Soap'),
    ('item', 'Tea'), ('item', 'Coffee'), ('item', 'Butter'), ('item', 'Cheese'), ('item', 'Onions'), ('item', 'Pasta'),
    ('item', 'Tomatoes'), ('item', 'Bananas'), ('item', 'Flour'), ('item', 'Sugar'), ('item', 'Honey'), ('item', 'Salt'),
    ('item', 'Batteries'), ('item', 'Candles'), ('item', 'Matches'), ('item', 'Lemons'), ('item', 'Beans'), ('item', 'Oats'),
    ('item', 'Yogurt'), ('item', 'Carrots'), ('item', 'Potatoes'), ('item', 'Jam'), ('item', 'Light bulbs'), ('item', 'Sponges'),
    ('Bills', 'Electricity bill'), ('Bills', 'Water bill'), ('Bills', 'Gas bill'), ('Bills', 'Rent due'),
    ('Bills', 'Phone bill'), ('Bills', 'Final notice'),
    ('Letters', 'Dear neighbour'), ('Letters', 'Birthday card'), ('Letters', 'Postcard'), ('Letters', 'Letter from a friend'),
    ('Letters', 'Wedding invitation'), ('Letters', 'Thank-you note'),
    ('Forms', 'Tax form'), ('Forms', 'Change of address'), ('Forms', 'Parking permit form'), ('Forms', 'Library card form'),
    ('Forms', 'Voter registration'), ('Forms', 'Insurance claim'),
    ('Receipts', 'Till receipt'), ('Receipts', 'Taxi receipt'), ('Receipts', 'Hardware receipt'), ('Receipts', 'Pharmacy receipt'),
    ('Receipts', 'Bakery receipt'), ('Receipts', 'Repair receipt');

-- The game each errand kind plays.
CREATE FUNCTION errand_game_of(kind text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE kind WHEN 'delivery' THEN 'parcels' WHEN 'shopping' THEN 'shelf' WHEN 'fixit' THEN 'pipes'
                     WHEN 'paperwork' THEN 'sort' ELSE 'timing' END
$$;

-- Pipe pieces as open sides N=1, E=2, S=4, W=8; turning a piece clockwise moves each side one step on.
CREATE FUNCTION errand_rot(m integer, times integer) RETURNS integer LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k integer;
BEGIN
    FOR k IN 1 .. (times % 4 + 4) % 4 LOOP
        m := ((m << 1) | (m >> 3)) & 15;
    END LOOP;
    RETURN m;
END $$;

-- Where the water gets to: it enters the left column at row `inn` from the west and follows the open sides; true when
-- it leaves the right column at row `outr` to the east. masks: the open sides of every cell, row by row.
CREATE FUNCTION errand_flows(n integer, masks integer[], inn integer, outr integer) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE x integer := 0; y integer := inn; came integer := 8; m integer; go integer; steps integer := 0;
BEGIN
    LOOP
        IF x < 0 OR y < 0 OR x >= n OR y >= n THEN
            RETURN false;
        END IF;
        m := masks[y * n + x + 1];
        IF m & came = 0 THEN
            RETURN false;
        END IF;
        go := m & ~came & 15;
        IF go NOT IN (1, 2, 4, 8) THEN
            RETURN false;
        END IF;
        IF go = 2 AND x = n - 1 THEN
            RETURN y = outr;
        END IF;
        CASE go
            WHEN 1 THEN y := y - 1; came := 4;
            WHEN 2 THEN x := x + 1; came := 8;
            WHEN 4 THEN y := y + 1; came := 1;
            ELSE x := x - 1; came := 2;
        END CASE;
        steps := steps + 1;
        IF steps > n * n THEN
            RETURN false;
        END IF;
    END LOOP;
END $$;

-- The game from its seed and difficulty d (0 easy .. 1 hard). Times are milliseconds from the start of the game.
CREATE FUNCTION errand_make(game text, seed bigint, d double precision) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE h text := seed::text; k integer; j integer; rounds jsonb := '[]'; r integer; n integer; b integer; opts text[];
        pool text[]; pick text[]; shelf text[]; list text[]; pieces text := ''; turns jsonb := '[]'; rows integer[]; masks integer[];
        x integer; y integer; ya integer; yb integer; base integer; rot integer; total double precision; per double precision;
        trays text[]; papers jsonb := '[]'; sol jsonb := '[]'; t text; p double precision; w double precision; show double precision;
BEGIN
    IF game = 'parcels' THEN
        -- each round: a parcel's address and 4..8 doors, numbers that look alike when it is hard
        r := 3 + round(2 * d)::int;
        n := 4 + round(4 * d)::int;
        FOR k IN 0 .. r - 1 LOOP
            b := 2 + floor(street_hash01(h || ':b' || k) * 88)::int;
            opts := ARRAY[b::text, (b + 2)::text, (b + 1)::text, b || 'A', b || 'B', reverse(b::text), (b + 10)::text,
                          greatest(1, b - 2)::text, (b + 2) || 'A', (b * 10 % 97 + 3)::text];
            pick := ARRAY[]::text[];
            FOR j IN 1 .. array_length(opts, 1) LOOP
                IF NOT opts[j] = ANY (pick) AND opts[j] !~ '^0' THEN
                    pick := pick || opts[j];
                END IF;
            END LOOP;
            -- the answer is pick[1]; keep n of the look-alikes (the closest first when hard), then shuffle
            SELECT array_agg(o ORDER BY street_hash01(h || ':o' || k || o)) INTO opts
            FROM (SELECT o FROM unnest(pick) WITH ORDINALITY u(o, i)
                  ORDER BY i = 1 DESC, CASE WHEN d > 0.5 THEN i ELSE street_hash01(h || ':p' || k || o) * 10 END
                  LIMIT n) s;
            rounds := rounds || jsonb_build_object('parcel', 'No. ' || pick[1], 'doors', to_jsonb(opts));
        END LOOP;
        RETURN jsonb_build_object('rounds', rounds, 'timeMs', round(r * setting_num('errand.parcels.round_ms', 5000) * (1 - 0.3 * d)));
    ELSIF game = 'shelf' THEN
        -- remember 3..6 items, then pick them from a shelf of 9..16
        n := 3 + round(3 * d)::int;
        b := CASE WHEN d < 0.34 THEN 9 WHEN d < 0.67 THEN 12 ELSE 16 END;
        SELECT array_agg(word ORDER BY street_hash01(h || ':i' || word)) INTO pool FROM errand_words WHERE kind = 'item';
        list := pool[1:n];
        SELECT array_agg(o ORDER BY street_hash01(h || ':s' || o)) INTO shelf FROM unnest(pool[1:b]) o;
        show := round(n * 1100 * (1 - 0.35 * d) + 800);
        RETURN jsonb_build_object('list', to_jsonb(list), 'shelf', to_jsonb(shelf), 'showMs', show,
            'timeMs', round(show + n * setting_num('errand.shelf.pick_ms', 2600)));
    ELSIF game = 'pipes' THEN
        -- an n×n grid (4..6) with a pipe from the left edge to the right; every piece turned at random
        n := 4 + round(2 * d)::int;
        rows := ARRAY[]::integer[];
        FOR x IN 0 .. n - 1 LOOP
            rows := rows || floor(street_hash01(h || ':r' || x) * n)::int;
        END LOOP;
        masks := array_fill(0, ARRAY[n * n]);
        ya := rows[1];
        FOR x IN 0 .. n - 1 LOOP
            -- column x: the pipe enters from the west at row ya, runs up or down to yb and leaves east (the last
            -- column straight across)
            yb := CASE WHEN x < n - 1 THEN rows[x + 2] ELSE ya END;
            IF ya = yb THEN
                masks[ya * n + x + 1] := 2 | 8;
            ELSE
                masks[ya * n + x + 1] := 8 | CASE WHEN yb > ya THEN 4 ELSE 1 END;
                FOR y IN least(ya, yb) + 1 .. greatest(ya, yb) - 1 LOOP
                    masks[y * n + x + 1] := 1 | 4;
                END LOOP;
                masks[yb * n + x + 1] := 2 | CASE WHEN yb > ya THEN 1 ELSE 4 END;
            END IF;
            ya := yb;
        END LOOP;
        -- every cell: a piece ('s' straight: N|S, 'e' elbow: N|E) and how many quarter turns it is turned; the rest random
        FOR k IN 0 .. n * n - 1 LOOP
            base := masks[k + 1];
            IF base = 0 THEN
                t := CASE WHEN street_hash01(h || ':f' || k) < 0.5 THEN 's' ELSE 'e' END;
                rot := floor(street_hash01(h || ':g' || k) * 4)::int;
            ELSE
                t := CASE WHEN base IN (5, 10) THEN 's' ELSE 'e' END;
                -- the turns that make the piece, then scrambled by 1..3 more (always at least one off)
                FOR j IN 0 .. 3 LOOP
                    IF errand_rot(CASE t WHEN 's' THEN 5 ELSE 3 END, j) = base THEN
                        rot := j;
                        EXIT;
                    END IF;
                END LOOP;
                j := 1 + floor(street_hash01(h || ':t' || k) * 3)::int;
                rot := (rot + j) % 4;
                sol := sol || jsonb_build_array(jsonb_build_array(k, 4 - j));
            END IF;
            pieces := pieces || t;
            turns := turns || to_jsonb(rot);
        END LOOP;
        -- sol: the turns each piece of the intended pipe needs (kept on the server: errand_public drops it)
        RETURN jsonb_build_object('n', n, 'pieces', pieces, 'turns', turns, 'entry', rows[1], 'exit', ya, 'sol', sol,
            'timeMs', round(setting_num('errand.pipes.time_ms', 40000) * (1 + 0.25 * d)));
    ELSIF game = 'timing' THEN
        -- 4..6 rounds: a marker sweeps the bar and back every periodMs; tap while it is in [lo, hi]
        r := 4 + round(2 * d)::int;
        per := round(1700 - 700 * d);
        w := 0.30 - 0.14 * d;
        FOR k IN 0 .. r - 1 LOOP
            p := street_hash01(h || ':z' || k) * (1 - w);
            rounds := rounds || jsonb_build_object('phase', round(street_hash01(h || ':ph' || k)::numeric, 3),
                'lo', round(p::numeric, 3), 'hi', round((p + w)::numeric, 3));
        END LOOP;
        RETURN jsonb_build_object('rounds', rounds, 'periodMs', per, 'gapMs', 700, 'firstMs', 600,
            'timeMs', round(600 + r * setting_num('errand.timing.round_ms', 3600)));
    ELSIF game = 'sort' THEN
        -- 6..10 papers into 3 trays (4 when hard), one at a time
        n := 6 + round(4 * d)::int;
        trays := CASE WHEN d >= 0.5 THEN ARRAY['Bills', 'Letters', 'Forms', 'Receipts'] ELSE ARRAY['Bills', 'Letters', 'Forms'] END;
        FOR k IN 0 .. n - 1 LOOP
            j := 1 + floor(street_hash01(h || ':tray' || k) * array_length(trays, 1))::int;
            SELECT word INTO t FROM errand_words WHERE kind = trays[j] ORDER BY street_hash01(h || ':w' || k || word) LIMIT 1;
            papers := papers || jsonb_build_object('text', t, 'tray', trays[j]);
        END LOOP;
        -- the page is told the papers' text only; which tray each belongs to stays here
        RETURN jsonb_build_object('trays', to_jsonb(trays), 'papers', papers,
            'timeMs', round(n * setting_num('errand.sort.paper_ms', 2800) * (1 - 0.3 * d)));
    END IF;
    RAISE EXCEPTION 'unknown errand game %', game;
END $$;

-- What the page is shown of a game: under the game's own key (the others null), without what stays on the server
-- (which tray each paper belongs to, the pipe's solution).
CREATE FUNCTION errand_public(game text, params jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object(
        'parcels', CASE WHEN game = 'parcels' THEN params->'rounds' END,
        'shelf', CASE WHEN game = 'shelf' THEN params - 'timeMs' END,
        'pipes', CASE WHEN game = 'pipes' THEN params - 'sol' - 'timeMs' END,
        'timing', CASE WHEN game = 'timing' THEN params - 'timeMs' END,
        'sort', CASE WHEN game = 'sort' THEN jsonb_build_object('trays', params->'trays',
            'papers', (SELECT jsonb_agg(p->'text') FROM jsonb_array_elements(params->'papers') p)) END)
$$;

-- The marker's place on the bar (0..1) at time t in a timing round that began at s: there and back every per ms.
CREATE FUNCTION errand_marker(t double precision, s double precision, per double precision, phase double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$
    SELECT 1 - abs(2 * (((t - s) / per + phase) - floor((t - s) / per + phase)) - 1)
$$;

CREATE FUNCTION errand_level(d double precision) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN d < 0.34 THEN 'easy' WHEN d < 0.67 THEN 'medium' ELSE 'hard' END
$$;

-- The errand under way, for the page: 025's fields, and the game, its difficulty and the pay on offer.
CREATE OR REPLACE FUNCTION street_task_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', t.id, 'kind', t.kind, 'label', t.label, 'lon', round(ST_X(t.dest)::numeric, 7),
        'lat', round(ST_Y(t.dest)::numeric, 7), 'pay', t.pay, 'expiresAt', t.expires_at,
        'game', errand_game_of(t.kind), 'level', errand_level(t.difficulty))
    FROM street_tasks t WHERE t.player_id = player AND t.done_at IS NULL AND t.expires_at > now()
$$;

-- 025's street_hire with six kinds of errand, each with its game; the difficulty from the person and the player's
-- practice, and pay that rises with it.
CREATE OR REPLACE FUNCTION street_hire(player bigint, c street_contacts, pt geometry) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE dest jsonb; pay bigint; kind text; label text; roll double precision := street_hash01(c.ped || ':kind');
        kinds text[] := ARRAY['delivery', 'shopping', 'fixit', 'dogwalk', 'paperwork', 'moving']; d double precision; line text;
BEGIN
    IF street_task_json(player) IS NOT NULL THEN
        RETURN street_reply(player, 'hire', c, 'You''re already doing something for someone. Finish that first.', NULL, NULL);
    END IF;
    UPDATE street_tasks SET done_at = now(), outcome = coalesce(outcome, 'expired') WHERE player_id = player AND done_at IS NULL;
    IF street_hash01(c.ped || ':hire') >= setting_num('street.hire_share', 0.2) OR c.mood IN ('angry', 'drunk') THEN
        RETURN street_reply(player, 'hire', c, 'Work? No, sorry, I''ve got nothing for you.', NULL, NULL);
    END IF;
    kind := kinds[1 + floor(roll * array_length(kinds, 1))::int];
    dest := street_place_near(pt, CASE kind WHEN 'shopping' THEN ARRAY['retail'] WHEN 'paperwork' THEN ARRAY['office', 'retail']
            WHEN 'fixit' THEN ARRAY['house', 'apartment'] ELSE ARRAY['house', 'apartment', 'retail', 'restaurant', 'office', 'hotel'] END,
        setting_num('street.task_max_m', 600), setting_num('street.task_min_m', 150), false, street_hash01(c.ped));
    IF dest IS NULL THEN
        dest := street_place_near(pt, ARRAY['house', 'apartment', 'retail', 'restaurant', 'office', 'hotel'],
            setting_num('street.task_max_m', 600), setting_num('street.task_min_m', 150), false, street_hash01(c.ped));
    END IF;
    IF dest IS NULL THEN
        RETURN street_reply(player, 'hire', c, 'I had something, but it''s too far. Never mind.', NULL, NULL);
    END IF;
    d := greatest(0.05, least(0.95, 0.15 + 0.6 * street_hash01(c.ped || ':level')
        + CASE c.mood WHEN 'busy' THEN 0.1 WHEN 'scared' THEN 0.05 WHEN 'tired' THEN -0.05 ELSE 0 END
        - least(setting_num('errand.skill_cap', 0.2), setting_num('errand.skill_step', 0.01) * (SELECT errand_skill FROM players WHERE id = player))));
    pay := round((setting_num('street.task_pay_min', 40) + (setting_num('street.task_pay_max', 160) - setting_num('street.task_pay_min', 40))
                  * street_hash01(c.ped || ':pay')) * (1 + setting_num('errand.hard_bonus', 0.6) * d));
    label := dest->>'label';
    INSERT INTO street_tasks (player_id, ped, kind, label, dest, pay, expires_at, difficulty)
    VALUES (player, c.ped, kind, label, ST_SetSRID(ST_MakePoint((dest->>'lon')::double precision, (dest->>'lat')::double precision), 4326),
            pay, now() + make_interval(mins => setting_num('street.task_minutes', 15)::int), d);
    line := CASE kind
        WHEN 'delivery' THEN format('Could you drop this parcel at %s? Mind it goes to the right door. I''ll pay $%s.', label, pay)
        WHEN 'shopping' THEN format('Could you get a few things for me at %s? Remember the list! $%s.', label, pay)
        WHEN 'fixit' THEN format('My pipes at %s are leaking. Could you fix them? $%s if you do.', label, pay)
        WHEN 'dogwalk' THEN format('Could you walk my dog over to %s? He pulls a bit. $%s.', label, pay)
        WHEN 'paperwork' THEN format('Could you take my papers to %s and sort them out there? $%s.', label, pay)
        ELSE format('Help me carry these boxes to %s? Keep them steady. $%s in it for you.', label, pay) END;
    RETURN street_reply(player, 'hire', c, line || format(' (%s)', errand_level(d)), NULL, NULL);
END $$;

-- POST /api/street/errand/start (and /api/street/deliver): at the errand's place in time, the game begins. Asking
-- again while it runs gives the same game (its clock keeps running); a game that ran out unanswered is a fail, and
-- the answer then carries its result (no error: the fail must be kept, and an error would undo it).
CREATE FUNCTION errand_start(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t street_tasks; here geometry := travel_position(player); g errand_games; seed bigint; params jsonb;
BEGIN
    SELECT * INTO t FROM street_tasks WHERE player_id = player AND done_at IS NULL FOR UPDATE;
    IF t.id IS NULL THEN
        PERFORM api_fail(404, 'you have no errand to finish');
    END IF;
    SELECT * INTO g FROM errand_games WHERE task_id = t.id;
    IF g.id IS NOT NULL AND g.used_at IS NULL AND g.expires_at > clock_timestamp() THEN
        RETURN errand_game_json(g, t);
    END IF;
    IF g.id IS NOT NULL THEN
        -- answered already (the errand closes with it) or left to run out: the answer says it is over
        RETURN errand_game_json(g, t) || jsonb_build_object('result', errand_settle(player));
    END IF;
    IF t.expires_at < now() THEN
        UPDATE street_tasks SET done_at = now(), outcome = 'expired' WHERE id = t.id;
        PERFORM api_fail(410, 'too late: they found someone else');
    END IF;
    IF here IS NULL OR NOT ST_DWithin(here::geography, t.dest::geography, setting_num('street.task_reach_m', 40)) THEN
        PERFORM api_fail(403, 'you are not there yet');
    END IF;
    seed := floor(random() * 2147483647)::bigint;
    params := errand_make(errand_game_of(t.kind), seed, t.difficulty);
    INSERT INTO errand_games (player_id, task_id, game, difficulty, params, expires_at)
    VALUES (player, t.id, errand_game_of(t.kind), t.difficulty, params,
            clock_timestamp() + make_interval(secs => ((params->>'timeMs')::double precision + setting_num('street.challenge_grace_ms', 2500)) / 1000.0))
    RETURNING * INTO g;
    RETURN errand_game_json(g, t);
END $$;

-- A game left to run out unanswered (the player walked off, or closed the page): a fail, the person is annoyed.
-- Settled when the player next asks for the game or their street status. The result, or NULL if there was none.
CREATE FUNCTION errand_settle(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE g errand_games; t street_tasks;
BEGIN
    SELECT * INTO g FROM errand_games WHERE player_id = player AND used_at IS NULL AND expires_at < clock_timestamp()
    ORDER BY issued_at DESC LIMIT 1 FOR UPDATE;
    IF g.id IS NULL THEN
        RETURN NULL;
    END IF;
    UPDATE errand_games SET used_at = clock_timestamp(), outcome = 'timeout', score = 0 WHERE id = g.id;
    UPDATE street_tasks SET done_at = now(), outcome = 'failed', earned = 0 WHERE id = g.task_id RETURNING * INTO t;
    PERFORM street_set_mood(t.ped, 'angry', setting_num('errand.annoy_minutes', 15)::int);
    UPDATE street_contacts SET rel = greatest(-10, rel - 2) WHERE player_id = player AND ped = t.ped;
    RETURN errand_result(player, g, t, false, 0, 0, 'You walked off halfway. They found someone else, and they are not happy.');
END $$;

CREATE FUNCTION errand_game_json(g errand_games, t street_tasks) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', g.id, 'game', g.game, 'kind', t.kind, 'label', t.label, 'difficulty', round(g.difficulty::numeric, 2),
        'level', errand_level(g.difficulty), 'pay', t.pay, 'timeMs', (g.params->>'timeMs')::bigint,
        'elapsedMs', round(extract(epoch FROM clock_timestamp() - g.issued_at) * 1000)::bigint,
        'expiresAt', g.expires_at, 'result', NULL) || errand_public(g.game, g.params)
$$;

-- POST /api/street/errand/finish {id, picks|taps|turns|sorts}: the answer, checked once (see the top of this file).
--   parcels: picks [{door, t}] one per round, in order (a round begins when the last one was answered)
--   shelf:   picks [{item, t}] indexes into the shelf, after showMs, at most one per item on the list
--   pipes:   turns [{cell, t}] each turns that piece a quarter turn clockwise
--   timing:  taps [t] one per round (round k begins firstMs, or gapMs after the last tap)
--   sorts:   sorts [{tray, t}] one per paper, in order
CREATE FUNCTION errand_finish(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE g errand_games; t street_tasks; real_ms double precision; prm jsonb; n integer; k integer; tm double precision;
        prev double precision := 0; cue double precision; last_t double precision := 0; quick integer := 0; bad boolean := false;
        why text := ''; hits integer := 0; wrong integer := 0; sc double precision := 0; total integer; human double precision;
        readms double precision := setting_num('errand.read_ms', 250); seen integer[] := ARRAY[]::integer[]; i integer;
        masks integer[]; per double precision; pos double precision; late boolean := false; got bigint := 0; bal bigint;
        ok boolean; line text; drel integer;
BEGIN
    human := setting_num('street.human_ms', 130);
    BEGIN
        SELECT * INTO g FROM errand_games WHERE id = (body->>'id')::uuid AND player_id = player FOR UPDATE;
    EXCEPTION WHEN invalid_text_representation THEN
        PERFORM api_fail(404, 'no such errand game');
    END;
    IF g.id IS NULL THEN
        PERFORM api_fail(404, 'no such errand game');
    END IF;
    IF g.used_at IS NOT NULL THEN
        PERFORM api_fail(409, 'that errand is over');
    END IF;
    SELECT * INTO t FROM street_tasks WHERE id = g.task_id FOR UPDATE;
    real_ms := extract(epoch FROM clock_timestamp() - g.issued_at) * 1000;
    UPDATE errand_games SET used_at = clock_timestamp() WHERE id = g.id;
    prm := g.params;
    IF clock_timestamp() > g.expires_at THEN
        late := true;
        why := 'too slow';
    ELSIF g.game = 'parcels' THEN
        total := jsonb_array_length(prm->'rounds');
        n := jsonb_array_length(coalesce(body->'picks', '[]'));
        IF n > total THEN
            bad := true;
        END IF;
        FOR k IN 0 .. least(n, total) - 1 LOOP
            tm := (body->'picks'->k->>'t')::double precision;
            i := (body->'picks'->k->>'door')::int;
            cue := prev;
            IF tm IS NULL OR i IS NULL OR tm < prev OR tm > (prm->>'timeMs')::double precision
               OR i < 0 OR i >= jsonb_array_length(prm->'rounds'->k->'doors') THEN
                bad := true;
                EXIT;
            END IF;
            IF tm - cue < readms THEN
                quick := quick + 1;
            END IF;
            IF 'No. ' || (prm->'rounds'->k->'doors'->>i) = prm->'rounds'->k->>'parcel' THEN
                hits := hits + 1;
            END IF;
            prev := tm;
            last_t := tm;
        END LOOP;
        sc := hits::double precision / total;
    ELSIF g.game = 'shelf' THEN
        total := jsonb_array_length(prm->'list');
        n := jsonb_array_length(coalesce(body->'picks', '[]'));
        IF n > total THEN
            bad := true;
        END IF;
        prev := (prm->>'showMs')::double precision;
        FOR k IN 0 .. least(n, total) - 1 LOOP
            tm := (body->'picks'->k->>'t')::double precision;
            i := (body->'picks'->k->>'item')::int;
            IF tm IS NULL OR i IS NULL OR i < 0 OR i >= jsonb_array_length(prm->'shelf') OR i = ANY (seen)
               OR tm > (prm->>'timeMs')::double precision THEN
                bad := true;
                EXIT;
            END IF;
            IF tm < (prm->>'showMs')::double precision THEN
                bad := true;   -- the shelf was not there yet
                EXIT;
            END IF;
            IF tm < prev THEN
                bad := true;
                EXIT;
            END IF;
            IF tm - prev < (CASE WHEN k = 0 THEN readms ELSE human END) THEN
                quick := quick + 1;
            END IF;
            seen := seen || i;
            IF prm->'list' ? (prm->'shelf'->>i) THEN
                hits := hits + 1;
            ELSE
                wrong := wrong + 1;
            END IF;
            prev := tm;
            last_t := tm;
        END LOOP;
        sc := greatest(0, hits - wrong)::double precision / total;
    ELSIF g.game = 'pipes' THEN
        n := (prm->>'n')::int;
        masks := ARRAY[]::integer[];
        FOR k IN 0 .. n * n - 1 LOOP
            masks := masks || errand_rot(CASE substr(prm->>'pieces', k + 1, 1) WHEN 's' THEN 5 ELSE 3 END, (prm->'turns'->>k)::int);
        END LOOP;
        total := jsonb_array_length(coalesce(body->'turns', '[]'));
        IF total > 200 THEN
            bad := true;
        END IF;
        FOR k IN 0 .. least(total, 200) - 1 LOOP
            tm := (body->'turns'->k->>'t')::double precision;
            i := (body->'turns'->k->>'cell')::int;
            IF tm IS NULL OR i IS NULL OR i < 0 OR i >= n * n OR tm < prev OR tm > (prm->>'timeMs')::double precision THEN
                bad := true;
                EXIT;
            END IF;
            IF tm - prev < (CASE WHEN k = 0 THEN readms ELSE human END) THEN
                quick := quick + 1;
            END IF;
            masks[i + 1] := errand_rot(masks[i + 1], 1);
            prev := tm;
            last_t := tm;
        END LOOP;
        IF NOT bad AND errand_flows(n, masks, (prm->>'entry')::int, (prm->>'exit')::int) THEN
            -- through: full marks, a little less for a lot of turning beyond what the pipe needed (plus one per row)
            SELECT coalesce(sum((x->>1)::int), 0) INTO i FROM jsonb_array_elements(prm->'sol') x;
            sc := greatest(0.6, least(1.0, 1 - greatest(0, total - i - n) * 0.02));
        ELSE
            sc := 0;
        END IF;
        -- turning one piece round twice quickly is normal; many turns faster than a person can tap is a script
        quick := CASE WHEN quick >= 3 THEN quick ELSE 0 END;
    ELSIF g.game = 'timing' THEN
        total := jsonb_array_length(prm->'rounds');
        n := jsonb_array_length(coalesce(body->'taps', '[]'));
        IF n > total THEN
            bad := true;
        END IF;
        per := (prm->>'periodMs')::double precision;
        cue := (prm->>'firstMs')::double precision;
        FOR k IN 0 .. least(n, total) - 1 LOOP
            tm := (body->'taps'->>k)::double precision;
            IF tm IS NULL OR tm > (prm->>'timeMs')::double precision THEN
                bad := true;
                EXIT;
            END IF;
            IF tm < cue THEN
                bad := true;   -- the round had not begun
                EXIT;
            END IF;
            IF tm - cue < human THEN
                quick := quick + 1;
            END IF;
            pos := errand_marker(tm, cue, per, (prm->'rounds'->k->>'phase')::double precision);
            IF pos BETWEEN (prm->'rounds'->k->>'lo')::double precision - 0.02 AND (prm->'rounds'->k->>'hi')::double precision + 0.02 THEN
                hits := hits + 1;
            END IF;
            cue := tm + (prm->>'gapMs')::double precision;
            last_t := tm;
        END LOOP;
        sc := hits::double precision / total;
    ELSIF g.game = 'sort' THEN
        total := jsonb_array_length(prm->'papers');
        n := jsonb_array_length(coalesce(body->'sorts', '[]'));
        IF n > total THEN
            bad := true;
        END IF;
        FOR k IN 0 .. least(n, total) - 1 LOOP
            tm := (body->'sorts'->k->>'t')::double precision;
            IF tm IS NULL OR tm < prev OR tm > (prm->>'timeMs')::double precision OR NOT (prm->'trays' ? (body->'sorts'->k->>'tray')) THEN
                bad := true;
                EXIT;
            END IF;
            IF tm - prev < readms THEN
                quick := quick + 1;
            END IF;
            IF body->'sorts'->k->>'tray' = prm->'papers'->k->>'tray' THEN
                hits := hits + 1;
            END IF;
            prev := tm;
            last_t := tm;
        END LOOP;
        sc := hits::double precision / total;
    END IF;
    -- not a person playing: reactions quicker than a person, more time claimed than passed, or an impossible answer
    IF last_t > real_ms + 1500 THEN
        bad := true;
    END IF;
    IF bad OR quick >= 2 THEN
        UPDATE errand_games SET outcome = 'refused', score = 0 WHERE id = g.id;
        UPDATE street_tasks SET done_at = now(), outcome = 'refused', earned = 0 WHERE id = t.id;
        PERFORM ac_record(player, 'BotTiming', greatest(quick, 1), 1,
            format('errand %s: %s quick reactions%s, claimed %s ms in %s ms', g.game, quick, CASE WHEN bad THEN ', impossible answer' ELSE '' END,
                   round(last_t), round(real_ms)),
            coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), ''));
        RETURN errand_result(player, g, t, false, 0, 0, 'That was not a real try. They did it themselves.');
    END IF;
    IF late THEN
        sc := 0;
    END IF;
    sc := greatest(0, least(1, sc));
    ok := sc >= setting_num('errand.pass', 0.5);
    IF ok THEN
        got := round((t.pay * (0.5 + 0.5 * sc))::numeric);
        line := CASE WHEN sc >= 0.999 THEN format('Perfect! Here''s $%s, and thank you.', got)
                     ELSE format('Good enough. Here''s $%s.', got) END;
        drel := CASE WHEN sc >= 0.999 THEN 3 ELSE 2 END;
        UPDATE players SET errand_skill = errand_skill + 1 WHERE id = player;
    ELSE
        got := CASE WHEN sc >= setting_num('errand.fail_floor', 0.25) THEN round(t.pay * setting_num('errand.fail_pay', 0.1)) ELSE 0 END;
        line := CASE WHEN late THEN 'You took too long. ' ELSE 'That went badly. ' END
             || CASE WHEN got > 0 THEN format('They give you $%s for trying, and they are not happy.', got) ELSE 'They won''t pay for that, and they are not happy.' END;
        drel := -2;
        PERFORM street_set_mood(t.ped, 'angry', setting_num('errand.annoy_minutes', 15)::int);
    END IF;
    UPDATE players SET cash = cash + got, xp = xp + round(5 + 15 * sc) WHERE id = player RETURNING cash INTO bal;
    IF got > 0 THEN
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, got, bal, 'errand');
    END IF;
    UPDATE street_contacts SET rel = greatest(-10, least(10, street_contacts.rel + drel)) WHERE player_id = player AND ped = t.ped;
    UPDATE errand_games SET outcome = CASE WHEN ok THEN 'success' ELSE 'failed' END, score = sc WHERE id = g.id;
    UPDATE street_tasks SET done_at = now(), outcome = CASE WHEN ok THEN 'done' ELSE 'failed' END, earned = got WHERE id = t.id;
    RETURN errand_result(player, g, t, ok, sc, got, line);
END $$;

CREATE FUNCTION errand_result(player bigint, g errand_games, t street_tasks, ok boolean, score double precision, pay bigint, line text)
RETURNS jsonb LANGUAGE sql AS $$
    SELECT jsonb_build_object('success', ok, 'game', g.game, 'score', round(score::numeric, 2)::double precision, 'pay', pay, 'line', line,
        'cash', pl.cash, 'skill', pl.errand_skill)
    FROM players pl WHERE pl.id = player
$$;

-- /api/street/*: 028's router, with the errand games in front (and /api/street/deliver now starts the game).
ALTER FUNCTION street_request(bigint, text, text, jsonb) RENAME TO street_request_028;
CREATE FUNCTION street_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path IN ('/api/street/errand/start', '/api/street/errand/finish', '/api/street/deliver') THEN
        IF player = 0 THEN
            PERFORM api_fail(401, 'sign in first');
        END IF;
        IF method <> 'POST' THEN
            PERFORM api_fail(405, 'method not allowed');
        END IF;
        IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
            PERFORM api_fail(423, 'you are in jail');
        END IF;
        IF path = '/api/street/errand/finish' THEN
            RETURN errand_finish(player, body);
        END IF;
        RETURN errand_start(player);
    END IF;
    IF path = '/api/street/status' AND player > 0 THEN
        PERFORM errand_settle(player);
    END IF;
    RETURN street_request_028(player, method, path, body);
END $$;

-- 025's cleanup also clears old errand games (they go with their errands).
CREATE OR REPLACE FUNCTION street_cleanup() RETURNS void
LANGUAGE sql AS $$
    DELETE FROM street_contacts WHERE last_at < now() - interval '7 days';
    DELETE FROM street_challenges WHERE issued_at < now() - interval '7 days';
    DELETE FROM street_tasks WHERE created_at < now() - interval '7 days';
    DELETE FROM street_peds WHERE last_at < now() - interval '1 day';
$$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'street\_%' OR p.proname LIKE 'errand\_%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
