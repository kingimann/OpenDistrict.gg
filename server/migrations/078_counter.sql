-- 078: buying, selling and using things at the counter, in the room (client/src/visit.ts), and fuel at the gas station.
-- The owner: "make a mini game for gas station where you can get fuel, allow to buy food and snacks and random stuff
-- from gas station"; "i want the buy and sell and interactions with items in mini game not in inventory"; "npc asks if
-- you want to pay cash or card, you can choose".
--
-- POST /api/places/use (in person, open, as every place action), new actions:
--   'counter'                      what is on the shelves (with prices), what the player can pay with, their pockets
--   'buy'   {kind, qty, pay}       off the shelf into the pockets, paid by pay: 'cash', 'debit' or 'credit'
--   'sell'  {slot, qty}            from the pockets to a pawn shop (inv.pawn_share of the price, in cash)
--   'eat'   {slot}                 eat, drink or use something from the pockets, there and then (inv_use)
--   'pump'                         at a gas station: the player's vehicles, their tanks, the price of a litre
--   'fuel'  {vehicle, litres, spilled, pay}   the pump: the litres put in (and any spilled), paid as at the till
-- Paying: cash from the pocket; debit from chequing (the debit card on you; the overdraft counts, 074); credit on the
-- credit card (on you, within the limit, 073).
-- Fuel: every vehicle has a tank (vehicle_models.tank_l) and fuel in it (vehicles.fuel_l, full to start); a job that
-- needs a vehicle burns fuel.job_share of its tank, and will not start on less.
-- The price of a litre changes every day, and from station to station (fuel_price).
-- Settings: fuel.price_l, fuel.day_swing, fuel.station_spread, fuel.job_share, fuel.spill_max.

INSERT INTO settings (key, value) VALUES
    ('fuel.price_l', '1.7'),        -- a litre at the pump
    ('fuel.job_share', '0.12'),     -- the share of its tank a job that needs a vehicle burns
    ('fuel.spill_max', '3')         -- the most litres a careless player can spill (and pay for)
ON CONFLICT (key) DO NOTHING;

-- ---- the price of a litre: it moves every day (the same for the whole city, within fuel.day_swing of fuel.price_l),
-- and each station asks a little more or less than the next (within fuel.station_spread)
INSERT INTO settings (key, value) VALUES ('fuel.day_swing', '0.15'), ('fuel.station_spread', '0.06') ON CONFLICT (key) DO NOTHING;
CREATE FUNCTION fuel_price(venue bigint, day date DEFAULT current_date) RETURNS numeric LANGUAGE sql STABLE AS $$
    SELECT round((setting_num('fuel.price_l', 1.7)
        * (1 + setting_num('fuel.day_swing', 0.15) * (2 * store_hash('fuel-day:' || day) - 1))
        * (1 + setting_num('fuel.station_spread', 0.06) * (2 * store_hash('fuel-station:' || venue) - 1)))::numeric, 2)
$$;

-- ---- fuel tanks
ALTER TABLE vehicle_models ADD COLUMN IF NOT EXISTS tank_l double precision NOT NULL DEFAULT 50 CHECK (tank_l >= 0);
UPDATE vehicle_models SET tank_l = CASE code WHEN 'bicycle' THEN 0 WHEN 'scooter' THEN 8 WHEN 'hatchback' THEN 40 WHEN 'sedan' THEN 55
    WHEN 'van' THEN 75 WHEN 'box_truck' THEN 150 WHEN 'semi' THEN 400 WHEN 'sports_car' THEN 65 WHEN 'armored_van' THEN 120 ELSE tank_l END;
ALTER TABLE vehicles ADD COLUMN IF NOT EXISTS fuel_l double precision;
UPDATE vehicles v SET fuel_l = m.tank_l FROM vehicle_models m WHERE m.code = v.model AND v.fuel_l IS NULL;
-- a new vehicle comes with a full tank
CREATE OR REPLACE FUNCTION vehicles_fill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.fuel_l IS NULL THEN NEW.fuel_l := (SELECT tank_l FROM vehicle_models WHERE code = NEW.model); END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS vehicles_fill ON vehicles;
CREATE TRIGGER vehicles_fill BEFORE INSERT ON vehicles FOR EACH ROW EXECUTE FUNCTION vehicles_fill();

-- ---- what a gas station sells: food, drinks and odds and ends
ALTER TABLE item_kinds DROP CONSTRAINT IF EXISTS item_kinds_use_check;
ALTER TABLE item_kinds ADD CONSTRAINT item_kinds_use_check CHECK (use IN ('eat', 'drink', 'heal', 'scratch'));
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, price, sort, use, restore, hunger, thirst, w, h) VALUES
    ('coffee',        'Coffee',        'coffee',    300, 4, 3, 38, 'drink', 25, 0, 12, 1, 1),
    ('slushie',       'Slushie',       'slushie',   450, 4, 3, 39, 'drink', 6, 0, 28, 1, 1),
    ('hot_dog',       'Hot dog',       'hotdog',    180, 4, 4, 40, 'eat', 8, 30, 0, 1, 1),
    ('candy_bar',     'Candy bar',     'candy',      50, 10, 2, 41, 'eat', 12, 10, 0, 1, 1),
    ('donut',         'Donut',         'donut',      90, 6, 2, 42, 'eat', 10, 16, 0, 1, 1),
    ('jerky',         'Beef jerky',    'jerky',      70, 6, 5, 43, 'eat', 4, 22, 0, 1, 1),
    ('scratch_card',  'Scratch card',  'scratch',     5, 10, 5, 44, 'scratch', 0, 0, 0, 1, 1),
    ('lighter',       'Lighter',       'lighter',    20, 1, 2, 74, NULL, 0, 0, 0, 1, 1),
    ('sunglasses',    'Sunglasses',    'shades',     40, 1, 18, 75, NULL, 0, 0, 0, 1, 1),
    ('air_freshener', 'Air freshener', 'freshener',  15, 5, 3, 76, NULL, 0, 0, 0, 1, 1)
ON CONFLICT (code) DO NOTHING;
INSERT INTO store_stock (venue_kind, item, budget, regular, premium) VALUES
    ('gas', 'water', 1, 1, 1), ('gas', 'soda', 1, 1, 1), ('gas', 'coffee', 1, 1, 1), ('gas', 'slushie', 0.6, 0.8, 0.9),
    ('gas', 'chips', 1, 1, 1), ('gas', 'candy_bar', 1, 1, 1), ('gas', 'donut', 0.8, 0.9, 1), ('gas', 'hot_dog', 0.7, 0.9, 1),
    ('gas', 'jerky', 0.6, 0.8, 1), ('gas', 'energy_bar', 0.8, 0.9, 1), ('gas', 'sandwich', 0.5, 0.8, 1),
    ('gas', 'scratch_card', 1, 1, 1), ('gas', 'lighter', 1, 1, 1), ('gas', 'air_freshener', 0.7, 0.9, 1),
    ('gas', 'sunglasses', 0.4, 0.6, 0.9), ('gas', 'flashlight', 0.5, 0.7, 0.8), ('gas', 'bandage', 0.4, 0.6, 0.8),
    ('food', 'coffee', 0.6, 0.8, 1), ('food', 'donut', 0.6, 0.8, 1), ('food', 'candy_bar', 0.8, 0.9, 1), ('food', 'jerky', 0.4, 0.6, 0.8),
    ('shop', 'sunglasses', 0.5, 0.7, 0.9), ('shop', 'lighter', 0.6, 0.8, 0.8)
ON CONFLICT (venue_kind, item) DO NOTHING;

-- the shelves of a gas station open too (032 opened only food stores, general stores and pawn shops)
CREATE OR REPLACE FUNCTION inv_open(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id bigint; v venues;
BEGIN
    IF body ? 'venue' THEN
        SELECT * INTO v FROM venues WHERE venues.id = (body->>'venue')::bigint;
        IF v.id IS NULL OR v.kind NOT IN ('food', 'shop', 'pawn', 'gas') THEN
            PERFORM api_fail(404, 'nothing for sale here');
        END IF;
        id := inv_shop(v.id);
    ELSE
        id := (body->>'inv')::bigint;
    END IF;
    PERFORM inv_reach(player, id);
    RETURN inv_view(player, id, NULL);
END $$;

-- ---- a scratch card: scratched in the pockets (or at the counter): usually nothing, sometimes a little, rarely a lot
INSERT INTO settings (key, value) VALUES
    ('scratch.small_p', '0.3'), ('scratch.small_min', '2'), ('scratch.small_max', '15'),
    ('scratch.big_p', '0.06'), ('scratch.big', '50'), ('scratch.jackpot_p', '0.005'), ('scratch.jackpot', '1000')
ON CONFLICT (key) DO NOTHING;
ALTER FUNCTION inv_use(bigint, jsonb) RENAME TO inv_use_078;
CREATE FUNCTION inv_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); s integer; it inv_items; r double precision; won bigint := 0; bal bigint; line text;
BEGIN
    BEGIN s := (body->>'slot')::int; EXCEPTION WHEN OTHERS THEN RETURN inv_use_078(player, body); END;
    SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s FOR UPDATE;
    IF it.kind IS DISTINCT FROM 'scratch_card' THEN RETURN inv_use_078(player, body); END IF;
    IF it.qty > 1 THEN UPDATE inv_items SET qty = qty - 1 WHERE inventory_id = mine AND slot = s;
    ELSE DELETE FROM inv_items WHERE inventory_id = mine AND slot = s; END IF;
    r := random();
    IF r < setting_num('scratch.jackpot_p', 0.005) THEN won := setting_num('scratch.jackpot', 1000)::bigint;
    ELSIF r < setting_num('scratch.jackpot_p', 0.005) + setting_num('scratch.big_p', 0.06) THEN won := setting_num('scratch.big', 50)::bigint;
    ELSIF r < setting_num('scratch.jackpot_p', 0.005) + setting_num('scratch.big_p', 0.06) + setting_num('scratch.small_p', 0.3) THEN
        won := setting_num('scratch.small_min', 2)::bigint + floor(random() * (setting_num('scratch.small_max', 15) - setting_num('scratch.small_min', 2) + 1))::bigint;
    END IF;
    IF won > 0 THEN
        won := least(won, greatest(0, cash_room(player, 'cash')));
        UPDATE players SET cash = cash + won WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, won, bal, 'scratch_card');
    END IF;
    line := CASE WHEN won >= setting_num('scratch.jackpot', 1000) THEN format('JACKPOT! The scratch card pays $%s!', won)
                 WHEN won >= setting_num('scratch.big', 50) THEN format('Three cherries! You win $%s.', won)
                 WHEN won > 0 THEN format('A small win: $%s.', won)
                 ELSE (ARRAY['No luck this time.', 'Nothing. So close!', 'Not a winner.'])[1 + floor(random() * 3)::int] END;
    RETURN inv_view(player, NULL, line);
END $$;

-- ---- paying at a counter: cash, debit or credit. The line's word for how; raises when it cannot be paid.
CREATE FUNCTION counter_pay(player bigint, cost bigint, how text, why text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE p players; c credit_cards; bal bigint;
BEGIN
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    IF how = 'cash' OR how IS NULL THEN
        IF p.cash < cost THEN PERFORM api_fail(409, format('that is $%s and you have $%s on you', cost, p.cash)); END IF;
        UPDATE players SET cash = cash - cost WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cost, bal, why);
        RETURN 'cash';
    ELSIF how = 'debit' THEN
        IF NOT bank_card_on_me(player) THEN PERFORM api_fail(409, 'you have no debit card on you'); END IF;
        PERFORM od_settle(player);
        IF p.bank + od_room(player) < cost THEN PERFORM api_fail(409, 'card declined: not enough in your account'); END IF;
        UPDATE players SET bank = bank - cost WHERE id = player;
        INSERT INTO ledger (player_id, amount, balance, kind, note) VALUES (player, 0, p.cash, why, format('$%s by debit card', cost));
        RETURN 'debit card';
    ELSIF how = 'credit' THEN
        PERFORM card_settle(player);
        SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open' FOR UPDATE;
        IF c.id IS NULL OR NOT card_on_me(player) THEN PERFORM api_fail(409, 'you have no credit card on you'); END IF;
        IF c.balance + cost > c.limit_amt THEN PERFORM api_fail(409, 'card declined: over your credit limit'); END IF;
        UPDATE credit_cards SET balance = balance + cost WHERE id = c.id;
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note) VALUES (player, 0, p.cash, 'card_charge', c.id, format('$%s on the credit card (%s)', cost, why));
        RETURN 'credit card';
    END IF;
    PERFORM api_fail(400, 'pay how? cash, debit or credit');
    RETURN NULL;
END $$;

-- what the player can pay with now (for the till's "cash or card?")
CREATE FUNCTION counter_wallet(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players; c credit_cards;
BEGIN
    SELECT * INTO p FROM players WHERE id = player;
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open';
    RETURN jsonb_build_object('cash', p.cash,
        'debit', CASE WHEN bank_card_on_me(player) THEN p.bank + od_room(player) END,
        'credit', CASE WHEN c.id IS NOT NULL AND card_on_me(player) THEN greatest(0, c.limit_amt - c.balance) END);
END $$;

-- the shelves and the pockets, as the counter shows them
CREATE FUNCTION counter_json(player bigint, v venues) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE sid bigint; inv inventories; mine bigint := inv_player(player);
BEGIN
    IF v.kind IN ('food', 'shop', 'pawn', 'gas') THEN
        sid := inv_shop(v.id);
        SELECT * INTO inv FROM inventories WHERE id = sid;
    END IF;
    RETURN jsonb_build_object(
        'stock', CASE WHEN sid IS NULL THEN '[]'::jsonb ELSE coalesce((SELECT jsonb_agg(jsonb_build_object('kind', i.kind, 'label', k.label, 'icon', k.icon,
                'qty', i.qty, 'price', inv_price(inv, i.kind), 'use', k.use, 'hunger', k.hunger, 'thirst', k.thirst, 'energy', k.restore, 'health', k.health)
                ORDER BY k.sort, i.kind)
            FROM (SELECT kind, sum(qty)::int AS qty FROM inv_items WHERE inventory_id = sid GROUP BY kind) i JOIN item_kinds k ON k.code = i.kind), '[]') END,
        'store', CASE WHEN sid IS NULL THEN NULL ELSE store_json(v.id) END,
        'wallet', counter_wallet(player),
        'pockets', coalesce((SELECT jsonb_agg(jsonb_build_object('slot', i.slot, 'kind', i.kind, 'label', k.label, 'icon', k.icon, 'qty', i.qty, 'use', k.use,
                'sell', CASE WHEN v.kind = 'pawn' AND k.price > 0 AND i.kind NOT IN ('cash', 'dirty_cash', 'debit_card', 'credit_card') AND i.kind NOT LIKE 'phone\_%'
                             THEN floor(k.price * setting_num('inv.pawn_share', 0.4))::bigint END) ORDER BY i.slot)
            FROM inv_items i JOIN item_kinds k ON k.code = i.kind WHERE i.inventory_id = mine AND i.slot >= 0 AND i.kind NOT IN ('cash', 'dirty_cash')), '[]'));
END $$;

ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_pre_counter;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := body->>'action'; v venues; n integer; inv inventories; sid bigint; mine bigint; k item_kinds; it inv_items; cost bigint;
        how text; s integer; left_n integer; got integer; line text; r jsonb; veh vehicles; m vehicle_models; litres double precision;
        spilled double precision; bal bigint;
BEGIN
    IF act NOT IN ('counter', 'buy', 'sell', 'eat', 'pump', 'fuel') OR act IS NULL THEN RETURN places_use_pre_counter(player, body); END IF;
    -- in person and open: the checks every place action makes (029)
    PERFORM places_use_pre_counter(player, jsonb_build_object('place', body->'place', 'action', 'look'));
    SELECT * INTO v FROM venues WHERE id = (body->>'place')::bigint;
    mine := inv_player(player);
    IF act IN ('buy', 'sell') AND v.kind NOT IN ('food', 'shop', 'pawn', 'gas') THEN PERFORM api_fail(404, 'nothing for sale here'); END IF;
    IF act IN ('pump', 'fuel') AND v.kind <> 'gas' THEN PERFORM api_fail(404, 'there is no pump here'); END IF;

    IF act = 'buy' THEN
        BEGIN n := greatest(1, least(10, coalesce((body->>'qty')::int, 1))); EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how many?'); END;
        sid := inv_shop(v.id);
        SELECT * INTO inv FROM inventories WHERE id = sid;
        SELECT * INTO k FROM item_kinds WHERE code = body->>'kind';
        IF k.code IS NULL OR coalesce((SELECT sum(qty) FROM inv_items WHERE inventory_id = sid AND kind = k.code), 0) < n THEN
            PERFORM api_fail(409, 'they have none of that left');
        END IF;
        cost := inv_price(inv, k.code) * n;
        how := counter_pay(player, cost, body->>'pay', 'buy');
        -- off the shelf
        left_n := n;
        FOR it IN SELECT * FROM inv_items WHERE inventory_id = sid AND kind = k.code ORDER BY slot FOR UPDATE LOOP
            EXIT WHEN left_n <= 0;
            IF it.qty > left_n THEN UPDATE inv_items SET qty = qty - left_n WHERE inventory_id = sid AND slot = it.slot; left_n := 0;
            ELSE DELETE FROM inv_items WHERE inventory_id = sid AND slot = it.slot; left_n := left_n - it.qty; END IF;
        END LOOP;
        -- into the pockets: onto a stack of the same with room, then into free places
        left_n := n;
        FOR it IN SELECT * FROM inv_items WHERE inventory_id = mine AND kind = k.code AND slot >= 0 AND qty < k.stack_max ORDER BY slot FOR UPDATE LOOP
            EXIT WHEN left_n <= 0;
            got := least(left_n, k.stack_max - it.qty);
            UPDATE inv_items SET qty = qty + got WHERE inventory_id = mine AND slot = it.slot;
            left_n := left_n - got;
        END LOOP;
        WHILE left_n > 0 LOOP
            SELECT d.w, d.h INTO it.qty, s FROM inv_dims(k.code, '{}'::jsonb) d;   -- (w into qty, h into s, for a moment)
            s := inv_place(mine, it.qty, s, NULL);
            IF s IS NULL THEN PERFORM api_fail(409, 'no room in your pockets for that'); END IF;
            got := least(left_n, k.stack_max);
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, k.code, got, '{}'::jsonb);
            left_n := left_n - got;
        END LOOP;
        PERFORM inv_check(mine);
        line := format('Bought %s for $%s (%s).', CASE WHEN n > 1 THEN n || ' × ' || k.label ELSE k.label END, cost, how);

    ELSIF act = 'sell' THEN
        IF v.kind <> 'pawn' THEN PERFORM api_fail(409, 'they do not buy things here: try a pawn shop'); END IF;
        BEGIN s := (body->>'slot')::int; n := greatest(1, coalesce((body->>'qty')::int, 1)); EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which?'); END;
        SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = s AND s >= 0 FOR UPDATE;
        SELECT * INTO k FROM item_kinds WHERE code = it.kind;
        IF it.kind IS NULL OR k.price <= 0 OR it.kind IN ('cash', 'dirty_cash', 'debit_card', 'credit_card') OR it.kind LIKE 'phone\_%' THEN
            PERFORM api_fail(409, 'they will not buy that');
        END IF;
        n := least(n, it.qty);
        cost := floor(k.price * setting_num('inv.pawn_share', 0.4))::bigint * n;
        IF it.qty > n THEN UPDATE inv_items SET qty = qty - n WHERE inventory_id = mine AND slot = s;
        ELSE DELETE FROM inv_items WHERE inventory_id = mine AND slot = s; END IF;
        -- onto the pawn shop's shelf (a new place at the end)
        sid := inv_shop(v.id);
        SELECT coalesce(max(slot), -1) + 1 INTO s FROM inv_items WHERE inventory_id = sid;
        UPDATE inventories SET slots = greatest(slots, s + 1) WHERE id = sid;
        INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (sid, s, k.code, n, coalesce(it.meta, '{}'::jsonb));
        UPDATE players SET cash = cash + cost WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, cost, bal, 'sell');
        line := format('Sold %s for $%s.', CASE WHEN n > 1 THEN n || ' × ' || k.label ELSE k.label END, cost);

    ELSIF act = 'eat' THEN
        r := inv_use(player, jsonb_build_object('slot', body->'slot'));
        line := r->>'line';

    ELSIF act = 'pump' THEN
        RETURN jsonb_build_object('line', 'Pick a pump.', 'cash', (SELECT cash FROM players WHERE id = player), 'bank', (SELECT bank FROM players WHERE id = player),
            'priceL', fuel_price(v.id), 'yesterday', fuel_price(v.id, current_date - 1), 'spillMax', setting_num('fuel.spill_max', 3), 'wallet', counter_wallet(player),
            'vehicles', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'name', mm.name, 'class', mm.class, 'tank', mm.tank_l,
                'fuel', round(coalesce(x.fuel_l, mm.tank_l)::numeric, 1)) ORDER BY x.id)
                FROM vehicles x JOIN vehicle_models mm ON mm.code = x.model WHERE x.player_id = player AND mm.tank_l > 0), '[]'));

    ELSIF act = 'fuel' THEN
        BEGIN
            litres := (body->>'litres')::double precision;
            spilled := greatest(0, least(setting_num('fuel.spill_max', 3), coalesce((body->>'spilled')::double precision, 0)));
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how much?'); END;
        SELECT * INTO veh FROM vehicles WHERE id = (body->>'vehicle')::bigint AND player_id = player FOR UPDATE;
        IF veh.id IS NULL THEN PERFORM api_fail(404, 'that is not your vehicle'); END IF;
        SELECT * INTO m FROM vehicle_models WHERE code = veh.model;
        IF m.tank_l <= 0 THEN PERFORM api_fail(409, 'that runs on legs'); END IF;
        litres := least(litres, m.tank_l - coalesce(veh.fuel_l, m.tank_l));
        IF litres IS NULL OR litres < 0.5 THEN PERFORM api_fail(409, 'the tank is full'); END IF;
        cost := greatest(1, ceil((litres + spilled) * fuel_price(v.id)))::bigint;
        how := counter_pay(player, cost, body->>'pay', 'fuel');
        UPDATE vehicles SET fuel_l = least(m.tank_l, coalesce(fuel_l, m.tank_l) + litres) WHERE id = veh.id;
        line := format('%s L in the %s for $%s (%s).%s', round(litres::numeric, 1), m.name, cost, how,
            CASE WHEN spilled > 0.05 THEN format(' %s L spilled on the forecourt.', round(spilled::numeric, 1)) ELSE '' END);
    END IF;
    RETURN jsonb_build_object('line', coalesce(line, ''), 'cash', (SELECT cash FROM players WHERE id = player), 'bank', (SELECT bank FROM players WHERE id = player))
        || CASE WHEN act = 'fuel' THEN '{}'::jsonb ELSE counter_json(player, v) END;
END $$;

-- ---- a job that needs a vehicle burns fuel; one too low on fuel stays home
ALTER FUNCTION emp_activity_start(bigint, jsonb) RENAME TO emp_activity_start_pre_fuel;
CREATE FUNCTION emp_activity_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE a activities; veh vehicles; m vehicle_models; need double precision; r jsonb; used bigint;
BEGIN
    SELECT * INTO a FROM activities WHERE code = body->>'code' AND enabled;
    IF a.vehicle IS NOT NULL THEN
        -- the vehicle the job would take (044's choice)
        SELECT v.* INTO veh FROM vehicles v JOIN vehicle_models mm ON mm.code = v.model
        WHERE v.player_id = player AND mm.class = a.vehicle AND v.condition >= 20
          AND NOT EXISTS (SELECT 1 FROM routes rt WHERE rt.vehicle_id = v.id AND rt.active)
        ORDER BY v.condition DESC LIMIT 1;
        IF veh.id IS NOT NULL THEN
            SELECT * INTO m FROM vehicle_models WHERE code = veh.model;
            need := m.tank_l * setting_num('fuel.job_share', 0.12);
            IF need > 0 AND coalesce(veh.fuel_l, m.tank_l) < need THEN
                PERFORM api_fail(409, format('your %s is low on fuel (%s L; this takes %s L): fill up at a gas station', lower(m.name),
                    round(coalesce(veh.fuel_l, 0)::numeric, 1), round(need::numeric, 1)));
            END IF;
        END IF;
    END IF;
    r := emp_activity_start_pre_fuel(player, body);
    IF need > 0 THEN
        SELECT vehicle_id INTO used FROM activity_runs WHERE player_id = player AND NOT done ORDER BY id DESC LIMIT 1;
        UPDATE vehicles SET fuel_l = greatest(0, coalesce(fuel_l, need) - need) WHERE id = used;
    END IF;
    RETURN r;
END $$;
