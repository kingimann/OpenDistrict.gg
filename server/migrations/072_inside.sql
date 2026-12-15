-- Things to use inside places (owner, 2026-12-15: "make the world more interactable"). Inside a bank (the pop-up room,
-- client/src/visit.ts) the water cooler gives a free cup of water and the bench a short rest: real effects, so they are
-- the server's, through the same POST /api/places/use as the counters (in person, open, signed in: places_use's own
-- checks). Each can be had once in a while (a setting), so they top you up but are no way to live.
--   action 'water': thirst + inside.water_thirst, once every inside.water_every_s
--   action 'rest':  energy + inside.rest_energy, once every inside.rest_every_s
-- Which kinds of place have them: inside.water_kinds and inside.rest_kinds (comma-separated venue kinds).
--
-- Bank accounts and debit cards (owner, 2026-12-15: "give the person a physical debit card they need, they need to make
-- a bank account before they can deposit money"). Money goes into or out of the bank only for a player with an account,
-- opened at a bank's counter (action 'open_account'), which hands over a debit card: an item in their pockets, with
-- the account's number on it. The ATM (deposit, withdraw or balance with "via": "atm") needs the card on you; the
-- counter does not (they know your face). A lost or stolen card: a new one at the counter (action 'new_card') for
-- bank.card_fee, free the first time for an account that never had one (accounts opened for players who already had
-- money in the bank before this). Action 'account' tells what the player has (for the counter's screen).

INSERT INTO settings (key, value) VALUES
    ('inside.water_thirst', '15'),
    ('inside.water_every_s', '600'),
    ('inside.rest_energy', '8'),
    ('inside.rest_every_s', '900'),
    ('inside.water_kinds', 'bank,hospital,gym,jobs'),
    ('inside.rest_kinds', 'bank,hospital,police,jobs')
ON CONFLICT (key) DO NOTHING;

INSERT INTO settings (key, value) VALUES
    ('bank.card_fee', '5')
ON CONFLICT (key) DO NOTHING;

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, price, sort, w, h)
VALUES ('debit_card', 'Debit card', 'card', 5, 1, 0, 6, 1, 1)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS bank_accounts (
    player_id bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    number text NOT NULL UNIQUE,
    venue_id bigint REFERENCES venues(id) ON DELETE SET NULL,   -- where it was opened
    cards integer NOT NULL DEFAULT 0,                            -- cards handed over so far
    opened_at timestamptz NOT NULL DEFAULT now()
);
-- players who already have money in the bank keep it, and their account (their card is free at a counter)
INSERT INTO bank_accounts (player_id, number)
SELECT p.id, lpad((10000000 + floor(random() * 89999999))::bigint::text, 8, '0') FROM players p WHERE p.bank > 0
ON CONFLICT DO NOTHING;

CREATE FUNCTION bank_card_on_me(player bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM inv_items i JOIN inventories v ON v.id = i.inventory_id JOIN bank_accounts a ON a.player_id = player
                   WHERE v.player_id = player AND i.kind = 'debit_card' AND i.meta->>'account' = a.number)
$$;
-- the card into the pockets (or refused: no room)
CREATE FUNCTION bank_card_give(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a bank_accounts; mine bigint := inv_player(player); d record; s integer;
BEGIN
    SELECT * INTO a FROM bank_accounts WHERE player_id = player;
    SELECT * INTO d FROM inv_dims('debit_card', '{}'::jsonb);
    s := inv_place(mine, d.w, d.h, NULL);
    IF s IS NULL THEN
        PERFORM api_fail(409, 'no room in your pockets for the card: make some first');
    END IF;
    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, 'debit_card', 1, jsonb_build_object('account', a.number));
    PERFORM inv_check(mine);
    UPDATE bank_accounts SET cards = cards + 1 WHERE player_id = player;
END $$;
CREATE FUNCTION bank_account_json(player bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN a.player_id IS NULL THEN 'null'::jsonb
                ELSE jsonb_build_object('number', '•••• ' || right(a.number, 4), 'card', bank_card_on_me(player),
                                        'cardFee', CASE WHEN a.cards = 0 THEN 0 ELSE setting_num('bank.card_fee', 5)::bigint END) END
    FROM (SELECT player) x LEFT JOIN bank_accounts a ON a.player_id = x.player
$$;

-- when each player last had each (one row a player and thing; kept small)
CREATE TABLE IF NOT EXISTS inside_uses (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    what text NOT NULL CHECK (what IN ('water', 'rest')),
    at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, what)
);

ALTER FUNCTION places_use(bigint, jsonb) RENAME TO places_use_pre_inside;
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE action text := coalesce(body->>'action', ''); r jsonb; k text; last timestamptz; every double precision;
        v record; e double precision; got double precision; line text;
BEGIN
    IF action IN ('account', 'open_account', 'new_card', 'deposit', 'withdraw', 'balance') THEN
        SELECT q.kind INTO k FROM venues q WHERE q.id = (body->>'place')::bigint;
    END IF;
    IF k = 'bank' THEN
        IF action IN ('account', 'open_account', 'new_card') THEN
            r := places_use_pre_inside(player, body || '{"action": "look"}'::jsonb);   -- in person, open
            IF action = 'open_account' THEN
                IF EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player) THEN
                    PERFORM api_fail(409, 'You already have an account with us.');
                END IF;
                INSERT INTO bank_accounts (player_id, number, venue_id)
                VALUES (player, lpad((10000000 + floor(random() * 89999999))::bigint::text, 8, '0'), (body->>'place')::bigint);
                PERFORM bank_card_give(player);
                line := format('Account opened. Here is your debit card, ending %s: keep it safe.',
                    (SELECT right(number, 4) FROM bank_accounts WHERE player_id = player));
            ELSIF action = 'new_card' THEN
                IF NOT EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player) THEN
                    PERFORM api_fail(409, 'Open an account first.');
                END IF;
                IF bank_card_on_me(player) THEN
                    PERFORM api_fail(409, 'You still have your card.');
                END IF;
                IF (SELECT cards FROM bank_accounts WHERE player_id = player) > 0 THEN
                    every := setting_num('bank.card_fee', 5);
                    IF (SELECT bank FROM players WHERE id = player) >= every THEN
                        UPDATE players SET bank = bank - every::bigint WHERE id = player;
                        INSERT INTO ledger (player_id, kind, amount, balance)
                        SELECT player, 'card_fee', -every::bigint, cash FROM players WHERE id = player;
                    ELSE
                        PERFORM api_fail(402, format('A new card costs $%s, from your account: there is not enough in it.', every::bigint));
                    END IF;
                    line := format('Here is your new card. $%s was taken from your account.', every::bigint);
                ELSE
                    line := 'Here is your card.';
                END IF;
                PERFORM bank_card_give(player);
            ELSE
                line := CASE WHEN NOT EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player)
                             THEN 'You do not have an account with us yet.' ELSE 'Your account.' END;
            END IF;
            SELECT jsonb_build_object('line', line, 'cash', p.cash, 'bank', p.bank, 'task', NULL, 'account', bank_account_json(player))
            INTO r FROM players p WHERE p.id = player;
            RETURN r;
        END IF;
        -- money in and out: an account, and the card at the ATM
        IF NOT EXISTS (SELECT 1 FROM bank_accounts WHERE player_id = player) THEN
            PERFORM api_fail(403, 'You need a bank account first: open one at the counter.');
        END IF;
        IF body->>'via' = 'atm' AND NOT bank_card_on_me(player) THEN
            PERFORM api_fail(403, 'You need your debit card for the ATM.');
        END IF;
        RETURN places_use_pre_inside(player, body) || jsonb_build_object('account', bank_account_json(player));
    END IF;
    IF action NOT IN ('water', 'rest') THEN
        RETURN places_use_pre_inside(player, body);
    END IF;
    -- in person, open, signed in, not in jail: the checks every place's action has ('look' changes nothing)
    r := places_use_pre_inside(player, body || '{"action": "look"}'::jsonb);
    SELECT q.kind INTO k FROM venues q WHERE q.id = (body->>'place')::bigint;
    IF NOT k = ANY (string_to_array(coalesce((SELECT value FROM settings WHERE key = 'inside.' || action || '_kinds'), ''), ',')) THEN
        PERFORM api_fail(404, CASE action WHEN 'water' THEN 'there is no water here' ELSE 'there is nowhere to sit here' END);
    END IF;
    every := setting_num('inside.' || action || '_every_s', 600);
    SELECT u.at INTO last FROM inside_uses u WHERE u.player_id = player AND u.what = action FOR UPDATE;
    IF last IS NOT NULL AND now() - last < make_interval(secs => every) THEN
        PERFORM api_fail(429, format(CASE action WHEN 'water' THEN 'You had a drink not long ago: try again in %s.'
                                                ELSE 'You rested not long ago: try again in %s.' END,
            CASE WHEN every - extract(epoch FROM now() - last) >= 90 THEN ceil((every - extract(epoch FROM now() - last)) / 60) || ' minutes'
                 ELSE ceil(every - extract(epoch FROM now() - last)) || ' seconds' END));
    END IF;
    IF action = 'water' THEN
        SELECT * INTO v FROM vitals_now(player);
        IF v.thirst >= 99.5 THEN
            PERFORM api_fail(409, 'You are not thirsty.');
        END IF;
        got := least(100 - v.thirst, setting_num('inside.water_thirst', 15));
        PERFORM vitals_add(player, 0, 0, got);
        line := format('A cup of cold water. Thirst %s.', round(v.thirst + got));
    ELSE
        e := energy_now(player);
        IF e >= 99.5 THEN
            PERFORM api_fail(409, 'You are not tired.');
        END IF;
        got := least(100 - e, setting_num('inside.rest_energy', 8));
        UPDATE players SET energy = e + got, energy_at = now() WHERE id = player;
        line := format('You sit a while. Energy %s.', round(e + got));
    END IF;
    INSERT INTO inside_uses (player_id, what, at) VALUES (player, action, now())
    ON CONFLICT (player_id, what) DO UPDATE SET at = now();
    RETURN r || jsonb_build_object('line', line);
END $$;

REVOKE EXECUTE ON FUNCTION places_use(bigint, jsonb), places_use_pre_inside(bigint, jsonb), bank_card_on_me(bigint),
    bank_card_give(bigint), bank_account_json(bigint) FROM PUBLIC;

-- like every game table: no direct access through the database's own API (the game's functions only)
ALTER TABLE bank_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE inside_uses ENABLE ROW LEVEL SECURITY;
