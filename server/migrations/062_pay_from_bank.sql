-- Rent, bills and purchases are paid from cash on hand first, then the bank (economy simulation, docs/ECONOMY_SIM.md,
-- bugs B1 and B2). Empire income goes to the bank, and pockets hold only so much, so players who kept their money in
-- the bank were evicted, had property seized and could not buy a house while rich. The functions below are the ones
-- from 018 and 021 with only the payment lines changed (cash -> cash + bank, and money_out for the charge);
-- property_request_021 is 021's property_request, which 023 wraps under that name.

-- Takes `amount` (which the caller made sure the player has) from cash first, then the bank. Returns cash on hand.
CREATE FUNCTION money_out(player bigint, amount bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE c bigint; bal bigint;
BEGIN
    SELECT cash INTO c FROM players WHERE id = player FOR UPDATE;
    UPDATE players SET cash = cash - least(c, amount), bank = bank - (amount - least(c, amount))
    WHERE id = player RETURNING cash INTO bal;
    RETURN bal;
END $$;

-- A purchase, upgrade, fare or property action: from cash, then the bank (009 took cash only).
CREATE OR REPLACE FUNCTION api_debit(player bigint, amount bigint, kind text, ref_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF money_pay(player, amount, kind, ref_id) IS NULL THEN
        PERFORM api_fail(402, 'not enough money');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION run_rent(max_rows integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r rentals%ROWTYPE; due bigint; have bigint; paid bigint; bal bigint; still bigint; n integer := 0;
BEGIN
    FOR r IN SELECT * FROM rentals WHERE ended_at IS NULL AND paid_until < now() - interval '1 minute'
             ORDER BY paid_until LIMIT max_rows FOR UPDATE SKIP LOCKED LOOP
        due := floor(r.rent_per_hour * extract(epoch FROM (now() - r.paid_until)) / 3600.0)::bigint + r.owed;
        SELECT cash + bank INTO have FROM players WHERE id = r.player_id FOR UPDATE;
        paid := greatest(0, least(have, due));
        IF paid > 0 THEN
            bal := money_out(r.player_id, paid);
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (r.player_id, -paid, bal, 'rent', r.property_id);
        END IF;
        still := due - paid;
        UPDATE rentals SET paid_until = now(), owed = still,
               arrears_since = CASE WHEN still > 0 THEN coalesce(arrears_since, now()) END
        WHERE id = r.id;
        IF still > 0 AND r.arrears_since IS NOT NULL
           AND r.arrears_since < now() - make_interval(hours => setting_num('rent.evict_hours', 24)::int) THEN
            UPDATE rentals SET ended_at = now(), end_reason = 'evicted' WHERE id = r.id;
            UPDATE players SET home_property_id = NULL WHERE id = r.player_id AND home_property_id = r.property_id;
            INSERT INTO events (region_id, player_id, kind, payload)
            VALUES (NULL, r.player_id, 'home.evicted', jsonb_build_object('property', r.property_id, 'owed', still));
        END IF;
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

CREATE OR REPLACE FUNCTION run_rent_for(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r rentals%ROWTYPE; due bigint; have bigint; paid bigint; bal bigint;
BEGIN
    SELECT * INTO r FROM rentals WHERE player_id = player AND ended_at IS NULL FOR UPDATE;
    IF r.id IS NULL THEN
        RETURN;
    END IF;
    due := floor(r.rent_per_hour * extract(epoch FROM (now() - r.paid_until)) / 3600.0)::bigint + r.owed;
    SELECT cash + bank INTO have FROM players WHERE id = player FOR UPDATE;
    paid := greatest(0, least(have, due));
    IF paid > 0 THEN
        bal := money_out(player, paid);
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (player, -paid, bal, 'rent', r.property_id);
    END IF;
    UPDATE rentals SET paid_until = now(), owed = due - paid WHERE id = r.id;
END $$;

CREATE OR REPLACE FUNCTION bills_settle(prop bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    p properties%ROWTYPE; hours double precision; due bigint; have bigint; paid bigint; bal bigint; still bigint;
    lose double precision; overdue_h double precision; owner bigint;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
    IF p.id IS NULL OR p.owner_player_id IS NULL THEN
        RETURN;
    END IF;
    owner := p.owner_player_id;
    IF p.bills_paid_until IS NULL THEN
        UPDATE properties SET bills_paid_until = coalesce(acquired_at, now()) WHERE id = prop;
        p.bills_paid_until := coalesce(p.acquired_at, now());
    END IF;
    hours := extract(epoch FROM (now() - p.bills_paid_until)) / 3600.0;
    IF hours < 1.0 / 60 THEN
        RETURN;
    END IF;
    due := floor(property_bills_hour(p) * hours)::bigint + p.bills_owed;
    SELECT cash + bank INTO have FROM players WHERE id = owner FOR UPDATE;
    paid := greatest(0, least(have, due));
    IF paid > 0 THEN
        bal := money_out(owner, paid);
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (owner, -paid, bal, 'bills', prop);
    END IF;
    still := due - paid;
    -- decline: ageing always, faster while a bill is overdue
    lose := setting_num('bills.age_condition_day', 1) * hours / 24.0
            + CASE WHEN p.bills_owed > 0 OR still > 0 THEN setting_num('bills.overdue_condition_hour', 2) * hours ELSE 0 END
            + p.condition_carry;
    UPDATE properties SET bills_paid_until = now(), bills_owed = still,
        overdue_since = CASE WHEN still > 0 THEN coalesce(overdue_since, now()) END,
        utilities_off = CASE WHEN still > 0 THEN utilities_off ELSE false END,
        lien = CASE WHEN still > 0 THEN lien ELSE false END,
        condition = greatest(0, condition - floor(lose)::int),
        condition_carry = lose - floor(lose),
        version = version + 1
    WHERE id = prop
    RETURNING * INTO p;
    IF still <= 0 OR p.overdue_since IS NULL THEN
        RETURN;
    END IF;
    overdue_h := extract(epoch FROM (now() - p.overdue_since)) / 3600.0;
    IF overdue_h >= setting_num('bills.seize_hours', 72) THEN
        INSERT INTO property_seizures (property_id, player_id, owed) VALUES (prop, owner, still);
        -- the city takes it: the debt goes with it (cleared first, so the lien does not hold the change back)
        UPDATE properties SET bills_owed = 0, lien = false WHERE id = prop;
        UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, upgrade_level = 0, security = 0,
            income_paid_at = NULL, income_carry = 0, version = version + 1 WHERE id = prop;
        INSERT INTO events (region_id, player_id, kind, payload) VALUES
            (NULL, owner, 'property.seized', jsonb_build_object('property', prop, 'owed', still)),
            (p.region_id, NULL, 'property.owner', jsonb_build_object('id', prop, 'owner', NULL));
    ELSIF overdue_h >= setting_num('bills.lien_hours', 48) AND NOT p.lien THEN
        UPDATE properties SET lien = true, utilities_off = true WHERE id = prop;
        INSERT INTO events (region_id, player_id, kind, payload)
        VALUES (NULL, owner, 'bills.lien', jsonb_build_object('property', prop, 'owed', still));
    ELSIF overdue_h >= setting_num('bills.cutoff_hours', 6) AND NOT p.utilities_off THEN
        UPDATE properties SET utilities_off = true WHERE id = prop;
        INSERT INTO events (region_id, player_id, kind, payload)
        VALUES (NULL, owner, 'bills.cutoff', jsonb_build_object('property', prop, 'owed', still));
    ELSIF p.overdue_since > now() - interval '2 minutes' THEN
        INSERT INTO events (region_id, player_id, kind, payload)
        VALUES (NULL, owner, 'bills.overdue', jsonb_build_object('property', prop, 'owed', still));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION properties_bill_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE bal bigint; paid bigint;
BEGIN
    IF OLD.lien AND NEW.lien AND (NEW.owner_player_id IS DISTINCT FROM OLD.owner_player_id OR NEW.upgrade_level > OLD.upgrade_level) THEN
        PERFORM api_fail(409, 'the property has a tax lien: pay what is owed first');
    END IF;
    IF NEW.owner_player_id IS DISTINCT FROM OLD.owner_player_id THEN
        IF OLD.owner_player_id IS NOT NULL AND OLD.bills_owed > 0 THEN
            SELECT least(cash + bank, OLD.bills_owed) INTO paid FROM players WHERE id = OLD.owner_player_id;
            IF paid > 0 THEN
                bal := money_out(OLD.owner_player_id, paid);
                INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (OLD.owner_player_id, -paid, bal, 'bills', OLD.id);
            END IF;
        END IF;
        NEW.bills_paid_until := CASE WHEN NEW.owner_player_id IS NOT NULL THEN now() END;
        NEW.bills_owed := 0;
        NEW.overdue_since := NULL;
        NEW.utilities_off := false;
        NEW.lien := false;
        NEW.insured := false;
    END IF;
    RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION property_request_021(player bigint, prop bigint, method text, action text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; cost bigint; bal bigint; mins integer; paid bigint;
BEGIN
    IF action NOT IN ('bills', 'pay', 'insure', 'repair', 'renovate') THEN
        RETURN NULL;
    END IF;
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF action = 'bills' AND method = 'GET' THEN
        RETURN property_bills(player, prop);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    PERFORM bills_settle(prop);
    SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF p.owner_player_id IS DISTINCT FROM player THEN
        PERFORM api_fail(403, 'you do not own this property');
    END IF;
    IF action = 'pay' THEN
        SELECT least(cash + bank, p.bills_owed) INTO paid FROM players WHERE id = player FOR UPDATE;
        IF paid <= 0 THEN
            PERFORM api_fail(402, CASE WHEN p.bills_owed = 0 THEN 'nothing is owed' ELSE 'not enough money' END);
        END IF;
        bal := money_out(player, paid);
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (player, -paid, bal, 'bills', prop);
        UPDATE properties SET bills_owed = bills_owed - paid,
            overdue_since = CASE WHEN bills_owed - paid > 0 THEN overdue_since END,
            utilities_off = CASE WHEN bills_owed - paid > 0 THEN utilities_off ELSE false END,
            lien = CASE WHEN bills_owed - paid > 0 THEN lien ELSE false END, version = version + 1
        WHERE id = prop;
    ELSIF action = 'insure' THEN
        UPDATE properties SET insured = coalesce((body->>'on')::boolean, NOT insured) WHERE id = prop;
    ELSE
        IF p.lien THEN
            PERFORM api_fail(409, 'the property has a tax lien: pay what is owed first');
        END IF;
        IF p.works_until > now() THEN
            PERFORM api_fail(409, 'works are already under way');
        END IF;
        IF NOT travel_near(player, prop, setting_num('presence.metres', 60)) THEN
            PERFORM api_fail(403, 'you have to be there: walk to it first');
        END IF;
        IF action = 'repair' AND p.condition >= 100 THEN
            PERFORM api_fail(409, 'it is in perfect condition');
        END IF;
        IF action = 'renovate' AND p.condition >= setting_num('renovate.to', 90) THEN
            PERFORM api_fail(409, 'it is already in good shape: repair it instead');
        END IF;
        cost := ceil(property_value(p) * setting_num(action || '.share', 0.02))::bigint;
        mins := setting_num(action || '.minutes', 2)::int;
        PERFORM api_debit(player, cost, action, prop);
        UPDATE properties SET
            condition = CASE WHEN action = 'repair' THEN least(100, condition + setting_num('repair.points', 10)::int)
                             ELSE greatest(condition, setting_num('renovate.to', 90)::int) END,
            condition_carry = 0, works_until = now() + make_interval(mins => mins), version = version + 1
        WHERE id = prop;
    END IF;
    RETURN property_bills(player, prop);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND p.proname IN ('money_out', 'api_debit', 'run_rent', 'run_rent_for',
                   'bills_settle', 'properties_bill_guard', 'property_request_021') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
