-- The empire layer, part 2: activities (with mastery, risk and automation), staff, and vehicles (docs/EMPIRE.md).
--
-- Activities are rows (content/activities.json → migration 046), each with a `mechanic` that decides what a success
-- does: clean cash, dirty cash with heat, goods into your storage, laundering, territory influence, recruiting, scouting,
-- crew jobs that need staff and a vehicle, smuggling. Runs are timed by the server and settle when read or swept, like
-- 039's training. Mastery per activity makes it quicker, safer and better paid and unlocks perks. With research and a
-- trained hand, an employee can run an activity for you: automation costs a salary and is capped while you are away.

INSERT INTO settings (key, value) VALUES
    ('activity.reach_m', '90'),              -- "near" a kind of building or place
    ('activity.mastery_step', '20'),         -- mastery level M needs step * M^2 * (1 + (tier - 1) / 2) XP
    ('activity.mastery_xp', '10'),           -- per success (a fail gives 40 %)
    ('activity.auto_mastery', '3'),          -- an activity can be automated from this mastery level
    ('activity.auto_xp_share', '0.4'),       -- mastery from automated runs
    ('activity.finds_base', '0.03'),         -- chance of a collectible on a success, before tier and awareness
    ('storage.base', '40'),                  -- units of goods a player can keep at home before upgrades
    ('staff.base_max', '3'),
    ('staff.base_direct', '3'),              -- staff a player can manage without managers
    ('staff.candidates', '5'),
    ('staff.refresh_hours', '6'),
    ('staff.refresh_cost', '500'),
    ('staff.signing_hours', '8'),            -- hiring costs this many hours of salary up front
    ('staff.quit_loyalty', '0'),
    ('staff.train_hours', '2'),
    ('staff.train_cost', '250'),
    ('vehicle.base_slots', '1'),
    ('vehicle.delivery_fee', '0.05'),        -- buying away from a car dealer
    ('vehicle.sell_share', '0.55')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------- activities

CREATE TABLE activities (
    code          text PRIMARY KEY,
    name          text NOT NULL,
    category      text NOT NULL,           -- hustle, crime, driving, physical, production, business, territory, crew, white_collar, smuggling
    tier          smallint NOT NULL DEFAULT 1,
    description   text NOT NULL DEFAULT '',
    mechanic      text NOT NULL CHECK (mechanic IN ('cash', 'crime', 'produce', 'launder', 'influence', 'recruit', 'scout', 'heist', 'smuggle')),
    energy        integer NOT NULL DEFAULT 5,
    seconds       integer NOT NULL DEFAULT 30,
    cooldown      integer NOT NULL DEFAULT 0,
    reward_min    bigint NOT NULL DEFAULT 0,
    reward_max    bigint NOT NULL DEFAULT 0,
    xp            integer NOT NULL DEFAULT 5,
    base_success  double precision NOT NULL DEFAULT 0.8,
    difficulty    integer NOT NULL DEFAULT 1,          -- the stat level it is pitched at
    stats         jsonb NOT NULL DEFAULT '{}',         -- weights of the stats that make it succeed
    stat_xp       jsonb NOT NULL DEFAULT '{}',         -- stat XP a success gives
    req           jsonb NOT NULL DEFAULT '{}',
    near          jsonb NOT NULL DEFAULT '[]',         -- building categories or place kinds it must be done near
    risk          jsonb NOT NULL DEFAULT '{}',         -- notoriety, wanted, arrest, jail_minutes, fine, energy_loss, staff_arrest, loss
    produces      jsonb NOT NULL DEFAULT '{}',         -- goods a success puts in storage
    consumes      jsonb NOT NULL DEFAULT '{}',         -- goods it takes from storage
    influence     double precision NOT NULL DEFAULT 0, -- territory points a success gives where it is done
    crew          integer NOT NULL DEFAULT 0,          -- idle staff it takes along
    vehicle       text,                                -- a vehicle class it needs
    automatable   boolean NOT NULL DEFAULT true,
    mastery_max   smallint NOT NULL DEFAULT 10,
    perks         jsonb NOT NULL DEFAULT '[]',         -- [{level, name, text, effects: {reward, success, speed, energy, heat, finds}}]
    sort          integer NOT NULL DEFAULT 100,
    enabled       boolean NOT NULL DEFAULT true
);
ALTER TABLE activities ENABLE ROW LEVEL SECURITY;

CREATE TABLE player_activities (
    player_id      bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code           text NOT NULL REFERENCES activities(code) ON DELETE CASCADE,
    xp             bigint NOT NULL DEFAULT 0,
    runs           integer NOT NULL DEFAULT 0,
    successes      integer NOT NULL DEFAULT 0,
    earned         bigint NOT NULL DEFAULT 0,
    cooldown_until timestamptz,
    PRIMARY KEY (player_id, code)
);
ALTER TABLE player_activities ENABLE ROW LEVEL SECURITY;

CREATE TABLE activity_runs (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code       text NOT NULL REFERENCES activities(code) ON DELETE CASCADE,
    started_at timestamptz NOT NULL DEFAULT now(),
    ends_at    timestamptz NOT NULL,
    energy     integer NOT NULL DEFAULT 0,
    crew       bigint[] NOT NULL DEFAULT '{}',
    vehicle_id bigint,
    place      jsonb,
    done       boolean NOT NULL DEFAULT false,
    outcome    jsonb
);
ALTER TABLE activity_runs ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX activity_runs_one ON activity_runs (player_id) WHERE NOT done;
CREATE INDEX activity_runs_player ON activity_runs (player_id, id DESC);

-- Goods: raw materials, parts, products and contraband, traded on the market and moved between businesses (045).
CREATE TABLE goods (
    code       text PRIMARY KEY,
    name       text NOT NULL,
    category   text NOT NULL CHECK (category IN ('raw', 'component', 'product', 'contraband')),
    volume     double precision NOT NULL DEFAULT 1,     -- storage units per unit
    base_price double precision NOT NULL,
    legal      boolean NOT NULL DEFAULT true,
    depth      double precision NOT NULL DEFAULT 500,   -- how much the market takes before the price moves a lot
    description text NOT NULL DEFAULT '',
    sort       integer NOT NULL DEFAULT 100
);
ALTER TABLE goods ENABLE ROW LEVEL SECURITY;

CREATE TABLE player_goods (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    good      text NOT NULL,
    qty       double precision NOT NULL DEFAULT 0 CHECK (qty >= 0),
    PRIMARY KEY (player_id, good)
);
ALTER TABLE player_goods ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- staff

CREATE TABLE staff_roles (
    code         text PRIMARY KEY,
    label        text NOT NULL,
    description  text NOT NULL,
    base_salary  integer NOT NULL,           -- per hour, at skill 30
    fits         text[] NOT NULL DEFAULT '{}', -- assignments it is best at
    sort         integer NOT NULL DEFAULT 100
);
ALTER TABLE staff_roles ENABLE ROW LEVEL SECURITY;

CREATE TABLE staff_names (kind text NOT NULL CHECK (kind IN ('first', 'last')), word text NOT NULL, PRIMARY KEY (kind, word));
ALTER TABLE staff_names ENABLE ROW LEVEL SECURITY;
INSERT INTO staff_names (kind, word) SELECT 'first', w FROM unnest(ARRAY['Ada','Amir','Ana','Arjun','Bea','Bram','Carmen','Chidi','Dara','Dmitri',
    'Elena','Emeka','Farah','Felix','Gia','Hana','Hugo','Ines','Ivo','Jada','Jonah','Kai','Kemal','Lena','Leo','Luz','Malik','Mara','Mateo','Mei',
    'Nadia','Nico','Noor','Olu','Omar','Paz','Priya','Quinn','Rafa','Rhea','Rosa','Sami','Sana','Soren','Tariq','Tess','Uma','Vera','Viktor','Wren',
    'Xavi','Yara','Yusuf','Zane','Zora','Bo','Cyrus','Dot','Ezra','Fern']) w ON CONFLICT DO NOTHING;
INSERT INTO staff_names (kind, word) SELECT 'last', w FROM unnest(ARRAY['Abara','Bellweather','Castellan','Drummond','Esposti','Falk','Garnet',
    'Halloran','Ibarra','Jansky','Kowal','Lindqvist','Marsh','Novak','Okafor','Pellegrini','Quill','Rasmussen','Sato','Tavares','Ulmer','Varga',
    'Whitlock','Xiong','Yilmaz','Zeller','Ashdown','Brennick','Corvo','Delacroix','Eklund','Fairweather','Grisham','Holt','Iverson','Juarez',
    'Kincaid','Lorne','Moreau','Nakamura','Orsini','Petrakis','Rourke','Sorensen','Thorne','Vance','Wexley','Yates','Abernethy','Bassi',
    'Coyle','Duarte','Ferro','Gallo','Hendry','Kerrigan','Mbeki','Nadler','Osei','Pryce']) w ON CONFLICT DO NOTHING;

CREATE TABLE staff (
    id              bigserial PRIMARY KEY,
    player_id       bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name            text NOT NULL,
    role            text NOT NULL REFERENCES staff_roles(code),
    skill           double precision NOT NULL CHECK (skill BETWEEN 0 AND 100),
    xp              double precision NOT NULL DEFAULT 0,
    level           integer NOT NULL DEFAULT 1,
    salary          integer NOT NULL,
    loyalty         double precision NOT NULL DEFAULT 50,
    morale          double precision NOT NULL DEFAULT 70,
    traits          text[] NOT NULL DEFAULT '{}',
    manager_id      bigint REFERENCES staff(id) ON DELETE SET NULL,
    assignment      text NOT NULL DEFAULT 'none' CHECK (assignment IN ('none', 'business', 'property', 'activity', 'route', 'research', 'territory', 'crew')),
    assign_id       bigint,
    assign_key      text,
    unavailable_until timestamptz,          -- arrested, or away training
    paid_until      timestamptz NOT NULL DEFAULT now(),
    unpaid          bigint NOT NULL DEFAULT 0,
    hired_at        timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
CREATE INDEX staff_player ON staff (player_id);
CREATE INDEX staff_assigned ON staff (assignment, assign_id);

CREATE TABLE staff_candidates (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    name       text NOT NULL,
    role       text NOT NULL REFERENCES staff_roles(code),
    skill      double precision NOT NULL,
    salary     integer NOT NULL,
    traits     text[] NOT NULL DEFAULT '{}',
    expires_at timestamptz NOT NULL
);
ALTER TABLE staff_candidates ENABLE ROW LEVEL SECURITY;
CREATE INDEX staff_candidates_player ON staff_candidates (player_id);

CREATE TABLE activity_automations (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    code        text NOT NULL REFERENCES activities(code) ON DELETE CASCADE,
    staff_id    bigint NOT NULL UNIQUE REFERENCES staff(id) ON DELETE CASCADE,
    place       jsonb,
    settled_at  timestamptz NOT NULL DEFAULT now(),
    carry       double precision NOT NULL DEFAULT 0,
    runs        bigint NOT NULL DEFAULT 0,
    earned      bigint NOT NULL DEFAULT 0,
    UNIQUE (player_id, code)
);
ALTER TABLE activity_automations ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- vehicles

CREATE TABLE vehicle_models (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    class       text NOT NULL,              -- bike, car, van, truck, semi, sports, armored
    speed_kmh   double precision NOT NULL,
    cargo       double precision NOT NULL,  -- units of goods
    fuel_per_km double precision NOT NULL,
    price       bigint NOT NULL,
    upkeep_hour double precision NOT NULL,
    wear        double precision NOT NULL DEFAULT 0.5,   -- condition lost per trip
    req         jsonb NOT NULL DEFAULT '{}',
    description text NOT NULL DEFAULT '',
    sort        integer NOT NULL DEFAULT 100
);
ALTER TABLE vehicle_models ENABLE ROW LEVEL SECURITY;

CREATE TABLE vehicle_parts (
    code       text PRIMARY KEY,
    name       text NOT NULL,
    description text NOT NULL DEFAULT '',
    max_level  integer NOT NULL DEFAULT 5,
    cost_share double precision NOT NULL,    -- of the model's price, per level
    effects    jsonb NOT NULL,               -- per level: speed, cargo, fuel, wear, security
    sort       integer NOT NULL DEFAULT 100
);
ALTER TABLE vehicle_parts ENABLE ROW LEVEL SECURITY;

CREATE TABLE vehicles (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    model      text NOT NULL REFERENCES vehicle_models(code),
    condition  double precision NOT NULL DEFAULT 100 CHECK (condition BETWEEN 0 AND 100),
    parts      jsonb NOT NULL DEFAULT '{}',
    paid       bigint NOT NULL DEFAULT 0,
    upkeep_at  timestamptz NOT NULL DEFAULT now(),
    bought_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
CREATE INDEX vehicles_player ON vehicles (player_id);

-- a vehicle's numbers with its parts: speed, cargo, fuel per km, wear
CREATE FUNCTION emp_vehicle_stat(v vehicles, what text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE what
        WHEN 'speed' THEN m.speed_kmh * (1 + coalesce(x.speed, 0))
        WHEN 'cargo' THEN m.cargo * (1 + coalesce(x.cargo, 0))
        WHEN 'fuel' THEN m.fuel_per_km * greatest(0.3, 1 + coalesce(x.fuel, 0))
        WHEN 'wear' THEN m.wear * greatest(0.2, 1 + coalesce(x.wear, 0))
        WHEN 'security' THEN coalesce(x.security, 0) END
    FROM vehicle_models m,
         LATERAL (SELECT sum((p.effects->>'speed')::float8 * (v.parts->>p.code)::int) AS speed,
                         sum((p.effects->>'cargo')::float8 * (v.parts->>p.code)::int) AS cargo,
                         sum((p.effects->>'fuel')::float8 * (v.parts->>p.code)::int) AS fuel,
                         sum((p.effects->>'wear')::float8 * (v.parts->>p.code)::int) AS wear,
                         sum((p.effects->>'security')::float8 * (v.parts->>p.code)::int) AS security
                  FROM vehicle_parts p WHERE v.parts ? p.code) x
    WHERE m.code = v.model
$$;

-- ---------------------------------------------------------------- activity numbers

CREATE FUNCTION emp_mastery_level_of(xp bigint, tier integer, maxlvl integer) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT least(maxlvl, floor(sqrt(greatest(xp, 0) / (20.0 * (1 + (tier - 1) / 2.0))))::int)
$$;
CREATE FUNCTION emp_mastery_xp_for(lvl integer, tier integer) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$ SELECT ceil(20.0 * (1 + (tier - 1) / 2.0) * lvl * lvl)::bigint $$;

CREATE FUNCTION emp_mastery_level(player bigint, act text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT emp_mastery_level_of(pa.xp, a.tier, a.mastery_max) FROM player_activities pa JOIN activities a ON a.code = pa.code
                     WHERE pa.player_id = player AND pa.code = act), 0)
$$;

CREATE FUNCTION emp_effects_add_all(list jsonb) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE acc jsonb := '{}'; e jsonb;
BEGIN
    FOR e IN SELECT * FROM jsonb_array_elements(coalesce(list, '[]')) LOOP
        acc := emp_effects_add(acc, e);
    END LOOP;
    RETURN acc;
END $$;

-- perks unlocked at a mastery level, added up
CREATE FUNCTION emp_perks(a activities, lvl integer) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce((SELECT emp_effects_add_all(jsonb_agg(p->'effects')) FROM jsonb_array_elements(a.perks) p WHERE (p->>'level')::int <= lvl), '{}')
$$;

-- Everything a player would get from an activity now: energy, seconds, success, reward range, heat, mastery.
CREATE FUNCTION emp_activity_calc(player bigint, a activities) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE m integer := emp_mastery_level(player, a.code); pk jsonb := emp_perks(a, emp_mastery_level(player, a.code));
        skill double precision := 0; wsum double precision := 0; s text; w double precision; success double precision;
        rmult double precision; tmult double precision; emult double precision;
BEGIN
    FOR s, w IN SELECT key, value::text::double precision FROM jsonb_each(a.stats) LOOP
        skill := skill + w * stat_level(player, s);
        wsum := wsum + w;
    END LOOP;
    skill := CASE WHEN wsum > 0 THEN skill / wsum ELSE a.difficulty END;
    success := emp_clamp(a.base_success + 0.015 * least(30, skill - a.difficulty) + 0.015 * m
        + emp_mod(player, 'activity.success') + emp_mod(player, 'activity.success.' || a.category)
        + coalesce((pk->>'success')::float8, 0), 0.05, 0.97);
    rmult := (1 + 0.04 * m) * (1 + emp_mod(player, 'activity.reward') + coalesce((pk->>'reward')::float8, 0));
    tmult := greatest(0.25, (1 - least(0.3, 0.03 * m)) * (1 - emp_mod(player, 'activity.speed') - coalesce((pk->>'speed')::float8, 0)));
    emult := greatest(0.3, (1 - 0.025 * m - coalesce((pk->>'energy')::float8, 0)) * (1 - emp_mod(player, 'activity.energy')));
    RETURN jsonb_build_object(
        'mastery', m, 'perks', pk, 'skill', round(skill::numeric, 1),
        'energy', ceil(a.energy * emult)::int,
        'seconds', greatest(3, round(a.seconds * tmult))::int,
        'success', round(success::numeric, 3)::float8,
        'rewardMin', floor(a.reward_min * rmult)::bigint, 'rewardMax', floor(a.reward_max * rmult)::bigint,
        'heat', round((greatest(0.05, 1 - emp_mod(player, 'activity.heat')) * greatest(0.1, 1 + coalesce((pk->>'heat')::float8, 0)))::numeric, 3)::float8,
        'finds', setting_num('activity.finds_base', 0.03) * sqrt(a.tier) * (1 + emp_mod(player, 'activity.finds') + coalesce((pk->>'finds')::float8, 0)));
END $$;

-- is the player near what the activity needs (a kind of building or place)? NULL list = anywhere
CREATE FUNCTION emp_near(player bigint, near jsonb) RETURNS boolean
LANGUAGE plpgsql STABLE AS $$
DECLARE here geometry; r double precision := setting_num('activity.reach_m', 90); kinds text[];
BEGIN
    IF near IS NULL OR jsonb_array_length(near) = 0 THEN RETURN true; END IF;
    here := travel_position(player);
    IF here IS NULL THEN RETURN false; END IF;
    kinds := ARRAY(SELECT jsonb_array_elements_text(near));
    RETURN EXISTS (SELECT 1 FROM properties p WHERE p.category = ANY (kinds) AND p.centroid && ST_Expand(here, 0.002)
                   AND ST_DWithin(p.centroid::geography, here::geography, r))
        OR EXISTS (SELECT 1 FROM venues v WHERE v.kind = ANY (kinds) AND v.place && ST_Expand(here, 0.002)
                   AND ST_DWithin(v.place::geography, here::geography, r));
END $$;

CREATE FUNCTION emp_storage_max(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT setting_num('storage.base', 40) * (1 + emp_mod(player, 'storage.goods')) $$;
CREATE FUNCTION emp_storage_used(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce(sum(pg.qty * coalesce(g.volume, 1)), 0) FROM player_goods pg LEFT JOIN goods g ON g.code = pg.good WHERE pg.player_id = player
$$;
-- puts goods in the player's storage (as much as fits); returns what fitted
CREATE FUNCTION emp_goods_put(player bigint, good text, qty double precision) RETURNS double precision
LANGUAGE plpgsql AS $$
DECLARE vol double precision := coalesce((SELECT volume FROM goods WHERE code = good), 1); fit double precision;
BEGIN
    fit := least(qty, greatest(0, emp_storage_max(player) - emp_storage_used(player)) / greatest(vol, 0.001));
    IF fit <= 0 THEN RETURN 0; END IF;
    INSERT INTO player_goods (player_id, good, qty) VALUES (player, good, fit)
    ON CONFLICT ON CONSTRAINT player_goods_pkey DO UPDATE SET qty = player_goods.qty + EXCLUDED.qty;
    RETURN fit;
END $$;
CREATE FUNCTION emp_goods_take(player bigint, good text, qty double precision) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
    UPDATE player_goods SET qty = player_goods.qty - emp_goods_take.qty WHERE player_id = player AND player_goods.good = emp_goods_take.good AND player_goods.qty >= emp_goods_take.qty - 1e-9;
    IF NOT FOUND THEN RETURN false; END IF;
    UPDATE player_goods SET qty = 0 WHERE player_id = player AND player_goods.good = emp_goods_take.good AND player_goods.qty < 1e-9;
    RETURN true;
END $$;

-- staff numbers
CREATE FUNCTION emp_staff_available(s staff) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT s.unavailable_until IS NULL OR s.unavailable_until <= now() $$;

CREATE FUNCTION emp_staff_eff(s staff, task text DEFAULT NULL) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN NOT emp_staff_available(s) THEN 0 ELSE
        (0.4 + 0.6 * s.skill / 100.0) * (0.5 + 0.5 * s.morale / 100.0)
        * (1 + coalesce((SELECT 0.08 + 0.12 * m.skill / 100.0 FROM staff m WHERE m.id = s.manager_id AND emp_staff_available(m)), 0))
        * (1 + emp_mod(s.player_id, 'staff.productivity'))
        * CASE WHEN task IS NULL OR coalesce(task = ANY ((SELECT fits FROM staff_roles WHERE code = s.role)::text[]), false) THEN 1 ELSE 0.6 END END
$$;

CREATE FUNCTION emp_staff_max(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT floor(setting_num('staff.base_max', 3) + emp_mod(player, 'staff.max'))::int $$;
CREATE FUNCTION emp_staff_direct(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT floor(setting_num('staff.base_direct', 3) + emp_mod(player, 'staff.direct'))::int $$;
CREATE FUNCTION emp_manager_span(m staff) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$ SELECT 2 + m.level / 2 $$;

CREATE FUNCTION emp_staff_json(s staff) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'roleLabel', r.label, 'skill', round(s.skill::numeric, 1)::float8,
        'level', s.level, 'xp', round(s.xp::numeric)::float8, 'nextXp', (100 * s.level * s.level),
        'salary', s.salary, 'loyalty', round(s.loyalty::numeric)::float8, 'morale', round(s.morale::numeric)::float8,
        'traits', to_jsonb(s.traits), 'managerId', s.manager_id, 'assignment', s.assignment, 'assignId', s.assign_id,
        'assignKey', s.assign_key, 'available', emp_staff_available(s), 'unavailableUntil', s.unavailable_until,
        'productivity', round((emp_staff_eff(s) * 100)::numeric)::float8, 'unpaid', s.unpaid,
        'reports', (SELECT count(*) FROM staff x WHERE x.manager_id = s.id), 'span', CASE WHEN s.role = 'manager' THEN emp_manager_span(s) END)
    FROM staff_roles r WHERE r.code = s.role
$$;

-- a made-up person
CREATE FUNCTION emp_staff_name() RETURNS text
LANGUAGE sql VOLATILE AS $$
    SELECT (SELECT word FROM staff_names WHERE kind = 'first' ORDER BY random() LIMIT 1) || ' ' ||
           (SELECT word FROM staff_names WHERE kind = 'last' ORDER BY random() LIMIT 1)
$$;

-- ---------------------------------------------------------------- activity outcomes

-- What successes and fails of an activity give and cost, done by the player (auto = false, 1 run) or by an employee
-- (auto = true, many runs added up). Returns a summary for the page and the notifications.
CREATE FUNCTION emp_activity_apply(player bigint, a activities, calc jsonb, wins integer, fails integer, place jsonb,
                                   auto boolean, worker bigint DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE heat double precision := (calc->>'heat')::float8; amount bigint := 0; lost bigint := 0; i integer;
        rmin bigint := (calc->>'rewardMin')::bigint; rmax bigint := (calc->>'rewardMax')::bigint; out jsonb := '{}';
        g text; q double precision; fitted double precision; goods_out jsonb := '{}'; stash bigint; dirty bigint; take bigint;
        fee double precision; cap double precision; jailed boolean := false; arrested integer := 0; tb double precision;
        mxp double precision; found text; k text; v double precision; c staff;
BEGIN
    IF wins > 0 THEN
        tb := 1 + coalesce(emp_territory_bonus(player, place, 'activity'), 0) + coalesce(emp_event_mod((place->>'region')::int, 'activity.reward'), 0);
        IF wins <= 20 THEN
            FOR i IN 1..wins LOOP amount := amount + rmin + floor(random() * (rmax - rmin + 1))::bigint; END LOOP;
        ELSE
            amount := round(wins * (rmin + rmax) / 2.0 * (0.9 + random() * 0.2));
        END IF;
        amount := floor(amount * tb * CASE WHEN auto THEN (SELECT emp_staff_eff(s, 'activity') FROM staff s WHERE s.id = worker) ELSE 1 END);
        CASE a.mechanic
        WHEN 'cash', 'influence', 'scout' THEN
            IF auto THEN PERFORM emp_credit(player, amount, 'activities'); ELSE PERFORM emp_credit_cash(player, amount, 'activities'); END IF;
        WHEN 'crime', 'heist' THEN
            lost := emp_dirty(player, amount, auto);
        WHEN 'produce', 'smuggle' THEN
            FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(a.produces) LOOP
                fitted := emp_goods_put(player, g, q * wins * tb);
                goods_out := goods_out || jsonb_build_object(g, round(fitted::numeric, 1));
            END LOOP;
            IF amount > 0 THEN
                IF a.mechanic = 'smuggle' THEN lost := emp_dirty(player, amount, auto);
                ELSIF auto THEN PERFORM emp_credit(player, amount, 'activities');
                ELSE PERFORM emp_credit_cash(player, amount, 'activities'); END IF;
            END IF;
        WHEN 'launder' THEN
            cap := amount * (1 + emp_mod(player, 'launder.rate')
                   + 0.5 * (SELECT count(*) FROM businesses b JOIN business_types t ON t.code = b.type WHERE b.player_id = player AND t.launder_rate > 0));
            SELECT pe.stash INTO stash FROM player_empire pe WHERE pe. player_id = player FOR UPDATE;
            SELECT dirty_cash INTO dirty FROM players WHERE id = player;
            take := least(cap, stash + CASE WHEN auto THEN 0 ELSE dirty END)::bigint;
            fee := greatest(0.05, 0.35 - emp_mod(player, 'launder.fee') - 0.02 * (calc->>'mastery')::int);
            UPDATE player_empire SET stash = player_empire.stash - least(player_empire.stash, take) WHERE player_id = player;
            IF take > stash THEN UPDATE players SET dirty_cash = dirty_cash - (take - stash) WHERE id = player; END IF;
            amount := floor(take * (1 - fee));
            PERFORM emp_credit(player, amount, 'laundered');
            PERFORM emp_flow(player, 'dirty', -take);
            out := out || jsonb_build_object('laundered', take, 'fee', round(fee::numeric, 3));
        WHEN 'recruit' THEN
            INSERT INTO staff_candidates (player_id, name, role, skill, salary, traits, expires_at)
            SELECT player, emp_staff_name(), r.code, sk, ceil(r.base_salary * (0.6 + sk / 60.0) * emp_index())::int, '{}', now() + interval '1 day'
            FROM (SELECT code, base_salary FROM staff_roles ORDER BY random() LIMIT 1) r,
                 LATERAL (SELECT least(95, 40 + random() * 25 + 2 * (calc->>'mastery')::int) AS sk) x;
            IF amount > 0 THEN PERFORM emp_credit_cash(player, amount, 'activities'); END IF;
        END CASE;
        IF a.influence > 0 AND place IS NOT NULL THEN
            PERFORM emp_influence_add(player, place, a.influence * wins * CASE WHEN auto THEN 0.5 ELSE 1 END);
        END IF;
        -- heat on a success (an employee's work is traced back to you a little)
        IF coalesce((a.risk->>'notoriety')::float8, 0) > 0 THEN
            UPDATE players SET notoriety = notoriety + (a.risk->>'notoriety')::float8 * heat * wins * CASE WHEN auto THEN 0.15 ELSE 1 END,
                notoriety_at = now() WHERE id = player;
        END IF;
        IF NOT auto AND random() < coalesce((a.risk->>'wanted')::float8, 0) * heat THEN
            UPDATE players SET wanted = least(5, wanted + 1), wanted_at = now() WHERE id = player;
            out := out || '{"wanted": true}';
        END IF;
        UPDATE players SET reputation = reputation + a.tier * wins * CASE WHEN auto THEN 0 ELSE 1 END WHERE id = player;
        IF NOT auto THEN
            FOR k, v IN SELECT key, value::text::float8 FROM jsonb_each(a.stat_xp) LOOP
                INSERT INTO player_stats (player_id, stat, xp) VALUES (player, k, ceil(v * wins))
                ON CONFLICT (player_id, stat) DO UPDATE SET xp = player_stats.xp + EXCLUDED.xp;
            END LOOP;
        END IF;
        PERFORM api_add_xp(player, ceil(a.xp * wins * CASE WHEN auto THEN 0.25 ELSE 1 END)::bigint);
        IF random() < 1 - power(1 - (calc->>'finds')::float8 * CASE WHEN auto THEN 0.25 ELSE 1 END, least(wins, 50)) THEN
            found := emp_collect_drop(player, a.tier);
        END IF;
    END IF;
    IF fails > 0 THEN
        IF NOT auto THEN
            IF random() < coalesce((a.risk->>'arrest')::float8, 0) * heat THEN
                UPDATE players SET jailed_until = now() + make_interval(mins => coalesce((a.risk->>'jail_minutes')::int, 10)),
                    wanted = 0 WHERE id = player;
                jailed := true;
            ELSIF coalesce((a.risk->>'fine')::float8, 0) > 0 THEN
                lost := lost + emp_charge(player, ceil((rmin + rmax) / 2.0 * (a.risk->>'fine')::float8)::bigint, 'fines');
            END IF;
            IF coalesce((a.risk->>'energy_loss')::int, 0) > 0 THEN
                UPDATE players SET energy = greatest(0, energy_now(player) - (a.risk->>'energy_loss')::int), energy_at = now() WHERE id = player;
            END IF;
        ELSE
            IF random() < 1 - power(1 - coalesce((a.risk->>'staff_arrest')::float8, 0) * heat, fails) THEN
                UPDATE staff SET unavailable_until = now() + make_interval(mins => 6 * coalesce((a.risk->>'jail_minutes')::int, 30)) WHERE id = worker;
                arrested := 1;
            END IF;
        END IF;
        IF a.crew > 0 THEN
            FOR c IN SELECT * FROM staff WHERE player_id = player AND assignment = 'crew' AND assign_id = (place->>'run')::bigint LOOP
                IF random() < coalesce((a.risk->>'staff_arrest')::float8, 0.3) THEN
                    UPDATE staff SET unavailable_until = now() + make_interval(mins => 6 * coalesce((a.risk->>'jail_minutes')::int, 30)) WHERE id = c.id;
                    arrested := arrested + 1;
                END IF;
            END LOOP;
        END IF;
    END IF;
    mxp := (wins + 0.4 * fails) * setting_num('activity.mastery_xp', 10) * CASE WHEN auto THEN setting_num('activity.auto_xp_share', 0.4) ELSE 1 END;
    INSERT INTO player_activities (player_id, code, xp, runs, successes, earned)
    VALUES (player, a.code, ceil(mxp), wins + fails, wins, amount)
    ON CONFLICT (player_id, code) DO UPDATE SET xp = player_activities.xp + EXCLUDED.xp, runs = player_activities.runs + EXCLUDED.runs,
        successes = player_activities.successes + EXCLUDED.successes, earned = player_activities.earned + EXCLUDED.earned;
    PERFORM emp_track(player, 'activity_runs', wins + fails);
    PERFORM emp_track(player, 'activity_success', wins);
    IF a.category IN ('crime', 'crew', 'smuggling') THEN PERFORM emp_track(player, 'crime_success', wins); END IF;
    IF amount > 0 THEN PERFORM emp_track(player, 'earned_activities', amount); END IF;
    RETURN out || jsonb_build_object('wins', wins, 'fails', fails, 'amount', amount, 'lost', lost, 'goods', goods_out,
        'jailed', jailed, 'arrested', arrested, 'found', found, 'mechanic', a.mechanic);
END $$;

-- Finishes the player's own run when its time is up (read, or the sweep).
CREATE FUNCTION emp_activity_settle(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r activity_runs; a activities; calc jsonb; win boolean; res jsonb := NULL; c staff;
BEGIN
    FOR r IN SELECT * FROM activity_runs WHERE player_id = player AND NOT done AND ends_at <= now() FOR UPDATE LOOP
        SELECT * INTO a FROM activities WHERE code = r.code;
        calc := emp_activity_calc(player, a);
        win := random() < (calc->>'success')::float8;
        res := emp_activity_apply(player, a, calc, CASE WHEN win THEN 1 ELSE 0 END, CASE WHEN win THEN 0 ELSE 1 END,
                                  coalesce(r.place, '{}') || jsonb_build_object('run', r.id), false);
        UPDATE staff SET assignment = 'none', assign_id = NULL WHERE player_id = player AND assignment = 'crew' AND assign_id = r.id;
        IF r.vehicle_id IS NOT NULL THEN
            UPDATE vehicles v SET condition = greatest(0, condition - emp_vehicle_stat(v, 'wear') * 4) WHERE id = r.vehicle_id;
        END IF;
        res := res || jsonb_build_object('code', a.code, 'name', a.name, 'success', win);
        UPDATE activity_runs SET done = true, outcome = res WHERE id = r.id;
        UPDATE player_activities SET cooldown_until = r.ends_at + make_interval(secs => a.cooldown) WHERE player_id = player AND code = a.code;
        PERFORM emp_note(player, CASE WHEN win THEN 'activity.win' ELSE 'activity.fail' END, emp_activity_line(res));
    END LOOP;
    RETURN res;
END $$;

CREATE FUNCTION emp_activity_line(res jsonb) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN (res->>'success')::boolean THEN
        format('%s: done.', res->>'name')
        || CASE WHEN (res->>'amount')::bigint > 0 AND res->>'mechanic' NOT IN ('launder') THEN ' +' || emp_usd((res->>'amount')::bigint)
                || CASE WHEN res->>'mechanic' IN ('crime', 'heist', 'smuggle') THEN ' dirty' ELSE '' END ELSE '' END
        || CASE WHEN res->>'mechanic' = 'launder' THEN format(' Laundered %s into %s clean.', emp_usd((res->>'laundered')::bigint), emp_usd((res->>'amount')::bigint)) ELSE '' END
        || CASE WHEN res->'goods' <> '{}' THEN ' Goods: ' || (SELECT string_agg(value || ' ' || key, ', ') FROM jsonb_each_text(res->'goods')) || '.' ELSE '' END
        || CASE WHEN (res->>'lost')::bigint > 0 THEN ' ' || emp_usd((res->>'lost')::bigint) || ' would not fit and was lost.' ELSE '' END
        || CASE WHEN res->>'found' IS NOT NULL THEN ' Found: ' || (res->>'found') || '!' ELSE '' END
        || CASE WHEN (res->>'wanted')::boolean THEN ' Someone called the police: wanted!' ELSE '' END
    ELSE format('%s: it went wrong.', res->>'name')
        || CASE WHEN (res->>'jailed')::boolean THEN ' You were arrested.' ELSE '' END
        || CASE WHEN (res->>'lost')::bigint > 0 THEN ' Fined ' || emp_usd((res->>'lost')::bigint) || '.' ELSE '' END
        || CASE WHEN (res->>'arrested')::int > 0 THEN format(' %s of your crew were picked up.', res->>'arrested') ELSE '' END
    END
$$;

-- Employees running activities: runs added up over the time since the last settlement, within the offline window.
CREATE FUNCTION emp_automation_settle(player bigint, until_at timestamptz) RETURNS integer
LANGUAGE plpgsql AS $$
<<emp_automation_settle>>   -- labels this block, so emp_automation_settle.runs below names the variable, not the column
DECLARE au activity_automations; a activities; s staff; calc jsonb; secs double precision; runs double precision; n integer;
        p double precision; wins integer; res jsonb; total integer := 0; t1 timestamptz;
BEGIN
    FOR au IN SELECT * FROM activity_automations WHERE player_id = player FOR UPDATE LOOP
        SELECT * INTO a FROM activities WHERE code = au.code;
        SELECT * INTO s FROM staff WHERE id = au.staff_id;
        t1 := least(now(), until_at);
        IF a.code IS NULL OR NOT a.enabled OR t1 <= au.settled_at OR NOT emp_staff_available(s) THEN
            UPDATE activity_automations SET settled_at = greatest(settled_at, now()) WHERE id = au.id AND NOT emp_staff_available(s);
            UPDATE activity_automations SET settled_at = now() WHERE id = au.id AND t1 <= settled_at AND now() > settled_at AND until_at < now();
            CONTINUE;
        END IF;
        calc := emp_activity_calc(player, a);
        secs := ((calc->>'seconds')::int + a.cooldown) / greatest(0.05, emp_staff_eff(s, 'activity') * (1 + emp_mod(player, 'automation.efficiency')));
        runs := extract(epoch FROM t1 - au.settled_at) / greatest(secs, 3) + au.carry;
        n := floor(runs);
        IF n > 0 THEN
            p := (calc->>'success')::float8;
            wins := greatest(0, least(n, round(n * p + sqrt(n * p * (1 - p)) * (random() + random() + random() - 1.5) * 1.4)))::int;
            -- the inputs a run consumes come out of storage; stop where they run out
            IF a.consumes <> '{}' THEN
                n := least(n, coalesce((SELECT min(floor(coalesce(pg.qty, 0) / c.value::text::float8)) FROM jsonb_each(a.consumes) c
                                        LEFT JOIN player_goods pg ON pg.player_id = player AND pg.good = c.key), 0)::int);
                wins := least(wins, n);
                PERFORM emp_goods_take(player, c.key, c.value::text::float8 * n) FROM jsonb_each(a.consumes) c WHERE n > 0;
            END IF;
            IF n > 0 THEN
                res := emp_activity_apply(player, a, calc, wins, n - wins, au.place, true, s.id);
                UPDATE activity_automations SET runs = activity_automations.runs + n, earned = earned + (res->>'amount')::bigint WHERE id = au.id;
                IF (res->>'arrested')::int > 0 THEN
                    PERFORM emp_note(player, 'staff.arrested', format('%s was arrested doing %s for you.', s.name, lower(a.name)));
                END IF;
                total := total + n;
            END IF;
        END IF;
        UPDATE activity_automations SET carry = CASE WHEN n > 0 OR emp_automation_settle.runs < 1 THEN emp_automation_settle.runs - floor(emp_automation_settle.runs) ELSE 0 END, settled_at = now() WHERE id = au.id;
    END LOOP;
    RETURN total;
END $$;

-- ---------------------------------------------------------------- activities: views and actions

CREATE FUNCTION emp_activity_json(player bigint, a activities) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE calc jsonb := emp_activity_calc(player, a); pa player_activities; m integer; au activity_automations;
BEGIN
    SELECT * INTO pa FROM player_activities WHERE player_id = player AND code = a.code;
    m := (calc->>'mastery')::int;
    SELECT * INTO au FROM activity_automations WHERE player_id = player AND code = a.code;
    RETURN jsonb_build_object('code', a.code, 'name', a.name, 'category', a.category, 'tier', a.tier, 'description', a.description,
        'mechanic', a.mechanic, 'energy', calc->'energy', 'seconds', calc->'seconds', 'cooldown', a.cooldown,
        'cooldownUntil', CASE WHEN pa.cooldown_until > now() THEN pa.cooldown_until END,
        'rewardMin', calc->'rewardMin', 'rewardMax', calc->'rewardMax', 'success', calc->'success', 'heat', calc->'heat',
        'xp', a.xp, 'risk', a.risk, 'produces', a.produces, 'consumes', a.consumes, 'influence', a.influence,
        'crew', a.crew, 'vehicle', a.vehicle, 'near', a.near, 'nearOk', emp_near(player, a.near),
        'missing', emp_req(player, a.req), 'automatable', a.automatable,
        'mastery', jsonb_build_object('level', m, 'max', a.mastery_max, 'xp', coalesce(pa.xp, 0),
            'levelXp', emp_mastery_xp_for(m, a.tier), 'nextXp', emp_mastery_xp_for(m + 1, a.tier),
            'runs', coalesce(pa.runs, 0), 'successes', coalesce(pa.successes, 0), 'earned', coalesce(pa.earned, 0)),
        'perks', (SELECT coalesce(jsonb_agg(p || jsonb_build_object('unlocked', (p->>'level')::int <= m)), '[]') FROM jsonb_array_elements(a.perks) p),
        'automation', CASE WHEN au.id IS NOT NULL THEN jsonb_build_object('staff', au.staff_id, 'runs', au.runs, 'earned', au.earned,
            'staffName', (SELECT name FROM staff WHERE id = au.staff_id)) END);
END $$;

CREATE FUNCTION emp_activities_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r activity_runs;
BEGIN
    SELECT * INTO r FROM activity_runs WHERE player_id = player AND NOT done;
    RETURN jsonb_build_object(
        'energy', round(energy_now(player)::numeric, 1)::float8,
        'run', CASE WHEN r.id IS NOT NULL THEN jsonb_build_object('id', r.id, 'code', r.code, 'name', (SELECT name FROM activities WHERE code = r.code),
                    'startedAt', r.started_at, 'endsAt', r.ends_at) END,
        'last', (SELECT outcome FROM activity_runs WHERE player_id = player AND done ORDER BY id DESC LIMIT 1),
        'where', emp_where(player),
        'canAutomate', emp_mod(player, 'automation.unlocked') >= 1, 'autoMastery', setting_num('activity.auto_mastery', 3),
        'storage', jsonb_build_object('used', round(emp_storage_used(player)::numeric, 1), 'max', round(emp_storage_max(player)::numeric, 1),
            'goods', (SELECT coalesce(jsonb_object_agg(good, round(qty::numeric, 1)), '{}') FROM player_goods WHERE player_id = player AND qty > 0)),
        'stash', (SELECT stash FROM player_empire WHERE player_id = player), 'stashMax', emp_stash_max(player),
        'activities', (SELECT coalesce(jsonb_agg(emp_activity_json(player, a) ORDER BY a.tier, a.sort, a.code), '[]') FROM activities a WHERE a.enabled));
END $$;

CREATE FUNCTION emp_activity_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE a activities; calc jsonb; pa player_activities; e double precision; crew bigint[]; veh bigint; place jsonb; rid bigint;
        g text; q double precision;
BEGIN
    SELECT * INTO a FROM activities WHERE code = body->>'code' AND enabled;
    IF a.code IS NULL THEN PERFORM api_fail(404, 'no such activity'); END IF;
    IF EXISTS (SELECT 1 FROM activity_runs WHERE player_id = player AND NOT done) THEN
        PERFORM api_fail(409, 'you are already doing something: wait until it is done');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN PERFORM api_fail(423, 'you are in jail'); END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving' AND arrive_at > now()) THEN
        PERFORM api_fail(409, 'stop walking first');
    END IF;
    IF (training_active(player)).id IS NOT NULL THEN PERFORM api_fail(409, 'you are training'); END IF;
    PERFORM job_settle(player);   -- a finished job is paid first (job_settle_all runs only from pg_cron, if at all)
    IF EXISTS (SELECT 1 FROM jobs WHERE player_id = player AND status = 'working') THEN PERFORM api_fail(409, 'finish your job first'); END IF;
    IF a.category IN ('crime', 'crew', 'smuggling') AND NOT guest_can(player, 'street_crime') THEN
        PERFORM api_fail(403, guest_message('street_crime'));
    END IF;
    SELECT * INTO pa FROM player_activities WHERE player_id = player AND code = a.code;
    IF pa.cooldown_until > now() THEN
        PERFORM api_fail(409, format('not again yet: %s s', ceil(extract(epoch FROM pa.cooldown_until - now()))));
    END IF;
    PERFORM emp_req_need(player, a.req, a.name);
    IF NOT emp_near(player, a.near) THEN
        PERFORM api_fail(403, format('%s has to be done near: %s', a.name, (SELECT string_agg(x, ', ') FROM jsonb_array_elements_text(a.near) x)));
    END IF;
    FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(a.consumes) LOOP
        IF NOT emp_goods_take(player, g, q) THEN
            PERFORM api_fail(409, format('you need %s %s in storage', q, coalesce((SELECT name FROM goods WHERE code = g), g)));
        END IF;
    END LOOP;
    IF a.crew > 0 THEN
        crew := ARRAY(SELECT id FROM staff s WHERE s.player_id = player AND s.assignment = 'none' AND emp_staff_available(s)
                      ORDER BY skill DESC LIMIT a.crew);
        IF coalesce(array_length(crew, 1), 0) < a.crew THEN
            PERFORM api_fail(409, format('this takes a crew of %s idle staff', a.crew));
        END IF;
    END IF;
    IF a.vehicle IS NOT NULL THEN
        SELECT v.id INTO veh FROM vehicles v JOIN vehicle_models m ON m.code = v.model
        WHERE v.player_id = player AND m.class = a.vehicle AND v.condition >= 20
          AND NOT EXISTS (SELECT 1 FROM routes r WHERE r.vehicle_id = v.id AND r.active)
        ORDER BY v.condition DESC LIMIT 1;
        IF veh IS NULL THEN PERFORM api_fail(409, format('this needs a %s in working order (not on a delivery route)', a.vehicle)); END IF;
    END IF;
    calc := emp_activity_calc(player, a);
    e := energy_now(player);
    IF e < (calc->>'energy')::int THEN
        PERFORM api_fail(409, format('not enough energy: it takes %s and you have %s', calc->>'energy', floor(e)));
    END IF;
    UPDATE players SET energy = e - (calc->>'energy')::int, energy_at = now() WHERE id = player;
    place := emp_where(player);
    INSERT INTO activity_runs (player_id, code, ends_at, energy, crew, vehicle_id, place)
    VALUES (player, a.code, now() + make_interval(secs => (calc->>'seconds')::int), (calc->>'energy')::int, coalesce(crew, '{}'), veh, place)
    RETURNING id INTO rid;
    IF crew IS NOT NULL THEN
        UPDATE staff SET assignment = 'crew', assign_id = rid WHERE id = ANY (crew);
    END IF;
    INSERT INTO player_activities (player_id, code) VALUES (player, a.code) ON CONFLICT DO NOTHING;
    RETURN emp_activities_view(player) || jsonb_build_object('line', format('%s: back in %s s.', a.name, calc->>'seconds'));
END $$;

-- ---------------------------------------------------------------- staff: settlement

-- Salaries, morale, loyalty, experience; people quit when they are not paid or not looked after.
CREATE FUNCTION emp_staff_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s staff; due double precision := 0; paid bigint; ratio double precision; hours double precision; direct_cap integer;
        rank_direct integer := 0; managed boolean; target double precision; lvl integer; base_morale double precision;
BEGIN
    SELECT coalesce(sum(salary * extract(epoch FROM now() - paid_until) / 3600.0), 0) INTO due FROM staff WHERE player_id = player;
    IF due < 1 THEN RETURN; END IF;
    paid := emp_charge(player, ceil(due)::bigint, 'salaries');
    ratio := CASE WHEN due > 0 THEN least(1, paid / due) ELSE 1 END;
    direct_cap := emp_staff_direct(player);
    base_morale := 55 + emp_mod(player, 'staff.morale');
    FOR s IN SELECT * FROM staff WHERE player_id = player ORDER BY id FOR UPDATE LOOP
        hours := extract(epoch FROM now() - s.paid_until) / 3600.0;
        IF s.manager_id IS NULL THEN rank_direct := rank_direct + 1; END IF;
        managed := (s.manager_id IS NOT NULL AND (SELECT count(*) FROM staff x WHERE x.manager_id = s.manager_id AND x.id <= s.id)
                        <= (SELECT emp_manager_span(m) FROM staff m WHERE m.id = s.manager_id))
                   OR (s.manager_id IS NULL AND rank_direct <= direct_cap);
        target := base_morale + CASE WHEN ratio >= 0.999 THEN 15 ELSE -45 * (1 - ratio) END + CASE WHEN managed THEN 10 ELSE -25 END
                  + CASE WHEN s.assignment = 'none' THEN -5 ELSE 0 END;
        s.morale := emp_clamp(target + (s.morale - target) * power(0.5, hours / 6), 0, 100);
        s.loyalty := emp_clamp(s.loyalty + hours / 24 * CASE WHEN ratio >= 0.999 AND s.morale >= 50 THEN 1.5
                                                            WHEN ratio < 0.5 OR s.morale < 25 THEN -12 ELSE -1 END
                                         + emp_mod(player, 'staff.loyalty') * hours / 24, 0, 100);
        s.unpaid := s.unpaid + round(s.salary * hours * (1 - ratio));
        IF ratio >= 0.999 THEN s.unpaid := 0; END IF;
        IF s.assignment <> 'none' AND emp_staff_available(s) THEN
            s.xp := s.xp + 10 * hours * (1 + emp_mod(player, 'staff.training_speed'));
        END IF;
        lvl := s.level;
        WHILE s.xp >= 100 * lvl * lvl AND lvl < 30 LOOP
            lvl := lvl + 1;
            s.skill := least(100, s.skill + 2.5);
        END LOOP;
        IF lvl > s.level THEN
            PERFORM emp_note(player, 'staff.level', format('%s reached level %s (skill %s).', s.name, lvl, round(s.skill::numeric)));
        END IF;
        IF s.loyalty <= setting_num('staff.quit_loyalty', 0) THEN
            PERFORM emp_note(player, 'staff.quit', format('%s quit: %s.', s.name, CASE WHEN s.unpaid > 0 THEN 'not paid' ELSE 'unhappy' END));
            UPDATE staff SET manager_id = NULL WHERE manager_id = s.id;
            DELETE FROM staff WHERE id = s.id;
            CONTINUE;
        END IF;
        UPDATE staff SET morale = s.morale, loyalty = s.loyalty, unpaid = s.unpaid, xp = s.xp, level = lvl, skill = s.skill,
            paid_until = now() WHERE id = s.id;
    END LOOP;
    IF ratio < 0.999 THEN
        PERFORM emp_note(player, 'staff.unpaid', format('Salaries short by %s: your people are unhappy.', emp_usd(due - paid)));
    END IF;
END $$;

-- vehicle upkeep (insurance, parking, servicing)
CREATE FUNCTION emp_vehicles_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE due double precision;
BEGIN
    SELECT coalesce(sum(m.upkeep_hour * extract(epoch FROM now() - v.upkeep_at) / 3600.0), 0) * emp_index() INTO due
    FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.player_id = player;
    IF due >= 1 THEN
        PERFORM emp_charge(player, floor(due)::bigint, 'vehicles');
        UPDATE vehicles SET upkeep_at = now() WHERE player_id = player;
    END IF;
END $$;

-- ---------------------------------------------------------------- staff: views and actions

CREATE FUNCTION emp_candidates_fill(player bigint, force boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer := setting_num('staff.candidates', 5)::int; e player_empire := emp_player(player); i integer; r staff_roles; sk double precision;
BEGIN
    DELETE FROM staff_candidates WHERE player_id = player AND expires_at < now();
    IF NOT force AND e.candidates_at > now() - make_interval(hours => setting_num('staff.refresh_hours', 6)::int) THEN RETURN; END IF;
    DELETE FROM staff_candidates WHERE player_id = player;
    FOR i IN 1..n LOOP
        SELECT * INTO r FROM staff_roles ORDER BY random() LIMIT 1;
        sk := least(95, 8 + random() * 30 + random() * 20 * (1 + emp_mod(player, 'recruit.quality')));
        INSERT INTO staff_candidates (player_id, name, role, skill, salary, traits, expires_at)
        VALUES (player, emp_staff_name(), r.code, sk,
                ceil(r.base_salary * (0.6 + sk / 60.0) * emp_index() * (1 - emp_mod(player, 'staff.salary')))::int,
                CASE WHEN random() < 0.25 THEN ARRAY[(ARRAY['loyal', 'quick learner', 'ambitious', 'steady', 'greedy'])[1 + floor(random() * 5)::int]] ELSE '{}' END,
                now() + make_interval(hours => setting_num('staff.refresh_hours', 6)::int * 2));
    END LOOP;
    UPDATE player_empire SET candidates_at = now() WHERE player_id = player;
END $$;

CREATE FUNCTION emp_staff_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM emp_candidates_fill(player, false);
    RETURN jsonb_build_object(
        'max', emp_staff_max(player), 'direct', emp_staff_direct(player),
        'payroll', (SELECT coalesce(sum(salary), 0) FROM staff WHERE player_id = player),
        'staff', (SELECT coalesce(jsonb_agg(emp_staff_json(s) ORDER BY s.id), '[]') FROM staff s WHERE s.player_id = player),
        'candidates', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'role', c.role, 'roleLabel', r.label,
                'skill', round(c.skill::numeric, 1)::float8, 'salary', c.salary, 'traits', to_jsonb(c.traits),
                'signing', ceil(c.salary * setting_num('staff.signing_hours', 8)), 'expiresAt', c.expires_at) ORDER BY c.skill DESC), '[]')
            FROM staff_candidates c JOIN staff_roles r ON r.code = c.role WHERE c.player_id = player),
        'refreshCost', ceil(setting_num('staff.refresh_cost', 500) * emp_index()),
        'nextFree', (SELECT candidates_at + make_interval(hours => setting_num('staff.refresh_hours', 6)::int) FROM player_empire WHERE player_id = player),
        'roles', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'description', description, 'fits', to_jsonb(fits)) ORDER BY sort) FROM staff_roles),
        'trainCost', ceil(setting_num('staff.train_cost', 250) * emp_index()), 'trainHours', setting_num('staff.train_hours', 2));
END $$;

CREATE FUNCTION emp_staff_get(player bigint, body jsonb) RETURNS staff
LANGUAGE plpgsql AS $$
DECLARE s staff;
BEGIN
    BEGIN
        SELECT * INTO s FROM staff WHERE id = (body->>'staff')::bigint AND player_id = player FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which employee?');
    END;
    IF s.id IS NULL THEN PERFORM api_fail(404, 'no such employee'); END IF;
    RETURN s;
END $$;

-- clears what an employee was doing (automation, route driving, crew)
CREATE FUNCTION emp_staff_unassign(s staff) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    DELETE FROM activity_automations WHERE staff_id = s.id;
    UPDATE routes SET driver_id = NULL, active = false WHERE driver_id = s.id;
    UPDATE staff SET assignment = 'none', assign_id = NULL, assign_key = NULL WHERE id = s.id;
END $$;

CREATE FUNCTION emp_staff_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE c staff_candidates; s staff; m staff; line text; cost bigint; kind text; a activities; w jsonb; b record; n integer;
BEGIN
    IF act = 'hire' THEN
        SELECT * INTO c FROM staff_candidates WHERE id = (body->>'candidate')::bigint AND player_id = player AND expires_at > now();
        IF c.id IS NULL THEN PERFORM api_fail(404, 'that person is no longer looking'); END IF;
        IF (SELECT count(*) FROM staff WHERE player_id = player) >= emp_staff_max(player) THEN
            PERFORM api_fail(409, format('you can manage %s people: train leadership, research management or upgrade your HQ office', emp_staff_max(player)));
        END IF;
        cost := ceil(c.salary * setting_num('staff.signing_hours', 8));
        PERFORM emp_pay(player, cost, 'hiring');
        INSERT INTO staff (player_id, name, role, skill, salary, traits, loyalty, morale)
        VALUES (player, c.name, c.role, c.skill, c.salary, c.traits, CASE WHEN 'loyal' = ANY (c.traits) THEN 70 ELSE 50 END, 70);
        DELETE FROM staff_candidates WHERE id = c.id;
        PERFORM emp_track(player, 'staff_hired', 1);
        line := format('%s joined you (signing %s).', c.name, emp_usd(cost));
    ELSIF act = 'refresh' THEN
        PERFORM emp_pay(player, ceil(setting_num('staff.refresh_cost', 500) * emp_index())::bigint, 'hiring');
        PERFORM emp_candidates_fill(player, true);
        line := 'New people are asking for work.';
    ELSE
        s := emp_staff_get(player, body);
        IF act = 'fire' THEN
            PERFORM emp_staff_unassign(s);
            UPDATE staff SET manager_id = NULL WHERE manager_id = s.id;
            PERFORM emp_pay(player, ceil(s.salary * 4)::bigint, 'severance');
            DELETE FROM staff WHERE id = s.id;
            line := format('%s is gone (four hours of pay as severance).', s.name);
        ELSIF act = 'manager' THEN
            IF body->>'manager' IS NULL OR body->>'manager' = '' THEN
                UPDATE staff SET manager_id = NULL WHERE id = s.id;
                line := format('%s reports to you now.', s.name);
            ELSE
                SELECT * INTO m FROM staff WHERE id = (body->>'manager')::bigint AND player_id = player;
                IF m.id IS NULL OR m.role <> 'manager' OR m.id = s.id THEN PERFORM api_fail(400, 'pick a manager'); END IF;
                IF m.manager_id = s.id THEN PERFORM api_fail(400, 'they cannot report to each other'); END IF;
                IF (SELECT count(*) FROM staff WHERE manager_id = m.id) >= emp_manager_span(m) THEN
                    PERFORM api_fail(409, format('%s can manage %s people at level %s', m.name, emp_manager_span(m), m.level));
                END IF;
                UPDATE staff SET manager_id = m.id WHERE id = s.id;
                line := format('%s reports to %s now.', s.name, m.name);
            END IF;
        ELSIF act = 'train' THEN
            IF NOT emp_staff_available(s) THEN PERFORM api_fail(409, format('%s is not available', s.name)); END IF;
            cost := ceil(setting_num('staff.train_cost', 250) * s.level * emp_index());
            PERFORM emp_pay(player, cost, 'staff_training');
            UPDATE staff SET skill = least(100, skill + 4 * (1 + emp_mod(player, 'staff.training_speed')) * CASE WHEN 'quick learner' = ANY (traits) THEN 1.5 ELSE 1 END),
                xp = xp + 50, unavailable_until = now() + make_interval(mins => (setting_num('staff.train_hours', 2) * 60 * sqrt(s.level))::int)
            WHERE id = s.id;
            line := format('%s is on a course (%s).', s.name, emp_usd(cost));
        ELSIF act = 'promote' THEN
            IF s.role = 'manager' THEN PERFORM api_fail(409, 'already a manager'); END IF;
            IF s.level < 3 THEN PERFORM api_fail(409, format('%s needs level 3 to become a manager', s.name)); END IF;
            PERFORM emp_staff_unassign(s);
            UPDATE staff SET role = 'manager', salary = ceil(salary * 1.5), loyalty = least(100, loyalty + 15), morale = least(100, morale + 15) WHERE id = s.id;
            line := format('%s is a manager now (salary %s/h).', s.name, emp_usd(ceil(s.salary * 1.5)));
        ELSIF act = 'raise' THEN
            cost := ceil(s.salary * 1.1);
            UPDATE staff SET salary = cost, loyalty = least(100, loyalty + 10), morale = least(100, morale + 10) WHERE id = s.id;
            line := format('%s now earns %s/h, and is grateful.', s.name, emp_usd(cost));
        ELSIF act = 'assign' THEN
            kind := coalesce(body->>'kind', 'none');
            PERFORM emp_staff_unassign(s);
            IF kind = 'none' THEN
                line := format('%s is free.', s.name);
            ELSIF kind = 'business' THEN
                SELECT * INTO b FROM businesses WHERE id = (body->>'id')::bigint AND player_id = player;
                IF b.id IS NULL THEN PERFORM api_fail(404, 'no such business of yours'); END IF;
                n := (SELECT count(*) FROM staff WHERE assignment = 'business' AND assign_id = b.id);
                IF n >= emp_business_staff_max(b) THEN PERFORM api_fail(409, format('%s has room for %s staff', b.name, n)); END IF;
                UPDATE staff SET assignment = 'business', assign_id = b.id WHERE id = s.id;
                line := format('%s works at %s.', s.name, b.name);
            ELSIF kind = 'property' THEN
                IF NOT EXISTS (SELECT 1 FROM properties WHERE id = (body->>'id')::bigint AND owner_player_id = player) THEN
                    PERFORM api_fail(404, 'no such property of yours');
                END IF;
                IF EXISTS (SELECT 1 FROM staff WHERE assignment = 'property' AND assign_id = (body->>'id')::bigint) THEN
                    PERFORM api_fail(409, 'that property already has a manager');
                END IF;
                UPDATE staff SET assignment = 'property', assign_id = (body->>'id')::bigint WHERE id = s.id;
                line := format('%s manages that property now.', s.name);
            ELSIF kind = 'activity' THEN
                SELECT * INTO a FROM activities WHERE code = body->>'code' AND enabled;
                IF a.code IS NULL THEN PERFORM api_fail(404, 'no such activity'); END IF;
                IF NOT a.automatable OR a.crew > 0 THEN PERFORM api_fail(409, a.name || ' cannot be handed to staff'); END IF;
                IF emp_mod(player, 'automation.unlocked') < 1 THEN
                    PERFORM api_fail(403, 'research Delegation (management) to hand activities to staff');
                END IF;
                IF emp_mastery_level(player, a.code) < setting_num('activity.auto_mastery', 3) THEN
                    PERFORM api_fail(403, format('master %s to level %s first: you have to know it to teach it', a.name, setting_num('activity.auto_mastery', 3)));
                END IF;
                PERFORM emp_req_need(player, a.req, a.name);
                IF (SELECT count(*) FROM activity_automations WHERE player_id = player) >= 1 + floor(emp_mod(player, 'automation.slots')) THEN
                    PERFORM api_fail(409, format('you can run %s automated activities: research more automation', 1 + floor(emp_mod(player, 'automation.slots'))));
                END IF;
                IF EXISTS (SELECT 1 FROM activity_automations WHERE player_id = player AND code = a.code) THEN
                    PERFORM api_fail(409, 'someone already does that');
                END IF;
                w := emp_where(player);
                IF NOT emp_near(player, a.near) THEN PERFORM api_fail(403, 'show them where: stand where it is done'); END IF;
                INSERT INTO activity_automations (player_id, code, staff_id, place) VALUES (player, a.code, s.id, w);
                UPDATE staff SET assignment = 'activity', assign_key = a.code WHERE id = s.id;
                line := format('%s does %s for you now.', s.name, lower(a.name));
            ELSIF kind = 'research' THEN
                UPDATE staff SET assignment = 'research' WHERE id = s.id;
                line := format('%s helps with research.', s.name);
            ELSIF kind = 'territory' THEN
                w := emp_where(player);
                IF w IS NULL OR w->>'hood' IS NULL THEN PERFORM api_fail(409, 'stand in the neighbourhood first'); END IF;
                IF NOT guest_can(player, 'territory') THEN PERFORM api_fail(403, guest_message('territory')); END IF;
                UPDATE staff SET assignment = 'territory', assign_key = w::text WHERE id = s.id;
                line := format('%s works the streets around %s for you.', s.name, coalesce(w->>'street', 'here'));
            ELSE
                PERFORM api_fail(400, 'assign to what?');
            END IF;
        ELSE
            PERFORM api_fail(404, 'not found');
        END IF;
    END IF;
    RETURN emp_staff_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- vehicles: views and actions

CREATE FUNCTION emp_vehicle_slots(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT floor(setting_num('vehicle.base_slots', 1) + emp_mod(player, 'vehicle.slots'))::int $$;

CREATE FUNCTION emp_vehicle_json(v vehicles) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN (SELECT jsonb_build_object('id', v.id, 'model', v.model, 'name', m.name, 'class', m.class, 'condition', round(v.condition::numeric)::float8,
        'speed', round(emp_vehicle_stat(v, 'speed')::numeric)::float8, 'cargo', round(emp_vehicle_stat(v, 'cargo')::numeric, 1)::float8,
        'fuel', round(emp_vehicle_stat(v, 'fuel')::numeric, 3)::float8, 'parts', v.parts, 'upkeep', m.upkeep_hour,
        'onRoute', EXISTS (SELECT 1 FROM routes r WHERE r.vehicle_id = v.id AND r.active),
        'repairCost', ceil(m.price * (100 - v.condition) / 100.0 * 0.3 * emp_index()),
        'value', floor(v.paid * setting_num('vehicle.sell_share', 0.55) * v.condition / 100.0))
    FROM vehicle_models m WHERE m.code = v.model);
END $$;

CREATE FUNCTION emp_vehicles_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    RETURN (SELECT jsonb_build_object('slots', emp_vehicle_slots(player),
        'atDealer', emp_near(player, '["cars"]'), 'deliveryFee', setting_num('vehicle.delivery_fee', 0.05),
        'owned', (SELECT coalesce(jsonb_agg(emp_vehicle_json(v) ORDER BY v.id), '[]') FROM vehicles v WHERE v.player_id = player),
        'models', (SELECT jsonb_agg(jsonb_build_object('code', m.code, 'name', m.name, 'class', m.class, 'speed', m.speed_kmh, 'cargo', m.cargo,
                'fuel', m.fuel_per_km, 'price', ceil(m.price * emp_index() * (1 - emp_mod(player, 'purchase.discount'))), 'upkeep', m.upkeep_hour,
                'description', m.description, 'missing', emp_req(player, m.req)) ORDER BY m.sort) FROM vehicle_models m),
        'parts', (SELECT jsonb_agg(jsonb_build_object('code', p.code, 'name', p.name, 'description', p.description, 'max', p.max_level,
                'costShare', p.cost_share, 'effects', p.effects) ORDER BY p.sort) FROM vehicle_parts p)));
END $$;

CREATE FUNCTION emp_vehicle_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE m vehicle_models; v vehicles; p vehicle_parts; cost bigint; lvl integer; line text;
BEGIN
    IF act = 'buy' THEN
        IF NOT guest_can(player, 'buy_vehicle') THEN PERFORM api_fail(403, guest_message('buy_vehicle')); END IF;
        SELECT * INTO m FROM vehicle_models WHERE code = body->>'model';
        IF m.code IS NULL THEN PERFORM api_fail(404, 'no such vehicle'); END IF;
        PERFORM emp_req_need(player, m.req, m.name);
        IF (SELECT count(*) FROM vehicles WHERE player_id = player) >= emp_vehicle_slots(player) THEN
            PERFORM api_fail(409, format('room for %s vehicles: upgrade your HQ garage or research fleet management', emp_vehicle_slots(player)));
        END IF;
        cost := ceil(m.price * emp_index() * (1 - emp_mod(player, 'purchase.discount'))
                     * CASE WHEN emp_near(player, '["cars"]') THEN 1 ELSE 1 + setting_num('vehicle.delivery_fee', 0.05) END);
        PERFORM emp_pay(player, cost, 'vehicle');
        INSERT INTO vehicles (player_id, model, paid) VALUES (player, m.code, cost);
        PERFORM emp_track(player, 'vehicles_bought', 1);
        line := format('You bought a %s for %s.', m.name, emp_usd(cost));
    ELSE
        BEGIN
            SELECT * INTO v FROM vehicles WHERE id = (body->>'id')::bigint AND player_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which vehicle?');
        END;
        IF v.id IS NULL THEN PERFORM api_fail(404, 'no such vehicle'); END IF;
        SELECT * INTO m FROM vehicle_models WHERE code = v.model;
        IF act = 'upgrade' THEN
            SELECT * INTO p FROM vehicle_parts WHERE code = body->>'part';
            IF p.code IS NULL THEN PERFORM api_fail(404, 'no such part'); END IF;
            lvl := coalesce((v.parts->>p.code)::int, 0);
            IF lvl >= p.max_level THEN PERFORM api_fail(409, 'that is as good as it gets'); END IF;
            cost := ceil(m.price * p.cost_share * (lvl + 1) * emp_index());
            PERFORM emp_pay(player, cost, 'vehicle');
            UPDATE vehicles SET parts = parts || jsonb_build_object(p.code, lvl + 1), paid = paid + cost / 2 WHERE id = v.id;
            line := format('%s: %s level %s (%s).', m.name, p.name, lvl + 1, emp_usd(cost));
        ELSIF act = 'repair' THEN
            cost := ceil(m.price * (100 - v.condition) / 100.0 * 0.3 * emp_index());
            PERFORM emp_pay(player, cost, 'repairs');
            UPDATE vehicles SET condition = 100 WHERE id = v.id;
            line := format('%s repaired (%s).', m.name, emp_usd(cost));
        ELSIF act = 'sell' THEN
            IF EXISTS (SELECT 1 FROM routes WHERE vehicle_id = v.id AND active) THEN PERFORM api_fail(409, 'take it off its route first'); END IF;
            cost := floor(v.paid * setting_num('vehicle.sell_share', 0.55) * v.condition / 100.0);
            DELETE FROM routes WHERE vehicle_id = v.id;
            DELETE FROM vehicles WHERE id = v.id;
            PERFORM emp_credit(player, cost, 'vehicle_sale');
            line := format('Sold the %s for %s.', m.name, emp_usd(cost));
        ELSE
            PERFORM api_fail(404, 'not found');
        END IF;
    END IF;
    RETURN emp_vehicles_view(player) || jsonb_build_object('line', line);
END $$;
