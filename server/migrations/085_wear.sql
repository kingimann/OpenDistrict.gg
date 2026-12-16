-- 085: clothing and weapons wear out in fights (owner, 2026-12-16: "in these types of battles i want clothing and
-- weapons to get damaged, where users can repair them or have to buy new ones").
--
-- * Weapons are things now (they were only in the battle's test kit): brass knuckles, a baseball bat, a lead pipe and
--   a slingshot, held in the hands slot, sold at pawn shops; and the padded vest and running shoes, sold in shops.
-- * Every worn or held thing has a condition, 0 to 100 (inv_items.meta->'cond'; missing is 100), shown with the item
--   (InvItem.cond). In a fight a worn thing gives less as it wears (client/src/combat/sim.ts derive); at 0 it is broken:
--   it gives nothing and cannot be mended, only replaced.
-- * Wear comes when a fight with money on it ends (082's end, which now takes blows and hits): each piece of clothing on
--   the body loses wear.clothing_base + wear.clothing_per_hit for each hit taken (more for a loss), the weapon in the
--   hands wear.weapon_base + wear.weapon_per_blow for each blow landed. Blows and hits come from the page, capped; the
--   base wear is the server's own, so a fight never wears nothing.
-- * POST /api/empire/repair {slot, quote?}: mending something you carry or wear costs its price times the damage times
--   wear.repair_share (cash first, then the bank); quote only asks the price.

INSERT INTO settings (key, value) VALUES
    ('wear.clothing_base', '3'),
    ('wear.clothing_per_hit', '2'),
    ('wear.loss_extra', '4'),
    ('wear.weapon_base', '2'),
    ('wear.weapon_per_blow', '3'),
    ('wear.max_count', '40'),           -- blows or hits counted in one fight at most
    ('wear.weapons', 'brass_knuckles,baseball_bat,pipe,slingshot'),
    ('wear.repair_share', '0.6')        -- of the price, for mending from broken-in-all-but-name to new (021's repair.share is property's)
ON CONFLICT (key) DO NOTHING;

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort, w, h) VALUES
    ('brass_knuckles', 'Brass knuckles', 'knuckles', 300, 1, 'hands', 0, 0, 45, 60, 1, 1),
    ('baseball_bat', 'Baseball bat', 'bat', 900, 1, 'hands', 0, 0, 60, 61, 1, 3),
    ('pipe', 'Lead pipe', 'pipe', 1200, 1, 'hands', 0, 0, 30, 62, 1, 2),
    ('slingshot', 'Slingshot', 'slingshot', 250, 1, 'hands', 0, 0, 35, 63, 1, 1),
    ('riot_vest', 'Padded vest', 'vest', 2500, 1, 'body', 0, 0, 120, 19, 2, 2),
    ('running_shoes', 'Running shoes', 'shoes', 700, 1, 'feet', 0, 0, 90, 16, 2, 1)
ON CONFLICT (code) DO NOTHING;
INSERT INTO store_stock (venue_kind, item, budget, regular, premium) VALUES
    ('pawn', 'brass_knuckles', 0.8, 1, 1.2), ('pawn', 'baseball_bat', 0.8, 1, 1.2), ('pawn', 'pipe', 0.8, 1, 1.2), ('pawn', 'slingshot', 0.8, 1, 1.2),
    ('shop', 'riot_vest', 0.8, 1, 1.3), ('shop', 'running_shoes', 0.8, 1, 1.3)
ON CONFLICT DO NOTHING;

-- a thing's condition, 0..100 (missing: new)
CREATE OR REPLACE FUNCTION item_cond(meta jsonb) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT greatest(0, least(100, coalesce((meta->>'cond')::numeric, 100)))::int $$;

-- every item says its condition (InvItem.cond)
ALTER FUNCTION inv_json(bigint) RENAME TO inv_json_085;
CREATE FUNCTION inv_json(inv_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := inv_json_085(inv_id);
BEGIN
    IF r IS NULL THEN RETURN r; END IF;
    RETURN r || jsonb_build_object('items', coalesce((SELECT jsonb_agg(e || jsonb_build_object('cond', item_cond(i.meta)) ORDER BY (e->>'slot')::int)
        FROM jsonb_array_elements(r->'items') e
        JOIN inv_items i ON i.inventory_id = inv_id AND i.slot = (e->>'slot')::int), '[]'::jsonb));
END $$;

-- The wear a finished fight leaves on what the player wears and holds; what it did, for the end screen.
CREATE OR REPLACE FUNCTION fight_wear(player bigint, result text, blows integer, hits integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE inv bigint := inv_player(player); it inv_items; k item_kinds; w integer; c integer; out jsonb := '[]'::jsonb;
        cap integer := setting_num('wear.max_count', 40)::int;
        weapons text[] := string_to_array(coalesce((SELECT value FROM settings WHERE key = 'wear.weapons'), ''), ',');
BEGIN
    blows := greatest(0, least(cap, coalesce(blows, 0)));
    hits := greatest(0, least(cap, coalesce(hits, 0)));
    FOR it IN SELECT * FROM inv_items WHERE inventory_id = inv AND slot < 0 FOR UPDATE LOOP
        SELECT * INTO k FROM item_kinds WHERE code = it.kind;
        IF k.code = ANY (weapons) THEN
            w := setting_num('wear.weapon_base', 2)::int + setting_num('wear.weapon_per_blow', 3)::int * blows;
        ELSIF k.equip IN ('head', 'body', 'legs', 'feet') THEN
            w := setting_num('wear.clothing_base', 3)::int + setting_num('wear.clothing_per_hit', 2)::int * hits
                 + CASE WHEN result IN ('lost', 'surrendered') THEN setting_num('wear.loss_extra', 4)::int ELSE 0 END;
        ELSE
            CONTINUE;   -- bags and the like do not wear in a fight
        END IF;
        c := item_cond(it.meta);
        IF c <= 0 THEN CONTINUE; END IF;
        c := greatest(0, c - w);
        UPDATE inv_items SET meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('cond', c) WHERE inventory_id = inv AND slot = it.slot;
        out := out || jsonb_build_object('kind', k.code, 'label', k.label, 'cond', c, 'wear', w, 'broken', c = 0);
    END LOOP;
    RETURN out;
END $$;

-- 084's fight_request, with the wear when a fight ends
ALTER FUNCTION fight_request(bigint, jsonb) RENAME TO fight_request_084;
CREATE FUNCTION fight_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; wear jsonb;
BEGIN
    r := fight_request_084(player, body);
    IF body->>'action' = 'start' THEN RETURN r || jsonb_build_object('wear', true); END IF;
    IF body->>'action' = 'end' THEN
        BEGIN
            wear := fight_wear(player, r->>'result', (body->>'blows')::int, (body->>'hits')::int);
        EXCEPTION WHEN invalid_text_representation THEN
            wear := fight_wear(player, r->>'result', 0, 0);
        END;
        RETURN r || jsonb_build_object('wear', wear);
    END IF;
    RETURN r;
END $$;

-- POST /api/empire/repair {slot, quote?}
CREATE OR REPLACE FUNCTION repair_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE inv bigint := inv_player(player); it inv_items; k item_kinds; c integer; cost bigint; s integer;
        weapons text[] := string_to_array(coalesce((SELECT value FROM settings WHERE key = 'wear.weapons'), ''), ',');
BEGIN
    BEGIN s := (body->>'slot')::int; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'mend what?'); END;
    SELECT * INTO it FROM inv_items WHERE inventory_id = inv AND slot = s FOR UPDATE;
    IF it.kind IS NULL THEN PERFORM api_fail(404, 'nothing there'); END IF;
    SELECT * INTO k FROM item_kinds WHERE code = it.kind;
    IF k.equip IS NULL AND NOT (k.code = ANY (weapons)) THEN PERFORM api_fail(400, 'that does not need mending'); END IF;
    c := item_cond(it.meta);
    IF c >= 100 THEN PERFORM api_fail(409, 'it is as good as new'); END IF;
    IF c <= 0 THEN PERFORM api_fail(409, format('your %s is beyond repair: buy a new one', lower(k.label))); END IF;
    cost := greatest(1, ceil(k.price * (100 - c) / 100.0 * setting_num('wear.repair_share', 0.6)))::bigint;
    IF coalesce((body->>'quote')::boolean, false) THEN
        RETURN jsonb_build_object('slot', s, 'kind', k.code, 'cond', c, 'cost', cost);
    END IF;
    IF money_pay(player, cost, 'repair', NULL) IS NULL THEN PERFORM api_fail(402, format('mending it costs $%s and you do not have that much', cost)); END IF;
    UPDATE inv_items SET meta = coalesce(meta, '{}'::jsonb) || jsonb_build_object('cond', 100) WHERE inventory_id = inv AND slot = s;
    RETURN jsonb_build_object('slot', s, 'kind', k.code, 'cond', 100, 'cost', cost, 'line', format('Your %s is as good as new ($%s).', lower(k.label), cost),
        'cash', (SELECT cash FROM players WHERE id = player), 'bank', (SELECT bank FROM players WHERE id = player));
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_085;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'POST' AND rtrim(path, '/') = '/api/empire/repair' THEN RETURN repair_request(player, body); END IF;
    RETURN empire_request_085(player, method, path, body);
END $$;
REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb), empire_request_085(bigint, text, text, jsonb),
    fight_request(bigint, jsonb), fight_request_084(bigint, jsonb), fight_wear(bigint, text, integer, integer),
    repair_request(bigint, jsonb), inv_json(bigint), inv_json_085(bigint) FROM PUBLIC;
