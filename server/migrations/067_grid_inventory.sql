-- A grid inventory (owner: "i want inventory to be rob run style, functionalty wise, where one item can take up multiple
-- slots, keep the style you have but add that functionality / i want each clothes to have inventory slots").
--
-- * Every kind of thing has a size in cells (item_kinds.w × h): most things 1×1, a laptop 2×1, a folded jacket 2×1, a
--   backpack 2×2 or 2×3. A thing can be turned (inv_items.meta.rot), which swaps its width and height.
-- * A player's inventory is made of sections, each its own grid: the pockets everyone has (inv.pocket_cols ×
--   inv.pocket_rows, 6×1: the hotbar), and one for each worn thing with room (item_kinds.grid_cols × grid_rows): a
--   hoodie 2×1, a work jacket 2×2, jeans 2×1, cargo trousers 2×2, a small backpack 3×2, a large one 4×3, a duffel 5×2.
--   Cells are numbered so that a section's numbers never change when another is put on or taken off: the pockets are
--   0.., and the section of what is worn in equipment slot -n starts at 100·n (a jacket's cells are 200..). A thing's
--   slot is its top-left cell.
-- * A trigger checks every placement in a player's grid: inside a section, and not over anything else. Moves the player
--   makes (inv_move) must fit exactly where they are dropped. Anything else that puts a thing in a player's pockets
--   (taking all, a gift, money, a phone bought) is moved to the first place it fits, or refused when there is none.
-- * Containers (a store's shelves, the ground, a robbed person's pockets) stay simple: one thing to a cell.
-- * What is in a section has to be taken out before the thing that gives it is taken off (inv_check).

ALTER TABLE item_kinds
    ADD COLUMN w smallint NOT NULL DEFAULT 1 CHECK (w BETWEEN 1 AND 6),
    ADD COLUMN h smallint NOT NULL DEFAULT 1 CHECK (h BETWEEN 1 AND 6),
    ADD COLUMN grid_cols smallint NOT NULL DEFAULT 0 CHECK (grid_cols BETWEEN 0 AND 10),
    ADD COLUMN grid_rows smallint NOT NULL DEFAULT 0 CHECK (grid_rows BETWEEN 0 AND 9);

UPDATE item_kinds SET w = 2, h = 1 WHERE code IN ('hoodie', 'jacket', 'jeans', 'cargo_pants', 'sneakers', 'laptop', 'dumbbells');
UPDATE item_kinds SET w = 1, h = 2 WHERE code IN ('study_books');
UPDATE item_kinds SET w = 2, h = 2 WHERE code IN ('small_backpack');
UPDATE item_kinds SET w = 2, h = 3 WHERE code IN ('large_backpack');
UPDATE item_kinds SET w = 3, h = 2 WHERE code IN ('duffel');
UPDATE item_kinds SET grid_cols = 2, grid_rows = 1 WHERE code IN ('hoodie', 'jeans');
UPDATE item_kinds SET grid_cols = 2, grid_rows = 2 WHERE code IN ('jacket', 'cargo_pants');
UPDATE item_kinds SET grid_cols = 3, grid_rows = 2 WHERE code = 'small_backpack';
UPDATE item_kinds SET grid_cols = 4, grid_rows = 3 WHERE code = 'large_backpack';
UPDATE item_kinds SET grid_cols = 5, grid_rows = 2 WHERE code = 'duffel';
-- the number of pockets follows the grid (what the inventory said before)
UPDATE item_kinds SET pockets = grid_cols * grid_rows WHERE pockets <> grid_cols * grid_rows;

INSERT INTO settings (key, value) VALUES
    ('inv.pocket_cols', '6'),     -- the pockets everyone has: this many across
    ('inv.pocket_rows', '1')      -- and this many down
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------- the grid

-- The sections of a player's inventory: where each starts, its size, and what gives it.
CREATE FUNCTION inv_sections(inv_id bigint) RETURNS TABLE (off integer, cols integer, nrows integer, equip text, label text)
LANGUAGE sql STABLE AS $$
    SELECT 0, setting_num('inv.pocket_cols', 6)::int, setting_num('inv.pocket_rows', 1)::int, NULL::text, 'Pockets'::text
    UNION ALL
    SELECT -100 * i.slot, k.grid_cols::int, k.grid_rows::int, k.equip, k.label
    FROM inv_items i JOIN item_kinds k ON k.code = i.kind
    WHERE i.inventory_id = inv_id AND i.slot BETWEEN -6 AND -1 AND k.grid_cols > 0 AND k.grid_rows > 0
    ORDER BY 1
$$;

-- A thing's size: its kind's, turned if it is turned.
CREATE FUNCTION inv_dims(kind text, meta jsonb, OUT w integer, OUT h integer)
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN coalesce((meta->>'rot')::boolean, false) THEN k.h ELSE k.w END,
           CASE WHEN coalesce((meta->>'rot')::boolean, false) THEN k.w ELSE k.h END
    FROM item_kinds k WHERE k.code = kind
$$;

-- Whether a w×h thing fits with its top-left at cell s: inside one section, and over nothing else (but the thing whose
-- slot is ign, which is the one being moved).
CREATE FUNCTION inv_fit(inv_id bigint, s integer, w integer, h integer, ign integer) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE x record; c integer; r integer; o record; oc integer; orr integer; ow integer; oh integer;
BEGIN
    IF s IS NULL OR s < 0 THEN RETURN false; END IF;
    SELECT * INTO x FROM inv_sections(inv_id) q WHERE s >= q.off AND s < q.off + q.cols * q.nrows;
    IF x.off IS NULL THEN RETURN false; END IF;
    c := (s - x.off) % x.cols; r := (s - x.off) / x.cols;
    IF c + w > x.cols OR r + h > x.nrows THEN RETURN false; END IF;
    FOR o IN SELECT i.slot, i.kind, i.meta FROM inv_items i
             WHERE i.inventory_id = inv_id AND i.slot >= x.off AND i.slot < x.off + x.cols * x.nrows
               AND i.slot IS DISTINCT FROM ign LOOP
        SELECT d.w, d.h INTO ow, oh FROM inv_dims(o.kind, o.meta) d;
        oc := (o.slot - x.off) % x.cols; orr := (o.slot - x.off) / x.cols;
        IF c < oc + ow AND oc < c + w AND r < orr + oh AND orr < r + h THEN RETURN false; END IF;
    END LOOP;
    RETURN true;
END $$;

-- The first place a w×h thing fits (the pockets first, then each section in turn), or from the back; NULL when none.
CREATE FUNCTION inv_place(inv_id bigint, w integer, h integer, ign integer, from_back boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE x record; s integer;
BEGIN
    FOR x IN SELECT * FROM inv_sections(inv_id) q
             ORDER BY CASE WHEN from_back THEN -q.off ELSE q.off END LOOP
        FOR s IN SELECT g FROM generate_series(x.off, x.off + x.cols * x.nrows - 1) g
                 ORDER BY CASE WHEN from_back THEN -g ELSE g END LOOP
            IF inv_fit(inv_id, s, w, h, ign) THEN RETURN s; END IF;
        END LOOP;
    END LOOP;
    RETURN NULL;
END $$;

-- How many 1×1 cells are free.
CREATE FUNCTION inv_free_cells(inv_id bigint) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE x record; n integer := 0; s integer;
BEGIN
    FOR x IN SELECT * FROM inv_sections(inv_id) LOOP
        FOR s IN SELECT g FROM generate_series(x.off, x.off + x.cols * x.nrows - 1) g LOOP
            IF inv_fit(inv_id, s, 1, 1, NULL) THEN n := n + 1; END IF;
        END LOOP;
    END LOOP;
    RETURN n;
END $$;

-- The size of a player's inventory is its number of cells.
CREATE OR REPLACE FUNCTION inv_slots(inv inventories) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN inv.kind <> 'player' THEN inv.slots ELSE
        (SELECT sum(q.cols * q.nrows)::int FROM inv_sections(inv.id) q) END
$$;

-- Whether a thing can go in a slot at all (its size and what is there are checked by the trigger).
CREATE OR REPLACE FUNCTION inv_fits(inv inventories, slot integer, kind text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN slot >= 0 THEN
                    CASE WHEN inv.kind = 'player' THEN EXISTS (SELECT 1 FROM inv_sections(inv.id) q WHERE slot >= q.off AND slot < q.off + q.cols * q.nrows)
                         ELSE slot < inv_slots(inv) END
                ELSE inv.kind = 'player' AND inv_equip_slot((SELECT k.equip FROM item_kinds k WHERE k.code = kind)) = slot END
$$;

-- Every placement in a player's grid: inside a section and over nothing else. Exact for the player's own moves
-- (openwar.inv_exact), otherwise moved to the first place it fits.
CREATE FUNCTION inv_grid_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE w integer; h integer; ign integer; skip text := coalesce(current_setting('openwar.inv_ignore', true), '');
BEGIN
    IF NEW.slot < 0 OR coalesce(current_setting('openwar.inv_skip', true), '') = '1' THEN RETURN NEW; END IF;
    IF (SELECT kind FROM inventories WHERE id = NEW.inventory_id) IS DISTINCT FROM 'player' THEN RETURN NEW; END IF;
    SELECT d.w, d.h INTO w, h FROM inv_dims(NEW.kind, NEW.meta) d;
    IF TG_OP = 'UPDATE' AND OLD.inventory_id = NEW.inventory_id THEN
        ign := OLD.slot;
    ELSIF skip <> '' AND split_part(skip, ':', 1) = NEW.inventory_id::text THEN
        ign := split_part(skip, ':', 2)::int;   -- the thing being moved (the whole of it) is still where it was
    END IF;
    IF inv_fit(NEW.inventory_id, NEW.slot, w, h, ign) THEN RETURN NEW; END IF;
    IF coalesce(current_setting('openwar.inv_exact', true), '') = '1' THEN
        PERFORM api_fail(409, 'it does not fit there');
    END IF;
    NEW.slot := inv_place(NEW.inventory_id, w, h, ign);
    IF NEW.slot IS NULL AND w <> h THEN
        -- turned, it may fit where it would not
        NEW.slot := inv_place(NEW.inventory_id, h, w, ign);
        IF NEW.slot IS NOT NULL THEN
            NEW.meta := coalesce(NEW.meta, '{}'::jsonb) || jsonb_build_object('rot', NOT coalesce((NEW.meta->>'rot')::boolean, false));
        END IF;
    END IF;
    IF NEW.slot IS NULL THEN PERFORM api_fail(409, 'no room: your pockets are full'); END IF;
    RETURN NEW;
END $$;

-- ---------------------------------------------------------------- what is there now: into the grid

-- Put each player's things (not what they wear) into the new grid, biggest first. What does not fit goes on the
-- ground where they are (or, if they have never started, stays out of the grid for them to sort, on their next move).
CREATE FUNCTION inv_grid_repack(inv_id bigint) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE it record; s integer; n integer := 0; d record; here geometry; g inventories; gs integer := 0;
BEGIN
    UPDATE inv_items SET slot = -10000 - slot WHERE inventory_id = inv_id AND slot >= 0;
    FOR it IN SELECT i.slot, i.kind, i.meta FROM inv_items i JOIN item_kinds k ON k.code = i.kind
              WHERE i.inventory_id = inv_id AND i.slot <= -10000 ORDER BY k.w * k.h DESC, i.slot DESC LOOP
        SELECT x.w, x.h INTO d FROM inv_dims(it.kind, it.meta) x;
        s := inv_place(inv_id, d.w, d.h, NULL);
        IF s IS NULL AND d.w <> d.h THEN
            s := inv_place(inv_id, d.h, d.w, NULL);
            IF s IS NOT NULL THEN
                UPDATE inv_items SET meta = meta || jsonb_build_object('rot', NOT coalesce((meta->>'rot')::boolean, false))
                WHERE inventory_id = inv_id AND slot = it.slot;
            END IF;
        END IF;
        IF s IS NOT NULL THEN
            UPDATE inv_items SET slot = s WHERE inventory_id = inv_id AND slot = it.slot;
        ELSE
            IF g.id IS NULL THEN
                here := travel_position((SELECT player_id FROM inventories WHERE id = inv_id));
                IF here IS NULL THEN CONTINUE; END IF;
                INSERT INTO inventories (kind, label, place, slots, expires_at)
                VALUES ('ground', 'On the ground', here, 24, now() + make_interval(mins => setting_num('inv.ground_minutes', 30)::int))
                RETURNING * INTO g;
            END IF;
            UPDATE inv_items SET inventory_id = g.id, slot = gs WHERE inventory_id = inv_id AND slot = it.slot;
            gs := gs + 1; n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

DO $$
DECLARE i bigint;
BEGIN
    FOR i IN SELECT id FROM inventories WHERE kind = 'player' AND EXISTS (SELECT 1 FROM inv_items x WHERE x.inventory_id = inventories.id AND x.slot >= 0) LOOP
        PERFORM inv_grid_repack(i);
    END LOOP;
END $$;

CREATE TRIGGER inv_items_grid BEFORE INSERT OR UPDATE OF slot, inventory_id, meta ON inv_items
    FOR EACH ROW EXECUTE FUNCTION inv_grid_guard();

-- ---------------------------------------------------------------- taking things off; moving

-- What is in a section has to come out before what gives it is taken off; and the weight.
CREATE OR REPLACE FUNCTION inv_check(inv_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE inv inventories; it record; d record;
BEGIN
    SELECT * INTO inv FROM inventories WHERE id = inv_id;
    IF inv.kind = 'player' THEN
        FOR it IN SELECT slot, kind, meta FROM inv_items WHERE inventory_id = inv.id AND slot >= 0 LOOP
            SELECT x.w, x.h INTO d FROM inv_dims(it.kind, it.meta) x;
            IF NOT EXISTS (SELECT 1 FROM inv_sections(inv.id) q WHERE it.slot >= q.off AND it.slot < q.off + q.cols * q.nrows
                             AND (it.slot - q.off) % q.cols + d.w <= q.cols AND (it.slot - q.off) / q.cols + d.h <= q.nrows) THEN
                PERFORM api_fail(409, 'empty it first: there are things in it');
            END IF;
        END LOOP;
    ELSIF EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = inv.id AND slot >= inv_slots(inv)) THEN
        PERFORM api_fail(409, 'empty the bag first: there are things in it');
    END IF;
    IF inv_weight(inv.id) > inv_carry(inv) THEN
        PERFORM api_fail(409, 'too heavy: you cannot carry that much');
    END IF;
END $$;

-- The player's own moves land exactly where they are dropped, and may turn the thing ("rot": true or false).
ALTER FUNCTION inv_move(bigint, jsonb) RENAME TO inv_move_067;
CREATE FUNCTION inv_move(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); fa bigint; ta bigint; fs integer; ts integer; it inv_items; r jsonb; rot boolean; n integer;
BEGIN
    BEGIN
        fa := CASE WHEN body->'from'->>'inv' = 'me' THEN mine ELSE (body->'from'->>'inv')::bigint END;
        ta := CASE WHEN body->'to'->>'inv' = 'me' THEN mine ELSE (body->'to'->>'inv')::bigint END;
        fs := (body->'from'->>'slot')::int;
        ts := (body->'to'->>'slot')::int;
        rot := (body->>'rot')::boolean;
    EXCEPTION WHEN OTHERS THEN
        RETURN inv_move_067(player, body);   -- it answers what is wrong with the request
    END;
    SELECT * INTO it FROM inv_items WHERE inventory_id = fa AND slot = fs;
    IF it.kind IS NOT NULL AND rot IS NOT NULL AND rot <> coalesce((it.meta->>'rot')::boolean, false) THEN
        -- turned in place
        IF fa = ta AND fs = ts THEN
            PERFORM set_config('openwar.inv_exact', '1', true);
            UPDATE inv_items SET meta = meta || jsonb_build_object('rot', rot) WHERE inventory_id = fa AND slot = fs;
            PERFORM set_config('openwar.inv_exact', '', true);
            RETURN inv_view(player, NULL, NULL);
        END IF;
        -- turned on the way: what lands is turned (checked where it lands); what stays behind is not
        PERFORM set_config('openwar.inv_skip', '1', true);
        UPDATE inv_items SET meta = meta || jsonb_build_object('rot', rot) WHERE inventory_id = fa AND slot = fs;
        PERFORM set_config('openwar.inv_skip', '', true);
    END IF;
    PERFORM set_config('openwar.inv_exact', '1', true);
    IF it.kind IS NOT NULL AND (body->>'qty' IS NULL OR (body->>'qty')::int >= it.qty) THEN
        PERFORM set_config('openwar.inv_ignore', fa || ':' || fs, true);
    END IF;
    r := inv_move_067(player, body);
    PERFORM set_config('openwar.inv_exact', '', true);
    PERFORM set_config('openwar.inv_ignore', '', true);
    IF it.kind IS NOT NULL AND rot IS NOT NULL THEN
        PERFORM set_config('openwar.inv_skip', '1', true);
        UPDATE inv_items SET meta = it.meta WHERE inventory_id = fa AND slot = fs AND kind = it.kind AND meta IS DISTINCT FROM it.meta;
        GET DIAGNOSTICS n = ROW_COUNT;
        PERFORM set_config('openwar.inv_skip', '', true);
        IF n > 0 THEN r := inv_view(player, CASE WHEN fa = mine THEN ta ELSE fa END, r->>'line'); END IF;
    END IF;
    RETURN r;
END $$;

-- ---------------------------------------------------------------- money in the grid (040)

CREATE OR REPLACE FUNCTION cash_room(player bigint, k text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE mine bigint; cap bigint := setting_num('cash.stack_max', 25000);
BEGIN
    mine := inv_player(player);
    RETURN coalesce((SELECT sum(cap - qty) FROM inv_items WHERE inventory_id = mine AND kind = k AND slot >= 0 AND qty < cap), 0)
        + inv_free_cells(mine) * cap;
END $$;

CREATE OR REPLACE FUNCTION cash_put(player bigint, k text, amount bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE mine bigint; cap bigint := setting_num('cash.stack_max', 25000); left_over bigint := amount; it record; room bigint; s integer;
BEGIN
    IF amount <= 0 THEN
        RETURN 0;
    END IF;
    mine := inv_player(player);
    FOR it IN SELECT slot, qty FROM inv_items WHERE inventory_id = mine AND kind = k AND slot >= 0 AND qty < cap ORDER BY qty DESC, slot LOOP
        room := least(cap - it.qty, left_over);
        UPDATE inv_items SET qty = qty + room WHERE inventory_id = mine AND slot = it.slot;
        left_over := left_over - room;
        EXIT WHEN left_over = 0;
    END LOOP;
    WHILE left_over > 0 LOOP
        s := inv_place(mine, 1, 1, NULL, true);   -- from the back: the hotbar's first cells stay free
        EXIT WHEN s IS NULL;
        INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (mine, s, k, least(cap, left_over));
        left_over := left_over - least(cap, left_over);
    END LOOP;
    RETURN left_over;
END $$;

-- ---------------------------------------------------------------- the screen

-- A player's inventory says its sections; each thing says its size and whether it is turned.
ALTER FUNCTION inv_json(bigint) RENAME TO inv_json_067;
CREATE FUNCTION inv_json(inv_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := inv_json_067(inv_id); k text;
BEGIN
    IF r IS NULL THEN RETURN r; END IF;
    k := r->>'kind';
    RETURN r || jsonb_build_object(
        'sections', CASE WHEN k = 'player' THEN
            (SELECT coalesce(jsonb_agg(jsonb_build_object('offset', q.off, 'cols', q.cols, 'rows', q.nrows, 'equip', q.equip, 'label', q.label) ORDER BY q.off), '[]'::jsonb)
             FROM inv_sections(inv_id) q)
            ELSE jsonb_build_array(jsonb_build_object('offset', 0, 'cols', 6, 'rows', greatest(1, ceil((r->>'slots')::numeric / 6))::int,
                                                      'equip', NULL, 'label', r->>'label')) END,
        'items', coalesce((SELECT jsonb_agg(e || jsonb_build_object(
                    'w', d.w, 'h', d.h,   -- (a container shows each thing in one cell; this is its size in a player's grid)
                    'rot', coalesce((i.meta->>'rot')::boolean, false)) ORDER BY (e->>'slot')::int)
                FROM jsonb_array_elements(r->'items') e
                JOIN inv_items i ON i.inventory_id = inv_id AND i.slot = (e->>'slot')::int
                CROSS JOIN LATERAL inv_dims(i.kind, i.meta) d), '[]'::jsonb));
END $$;

-- 033's phone_item_give, on the grid: the phone goes to the first place it fits.
CREATE OR REPLACE FUNCTION phone_item_give(player bigint, ph player_phones) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); d record; s integer;
BEGIN
    IF phone_on_me(player, ph.id) THEN
        RETURN;
    END IF;
    SELECT * INTO d FROM inv_dims('phone_' || ph.tier, '{}'::jsonb);
    s := inv_place(mine, d.w, d.h, NULL);
    IF s IS NULL THEN
        PERFORM api_fail(409, 'no room in your pockets for a phone: make some first');
    END IF;
    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, 'phone_' || ph.tier, 1, jsonb_build_object('phone', ph.id));
    PERFORM inv_check(mine);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND p.proname IN
                   ('inv_sections', 'inv_dims', 'inv_fit', 'inv_place', 'inv_free_cells', 'inv_slots', 'inv_fits', 'inv_grid_guard',
                    'inv_grid_repack', 'inv_check', 'inv_move', 'inv_move_067', 'cash_room', 'cash_put', 'inv_json', 'inv_json_067', 'phone_item_give') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
