-- Insurance from the banks, and health cover (owner, 2026-12-15: "have different banks that offer different rates,
-- loan offers, insurance").
--
-- The insurance of 049 (policies on properties, businesses and vehicles, premiums each period, claims paid on losses)
-- gains insurers: each bank sells it at its own price. A bank's quote is the standard premium times its kind's
-- multiplier (bank_profiles.ins_mult: a private bank is cheaper, the easy lender dearer), its own spread, and the
-- buyer's credit score (better credit, a cheaper quote; credit has to be checked, so the easy lender ignores it). A
-- policy keeps the price it was sold at (price_mult) for every renewal. The bank screen shows quotes for everything the
-- player can insure, at the bank they are in, and each nearby bank's price to compare; POST bank/insure buys at the
-- bank they are in, or by smartphone from a bank nearby (body.insurer). The broker of 049 (the Property screen) still
-- sells at the standard price.
--
-- Health cover is new: a policy on the player (kind 'health') that pays part of every hospital bill (057), after a
-- deductible. Every number is a setting or a row.

INSERT INTO settings (key, value) VALUES
    ('insurance.rate_health', '0.01'),     -- premium per day as a share of the health cover value
    ('insurance.health_value', '2000'),    -- the most one hospital bill is covered for (times the price index)
    ('insurance.credit_spread', '0.4'),    -- the best credit pays (1 - spread / 2), the worst (1 + spread / 2)
    ('insurance.terms_spread', '0.5')      -- how much of a bank's own rate spread (059) shows in its insurance price
ON CONFLICT (key) DO NOTHING;

ALTER TABLE bank_profiles ADD COLUMN IF NOT EXISTS ins_mult double precision NOT NULL DEFAULT 1 CHECK (ins_mult > 0);
ALTER TABLE bank_profiles ADD COLUMN IF NOT EXISTS ins_credit boolean NOT NULL DEFAULT true;
UPDATE bank_profiles SET ins_mult = CASE code WHEN 'prime' THEN 0.8 WHEN 'community' THEN 0.9 WHEN 'high' THEN 1.0
    WHEN 'street' THEN 1.35 ELSE ins_mult END, ins_credit = (code <> 'street');

ALTER TABLE insurance_policies DROP CONSTRAINT IF EXISTS insurance_policies_kind_check;
ALTER TABLE insurance_policies ADD CONSTRAINT insurance_policies_kind_check CHECK (kind IN ('property', 'business', 'vehicle', 'health'));
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS insurer_venue_id bigint REFERENCES venues(id) ON DELETE SET NULL;
ALTER TABLE insurance_policies ADD COLUMN IF NOT EXISTS price_mult double precision NOT NULL DEFAULT 1 CHECK (price_mult > 0);

-- ---------------------------------------------------------------- health as an insurable thing (049's helpers)

CREATE OR REPLACE FUNCTION emp_ins_owner(k text, ref bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE k WHEN 'property' THEN (SELECT owner_player_id FROM properties WHERE id = ref)
                  WHEN 'business' THEN (SELECT player_id FROM businesses WHERE id = ref)
                  WHEN 'vehicle' THEN (SELECT player_id FROM vehicles WHERE id = ref)
                  WHEN 'health' THEN (SELECT id FROM players WHERE id = ref) END
$$;

CREATE OR REPLACE FUNCTION emp_ins_value(k text, ref bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT coalesce(CASE k
        WHEN 'property' THEN (SELECT property_value(p) FROM properties p WHERE p.id = ref)
        WHEN 'business' THEN (SELECT greatest(b.invested, ceil(t.setup_cost * emp_index())::bigint)
                              FROM businesses b JOIN business_types t ON t.code = b.type WHERE b.id = ref)
        WHEN 'vehicle' THEN (SELECT greatest(v.paid, m.price) FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.id = ref)
        WHEN 'health' THEN ceil(setting_num('insurance.health_value', 2000) * emp_index())::bigint END, 0)
$$;

CREATE OR REPLACE FUNCTION emp_ins_label(k text, ref bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(CASE k
        WHEN 'property' THEN (SELECT emp_prop_label(p) FROM properties p WHERE p.id = ref)
        WHEN 'business' THEN (SELECT b.name FROM businesses b WHERE b.id = ref)
        WHEN 'vehicle' THEN (SELECT m.name || ' #' || v.id FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.id = ref)
        WHEN 'health' THEN 'Health cover' END,
        k || ' #' || ref)
$$;

-- ---------------------------------------------------------------- a bank's price

-- The multiplier a bank puts on the standard premium for this player.
CREATE FUNCTION ins_price_mult(player bigint, v_id bigint) RETURNS double precision
LANGUAGE plpgsql STABLE AS $$
DECLARE t bank_terms; p bank_profiles; credit double precision := 1;
BEGIN
    SELECT * INTO t FROM bank_terms WHERE venue_id = v_id;
    IF t.venue_id IS NULL THEN RETURN 1; END IF;
    SELECT * INTO p FROM bank_profiles WHERE code = t.profile;
    IF p.ins_credit THEN
        credit := 1 + setting_num('insurance.credit_spread', 0.4) * (0.5 - (credit_score(player) - 300) / 550.0);
    END IF;
    RETURN round((p.ins_mult * power(t.rate_mult / greatest(0.01, p.rate_mult), setting_num('insurance.terms_spread', 0.5)) * credit)::numeric, 4)::float8;
END $$;

-- What a player can insure now: their properties, businesses and vehicles not yet covered, and their health.
CREATE FUNCTION ins_insurable(player bigint) RETURNS TABLE (k text, id bigint)
LANGUAGE sql STABLE AS $$
    SELECT a.k, a.id FROM (
        SELECT 'property' AS k, p.id FROM properties p WHERE p.owner_player_id = player
        UNION ALL SELECT 'business', b.id FROM businesses b WHERE b.player_id = player
        UNION ALL SELECT 'vehicle', v.id FROM vehicles v WHERE v.player_id = player
        UNION ALL SELECT 'health', player) a
    WHERE NOT EXISTS (SELECT 1 FROM insurance_policies i WHERE i.kind = a.k AND i.ref_id = a.id AND i.status = 'active')
$$;

-- The insurance part of the bank screen: the price here (or none away from a bank), the quote for everything
-- insurable at the usual cover (75 %, 10 % deductible), each bank nearby's price, and the player's policies.
CREATE FUNCTION ins_bank_json(player bigint, here venues, banks jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE m double precision := CASE WHEN here.id IS NOT NULL THEN ins_price_mult(player, here.id) END;
BEGIN
    RETURN jsonb_build_object('mult', m, 'periodHours', setting_num('insurance.period_hours', 24),
        'coverages', '[0.5, 0.75, 0.9]'::jsonb, 'deductibles', '[0.05, 0.1, 0.2]'::jsonb,
        'quotes', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', a.k, 'id', a.id, 'label', emp_ins_label(a.k, a.id),
                'value', emp_ins_value(a.k, a.id),
                'standard', emp_ins_premium(player, a.k, a.id, emp_ins_value(a.k, a.id), 0.75, 0.1),
                'premium', CASE WHEN m IS NOT NULL THEN greatest(1, ceil(emp_ins_premium(player, a.k, a.id, emp_ins_value(a.k, a.id), 0.75, 0.1) * m))::bigint END)
                ORDER BY a.k = 'health' DESC, a.k, a.id), '[]') FROM ins_insurable(player) a),
        'banks', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', (b->>'id')::bigint, 'name', b->>'name', 'profile', b->>'profile',
                'mult', ins_price_mult(player, (b->>'id')::bigint))), '[]') FROM jsonb_array_elements(banks) b),
        'policies', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'kind', c.kind, 'ref', c.ref_id, 'label', c.label,
                'value', c.insured_value, 'coverage', c.coverage, 'deductible', ceil(c.insured_value * c.deductible_share),
                'premium', c.premium, 'paidUntil', c.paid_until, 'claims', c.claims, 'paidOut', c.paid_out,
                'insurer', coalesce((SELECT q.name FROM venues q WHERE q.id = c.insurer_venue_id), 'Broker'), 'priceMult', c.price_mult)
                ORDER BY c.id DESC), '[]')
            FROM insurance_policies c WHERE c.player_id = player AND c.status = 'active'));
END $$;

-- Buys cover from a bank: the one the player is in, or by smartphone one nearby (body.insurer).
CREATE FUNCTION ins_buy(player bigint, body jsonb) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE here venues := go_at(player, ARRAY['bank']); vid bigint; k text := body->>'kind'; ref bigint; cov double precision;
        ded double precision; val bigint; mult double precision; prem bigint; c insurance_policies; bank_name text;
BEGIN
    BEGIN
        ref := CASE WHEN k = 'health' THEN player ELSE (body->>'id')::bigint END;
        cov := coalesce((body->>'coverage')::float8, 0.75); ded := coalesce((body->>'deductible')::float8, 0.1);
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'kind, id, coverage, deductible');
    END;
    IF here.id IS NOT NULL THEN
        vid := here.id;
    ELSE
        IF NOT go_phone_app(player, 'bank') THEN PERFORM api_fail(403, 'buy insurance at a bank, or by smartphone'); END IF;
        vid := nullif(body->>'insurer', '')::bigint;
        IF vid IS NULL OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(bank_compare(player)) b WHERE (b->>'id')::bigint = vid) THEN
            PERFORM api_fail(400, 'choose a bank nearby to insure with');
        END IF;
    END IF;
    IF k NOT IN ('property', 'business', 'vehicle', 'health') THEN PERFORM api_fail(400, 'insure a property, business, vehicle or your health'); END IF;
    IF cov NOT IN (0.5, 0.75, 0.9) THEN PERFORM api_fail(400, 'coverage: 0.5, 0.75 or 0.9'); END IF;
    IF ded NOT IN (0.05, 0.1, 0.2) THEN PERFORM api_fail(400, 'deductible: 0.05, 0.1 or 0.2'); END IF;
    IF emp_ins_owner(k, ref) IS DISTINCT FROM player THEN PERFORM api_fail(404, 'you have no such ' || k); END IF;
    IF EXISTS (SELECT 1 FROM insurance_policies WHERE kind = k AND ref_id = ref AND status = 'active') THEN
        PERFORM api_fail(409, 'it is already insured');
    END IF;
    val := emp_ins_value(k, ref);
    mult := ins_price_mult(player, vid);
    prem := greatest(1, ceil(emp_ins_premium(player, k, ref, val, cov, ded) * mult))::bigint;
    INSERT INTO insurance_policies (player_id, kind, ref_id, label, insured_value, coverage, deductible_share, premium, paid_until,
                                    premiums_paid, insurer_venue_id, price_mult)
    VALUES (player, k, ref, emp_ins_label(k, ref), val, cov, ded, prem,
            now() + make_interval(secs => setting_num('insurance.period_hours', 24) * 3600), prem, vid, mult) RETURNING * INTO c;
    PERFORM emp_pay(player, prem, 'insurance', c.id);
    bank_name := (SELECT name FROM venues WHERE id = vid);
    PERFORM emp_log(player, 'insure', jsonb_build_object('policy', c.id, 'kind', k, 'bank', vid, 'premium', prem));
    RETURN format('%s insured with %s: %s cover, %s deductible, %s every %s h.', c.label, bank_name, round(cov * 100) || '%',
        emp_usd(ceil(val * ded)::bigint), emp_usd(prem), setting_num('insurance.period_hours', 24));
END $$;

-- Renewals at the price the policy was sold at (049, with price_mult).
CREATE OR REPLACE FUNCTION emp_policies_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c insurance_policies; per interval := make_interval(secs => setting_num('insurance.period_hours', 24) * 3600);
        val bigint; prem bigint; n integer;
BEGIN
    FOR c IN SELECT * FROM insurance_policies WHERE player_id = player AND status = 'active' ORDER BY id FOR UPDATE LOOP
        IF emp_ins_owner(c.kind, c.ref_id) IS DISTINCT FROM player THEN
            UPDATE insurance_policies SET status = 'ended', ended_at = now() WHERE id = c.id;
            CONTINUE;
        END IF;
        n := 0;
        WHILE c.paid_until <= now() AND n < 60 LOOP
            n := n + 1;
            val := emp_ins_value(c.kind, c.ref_id);
            prem := greatest(1, ceil(emp_ins_premium(player, c.kind, c.ref_id, val, c.coverage, c.deductible_share) * c.price_mult))::bigint;
            IF (SELECT cash + bank FROM players WHERE id = player) < prem THEN
                UPDATE insurance_policies SET status = 'lapsed', ended_at = c.paid_until, insured_value = val, premium = prem WHERE id = c.id;
                PERFORM emp_note(player, 'insurance', format('Your insurance on %s lapsed: the premium of %s was not paid.', c.label, emp_usd(prem)));
                EXIT;
            END IF;
            PERFORM emp_pay(player, prem, 'insurance', c.id);
            c.paid_until := c.paid_until + per;
            UPDATE insurance_policies SET paid_until = c.paid_until, insured_value = val, premium = prem,
                premiums_paid = premiums_paid + prem WHERE id = c.id;
        END LOOP;
    END LOOP;
END $$;

-- Insurance counts in the credit mix (063).
CREATE OR REPLACE FUNCTION credit_mix_kinds(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT (EXISTS (SELECT 1 FROM loans WHERE player_id = player AND status = 'paid'))::int
         + (EXISTS (SELECT 1 FROM rentals WHERE player_id = player AND ended_at IS NULL)
            OR EXISTS (SELECT 1 FROM properties WHERE owner_player_id = player))::int
         + (EXISTS (SELECT 1 FROM savings_accounts WHERE player_id = player AND balance >= 1))::int
         + (EXISTS (SELECT 1 FROM insurance_policies WHERE player_id = player AND status = 'active'))::int
$$;

-- ---------------------------------------------------------------- the hospital pays out on health cover (057)

ALTER FUNCTION go_hospital(bigint, text) RENAME TO go_hospital_064;
CREATE FUNCTION go_hospital(player bigint, method text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; c insurance_policies; cost bigint; back bigint;
BEGIN
    PERFORM emp_policies_settle(player);
    SELECT * INTO c FROM insurance_policies WHERE player_id = player AND kind = 'health' AND status = 'active' AND paid_until > now();
    IF method <> 'POST' THEN
        r := go_hospital_064(player, method);
        cost := (r->>'cost')::bigint;
        RETURN r || jsonb_build_object('cover', CASE WHEN c.id IS NOT NULL THEN jsonb_build_object('policy', c.id,
            'pays', floor(greatest(0, least(cost, c.insured_value) - ceil(c.insured_value * c.deductible_share)) * c.coverage)::bigint) END);
    END IF;
    -- the bill, by 057's rule, before treatment heals
    SELECT ceil((100 - v.health) * setting_num('vitals.treat_per_point', 3))::bigint INTO cost FROM vitals_now(player) v;
    r := go_hospital_064(player, method);
    IF c.id IS NULL THEN RETURN r; END IF;
    back := emp_insurance_claim(player, 'health', player, cost, 'treatment');
    RETURN r || jsonb_build_object('insurancePaid', back,
        'line', (r->>'line') || CASE WHEN back > 0 THEN format(' Your health cover paid back %s.', emp_usd(back)) ELSE ' Below your deductible: cover paid nothing.' END);
END $$;

-- ---------------------------------------------------------------- the bank screen and actions

ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_064;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    PERFORM emp_policies_settle(player);
    r := emp_bank_view_064(player);
    RETURN r || jsonb_build_object('insurance', ins_bank_json(player, go_at(player, ARRAY['bank']), coalesce(r->'banks', '[]'::jsonb)));
END $$;

ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_064;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE line text; c insurance_policies;
BEGIN
    IF act = 'insure' THEN
        line := ins_buy(player, body);
        RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player), 'line', line);
    ELSIF act = 'uninsure' THEN
        SELECT * INTO c FROM insurance_policies WHERE id = nullif(body->>'policy', '')::bigint AND player_id = player FOR UPDATE;
        IF c.id IS NULL THEN PERFORM api_fail(404, 'no such policy'); END IF;
        IF c.status <> 'active' THEN PERFORM api_fail(409, 'that policy is not active'); END IF;
        UPDATE insurance_policies SET status = 'cancelled', ended_at = now() WHERE id = c.id;
        RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player), 'line', format('Insurance on %s cancelled.', c.label));
    END IF;
    RETURN emp_bank_action_064(player, act, body);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'ins\_%' OR p.proname IN
                   ('emp_ins_owner', 'emp_ins_value', 'emp_ins_label', 'emp_policies_settle', 'credit_mix_kinds',
                    'go_hospital', 'go_hospital_064', 'emp_bank_view', 'emp_bank_view_064', 'emp_bank_action', 'emp_bank_action_064')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
