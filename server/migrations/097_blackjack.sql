-- 097: the casino, blackjack for now (owner, 2026-12-17: "make a casino section with blackjack for now. they can bet
-- money"). The server deals: the shoe is shuffled here and stays here, the dealer's hole card is not sent until the
-- hand ends, and the cash moves here.
-- * POST /api/empire/blackjack {action}: "state" (the hand in play, if any), "deal" {bet}, "hit", "stand", "double".
-- * The stake is taken from the cash in your pocket. Blackjack pays 3:2, a win 1:1, a push gives the stake back. The
--   dealer stands on every 17 (soft too). Double down on your first two cards: one more card, then you stand.
--   Six decks, shuffled for every hand. No splitting or insurance yet.
-- * Money: the stake back is not earnings ("casino_stake", in give.unearned_kinds: starting money cannot be laundered
--   through a table); only the winnings on top are ("casino_win").
-- * Limits and payouts are settings (casino.*), so balancing is an UPDATE.

INSERT INTO settings (key, value) VALUES
    ('casino.min_bet', '5'),
    ('casino.max_bet', '5000'),
    ('casino.blackjack_pays', '1.5'),
    ('casino.decks', '6')
ON CONFLICT (key) DO NOTHING;
UPDATE settings SET value = value || ',casino_stake' WHERE key = 'give.unearned_kinds' AND value NOT LIKE '%casino_stake%';

CREATE TABLE blackjack_hands (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    bet        bigint NOT NULL CHECK (bet > 0),
    shoe       text[] NOT NULL,
    hand       text[] NOT NULL,
    dealer     text[] NOT NULL,
    doubled    boolean NOT NULL DEFAULT false,
    state      text NOT NULL DEFAULT 'playing' CHECK (state IN ('playing', 'done')),
    result     text CHECK (result IN ('blackjack', 'win', 'push', 'lose', 'bust')),
    payout     bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    ended_at   timestamptz
);
CREATE INDEX blackjack_hands_player ON blackjack_hands (player_id, id DESC);
CREATE UNIQUE INDEX blackjack_one_hand ON blackjack_hands (player_id) WHERE state = 'playing';
ALTER TABLE blackjack_hands ENABLE ROW LEVEL SECURITY;

-- a hand's total: aces count 11 while that does not bust; soft when one still does
CREATE FUNCTION bj_total(cards text[], OUT total integer, OUT soft boolean)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE c text; r text; aces integer := 0;
BEGIN
    total := 0;
    FOREACH c IN ARRAY coalesce(cards, '{}') LOOP
        r := left(c, length(c) - 1);
        IF r = 'A' THEN aces := aces + 1; total := total + 11;
        ELSIF r IN ('K', 'Q', 'J', '10') THEN total := total + 10;
        ELSE total := total + r::int; END IF;
    END LOOP;
    WHILE total > 21 AND aces > 0 LOOP total := total - 10; aces := aces - 1; END LOOP;
    soft := aces > 0;
END $$;

-- a fresh shoe: casino.decks decks, shuffled
CREATE FUNCTION bj_shoe() RETURNS text[]
LANGUAGE sql VOLATILE AS $$
    SELECT array_agg(r || s ORDER BY random())
    FROM generate_series(1, greatest(1, least(8, setting_num('casino.decks', 6)::int))) d,
         unnest(ARRAY['A','2','3','4','5','6','7','8','9','10','J','Q','K']) r, unnest(ARRAY['S','H','C','D']) s
$$;

-- what the page sees: the dealer's hole card hidden while the hand is played
CREATE FUNCTION bj_json(h blackjack_hands, player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'hand', CASE WHEN h.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', h.id, 'bet', h.bet, 'doubled', h.doubled, 'state', h.state, 'result', h.result, 'payout', h.payout,
            'cards', to_jsonb(h.hand), 'total', (bj_total(h.hand)).total, 'soft', (bj_total(h.hand)).soft,
            'dealer', CASE WHEN h.state = 'done' THEN to_jsonb(h.dealer) ELSE jsonb_build_array(h.dealer[1], '??') END,
            'dealerTotal', CASE WHEN h.state = 'done' THEN (bj_total(h.dealer)).total ELSE (bj_total(h.dealer[1:1])).total END,
            'canDouble', h.state = 'playing' AND cardinality(h.hand) = 2 AND NOT h.doubled) END,
        'cash', (SELECT cash FROM players WHERE id = player),
        'limits', jsonb_build_object('min', setting_num('casino.min_bet', 5)::bigint, 'max', setting_num('casino.max_bet', 5000)::bigint,
                                     'blackjackPays', setting_num('casino.blackjack_pays', 1.5)))
$$;

-- ends a hand: the dealer plays out (unless you bust), the result, the money
CREATE FUNCTION bj_settle(hid bigint, nat boolean) RETURNS blackjack_hands
LANGUAGE plpgsql AS $$
DECLARE h blackjack_hands; me integer; dl integer; res text; pay bigint := 0; stake bigint;
BEGIN
    SELECT * INTO h FROM blackjack_hands WHERE id = hid FOR UPDATE;
    stake := h.bet * CASE WHEN h.doubled THEN 2 ELSE 1 END;
    me := (bj_total(h.hand)).total;
    IF me > 21 THEN res := 'bust';
    ELSE
        IF NOT nat THEN
            WHILE (bj_total(h.dealer)).total < 17 LOOP h.dealer := h.dealer || h.shoe[1]; h.shoe := h.shoe[2:]; END LOOP;
        END IF;
        dl := (bj_total(h.dealer)).total;
        IF nat AND cardinality(h.hand) = 2 AND me = 21 AND NOT (cardinality(h.dealer) = 2 AND dl = 21) THEN res := 'blackjack';
        ELSIF dl > 21 OR me > dl THEN res := 'win';
        ELSIF me = dl THEN res := 'push';
        ELSE res := 'lose'; END IF;
    END IF;
    IF res = 'blackjack' THEN pay := stake + floor(stake * setting_num('casino.blackjack_pays', 1.5))::bigint;
    ELSIF res = 'win' THEN pay := stake * 2;
    ELSIF res = 'push' THEN pay := stake; END IF;
    IF pay > 0 THEN
        PERFORM street_pay(h.player_id, least(pay, stake), 'casino_stake');
        IF pay > stake THEN PERFORM street_pay(h.player_id, pay - stake, 'casino_win'); END IF;
    END IF;
    UPDATE blackjack_hands SET dealer = h.dealer, shoe = h.shoe, state = 'done', result = res, payout = pay, ended_at = now()
    WHERE id = hid RETURNING * INTO h;
    RETURN h;
END $$;

CREATE FUNCTION bj_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'state'); h blackjack_hands; bet bigint; fresh text[];
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
    SELECT * INTO h FROM blackjack_hands WHERE player_id = player AND state = 'playing' FOR UPDATE;
    IF act = 'state' THEN
        IF h.id IS NULL THEN SELECT * INTO h FROM blackjack_hands WHERE player_id = player ORDER BY id DESC LIMIT 1; END IF;
        RETURN bj_json(h, player);
    ELSIF act = 'deal' THEN
        IF h.id IS NOT NULL THEN PERFORM api_fail(409, 'finish the hand you are playing first'); END IF;
        BEGIN bet := (body->>'bet')::bigint; EXCEPTION WHEN OTHERS THEN bet := NULL; END;
        IF bet IS NULL OR bet < setting_num('casino.min_bet', 5) OR bet > setting_num('casino.max_bet', 5000) THEN
            PERFORM api_fail(400, format('bet from $%s to $%s', setting_num('casino.min_bet', 5)::bigint, setting_num('casino.max_bet', 5000)::bigint));
        END IF;
        IF street_pay(player, -bet, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for that bet'); END IF;
        fresh := bj_shoe();
        INSERT INTO blackjack_hands (player_id, bet, shoe, hand, dealer)
        VALUES (player, bet, fresh[5:], ARRAY[fresh[1], fresh[3]], ARRAY[fresh[2], fresh[4]]) RETURNING * INTO h;
        -- a natural on either side ends the hand at once
        IF (bj_total(h.hand)).total = 21 OR (bj_total(h.dealer)).total = 21 THEN h := bj_settle(h.id, true); END IF;
        RETURN bj_json(h, player);
    END IF;
    IF h.id IS NULL THEN PERFORM api_fail(409, 'no hand in play: deal first'); END IF;
    IF act = 'hit' THEN
        UPDATE blackjack_hands b SET hand = b.hand || b.shoe[1], shoe = b.shoe[2:] WHERE b.id = h.id RETURNING * INTO h;
        IF (bj_total(h.hand)).total >= 21 THEN h := bj_settle(h.id, false); END IF;
    ELSIF act = 'stand' THEN
        h := bj_settle(h.id, false);
    ELSIF act = 'double' THEN
        IF cardinality(h.hand) <> 2 OR h.doubled THEN PERFORM api_fail(409, 'you can double only on your first two cards'); END IF;
        IF street_pay(player, -h.bet, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you to double'); END IF;
        UPDATE blackjack_hands b SET hand = b.hand || b.shoe[1], shoe = b.shoe[2:], doubled = true WHERE b.id = h.id RETURNING * INTO h;
        h := bj_settle(h.id, false);
    ELSE
        PERFORM api_fail(400, 'deal, hit, stand or double?');
    END IF;
    RETURN bj_json(h, player);
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_097;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/blackjack' THEN
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        RETURN bj_request(player, coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_097(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION bj_total(text[]), bj_shoe(), bj_json(blackjack_hands, bigint), bj_settle(bigint, boolean), bj_request(bigint, jsonb),
    empire_request(bigint, text, text, jsonb), empire_request_097(bigint, text, text, jsonb) FROM PUBLIC;
