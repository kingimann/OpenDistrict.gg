-- 101: shared roulette tables (owner, 2026-12-17: "i want there to many tables with types, you should be able to see
-- people seated, if a player wants to play solo, they gotta find an empty table"). On the walkable casino floor every
-- table is a real table: you sit down at one, and whoever else sits there plays the same spins. Alone at a table, you
-- play alone. Same places and pays as 100 (roulette_spots).
-- * Each table has six seats and its own limits. A round: betting -> spinning (the ball's run, about ten seconds) ->
--   done (results on the felt) -> the next round's betting. Betting closes when everyone seated has bet, or
--   casino.rl_bet_secs after the first bet; a player alone bets and the wheel spins at once.
-- * Nothing runs on a clock of its own: every request at the table (the pages poll about once a second) moves the
--   round on (as at the blackjack tables, 099). The ball's number is drawn when betting closes and every bet is paid
--   then; the page shows it once the ball has stopped.
-- * POST /api/empire/rltable {action}: tables; join {table}; leave; state {table}; bet {bets: [{spot, amount}]};
--   unbet (your bets back, while betting is open).
-- Money as before: stakes out ("casino_bet"), the stake of a winning bet back ("casino_stake"), winnings on top
-- ("casino_win").

INSERT INTO settings (key, value) VALUES
    ('casino.rl_seats', '6'),
    ('casino.rl_bet_secs', '15'),
    ('casino.rl_spin_secs', '11'),
    ('casino.rl_done_secs', '5'),
    ('casino.rl_idle_secs', '30')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE rl_tables (
    id        serial PRIMARY KEY,
    name      text NOT NULL,
    min_bet   bigint NOT NULL CHECK (min_bet > 0),
    max_spot  bigint NOT NULL CHECK (max_spot >= min_bet),
    max_total bigint NOT NULL CHECK (max_total >= max_spot),
    round_id  bigint
);
INSERT INTO rl_tables (name, min_bet, max_spot, max_total) VALUES
    ('Roulette', 5, 1000, 5000), ('Roulette', 5, 1000, 5000), ('High stakes roulette', 100, 10000, 25000);

CREATE TABLE rl_seats (
    table_id  integer NOT NULL REFERENCES rl_tables(id) ON DELETE CASCADE,
    seat      smallint NOT NULL CHECK (seat BETWEEN 1 AND 9),
    player_id bigint NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    seen_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (table_id, seat)
);
CREATE TABLE rl_rounds (
    id         bigserial PRIMARY KEY,
    table_id   integer NOT NULL REFERENCES rl_tables(id) ON DELETE CASCADE,
    phase      text NOT NULL DEFAULT 'betting' CHECK (phase IN ('betting', 'spinning', 'done')),
    number     smallint CHECK (number BETWEEN 0 AND 36),
    deadline   timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rl_rounds_table ON rl_rounds (table_id, id DESC);
CREATE TABLE rl_bets (
    round_id  bigint NOT NULL REFERENCES rl_rounds(id) ON DELETE CASCADE,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    seat      smallint NOT NULL,
    bets      jsonb NOT NULL,
    total     bigint NOT NULL CHECK (total > 0),
    payout    bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (round_id, player_id)
);
ALTER TABLE rl_tables ENABLE ROW LEVEL SECURITY;
ALTER TABLE rl_seats ENABLE ROW LEVEL SECURITY;
ALTER TABLE rl_rounds ENABLE ROW LEVEL SECURITY;
ALTER TABLE rl_bets ENABLE ROW LEVEL SECURITY;

-- moves the table's round on as far as the clock and the players allow (the caller holds the table's row lock)
CREATE FUNCTION rlt_tick(tid integer) RETURNS rl_rounds
LANGUAGE plpgsql AS $$
DECLARE r rl_rounds; b rl_bets; n integer; seated integer; ready integer; guard integer := 0; x jsonb; pay bigint; stake bigint; won boolean; lines jsonb;
        num integer; spot roulette_spots;
BEGIN
    DELETE FROM rl_seats WHERE table_id = tid AND seen_at < now() - make_interval(secs => setting_num('casino.rl_idle_secs', 30));
    LOOP
        guard := guard + 1; EXIT WHEN guard > 10;
        SELECT rr.* INTO r FROM rl_rounds rr JOIN rl_tables t ON t.round_id = rr.id WHERE t.id = tid;
        IF r.id IS NULL OR (r.phase = 'done' AND now() >= r.deadline) THEN
            INSERT INTO rl_rounds (table_id) VALUES (tid) RETURNING * INTO r;
            UPDATE rl_tables SET round_id = r.id WHERE id = tid;
            EXIT;
        ELSIF r.phase = 'betting' THEN
            SELECT count(*) INTO n FROM rl_bets WHERE round_id = r.id;
            SELECT count(*), count(*) FILTER (WHERE EXISTS (SELECT 1 FROM rl_bets x WHERE x.round_id = r.id AND x.player_id = s.player_id))
                INTO seated, ready FROM rl_seats s WHERE s.table_id = tid;
            EXIT WHEN n = 0 OR (ready < seated AND coalesce(now() < r.deadline, true));
            -- no more bets: the ball's number, and every bet settled now (shown once the ball has stopped)
            num := floor(random() * 37)::int;
            FOR b IN SELECT * FROM rl_bets WHERE round_id = r.id LOOP
                stake := 0; pay := 0; lines := '[]';
                FOR x IN SELECT * FROM jsonb_array_elements(b.bets) LOOP
                    SELECT * INTO spot FROM roulette_spots WHERE id = x->>'spot';
                    won := num = ANY (spot.numbers);
                    IF won THEN stake := stake + (x->>'amount')::bigint; pay := pay + (x->>'amount')::bigint * (spot.pays + 1); END IF;
                    lines := lines || (x || jsonb_build_object('win', won, 'payout', CASE WHEN won THEN (x->>'amount')::bigint * (spot.pays + 1) ELSE 0 END));
                END LOOP;
                PERFORM bj2_pay(b.player_id, stake, pay);
                UPDATE rl_bets SET bets = lines, payout = pay WHERE round_id = r.id AND player_id = b.player_id;
                INSERT INTO roulette_spins (player_id, bets, total, number, payout) VALUES (b.player_id, lines, b.total, num, pay);
            END LOOP;
            UPDATE rl_rounds SET phase = 'spinning', number = num, deadline = now() + make_interval(secs => setting_num('casino.rl_spin_secs', 11)) WHERE id = r.id;
        ELSIF r.phase = 'spinning' THEN
            EXIT WHEN now() < r.deadline;
            UPDATE rl_rounds SET phase = 'done', deadline = now() + make_interval(secs => setting_num('casino.rl_done_secs', 5)) WHERE id = r.id;
        ELSE
            EXIT;
        END IF;
    END LOOP;
    SELECT rr.* INTO r FROM rl_rounds rr JOIN rl_tables t ON t.round_id = rr.id WHERE t.id = tid;
    RETURN r;
END $$;

CREATE FUNCTION rlt_json(tid integer, player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE t rl_tables; r rl_rounds; myseat smallint; mine rl_bets; show boolean; plist jsonb;
BEGIN
    SELECT * INTO t FROM rl_tables WHERE id = tid;
    SELECT * INTO r FROM rl_rounds WHERE id = t.round_id;
    SELECT seat INTO myseat FROM rl_seats WHERE table_id = tid AND player_id = player;
    SELECT * INTO mine FROM rl_bets WHERE round_id = r.id AND player_id = player;
    show := r.phase IN ('spinning', 'done');
    SELECT coalesce(jsonb_agg(jsonb_build_object('seat', b.seat, 'name', p.username, 'you', b.player_id = player, 'total', b.total,
            'bets', CASE WHEN show THEN b.bets ELSE (SELECT coalesce(jsonb_agg(e - 'win' - 'payout'), '[]') FROM jsonb_array_elements(b.bets) e) END,
            'payout', CASE WHEN show THEN b.payout ELSE 0 END) ORDER BY b.seat), '[]')
        INTO plist FROM rl_bets b JOIN players p ON p.id = b.player_id WHERE b.round_id = r.id;
    RETURN jsonb_build_object(
        'table', jsonb_build_object('id', t.id, 'name', t.name, 'seats', setting_num('casino.rl_seats', 6)::int),
        'seat', myseat, 'cash', (SELECT p.cash FROM players p WHERE p.id = player),
        'seats', (SELECT coalesce(jsonb_agg(jsonb_build_object('seat', s.seat, 'name', p.username, 'you', s.player_id = player) ORDER BY s.seat), '[]')
                  FROM rl_seats s JOIN players p ON p.id = s.player_id WHERE s.table_id = tid),
        'round', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('id', r.id, 'phase', r.phase,
            'left', CASE WHEN r.deadline IS NULL THEN NULL ELSE greatest(0, round(extract(epoch FROM r.deadline - now())::numeric, 1)) END,
            'number', CASE WHEN show THEN r.number END, 'players', plist) END,
        'can', jsonb_build_object('bet', r.phase = 'betting' AND myseat IS NOT NULL AND mine.player_id IS NULL, 'unbet', r.phase = 'betting' AND mine.player_id IS NOT NULL),
        'history', (SELECT coalesce(jsonb_agg(number ORDER BY id DESC), '[]') FROM (SELECT id, number FROM rl_rounds WHERE table_id = tid AND phase IN ('spinning', 'done')
                    AND NOT (id = r.id AND r.phase = 'spinning') ORDER BY id DESC LIMIT 12) h),
        'limits', jsonb_build_object('min', t.min_bet, 'spot', t.max_spot, 'total', t.max_total));
END $$;

CREATE FUNCTION rlt_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'state'); tid integer; t rl_tables; r rl_rounds; s rl_seats; b rl_bets; out jsonb; free smallint;
        seats integer := setting_num('casino.rl_seats', 6)::int; x jsonb; spot roulette_spots; amt bigint; total bigint := 0; lines jsonb := '[]'; seen text[] := '{}';
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('rlt:' || player, setting_num('limits.casino_table_per_minute', 300)::int);
    IF act = 'tables' THEN
        FOR t IN SELECT * FROM rl_tables ORDER BY id FOR UPDATE LOOP PERFORM rlt_tick(t.id); END LOOP;
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', x2.id, 'name', x2.name, 'min', x2.min_bet, 'max', x2.max_total, 'seats', seats,
                'players', (SELECT coalesce(jsonb_agg(p.username ORDER BY s2.seat), '[]') FROM rl_seats s2 JOIN players p ON p.id = s2.player_id WHERE s2.table_id = x2.id)) ORDER BY x2.id), '[]')
            INTO out FROM rl_tables x2;
        RETURN jsonb_build_object('tables', out, 'seat', (SELECT jsonb_build_object('table', table_id, 'seat', seat) FROM rl_seats WHERE player_id = player));
    END IF;
    IF act = 'leave' THEN DELETE FROM rl_seats WHERE player_id = player; RETURN jsonb_build_object('ok', true); END IF;
    IF act = 'join' THEN
        BEGIN tid := (body->>'table')::int; EXCEPTION WHEN OTHERS THEN tid := NULL; END;
        SELECT * INTO t FROM rl_tables WHERE id = tid FOR UPDATE;
        IF t.id IS NULL THEN PERFORM api_fail(404, 'no such table'); END IF;
        PERFORM rlt_tick(tid);
        IF NOT EXISTS (SELECT 1 FROM rl_seats WHERE table_id = tid AND player_id = player) THEN
            DELETE FROM rl_seats WHERE player_id = player;
            SELECT min(g)::smallint INTO free FROM generate_series(1, seats) g WHERE g NOT IN (SELECT seat FROM rl_seats WHERE table_id = tid);
            IF free IS NULL THEN PERFORM api_fail(409, 'that table is full'); END IF;
            INSERT INTO rl_seats (table_id, seat, player_id) VALUES (tid, free, player);
        END IF;
        RETURN rlt_json(tid, player);
    END IF;
    SELECT * INTO s FROM rl_seats WHERE player_id = player;
    tid := coalesce(s.table_id, CASE WHEN act = 'state' THEN (body->>'table')::int END);
    SELECT * INTO t FROM rl_tables WHERE id = tid FOR UPDATE;
    IF t.id IS NULL THEN PERFORM api_fail(409, 'sit at a table first'); END IF;
    IF s.table_id IS NOT NULL THEN UPDATE rl_seats SET seen_at = now() WHERE player_id = player; END IF;
    r := rlt_tick(tid);
    IF act = 'state' THEN RETURN rlt_json(tid, player); END IF;
    IF s.table_id IS NULL THEN PERFORM api_fail(409, 'sit at a table first'); END IF;
    SELECT * INTO b FROM rl_bets WHERE round_id = r.id AND player_id = player FOR UPDATE;
    IF act = 'unbet' THEN
        IF r.phase <> 'betting' OR b.player_id IS NULL THEN PERFORM api_fail(409, 'no bets to take back now'); END IF;
        PERFORM street_pay(player, b.total, 'casino_stake');
        DELETE FROM rl_bets WHERE round_id = r.id AND player_id = player;
        RETURN rlt_json(tid, player);
    END IF;
    IF act <> 'bet' THEN PERFORM api_fail(400, 'bet or unbet?'); END IF;
    IF r.phase <> 'betting' THEN PERFORM api_fail(409, 'no more bets: wait for the next spin'); END IF;
    IF b.player_id IS NOT NULL THEN PERFORM api_fail(409, 'your bets are down already'); END IF;
    IF jsonb_typeof(body->'bets') <> 'array' OR jsonb_array_length(body->'bets') = 0 THEN PERFORM api_fail(400, 'put a chip on the table first'); END IF;
    IF jsonb_array_length(body->'bets') > 160 THEN PERFORM api_fail(400, 'too many bets'); END IF;
    FOR x IN SELECT * FROM jsonb_array_elements(body->'bets') LOOP
        SELECT * INTO spot FROM roulette_spots WHERE id = x->>'spot';
        IF spot.id IS NULL THEN PERFORM api_fail(400, 'no such place on the table'); END IF;
        IF spot.id = ANY (seen) THEN PERFORM api_fail(400, 'one stack per place'); END IF;
        seen := seen || spot.id;
        BEGIN amt := (x->>'amount')::bigint; EXCEPTION WHEN OTHERS THEN amt := NULL; END;
        IF amt IS NULL OR amt < t.min_bet OR amt > t.max_spot THEN PERFORM api_fail(400, format('a bet on one place here goes from $%s to $%s', t.min_bet, t.max_spot)); END IF;
        total := total + amt;
        lines := lines || jsonb_build_object('spot', spot.id, 'amount', amt);
    END LOOP;
    IF total > t.max_total THEN PERFORM api_fail(400, format('at most $%s a spin at this table', t.max_total)); END IF;
    IF street_pay(player, -total, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for those bets'); END IF;
    INSERT INTO rl_bets (round_id, player_id, seat, bets, total) VALUES (r.id, player, s.seat, lines, total);
    IF r.deadline IS NULL THEN UPDATE rl_rounds SET deadline = now() + make_interval(secs => setting_num('casino.rl_bet_secs', 15)) WHERE id = r.id; END IF;
    PERFORM rlt_tick(tid);
    RETURN rlt_json(tid, player);
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_100;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/rltable' THEN
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        RETURN rlt_request(player, coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_100(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION rlt_tick(integer), rlt_json(integer, bigint), rlt_request(bigint, jsonb), empire_request(bigint, text, text, jsonb),
    empire_request_100(bigint, text, text, jsonb) FROM PUBLIC;
