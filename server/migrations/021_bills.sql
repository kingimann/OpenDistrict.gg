-- 021_bills: running costs and decline (docs/PROGRESSION.md section 7). Owner, 2026-12-12: "for each properties i want
-- propertie tax, utilities, etc, if they fail to pay the propertie goes to shit". Every owned property has bills,
-- charged every minute like rent (run_bills, pg_cron; settled lazily on read too). Unpaid bills wear the building down:
-- condition falls, the utilities are cut off (no income), a tax lien blocks selling and upgrading, and at last the city
-- seizes it. Repair and renovate raise condition again. Also the balance fix asked for (2026-12-12): a house paid for
-- itself in about 2 days, too fast beside a starter's odd jobs; the income multiplier goes from 1250 to 400 (about 6).

UPDATE settings SET value = '400' WHERE key = 'economy.income_multiplier';
INSERT INTO settings (key, value) VALUES
    ('bills.tax_per_day', '0.002'),            -- of the assessed value
    ('bills.utilities_m2_hour', '0.15'),       -- per m2 of floor area, times occupancy
    ('bills.maintenance_share', '0.03'),       -- of gross income, plus 1 % more per 10 points of condition below 80
    ('bills.insurance_per_day', '0.001'),      -- of value, when insured
    ('bills.fees_m2_hour', '0.05'),            -- units in buildings of more than 4 floors
    ('bills.overdue_condition_hour', '2'),     -- condition lost per hour with a bill overdue
    ('bills.age_condition_day', '1'),          -- condition lost per day anyway
    ('bills.cutoff_hours', '6'),
    ('bills.lien_hours', '48'),
    ('bills.seize_hours', '72'),
    ('repair.share', '0.02'), ('repair.points', '10'), ('repair.minutes', '2'),
    ('renovate.share', '0.25'), ('renovate.to', '90'), ('renovate.minutes', '20')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS bills_paid_until timestamptz;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS bills_owed bigint NOT NULL DEFAULT 0;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS overdue_since timestamptz;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS utilities_off boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS lien boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS insured boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS condition_carry double precision NOT NULL DEFAULT 0;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS works_until timestamptz;    -- repair or renovation under way: no income

CREATE TABLE IF NOT EXISTS property_seizures (
    id          bigserial PRIMARY KEY,
    property_id bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    player_id   bigint REFERENCES players(id) ON DELETE SET NULL,
    owed        bigint NOT NULL,
    seized_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE property_seizures ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON property_seizures FROM %I', r);
        END IF;
    END LOOP;
END $$;

-- Income: as before (floor area, category, upgrades, condition), and nothing while the utilities are cut off or works
-- are under way; tenants leave a building below 35 (half the income).
CREATE OR REPLACE FUNCTION property_income(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT property_floor_area(p) * c.income_per_m2 * (1.0 + 0.2 * p.upgrade_level) * (p.condition / 100.0)
           * setting_num('economy.income_multiplier', 1.0)
           * CASE WHEN p.utilities_off OR coalesce(p.works_until > now(), false) THEN 0 ELSE 1 END
           * CASE WHEN p.condition < 35 THEN 0.5 ELSE 1 END
    FROM categories c WHERE c.code = p.category
$$;

-- Operating costs (staff, stock) are still a share of income; tax and the other bills are now charged as bills.
CREATE OR REPLACE FUNCTION property_expenses(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT property_income(p) * c.expense_ratio FROM categories c WHERE c.code = p.category
$$;

-- The property's bills per hour (PropertyBills lines), by kind.
CREATE OR REPLACE FUNCTION property_bill_lines(p properties) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH v AS (
        SELECT property_value(p)::double precision AS value, property_floor_area(p) AS floor,
               property_floor_area(p) * c.income_per_m2 * (1.0 + 0.2 * p.upgrade_level) * (p.condition / 100.0)
                   * setting_num('economy.income_multiplier', 1.0) AS gross,
               CASE WHEN p.category IN ('house', 'apartment') THEN 0.7 ELSE 1.0 END AS occupancy
        FROM categories c WHERE c.code = p.category)
    SELECT jsonb_build_object(
        'tax', round((v.value * setting_num('bills.tax_per_day', 0.002) / 24)::numeric, 2),
        'utilities', round((v.floor * setting_num('bills.utilities_m2_hour', 0.15) * v.occupancy)::numeric, 2),
        'maintenance', round((v.gross * (setting_num('bills.maintenance_share', 0.03)
                              + 0.01 * greatest(0, (80 - p.condition) / 10.0)))::numeric, 2),
        'insurance', round((CASE WHEN p.insured THEN v.value * setting_num('bills.insurance_per_day', 0.001) / 24 ELSE 0 END)::numeric, 2),
        'fees', round((CASE WHEN p.levels > 4 THEN v.floor * setting_num('bills.fees_m2_hour', 0.05) ELSE 0 END)::numeric, 2))
    FROM v
$$;

CREATE OR REPLACE FUNCTION property_bills_hour(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT sum(value::double precision) FROM jsonb_each_text(property_bill_lines(p))
$$;

-- Lets a property go back to the market, its bill state cleared (selling, seizure, guest expiry).
CREATE OR REPLACE FUNCTION bills_clear(prop bigint) RETURNS void
LANGUAGE sql AS $$
    UPDATE properties SET bills_paid_until = NULL, bills_owed = 0, overdue_since = NULL, utilities_off = false,
        lien = false, insured = false WHERE id = prop
$$;

-- Charges one property's bills up to now and moves its decline on. Steps: cut-off, lien, seizure; each step is a
-- private event for the owner (a warning with Pay now on the page).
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
    SELECT cash INTO have FROM players WHERE id = owner FOR UPDATE;
    paid := greatest(0, least(have, due));
    IF paid > 0 THEN
        UPDATE players SET cash = cash - paid WHERE id = owner RETURNING cash INTO bal;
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

-- pg_cron every minute: the properties whose bills are oldest. How many.
CREATE OR REPLACE FUNCTION run_bills(max_rows integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0;
BEGIN
    FOR r IN SELECT id FROM properties WHERE owner_player_id IS NOT NULL
               AND (bills_paid_until IS NULL OR bills_paid_until < now() - interval '1 minute')
             ORDER BY bills_paid_until NULLS FIRST LIMIT max_rows LOOP
        PERFORM bills_settle(r.id);
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

-- The bills panel (PropertyBills): per-hour lines, what is owed, since when, and the steps ahead.
CREATE OR REPLACE FUNCTION property_bills(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE;
BEGIN
    PERFORM bills_settle(prop);
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF p.owner_player_id IS DISTINCT FROM player THEN
        PERFORM api_fail(403, 'only the owner sees the bills');
    END IF;
    RETURN jsonb_build_object('id', p.id, 'lines', property_bill_lines(p),
        'perHour', round(property_bills_hour(p)::numeric, 2), 'owed', p.bills_owed, 'overdueSince', p.overdue_since,
        'cutoffAt', CASE WHEN p.overdue_since IS NOT NULL AND NOT p.utilities_off
                         THEN p.overdue_since + make_interval(hours => setting_num('bills.cutoff_hours', 6)::int) END,
        'lienAt', CASE WHEN p.overdue_since IS NOT NULL AND NOT p.lien
                       THEN p.overdue_since + make_interval(hours => setting_num('bills.lien_hours', 48)::int) END,
        'seizeAt', CASE WHEN p.overdue_since IS NOT NULL
                        THEN p.overdue_since + make_interval(hours => setting_num('bills.seize_hours', 72)::int) END,
        'utilitiesOff', p.utilities_off, 'lien', p.lien, 'insured', p.insured, 'condition', p.condition,
        'worksUntil', CASE WHEN p.works_until > now() THEN p.works_until END,
        'repairCost', ceil(property_value(p) * setting_num('repair.share', 0.02))::bigint,
        'renovateCost', ceil(property_value(p) * setting_num('renovate.share', 0.25))::bigint);
END $$;

-- Owner actions on a property beyond buy, sell and upgrade: pay, insure, repair, renovate (POST), bills (GET). NULL:
-- not one of these (the caller goes on). Both servers route /api/properties/{id}/{action} here first.
CREATE OR REPLACE FUNCTION property_request(player bigint, prop bigint, method text, action text, body jsonb) RETURNS jsonb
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
        SELECT least(cash, p.bills_owed) INTO paid FROM players WHERE id = player FOR UPDATE;
        IF paid <= 0 THEN
            PERFORM api_fail(402, CASE WHEN p.bills_owed = 0 THEN 'nothing is owed' ELSE 'not enough cash' END);
        END IF;
        UPDATE players SET cash = cash - paid WHERE id = player RETURNING cash INTO bal;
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

-- Guards on every change of owner or upgrade, whoever makes it (both servers' buy, sell and upgrade, guest expiry):
-- a tax lien blocks selling and upgrading; a seller pays the bills still owed from their cash; a new owner starts with
-- a clean bill state.
CREATE OR REPLACE FUNCTION properties_bill_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE bal bigint; paid bigint;
BEGIN
    IF OLD.lien AND NEW.lien AND (NEW.owner_player_id IS DISTINCT FROM OLD.owner_player_id OR NEW.upgrade_level > OLD.upgrade_level) THEN
        PERFORM api_fail(409, 'the property has a tax lien: pay what is owed first');
    END IF;
    IF NEW.owner_player_id IS DISTINCT FROM OLD.owner_player_id THEN
        IF OLD.owner_player_id IS NOT NULL AND OLD.bills_owed > 0 THEN
            SELECT least(cash, OLD.bills_owed) INTO paid FROM players WHERE id = OLD.owner_player_id;
            IF paid > 0 THEN
                UPDATE players SET cash = cash - paid WHERE id = OLD.owner_player_id RETURNING cash INTO bal;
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
DROP TRIGGER IF EXISTS properties_bill_guard ON properties;
CREATE TRIGGER properties_bill_guard BEFORE UPDATE OF owner_player_id, upgrade_level ON properties
    FOR EACH ROW EXECUTE FUNCTION properties_bill_guard();

-- Building tiles carry condition (k) and the bill marks (x: 'off' cut off, 'lien'), for the grimy look.
CREATE OR REPLACE FUNCTION map_buildings_shared(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2, p.condition, p.utilities_off, p.lien,
                      property_list_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', 4096,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', false, 'n', NULL, 'v', s.value, 'l', s.min_level, 'k', s.condition,
            'x', CASE WHEN s.lien THEN 'lien' WHEN s.utilities_off THEN 'off' END,
            'rings', map_rings(s.geom, b[1], b[2], b[3], b[4])) ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- The older per-tile building function without names (the viewer flag stays for old pages).
CREATE OR REPLACE FUNCTION api_buildings(b double precision[], zoom bigint, viewer bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2, p.condition, p.utilities_off, p.lien,
                      property_list_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', coalesce(s.owner_player_id = viewer, false), 'n', NULL, 'k', s.condition, 'x', CASE WHEN s.lien THEN 'lien' WHEN s.utilities_off THEN 'off' END, 'v', s.value, 'l', s.min_level,
            'rings', CASE WHEN enc THEN map_rings(s.geom, b[1], b[2], b[3], b[4]) ELSE api_rings(s.geom) END)
            ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- The SQL API's router (as in 016) with the property owner actions of this migration.
CREATE OR REPLACE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE me bigint; id bigint; action text; amount bigint; lim bigint; seg text[]; result jsonb;
BEGIN
    IF path IN ('/api/register', '/api/login', '/api/guest') THEN
        PERFORM api_limit('auth:' || ip, 30);
    END IF;
    IF path = '/api/travel' OR path LIKE '/api/travel/%' THEN
        RETURN travel_request(api_player_of(token), method, path, query, body);
    END IF;
    IF path = '/api/register' AND method = 'POST' THEN
        RETURN api_register(body);
    ELSIF path = '/api/login' AND method = 'POST' THEN
        RETURN api_login(body);
    ELSIF path = '/api/guest' AND method = 'POST' THEN
        RETURN api_guest();
    ELSIF path = '/api/claim' AND method = 'POST' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_claim(me, body);
    ELSIF path = '/api/logout' AND method = 'POST' THEN
        IF token ~ '^[0-9a-f]{64}$' THEN
            DELETE FROM sessions WHERE token_hash = digest(token, 'sha256');
        END IF;
        RETURN '{"ok": true}';
    ELSIF path = '/api/me' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_profile(me);
    ELSIF path = '/api/regions' AND method = 'GET' THEN
        RETURN api_regions();
    ELSIF path = '/api/map/buildings' AND method = 'GET' THEN
        RETURN api_buildings(api_box(query->>'bbox'), api_query_long(query, 'z', 16), api_player_of(token),
                             coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/roads' AND method = 'GET' THEN
        RETURN api_roads(api_box(query->>'bbox'), api_query_long(query, 'z', 16), coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/areas' AND method = 'GET' THEN
        RETURN api_areas(api_box(query->>'bbox'), api_query_long(query, 'z', 16), coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/want' AND method = 'POST' THEN
        RETURN api_want_tiles(query->>'tiles');
    ELSIF path = '/api/search' AND method = 'GET' THEN
        RETURN api_search(query->>'q');
    ELSIF path = '/api/leaderboard' AND method = 'GET' THEN
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 200 THEN lim := 50; END IF;
        RETURN api_leaderboard(api_query_long(query, 'region', 0), lim);
    ELSIF path = '/api/events' AND method = 'GET' THEN
        RETURN api_events(api_query_long(query, 'after', 0), api_player_of(token));
    ELSIF path = '/api/my/properties' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_owned(me);
    ELSIF path = '/api/my/ledger' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 500 THEN lim := 50; END IF;
        RETURN api_ledger(me, lim);
    ELSIF path LIKE '/api/properties/%' THEN
        seg := string_to_array(substr(path, 2), '/');
        IF coalesce(seg[3], '') !~ '^[0-9]{1,18}$' OR seg[3]::bigint <= 0 OR array_length(seg, 1) > 4 THEN
            PERFORM api_fail(404, 'no such property');
        END IF;
        id := seg[3]::bigint;
        action := coalesce(seg[4], '');
        result := property_request(api_player_of(token), id, method, action, body);
        IF result IS NOT NULL THEN
            RETURN result;
        END IF;
        IF action = '' AND method = 'GET' THEN
            RETURN api_property(id, api_player_of(token));
        END IF;
        IF method = 'POST' THEN
            me := api_player_of(token);
            IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
            IF action = 'buy' THEN
                amount := api_buy(id, me);
            ELSIF action = 'sell' THEN
                amount := api_sell(id, me);
            ELSIF action = 'upgrade' THEN
                amount := api_upgrade(id, me);
            ELSE
                PERFORM api_fail(404, 'no such action');
            END IF;
            RETURN jsonb_build_object('ok', true, 'amount', amount, 'property', api_property(id, me),
                                      'player', api_profile(me));
        END IF;
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('properties_bill_guard', 'property_bill_lines', 'property_bills_hour', 'bills_clear', 'bills_settle', 'run_bills',
                                 'property_bills', 'property_request') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
