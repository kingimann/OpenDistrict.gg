-- Credit cards (owner, 2026-12-15: "i want the player to able to make a bank account, deposit, withdraw, apply for
-- loans, credit cards, have converstations with tellers, etc", "cheqing, savings"). A player with a chequing account
-- (072) applies at a bank's loans desk; the bank says yes when their credit score is at least card.min_score, with a
-- limit that grows with the score. The card is an item in their pockets (as the debit card).
--   * Paying with it: a purchase they cannot cover from cash and chequing (money_pay: property, upgrades, fares, the
--     hospital, shares, empire buys) puts the shortfall on the card, when the card is on them and has room.
--   * Cash advance at the ATM: cash on the card, plus card.advance_fee of it.
--   * Interest: card.rate_day a day on what is owed, added when the card is read.
--   * A statement every card.statement_days: the minimum to pay by then is card.min_pay_share of what is owed (at
--     least card.min_pay, at most all of it). Not paid in time: card.late_fee added and the credit score falls
--     (card.late_credit, as a late loan); a card paid off builds it (card.paid_credit).
--   * Paying it off from chequing: at a bank, or on a smartphone with the bank app. Cancelling a card that owes nothing.
-- Every number is a setting. Everything is the server's; the bank's screen (emp_bank_view) carries the card.

INSERT INTO settings (key, value) VALUES
    ('card.min_score', '580'),
    ('card.limit_base', '500'),         -- the limit at the minimum score
    ('card.limit_per_point', '20'),     -- and this much more for each point above it
    ('card.limit_max', '20000'),
    ('card.rate_day', '0.004'),
    ('card.statement_days', '7'),
    ('card.min_pay_share', '0.1'),
    ('card.min_pay', '20'),
    ('card.late_fee', '25'),
    ('card.late_credit', '4'),
    ('card.paid_credit', '1'),
    ('card.advance_fee', '0.05'),
    ('card.replace_fee', '10')
ON CONFLICT (key) DO NOTHING;

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, price, sort, w, h)
VALUES ('credit_card', 'Credit card', 'ccard', 5, 1, 0, 7, 1, 1)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS credit_cards (
    id bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    venue_id bigint REFERENCES venues(id) ON DELETE SET NULL,   -- the bank that issued it
    number text NOT NULL,
    limit_amt bigint NOT NULL CHECK (limit_amt > 0),
    balance double precision NOT NULL DEFAULT 0 CHECK (balance >= 0),
    rate_day double precision NOT NULL,
    accrued_at timestamptz NOT NULL DEFAULT now(),
    statement_at timestamptz NOT NULL,                         -- the current statement's due date
    min_due bigint NOT NULL DEFAULT 0,
    paid_since bigint NOT NULL DEFAULT 0,                      -- paid toward the current statement
    late_count integer NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    opened_at timestamptz NOT NULL DEFAULT now(),
    closed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS credit_cards_one_open ON credit_cards (player_id) WHERE status = 'open';
ALTER TABLE credit_cards ENABLE ROW LEVEL SECURITY;

-- the card's limit for a credit score
CREATE FUNCTION card_limit_for(score integer) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('card.limit_max', 20000),
                 setting_num('card.limit_base', 500) + greatest(0, score - setting_num('card.min_score', 580)) * setting_num('card.limit_per_point', 20)
           )::bigint / 100 * 100
$$;

-- interest to now, and every statement that has come due since (a missed minimum: the fee and the score)
CREATE FUNCTION card_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c credit_cards; days double precision; owed double precision;
BEGIN
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open' FOR UPDATE;
    IF c.id IS NULL THEN RETURN; END IF;
    LOOP
        -- interest up to the next statement date or now, whichever first
        days := extract(epoch FROM (least(now(), c.statement_at) - c.accrued_at)) / 86400.0;
        IF days > 0 AND c.balance > 0 THEN
            c.balance := c.balance * power(1 + c.rate_day, days);
        END IF;
        c.accrued_at := greatest(c.accrued_at, least(now(), c.statement_at));
        EXIT WHEN c.statement_at > now();
        -- a statement came due
        IF c.min_due > c.paid_since THEN
            c.balance := c.balance + setting_num('card.late_fee', 25);
            c.late_count := c.late_count + 1;
            UPDATE player_empire SET credit = greatest(0, credit - setting_num('card.late_credit', 4)) WHERE player_id = player;
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
            SELECT player, 0, cash, 'card_late', c.id, format('$%s late fee on the credit card', setting_num('card.late_fee', 25)::bigint)
            FROM players WHERE id = player;
        END IF;
        owed := ceil(c.balance);
        c.min_due := CASE WHEN owed < 1 THEN 0
                          ELSE least(owed, greatest(setting_num('card.min_pay', 20), ceil(owed * setting_num('card.min_pay_share', 0.1))))::bigint END;
        c.paid_since := 0;
        c.statement_at := c.statement_at + make_interval(days => setting_num('card.statement_days', 7)::int);
    END LOOP;
    UPDATE credit_cards SET balance = c.balance, accrued_at = c.accrued_at, statement_at = c.statement_at, min_due = c.min_due,
                            paid_since = c.paid_since, late_count = c.late_count WHERE id = c.id;
END $$;

CREATE FUNCTION card_on_me(player bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM inv_items i JOIN inventories v ON v.id = i.inventory_id
                   JOIN credit_cards c ON c.player_id = player AND c.status = 'open'
                   WHERE v.player_id = player AND i.kind = 'credit_card' AND i.meta->>'card' = c.id::text)
$$;

CREATE FUNCTION card_give(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c credit_cards; mine bigint := inv_player(player); d record; s integer;
BEGIN
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open';
    SELECT * INTO d FROM inv_dims('credit_card', '{}'::jsonb);
    s := inv_place(mine, d.w, d.h, NULL);
    IF s IS NULL THEN
        PERFORM api_fail(409, 'no room in your pockets for the card: make some first');
    END IF;
    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, 'credit_card', 1, jsonb_build_object('card', c.id));
    PERFORM inv_check(mine);
END $$;

CREATE FUNCTION card_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN c.id IS NULL THEN 'null'::jsonb ELSE jsonb_build_object(
        'number', '•••• ' || right(c.number, 4), 'bank', (SELECT name FROM venues WHERE id = c.venue_id),
        'limit', c.limit_amt, 'owed', round(c.balance)::bigint, 'available', greatest(0, c.limit_amt - round(c.balance))::bigint,
        'rateDay', c.rate_day, 'minDue', greatest(0, c.min_due - c.paid_since), 'dueAt', c.statement_at, 'late', c.late_count,
        'onMe', card_on_me(player)) END
    FROM (SELECT player) x LEFT JOIN credit_cards c ON c.player_id = x.player AND c.status = 'open'
$$;

-- what the player would be offered (for the desk, before applying)
CREATE FUNCTION card_offer(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('minScore', setting_num('card.min_score', 580)::int, 'score', credit_score(player),
        'approved', credit_score(player) >= setting_num('card.min_score', 580),
        'limit', card_limit_for(credit_score(player)), 'rateDay', setting_num('card.rate_day', 0.004),
        'statementDays', setting_num('card.statement_days', 7)::int, 'advanceFee', setting_num('card.advance_fee', 0.05))
$$;

-- ---------------------------------------------------------------- paying with it

-- A purchase short of cash and chequing: the rest on the card, when it is on them and has room.
ALTER FUNCTION money_pay(bigint, bigint, text, bigint) RENAME TO money_pay_pre_card;
CREATE FUNCTION money_pay(player bigint, amount bigint, why text, ref bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE r bigint; have bigint; short bigint; c credit_cards;
BEGIN
    r := money_pay_pre_card(player, amount, why, ref);
    IF r IS NOT NULL THEN RETURN r; END IF;
    PERFORM card_settle(player);
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open' FOR UPDATE;
    IF c.id IS NULL OR NOT card_on_me(player) THEN RETURN NULL; END IF;
    SELECT cash + bank INTO have FROM players WHERE id = player FOR UPDATE;
    short := amount - have;
    IF c.balance + short > c.limit_amt THEN RETURN NULL; END IF;
    UPDATE credit_cards SET balance = balance + short WHERE id = c.id;
    UPDATE players SET bank = bank + short WHERE id = player;   -- the card pays it in, and the purchase takes it
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
    SELECT player, 0, cash, 'card_charge', c.id, format('$%s on the credit card (%s)', short, why) FROM players WHERE id = player;
    RETURN money_pay_pre_card(player, amount, why, ref);
END $$;

-- The ATM: a cash advance on the card.
ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_pre_card;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE c credit_cards; amt bigint; fee bigint; r jsonb; room bigint; k text;
BEGIN
    IF coalesce(body->>'action', '') <> 'advance' THEN
        r := places_use_pre_card(player, body);
        IF (SELECT q.kind FROM venues q WHERE q.id = nullif(body->>'place', '')::bigint) = 'bank' THEN
            r := r || jsonb_build_object('card', card_json(player));
        END IF;
        RETURN r;
    END IF;
    r := places_use_pre_card(player, body || '{"action": "look"}'::jsonb);   -- in person, open
    SELECT q.kind INTO k FROM venues q WHERE q.id = (body->>'place')::bigint;
    IF k IS DISTINCT FROM 'bank' THEN PERFORM api_fail(404, 'they do not do that here'); END IF;
    PERFORM card_settle(player);
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open' FOR UPDATE;
    IF c.id IS NULL THEN PERFORM api_fail(403, 'You have no credit card: apply at the loans desk.'); END IF;
    IF NOT card_on_me(player) THEN PERFORM api_fail(403, 'You need your credit card for that.'); END IF;
    BEGIN
        amt := floor((body->>'amount')::float8);
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how much?');
    END;
    IF amt IS NULL OR amt <= 0 THEN PERFORM api_fail(400, 'how much?'); END IF;
    fee := ceil(amt * setting_num('card.advance_fee', 0.05));
    IF c.balance + amt + fee > c.limit_amt THEN
        PERFORM api_fail(409, format('Declined: the card has $%s left.', greatest(0, c.limit_amt - ceil(c.balance))::bigint));
    END IF;
    room := cash_room(player, 'cash');
    IF amt > room THEN
        PERFORM api_fail(409, format('You can only carry $%s more in cash: make room in your pockets first.', room));
    END IF;
    UPDATE credit_cards SET balance = balance + amt + fee WHERE id = c.id;
    UPDATE players SET cash = cash + amt WHERE id = player;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
    SELECT player, amt, cash, 'card_advance', c.id, format('fee $%s on the card', fee) FROM players WHERE id = player;
    SELECT jsonb_build_object('line', format('Cash advance: $%s (fee $%s, on the card).', amt, fee), 'cash', p.cash, 'bank', p.bank,
                              'task', NULL, 'card', card_json(player)) INTO r FROM players p WHERE p.id = player;
    RETURN r;
END $$;

-- ---------------------------------------------------------------- the bank's screen and actions

ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_073;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM card_settle(player);
    RETURN emp_bank_view_073(player) || jsonb_build_object('card', card_json(player), 'cardOffer', card_offer(player),
        'chequing', bank_account_json(player));
END $$;

ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_073;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues; k venue_kinds; c credit_cards; amt bigint; line text; score integer; lim bigint; fee bigint;
BEGIN
    IF act NOT IN ('card_apply', 'card_pay', 'card_cancel', 'card_replace') THEN
        RETURN emp_bank_action_073(player, act, body);
    END IF;
    v := go_at(player, ARRAY['bank']);
    PERFORM card_settle(player);
    SELECT * INTO c FROM credit_cards WHERE player_id = player AND status = 'open' FOR UPDATE;
    IF act = 'card_pay' THEN
        -- at a bank, or on a smartphone with the bank app
        IF v.id IS NULL AND NOT go_phone_app(player, 'bank') THEN PERFORM api_fail(403, 'go to a bank first, or bank on a smartphone'); END IF;
        IF c.id IS NULL THEN PERFORM api_fail(404, 'you have no credit card'); END IF;
        BEGIN
            amt := floor(coalesce((body->>'amount')::float8, ceil(c.balance)));
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'pay how much?');
        END;
        amt := least(amt, ceil(c.balance)::bigint);
        IF amt <= 0 THEN PERFORM api_fail(400, 'the card owes nothing'); END IF;
        IF (SELECT bank FROM players WHERE id = player) < amt THEN
            PERFORM api_fail(402, format('you have %s in chequing: deposit cash first', emp_usd((SELECT bank FROM players WHERE id = player))));
        END IF;
        UPDATE players SET bank = bank - amt WHERE id = player;
        UPDATE credit_cards SET balance = greatest(0, balance - amt), paid_since = paid_since + amt WHERE id = c.id;
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
        SELECT player, 0, cash, 'card_payment', c.id, format('$%s from chequing to the credit card', amt) FROM players WHERE id = player;
        IF c.balance - amt < 1 THEN
            UPDATE player_empire SET credit = least(100, credit + setting_num('card.paid_credit', 1)) WHERE player_id = player;
            line := format('Paid %s: the card is clear.', emp_usd(amt));
        ELSE
            line := format('Paid %s to the card.', emp_usd(amt));
        END IF;
    ELSE
        -- in person, at an open bank
        IF v.id IS NULL THEN PERFORM api_fail(403, 'credit cards are dealt with at a bank: go to one'); END IF;
        SELECT * INTO k FROM venue_kinds WHERE code = 'bank';
        IF NOT place_open(k, v.place) THEN
            PERFORM api_fail(409, format('the bank is closed: open %s:00 to %s:00', k.opens, k.closes % 24));
        END IF;
        IF act = 'card_apply' THEN
            IF NOT guest_can(player, 'empire_loans') THEN PERFORM api_fail(403, 'save your account to apply for a credit card'); END IF;
            IF NOT EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player) THEN
                PERFORM api_fail(403, 'Open a chequing account at the counter first.');
            END IF;
            IF c.id IS NOT NULL THEN PERFORM api_fail(409, 'You already have a credit card.'); END IF;
            score := credit_score(player);
            IF score < setting_num('card.min_score', 580) THEN
                PERFORM api_fail(409, format('Declined: your credit score is %s, and %s needs %s. Repay loans on time to build it.',
                    score, v.name, setting_num('card.min_score', 580)::int));
            END IF;
            lim := card_limit_for(score);
            INSERT INTO credit_cards (player_id, venue_id, number, limit_amt, rate_day, statement_at)
            VALUES (player, v.id, lpad((1000000000 + floor(random() * 8999999999))::bigint::text, 10, '0'), lim,
                    setting_num('card.rate_day', 0.004), now() + make_interval(days => setting_num('card.statement_days', 7)::int))
            RETURNING * INTO c;
            PERFORM card_give(player);
            line := format('Approved! A credit card with a %s limit, ending %s.', emp_usd(lim), right(c.number, 4));
        ELSIF act = 'card_replace' THEN
            IF c.id IS NULL THEN PERFORM api_fail(404, 'you have no credit card'); END IF;
            IF card_on_me(player) THEN PERFORM api_fail(409, 'You still have your card.'); END IF;
            fee := setting_num('card.replace_fee', 10)::bigint;
            UPDATE credit_cards SET balance = balance + fee WHERE id = c.id;
            PERFORM card_give(player);
            line := format('Here is your new card ($%s on the card).', fee);
        ELSE   -- cancel
            IF c.id IS NULL THEN PERFORM api_fail(404, 'you have no credit card'); END IF;
            IF c.balance >= 1 THEN PERFORM api_fail(409, format('Pay off the %s you owe first.', emp_usd(ceil(c.balance)::bigint))); END IF;
            UPDATE credit_cards SET status = 'closed', closed_at = now() WHERE id = c.id;
            DELETE FROM inv_items WHERE kind = 'credit_card' AND meta->>'card' = c.id::text;
            line := 'The card is cancelled.';
        END IF;
    END IF;
    RETURN emp_bank_view(player) || jsonb_build_object('place', go_bank(player), 'line', line);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = current_schema() AND (p.proname LIKE 'card\_%' OR p.proname IN
                   ('money_pay', 'money_pay_pre_card', 'places_use', 'places_use_pre_card', 'emp_bank_view', 'emp_bank_view_073',
                    'emp_bank_action', 'emp_bank_action_073')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
