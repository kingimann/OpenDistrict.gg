-- The hotbar (owner, 2026-12-12: "show the inventory bar at the bottom middle like minecraft does"): the first slots of
-- what the player carries, along the bottom of the map. Tapping the selected thing uses it: food and drink are eaten,
-- clothes and bags are put on (or taken off). For eating to mean something, the player gets energy: 0-100, it runs
-- down by the hour, food and drink bring it back, and low energy slows walking. All on the server; every number is a
-- setting.

INSERT INTO settings (key, value) VALUES
    ('energy.drain_per_hour', '6'),    -- energy lost an hour (about 16 hours from full to empty)
    ('energy.low', '25'),              -- below this you walk slower
    ('energy.low_speed', '0.85'),      -- how fast you walk when low
    ('energy.empty_speed', '0.7'),     -- and at 0
    ('energy.use_gap_ms', '600')       -- the shortest time between two uses (a held key or double tap is not a feast)
ON CONFLICT (key) DO NOTHING;

-- What using a thing does: eat or drink it (and how much energy it gives back).
ALTER TABLE item_kinds ADD COLUMN use text CHECK (use IN ('eat', 'drink'));
ALTER TABLE item_kinds ADD COLUMN restore smallint NOT NULL DEFAULT 0 CHECK (restore BETWEEN 0 AND 100);
UPDATE item_kinds SET use = 'drink', restore = 20 WHERE code = 'water';
UPDATE item_kinds SET use = 'drink', restore = 12 WHERE code = 'soda';
UPDATE item_kinds SET use = 'eat',   restore = 35 WHERE code = 'sandwich';
UPDATE item_kinds SET use = 'eat',   restore = 10 WHERE code = 'chips';
UPDATE item_kinds SET use = 'eat',   restore = 18 WHERE code = 'energy_bar';

ALTER TABLE players ADD COLUMN energy real NOT NULL DEFAULT 100 CHECK (energy BETWEEN 0 AND 100);
ALTER TABLE players ADD COLUMN energy_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE players ADD COLUMN used_at timestamptz;

-- A player's energy now (stored as a value at a time; it runs down from there).
CREATE FUNCTION energy_now(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT greatest(0, least(100, p.energy - extract(epoch FROM now() - p.energy_at) / 3600 * setting_num('energy.drain_per_hour', 6)))
    FROM players p WHERE p.id = player
$$;

-- How fast low energy lets you walk (1 at or above energy.low, down to energy.empty_speed at 0).
CREATE FUNCTION energy_speed(e double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN e IS NULL OR e >= setting_num('energy.low', 25) THEN 1
                ELSE setting_num('energy.empty_speed', 0.7) + (setting_num('energy.low_speed', 0.85) - setting_num('energy.empty_speed', 0.7))
                     * e / greatest(setting_num('energy.low', 25), 1) END
$$;

-- Walking speed: the load (032) and now energy too. travel_start (032) reads this.
ALTER FUNCTION inv_player_speed(bigint) RENAME TO inv_player_speed_032;
CREATE FUNCTION inv_player_speed(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT inv_player_speed_032(player) * energy_speed(energy_now(player))
$$;

-- Every inventory answer carries the energy (rounded) and what each kind does.
ALTER FUNCTION inv_view(bigint, bigint, text) RENAME TO inv_view_032;
CREATE FUNCTION inv_view(player bigint, other bigint, line text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT inv_view_032(player, other, line) || jsonb_build_object('energy', round(energy_now(player))::bigint,
        'energySpeed', round(energy_speed(energy_now(player))::numeric, 2)::float8)
$$;

-- Use what is in one of the player's own slots: eat or drink it, put it on, or take it off.
CREATE FUNCTION inv_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); s integer; it inv_items; k item_kinds; e double precision; free integer; p players;
BEGIN
    BEGIN
        s := (body->>'slot')::int;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        PERFORM api_fail(400, 'use what?');
    END;
    IF s IS NULL THEN
        PERFORM api_fail(400, 'use what?');
    END IF;
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    IF p.jailed_until IS NOT NULL AND p.jailed_until > now() THEN
        PERFORM api_fail(409, 'Not in a cell.');
    END IF;
    IF p.used_at IS NOT NULL AND p.used_at > now() - make_interval(secs => setting_num('energy.use_gap_ms', 600) / 1000) THEN
        PERFORM api_fail(429, 'One thing at a time.');
    END IF;
    SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s FOR UPDATE;
    IF it.inventory_id IS NULL THEN
        PERFORM api_fail(404, 'Nothing there.');
    END IF;
    SELECT * INTO k FROM item_kinds WHERE code = it.kind;
    UPDATE players SET used_at = now() WHERE id = player;
    IF k.use IS NOT NULL THEN
        e := energy_now(player);
        IF e >= 99.5 THEN
            RETURN inv_view(player, NULL, 'You are not hungry or thirsty.');
        END IF;
        IF it.qty > 1 THEN
            UPDATE inv_items SET qty = qty - 1 WHERE inventory_id = mine AND slot = s;
        ELSE
            DELETE FROM inv_items WHERE inventory_id = mine AND slot = s;
        END IF;
        UPDATE players SET energy = least(100, e + k.restore), energy_at = now() WHERE id = player;
        RETURN inv_view(player, NULL, format('You %s the %s. Energy %s.', k.use, lower(k.label), round(least(100, e + k.restore))));
    END IF;
    IF k.equip IS NOT NULL AND s >= 0 THEN
        -- put it on (whatever was worn there swaps into this slot: inv_move handles the swap and the checks)
        RETURN inv_move(player, jsonb_build_object('from', jsonb_build_object('inv', 'me', 'slot', s),
            'to', jsonb_build_object('inv', 'me', 'slot', inv_equip_slot(k.equip)), 'qty', it.qty));
    END IF;
    IF s < 0 THEN
        -- take it off: into the first free slot
        SELECT g INTO free FROM generate_series(0, inv_slots((SELECT i FROM inventories i WHERE i.id = mine)) - 1) g
        WHERE NOT EXISTS (SELECT 1 FROM inv_items x WHERE x.inventory_id = mine AND x.slot = g) ORDER BY g LIMIT 1;
        IF free IS NULL THEN
            PERFORM api_fail(409, 'No room to take it off.');
        END IF;
        RETURN inv_move(player, jsonb_build_object('from', jsonb_build_object('inv', 'me', 'slot', s),
            'to', jsonb_build_object('inv', 'me', 'slot', free), 'qty', it.qty));
    END IF;
    RETURN inv_view(player, NULL, format('Nothing to do with the %s here.', lower(k.label)));
END $$;

ALTER FUNCTION inv_request(bigint, text, text, jsonb) RENAME TO inv_request_pre_hotbar;
CREATE FUNCTION inv_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/inv/kinds' THEN
        RETURN jsonb_build_object('kinds', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'icon', icon,
            'weightG', weight_g, 'stackMax', stack_max, 'equip', equip, 'pockets', pockets, 'carryG', carry_g, 'price', price,
            'use', use, 'restore', restore) ORDER BY sort, code)
            FROM item_kinds));
    END IF;
    IF path = '/api/inv/use' THEN
        IF player = 0 THEN
            PERFORM api_fail(401, 'sign in first');
        END IF;
        IF method <> 'POST' THEN
            PERFORM api_fail(405, 'method not allowed');
        END IF;
        RETURN inv_use(player, body);
    END IF;
    RETURN inv_request_pre_hotbar(player, method, path, body);
END $$;

REVOKE ALL ON FUNCTION inv_use(bigint, jsonb), energy_now(bigint) FROM PUBLIC;

-- Places in every loaded area (owner, 2026-12-12). A part of the map (a zoom-15 tile) got its places the first time
-- anyone asked, and was never looked at again; but the map's buildings load on demand, so a part asked for before
-- its buildings arrived stayed without places for good (20 of 56 parts on the live map). Now each part remembers how
-- many buildings it had when its places were made, and is made again (topping each kind up to its number per part)
-- once more buildings have arrived.
ALTER TABLE venue_tiles ADD COLUMN props integer NOT NULL DEFAULT 0;
CREATE OR REPLACE FUNCTION places_make(x integer, y integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE k venue_kinds; key text := x || '/' || y; box geometry; f integer; px integer; py integer; n integer; had integer;
BEGIN
    box := ST_MakeEnvelope(x / 32768.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * (y + 1) / 32768.0)))),
                           (x + 1) / 32768.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * y / 32768.0)))), 4326);
    SELECT props INTO had FROM venue_tiles WHERE tile = key FOR UPDATE;
    SELECT count(*) INTO n FROM properties p WHERE p.centroid && box;
    IF had IS NOT NULL AND n <= had THEN
        RETURN;   -- made already, and no buildings have arrived since
    END IF;
    INSERT INTO venue_tiles (tile, props) VALUES (key, n) ON CONFLICT (tile) DO UPDATE SET props = excluded.props;
    IF n = 0 THEN
        RETURN;
    END IF;
    FOR k IN SELECT * FROM venue_kinds ORDER BY ord LOOP
        IF k.zoom < 15 THEN
            f := 2 ^ (15 - k.zoom);
            px := x / f;
            py := y / f;
            IF floor(street_hash01('place:' || k.code || ':' || k.zoom || ':' || px || '/' || py || ':x') * f) <> x - px * f
               OR floor(street_hash01('place:' || k.code || ':' || k.zoom || ':' || px || '/' || py || ':y') * f) <> y - py * f THEN
                CONTINUE;
            END IF;
        END IF;
        INSERT INTO venues (kind, property_id, name, place, tile)
        SELECT k.code, p.id, place_name(k.code, k.code || ':' || p.id), p.centroid, key
        FROM properties p
        WHERE p.centroid && box AND p.category = ANY (k.buildings) AND p.owner_player_id IS NULL AND p.area_m2 >= 40
          AND NOT EXISTS (SELECT 1 FROM venues q WHERE q.property_id = p.id)
        ORDER BY street_hash01(k.code || ':' || p.id)
        LIMIT greatest(k.per_tile - (SELECT count(*) FROM venues q WHERE q.tile = key AND q.kind = k.code), 0)
        ON CONFLICT (property_id) DO NOTHING;
    END LOOP;
END $$;
