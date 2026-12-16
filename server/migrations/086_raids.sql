-- 086: extraction raids on the server, with the game's own inventory (owner, 2026-12-16: "you see the inventory you
-- have in the regular map thats the same inventory i want user to use"; "the items user finds from extraction they
-- should have option to keep or sell"; "if there inventory is full they can sell at end of extraction").
--
-- * POST /api/empire/raid {action: "start"}: a raid of raid.seconds. The server rolls what every stash in the yard
--   holds (raid_spots, in the page's order; raid_loot, weighted by stash kind) and makes each stash an inventory of
--   kind 'raid', so the page opens it with the ordinary inventory (/api/inv/open, /api/inv/move, /api/inv/take): drag
--   things into your own grid; what you can carry is what you wear, and weight slows you as on the map. Asking again
--   while a raid is on answers the same raid (a reload carries on).
-- * Everything found carries meta.raid = the raid's id until the raid is settled. It cannot leave the player's grid
--   for anywhere but a stash of that raid (dropped on the street, say).
-- * {action: "end", raid, out}: out (in an extraction zone before the clock, plus raid.grace_s) keeps the finds for
--   now and answers them with what each sells for; otherwise (the clock ran out, or the player left) the finds are lost.
--   {..., died: true} (owner: "if they die they lose all there inventory in the extraction"): everything the player
--   carries and wears is lost, finds or not, but for what is tied to them (raid.death_keeps: bank cards, phones).
-- * {action: "cash", raid, sell: [slots]}: sells those finds (item price times raid.sell_share, cash) and keeps the
--   rest as ordinary things. Selling is also how a full inventory makes room.
-- * Not settled: a raid still on after its clock is lost, and finds not cashed after raid.keep_minutes are kept, the
--   next time the player uses the inventory or starts a raid.

INSERT INTO settings (key, value) VALUES
    ('raid.seconds', '360'),        -- the raid clock
    ('raid.grace_s', '20'),         -- slack on the clock for the request to arrive
    ('raid.cooldown_s', '20'),      -- between one raid's end and the next start
    ('raid.items_min', '2'),        -- things in a stash
    ('raid.items_max', '4'),
    ('raid.stash_slots', '8'),
    ('raid.sell_share', '0.6'),     -- of an item's price, selling a find at the end
    ('raid.keep_minutes', '30'),    -- finds not cashed by then are kept
    ('raid.death_keeps', 'debit_card,credit_card,phone_%')   -- kinds (LIKE patterns) a death in a raid does not take
ON CONFLICT (key) DO NOTHING;

ALTER TABLE inventories DROP CONSTRAINT IF EXISTS inventories_kind_check;
ALTER TABLE inventories ADD CONSTRAINT inventories_kind_check CHECK (kind IN ('player', 'shop', 'ground', 'ped', 'bin', 'car', 'raid'));

-- What a raid can turn up: our own things (one to a slot, so finds never merge into what the player already had)
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort, w, h) VALUES
    ('copper_wire',   'Copper wire',     'wire',     3000, 1, NULL, 0, 0,  40, 80, 2, 1),
    ('spark_plugs',   'Spark plugs',     'plug',      400, 1, NULL, 0, 0,  25, 81, 1, 1),
    ('power_drill',   'Power drill',     'drill',    2200, 1, NULL, 0, 0,  85, 82, 2, 1),
    ('car_battery',   'Car battery',     'battery', 13000, 1, NULL, 0, 0, 120, 83, 2, 2),
    ('duct_tape',     'Duct tape',       'tape',      300, 1, NULL, 0, 0,   6, 84, 1, 1),
    ('wrench_set',    'Wrench set',      'wrench',   3500, 1, NULL, 0, 0,  70, 85, 2, 1),
    ('angle_grinder', 'Angle grinder',   'grinder',  2800, 1, NULL, 0, 0, 160, 86, 2, 1),
    ('work_gloves',   'Work gloves',     'gloves',    200, 1, NULL, 0, 0,   8, 87, 1, 1),
    ('keycard',       'Keycard',         'keycard',    30, 1, NULL, 0, 0, 300, 88, 1, 1),
    ('cash_envelope', 'Envelope of cash','envelope',  100, 1, NULL, 0, 0,  90, 89, 1, 1),
    ('cash_bundle',   'Bundle of cash',  'bundle',    900, 1, NULL, 0, 0, 400, 90, 1, 1),
    ('gold_bar',      'Gold bar',        'goldbar',  6000, 1, NULL, 0, 0, 450, 91, 2, 1),
    ('diamond_ring',  'Diamond ring',    'ring',       20, 1, NULL, 0, 0, 900, 92, 1, 1)
ON CONFLICT (code) DO NOTHING;

-- The yard's stashes, in the order the page places them (client/src/extract/game.ts SPOTS)
CREATE TABLE raid_spots (
    n     smallint PRIMARY KEY,
    kind  text NOT NULL,
    label text NOT NULL
);
ALTER TABLE raid_spots ENABLE ROW LEVEL SECURITY;
INSERT INTO raid_spots (n, kind, label) VALUES
    (1, 'crate', 'Crate'), (2, 'locker', 'Locker'), (3, 'bag', 'Holdall'), (4, 'safe', 'Safe'), (5, 'crate', 'Crate'),
    (6, 'bag', 'Holdall'), (7, 'locker', 'Locker'), (8, 'toolbox', 'Toolbox'), (9, 'toolbox', 'Toolbox'), (10, 'crate', 'Crate'),
    (11, 'crate', 'Crate'), (12, 'locker', 'Locker'), (13, 'bag', 'Holdall'), (14, 'toolbox', 'Toolbox'), (15, 'safe', 'Safe'),
    (16, 'crate', 'Crate'), (17, 'bag', 'Holdall'), (18, 'locker', 'Locker')
ON CONFLICT (n) DO NOTHING;

-- What each kind of stash holds, by weight
CREATE TABLE raid_loot (
    stash  text NOT NULL,
    kind   text NOT NULL REFERENCES item_kinds(code),
    weight integer NOT NULL CHECK (weight > 0),
    PRIMARY KEY (stash, kind)
);
ALTER TABLE raid_loot ENABLE ROW LEVEL SECURITY;
INSERT INTO raid_loot (stash, kind, weight) VALUES
    ('crate', 'copper_wire', 30), ('crate', 'spark_plugs', 25), ('crate', 'power_drill', 12), ('crate', 'car_battery', 10),
    ('crate', 'duct_tape', 25), ('crate', 'work_gloves', 15),
    ('toolbox', 'wrench_set', 25), ('toolbox', 'screwdriver', 30), ('toolbox', 'angle_grinder', 8), ('toolbox', 'work_gloves', 25),
    ('toolbox', 'duct_tape', 20), ('toolbox', 'power_drill', 12),
    ('locker', 'watch', 18), ('locker', 'headphones', 18), ('locker', 'cash_envelope', 18), ('locker', 'keycard', 6),
    ('locker', 'work_gloves', 20), ('locker', 'wallet', 20),
    ('bag', 'wallet', 30), ('bag', 'cash_envelope', 20), ('bag', 'headphones', 15), ('bag', 'watch', 10), ('bag', 'duct_tape', 15),
    ('safe', 'gold_bar', 15), ('safe', 'necklace', 20), ('safe', 'cash_bundle', 25), ('safe', 'laptop', 15), ('safe', 'diamond_ring', 8),
    ('safe', 'keycard', 10)
ON CONFLICT (stash, kind) DO NOTHING;

CREATE TABLE raids (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    seed       integer NOT NULL,
    state      text NOT NULL DEFAULT 'on' CHECK (state IN ('on', 'out', 'lost', 'done')),
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at    timestamptz NOT NULL,
    ended_at   timestamptz,
    sold       bigint NOT NULL DEFAULT 0
);
CREATE INDEX raids_player ON raids (player_id, started_at DESC);
ALTER TABLE raids ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventories ADD COLUMN IF NOT EXISTS raid_id bigint REFERENCES raids(id) ON DELETE CASCADE;
ALTER TABLE inventories ADD COLUMN IF NOT EXISTS raid_spot smallint;

-- A stash is in reach while its raid is on and it is the player's; everything else as before.
ALTER FUNCTION inv_reach(bigint, bigint) RENAME TO inv_reach_086;
CREATE FUNCTION inv_reach(player bigint, inv_id bigint) RETURNS inventories
LANGUAGE plpgsql AS $$
DECLARE inv inventories; r raids;
BEGIN
    SELECT * INTO inv FROM inventories WHERE id = inv_id;
    IF inv.kind IS DISTINCT FROM 'raid' THEN RETURN inv_reach_086(player, inv_id); END IF;
    SELECT * INTO r FROM raids WHERE id = inv.raid_id;
    IF r.id IS NULL OR r.player_id <> player OR r.state <> 'on' OR now() > r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN
        PERFORM api_fail(404, 'that is not there any more');
    END IF;
    RETURN inv;
END $$;

-- Finds stay with the player or in their raid's stashes until the raid is settled.
CREATE FUNCTION raid_items_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE k text; rid bigint;
BEGIN
    IF NEW.meta ? 'raid' THEN
        SELECT kind, raid_id INTO k, rid FROM inventories WHERE id = NEW.inventory_id;
        IF k = 'player' OR (k = 'raid' AND rid = (NEW.meta->>'raid')::bigint) THEN RETURN NEW; END IF;
        PERFORM api_fail(409, 'that is from your raid: keep or sell it first');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER inv_items_raid BEFORE INSERT OR UPDATE OF inventory_id ON inv_items FOR EACH ROW EXECUTE FUNCTION raid_items_guard();

-- The player's finds from a raid, with what each sells for
CREATE FUNCTION raid_finds(player bigint, rid bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('slot', i.slot, 'kind', i.kind, 'label', k.label, 'icon', k.icon, 'weightG', k.weight_g,
               'price', k.price, 'sell', greatest(1, round(k.price * setting_num('raid.sell_share', 0.6)))::bigint) ORDER BY k.price DESC, i.slot), '[]'::jsonb)
    FROM inv_items i JOIN item_kinds k ON k.code = i.kind
    WHERE i.inventory_id = inv_player(player) AND i.meta->>'raid' = rid::text
$$;

CREATE FUNCTION raid_lose(r raids) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
    DELETE FROM inv_items WHERE inventory_id = inv_player(r.player_id) AND meta->>'raid' = r.id::text;
    GET DIAGNOSTICS n = ROW_COUNT;
    DELETE FROM inventories WHERE raid_id = r.id;
    UPDATE raids SET state = 'lost', ended_at = coalesce(ended_at, now()) WHERE id = r.id;
    RETURN n;
END $$;

CREATE FUNCTION raid_keep(r raids) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('openwar.inv_exact', '1', true);
    UPDATE inv_items SET meta = meta - 'raid' WHERE inventory_id = inv_player(r.player_id) AND meta->>'raid' = r.id::text;
    PERFORM set_config('openwar.inv_exact', '', true);
    DELETE FROM inventories WHERE raid_id = r.id;
    UPDATE raids SET state = 'done' WHERE id = r.id;
END $$;

-- Dying in a raid: everything carried and worn goes, but for what is tied to the player
CREATE FUNCTION raid_die(r raids) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE n integer;
        keeps text[] := string_to_array(coalesce((SELECT value FROM settings WHERE key = 'raid.death_keeps'), ''), ',');
BEGIN
    DELETE FROM inv_items WHERE inventory_id = inv_player(r.player_id) AND NOT (kind LIKE ANY (keeps));
    GET DIAGNOSTICS n = ROW_COUNT;
    DELETE FROM inventories WHERE raid_id = r.id;
    UPDATE raids SET state = 'lost', ended_at = coalesce(ended_at, now()) WHERE id = r.id;
    RETURN n;
END $$;

-- Raids left hanging: lost when their clock is long gone, kept when their finds were never cashed.
CREATE FUNCTION raid_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r raids;
BEGIN
    FOR r IN SELECT * FROM raids WHERE player_id = player AND state IN ('on', 'out') FOR UPDATE LOOP
        IF r.state = 'on' AND now() > r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN PERFORM raid_lose(r);
        ELSIF r.state = 'out' AND now() > r.ended_at + make_interval(mins => setting_num('raid.keep_minutes', 30)::int) THEN PERFORM raid_keep(r);
        END IF;
    END LOOP;
END $$;

CREATE FUNCTION raid_json(r raids) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('raid', r.id, 'seed', r.seed, 'state', r.state,
        'left', greatest(0, round(extract(epoch FROM r.ends_at - now())))::int, 'seconds', setting_num('raid.seconds', 360)::int,
        'sellShare', setting_num('raid.sell_share', 0.6),
        'stashes', coalesce((SELECT jsonb_agg(jsonb_build_object('inv', i.id, 'n', s.n, 'kind', s.kind, 'label', i.label, 'count',
                       (SELECT count(*) FROM inv_items x WHERE x.inventory_id = i.id)) ORDER BY s.n)
                   FROM inventories i JOIN raid_spots s ON s.n = i.raid_spot
                   WHERE i.raid_id = r.id), '[]'::jsonb))
$$;

-- POST /api/empire/raid
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r raids; s raid_spots; inv bigint; n integer; k text; i integer;
        last_end timestamptz; total bigint := 0; sold integer := 0; slots integer[]; it inv_items; lost integer;
        stash_slots integer := greatest(1, setting_num('raid.stash_slots', 8)::int);
BEGIN
    PERFORM raid_settle(player);
    IF act = 'start' THEN
        SELECT * INTO r FROM raids WHERE player_id = player AND state = 'on' ORDER BY id DESC LIMIT 1;
        IF r.id IS NOT NULL THEN RETURN raid_json(r); END IF;
        SELECT max(ended_at) INTO last_end FROM raids WHERE player_id = player;
        IF last_end IS NOT NULL AND now() < last_end + make_interval(secs => setting_num('raid.cooldown_s', 20)) THEN
            PERFORM api_fail(429, 'catch your breath before the next raid');
        END IF;
        INSERT INTO raids (player_id, seed, ends_at)
        VALUES (player, floor(random() * 2147483647)::int, now() + make_interval(secs => setting_num('raid.seconds', 360)))
        RETURNING * INTO r;
        FOR s IN SELECT * FROM raid_spots ORDER BY n LOOP
            INSERT INTO inventories (kind, label, slots, raid_id, raid_spot, expires_at)
            VALUES ('raid', s.label, stash_slots, r.id, s.n, r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)))
            RETURNING id INTO inv;
            n := setting_num('raid.items_min', 2)::int + floor(random() * (setting_num('raid.items_max', 4) - setting_num('raid.items_min', 2) + 1))::int;
            FOR i IN 0 .. least(n, stash_slots) - 1 LOOP
                SELECT l.kind INTO k FROM raid_loot l WHERE l.stash = s.kind ORDER BY -ln(greatest(random(), 1e-9)) / l.weight LIMIT 1;
                IF k IS NOT NULL THEN
                    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv, i, k, 1, jsonb_build_object('raid', r.id));
                END IF;
            END LOOP;
        END LOOP;
        RETURN raid_json(r);
    END IF;
    BEGIN
        SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which raid?');
    END;
    IF r.id IS NULL THEN PERFORM api_fail(404, 'no such raid'); END IF;
    IF act = 'status' THEN
        RETURN raid_json(r) || jsonb_build_object('finds', raid_finds(player, r.id));
    ELSIF act = 'end' THEN
        IF r.state = 'on' AND coalesce((body->>'out')::boolean, false) AND now() <= r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN
            UPDATE raids SET state = 'out', ended_at = now() WHERE id = r.id RETURNING * INTO r;
            DELETE FROM inventories WHERE raid_id = r.id;
            RETURN jsonb_build_object('raid', r.id, 'state', 'out', 'finds', raid_finds(player, r.id),
                'line', 'You got out. Keep what you found, or sell it here.');
        ELSIF r.state = 'on' AND coalesce((body->>'died')::boolean, false) THEN
            lost := raid_die(r);
            RETURN jsonb_build_object('raid', r.id, 'state', 'dead', 'finds', '[]'::jsonb, 'lost', lost,
                'line', format('You died in the raid and lost everything you had on you (%s thing%s).', lost, CASE WHEN lost = 1 THEN '' ELSE 's' END));
        ELSIF r.state = 'on' THEN
            lost := raid_lose(r);
            RETURN jsonb_build_object('raid', r.id, 'state', 'lost', 'finds', '[]'::jsonb,
                'line', CASE WHEN lost > 0 THEN format('You did not get out: the %s thing%s you found %s lost.', lost, CASE WHEN lost = 1 THEN '' ELSE 's' END, CASE WHEN lost = 1 THEN 'is' ELSE 'are' END)
                             ELSE 'You did not get out.' END);
        END IF;
        RETURN raid_json(r) || jsonb_build_object('finds', raid_finds(player, r.id));
    ELSIF act = 'cash' THEN
        IF r.state <> 'out' THEN PERFORM api_fail(409, 'that raid is settled'); END IF;
        BEGIN
            slots := ARRAY(SELECT jsonb_array_elements_text(coalesce(body->'sell', '[]'::jsonb))::int);
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'sell what?');
        END;
        FOR it IN SELECT * FROM inv_items WHERE inventory_id = inv_player(player) AND slot = ANY (slots) AND meta->>'raid' = r.id::text FOR UPDATE LOOP
            total := total + greatest(1, round((SELECT price FROM item_kinds WHERE code = it.kind) * setting_num('raid.sell_share', 0.6)))::bigint;
            DELETE FROM inv_items WHERE inventory_id = it.inventory_id AND slot = it.slot;
            sold := sold + 1;
        END LOOP;
        IF total > 0 THEN PERFORM street_pay(player, total, 'raid_sale'); END IF;
        UPDATE raids SET sold = total WHERE id = r.id;
        PERFORM raid_keep(r);
        RETURN jsonb_build_object('raid', r.id, 'state', 'done', 'sold', sold, 'cash', total,
            'line', CASE WHEN sold = 0 THEN 'You kept everything you found.' ELSE format('You sold %s thing%s for $%s and kept the rest.', sold, CASE WHEN sold = 1 THEN '' ELSE 's' END, total) END);
    END IF;
    PERFORM api_fail(400, 'start, end or cash?');
END $$;

-- settle hanging raids whenever the inventory is used
ALTER FUNCTION inv_request(bigint, text, text, jsonb) RENAME TO inv_request_086;
CREATE FUNCTION inv_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path <> '/api/inv/kinds' AND player IS NOT NULL THEN PERFORM raid_settle(player); END IF;
    RETURN inv_request_086(player, method, path, body);
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_086;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'POST' AND rtrim(path, '/') = '/api/empire/raid' THEN RETURN raid_request(player, body); END IF;
    RETURN empire_request_086(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb), empire_request_086(bigint, text, text, jsonb),
    inv_request(bigint, text, text, jsonb), inv_request_086(bigint, text, text, jsonb), inv_reach(bigint, bigint),
    inv_reach_086(bigint, bigint), raid_request(bigint, jsonb), raid_settle(bigint), raid_lose(raids), raid_die(raids), raid_keep(raids),
    raid_json(raids), raid_finds(bigint, bigint), raid_items_guard() FROM PUBLIC;
