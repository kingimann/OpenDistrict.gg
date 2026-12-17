-- 098: blackjack as in a real casino (owner, 2026-12-17: "allow user to split, etc. make it like real life blackjack").
-- On 097's table and money rules, a round now holds up to casino.max_hands hands:
-- * Split any two cards of the same value (casino.split_by_value: 10, J, Q, K count alike); up to four hands. Split
--   aces get one card each and cannot be split again; double after a split is allowed; 21 after a split is not a
--   blackjack.
-- * Insurance when the dealer shows an ace: half the bet, pays 2:1 if the dealer has blackjack.
-- * The dealer peeks with an ace or a ten-value card showing: a dealer blackjack ends the round at once (a player
--   blackjack pushes it).
-- * Late surrender (casino.surrender) on the first two cards of an unsplit hand: half the bet back.
-- * POST /api/empire/blackjack {action}: state, deal {bet}, insurance {take}, hit, stand, double, split, surrender.
-- Money as in 097: every stake comes out of the pocket ("casino_bet"); what comes back is the stake ("casino_stake",
-- not earnings) and the winnings on top ("casino_win").

INSERT INTO settings (key, value) VALUES
    ('casino.max_hands', '4'),
    ('casino.split_by_value', '1'),
    ('casino.surrender', '1'),
    ('casino.insurance_pays', '2')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE blackjack_hands ADD COLUMN IF NOT EXISTS hands jsonb;
ALTER TABLE blackjack_hands ADD COLUMN IF NOT EXISTS active smallint NOT NULL DEFAULT 0;
ALTER TABLE blackjack_hands ADD COLUMN IF NOT EXISTS phase text NOT NULL DEFAULT 'playing';
ALTER TABLE blackjack_hands ADD COLUMN IF NOT EXISTS insurance bigint NOT NULL DEFAULT 0;
ALTER TABLE blackjack_hands DROP CONSTRAINT IF EXISTS blackjack_hands_result_check;
ALTER TABLE blackjack_hands ADD CONSTRAINT blackjack_hands_result_check CHECK (result IS NULL OR result IN ('blackjack', 'win', 'push', 'lose', 'bust', 'surrender', 'mixed'));
-- a round from 097 still on the table becomes a one-hand round
UPDATE blackjack_hands SET hands = jsonb_build_array(jsonb_build_object('cards', to_jsonb(hand), 'bet', bet, 'doubled', doubled,
        'done', state = 'done', 'split', false, 'aces', false, 'result', result, 'payout', payout)),
    phase = CASE WHEN state = 'done' THEN 'done' ELSE 'playing' END
WHERE hands IS NULL;

CREATE FUNCTION bj2_cards(j jsonb) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(array_agg(x ORDER BY n), '{}') FROM jsonb_array_elements_text(j) WITH ORDINALITY t(x, n) $$;
CREATE FUNCTION bj2_value(c text) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE left(c, length(c) - 1) WHEN 'A' THEN 11 WHEN 'K' THEN 10 WHEN 'Q' THEN 10 WHEN 'J' THEN 10 ELSE left(c, length(c) - 1)::int END $$;
CREATE FUNCTION bj2_rank(c text) RETURNS text LANGUAGE sql IMMUTABLE AS $$ SELECT left(c, length(c) - 1) $$;

-- pays a stake back and the winnings on top
CREATE FUNCTION bj2_pay(player bigint, stake bigint, pay bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF pay <= 0 THEN RETURN; END IF;
    PERFORM street_pay(player, least(pay, stake), 'casino_stake');
    IF pay > stake THEN PERFORM street_pay(player, pay - stake, 'casino_win'); END IF;
END $$;

-- the round's end: the dealer plays out (if any hand is still standing), each hand is settled and paid
CREATE FUNCTION bj2_finish(hid bigint) RETURNS blackjack_hands
LANGUAGE plpgsql AS $$
DECLARE h blackjack_hands; hs jsonb; x jsonb; i integer; me integer; dl integer; dbj boolean; res text; pay bigint; stake bigint;
        live boolean := false; total bigint := 0; results text[] := '{}';
BEGIN
    SELECT * INTO h FROM blackjack_hands WHERE id = hid FOR UPDATE;
    hs := h.hands;
    dbj := cardinality(h.dealer) = 2 AND (bj_total(h.dealer)).total = 21;
    FOR i IN 0 .. jsonb_array_length(hs) - 1 LOOP
        x := hs->i;
        IF coalesce(x->>'result', '') <> 'surrender' AND (bj_total(bj2_cards(x->'cards'))).total <= 21 THEN live := true; END IF;
    END LOOP;
    IF live AND NOT dbj THEN
        WHILE (bj_total(h.dealer)).total < 17 LOOP h.dealer := h.dealer || h.shoe[1]; h.shoe := h.shoe[2:]; END LOOP;
    END IF;
    dl := (bj_total(h.dealer)).total;
    FOR i IN 0 .. jsonb_array_length(hs) - 1 LOOP
        x := hs->i;
        stake := (x->>'bet')::bigint * CASE WHEN (x->>'doubled')::boolean THEN 2 ELSE 1 END;
        me := (bj_total(bj2_cards(x->'cards'))).total;
        IF x->>'result' = 'surrender' THEN res := 'surrender'; pay := (x->>'payout')::bigint;
        ELSE
            IF me > 21 THEN res := 'bust';
            ELSIF jsonb_array_length(x->'cards') = 2 AND me = 21 AND NOT (x->>'split')::boolean AND NOT dbj THEN res := 'blackjack';
            ELSIF dbj THEN res := CASE WHEN jsonb_array_length(x->'cards') = 2 AND me = 21 AND NOT (x->>'split')::boolean THEN 'push' ELSE 'lose' END;
            ELSIF dl > 21 OR me > dl THEN res := 'win';
            ELSIF me = dl THEN res := 'push';
            ELSE res := 'lose'; END IF;
            pay := CASE res WHEN 'blackjack' THEN stake + floor(stake * setting_num('casino.blackjack_pays', 1.5))::bigint
                            WHEN 'win' THEN stake * 2 WHEN 'push' THEN stake ELSE 0 END;
            PERFORM bj2_pay(h.player_id, stake, pay);
        END IF;
        hs := jsonb_set(hs, ARRAY[i::text], x || jsonb_build_object('result', res, 'payout', pay, 'done', true));
        total := total + pay; results := results || res;
    END LOOP;
    -- insurance: 2:1 when the dealer had blackjack
    IF h.insurance > 0 AND dbj THEN
        PERFORM bj2_pay(h.player_id, h.insurance, h.insurance + h.insurance * setting_num('casino.insurance_pays', 2)::bigint);
        total := total + h.insurance + h.insurance * setting_num('casino.insurance_pays', 2)::bigint;
    END IF;
    UPDATE blackjack_hands SET hands = hs, dealer = h.dealer, shoe = h.shoe, phase = 'done', state = 'done', payout = total, ended_at = now(),
        result = CASE WHEN cardinality(results) = 1 THEN results[1] ELSE 'mixed' END,
        hand = bj2_cards(hs->0->'cards')
    WHERE id = hid RETURNING * INTO h;
    RETURN h;
END $$;

-- after the player's decision on a hand: on to the next unfinished one, or the round's end
CREATE FUNCTION bj2_next(hid bigint) RETURNS blackjack_hands
LANGUAGE plpgsql AS $$
DECLARE h blackjack_hands; i integer; x jsonb;
BEGIN
    SELECT * INTO h FROM blackjack_hands WHERE id = hid FOR UPDATE;
    FOR i IN 0 .. jsonb_array_length(h.hands) - 1 LOOP
        x := h.hands->i;
        IF NOT (x->>'done')::boolean THEN
            -- a hand finishes itself at 21 or more, or as a split ace with its one card
            IF (bj_total(bj2_cards(x->'cards'))).total >= 21 OR ((x->>'aces')::boolean AND jsonb_array_length(x->'cards') >= 2) THEN
                h.hands := jsonb_set(h.hands, ARRAY[i::text, 'done'], 'true'); CONTINUE;
            END IF;
            UPDATE blackjack_hands SET hands = h.hands, active = i WHERE id = hid RETURNING * INTO h;
            RETURN h;
        END IF;
    END LOOP;
    UPDATE blackjack_hands SET hands = h.hands WHERE id = hid;
    RETURN bj2_finish(hid);
END $$;

-- what the page sees
CREATE FUNCTION bj2_json(h blackjack_hands, player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE cash bigint := (SELECT p.cash FROM players p WHERE p.id = player); x jsonb; hands jsonb := '[]'; i integer; cs text[]; up integer;
        a jsonb; can jsonb := '{}';
BEGIN
    IF h.id IS NOT NULL THEN
        FOR i IN 0 .. jsonb_array_length(h.hands) - 1 LOOP
            x := h.hands->i; cs := bj2_cards(x->'cards');
            hands := hands || jsonb_build_array(x || jsonb_build_object('total', (bj_total(cs)).total, 'soft', (bj_total(cs)).soft));
        END LOOP;
        IF h.phase IN ('playing', 'insurance') THEN
            a := h.hands->h.active; cs := bj2_cards(a->'cards');
            up := (SELECT count(*) FROM jsonb_array_elements(h.hands));
            can := jsonb_build_object(
                'insure', h.phase = 'insurance' AND cash >= (h.bet + 1) / 2,
                'hit', h.phase = 'playing' AND NOT (a->>'aces')::boolean,
                'stand', h.phase = 'playing',
                'double', h.phase = 'playing' AND cardinality(cs) = 2 AND NOT (a->>'doubled')::boolean AND NOT (a->>'aces')::boolean AND cash >= (a->>'bet')::bigint,
                'split', h.phase = 'playing' AND cardinality(cs) = 2 AND up < setting_num('casino.max_hands', 4)
                         AND (bj2_rank(cs[1]) = bj2_rank(cs[2]) OR (setting_num('casino.split_by_value', 1) = 1 AND bj2_value(cs[1]) = bj2_value(cs[2])))
                         AND NOT (a->>'aces')::boolean AND cash >= (a->>'bet')::bigint,
                'surrender', h.phase = 'playing' AND setting_num('casino.surrender', 1) = 1 AND up = 1 AND cardinality(cs) = 2 AND NOT (a->>'doubled')::boolean);
        END IF;
    END IF;
    RETURN jsonb_build_object(
        'round', CASE WHEN h.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', h.id, 'bet', h.bet, 'phase', h.phase, 'active', h.active, 'hands', hands, 'insurance', h.insurance,
            'result', h.result, 'payout', h.payout,
            'dealer', CASE WHEN h.phase = 'done' THEN to_jsonb(h.dealer) ELSE jsonb_build_array(h.dealer[1], '??') END,
            'dealerTotal', CASE WHEN h.phase = 'done' THEN (bj_total(h.dealer)).total ELSE (bj_total(h.dealer[1:1])).total END,
            'can', can) END,
        'cash', cash,
        'limits', jsonb_build_object('min', setting_num('casino.min_bet', 5)::bigint, 'max', setting_num('casino.max_bet', 5000)::bigint,
                                     'blackjackPays', setting_num('casino.blackjack_pays', 1.5), 'maxHands', setting_num('casino.max_hands', 4)::int));
END $$;

-- the dealer's peek (an ace or a ten showing) and a player's natural, once insurance is settled
CREATE FUNCTION bj2_after_deal(hid bigint) RETURNS blackjack_hands
LANGUAGE plpgsql AS $$
DECLARE h blackjack_hands;
BEGIN
    SELECT * INTO h FROM blackjack_hands WHERE id = hid;
    IF (bj_total(h.dealer)).total = 21 OR (bj_total(bj2_cards(h.hands->0->'cards'))).total = 21 THEN RETURN bj2_finish(hid); END IF;
    UPDATE blackjack_hands SET phase = 'playing' WHERE id = hid RETURNING * INTO h;
    RETURN h;
END $$;

CREATE FUNCTION bj2_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'state'); h blackjack_hands; bet bigint; fresh text[]; a jsonb; cs text[]; i integer; c1 text; c2 text; aces boolean;
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
    SELECT * INTO h FROM blackjack_hands WHERE player_id = player AND state = 'playing' FOR UPDATE;
    IF act = 'state' THEN
        IF h.id IS NULL THEN SELECT * INTO h FROM blackjack_hands WHERE player_id = player ORDER BY id DESC LIMIT 1; END IF;
        RETURN bj2_json(h, player);
    ELSIF act = 'deal' THEN
        IF h.id IS NOT NULL THEN PERFORM api_fail(409, 'finish the hand you are playing first'); END IF;
        BEGIN bet := (body->>'bet')::bigint; EXCEPTION WHEN OTHERS THEN bet := NULL; END;
        IF bet IS NULL OR bet < setting_num('casino.min_bet', 5) OR bet > setting_num('casino.max_bet', 5000) THEN
            PERFORM api_fail(400, format('bet from $%s to $%s', setting_num('casino.min_bet', 5)::bigint, setting_num('casino.max_bet', 5000)::bigint));
        END IF;
        IF street_pay(player, -bet, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for that bet'); END IF;
        fresh := bj_shoe();
        INSERT INTO blackjack_hands (player_id, bet, shoe, hand, dealer, hands, phase)
        VALUES (player, bet, fresh[5:], ARRAY[fresh[1], fresh[3]], ARRAY[fresh[2], fresh[4]],
                jsonb_build_array(jsonb_build_object('cards', jsonb_build_array(fresh[1], fresh[3]), 'bet', bet, 'doubled', false, 'done', false, 'split', false, 'aces', false, 'result', NULL, 'payout', 0)),
                CASE WHEN bj2_rank(fresh[2]) = 'A' THEN 'insurance' ELSE 'playing' END)
        RETURNING * INTO h;
        IF h.phase = 'playing' THEN h := bj2_after_deal(h.id); END IF;
        RETURN bj2_json(h, player);
    END IF;
    IF h.id IS NULL THEN PERFORM api_fail(409, 'no hand in play: deal first'); END IF;
    IF act = 'insurance' THEN
        IF h.phase <> 'insurance' THEN PERFORM api_fail(409, 'insurance is only offered when the dealer shows an ace'); END IF;
        IF coalesce((body->>'take')::boolean, false) THEN
            IF street_pay(player, -((h.bet + 1) / 2), 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for insurance'); END IF;
            UPDATE blackjack_hands SET insurance = (h.bet + 1) / 2 WHERE id = h.id;
        END IF;
        h := bj2_after_deal(h.id);
        RETURN bj2_json(h, player);
    END IF;
    IF h.phase = 'insurance' THEN PERFORM api_fail(409, 'take insurance or not first'); END IF;
    i := h.active; a := h.hands->i; cs := bj2_cards(a->'cards');
    IF act = 'hit' THEN
        IF (a->>'aces')::boolean THEN PERFORM api_fail(409, 'a split ace gets one card'); END IF;
        h.hands := jsonb_set(h.hands, ARRAY[i::text, 'cards'], (a->'cards') || to_jsonb(h.shoe[1]));
        UPDATE blackjack_hands SET hands = h.hands, shoe = h.shoe[2:] WHERE id = h.id;
        h := bj2_next(h.id);   -- (21 or bust finishes the hand; else it stays)
    ELSIF act = 'stand' THEN
        UPDATE blackjack_hands SET hands = jsonb_set(h.hands, ARRAY[i::text, 'done'], 'true') WHERE id = h.id;
        h := bj2_next(h.id);
    ELSIF act = 'double' THEN
        IF cardinality(cs) <> 2 OR (a->>'doubled')::boolean OR (a->>'aces')::boolean THEN PERFORM api_fail(409, 'you can double only on two cards'); END IF;
        IF street_pay(player, -(a->>'bet')::bigint, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you to double'); END IF;
        h.hands := jsonb_set(h.hands, ARRAY[i::text], a || jsonb_build_object('cards', (a->'cards') || to_jsonb(h.shoe[1]), 'doubled', true, 'done', true));
        UPDATE blackjack_hands SET hands = h.hands, shoe = h.shoe[2:] WHERE id = h.id;
        h := bj2_next(h.id);
    ELSIF act = 'split' THEN
        IF NOT coalesce((bj2_json(h, player)->'round'->'can'->>'split')::boolean, false) THEN PERFORM api_fail(409, 'you can split two cards of the same value, up to four hands'); END IF;
        IF street_pay(player, -(a->>'bet')::bigint, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you to split'); END IF;
        c1 := h.shoe[1]; c2 := h.shoe[2]; aces := bj2_rank(cs[1]) = 'A';
        -- the pair becomes two hands, each dealt a second card; the new one goes right after this one
        h.hands := (SELECT jsonb_agg(e ORDER BY n) FROM (
            SELECT CASE WHEN n - 1 = i THEN a || jsonb_build_object('cards', jsonb_build_array(cs[1], c1), 'split', true, 'aces', aces, 'done', false) ELSE v END AS e, n * 2 AS n
            FROM jsonb_array_elements(h.hands) WITH ORDINALITY t(v, n)
            UNION ALL SELECT a || jsonb_build_object('cards', jsonb_build_array(cs[2], c2), 'split', true, 'aces', aces, 'done', false, 'doubled', false), (i + 1) * 2 + 1
        ) z);
        UPDATE blackjack_hands SET hands = h.hands, shoe = h.shoe[3:] WHERE id = h.id;
        h := bj2_next(h.id);
    ELSIF act = 'surrender' THEN
        IF NOT coalesce((bj2_json(h, player)->'round'->'can'->>'surrender')::boolean, false) THEN PERFORM api_fail(409, 'you can surrender only on your first two cards'); END IF;
        PERFORM street_pay(player, (a->>'bet')::bigint / 2, 'casino_stake');
        UPDATE blackjack_hands SET hands = jsonb_set(h.hands, ARRAY[i::text], a || jsonb_build_object('result', 'surrender', 'payout', (a->>'bet')::bigint / 2, 'done', true)) WHERE id = h.id;
        h := bj2_next(h.id);
    ELSE
        PERFORM api_fail(400, 'deal, insurance, hit, stand, double, split or surrender?');
    END IF;
    RETURN bj2_json(h, player);
END $$;

-- /api/empire/blackjack now goes here (097's bj_request stays, unused)
CREATE OR REPLACE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/blackjack' THEN
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        RETURN bj2_request(player, coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_097(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION bj2_cards(jsonb), bj2_value(text), bj2_rank(text), bj2_pay(bigint, bigint, bigint), bj2_finish(bigint), bj2_next(bigint),
    bj2_json(blackjack_hands, bigint), bj2_after_deal(bigint), bj2_request(bigint, jsonb), empire_request(bigint, text, text, jsonb) FROM PUBLIC;
