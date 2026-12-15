-- A stock market whose prices change every day (owner, 2026-12-15: "add stock user buy which changes everyday").
--
-- * Companies (made up, in stock_companies) each have a sector, a fair value (a base price growing each day at its own
--   rate: growth companies faster, steady ones slower but paying more), a daily volatility, and a dividend paid each
--   day on the shares held. With dividends, holding shares returns about what savings do on average, with more risk.
-- * Each company's price moves once a day (UTC): the day's return is a market move shared by all, a move shared by its
--   sector and a move of its own, from a secret seed (stock_seed: the game's code is open, so tomorrow's price cannot
--   be worked out from it), plus its growth and a pull back toward its fair value. A big move makes a headline. Closes are kept in
--   stock_prices, filled in the first time a day is asked for, so every player sees the same prices.
-- * Shares are bought and sold at a bank, or online on a smartphone with the market app. Buying pays the price plus
--   the broker's fee (from cash, then the bank). Selling pays the price less the fee, into the bank. The day's price
--   holds all day, so the fee makes buying and selling on the same day a loss.
-- * Dividends: each day held pays the shares times that day's close times the company's yield, into the bank, settled
--   whenever the player's empire is.
-- * Shares count in net worth at today's price. Every number is a setting or a company's row.

INSERT INTO settings (key, value) VALUES
    ('stocks.fee', '0.01'),              -- the broker's fee on each trade, as a share of its value
    ('stocks.min_fee', '1'),             -- and at least this
    ('stocks.market_vol', '0.012'),      -- the day's market move (one standard deviation)
    ('stocks.sector_vol', '0.01'),       -- the day's move of a sector
    ('stocks.revert', '0.05'),           -- the share of the gap to the fair value closed each day (as a log return)
    ('stocks.epoch', current_date::text), -- the day each company's fair value was its base price
    ('stocks.max_move', '0.25'),         -- no day moves a price more than this
    ('stocks.headline_move', '0.06'),    -- a move this big makes a headline
    ('stocks.history_days', '30'),       -- the days of prices shown, and kept before the first day asked for
    ('stocks.max_shares', '100000'),     -- the most shares of one company a player may hold
    ('stocks.dividend_days_cap', '14')   -- dividends are paid for at most this many days missed at once
ON CONFLICT (key) DO NOTHING;

CREATE TABLE stock_companies (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    sector      text NOT NULL,
    blurb       text NOT NULL,
    base_price  double precision NOT NULL CHECK (base_price > 0),
    vol         double precision NOT NULL CHECK (vol >= 0),      -- its own daily move (one standard deviation)
    drift       double precision NOT NULL DEFAULT 0,            -- its fair value's growth a day, as a log return
    beta        double precision NOT NULL DEFAULT 1,            -- how much the market's move moves it
    yield_day   double precision NOT NULL DEFAULT 0 CHECK (yield_day >= 0),   -- the dividend each day, as a share of the price
    ord         int NOT NULL DEFAULT 0,
    active      boolean NOT NULL DEFAULT true
);
ALTER TABLE stock_companies ENABLE ROW LEVEL SECURITY;
INSERT INTO stock_companies (code, name, sector, blurb, base_price, vol, drift, beta, yield_day, ord) VALUES
    ('BRWP', 'Brightwell Power',    'Energy',    'Keeps the city''s lights on. Steady, and pays well.',             42, 0.012, 0.0004, 0.7, 0.0018,  1),
    ('TLMM', 'Tallowmere Motors',   'Autos',     'Hatchbacks and vans. Moves with the economy.',                    58, 0.022, 0.0012, 1.3, 0.0008,  2),
    ('HRTF', 'Hearthloaf Foods',    'Consumer',  'Bread, tins and frozen dinners. People always eat.',              24, 0.010, 0.0004, 0.6, 0.0015,  3),
    ('CPWT', 'Copperwick Telecom',  'Telecom',   'Phone lines and the signal on every corner.',                     31, 0.014, 0.0005, 0.8, 0.0016,  4),
    ('GRFM', 'Greyfen Mining',      'Materials', 'Digs up what the factories need. Booms and busts.',               17, 0.032, 0.0010, 1.4, 0.0006,  5),
    ('MSBP', 'Mossbank Pharma',     'Health',    'Medicines, and a new one every few years if the trials go well.', 88, 0.026, 0.0020, 0.9, 0.0005,  6),
    ('LNBG', 'Lanternbyte Games',   'Tech',      'Makes the games everyone is playing this month. Pays nothing.',   12, 0.040, 0.0030, 1.5, 0,       7),
    ('SLRS', 'Saltreach Shipping',  'Logistics', 'Moves the city''s goods by sea and road.',                        35, 0.020, 0.0008, 1.1, 0.0012,  8),
    ('STQB', 'Stonequay Builders',  'Property',  'Builds the flats and offices going up across town.',              46, 0.018, 0.0010, 1.2, 0.0010,  9),
    ('VLVR', 'Velvetrow Fashion',   'Retail',    'Clothes from the high street to the catwalk.',                    21, 0.024, 0.0010, 1.1, 0.0008, 10)
ON CONFLICT (code) DO NOTHING;

-- The secret the day's moves are drawn from, made once per game (never sent to players).
CREATE TABLE stock_seed (
    id    boolean PRIMARY KEY DEFAULT true CHECK (id),
    seed  text NOT NULL
);
ALTER TABLE stock_seed ENABLE ROW LEVEL SECURITY;
INSERT INTO stock_seed (seed) VALUES (md5(random()::text || clock_timestamp()::text)) ON CONFLICT DO NOTHING;

CREATE TABLE stock_prices (
    code   text NOT NULL REFERENCES stock_companies(code) ON DELETE CASCADE,
    day    date NOT NULL,
    price  double precision NOT NULL CHECK (price > 0),
    ret    double precision NOT NULL DEFAULT 0,     -- the day's move (a share)
    news   text,                                    -- the headline of a big move
    PRIMARY KEY (code, day)
);
ALTER TABLE stock_prices ENABLE ROW LEVEL SECURITY;

CREATE TABLE stock_holdings (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES stock_companies(code),
    shares     bigint NOT NULL CHECK (shares >= 0),
    cost       bigint NOT NULL DEFAULT 0,           -- what the shares held cost (fees included)
    paid_to    date NOT NULL,                       -- dividends are paid through this day
    PRIMARY KEY (player_id, code)
);
ALTER TABLE stock_holdings ENABLE ROW LEVEL SECURITY;

CREATE TABLE stock_trades (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES stock_companies(code),
    shares     bigint NOT NULL,                     -- bought (positive) or sold (negative)
    price      double precision NOT NULL,
    total      bigint NOT NULL,                     -- paid (positive) or received (negative), fees included
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX stock_trades_player ON stock_trades (player_id, at DESC);
ALTER TABLE stock_trades ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- the day's prices

CREATE FUNCTION stock_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'UTC')::date $$;

-- A number in (0, 1) from text and the secret seed, the same every time.
CREATE FUNCTION stock_u(t text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT ((('x' || substr(md5((SELECT seed FROM stock_seed) || ':' || t), 1, 8))::bit(32)::bigint & 2147483647) + 0.5) / 2147483648.0
$$;

-- A standard normal number from text (Box-Muller).
CREATE FUNCTION stock_z(t text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT sqrt(-2 * ln(stock_u(t || ':a'))) * cos(2 * pi() * stock_u(t || ':b')) $$;

-- Fills in each company's closes up to today: from its last close, or (none yet) from its base price a history's
-- length ago. Every caller works out the same prices, so filling twice at once does no harm.
CREATE FUNCTION stock_fill() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c stock_companies; last stock_prices; d date; prev double precision; r double precision; today date := stock_today();
        mv double precision := setting_num('stocks.market_vol', 0.012); sv double precision := setting_num('stocks.sector_vol', 0.01);
        rv double precision := setting_num('stocks.revert', 0.05); mx double precision := setting_num('stocks.max_move', 0.25);
        hm double precision := setting_num('stocks.headline_move', 0.06); hd int := setting_num('stocks.history_days', 30)::int;
        line text; ep date := coalesce(nullif((SELECT value FROM settings WHERE key = 'stocks.epoch'), '')::date, today);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM stock_companies k WHERE k.active
                   AND NOT EXISTS (SELECT 1 FROM stock_prices p WHERE p.code = k.code AND p.day = today)) THEN
        RETURN;
    END IF;
    FOR c IN SELECT * FROM stock_companies WHERE active ORDER BY code LOOP
        SELECT * INTO last FROM stock_prices WHERE code = c.code ORDER BY day DESC LIMIT 1;
        IF last.code IS NULL THEN
            d := today - hd;
            INSERT INTO stock_prices (code, day, price) VALUES (c.code, d, c.base_price) ON CONFLICT DO NOTHING;
            prev := c.base_price;
        ELSE
            d := last.day; prev := last.price;
        END IF;
        -- a long gap (the game was off) starts again from the last close, a history's length ago
        IF today - d > hd THEN d := today - hd; END IF;
        WHILE d < today LOOP
            d := d + 1;
            r := c.drift + rv * ln(c.base_price * exp(c.drift * (d - ep)) / prev)
               + c.beta * mv * stock_z('market:' || d)
               + sv * stock_z('sector:' || c.sector || ':' || d)
               + c.vol * stock_z('own:' || c.code || ':' || d);
            r := greatest(ln(1 - mx), least(ln(1 + mx), r));
            line := CASE WHEN exp(r) - 1 >= hm THEN
                    (ARRAY['%s jumps on strong results', '%s soars after a big new contract', '%s rallies as buyers pile in',
                           '%s climbs on takeover talk'])[1 + floor(stock_u('newsu:' || c.code || ':' || d) * 4)::int]
                WHEN exp(r) - 1 <= -hm THEN
                    (ARRAY['%s slumps after a profit warning', '%s falls as a deal collapses', '%s drops on a weak outlook',
                           '%s tumbles as sellers rush out'])[1 + floor(stock_u('newsd:' || c.code || ':' || d) * 4)::int]
                END;
            prev := greatest(0.5, round((prev * exp(r))::numeric, 2)::float8);
            INSERT INTO stock_prices (code, day, price, ret, news)
            VALUES (c.code, d, prev, exp(r) - 1, CASE WHEN line IS NOT NULL THEN format(line, c.name) END)
            ON CONFLICT DO NOTHING;
        END LOOP;
    END LOOP;
END $$;

-- Today's price (the latest close there is: call stock_fill first to have today's).
CREATE FUNCTION stock_price(c text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT price FROM stock_prices WHERE code = c AND day <= stock_today() ORDER BY day DESC LIMIT 1 $$;

CREATE FUNCTION stock_fee(value double precision) RETURNS bigint
LANGUAGE sql STABLE AS $$ SELECT greatest(setting_num('stocks.min_fee', 1), ceil(value * setting_num('stocks.fee', 0.01)))::bigint $$;

-- ---------------------------------------------------------------- dividends

-- Pays each holding's dividends for the days since it was last paid (at most the cap), into the bank.
CREATE FUNCTION stock_settle(player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE h stock_holdings; today date := stock_today(); pay double precision; total bigint := 0; amt bigint;
        cap int := setting_num('stocks.dividend_days_cap', 14)::int; yd double precision;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM stock_holdings WHERE player_id = player AND paid_to < today) THEN RETURN 0; END IF;
    PERFORM stock_fill();
    FOR h IN SELECT * FROM stock_holdings WHERE player_id = player AND paid_to < today FOR UPDATE LOOP
        yd := (SELECT yield_day FROM stock_companies WHERE code = h.code);
        pay := coalesce((SELECT sum(p.price) FROM stock_prices p WHERE p.code = h.code
                          AND p.day > greatest(h.paid_to, today - cap) AND p.day <= today), 0) * yd * h.shares;
        amt := floor(pay)::bigint;
        UPDATE stock_holdings SET paid_to = today WHERE player_id = player AND code = h.code;
        IF amt > 0 THEN
            PERFORM emp_credit(player, amt, 'dividend');
            total := total + amt;
        END IF;
    END LOOP;
    DELETE FROM stock_holdings WHERE player_id = player AND shares = 0;
    RETURN total;
END $$;

ALTER FUNCTION emp_settle(bigint) RENAME TO emp_settle_066;
CREATE FUNCTION emp_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM emp_settle_066(player);
    PERFORM stock_settle(player);
END $$;

-- Shares count in net worth at today's price.
ALTER FUNCTION emp_net_worth(bigint) RENAME TO emp_net_worth_066;
CREATE FUNCTION emp_net_worth(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT emp_net_worth_066(player)
         + coalesce((SELECT floor(sum(h.shares * coalesce(stock_price(h.code), 0)))::bigint FROM stock_holdings h WHERE h.player_id = player), 0)
$$;

-- ---------------------------------------------------------------- the screen

-- Where the player can trade: at a bank, or online on a smartphone with the market app.
CREATE FUNCTION stock_where(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues := go_at(player, ARRAY['bank']); online boolean;
BEGIN
    IF v.id IS NOT NULL THEN
        RETURN jsonb_build_object('at', place_json(v, (SELECT k FROM venue_kinds k WHERE k.code = v.kind)), 'online', false);
    END IF;
    online := go_phone_app(player, 'market');
    RETURN jsonb_build_object('at', NULL, 'online', online, 'phone', CASE WHEN online THEN go_phone_name(player) END,
        'nearest', go_nearest(player, ARRAY['bank']));
END $$;

CREATE FUNCTION stock_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE today date := stock_today(); hd int := setting_num('stocks.history_days', 30)::int; w jsonb; cos jsonb;
BEGIN
    PERFORM stock_fill();
    PERFORM stock_settle(player);
    w := stock_where(player);
    SELECT jsonb_agg(jsonb_build_object(
            'code', c.code, 'name', c.name, 'sector', c.sector, 'blurb', c.blurb,
            'price', t.price, 'prev', y.price, 'change', round((t.price - coalesce(y.price, t.price))::numeric, 2),
            'changePct', round((t.ret * 100)::numeric, 2), 'yieldDay', c.yield_day,
            'dividendShare', round((t.price * c.yield_day)::numeric, 4),
            'news', t.news,
            'high', (SELECT max(price) FROM stock_prices p WHERE p.code = c.code AND p.day > today - hd),
            'low', (SELECT min(price) FROM stock_prices p WHERE p.code = c.code AND p.day > today - hd),
            'history', (SELECT jsonb_agg(p.price ORDER BY p.day) FROM stock_prices p WHERE p.code = c.code AND p.day > today - hd),
            'shares', coalesce(h.shares, 0), 'cost', coalesce(h.cost, 0),
            'value', floor(coalesce(h.shares, 0) * t.price)::bigint,
            'buyCost', ceil(t.price) + stock_fee(t.price)
        ) ORDER BY c.ord, c.code) INTO cos
    FROM stock_companies c
    JOIN LATERAL (SELECT * FROM stock_prices p WHERE p.code = c.code AND p.day <= today ORDER BY p.day DESC LIMIT 1) t ON true
    LEFT JOIN LATERAL (SELECT * FROM stock_prices p WHERE p.code = c.code AND p.day < t.day ORDER BY p.day DESC LIMIT 1) y ON true
    LEFT JOIN stock_holdings h ON h.player_id = player AND h.code = c.code
    WHERE c.active;
    RETURN jsonb_build_object(
        'day', today, 'nextAt', (today + 1)::timestamp AT TIME ZONE 'UTC',
        'place', w, 'canTrade', (w->'at') <> 'null'::jsonb OR (w->>'online')::boolean,
        'fee', setting_num('stocks.fee', 0.01), 'minFee', setting_num('stocks.min_fee', 1)::bigint,
        'maxShares', setting_num('stocks.max_shares', 100000)::bigint,
        'companies', coalesce(cos, '[]'::jsonb),
        'portfolio', jsonb_build_object(
            'value', coalesce((SELECT floor(sum(h.shares * stock_price(h.code)))::bigint FROM stock_holdings h WHERE h.player_id = player), 0),
            'cost', coalesce((SELECT sum(cost) FROM stock_holdings WHERE player_id = player), 0),
            'dividendsDay', coalesce((SELECT floor(sum(h.shares * stock_price(h.code) * c.yield_day))::bigint
                                       FROM stock_holdings h JOIN stock_companies c ON c.code = h.code WHERE h.player_id = player), 0),
            'dividendsPaid', coalesce((SELECT sum(amount) FROM emp_flows WHERE player_id = player AND category = 'dividend'), 0)),
        'news', coalesce((SELECT jsonb_agg(jsonb_build_object('day', p.day, 'code', p.code, 'line', p.news, 'pct', round((p.ret * 100)::numeric, 1))
                                           ORDER BY p.day DESC, abs(p.ret) DESC)
                          FROM (SELECT * FROM stock_prices WHERE news IS NOT NULL AND day > today - 7 ORDER BY day DESC, abs(ret) DESC LIMIT 8) p), '[]'::jsonb),
        'trades', coalesce((SELECT jsonb_agg(jsonb_build_object('code', t.code, 'shares', t.shares, 'price', t.price, 'total', t.total, 'at', t.at) ORDER BY t.at DESC)
                            FROM (SELECT * FROM stock_trades WHERE player_id = player ORDER BY at DESC LIMIT 10) t), '[]'::jsonb));
END $$;

-- ---------------------------------------------------------------- trading

CREATE FUNCTION stock_trade(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w jsonb := stock_where(player); c stock_companies; n bigint; price double precision; value double precision;
        fee bigint; total bigint; h stock_holdings; line text; maxs bigint := setting_num('stocks.max_shares', 100000)::bigint;
BEGIN
    IF act NOT IN ('buy', 'sell') THEN PERFORM api_fail(404, 'not found'); END IF;
    IF (w->'at') = 'null'::jsonb AND NOT (w->>'online')::boolean THEN
        PERFORM api_fail(403, 'go to a bank to trade shares, or trade online on a smartphone with the market app');
    END IF;
    SELECT * INTO c FROM stock_companies WHERE code = upper(coalesce(body->>'code', '')) AND active;
    IF c.code IS NULL THEN PERFORM api_fail(404, 'no such company'); END IF;
    BEGIN
        n := floor(coalesce((body->>'shares')::float8, 0));
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how many shares?');
    END;
    IF n <= 0 THEN PERFORM api_fail(400, 'how many shares?'); END IF;
    PERFORM stock_fill();
    PERFORM stock_settle(player);
    price := stock_price(c.code);
    SELECT * INTO h FROM stock_holdings WHERE player_id = player AND code = c.code FOR UPDATE;
    IF act = 'buy' THEN
        IF coalesce(h.shares, 0) + n > maxs THEN
            PERFORM api_fail(409, format('you may hold at most %s shares of %s', maxs, c.name));
        END IF;
        value := n * price; fee := stock_fee(value); total := ceil(value)::bigint + fee;
        IF money_pay(player, total, 'stock_buy', NULL) IS NULL THEN
            PERFORM api_fail(402, format('%s shares of %s cost %s with the fee', n, c.name, emp_usd(total)));
        END IF;
        INSERT INTO stock_holdings (player_id, code, shares, cost, paid_to) VALUES (player, c.code, n, total, stock_today())
        ON CONFLICT (player_id, code) DO UPDATE SET shares = stock_holdings.shares + EXCLUDED.shares, cost = stock_holdings.cost + EXCLUDED.cost;
        INSERT INTO stock_trades (player_id, code, shares, price, total) VALUES (player, c.code, n, price, total);
        PERFORM emp_flow(player, 'stocks', -total);
        line := format('Bought %s shares of %s at $%s: %s with the fee.', n, c.name, to_char(price, 'FM999990.00'), emp_usd(total));
    ELSE
        IF coalesce(h.shares, 0) < n THEN PERFORM api_fail(409, format('you hold %s shares of %s', coalesce(h.shares, 0), c.name)); END IF;
        value := n * price; fee := stock_fee(value); total := greatest(0, floor(value)::bigint - fee);
        UPDATE stock_holdings SET shares = shares - n, cost = CASE WHEN shares = n THEN 0 ELSE round(cost * (shares - n)::numeric / shares)::bigint END
        WHERE player_id = player AND code = c.code;
        DELETE FROM stock_holdings WHERE player_id = player AND code = c.code AND shares = 0;
        IF total > 0 THEN PERFORM money_to_bank(player, total, 'stock_sale', NULL); END IF;
        INSERT INTO stock_trades (player_id, code, shares, price, total) VALUES (player, c.code, -n, price, -total);
        PERFORM emp_flow(player, 'stocks', total);
        line := format('Sold %s shares of %s at $%s: %s into your bank after the fee.', n, c.name, to_char(price, 'FM999990.00'), emp_usd(total));
    END IF;
    PERFORM emp_log(player, 'stock_' || act, jsonb_build_object('code', c.code, 'shares', n, 'price', price, 'total', total));
    RETURN stock_view(player) || jsonb_build_object('line', line);
END $$;

-- /api/empire/stocks (GET: the screen), /api/empire/stocks/buy and /sell (POST)
ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_066;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p text := rtrim(path, '/');
BEGIN
    IF p IN ('/api/empire/stocks', '/api/empire/stocks/buy', '/api/empire/stocks/sell') THEN
        IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
        PERFORM emp_player(player);
        IF p = '/api/empire/stocks' THEN RETURN stock_view(player); END IF;
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN PERFORM api_fail(423, 'you are in jail'); END IF;
        RETURN stock_trade(player, substr(p, length('/api/empire/stocks/') + 1), coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_066(player, method, path, body);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'stock\_%' OR p.proname IN
                   ('emp_settle', 'emp_settle_066', 'emp_net_worth', 'emp_net_worth_066', 'empire_request', 'empire_request_066')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
