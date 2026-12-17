-- 100: roulette (owner, 2026-12-17: "do roulette now, make sure everything casino related is in casino"), with the
-- owner's roulette pack (client/art/casino/roulette). European single zero: 37 pockets, the server spins.
-- * roulette_spots: every place a chip can go on the layout (the pack's 157 targets, spots/zones.json) with the numbers
--   it covers and what it pays: straight 35:1, split 17:1, street and the 0-1-2 / 0-2-3 trios 11:1, corner and the
--   first four 8:1, six line 5:1, column and dozen 2:1, red/black, odd/even, 1-18/19-36 1:1.
-- * POST /api/empire/roulette {action}: state (the last spins and the limits); spin {bets: [{spot, amount}]}.
--   One spin is one request: the stakes come out, the ball lands, the winnings go back, all at once; the page then
--   plays it out. Limits: roulette.min_bet a chip, roulette.max_spot on one spot, roulette.max_total a spin.
-- Money as at the blackjack tables: stakes out ("casino_bet"), the stake of a winning bet back ("casino_stake", not
-- earnings), the winnings on top ("casino_win").

INSERT INTO settings (key, value) VALUES
    ('roulette.min_bet', '5'),
    ('roulette.max_spot', '5000'),
    ('roulette.max_total', '10000'),
    ('roulette.history', '12')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE roulette_spots (
    id      text PRIMARY KEY,
    kind    text NOT NULL,
    numbers smallint[] NOT NULL,
    pays    integer NOT NULL CHECK (pays > 0)
);
INSERT INTO roulette_spots (id, kind, numbers, pays) VALUES
    ('trio-0-2-3', 'trio', '{0,2,3}', 11),
    ('corner-2-3-5-6', 'corner', '{2,3,5,6}', 8),
    ('corner-5-6-8-9', 'corner', '{5,6,8,9}', 8),
    ('corner-8-9-11-12', 'corner', '{8,9,11,12}', 8),
    ('corner-11-12-14-15', 'corner', '{11,12,14,15}', 8),
    ('corner-14-15-17-18', 'corner', '{14,15,17,18}', 8),
    ('corner-17-18-20-21', 'corner', '{17,18,20,21}', 8),
    ('corner-20-21-23-24', 'corner', '{20,21,23,24}', 8),
    ('corner-23-24-26-27', 'corner', '{23,24,26,27}', 8),
    ('corner-26-27-29-30', 'corner', '{26,27,29,30}', 8),
    ('corner-29-30-32-33', 'corner', '{29,30,32,33}', 8),
    ('corner-32-33-35-36', 'corner', '{32,33,35,36}', 8),
    ('trio-0-1-2', 'trio', '{0,1,2}', 11),
    ('corner-1-2-4-5', 'corner', '{1,2,4,5}', 8),
    ('corner-4-5-7-8', 'corner', '{4,5,7,8}', 8),
    ('corner-7-8-10-11', 'corner', '{7,8,10,11}', 8),
    ('corner-10-11-13-14', 'corner', '{10,11,13,14}', 8),
    ('corner-13-14-16-17', 'corner', '{13,14,16,17}', 8),
    ('corner-16-17-19-20', 'corner', '{16,17,19,20}', 8),
    ('corner-19-20-22-23', 'corner', '{19,20,22,23}', 8),
    ('corner-22-23-25-26', 'corner', '{22,23,25,26}', 8),
    ('corner-25-26-28-29', 'corner', '{25,26,28,29}', 8),
    ('corner-28-29-31-32', 'corner', '{28,29,31,32}', 8),
    ('corner-31-32-34-35', 'corner', '{31,32,34,35}', 8),
    ('first-four-0-1-2-3', 'first-four', '{0,1,2,3}', 8),
    ('six-line-1-2-3-4-5-6', 'six-line', '{1,2,3,4,5,6}', 5),
    ('six-line-4-5-6-7-8-9', 'six-line', '{4,5,6,7,8,9}', 5),
    ('six-line-7-8-9-10-11-12', 'six-line', '{7,8,9,10,11,12}', 5),
    ('six-line-10-11-12-13-14-15', 'six-line', '{10,11,12,13,14,15}', 5),
    ('six-line-13-14-15-16-17-18', 'six-line', '{13,14,15,16,17,18}', 5),
    ('six-line-16-17-18-19-20-21', 'six-line', '{16,17,18,19,20,21}', 5),
    ('six-line-19-20-21-22-23-24', 'six-line', '{19,20,21,22,23,24}', 5),
    ('six-line-22-23-24-25-26-27', 'six-line', '{22,23,24,25,26,27}', 5),
    ('six-line-25-26-27-28-29-30', 'six-line', '{25,26,27,28,29,30}', 5),
    ('six-line-28-29-30-31-32-33', 'six-line', '{28,29,30,31,32,33}', 5),
    ('six-line-31-32-33-34-35-36', 'six-line', '{31,32,33,34,35,36}', 5),
    ('split-0-3', 'split', '{0,3}', 17),
    ('split-3-6', 'split', '{3,6}', 17),
    ('split-6-9', 'split', '{6,9}', 17),
    ('split-9-12', 'split', '{9,12}', 17),
    ('split-12-15', 'split', '{12,15}', 17),
    ('split-15-18', 'split', '{15,18}', 17),
    ('split-18-21', 'split', '{18,21}', 17),
    ('split-21-24', 'split', '{21,24}', 17),
    ('split-24-27', 'split', '{24,27}', 17),
    ('split-27-30', 'split', '{27,30}', 17),
    ('split-30-33', 'split', '{30,33}', 17),
    ('split-33-36', 'split', '{33,36}', 17),
    ('split-2-3', 'split', '{2,3}', 17),
    ('split-5-6', 'split', '{5,6}', 17),
    ('split-8-9', 'split', '{8,9}', 17),
    ('split-11-12', 'split', '{11,12}', 17),
    ('split-14-15', 'split', '{14,15}', 17),
    ('split-17-18', 'split', '{17,18}', 17),
    ('split-20-21', 'split', '{20,21}', 17),
    ('split-23-24', 'split', '{23,24}', 17),
    ('split-26-27', 'split', '{26,27}', 17),
    ('split-29-30', 'split', '{29,30}', 17),
    ('split-32-33', 'split', '{32,33}', 17),
    ('split-35-36', 'split', '{35,36}', 17),
    ('split-0-2', 'split', '{0,2}', 17),
    ('split-2-5', 'split', '{2,5}', 17),
    ('split-5-8', 'split', '{5,8}', 17),
    ('split-8-11', 'split', '{8,11}', 17),
    ('split-11-14', 'split', '{11,14}', 17),
    ('split-14-17', 'split', '{14,17}', 17),
    ('split-17-20', 'split', '{17,20}', 17),
    ('split-20-23', 'split', '{20,23}', 17),
    ('split-23-26', 'split', '{23,26}', 17),
    ('split-26-29', 'split', '{26,29}', 17),
    ('split-29-32', 'split', '{29,32}', 17),
    ('split-32-35', 'split', '{32,35}', 17),
    ('split-1-2', 'split', '{1,2}', 17),
    ('split-4-5', 'split', '{4,5}', 17),
    ('split-7-8', 'split', '{7,8}', 17),
    ('split-10-11', 'split', '{10,11}', 17),
    ('split-13-14', 'split', '{13,14}', 17),
    ('split-16-17', 'split', '{16,17}', 17),
    ('split-19-20', 'split', '{19,20}', 17),
    ('split-22-23', 'split', '{22,23}', 17),
    ('split-25-26', 'split', '{25,26}', 17),
    ('split-28-29', 'split', '{28,29}', 17),
    ('split-31-32', 'split', '{31,32}', 17),
    ('split-34-35', 'split', '{34,35}', 17),
    ('split-0-1', 'split', '{0,1}', 17),
    ('split-1-4', 'split', '{1,4}', 17),
    ('split-4-7', 'split', '{4,7}', 17),
    ('split-7-10', 'split', '{7,10}', 17),
    ('split-10-13', 'split', '{10,13}', 17),
    ('split-13-16', 'split', '{13,16}', 17),
    ('split-16-19', 'split', '{16,19}', 17),
    ('split-19-22', 'split', '{19,22}', 17),
    ('split-22-25', 'split', '{22,25}', 17),
    ('split-25-28', 'split', '{25,28}', 17),
    ('split-28-31', 'split', '{28,31}', 17),
    ('split-31-34', 'split', '{31,34}', 17),
    ('street-1-2-3', 'street', '{1,2,3}', 11),
    ('street-4-5-6', 'street', '{4,5,6}', 11),
    ('street-7-8-9', 'street', '{7,8,9}', 11),
    ('street-10-11-12', 'street', '{10,11,12}', 11),
    ('street-13-14-15', 'street', '{13,14,15}', 11),
    ('street-16-17-18', 'street', '{16,17,18}', 11),
    ('street-19-20-21', 'street', '{19,20,21}', 11),
    ('street-22-23-24', 'street', '{22,23,24}', 11),
    ('street-25-26-27', 'street', '{25,26,27}', 11),
    ('street-28-29-30', 'street', '{28,29,30}', 11),
    ('street-31-32-33', 'street', '{31,32,33}', 11),
    ('street-34-35-36', 'street', '{34,35,36}', 11),
    ('n3', 'straight', '{3}', 35),
    ('n6', 'straight', '{6}', 35),
    ('n9', 'straight', '{9}', 35),
    ('n12', 'straight', '{12}', 35),
    ('n15', 'straight', '{15}', 35),
    ('n18', 'straight', '{18}', 35),
    ('n21', 'straight', '{21}', 35),
    ('n24', 'straight', '{24}', 35),
    ('n27', 'straight', '{27}', 35),
    ('n30', 'straight', '{30}', 35),
    ('n33', 'straight', '{33}', 35),
    ('n36', 'straight', '{36}', 35),
    ('column-3', 'column', '{3,6,9,12,15,18,21,24,27,30,33,36}', 2),
    ('n0', 'straight', '{0}', 35),
    ('n2', 'straight', '{2}', 35),
    ('n5', 'straight', '{5}', 35),
    ('n8', 'straight', '{8}', 35),
    ('n11', 'straight', '{11}', 35),
    ('n14', 'straight', '{14}', 35),
    ('n17', 'straight', '{17}', 35),
    ('n20', 'straight', '{20}', 35),
    ('n23', 'straight', '{23}', 35),
    ('n26', 'straight', '{26}', 35),
    ('n29', 'straight', '{29}', 35),
    ('n32', 'straight', '{32}', 35),
    ('n35', 'straight', '{35}', 35),
    ('column-2', 'column', '{2,5,8,11,14,17,20,23,26,29,32,35}', 2),
    ('n1', 'straight', '{1}', 35),
    ('n4', 'straight', '{4}', 35),
    ('n7', 'straight', '{7}', 35),
    ('n10', 'straight', '{10}', 35),
    ('n13', 'straight', '{13}', 35),
    ('n16', 'straight', '{16}', 35),
    ('n19', 'straight', '{19}', 35),
    ('n22', 'straight', '{22}', 35),
    ('n25', 'straight', '{25}', 35),
    ('n28', 'straight', '{28}', 35),
    ('n31', 'straight', '{31}', 35),
    ('n34', 'straight', '{34}', 35),
    ('column-1', 'column', '{1,4,7,10,13,16,19,22,25,28,31,34}', 2),
    ('dozen-1', 'dozen', '{1,2,3,4,5,6,7,8,9,10,11,12}', 2),
    ('dozen-2', 'dozen', '{13,14,15,16,17,18,19,20,21,22,23,24}', 2),
    ('dozen-3', 'dozen', '{25,26,27,28,29,30,31,32,33,34,35,36}', 2),
    ('low', 'even-money', '{1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18}', 1),
    ('even', 'even-money', '{2,4,6,8,10,12,14,16,18,20,22,24,26,28,30,32,34,36}', 1),
    ('red', 'even-money', '{1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36}', 1),
    ('black', 'even-money', '{2,4,6,8,10,11,13,15,17,20,22,24,26,28,29,31,33,35}', 1),
    ('odd', 'even-money', '{1,3,5,7,9,11,13,15,17,19,21,23,25,27,29,31,33,35}', 1),
    ('high', 'even-money', '{19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36}', 1);

CREATE TABLE roulette_spins (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    bets       jsonb NOT NULL,
    total      bigint NOT NULL CHECK (total > 0),
    number     smallint NOT NULL CHECK (number BETWEEN 0 AND 36),
    payout     bigint NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX roulette_spins_player ON roulette_spins (player_id, id DESC);
ALTER TABLE roulette_spots ENABLE ROW LEVEL SECURITY;
ALTER TABLE roulette_spins ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION rl_color(n integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN n = 0 THEN 'green' WHEN n = ANY (ARRAY[1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]) THEN 'red' ELSE 'black' END $$;

CREATE FUNCTION rl_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'cash', (SELECT p.cash FROM players p WHERE p.id = player),
        'history', (SELECT coalesce(jsonb_agg(number ORDER BY id DESC), '[]') FROM (SELECT id, number FROM roulette_spins WHERE player_id = player
                    ORDER BY id DESC LIMIT setting_num('roulette.history', 12)::int) h),
        'limits', jsonb_build_object('min', setting_num('roulette.min_bet', 5)::bigint, 'spot', setting_num('roulette.max_spot', 5000)::bigint,
                                     'total', setting_num('roulette.max_total', 10000)::bigint)) $$;

CREATE FUNCTION rl_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', 'state'); b jsonb; spot roulette_spots; amt bigint; total bigint := 0; n integer;
        lines jsonb := '[]'; stake bigint := 0; pay bigint := 0; won boolean; seen text[] := '{}';
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
    IF act = 'state' THEN RETURN rl_json(player); END IF;
    IF act <> 'spin' THEN PERFORM api_fail(400, 'state or spin?'); END IF;
    IF jsonb_typeof(body->'bets') <> 'array' OR jsonb_array_length(body->'bets') = 0 THEN PERFORM api_fail(400, 'put a chip on the table first'); END IF;
    IF jsonb_array_length(body->'bets') > 160 THEN PERFORM api_fail(400, 'too many bets'); END IF;
    n := floor(random() * 37)::int;
    FOR b IN SELECT * FROM jsonb_array_elements(body->'bets') LOOP
        SELECT * INTO spot FROM roulette_spots WHERE id = b->>'spot';
        IF spot.id IS NULL THEN PERFORM api_fail(400, 'no such place on the table'); END IF;
        IF spot.id = ANY (seen) THEN PERFORM api_fail(400, 'one stack per place'); END IF;
        seen := seen || spot.id;
        BEGIN amt := (b->>'amount')::bigint; EXCEPTION WHEN OTHERS THEN amt := NULL; END;
        IF amt IS NULL OR amt < setting_num('roulette.min_bet', 5) OR amt > setting_num('roulette.max_spot', 5000) THEN
            PERFORM api_fail(400, format('a bet on one place goes from $%s to $%s', setting_num('roulette.min_bet', 5)::bigint, setting_num('roulette.max_spot', 5000)::bigint));
        END IF;
        total := total + amt;
        won := n = ANY (spot.numbers);
        IF won THEN stake := stake + amt; pay := pay + amt * (spot.pays + 1); END IF;
        lines := lines || jsonb_build_object('spot', spot.id, 'amount', amt, 'win', won, 'payout', CASE WHEN won THEN amt * (spot.pays + 1) ELSE 0 END);
    END LOOP;
    IF total > setting_num('roulette.max_total', 10000) THEN PERFORM api_fail(400, format('at most $%s a spin', setting_num('roulette.max_total', 10000)::bigint)); END IF;
    IF street_pay(player, -total, 'casino_bet') IS NULL THEN PERFORM api_fail(409, 'not enough cash on you for those bets'); END IF;
    PERFORM bj2_pay(player, stake, pay);
    INSERT INTO roulette_spins (player_id, bets, total, number, payout) VALUES (player, lines, total, n, pay);
    RETURN rl_json(player) || jsonb_build_object('spin', jsonb_build_object('number', n, 'color', rl_color(n), 'bets', lines, 'total', total, 'payout', pay));
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_099;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/roulette' THEN
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        RETURN rl_request(player, coalesce(body, '{}'::jsonb));
    END IF;
    RETURN empire_request_099(player, method, path, body);
END $$;

REVOKE EXECUTE ON FUNCTION rl_color(integer), rl_json(bigint), rl_request(bigint, jsonb), empire_request(bigint, text, text, jsonb),
    empire_request_099(bigint, text, text, jsonb) FROM PUBLIC;
