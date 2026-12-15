-- The empire layer, part 3: businesses, production chains, logistics and the market (docs/EMPIRE.md).
--
-- One framework for every kind of business: a business type is a row with an optional recipe (inputs → outputs per
-- cycle), goods it sells to customers, staff it needs, a base rate, running costs and storage. A farm has no inputs, a
-- factory turns raw goods into parts, a shop sells what it is stocked with, a laundromat also launders dirty money, a
-- lab speeds research, a warehouse stores. Upgrades are rows with effects (capacity, demand, storage, staff, quality,
-- cost, automation). Businesses settle on a timestamp: what the time since the last settlement allowed, limited by
-- staff, inputs, storage, customers and the offline window, never more.
--
-- Goods move between your businesses on delivery routes (a vehicle and a driver), or through the market: an NPC market
-- per city whose prices move with what players sell and buy (and drift back), and player sell orders.

INSERT INTO settings (key, value) VALUES
    ('business.base_slots', '1'),              -- businesses before ranks and research
    ('business.property_income_share', '0.3'), -- a building you run a business in earns this share of its rent
    ('business.refund_share', '0.25'),
    ('business.markup_min', '0.6'),
    ('business.markup_max', '3'),
    ('business.elasticity', '1.6'),
    ('business.rep_half_life_h', '24'),
    ('market.spread', '0.12'),
    ('market.fee', '0.04'),                    -- on player sales
    ('market.half_life_h', '12'),              -- price pressure fades by half in this time
    ('market.depth_mult', '1'),
    ('market.order_days', '3'),
    ('market.price_band', '4'),                -- player orders within 1/x .. x times the market price
    ('market.contraband_notoriety', '0.01'),   -- per unit of contraband sold to the market
    ('logistics.load_hours', '0.25'),
    ('logistics.road_factor', '1.3')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE business_types (
    code               text PRIMARY KEY,
    name               text NOT NULL,
    sector             text NOT NULL,                  -- legit, criminal, logistics, research
    description        text NOT NULL DEFAULT '',
    property_categories text[] NOT NULL,               -- where it can be opened
    setup_cost         bigint NOT NULL,
    base_rate          double precision NOT NULL DEFAULT 0,   -- recipe cycles per hour
    staff_needed       integer NOT NULL DEFAULT 1,
    staff_max          integer NOT NULL DEFAULT 4,
    operating_hour     double precision NOT NULL DEFAULT 0,
    recipe             jsonb NOT NULL DEFAULT '{}',    -- {"in": {good: qty}, "out": {good: qty}}
    sells              text[] NOT NULL DEFAULT '{}',   -- goods its customers buy
    demand             double precision NOT NULL DEFAULT 0,   -- customers' units per hour, per good, before modifiers
    base_storage       double precision NOT NULL DEFAULT 50,
    launder_rate       double precision NOT NULL DEFAULT 0,   -- dirty dollars per hour it can wash
    research_rate      double precision NOT NULL DEFAULT 0,   -- research speed it adds
    logistics          double precision NOT NULL DEFAULT 0,   -- delivery capacity it adds to all your routes
    req                jsonb NOT NULL DEFAULT '{}',
    sort               integer NOT NULL DEFAULT 100
);
ALTER TABLE business_types ENABLE ROW LEVEL SECURITY;

CREATE TABLE business_upgrades (
    code          text PRIMARY KEY,
    business_type text NOT NULL,                       -- a type's code, or '*' for every type
    name          text NOT NULL,
    description   text NOT NULL DEFAULT '',
    max_level     integer NOT NULL DEFAULT 5,
    cost          bigint NOT NULL,
    cost_growth   double precision NOT NULL DEFAULT 1.6,
    effects       jsonb NOT NULL,                      -- per level: capacity, demand, storage, staff, quality, cost, automation, offline
    needs         jsonb NOT NULL DEFAULT '{}',         -- other upgrades of the same business: {code: level}
    req           jsonb NOT NULL DEFAULT '{}',
    sort          integer NOT NULL DEFAULT 100
);
ALTER TABLE business_upgrades ENABLE ROW LEVEL SECURITY;

CREATE TABLE businesses (
    id            bigserial PRIMARY KEY,
    player_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    property_id   bigint NOT NULL UNIQUE REFERENCES properties(id) ON DELETE CASCADE,
    type          text NOT NULL REFERENCES business_types(code),
    name          text NOT NULL,
    upgrades      jsonb NOT NULL DEFAULT '{}',
    reputation    double precision NOT NULL DEFAULT 40 CHECK (reputation BETWEEN 0 AND 100),
    prices        jsonb NOT NULL DEFAULT '{}',          -- markup per good sold (1 = the market price)
    auto_restock  boolean NOT NULL DEFAULT true,
    auto_sell     boolean NOT NULL DEFAULT false,
    open          boolean NOT NULL DEFAULT true,
    settled_at    timestamptz NOT NULL DEFAULT now(),
    invested      bigint NOT NULL DEFAULT 0,
    revenue_total bigint NOT NULL DEFAULT 0,
    report        jsonb,
    opened_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE businesses ENABLE ROW LEVEL SECURITY;
CREATE INDEX businesses_player ON businesses (player_id);

CREATE TABLE business_stock (
    business_id bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    good        text NOT NULL REFERENCES goods(code),
    qty         double precision NOT NULL DEFAULT 0 CHECK (qty >= -1e-6),
    PRIMARY KEY (business_id, good)
);
ALTER TABLE business_stock ENABLE ROW LEVEL SECURITY;

CREATE TABLE routes (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    from_id     bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    to_id       bigint NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
    good        text NOT NULL REFERENCES goods(code),
    vehicle_id  bigint REFERENCES vehicles(id) ON DELETE SET NULL,
    driver_id   bigint REFERENCES staff(id) ON DELETE SET NULL,
    active      boolean NOT NULL DEFAULT true,
    settled_at  timestamptz NOT NULL DEFAULT now(),
    moved       double precision NOT NULL DEFAULT 0,
    report      jsonb,
    CHECK (from_id <> to_id)
);
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;
CREATE INDEX routes_player ON routes (player_id);
CREATE UNIQUE INDEX routes_vehicle ON routes (vehicle_id) WHERE active;

-- ---------------------------------------------------------------- the market

CREATE TABLE market_state (
    region_id  integer NOT NULL REFERENCES regions(id) ON DELETE CASCADE,
    good       text NOT NULL REFERENCES goods(code) ON DELETE CASCADE,
    pressure   double precision NOT NULL DEFAULT 0,     -- + bought out (dearer), - flooded (cheaper)
    updated_at timestamptz NOT NULL DEFAULT now(),
    volume     double precision NOT NULL DEFAULT 0,
    PRIMARY KEY (region_id, good)
);
ALTER TABLE market_state ENABLE ROW LEVEL SECURITY;

CREATE TABLE market_trades (
    id         bigserial PRIMARY KEY,
    region_id  integer NOT NULL,
    good       text NOT NULL,
    qty        double precision NOT NULL,
    price      double precision NOT NULL,              -- per unit
    buyer_id   bigint,                                  -- NULL: the market
    seller_id  bigint,
    fee        bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE market_trades ENABLE ROW LEVEL SECURITY;
CREATE INDEX market_trades_good ON market_trades (region_id, good, created_at);
CREATE INDEX market_trades_player ON market_trades (seller_id, created_at);

CREATE TABLE market_history (
    region_id integer NOT NULL,
    good      text NOT NULL,
    hour      timestamptz NOT NULL,
    price     double precision NOT NULL,
    volume    double precision NOT NULL DEFAULT 0,
    PRIMARY KEY (region_id, good, hour)
);
ALTER TABLE market_history ENABLE ROW LEVEL SECURITY;

CREATE TABLE market_orders (
    id         bigserial PRIMARY KEY,
    seller_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    region_id  integer NOT NULL REFERENCES regions(id),
    good       text NOT NULL REFERENCES goods(code),
    qty        double precision NOT NULL CHECK (qty >= 0),
    price      double precision NOT NULL CHECK (price > 0),
    source_id  bigint,                                  -- the business the goods came from (NULL: storage)
    status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'filled', 'cancelled', 'expired')),
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
ALTER TABLE market_orders ENABLE ROW LEVEL SECURITY;
CREATE INDEX market_orders_open ON market_orders (region_id, good, price) WHERE status = 'open';

CREATE FUNCTION emp_market_pressure(region integer, g text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT pressure * power(0.5, extract(epoch FROM now() - updated_at) / 3600.0 / setting_num('market.half_life_h', 12))
                     FROM market_state WHERE region_id = region AND good = g), 0)
$$;

-- the market's middle price for a good in a city
CREATE FUNCTION emp_market_mid(region integer, g text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT gd.base_price * sqrt(coalesce((SELECT price_factor FROM regions WHERE id = region), 1)) * emp_index()
           * exp(emp_market_pressure(region, g)) * (1 + coalesce(emp_event_mod(region, 'good.' || g), 0))
    FROM goods gd WHERE gd.code = g
$$;

CREATE FUNCTION emp_market_depth(g text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT greatest(1, depth * setting_num('market.depth_mult', 1)) FROM goods WHERE code = g $$;

CREATE FUNCTION emp_market_push(region integer, g text, delta double precision, qty double precision) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO market_state (region_id, good, pressure, updated_at, volume) VALUES (region, g, emp_clamp(delta, -3, 3), now(), qty)
    ON CONFLICT (region_id, good) DO UPDATE SET
        pressure = emp_clamp(market_state.pressure * power(0.5, extract(epoch FROM now() - market_state.updated_at) / 3600.0
                   / setting_num('market.half_life_h', 12)) + delta, -3, 3),
        updated_at = now(), volume = market_state.volume + qty
$$;

-- what the market pays for q units now (the price falls as you sell), and records the sale
CREATE FUNCTION emp_market_sell(player bigint, region integer, g text, q double precision) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE d double precision := emp_market_depth(g); mid double precision := emp_market_mid(region, g); got bigint; legal boolean;
BEGIN
    IF q <= 0 THEN RETURN 0; END IF;
    got := floor(mid * d * (1 - exp(-q / d)) * (1 - setting_num('market.spread', 0.12) / 2));
    PERFORM emp_market_push(region, g, -q / d, q);
    INSERT INTO market_trades (region_id, good, qty, price, buyer_id, seller_id) VALUES (region, g, q, got / q, NULL, player);
    SELECT gd.legal INTO legal FROM goods gd WHERE gd.code = g;
    IF NOT legal THEN
        UPDATE players SET notoriety = notoriety + q * setting_num('market.contraband_notoriety', 0.01) * greatest(0.05, 1 - emp_mod(player, 'activity.heat')),
            notoriety_at = now() WHERE id = player;
    END IF;
    PERFORM emp_track(player, 'goods_sold', q);
    RETURN got;
END $$;

-- what q units cost from the market now (dearer as you buy); records nothing (emp_market_bought does)
CREATE FUNCTION emp_market_cost(region integer, g text, q double precision) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT ceil(emp_market_mid(region, g) * emp_market_depth(g) * (exp(least(q, 3 * emp_market_depth(g)) / emp_market_depth(g)) - 1)
                * (1 + setting_num('market.spread', 0.12) / 2))::bigint
$$;
CREATE FUNCTION emp_market_bought(player bigint, region integer, g text, q double precision, paid bigint) RETURNS void
LANGUAGE sql AS $$
    SELECT emp_market_push(region, g, q / emp_market_depth(g), q);
    INSERT INTO market_trades (region_id, good, qty, price, buyer_id, seller_id) VALUES (region, g, q, paid / greatest(q, 1e-9), player, NULL);
$$;

-- ---------------------------------------------------------------- business numbers

CREATE FUNCTION emp_business_effects(b businesses) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE acc jsonb := '{}'; u business_upgrades; lvl integer;
BEGIN
    FOR u IN SELECT * FROM business_upgrades WHERE b.upgrades ? code LOOP
        lvl := (b.upgrades->>u.code)::int;
        acc := emp_effects_add(acc, u.effects, lvl);
    END LOOP;
    RETURN acc;
END $$;

CREATE FUNCTION emp_business_staff_max(b record) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE bb businesses;
BEGIN
    SELECT * INTO bb FROM businesses WHERE id = b.id;
    RETURN (SELECT staff_max FROM business_types WHERE code = bb.type) + floor(coalesce((emp_business_effects(bb)->>'staff')::float8, 0))::int;
END $$;

CREATE FUNCTION emp_business_storage(b businesses) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT (t.base_storage + p.area_m2 * greatest(1, p.levels) * c.storage_per_m2 * 0.5)
           * (1 + coalesce((emp_business_effects(b)->>'storage')::float8, 0) + emp_mod(b.player_id, 'business.storage')
                + coalesce(emp_property_effect(p.id, 'storage'), 0))
    FROM business_types t, properties p, categories c WHERE t.code = b.type AND p.id = b.property_id AND c.code = p.category
$$;

CREATE FUNCTION emp_business_used(b bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(s.qty * g.volume), 0) FROM business_stock s JOIN goods g ON g.code = s.good WHERE s.business_id = b
$$;

CREATE FUNCTION emp_stock(b bigint, g text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT qty FROM business_stock WHERE business_id = b AND good = g), 0) $$;

CREATE FUNCTION emp_stock_add(b bigint, g text, q double precision) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO business_stock (business_id, good, qty) VALUES (b, g, greatest(0, q))
    ON CONFLICT (business_id, good) DO UPDATE SET qty = greatest(0, business_stock.qty + q)
$$;

-- the place of a business, for territory and events
CREATE FUNCTION emp_business_place(b businesses) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('hood', p.hood_key, 'district', p.district_key, 'region', p.region_id,
        'country', (SELECT country FROM regions WHERE id = p.region_id),
        'street', p.street, 'streetKey', CASE WHEN p.street IS NOT NULL THEN p.region_id || ':' || lower(p.street) END)
    FROM properties p WHERE p.id = b.property_id
$$;

-- how well-off a neighbourhood is (0.6 .. 1.4): the condition of its buildings
CREATE FUNCTION emp_prosperity(hood text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT 0.6 + 0.8 * coalesce(avg(condition), 70) / 100.0 FROM (SELECT condition FROM properties WHERE hood_key = hood LIMIT 400) x
$$;

-- staff at a business: workers' output, and the bonuses salespeople, accountants and managers bring
CREATE FUNCTION emp_business_staffing(b businesses) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'work', coalesce(sum(emp_staff_eff(s, 'business')), 0),
        'sales', coalesce(sum(CASE WHEN s.role = 'salesperson' THEN 0.12 * emp_staff_eff(s) ELSE 0 END), 0),
        'thrift', coalesce(sum(CASE WHEN s.role = 'accountant' THEN 0.1 * emp_staff_eff(s) ELSE 0 END), 0),
        'manager', coalesce(max(CASE WHEN s.role = 'manager' THEN emp_staff_eff(s) END), 0),
        'guard', coalesce(sum(CASE WHEN s.role = 'guard' THEN emp_staff_eff(s) ELSE 0 END), 0),
        'count', count(s.id))
    FROM staff s WHERE s.assignment = 'business' AND s.assign_id = b.id
$$;

-- what happens to a business's income after it is paid (051 replaces this: franchise royalties)
CREATE FUNCTION emp_business_income(b businesses, income bigint) RETURNS void LANGUAGE sql AS $$ SELECT $$;

-- Settles a business from settled_at to now: production within the offline window, sales, restocking, laundering,
-- running costs, reputation. Returns the report it also keeps.
CREATE FUNCTION emp_business_settle(b businesses, until_at timestamptz) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t business_types; p properties; eff jsonb; st jsonb; h double precision; h_all double precision; place jsonb;
        region integer; staff_factor double precision; rate double precision; cycles double precision; lim text[] := '{}';
        g text; q double precision; room double precision; net_vol double precision := 0; markup double precision;
        demand double precision; sold double precision; price double precision; revenue double precision := 0; sold_j jsonb := '{}';
        produced jsonb := '{}'; consumed jsonb := '{}'; restock bigint := 0; cost bigint; paid bigint; operating double precision;
        autosold bigint := 0; size double precision; rep_target double precision; stockout boolean := false; tb double precision;
        washed bigint := 0; stash bigint; need double precision; have double precision; buy_q double precision; cap double precision;
        prosper double precision;
BEGIN
    SELECT * INTO t FROM business_types WHERE code = b.type;
    SELECT * INTO p FROM properties WHERE id = b.property_id;
    h_all := extract(epoch FROM now() - b.settled_at) / 3600.0;
    h := greatest(0, extract(epoch FROM least(now(), until_at) - b.settled_at) / 3600.0);
    IF h_all < 1 / 120.0 THEN RETURN b.report; END IF;
    IF NOT b.open OR p.owner_player_id IS DISTINCT FROM b.player_id THEN
        UPDATE businesses SET settled_at = now() WHERE id = b.id;
        RETURN b.report;
    END IF;
    IF h < h_all - 1e-6 THEN lim := lim || 'offline'::text; END IF;
    eff := emp_business_effects(b);
    st := emp_business_staffing(b);
    place := emp_business_place(b);
    region := p.region_id;
    tb := coalesce(emp_territory_bonus(b.player_id, place, 'business'), 0);
    staff_factor := CASE WHEN t.staff_needed = 0 THEN 1 ELSE least(1.25, (st->>'work')::float8 / t.staff_needed) END;
    staff_factor := greatest(staff_factor, 0.5 * least(1, coalesce((eff->>'automation')::float8, 0)));
    IF staff_factor < 0.999 THEN lim := lim || 'staff'::text; END IF;
    rate := t.base_rate * (1 + coalesce((eff->>'capacity')::float8, 0) + emp_mod(b.player_id, 'business.capacity') + tb
                              + 0.1 * (st->>'manager')::float8)
            * staff_factor * (0.5 + 0.5 * greatest(p.condition, 30) / 100.0);
    room := greatest(0, emp_business_storage(b) - emp_business_used(b.id));
    cycles := rate * h;
    -- the recipe: inputs (bought from the market if allowed and short), storage room for what comes out
    IF t.recipe ? 'in' AND cycles > 0 THEN
        FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(t.recipe->'in') LOOP
            need := cycles * q; have := emp_stock(b.id, g);
            IF b.auto_restock AND have < need THEN
                buy_q := least(need - have, 3 * emp_market_depth(g));
                cost := emp_market_cost(region, g, buy_q);
                paid := emp_charge(b.player_id, cost, 'supplies', b.id);
                buy_q := buy_q * paid / greatest(cost, 1);
                IF buy_q > 0 THEN
                    PERFORM emp_market_bought(b.player_id, region, g, buy_q, paid);
                    PERFORM emp_stock_add(b.id, g, buy_q);
                    restock := restock + paid;
                END IF;
                have := have + buy_q;
            END IF;
            IF have < need THEN
                cycles := least(cycles, have / q);
                lim := lim || 'inputs'::text;
            END IF;
            net_vol := net_vol - q * (SELECT volume FROM goods WHERE code = g);
        END LOOP;
    END IF;
    IF t.recipe ? 'out' AND cycles > 0 THEN
        SELECT net_vol + coalesce(sum(value::text::float8 * gd.volume), 0) INTO net_vol FROM jsonb_each(t.recipe->'out') o JOIN goods gd ON gd.code = o.key;
        IF net_vol > 0 AND cycles * net_vol > room THEN
            cycles := room / net_vol;
            lim := lim || 'storage'::text;
        END IF;
        FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(coalesce(t.recipe->'in', '{}')) LOOP
            PERFORM emp_stock_add(b.id, g, -cycles * q);
            consumed := consumed || jsonb_build_object(g, round((cycles * q)::numeric, 1));
        END LOOP;
        FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(t.recipe->'out') LOOP
            PERFORM emp_stock_add(b.id, g, cycles * q * (1 + coalesce((eff->>'yield')::float8, 0)));
            produced := produced || jsonb_build_object(g, round((cycles * q * (1 + coalesce((eff->>'yield')::float8, 0)))::numeric, 1));
            PERFORM emp_track(b.player_id, 'goods_produced', cycles * q);
        END LOOP;
    END IF;
    -- customers
    size := emp_clamp(sqrt(p.area_m2 * greatest(1, p.levels) / 200.0), 0.5, 4);
    prosper := emp_prosperity(p.hood_key);
    FOREACH g IN ARRAY t.sells LOOP
        markup := emp_clamp(coalesce((b.prices->>g)::float8, 1.2), setting_num('business.markup_min', 0.6), setting_num('business.markup_max', 3));
        price := emp_market_mid(region, g) * markup;
        demand := t.demand * size * prosper * (0.5 + b.reputation / 100.0) * power(1 / markup, setting_num('business.elasticity', 1.6))
                  * (1 + coalesce((eff->>'demand')::float8, 0) + emp_mod(b.player_id, 'business.demand') + (st->>'sales')::float8 + tb
                       + coalesce(emp_event_mod(region, 'business.demand'), 0)) * h;
        have := emp_stock(b.id, g);
        IF have < demand AND b.auto_restock AND NOT (t.recipe->'out' ? g) THEN
            buy_q := least(demand - have, room + have, 3 * emp_market_depth(g));
            IF buy_q > 0 THEN
                cost := emp_market_cost(region, g, buy_q);
                paid := emp_charge(b.player_id, cost, 'supplies', b.id);
                buy_q := buy_q * paid / greatest(cost, 1);
                IF buy_q > 0 THEN
                    PERFORM emp_market_bought(b.player_id, region, g, buy_q, paid);
                    PERFORM emp_stock_add(b.id, g, buy_q);
                    restock := restock + paid;
                    have := have + buy_q;
                END IF;
            END IF;
        END IF;
        sold := least(demand, have);
        IF sold < demand * 0.98 AND demand > 0.01 THEN stockout := true; END IF;
        IF sold > 0 THEN
            PERFORM emp_stock_add(b.id, g, -sold);
            revenue := revenue + sold * price;
            sold_j := sold_j || jsonb_build_object(g, round(sold::numeric, 1));
            PERFORM emp_track(b.player_id, 'goods_sold', sold);
        END IF;
    END LOOP;
    IF stockout THEN lim := lim || 'stock'::text; END IF;
    -- producers can sell what they make straight to the market
    IF b.auto_sell AND t.recipe ? 'out' THEN
        FOR g IN SELECT key FROM jsonb_each(t.recipe->'out') WHERE NOT (key = ANY (t.sells)) LOOP
            q := emp_stock(b.id, g);
            IF q > 0.5 THEN
                autosold := autosold + emp_market_sell(b.player_id, region, g, q);
                PERFORM emp_stock_add(b.id, g, -q);
            END IF;
        END LOOP;
    END IF;
    -- laundering through the till
    IF t.launder_rate > 0 THEN
        SELECT pe.stash INTO stash FROM player_empire pe WHERE pe.player_id = b.player_id FOR UPDATE;
        cap := t.launder_rate * h * staff_factor * (1 + coalesce((eff->>'launder')::float8, 0) + emp_mod(b.player_id, 'launder.rate'));
        washed := least(coalesce(stash, 0), floor(cap))::bigint;
        IF washed > 0 THEN
            UPDATE player_empire SET stash = player_empire.stash - washed WHERE player_id = b.player_id;
            PERFORM emp_credit(b.player_id, floor(washed * (1 - greatest(0.05, 0.2 - emp_mod(b.player_id, 'launder.fee')
                                                                           - (st->>'thrift')::float8)))::bigint, 'laundered', b.id);
            PERFORM emp_flow(b.player_id, 'dirty', -washed);
        END IF;
    END IF;
    -- money
    IF revenue + autosold >= 1 THEN
        PERFORM emp_credit(b.player_id, floor(revenue + autosold)::bigint, 'business', b.id);
        PERFORM emp_track(b.player_id, 'earned_business', revenue + autosold);
        PERFORM emp_business_income(b, floor(revenue + autosold)::bigint);   -- 051: franchise royalties and brand bonus
    END IF;
    operating := t.operating_hour * emp_index() * h
                 * greatest(0.3, 1 - coalesce((eff->>'cost')::float8, 0) - emp_mod(b.player_id, 'business.cost') - (st->>'thrift')::float8);
    paid := emp_charge(b.player_id, floor(operating)::bigint, 'operating', b.id);
    -- reputation follows prices, quality, stock and the state of the building
    rep_target := emp_clamp(45 + 30 * (1.2 - coalesce((SELECT avg(emp_clamp(coalesce((b.prices->>x)::float8, 1.2), 0.6, 3)) FROM unnest(t.sells) x), 1.2))
        + 8 * coalesce((eff->>'quality')::float8, 0) + 15 * (p.condition - 60) / 100.0
        - CASE WHEN stockout THEN 15 ELSE 0 END - CASE WHEN paid < floor(operating) THEN 20 ELSE 0 END, 0, 100);
    IF array_length(t.sells, 1) > 0 THEN
        b.reputation := emp_clamp(rep_target + (b.reputation - rep_target) * power(0.5, h_all / setting_num('business.rep_half_life_h', 24)), 0, 100);
    END IF;
    IF h > 0 THEN
        PERFORM emp_influence_add(b.player_id, place, setting_num('territory.business_per_hour', 0.4) * h * (1 + 0.3 * (SELECT count(*) FROM jsonb_object_keys(b.upgrades))));
    END IF;
    b.report := jsonb_build_object('hours', round(h_all::numeric, 2), 'activeHours', round(h::numeric, 2), 'cycles', round(cycles::numeric, 2),
        'rate', round(rate::numeric, 2), 'produced', produced, 'consumed', consumed, 'sold', sold_j,
        'revenue', floor(revenue + autosold), 'autosold', autosold, 'supplies', restock, 'operating', floor(operating),
        'unpaid', greatest(0, floor(operating) - paid), 'laundered', washed, 'limits', to_jsonb(lim), 'staffFactor', round(staff_factor::numeric, 2),
        'at', now());
    UPDATE businesses SET settled_at = now(), reputation = b.reputation, report = b.report,
        revenue_total = revenue_total + floor(revenue + autosold)::bigint WHERE id = b.id;
    RETURN b.report;
END $$;

-- ---------------------------------------------------------------- delivery routes

CREATE FUNCTION emp_route_numbers(r routes) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v vehicles; d double precision; speed double precision; cargo double precision; round_h double precision; drv staff;
BEGIN
    SELECT * INTO v FROM vehicles WHERE id = r.vehicle_id;
    SELECT * INTO drv FROM staff WHERE id = r.driver_id;
    SELECT ST_Distance(a.centroid::geography, c.centroid::geography) / 1000.0 * setting_num('logistics.road_factor', 1.3) INTO d
    FROM businesses ba JOIN properties a ON a.id = ba.property_id, businesses bc JOIN properties c ON c.id = bc.property_id
    WHERE ba.id = r.from_id AND bc.id = r.to_id;
    d := greatest(0.3, coalesce(d, 1));
    IF v.id IS NULL THEN RETURN jsonb_build_object('km', d, 'perHour', 0); END IF;
    speed := emp_vehicle_stat(v, 'speed') * (1 + emp_mod(r.player_id, 'logistics.speed')) * (0.5 + 0.5 * v.condition / 100.0);
    cargo := emp_vehicle_stat(v, 'cargo') * (1 + emp_mod(r.player_id, 'logistics.capacity')
             + coalesce((SELECT sum(t.logistics) FROM businesses b JOIN business_types t ON t.code = b.type WHERE b.player_id = r.player_id), 0))
             * CASE WHEN drv.id IS NULL THEN 0 ELSE emp_staff_eff(drv, 'route') END;
    round_h := 2 * d / greatest(speed, 1) + setting_num('logistics.load_hours', 0.25);
    RETURN jsonb_build_object('km', round(d::numeric, 2), 'speed', round(speed::numeric), 'cargo', round(cargo::numeric, 1),
        'roundHours', round(round_h::numeric, 3), 'perHour', round((cargo / round_h)::numeric, 2),
        'fuelPerTrip', round((2 * d * emp_vehicle_stat(v, 'fuel') * emp_index() * greatest(0.3, 1 - emp_mod(r.player_id, 'logistics.cost')))::numeric, 2));
END $$;

CREATE FUNCTION emp_routes_settle(player bigint, until_at timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r routes; n jsonb; h double precision; q double precision; room double precision; trips double precision; vol double precision;
        bto businesses; v vehicles; fuel bigint;
BEGIN
    FOR r IN SELECT * FROM routes WHERE player_id = player AND active FOR UPDATE LOOP
        h := greatest(0, extract(epoch FROM least(now(), until_at) - r.settled_at) / 3600.0);
        SELECT * INTO v FROM vehicles WHERE id = r.vehicle_id;
        IF v.id IS NULL OR r.driver_id IS NULL OR v.condition < 20 THEN
            UPDATE routes SET active = false, settled_at = now(), report = jsonb_build_object('stopped',
                CASE WHEN v.id IS NULL THEN 'no vehicle' WHEN r.driver_id IS NULL THEN 'no driver' ELSE 'vehicle needs repair' END) WHERE id = r.id;
            PERFORM emp_note(player, 'route.stopped', 'A delivery route stopped: ' || CASE WHEN v.id IS NULL THEN 'no vehicle.'
                WHEN r.driver_id IS NULL THEN 'no driver.' ELSE 'the vehicle needs repair.' END);
            CONTINUE;
        END IF;
        IF h < 1 / 120.0 THEN CONTINUE; END IF;
        n := emp_route_numbers(r);
        SELECT * INTO bto FROM businesses WHERE id = r.to_id;
        SELECT volume INTO vol FROM goods WHERE code = r.good;
        room := greatest(0, emp_business_storage(bto) - emp_business_used(bto.id)) / greatest(vol, 0.001);
        q := least((n->>'perHour')::float8 * h, emp_stock(r.from_id, r.good), room);
        trips := CASE WHEN (n->>'cargo')::float8 > 0 THEN ceil(q / (n->>'cargo')::float8) ELSE 0 END;
        IF q > 0 THEN
            PERFORM emp_stock_add(r.from_id, r.good, -q);
            PERFORM emp_stock_add(r.to_id, r.good, q);
            fuel := ceil(trips * (n->>'fuelPerTrip')::float8);
            PERFORM emp_charge(player, fuel, 'fuel', r.id);
            UPDATE vehicles SET condition = greatest(0, condition - trips * emp_vehicle_stat(v, 'wear')) WHERE id = v.id;
            PERFORM emp_track(player, 'goods_moved', q);
        END IF;
        UPDATE routes SET settled_at = now(), moved = moved + q,
            report = jsonb_build_object('hours', round(h::numeric, 2), 'moved', round(q::numeric, 1), 'trips', trips, 'fuel', coalesce(fuel, 0)) || n
        WHERE id = r.id;
    END LOOP;
END $$;

-- ---------------------------------------------------------------- businesses: views and actions

CREATE FUNCTION emp_business_slots(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT floor(setting_num('business.base_slots', 1) + emp_mod(player, 'business.slots'))::int $$;

CREATE FUNCTION emp_business_json(b businesses, full_view boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE t business_types; p properties; eff jsonb := emp_business_effects(b); j jsonb;
BEGIN
    SELECT * INTO t FROM business_types WHERE code = b.type;
    SELECT * INTO p FROM properties WHERE id = b.property_id;
    j := jsonb_build_object('id', b.id, 'name', b.name, 'type', b.type, 'typeName', t.name, 'sector', t.sector, 'propertyId', b.property_id,
        'address', coalesce(p.housenumber || ' ', '') || coalesce(p.street, ''), 'region', p.region_id,
        'lon', ST_X(p.centroid), 'lat', ST_Y(p.centroid),
        'reputation', round(b.reputation::numeric)::float8, 'open', b.open, 'autoRestock', b.auto_restock, 'autoSell', b.auto_sell,
        'report', b.report, 'revenueTotal', b.revenue_total, 'invested', b.invested,
        'staff', (SELECT count(*) FROM staff WHERE assignment = 'business' AND assign_id = b.id), 'staffNeeded', t.staff_needed,
        'staffMax', emp_business_staff_max(b),
        'storage', round(emp_business_storage(b)::numeric, 1), 'used', round(emp_business_used(b.id)::numeric, 1),
        'stock', (SELECT coalesce(jsonb_object_agg(good, round(qty::numeric, 1)), '{}') FROM business_stock WHERE business_id = b.id AND qty > 0.05));
    IF full_view THEN
        j := j || jsonb_build_object('recipe', t.recipe, 'sells', to_jsonb(t.sells), 'baseRate', t.base_rate, 'operating', t.operating_hour,
            'launderRate', t.launder_rate, 'researchRate', t.research_rate, 'effects', eff, 'description', t.description,
            'prices', (SELECT coalesce(jsonb_object_agg(g, jsonb_build_object('markup', coalesce((b.prices->>g)::float8, 1.2),
                         'market', round(emp_market_mid(p.region_id, g)::numeric, 2))), '{}') FROM unnest(t.sells) g),
            'staffList', (SELECT coalesce(jsonb_agg(emp_staff_json(s)), '[]') FROM staff s WHERE s.assignment = 'business' AND s.assign_id = b.id),
            'upgrades', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', u.code, 'name', u.name, 'description', u.description,
                    'level', coalesce((b.upgrades->>u.code)::int, 0), 'max', u.max_level, 'effects', u.effects,
                    'cost', ceil(u.cost * power(u.cost_growth, coalesce((b.upgrades->>u.code)::int, 0)) * emp_index() * (1 - emp_mod(b.player_id, 'purchase.discount'))),
                    'needs', u.needs, 'missing', emp_req(b.player_id, u.req) || coalesce((SELECT jsonb_agg(jsonb_build_object('key', 'upgrade:' || n.key,
                        'text', format('%s level %s', (SELECT name FROM business_upgrades WHERE code = n.key), n.value)))
                        FROM jsonb_each_text(u.needs) n WHERE coalesce((b.upgrades->>n.key)::int, 0) < n.value::int), '[]')) ORDER BY u.sort, u.code), '[]')
                FROM business_upgrades u WHERE u.business_type IN (b.type, '*')),
            'routes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'from', r.from_id, 'to', r.to_id, 'good', r.good, 'active', r.active,
                    'report', r.report)), '[]') FROM routes r WHERE r.from_id = b.id OR r.to_id = b.id));
    END IF;
    RETURN j;
END $$;

CREATE FUNCTION emp_businesses_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    RETURN jsonb_build_object('slots', emp_business_slots(player),
        'businesses', (SELECT coalesce(jsonb_agg(emp_business_json(b, false) ORDER BY b.id), '[]') FROM businesses b WHERE b.player_id = player),
        'types', (SELECT jsonb_agg(jsonb_build_object('code', t.code, 'name', t.name, 'sector', t.sector, 'description', t.description,
                'categories', to_jsonb(t.property_categories), 'setupCost', ceil(t.setup_cost * emp_index() * (1 - emp_mod(player, 'purchase.discount'))),
                'recipe', t.recipe, 'sells', to_jsonb(t.sells), 'staffNeeded', t.staff_needed, 'operating', t.operating_hour,
                'baseRate', t.base_rate, 'launderRate', t.launder_rate, 'researchRate', t.research_rate, 'logistics', t.logistics,
                'missing', emp_req(player, t.req)) ORDER BY t.sort, t.code) FROM business_types t),
        'free', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'category', p.category,
                'address', coalesce(p.housenumber || ' ', '') || coalesce(p.street, ''), 'area', round(p.area_m2::numeric))), '[]')
            FROM properties p WHERE p.owner_player_id = player AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.property_id = p.id)
              AND p.id IS DISTINCT FROM (SELECT home_property_id FROM players WHERE id = player)),
        'routes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'from', r.from_id, 'to', r.to_id, 'good', r.good,
                'vehicle', r.vehicle_id, 'driver', r.driver_id, 'active', r.active, 'moved', round(r.moved::numeric, 1), 'report', r.report,
                'numbers', emp_route_numbers(r)) ORDER BY r.id), '[]') FROM routes r WHERE r.player_id = player),
        'goods', (SELECT jsonb_agg(jsonb_build_object('code', code, 'name', name, 'category', category, 'volume', volume, 'legal', legal) ORDER BY sort, code) FROM goods));
END $$;

CREATE FUNCTION emp_business_get(player bigint, body jsonb) RETURNS businesses
LANGUAGE plpgsql AS $$
DECLARE b businesses;
BEGIN
    BEGIN
        SELECT * INTO b FROM businesses WHERE id = (body->>'id')::bigint AND player_id = player FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which business?');
    END;
    IF b.id IS NULL THEN PERFORM api_fail(404, 'no such business of yours'); END IF;
    RETURN b;
END $$;

CREATE FUNCTION emp_business_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b businesses; t business_types; p properties; u business_upgrades; lvl integer; cost bigint; line text; g text; q double precision;
        mk double precision; got bigint; vol double precision; room double precision; fit double precision;
BEGIN
    IF act = 'open' THEN
        SELECT * INTO t FROM business_types WHERE code = body->>'type';
        IF t.code IS NULL THEN PERFORM api_fail(404, 'no such kind of business'); END IF;
        BEGIN
            SELECT * INTO p FROM properties WHERE id = (body->>'property')::bigint FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'where?');
        END;
        IF p.id IS NULL OR p.owner_player_id IS DISTINCT FROM player THEN PERFORM api_fail(403, 'you have to own the building'); END IF;
        IF NOT p.category = ANY (t.property_categories) THEN
            PERFORM api_fail(409, format('a %s needs a building of this kind: %s', lower(t.name), array_to_string(t.property_categories, ', ')));
        END IF;
        IF EXISTS (SELECT 1 FROM businesses WHERE property_id = p.id) THEN PERFORM api_fail(409, 'there is already a business there'); END IF;
        IF p.id = (SELECT home_property_id FROM players WHERE id = player) THEN PERFORM api_fail(409, 'you live there'); END IF;
        IF p.lien THEN PERFORM api_fail(409, 'the building has a tax lien'); END IF;
        IF (SELECT count(*) FROM businesses WHERE player_id = player) >= emp_business_slots(player) THEN
            PERFORM api_fail(409, format('you can run %s businesses: climb the ranks and research management for more', emp_business_slots(player)));
        END IF;
        PERFORM emp_req_need(player, t.req, 'A ' || lower(t.name));
        cost := ceil(t.setup_cost * emp_index() * (1 - emp_mod(player, 'purchase.discount')));
        PERFORM emp_pay(player, cost, 'business_setup', p.id);
        INSERT INTO businesses (player_id, property_id, type, name, invested, prices)
        VALUES (player, p.id, t.code, CASE WHEN coalesce(btrim(body->>'name'), '') <> '' THEN clean_business_name(body->>'name') ELSE made_up_name(p.id, p.category) END, cost,
                (SELECT coalesce(jsonb_object_agg(x, 1.2), '{}') FROM unnest(t.sells) x))
        RETURNING * INTO b;
        PERFORM emp_track(player, 'businesses_opened', 1);
        line := format('%s is open (%s).', b.name, emp_usd(cost));
        RETURN emp_businesses_view(player) || jsonb_build_object('line', line, 'business', emp_business_json(b, true));
    END IF;
    b := emp_business_get(player, body);
    SELECT * INTO t FROM business_types WHERE code = b.type;
    PERFORM emp_business_settle(b, (SELECT active_at FROM player_empire WHERE player_id = player) + make_interval(hours => emp_offline_hours(player)::int));
    SELECT * INTO b FROM businesses WHERE id = b.id;
    IF act = 'view' THEN
        RETURN jsonb_build_object('business', emp_business_json(b, true));
    ELSIF act = 'upgrade' THEN
        SELECT * INTO u FROM business_upgrades WHERE code = body->>'code' AND business_type IN (b.type, '*');
        IF u.code IS NULL THEN PERFORM api_fail(404, 'no such upgrade here'); END IF;
        lvl := coalesce((b.upgrades->>u.code)::int, 0);
        IF lvl >= u.max_level THEN PERFORM api_fail(409, 'already at the top level'); END IF;
        PERFORM emp_req_need(player, u.req, u.name);
        IF EXISTS (SELECT 1 FROM jsonb_each_text(u.needs) n WHERE coalesce((b.upgrades->>n.key)::int, 0) < n.value::int) THEN
            PERFORM api_fail(403, u.name || ' needs ' || (SELECT string_agg(format('%s level %s', (SELECT name FROM business_upgrades WHERE code = n.key), n.value), ', ')
                FROM jsonb_each_text(u.needs) n WHERE coalesce((b.upgrades->>n.key)::int, 0) < n.value::int));
        END IF;
        cost := ceil(u.cost * power(u.cost_growth, lvl) * emp_index() * (1 - emp_mod(player, 'purchase.discount')));
        PERFORM emp_pay(player, cost, 'business_upgrade', b.id);
        UPDATE businesses SET upgrades = upgrades || jsonb_build_object(u.code, lvl + 1), invested = invested + cost WHERE id = b.id;
        PERFORM emp_track(player, 'upgrades_bought', 1);
        line := format('%s: %s level %s (%s).', b.name, u.name, lvl + 1, emp_usd(cost));
    ELSIF act = 'price' THEN
        g := body->>'good';
        IF NOT g = ANY (t.sells) THEN PERFORM api_fail(400, 'it does not sell that'); END IF;
        BEGIN mk := (body->>'markup')::float8; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'what price?'); END;
        IF mk IS NULL OR mk < setting_num('business.markup_min', 0.6) OR mk > setting_num('business.markup_max', 3) THEN
            PERFORM api_fail(400, format('between %s and %s times the market price', setting_num('business.markup_min', 0.6), setting_num('business.markup_max', 3)));
        END IF;
        UPDATE businesses SET prices = prices || jsonb_build_object(g, round(mk::numeric, 2)) WHERE id = b.id;
        line := format('%s sells %s at %s× the market price.', b.name, (SELECT name FROM goods WHERE code = g), round(mk::numeric, 2));
    ELSIF act = 'toggle' THEN
        UPDATE businesses SET auto_restock = coalesce((body->>'autoRestock')::boolean, auto_restock),
            auto_sell = coalesce((body->>'autoSell')::boolean, auto_sell), open = coalesce((body->>'open')::boolean, open) WHERE id = b.id;
        line := 'Saved.';
    ELSIF act = 'sell' THEN
        g := body->>'good'; q := least(coalesce((body->>'qty')::float8, 0), emp_stock(b.id, g));
        IF q <= 0 THEN PERFORM api_fail(400, 'nothing to sell'); END IF;
        got := emp_market_sell(player, (SELECT region_id FROM properties WHERE id = b.property_id), g, q);
        PERFORM emp_stock_add(b.id, g, -q);
        PERFORM emp_credit(player, got, 'market', b.id);
        line := format('Sold %s %s to the market for %s.', round(q::numeric, 1), (SELECT name FROM goods WHERE code = g), emp_usd(got));
    ELSIF act = 'buy' THEN
        g := body->>'good'; q := coalesce((body->>'qty')::float8, 0);
        SELECT volume INTO vol FROM goods WHERE code = g;
        IF vol IS NULL OR q <= 0 THEN PERFORM api_fail(400, 'buy what?'); END IF;
        room := greatest(0, emp_business_storage(b) - emp_business_used(b.id)) / vol;
        IF q > room + 1e-6 THEN PERFORM api_fail(409, format('room for %s more', floor(room))); END IF;
        IF q > 3 * emp_market_depth(g) THEN PERFORM api_fail(409, 'the market cannot supply that much at once'); END IF;
        cost := emp_market_cost((SELECT region_id FROM properties WHERE id = b.property_id), g, q);
        PERFORM emp_pay(player, cost, 'supplies', b.id);
        PERFORM emp_market_bought(player, (SELECT region_id FROM properties WHERE id = b.property_id), g, q, cost);
        PERFORM emp_stock_add(b.id, g, q);
        line := format('Bought %s %s for %s.', q, (SELECT name FROM goods WHERE code = g), emp_usd(cost));
    ELSIF act = 'take' OR act = 'put' THEN
        -- carrying goods between your storage and a business: in person
        IF NOT travel_near(player, b.property_id, setting_num('presence.metres', 60)) THEN PERFORM api_fail(403, 'go there first'); END IF;
        g := body->>'good'; q := coalesce((body->>'qty')::float8, 0);
        IF q <= 0 THEN PERFORM api_fail(400, 'how many?'); END IF;
        IF act = 'take' THEN
            q := least(q, emp_stock(b.id, g));
            fit := emp_goods_put(player, g, q);
            PERFORM emp_stock_add(b.id, g, -fit);
            line := format('Took %s into your storage.', round(fit::numeric, 1));
        ELSE
            SELECT volume INTO vol FROM goods WHERE code = g;
            q := least(q, greatest(0, emp_business_storage(b) - emp_business_used(b.id)) / vol);
            IF NOT emp_goods_take(player, g, q) THEN PERFORM api_fail(409, 'you do not have that many'); END IF;
            PERFORM emp_stock_add(b.id, g, q);
            line := format('Put %s into %s.', round(q::numeric, 1), b.name);
        END IF;
    ELSIF act = 'close' THEN
        cost := floor(b.invested * setting_num('business.refund_share', 0.25));
        UPDATE staff SET assignment = 'none', assign_id = NULL WHERE assignment = 'business' AND assign_id = b.id;
        DELETE FROM businesses WHERE id = b.id;
        PERFORM emp_credit(player, cost, 'business_sale');
        RETURN emp_businesses_view(player) || jsonb_build_object('line', format('%s closed; fittings sold for %s.', b.name, emp_usd(cost)));
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    SELECT * INTO b FROM businesses WHERE id = b.id;
    RETURN jsonb_build_object('line', line, 'business', emp_business_json(b, true));
END $$;

CREATE FUNCTION emp_route_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r routes; a businesses; c businesses; v vehicles; s staff; line text;
BEGIN
    IF act = 'create' THEN
        SELECT * INTO a FROM businesses WHERE id = (body->>'from')::bigint AND player_id = player;
        SELECT * INTO c FROM businesses WHERE id = (body->>'to')::bigint AND player_id = player;
        IF a.id IS NULL OR c.id IS NULL OR a.id = c.id THEN PERFORM api_fail(400, 'from one of your businesses to another'); END IF;
        IF NOT EXISTS (SELECT 1 FROM goods WHERE code = body->>'good') THEN PERFORM api_fail(400, 'carry what?'); END IF;
        SELECT * INTO v FROM vehicles WHERE id = (body->>'vehicle')::bigint AND player_id = player;
        IF v.id IS NULL THEN PERFORM api_fail(400, 'which vehicle?'); END IF;
        IF EXISTS (SELECT 1 FROM routes WHERE vehicle_id = v.id AND active) THEN PERFORM api_fail(409, 'that vehicle already has a route'); END IF;
        SELECT * INTO s FROM staff WHERE id = (body->>'driver')::bigint AND player_id = player;
        IF s.id IS NULL THEN PERFORM api_fail(400, 'who drives?'); END IF;
        PERFORM emp_staff_unassign(s);
        INSERT INTO routes (player_id, from_id, to_id, good, vehicle_id, driver_id) VALUES (player, a.id, c.id, body->>'good', v.id, s.id) RETURNING * INTO r;
        UPDATE staff SET assignment = 'route', assign_id = r.id WHERE id = s.id;
        line := format('%s drives %s from %s to %s.', s.name, (SELECT name FROM goods WHERE code = r.good), a.name, c.name);
    ELSE
        SELECT * INTO r FROM routes WHERE id = (body->>'id')::bigint AND player_id = player;
        IF r.id IS NULL THEN PERFORM api_fail(404, 'no such route'); END IF;
        IF act = 'stop' THEN
            UPDATE staff SET assignment = 'none', assign_id = NULL WHERE id = r.driver_id;
            DELETE FROM routes WHERE id = r.id;
            line := 'Route stopped.';
        ELSE
            PERFORM api_fail(404, 'not found');
        END IF;
    END IF;
    RETURN emp_businesses_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- the market: views and actions

-- the city the player trades in: where they stand, else their home city, else the first
CREATE FUNCTION emp_region_of(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT coalesce((emp_where(player)->>'region')::int, (SELECT home_region_id FROM players WHERE id = player),
                    (SELECT region_id FROM properties WHERE id = (SELECT home_property_id FROM players WHERE id = player)),
                    (SELECT min(id) FROM regions))
$$;

CREATE FUNCTION emp_market_view(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE region integer := coalesce((body->>'region')::int, emp_region_of(player));
BEGIN
    UPDATE market_orders SET status = 'expired' WHERE status = 'open' AND expires_at < now() AND seller_id = player;
    RETURN jsonb_build_object('region', region, 'regionName', (SELECT name FROM regions WHERE id = region),
        'regions', (SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name) FROM regions WHERE active),
        'fee', round((setting_num('market.fee', 0.04) * greatest(0, 1 - emp_mod(player, 'market.fee')))::numeric, 4),
        'spread', setting_num('market.spread', 0.12),
        'goods', (SELECT jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'category', g.category, 'legal', g.legal, 'volume', g.volume,
                'mid', round(emp_market_mid(region, g.code)::numeric, 2),
                'bid', round((emp_market_mid(region, g.code) * (1 - setting_num('market.spread', 0.12) / 2))::numeric, 2),
                'ask', round((emp_market_mid(region, g.code) * (1 + setting_num('market.spread', 0.12) / 2))::numeric, 2),
                'base', g.base_price, 'depth', round(emp_market_depth(g.code)::numeric),
                'day', (SELECT price FROM market_history h WHERE h.region_id = region AND h.good = g.code AND h.hour <= now() - interval '23 hours' ORDER BY hour DESC LIMIT 1),
                'mine', coalesce((SELECT round(qty::numeric, 1) FROM player_goods WHERE player_id = player AND good = g.code), 0),
                'orders', (SELECT count(*) FROM market_orders o WHERE o.region_id = region AND o.good = g.code AND o.status = 'open'),
                'best', (SELECT min(price) FROM market_orders o WHERE o.region_id = region AND o.good = g.code AND o.status = 'open'))
                ORDER BY g.sort, g.code) FROM goods g),
        'orders', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'good', o.good, 'qty', round(o.qty::numeric, 1), 'price', o.price,
                'seller', (SELECT username FROM players WHERE id = o.seller_id), 'mine', o.seller_id = player, 'expiresAt', o.expires_at)
                ORDER BY o.good, o.price), '[]') FROM market_orders o WHERE o.region_id = region AND o.status = 'open'),
        'myOrders', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'good', o.good, 'qty', round(o.qty::numeric, 1), 'price', o.price,
                'region', o.region_id, 'status', o.status) ORDER BY o.id DESC), '[]') FROM (SELECT * FROM market_orders WHERE seller_id = player ORDER BY id DESC LIMIT 20) o));
END $$;

CREATE FUNCTION emp_market_history(player bigint, body jsonb) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT jsonb_build_object('good', body->>'good', 'region', coalesce((body->>'region')::int, emp_region_of(player)),
        'points', (SELECT coalesce(jsonb_agg(jsonb_build_array(h.hour, round(h.price::numeric, 2), round(h.volume::numeric, 1)) ORDER BY h.hour), '[]')
            FROM market_history h WHERE h.region_id = coalesce((body->>'region')::int, emp_region_of(player)) AND h.good = body->>'good'
              AND h.hour > now() - make_interval(days => least(30, coalesce((body->>'days')::int, 7)))),
        'now', round(emp_market_mid(coalesce((body->>'region')::int, emp_region_of(player)), body->>'good')::numeric, 2))
$$;

CREATE FUNCTION emp_market_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE region integer := emp_region_of(player); g text := body->>'good'; q double precision; got bigint; cost bigint; line text;
        o market_orders; price double precision; mid double precision; fee bigint; band double precision := setting_num('market.price_band', 4);
        src businesses; vol double precision; fit double precision;
BEGIN
    IF act IN ('sell', 'buy', 'list') AND NOT EXISTS (SELECT 1 FROM goods WHERE code = g) THEN PERFORM api_fail(400, 'which goods?'); END IF;
    IF act = 'sell' THEN
        -- from your storage to the city's market
        q := least(coalesce((body->>'qty')::float8, 0), coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = g), 0));
        IF q <= 0 THEN PERFORM api_fail(400, 'you have none'); END IF;
        PERFORM emp_goods_take(player, g, q);
        got := emp_market_sell(player, region, g, q);
        PERFORM emp_credit(player, got, 'market');
        line := format('Sold %s %s for %s.', round(q::numeric, 1), (SELECT name FROM goods WHERE code = g), emp_usd(got));
    ELSIF act = 'buy' THEN
        q := coalesce((body->>'qty')::float8, 0);
        IF q <= 0 OR q > 3 * emp_market_depth(g) THEN PERFORM api_fail(400, 'how many?'); END IF;
        SELECT volume INTO vol FROM goods WHERE code = g;
        IF q * vol > emp_storage_max(player) - emp_storage_used(player) + 1e-6 THEN PERFORM api_fail(409, 'not enough room in your storage'); END IF;
        cost := emp_market_cost(region, g, q);
        PERFORM emp_pay(player, cost, 'market');
        PERFORM emp_market_bought(player, region, g, q, cost);
        PERFORM emp_goods_put(player, g, q);
        line := format('Bought %s %s for %s.', q, (SELECT name FROM goods WHERE code = g), emp_usd(cost));
    ELSIF act = 'list' THEN
        IF NOT guest_can(player, 'trade') THEN PERFORM api_fail(403, guest_message('trade')); END IF;
        q := coalesce((body->>'qty')::float8, 0);
        BEGIN price := (body->>'price')::float8; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'what price?'); END;
        mid := emp_market_mid(region, g);
        IF price IS NULL OR price < mid / band OR price > mid * band THEN
            PERFORM api_fail(400, format('a price between %s and %s', round((mid / band)::numeric, 2), round((mid * band)::numeric, 2)));
        END IF;
        IF (SELECT count(*) FROM market_orders WHERE seller_id = player AND status = 'open') >= 5 + emp_mod(player, 'market.orders') THEN
            PERFORM api_fail(409, 'too many open orders');
        END IF;
        IF coalesce(body->>'from', 'storage') = 'storage' THEN
            IF q <= 0 OR NOT emp_goods_take(player, g, q) THEN PERFORM api_fail(409, 'you do not have that many'); END IF;
        ELSE
            SELECT * INTO src FROM businesses WHERE id = (body->>'from')::bigint AND player_id = player FOR UPDATE;
            IF src.id IS NULL OR q <= 0 OR emp_stock(src.id, g) < q - 1e-6 THEN PERFORM api_fail(409, 'not in stock'); END IF;
            region := (SELECT region_id FROM properties WHERE id = src.property_id);
            PERFORM emp_stock_add(src.id, g, -q);
        END IF;
        INSERT INTO market_orders (seller_id, region_id, good, qty, price, source_id, expires_at)
        VALUES (player, region, g, q, price, src.id, now() + make_interval(days => setting_num('market.order_days', 3)::int)) RETURNING * INTO o;
        line := format('Listed %s %s at %s each.', q, (SELECT name FROM goods WHERE code = g), emp_usd(price));
    ELSIF act = 'fill' THEN
        IF NOT guest_can(player, 'trade') THEN PERFORM api_fail(403, guest_message('trade')); END IF;
        SELECT * INTO o FROM market_orders WHERE id = (body->>'order')::bigint AND status = 'open' FOR UPDATE;
        IF o.id IS NULL OR o.expires_at < now() THEN PERFORM api_fail(404, 'that order is gone'); END IF;
        IF o.seller_id = player THEN PERFORM api_fail(409, 'that is your own order'); END IF;
        q := least(coalesce((body->>'qty')::float8, o.qty), o.qty);
        IF q <= 0 THEN PERFORM api_fail(400, 'how many?'); END IF;
        SELECT volume INTO vol FROM goods WHERE code = o.good;
        IF coalesce(body->>'to', 'storage') = 'storage' THEN
            IF region <> o.region_id THEN PERFORM api_fail(409, 'be in that city to collect, or deliver it to a business of yours there'); END IF;
            IF q * vol > emp_storage_max(player) - emp_storage_used(player) + 1e-6 THEN PERFORM api_fail(409, 'not enough room in your storage'); END IF;
        ELSE
            SELECT * INTO src FROM businesses WHERE id = (body->>'to')::bigint AND player_id = player FOR UPDATE;
            IF src.id IS NULL OR (SELECT region_id FROM properties WHERE id = src.property_id) <> o.region_id THEN
                PERFORM api_fail(409, 'deliver to one of your businesses in the same city');
            END IF;
            IF q * vol > emp_business_storage(src) - emp_business_used(src.id) + 1e-6 THEN PERFORM api_fail(409, 'not enough room there'); END IF;
        END IF;
        cost := ceil(q * o.price);
        PERFORM emp_pay(player, cost, 'market', o.id);
        fee := ceil(cost * setting_num('market.fee', 0.04) * greatest(0, 1 - emp_mod(o.seller_id, 'market.fee')));
        PERFORM emp_credit(o.seller_id, cost - fee, 'market', o.id);
        IF src.id IS NULL THEN PERFORM emp_goods_put(player, o.good, q); ELSE PERFORM emp_stock_add(src.id, o.good, q); END IF;
        UPDATE market_orders SET qty = qty - q, status = CASE WHEN qty - q < 0.01 THEN 'filled' ELSE 'open' END WHERE id = o.id;
        INSERT INTO market_trades (region_id, good, qty, price, buyer_id, seller_id, fee) VALUES (o.region_id, o.good, q, o.price, player, o.seller_id, fee);
        PERFORM emp_log(player, 'market.fill', jsonb_build_object('order', o.id, 'seller', o.seller_id, 'qty', q, 'price', o.price, 'fee', fee));
        PERFORM emp_note(o.seller_id, 'market.sold', format('Sold %s %s on the market for %s (fee %s).', round(q::numeric, 1),
            (SELECT name FROM goods WHERE code = o.good), emp_usd(cost - fee), emp_usd(fee)));
        PERFORM emp_track(player, 'market_trades', 1);
        PERFORM emp_track(o.seller_id, 'market_trades', 1);
        line := format('Bought %s %s for %s.', round(q::numeric, 1), (SELECT name FROM goods WHERE code = o.good), emp_usd(cost));
    ELSIF act = 'cancel' THEN
        SELECT * INTO o FROM market_orders WHERE id = (body->>'order')::bigint AND seller_id = player AND status IN ('open', 'expired') FOR UPDATE;
        IF o.id IS NULL THEN PERFORM api_fail(404, 'no such order'); END IF;
        fit := 0;
        IF o.source_id IS NOT NULL AND EXISTS (SELECT 1 FROM businesses WHERE id = o.source_id AND player_id = player) THEN
            PERFORM emp_stock_add(o.source_id, o.good, o.qty);
            fit := o.qty;
        ELSE
            fit := emp_goods_put(player, o.good, o.qty);
        END IF;
        UPDATE market_orders SET status = 'cancelled', qty = 0 WHERE id = o.id;
        line := format('Order taken down; %s back in stock%s.', round(fit::numeric, 1), CASE WHEN fit < o.qty - 0.01 THEN ' (the rest did not fit)' ELSE '' END);
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_market_view(player, '{}') || jsonb_build_object('line', line);
END $$;
