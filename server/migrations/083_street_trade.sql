-- 083: trading with people on the street (owner, 2026-12-15: "allow users to trade with npcs"). 070 lets a player
-- sell one thing a day to a passer-by; now passers-by also sell. Everyone on the street carries a few things today
-- (two to four, from street.trade_items, picked by who they are and the day: the same person offers the same things
-- all day, something else tomorrow), each at its store price times a markup (more from the well dressed). A player
-- buys each thing once a day from each person; it goes into their pockets, paid in cash. Selling is 070's, unchanged.
-- Police officers and gang members do not trade; neither do the angry or the scared.
--
-- POST /api/empire/street-trade {ped, at, name, mood, action: "look"} -> {line, stock: [{code, label, icon, price, sold}], cash}
--                               {..., action: "buy", code}         -> {line, bought, price, stock, cash}
--                               {..., action: "sell", slot}        -> 070's sale, with the stock

INSERT INTO settings (key, value) VALUES
    ('street.trade_items', 'water,soda,chips,candy_bar,energy_bar,coffee,lighter,sunglasses,scratch_card,bandage,flashlight,screwdriver,headphones,watch,air_freshener,jerky'),
    ('street.trade_min', '2'),
    ('street.trade_max', '4'),
    ('street.trade_markup', '1.25'),        -- of the store price
    ('street.trade_markup_rich', '1.6')     -- the well dressed ask more (and carry dearer things)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS street_trades (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped        text NOT NULL,
    day        date NOT NULL,
    code       text NOT NULL,
    price      bigint NOT NULL,
    at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, ped, day, code)
);
ALTER TABLE street_trades ENABLE ROW LEVEL SECURITY;

-- What this person carries to sell today, and what has been bought from them by this player.
CREATE OR REPLACE FUNCTION street_stock(player bigint, ped text, rich boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH pool AS (
        SELECT k.code, k.label, k.icon, k.price, row_number() OVER (ORDER BY street_hash01(ped || ':' || current_date || ':' || k.code)) AS n
        FROM item_kinds k
        WHERE k.code = ANY (string_to_array(coalesce((SELECT value FROM settings WHERE key = 'street.trade_items'), ''), ','))
          AND k.price > 0
          -- the well dressed carry the dearer things, the rest the cheaper ones
          AND (rich OR k.price <= 60)
    ), howmany AS (
        SELECT (setting_num('street.trade_min', 2) + floor(street_hash01(ped || ':' || current_date || ':n')
                * (setting_num('street.trade_max', 4) - setting_num('street.trade_min', 2) + 1)))::int AS n
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'label', p.label, 'icon', p.icon,
               'price', greatest(1, round(p.price * setting_num(CASE WHEN rich THEN 'street.trade_markup_rich' ELSE 'street.trade_markup' END, 1.25)))::bigint,
               'sold', EXISTS (SELECT 1 FROM street_trades t WHERE t.player_id = player AND t.ped = street_stock.ped AND t.day = current_date AND t.code = p.code))
             ORDER BY p.n), '[]'::jsonb)
    FROM pool p, howmany h WHERE p.n <= h.n
$$;

CREATE OR REPLACE FUNCTION street_trade(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'look'); pt geometry; c street_contacts; pr jsonb; rich boolean;
        stock jsonb; o jsonb; k item_kinds; price bigint; bal bigint; inv bigint; s integer; w integer; h integer;
        r jsonb; ex inv_items;
BEGIN
    pt := street_check(player, body);
    c := street_contact(player, body);
    IF coalesce(body->>'as', '') = 'police' THEN PERFORM api_fail(400, 'an officer will not trade with you'); END IF;
    IF street_gang_of(c.ped, pt) IS NOT NULL THEN
        RETURN jsonb_build_object('line', 'I''m not a shop. Beat it.', 'stock', '[]'::jsonb, 'cash', (SELECT cash FROM players WHERE id = player));
    END IF;
    IF c.mood IN ('angry', 'scared') THEN
        RETURN jsonb_build_object('line', 'I''m not trading with you.', 'stock', '[]'::jsonb, 'cash', (SELECT cash FROM players WHERE id = player));
    END IF;
    pr := street_profile(c.ped, pt);
    rich := coalesce(pr->>'wealth', '') = 'well-dressed';
    stock := street_stock(player, c.ped, rich);
    IF act = 'look' THEN
        RETURN jsonb_build_object('line', CASE WHEN jsonb_array_length(stock) = 0 THEN 'I''ve got nothing on me.'
                                              ELSE 'Here''s what I''ve got. Cash only.' END,
                                  'stock', stock, 'cash', (SELECT cash FROM players WHERE id = player));
    ELSIF act = 'buy' THEN
        SELECT x INTO o FROM jsonb_array_elements(stock) x WHERE x->>'code' = body->>'code';
        IF o IS NULL THEN PERFORM api_fail(404, 'they do not have that'); END IF;
        IF (o->>'sold')::boolean THEN
            RETURN jsonb_build_object('line', 'That was the only one.', 'stock', stock, 'cash', (SELECT cash FROM players WHERE id = player));
        END IF;
        price := (o->>'price')::bigint;
        SELECT * INTO k FROM item_kinds WHERE code = o->>'code';
        inv := inv_player(player);
        -- into the pockets: onto a stack of the same with room, else a free place
        SELECT * INTO ex FROM inv_items WHERE inventory_id = inv AND kind = k.code AND slot >= 0 AND qty < k.stack_max ORDER BY slot LIMIT 1 FOR UPDATE;
        IF ex.kind IS NOT NULL THEN
            UPDATE inv_items SET qty = qty + 1 WHERE inventory_id = inv AND slot = ex.slot;
        ELSE
            SELECT d.w, d.h INTO w, h FROM inv_dims(k.code, '{}'::jsonb) d;
            s := inv_place(inv, w, h, NULL);
            IF s IS NULL THEN PERFORM api_fail(409, 'no room in your pockets for that'); END IF;
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv, s, k.code, 1, '{}'::jsonb);
        END IF;
        bal := street_pay(player, -price, 'street_buy');
        IF bal IS NULL THEN PERFORM api_fail(402, format('that is $%s and you do not have that much cash on you', price)); END IF;
        PERFORM inv_check(inv);
        INSERT INTO street_trades (player_id, ped, day, code, price) VALUES (player, c.ped, current_date, k.code, price);
        UPDATE street_contacts SET rel = least(10, rel + 1) WHERE player_id = player AND ped = c.ped;
        RETURN jsonb_build_object('line', format('%s, $%s. Pleasure doing business.', k.label, price), 'bought', k.code, 'price', price,
                                  'stock', street_stock(player, c.ped, rich), 'cash', bal);
    ELSIF act = 'sell' THEN
        r := street_act(player, body);   -- 070's sale (one thing a day to each person)
        RETURN jsonb_build_object('line', r->>'line', 'sold', r->'sold', 'price', r->'price', 'stock', stock, 'cash', r->'cash');
    END IF;
    PERFORM api_fail(400, 'look, buy or sell?');
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_083;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'POST' AND rtrim(path, '/') = '/api/empire/street-trade' THEN RETURN street_trade(player, body); END IF;
    RETURN empire_request_083(player, method, path, body);
END $$;
REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb), empire_request_083(bigint, text, text, jsonb),
    street_trade(bigint, jsonb), street_stock(bigint, text, boolean) FROM PUBLIC;
