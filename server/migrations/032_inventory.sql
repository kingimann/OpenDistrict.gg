-- The inventory (owner, 2026-12-12: "Right when you go to loot something you can just drag it and drop it into your
-- inventory. The players inventory is based on what they're wearing, if they have a bag, etc. More weight slows them
-- down"). A grid of slots: a few pockets to start with, more from clothes with pockets and from bags; items with
-- weight and stacks; equipment slots (head, body, legs, feet, back, hands). Containers (a store's shelf, a robbed
-- person's pockets, the ground, later bins, car boots) are inventories too, and every move between two is one server
-- request, checked: the item is there, the player is in reach of the container, the slot is free or the same kind with
-- room, and the weight is within what they can carry. Carrying more than half the limit slows them down, to 60% at
-- the limit; walking times are worked out from that (travel_speed_factor).

INSERT INTO settings (key, value) VALUES
    ('inv.base_slots', '4'),              -- pockets everyone has
    ('inv.base_carry_g', '12000'),        -- what anyone can carry, before a bag (grams)
    ('inv.slow_from', '0.5'),             -- above this share of the limit, slower ...
    ('inv.slow_at_limit', '0.6'),         -- ... down to this speed at the limit
    ('inv.reach_m', '15'),                -- how near a container must be to take from it
    ('inv.ground_minutes', '30')          -- dropped things stay on the ground this long
ON CONFLICT (key) DO NOTHING;

-- What things are: our own names and icons. equip: the slot it is worn in (null: carried only); pockets: slots it
-- adds when worn; carry_g: what it adds to the carrying limit when worn.
CREATE TABLE item_kinds (
    code      text PRIMARY KEY,
    label     text NOT NULL,
    icon      text NOT NULL,
    weight_g  integer NOT NULL CHECK (weight_g >= 0),
    stack_max integer NOT NULL DEFAULT 1 CHECK (stack_max >= 1),
    equip     text CHECK (equip IN ('head', 'body', 'legs', 'feet', 'back', 'hands')),
    pockets   smallint NOT NULL DEFAULT 0,
    carry_g   integer NOT NULL DEFAULT 0,
    price     bigint NOT NULL DEFAULT 0,         -- what a store asks (a pawn shop pays a share of it)
    sort      smallint NOT NULL DEFAULT 100
);
ALTER TABLE item_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort) VALUES
    -- worn: pockets and bags
    ('cap',            'Cap',             'cap',      120, 1, 'head',  0, 0,     15, 10),
    ('hoodie',         'Hoodie',          'hoodie',   600, 1, 'body',  2, 0,     35, 11),
    ('jacket',         'Work jacket',     'jacket',   1100, 1, 'body', 4, 0,     70, 12),
    ('jeans',          'Jeans',           'jeans',    700, 1, 'legs',  2, 0,     40, 13),
    ('cargo_pants',    'Cargo trousers',  'cargo',    800, 1, 'legs',  4, 0,     55, 14),
    ('sneakers',       'Sneakers',        'shoes',    800, 1, 'feet',  0, 0,     45, 15),
    ('small_backpack', 'Small backpack',  'backpack', 600, 1, 'back',  6, 6000,  40, 16),
    ('large_backpack', 'Large backpack',  'backpack2', 1300, 1, 'back', 12, 12000, 95, 17),
    ('duffel',         'Duffel bag',      'duffel',   1000, 1, 'hands', 10, 9000, 60, 18),
    -- food and drink (eaten later, with health)
    ('water',          'Bottle of water', 'bottle',   550, 6, NULL, 0, 0,      2, 30),
    ('soda',           'Can of soda',     'can',      360, 6, NULL, 0, 0,      2, 31),
    ('sandwich',       'Sandwich',        'sandwich', 250, 4, NULL, 0, 0,      6, 32),
    ('chips',          'Bag of chips',    'chips',    80, 6, NULL, 0, 0,       3, 33),
    ('energy_bar',     'Energy bar',      'bar',      60, 10, NULL, 0, 0,      3, 34),
    -- things worth something
    ('wallet',         'Wallet',          'wallet',   150, 1, NULL, 0, 0,     20, 50),
    ('watch',          'Wristwatch',      'watch',    120, 1, NULL, 0, 0,    120, 51),
    ('necklace',       'Gold necklace',   'necklace', 40, 1, NULL, 0, 0,     300, 52),
    ('headphones',     'Headphones',      'headphones', 250, 1, NULL, 0, 0,   80, 53),
    ('laptop',         'Laptop',          'laptop',   2200, 1, NULL, 0, 0,   450, 54),
    -- tools
    ('screwdriver',    'Screwdriver',     'screwdriver', 150, 1, NULL, 0, 0,   8, 70),
    ('lockpick',       'Lock picks',      'lockpick', 50, 5, NULL, 0, 0,      25, 71),
    ('flashlight',     'Torch',           'torch',    300, 1, NULL, 0, 0,     15, 72);

-- An inventory: a player's (what they carry, by slot, and what they wear), or a container's.
CREATE TABLE inventories (
    id          bigserial PRIMARY KEY,
    player_id   bigint UNIQUE REFERENCES players(id) ON DELETE CASCADE,   -- a player's own
    kind        text NOT NULL CHECK (kind IN ('player', 'shop', 'ground', 'ped', 'bin', 'car')),
    label       text NOT NULL DEFAULT '',
    place       geometry(Point, 4326),               -- where a container is (reach is checked against it)
    venue_id    bigint REFERENCES venues(id) ON DELETE CASCADE,
    slots       integer NOT NULL DEFAULT 0,          -- a container's size (a player's comes from what they wear)
    expires_at  timestamptz,                         -- the ground, a robbed person's pockets
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX inventories_place ON inventories USING gist (place);
ALTER TABLE inventories ENABLE ROW LEVEL SECURITY;

-- What is in one: a slot each (equipment: slot -1 head, -2 body, -3 legs, -4 feet, -5 back, -6 hands).
CREATE TABLE inv_items (
    inventory_id bigint NOT NULL REFERENCES inventories(id) ON DELETE CASCADE,
    slot         integer NOT NULL,
    kind         text NOT NULL REFERENCES item_kinds(code),
    qty          integer NOT NULL CHECK (qty >= 1),
    meta         jsonb NOT NULL DEFAULT '{}',
    PRIMARY KEY (inventory_id, slot)
);
ALTER TABLE inv_items ENABLE ROW LEVEL SECURITY;

-- Equipment slots are negative slot numbers.
CREATE FUNCTION inv_equip_slot(equip text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE equip WHEN 'head' THEN -1 WHEN 'body' THEN -2 WHEN 'legs' THEN -3 WHEN 'feet' THEN -4
                      WHEN 'back' THEN -5 WHEN 'hands' THEN -6 END
$$;

-- A player's inventory, made (with what they stand up in: a hoodie, jeans and sneakers) the first time.
CREATE FUNCTION inv_player(player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE id bigint;
BEGIN
    SELECT i.id INTO id FROM inventories i WHERE i.player_id = player;
    IF id IS NULL THEN
        INSERT INTO inventories (player_id, kind, label) VALUES (player, 'player', 'You')
        ON CONFLICT (player_id) DO NOTHING RETURNING inventories.id INTO id;
        IF id IS NULL THEN
            SELECT i.id INTO id FROM inventories i WHERE i.player_id = player;
        ELSE
            INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (id, -2, 'hoodie', 1), (id, -3, 'jeans', 1), (id, -4, 'sneakers', 1);
        END IF;
    END IF;
    RETURN id;
END $$;

-- How many slots and how much an inventory holds: a container its own size; a player their pockets and bags.
CREATE FUNCTION inv_slots(inv inventories) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN inv.kind <> 'player' THEN inv.slots ELSE
        setting_num('inv.base_slots', 4)::int + coalesce((SELECT sum(k.pockets) FROM inv_items i JOIN item_kinds k ON k.code = i.kind
                                                         WHERE i.inventory_id = inv.id AND i.slot < 0), 0)::int END
$$;
CREATE FUNCTION inv_carry(inv inventories) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN inv.kind <> 'player' THEN 1000000000 ELSE
        setting_num('inv.base_carry_g', 12000)::int + coalesce((SELECT sum(k.carry_g) FROM inv_items i JOIN item_kinds k ON k.code = i.kind
                                                               WHERE i.inventory_id = inv.id AND i.slot < 0), 0)::int END
$$;
CREATE FUNCTION inv_weight(inv_id bigint) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(k.weight_g * i.qty), 0)::int FROM inv_items i JOIN item_kinds k ON k.code = i.kind WHERE i.inventory_id = inv_id
$$;
-- How fast they walk, from the weight: full speed up to half the limit, then slower, to 60% at the limit.
CREATE FUNCTION inv_speed(w integer, carry integer) RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN carry <= 0 THEN 1 ELSE
        greatest(setting_num('inv.slow_at_limit', 0.6), 1 - (1 - setting_num('inv.slow_at_limit', 0.6))
            * greatest(0, w::double precision / carry - setting_num('inv.slow_from', 0.5)) / (1 - setting_num('inv.slow_from', 0.5))) END
$$;
CREATE FUNCTION inv_player_speed(player bigint) RETURNS double precision
LANGUAGE plpgsql STABLE AS $$
DECLARE inv inventories;
BEGIN
    SELECT * INTO inv FROM inventories WHERE player_id = player;
    IF inv.id IS NULL THEN
        RETURN 1;
    END IF;
    RETURN inv_speed(inv_weight(inv.id), inv_carry(inv));
END $$;

CREATE FUNCTION inv_json(inv_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$   -- not STABLE: it reads an inventory made earlier in the same statement (inv_view)
DECLARE inv inventories; w integer; c integer;
BEGIN
    SELECT * INTO inv FROM inventories WHERE id = inv_id;
    w := inv_weight(inv.id);
    c := inv_carry(inv);
    RETURN jsonb_build_object('id', inv.id, 'kind', inv.kind, 'label', inv.label, 'slots', inv_slots(inv),
        'carryG', CASE WHEN inv.kind = 'player' THEN c END, 'weightG', w,
        'speed', CASE WHEN inv.kind = 'player' THEN round(inv_speed(w, c)::numeric, 2)::float8 END,
        'items', coalesce((SELECT jsonb_agg(jsonb_build_object('slot', i.slot, 'kind', i.kind, 'qty', i.qty,
                                                               'price', CASE WHEN inv.kind = 'shop' THEN inv_price(inv, i.kind) END) ORDER BY i.slot)
                           FROM inv_items i WHERE i.inventory_id = inv.id), '[]'));
END $$;

-- What a shop asks for a thing (a pawn shop pays places.pawn_share of it).
CREATE FUNCTION inv_price(inv inventories, kind text) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN (SELECT v.kind FROM venues v WHERE v.id = inv.venue_id) = 'pawn'
                THEN ceil(k.price * setting_num('inv.pawn_resell', 0.8))::bigint ELSE k.price END
    FROM item_kinds k WHERE k.code = kind
$$;

-- What a store has on its shelves (restocked each day).
CREATE FUNCTION inv_shop(venue bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE v venues; inv inventories; stock text[]; n integer := 0; s text;
BEGIN
    SELECT * INTO v FROM venues WHERE id = venue;
    SELECT * INTO inv FROM inventories WHERE venue_id = venue AND kind = 'shop';
    IF inv.id IS NOT NULL AND inv.created_at > now() - interval '1 day' THEN
        RETURN inv.id;
    END IF;
    IF inv.id IS NOT NULL THEN
        DELETE FROM inventories WHERE id = inv.id;
    END IF;
    stock := CASE v.kind
        WHEN 'food' THEN ARRAY['water', 'soda', 'sandwich', 'chips', 'energy_bar']
        WHEN 'shop' THEN ARRAY['cap', 'hoodie', 'jacket', 'jeans', 'cargo_pants', 'sneakers', 'small_backpack', 'large_backpack',
                               'duffel', 'screwdriver', 'flashlight', 'water', 'chips']
        WHEN 'pawn' THEN ARRAY['watch', 'necklace', 'headphones', 'laptop', 'small_backpack', 'flashlight']
        ELSE ARRAY[]::text[] END;
    INSERT INTO inventories (kind, label, place, venue_id, slots)
    VALUES ('shop', v.name, v.place, v.id, greatest(array_length(stock, 1), 1) + 6) RETURNING * INTO inv;
    FOREACH s IN ARRAY stock LOOP
        INSERT INTO inv_items (inventory_id, slot, kind, qty)
        SELECT inv.id, n, s, CASE WHEN k.stack_max > 1 THEN k.stack_max * 3 ELSE 2 + floor(random() * 3)::int END
        FROM item_kinds k WHERE k.code = s;
        n := n + 1;
    END LOOP;
    RETURN inv.id;
END $$;

-- An inventory the player may use now: their own, or a container in reach that has not gone.
CREATE FUNCTION inv_reach(player bigint, inv_id bigint) RETURNS inventories
LANGUAGE plpgsql AS $$
DECLARE inv inventories; here geometry;
BEGIN
    SELECT * INTO inv FROM inventories WHERE id = inv_id;
    IF inv.id IS NULL OR (inv.kind = 'player' AND inv.player_id <> player) OR (inv.expires_at IS NOT NULL AND inv.expires_at < now()) THEN
        PERFORM api_fail(404, 'that is not there any more');
    END IF;
    IF inv.kind <> 'player' THEN
        here := travel_position(player);
        IF here IS NULL OR inv.place IS NULL OR NOT ST_DWithin(here::geography, inv.place::geography,
                greatest(setting_num('inv.reach_m', 15), CASE WHEN inv.kind = 'shop' THEN setting_num('places.reach_m', 40) ELSE 0 END)) THEN
            PERFORM api_fail(403, 'walk closer first');
        END IF;
        IF inv.kind = 'shop' AND NOT place_open((SELECT k FROM venue_kinds k JOIN venues v ON v.kind = k.code WHERE v.id = inv.venue_id),
                                                inv.place) THEN
            PERFORM api_fail(409, 'closed');
        END IF;
    END IF;
    RETURN inv;
END $$;

-- Whether the thing may sit in this slot of this inventory.
CREATE FUNCTION inv_fits(inv inventories, slot integer, kind text) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN slot >= 0 THEN slot < inv_slots(inv)
                ELSE inv.kind = 'player' AND inv_equip_slot((SELECT k.equip FROM item_kinds k WHERE k.code = kind)) = slot END
$$;

-- POST /api/inv/move {from: {inv, slot}, to: {inv, slot}, qty?}: one move, checked. Between a store's shelf and the
-- player it is a purchase (or, at a pawn shop, a sale).
CREATE FUNCTION inv_move(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); a inventories; b inventories; fs integer; ts integer; it inv_items; tg inv_items;
        k item_kinds; n integer; moved integer; cost bigint := 0; bal bigint; vkind text; line text;
BEGIN
    BEGIN
        a := inv_reach(player, CASE WHEN body->'from'->>'inv' = 'me' THEN mine ELSE (body->'from'->>'inv')::bigint END);
        b := inv_reach(player, CASE WHEN body->'to'->>'inv' = 'me' THEN mine ELSE (body->'to'->>'inv')::bigint END);
        fs := (body->'from'->>'slot')::int;
        ts := (body->'to'->>'slot')::int;
        n := (body->>'qty')::int;
    EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
        PERFORM api_fail(400, 'move what where?');
    END;
    IF fs IS NULL OR ts IS NULL OR (a.id = b.id AND fs = ts) THEN
        PERFORM api_fail(400, 'move what where?');
    END IF;
    IF a.kind <> 'player' AND b.kind <> 'player' THEN
        PERFORM api_fail(400, 'take it first');
    END IF;
    SELECT * INTO it FROM inv_items WHERE inventory_id = a.id AND slot = fs FOR UPDATE;
    IF it.kind IS NULL THEN
        PERFORM api_fail(404, 'nothing there');
    END IF;
    SELECT * INTO k FROM item_kinds WHERE code = it.kind;
    n := least(coalesce(n, it.qty), it.qty);
    IF n < 1 THEN
        PERFORM api_fail(400, 'how many?');
    END IF;
    IF NOT inv_fits(b, ts, it.kind) THEN
        PERFORM api_fail(409, CASE WHEN ts < 0 THEN 'that is not worn there' ELSE 'no such slot' END);
    END IF;
    SELECT * INTO tg FROM inv_items WHERE inventory_id = b.id AND slot = ts FOR UPDATE;
    -- a store: buying off the shelf, selling at a pawn shop
    vkind := (SELECT v.kind FROM venues v WHERE v.id = coalesce(a.venue_id, b.venue_id));
    IF a.kind = 'shop' OR b.kind = 'shop' THEN
        IF tg.kind IS NOT NULL AND tg.kind <> it.kind THEN
            PERFORM api_fail(409, 'put it in an empty slot');
        END IF;
    END IF;
    IF tg.kind IS NULL THEN
        moved := n;
        INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (b.id, ts, it.kind, n, it.meta);
    ELSIF tg.kind = it.kind AND k.stack_max > 1 THEN
        moved := least(n, k.stack_max - tg.qty);
        IF moved <= 0 THEN
            PERFORM api_fail(409, 'that stack is full');
        END IF;
        UPDATE inv_items SET qty = qty + moved WHERE inventory_id = b.id AND slot = ts;
    ELSE
        -- a swap: the whole stack only, and the other thing must fit where this one was
        IF n < it.qty OR NOT inv_fits(a, fs, tg.kind) THEN
            PERFORM api_fail(409, 'that slot is taken');
        END IF;
        moved := n;
        UPDATE inv_items SET inventory_id = a.id, slot = -1000 WHERE inventory_id = b.id AND slot = ts;
        UPDATE inv_items SET inventory_id = b.id, slot = ts WHERE inventory_id = a.id AND slot = fs;
        UPDATE inv_items SET slot = fs WHERE inventory_id = a.id AND slot = -1000;
        it.qty := 0;
    END IF;
    IF it.qty > 0 THEN
        IF it.qty - moved > 0 THEN
            UPDATE inv_items SET qty = qty - moved WHERE inventory_id = a.id AND slot = fs;
        ELSE
            DELETE FROM inv_items WHERE inventory_id = a.id AND slot = fs;
        END IF;
    END IF;
    IF a.kind = 'shop' THEN
        cost := inv_price(a, it.kind) * moved;
        SELECT cash INTO bal FROM players WHERE id = player FOR UPDATE;
        IF cost > bal THEN
            PERFORM api_fail(409, format('that costs $%s and you have $%s on you', cost, bal));
        END IF;
        UPDATE players SET cash = cash - cost WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cost, bal, 'buy');
        line := format('Bought %s for $%s.', CASE WHEN moved > 1 THEN moved || ' × ' || k.label ELSE k.label END, cost);
    ELSIF b.kind = 'shop' THEN
        IF vkind <> 'pawn' THEN
            PERFORM api_fail(409, 'they do not buy things here: try a pawn shop');
        END IF;
        cost := floor(k.price * setting_num('inv.pawn_share', 0.4))::bigint * moved;
        UPDATE players SET cash = cash + cost WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, cost, bal, 'sell');
        line := format('Sold %s for $%s.', CASE WHEN moved > 1 THEN moved || ' × ' || k.label ELSE k.label END, cost);
    END IF;
    PERFORM inv_check(mine);
    RETURN inv_view(player, CASE WHEN a.id = mine THEN b.id ELSE a.id END, line);
END $$;

-- After a move: the player can carry it all, and nothing is left in a slot they no longer have (a bag taken off).
CREATE FUNCTION inv_check(inv_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE inv inventories; before integer;
BEGIN
    SELECT * INTO inv FROM inventories WHERE id = inv_id;
    IF EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = inv.id AND slot >= inv_slots(inv)) THEN
        PERFORM api_fail(409, 'empty the bag first: there are things in it');
    END IF;
    IF inv_weight(inv.id) > inv_carry(inv) THEN
        PERFORM api_fail(409, 'too heavy: you cannot carry that much');
    END IF;
END $$;

CREATE FUNCTION inv_view(player bigint, other bigint, line text) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT jsonb_build_object('me', inv_json(inv_player(player)), 'other', CASE WHEN other IS NOT NULL AND other <> inv_player(player) THEN inv_json(other) END,
        'line', line, 'cash', (SELECT cash FROM players WHERE id = player))
$$;

-- POST /api/inv/take {inv}: everything from a container that fits (not from a store: that is buying).
CREATE FUNCTION inv_take_all(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); me inventories; c inventories; it inv_items; k item_kinds; s integer; left_ integer;
        room integer; took integer := 0; total integer := 0; got integer;
BEGIN
    BEGIN
        c := inv_reach(player, (body->>'inv')::bigint);
    EXCEPTION WHEN invalid_text_representation THEN
        PERFORM api_fail(400, 'take from where?');
    END;
    IF c.kind IN ('player', 'shop') THEN
        PERFORM api_fail(400, 'not from there');
    END IF;
    SELECT * INTO me FROM inventories WHERE id = mine;
    FOR it IN SELECT * FROM inv_items WHERE inventory_id = c.id ORDER BY slot FOR UPDATE LOOP
        SELECT * INTO k FROM item_kinds WHERE code = it.kind;
        total := total + it.qty;
        left_ := it.qty;
        got := 0;
        -- what weight allows
        left_ := least(left_, greatest(0, (inv_carry(me) - inv_weight(mine)) / greatest(k.weight_g, 1)));
        -- onto stacks of the same, then into empty slots
        FOR s IN SELECT i.slot FROM inv_items i WHERE i.inventory_id = mine AND i.slot >= 0 AND i.kind = it.kind AND i.qty < k.stack_max ORDER BY i.slot LOOP
            EXIT WHEN left_ <= 0;
            room := least(left_, k.stack_max - (SELECT qty FROM inv_items WHERE inventory_id = mine AND slot = s));
            UPDATE inv_items SET qty = qty + room WHERE inventory_id = mine AND slot = s;
            left_ := left_ - room;
            got := got + room;
        END LOOP;
        WHILE left_ > 0 LOOP
            SELECT g INTO s FROM generate_series(0, inv_slots(me) - 1) g
            WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = mine AND i.slot = g) ORDER BY g LIMIT 1;
            EXIT WHEN s IS NULL;
            room := least(left_, k.stack_max);
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, it.kind, room, it.meta);
            left_ := left_ - room;
            got := got + room;
        END LOOP;
        IF got >= it.qty THEN
            DELETE FROM inv_items WHERE inventory_id = c.id AND slot = it.slot;
        ELSIF got > 0 THEN
            UPDATE inv_items SET qty = qty - got WHERE inventory_id = c.id AND slot = it.slot;
        END IF;
        took := took + got;
    END LOOP;
    RETURN inv_view(player, c.id, CASE WHEN took = 0 AND total > 0 THEN 'No room: your pockets are full or it is too heavy.'
                                       WHEN took < total THEN 'You took what you could carry.' ELSE NULL END);
END $$;

-- POST /api/inv/drop {slot, qty?}: on the ground where the player stands (it stays a while; anyone can pick it up).
CREATE FUNCTION inv_drop(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); here geometry := travel_position(player); g inventories; s integer; free integer;
BEGIN
    IF here IS NULL THEN
        PERFORM api_fail(409, 'choose where you start first');
    END IF;
    BEGIN
        s := (body->>'slot')::int;
    EXCEPTION WHEN invalid_text_representation THEN
        PERFORM api_fail(400, 'drop what?');
    END;
    SELECT * INTO g FROM inventories WHERE kind = 'ground' AND expires_at > now() AND place && ST_Expand(here, 0.0002)
      AND ST_DWithin(place::geography, here::geography, 5) ORDER BY created_at DESC LIMIT 1;
    IF g.id IS NULL THEN
        INSERT INTO inventories (kind, label, place, slots, expires_at)
        VALUES ('ground', 'On the ground', here, 12, now() + make_interval(mins => setting_num('inv.ground_minutes', 30)::int)) RETURNING * INTO g;
    END IF;
    SELECT x INTO free FROM generate_series(0, g.slots - 1) x WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = g.id AND i.slot = x) ORDER BY x LIMIT 1;
    IF free IS NULL THEN
        PERFORM api_fail(409, 'no room here');
    END IF;
    UPDATE inventories SET expires_at = now() + make_interval(mins => setting_num('inv.ground_minutes', 30)::int) WHERE id = g.id;
    RETURN inv_move(player, jsonb_build_object('from', jsonb_build_object('inv', 'me', 'slot', s), 'to', jsonb_build_object('inv', g.id, 'slot', free), 'qty', body->'qty'));
END $$;

-- POST /api/inv/open {inv} or {venue}: a container (or a store's shelves) beside the player's own.
CREATE FUNCTION inv_open(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id bigint; v venues;
BEGIN
    IF body ? 'venue' THEN
        SELECT * INTO v FROM venues WHERE venues.id = (body->>'venue')::bigint;
        IF v.id IS NULL OR v.kind NOT IN ('food', 'shop', 'pawn') THEN
            PERFORM api_fail(404, 'nothing for sale here');
        END IF;
        id := inv_shop(v.id);
    ELSE
        id := (body->>'inv')::bigint;
    END IF;
    PERFORM inv_reach(player, id);
    RETURN inv_view(player, id, NULL);
END $$;

-- Containers near the player (the ground, a robbed person's pockets), for the map.
CREATE FUNCTION inv_near(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE here geometry := travel_position(player);
BEGIN
    IF here IS NULL THEN
        RETURN jsonb_build_object('containers', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('containers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'kind', i.kind, 'label', i.label,
            'lon', round(ST_X(i.place)::numeric, 7), 'lat', round(ST_Y(i.place)::numeric, 7), 'expiresAt', i.expires_at) ORDER BY i.id)
        FROM inventories i WHERE i.kind IN ('ground', 'ped') AND i.expires_at > now() AND i.place && ST_Expand(here, 0.004)
          AND EXISTS (SELECT 1 FROM inv_items x WHERE x.inventory_id = i.id)), '[]'));
END $$;

CREATE FUNCTION inv_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/inv/kinds' THEN
        RETURN jsonb_build_object('kinds', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'icon', icon,
            'weightG', weight_g, 'stackMax', stack_max, 'equip', equip, 'pockets', pockets, 'carryG', carry_g, 'price', price) ORDER BY sort, code)
            FROM item_kinds));
    END IF;
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/inv/me' THEN
        RETURN inv_view(player, NULL, NULL);
    END IF;
    IF path = '/api/inv/near' THEN
        RETURN inv_near(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/inv/move' THEN RETURN inv_move(player, body);
        WHEN '/api/inv/take' THEN RETURN inv_take_all(player, body);
        WHEN '/api/inv/drop' THEN RETURN inv_drop(player, body);
        WHEN '/api/inv/open' THEN RETURN inv_open(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- Robbing someone leaves what was in their pockets for the taking (as well as the cash): a container where they stood,
-- for a few minutes, with things rolled on the server.
INSERT INTO settings (key, value) VALUES ('inv.pockets_minutes', '3'), ('inv.pawn_share', '0.4'), ('inv.pawn_resell', '0.8')
ON CONFLICT (key) DO NOTHING;
ALTER FUNCTION street_resolve(bigint, jsonb) RENAME TO street_resolve_028;
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; here geometry; c bigint; n integer := 0; roll record;
BEGIN
    r := street_resolve_028(player, body);
    IF NOT (r->>'success')::boolean THEN
        RETURN r || jsonb_build_object('container', NULL);
    END IF;
    here := travel_position(player);
    INSERT INTO inventories (kind, label, place, slots, expires_at)
    VALUES ('ped', 'Their pockets', here, 6, now() + make_interval(mins => setting_num('inv.pockets_minutes', 3)::int)) RETURNING id INTO c;
    FOR roll IN SELECT * FROM (VALUES ('wallet', 0.5, 1), ('watch', 0.15, 1), ('headphones', 0.15, 1), ('necklace', 0.05, 1),
                                      ('energy_bar', 0.3, 2), ('soda', 0.2, 1), ('lockpick', 0.04, 2)) v(kind, p, q) LOOP
        IF random() < roll.p THEN
            INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (c, n, roll.kind, roll.q);
            n := n + 1;
        END IF;
    END LOOP;
    IF n = 0 THEN
        DELETE FROM inventories WHERE id = c;
        c := NULL;
    END IF;
    RETURN r || jsonb_build_object('container', c);
END $$;

-- Walking: slower when carrying a lot (the server's arrival time, so the anti-cheat checks use the same speed).
ALTER FUNCTION travel_start(bigint, jsonb) RENAME TO travel_start_016;
CREATE FUNCTION travel_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; f double precision;
BEGIN
    r := travel_start_016(player, body);
    f := inv_player_speed(player);
    IF f < 0.999 THEN
        UPDATE trips SET arrive_at = depart_at + (arrive_at - depart_at) / f
        WHERE player_id = player AND mode = 'walk' AND arrive_at > now()
          AND id = (SELECT max(id) FROM trips WHERE player_id = player);
        RETURN travel_state(player);
    END IF;
    RETURN r;
END $$;

-- A store's "look around" now points at its shelves (the rest as 029 had it).
ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_029;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; k text := (SELECT v.kind FROM venues v WHERE v.id = (body->>'place')::bigint);
BEGIN
    r := places_use_029(player, body);
    IF body->>'action' = 'look' AND k IN ('food', 'shop', 'pawn') THEN
        r := r || jsonb_build_object('line', CASE k WHEN 'food' THEN 'Shelves of snacks and drinks. Take what you want to the counter.'
            WHEN 'shop' THEN 'Clothes, bags, tools, a bit of everything.' ELSE 'Watches, guitars, a stuffed owl. They buy things too.' END);
    END IF;
    RETURN r;
END $$;

-- The Supabase entry point (029's), with /api/inv/ routed here too.
CREATE OR REPLACE FUNCTION api_call(method text, path text, query jsonb, body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, extensions, pg_temp AS $$
DECLARE result jsonb; msg text; detail text; state text; ip text; me bigint := 0; key text; kept jsonb;
BEGIN
    ip := coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), '?');
    method := upper(coalesce(method, 'GET'));
    body := coalesce(body, '{}');
    BEGIN
        IF method = 'POST' AND coalesce(token, '') <> '' THEN
            me := api_player_of(token);
            PERFORM ac_before(me);
            key := CASE WHEN jsonb_typeof(body) = 'object' THEN body->>'key' END;
            IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
                kept := idem_get(me, key);
                IF kept IS NOT NULL THEN
                    RETURN jsonb_build_object('status', 200, 'body', kept);
                END IF;
            END IF;
        END IF;
        IF method = 'POST' AND path = '/api/auth/link' THEN
            result := auth_link(body, coalesce(token, ''));
        ELSIF path LIKE '/api/street/%' THEN
            result := street_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/places/%' THEN
            result := places_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/inv/%' THEN
            result := inv_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSE
            result := api_route(method, coalesce(path, ''), coalesce(query, '{}'), body, coalesce(token, ''), btrim(ip));
        END IF;
        IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
            PERFORM idem_put(me, key, coalesce(path, ''), result);
        END IF;
        RETURN jsonb_build_object('status', 200, 'body', result);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL;
        BEGIN
            IF me = 0 AND coalesce(token, '') <> '' THEN
                me := api_player_of(token);
            END IF;
            PERFORM ac_observe(me, btrim(ip), method, coalesce(path, ''), detail::int, msg);
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- recording evidence never breaks the answer
        END;
        RETURN jsonb_build_object('status', detail::int, 'body', jsonb_build_object('error', msg));
    WHEN serialization_failure OR deadlock_detected THEN
        RETURN jsonb_build_object('status', 503, 'body', jsonb_build_object('error', 'busy, try again'));
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
        RAISE LOG 'openwar api % %: % %', method, path, state, msg;
        RETURN jsonb_build_object('status', 500, 'body', jsonb_build_object('error', 'server error'));
    END;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'inv\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
