-- Credit scores, loan offers and savings (owner, 2026-12-15: "improve the credit score system, have different banks that
-- offer different rates, loan offers").
--
-- * A credit score from 300 to 850, built from five factors, each 0..1 and weighted by settings:
--     payment history (the old 0..100 credit, which on-time repayments raise and late loans cut, less what is overdue now:
--     a late loan, rent in arrears, unpaid bills), how much of the credit on offer is in use, how long the account has
--     been open, the mix of accounts (a loan repaid, a home, savings, insurance) and recent applications (each loan
--     taken in the last 30 days counts). GET /api/empire/bank carries the score, its band and a report.
-- * Banks lend by the score: a bank's rate and limit follow it (the old 0..100 credit, mapped from the score), and each
--   bank offers loan products of its own kind (bank_products): a private bank's premier loan for good credit, a
--   community bank's credit builder for none, a payday advance at the high street. The bank's main product keeps its
--   terms exactly as before (059); POST bank/borrow takes {"product": code} for another.
-- * Savings accounts: money moved from the bank balance into savings at a bank earns that bank's rate, by the day, up to
--   a cap. Each kind of bank pays its own rate (the easy lender keeps no savings). Opened at the bank; moved in and out
--   at it or on a smartphone. Savings count in net worth.
--
-- Every number here is a setting or a row, to balance later.

INSERT INTO settings (key, value) VALUES
    ('credit.w_history', '0.35'), ('credit.w_use', '0.30'), ('credit.w_age', '0.15'), ('credit.w_mix', '0.10'),
    ('credit.w_new', '0.10'),
    ('credit.age_days', '60'),           -- an account this old has the full age factor
    ('credit.mix_kinds', '4'),           -- kinds of account for the full mix factor
    ('credit.new_cost', '0.15'),         -- each application in the last 30 days takes this off the factor
    ('credit.late_cost', '0.25'),        -- an overdue loan now takes this off payment history
    ('credit.arrears_cost', '0.1'),      -- rent in arrears or bills overdue now, each
    ('credit.builder_bonus', '4'),       -- a credit builder repaid on time raises history by this much more
    ('bank.savings_rate_day', '0.002'),  -- the base savings rate a day, before the bank's own multiplier
    ('bank.savings_cap', '250000'),      -- interest is paid on savings up to this (times the price index)
    ('bank.savings_min', '50')           -- the least that can be moved into savings
ON CONFLICT (key) DO NOTHING;

ALTER TABLE bank_profiles ADD COLUMN IF NOT EXISTS savings_mult double precision NOT NULL DEFAULT 1 CHECK (savings_mult >= 0);
UPDATE bank_profiles SET savings_mult = CASE code WHEN 'prime' THEN 1.35 WHEN 'community' THEN 1.15 WHEN 'high' THEN 0.8
    WHEN 'street' THEN 0 ELSE savings_mult END;

-- Loan products: what each kind of bank offers. Multipliers apply to the bank's own terms (059); the first by `ord` is
-- the bank's main product (all multipliers 1 and no score of its own beyond the bank's).
CREATE TABLE bank_products (
    profile     text NOT NULL REFERENCES bank_profiles(code) ON DELETE CASCADE,
    code        text NOT NULL,
    name        text NOT NULL,
    blurb       text NOT NULL,
    ord         integer NOT NULL DEFAULT 0,
    rate_mult   double precision NOT NULL DEFAULT 1 CHECK (rate_mult > 0),
    limit_mult  double precision NOT NULL DEFAULT 1 CHECK (limit_mult > 0),
    days_mult   double precision NOT NULL DEFAULT 1 CHECK (days_mult > 0),
    min_score   integer NOT NULL DEFAULT 300 CHECK (min_score BETWEEN 300 AND 850),
    builder     boolean NOT NULL DEFAULT false,   -- repaying it on time builds credit faster
    PRIMARY KEY (profile, code)
);
ALTER TABLE bank_products ENABLE ROW LEVEL SECURITY;
INSERT INTO bank_products (profile, code, name, blurb, ord, rate_mult, limit_mult, days_mult, min_score, builder) VALUES
    ('prime',     'personal', 'Personal loan', 'The bank''s standard loan.',                                   0, 1,    1,    1,   300, false),
    ('prime',     'premier',  'Premier loan',  'Twice the limit, a lower rate and a longer term, for very good credit.', 1, 0.8, 2, 1.5, 740, false),
    ('community', 'personal', 'Personal loan', 'The bank''s standard loan.',                                   0, 1,    1,    1,   300, false),
    ('community', 'builder',  'Credit builder', 'A small loan for anyone: repay it on time and your score rises faster.', 1, 0.9, 0.15, 1, 300, true),
    ('high',      'personal', 'Personal loan', 'The bank''s standard loan.',                                   0, 1,    1,    1,   300, false),
    ('high',      'payday',   'Payday advance', 'A little, fast, for anyone: dear and due in days.',           1, 1.4,  0.3,  0.4, 300, false),
    ('street',    'cash',     'Cash loan',     'Big money for anyone, at a price.',                            0, 1,    1,    1,   300, false),
    ('street',    'bridge',   'Bridging loan', 'Even bigger, for a few days, if your credit holds up.',        1, 1.2,  2,    0.5, 580, false)
ON CONFLICT (profile, code) DO NOTHING;

ALTER TABLE loans ADD COLUMN IF NOT EXISTS product text;

-- Savings: one account per player per bank.
CREATE TABLE savings_accounts (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    venue_id   bigint NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    balance    double precision NOT NULL DEFAULT 0 CHECK (balance >= 0),
    accrued_at timestamptz NOT NULL DEFAULT now(),
    opened_at  timestamptz NOT NULL DEFAULT now(),
    UNIQUE (player_id, venue_id)
);
ALTER TABLE savings_accounts ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- the score

-- The kinds of account a player has, for the mix factor (later migrations add more kinds).
CREATE OR REPLACE FUNCTION credit_mix_kinds(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT (EXISTS (SELECT 1 FROM loans WHERE player_id = player AND status = 'paid'))::int
         + (EXISTS (SELECT 1 FROM rentals WHERE player_id = player AND ended_at IS NULL)
            OR EXISTS (SELECT 1 FROM properties WHERE owner_player_id = player))::int
         + (EXISTS (SELECT 1 FROM savings_accounts WHERE player_id = player AND balance >= 1))::int
$$;

-- What the bank would lend before credit (for how much of it is in use).
CREATE FUNCTION credit_line(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT setting_num('bank.loan_base', 5000) * emp_index() + setting_num('bank.loan_networth', 0.4) * greatest(0, emp_net_worth(player))
$$;

-- The five factors (0..1 each), the score and its band.
CREATE FUNCTION credit_factors(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE hist double precision; use_ double precision; age double precision; mix double precision; new_ double precision;
        owing double precision; line double precision; late_n integer; arrears_n integer; apps integer; days double precision;
        kinds integer; s double precision; score integer;
BEGIN
    hist := coalesce((SELECT credit FROM player_empire WHERE player_id = player), setting_num('bank.credit_start', 50)) / 100.0;
    late_n := (SELECT count(*) FROM loans WHERE player_id = player AND status = 'open' AND late);
    arrears_n := (SELECT count(*) FROM rentals WHERE player_id = player AND ended_at IS NULL AND owed > 0)
               + (SELECT count(*) FROM properties WHERE owner_player_id = player AND bills_owed > 0 AND overdue_since IS NOT NULL);
    hist := greatest(0, least(1, hist - late_n * setting_num('credit.late_cost', 0.25) - arrears_n * setting_num('credit.arrears_cost', 0.1)));
    owing := coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0);
    line := greatest(1, credit_line(player));
    use_ := greatest(0, 1 - least(1, owing / line));
    days := extract(epoch FROM now() - (SELECT created_at FROM players WHERE id = player)) / 86400.0;
    age := greatest(0, least(1, coalesce(days, 0) / greatest(1, setting_num('credit.age_days', 60))));
    kinds := credit_mix_kinds(player);
    mix := least(1, kinds / greatest(1, setting_num('credit.mix_kinds', 4)));
    apps := (SELECT count(*) FROM loans WHERE player_id = player AND taken_at > now() - interval '30 days');
    new_ := greatest(0, 1 - apps * setting_num('credit.new_cost', 0.15));
    s := (setting_num('credit.w_history', 0.35) * hist + setting_num('credit.w_use', 0.30) * use_ + setting_num('credit.w_age', 0.15) * age
          + setting_num('credit.w_mix', 0.10) * mix + setting_num('credit.w_new', 0.10) * new_)
         / greatest(0.0001, setting_num('credit.w_history', 0.35) + setting_num('credit.w_use', 0.30) + setting_num('credit.w_age', 0.15)
                    + setting_num('credit.w_mix', 0.10) + setting_num('credit.w_new', 0.10));
    score := round(300 + 550 * greatest(0, least(1, s)))::int;
    RETURN jsonb_build_object('score', score,
        'band', CASE WHEN score >= 800 THEN 'Exceptional' WHEN score >= 740 THEN 'Very good' WHEN score >= 670 THEN 'Good'
                     WHEN score >= 580 THEN 'Fair' ELSE 'Poor' END,
        'history', round(hist::numeric, 3)::float8, 'use', round(use_::numeric, 3)::float8, 'age', round(age::numeric, 3)::float8,
        'mix', round(mix::numeric, 3)::float8, 'new', round(new_::numeric, 3)::float8,
        'late', late_n, 'arrears', arrears_n, 'owed', ceil(owing)::bigint, 'line', floor(line)::bigint,
        'days', floor(coalesce(days, 0))::int, 'kinds', kinds, 'applications', apps);
END $$;

CREATE FUNCTION credit_score(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT (credit_factors(player)->>'score')::int $$;

-- The score on the old 0..100 scale (300 -> 0, 850 -> 100), which the rate and limit formulas use.
CREATE FUNCTION credit_index(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT (credit_score(player) - 300) / 5.5 $$;

-- The report: the score, its band, each factor with what it means, and the last loans as the payment record.
CREATE FUNCTION credit_report(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE f jsonb := credit_factors(player);
    rate text := CASE WHEN (f->>'history')::float8 >= 0.8 THEN 'great' WHEN (f->>'history')::float8 >= 0.55 THEN 'ok' ELSE 'weak' END;
BEGIN
    RETURN f || jsonb_build_object('factors', jsonb_build_array(
        jsonb_build_object('key', 'history', 'name', 'Payment history', 'weight', setting_num('credit.w_history', 0.35), 'value', f->'history',
            'note', CASE WHEN (f->>'late')::int > 0 THEN format('%s overdue loan%s', f->>'late', CASE WHEN (f->>'late')::int > 1 THEN 's' ELSE '' END)
                         WHEN (f->>'arrears')::int > 0 THEN 'rent or bills overdue'
                         WHEN NOT EXISTS (SELECT 1 FROM loans WHERE player_id = player AND status <> 'open') THEN 'no record yet: repay a loan on time'
                         WHEN rate = 'great' THEN 'loans repaid on time' WHEN rate = 'ok' THEN 'a mixed record'
                         ELSE 'late payments on record' END),
        jsonb_build_object('key', 'use', 'name', 'Credit in use', 'weight', setting_num('credit.w_use', 0.30), 'value', f->'use',
            'note', CASE WHEN (f->>'owed')::bigint = 0 THEN 'nothing owed'
                         ELSE format('%s owed of about %s on offer', emp_usd((f->>'owed')::bigint), emp_usd((f->>'line')::bigint)) END),
        jsonb_build_object('key', 'age', 'name', 'Account age', 'weight', setting_num('credit.w_age', 0.15), 'value', f->'age',
            'note', format('%s day%s', f->>'days', CASE WHEN (f->>'days')::int = 1 THEN '' ELSE 's' END)),
        jsonb_build_object('key', 'mix', 'name', 'Account mix', 'weight', setting_num('credit.w_mix', 0.10), 'value', f->'mix',
            'note', format('%s of %s kinds (loan repaid, home, savings, insurance)', f->>'kinds', setting_num('credit.mix_kinds', 4))),
        jsonb_build_object('key', 'new', 'name', 'New applications', 'weight', setting_num('credit.w_new', 0.10), 'value', f->'new',
            'note', format('%s loan%s in the last 30 days', f->>'applications', CASE WHEN (f->>'applications')::int = 1 THEN '' ELSE 's' END))),
        'record', (SELECT coalesce(jsonb_agg(jsonb_build_object('principal', l.principal, 'status', l.status, 'late', l.late,
                       'takenAt', l.taken_at, 'bank', (SELECT q.name FROM venues q WHERE q.id = l.venue_id),
                       'product', (SELECT bp.name FROM bank_terms bt JOIN bank_products bp ON bp.profile = bt.profile AND bp.code = l.product
                                   WHERE bt.venue_id = l.venue_id)) ORDER BY l.id DESC), '[]')
                   FROM (SELECT * FROM loans WHERE player_id = player ORDER BY id DESC LIMIT 6) l));
END $$;

-- ---------------------------------------------------------------- lending by the score

-- How much the bank lends now: as before (046), with the score in place of the old credit.
CREATE OR REPLACE FUNCTION emp_loan_limit(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT greatest(0, floor(credit_line(player) * (0.5 + credit_index(player) / 100.0) * (1 + emp_mod(player, 'bank.limit'))
        - coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0)))::bigint
$$;

-- One product of a bank for this player: its rate, limit, term and whether the bank will lend it.
CREATE FUNCTION bank_product_offer(player bigint, t bank_terms, bp bank_products, score integer, idx double precision) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE open_ double precision; gross double precision; lim bigint; rate double precision; days integer;
BEGIN
    open_ := coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0);
    gross := emp_loan_limit(player) + open_;
    lim := greatest(0, floor(gross * t.limit_mult * bp.limit_mult - open_))::bigint;
    rate := setting_num('bank.loan_rate_day', 0.015) * greatest(0.4, 1.5 - idx / 100.0) * (1 - emp_mod(player, 'bank.rate')) * t.rate_mult * bp.rate_mult;
    days := greatest(1, round(t.days * bp.days_mult))::int;
    RETURN jsonb_build_object('code', bp.code, 'name', bp.name, 'blurb', bp.blurb, 'builder', bp.builder,
        'rateDay', round(rate::numeric, 5)::float8, 'limit', lim, 'days', days,
        'minScore', greatest(bp.min_score, round(300 + 5.5 * t.min_credit)::int),
        'lends', idx >= t.min_credit AND score >= bp.min_score);
END $$;

-- What this bank offers this player (059, by the score): the main product's terms, and every product it has.
CREATE OR REPLACE FUNCTION bank_offer(player bigint, v venues) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t bank_terms := bank_terms_of(v); p bank_profiles; score integer := credit_score(player); idx double precision; main jsonb; offers jsonb;
BEGIN
    idx := (score - 300) / 5.5;
    SELECT * INTO p FROM bank_profiles WHERE code = t.profile;
    SELECT jsonb_agg(bank_product_offer(player, t, bp, score, idx) ORDER BY bp.ord, bp.code) INTO offers
    FROM bank_products bp WHERE bp.profile = t.profile;
    main := coalesce(offers->0, bank_product_offer(player, t, ROW(t.profile, 'loan', 'Loan', '', 0, 1, 1, 1, 300, false)::bank_products, score, idx));
    RETURN place_json(v, (SELECT k FROM venue_kinds k WHERE k.code = 'bank')) || jsonb_build_object(
        'profile', p.label, 'blurb', p.blurb, 'rateDay', main->'rateDay', 'limit', main->'limit', 'days', main->'days',
        'minCredit', round(300 + 5.5 * t.min_credit)::int, 'lends', idx >= t.min_credit,
        'offers', coalesce(offers, jsonb_build_array(main)),
        'savingsRateDay', round((setting_num('bank.savings_rate_day', 0.002) * p.savings_mult)::numeric, 5)::float8,
        'metres', round(ST_Distance(v.place::geography, travel_position(player)::geography)));
END $$;

-- ---------------------------------------------------------------- savings

CREATE FUNCTION savings_rate(v_id bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT setting_num('bank.savings_rate_day', 0.002) * coalesce((SELECT bp.savings_mult FROM bank_terms bt JOIN bank_profiles bp ON bp.code = bt.profile
                                                                  WHERE bt.venue_id = v_id), 1)
$$;

-- Pays interest on a player's savings up to now (on the part under the cap).
CREATE FUNCTION savings_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a savings_accounts; days double precision; cap double precision := setting_num('bank.savings_cap', 250000) * emp_index(); earn double precision;
BEGIN
    FOR a IN SELECT * FROM savings_accounts WHERE player_id = player FOR UPDATE LOOP
        days := extract(epoch FROM now() - a.accrued_at) / 86400.0;
        IF days <= 0 THEN CONTINUE; END IF;
        earn := least(a.balance, cap) * (power(1 + savings_rate(a.venue_id), days) - 1);
        UPDATE savings_accounts SET balance = balance + earn, accrued_at = now() WHERE id = a.id;
        IF earn >= 0.005 THEN PERFORM emp_flow(player, 'savings_interest', round(earn)::bigint); END IF;
    END LOOP;
END $$;

CREATE FUNCTION savings_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'venue', a.venue_id, 'bank', v.name, 'balance', floor(a.balance)::bigint,
        'rateDay', round(savings_rate(a.venue_id)::numeric, 5)::float8, 'openedAt', a.opened_at) ORDER BY a.balance DESC), '[]')
    FROM savings_accounts a JOIN venues v ON v.id = a.venue_id WHERE a.player_id = player
$$;

-- Moves money between the bank balance and savings at a bank. At a bank: its account (opened on the first deposit).
-- On a smartphone: an account already open, named by "venue".
CREATE FUNCTION savings_move(player bigint, act text, body jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE v venues := go_at(player, ARRAY['bank']); vid bigint; amt bigint; a savings_accounts; p players; rate double precision;
BEGIN
    BEGIN
        amt := floor(coalesce((body->>'amount')::float8, 0));
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how much?');
    END;
    IF amt <= 0 THEN PERFORM api_fail(400, 'how much?'); END IF;
    IF v.id IS NOT NULL THEN
        vid := v.id;
    ELSE
        IF NOT go_phone_app(player, 'bank') THEN PERFORM api_fail(403, 'go to a bank first, or bank on a smartphone'); END IF;
        vid := nullif(body->>'venue', '')::bigint;
        IF vid IS NULL OR NOT EXISTS (SELECT 1 FROM savings_accounts WHERE player_id = player AND venue_id = vid) THEN
            PERFORM api_fail(403, 'open a savings account at a bank first');
        END IF;
    END IF;
    PERFORM savings_settle(player);
    rate := savings_rate(vid);
    IF act = 'save' THEN
        IF rate <= 0 THEN PERFORM api_fail(409, 'this bank keeps no savings accounts'); END IF;
        IF amt < setting_num('bank.savings_min', 50) THEN PERFORM api_fail(400, format('save at least %s', emp_usd(setting_num('bank.savings_min', 50)::bigint))); END IF;
        SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
        IF p.bank < amt THEN PERFORM api_fail(402, format('you have %s in the bank: deposit cash first', emp_usd(p.bank))); END IF;
        UPDATE players SET bank = bank - amt WHERE id = player;
        INSERT INTO savings_accounts (player_id, venue_id, balance) VALUES (player, vid, amt)
        ON CONFLICT (player_id, venue_id) DO UPDATE SET balance = savings_accounts.balance + EXCLUDED.balance;
        PERFORM emp_log(player, 'save', jsonb_build_object('amount', amt, 'bank', vid));
        RETURN format('Moved %s into savings at %s (%s%% a day).', emp_usd(amt), (SELECT name FROM venues WHERE id = vid), round((rate * 100)::numeric, 2));
    END IF;
    SELECT * INTO a FROM savings_accounts WHERE player_id = player AND venue_id = vid FOR UPDATE;
    IF a.id IS NULL OR a.balance < 1 THEN PERFORM api_fail(404, 'no savings at this bank'); END IF;
    amt := least(amt, floor(a.balance)::bigint);
    UPDATE savings_accounts SET balance = greatest(0, balance - amt) WHERE id = a.id;
    UPDATE players SET bank = bank + amt WHERE id = player;
    PERFORM emp_log(player, 'unsave', jsonb_build_object('amount', amt, 'bank', vid));
    RETURN format('Moved %s from savings to your bank balance.', emp_usd(amt));
END $$;

-- Savings count as money in net worth.
ALTER FUNCTION emp_net_worth(bigint) RENAME TO emp_net_worth_063;
CREATE FUNCTION emp_net_worth(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT emp_net_worth_063(player) + coalesce((SELECT floor(sum(balance))::bigint FROM savings_accounts WHERE player_id = player), 0)
$$;

-- ---------------------------------------------------------------- the bank screen and actions

ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_063;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; rep jsonb; idx double precision;
BEGIN
    PERFORM savings_settle(player);
    r := emp_bank_view_063(player);
    rep := credit_report(player);
    idx := ((rep->>'score')::int - 300) / 5.5;
    RETURN r || jsonb_build_object('credit', rep->'score', 'creditBand', rep->'band', 'creditReport', rep,
        'savings', savings_json(player),
        'savingsTotal', coalesce((SELECT floor(sum(balance))::bigint FROM savings_accounts WHERE player_id = player), 0),
        'savingsCap', floor(setting_num('bank.savings_cap', 250000) * emp_index())::bigint)
        || CASE WHEN r->'terms' IS NULL OR r->'terms' = 'null'::jsonb
                THEN jsonb_build_object('limit', emp_loan_limit(player),
                     'rateDay', setting_num('bank.loan_rate_day', 0.015) * greatest(0.4, 1.5 - idx / 100.0) * (1 - emp_mod(player, 'bank.rate')))
                ELSE '{}'::jsonb END;
END $$;

ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_063;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues; o jsonb; prod jsonb; amt bigint; l loans; line text; k venue_kinds; was loans;
BEGIN
    IF act IN ('save', 'unsave') THEN
        line := savings_move(player, act, body);
        RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player), 'line', line);
    END IF;
    IF act = 'repay' THEN
        SELECT * INTO was FROM loans WHERE id = nullif(body->>'id', '')::bigint AND player_id = player;
        o := emp_bank_action_063(player, act, body);
        -- a credit builder repaid on time builds credit faster
        IF was.id IS NOT NULL AND NOT was.late AND (SELECT status FROM loans WHERE id = was.id) = 'paid'
           AND EXISTS (SELECT 1 FROM bank_terms bt JOIN bank_products bp ON bp.profile = bt.profile AND bp.code = was.product
                       WHERE bt.venue_id = was.venue_id AND bp.builder) THEN
            UPDATE player_empire SET credit = least(100, credit + setting_num('credit.builder_bonus', 4)) WHERE player_id = player;
            o := o || jsonb_build_object('credit', credit_score(player));
        END IF;
        RETURN o;
    END IF;
    IF act <> 'borrow' OR coalesce(body->>'product', '') = '' THEN
        o := emp_bank_action_063(player, act, body);
        IF act = 'borrow' THEN
            -- the main product, recorded on the loan
            UPDATE loans SET product = (SELECT bp.code FROM bank_terms bt JOIN bank_products bp ON bp.profile = bt.profile
                                        WHERE bt.venue_id = loans.venue_id ORDER BY bp.ord, bp.code LIMIT 1)
            WHERE id = (SELECT max(id) FROM loans WHERE player_id = player) AND product IS NULL;
        END IF;
        RETURN o;
    END IF;
    -- another of the bank's products: the same checks as the main one (059), on the product's terms
    v := go_at(player, ARRAY['bank']);
    IF v.id IS NULL THEN PERFORM api_fail(403, 'loans are made at a bank: go to one'); END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = 'bank';
    IF NOT place_open(k, v.place) THEN
        PERFORM api_fail(409, format('the bank is closed: open %s:00 to %s:00', k.opens, k.closes % 24));
    END IF;
    IF NOT guest_can(player, 'empire_loans') THEN PERFORM api_fail(403, 'save your account to borrow from the bank'); END IF;
    BEGIN
        amt := floor(coalesce((body->>'amount')::float8, 0));
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'borrow how much?');
    END;
    IF amt < 100 THEN PERFORM api_fail(400, 'borrow at least $100'); END IF;
    IF EXISTS (SELECT 1 FROM loans WHERE player_id = player AND status = 'open' AND late) THEN PERFORM api_fail(409, 'pay your overdue loan first'); END IF;
    o := bank_offer(player, v);
    SELECT x INTO prod FROM jsonb_array_elements(o->'offers') x WHERE x->>'code' = body->>'product';
    IF prod IS NULL THEN PERFORM api_fail(404, format('%s does not offer that loan', v.name)); END IF;
    IF NOT (prod->>'lends')::boolean THEN
        PERFORM api_fail(409, format('%s offers the %s only with a credit score of %s or more', v.name, lower(prod->>'name'), prod->>'minScore'));
    END IF;
    IF amt > (prod->>'limit')::bigint THEN
        PERFORM api_fail(409, format('the %s lends you up to %s now', lower(prod->>'name'), emp_usd((prod->>'limit')::bigint)));
    END IF;
    INSERT INTO loans (player_id, principal, balance, rate_day, due_at, venue_id, product)
    VALUES (player, amt, amt, (prod->>'rateDay')::float8, now() + make_interval(days => (prod->>'days')::int), v.id, prod->>'code') RETURNING * INTO l;
    PERFORM money_to_bank(player, amt, 'loan', l.id);
    PERFORM emp_log(player, 'loan', jsonb_build_object('id', l.id, 'amount', amt, 'rate', l.rate_day, 'bank', v.id, 'product', l.product));
    RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player),
        'line', format('%s: %s at %s%% a day, due in %s days.', prod->>'name', emp_usd(amt), round(((prod->>'rateDay')::numeric * 100), 2), prod->>'days'));
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'credit\_%' OR p.proname LIKE 'savings\_%' OR p.proname IN
                   ('bank_offer', 'bank_product_offer', 'emp_loan_limit', 'emp_net_worth', 'emp_net_worth_063',
                    'emp_bank_view', 'emp_bank_view_063', 'emp_bank_action', 'emp_bank_action_063')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
