-- The walk as a mini-game (owner, 2026-12-15: "when a player is walking somewhere add a cool mini screen of player
-- walking through the streets", "make walking somewhere a mini game. where they gotta click and walk around", "make the
-- mini game for walking different everytime"). While a player walks, the page can show the walk in 2.5D
-- (client/src/walkgame.ts) and the player steers along the pavement and taps what comes up. The trip's timing is still
-- the server's (016): the mini-game neither speeds nor slows it.
--
-- What comes up on a walk is made here, from the trip (so it is different for every trip, the same if the page is
-- opened again, and the server knows it): a few events placed along the way, at a share of the trip (`at`), on the
-- left or right of the pavement. Kinds that pay (coins, dropped cash, a lost wallet handed in, a tourist given
-- directions, a dog petted for a little energy, a bin searched (sometimes something in it, often just rubbish), a
-- thing dropped on the pavement (an item for the pockets)) are claimed with POST /api/travel/claim {trip, i}: only while that
-- trip is under way, only when the player has reached that point (`at` within walk.claim_window of where the server
-- says they are), once. Other kinds (a busker, puddles, road works, cyclists, pigeons) are for the page alone.
-- Settings: walk.events_per_km, walk.events_max, walk.claim_window and the amounts below.

INSERT INTO settings (key, value) VALUES
    ('walk.events_per_km', '7'),
    ('walk.events_max', '10'),
    ('walk.events_min', '3'),
    ('walk.claim_window', '0.08'),
    ('walk.coin_max', '6'),
    ('walk.cash_min', '5'),
    ('walk.cash_max', '30'),
    ('walk.wallet_reward', '25'),
    ('walk.tourist_tip', '8'),
    ('walk.dog_energy', '3'),
    -- what turns up: a thing dropped on the pavement, and what a bin may hold (a list; repeats make a thing likelier)
    ('walk.item_loot', 'water,soda,soda,chips,energy_bar,cap,bandage,screwdriver,flashlight,wallet'),
    ('walk.bin_loot', 'soda,soda,chips,chips,water,screwdriver,cap,lockpick,flashlight,headphones'),
    ('walk.bin_empty', '0.45')          -- the share of bins with nothing worth having
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS walk_claims (
    trip_id bigint NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    idx integer NOT NULL,
    at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (trip_id, idx)
);
ALTER TABLE walk_claims ENABLE ROW LEVEL SECURITY;

-- a number in [0, 1) from the trip, the event and a salt
CREATE FUNCTION walk_rand(trip bigint, i integer, salt text) RETURNS double precision LANGUAGE sql IMMUTABLE AS $$
    SELECT ((hashtextextended(trip::text || ':' || i || ':' || salt, 7535) & 2147483647)::double precision / 2147483648.0)
$$;

-- the trip's events: [{i, kind, at, side, amount}], and the look of the walk (style, weather), all from the trip
CREATE FUNCTION walk_events(t trips) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE n integer; i integer; r double precision; k text; amt bigint; out jsonb := '[]'::jsonb; at double precision;
BEGIN
    n := greatest(setting_num('walk.events_min', 3), least(setting_num('walk.events_max', 10),
                  floor(t.length_m / 1000.0 * setting_num('walk.events_per_km', 7))))::int;
    FOR i IN 0 .. n - 1 LOOP
        r := walk_rand(t.id, i, 'kind');
        k := CASE WHEN r < 0.20 THEN 'coin' WHEN r < 0.28 THEN 'cash' WHEN r < 0.32 THEN 'wallet' WHEN r < 0.38 THEN 'tourist'
                  WHEN r < 0.44 THEN 'dog' WHEN r < 0.56 THEN 'bin' WHEN r < 0.64 THEN 'item' WHEN r < 0.69 THEN 'busker'
                  WHEN r < 0.78 THEN 'puddle' WHEN r < 0.85 THEN 'works' WHEN r < 0.93 THEN 'cyclist' ELSE 'pigeons' END;
        amt := CASE k WHEN 'coin' THEN 1 + floor(walk_rand(t.id, i, 'amt') * setting_num('walk.coin_max', 6))
                      WHEN 'cash' THEN setting_num('walk.cash_min', 5) + floor(walk_rand(t.id, i, 'amt') * (setting_num('walk.cash_max', 30) - setting_num('walk.cash_min', 5) + 1))
                      WHEN 'wallet' THEN setting_num('walk.wallet_reward', 25)
                      WHEN 'tourist' THEN setting_num('walk.tourist_tip', 8)
                      WHEN 'dog' THEN setting_num('walk.dog_energy', 3)
                      ELSE 0 END;
        -- spread along the way, never in the first or last stretch
        at := 0.08 + 0.84 * (i + 0.15 + 0.7 * walk_rand(t.id, i, 'at')) / n;
        IF k IN ('item', 'bin') THEN amt := 1; END IF;
        out := out || jsonb_build_object('i', i, 'kind', k, 'at', round(at::numeric, 4), 'amount', amt,
                                         'side', CASE WHEN walk_rand(t.id, i, 'side') < 0.5 THEN 'left' ELSE 'right' END);
    END LOOP;
    RETURN out;
END $$;

-- what a dropped thing is, or what is in a bin (NULL: nothing worth having), the same every time for that event
CREATE FUNCTION walk_loot(trip bigint, i integer, kind text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE l text[] := string_to_array(coalesce((SELECT value FROM settings WHERE key = 'walk.' || kind || '_loot'), ''), ',');
BEGIN
    IF kind = 'bin' AND walk_rand(trip, i, 'empty') < setting_num('walk.bin_empty', 0.45) THEN RETURN NULL; END IF;
    IF coalesce(array_length(l, 1), 0) = 0 THEN RETURN NULL; END IF;
    RETURN l[1 + floor(walk_rand(trip, i, 'loot') * array_length(l, 1))::int];
END $$;

CREATE FUNCTION walk_json(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE t trips; names jsonb;
BEGIN
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving';
    IF t.id IS NULL THEN RETURN jsonb_build_object('trip', NULL); END IF;
    -- the streets on the way, in order (for the signs)
    SELECT coalesce(jsonb_agg(x.name ORDER BY x.f), '[]'::jsonb) INTO names FROM (
        SELECT DISTINCT ON (nm.name) nm.name, s.f FROM generate_series(0, 10) g, LATERAL (SELECT g / 10.0 AS f) s,
            LATERAL (SELECT r.name FROM roads r WHERE r.name IS NOT NULL
                       AND r.geom && ST_Expand(ST_LineInterpolatePoint(t.route, s.f), 0.0004)
                     ORDER BY r.geom <-> ST_LineInterpolatePoint(t.route, s.f) LIMIT 1) nm
        ORDER BY nm.name, s.f) x;
    RETURN jsonb_build_object('trip', t.id, 'mode', t.mode, 'to', t.to_label, 'length', round(t.length_m),
        'departAt', t.depart_at, 'arriveAt', t.arrive_at, 'now', now(),
        'style', floor(walk_rand(t.id, 0, 'style') * 6)::int,
        'weather', CASE WHEN walk_rand(t.id, 0, 'weather') < 0.6 THEN 'clear' WHEN walk_rand(t.id, 0, 'weather') < 0.8 THEN 'rain' ELSE 'fog' END,
        'seed', (hashtextextended(t.id::text, 99) & 2147483647),
        'streets', names,
        'events', CASE WHEN t.mode = 'walk' THEN walk_events(t) ELSE '[]'::jsonb END,
        'claimed', (SELECT coalesce(jsonb_agg(idx), '[]'::jsonb) FROM walk_claims WHERE trip_id = t.id));
END $$;

CREATE FUNCTION walk_claim(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t trips; i integer; ev jsonb; prog double precision; amt bigint; room bigint; line text; e double precision;
        loot text; d record; s integer;
BEGIN
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving' AND id = nullif(body->>'trip', '')::bigint FOR UPDATE;
    IF t.id IS NULL THEN PERFORM api_fail(409, 'you are not on that walk any more'); END IF;
    IF t.mode <> 'walk' THEN PERFORM api_fail(409, 'only on foot'); END IF;
    BEGIN
        i := (body->>'i')::int;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which?');
    END;
    SELECT x INTO ev FROM jsonb_array_elements(walk_events(t)) x WHERE (x->>'i')::int = i;
    IF ev IS NULL OR ev->>'kind' NOT IN ('coin', 'cash', 'wallet', 'tourist', 'dog', 'bin', 'item') THEN PERFORM api_fail(404, 'nothing there'); END IF;
    prog := extract(epoch FROM now() - t.depart_at) / greatest(1, extract(epoch FROM t.arrive_at - t.depart_at));
    IF abs(prog - (ev->>'at')::double precision) > setting_num('walk.claim_window', 0.08) THEN
        PERFORM api_fail(409, CASE WHEN prog < (ev->>'at')::double precision THEN 'you are not there yet' ELSE 'you walked past it' END);
    END IF;
    BEGIN
        INSERT INTO walk_claims (trip_id, idx) VALUES (t.id, i);
    EXCEPTION WHEN unique_violation THEN PERFORM api_fail(409, 'already done');
    END;
    amt := (ev->>'amount')::bigint;
    IF ev->>'kind' IN ('bin', 'item') THEN
        loot := walk_loot(t.id, i, ev->>'kind');
        IF loot IS NULL OR NOT EXISTS (SELECT 1 FROM item_kinds WHERE code = loot) THEN
            line := CASE WHEN walk_rand(t.id, i, 'rat') < 0.25 THEN 'A rat jumps out! Nothing in there but rubbish.' ELSE 'Nothing in there but rubbish.' END;
        ELSE
            SELECT * INTO d FROM inv_dims(loot, '{}'::jsonb);
            s := inv_place(inv_player(player), d.w, d.h, NULL);
            IF s IS NULL THEN PERFORM api_fail(409, 'no room in your pockets: make some first'); END IF;
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv_player(player), s, loot, 1, '{}'::jsonb);
            PERFORM inv_check(inv_player(player));
            line := format(CASE ev->>'kind' WHEN 'bin' THEN 'You dig through the bin and find: %s!' ELSE 'You pick up: %s.' END,
                           lower((SELECT label FROM item_kinds WHERE code = loot)));
        END IF;
        RETURN jsonb_build_object('line', line, 'cash', (SELECT cash FROM players WHERE id = player), 'energy', round(energy_now(player)),
                                  'i', i, 'item', loot);
    END IF;
    IF ev->>'kind' = 'dog' THEN
        e := energy_now(player);
        UPDATE players SET energy = least(100, e + amt), energy_at = now() WHERE id = player;
        line := format('Good dog! Energy %s.', round(least(100, e + amt)));
    ELSE
        room := cash_room(player, 'cash');
        amt := least(amt, room);
        IF amt <= 0 THEN PERFORM api_fail(409, 'your pockets are full of cash'); END IF;
        UPDATE players SET cash = cash + amt WHERE id = player;
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) SELECT player, amt, cash, 'walk_' || (ev->>'kind'), t.id FROM players WHERE id = player;
        line := CASE ev->>'kind' WHEN 'coin' THEN format('Found $%s in coins.', amt)
                                 WHEN 'cash' THEN format('Found $%s on the pavement!', amt)
                                 WHEN 'wallet' THEN format('You handed in a lost wallet: the owner gave you $%s.', amt)
                                 ELSE format('You pointed a tourist the right way: they tipped you $%s.', amt) END;
    END IF;
    RETURN jsonb_build_object('line', line, 'cash', (SELECT cash FROM players WHERE id = player), 'energy', round(energy_now(player)), 'i', i);
END $$;

ALTER FUNCTION travel_request(bigint, text, text, jsonb, jsonb) RENAME TO travel_request_pre_walk;
CREATE FUNCTION travel_request(me bigint, method text, path text, query jsonb, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/travel/walk' AND method = 'GET' THEN
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN walk_json(me);
    ELSIF path = '/api/travel/claim' AND method = 'POST' THEN
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN walk_claim(me, body);
    END IF;
    RETURN travel_request_pre_walk(me, method, path, query, body);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = current_schema() AND (p.proname LIKE 'walk\_%' OR p.proname IN ('travel_request', 'travel_request_pre_walk')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
