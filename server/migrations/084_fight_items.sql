-- 084: items in a fight are the player's own (owner, 2026-12-16: "i want items to be inventory"). Fighting as
-- themselves, a player's usable things in the battle are what is in their pockets, and using one in the fight uses it
-- up for good: POST /api/empire/fight {action: "use", fight, code} takes one of that kind from the pockets. Only during
-- one of the player's own open fights (082), only food, drink and first aid (item_kinds.use eat, drink or heal), and
-- only what they carry. The battle's effect is worked out by the fight (client/data/combat.json), not the game's
-- vitals: the bandage heals the fighter, not the player's health on the map.
--
--   {action: "use", fight, code} -> {code, left}; a start answers pockets: true (the page then uses the pockets)

CREATE OR REPLACE FUNCTION fight_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE f fights; k item_kinds; inv bigint; it inv_items; left_n bigint;
BEGIN
    BEGIN
        SELECT * INTO f FROM fights WHERE id = (body->>'fight')::bigint AND player_id = player;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which fight?');
    END;
    IF f.id IS NULL THEN PERFORM api_fail(404, 'no such fight'); END IF;
    IF f.status <> 'open' THEN PERFORM api_fail(409, 'that fight is over'); END IF;
    SELECT * INTO k FROM item_kinds WHERE code = body->>'code';
    IF k.code IS NULL OR coalesce(k.use, '') NOT IN ('eat', 'drink', 'heal') THEN PERFORM api_fail(400, 'that is no use in a fight'); END IF;
    inv := inv_player(player);
    -- the smallest stack first, so a full stack stays whole
    SELECT * INTO it FROM inv_items WHERE inventory_id = inv AND kind = k.code AND slot >= 0 ORDER BY qty, slot LIMIT 1 FOR UPDATE;
    IF it.kind IS NULL THEN PERFORM api_fail(409, format('you have no %s on you', lower(k.label))); END IF;
    IF it.qty > 1 THEN
        UPDATE inv_items SET qty = qty - 1 WHERE inventory_id = inv AND slot = it.slot;
    ELSE
        DELETE FROM inv_items WHERE inventory_id = inv AND slot = it.slot;
    END IF;
    SELECT coalesce(sum(qty), 0) INTO left_n FROM inv_items WHERE inventory_id = inv AND kind = k.code AND slot >= 0;
    RETURN jsonb_build_object('code', k.code, 'left', left_n);
END $$;

ALTER FUNCTION fight_request(bigint, jsonb) RENAME TO fight_request_082;
CREATE FUNCTION fight_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF body->>'action' = 'use' THEN RETURN fight_use(player, body); END IF;
    -- a fight started here uses the real pockets: the page uses them only when the server says so
    IF body->>'action' = 'start' THEN RETURN fight_request_082(player, body) || jsonb_build_object('pockets', true); END IF;
    RETURN fight_request_082(player, body);
END $$;
REVOKE EXECUTE ON FUNCTION fight_request(bigint, jsonb), fight_request_082(bigint, jsonb), fight_use(bigint, jsonb) FROM PUBLIC;
