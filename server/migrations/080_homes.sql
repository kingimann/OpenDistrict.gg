-- 080: inside properties, furnishing them, and cheaper property. The owner: "allow users to actually go inside
-- properties, customize it, view properties they wanna buy, lower the propertie value by alot".
--
-- 1. Prices: every property's value (002's property_value: what it costs, its tax, its sale) is scaled by
--    economy.price_scale (0.1: a typical house about $10,000 instead of $100,000). Income is scaled the same way
--    (economy.income_multiplier 400 to 40), so a property pays itself back in as many hours as before.
-- 2. Inside: anyone signed in may look inside any property (a viewing before buying; someone's home as they left it);
--    its owner furnishes it: furniture from a catalog (furniture_kinds, bought with cash or the bank, money_pay),
--    placed, moved, turned and sold back (decor.refund of its price), and the walls and floor painted.
--      POST /api/empire/decor {property, action: 'view'}                       the room (size, colours, furniture)
--      POST /api/empire/decor {property, action: 'place', kind, x, y, r}       buy and place a piece (owner)
--      POST /api/empire/decor {property, action: 'move', i, x, y, r}           move or turn piece i (owner)
--      POST /api/empire/decor {property, action: 'remove', i}                  sell piece i back (owner)
--      POST /api/empire/decor {property, action: 'paint', wall | floor}        new walls or floor (owner)
-- Settings: economy.price_scale, decor.refund, decor.max_items, decor.paint_cost.

INSERT INTO settings (key, value) VALUES
    ('economy.price_scale', '0.1'),
    ('decor.refund', '0.5'),
    ('decor.max_items', '60'),
    ('decor.paint_cost', '150')
ON CONFLICT (key) DO NOTHING;

-- ---- 1. cheaper property
CREATE OR REPLACE FUNCTION property_value(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT least(
        setting_num('economy.max_price', 500000000),
        greatest(100.0,
            property_floor_area(p) * c.price_per_m2 * r.price_factor * property_demand(p)
            * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level)
            * setting_num('economy.price_scale', 1)))::bigint
    FROM categories c, regions r
    WHERE c.code = p.category AND r.id = p.region_id
$$;
UPDATE settings SET value = (value::double precision * 0.1)::text WHERE key = 'economy.income_multiplier' AND value::double precision >= 100;

-- ---- 2. furniture
CREATE TABLE IF NOT EXISTS furniture_kinds (
    code   text PRIMARY KEY,
    label  text NOT NULL,
    price  bigint NOT NULL CHECK (price >= 0),
    w      double precision NOT NULL,   -- tiles along x (turned: along y)
    d      double precision NOT NULL,
    room   text NOT NULL DEFAULT 'home', -- where it suits: home, work, any
    sort   integer NOT NULL DEFAULT 100
);
ALTER TABLE furniture_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO furniture_kinds (code, label, price, w, d, room, sort) VALUES
    ('sofa', 'Sofa', 300, 2.0, 0.9, 'home', 10), ('armchair', 'Armchair', 150, 0.9, 0.9, 'home', 11),
    ('coffee_table', 'Coffee table', 80, 1.2, 0.6, 'home', 12), ('tv', 'Television', 400, 1.4, 0.45, 'home', 13),
    ('rug', 'Rug', 120, 2.4, 1.6, 'any', 14), ('bed', 'Bed', 350, 2.0, 1.4, 'home', 20), ('wardrobe', 'Wardrobe', 250, 1.2, 0.6, 'home', 21),
    ('dresser', 'Chest of drawers', 150, 1.0, 0.5, 'home', 22), ('dining_table', 'Dining table', 220, 1.6, 0.9, 'home', 30),
    ('chair', 'Chair', 40, 0.5, 0.5, 'any', 31), ('fridge', 'Fridge', 500, 0.8, 0.7, 'home', 40), ('stove', 'Stove', 350, 0.8, 0.65, 'home', 41),
    ('kitchen', 'Kitchen counter', 300, 1.8, 0.65, 'home', 42), ('bookshelf', 'Bookshelf', 180, 1.2, 0.4, 'any', 50),
    ('desk', 'Desk', 200, 1.4, 0.7, 'any', 51), ('office_chair', 'Office chair', 90, 0.6, 0.6, 'any', 52),
    ('plant', 'Plant', 30, 0.5, 0.5, 'any', 60), ('lamp', 'Floor lamp', 40, 0.4, 0.4, 'any', 61),
    ('treadmill', 'Treadmill', 600, 0.8, 1.8, 'any', 70), ('safe', 'Safe', 900, 0.8, 0.8, 'any', 71),
    ('pool_table', 'Pool table', 1200, 2.2, 1.2, 'any', 72), ('counter', 'Shop counter', 400, 2.0, 0.7, 'work', 80),
    ('shelves', 'Shelving', 260, 2.0, 0.5, 'work', 81), ('crates', 'Crates', 60, 1.2, 1.2, 'work', 82)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS property_decor (
    property_id bigint PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
    wall        text NOT NULL DEFAULT '#ece5d5',
    floor       text NOT NULL DEFAULT 'oak',
    items       jsonb NOT NULL DEFAULT '[]',   -- [{k: kind, x, y, r: 0 | 1}]
    updated_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE property_decor ENABLE ROW LEVEL SECURITY;

-- what can be painted (the client draws these)
CREATE FUNCTION decor_walls() RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY['#ece5d5', '#f4f1ea', '#dfe8ee', '#e8dccb', '#d9e4d3', '#f0d9d2', '#d5d0e4', '#3a3e45']
$$;
CREATE FUNCTION decor_floors() RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY['oak', 'walnut', 'tile', 'marble', 'carpet', 'concrete']
$$;

-- the room: about the size of a floor of the building, kept to what fits a screen
CREATE FUNCTION decor_size(p properties, OUT w double precision, OUT d double precision) LANGUAGE sql STABLE AS $$
    SELECT greatest(7, least(14, round(sqrt(greatest(p.area_m2, 30)) * 1.1)))::double precision,
           greatest(6, least(11, round(sqrt(greatest(p.area_m2, 30)) * 0.85)))::double precision
$$;

CREATE FUNCTION decor_json(player bigint, p properties) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE dc property_decor; sz record;
BEGIN
    SELECT * INTO dc FROM property_decor WHERE property_id = p.id;
    SELECT * INTO sz FROM decor_size(p);
    RETURN jsonb_build_object(
        'property', p.id, 'name', coalesce(nullif(p.name, ''), nullif(concat_ws(' ', p.housenumber, p.street), ''), 'P-' || p.id), 'category', p.category,
        'mine', p.owner_player_id IS NOT DISTINCT FROM player AND p.owner_player_id IS NOT NULL,
        'owned', p.owner_player_id IS NOT NULL,
        'owner', (SELECT username FROM players WHERE id = p.owner_player_id),
        'value', property_value(p), 'income', round(property_income(p)::numeric, 2), 'area', round(p.area_m2), 'levels', p.levels,
        'w', sz.w, 'd', sz.d,
        'furnished', dc.property_id IS NOT NULL,
        'wall', coalesce(dc.wall, '#ece5d5'), 'floor', coalesce(dc.floor, 'oak'), 'items', coalesce(dc.items, '[]'::jsonb),
        'walls', to_jsonb(decor_walls()), 'floors', to_jsonb(decor_floors()), 'paintCost', setting_num('decor.paint_cost', 150),
        'refund', setting_num('decor.refund', 0.5), 'maxItems', setting_num('decor.max_items', 60),
        'catalog', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'price', price, 'w', w, 'd', d, 'room', room) ORDER BY sort) FROM furniture_kinds),
        'cash', (SELECT cash FROM players WHERE id = player), 'bank', (SELECT bank FROM players WHERE id = player));
END $$;

CREATE FUNCTION decor_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties; act text := coalesce(body->>'action', 'view'); dc property_decor; k furniture_kinds; sz record;
        x double precision; y double precision; r integer; i integer; it jsonb; fw double precision; fd double precision; paid bigint;
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    BEGIN
        SELECT * INTO p FROM properties WHERE id = (body->>'property')::bigint;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which property?');
    END;
    IF p.id IS NULL THEN PERFORM api_fail(404, 'no such property'); END IF;
    IF act = 'view' THEN RETURN decor_json(player, p); END IF;
    IF p.owner_player_id IS DISTINCT FROM player THEN PERFORM api_fail(403, 'only its owner can change it'); END IF;
    INSERT INTO property_decor (property_id) VALUES (p.id) ON CONFLICT DO NOTHING;
    SELECT * INTO dc FROM property_decor WHERE property_id = p.id FOR UPDATE;
    SELECT * INTO sz FROM decor_size(p);
    IF act IN ('place', 'move') THEN
        BEGIN
            x := (body->>'x')::double precision; y := (body->>'y')::double precision; r := coalesce((body->>'r')::int, 0) % 2;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'where?');
        END;
        IF act = 'place' THEN
            SELECT * INTO k FROM furniture_kinds WHERE code = body->>'kind';
            IF k.code IS NULL THEN PERFORM api_fail(404, 'no such furniture'); END IF;
            IF jsonb_array_length(dc.items) >= setting_num('decor.max_items', 60) THEN PERFORM api_fail(409, 'the room is full'); END IF;
        ELSE
            BEGIN i := (body->>'i')::int; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which?'); END;
            it := dc.items->i;
            IF it IS NULL THEN PERFORM api_fail(404, 'nothing there'); END IF;
            SELECT * INTO k FROM furniture_kinds WHERE code = it->>'k';
        END IF;
        fw := CASE WHEN r = 1 THEN k.d ELSE k.w END; fd := CASE WHEN r = 1 THEN k.w ELSE k.d END;
        IF x < 0.2 OR y < 0.2 OR x + fw > sz.w - 0.1 OR y + fd > sz.d - 0.6 THEN PERFORM api_fail(409, 'it does not fit there'); END IF;
        IF act = 'place' THEN
            IF money_pay(player, k.price, 'furniture', p.id) IS NULL THEN PERFORM api_fail(409, format('a %s costs $%s', lower(k.label), k.price)); END IF;
            UPDATE property_decor SET items = items || jsonb_build_array(jsonb_build_object('k', k.code, 'x', round(x::numeric, 2), 'y', round(y::numeric, 2), 'r', r)),
                updated_at = now() WHERE property_id = p.id;
        ELSE
            UPDATE property_decor SET items = jsonb_set(items, ARRAY[i::text], jsonb_build_object('k', k.code, 'x', round(x::numeric, 2), 'y', round(y::numeric, 2), 'r', r)),
                updated_at = now() WHERE property_id = p.id;
        END IF;
    ELSIF act = 'remove' THEN
        BEGIN i := (body->>'i')::int; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which?'); END;
        it := dc.items->i;
        IF it IS NULL THEN PERFORM api_fail(404, 'nothing there'); END IF;
        SELECT * INTO k FROM furniture_kinds WHERE code = it->>'k';
        paid := floor(coalesce(k.price, 0) * setting_num('decor.refund', 0.5))::bigint;
        UPDATE property_decor SET items = items - i, updated_at = now() WHERE property_id = p.id;
        IF paid > 0 THEN
            UPDATE players SET cash = cash + paid WHERE id = player;
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id) SELECT player, paid, cash, 'furniture_sale', p.id FROM players WHERE id = player;
        END IF;
    ELSIF act = 'paint' THEN
        IF body ? 'wall' AND NOT (body->>'wall') = ANY (decor_walls()) THEN PERFORM api_fail(400, 'not a colour we have'); END IF;
        IF body ? 'floor' AND NOT (body->>'floor') = ANY (decor_floors()) THEN PERFORM api_fail(400, 'not a floor we have'); END IF;
        IF NOT (body ? 'wall' OR body ? 'floor') THEN PERFORM api_fail(400, 'paint what?'); END IF;
        IF money_pay(player, setting_num('decor.paint_cost', 150)::bigint, 'decorating', p.id) IS NULL THEN
            PERFORM api_fail(409, format('decorating costs $%s', setting_num('decor.paint_cost', 150)));
        END IF;
        UPDATE property_decor SET wall = coalesce(body->>'wall', wall), floor = coalesce(body->>'floor', floor), updated_at = now() WHERE property_id = p.id;
    ELSE
        PERFORM api_fail(400, 'view, place, move, remove or paint');
    END IF;
    RETURN decor_json(player, (SELECT q FROM properties q WHERE q.id = p.id));
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_080;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'POST' AND rtrim(path, '/') = '/api/empire/decor' THEN RETURN decor_request(player, body); END IF;
    RETURN empire_request_080(player, method, path, body);
END $$;
REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb), empire_request_080(bigint, text, text, jsonb), decor_request(bigint, jsonb),
    decor_json(bigint, properties) FROM PUBLIC;
