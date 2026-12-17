-- 099: shared blackjack tables (owner, 2026-12-17: "make blackjack multiplayer so players share a table").
-- A few standing tables, each with five seats, its own shoe and one round at a time. Everyone seated plays against
-- the same dealer with the same rules as the solo table (098): split, double, surrender, insurance, the dealer's peek.
-- * The round goes: betting -> (insurance, when the dealer shows an ace) -> playing, one seat at a time from the
--   dealer's left -> done (results on the felt) -> the next round's betting.
-- * Nothing runs on its own clock: every request at a table (the pages poll about once a second) moves the round on
--   when its time is up. Betting closes when everyone seated has bet, or casino.table_bet_secs after the first bet;
--   a seat that does not act within casino.table_turn_secs stands; a player who stops polling for
--   casino.table_idle_secs loses the seat (a hand they have in play still stands and is paid).
-- * POST /api/empire/bjtable {action}: tables; join {table}; leave; state {table}; bet {amount}; insurance {take};
--   hit, stand, double, split, surrender.
-- Money as at the solo table: stakes out ("casino_bet"), the stake back ("casino_stake", not earnings), winnings on
-- top ("casino_win").

INSERT INTO settings (key, value) VALUES
    ('casino.table_seats', '5'),
    ('casino.table_bet_secs', '12'),
    ('casino.table_turn_secs', '20'),
    ('casino.table_insurance_secs', '10'),
    ('casino.table_done_secs', '6'),
    ('casino.table_idle_secs', '30'),
    ('casino.table_reshuffle_at', '60')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE bj_tables (
    id        serial PRIMARY KEY,
    name      text NOT NULL,
    min_bet   bigint NOT NULL CHECK (min_bet > 0),
    max_bet   bigint NOT NULL CHECK (max_bet >= min_bet),
    shoe      text[] NOT NULL DEFAULT '{}',
    round_id  bigint
);
INSERT INTO bj_tables (name, min_bet, max_bet) VALUES ('Corner table', 5, 500), ('Main floor', 25, 2500), ('High rollers', 100, 5000);

CREATE TABLE bj_seats (
    table_id  integer NOT NULL REFERENCES bj_tables(id) ON DELETE CASCADE,
    seat      smallint NOT NULL CHECK (seat BETWEEN 1 AND 9),
    player_id bigint NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    seen_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (table_id, seat)
);

CREATE TABLE bj_rounds (
    id         bigserial PRIMARY KEY,
    table_id   integer NOT NULL REFERENCES bj_tables(id) ON DELETE CASCADE,
    phase      text NOT NULL DEFAULT 'betting' CHECK (phase IN ('betting', 'insurance', 'playing', 'done')),
    dealer     text[] NOT NULL DEFAULT '{}',
    turn       smallint,
    deadline   timestamptz,
    created_at timestamptz NOT NULL DEFAULT now(),
    ended_at   timestamptz
);
CREATE INDEX bj_rounds_table ON bj_rounds (table_id, id DESC);

CREATE TABLE bj_bets (
    round_id  bigint NOT NULL REFERENCES bj_rounds(id) ON DELETE CASCADE,
    seat      smallint NOT NULL,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    bet       bigint NOT NULL CHECK (bet > 0),
    hands     jsonb NOT NULL DEFAULT '[]',
    insurance bigint NOT NULL DEFAULT 0,
    insured   boolean NOT NULL DEFAULT false,   -- (the insurance question answered, either way)
    payout    bigint NOT NULL DEFAULT 0,
    result    text,
    PRIMARY KEY (round_id, seat),
    UNIQUE (round_id, player_id)
);
CREATE INDEX bj_bets_player ON bj_bets (player_id);
ALTER TABLE bj_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE bj_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE bj_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE bj_bets ENABLE ROW LEVEL SECURITY;

-- one card off the table's shoe
CREATE FUNCTION bjt_card(tid integer) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE c text;
BEGIN
    UPDATE bj_tables SET shoe = CASE WHEN cardinality(shoe) < 1 THEN bj_shoe() ELSE shoe END WHERE id = tid;
    UPDATE bj_tables t SET shoe = t.shoe[2:] FROM (SELECT shoe[1] AS c FROM bj_tables WHERE id = tid) o WHERE t.id = tid RETURNING o.c INTO c;
    RETURN c;
END $$;

-- a hand finishes itself at 21 or more, or as a split ace with its one card
CREATE FUNCTION bjt_fix(hs jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE i integer; x jsonb;
BEGIN
    FOR i IN 0 .. jsonb_array_length(hs) - 1 LOOP
        x := hs->i;
        IF NOT (x->>'done')::boolean AND ((bj_total(bj2_cards(x->'cards'))).total >= 21 OR ((x->>'aces')::boolean AND jsonb_array_length(x->'cards') >= 2)) THEN
            hs := jsonb_set(hs, ARRAY[i::text, 'done'], 'true');
        END IF;
    END LOOP;
    RETURN hs;
END $$;
-- the hand being played: the first one not done (-1: none)
CREATE FUNCTION bjt_active(hs jsonb) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce((SELECT (n - 1)::int FROM jsonb_array_elements(hs) WITH ORDINALITY t(v, n) WHERE NOT (v->>'done')::boolean ORDER BY n LIMIT 1), -1) $$;
CREATE FUNCTION bjt_stand_all(hs jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(v || '{"done": true}' ORDER BY n), '[]') FROM jsonb_array_elements(hs) WITH ORDINALITY t(v, n) $$;

-- the round's end: the dealer plays out (if any hand still needs beating), each seat is settled and paid
CREATE FUNCTION bjt_finish(rid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r bj_rounds; b bj_bets; hs jsonb; x jsonb; i integer; me integer; dl integer; dbj boolean; res text; pay bigint; stake bigint;
        live boolean := false; total bigint; results text[]; nat boolean; c text;
BEGIN
    SELECT * INTO r FROM bj_rounds WHERE id = rid FOR UPDATE;
    dbj := cardinality(r.dealer) = 2 AND (bj_total(r.dealer)).total = 21;
    FOR b IN SELECT * FROM bj_bets WHERE round_id = rid LOOP
        FOR i IN 0 .. jsonb_array_length(b.hands) - 1 LOOP
            x := b.hands->i; me := (bj_total(bj2_cards(x->'cards'))).total;
            nat := jsonb_array_length(x->'cards') = 2 AND me = 21 AND NOT (x->>'split')::boolean;
            IF coalesce(x->>'result', '') <> 'surrender' AND me <= 21 AND NOT nat THEN live := true; END IF;
        END LOOP;
    END LOOP;
    IF live AND NOT dbj THEN
        WHILE (bj_total(r.dealer)).total < 17 LOOP c := bjt_card(r.table_id); r.dealer := r.dealer || c; END LOOP;
    END IF;
    dl := (bj_total(r.dealer)).total;
    FOR b IN SELECT * FROM bj_bets WHERE round_id = rid ORDER BY seat LOOP
        hs := b.hands; total := 0; results := '{}';
        FOR i IN 0 .. jsonb_array_length(hs) - 1 LOOP
            x := hs->i;
            stake := (x->>'bet')::bigint * CASE WHEN (x->>'doubled')::boolean THEN 2 ELSE 1 END;
            me := (bj_total(bj2_cards(x->'cards'))).total;
            nat := jsonb_array_length(x->'cards') = 2 AND me = 21 AND NOT (x->>'split')::boolean;
            IF x->>'result' = 'surrender' THEN res := 'surrender'; pay := (x->>'payout')::bigint;
            ELSE
                IF me > 21 THEN res := 'bust';
                ELSIF nat AND NOT dbj THEN res := 'blackjack';
                ELSIF dbj THEN res := CASE WHEN nat THEN 'push' ELSE 'lose' END;
                ELSIF dl > 21 OR me > dl THEN res := 'win';
                ELSIF me = dl THEN res := 'push';
                ELSE res := 'lose'; END IF;
                pay := CASE res WHEN 'blackjack' THEN stake + floor(stake * setting_num('casino.blackjack_pays', 1.5))::bigint
                                WHEN 'win' THEN stake * 2 WHEN 'push' THEN stake ELSE 0 END;
                PERFORM bj2_pay(b.player_id, stake, pay);
            END IF;
            hs := jsonb_set(hs, ARRAY[i::text], x || jsonb_build_object('result', res, 'payout', pay, 'done', true));
            total := total + pay; results := results || res;
        END LOOP;
        IF b.insurance > 0 AND dbj THEN
            PERFORM bj2_pay(b.player_id, b.insurance, b.insurance + b.insurance * setting_num('casino.insurance_pays', 2)::bigint);
            total := total + b.insurance + b.insurance * setting_num('casino.insurance_pays', 2)::bigint;
        END IF;
        UPDATE bj_bets SET hands = hs, payout = total, result = (SELECT CASE WHEN count(DISTINCT rz) = 1 THEN min(rz) ELSE 'mixed' END FROM unnest(results) u(rz))
        WHERE round_id = rid AND seat = b.seat;
    END LOOP;
    UPDATE bj_rounds SET dealer = r.dealer, phase = 'done', turn = NULL, ended_at = now(),
        deadline = now() + make_interval(secs => setting_num('casino.table_done_secs', 6)) WHERE id = rid;
END $$;

-- the deal: one card to each seat that bet (from the dealer's left), one to the dealer, again, and the hole card
CREATE FUNCTION bjt_deal(rid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r bj_rounds; b bj_bets; d text[] := '{}'; pass integer;
BEGIN
    SELECT * INTO r FROM bj_rounds WHERE id = rid FOR UPDATE;
    UPDATE bj_tables SET shoe = bj_shoe() WHERE id = r.table_id AND cardinality(shoe) < setting_num('casino.table_reshuffle_at', 60);
    UPDATE bj_bets SET hands = jsonb_build_array(jsonb_build_object('cards', '[]'::jsonb, 'bet', bet, 'doubled', false, 'done', false,
        'split', false, 'aces', false, 'result', NULL, 'payout', 0)) WHERE round_id = rid;
    FOR pass IN 1 .. 2 LOOP
        FOR b IN SELECT * FROM bj_bets WHERE round_id = rid ORDER BY seat LOOP
            UPDATE bj_bets SET hands = jsonb_set(hands, '{0,cards}', (hands->0->'cards') || to_jsonb(bjt_card(r.table_id))) WHERE round_id = rid AND seat = b.seat;
        END LOOP;
        d := d || bjt_card(r.table_id);
    END LOOP;
    UPDATE bj_bets SET hands = bjt_fix(hands) WHERE round_id = rid;
    IF bj2_rank(d[1]) = 'A' THEN
        UPDATE bj_rounds SET dealer = d, phase = 'insurance', deadline = now() + make_interval(secs => setting_num('casino.table_insurance_secs', 10)) WHERE id = rid;
    ELSIF (bj_total(d)).total = 21 THEN   -- the dealer peeks under a ten: blackjack ends the round at once
        UPDATE bj_rounds SET dealer = d WHERE id = rid;
        PERFORM bjt_finish(rid);
    ELSE
        UPDATE bj_rounds SET dealer = d, phase = 'playing', turn = NULL, deadline = NULL WHERE id = rid;
    END IF;
END $$;

-- moves the table's round on as far as the clock and the players allow (the caller holds the table's row lock)
CREATE FUNCTION bjt_tick(tid integer) RETURNS bj_rounds
LANGUAGE plpgsql AS $$
DECLARE r bj_rounds; b bj_bets; n integer; seated integer; ready integer; guard integer := 0;
BEGIN
    DELETE FROM bj_seats WHERE table_id = tid AND seen_at < now() - make_interval(secs => setting_num('casino.table_idle_secs', 30));
    LOOP
        guard := guard + 1; EXIT WHEN guard > 60;
        SELECT rr.* INTO r FROM bj_rounds rr JOIN bj_tables t ON t.round_id = rr.id WHERE t.id = tid;
        IF r.id IS NULL OR (r.phase = 'done' AND now() >= r.deadline) THEN
            INSERT INTO bj_rounds (table_id) VALUES (tid) RETURNING * INTO r;
            UPDATE bj_tables SET round_id = r.id WHERE id = tid;
            EXIT;
        ELSIF r.phase = 'betting' THEN
            SELECT count(*) INTO n FROM bj_bets WHERE round_id = r.id;
            SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM bj_bets x WHERE x.round_id = r.id AND x.player_id = s.player_id))
                INTO seated, ready FROM bj_seats s WHERE s.table_id = tid;
            EXIT WHEN n = 0 OR (ready < seated AND coalesce(now() < r.deadline, true));
            PERFORM bjt_deal(r.id);
        ELSIF r.phase = 'insurance' THEN
            EXIT WHEN EXISTS (SELECT 1 FROM bj_bets x WHERE x.round_id = r.id AND NOT x.insured
                              AND EXISTS (SELECT 1 FROM bj_seats s WHERE s.table_id = tid AND s.player_id = x.player_id)) AND now() < r.deadline;
            UPDATE bj_bets SET insured = true WHERE round_id = r.id;
            IF (bj_total(r.dealer)).total = 21 THEN PERFORM bjt_finish(r.id);
            ELSE UPDATE bj_rounds SET phase = 'playing', turn = NULL, deadline = NULL WHERE id = r.id; END IF;
        ELSIF r.phase = 'playing' THEN
            SELECT * INTO b FROM bj_bets WHERE round_id = r.id AND bjt_active(hands) >= 0 ORDER BY seat LIMIT 1;
            IF b.seat IS NULL THEN PERFORM bjt_finish(r.id); CONTINUE; END IF;
            -- a seat whose player has gone, or who let the clock run out, stands
            IF NOT EXISTS (SELECT 1 FROM bj_seats s WHERE s.table_id = tid AND s.player_id = b.player_id)
               OR (r.turn = b.seat AND now() >= r.deadline) THEN
                UPDATE bj_bets SET hands = bjt_stand_all(hands) WHERE round_id = r.id AND seat = b.seat;
                CONTINUE;
            END IF;
            IF r.turn IS DISTINCT FROM b.seat THEN
                UPDATE bj_rounds SET turn = b.seat, deadline = now() + make_interval(secs => setting_num('casino.table_turn_secs', 20)) WHERE id = r.id;
            END IF;
            EXIT;
        ELSE
            EXIT;
        END IF;
    END LOOP;
    SELECT rr.* INTO r FROM bj_rounds rr JOIN bj_tables t ON t.round_id = rr.id WHERE t.id = tid;
    RETURN r;
END $$;

-- what a page at the table sees: the seats, the round, the dealer's hole card hidden until the end
CREATE FUNCTION bjt_json(tid integer, player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE t bj_tables; r bj_rounds; cash bigint := (SELECT p.cash FROM players p WHERE p.id = player); mine bj_bets; myseat smallint;
        a jsonb; cs text[]; up integer; can jsonb; plist jsonb;
BEGIN
    SELECT * INTO t FROM bj_tables WHERE id = tid;
    SELECT * INTO r FROM bj_rounds WHERE id = t.round_id;
    SELECT seat INTO myseat FROM bj_seats WHERE table_id = tid AND player_id = player;
    SELECT * INTO mine FROM bj_bets WHERE round_id = r.id AND player_id = player;
    can := jsonb_build_object(
        'bet', r.phase = 'betting' AND myseat IS NOT NULL AND mine.seat IS NULL,
        'insure', r.phase = 'insurance' AND mine.seat IS NOT NULL AND NOT mine.insured AND cash >= (mine.bet + 1) / 2);
    IF r.phase = 'playing' AND mine.seat IS NOT NULL AND r.turn = mine.seat AND myseat = mine.seat AND bjt_active(mine.hands) >= 0 THEN
        a := mine.hands->bjt_active(mine.hands); cs := bj2_cards(a->'cards'); up := jsonb_array_length(mine.hands);
        can := can || jsonb_build_object(
            'hit', NOT (a->>'aces')::boolean,
            'stand', true,
            'double', cardinality(cs) = 2 AND NOT (a->>'doubled')::boolean AND NOT (a->>'aces')::boolean AND cash >= (a->>'bet')::bigint,
            'split', cardinality(cs) = 2 AND up < setting_num('casino.max_hands', 4)
                     AND (bj2_rank(cs[1]) = bj2_rank(cs[2]) OR (setting_num('casino.split_by_value', 1) = 1 AND bj2_value(cs[1]) = bj2_value(cs[2])))
                     AND NOT (a->>'aces')::boolean AND cash >= (a->>'bet')::bigint,
            'surrender', setting_num('casino.surrender', 1) = 1 AND up = 1 AND cardinality(cs) = 2 AND NOT (a->>'doubled')::boolean);
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('seat', b.seat, 'name', p.username, 'you', b.player_id = player, 'bet', b.bet,
            'insurance', b.insurance, 'insured', b.insured, 'payout', b.payout, 'result', b.result, 'active', bjt_active(b.hands),
            'hands', (SELECT coalesce(jsonb_agg(v || jsonb_build_object('total', (bj_total(bj2_cards(v->'cards'))).total, 'soft', (bj_total(bj2_cards(v->'cards'))).soft) ORDER BY n), '[]')
                      FROM jsonb_array_elements(b.hands) WITH ORDINALITY h(v, n))) ORDER BY b.seat), '[]')
        INTO plist FROM bj_bets b JOIN players p ON p.id = b.player_id WHERE b.round_id = r.id;
    RETURN jsonb_build_object(
        'table', jsonb_build_object('id', t.id, 'name', t.name, 'min', t.min_bet, 'max', t.max_bet, 'seats', setting_num('casino.table_seats', 5)::int),
        'seat', myseat, 'cash', cash,
        'seats', (SELECT coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'name', p.username, 'you', s.player_id = player) ORDER BY s.seat), '[]')
                  FROM bj_seats s JOIN players p ON p.id = s.player_id WHERE s.table_id = tid),
        'round', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', r.id, 'phase', r.phase, 'turn', r.turn,
            'left', CASE WHEN r.deadline IS NULL THEN NULL ELSE greatest(0, round(extract(epoch FROM r.deadline - now())::numeric, 1)) END,
            'dealer', CASE WHEN r.phase = 'done' OR cardinality(r.dealer) < 2 THEN to_jsonb(r.dealer) ELSE jsonb_build_array(r.dealer[1], '??') END,
            'dealerTotal', CASE WHEN r.phase = 'done' THEN (bj_total(r.dealer)).total ELSE (bj_total(r.dealer[1:1])).total END,
            'players', plist) END,
        'can', can,
        'limits', jsonb_build_object('min', t.min_bet, 'max', t.max_bet, 'blackjackPays', setting_num('casino.blackjack_pays', 1.5),
                                     'maxHands', setting_num('casino.max_hands', 4)::int));
END $$;

CREATE FUNCTION bjt_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'state'); tid integer; t bj_tables; r bj_rounds; b bj_bets; s bj_seats; amt bigint; out jsonb;
        i integer; a jsonb; cs text[]; c1 text; c2 text; aces boolean; free smallint; seats integer := setting_num('casino.table_seats', 5)::int;
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    -- the pages poll the table about once a second: a bucket of its own, wider than the player's usual one
    PERFORM api_limit('bjt:' || player, setting_num('limits.casino_table_per_minute', 300)::int);
    IF act = 'tables' THEN
        -- (each table's clock moves on here too, so a round nobody watches still ends and pays)
        FOR t IN SELECT * FROM bj_tables ORDER BY id FOR UPDATE LOOP PERFORM bjt_tick(t.id); END LOOP;
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'min', x.min_bet, 'max', x.max_bet, 'seats', seats,
                'players', (SELECT coalesce(jsonb_agg(p.username ORDER BY s2.seat), '[]') FROM bj_seats s2 JOIN players p ON p.id = s2.player_id WHERE s2.table_id = x.id)) ORDER BY x.id), '[]')
            INTO out FROM bj_tables x;
        RETURN jsonb_build_object('tables', out, 'seat', (SELECT jsonb_build_object('table', table_id, 'seat', seat) FROM bj_seats WHERE player_id = player),
                                  'cash', (SELECT p.cash FROM players p WHERE p.id = player));
    END IF;
    IF act = 'leave' THEN
        DELETE FROM bj_seats WHERE player_id = player;
        RETURN jsonb_build_object('ok', true);
    END IF;
    IF act = 'join' THEN
        BEGIN tid := (body->>'table')::int; EXCEPTION WHEN OTHERS THEN tid := NULL; END;
        SELECT * INTO t FROM bj_tables WHERE id = tid FOR UPDATE;
        IF t.id IS NULL THEN PERFORM api_fail(404, 'no such table'); END IF;
        PERFORM bjt_tick(tid);
        IF NOT EXISTS (SELECT 1 FROM bj_seats WHERE table_id = tid AND player_id = player) THEN
            DELETE FROM bj_seats WHERE player_id = player;
            SELECT min(g)::smallint INTO free FROM generate_series(1, seats) g WHERE g NOT IN (SELECT seat FROM bj_seats WHERE table_id = tid);
            IF free IS NULL THEN PERFORM api_fail(409, 'that table is full'); END IF;
            INSERT INTO bj_seats (table_id, seat, player_id) VALUES (tid, free, player);
        END IF;
        RETURN bjt_json(tid, player);
    END IF;
    -- everything else is at the table you sit at (state may also watch a table by id)
    SELECT * INTO s FROM bj_seats WHERE player_id = player;
    tid := coalesce(s.table_id, CASE WHEN act = 'state' THEN (body->>'table')::int END);
    SELECT * INTO t FROM bj_tables WHERE id = tid FOR UPDATE;
    IF t.id IS NULL THEN PERFORM api_fail(409, 'sit at a table first'); END IF;
    IF s.table_id IS NOT NULL THEN UPDATE bj_seats SET seen_at = now() WHERE player_id = player; END IF;
    r := bjt_tick(tid);
    IF act = 'state' THEN RETURN bjt_json(tid, player); END IF;
    IF s.table_id IS NULL THEN PERFORM api_fail(409, 'sit at a table first'); END IF;
    SELECT * INTO b FROM bj_bets WHERE round_id = r.id AND player_id = player FOR UPDATE;
    IF act = 'bet' THEN
        IF r.phase <> 'betting' THEN PERFORM api_fail(409, 'bets are closed: wait for the next round'); END IF;
        IF b.seat IS NOT NULL THEN PERFORM api_fail(409, 'your bet is down already'); END IF;
        BEGIN amt := (body->>'amount')::bigint; EXCEPTION WHEN OTHERS THEN amt := NULL; END;
        IF amt IS NULL OR amt < t.min_bet OR amt > t.max_bet THEN PERFORM api_fail(400, format('bets here go from $%s to $%s', t.min_bet, t.max_bet)); END IF;
        IF street_pay(player, -amt, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for that bet'); END IF;
        INSERT INTO bj_bets (round_id, seat, player_id, bet) VALUES (r.id, s.seat, player, amt);
        IF r.deadline IS NULL THEN UPDATE bj_rounds SET deadline = now() + make_interval(secs => setting_num('casino.table_bet_secs', 12)) WHERE id = r.id; END IF;
        PERFORM bjt_tick(tid);
        RETURN bjt_json(tid, player);
    END IF;
    IF b.seat IS NULL THEN PERFORM api_fail(409, 'you have no bet in this round'); END IF;
    IF act = 'insurance' THEN
        IF r.phase <> 'insurance' OR b.insured THEN PERFORM api_fail(409, 'insurance is not on offer now'); END IF;
        IF coalesce((body->>'take')::boolean, false) THEN
            IF street_pay(player, -((b.bet + 1) / 2), 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for insurance'); END IF;
            UPDATE bj_bets SET insurance = (b.bet + 1) / 2 WHERE round_id = r.id AND seat = b.seat;
        END IF;
        UPDATE bj_bets SET insured = true WHERE round_id = r.id AND seat = b.seat;
        PERFORM bjt_tick(tid);
        RETURN bjt_json(tid, player);
    END IF;
    IF r.phase <> 'playing' OR r.turn IS DISTINCT FROM b.seat OR b.seat <> s.seat THEN PERFORM api_fail(409, 'it is not your turn'); END IF;
    i := bjt_active(b.hands); a := b.hands->i; cs := bj2_cards(a->'cards');
    IF act = 'hit' THEN
        IF (a->>'aces')::boolean THEN PERFORM api_fail(409, 'a split ace gets one card'); END IF;
        b.hands := jsonb_set(b.hands, ARRAY[i::text, 'cards'], (a->'cards') || to_jsonb(bjt_card(tid)));
    ELSIF act = 'stand' THEN
        b.hands := jsonb_set(b.hands, ARRAY[i::text, 'done'], 'true');
    ELSIF act = 'double' THEN
        IF NOT coalesce((bjt_json(tid, player)->'can'->>'double')::boolean, false) THEN PERFORM api_fail(409, 'you can double only on two cards'); END IF;
        IF street_pay(player, -(a->>'bet')::bigint, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you to double'); END IF;
        b.hands := jsonb_set(b.hands, ARRAY[i::text], a || jsonb_build_object('cards', (a->'cards') || to_jsonb(bjt_card(tid)), 'doubled', true, 'done', true));
    ELSIF act = 'split' THEN
        IF NOT coalesce((bjt_json(tid, player)->'can'->>'split')::boolean, false) THEN PERFORM api_fail(409, 'you can split two cards of the same value, up to four hands'); END IF;
        IF street_pay(player, -(a->>'bet')::bigint, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you to split'); END IF;
        c1 := bjt_card(tid); c2 := bjt_card(tid); aces := bj2_rank(cs[1]) = 'A';
        b.hands := (SELECT jsonb_agg(e ORDER BY n) FROM (
            SELECT CASE WHEN n - 1 = i THEN a || jsonb_build_object('cards', jsonb_build_array(cs[1], c1), 'split', true, 'aces', aces, 'done', false) ELSE v END AS e, n * 2 AS n
            FROM jsonb_array_elements(b.hands) WITH ORDINALITY t(v, n)
            UNION ALL SELECT a || jsonb_build_object('cards', jsonb_build_array(cs[2], c2), 'split', true, 'aces', aces, 'done', false, 'doubled', false), (i + 1) * 2 + 1
        ) z);
    ELSIF act = 'surrender' THEN
        IF NOT coalesce((bjt_json(tid, player)->'can'->>'surrender')::boolean, false) THEN PERFORM api_fail(409, 'you can surrender only on your first two cards'); END IF;
        PERFORM street_pay(player, (a->>'bet')::bigint / 2, 'casino_stake');
        b.hands := jsonb_set(b.hands, ARRAY[i::text], a || jsonb_build_object('result', 'surrender', 'payout', (a->>'bet')::bigint / 2, 'done', true));
    ELSE
        PERFORM api_fail(400, 'bet, insurance, hit, stand, double, split or surrender?');
    END IF;
    -- (each decision gives the seat a fresh turn clock)
    UPDATE bj_bets SET hands = bjt_fix(b.hands) WHERE round_id = r.id AND seat = b.seat;
    UPDATE bj_rounds SET deadline = now() + make_interval(secs => setting_num('casino.table_turn_secs', 20)) WHERE id = r.id;
    PERFORM bjt_tick(tid);
    RETURN bjt_json(tid, player);
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_098;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/bjtable' THEN
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        RETURN bjt_request(player, coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_098(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION bjt_card(integer), bjt_fix(jsonb), bjt_active(jsonb), bjt_stand_all(jsonb), bjt_finish(bigint), bjt_deal(bigint),
    bjt_tick(integer), bjt_json(integer, bigint), bjt_request(bigint, jsonb), empire_request(bigint, text, text, jsonb),
    empire_request_098(bigint, text, text, jsonb) FROM PUBLIC;
