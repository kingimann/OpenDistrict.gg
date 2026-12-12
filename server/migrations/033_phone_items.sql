-- Phones as inventory items, bought at phone shops (docs/PHONE.md; joins 031's phone to 029's places and 032's
-- inventory).
--
-- * A phone is a thing in the player's inventory (item kinds phone_1 .. phone_4, its weight; meta {phone: id}). It works
--   only while it is on them: dropped, left in a container or sold, its apps do nothing ("not on you").
-- * A phone found on the ground, or bought from a pawn shop, by someone with no phone of their own becomes theirs.
-- * Buying needs room in the pockets; a phone taken in part exchange, stolen or lost leaves the inventory.
-- * Phones are bought and repaired at a phone shop (029's venues of kind 'phone', in reach and open), no longer at any
--   shop building.

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort)
SELECT 'phone_' || m.tier, m.name, 'phone' || m.tier, m.weight_g, 1, NULL, 0, 0, m.price, 60 + m.tier FROM phone_models m;

-- Whether a phone is on the player (in their own inventory, carried or worn).
CREATE FUNCTION phone_on_me(player bigint, phone bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM inv_items i JOIN inventories v ON v.id = i.inventory_id
                   WHERE v.player_id = player AND i.kind LIKE 'phone\_%' AND i.meta->>'phone' = phone::text)
$$;

-- Put a phone in the player's pockets (the first free slot), or refuse: no room, or too heavy.
CREATE FUNCTION phone_item_give(player bigint, ph player_phones) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); inv inventories; s integer;
BEGIN
    IF phone_on_me(player, ph.id) THEN
        RETURN;
    END IF;
    SELECT * INTO inv FROM inventories WHERE id = mine;
    SELECT g INTO s FROM generate_series(0, inv_slots(inv) - 1) g
    WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = mine AND i.slot = g) ORDER BY g LIMIT 1;
    IF s IS NULL THEN
        PERFORM api_fail(409, 'no room in your pockets for a phone: make some first');
    END IF;
    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, 'phone_' || ph.tier, 1, jsonb_build_object('phone', ph.id));
    PERFORM inv_check(mine);
END $$;

-- The phone's item leaves the world (part exchange, stolen, lost).
CREATE FUNCTION phone_item_remove(phone bigint) RETURNS void LANGUAGE sql AS $$
    DELETE FROM inv_items WHERE kind LIKE 'phone\_%' AND meta->>'phone' = phone::text
$$;

-- 031's phone_settle, and: a player with no phone of their own who carries someone else's makes it theirs.
ALTER FUNCTION phone_settle(bigint) RENAME TO phone_settle_031;
CREATE FUNCTION phone_settle(player bigint) RETURNS player_phones
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle_031(player); found bigint;
BEGIN
    IF ph.id IS NOT NULL THEN
        RETURN ph;
    END IF;
    SELECT (i.meta->>'phone')::bigint INTO found FROM inv_items i JOIN inventories v ON v.id = i.inventory_id
    JOIN player_phones p ON p.id = (i.meta->>'phone')::bigint
    WHERE v.player_id = player AND i.kind LIKE 'phone\_%' AND p.player_id <> player AND p.state IN ('held', 'broken')
    ORDER BY i.slot LIMIT 1;
    IF found IS NULL THEN
        RETURN ph;
    END IF;
    UPDATE player_phones SET player_id = player, charging_since = NULL, charging_at = NULL WHERE id = found;
    RETURN phone_settle_031(player);
END $$;

-- 031's phone_json, with 'away' when the phone is not on the player (no apps then).
CREATE OR REPLACE FUNCTION phone_json(ph player_phones) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN ph.id IS NULL THEN NULL ELSE jsonb_build_object('id', ph.id, 'tier', ph.tier, 'code', m.code, 'name', m.name,
        'number', ph.number, 'state', CASE WHEN ph.state = 'held' AND NOT phone_on_me(ph.player_id, ph.id) THEN 'away' ELSE ph.state END,
        'battery', round(ph.battery::numeric, 1)::double precision,
        'charging', ph.charging_since IS NOT NULL, 'condition', ph.condition,
        'apps', to_jsonb(CASE WHEN ph.state = 'held' AND ph.battery > 0 AND phone_on_me(ph.player_id, ph.id) THEN m.apps ELSE ARRAY[]::text[] END),
        'unread', (SELECT count(*) FROM phone_texts t WHERE t.player_id = ph.player_id AND NOT t.mine AND t.read_at IS NULL)) END
    FROM phone_models m WHERE m.tier = ph.tier
$$;

-- The phone in hand must be on the player for anything but looking at its state.
CREATE FUNCTION phone_need_on_me(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player);
BEGIN
    IF ph.id IS NOT NULL AND NOT phone_on_me(player, ph.id) THEN
        PERFORM api_fail(409, 'your phone is not on you: it is not in your pockets');
    END IF;
END $$;

-- Phone shops (029): buying and repairs at a phone shop in reach and open. Charging (cats NULL) as in 031.
ALTER FUNCTION phone_at(bigint, bigint, text[]) RENAME TO phone_at_031;
CREATE FUNCTION phone_at(player bigint, prop bigint, cats text[]) RETURNS properties
LANGUAGE plpgsql AS $$
DECLARE q venues; k venue_kinds; here geometry := travel_position(player); p properties;
BEGIN
    IF cats IS NULL THEN
        RETURN phone_at_031(player, prop, cats);
    END IF;
    SELECT * INTO q FROM venues v WHERE v.kind = 'phone' AND here IS NOT NULL AND v.place && ST_Expand(here, 0.002)
      AND ST_DWithin(v.place::geography, here::geography, setting_num('places.reach_m', 40))
    ORDER BY v.place <-> here LIMIT 1;
    IF q.id IS NULL THEN
        PERFORM api_fail(403, 'go to a phone shop first (find one with the places button)');
    END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = 'phone';
    IF NOT place_open(k, q.place) THEN
        PERFORM api_fail(409, format('the phone shop is closed: open %s:00 to %s:00', k.opens, k.closes % 24));
    END IF;
    SELECT * INTO p FROM properties WHERE id = q.property_id;
    RETURN p;
END $$;

-- Buying: a phone left somewhere is given up (no part exchange for it); the old one's item goes; the new one goes in
-- the pockets (or nothing is bought).
ALTER FUNCTION phone_buy(bigint, jsonb) RENAME TO phone_buy_031;
CREATE FUNCTION phone_buy(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE old player_phones := phone_settle(player); r jsonb; ph player_phones;
BEGIN
    IF old.id IS NOT NULL AND old.state = 'held' AND NOT phone_on_me(player, old.id) THEN
        UPDATE player_phones SET state = 'lost', gone_at = now(), gone_why = 'You left it somewhere.', charging_since = NULL WHERE id = old.id;
        PERFORM phone_item_remove(old.id);
    END IF;
    r := phone_buy_031(player, body);
    IF old.id IS NOT NULL THEN
        PERFORM phone_item_remove(old.id);
    END IF;
    SELECT * INTO ph FROM player_phones WHERE id = (r->'phone'->>'id')::bigint;
    PERFORM phone_item_give(player, ph);
    RETURN r || jsonb_build_object('phone', phone_json(ph));
END $$;

-- Stolen or lost: the item goes too.
ALTER FUNCTION phone_knock(bigint, text) RENAME TO phone_knock_031;
CREATE FUNCTION phone_knock(player bigint, what text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); line text;
BEGIN
    IF ph.id IS NULL OR NOT phone_on_me(player, ph.id) THEN
        RETURN NULL;   -- not on them: nothing to drop or take
    END IF;
    line := phone_knock_031(player, what);
    IF (SELECT state FROM player_phones WHERE id = ph.id) IN ('stolen', 'lost') THEN
        PERFORM phone_item_remove(ph.id);
    END IF;
    RETURN line;
END $$;

-- Using it, charging it, getting it repaired: it must be on you.
ALTER FUNCTION phone_app(bigint, jsonb) RENAME TO phone_app_031;
CREATE FUNCTION phone_app(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM phone_need_on_me(player);
    RETURN phone_app_031(player, body);
END $$;
ALTER FUNCTION phone_charge(bigint, jsonb) RENAME TO phone_charge_031;
CREATE FUNCTION phone_charge(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM phone_need_on_me(player);
    RETURN phone_charge_031(player, body);
END $$;
ALTER FUNCTION phone_repair(bigint, jsonb) RENAME TO phone_repair_031;
CREATE FUNCTION phone_repair(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM phone_need_on_me(player);
    RETURN phone_repair_031(player, body);
END $$;

-- A phone shop's "look around" (029 said phones were coming).
ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_032;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := places_use_032(player, body);
BEGIN
    IF body->>'action' = 'look' AND (SELECT v.kind FROM venues v WHERE v.id = (body->>'place')::bigint) = 'phone' THEN
        r := r || jsonb_build_object('line', 'Phones behind glass, from flip phones up. Open your phone (or the phone button) to buy one here.');
    END IF;
    RETURN r;
END $$;

-- Phones bought before this: into their owners' pockets where there is room.
DO $$
DECLARE ph player_phones;
BEGIN
    FOR ph IN SELECT * FROM player_phones WHERE state IN ('held', 'broken') LOOP
        BEGIN
            PERFORM phone_item_give(ph.player_id, ph);
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- no room: it shows as not on them until they make some and buy again
        END;
    END LOOP;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'phone\_%' OR p.proname LIKE 'places\_%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
