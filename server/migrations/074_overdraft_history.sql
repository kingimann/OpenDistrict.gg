-- The bank's statement and overdrafts (owner, 2026-12-15: "allow them to see transactions at the bank, add overdraft
-- thats if they apply for it").
--
-- Statement: every change to a player's chequing balance (players.bank) is kept in bank_txns by a trigger: how much,
-- the balance after, and when; what it was for is read from the ledger lines written in the same transaction (the
-- deposit, the rent, the loan...). bank_statement(player) gives the latest of them, for the teller's History.
--
-- Overdraft: a player with a chequing account applies at a bank's loans desk; the bank says yes when their credit
-- score is at least od.min_score, with a limit that grows with the score. With one, chequing may go below zero, down to
-- minus the limit: withdrawals at the counter or the ATM, and purchases (money_pay), may use it. While below zero,
-- od.rate_day a day is charged on what is overdrawn (added when the account is read). It can be cancelled once the
-- account is back at zero or above. Every number is a setting.

INSERT INTO settings (key, value) VALUES
    ('od.min_score', '600'),
    ('od.limit_base', '200'),
    ('od.limit_per_point', '8'),
    ('od.limit_max', '5000'),
    ('od.rate_day', '0.003')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------- the statement

CREATE TABLE IF NOT EXISTS bank_txns (
    id bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    amount bigint NOT NULL,           -- + in, - out
    balance bigint NOT NULL,          -- chequing after
    txn_at timestamptz NOT NULL DEFAULT now(),   -- the database transaction's time (the ledger's created_at)
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    kind text                          -- set when known (overdraft interest), else read from the ledger
);
CREATE INDEX IF NOT EXISTS bank_txns_player ON bank_txns (player_id, id DESC);
ALTER TABLE bank_txns ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION bank_txn_log() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.bank IS DISTINCT FROM OLD.bank THEN
        INSERT INTO bank_txns (player_id, amount, balance, kind)
        VALUES (NEW.id, NEW.bank - OLD.bank, NEW.bank, nullif(current_setting('openwar.bank_kind', true), ''));
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS bank_txn_log ON players;
CREATE TRIGGER bank_txn_log AFTER UPDATE OF bank ON players FOR EACH ROW EXECUTE FUNCTION bank_txn_log();

-- the latest lines of a player's statement, each with what it was for (the ledger's kinds from the same moment)
CREATE FUNCTION bank_statement(player bigint, n integer DEFAULT 25) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('at', t.at, 'amount', t.amount, 'balance', t.balance,
        'kind', coalesce(t.kind, (SELECT l.kind FROM ledger l WHERE l.player_id = t.player_id AND l.created_at = t.txn_at
                                  ORDER BY (l.kind IN ('bank_deposit', 'bank_withdraw', 'loan', 'card_payment', 'card_charge')) DESC, l.id DESC LIMIT 1), 'other'))
        ORDER BY t.id DESC), '[]'::jsonb)
    FROM (SELECT * FROM bank_txns WHERE player_id = player ORDER BY id DESC LIMIT n) t
$$;

-- ---------------------------------------------------------------- the overdraft

CREATE TABLE IF NOT EXISTS overdrafts (
    player_id bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    venue_id bigint REFERENCES venues(id) ON DELETE SET NULL,
    limit_amt bigint NOT NULL CHECK (limit_amt > 0),
    rate_day double precision NOT NULL,
    accrued_at timestamptz NOT NULL DEFAULT now(),
    opened_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE overdrafts ENABLE ROW LEVEL SECURITY;

-- chequing may go below zero only as far as the player's overdraft (as players_bank_check did for zero); overdraft
-- interest may take it a little further
ALTER TABLE players DROP CONSTRAINT IF EXISTS players_bank_check;
CREATE FUNCTION players_bank_floor() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.bank < 0 AND NEW.bank < OLD.bank AND current_setting('openwar.bank_kind', true) IS DISTINCT FROM 'overdraft_interest'
       AND NEW.bank < -coalesce((SELECT limit_amt FROM overdrafts WHERE player_id = NEW.id), 0) THEN
        RAISE EXCEPTION 'new row for relation "players" violates check constraint "players_bank_check"' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS players_bank_floor ON players;
CREATE TRIGGER players_bank_floor BEFORE UPDATE OF bank ON players FOR EACH ROW EXECUTE FUNCTION players_bank_floor();

CREATE FUNCTION od_limit_for(score integer) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('od.limit_max', 5000),
                 setting_num('od.limit_base', 200) + greatest(0, score - setting_num('od.min_score', 600)) * setting_num('od.limit_per_point', 8)
           )::bigint / 50 * 50
$$;
-- what is left to overdraw
CREATE FUNCTION od_room(player bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT greatest(0, coalesce((SELECT limit_amt FROM overdrafts WHERE player_id = player), 0) + least(0, (SELECT bank FROM players WHERE id = player)))
$$;
-- interest on what is overdrawn, in whole dollars as it adds up
CREATE FUNCTION od_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE o overdrafts; b bigint; due bigint;
BEGIN
    SELECT * INTO o FROM overdrafts WHERE player_id = player FOR UPDATE;
    IF o.player_id IS NULL THEN RETURN; END IF;
    SELECT bank INTO b FROM players WHERE id = player FOR UPDATE;
    IF b >= 0 THEN
        UPDATE overdrafts SET accrued_at = now() WHERE player_id = player;
        RETURN;
    END IF;
    due := floor(-b * (power(1 + o.rate_day, extract(epoch FROM now() - o.accrued_at) / 86400.0) - 1));
    IF due >= 1 THEN
        PERFORM set_config('openwar.bank_kind', 'overdraft_interest', true);
        UPDATE players SET bank = bank - due WHERE id = player;
        PERFORM set_config('openwar.bank_kind', '', true);
        UPDATE overdrafts SET accrued_at = now() WHERE player_id = player;
    END IF;
END $$;

CREATE FUNCTION od_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN o.player_id IS NULL THEN 'null'::jsonb ELSE jsonb_build_object('limit', o.limit_amt, 'rateDay', o.rate_day,
        'used', greatest(0, -(SELECT bank FROM players WHERE id = player)), 'room', od_room(player),
        'bank', (SELECT name FROM venues WHERE id = o.venue_id)) END
    FROM (SELECT player) x LEFT JOIN overdrafts o ON o.player_id = x.player
$$;
CREATE FUNCTION od_offer(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('minScore', setting_num('od.min_score', 600)::int, 'score', credit_score(player),
        'approved', credit_score(player) >= setting_num('od.min_score', 600), 'limit', od_limit_for(credit_score(player)),
        'rateDay', setting_num('od.rate_day', 0.003))
$$;

-- ---------------------------------------------------------------- using it

-- A purchase: cash and chequing (and the credit card, 073) first; then the overdraft.
ALTER FUNCTION money_pay(bigint, bigint, text, bigint) RENAME TO money_pay_pre_od;
CREATE FUNCTION money_pay(player bigint, amount bigint, why text, ref bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE r bigint; p players; from_cash bigint; bal bigint;
BEGIN
    PERFORM od_settle(player);
    r := money_pay_pre_od(player, amount, why, ref);
    IF r IS NOT NULL OR NOT EXISTS (SELECT 1 FROM overdrafts WHERE player_id = player) THEN RETURN r; END IF;
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    IF p.cash + p.bank + od_room(player) < amount THEN RETURN NULL; END IF;
    from_cash := least(p.cash, amount);
    UPDATE players SET cash = cash - from_cash, bank = bank - (amount - from_cash) WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
    VALUES (player, -from_cash, bal, why, ref, format('$%s from the bank (overdraft)', amount - from_cash));
    RETURN bal;
END $$;

-- At the counter or the ATM: a withdrawal may use the overdraft; and the bank's answers carry it.
ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_pre_od;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE k text; amt bigint; b bigint; room bigint; r jsonb;
BEGIN
    SELECT q.kind INTO k FROM venues q WHERE q.id = nullif(body->>'place', '')::bigint;
    IF k IS DISTINCT FROM 'bank' THEN RETURN places_use_pre_od(player, body); END IF;
    PERFORM od_settle(player);
    IF body->>'action' = 'withdraw' AND EXISTS (SELECT 1 FROM overdrafts WHERE player_id = player) THEN
        BEGIN
            amt := floor((body->>'amount')::float8);
        EXCEPTION WHEN OTHERS THEN amt := NULL;
        END;
        SELECT bank INTO b FROM players WHERE id = player FOR UPDATE;
        IF amt IS NOT NULL AND amt > 0 AND amt > b THEN
            -- past what is in the account: the usual checks (account, card at the ATM, in person, open) on what is there,
            -- then the rest from the overdraft
            r := places_use_pre_od(player, body || jsonb_build_object('action', 'balance'));
            IF amt > b + od_room(player) THEN
                PERFORM api_fail(409, format('That is more than you have, overdraft included: you can take out $%s.', greatest(0, b) + od_room(player)));
            END IF;
            room := cash_room(player, 'cash');
            IF amt > room THEN
                PERFORM api_fail(409, format('You can only carry $%s more in cash: make room in your pockets first.', room));
            END IF;
            UPDATE players SET bank = bank - amt, cash = cash + amt WHERE id = player;
            INSERT INTO ledger (player_id, amount, balance, kind, note)
            SELECT player, amt, cash, 'bank_withdraw', 'into the overdraft' FROM players WHERE id = player;
            SELECT jsonb_build_object('line', format('Withdrew $%s. You are $%s overdrawn.', amt, -bank), 'cash', cash, 'bank', bank, 'task', NULL)
            INTO r FROM players WHERE id = player;
            RETURN r || jsonb_build_object('account', bank_account_json(player), 'card', card_json(player), 'overdraft', od_json(player));
        END IF;
    END IF;
    RETURN places_use_pre_od(player, body) || jsonb_build_object('overdraft', od_json(player));
END $$;

-- ---------------------------------------------------------------- the bank's screen and actions

ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_074;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM od_settle(player);
    RETURN emp_bank_view_074(player) || jsonb_build_object('overdraft', od_json(player), 'overdraftOffer', od_offer(player),
        'statement', bank_statement(player, 25));
END $$;

ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_074;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues; k venue_kinds; score integer; lim bigint; line text;
BEGIN
    IF act NOT IN ('od_apply', 'od_cancel') THEN
        RETURN emp_bank_action_074(player, act, body);
    END IF;
    v := go_at(player, ARRAY['bank']);
    IF v.id IS NULL THEN PERFORM api_fail(403, 'overdrafts are dealt with at a bank: go to one'); END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = 'bank';
    IF NOT place_open(k, v.place) THEN
        PERFORM api_fail(409, format('the bank is closed: open %s:00 to %s:00', k.opens, k.closes % 24));
    END IF;
    PERFORM od_settle(player);
    IF act = 'od_apply' THEN
        IF NOT guest_can(player, 'empire_loans') THEN PERFORM api_fail(403, 'save your account to apply for an overdraft'); END IF;
        IF NOT EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player) THEN
            PERFORM api_fail(403, 'Open a chequing account at the counter first.');
        END IF;
        IF EXISTS (SELECT 1 FROM overdrafts WHERE player_id = player) THEN PERFORM api_fail(409, 'You already have an overdraft.'); END IF;
        score := credit_score(player);
        IF score < setting_num('od.min_score', 600) THEN
            PERFORM api_fail(409, format('Declined: your credit score is %s, and %s needs %s for an overdraft.', score, v.name,
                setting_num('od.min_score', 600)::int));
        END IF;
        lim := od_limit_for(score);
        INSERT INTO overdrafts (player_id, venue_id, limit_amt, rate_day) VALUES (player, v.id, lim, setting_num('od.rate_day', 0.003));
        line := format('Approved! You can go up to %s below zero, at %s%% a day on what you use.', emp_usd(lim),
            round((setting_num('od.rate_day', 0.003) * 100)::numeric, 2));
    ELSE
        IF NOT EXISTS (SELECT 1 FROM overdrafts WHERE player_id = player) THEN PERFORM api_fail(404, 'you have no overdraft'); END IF;
        IF (SELECT bank FROM players WHERE id = player) < 0 THEN
            PERFORM api_fail(409, 'Pay your account back above zero first.');
        END IF;
        DELETE FROM overdrafts WHERE player_id = player;
        line := 'The overdraft is cancelled.';
    END IF;
    RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player), 'line', line);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = current_schema() AND (p.proname LIKE 'od\_%' OR p.proname IN
                   ('bank_txn_log', 'bank_statement', 'players_bank_floor', 'money_pay', 'money_pay_pre_od', 'places_use',
                    'places_use_pre_od', 'emp_bank_view', 'emp_bank_view_074', 'emp_bank_action', 'emp_bank_action_074')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
