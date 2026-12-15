-- Health, hunger and thirst (owner, 2026-12-15: "i still dont see health, hunger, thirst").
-- Each player has three vitals besides energy, from 0 to 100:
--   hunger (100 = full) runs down by vitals.hunger_per_hour, and thirst (100 = no thirst) by vitals.thirst_per_hour;
--   health heals by vitals.heal_per_hour while both are above vitals.well_above, and falls by vitals.starve_per_hour
--   while either is at 0 (no lower than vitals.starve_floor: starving hurts but does not kill).
-- Food fills hunger, drinks fill thirst, and bandages and first aid kits heal (item_kinds.hunger/thirst/health; energy
-- still comes back from item_kinds.restore). A beating in the street costs health. A hospital treats you for a fee
-- (POST /api/empire/hospital/treat, in person). Low health slows walking, as low energy does.
-- Kept as values at a time (vitals_at) and brought up to date when read; every number is a setting.

INSERT INTO settings (key, value) VALUES
    ('vitals.hunger_per_hour', '4'),
    ('vitals.thirst_per_hour', '6'),
    ('vitals.heal_per_hour', '6'),
    ('vitals.starve_per_hour', '8'),
    ('vitals.well_above', '25'),
    ('vitals.starve_floor', '5'),
    ('vitals.beating_damage', '20'),
    ('vitals.treat_per_point', '3'),
    ('vitals.low', '25'),                -- below this health, walking slows
    ('vitals.empty_speed', '0.7')        -- the walking speed at 0 health
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN health real NOT NULL DEFAULT 100 CHECK (health BETWEEN 0 AND 100),
                    ADD COLUMN hunger real NOT NULL DEFAULT 100 CHECK (hunger BETWEEN 0 AND 100),
                    ADD COLUMN thirst real NOT NULL DEFAULT 100 CHECK (thirst BETWEEN 0 AND 100),
                    ADD COLUMN vitals_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE item_kinds ADD COLUMN hunger smallint NOT NULL DEFAULT 0 CHECK (hunger BETWEEN 0 AND 100),
                       ADD COLUMN thirst smallint NOT NULL DEFAULT 0 CHECK (thirst BETWEEN 0 AND 100),
                       ADD COLUMN health smallint NOT NULL DEFAULT 0 CHECK (health BETWEEN 0 AND 100);
ALTER TABLE item_kinds DROP CONSTRAINT IF EXISTS item_kinds_use_check;
ALTER TABLE item_kinds ADD CONSTRAINT item_kinds_use_check CHECK (use IN ('eat', 'drink', 'heal'));
UPDATE item_kinds SET thirst = 35 WHERE code = 'water';
UPDATE item_kinds SET thirst = 22 WHERE code = 'soda';
UPDATE item_kinds SET hunger = 40, thirst = 0 WHERE code = 'sandwich';
UPDATE item_kinds SET hunger = 14, thirst = 0 WHERE code = 'chips';
UPDATE item_kinds SET hunger = 18 WHERE code = 'energy_bar';
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort, use, restore, health) VALUES
    ('bandage',   'Bandage',       'bandage',  40, 5, NULL, 0, 0, 12, 36, 'heal', 0, 15),
    ('first_aid', 'First aid kit', 'firstaid', 450, 2, NULL, 0, 0, 45, 37, 'heal', 0, 45)
ON CONFLICT (code) DO NOTHING;

-- The vitals `hours` after (health, hunger, thirst), with nothing eaten in between.
CREATE FUNCTION vitals_after(h double precision, hu double precision, th double precision, hours double precision)
RETURNS TABLE (health double precision, hunger double precision, thirst double precision)
LANGUAGE plpgsql STABLE AS $$
DECLARE rh double precision := greatest(setting_num('vitals.hunger_per_hour', 4), 0.0001);
        rt double precision := greatest(setting_num('vitals.thirst_per_hour', 6), 0.0001);
        w double precision := setting_num('vitals.well_above', 25); fl double precision := setting_num('vitals.starve_floor', 5);
        well double precision; starve double precision; d double precision := greatest(hours, 0); out_h double precision;
BEGIN
    well := least(d, greatest(0, (hu - w) / rh), greatest(0, (th - w) / rt));
    starve := greatest(greatest(0, d - hu / rh), greatest(0, d - th / rt));
    out_h := h + setting_num('vitals.heal_per_hour', 6) * well;
    IF starve > 0 THEN
        out_h := greatest(least(out_h, greatest(h, fl)) - setting_num('vitals.starve_per_hour', 8) * starve, least(h, fl));
    END IF;
    health := greatest(0, least(100, out_h));
    hunger := greatest(0, least(100, hu - rh * d));
    thirst := greatest(0, least(100, th - rt * d));
    RETURN NEXT;
END $$;

-- A player's vitals now (read only).
CREATE FUNCTION vitals_now(player bigint) RETURNS TABLE (health double precision, hunger double precision, thirst double precision)
LANGUAGE sql STABLE AS $$
    SELECT v.* FROM players p, vitals_after(p.health, p.hunger, p.thirst, extract(epoch FROM now() - p.vitals_at) / 3600) v WHERE p.id = player
$$;

-- Brought up to date and stored (before a change), with `dh`, `dhu`, `dth` added.
CREATE FUNCTION vitals_add(player bigint, dh double precision, dhu double precision, dth double precision) RETURNS void
LANGUAGE sql AS $$
    UPDATE players p SET health = greatest(0, least(100, v.health + dh)), hunger = greatest(0, least(100, v.hunger + dhu)),
                         thirst = greatest(0, least(100, v.thirst + dth)), vitals_at = now()
    FROM vitals_now(player) v WHERE p.id = player
$$;

CREATE FUNCTION vitals_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('health', round(v.health)::int, 'hunger', round(v.hunger)::int, 'thirst', round(v.thirst)::int,
        'healthMax', 100, 'starving', v.hunger <= 0, 'parched', v.thirst <= 0,
        'healing', v.hunger > setting_num('vitals.well_above', 25) AND v.thirst > setting_num('vitals.well_above', 25) AND v.health < 100)
    FROM vitals_now(player) v
$$;

-- How fast low health lets you walk.
CREATE FUNCTION vitals_speed(h double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN h IS NULL OR h >= setting_num('vitals.low', 25) THEN 1
                ELSE setting_num('vitals.empty_speed', 0.7) + (1 - setting_num('vitals.empty_speed', 0.7)) * h / greatest(setting_num('vitals.low', 25), 1) END
$$;
ALTER FUNCTION inv_player_speed(bigint) RENAME TO inv_player_speed_057;
CREATE FUNCTION inv_player_speed(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT inv_player_speed_057(player) * vitals_speed((SELECT health FROM vitals_now(player)))
$$;

-- Every inventory answer, and the profile, carry the vitals.
ALTER FUNCTION inv_view(bigint, bigint, text) RENAME TO inv_view_057;
CREATE FUNCTION inv_view(player bigint, other bigint, line text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT inv_view_057(player, other, line) || jsonb_build_object('vitals', vitals_json(player),
        'walkSpeed', round(inv_player_speed(player)::numeric, 2)::float8)
$$;
ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_057;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_057(player) || jsonb_build_object('vitals', vitals_json(player))
$$;

-- Eating, drinking and healing: what the thing does to each vital (and energy, as before). Refused only when it
-- would do nothing at all.
ALTER FUNCTION inv_use(bigint, jsonb) RENAME TO inv_use_057;
CREATE FUNCTION inv_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); s integer; it inv_items; k item_kinds; p players; v record; e double precision;
        bits text[] := '{}';
BEGIN
    BEGIN
        s := (body->>'slot')::int;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        RETURN inv_use_057(player, body);
    END;
    SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s;
    SELECT * INTO k FROM item_kinds WHERE code = it.kind;
    IF k.use IS NULL THEN
        RETURN inv_use_057(player, body);   -- clothes and bags; the errors
    END IF;
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    IF p.jailed_until IS NOT NULL AND p.jailed_until > now() THEN
        PERFORM api_fail(409, 'Not in a cell.');
    END IF;
    IF p.used_at IS NOT NULL AND p.used_at > now() - make_interval(secs => setting_num('energy.use_gap_ms', 600) / 1000) THEN
        PERFORM api_fail(429, 'One thing at a time.');
    END IF;
    SELECT * INTO v FROM vitals_now(player);
    e := energy_now(player);
    IF NOT ((k.hunger > 0 AND v.hunger < 99.5) OR (k.thirst > 0 AND v.thirst < 99.5) OR (k.health > 0 AND v.health < 99.5)
            OR (k.restore > 0 AND e < 99.5)) THEN
        RETURN inv_view(player, NULL, CASE k.use WHEN 'heal' THEN 'You are not hurt.'
                                                 WHEN 'drink' THEN 'You are not thirsty.' ELSE 'You are not hungry.' END);
    END IF;
    IF it.qty > 1 THEN
        UPDATE inv_items SET qty = qty - 1 WHERE inventory_id = mine AND slot = s;
    ELSE
        DELETE FROM inv_items WHERE inventory_id = mine AND slot = s;
    END IF;
    UPDATE players SET used_at = now(), energy = least(100, e + k.restore), energy_at = now() WHERE id = player;
    PERFORM vitals_add(player, k.health, k.hunger, k.thirst);
    -- the line says what changed
    IF k.health > 0 AND v.health < 99.5 THEN bits := bits || format('health %s', round(least(100, v.health + k.health))); END IF;
    IF k.hunger > 0 AND v.hunger < 99.5 THEN bits := bits || format('hunger %s', round(least(100, v.hunger + k.hunger))); END IF;
    IF k.thirst > 0 AND v.thirst < 99.5 THEN bits := bits || format('thirst %s', round(least(100, v.thirst + k.thirst))); END IF;
    IF k.restore > 0 AND e < 99.5 THEN bits := bits || format('energy %s', round(least(100, e + k.restore))); END IF;
    RETURN inv_view(player, NULL, format('You %s the %s: %s.', CASE k.use WHEN 'heal' THEN 'use' ELSE k.use END, lower(k.label),
        array_to_string(bits, ', ')));
END $$;

-- A beating in the street hurts.
ALTER FUNCTION street_beating(bigint, text) RENAME TO street_beating_057;
CREATE FUNCTION street_beating(player bigint, gang text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE took bigint := street_beating_057(player, gang);
BEGIN
    PERFORM vitals_add(player, -setting_num('vitals.beating_damage', 20) * (1 - stat_bonus(player, 'defense')), 0, 0);
    UPDATE players SET health = greatest(1, health) WHERE id = player;
    RETURN took;
END $$;

-- Food stores stock bandages and first aid as well (a new shelf, the next time the shelves fill).
ALTER FUNCTION inv_shop(bigint) RENAME TO inv_shop_057;
CREATE FUNCTION inv_shop(venue bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE sid bigint := inv_shop_057(venue); inv inventories; s integer; k text;
BEGIN
    SELECT * INTO inv FROM inventories WHERE inventories.id = sid;
    IF (SELECT kind FROM venues WHERE venues.id = venue) = 'food' AND inv.created_at = now()
       AND NOT EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = inv.id AND kind = 'bandage') THEN
        FOREACH k IN ARRAY ARRAY['bandage', 'first_aid'] LOOP
            SELECT g INTO s FROM generate_series(0, inv.slots - 1) g
            WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = inv.id AND i.slot = g) ORDER BY g LIMIT 1;
            EXIT WHEN s IS NULL;
            INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT inv.id, s, k, x.stack_max * 2 FROM item_kinds x WHERE x.code = k;
        END LOOP;
    END IF;
    RETURN sid;
END $$;

-- ---- the hospital: GET /api/empire/hospital (what treatment costs), POST /api/empire/hospital/treat (in person)
CREATE FUNCTION go_hospital(player bigint, method text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE at venues := go_at(player, ARRAY['hospital']); k venue_kinds; v record; cost bigint; paid bigint;
BEGIN
    SELECT * INTO v FROM vitals_now(player);
    cost := ceil((100 - v.health) * setting_num('vitals.treat_per_point', 3));
    IF method = 'POST' THEN
        IF at.id IS NULL THEN PERFORM api_fail(403, 'go to a hospital first'); END IF;
        SELECT * INTO k FROM venue_kinds WHERE code = 'hospital';
        IF NOT place_open(k, at.place) THEN PERFORM api_fail(409, 'the hospital is closed'); END IF;
        IF v.health >= 99.5 THEN PERFORM api_fail(409, 'you are not hurt'); END IF;
        paid := money_pay(player, cost, 'hospital', at.id);
        IF paid IS NULL THEN PERFORM api_fail(402, format('treatment costs $%s', cost)); END IF;
        PERFORM vitals_add(player, 100, 0, 0);
        RETURN jsonb_build_object('line', format('Patched up at %s for $%s. Health 100.', at.name, cost), 'vitals', vitals_json(player));
    END IF;
    RETURN jsonb_build_object('vitals', vitals_json(player), 'cost', cost,
        'at', CASE WHEN at.id IS NOT NULL THEN place_json(at, (SELECT x FROM venue_kinds x WHERE x.code = 'hospital')) END,
        'nearest', CASE WHEN at.id IS NULL THEN go_nearest(player, ARRAY['hospital']) END);
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_057;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p text := rtrim(path, '/');
BEGIN
    IF player <> 0 AND p = '/api/empire/hospital' THEN RETURN go_hospital(player, 'GET'); END IF;
    IF player <> 0 AND method = 'POST' AND p = '/api/empire/hospital/treat' THEN RETURN go_hospital(player, 'POST'); END IF;
    RETURN empire_request_057(player, method, path, body);
END $$;

-- the kinds list (GET /api/inv/kinds) says what food and medicine does
ALTER FUNCTION inv_request(bigint, text, text, jsonb) RENAME TO inv_request_057;
CREATE FUNCTION inv_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/inv/kinds' THEN
        RETURN jsonb_build_object('kinds', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'icon', icon,
            'weightG', weight_g, 'stackMax', stack_max, 'equip', equip, 'pockets', pockets, 'carryG', carry_g, 'price', price,
            'use', use, 'restore', restore, 'hunger', hunger, 'thirst', thirst, 'health', health) ORDER BY sort, code)
            FROM item_kinds));
    END IF;
    RETURN inv_request_057(player, method, path, body);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'vitals\_%' OR p.proname LIKE '%\_057' OR p.proname IN
                   ('go_hospital', 'empire_request', 'inv_request', 'inv_use', 'inv_view', 'inv_shop', 'inv_player_speed',
                    'api_profile', 'street_beating')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
