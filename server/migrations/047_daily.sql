-- 047: daily rewards and the daily spin.
--
-- Daily reward: one claim per UTC day. Claims in a row build a streak that walks a ladder of rewards (daily_rewards,
-- a cycle of N days); every completed cycle adds a bonus (capped). Missing up to daily.grace_days days keeps the streak.
-- Daily spin: one free spin per UTC day, plus spins banked from the ladder or the wheel itself, plus a few bought
-- spins per day (a money sink). The server picks the prize (weighted, spin_prizes); the client only animates to it.
-- Cash prizes scale with level and the price index, so they stay meaningful without printing money for veterans
-- faster than everything else grows. All numbers are settings or content rows (content/empire/daily.json).

INSERT INTO settings (key, value) VALUES
    ('daily.grace_days', '1'),           -- days you can miss and keep your streak
    ('daily.level_scale', '0.15'),       -- cash rewards x (1 + level * this) x price index
    ('daily.cycle_bonus', '0.1'),        -- each full cycle claimed adds this much to ladder rewards ...
    ('daily.cycle_bonus_max', '0.5'),    -- ... up to this
    ('daily.spin_bank_max', '5'),        -- banked bonus spins at most
    ('daily.spin_cost', '2500'),         -- a bought spin, x price index x (1 + level * level_scale)
    ('daily.spin_cost_growth', '2'),     -- each further bought spin the same day costs this much more
    ('daily.buy_per_day', '3'),          -- bought spins per day at most
    ('daily.research_cash_hour', '400')  -- a research prize with nothing being researched pays this per hour (scaled)
ON CONFLICT (key) DO NOTHING;

CREATE TABLE daily_rewards (
    day         integer PRIMARY KEY CHECK (day >= 1),  -- day in the cycle
    label       text NOT NULL,
    cash        bigint NOT NULL DEFAULT 0,             -- before scaling
    xp          integer NOT NULL DEFAULT 0,
    energy      integer NOT NULL DEFAULT 0,
    spins       integer NOT NULL DEFAULT 0,
    goods       jsonb NOT NULL DEFAULT '{}',           -- {good: qty}
    collectible integer NOT NULL DEFAULT 0             -- 0: none, else the tier of a random collectible
);
CREATE TABLE spin_prizes (
    code    text PRIMARY KEY,
    label   text NOT NULL,
    kind    text NOT NULL CHECK (kind IN ('cash', 'xp', 'energy', 'spins', 'goods', 'collectible', 'research', 'jackpot')),
    amount  double precision NOT NULL,                 -- cash before scaling; xp; energy; spins; goods qty; collectible tier; research hours
    good    text REFERENCES goods(code),               -- goods: this one (NULL: a random legal good)
    weight  double precision NOT NULL CHECK (weight >= 0),
    color   text NOT NULL DEFAULT '#888888',
    sort    integer NOT NULL DEFAULT 100
);
CREATE TABLE player_daily (
    player_id    bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    streak       integer NOT NULL DEFAULT 0,
    best         integer NOT NULL DEFAULT 0,
    claims       integer NOT NULL DEFAULT 0,
    last_claim   date,
    free_spin_on date,                                 -- the day the free spin was used
    spins        integer NOT NULL DEFAULT 0 CHECK (spins >= 0),  -- banked bonus spins
    bought_on    date,
    bought       integer NOT NULL DEFAULT 0,
    spins_total  integer NOT NULL DEFAULT 0,
    last_prize   jsonb
);
CREATE TABLE spin_log (
    id        bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    prize     text NOT NULL,
    source    text NOT NULL CHECK (source IN ('free', 'bonus', 'bought')),
    paid      bigint NOT NULL DEFAULT 0,
    value     jsonb NOT NULL,
    at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX spin_log_player ON spin_log (player_id, at DESC);
ALTER TABLE daily_rewards ENABLE ROW LEVEL SECURITY;
ALTER TABLE spin_prizes ENABLE ROW LEVEL SECURITY;
ALTER TABLE player_daily ENABLE ROW LEVEL SECURITY;
ALTER TABLE spin_log ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION emp_today() RETURNS date LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'UTC')::date $$;

CREATE FUNCTION emp_daily_row(player bigint) RETURNS player_daily
LANGUAGE plpgsql AS $$
DECLARE d player_daily;
BEGIN
    INSERT INTO player_daily (player_id) VALUES (player) ON CONFLICT DO NOTHING;
    SELECT * INTO d FROM player_daily WHERE player_id = player FOR UPDATE;
    RETURN d;
END $$;

-- cash rewards scale with level and the price index
CREATE FUNCTION emp_daily_scale(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT (1 + coalesce((SELECT level FROM players WHERE id = player), 1) * setting_num('daily.level_scale', 0.15)) * emp_index()
$$;

CREATE FUNCTION emp_daily_cycle() RETURNS integer LANGUAGE sql STABLE AS $$ SELECT greatest(1, coalesce((SELECT max(day) FROM daily_rewards), 1)) $$;

-- the streak a claim today would make (or the current one if already claimed today)
CREATE FUNCTION emp_daily_next_streak(d player_daily) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN d.last_claim IS NULL THEN 1
                WHEN d.last_claim = emp_today() THEN d.streak
                WHEN d.last_claim >= emp_today() - 1 - setting_num('daily.grace_days', 1)::int THEN d.streak + 1
                ELSE 1 END
$$;

CREATE FUNCTION emp_daily_bonus(streak integer) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('daily.cycle_bonus_max', 0.5), greatest(0, (streak - 1) / emp_daily_cycle()) * setting_num('daily.cycle_bonus', 0.1))
$$;

CREATE FUNCTION emp_daily_spin_cost(player bigint, d player_daily) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT ceil(setting_num('daily.spin_cost', 2500) * emp_daily_scale(player)
                * power(setting_num('daily.spin_cost_growth', 2), CASE WHEN d.bought_on = emp_today() THEN d.bought ELSE 0 END))::bigint
$$;

-- what a ladder day pays this player (scaled), for the view and the claim
CREATE FUNCTION emp_daily_reward_json(player bigint, r daily_rewards, bonus double precision) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('day', r.day, 'label', r.label,
        'cash', ceil(r.cash * emp_daily_scale(player) * (1 + bonus))::bigint,
        'xp', ceil(r.xp * (1 + bonus))::int, 'energy', r.energy, 'spins', r.spins,
        'goods', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'qty', (r.goods->>g.code)::float8)), '[]')
                  FROM goods g WHERE r.goods ? g.code),
        'collectible', r.collectible)
$$;

-- the little summary the overview carries (a badge in the UI)
CREATE FUNCTION emp_daily_badge(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE d player_daily;
BEGIN
    SELECT * INTO d FROM player_daily WHERE player_id = player;   -- all NULL for someone who never opened it
    RETURN jsonb_build_object(
        'canClaim', d.last_claim IS DISTINCT FROM emp_today(),
        'freeSpin', d.free_spin_on IS DISTINCT FROM emp_today(),
        'spins', coalesce(d.spins, 0) + CASE WHEN d.free_spin_on IS DISTINCT FROM emp_today() THEN 1 ELSE 0 END,
        'streak', CASE WHEN d.last_claim >= emp_today() - 1 - setting_num('daily.grace_days', 1)::int THEN d.streak ELSE 0 END);
END $$;

CREATE FUNCTION emp_daily_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE d player_daily := emp_daily_row(player); nxt integer; cyc integer := emp_daily_cycle(); bonus double precision;
        today_day integer; claimed boolean; total double precision;
BEGIN
    claimed := coalesce(d.last_claim = emp_today(), false);
    nxt := emp_daily_next_streak(d);
    bonus := emp_daily_bonus(nxt);
    today_day := ((nxt - 1) % cyc) + 1;
    SELECT sum(weight) INTO total FROM spin_prizes WHERE weight > 0;
    RETURN jsonb_build_object(
        'today', emp_today(), 'resetAt', (emp_today() + 1)::timestamp AT TIME ZONE 'UTC',
        'claimed', claimed, 'canClaim', NOT claimed,
        'streak', CASE WHEN claimed THEN d.streak WHEN nxt > 1 THEN d.streak ELSE 0 END,
        'nextStreak', nxt, 'best', d.best, 'claims', d.claims, 'graceDays', setting_num('daily.grace_days', 1),
        'cycle', cyc, 'day', today_day, 'bonus', round(bonus::numeric, 2),
        'ladder', (SELECT coalesce(jsonb_agg(emp_daily_reward_json(player, r, bonus)
                        || jsonb_build_object('done', r.day < today_day OR (claimed AND r.day = today_day), 'today', r.day = today_day)
                        ORDER BY r.day), '[]') FROM daily_rewards r),
        'spin', jsonb_build_object(
            'free', d.free_spin_on IS DISTINCT FROM emp_today(),
            'banked', d.spins, 'bankMax', setting_num('daily.spin_bank_max', 5),
            'bought', CASE WHEN d.bought_on = emp_today() THEN d.bought ELSE 0 END,
            'buyMax', setting_num('daily.buy_per_day', 3),
            'cost', emp_daily_spin_cost(player, d),
            'total', d.spins_total, 'last', d.last_prize,
            'prizes', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', p.code, 'label', p.label, 'kind', p.kind, 'color', p.color,
                            'chance', round((p.weight / nullif(total, 0))::numeric, 4),
                            'value', CASE WHEN p.kind IN ('cash', 'jackpot') THEN ceil(p.amount * emp_daily_scale(player)) ELSE p.amount END)
                        ORDER BY p.sort, p.code), '[]') FROM spin_prizes p WHERE p.weight > 0)));
END $$;

-- give a reward bundle; returns the text pieces of what was given
CREATE FUNCTION emp_daily_give(player bigint, cash bigint, xp integer, energy integer, spins integer, goods jsonb, coll integer, cat text)
RETURNS text[]
LANGUAGE plpgsql AS $$
DECLARE out text[] := '{}'; leftover bigint; g text; q double precision; got double precision; c text; d player_daily; room integer;
BEGIN
    IF cash > 0 THEN PERFORM emp_credit_cash(player, cash, cat); out := out || emp_usd(cash); END IF;
    IF xp > 0 THEN PERFORM api_add_xp(player, xp); out := out || format('%s XP', xp); END IF;
    IF energy > 0 THEN
        UPDATE players SET energy = least(100, energy_now(player) + emp_daily_give.energy), energy_at = now() WHERE id = player;
        out := out || format('%s energy', energy);
    END IF;
    IF spins > 0 THEN
        SELECT * INTO d FROM player_daily WHERE player_id = player;
        room := greatest(0, setting_num('daily.spin_bank_max', 5)::int - d.spins);
        IF room > 0 THEN
            UPDATE player_daily SET spins = player_daily.spins + least(room, emp_daily_give.spins) WHERE player_id = player;
            out := out || format('%s bonus spin%s', least(room, spins), CASE WHEN least(room, spins) > 1 THEN 's' ELSE '' END);
        ELSE
            out := out || 'no room for more spins'::text;
        END IF;
    END IF;
    FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(coalesce(goods, '{}')) LOOP
        got := emp_goods_put(player, g, q);
        IF got > 0 THEN out := out || format('%s %s', round(got::numeric, 1), (SELECT name FROM goods WHERE code = g)); END IF;
        IF got < q THEN
            -- no room: the rest is paid out at the market's base price instead of being lost
            leftover := ceil((q - got) * (SELECT base_price FROM goods WHERE code = g) * emp_index());
            PERFORM emp_credit_cash(player, leftover, cat);
            out := out || format('%s for the %s that did not fit', emp_usd(leftover), (SELECT lower(name) FROM goods WHERE code = g));
        END IF;
    END LOOP;
    IF coll > 0 THEN
        c := emp_collect_drop(player, coll);
        IF c IS NOT NULL THEN out := out || ('found ' || c)::text; END IF;
    END IF;
    RETURN out;
END $$;

CREATE FUNCTION emp_daily_claim(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE d player_daily := emp_daily_row(player); nxt integer; r daily_rewards; bonus double precision; rw jsonb; got text[];
BEGIN
    IF d.last_claim = emp_today() THEN
        PERFORM api_fail(409, format('you already claimed today: come back in %s',
            to_char(((emp_today() + 1)::timestamp AT TIME ZONE 'UTC') - now(), 'FMHH24"h" FMMI"m"')));
    END IF;
    nxt := emp_daily_next_streak(d);
    bonus := emp_daily_bonus(nxt);
    SELECT * INTO r FROM daily_rewards WHERE day = ((nxt - 1) % emp_daily_cycle()) + 1;
    IF r.day IS NULL THEN PERFORM api_fail(503, 'daily rewards are not set up'); END IF;
    rw := emp_daily_reward_json(player, r, bonus);
    UPDATE player_daily SET streak = nxt, best = greatest(best, nxt), claims = claims + 1, last_claim = emp_today() WHERE player_id = player;
    got := emp_daily_give(player, (rw->>'cash')::bigint, (rw->>'xp')::int, r.energy, r.spins, r.goods, r.collectible, 'daily');
    PERFORM emp_track(player, 'daily_claims', 1);
    INSERT INTO emp_audit (player_id, action, detail) VALUES (player, 'daily.claim', jsonb_build_object('streak', nxt, 'day', r.day, 'reward', rw));
    RETURN emp_daily_view(player) || jsonb_build_object('claimedReward', rw,
        'line', format('Day %s%s: %s.', r.day, CASE WHEN nxt > 1 THEN format(' (streak %s)', nxt) ELSE '' END, array_to_string(got, ', ')));
END $$;

CREATE FUNCTION emp_daily_spin(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE d player_daily := emp_daily_row(player); p spin_prizes; src text; paid bigint := 0; got text[]; val jsonb;
        amount double precision; g text; lvl integer; ra research_active; n research_nodes; idx integer;
BEGIN
    IF d.free_spin_on IS DISTINCT FROM emp_today() THEN
        src := 'free';
        UPDATE player_daily SET free_spin_on = emp_today() WHERE player_id = player;
    ELSIF d.spins > 0 THEN
        src := 'bonus';
        UPDATE player_daily SET spins = player_daily.spins - 1 WHERE player_id = player;
    ELSIF coalesce((body->>'buy')::boolean, false) THEN
        IF d.bought_on = emp_today() AND d.bought >= setting_num('daily.buy_per_day', 3) THEN
            PERFORM api_fail(409, 'no more spins today: come back tomorrow');
        END IF;
        src := 'bought';
        paid := emp_daily_spin_cost(player, d);
        PERFORM emp_pay(player, paid, 'daily_spin');
        UPDATE player_daily SET bought = CASE WHEN bought_on = emp_today() THEN bought + 1 ELSE 1 END, bought_on = emp_today()
        WHERE player_id = player;
    ELSE
        PERFORM api_fail(409, 'no spins left: buy one or come back tomorrow');
    END IF;

    -- weighted pick (exponential race)
    SELECT * INTO p FROM spin_prizes WHERE weight > 0 ORDER BY -ln(1 - random()) / weight LIMIT 1;
    IF p.code IS NULL THEN PERFORM api_fail(503, 'the wheel is not set up'); END IF;
    SELECT i - 1 INTO idx FROM (SELECT code, row_number() OVER (ORDER BY sort, code) AS i FROM spin_prizes WHERE weight > 0) w WHERE w.code = p.code;

    CASE p.kind
        WHEN 'cash', 'jackpot' THEN
            amount := ceil(p.amount * emp_daily_scale(player));
            got := emp_daily_give(player, amount::bigint, 0, 0, 0, NULL, 0, 'daily_spin');
        WHEN 'xp' THEN
            SELECT level INTO lvl FROM players WHERE id = player;
            amount := ceil(p.amount * (1 + lvl * 0.1));
            got := emp_daily_give(player, 0, amount::int, 0, 0, NULL, 0, 'daily_spin');
        WHEN 'energy' THEN amount := p.amount; got := emp_daily_give(player, 0, 0, amount::int, 0, NULL, 0, 'daily_spin');
        WHEN 'spins' THEN amount := p.amount; got := emp_daily_give(player, 0, 0, 0, amount::int, NULL, 0, 'daily_spin');
        WHEN 'goods' THEN
            g := coalesce(p.good, (SELECT code FROM goods WHERE legal AND category = 'raw' ORDER BY random() LIMIT 1));
            amount := p.amount;
            got := emp_daily_give(player, 0, 0, 0, 0, jsonb_build_object(g, amount), 0, 'daily_spin');
        WHEN 'collectible' THEN amount := p.amount; got := emp_daily_give(player, 0, 0, 0, 0, NULL, amount::int, 'daily_spin');
        WHEN 'research' THEN
            SELECT * INTO ra FROM research_active WHERE player_id = player FOR UPDATE;
            IF ra.player_id IS NOT NULL THEN
                SELECT * INTO n FROM research_nodes WHERE code = ra.code;
                amount := p.amount;
                -- progress is in research hours: add them, and the settle finishes the project if that is enough
                UPDATE research_active SET progress = progress + p.amount WHERE player_id = player;
                PERFORM emp_research_settle(player, now());
                got := ARRAY[format('%s h off %s', p.amount, n.name)];
            ELSE
                -- nothing being researched: pay its worth in cash instead
                amount := ceil(setting_num('daily.research_cash_hour', 400) * p.amount * emp_daily_scale(player));
                got := emp_daily_give(player, amount::bigint, 0, 0, 0, NULL, 0, 'daily_spin');
                got := got || 'no research running, so cash instead'::text;
            END IF;
    END CASE;

    val := jsonb_build_object('code', p.code, 'label', p.label, 'kind', p.kind, 'amount', amount, 'good', g, 'index', idx,
                              'source', src, 'paid', paid, 'gave', to_jsonb(got), 'at', now());
    UPDATE player_daily SET spins_total = spins_total + 1, last_prize = val WHERE player_id = player;
    INSERT INTO spin_log (player_id, prize, source, paid, value) VALUES (player, p.code, src, paid, val);
    PERFORM emp_track(player, 'spins', 1);
    IF p.kind = 'jackpot' THEN
        PERFORM emp_note(player, 'daily.jackpot', format('JACKPOT! %s', array_to_string(got, ', ')));
    END IF;
    RETURN emp_daily_view(player) || jsonb_build_object('prize', val,
        'line', format('%s%s: %s.', CASE WHEN p.kind = 'jackpot' THEN 'JACKPOT! ' ELSE '' END, p.label, array_to_string(got, ', ')));
END $$;

DO $$ DECLARE f text; BEGIN
    FOREACH f IN ARRAY ARRAY['emp_today()', 'emp_daily_row(bigint)', 'emp_daily_scale(bigint)', 'emp_daily_cycle()',
        'emp_daily_next_streak(player_daily)', 'emp_daily_bonus(integer)', 'emp_daily_spin_cost(bigint,player_daily)',
        'emp_daily_reward_json(bigint,daily_rewards,double precision)', 'emp_daily_badge(bigint)', 'emp_daily_view(bigint)',
        'emp_daily_give(bigint,bigint,integer,integer,integer,jsonb,integer,text)', 'emp_daily_claim(bigint)', 'emp_daily_spin(bigint,jsonb)'] LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
