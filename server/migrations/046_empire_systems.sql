-- The empire layer, part 3: progression and the world around the businesses (docs/EMPIRE.md).
--
-- * Ranks: milestones (net worth plus requirements) with permanent effects; no prestige reset, nothing is ever taken
--   away. Research (an R&D tree, one project at a time, sped up by intelligence, staff and research businesses),
--   education (timed courses that teach stats and grant licences), licences (bought, some renewed), headquarters
--   (one owned building, upgraded part by part). All of them are content rows with `effects`, added up by
--   emp_mods_refresh into player_mods (043).
-- * Bank loans (limited by net worth and credit; interest by the day; overdue loans are collected and cost credit),
--   NPC contacts with contracts (deliver goods, or do things by a deadline) whose trust unlocks effects, daily
--   objectives, achievements, and collectibles found on activities that complete sets.
-- * Territory: influence per neighbourhood from activities, businesses and staff on the streets, fading by itself;
--   whoever (player or organisation) clearly leads controls it and gets a bonus there. Gains shrink as a holder grows
--   (no one can lock a city), and control needs a clear lead. Organisations: players who pool their influence.
-- * World events: timed modifiers on a city or everywhere (a shortage, a police crackdown, a festival).
-- * Economy: a price index that keeps prices in step with the money per active player, and hourly statistics.
-- * emp_settle brings one player up to date (everything is computed from timestamps, within the offline window);
--   emp_sweep does it for players away, plus events and the economy. empire_request is the /api/empire/* router.
-- Values are settings and content; nothing here is a permanent balancing decision.

INSERT INTO settings (key, value) VALUES
    ('territory.business_per_hour', '0.4'),  -- influence a business gives its neighbourhood per hour
    ('territory.staff_per_hour', '1.5'),     -- an employee working the streets, per hour at full productivity
    ('territory.half_life_days', '3'),       -- influence fades by half in this time
    ('territory.control_min', '60'),         -- influence needed to control a neighbourhood
    ('territory.lead', '1.25'),              -- ... and this many times the next one's
    ('territory.soft_cap', '1500'),          -- gains shrink as influence grows: gain / (1 + points / soft_cap)
    ('territory.bonus', '0.15'),             -- income and reward bonus where you control
    ('research.base_speed', '1'),            -- project hours per real hour
    ('research.staff_speed', '0.25'),        -- per employee on research, at full productivity
    ('bank.loan_base', '5000'),              -- borrowing room before net worth
    ('bank.loan_networth', '0.4'),           -- plus this share of net worth
    ('bank.loan_rate_day', '0.015'),
    ('bank.loan_days', '7'),
    ('bank.late_rate_day', '0.04'),
    ('bank.credit_start', '50'),
    ('contracts.offers', '3'),
    ('contracts.hours', '24'),
    ('objectives.per_day', '3'),
    ('events.chance_hour', '0.2'),           -- chance per sweep hour that a new event starts somewhere
    ('events.max_active', '4'),
    ('org.cost', '25000'),
    ('org.max_members', '12'),
    ('economy.index_step', '0.02')           -- the most the price index moves per hour
ON CONFLICT (key) DO NOTHING;

INSERT INTO guest_rules (action, allowed, message) VALUES ('empire_loans', false, 'Create an account to take out loans'), ('empire_contracts', true, 'Create an account to take contracts') ON CONFLICT DO NOTHING;

ALTER TABLE player_empire ADD COLUMN credit double precision NOT NULL DEFAULT 50;
ALTER TABLE player_empire ADD COLUMN objectives_on date;
ALTER TABLE player_empire ADD COLUMN contracts_at timestamptz;
ALTER TABLE player_empire ADD COLUMN mods_at timestamptz;

-- ---------------------------------------------------------------- content tables (rows: content/empire/*.json → 047)

CREATE TABLE ranks (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    ord         integer NOT NULL UNIQUE,
    description text NOT NULL DEFAULT '',
    networth    bigint NOT NULL DEFAULT 0,
    req         jsonb NOT NULL DEFAULT '{}',
    effects     jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE research_nodes (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    branch      text NOT NULL,
    tier        integer NOT NULL DEFAULT 1,
    description text NOT NULL DEFAULT '',
    cost        bigint NOT NULL,
    hours       double precision NOT NULL,
    req         jsonb NOT NULL DEFAULT '{}',
    effects     jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE player_research (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code      text NOT NULL REFERENCES research_nodes(code) ON DELETE CASCADE,
    done_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, code)
);
CREATE TABLE research_active (
    player_id  bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES research_nodes(code) ON DELETE CASCADE,
    progress   double precision NOT NULL DEFAULT 0,   -- project hours done
    started_at timestamptz NOT NULL DEFAULT now(),
    settled_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE courses (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    cost        bigint NOT NULL,
    hours       double precision NOT NULL,
    req         jsonb NOT NULL DEFAULT '{}',
    stat_xp     jsonb NOT NULL DEFAULT '{}',
    license     text,
    effects     jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE player_courses (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code      text NOT NULL REFERENCES courses(code) ON DELETE CASCADE,
    done_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, code)
);
CREATE TABLE course_active (
    player_id  bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES courses(code) ON DELETE CASCADE,
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at    timestamptz NOT NULL
);
CREATE TABLE licenses (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    cost        bigint NOT NULL,
    days        integer,                      -- NULL: permanent
    req         jsonb NOT NULL DEFAULT '{}',
    effects     jsonb NOT NULL DEFAULT '{}',
    buyable     boolean NOT NULL DEFAULT true, -- false: only from a course
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE player_licenses (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES licenses(code) ON DELETE CASCADE,
    expires_at timestamptz,
    PRIMARY KEY (player_id, code)
);
CREATE TABLE hq_parts (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    max_level   integer NOT NULL DEFAULT 5,
    cost        bigint NOT NULL,
    cost_growth double precision NOT NULL DEFAULT 1.8,
    effects     jsonb NOT NULL,               -- per level
    req         jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE hq_levels (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    part      text NOT NULL REFERENCES hq_parts(code) ON DELETE CASCADE,
    level     integer NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, part)
);
CREATE TABLE npcs (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    faction     text NOT NULL,
    description text NOT NULL DEFAULT '',
    tiers       jsonb NOT NULL DEFAULT '[]',  -- [{points, name, effects}]
    req         jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE player_npcs (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    npc       text NOT NULL REFERENCES npcs(code) ON DELETE CASCADE,
    points    double precision NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, npc)
);
CREATE TABLE contract_templates (
    code        text PRIMARY KEY,
    npc         text NOT NULL REFERENCES npcs(code) ON DELETE CASCADE,
    name        text NOT NULL,
    text        text NOT NULL,
    kind        text NOT NULL CHECK (kind IN ('deliver', 'counter')),
    good        text REFERENCES goods(code),  -- deliver
    counter     text,                         -- counter: grows with what the player does (emp_track)
    qty_min     double precision NOT NULL,
    qty_max     double precision NOT NULL,
    premium     double precision NOT NULL DEFAULT 0.5,   -- deliver: over the market price; counter: reward per unit
    hours       double precision NOT NULL DEFAULT 24,
    points      double precision NOT NULL DEFAULT 10,
    req         jsonb NOT NULL DEFAULT '{}',
    weight      double precision NOT NULL DEFAULT 1
);
CREATE TABLE contracts (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template   text NOT NULL REFERENCES contract_templates(code) ON DELETE CASCADE,
    npc        text NOT NULL REFERENCES npcs(code) ON DELETE CASCADE,
    qty        double precision NOT NULL,
    baseline   double precision NOT NULL DEFAULT 0,
    reward     bigint NOT NULL,
    points     double precision NOT NULL,
    status     text NOT NULL DEFAULT 'offer' CHECK (status IN ('offer', 'active', 'done', 'failed', 'expired')),
    hours      double precision NOT NULL,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    done_at    timestamptz
);
CREATE INDEX contracts_player ON contracts (player_id, status);
CREATE TABLE achievements (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    counter     text NOT NULL,
    target      double precision NOT NULL,
    reward      bigint NOT NULL DEFAULT 0,
    effects     jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE player_achievements (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code      text NOT NULL REFERENCES achievements(code) ON DELETE CASCADE,
    done_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, code)
);
CREATE TABLE objective_templates (
    code        text PRIMARY KEY,
    name        text NOT NULL,                -- "Sell {n} goods"
    counter     text NOT NULL,
    target_min  double precision NOT NULL,
    target_max  double precision NOT NULL,
    reward_per  double precision NOT NULL,    -- reward per unit of target
    xp          integer NOT NULL DEFAULT 20,
    req         jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE player_objectives (
    id        bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    template  text NOT NULL REFERENCES objective_templates(code) ON DELETE CASCADE,
    day       date NOT NULL,
    target    double precision NOT NULL,
    baseline  double precision NOT NULL,
    reward    bigint NOT NULL,
    xp        integer NOT NULL,
    claimed   boolean NOT NULL DEFAULT false
);
CREATE INDEX player_objectives_player ON player_objectives (player_id, day);
CREATE TABLE collection_sets (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    reward      bigint NOT NULL DEFAULT 0,
    effects     jsonb NOT NULL DEFAULT '{}',
    sort        integer NOT NULL DEFAULT 100
);
CREATE TABLE collectibles (
    code     text PRIMARY KEY,
    name     text NOT NULL,
    set_code text NOT NULL REFERENCES collection_sets(code) ON DELETE CASCADE,
    tier     integer NOT NULL DEFAULT 1,
    description text NOT NULL DEFAULT ''
);
CREATE TABLE player_collectibles (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code      text NOT NULL REFERENCES collectibles(code) ON DELETE CASCADE,
    count     integer NOT NULL DEFAULT 1,
    PRIMARY KEY (player_id, code)
);
CREATE TABLE player_sets (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    set_code  text NOT NULL REFERENCES collection_sets(code) ON DELETE CASCADE,
    done_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, set_code)
);
CREATE TABLE event_kinds (
    code     text PRIMARY KEY,
    name     text NOT NULL,
    text     text NOT NULL,
    mods     jsonb NOT NULL,                  -- region modifiers: {"good.x": 0.3, "business.demand": 0.1, "activity.reward": ...}
    hours    double precision NOT NULL DEFAULT 6,
    weight   double precision NOT NULL DEFAULT 1,
    scope    text NOT NULL DEFAULT 'region' CHECK (scope IN ('region', 'global'))
);
CREATE TABLE world_events (
    id        bigserial PRIMARY KEY,
    kind      text NOT NULL REFERENCES event_kinds(code) ON DELETE CASCADE,
    region_id integer REFERENCES regions(id) ON DELETE CASCADE,
    starts_at timestamptz NOT NULL DEFAULT now(),
    ends_at   timestamptz NOT NULL,
    by_admin  bigint
);
CREATE INDEX world_events_live ON world_events (ends_at);

-- ---------------------------------------------------------------- player tables

CREATE TABLE loans (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    principal  bigint NOT NULL CHECK (principal > 0),
    balance    double precision NOT NULL,
    rate_day   double precision NOT NULL,
    taken_at   timestamptz NOT NULL DEFAULT now(),
    due_at     timestamptz NOT NULL,
    accrued_at timestamptz NOT NULL DEFAULT now(),
    status     text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'paid', 'collected')),
    late       boolean NOT NULL DEFAULT false
);
CREATE INDEX loans_open ON loans (player_id) WHERE status = 'open';

CREATE TABLE orgs (
    id         bigserial PRIMARY KEY,
    name       text NOT NULL UNIQUE CHECK (length(name) BETWEEN 3 AND 30),
    tag        text NOT NULL UNIQUE CHECK (tag ~ '^[A-Z0-9]{2,5}$'),
    leader_id  bigint REFERENCES players(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE org_members (
    org_id    bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    player_id bigint NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
    role      text NOT NULL DEFAULT 'member' CHECK (role IN ('leader', 'officer', 'member')),
    joined_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, player_id)
);
CREATE TABLE org_invites (
    org_id     bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    by_id      bigint,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, player_id)
);

CREATE TABLE influence (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    area       text NOT NULL,                 -- a neighbourhood (properties.hood_key)
    region_id  integer,
    points     double precision NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, area)
);
CREATE INDEX influence_area ON influence (area);

CREATE TABLE economy_stats (
    at              timestamptz PRIMARY KEY,
    active_players  integer NOT NULL,
    money           double precision NOT NULL,   -- cash, bank, dirty and stashes of active players
    per_player      double precision NOT NULL,
    price_index     double precision NOT NULL,
    income          bigint NOT NULL,             -- emp_flows in the hour before
    spending        bigint NOT NULL
);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['ranks', 'research_nodes', 'player_research', 'research_active', 'courses', 'player_courses', 'course_active',
        'licenses', 'player_licenses', 'hq_parts', 'hq_levels', 'npcs', 'player_npcs', 'contract_templates', 'contracts', 'achievements',
        'player_achievements', 'objective_templates', 'player_objectives', 'collection_sets', 'collectibles', 'player_collectibles',
        'player_sets', 'event_kinds', 'world_events', 'loans', 'orgs', 'org_members', 'org_invites', 'influence', 'economy_stats'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;

-- ---------------------------------------------------------------- counters, modifiers, net worth

-- 043's stub: counters grow with what a player does (objectives, achievements and contracts read them)
CREATE OR REPLACE FUNCTION emp_track(player bigint, counter text, amount double precision) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO player_counters (player_id, counter, value) VALUES (player, counter, amount)
    ON CONFLICT (player_id, counter) DO UPDATE SET value = player_counters.value + EXCLUDED.value
$$;
CREATE FUNCTION emp_counter(player bigint, k text) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT value FROM player_counters WHERE player_id = player AND counter = k), 0) $$;

-- Adds up every content effect a player has into player_mods.
CREATE FUNCTION emp_mods_refresh(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE acc jsonb := '{}'; e jsonb; lvl integer; pts double precision; t jsonb;
BEGIN
    SELECT effects INTO e FROM ranks WHERE code = (SELECT rank FROM player_empire WHERE player_id = player);
    acc := emp_effects_add(acc, e);
    FOR e IN SELECT n.effects FROM player_research r JOIN research_nodes n ON n.code = r.code WHERE r.player_id = player LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    FOR e IN SELECT c.effects FROM player_courses r JOIN courses c ON c.code = r.code WHERE r.player_id = player LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    FOR e IN SELECT l.effects FROM player_licenses r JOIN licenses l ON l.code = r.code
             WHERE r.player_id = player AND (r.expires_at IS NULL OR r.expires_at > now()) LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    IF (SELECT hq_property FROM player_empire WHERE player_id = player) IS NOT NULL THEN
        FOR e, lvl IN SELECT p.effects, h.level FROM hq_levels h JOIN hq_parts p ON p.code = h.part WHERE h.player_id = player AND h.level > 0 LOOP
            acc := emp_effects_add(acc, e, lvl);
        END LOOP;
    END IF;
    FOR e IN SELECT s.effects FROM player_sets p JOIN collection_sets s ON s.code = p.set_code WHERE p.player_id = player LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    FOR e IN SELECT a.effects FROM player_achievements p JOIN achievements a ON a.code = p.code WHERE p.player_id = player LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    FOR t, pts IN SELECT n.tiers, p.points FROM player_npcs p JOIN npcs n ON n.code = p.npc WHERE p.player_id = player LOOP
        FOR e IN SELECT x->'effects' FROM jsonb_array_elements(t) x WHERE (x->>'points')::float8 <= pts LOOP
            acc := emp_effects_add(acc, e);
        END LOOP;
    END LOOP;
    DELETE FROM player_mods WHERE player_id = player AND NOT acc ? key;
    INSERT INTO player_mods (player_id, key, value)
    SELECT player, key, value::text::float8 FROM jsonb_each(acc)
    ON CONFLICT (player_id, key) DO UPDATE SET value = EXCLUDED.value;
    UPDATE player_empire SET mods_at = now() WHERE player_id = player;
END $$;

-- What a player is worth: money, buildings, businesses, vehicles, goods, less what they owe.
CREATE FUNCTION emp_net_worth(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT (p.cash + p.bank + p.dirty_cash + coalesce(e.stash, 0)
        + coalesce((SELECT sum(property_value(x)) FROM properties x WHERE x.owner_player_id = player), 0)
        + coalesce((SELECT sum(b.invested) * 0.5 FROM businesses b WHERE b.player_id = player), 0)
        + coalesce((SELECT sum(v.paid * 0.5 * v.condition / 100.0) FROM vehicles v WHERE v.player_id = player), 0)
        + coalesce((SELECT sum(g.qty * d.base_price) FROM player_goods g JOIN goods d ON d.code = g.good WHERE g.player_id = player), 0)
        - coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0))::bigint
    FROM players p LEFT JOIN player_empire e ON e.player_id = p.id WHERE p.id = player
$$;

-- ---------------------------------------------------------------- ranks

CREATE FUNCTION emp_rank_check(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE cur integer; r ranks; nw bigint := emp_net_worth(player); up boolean := false;
BEGIN
    cur := coalesce((SELECT ord FROM ranks WHERE code = (SELECT rank FROM player_empire WHERE player_id = player)), 0);
    FOR r IN SELECT * FROM ranks WHERE ord > cur ORDER BY ord LOOP
        EXIT WHEN nw < r.networth OR NOT emp_req_ok(player, r.req);
        UPDATE player_empire SET rank = r.code, rank_at = now() WHERE player_id = player;
        PERFORM emp_note(player, 'rank', format('New rank: %s. %s', r.name, r.description));
        PERFORM emp_log(player, 'rank', jsonb_build_object('rank', r.code, 'networth', nw));
        up := true;
    END LOOP;
    IF up THEN PERFORM emp_mods_refresh(player); END IF;
END $$;

-- ---------------------------------------------------------------- research and education

CREATE FUNCTION emp_research_speed(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT setting_num('research.base_speed', 1) * (1 + emp_mod(player, 'research.speed'))
         + setting_num('research.staff_speed', 0.25) * coalesce((SELECT sum(emp_staff_eff(s, 'research')) FROM staff s
                                                                WHERE s.player_id = player AND s.assignment = 'research'), 0)
         + coalesce((SELECT sum(t.research_rate) FROM businesses b JOIN business_types t ON t.code = b.type
                     WHERE b.player_id = player AND b.open AND t.research_rate > 0), 0)
$$;

-- research goes on while you are away, within the offline window
CREATE FUNCTION emp_research_settle(player bigint, until_at timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r research_active; n research_nodes; h double precision;
BEGIN
    SELECT * INTO r FROM research_active WHERE player_id = player FOR UPDATE;
    IF r.player_id IS NULL THEN RETURN; END IF;
    SELECT * INTO n FROM research_nodes WHERE code = r.code;
    h := greatest(0, extract(epoch FROM least(now(), until_at) - r.settled_at) / 3600.0);
    r.progress := r.progress + h * emp_research_speed(player);
    IF r.progress >= n.hours THEN
        DELETE FROM research_active WHERE player_id = player;
        INSERT INTO player_research (player_id, code) VALUES (player, n.code) ON CONFLICT DO NOTHING;
        PERFORM emp_track(player, 'research_done', 1);
        PERFORM emp_note(player, 'research', format('Research done: %s. %s', n.name, n.description));
        PERFORM emp_mods_refresh(player);
    ELSE
        UPDATE research_active SET progress = r.progress, settled_at = now() WHERE player_id = player;
    END IF;
END $$;

CREATE FUNCTION emp_course_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a course_active; c courses; k text; v double precision;
BEGIN
    SELECT * INTO a FROM course_active WHERE player_id = player AND ends_at <= now() FOR UPDATE;
    IF a.player_id IS NULL THEN RETURN; END IF;
    SELECT * INTO c FROM courses WHERE code = a.code;
    DELETE FROM course_active WHERE player_id = player;
    INSERT INTO player_courses (player_id, code) VALUES (player, c.code) ON CONFLICT DO NOTHING;
    FOR k, v IN SELECT key, value::text::float8 FROM jsonb_each(c.stat_xp) LOOP
        INSERT INTO player_stats (player_id, stat, xp) VALUES (player, k, ceil(v))
        ON CONFLICT (player_id, stat) DO UPDATE SET xp = player_stats.xp + EXCLUDED.xp;
    END LOOP;
    IF c.license IS NOT NULL THEN
        INSERT INTO player_licenses (player_id, code, expires_at)
        SELECT player, l.code, CASE WHEN l.days IS NULL THEN NULL ELSE now() + make_interval(days => l.days) END FROM licenses l WHERE l.code = c.license
        ON CONFLICT (player_id, code) DO UPDATE SET expires_at = EXCLUDED.expires_at;
    END IF;
    PERFORM emp_track(player, 'courses_done', 1);
    PERFORM emp_note(player, 'course', format('Course finished: %s.', c.name));
    PERFORM emp_mods_refresh(player);
END $$;

CREATE FUNCTION emp_research_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r research_active; c course_active; speed double precision := emp_research_speed(player);
BEGIN
    SELECT * INTO r FROM research_active WHERE player_id = player;
    SELECT * INTO c FROM course_active WHERE player_id = player;
    RETURN jsonb_build_object('speed', round(speed::numeric, 2),
        'active', CASE WHEN r.player_id IS NOT NULL THEN jsonb_build_object('code', r.code,
            'name', (SELECT name FROM research_nodes WHERE code = r.code), 'progress', round(r.progress::numeric, 2),
            'hours', (SELECT hours FROM research_nodes WHERE code = r.code), 'startedAt', r.started_at,
            'etaHours', round(((SELECT hours FROM research_nodes WHERE code = r.code) - r.progress)::numeric / greatest(speed, 0.01)::numeric, 2)) END,
        'nodes', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', n.code, 'name', n.name, 'branch', n.branch, 'tier', n.tier,
                'description', n.description, 'cost', ceil(n.cost * emp_index()), 'hours', n.hours, 'effects', n.effects, 'req', n.req,
                'done', EXISTS (SELECT 1 FROM player_research x WHERE x.player_id = player AND x.code = n.code),
                'missing', emp_req(player, n.req)) ORDER BY n.branch, n.tier, n.sort, n.code), '[]') FROM research_nodes n),
        'course', CASE WHEN c.player_id IS NOT NULL THEN jsonb_build_object('code', c.code, 'name', (SELECT name FROM courses WHERE code = c.code),
            'startedAt', c.started_at, 'endsAt', c.ends_at) END,
        'courses', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', x.code, 'name', x.name, 'description', x.description,
                'cost', ceil(x.cost * emp_index()), 'hours', round((x.hours / (1 + emp_mod(player, 'education.speed')))::numeric, 2),
                'statXp', x.stat_xp, 'license', x.license, 'effects', x.effects,
                'done', EXISTS (SELECT 1 FROM player_courses y WHERE y.player_id = player AND y.code = x.code),
                'missing', emp_req(player, x.req)) ORDER BY x.sort, x.code), '[]') FROM courses x),
        'licenses', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', l.code, 'name', l.name, 'description', l.description,
                'cost', ceil(l.cost * emp_index()), 'days', l.days, 'effects', l.effects, 'buyable', l.buyable,
                'expiresAt', pl.expires_at, 'owned', pl.player_id IS NOT NULL AND (pl.expires_at IS NULL OR pl.expires_at > now()),
                'missing', emp_req(player, l.req)) ORDER BY l.sort, l.code), '[]')
            FROM licenses l LEFT JOIN player_licenses pl ON pl.player_id = player AND pl.code = l.code));
END $$;

CREATE FUNCTION emp_research_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE n research_nodes; c courses; l licenses; cost bigint; line text; hours double precision;
BEGIN
    IF act = 'start' THEN
        SELECT * INTO n FROM research_nodes WHERE code = body->>'code';
        IF n.code IS NULL THEN PERFORM api_fail(404, 'no such research'); END IF;
        IF EXISTS (SELECT 1 FROM player_research WHERE player_id = player AND code = n.code) THEN PERFORM api_fail(409, 'already researched'); END IF;
        IF EXISTS (SELECT 1 FROM research_active WHERE player_id = player) THEN
            PERFORM api_fail(409, 'one project at a time: wait for the current one, or cancel it');
        END IF;
        PERFORM emp_req_need(player, n.req, n.name);
        cost := ceil(n.cost * emp_index());
        PERFORM emp_pay(player, cost, 'research');
        INSERT INTO research_active (player_id, code) VALUES (player, n.code);
        line := format('Research started: %s (%s, about %s h).', n.name, emp_usd(cost),
                       round((n.hours / greatest(emp_research_speed(player), 0.01))::numeric, 1));
    ELSIF act = 'cancel' THEN
        DELETE FROM research_active WHERE player_id = player RETURNING code INTO line;
        IF line IS NULL THEN PERFORM api_fail(409, 'nothing to cancel'); END IF;
        line := 'Research cancelled (the money is spent).';
    ELSIF act = 'course' THEN
        SELECT * INTO c FROM courses WHERE code = body->>'code';
        IF c.code IS NULL THEN PERFORM api_fail(404, 'no such course'); END IF;
        IF EXISTS (SELECT 1 FROM player_courses WHERE player_id = player AND code = c.code) AND c.license IS NULL THEN
            PERFORM api_fail(409, 'you have done that course');
        END IF;
        IF EXISTS (SELECT 1 FROM course_active WHERE player_id = player) THEN PERFORM api_fail(409, 'one course at a time'); END IF;
        PERFORM emp_req_need(player, c.req, c.name);
        cost := ceil(c.cost * emp_index());
        PERFORM emp_pay(player, cost, 'education');
        hours := c.hours / (1 + emp_mod(player, 'education.speed'));
        INSERT INTO course_active (player_id, code, ends_at) VALUES (player, c.code, now() + make_interval(secs => hours * 3600));
        line := format('Enrolled: %s (%s, %s h).', c.name, emp_usd(cost), round(hours::numeric, 1));
    ELSIF act = 'license' THEN
        SELECT * INTO l FROM licenses WHERE code = body->>'code';
        IF l.code IS NULL THEN PERFORM api_fail(404, 'no such licence'); END IF;
        IF NOT l.buyable THEN PERFORM api_fail(409, l.name || ' comes from a course'); END IF;
        IF NOT guest_can(player, 'name_business') THEN PERFORM api_fail(403, 'save your account to hold licences'); END IF;
        PERFORM emp_req_need(player, l.req, l.name);
        IF EXISTS (SELECT 1 FROM player_licenses WHERE player_id = player AND code = l.code AND expires_at IS NULL) THEN
            PERFORM api_fail(409, 'you hold that licence for good');
        END IF;
        cost := ceil(l.cost * emp_index());
        PERFORM emp_pay(player, cost, 'licences');
        INSERT INTO player_licenses (player_id, code, expires_at)
        VALUES (player, l.code, CASE WHEN l.days IS NULL THEN NULL ELSE now() + make_interval(days => l.days) END)
        ON CONFLICT (player_id, code) DO UPDATE SET expires_at = CASE WHEN l.days IS NULL THEN NULL
            ELSE greatest(now(), coalesce(player_licenses.expires_at, now())) + make_interval(days => l.days) END;
        PERFORM emp_mods_refresh(player);
        PERFORM emp_log(player, 'licence', jsonb_build_object('code', l.code, 'cost', cost));
        line := format('Licence: %s (%s%s).', l.name, emp_usd(cost), CASE WHEN l.days IS NULL THEN '' ELSE format(', %s days', l.days) END);
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_research_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- headquarters

CREATE FUNCTION emp_hq_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := (SELECT hq_property FROM player_empire WHERE player_id = player); p properties;
BEGIN
    SELECT * INTO p FROM properties WHERE id = pid;
    RETURN jsonb_build_object(
        'property', CASE WHEN p.id IS NOT NULL THEN jsonb_build_object('id', p.id, 'category', p.category,
            'address', coalesce(p.housenumber || ' ', '') || coalesce(p.street, ''), 'area', round(p.area_m2::numeric), 'condition', p.condition) END,
        'candidates', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'category', x.category,
                'address', coalesce(x.housenumber || ' ', '') || coalesce(x.street, ''), 'area', round(x.area_m2::numeric)) ORDER BY x.area_m2 DESC), '[]')
            FROM properties x WHERE x.owner_player_id = player AND x.id IS DISTINCT FROM pid),
        'parts', (SELECT jsonb_agg(jsonb_build_object('code', h.code, 'name', h.name, 'description', h.description, 'max', h.max_level,
                'level', coalesce(l.level, 0), 'effects', h.effects,
                'cost', ceil(h.cost * power(h.cost_growth, coalesce(l.level, 0)) * emp_index() * (1 - emp_mod(player, 'purchase.discount'))),
                'missing', emp_req(player, h.req)) ORDER BY h.sort, h.code)
            FROM hq_parts h LEFT JOIN hq_levels l ON l.player_id = player AND l.part = h.code));
END $$;

CREATE FUNCTION emp_hq_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties; h hq_parts; lvl integer; cost bigint; line text;
BEGIN
    PERFORM emp_player(player);
    IF act = 'set' THEN
        BEGIN
            SELECT * INTO p FROM properties WHERE id = (body->>'property')::bigint;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which building?');
        END;
        IF p.id IS NULL OR p.owner_player_id IS DISTINCT FROM player THEN PERFORM api_fail(403, 'your headquarters has to be a building you own'); END IF;
        UPDATE player_empire SET hq_property = p.id WHERE player_id = player;
        PERFORM emp_mods_refresh(player);
        line := format('Headquarters: %s. Upgrades you made stay with you.', coalesce(p.housenumber || ' ', '') || coalesce(p.street, 'your building'));
    ELSIF act = 'upgrade' THEN
        IF (SELECT hq_property FROM player_empire WHERE player_id = player) IS NULL THEN PERFORM api_fail(409, 'choose a building for your headquarters first'); END IF;
        SELECT * INTO h FROM hq_parts WHERE code = body->>'part';
        IF h.code IS NULL THEN PERFORM api_fail(404, 'no such part'); END IF;
        lvl := coalesce((SELECT level FROM hq_levels WHERE player_id = player AND part = h.code), 0);
        IF lvl >= h.max_level THEN PERFORM api_fail(409, 'that is as far as it goes'); END IF;
        PERFORM emp_req_need(player, h.req, h.name);
        cost := ceil(h.cost * power(h.cost_growth, lvl) * emp_index() * (1 - emp_mod(player, 'purchase.discount')));
        PERFORM emp_pay(player, cost, 'headquarters');
        INSERT INTO hq_levels (player_id, part, level) VALUES (player, h.code, lvl + 1)
        ON CONFLICT (player_id, part) DO UPDATE SET level = EXCLUDED.level;
        PERFORM emp_track(player, 'hq_upgrades', 1);
        PERFORM emp_mods_refresh(player);
        line := format('%s level %s (%s).', h.name, lvl + 1, emp_usd(cost));
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_hq_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- the bank: loans

CREATE FUNCTION emp_loan_limit(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT greatest(0, floor((setting_num('bank.loan_base', 5000) * emp_index() + setting_num('bank.loan_networth', 0.4) * greatest(0, emp_net_worth(player)))
        * (0.5 + coalesce((SELECT credit FROM player_empire WHERE player_id = player), 50) / 100.0) * (1 + emp_mod(player, 'bank.limit'))
        - coalesce((SELECT sum(balance) FROM loans WHERE player_id = player AND status = 'open'), 0)))::bigint
$$;

CREATE FUNCTION emp_loans_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE l loans; days double precision; rate double precision; got bigint;
BEGIN
    FOR l IN SELECT * FROM loans WHERE player_id = player AND status = 'open' FOR UPDATE LOOP
        days := extract(epoch FROM now() - l.accrued_at) / 86400.0;
        rate := CASE WHEN now() > l.due_at THEN setting_num('bank.late_rate_day', 0.04) ELSE l.rate_day END;
        l.balance := l.balance * power(1 + rate, days);
        IF now() > l.due_at THEN
            -- overdue: the bank takes what it can, every settlement
            got := emp_charge(player, ceil(l.balance)::bigint, 'loan_collection', l.id);
            l.balance := greatest(0, l.balance - got);
            IF NOT l.late THEN
                UPDATE player_empire SET credit = greatest(0, credit - 15) WHERE player_id = player;
                PERFORM emp_note(player, 'loan.late', format('Your loan is overdue: the bank is collecting %s, with late interest.', emp_usd(l.balance + got)));
                l.late := true;
            END IF;
        END IF;
        UPDATE loans SET balance = l.balance, accrued_at = now(), late = l.late,
            status = CASE WHEN l.balance < 1 THEN CASE WHEN l.late THEN 'collected' ELSE 'paid' END ELSE 'open' END WHERE id = l.id;
    END LOOP;
END $$;

CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    RETURN (SELECT jsonb_build_object('cash', p.cash, 'bank', p.bank, 'dirty', p.dirty_cash, 'stash', e.stash, 'stashMax', emp_stash_max(player),
        'credit', round(e.credit::numeric)::float8, 'limit', emp_loan_limit(player), 'netWorth', emp_net_worth(player),
        'rateDay', setting_num('bank.loan_rate_day', 0.015) * greatest(0.4, 1.5 - e.credit / 100.0) * (1 - emp_mod(player, 'bank.rate')),
        'days', setting_num('bank.loan_days', 7), 'lateRateDay', setting_num('bank.late_rate_day', 0.04),
        'loans', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'principal', l.principal, 'balance', ceil(l.balance), 'rateDay', l.rate_day,
                'takenAt', l.taken_at, 'dueAt', l.due_at, 'status', l.status, 'late', l.late) ORDER BY l.id DESC), '[]')
            FROM (SELECT * FROM loans WHERE player_id = player ORDER BY id DESC LIMIT 10) l))
    FROM players p JOIN player_empire e ON e.player_id = p.id WHERE p.id = player);
END $$;

CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE amt bigint; l loans; paid bigint; line text; rate double precision; e player_empire := emp_player(player);
BEGIN
    IF act = 'borrow' THEN
        IF NOT guest_can(player, 'empire_loans') THEN PERFORM api_fail(403, 'save your account to borrow from the bank'); END IF;
        amt := floor(coalesce((body->>'amount')::float8, 0));
        IF amt < 100 THEN PERFORM api_fail(400, 'borrow at least $100'); END IF;
        IF EXISTS (SELECT 1 FROM loans WHERE player_id = player AND status = 'open' AND late) THEN PERFORM api_fail(409, 'pay your overdue loan first'); END IF;
        IF amt > emp_loan_limit(player) THEN PERFORM api_fail(409, format('the bank lends you up to %s now', emp_usd(emp_loan_limit(player)))); END IF;
        rate := setting_num('bank.loan_rate_day', 0.015) * greatest(0.4, 1.5 - e.credit / 100.0) * (1 - emp_mod(player, 'bank.rate'));
        INSERT INTO loans (player_id, principal, balance, rate_day, due_at)
        VALUES (player, amt, amt, rate, now() + make_interval(days => setting_num('bank.loan_days', 7)::int)) RETURNING * INTO l;
        PERFORM money_to_bank(player, amt, 'loan', l.id);
        PERFORM emp_log(player, 'loan', jsonb_build_object('id', l.id, 'amount', amt, 'rate', rate));
        line := format('Borrowed %s at %s%% a day, due in %s days.', emp_usd(amt), round((rate * 100)::numeric, 2), setting_num('bank.loan_days', 7));
    ELSIF act = 'repay' THEN
        SELECT * INTO l FROM loans WHERE id = (body->>'id')::bigint AND player_id = player AND status = 'open' FOR UPDATE;
        IF l.id IS NULL THEN PERFORM api_fail(404, 'no such open loan'); END IF;
        amt := least(ceil(l.balance)::bigint, coalesce(floor((body->>'amount')::float8)::bigint, ceil(l.balance)::bigint));
        IF amt <= 0 THEN PERFORM api_fail(400, 'repay how much?'); END IF;
        PERFORM emp_pay(player, amt, 'loan_repayment', l.id);
        UPDATE loans SET balance = greatest(0, balance - amt),
            status = CASE WHEN balance - amt < 1 THEN 'paid' ELSE 'open' END WHERE id = l.id;
        IF l.balance - amt < 1 THEN
            UPDATE player_empire SET credit = least(100, credit + CASE WHEN l.late THEN 2 ELSE 6 END) WHERE player_id = player;
            PERFORM emp_track(player, 'loans_repaid', 1);
        END IF;
        PERFORM emp_log(player, 'repay', jsonb_build_object('id', l.id, 'amount', amt));
        line := format('Repaid %s.', emp_usd(amt));
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_bank_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- contacts and contracts

CREATE FUNCTION emp_contracts_fill(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE want integer := setting_num('contracts.offers', 3)::int; have integer; t contract_templates; q double precision; reward bigint;
        region integer := emp_region_of(player); i integer;
BEGIN
    UPDATE contracts SET status = 'expired' WHERE player_id = player AND status = 'offer' AND expires_at < now();
    UPDATE contracts SET status = 'failed' WHERE player_id = player AND status = 'active' AND expires_at < now();
    have := (SELECT count(*) FROM contracts WHERE player_id = player AND status = 'offer');
    FOR i IN 1..greatest(0, want - have) LOOP
        SELECT * INTO t FROM contract_templates ct
        WHERE emp_req_ok(player, ct.req) AND emp_req_ok(player, (SELECT req FROM npcs WHERE code = ct.npc))
          AND NOT EXISTS (SELECT 1 FROM contracts c WHERE c.player_id = player AND c.template = ct.code AND c.status IN ('offer', 'active'))
        ORDER BY -ln(random()) / ct.weight LIMIT 1;
        EXIT WHEN t.code IS NULL;
        q := round((t.qty_min + random() * (t.qty_max - t.qty_min))::numeric)::float8;
        reward := CASE WHEN t.kind = 'deliver' THEN ceil(q * emp_market_mid(coalesce(region, 1), t.good) * (1 + t.premium))
                       ELSE ceil(q * t.premium * emp_index()) END;
        INSERT INTO contracts (player_id, template, npc, qty, reward, points, hours, expires_at)
        VALUES (player, t.code, t.npc, q, reward, t.points, t.hours, now() + make_interval(hours => setting_num('contracts.hours', 24)::int));
    END LOOP;
END $$;

-- counter contracts finish by themselves when their counter has grown enough
CREATE FUNCTION emp_contracts_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c contracts; t contract_templates;
BEGIN
    UPDATE contracts SET status = 'failed' WHERE player_id = player AND status = 'active' AND expires_at < now();
    FOR c IN SELECT * FROM contracts WHERE player_id = player AND status = 'active' FOR UPDATE LOOP
        SELECT * INTO t FROM contract_templates WHERE code = c.template;
        IF t.kind = 'counter' AND emp_counter(player, t.counter) - c.baseline >= c.qty THEN
            PERFORM emp_contract_done(player, c);
        END IF;
    END LOOP;
END $$;

CREATE FUNCTION emp_contract_done(player bigint, c contracts) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE pts double precision := c.points * (1 + emp_mod(player, 'npc.points')); n npcs;
BEGIN
    UPDATE contracts SET status = 'done', done_at = now() WHERE id = c.id;
    PERFORM emp_credit(player, c.reward, 'contracts', c.id);
    INSERT INTO player_npcs (player_id, npc, points) VALUES (player, c.npc, pts)
    ON CONFLICT (player_id, npc) DO UPDATE SET points = player_npcs.points + EXCLUDED.points;
    SELECT * INTO n FROM npcs WHERE code = c.npc;
    PERFORM emp_track(player, 'contracts_done', 1);
    PERFORM emp_note(player, 'contract', format('%s paid %s for a job well done (+%s trust).', n.name, emp_usd(c.reward), round(pts::numeric)));
    PERFORM emp_mods_refresh(player);
END $$;

CREATE FUNCTION emp_contracts_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM emp_contracts_fill(player);
    RETURN jsonb_build_object(
        'contracts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'status', c.status, 'npc', c.npc, 'npcName', n.name,
                'name', t.name, 'text', replace(replace(t.text, '{n}', round(c.qty::numeric)::text), '{good}', coalesce(g.name, '')),
                'kind', t.kind, 'good', t.good, 'goodName', g.name, 'qty', c.qty, 'reward', c.reward, 'points', c.points, 'hours', c.hours,
                'progress', CASE WHEN t.kind = 'counter' AND c.status = 'active' THEN least(c.qty, emp_counter(player, t.counter) - c.baseline)
                                 WHEN t.kind = 'deliver' THEN least(c.qty, coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = t.good), 0)) END,
                'expiresAt', c.expires_at) ORDER BY c.status, c.id DESC), '[]')
            FROM contracts c JOIN contract_templates t ON t.code = c.template JOIN npcs n ON n.code = c.npc LEFT JOIN goods g ON g.code = t.good
            WHERE c.player_id = player AND (c.status IN ('offer', 'active') OR c.done_at > now() - interval '1 day')),
        'contacts', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', n.code, 'name', n.name, 'faction', n.faction, 'description', n.description,
                'points', round(coalesce(p.points, 0)::numeric)::float8, 'tiers', n.tiers, 'missing', emp_req(player, n.req)) ORDER BY n.sort, n.code), '[]')
            FROM npcs n LEFT JOIN player_npcs p ON p.player_id = player AND p.npc = n.code));
END $$;

CREATE FUNCTION emp_contract_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE c contracts; t contract_templates; line text;
BEGIN
    IF NOT guest_can(player, 'empire_contracts') THEN PERFORM api_fail(403, 'save your account to take contracts'); END IF;
    SELECT * INTO c FROM contracts WHERE id = (body->>'id')::bigint AND player_id = player FOR UPDATE;
    IF c.id IS NULL THEN PERFORM api_fail(404, 'no such contract'); END IF;
    SELECT * INTO t FROM contract_templates WHERE code = c.template;
    IF act = 'accept' THEN
        IF c.status <> 'offer' OR c.expires_at < now() THEN PERFORM api_fail(409, 'that offer is gone'); END IF;
        IF (SELECT count(*) FROM contracts WHERE player_id = player AND status = 'active') >= 3 + floor(emp_mod(player, 'contracts.slots')) THEN
            PERFORM api_fail(409, 'you have enough jobs on: finish one first');
        END IF;
        UPDATE contracts SET status = 'active', expires_at = now() + make_interval(secs => c.hours * 3600),
            baseline = CASE WHEN t.kind = 'counter' THEN emp_counter(player, t.counter) ELSE 0 END WHERE id = c.id;
        line := format('You took the job: %s.', t.name);
    ELSIF act = 'deliver' THEN
        IF c.status <> 'active' OR t.kind <> 'deliver' THEN PERFORM api_fail(409, 'nothing to deliver for that'); END IF;
        IF NOT emp_goods_take(player, t.good, c.qty) THEN
            PERFORM api_fail(409, format('you need %s %s in your storage', c.qty, (SELECT name FROM goods WHERE code = t.good)));
        END IF;
        PERFORM emp_contract_done(player, c);
        line := format('Delivered. +%s.', emp_usd(c.reward));
    ELSIF act = 'abandon' THEN
        IF c.status NOT IN ('offer', 'active') THEN PERFORM api_fail(409, 'that contract is over'); END IF;
        UPDATE contracts SET status = CASE WHEN c.status = 'active' THEN 'failed' ELSE 'expired' END WHERE id = c.id;
        IF c.status = 'active' THEN
            UPDATE player_npcs SET points = greatest(0, points - c.points / 2) WHERE player_id = player AND npc = c.npc;
            PERFORM emp_mods_refresh(player);
        END IF;
        line := 'Dropped.';
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_contracts_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- objectives, achievements, collections

CREATE FUNCTION emp_objectives_fill(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE t objective_templates; target double precision; e player_empire := emp_player(player);
BEGIN
    IF e.objectives_on = current_date THEN RETURN; END IF;
    FOR t IN SELECT * FROM objective_templates o WHERE emp_req_ok(player, o.req) ORDER BY random() LIMIT setting_num('objectives.per_day', 3)::int LOOP
        target := round((t.target_min + random() * (t.target_max - t.target_min))::numeric)::float8;
        INSERT INTO player_objectives (player_id, template, day, target, baseline, reward, xp)
        VALUES (player, t.code, current_date, target, emp_counter(player, t.counter), ceil(target * t.reward_per * emp_index()), t.xp);
    END LOOP;
    UPDATE player_empire SET objectives_on = current_date WHERE player_id = player;
    DELETE FROM player_objectives WHERE player_id = player AND day < current_date - 7;
END $$;

CREATE FUNCTION emp_achievements_check(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE a achievements; got boolean := false;
BEGIN
    FOR a IN SELECT x.* FROM achievements x
             WHERE NOT EXISTS (SELECT 1 FROM player_achievements p WHERE p.player_id = player AND p.code = x.code)
               AND emp_counter(player, x.counter) >= x.target LOOP
        INSERT INTO player_achievements (player_id, code) VALUES (player, a.code) ON CONFLICT DO NOTHING;
        PERFORM emp_credit(player, a.reward, 'achievements');
        PERFORM emp_note(player, 'achievement', format('Achievement: %s%s', a.name, CASE WHEN a.reward > 0 THEN ' (+' || emp_usd(a.reward) || ')' ELSE '' END));
        got := true;
    END LOOP;
    IF got THEN PERFORM emp_mods_refresh(player); END IF;
END $$;

-- 043's stub: a collectible for a success of the given tier (rarer ones need higher tiers); its name, or NULL
CREATE OR REPLACE FUNCTION emp_collect_drop(player bigint, tier integer) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE c collectibles; s collection_sets;
BEGIN
    SELECT * INTO c FROM collectibles WHERE collectibles.tier <= greatest(1, emp_collect_drop.tier) ORDER BY random() * collectibles.tier LIMIT 1;
    IF c.code IS NULL THEN RETURN NULL; END IF;
    INSERT INTO player_collectibles (player_id, code) VALUES (player, c.code)
    ON CONFLICT (player_id, code) DO UPDATE SET count = player_collectibles.count + 1;
    PERFORM emp_track(player, 'collectibles', 1);
    IF NOT EXISTS (SELECT 1 FROM player_sets WHERE player_id = player AND set_code = c.set_code)
       AND NOT EXISTS (SELECT 1 FROM collectibles x WHERE x.set_code = c.set_code
                       AND NOT EXISTS (SELECT 1 FROM player_collectibles p WHERE p.player_id = player AND p.code = x.code)) THEN
        SELECT * INTO s FROM collection_sets WHERE code = c.set_code;
        INSERT INTO player_sets (player_id, set_code) VALUES (player, s.code);
        PERFORM emp_credit(player, s.reward, 'collections');
        PERFORM emp_note(player, 'collection', format('Set complete: %s!%s', s.name, CASE WHEN s.reward > 0 THEN ' +' || emp_usd(s.reward) ELSE '' END));
        PERFORM emp_mods_refresh(player);
    END IF;
    RETURN c.name;
END $$;

CREATE FUNCTION emp_goals_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE nw bigint := emp_net_worth(player); cur integer;
BEGIN
    PERFORM emp_objectives_fill(player);
    cur := coalesce((SELECT ord FROM ranks WHERE code = (SELECT rank FROM player_empire WHERE player_id = player)), 0);
    RETURN jsonb_build_object('netWorth', nw,
        'ranks', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', r.code, 'name', r.name, 'ord', r.ord, 'description', r.description,
                'networth', r.networth, 'effects', r.effects, 'reached', r.ord <= cur,
                'missing', CASE WHEN r.ord > cur THEN emp_req(player, r.req) ELSE '[]' END) ORDER BY r.ord), '[]') FROM ranks r),
        'objectives', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', replace(t.name, '{n}', round(o.target::numeric)::text),
                'target', o.target, 'progress', least(o.target, emp_counter(player, t.counter) - o.baseline), 'reward', o.reward, 'xp', o.xp,
                'claimed', o.claimed) ORDER BY o.id), '[]')
            FROM player_objectives o JOIN objective_templates t ON t.code = o.template WHERE o.player_id = player AND o.day = current_date),
        'achievements', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', a.code, 'name', a.name, 'description', a.description,
                'target', a.target, 'progress', least(a.target, emp_counter(player, a.counter)), 'reward', a.reward, 'effects', a.effects,
                'done', p.player_id IS NOT NULL) ORDER BY p.player_id IS NULL, a.sort, a.code), '[]')
            FROM achievements a LEFT JOIN player_achievements p ON p.player_id = player AND p.code = a.code),
        'collections', (SELECT coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'name', s.name, 'description', s.description, 'reward', s.reward,
                'effects', s.effects, 'done', EXISTS (SELECT 1 FROM player_sets x WHERE x.player_id = player AND x.set_code = s.code),
                'items', (SELECT jsonb_agg(jsonb_build_object('code', c.code, 'name', c.name, 'tier', c.tier,
                        'count', coalesce((SELECT count FROM player_collectibles pc WHERE pc.player_id = player AND pc.code = c.code), 0)) ORDER BY c.tier, c.code)
                    FROM collectibles c WHERE c.set_code = s.code)) ORDER BY s.sort, s.code), '[]') FROM collection_sets s));
END $$;

CREATE FUNCTION emp_goals_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE o player_objectives; t objective_templates; line text;
BEGIN
    IF act <> 'claim' THEN PERFORM api_fail(404, 'not found'); END IF;
    SELECT * INTO o FROM player_objectives WHERE id = (body->>'id')::bigint AND player_id = player FOR UPDATE;
    IF o.id IS NULL THEN PERFORM api_fail(404, 'no such objective'); END IF;
    IF o.claimed THEN PERFORM api_fail(409, 'already claimed'); END IF;
    IF o.day <> current_date THEN PERFORM api_fail(409, 'that was yesterday''s'); END IF;
    SELECT * INTO t FROM objective_templates WHERE code = o.template;
    IF emp_counter(player, t.counter) - o.baseline < o.target THEN PERFORM api_fail(409, 'not done yet'); END IF;
    UPDATE player_objectives SET claimed = true WHERE id = o.id;
    PERFORM emp_credit(player, o.reward, 'objectives');
    PERFORM api_add_xp(player, o.xp);
    PERFORM emp_track(player, 'objectives_done', 1);
    line := format('Objective done: +%s, +%s XP.', emp_usd(o.reward), o.xp);
    RETURN emp_goals_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- territory and organisations

CREATE FUNCTION emp_org_of(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$ SELECT org_id FROM org_members WHERE player_id = player $$;

-- influence now (it fades with time)
CREATE FUNCTION emp_infl_now(points double precision, at timestamptz) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT points * power(0.5, extract(epoch FROM now() - at) / 86400.0 / setting_num('territory.half_life_days', 3))
$$;

-- 043's stub: adds influence where something happened (gains shrink as a holder grows)
CREATE OR REPLACE FUNCTION emp_influence_add(player bigint, place jsonb, amount double precision) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE ar text := place->>'hood'; cur double precision;
BEGIN
    IF ar IS NULL OR amount <= 0 OR NOT guest_can(player, 'territory') THEN RETURN; END IF;
    SELECT emp_infl_now(points, updated_at) INTO cur FROM influence WHERE player_id = player AND influence.area = ar;
    cur := coalesce(cur, 0);
    INSERT INTO influence (player_id, area, region_id, points, updated_at)
    VALUES (player, ar, (place->>'region')::int, cur + amount * (1 + emp_mod(player, 'territory.gain')) / (1 + cur / setting_num('territory.soft_cap', 1500)), now())
    ON CONFLICT (player_id, area) DO UPDATE SET points = EXCLUDED.points, updated_at = now(), region_id = coalesce(EXCLUDED.region_id, influence.region_id);
    PERFORM emp_track(player, 'influence', amount);
END $$;

-- who holds an area: players are grouped by organisation; the top group needs control_min and a lead over the next
CREATE FUNCTION emp_area_holder(a text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH g AS (
        SELECT coalesce('o' || m.org_id, 'p' || i.player_id) AS grp, max(m.org_id) AS org_id, min(i.player_id) AS player_id,
               sum(emp_infl_now(i.points, i.updated_at)) AS pts
        FROM influence i LEFT JOIN org_members m ON m.player_id = i.player_id
        WHERE i.area = a GROUP BY 1),
    r AS (SELECT *, row_number() OVER (ORDER BY pts DESC) AS n FROM g)
    SELECT jsonb_build_object('org', r1.org_id, 'player', CASE WHEN r1.org_id IS NULL THEN r1.player_id END,
        'name', coalesce((SELECT name FROM orgs WHERE id = r1.org_id), (SELECT username FROM players WHERE id = r1.player_id)),
        'points', round(r1.pts::numeric, 1), 'next', round(coalesce(r2.pts, 0)::numeric, 1),
        'controls', r1.pts >= setting_num('territory.control_min', 60) AND r1.pts >= setting_num('territory.lead', 1.25) * coalesce(r2.pts, 0))
    FROM r r1 LEFT JOIN r r2 ON r2.n = 2 WHERE r1.n = 1
$$;

CREATE FUNCTION emp_controls(player bigint, a text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce((h->>'controls')::boolean AND (((h->>'player')::bigint = player) OR ((h->>'org')::bigint = emp_org_of(player))), false)
    FROM (SELECT emp_area_holder(a) AS h) x
$$;

-- 043's stub: the bonus for doing business where you (or your organisation) hold the area
CREATE OR REPLACE FUNCTION emp_territory_bonus(player bigint, place jsonb, what text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN place IS NULL OR place->>'hood' IS NULL THEN 0
                WHEN emp_controls(player, place->>'hood') THEN setting_num('territory.bonus', 0.15) * (1 + emp_mod(player, 'territory.bonus'))
                ELSE 0 END
$$;

-- staff working the streets
CREATE FUNCTION emp_territory_settle(player bigint, until_at timestamptz, since timestamptz) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s staff; h double precision := greatest(0, extract(epoch FROM least(now(), until_at) - since) / 3600.0);
BEGIN
    IF h <= 0 THEN RETURN; END IF;
    FOR s IN SELECT * FROM staff WHERE player_id = player AND assignment = 'territory' LOOP
        PERFORM emp_influence_add(player, s.assign_key::jsonb, setting_num('territory.staff_per_hour', 1.5) * h * emp_staff_eff(s, 'territory'));
    END LOOP;
END $$;

CREATE FUNCTION emp_territory_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w jsonb := emp_where(player);
BEGIN
    RETURN jsonb_build_object('here', w,
        'holder', CASE WHEN w->>'hood' IS NOT NULL THEN emp_area_holder(w->>'hood') END,
        'mine', CASE WHEN w->>'hood' IS NOT NULL THEN (SELECT round(emp_infl_now(points, updated_at)::numeric, 1) FROM influence WHERE player_id = player AND area = w->>'hood') END,
        'areas', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'points')::float8 DESC), '[]') FROM (
            SELECT jsonb_build_object('area', i.area, 'region', i.region_id, 'points', round(emp_infl_now(i.points, i.updated_at)::numeric, 1),
                'holder', emp_area_holder(i.area), 'controls', emp_controls(player, i.area)) AS x
            FROM influence i WHERE i.player_id = player AND emp_infl_now(i.points, i.updated_at) >= 0.5 LIMIT 30) y),
        'bonus', setting_num('territory.bonus', 0.15) * (1 + emp_mod(player, 'territory.bonus')),
        'controlMin', setting_num('territory.control_min', 60), 'lead', setting_num('territory.lead', 1.25),
        'workers', (SELECT count(*) FROM staff WHERE player_id = player AND assignment = 'territory'),
        'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'name', k.name, 'text', k.text, 'mods', k.mods, 'endsAt', e.ends_at,
                'region', e.region_id)), '[]')
            FROM world_events e JOIN event_kinds k ON k.code = e.kind WHERE e.ends_at > now() AND e.starts_at <= now()
              AND (e.region_id IS NULL OR e.region_id = coalesce((w->>'region')::int, emp_region_of(player)))),
        'org', emp_org_view(player));
END $$;

CREATE FUNCTION emp_org_view(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'org', (SELECT jsonb_build_object('id', o.id, 'name', o.name, 'tag', o.tag, 'leader', o.leader_id, 'role', m.role,
                'members', (SELECT jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username, 'role', x.role) ORDER BY x.joined_at)
                            FROM org_members x JOIN players p ON p.id = x.player_id WHERE x.org_id = o.id))
            FROM org_members m JOIN orgs o ON o.id = m.org_id WHERE m.player_id = player),
        'invites', (SELECT coalesce(jsonb_agg(jsonb_build_object('org', o.id, 'name', o.name, 'tag', o.tag)), '[]')
            FROM org_invites i JOIN orgs o ON o.id = i.org_id WHERE i.player_id = player),
        'cost', ceil(setting_num('org.cost', 25000) * emp_index()), 'maxMembers', setting_num('org.max_members', 12))
$$;

CREATE FUNCTION emp_org_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine org_members; o orgs; who bigint; line text; cost bigint;
BEGIN
    IF NOT guest_can(player, 'organization') THEN PERFORM api_fail(403, guest_message('organization')); END IF;
    SELECT * INTO mine FROM org_members WHERE player_id = player;
    IF act = 'create' THEN
        IF mine.org_id IS NOT NULL THEN PERFORM api_fail(409, 'leave your organisation first'); END IF;
        IF coalesce(btrim(body->>'name'), '') !~ '^[A-Za-z0-9 ''&.-]{3,30}$' THEN PERFORM api_fail(400, 'a name of 3 to 30 letters, digits or spaces'); END IF;
        IF upper(coalesce(body->>'tag', '')) !~ '^[A-Z0-9]{2,5}$' THEN PERFORM api_fail(400, 'a tag of 2 to 5 letters or digits'); END IF;
        IF EXISTS (SELECT 1 FROM orgs WHERE lower(name) = lower(btrim(body->>'name')) OR tag = upper(body->>'tag')) THEN
            PERFORM api_fail(409, 'that name or tag is taken');
        END IF;
        cost := ceil(setting_num('org.cost', 25000) * emp_index());
        PERFORM emp_pay(player, cost, 'organisation');
        INSERT INTO orgs (name, tag, leader_id) VALUES (btrim(body->>'name'), upper(body->>'tag'), player) RETURNING * INTO o;
        INSERT INTO org_members (org_id, player_id, role) VALUES (o.id, player, 'leader');
        PERFORM emp_log(player, 'org.create', jsonb_build_object('org', o.id, 'cost', cost));
        line := format('%s [%s] is founded.', o.name, o.tag);
    ELSIF act = 'invite' THEN
        IF mine.org_id IS NULL OR mine.role = 'member' THEN PERFORM api_fail(403, 'only leaders and officers invite'); END IF;
        SELECT id INTO who FROM players WHERE lower(username) = lower(btrim(coalesce(body->>'username', ''))) AND NOT is_guest;
        IF who IS NULL THEN PERFORM api_fail(404, 'no such player'); END IF;
        IF EXISTS (SELECT 1 FROM org_members WHERE player_id = who) THEN PERFORM api_fail(409, 'they are in an organisation already'); END IF;
        IF (SELECT count(*) FROM org_members WHERE org_id = mine.org_id) >= setting_num('org.max_members', 12) THEN PERFORM api_fail(409, 'your organisation is full'); END IF;
        INSERT INTO org_invites (org_id, player_id, by_id) VALUES (mine.org_id, who, player) ON CONFLICT DO NOTHING;
        PERFORM emp_note(who, 'org.invite', format('%s invites you to join %s.', (SELECT username FROM players WHERE id = player),
            (SELECT name FROM orgs WHERE id = mine.org_id)));
        line := 'Invitation sent.';
    ELSIF act = 'join' THEN
        IF mine.org_id IS NOT NULL THEN PERFORM api_fail(409, 'leave your organisation first'); END IF;
        IF NOT EXISTS (SELECT 1 FROM org_invites WHERE org_id = (body->>'org')::bigint AND player_id = player) THEN PERFORM api_fail(403, 'you need an invitation'); END IF;
        IF (SELECT count(*) FROM org_members WHERE org_id = (body->>'org')::bigint) >= setting_num('org.max_members', 12) THEN PERFORM api_fail(409, 'that organisation is full'); END IF;
        INSERT INTO org_members (org_id, player_id) VALUES ((body->>'org')::bigint, player);
        DELETE FROM org_invites WHERE player_id = player;
        line := format('You joined %s.', (SELECT name FROM orgs WHERE id = (body->>'org')::bigint));
    ELSIF act = 'leave' THEN
        IF mine.org_id IS NULL THEN PERFORM api_fail(409, 'you are not in one'); END IF;
        DELETE FROM org_members WHERE player_id = player;
        IF mine.role = 'leader' THEN
            UPDATE org_members SET role = 'leader' WHERE player_id = (SELECT player_id FROM org_members WHERE org_id = mine.org_id ORDER BY role = 'officer' DESC, joined_at LIMIT 1);
            UPDATE orgs SET leader_id = (SELECT player_id FROM org_members WHERE org_id = mine.org_id AND role = 'leader') WHERE id = mine.org_id;
            DELETE FROM orgs WHERE id = mine.org_id AND NOT EXISTS (SELECT 1 FROM org_members WHERE org_id = mine.org_id);
        END IF;
        line := 'You left.';
    ELSIF act IN ('kick', 'promote') THEN
        IF mine.role <> 'leader' THEN PERFORM api_fail(403, 'only the leader can'); END IF;
        who := (body->>'player')::bigint;
        IF who = player OR NOT EXISTS (SELECT 1 FROM org_members WHERE org_id = mine.org_id AND player_id = who) THEN PERFORM api_fail(404, 'not a member'); END IF;
        IF act = 'kick' THEN
            DELETE FROM org_members WHERE player_id = who;
            line := 'Removed.';
        ELSE
            UPDATE org_members SET role = CASE WHEN role = 'officer' THEN 'member' ELSE 'officer' END WHERE player_id = who;
            line := 'Role changed.';
        END IF;
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_org_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- world events

-- 043's stub: what live events add to a modifier in a city
CREATE OR REPLACE FUNCTION emp_event_mod(region integer, k text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum((kd.mods->>k)::float8), 0)
    FROM world_events e JOIN event_kinds kd ON kd.code = e.kind
    WHERE e.ends_at > now() AND e.starts_at <= now() AND (e.region_id IS NULL OR e.region_id = region) AND kd.mods ? k
$$;

-- maybe starts an event (the sweep, once an hour)
CREATE FUNCTION emp_events_tick() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE k event_kinds; reg integer;
BEGIN
    IF (SELECT count(*) FROM world_events WHERE ends_at > now()) >= setting_num('events.max_active', 4) THEN RETURN; END IF;
    IF random() >= setting_num('events.chance_hour', 0.2) THEN RETURN; END IF;
    SELECT * INTO k FROM event_kinds ORDER BY -ln(random()) / weight LIMIT 1;
    IF k.code IS NULL THEN RETURN; END IF;
    IF k.scope = 'region' THEN
        -- a city where people play
        SELECT region_id INTO reg FROM (SELECT p.home_region_id AS region_id FROM players p WHERE p.last_seen_at > now() - interval '3 days'
                                        AND p.home_region_id IS NOT NULL) x GROUP BY region_id ORDER BY random() LIMIT 1;
        IF reg IS NULL THEN RETURN; END IF;
    END IF;
    INSERT INTO world_events (kind, region_id, ends_at) VALUES (k.code, reg, now() + make_interval(secs => k.hours * 3600));
    INSERT INTO events (region_id, player_id, kind, payload) VALUES (reg, NULL, 'empire.event', jsonb_build_object('name', k.name, 'text', k.text));
END $$;

-- ---------------------------------------------------------------- the economy

-- once an hour: statistics, and the price index nudged towards the target growth of money per active player
CREATE FUNCTION emp_economy_tick() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer; money double precision; per double precision; prev economy_stats; idx double precision := emp_index();
        growth double precision; step double precision := setting_num('economy.index_step', 0.02); hr timestamptz := date_trunc('hour', now());
BEGIN
    IF EXISTS (SELECT 1 FROM economy_stats WHERE at = hr) THEN RETURN; END IF;
    SELECT count(*), coalesce(sum(p.cash + p.bank + p.dirty_cash + coalesce(e.stash, 0)), 0) INTO n, money
    FROM players p LEFT JOIN player_empire e ON e.player_id = p.id
    WHERE p.last_seen_at > now() - make_interval(days => setting_num('empire.active_days', 30)::int) AND NOT p.is_guest;
    per := money / greatest(n, 1);
    SELECT * INTO prev FROM economy_stats WHERE at <= hr - interval '24 hours' ORDER BY at DESC LIMIT 1;
    IF prev.at IS NOT NULL AND prev.per_player > 0 AND n >= 5 THEN
        growth := per / prev.per_player - 1;   -- over about a day
        -- money growing faster than the target makes things dearer, slower makes them cheaper (bounded, gradual)
        idx := emp_clamp(idx * (1 + emp_clamp((growth - setting_num('empire.money_target_growth', 0.04)) * 0.25, -step, step)),
                         setting_num('empire.index_min', 0.8), setting_num('empire.index_max', 3));
        UPDATE settings SET value = round(idx::numeric, 4)::text WHERE key = 'empire.price_index';
    END IF;
    INSERT INTO economy_stats (at, active_players, money, per_player, price_index, income, spending)
    SELECT hr, n, money, per, idx, coalesce(sum(amount) FILTER (WHERE amount > 0), 0), coalesce(-sum(amount) FILTER (WHERE amount < 0), 0)
    FROM emp_flows WHERE hour = hr - interval '1 hour';
    DELETE FROM emp_flows WHERE hour < now() - interval '14 days';
END $$;

-- ---------------------------------------------------------------- settlement, the sweep

-- Brings everything of one player up to now. While away, production, automation, research and routes stop at the
-- offline window after the last visit (salaries and upkeep keep running: they are the reason to come back).
CREATE FUNCTION emp_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE e player_empire := emp_player(player); until_at timestamptz; b businesses;
BEGIN
    PERFORM 1 FROM player_empire WHERE player_id = player FOR UPDATE;
    until_at := e.active_at + make_interval(secs => (emp_offline_hours(player) * 3600)::int);
    PERFORM emp_staff_settle(player);
    PERFORM emp_vehicles_settle(player);
    FOR b IN SELECT * FROM businesses WHERE player_id = player ORDER BY id FOR UPDATE LOOP
        PERFORM emp_business_settle(b, until_at);
    END LOOP;
    PERFORM emp_routes_settle(player, until_at);
    PERFORM emp_automation_settle(player, until_at);
    PERFORM emp_activity_settle(player);
    PERFORM emp_research_settle(player, until_at);
    PERFORM emp_course_settle(player);
    PERFORM emp_craft_settle(player);   -- 051: finished crafting jobs
    PERFORM emp_territory_settle(player, until_at, e.settled_at);
    PERFORM emp_loans_settle(player);
    PERFORM emp_contracts_settle(player);
    PERFORM emp_property_settle(player);   -- 049: tenants, insurance premiums, incidents, auctions
    PERFORM emp_achievements_check(player);
    PERFORM emp_rank_check(player);
    IF e.mods_at IS NULL OR e.mods_at < now() - interval '1 hour' THEN PERFORM emp_mods_refresh(player); END IF;
    UPDATE player_empire SET settled_at = now() WHERE player_id = player;
END $$;

-- 043's stub: research and HQ parts make the offline window longer
CREATE OR REPLACE FUNCTION emp_offline_hours(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT setting_num('empire.offline_hours', 10) + emp_mod(player, 'offline.hours') $$;

-- pg_cron every minute: players away whose empire has not been settled for a while, events and the economy hourly
CREATE FUNCTION emp_sweep(lim integer DEFAULT 200) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE pid bigint; n integer := 0;
BEGIN
    FOR pid IN SELECT player_id FROM player_empire
               WHERE settled_at < now() - make_interval(mins => setting_num('empire.settle_minutes', 5)::int)
                 AND active_at > now() - make_interval(days => setting_num('empire.active_days', 30)::int)
               ORDER BY settled_at LIMIT lim LOOP
        BEGIN
            PERFORM emp_settle(pid);
        EXCEPTION WHEN OTHERS THEN
            -- one broken empire must not stop the rest; it is retried next time
            UPDATE player_empire SET settled_at = now() WHERE player_id = pid;
            INSERT INTO emp_audit (player_id, action, detail) VALUES (pid, 'settle.error', jsonb_build_object('error', SQLERRM));
        END;
        n := n + 1;
    END LOOP;
    IF NOT EXISTS (SELECT 1 FROM economy_stats WHERE at = date_trunc('hour', now())) THEN
        PERFORM emp_events_tick();
        PERFORM emp_economy_tick();
    END IF;
    UPDATE market_orders SET status = 'expired' WHERE status = 'open' AND expires_at < now();
    PERFORM emp_auctions_settle();   -- 049
    RETURN n;
END $$;

-- ---------------------------------------------------------------- overview, notes, finance

CREATE FUNCTION emp_overview(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE e player_empire := emp_player(player); nw bigint := emp_net_worth(player); r ranks; nx ranks; p players;
BEGIN
    SELECT * INTO p FROM players WHERE id = player;
    SELECT * INTO r FROM ranks WHERE code = e.rank;
    SELECT * INTO nx FROM ranks WHERE ord > coalesce(r.ord, 0) ORDER BY ord LIMIT 1;
    RETURN jsonb_build_object(
        'rank', jsonb_build_object('code', e.rank, 'name', coalesce(r.name, e.rank), 'ord', coalesce(r.ord, 0)),
        'next', CASE WHEN nx.code IS NOT NULL THEN jsonb_build_object('code', nx.code, 'name', nx.name, 'networth', nx.networth,
                    'missing', emp_req(player, nx.req)) END,
        'netWorth', nw, 'cash', p.cash, 'bank', p.bank, 'dirty', p.dirty_cash, 'stash', e.stash, 'level', p.level,
        'energy', round(energy_now(player)::numeric, 1)::float8, 'priceIndex', emp_index(),
        'offlineHours', emp_offline_hours(player),
        'perHour', (SELECT coalesce(jsonb_object_agg(category, round(total / 24.0)), '{}') FROM (
            SELECT category, sum(amount) AS total FROM emp_flows WHERE player_id = player AND hour >= date_trunc('hour', now()) - interval '23 hours'
            GROUP BY category) f),
        'counts', jsonb_build_object('staff', (SELECT count(*) FROM staff WHERE player_id = player),
            'businesses', (SELECT count(*) FROM businesses WHERE player_id = player),
            'vehicles', (SELECT count(*) FROM vehicles WHERE player_id = player),
            'properties', (SELECT count(*) FROM properties WHERE owner_player_id = player),
            'research', (SELECT count(*) FROM player_research WHERE player_id = player),
            'areas', (SELECT count(*) FROM influence i WHERE i.player_id = player AND emp_controls(player, i.area))),
        'busy', jsonb_build_object(
            'run', (SELECT jsonb_build_object('name', a.name, 'endsAt', ar.ends_at) FROM activity_runs ar JOIN activities a ON a.code = ar.code WHERE ar.player_id = player AND NOT ar.done),
            'research', (SELECT jsonb_build_object('name', n.name, 'progress', round(x.progress::numeric, 2), 'hours', n.hours) FROM research_active x JOIN research_nodes n ON n.code = x.code WHERE x.player_id = player),
            'course', (SELECT jsonb_build_object('name', c.name, 'endsAt', x.ends_at) FROM course_active x JOIN courses c ON c.code = x.code WHERE x.player_id = player)),
        'loans', (SELECT coalesce(sum(ceil(balance)), 0) FROM loans WHERE player_id = player AND status = 'open'),
        'unread', (SELECT count(*) FROM emp_notes WHERE player_id = player AND NOT read),
        'notes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'text', n.text, 'read', n.read, 'at', n.created_at) ORDER BY n.id DESC), '[]')
            FROM (SELECT * FROM emp_notes WHERE player_id = player ORDER BY id DESC LIMIT 12) n),
        'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', k.name, 'text', k.text, 'endsAt', w.ends_at, 'global', w.region_id IS NULL)), '[]')
            FROM world_events w JOIN event_kinds k ON k.code = w.kind
            WHERE w.ends_at > now() AND (w.region_id IS NULL OR w.region_id = emp_region_of(player))),
        'daily', emp_daily_badge(player),   -- 047
        'diplomacy', emp_alliance_badge(player),   -- 050
        'guest', p.is_guest);
END $$;

CREATE FUNCTION emp_finance(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'hours', (SELECT coalesce(jsonb_agg(jsonb_build_object('hour', h, 'in', i, 'out', o) ORDER BY h), '[]') FROM (
            SELECT hour AS h, sum(amount) FILTER (WHERE amount > 0 AND category <> 'dirty') AS i, -sum(amount) FILTER (WHERE amount < 0 AND category <> 'dirty') AS o
            FROM emp_flows WHERE player_id = player AND hour >= date_trunc('hour', now()) - interval '47 hours' GROUP BY hour) x),
        'categories', (SELECT coalesce(jsonb_agg(jsonb_build_object('category', category, 'amount', total) ORDER BY total DESC), '[]') FROM (
            SELECT category, sum(amount) AS total FROM emp_flows WHERE player_id = player AND hour >= date_trunc('hour', now()) - interval '23 hours'
            GROUP BY category) y),
        'economy', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', at, 'index', price_index, 'perPlayer', round(per_player)) ORDER BY at), '[]')
            FROM (SELECT * FROM economy_stats ORDER BY at DESC LIMIT 48) z))
$$;

-- ---------------------------------------------------------------- admin

CREATE FUNCTION emp_admin_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE line text; k event_kinds; who bigint;
BEGIN
    IF NOT coalesce((SELECT is_admin FROM players WHERE id = player), false) THEN PERFORM api_fail(403, 'admins only'); END IF;
    IF act = 'setting' THEN
        IF NOT EXISTS (SELECT 1 FROM settings WHERE key = body->>'key') THEN PERFORM api_fail(404, 'no such setting'); END IF;
        IF (body->>'value') !~ '^-?[0-9]+(\.[0-9]+)?$' THEN PERFORM api_fail(400, 'a number'); END IF;
        INSERT INTO admin_audit (admin_id, action, detail) VALUES (player, 'empire.setting',
            jsonb_build_object('key', body->>'key', 'from', (SELECT value FROM settings WHERE key = body->>'key'), 'to', body->>'value'));
        UPDATE settings SET value = body->>'value' WHERE key = body->>'key';
        line := format('%s = %s', body->>'key', body->>'value');
    ELSIF act = 'event' THEN
        SELECT * INTO k FROM event_kinds WHERE code = body->>'kind';
        IF k.code IS NULL THEN PERFORM api_fail(404, 'no such event'); END IF;
        INSERT INTO world_events (kind, region_id, ends_at, by_admin)
        VALUES (k.code, CASE WHEN k.scope = 'global' THEN NULL ELSE coalesce((body->>'region')::int, emp_region_of(player)) END,
                now() + make_interval(secs => coalesce((body->>'hours')::float8, k.hours) * 3600), player);
        INSERT INTO admin_audit (admin_id, action, detail) VALUES (player, 'empire.event', body);
        line := k.name || ' started.';
    ELSIF act = 'settle' THEN
        who := coalesce((body->>'player')::bigint, player);
        PERFORM emp_settle(who);
        line := 'Settled.';
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN jsonb_build_object('line', line, 'index', emp_index(),
        'settings', (SELECT jsonb_object_agg(key, value) FROM settings WHERE key ~ '^(empire|business|market|staff|activity|territory|research|bank|contracts|events|economy)\.'));
END $$;

-- ---------------------------------------------------------------- the router: /api/empire/*

CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE parts text[] := string_to_array(trim(both '/' FROM substr(path, length('/api/empire/') + 1)), '/');
        sec text := coalesce(parts[1], 'overview'); act text := parts[2]; b jsonb := coalesce(body, '{}');
BEGIN
    IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
    PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
    PERFORM emp_player(player);
    PERFORM emp_settle(player);
    UPDATE player_empire SET active_at = now() WHERE player_id = player;
    IF sec IN ('crafting', 'franchise') THEN RETURN emp_craft_route(player, method, sec, act, b); END IF;   -- 051
    IF sec = 'alliances' THEN RETURN CASE WHEN method = 'GET' OR act IS NULL THEN emp_alliances_view(player) ELSE emp_alliance_action(player, act, b) END; END IF;   -- 050
    IF method = 'GET' OR act IS NULL THEN
        IF sec = 'overview' THEN RETURN emp_overview(player);
        ELSIF sec = 'activities' THEN RETURN emp_activities_view(player);
        ELSIF sec = 'staff' THEN RETURN emp_staff_view(player);
        ELSIF sec = 'vehicles' THEN RETURN emp_vehicles_view(player);
        ELSIF sec = 'businesses' THEN RETURN emp_businesses_view(player);
        ELSIF sec = 'market' THEN RETURN emp_market_view(player, b);
        ELSIF sec = 'research' THEN RETURN emp_research_view(player);
        ELSIF sec = 'hq' THEN RETURN emp_hq_view(player);
        ELSIF sec = 'bank' THEN RETURN emp_bank_view(player);
        ELSIF sec = 'contracts' THEN RETURN emp_contracts_view(player);
        ELSIF sec = 'goals' THEN RETURN emp_goals_view(player);
        ELSIF sec = 'territory' THEN RETURN emp_territory_view(player);
        ELSIF sec = 'finance' THEN RETURN emp_finance(player);
        ELSIF sec = 'daily' THEN RETURN emp_daily_view(player);      -- 047
        ELSIF sec IN ('property', 'auctions', 'insurance') THEN RETURN emp_property_view(player);   -- 049
        END IF;
        PERFORM api_fail(404, 'not found');
    END IF;
    IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) AND sec NOT IN ('notes', 'staff', 'research', 'bank', 'admin', 'daily') THEN
        PERFORM api_fail(423, 'you are in jail');
    END IF;
    IF sec = 'activities' AND act = 'start' THEN RETURN emp_activity_start(player, b);
    ELSIF sec = 'daily' AND act = 'claim' THEN RETURN emp_daily_claim(player);
    ELSIF sec = 'daily' AND act = 'spin' THEN RETURN emp_daily_spin(player, b);
    ELSIF sec IN ('property', 'auctions', 'insurance') THEN RETURN emp_property_action(player, sec, act, b);   -- 049
    ELSIF sec = 'staff' THEN RETURN emp_staff_action(player, act, b);
    ELSIF sec = 'vehicles' THEN RETURN emp_vehicle_action(player, act, b);
    ELSIF sec = 'business' AND act = 'view' THEN RETURN emp_business_json(emp_business_get(player, b), true);
    ELSIF sec = 'business' THEN RETURN emp_business_action(player, act, b);
    ELSIF sec = 'routes' THEN RETURN emp_route_action(player, act, b);
    ELSIF sec = 'market' AND act = 'history' THEN RETURN emp_market_history(player, b);
    ELSIF sec = 'market' AND act = 'view' THEN RETURN emp_market_view(player, b);
    ELSIF sec = 'market' THEN RETURN emp_market_action(player, act, b);
    ELSIF sec = 'research' THEN RETURN emp_research_action(player, act, b);
    ELSIF sec = 'hq' THEN RETURN emp_hq_action(player, act, b);
    ELSIF sec = 'bank' THEN RETURN emp_bank_action(player, act, b);
    ELSIF sec = 'contracts' THEN RETURN emp_contract_action(player, act, b);
    ELSIF sec = 'goals' THEN RETURN emp_goals_action(player, act, b);
    ELSIF sec = 'org' THEN RETURN emp_org_action(player, act, b);
    ELSIF sec = 'notes' AND act = 'read' THEN
        UPDATE emp_notes SET read = true WHERE player_id = player AND NOT read;
        RETURN jsonb_build_object('read', true);
    ELSIF sec = 'admin' THEN RETURN emp_admin_action(player, act, b);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

-- the SQL API (public.openwar_api on Supabase) reaches it too
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_041;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/empire/%' THEN
        RETURN empire_request(api_player_of(coalesce(token, '')), method, path, body);
    END IF;
    RETURN api_route_041(method, path, query, body, token, ip);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'emp\_%' OR p.proname IN ('empire_request', 'api_route', 'api_route_041')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
