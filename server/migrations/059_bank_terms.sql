-- Each bank lends on its own terms (owner, 2026-12-15: "i want to only be able to borrow at banks and how much they
-- can borrow and rates, are dependt on each bank, each bank is different").
--  - Borrowing happens only in person at a bank (online banking on a phone, 058, keeps the balance, the loans and
--    repaying, but not borrowing).
--  - Every bank has a profile (bank_profiles: a prime lender, a community bank, a high-street bank, a street lender),
--    chosen for it once from its id, and its own terms within that profile (bank_terms): how much it lends against the
--    player's standing (limit_mult times 046's limit), its daily rate (rate_mult times 046's rate), how long a loan runs,
--    and the credit score it asks for. A loan remembers the bank that made it.
--  - The bank screen shows this bank's terms, and the banks nearby to compare.
-- The profiles and the spread are data and settings, not fixed decisions.

CREATE TABLE bank_profiles (
    code        text PRIMARY KEY,
    label       text NOT NULL,
    blurb       text NOT NULL,
    rate_mult   double precision NOT NULL CHECK (rate_mult > 0),
    limit_mult  double precision NOT NULL CHECK (limit_mult > 0),
    days        integer NOT NULL CHECK (days >= 1),
    min_credit  integer NOT NULL DEFAULT 0 CHECK (min_credit BETWEEN 0 AND 100),
    weight      integer NOT NULL DEFAULT 1 CHECK (weight >= 0)
);
ALTER TABLE bank_profiles ENABLE ROW LEVEL SECURITY;
INSERT INTO bank_profiles (code, label, blurb, rate_mult, limit_mult, days, min_credit, weight) VALUES
    ('prime',     'Private bank',   'Low rates and long terms, for customers with good credit.', 0.65, 0.9, 14, 60, 2),
    ('community', 'Community bank', 'Small loans at fair rates.',                                0.85, 0.6, 10, 30, 3),
    ('high',      'High street',    'The usual terms.',                                          1.0,  1.0,  7, 15, 4),
    ('street',    'Easy lender',    'Lends big to anyone, at a price, and wants it back fast.',  1.7,  1.6,  4,  0, 2)
ON CONFLICT (code) DO NOTHING;

INSERT INTO settings (key, value) VALUES
    ('bank.terms_spread', '0.15'),   -- each bank's rate and limit vary by up to this share around its profile's
    ('bank.compare_km', '3')         -- banks this close show on the bank screen to compare
ON CONFLICT (key) DO NOTHING;

CREATE TABLE bank_terms (
    venue_id    bigint PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
    profile     text NOT NULL REFERENCES bank_profiles(code),
    rate_mult   double precision NOT NULL,
    limit_mult  double precision NOT NULL,
    days        integer NOT NULL,
    min_credit  integer NOT NULL
);
ALTER TABLE bank_terms ENABLE ROW LEVEL SECURITY;

ALTER TABLE loans ADD COLUMN venue_id bigint REFERENCES venues(id) ON DELETE SET NULL;

-- A bank's terms: made the first time they are asked for, from the bank's id (the same every time).
CREATE FUNCTION bank_terms_of(v venues) RETURNS bank_terms
LANGUAGE plpgsql AS $$
DECLARE t bank_terms; p bank_profiles; total integer; pick double precision; acc integer := 0;
        spread double precision := setting_num('bank.terms_spread', 0.15);
BEGIN
    SELECT * INTO t FROM bank_terms WHERE venue_id = v.id;
    IF t.venue_id IS NOT NULL THEN RETURN t; END IF;
    SELECT sum(weight) INTO total FROM bank_profiles;
    pick := street_hash01('bank:' || v.id || ':profile') * greatest(total, 1);
    FOR p IN SELECT * FROM bank_profiles WHERE weight > 0 ORDER BY code LOOP
        acc := acc + p.weight;
        EXIT WHEN pick < acc;
    END LOOP;
    INSERT INTO bank_terms (venue_id, profile, rate_mult, limit_mult, days, min_credit)
    VALUES (v.id, p.code,
        round((p.rate_mult * (1 + spread * (2 * street_hash01('bank:' || v.id || ':rate') - 1)))::numeric, 3),
        round((p.limit_mult * (1 + spread * (2 * street_hash01('bank:' || v.id || ':limit') - 1)))::numeric, 3),
        p.days, p.min_credit)
    ON CONFLICT (venue_id) DO NOTHING;
    SELECT * INTO t FROM bank_terms WHERE venue_id = v.id;
    RETURN t;
END $$;

-- What this bank offers this player: its rate, how much it will lend now, for how long, and whether it will lend.
CREATE FUNCTION bank_offer(player bigint, v venues) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t bank_terms := bank_terms_of(v); p bank_profiles; credit double precision; open_ double precision; gross double precision;
        rate double precision; lim bigint;
BEGIN
    SELECT * INTO p FROM bank_profiles WHERE code = t.profile;
    credit := coalesce((SELECT e.credit FROM player_empire e WHERE e.player_id = player), 50);
    open_ := coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0);
    gross := emp_loan_limit(player) + open_;
    lim := greatest(0, floor(gross * t.limit_mult - open_))::bigint;
    rate := setting_num('bank.loan_rate_day', 0.015) * greatest(0.4, 1.5 - credit / 100.0) * (1 - emp_mod(player, 'bank.rate')) * t.rate_mult;
    RETURN place_json(v, (SELECT k FROM venue_kinds k WHERE k.code = 'bank')) || jsonb_build_object(
        'profile', p.label, 'blurb', p.blurb, 'rateDay', round(rate::numeric, 5)::float8, 'limit', lim, 'days', t.days,
        'minCredit', t.min_credit, 'lends', credit >= t.min_credit,
        'metres', round(ST_Distance(v.place::geography, travel_position(player)::geography)));
END $$;

-- The banks near the player, to compare (the one they are at first).
CREATE FUNCTION bank_compare(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE here geometry := travel_position(player); km double precision := setting_num('bank.compare_km', 3);
BEGIN
    IF here IS NULL THEN RETURN '[]'::jsonb; END IF;
    RETURN coalesce((SELECT jsonb_agg(bank_offer(player, v) ORDER BY v.place <-> here) FROM (
        SELECT * FROM venues q WHERE q.kind = 'bank' AND q.place && ST_Expand(here, km / 80.0)
          AND ST_DWithin(q.place::geography, here::geography, km * 1000) ORDER BY q.place <-> here LIMIT 6) v), '[]'::jsonb);
END $$;

-- The bank screen: at a bank, its own terms (rate, limit, term) in place of the general ones; the banks nearby either way.
ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_059;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := emp_bank_view_059(player); v venues := go_at(player, ARRAY['bank']); o jsonb;
BEGIN
    r := r || jsonb_build_object('banks', bank_compare(player),
        'loans', (SELECT coalesce(jsonb_agg(l || jsonb_build_object('bank', (SELECT q.name FROM venues q JOIN loans x ON x.venue_id = q.id
                                                                                 WHERE x.id = (l->>'id')::bigint))), '[]')
                  FROM jsonb_array_elements(r->'loans') l));
    IF v.id IS NULL THEN
        RETURN r || jsonb_build_object('terms', NULL);
    END IF;
    o := bank_offer(player, v);
    RETURN r || jsonb_build_object('terms', o, 'rateDay', o->'rateDay', 'limit', o->'limit', 'days', o->'days');
END $$;

-- Borrowing: only at a bank, on its terms. Everything else as before (058: online, 055: at the counter).
ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_059;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues; k venue_kinds; o jsonb; amt bigint; l loans; rate double precision; days integer;
BEGIN
    IF act <> 'borrow' THEN RETURN emp_bank_action_059(player, act, body); END IF;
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
    IF NOT (o->>'lends')::boolean THEN
        PERFORM api_fail(409, format('%s lends only with a credit score of %s or more', v.name, o->>'minCredit'));
    END IF;
    IF amt > (o->>'limit')::bigint THEN
        PERFORM api_fail(409, format('%s lends you up to %s now', v.name, emp_usd((o->>'limit')::bigint)));
    END IF;
    rate := (o->>'rateDay')::double precision;
    days := (o->>'days')::int;
    INSERT INTO loans (player_id, principal, balance, rate_day, due_at, venue_id)
    VALUES (player, amt, amt, rate, now() + make_interval(days => days), v.id) RETURNING * INTO l;
    PERFORM money_to_bank(player, amt, 'loan', l.id);
    PERFORM emp_log(player, 'loan', jsonb_build_object('id', l.id, 'amount', amt, 'rate', rate, 'bank', v.id));
    RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player),
        'line', format('%s lent you %s at %s%% a day, due in %s days.', v.name, emp_usd(amt), round((rate * 100)::numeric, 2), days));
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'bank\_%' OR p.proname IN
                   ('emp_bank_view', 'emp_bank_view_059', 'emp_bank_action', 'emp_bank_action_059')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
