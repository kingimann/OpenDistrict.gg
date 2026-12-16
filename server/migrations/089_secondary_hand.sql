-- A second weapon (owner, 2026-12-16: "for hands allow user to carry two weapons", "primary and secondary").
--
-- The hands slot (-6) is the primary; slot -7 is the secondary and takes anything held in the hands. The zombie and
-- extraction scenes switch between the two with X. Only the primary's bag (a duffel) gives room in the grid
-- (inv_sections still reads slots -6 to -1), so a second duffel is only carried.
--
-- Also fixed: a thing that is not worn at all (a bandage) gave NULL here, which inv_move took as fitting, so it could
-- be put in any worn place. Now it is false.

CREATE OR REPLACE FUNCTION inv_fits(inv inventories, slot integer, kind text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN slot >= 0 THEN
                    CASE WHEN inv.kind = 'player' THEN EXISTS (SELECT 1 FROM inv_sections(inv.id) q WHERE slot >= q.off AND slot < q.off + q.cols * q.nrows)
                         ELSE slot < inv_slots(inv) END
                WHEN slot = -7 THEN inv.kind = 'player' AND coalesce((SELECT k.equip FROM item_kinds k WHERE k.code = kind) = 'hands', false)
                ELSE inv.kind = 'player' AND coalesce(inv_equip_slot((SELECT k.equip FROM item_kinds k WHERE k.code = kind)) = slot, false) END
$$;

-- "Wear" on something held in the hands: the secondary when the primary is taken and the secondary is free (else as
-- before: it swaps into the primary). Taking off what is in either hand finds a place its size fits (the old way
-- took the first free cell, so a 2-wide pistol failed when that cell had a neighbour), turned if it only fits so.
ALTER FUNCTION inv_use(bigint, jsonb) RENAME TO inv_use_089;
CREATE FUNCTION inv_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); s integer; it inv_items; d record; at integer; turned boolean := false;
BEGIN
    BEGIN s := (body->>'slot')::int; EXCEPTION WHEN OTHERS THEN RETURN inv_use_089(player, body); END;
    IF s IS NOT NULL AND s >= 0 THEN
        SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s;
        IF it.kind IS NOT NULL AND (SELECT k.equip FROM item_kinds k WHERE k.code = it.kind) = 'hands'
           AND EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = mine AND slot = -6)
           AND NOT EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = mine AND slot = -7) THEN
            RETURN inv_move(player, jsonb_build_object('from', jsonb_build_object('inv', 'me', 'slot', s),
                'to', jsonb_build_object('inv', 'me', 'slot', -7), 'qty', it.qty));
        END IF;
    ELSIF s IN (-6, -7) THEN
        SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s;
        IF it.kind IS NOT NULL THEN
            SELECT * INTO d FROM inv_dims(it.kind, it.meta);
            at := inv_place(mine, d.w, d.h, NULL);
            IF at IS NULL AND d.w <> d.h THEN at := inv_place(mine, d.h, d.w, NULL); turned := at IS NOT NULL; END IF;
            IF at IS NULL THEN PERFORM api_fail(409, 'no room to take it off'); END IF;
            RETURN inv_move(player, jsonb_build_object('from', jsonb_build_object('inv', 'me', 'slot', s),
                'to', jsonb_build_object('inv', 'me', 'slot', at), 'qty', it.qty)
                || CASE WHEN turned THEN jsonb_build_object('rot', NOT coalesce((it.meta->>'rot')::boolean, false)) ELSE '{}'::jsonb END);
        END IF;
    END IF;
    RETURN inv_use_089(player, body);
END $$;
