-- 076: the walk mini-game is walked freely (client/src/walkgame.ts): the player goes where they like along the street
-- and back, instead of being carried along by the trip's clock. A find is paid once, while the trip is under way, to a
-- player who could have walked to it by now (walk.max_speed, m/s); there is no "walked past it" any more.
-- Settings: walk.max_speed.

INSERT INTO settings (key, value) VALUES ('walk.max_speed', '3.5') ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION walk_claim(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t trips; i integer; ev jsonb; prog double precision; amt bigint; room bigint; line text; e double precision;
        loot text; d record; s integer;
BEGIN
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving' AND id = nullif(body->>'trip', '')::bigint FOR UPDATE;
    IF t.id IS NULL THEN PERFORM api_fail(409, 'you are not on that walk any more'); END IF;
    IF t.mode <> 'walk' THEN PERFORM api_fail(409, 'only on foot'); END IF;
    BEGIN
        i := (body->>'i')::int;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which?');
    END;
    SELECT x INTO ev FROM jsonb_array_elements(walk_events(t)) x WHERE (x->>'i')::int = i;
    IF ev IS NULL OR ev->>'kind' NOT IN ('coin', 'cash', 'wallet', 'tourist', 'dog', 'bin', 'item') THEN PERFORM api_fail(404, 'nothing there'); END IF;
    -- the player walks the street freely now (client/src/walkgame.ts): no clock spot to be at, only a speed limit.
    -- The street is shown greatest(60, least(320, length / 7)) m long, the player starting 3 m in; a find `at` along it
    -- is at * (street - 6) m from the start: not reachable sooner than that at walk.max_speed. (prog: seconds walked)
    prog := extract(epoch FROM now() - t.depart_at);
    IF prog * setting_num('walk.max_speed', 3.5) < (ev->>'at')::double precision * (greatest(60, least(320, t.length_m / 7)) - 6) THEN
        PERFORM api_fail(409, 'you are not there yet');
    END IF;
    BEGIN
        INSERT INTO walk_claims (trip_id, idx) VALUES (t.id, i);
    EXCEPTION WHEN unique_violation THEN PERFORM api_fail(409, 'already done');
    END;
    amt := (ev->>'amount')::bigint;
    IF ev->>'kind' IN ('bin', 'item') THEN
        loot := walk_loot(t.id, i, ev->>'kind');
        IF loot IS NULL OR NOT EXISTS (SELECT 1 FROM item_kinds WHERE code = loot) THEN
            line := CASE WHEN walk_rand(t.id, i, 'rat') < 0.25 THEN 'A rat jumps out! Nothing in there but rubbish.' ELSE 'Nothing in there but rubbish.' END;
        ELSE
            SELECT * INTO d FROM inv_dims(loot, '{}'::jsonb);
            s := inv_place(inv_player(player), d.w, d.h, NULL);
            IF s IS NULL THEN PERFORM api_fail(409, 'no room in your pockets: make some first'); END IF;
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv_player(player), s, loot, 1, '{}'::jsonb);
            PERFORM inv_check(inv_player(player));
            line := format(CASE ev->>'kind' WHEN 'bin' THEN 'You dig through the bin and find: %s!' ELSE 'You pick up: %s.' END,
                           lower((SELECT label FROM item_kinds WHERE code = loot)));
        END IF;
        RETURN jsonb_build_object('line', line, 'cash', (SELECT cash FROM players WHERE id = player), 'energy', round(energy_now(player)),
                                  'i', i, 'item', loot);
    END IF;
    IF ev->>'kind' = 'dog' THEN
        e := energy_now(player);
        UPDATE players SET energy = least(100, e + amt), energy_at = now() WHERE id = player;
        line := format('Good dog! Energy %s.', round(least(100, e + amt)));
    ELSE
        room := cash_room(player, 'cash');
        amt := least(amt, room);
        IF amt <= 0 THEN PERFORM api_fail(409, 'your pockets are full of cash'); END IF;
        UPDATE players SET cash = cash + amt WHERE id = player;
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) SELECT player, amt, cash, 'walk_' || (ev->>'kind'), t.id FROM players WHERE id = player;
        line := CASE ev->>'kind' WHEN 'coin' THEN format('Found $%s in coins.', amt)
                                 WHEN 'cash' THEN format('Found $%s on the pavement!', amt)
                                 WHEN 'wallet' THEN format('You handed in a lost wallet: the owner gave you $%s.', amt)
                                 ELSE format('You pointed a tourist the right way: they tipped you $%s.', amt) END;
    END IF;
    RETURN jsonb_build_object('line', line, 'cash', (SELECT cash FROM players WHERE id = player), 'energy', round(energy_now(player)), 'i', i);
END $$;
