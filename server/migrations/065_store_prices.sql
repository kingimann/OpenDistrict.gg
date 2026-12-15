-- Every store its own stock and prices (owner, 2026-12-15: "markets that offer different things at different prices").
--
-- * Each store (a general store, a food store or a pawn shop) has a character, kept in store_profiles the first time it
--   is asked for (like a bank's terms, 059): a tier (budget, regular or premium, from store_tiers), a price level
--   within its tier's range, and its own rates at the goods counter.
-- * What it stocks: a wider range for each kind of store (store_stock), of which each store carries its own pick, by
--   tier (a premium store has watches and headphones; a budget store skips the dearer clothes). Picked the same way
--   every day for the same store, so the store keeps its character; restocked daily as before (032).
-- * What it asks: the item's price times the store's level, a small per-item difference, and one deal a day (an item
--   on sale). A pawn shop resells at its own level too.
-- * The goods market (045, 055): bought at a store's counter, goods cost that store's markup; sold there, it pays its
--   own buyback rate. The market screen shows the prices at the counter the player is at, and the stores nearby with
--   their rates, to compare.
-- Every number here is a setting or a row.

INSERT INTO settings (key, value) VALUES
    ('store.item_spread', '0.08'),     -- each item's price differs by up to this share between stores
    ('store.deal_off', '0.25'),        -- the daily deal's discount
    ('store.compare_km', '2'),         -- stores this close show on the market screen
    ('store.counter_spread', '0.06')   -- the goods counter's buyback differs by up to this share between stores
ON CONFLICT (key) DO NOTHING;

CREATE TABLE store_tiers (
    code       text PRIMARY KEY,
    label      text NOT NULL,
    blurb      text NOT NULL,
    price_min  double precision NOT NULL CHECK (price_min > 0),
    price_max  double precision NOT NULL CHECK (price_max >= price_min),
    buyback    double precision NOT NULL CHECK (buyback > 0),   -- what the goods counter pays, against the city's price
    weight     integer NOT NULL DEFAULT 1 CHECK (weight >= 0)
);
ALTER TABLE store_tiers ENABLE ROW LEVEL SECURITY;
INSERT INTO store_tiers (code, label, blurb, price_min, price_max, buyback, weight) VALUES
    ('budget',  'Budget',  'Cheap, and not much choice.',              0.80, 0.92, 0.94, 3),
    ('regular', 'Regular', 'The usual prices.',                        0.95, 1.08, 1.00, 4),
    ('premium', 'Premium', 'Dearer, with more on the shelves, and it pays more for goods.', 1.12, 1.30, 1.05, 2)
ON CONFLICT (code) DO NOTHING;

-- The range each kind of store draws from: the chance a store of a tier stocks an item (0 = never).
CREATE TABLE store_stock (
    venue_kind text NOT NULL,
    item       text NOT NULL REFERENCES item_kinds(code) ON DELETE CASCADE,
    budget     double precision NOT NULL DEFAULT 1,
    regular    double precision NOT NULL DEFAULT 1,
    premium    double precision NOT NULL DEFAULT 1,
    PRIMARY KEY (venue_kind, item)
);
ALTER TABLE store_stock ENABLE ROW LEVEL SECURITY;
INSERT INTO store_stock (venue_kind, item, budget, regular, premium) VALUES
    ('food', 'water', 1, 1, 1), ('food', 'soda', 1, 1, 1), ('food', 'sandwich', 0.6, 1, 1), ('food', 'chips', 1, 1, 1),
    ('food', 'energy_bar', 0.7, 0.9, 1), ('food', 'bandage', 0.5, 0.8, 1), ('food', 'first_aid', 0, 0.5, 1),
    ('shop', 'cap', 1, 1, 1), ('shop', 'hoodie', 1, 1, 1), ('shop', 'jacket', 0.2, 0.7, 1), ('shop', 'jeans', 1, 1, 1),
    ('shop', 'cargo_pants', 0.5, 0.8, 1), ('shop', 'sneakers', 0.8, 1, 1), ('shop', 'small_backpack', 1, 1, 1),
    ('shop', 'large_backpack', 0.2, 0.7, 1), ('shop', 'duffel', 0.6, 0.6, 0.8), ('shop', 'wallet', 0.3, 0.6, 1),
    ('shop', 'screwdriver', 1, 0.9, 0.6), ('shop', 'flashlight', 1, 0.9, 0.7), ('shop', 'water', 1, 1, 1), ('shop', 'chips', 1, 0.8, 0.5),
    ('shop', 'dumbbells', 0.4, 0.8, 1), ('shop', 'study_books', 0.5, 0.8, 1), ('shop', 'headphones', 0, 0.3, 0.9),
    ('shop', 'watch', 0, 0, 0.8),
    ('pawn', 'watch', 1, 1, 1), ('pawn', 'necklace', 0.4, 0.8, 1), ('pawn', 'headphones', 1, 1, 1), ('pawn', 'laptop', 0.5, 0.8, 1),
    ('pawn', 'small_backpack', 1, 1, 0.5), ('pawn', 'flashlight', 1, 0.8, 0.5), ('pawn', 'wallet', 0.6, 0.8, 1),
    ('pawn', 'lockpick', 0.5, 0.3, 0), ('pawn', 'screwdriver', 0.8, 0.5, 0.3)
ON CONFLICT (venue_kind, item) DO NOTHING;

CREATE TABLE store_profiles (
    venue_id   bigint PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
    tier       text NOT NULL REFERENCES store_tiers(code),
    price_mult double precision NOT NULL CHECK (price_mult > 0),
    buyback    double precision NOT NULL CHECK (buyback > 0)
);
ALTER TABLE store_profiles ENABLE ROW LEVEL SECURITY;

-- A number in [0, 1) from text, the same every time.
CREATE FUNCTION store_hash(t text) RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$ SELECT ((hashtext(t)::bigint & 2147483647) % 100000) / 100000.0 $$;

-- A store's character, made the first time (its tier by weight, its level within the tier, its counter's rate).
CREATE FUNCTION store_profile(v_id bigint) RETURNS store_profiles
LANGUAGE plpgsql AS $$
DECLARE r store_profiles; t store_tiers; pick double precision; total double precision; acc double precision := 0;
BEGIN
    SELECT * INTO r FROM store_profiles WHERE venue_id = v_id;
    IF r.venue_id IS NOT NULL THEN RETURN r; END IF;
    IF NOT EXISTS (SELECT 1 FROM venues WHERE id = v_id) THEN RETURN r; END IF;
    total := (SELECT sum(weight) FROM store_tiers);
    pick := store_hash('tier:' || v_id) * total;
    FOR t IN SELECT * FROM store_tiers WHERE weight > 0 ORDER BY price_min LOOP
        acc := acc + t.weight;
        EXIT WHEN pick < acc;
    END LOOP;
    INSERT INTO store_profiles (venue_id, tier, price_mult, buyback)
    VALUES (v_id, t.code, round((t.price_min + (t.price_max - t.price_min) * store_hash('level:' || v_id))::numeric, 3),
            round((t.buyback * (1 + setting_num('store.counter_spread', 0.06) * (2 * store_hash('buyback:' || v_id) - 1)))::numeric, 3))
    ON CONFLICT (venue_id) DO NOTHING;
    SELECT * INTO r FROM store_profiles WHERE venue_id = v_id;
    RETURN r;
END $$;

-- Whether this store carries this item (by its tier's chance, the same pick every day).
CREATE FUNCTION store_carries(v venues, item text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT store_hash('stock:' || v.id || ':' || item)
                            < CASE (SELECT tier FROM store_profiles WHERE venue_id = v.id)
                                  WHEN 'budget' THEN s.budget WHEN 'premium' THEN s.premium ELSE s.regular END
                     FROM store_stock s WHERE s.venue_kind = v.kind AND s.item = store_carries.item), false)
$$;

-- Today's deal at a store: one item it carries, a new one each day.
CREATE FUNCTION store_deal(v_id bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT i.kind FROM inv_items i JOIN inventories inv ON inv.id = i.inventory_id
    WHERE inv.venue_id = v_id AND inv.kind = 'shop'
      AND (SELECT price FROM item_kinds WHERE code = i.kind) > 0
    ORDER BY store_hash('deal:' || v_id || ':' || (now() AT TIME ZONE 'UTC')::date || ':' || i.kind) LIMIT 1
$$;

-- What a store asks for an item (032, at the store's level, with its difference per item and the day's deal).
CREATE OR REPLACE FUNCTION inv_price(inv inventories, kind text) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT greatest(1, ceil(k.price
        * CASE WHEN v.kind = 'pawn' THEN setting_num('inv.pawn_resell', 0.8) ELSE 1 END
        * coalesce(sp.price_mult, 1)
        * (1 + setting_num('store.item_spread', 0.08) * (2 * store_hash('price:' || v.id || ':' || inv_price.kind) - 1))
        * CASE WHEN store_deal(v.id) = inv_price.kind THEN 1 - setting_num('store.deal_off', 0.25) ELSE 1 END))::bigint
    FROM item_kinds k LEFT JOIN venues v ON v.id = inv.venue_id LEFT JOIN store_profiles sp ON sp.venue_id = v.id
    WHERE k.code = inv_price.kind
$$;

-- The shelves (057 and before) as this store keeps them: what it does not carry goes, what it carries from the wider
-- range comes, on the day the shelves fill.
ALTER FUNCTION inv_shop(bigint) RENAME TO inv_shop_065;
CREATE FUNCTION inv_shop(venue bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE sid bigint; inv inventories; v venues; it record; s integer; fresh boolean;
BEGIN
    SELECT * INTO v FROM venues WHERE id = venue;
    PERFORM store_profile(venue);
    sid := inv_shop_065(venue);
    SELECT * INTO inv FROM inventories WHERE id = sid;
    fresh := inv.created_at = now();
    IF NOT fresh OR NOT EXISTS (SELECT 1 FROM store_stock WHERE venue_kind = v.kind) THEN RETURN sid; END IF;
    DELETE FROM inv_items i WHERE i.inventory_id = sid AND NOT store_carries(v, i.kind)
        AND EXISTS (SELECT 1 FROM store_stock x WHERE x.venue_kind = v.kind AND x.item = i.kind);
    FOR it IN SELECT x.item, k.stack_max FROM store_stock x JOIN item_kinds k ON k.code = x.item
              WHERE x.venue_kind = v.kind AND store_carries(v, x.item)
                AND NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = sid AND i.kind = x.item) ORDER BY k.sort LOOP
        SELECT g INTO s FROM generate_series(0, inv.slots + 20) g
        WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = sid AND i.slot = g) ORDER BY g LIMIT 1;
        IF s >= inv.slots THEN
            UPDATE inventories SET slots = s + 1 WHERE id = sid;
            inv.slots := s + 1;
        END IF;
        INSERT INTO inv_items (inventory_id, slot, kind, qty)
        VALUES (sid, s, it.item, CASE WHEN it.stack_max > 1 THEN it.stack_max * 2 ELSE 2 + floor(random() * 2)::int END);
    END LOOP;
    RETURN sid;
END $$;

-- The store's character on its shelves (032's inventory JSON, for shops).
CREATE FUNCTION store_json(v_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p store_profiles := store_profile(v_id); t store_tiers; d text := store_deal(v_id);
BEGIN
    IF p.venue_id IS NULL THEN RETURN NULL; END IF;
    SELECT * INTO t FROM store_tiers WHERE code = p.tier;
    RETURN jsonb_build_object('tier', p.tier, 'tierLabel', t.label, 'blurb', t.blurb, 'priceLevel', p.price_mult, 'buyback', p.buyback,
        'deal', CASE WHEN d IS NOT NULL THEN jsonb_build_object('kind', d, 'label', (SELECT label FROM item_kinds WHERE code = d),
                     'off', setting_num('store.deal_off', 0.25)) END);
END $$;

ALTER FUNCTION inv_json(bigint) RENAME TO inv_json_065;
CREATE FUNCTION inv_json(inv_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := inv_json_065(inv_id); v bigint;
BEGIN
    IF r IS NULL THEN RETURN r; END IF;
    IF r->>'kind' <> 'shop' THEN RETURN r || jsonb_build_object('store', NULL); END IF;
    v := (SELECT venue_id FROM inventories WHERE id = inv_id);
    RETURN r || jsonb_build_object('store', store_json(v));
END $$;

-- ---------------------------------------------------------------- the goods counter

-- The counter rates in force for this transaction (set around a trade at a store).
CREATE FUNCTION store_rate(k text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT coalesce(nullif(current_setting('openwar.store_' || k, true), '')::float8, 1) $$;

ALTER FUNCTION emp_market_cost(integer, text, double precision) RENAME TO emp_market_cost_065;
CREATE FUNCTION emp_market_cost(region integer, good text, qty double precision) RETURNS bigint
LANGUAGE sql STABLE AS $$ SELECT ceil(emp_market_cost_065(region, good, qty) * store_rate('buy'))::bigint $$;

ALTER FUNCTION emp_market_sell(bigint, integer, text, double precision) RENAME TO emp_market_sell_065;
CREATE FUNCTION emp_market_sell(player bigint, region integer, good text, qty double precision) RETURNS bigint
LANGUAGE sql AS $$ SELECT floor(emp_market_sell_065(player, region, good, qty) * store_rate('sell'))::bigint $$;

-- The stores near the player (legal goods counters and fences), with their rates.
CREATE FUNCTION store_compare(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE here geometry := travel_position(player); km double precision := setting_num('store.compare_km', 2);
BEGIN
    IF here IS NULL THEN RETURN '[]'::jsonb; END IF;
    RETURN coalesce((SELECT jsonb_agg(place_json(v, (SELECT k FROM venue_kinds k WHERE k.code = v.kind))
            || jsonb_build_object('store', store_json(v.id),
                                  'metres', round(ST_Distance(v.place::geography, here::geography))) ORDER BY v.place <-> here)
        FROM (SELECT * FROM venues q WHERE q.kind IN ('shop', 'food', 'pawn') AND q.place && ST_Expand(here, km / 80.0)
                AND ST_DWithin(q.place::geography, here::geography, km * 1000) ORDER BY q.place <-> here LIMIT 8) v), '[]'::jsonb);
END $$;

-- The market at a counter: its prices in the list (ask times its level, bid times its buyback), and the stores nearby.
ALTER FUNCTION emp_market_view(bigint, jsonb) RENAME TO emp_market_view_065;
CREATE FUNCTION emp_market_view(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := emp_market_view_065(player, body); shop venues := go_at(player, ARRAY['shop', 'food']);
        fence venues := go_at(player, ARRAY['pawn', 'black']); ps store_profiles; pf store_profiles;
BEGIN
    IF shop.id IS NOT NULL THEN ps := store_profile(shop.id); END IF;
    IF fence.id IS NOT NULL AND fence.kind = 'pawn' THEN pf := store_profile(fence.id); END IF;
    IF ps.venue_id IS NOT NULL OR pf.venue_id IS NOT NULL THEN
        r := jsonb_set(r, '{goods}', (SELECT coalesce(jsonb_agg(CASE
                WHEN (g->>'legal')::boolean AND ps.venue_id IS NOT NULL
                    THEN g || jsonb_build_object('ask', round(((g->>'ask')::numeric * ps.price_mult::numeric), 2),
                                                 'bid', round(((g->>'bid')::numeric * ps.buyback::numeric), 2), 'counter', true)
                WHEN NOT (g->>'legal')::boolean AND pf.venue_id IS NOT NULL
                    THEN g || jsonb_build_object('ask', round(((g->>'ask')::numeric * pf.price_mult::numeric), 2),
                                                 'bid', round(((g->>'bid')::numeric * pf.buyback::numeric), 2), 'counter', true)
                ELSE g END), '[]'::jsonb) FROM jsonb_array_elements(r->'goods') g));
    END IF;
    RETURN r || jsonb_build_object('counter', CASE WHEN ps.venue_id IS NOT NULL THEN store_json(shop.id) || jsonb_build_object('name', shop.name) END,
        'fenceCounter', CASE WHEN pf.venue_id IS NOT NULL THEN store_json(fence.id) || jsonb_build_object('name', fence.name) END,
        'stores', store_compare(player));
END $$;

-- A trade at a counter: that store's markup and buyback for the one trade.
ALTER FUNCTION emp_market_action(bigint, text, jsonb) RENAME TO emp_market_action_065;
CREATE FUNCTION emp_market_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE g text := body->>'good'; v venues; p store_profiles; r jsonb;
BEGIN
    IF act IN ('buy', 'sell') AND g IS NOT NULL AND EXISTS (SELECT 1 FROM goods WHERE code = g) THEN
        v := go_at(player, go_trade_kinds(g));
        IF v.id IS NOT NULL AND v.kind IN ('shop', 'food', 'pawn') THEN
            p := store_profile(v.id);
            PERFORM set_config('openwar.store_buy', p.price_mult::text, true);
            PERFORM set_config('openwar.store_sell', p.buyback::text, true);
        END IF;
    END IF;
    r := emp_market_action_065(player, act, body);
    PERFORM set_config('openwar.store_buy', '', true);
    PERFORM set_config('openwar.store_sell', '', true);
    RETURN r;
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'store\_%' OR p.proname IN
                   ('inv_price', 'inv_shop', 'inv_shop_065', 'inv_json', 'inv_json_065', 'emp_market_cost', 'emp_market_cost_065',
                    'emp_market_sell', 'emp_market_sell_065', 'emp_market_view', 'emp_market_view_065',
                    'emp_market_action', 'emp_market_action_065')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
