-- 052: the player's look (owner, 2026-12-15: "yes add kian to the game, make the inventory UI bigger"). The player's
-- character is Kian (client/src/kian.ts, art in client/art/kian): which hair, jacket, pants, shoes and hand, and which
-- skin, hair, jacket, pants and trim colour, each a number. The player picks them in the inventory's Style panel; they
-- are kept here so the look follows the account to any device.
--   GET  /api/empire/look          -> {look: {hair: 0, ...}, parts: {hair: 2, ...}}
--   POST /api/empire/look {hair, jacket, ...}   (each a choice 0 .. parts[key]-1; keys left out become 0)
-- How many choices each key has is in look_parts, so new art adds a row instead of a code change.

CREATE TABLE look_parts (
    part text PRIMARY KEY,
    choices int NOT NULL CHECK (choices BETWEEN 1 AND 64)
);
INSERT INTO look_parts (part, choices) VALUES
    ('hair', 2), ('jacket', 2), ('pants', 2), ('shoes', 2), ('hand', 2),
    ('skin', 4), ('dye', 4), ('fabric', 6), ('cargo', 4), ('laces', 4);

CREATE TABLE player_looks (
    player_id bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    look jsonb NOT NULL DEFAULT '{}',
    updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE look_parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_looks ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION emp_look_route(player bigint, method text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE clean jsonb := '{}'; lp record; v jsonb;
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
    IF method = 'POST' THEN
        IF jsonb_typeof(coalesce(body, '{}')) <> 'object' THEN PERFORM api_fail(400, 'send the look as an object'); END IF;
        FOR lp IN SELECT part, choices FROM look_parts ORDER BY part LOOP
            v := coalesce(body, '{}') -> lp.part;
            IF v IS NULL OR v = 'null'::jsonb THEN CONTINUE; END IF;
            IF jsonb_typeof(v) <> 'number' OR v::text !~ '^[0-9]+$' OR v::text::int >= lp.choices THEN
                PERFORM api_fail(400, format('%s: pick one of its %s choices (0 to %s)', lp.part, lp.choices, lp.choices - 1));
            END IF;
            clean := clean || jsonb_build_object(lp.part, v::text::int);
        END LOOP;
        INSERT INTO player_looks AS pl (player_id, look) VALUES (player, clean)
        ON CONFLICT (player_id) DO UPDATE SET look = EXCLUDED.look, updated_at = now();
    ELSIF method <> 'GET' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    RETURN jsonb_build_object(
        'look', coalesce((SELECT pl.look FROM player_looks pl WHERE pl.player_id = player), '{}'::jsonb),
        'parts', (SELECT jsonb_object_agg(lp2.part, lp2.choices) FROM look_parts lp2));
END $$;

-- /api/empire/look goes here before the empire's router (it needs no settling of the empire)
ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_051;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/look' THEN RETURN emp_look_route(player, method, body); END IF;
    RETURN empire_request_051(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION emp_look_route(bigint, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION empire_request_051(bigint, text, text, jsonb) FROM PUBLIC;
