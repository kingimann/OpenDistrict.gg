-- 002_economy: property valuation and income, written once here and used by every query (map, purchase, income
-- job, admin). All inputs are tables that administrators edit at run time: categories, regions.price_factor,
-- settings.

CREATE FUNCTION setting_num(k text, fallback double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT value::double precision FROM settings WHERE key = k), fallback)
$$;

-- Floor area used for economics: footprint times levels, clamped so a mapping error cannot make a 1 km2 building.
CREATE FUNCTION property_floor_area(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT least(greatest(p.area_m2, 20.0), 60000.0) * least(greatest(p.levels, 1), 80)
$$;

-- Demand: owned properties within 250 m raise prices (surrounding player activity), up to +50%.
CREATE FUNCTION property_demand(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT 1.0 + least(0.5, 0.02 * (
        SELECT count(*) FROM properties o
        WHERE o.owner_player_id IS NOT NULL AND o.id <> p.id
          AND ST_DWithin(o.centroid::geography, p.centroid::geography, 250)))
$$;

-- What the property costs to buy from the market now (whole dollars).
CREATE FUNCTION property_value(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT least(
        setting_num('economy.max_price', 500000000),
        greatest(1000.0,
            property_floor_area(p) * c.price_per_m2 * r.price_factor * property_demand(p)
            * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level)))::bigint
    FROM categories c, regions r
    WHERE c.code = p.category AND r.id = p.region_id
$$;

-- Gross income per hour.
CREATE FUNCTION property_income(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT property_floor_area(p) * c.income_per_m2 * (1.0 + 0.2 * p.upgrade_level) * (p.condition / 100.0)
           * setting_num('economy.income_multiplier', 1.0)
    FROM categories c WHERE c.code = p.category
$$;

-- Operating expenses plus property tax per hour.
CREATE FUNCTION property_expenses(p properties) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT property_income(p) * c.expense_ratio
           + property_value(p) * setting_num('economy.tax_rate', 0.05) / (365.0 * 24.0)
    FROM categories c WHERE c.code = p.category
$$;

-- Pays every owned property's net income since it was last paid, in one transaction per call. Net income that is
-- below zero is charged (cash never goes below zero: the shortfall is dropped and recorded as unpaid upkeep, and the
-- property loses condition). Fractions of a dollar are carried to the next run, so frequent runs pay the same total as
-- rare ones. Safe to run from several servers: rows are locked with SKIP LOCKED.
CREATE FUNCTION run_income(max_rows int) RETURNS TABLE (properties bigint, paid bigint, upkeep bigint)
LANGUAGE plpgsql AS $$
DECLARE
    n bigint := 0; total_paid bigint := 0; total_upkeep bigint := 0;
    rec record; hours double precision; net double precision; whole bigint; bal bigint;
BEGIN
    FOR rec IN
        SELECT p.* FROM properties p
        WHERE p.owner_player_id IS NOT NULL AND p.income_paid_at < now() - interval '1 second'
        ORDER BY p.income_paid_at
        LIMIT max_rows
        FOR UPDATE SKIP LOCKED
    LOOP
        hours := extract(epoch FROM (now() - rec.income_paid_at)) / 3600.0;
        net := (property_income(rec) - property_expenses(rec)) * hours + rec.income_carry;
        whole := floor(net)::bigint;
        IF whole >= 0 THEN
            UPDATE players SET cash = cash + whole WHERE id = rec.owner_player_id RETURNING cash INTO bal;
            IF whole > 0 THEN
                INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (rec.owner_player_id, whole, bal, 'income', rec.id);
            END IF;
            total_paid := total_paid + whole;
        ELSE
            UPDATE players SET cash = greatest(0, cash + whole) WHERE id = rec.owner_player_id RETURNING cash INTO bal;
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (rec.owner_player_id, whole, bal, 'upkeep', rec.id);
            IF bal = 0 THEN
                UPDATE properties SET condition = greatest(0, condition - 1) WHERE id = rec.id;
            END IF;
            total_upkeep := total_upkeep - whole;
        END IF;
        UPDATE properties SET income_paid_at = now(), income_carry = net - whole WHERE id = rec.id;
        n := n + 1;
    END LOOP;
    INSERT INTO economy_runs (properties, paid, upkeep) VALUES (n, total_paid, total_upkeep);
    RETURN QUERY SELECT n, total_paid, total_upkeep;
END
$$;
