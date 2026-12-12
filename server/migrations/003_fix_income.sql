-- 003_fix_income: run_income declared its loop row as `record`, which cannot be passed to the property_* functions
-- (they take a properties row): every run failed with "cannot cast type record to properties". Found by
-- tests/api_test.sh. The loop row is now properties%ROWTYPE; nothing else changes.

CREATE OR REPLACE FUNCTION run_income(max_rows int) RETURNS TABLE (properties bigint, paid bigint, upkeep bigint)
LANGUAGE plpgsql AS $$
DECLARE
    n bigint := 0; total_paid bigint := 0; total_upkeep bigint := 0;
    rec properties%ROWTYPE; hours double precision; net double precision; whole bigint; bal bigint;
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
