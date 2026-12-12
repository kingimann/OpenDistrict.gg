-- Physical cash (owner, 2026-12-12: "i want cash to be physically in the inventory same with dirty cash"; "the player
-- can stack it up 25k"). Cash on hand is banknotes in your pockets: stacks of clean cash and, apart, dirty cash (crime
-- money), each stack up to $25,000 a slot and weighing by the dollar. The bank stays a number.
--
-- players.cash stays the one number for clean cash on hand (every price, wage and fine in the game already moves it)
-- and players.dirty_cash is new; triggers keep them and the stacks in the pockets the same both ways:
--   * the number changes (a purchase, a wage, a fine): stacks are added (topping up the fullest first, then free
--     slots) or taken away (the smallest first); clean cash that does not fit goes to the bank;
--   * stacks move (dropped, taken from the ground, robbed off you): the numbers follow.
-- Crime pays dirty cash; an arrest takes it; the bank will not take it (laundering comes later); stores do not buy
-- money. Property income goes to the bank; buying property takes cash on hand first, then the bank; selling pays into
-- the bank. Every number is a setting.

INSERT INTO settings (key, value) VALUES
    ('cash.stack_max', '25000'),        -- the most in one slot
    ('cash.dollars_per_gram', '100')    -- what money weighs: $25,000 is 250 g (about a $100 bill a gram)
ON CONFLICT (key) DO NOTHING;

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort) VALUES
    ('cash',       'Cash',       'cash',  0, 25000, NULL, 0, 0, 0, 1),
    ('dirty_cash', 'Dirty cash', 'dirty', 0, 25000, NULL, 0, 0, 0, 2)
ON CONFLICT (code) DO NOTHING;
UPDATE item_kinds SET stack_max = setting_num('cash.stack_max', 25000)::int WHERE code IN ('cash', 'dirty_cash');

ALTER TABLE players ADD COLUMN dirty_cash bigint NOT NULL DEFAULT 0 CHECK (dirty_cash >= 0);

-- Money weighs by the dollar.
ALTER FUNCTION inv_weight(bigint) RENAME TO inv_weight_032;
CREATE FUNCTION inv_weight(inv_id bigint) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT inv_weight_032(inv_id) + coalesce((SELECT ceil(sum(i.qty) / greatest(setting_num('cash.dollars_per_gram', 100), 1))::int
        FROM inv_items i WHERE i.inventory_id = inv_id AND i.kind IN ('cash', 'dirty_cash')), 0)
$$;

-- ---- the stacks

-- While the triggers below move stacks or numbers themselves, the other side does not answer back.
CREATE FUNCTION cash_syncing() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce(current_setting('openwar.cash_sync', true), '') = 'on'
$$;

-- How much more of a kind of money fits in a player's pockets (stacks topped up, free slots).
CREATE FUNCTION cash_room(player bigint, k text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE inv inventories; mine bigint; cap bigint := setting_num('cash.stack_max', 25000); used integer;
BEGIN
    mine := inv_player(player);   -- (made first: a statement cannot see a row it makes itself)
    SELECT * INTO inv FROM inventories WHERE id = mine;
    SELECT count(*) INTO used FROM inv_items WHERE inventory_id = inv.id AND slot >= 0 AND slot < inv_slots(inv);
    RETURN coalesce((SELECT sum(cap - qty) FROM inv_items WHERE inventory_id = inv.id AND kind = k AND slot >= 0 AND qty < cap), 0)
        + greatest(inv_slots(inv) - used, 0) * cap;
END $$;

-- Put an amount of money into a player's pockets; returns what did not fit.
CREATE FUNCTION cash_put(player bigint, k text, amount bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE inv inventories; mine bigint; cap bigint := setting_num('cash.stack_max', 25000); left_over bigint := amount; it record; room bigint; s integer;
BEGIN
    IF amount <= 0 THEN
        RETURN 0;
    END IF;
    mine := inv_player(player);   -- (made first: a statement cannot see a row it makes itself)
    SELECT * INTO inv FROM inventories WHERE id = mine;
    FOR it IN SELECT slot, qty FROM inv_items WHERE inventory_id = inv.id AND kind = k AND slot >= 0 AND qty < cap ORDER BY qty DESC, slot LOOP
        room := least(cap - it.qty, left_over);
        UPDATE inv_items SET qty = qty + room WHERE inventory_id = inv.id AND slot = it.slot;
        left_over := left_over - room;
        EXIT WHEN left_over = 0;
    END LOOP;
    WHILE left_over > 0 LOOP
        SELECT g INTO s FROM generate_series(0, inv_slots(inv) - 1) g
        WHERE NOT EXISTS (SELECT 1 FROM inv_items x WHERE x.inventory_id = inv.id AND x.slot = g) ORDER BY g DESC LIMIT 1;   -- from the back: the hotbar's first slots stay free
        EXIT WHEN s IS NULL;
        INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (inv.id, s, k, least(cap, left_over));
        left_over := left_over - least(cap, left_over);
    END LOOP;
    RETURN left_over;
END $$;

-- Take an amount of money out of a player's pockets (the smallest stacks first); returns what was not there.
CREATE FUNCTION cash_take(player bigint, k text, amount bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); left_over bigint := amount; it record;
BEGIN
    FOR it IN SELECT slot, qty FROM inv_items WHERE inventory_id = mine AND kind = k ORDER BY qty, slot LOOP
        EXIT WHEN left_over <= 0;
        IF it.qty <= left_over THEN
            DELETE FROM inv_items WHERE inventory_id = mine AND slot = it.slot;
            left_over := left_over - it.qty;
        ELSE
            UPDATE inv_items SET qty = qty - left_over WHERE inventory_id = mine AND slot = it.slot;
            left_over := 0;
        END IF;
    END LOOP;
    RETURN greatest(left_over, 0);
END $$;

-- The numbers changed: move stacks to match. (Before the update, so what does not fit can go to the bank.)
CREATE FUNCTION cash_players_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE d bigint; left_over bigint;
BEGIN
    IF cash_syncing() THEN
        RETURN NEW;
    END IF;
    PERFORM set_config('openwar.cash_sync', 'on', true);
    d := NEW.cash - OLD.cash;
    IF d > 0 THEN
        left_over := CASE WHEN coalesce(current_setting('openwar.cash_to_bank', true), '') = 'on' THEN d ELSE cash_put(NEW.id, 'cash', d) END;
        IF left_over > 0 THEN   -- more than the pockets hold (or income): into the bank
            NEW.cash := NEW.cash - left_over;
            NEW.bank := NEW.bank + left_over;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (NEW.id, -left_over, NEW.cash, 'to_bank');
        END IF;
    ELSIF d < 0 THEN
        PERFORM cash_take(NEW.id, 'cash', -d);
    END IF;
    d := NEW.dirty_cash - OLD.dirty_cash;
    IF d > 0 THEN
        NEW.dirty_cash := NEW.dirty_cash - cash_put(NEW.id, 'dirty_cash', d);   -- what cannot be carried is lost
    ELSIF d < 0 THEN
        PERFORM cash_take(NEW.id, 'dirty_cash', -d);
    END IF;
    PERFORM set_config('openwar.cash_sync', 'off', true);
    RETURN NEW;
END $$;
-- (named to run after the other before-update triggers on players, such as the guest cap, which may change the number)
CREATE TRIGGER zz_cash_sync BEFORE UPDATE OF cash, dirty_cash ON players FOR EACH ROW EXECUTE FUNCTION cash_players_sync();

-- A new player's starting cash: into their pockets (after the row exists).
CREATE FUNCTION cash_new_player() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE left_over bigint;
BEGIN
    IF NEW.cash > 0 OR NEW.dirty_cash > 0 THEN
        PERFORM set_config('openwar.cash_sync', 'on', true);
        left_over := cash_put(NEW.id, 'cash', NEW.cash);
        PERFORM cash_put(NEW.id, 'dirty_cash', NEW.dirty_cash);
        IF left_over > 0 THEN
            UPDATE players SET cash = cash - left_over, bank = bank + left_over WHERE id = NEW.id;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (NEW.id, -left_over, NEW.cash - left_over, 'to_bank');
        END IF;
        PERFORM set_config('openwar.cash_sync', 'off', true);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER cash_new_player AFTER INSERT ON players FOR EACH ROW EXECUTE FUNCTION cash_new_player();

-- Stacks moved in or out of a player's pockets: the numbers follow.
CREATE FUNCTION cash_items_sync() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE inv_id bigint; pl bigint;
BEGIN
    IF cash_syncing() THEN
        RETURN NULL;
    END IF;
    FOR inv_id IN SELECT DISTINCT x FROM (VALUES (CASE WHEN TG_OP <> 'INSERT' AND OLD.kind IN ('cash', 'dirty_cash') THEN OLD.inventory_id END),
                                                  (CASE WHEN TG_OP <> 'DELETE' AND NEW.kind IN ('cash', 'dirty_cash') THEN NEW.inventory_id END)) v(x)
                  WHERE x IS NOT NULL LOOP
        SELECT player_id INTO pl FROM inventories WHERE id = inv_id AND kind = 'player';
        IF pl IS NOT NULL THEN
            PERFORM set_config('openwar.cash_sync', 'on', true);
            UPDATE players SET cash = coalesce((SELECT sum(qty) FROM inv_items WHERE inventory_id = inv_id AND kind = 'cash'), 0),
                               dirty_cash = coalesce((SELECT sum(qty) FROM inv_items WHERE inventory_id = inv_id AND kind = 'dirty_cash'), 0)
            WHERE id = pl;
            PERFORM set_config('openwar.cash_sync', 'off', true);
        END IF;
    END LOOP;
    RETURN NULL;
END $$;
CREATE TRIGGER cash_items_sync AFTER INSERT OR UPDATE OR DELETE ON inv_items FOR EACH ROW EXECUTE FUNCTION cash_items_sync();

-- Crime money for other code (loot found, a stolen car sold): returns what could not be carried.
CREATE FUNCTION cash_dirty_add(player bigint, amount bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE before bigint; after bigint;
BEGIN
    SELECT dirty_cash INTO before FROM players WHERE id = player FOR UPDATE;
    UPDATE players SET dirty_cash = dirty_cash + amount WHERE id = player RETURNING dirty_cash INTO after;
    RETURN amount - (after - before);
END $$;

-- ---- the money's ways

-- Paying a big price (a property, an upgrade): cash on hand first, then the bank. Returns cash left, or NULL when
-- the two together are not enough (nothing is taken). The ledger follows cash on hand: it records the cash part, and
-- the bank part in its note.
CREATE FUNCTION money_pay(player bigint, amount bigint, why text, ref bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE p players; from_cash bigint; bal bigint;
BEGIN
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    IF p.cash + p.bank < amount THEN
        RETURN NULL;
    END IF;
    from_cash := least(p.cash, amount);
    UPDATE players SET cash = cash - from_cash, bank = bank - (amount - from_cash) WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
    VALUES (player, -from_cash, bal, why, ref, CASE WHEN amount > from_cash THEN format('$%s from the bank', amount - from_cash) END);
    RETURN bal;
END $$;
-- Money paid in by transfer (a sale): into the bank. Returns cash on hand.
CREATE FUNCTION money_to_bank(player bigint, amount bigint, why text, ref bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE bal bigint;
BEGIN
    UPDATE players SET bank = bank + amount WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note) VALUES (player, 0, bal, why, ref, format('$%s into the bank', amount));
    RETURN bal;
END $$;

-- Rent and other property income: straight to the bank, not into the pockets.
ALTER FUNCTION run_income(integer) RENAME TO run_income_003;
CREATE FUNCTION run_income(max_rows integer) RETURNS TABLE (properties bigint, paid bigint, upkeep bigint)
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('openwar.cash_to_bank', 'on', true);
    RETURN QUERY SELECT * FROM run_income_003(max_rows);
    PERFORM set_config('openwar.cash_to_bank', 'off', true);
END $$;

-- Crime pays dirty cash: what a robbery brought in came as cash; it is dirty.
ALTER FUNCTION street_resolve(bigint, jsonb) RENAME TO street_resolve_039;
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; loot bigint; moved bigint; bal bigint; dirty bigint;
BEGIN
    r := street_resolve_039(player, body);
    loot := coalesce((r->>'loot')::bigint, 0);
    r := r || jsonb_build_object('dirtyCash', (SELECT dirty_cash FROM players WHERE id = player));
    IF loot > 0 THEN
        SELECT least(loot, cash) INTO moved FROM players WHERE id = player FOR UPDATE;
        UPDATE players SET cash = cash - moved WHERE id = player;
        UPDATE players SET dirty_cash = dirty_cash + loot WHERE id = player RETURNING cash, dirty_cash INTO bal, dirty;
        r := r || jsonb_build_object('cash', bal, 'dirtyCash', dirty);
    END IF;
    RETURN r;
END $$;

-- An arrest takes the dirty money found on you: jailed (by any path), or fined.
CREATE FUNCTION cash_confiscate(player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE d bigint;
BEGIN
    SELECT dirty_cash INTO d FROM players WHERE id = player;
    IF d > 0 THEN
        UPDATE players SET dirty_cash = 0 WHERE id = player;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -d, (SELECT cash FROM players WHERE id = player), 'confiscated');
    END IF;
    RETURN coalesce(d, 0);
END $$;
CREATE FUNCTION cash_jailed() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.jailed_until IS NOT NULL AND NEW.jailed_until > now() AND (OLD.jailed_until IS NULL OR OLD.jailed_until <= now()) AND NEW.dirty_cash > 0 THEN
        PERFORM cash_confiscate(NEW.id);
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER cash_jailed AFTER UPDATE OF jailed_until ON players FOR EACH ROW EXECUTE FUNCTION cash_jailed();
ALTER FUNCTION police_arrest(bigint, text) RENAME TO police_arrest_034;
CREATE FUNCTION police_arrest(player bigint, said text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE d bigint := (SELECT dirty_cash FROM players WHERE id = player); line text; took bigint;
BEGIN
    line := police_arrest_034(player, said);
    took := cash_confiscate(player);   -- (a jailing has taken it already)
    IF coalesce(d, 0) > 0 THEN
        line := line || format(' They take the $%s in dirty money you had on you.', d);
    END IF;
    RETURN line;
END $$;

-- The bank: dirty money is not taken (it is not in your cash anyway); a withdrawal must fit in your pockets.
ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_pre_cash;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE amount bigint; room bigint; k text;
BEGIN
    IF body->>'action' = 'withdraw' THEN
        SELECT q.kind INTO k FROM venues q WHERE q.id = (body->>'place')::bigint;
        BEGIN
            amount := (body->>'amount')::bigint;
        EXCEPTION WHEN OTHERS THEN
            amount := NULL;
        END;
        IF k = 'bank' AND amount IS NOT NULL AND amount > 0 THEN
            room := cash_room(player, 'cash');
            IF amount > room THEN
                PERFORM api_fail(409, format('You can only carry $%s more in cash: make room in your pockets first.', room));
            END IF;
        END IF;
    END IF;
    RETURN places_use_pre_cash(player, body);
END $$;

-- Stores do not buy money.
ALTER FUNCTION inv_move(bigint, jsonb) RENAME TO inv_move_pre_cash;
CREATE FUNCTION inv_move(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE k text; to_kind text;
BEGIN
    BEGIN
        SELECT i.kind INTO k FROM inv_items i
        WHERE i.inventory_id = CASE WHEN body->'from'->>'inv' = 'me' THEN inv_player(player) ELSE (body->'from'->>'inv')::bigint END
          AND i.slot = (body->'from'->>'slot')::int;
        SELECT v.kind INTO to_kind FROM inventories v WHERE v.id = CASE WHEN body->'to'->>'inv' = 'me' THEN inv_player(player) ELSE (body->'to'->>'inv')::bigint END;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        k := NULL;   -- the original answers it
    END;
    IF k IN ('cash', 'dirty_cash') AND to_kind = 'shop' THEN
        PERFORM api_fail(409, 'A store does not buy money.');
    END IF;
    RETURN inv_move_pre_cash(player, body);
END $$;

-- ---- every player's cash on hand into their pockets now (what does not fit goes to the bank; nothing is lost)
CREATE FUNCTION cash_backfill() RETURNS text
LANGUAGE plpgsql AS $$
DECLARE before numeric; after numeric; pr record; left_over bigint; n integer := 0;
BEGIN
    SELECT coalesce(sum(cash + bank), 0) INTO before FROM players;
    PERFORM set_config('openwar.cash_sync', 'on', true);
    FOR pr IN SELECT pl.id, pl.cash FROM players pl WHERE pl.cash > 0
               AND NOT EXISTS (SELECT 1 FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = pl.id AND i.kind = 'cash')
             ORDER BY pl.id LOOP
        left_over := cash_put(pr.id, 'cash', pr.cash);
        IF left_over > 0 THEN
            UPDATE players SET cash = cash - left_over, bank = bank + left_over WHERE id = pr.id;
        END IF;
        n := n + 1;
    END LOOP;
    PERFORM set_config('openwar.cash_sync', 'off', true);
    SELECT coalesce(sum(cash + bank), 0) INTO after FROM players;
    IF before <> after THEN
        RAISE EXCEPTION 'cash backfill changed the total: % before, % after', before, after;
    END IF;
    IF EXISTS (SELECT 1 FROM players p WHERE p.cash <> coalesce((SELECT sum(i.qty) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id
                                                                 WHERE v.player_id = p.id AND i.kind = 'cash'), 0)) THEN
        RAISE EXCEPTION 'cash backfill: a player''s cash and their stacks differ';
    END IF;
    RETURN format('%s players, total %s kept', n, after);
END $$;
SELECT cash_backfill();

REVOKE ALL ON FUNCTION cash_put(bigint, text, bigint), cash_take(bigint, text, bigint), cash_dirty_add(bigint, bigint),
    money_pay(bigint, bigint, text, bigint), money_to_bank(bigint, bigint, text, bigint), cash_confiscate(bigint), cash_backfill() FROM PUBLIC;

-- The profile (the SQL API's copy of /api/me) carries dirty cash and the bank too.
ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_018;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_018(player) || jsonb_build_object('dirtyCash', p.dirty_cash, 'bank', p.bank) FROM players p WHERE p.id = player
$$;

-- Inventory answers carry dirty cash too (the HUD shows it beside the cash).
ALTER FUNCTION inv_view(bigint, bigint, text) RENAME TO inv_view_036;
CREATE FUNCTION inv_view(player bigint, other bigint, line text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT inv_view_036(player, other, line) || jsonb_build_object('dirtyCash', (SELECT dirty_cash FROM players WHERE id = player))
$$;
