-- 051: crafting and franchises (docs/EMPIRE.md).
--
-- Crafting: recipes (craft_recipes, seeded here) turn goods into goods worth more, or into equipment. A recipe is made
-- at a workshop (one of your businesses of a listed type: its stock is used first, then your storage) or at home on a
-- workbench that research unlocks. Jobs wait in a queue and finish one after another; they are settled lazily (every
-- empire request settles the player, 046's emp_settle). The outcome is rolled when the job starts and only shown when
-- it is done: a failure chance (less with skill and research) and a quality tier (crude, standard, fine, masterwork)
-- that scales how much comes out. Skill is the best employee working at the workshop (the recipe's role counts in
-- full, others by half); research and trained stats add to it (craft.quality, craft.fail, craft.speed, craft.queue).
-- What is made goes to your storage (or the workshop's stock when storage is full) and sells on the market like any
-- other good.
--
-- Franchises: the owner of a business type (and the Franchising research) can turn it into a brand. Other players buy
-- a licence (a one-off fee, a share of which is a money sink) to open a branch of that type in a building they own, or
-- to bring a business of that type they already run under the brand. Branches pay a royalty on their business income
-- whenever it is settled (045's emp_business_settle calls emp_business_income); what cannot be paid becomes arrears.
-- The brand's level grows with the square root of its branches and adds a small bonus to the income of every branch
-- and of the owner's own businesses of that type. The owner sets the royalty within bounds; a raise only binds new
-- branches, a cut binds all. Termination: a franchisee can leave (an exit fee to the owner inside the minimum term,
-- arrears always settled), the owner can drop a branch (free when its arrears are over the limit, otherwise refunding
-- part of the fee), and closing the brand drops every branch the same way. A brand whose owner no longer runs that
-- type is suspended: no royalties, no new branches. All numbers are settings.

INSERT INTO settings (key, value) VALUES
    ('craft.queue_base', '2'),          -- jobs in the queue at once, before research
    ('craft.batch_max', '10'),          -- batches in one job
    ('craft.speed_staff', '0.5'),       -- a workshop employee at skill 100 makes jobs this much faster
    ('craft.skill_weight', '0.5'),      -- skill (0..1) adds this much to the quality score
    ('craft.quality_spread', '0.5'),    -- the random part of the quality score
    ('craft.tier_crude', '0.25'),       -- a score below this is crude ...
    ('craft.tier_fine', '0.65'),        -- ... at least this fine ...
    ('craft.tier_master', '0.95'),      -- ... at least this a masterwork
    ('craft.mult_crude', '0.7'),        -- output multiplier by quality
    ('craft.mult_fine', '1.25'),
    ('craft.mult_master', '1.6'),
    ('craft.fail_min', '0.02'),         -- failure chance never below this
    ('craft.fail_skill_cut', '0.6'),    -- full skill cuts the recipe's failure chance by this share
    ('craft.fail_refund', '0.4'),       -- share of the inputs saved from a failed job
    ('craft.cancel_refund', '0.75'),    -- share of the inputs back when a started job is cancelled (waiting jobs: all)
    ('craft.tool_bonus', '0.1'),        -- a tool kit in your storage adds this to the quality score
    ('craft.xp_mult', '1'),
    ('franchise.need_research', '1'),   -- 1: brands need the Franchising research
    ('franchise.royalty_min', '0.02'),
    ('franchise.royalty_max', '0.15'),
    ('franchise.fee_min', '5000'),      -- licence fee at least (x price index) ...
    ('franchise.fee_max_share', '2'),   -- ... and at most this many times the type's setup cost
    ('franchise.fee_tax', '0.1'),       -- share of each licence fee that leaves the economy
    ('franchise.max_branches', '40'),
    ('franchise.level_branches', '1'),  -- brand level = floor(sqrt(branches / this)) ...
    ('franchise.max_level', '5'),       -- ... up to this
    ('franchise.level_bonus', '0.02'),  -- per level: extra income for branches and the owner's own businesses of the type
    ('franchise.min_days', '7'),        -- minimum term: leaving before it costs the exit fee
    ('franchise.exit_fee_share', '0.5'),-- of the licence fee, paid to the owner when leaving inside the minimum term
    ('franchise.refund_share', '0.5'),  -- of the licence fee, refunded when the owner drops a branch in good standing
    ('franchise.arrears_limit', '5000'),-- unpaid royalties above this (x price index) let the owner drop a branch for free
    ('franchise.royalty_cooldown_h', '24') -- hours between royalty changes
ON CONFLICT (key) DO NOTHING;

-- crafted goods: products, and a new category, equipment
ALTER TABLE goods DROP CONSTRAINT IF EXISTS goods_category_check;
ALTER TABLE goods ADD CONSTRAINT goods_category_check CHECK (category IN ('raw', 'component', 'product', 'contraband', 'equipment'));
INSERT INTO goods (code, name, category, volume, base_price, legal, depth, description, sort) VALUES
    ('tailored_suit', 'Tailored suit', 'product', 0.5, 220, true, 200, 'Made to measure, sold to people who never ask the price.', 300),
    ('gift_hamper', 'Gift hamper', 'product', 1, 110, true, 400, 'Pastries, coffee and a bottle, in a basket with a bow.', 310),
    ('craft_gin', 'Craft gin', 'product', 0.2, 75, true, 400, 'Small batch, big label.', 320),
    ('performance_kit', 'Performance kit', 'component', 2, 480, true, 150, 'Tuned parts and a chip that ignores the warranty.', 330),
    ('smartphone', 'Smartphone', 'product', 0.2, 520, true, 200, 'Your own brand of phone.', 340),
    ('designer_bag', 'Designer handbag', 'contraband', 0.4, 340, false, 150, 'Indistinguishable from the real thing, almost.', 350),
    ('tool_kit', 'Tool kit', 'equipment', 1, 160, true, 200, 'Equipment. Kept in your storage it makes your crafting a little better.', 360),
    ('burner_phone', 'Burner phone', 'equipment', 0.1, 130, true, 300, 'Equipment. Prepaid, untraceable, disposable.', 370),
    ('body_armor', 'Body armour', 'equipment', 2, 420, true, 120, 'Equipment. Stitched plates that stop most things.', 380)
ON CONFLICT (code) DO NOTHING;

-- the crafting research branch (picked up by emp_mods_refresh and the research tab like any other node)
INSERT INTO research_nodes (code, name, branch, tier, description, cost, hours, req, effects, sort) VALUES
    ('workshop_basics', 'Workbench', 'crafting', 1, 'A workbench at home: tool kits and burner phones; one more crafting job in the queue.', 4000, 1, '{}', '{"craft.queue":1}', 400),
    ('artisanship', 'Artisanship', 'crafting', 2, 'Better crafted goods and fewer failures; body armour at home.', 15000, 4, '{"research":"workshop_basics"}', '{"craft.quality":0.15,"craft.fail":0.2}', 410),
    ('production_line', 'Production line', 'crafting', 3, 'Crafting 30% faster, two more jobs in the queue.', 45000, 8, '{"research":"artisanship"}', '{"craft.speed":0.3,"craft.queue":2}', 420)
ON CONFLICT (code) DO NOTHING;

-- trained stats help too (diminishing returns, 043)
INSERT INTO stat_mods (stat, mod_key, cap) VALUES
    ('dexterity', 'craft.quality', 0.15),
    ('intelligence', 'craft.fail', 0.3)
ON CONFLICT DO NOTHING;

CREATE TABLE craft_recipes (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    description text NOT NULL DEFAULT '',
    output      text NOT NULL REFERENCES goods(code),
    output_qty  double precision NOT NULL DEFAULT 1 CHECK (output_qty > 0),   -- per batch, at standard quality
    inputs      jsonb NOT NULL,                       -- {good: qty} per batch
    minutes     double precision NOT NULL CHECK (minutes > 0),               -- per batch
    cost        bigint NOT NULL DEFAULT 0,            -- per batch (x price index): power, wear, packaging
    stations    text[] NOT NULL DEFAULT '{}',         -- business types it is made at; empty: at home
    req         jsonb NOT NULL DEFAULT '{}',          -- research, licences, level ... (043's emp_req)
    skill_role  text REFERENCES staff_roles(code),    -- the employee role whose skill counts in full
    fail_chance double precision NOT NULL DEFAULT 0.1 CHECK (fail_chance BETWEEN 0 AND 1),
    xp          integer NOT NULL DEFAULT 0,           -- per batch
    enabled     boolean NOT NULL DEFAULT true,
    sort        integer NOT NULL DEFAULT 100
);
ALTER TABLE craft_recipes ENABLE ROW LEVEL SECURITY;

INSERT INTO craft_recipes (code, name, description, output, output_qty, inputs, minutes, cost, stations, req, skill_role, fail_chance, xp, sort) VALUES
    ('tailored_suit', 'Tailored suit', 'Four bolts of cloth and an off-the-rack suit to take apart.', 'tailored_suit', 1,
        '{"fabric":4,"clothing":1}', 45, 20, '{garment_workshop,clothing_store}', '{}', 'worker', 0.12, 20, 10),
    ('gift_hamper', 'Gift hamper', 'Baked goods, coffee and a bottle of liquor in a basket.', 'gift_hamper', 1,
        '{"baked_goods":8,"coffee":6,"liquor":1}', 20, 5, '{home_kitchen,bakery,coffee_shop}', '{}', 'worker', 0.05, 10, 20),
    ('craft_gin', 'Craft gin', 'Grain and botanicals, distilled twice.', 'craft_gin', 1,
        '{"grain":4,"produce":1}', 60, 10, '{brewery,still}', '{}', 'worker', 0.1, 15, 30),
    ('performance_kit', 'Performance kit', 'Auto parts and a circuit board, tuned.', 'performance_kit', 1,
        '{"auto_parts":4,"circuit_boards":1}', 90, 40, '{auto_salvage,chop_shop}', '{}', 'worker', 0.15, 35, 40),
    ('smartphone', 'Smartphone', 'Gadget guts in a new case with your logo.', 'smartphone', 1,
        '{"gadgets":1,"circuit_boards":2}', 120, 50, '{electronics_lab}', '{}', 'researcher', 0.18, 45, 50),
    ('designer_bag', 'Designer handbag', 'Counterfeit labels on a bag sewn to look the part.', 'designer_bag', 1,
        '{"counterfeits":3,"fabric":1}', 60, 15, '{counterfeit_workshop}', '{}', 'worker', 0.1, 30, 60),
    ('tool_kit', 'Tool kit', 'Scrap and a few parts, sorted into a box that makes everything easier.', 'tool_kit', 1,
        '{"scrap_metal":6,"auto_parts":1}', 30, 10, '{}', '{"research":"workshop_basics"}', NULL, 0.08, 15, 70),
    ('burner_phone', 'Burner phone', 'A circuit board in a cheap shell.', 'burner_phone', 1,
        '{"circuit_boards":1,"scrap_metal":1}', 25, 5, '{}', '{"research":"workshop_basics"}', NULL, 0.1, 10, 80),
    ('body_armor', 'Body armour', 'Fabric, resin and metal plates.', 'body_armor', 1,
        '{"fabric":6,"chemicals":2,"scrap_metal":4}', 120, 30, '{}', '{"research":"artisanship"}', NULL, 0.2, 40, 90)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE craft_jobs (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    recipe      text NOT NULL REFERENCES craft_recipes(code),
    business_id bigint REFERENCES businesses(id) ON DELETE SET NULL,   -- the workshop (NULL: at home)
    batches     integer NOT NULL CHECK (batches >= 1),
    inputs      jsonb NOT NULL,                       -- what was taken: {good: qty}
    cost        bigint NOT NULL DEFAULT 0,
    skill       double precision NOT NULL DEFAULT 0,  -- 0..1
    staff_id    bigint REFERENCES staff(id) ON DELETE SET NULL,
    starts_at   timestamptz NOT NULL,
    ends_at     timestamptz NOT NULL,
    status      text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'done', 'failed', 'cancelled')),
    roll_failed boolean NOT NULL,                     -- rolled at the start, shown at the end
    roll_tier   text NOT NULL CHECK (roll_tier IN ('crude', 'standard', 'fine', 'masterwork')),
    out_qty     double precision NOT NULL DEFAULT 0,
    delivered   double precision NOT NULL DEFAULT 0,  -- what of out_qty has been put away (storage full: the rest waits)
    result      jsonb,
    created_at  timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE craft_jobs ENABLE ROW LEVEL SECURITY;
CREATE INDEX craft_jobs_player ON craft_jobs (player_id, id DESC);
CREATE INDEX craft_jobs_due ON craft_jobs (player_id, ends_at) WHERE status = 'queued';

CREATE TABLE franchises (
    id            bigserial PRIMARY KEY,
    owner_id      bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    business_type text NOT NULL REFERENCES business_types(code),
    name          text NOT NULL,
    royalty       double precision NOT NULL,           -- share of a branch's business income
    fee           bigint NOT NULL,                     -- licence fee for a new branch
    open          boolean NOT NULL DEFAULT true,       -- taking new branches
    royalty_at    timestamptz NOT NULL DEFAULT now() - interval '100 days',   -- last royalty change
    earned        bigint NOT NULL DEFAULT 0,           -- royalties received
    fees          bigint NOT NULL DEFAULT 0,           -- licence fees received (after the tax)
    created_at    timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT franchises_owner_type UNIQUE (owner_id, business_type)
);
ALTER TABLE franchises ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX franchises_name ON franchises (lower(name));

CREATE TABLE franchise_branches (
    business_id   bigint PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
    franchise_id  bigint NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
    franchisee_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    royalty       double precision NOT NULL,           -- the rate this branch signed at (cuts apply, raises do not)
    fee_paid      bigint NOT NULL DEFAULT 0,
    paid          bigint NOT NULL DEFAULT 0,           -- royalties paid
    arrears       bigint NOT NULL DEFAULT 0,           -- royalties owed and not paid
    bonus         bigint NOT NULL DEFAULT 0,           -- brand bonus received
    last_royalty  bigint NOT NULL DEFAULT 0,
    joined_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE franchise_branches ENABLE ROW LEVEL SECURITY;
CREATE INDEX franchise_branches_franchise ON franchise_branches (franchise_id);
CREATE INDEX franchise_branches_franchisee ON franchise_branches (franchisee_id);

-- ================================================================ crafting

CREATE FUNCTION emp_craft_queue_max(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT floor(setting_num('craft.queue_base', 2) + emp_mod(player, 'craft.queue'))::int $$;

-- the skill a workshop brings to a recipe (0..1) and who brings it: the best employee working there
CREATE FUNCTION emp_craft_skill(r craft_recipes, biz bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT jsonb_build_object('skill', round(v::numeric, 3), 'staff', id, 'name', name) FROM (
        SELECT s.id, s.name, least(1, s.skill / 100.0 * CASE WHEN r.skill_role IS NULL OR s.role = r.skill_role THEN 1 ELSE 0.5 END
                                   * (0.5 + 0.5 * s.morale / 100.0)) AS v
        FROM staff s WHERE biz IS NOT NULL AND s.assignment = 'business' AND s.assign_id = biz AND emp_staff_available(s)
        ORDER BY 3 DESC LIMIT 1) x), jsonb_build_object('skill', 0))
$$;

CREATE FUNCTION emp_craft_fail_chance(player bigint, r craft_recipes, skill double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT greatest(setting_num('craft.fail_min', 0.02),
                    r.fail_chance * (1 - skill * setting_num('craft.fail_skill_cut', 0.6)) * (1 - least(0.9, emp_mod(player, 'craft.fail'))))
$$;

CREATE FUNCTION emp_craft_speed(player bigint, skill double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT greatest(0.1, 1 + emp_mod(player, 'craft.speed') + setting_num('craft.speed_staff', 0.5) * skill) $$;

-- the quality score before the random part
CREATE FUNCTION emp_craft_quality_base(player bigint, skill double precision) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT skill * setting_num('craft.skill_weight', 0.5) + emp_mod(player, 'craft.quality')
         + CASE WHEN coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = 'tool_kit'), 0) >= 1
                THEN setting_num('craft.tool_bonus', 0.1) ELSE 0 END
$$;

CREATE FUNCTION emp_craft_tier(score double precision) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN score >= setting_num('craft.tier_master', 0.95) THEN 'masterwork'
                WHEN score >= setting_num('craft.tier_fine', 0.65) THEN 'fine'
                WHEN score < setting_num('craft.tier_crude', 0.25) THEN 'crude'
                ELSE 'standard' END
$$;

CREATE FUNCTION emp_craft_mult(tier text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE tier WHEN 'crude' THEN setting_num('craft.mult_crude', 0.7) WHEN 'fine' THEN setting_num('craft.mult_fine', 1.25)
                     WHEN 'masterwork' THEN setting_num('craft.mult_master', 1.6) ELSE 1 END
$$;

-- chances of each tier for a base score (the random part is uniform over [0, spread])
CREATE FUNCTION emp_craft_odds(base double precision) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE sp double precision := greatest(setting_num('craft.quality_spread', 0.5), 1e-6);
        c double precision := setting_num('craft.tier_crude', 0.25); f double precision := setting_num('craft.tier_fine', 0.65);
        m double precision := setting_num('craft.tier_master', 0.95);
        pc double precision; pf double precision; pm double precision;
BEGIN
    pc := emp_clamp((c - base) / sp, 0, 1);
    pm := emp_clamp((base + sp - m) / sp, 0, 1);
    pf := emp_clamp((base + sp - f) / sp, 0, 1) - pm;
    RETURN jsonb_build_object('crude', round(pc::numeric, 3), 'standard', round((1 - pc - pf - pm)::numeric, 3),
                              'fine', round(pf::numeric, 3), 'masterwork', round(pm::numeric, 3));
END $$;

CREATE FUNCTION emp_craft_job_json(j craft_jobs) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', j.id, 'recipe', j.recipe, 'name', r.name, 'output', r.output,
        'outputName', (SELECT name FROM goods WHERE code = r.output), 'batches', j.batches, 'business', j.business_id,
        'businessName', (SELECT name FROM businesses WHERE id = j.business_id), 'skill', round(j.skill::numeric, 2),
        'staff', (SELECT name FROM staff WHERE id = j.staff_id), 'startsAt', j.starts_at, 'endsAt', j.ends_at, 'status', j.status,
        'running', j.status = 'queued' AND j.starts_at <= now(), 'cost', j.cost, 'inputs', j.inputs,
        'tier', CASE WHEN j.status IN ('done', 'failed') THEN j.roll_tier END,
        'qty', CASE WHEN j.status = 'done' THEN round(j.out_qty::numeric, 2) END,
        'waiting', CASE WHEN j.status = 'done' THEN round(greatest(0, j.out_qty - j.delivered)::numeric, 2) END,
        'result', j.result)
    FROM craft_recipes r WHERE r.code = j.recipe
$$;

-- puts finished goods away: storage first, then the workshop's stock; returns what is still waiting
CREATE FUNCTION emp_craft_deliver(j craft_jobs, g text, q double precision) RETURNS double precision
LANGUAGE plpgsql AS $$
DECLARE got double precision := 0; rest double precision := q;
BEGIN
    IF rest <= 1e-9 THEN RETURN 0; END IF;
    got := emp_goods_put(j.player_id, g, rest);
    rest := rest - got;
    IF rest > 1e-9 AND j.business_id IS NOT NULL AND EXISTS (SELECT 1 FROM businesses WHERE id = j.business_id AND player_id = j.player_id) THEN
        PERFORM emp_stock_add(j.business_id, g, rest);
        rest := 0;
    END IF;
    RETURN greatest(0, rest);
END $$;

-- gives inputs back (a share of them), to the workshop's stock or storage
CREATE FUNCTION emp_craft_refund(j craft_jobs, share double precision) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE g text; q double precision; left_over double precision;
BEGIN
    IF share <= 0 THEN RETURN; END IF;
    FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(j.inputs) LOOP
        left_over := emp_craft_deliver(j, g, q * share);
        -- no room anywhere: what does not fit is paid out at the market's base price
        IF left_over > 1e-6 THEN
            PERFORM emp_credit(j.player_id, ceil(left_over * (SELECT base_price FROM goods WHERE code = g) * emp_index())::bigint, 'crafting');
        END IF;
    END LOOP;
END $$;

-- finishes due jobs, and puts away what waited for room
CREATE FUNCTION emp_craft_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE j craft_jobs; r craft_recipes; q double precision; rest double precision; gname text; xp bigint;
BEGIN
    FOR j IN SELECT * FROM craft_jobs WHERE player_id = player
               AND ((status = 'queued' AND ends_at <= now()) OR (status = 'done' AND delivered < out_qty - 1e-6))
             ORDER BY ends_at, id FOR UPDATE LOOP
        SELECT * INTO r FROM craft_recipes WHERE code = j.recipe;
        SELECT name INTO gname FROM goods WHERE code = r.output;
        IF j.status = 'done' THEN
            rest := emp_craft_deliver(j, r.output, j.out_qty - j.delivered);
            UPDATE craft_jobs SET delivered = out_qty - rest WHERE id = j.id;
            CONTINUE;
        END IF;
        IF j.roll_failed THEN
            PERFORM emp_craft_refund(j, setting_num('craft.fail_refund', 0.4));
            xp := floor(r.xp * j.batches * setting_num('craft.xp_mult', 1) / 4);
            IF xp > 0 THEN PERFORM api_add_xp(player, xp); END IF;
            UPDATE craft_jobs SET status = 'failed', result = jsonb_build_object('failed', true, 'xp', xp,
                'saved', setting_num('craft.fail_refund', 0.4)) WHERE id = j.id;
            PERFORM emp_note(player, 'craft.failed', format('Crafting failed: %s x%s. Some of the materials were saved.', r.name, j.batches));
            PERFORM emp_track(player, 'crafts_failed', 1);
        ELSE
            q := r.output_qty * j.batches * emp_craft_mult(j.roll_tier);
            rest := emp_craft_deliver(j, r.output, q);
            xp := floor(r.xp * j.batches * setting_num('craft.xp_mult', 1) * CASE WHEN j.roll_tier = 'masterwork' THEN 2 ELSE 1 END);
            IF xp > 0 THEN PERFORM api_add_xp(player, xp); END IF;
            UPDATE craft_jobs SET status = 'done', out_qty = q, delivered = q - rest,
                result = jsonb_build_object('tier', j.roll_tier, 'qty', round(q::numeric, 2), 'xp', xp) WHERE id = j.id;
            PERFORM emp_note(player, 'craft.done', format('Crafted %s %s (%s)%s.', round(q::numeric, 2), gname, j.roll_tier,
                CASE WHEN rest > 1e-6 THEN format('; %s wait for room in your storage', round(rest::numeric, 2)) ELSE '' END));
            PERFORM emp_track(player, 'items_crafted', q);
            IF j.roll_tier = 'masterwork' THEN PERFORM emp_track(player, 'masterworks', 1); END IF;
        END IF;
    END LOOP;
END $$;

-- the recipe as the page sees it, for this player (and the workshop it would be made at)
CREATE FUNCTION emp_craft_recipe_json(player bigint, r craft_recipes, region integer) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE shops jsonb; best bigint; sk jsonb; skill double precision; base double precision; inp jsonb; in_value double precision;
BEGIN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'type', b.type,
            'skill', (emp_craft_skill(r, b.id)->>'skill')::float8) ORDER BY (emp_craft_skill(r, b.id)->>'skill')::float8 DESC, b.id), '[]')
    INTO shops FROM businesses b WHERE b.player_id = player AND b.type = ANY (r.stations);
    best := (shops->0->>'id')::bigint;
    sk := emp_craft_skill(r, best);
    skill := (sk->>'skill')::float8;
    base := emp_craft_quality_base(player, skill);
    SELECT coalesce(jsonb_agg(jsonb_build_object('code', g.code, 'name', g.name, 'qty', i.value::text::float8,
            'have', coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = g.code), 0)
                    + CASE WHEN best IS NOT NULL THEN emp_stock(best, g.code) ELSE 0 END) ORDER BY g.sort), '[]'),
           coalesce(sum(i.value::text::float8 * emp_market_mid(region, g.code)), 0)
    INTO inp, in_value FROM jsonb_each(r.inputs) i JOIN goods g ON g.code = i.key;
    RETURN jsonb_build_object('code', r.code, 'name', r.name, 'description', r.description, 'output', r.output,
        'outputName', (SELECT name FROM goods WHERE code = r.output), 'outputCategory', (SELECT category FROM goods WHERE code = r.output),
        'legal', (SELECT legal FROM goods WHERE code = r.output), 'outputQty', r.output_qty, 'inputs', inp,
        'minutes', round((r.minutes / emp_craft_speed(player, skill))::numeric, 1), 'baseMinutes', r.minutes,
        'cost', ceil(r.cost * emp_index()), 'stations', to_jsonb(r.stations),
        'stationNames', (SELECT coalesce(jsonb_agg(name ORDER BY sort), '[]') FROM business_types WHERE code = ANY (r.stations)),
        'home', cardinality(r.stations) = 0, 'workshops', shops,
        'skillRole', r.skill_role, 'skill', skill, 'staff', sk->>'name',
        'failChance', round(emp_craft_fail_chance(player, r, skill)::numeric, 3), 'odds', emp_craft_odds(base),
        'inputValue', round(in_value::numeric), 'outputValue', round((r.output_qty * emp_market_mid(region, r.output))::numeric),
        'missing', emp_req(player, r.req) || CASE WHEN cardinality(r.stations) > 0 AND best IS NULL THEN
            jsonb_build_array(jsonb_build_object('key', 'station', 'text', 'a workshop: ' || lower((SELECT string_agg(name, ' or ' ORDER BY sort) FROM business_types WHERE code = ANY (r.stations)))))
            ELSE '[]'::jsonb END);
END $$;

CREATE FUNCTION emp_craft_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE region integer := emp_region_of(player);
BEGIN
    RETURN jsonb_build_object(
        'queueMax', emp_craft_queue_max(player),
        'queued', (SELECT count(*) FROM craft_jobs WHERE player_id = player AND status = 'queued'),
        'batchMax', setting_num('craft.batch_max', 10)::int,
        'storage', jsonb_build_object('used', round(emp_storage_used(player)::numeric, 1), 'max', round(emp_storage_max(player)::numeric, 1)),
        'toolKit', coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = 'tool_kit'), 0) >= 1,
        'tiers', jsonb_build_object('crude', setting_num('craft.mult_crude', 0.7), 'standard', 1, 'fine', setting_num('craft.mult_fine', 1.25),
                                    'masterwork', setting_num('craft.mult_master', 1.6)),
        'recipes', (SELECT coalesce(jsonb_agg(emp_craft_recipe_json(player, r, region) ORDER BY r.sort, r.code), '[]') FROM craft_recipes r WHERE r.enabled),
        'jobs', (SELECT coalesce(jsonb_agg(emp_craft_job_json(j) ORDER BY j.ends_at, j.id), '[]') FROM craft_jobs j WHERE j.player_id = player AND j.status = 'queued'),
        'recent', (SELECT coalesce(jsonb_agg(emp_craft_job_json(j) ORDER BY j.id DESC), '[]')
                   FROM (SELECT * FROM craft_jobs WHERE player_id = player AND status <> 'queued' ORDER BY id DESC LIMIT 10) j));
END $$;

CREATE FUNCTION emp_craft_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r craft_recipes; b businesses; n integer; g text; q double precision; need double precision; from_shop double precision;
        took jsonb := '{}'; sk jsonb; skill double precision; hours double precision; start_at timestamptz; cost bigint;
        failed boolean; tier text; j craft_jobs; line text; rest double precision; later craft_jobs; shift interval;
BEGIN
    IF act = 'start' THEN
        SELECT * INTO r FROM craft_recipes WHERE code = body->>'recipe' AND enabled;
        IF r.code IS NULL THEN PERFORM api_fail(404, 'no such recipe'); END IF;
        BEGIN n := coalesce((body->>'batches')::int, 1); EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'how many batches?'); END;
        IF n < 1 OR n > setting_num('craft.batch_max', 10) THEN
            PERFORM api_fail(400, format('1 to %s batches', setting_num('craft.batch_max', 10)::int));
        END IF;
        PERFORM emp_req_need(player, r.req, r.name);
        IF cardinality(r.stations) > 0 THEN
            IF body ? 'business' AND body->>'business' <> '' THEN
                BEGIN
                    SELECT * INTO b FROM businesses WHERE id = (body->>'business')::bigint AND player_id = player FOR UPDATE;
                EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which workshop?');
                END;
                IF b.id IS NULL THEN PERFORM api_fail(404, 'no such business of yours'); END IF;
                IF NOT b.type = ANY (r.stations) THEN PERFORM api_fail(409, format('%s is not made at a %s', r.name,
                    lower((SELECT name FROM business_types WHERE code = b.type)))); END IF;
            ELSE
                SELECT * INTO b FROM businesses x WHERE x.player_id = player AND x.type = ANY (r.stations)
                ORDER BY (emp_craft_skill(r, x.id)->>'skill')::float8 DESC, x.id LIMIT 1 FOR UPDATE;
                IF b.id IS NULL THEN
                    PERFORM api_fail(403, format('%s is made at a workshop: %s', r.name,
                        lower((SELECT string_agg(name, ' or ' ORDER BY sort) FROM business_types WHERE code = ANY (r.stations)))));
                END IF;
            END IF;
        END IF;
        IF (SELECT count(*) FROM craft_jobs WHERE player_id = player AND status = 'queued') >= emp_craft_queue_max(player) THEN
            PERFORM api_fail(409, format('your crafting queue is full (%s): wait for a job, or research more', emp_craft_queue_max(player)));
        END IF;
        -- materials: the workshop's stock first, then your storage; all of them or nothing
        FOR g, q IN SELECT key, value::text::float8 FROM jsonb_each(r.inputs) LOOP
            need := q * n;
            from_shop := CASE WHEN b.id IS NOT NULL THEN least(need, emp_stock(b.id, g)) ELSE 0 END;
            IF from_shop + coalesce((SELECT qty FROM player_goods WHERE player_id = player AND good = g), 0) < need - 1e-6 THEN
                PERFORM api_fail(409, format('you need %s %s%s', need, (SELECT lower(name) FROM goods WHERE code = g),
                    CASE WHEN b.id IS NOT NULL THEN ' (in your storage or at ' || b.name || ')' ELSE ' in your storage' END));
            END IF;
            IF from_shop > 0 THEN PERFORM emp_stock_add(b.id, g, -from_shop); END IF;
            IF need - from_shop > 1e-9 THEN PERFORM emp_goods_take(player, g, need - from_shop); END IF;
            took := took || jsonb_build_object(g, need);
        END LOOP;
        cost := ceil(r.cost * n * emp_index());
        PERFORM emp_pay(player, cost, 'crafting');
        sk := emp_craft_skill(r, b.id);
        skill := (sk->>'skill')::float8;
        hours := r.minutes * n / 60.0 / emp_craft_speed(player, skill);
        start_at := greatest(now(), coalesce((SELECT max(ends_at) FROM craft_jobs WHERE player_id = player AND status = 'queued'), now()));
        failed := random() < emp_craft_fail_chance(player, r, skill);
        tier := emp_craft_tier(emp_craft_quality_base(player, skill) + random() * setting_num('craft.quality_spread', 0.5));
        INSERT INTO craft_jobs (player_id, recipe, business_id, batches, inputs, cost, skill, staff_id, starts_at, ends_at, roll_failed, roll_tier)
        VALUES (player, r.code, b.id, n, took, cost, skill, (sk->>'staff')::bigint, start_at, start_at + make_interval(secs => hours * 3600), failed, tier)
        RETURNING * INTO j;
        PERFORM emp_log(player, 'craft.start', jsonb_build_object('job', j.id, 'recipe', r.code, 'batches', n, 'cost', cost, 'business', b.id));
        line := format('Crafting %s x%s%s: ready in %s.', r.name, n, CASE WHEN b.id IS NOT NULL THEN ' at ' || b.name ELSE '' END,
            CASE WHEN j.ends_at - now() >= interval '1 hour' THEN to_char(j.ends_at - now(), 'FMHH24"h" FMMI"m"') ELSE to_char(j.ends_at - now(), 'FMMI"m" FMSS"s"') END);
    ELSIF act = 'cancel' THEN
        BEGIN
            SELECT * INTO j FROM craft_jobs WHERE id = (body->>'id')::bigint AND player_id = player AND status = 'queued' FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which job?');
        END;
        IF j.id IS NULL THEN PERFORM api_fail(404, 'no such job waiting'); END IF;
        SELECT * INTO r FROM craft_recipes WHERE code = j.recipe;
        IF j.starts_at > now() THEN
            PERFORM emp_craft_refund(j, 1);
            PERFORM emp_credit(player, j.cost, 'crafting');
            line := format('%s taken off the queue; materials and costs back.', r.name);
        ELSE
            PERFORM emp_craft_refund(j, setting_num('craft.cancel_refund', 0.75));
            line := format('%s stopped; %s%% of the materials saved.', r.name, round(setting_num('craft.cancel_refund', 0.75)::numeric * 100));
        END IF;
        UPDATE craft_jobs SET status = 'cancelled', result = jsonb_build_object('cancelled', true) WHERE id = j.id;
        -- the jobs behind it move up
        shift := greatest(j.ends_at, now()) - greatest(j.starts_at, now());
        FOR later IN SELECT * FROM craft_jobs WHERE player_id = player AND status = 'queued' AND starts_at >= j.ends_at - interval '1 second' ORDER BY starts_at FOR UPDATE LOOP
            UPDATE craft_jobs SET starts_at = greatest(now(), starts_at - shift), ends_at = greatest(now(), starts_at - shift) + (ends_at - starts_at)
            WHERE id = later.id;
        END LOOP;
    ELSIF act = 'collect' THEN
        -- put away what waited for room (the settle does this too)
        rest := 0;
        PERFORM emp_craft_settle(player);
        SELECT coalesce(sum(out_qty - delivered), 0) INTO rest FROM craft_jobs WHERE player_id = player AND status = 'done' AND delivered < out_qty - 1e-6;
        line := CASE WHEN rest > 1e-6 THEN format('%s still wait for room in your storage.', round(rest::numeric, 2)) ELSE 'Everything is put away.' END;
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_craft_view(player) || jsonb_build_object('line', line);
END $$;

-- ================================================================ franchises

CREATE FUNCTION emp_franchise_branches(f bigint) RETURNS integer
LANGUAGE sql STABLE AS $$ SELECT count(*)::int FROM franchise_branches WHERE franchise_id = f $$;

CREATE FUNCTION emp_franchise_level(f bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('franchise.max_level', 5), floor(sqrt(emp_franchise_branches(f) / greatest(setting_num('franchise.level_branches', 1), 0.01))))::int
$$;

-- a brand runs while its owner still runs a business of its type
CREATE FUNCTION emp_franchise_active(f franchises) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT EXISTS (SELECT 1 FROM businesses WHERE player_id = f.owner_id AND type = f.business_type) $$;

CREATE FUNCTION emp_franchise_fee_bounds(t text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('min', ceil(setting_num('franchise.fee_min', 5000) * emp_index()),
        'max', greatest(ceil(setting_num('franchise.fee_min', 5000) * emp_index()),
                        ceil((SELECT setup_cost FROM business_types WHERE code = t) * setting_num('franchise.fee_max_share', 2) * emp_index())))
$$;

-- 045's hook: a business's income was just paid. Branches pay their royalty (and arrears); branches and the brand
-- owner's own businesses of the type get the brand bonus.
CREATE OR REPLACE FUNCTION emp_business_income(b businesses, income bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE fb franchise_branches; f franchises; due bigint; v_paid bigint := 0; lvl integer := 0; v_bonus bigint;
BEGIN
    IF income <= 0 THEN RETURN; END IF;
    SELECT * INTO fb FROM franchise_branches WHERE business_id = b.id FOR UPDATE;
    IF fb.business_id IS NOT NULL THEN
        SELECT * INTO f FROM franchises WHERE id = fb.franchise_id;
        IF NOT emp_franchise_active(f) THEN RETURN; END IF;   -- suspended: nothing owed, no bonus
        due := floor(income * fb.royalty + 1e-6)::bigint + fb.arrears;
        IF due > 0 THEN
            v_paid := emp_charge(b.player_id, due, 'royalties', b.id);
            PERFORM emp_credit(f.owner_id, v_paid, 'royalty_income', b.id);
        END IF;
        lvl := emp_franchise_level(f.id);
        v_bonus := floor(income * lvl * setting_num('franchise.level_bonus', 0.02) + 1e-6)::bigint;
        IF v_bonus > 0 THEN PERFORM emp_credit(b.player_id, v_bonus, 'franchise_bonus', b.id); END IF;
        UPDATE franchise_branches SET paid = franchise_branches.paid + v_paid, arrears = due - v_paid,
            bonus = franchise_branches.bonus + greatest(0, v_bonus), last_royalty = v_paid
        WHERE business_id = b.id;
        UPDATE franchises SET earned = earned + v_paid WHERE id = f.id;
        IF due - v_paid > 0 AND fb.arrears = 0 THEN
            PERFORM emp_note(b.player_id, 'franchise.arrears', format('%s could not pay its royalty to %s: %s owed.', b.name, f.name, emp_usd(due - v_paid)));
        END IF;
        RETURN;
    END IF;
    -- the brand owner's own business of the type
    SELECT * INTO f FROM franchises WHERE owner_id = b.player_id AND business_type = b.type;
    IF f.id IS NOT NULL THEN
        lvl := emp_franchise_level(f.id);
        v_bonus := floor(income * lvl * setting_num('franchise.level_bonus', 0.02) + 1e-6)::bigint;
        IF v_bonus > 0 THEN PERFORM emp_credit(b.player_id, v_bonus, 'franchise_bonus', b.id); END IF;
    END IF;
END $$;

CREATE FUNCTION emp_franchise_json(player bigint, f franchises, full_view boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', f.id, 'name', f.name, 'type', f.business_type, 'typeName', t.name, 'sector', t.sector,
        'owner', (SELECT username FROM players WHERE id = f.owner_id), 'mine', f.owner_id = player,
        'royalty', f.royalty, 'fee', f.fee, 'open', f.open, 'active', emp_franchise_active(f),
        'branches', emp_franchise_branches(f.id), 'level', emp_franchise_level(f.id),
        'bonus', round((emp_franchise_level(f.id) * setting_num('franchise.level_bonus', 0.02))::numeric, 3),
        'setupCost', ceil(t.setup_cost * emp_index() * (1 - emp_mod(player, 'purchase.discount'))),
        'categories', to_jsonb(t.property_categories), 'missing', emp_req(player, t.req))
      || CASE WHEN full_view THEN jsonb_build_object('earned', f.earned, 'fees', f.fees,
            'royaltyAt', f.royalty_at, 'royaltyNext', f.royalty_at + make_interval(secs => setting_num('franchise.royalty_cooldown_h', 24) * 3600),
            'feeBounds', emp_franchise_fee_bounds(f.business_type),
            'list', (SELECT coalesce(jsonb_agg(jsonb_build_object('business', fb.business_id, 'name', b.name,
                    'franchisee', (SELECT username FROM players WHERE id = fb.franchisee_id), 'royalty', fb.royalty, 'paid', fb.paid,
                    'arrears', fb.arrears, 'feePaid', fb.fee_paid, 'joinedAt', fb.joined_at,
                    'inTerm', fb.joined_at > now() - make_interval(days => setting_num('franchise.min_days', 7)::int),
                    'dropFree', fb.arrears > setting_num('franchise.arrears_limit', 5000) * emp_index(),
                    'dropCost', CASE WHEN fb.arrears > setting_num('franchise.arrears_limit', 5000) * emp_index() THEN 0
                                     ELSE floor(fb.fee_paid * setting_num('franchise.refund_share', 0.5)) END) ORDER BY fb.joined_at), '[]')
                FROM franchise_branches fb JOIN businesses b ON b.id = fb.business_id WHERE fb.franchise_id = f.id))
         ELSE '{}'::jsonb END
    FROM business_types t WHERE t.code = f.business_type
$$;

CREATE FUNCTION emp_franchise_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE need_research boolean := setting_num('franchise.need_research', 1) >= 1;
BEGIN
    RETURN jsonb_build_object(
        'rules', jsonb_build_object('royaltyMin', setting_num('franchise.royalty_min', 0.02), 'royaltyMax', setting_num('franchise.royalty_max', 0.15),
            'feeTax', setting_num('franchise.fee_tax', 0.1), 'minDays', setting_num('franchise.min_days', 7),
            'exitFeeShare', setting_num('franchise.exit_fee_share', 0.5), 'refundShare', setting_num('franchise.refund_share', 0.5),
            'arrearsLimit', ceil(setting_num('franchise.arrears_limit', 5000) * emp_index()), 'levelBonus', setting_num('franchise.level_bonus', 0.02),
            'maxLevel', setting_num('franchise.max_level', 5), 'levelBranches', setting_num('franchise.level_branches', 1),
            'maxBranches', setting_num('franchise.max_branches', 40), 'cooldownHours', setting_num('franchise.royalty_cooldown_h', 24)),
        'missing', CASE WHEN need_research THEN emp_req(player, '{"research":"franchising","account":true}') ELSE emp_req(player, '{"account":true}') END,
        'eligible', (SELECT coalesce(jsonb_agg(jsonb_build_object('type', t.code, 'name', t.name, 'feeBounds', emp_franchise_fee_bounds(t.code)) ORDER BY t.sort), '[]')
            FROM business_types t WHERE EXISTS (SELECT 1 FROM businesses b WHERE b.player_id = player AND b.type = t.code
                                                  AND NOT EXISTS (SELECT 1 FROM franchise_branches fb WHERE fb.business_id = b.id))
              AND NOT EXISTS (SELECT 1 FROM franchises f WHERE f.owner_id = player AND f.business_type = t.code)),
        'brands', (SELECT coalesce(jsonb_agg(emp_franchise_json(player, f, true) ORDER BY f.id), '[]') FROM franchises f WHERE f.owner_id = player),
        'branches', (SELECT coalesce(jsonb_agg(jsonb_build_object('business', fb.business_id, 'name', b.name, 'brand', f.name, 'franchise', f.id,
                'owner', (SELECT username FROM players WHERE id = f.owner_id), 'royalty', fb.royalty, 'paid', fb.paid, 'arrears', fb.arrears,
                'bonus', fb.bonus, 'feePaid', fb.fee_paid, 'joinedAt', fb.joined_at, 'level', emp_franchise_level(f.id), 'active', emp_franchise_active(f),
                'exitFee', CASE WHEN fb.joined_at > now() - make_interval(days => setting_num('franchise.min_days', 7)::int)
                                THEN floor(fb.fee_paid * setting_num('franchise.exit_fee_share', 0.5)) ELSE 0 END + fb.arrears) ORDER BY fb.joined_at), '[]')
            FROM franchise_branches fb JOIN franchises f ON f.id = fb.franchise_id JOIN businesses b ON b.id = fb.business_id WHERE fb.franchisee_id = player),
        'offers', (SELECT coalesce(jsonb_agg(emp_franchise_json(player, f, false) ORDER BY emp_franchise_branches(f.id) DESC, f.id), '[]')
            FROM franchises f WHERE f.owner_id <> player AND f.open AND emp_franchise_active(f)),
        'free', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'category', p.category,
                'address', coalesce(p.housenumber || ' ', '') || coalesce(p.street, '')) ORDER BY p.id), '[]')
            FROM properties p WHERE p.owner_player_id = player AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.property_id = p.id)
              AND p.id IS DISTINCT FROM (SELECT home_property_id FROM players WHERE id = player)),
        'mine', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'type', b.type) ORDER BY b.id), '[]')
            FROM businesses b WHERE b.player_id = player AND NOT EXISTS (SELECT 1 FROM franchise_branches fb WHERE fb.business_id = b.id)
              AND NOT EXISTS (SELECT 1 FROM franchises f WHERE f.owner_id = player AND f.business_type = b.type)));
END $$;

-- drops a branch: the business stays its owner's, without the brand. refund: paid by the brand owner to the franchisee
CREATE FUNCTION emp_franchise_drop(fb franchise_branches, f franchises, refund bigint, why text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF refund > 0 THEN
        PERFORM emp_pay(f.owner_id, refund, 'franchise_refund', fb.business_id);
        PERFORM emp_credit(fb.franchisee_id, refund, 'franchise_refund', fb.business_id);
    END IF;
    DELETE FROM franchise_branches WHERE business_id = fb.business_id;
    PERFORM emp_note(fb.franchisee_id, 'franchise.dropped', format('%s is no longer a %s branch: %s%s.',
        (SELECT name FROM businesses WHERE id = fb.business_id), f.name, why, CASE WHEN refund > 0 THEN format(' (%s of the fee refunded)', emp_usd(refund)) ELSE '' END));
    PERFORM emp_log(f.owner_id, 'franchise.drop', jsonb_build_object('franchise', f.id, 'business', fb.business_id, 'refund', refund,
        'arrears', fb.arrears, 'why', why));
END $$;

CREATE FUNCTION emp_franchise_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE f franchises; fb franchise_branches; t business_types; b businesses; nm text; roy double precision; fee bigint; bounds jsonb;
        line text; cost bigint; prop bigint; net bigint; total bigint;
BEGIN
    IF act = 'create' THEN
        IF setting_num('franchise.need_research', 1) >= 1 THEN
            PERFORM emp_req_need(player, '{"research":"franchising","account":true}', 'A franchise');
        ELSE
            PERFORM emp_req_need(player, '{"account":true}', 'A franchise');
        END IF;
        SELECT * INTO t FROM business_types WHERE code = body->>'type';
        IF t.code IS NULL THEN PERFORM api_fail(404, 'no such kind of business'); END IF;
        IF NOT EXISTS (SELECT 1 FROM businesses bz WHERE bz.player_id = player AND bz.type = t.code
                       AND NOT EXISTS (SELECT 1 FROM franchise_branches x WHERE x.business_id = bz.id)) THEN
            PERFORM api_fail(403, format('you have to run a %s of your own to franchise it', lower(t.name)));
        END IF;
        IF EXISTS (SELECT 1 FROM franchises WHERE owner_id = player AND business_type = t.code) THEN
            PERFORM api_fail(409, 'you already have a brand for that');
        END IF;
        IF coalesce(body->>'name', '') = '' THEN PERFORM api_fail(400, 'name your brand'); END IF;
        nm := clean_business_name(body->>'name');
        IF EXISTS (SELECT 1 FROM franchises WHERE lower(name) = lower(nm)) THEN PERFORM api_fail(409, 'that brand name is taken'); END IF;
        BEGIN
            roy := coalesce((body->>'royalty')::float8, (setting_num('franchise.royalty_min', 0.02) + setting_num('franchise.royalty_max', 0.15)) / 2);
            fee := coalesce((body->>'fee')::float8, (emp_franchise_fee_bounds(t.code)->>'min')::float8)::bigint;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'royalty and fee are numbers');
        END;
        IF roy > 1 THEN roy := roy / 100.0; END IF;   -- 8 means 8%
        IF roy < setting_num('franchise.royalty_min', 0.02) - 1e-9 OR roy > setting_num('franchise.royalty_max', 0.15) + 1e-9 THEN
            PERFORM api_fail(400, format('a royalty between %s%% and %s%%', setting_num('franchise.royalty_min', 0.02) * 100, setting_num('franchise.royalty_max', 0.15) * 100));
        END IF;
        bounds := emp_franchise_fee_bounds(t.code);
        IF fee < (bounds->>'min')::bigint OR fee > (bounds->>'max')::bigint THEN
            PERFORM api_fail(400, format('a licence fee between %s and %s', emp_usd((bounds->>'min')::float8), emp_usd((bounds->>'max')::float8)));
        END IF;
        INSERT INTO franchises (owner_id, business_type, name, royalty, fee) VALUES (player, t.code, nm, round(roy::numeric, 4), fee) RETURNING * INTO f;
        PERFORM emp_log(player, 'franchise.create', jsonb_build_object('franchise', f.id, 'type', t.code, 'royalty', f.royalty, 'fee', fee));
        PERFORM emp_track(player, 'franchises', 1);
        line := format('%s is a franchise now: %s licence, %s%% royalty.', f.name, emp_usd(fee), round((f.royalty * 100)::numeric, 1));
    ELSIF act = 'join' THEN
        IF NOT guest_can(player, 'trade') THEN PERFORM api_fail(403, guest_message('trade')); END IF;
        BEGIN
            SELECT * INTO f FROM franchises WHERE id = (body->>'franchise')::bigint FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which franchise?');
        END;
        IF f.id IS NULL THEN PERFORM api_fail(404, 'no such franchise'); END IF;
        IF f.owner_id = player THEN PERFORM api_fail(409, 'that is your own brand'); END IF;
        IF NOT f.open THEN PERFORM api_fail(409, f.name || ' is not taking new branches'); END IF;
        IF NOT emp_franchise_active(f) THEN PERFORM api_fail(409, f.name || ' is suspended: its owner runs none of them'); END IF;
        IF emp_franchise_branches(f.id) >= setting_num('franchise.max_branches', 40) THEN PERFORM api_fail(409, f.name || ' has all the branches it can take'); END IF;
        IF body ? 'business' AND body->>'business' <> '' THEN
            -- bring a business you already run under the brand
            BEGIN
                SELECT * INTO b FROM businesses WHERE id = (body->>'business')::bigint AND player_id = player FOR UPDATE;
            EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which business?');
            END;
            IF b.id IS NULL THEN PERFORM api_fail(404, 'no such business of yours'); END IF;
            IF b.type <> f.business_type THEN
                PERFORM api_fail(409, format('%s franchises a %s', f.name, lower((SELECT name FROM business_types WHERE code = f.business_type))));
            END IF;
            IF EXISTS (SELECT 1 FROM franchise_branches WHERE business_id = b.id) THEN PERFORM api_fail(409, 'that business is already a branch'); END IF;
            IF EXISTS (SELECT 1 FROM franchises WHERE owner_id = player AND business_type = b.type) THEN
                PERFORM api_fail(409, 'you have a brand of your own for that');
            END IF;
            -- settle it first, so income from before joining owes nothing
            PERFORM emp_business_settle(b, (SELECT active_at FROM player_empire WHERE player_id = player) + make_interval(hours => emp_offline_hours(player)::int));
        ELSE
            IF EXISTS (SELECT 1 FROM franchises WHERE owner_id = player AND business_type = f.business_type) THEN
                PERFORM api_fail(409, 'you have a brand of your own for that');
            END IF;
            BEGIN prop := (body->>'property')::bigint; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'where?'); END;
            IF prop IS NULL THEN PERFORM api_fail(400, 'open it where?'); END IF;
            nm := CASE WHEN coalesce(body->>'name', '') <> '' THEN clean_business_name(body->>'name') ELSE f.name END;
            PERFORM emp_business_action(player, 'open', jsonb_build_object('type', f.business_type, 'property', prop, 'name', nm));
            SELECT * INTO b FROM businesses WHERE property_id = prop AND player_id = player;
        END IF;
        PERFORM emp_pay(player, f.fee, 'franchise_fee', f.id);
        net := floor(f.fee * (1 - setting_num('franchise.fee_tax', 0.1)))::bigint;
        PERFORM emp_credit(f.owner_id, net, 'franchise_fees', f.id);
        INSERT INTO franchise_branches (business_id, franchise_id, franchisee_id, royalty, fee_paid) VALUES (b.id, f.id, player, f.royalty, f.fee);
        UPDATE franchises SET fees = fees + net WHERE id = f.id;
        PERFORM emp_note(f.owner_id, 'franchise.joined', format('%s opened a %s branch: %s (%s licence fee, after tax).',
            (SELECT username FROM players WHERE id = player), f.name, b.name, emp_usd(net)));
        PERFORM emp_log(player, 'franchise.join', jsonb_build_object('franchise', f.id, 'business', b.id, 'fee', f.fee, 'royalty', f.royalty));
        PERFORM emp_track(player, 'franchise_branches', 1);
        line := format('%s is a %s branch now (%s licence, %s%% royalty).', b.name, f.name, emp_usd(f.fee), round((f.royalty * 100)::numeric, 1));
    ELSIF act = 'leave' THEN
        BEGIN
            SELECT * INTO fb FROM franchise_branches WHERE business_id = (body->>'business')::bigint AND franchisee_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which branch?');
        END;
        IF fb.business_id IS NULL THEN PERFORM api_fail(404, 'no such branch of yours'); END IF;
        SELECT * INTO f FROM franchises WHERE id = fb.franchise_id;
        cost := CASE WHEN fb.joined_at > now() - make_interval(days => setting_num('franchise.min_days', 7)::int)
                     THEN floor(fb.fee_paid * setting_num('franchise.exit_fee_share', 0.5)) ELSE 0 END;
        total := cost + fb.arrears;
        IF total > 0 THEN
            PERFORM emp_pay(player, total, 'franchise_exit', fb.business_id);
            PERFORM emp_credit(f.owner_id, total, 'royalty_income', fb.business_id);
            UPDATE franchises SET earned = earned + fb.arrears WHERE id = f.id;
        END IF;
        DELETE FROM franchise_branches WHERE business_id = fb.business_id;
        PERFORM emp_note(f.owner_id, 'franchise.left', format('%s left %s%s.', (SELECT name FROM businesses WHERE id = fb.business_id), f.name,
            CASE WHEN total > 0 THEN format(' and paid you %s', emp_usd(total)) ELSE '' END));
        PERFORM emp_log(player, 'franchise.leave', jsonb_build_object('franchise', f.id, 'business', fb.business_id, 'exitFee', cost, 'arrears', fb.arrears));
        line := format('%s left %s%s.', (SELECT name FROM businesses WHERE id = fb.business_id), f.name,
            CASE WHEN total > 0 THEN format(' (%s paid: exit fee and arrears)', emp_usd(total)) ELSE '' END);
    ELSE
        -- the brand owner's actions
        IF act = 'drop' THEN
            BEGIN
                SELECT fb2.* INTO fb FROM franchise_branches fb2 JOIN franchises f2 ON f2.id = fb2.franchise_id
                WHERE fb2.business_id = (body->>'business')::bigint AND f2.owner_id = player FOR UPDATE OF fb2;
            EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which branch?');
            END;
            IF fb.business_id IS NULL THEN PERFORM api_fail(404, 'no such branch of your brands'); END IF;
            SELECT * INTO f FROM franchises WHERE id = fb.franchise_id;
            IF fb.arrears > setting_num('franchise.arrears_limit', 5000) * emp_index() THEN
                PERFORM emp_franchise_drop(fb, f, 0, format('%s in unpaid royalties', emp_usd(fb.arrears)));
                line := format('Branch dropped for %s in unpaid royalties.', emp_usd(fb.arrears));
            ELSE
                cost := floor(fb.fee_paid * setting_num('franchise.refund_share', 0.5));
                PERFORM emp_franchise_drop(fb, f, cost, 'the brand owner ended the licence');
                line := format('Branch dropped; %s of its fee refunded.', emp_usd(cost));
            END IF;
            RETURN emp_franchise_view(player) || jsonb_build_object('line', line);
        END IF;
        BEGIN
            SELECT * INTO f FROM franchises WHERE id = (body->>'id')::bigint AND owner_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which brand?');
        END;
        IF f.id IS NULL THEN PERFORM api_fail(404, 'no such brand of yours'); END IF;
        IF act = 'update' THEN
            line := '';
            IF body ? 'royalty' AND body->>'royalty' <> '' THEN
                BEGIN roy := (body->>'royalty')::float8; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'what royalty?'); END;
                IF roy > 1 THEN roy := roy / 100.0; END IF;
                roy := round(roy::numeric, 4);
                IF roy < setting_num('franchise.royalty_min', 0.02) - 1e-9 OR roy > setting_num('franchise.royalty_max', 0.15) + 1e-9 THEN
                    PERFORM api_fail(400, format('a royalty between %s%% and %s%%', setting_num('franchise.royalty_min', 0.02) * 100, setting_num('franchise.royalty_max', 0.15) * 100));
                END IF;
                IF abs(roy - f.royalty) > 1e-9 THEN
                    IF f.royalty_at > now() - make_interval(secs => setting_num('franchise.royalty_cooldown_h', 24) * 3600) THEN
                        PERFORM api_fail(409, format('you changed the royalty recently: again after %s',
                            to_char(f.royalty_at + make_interval(secs => setting_num('franchise.royalty_cooldown_h', 24) * 3600), 'YYYY-MM-DD HH24:MI "UTC"')));
                    END IF;
                    UPDATE franchises SET royalty = roy, royalty_at = now() WHERE id = f.id;
                    -- a cut helps every branch; a raise binds only branches that join from now on
                    UPDATE franchise_branches SET royalty = least(franchise_branches.royalty, roy) WHERE franchise_id = f.id;
                    FOR fb IN SELECT * FROM franchise_branches WHERE franchise_id = f.id LOOP
                        PERFORM emp_note(fb.franchisee_id, 'franchise.royalty', format('%s set its royalty to %s%%%s.', f.name, round((roy * 100)::numeric, 1),
                            CASE WHEN roy > f.royalty THEN ' for new branches (yours stays as signed)' ELSE '' END));
                    END LOOP;
                    line := format('Royalty %s%%. ', round((roy * 100)::numeric, 1));
                END IF;
            END IF;
            IF body ? 'fee' AND body->>'fee' <> '' THEN
                BEGIN fee := (body->>'fee')::float8::bigint; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'what fee?'); END;
                bounds := emp_franchise_fee_bounds(f.business_type);
                IF fee < (bounds->>'min')::bigint OR fee > (bounds->>'max')::bigint THEN
                    PERFORM api_fail(400, format('a licence fee between %s and %s', emp_usd((bounds->>'min')::float8), emp_usd((bounds->>'max')::float8)));
                END IF;
                UPDATE franchises SET fee = emp_franchise_action.fee WHERE id = f.id;
                line := line || format('Licence fee %s. ', emp_usd(fee));
            END IF;
            IF body ? 'open' THEN
                UPDATE franchises SET open = coalesce((body->>'open')::boolean, open) WHERE id = f.id;
                line := line || CASE WHEN coalesce((body->>'open')::boolean, f.open) THEN 'Taking new branches.' ELSE 'Not taking new branches.' END;
            END IF;
            line := coalesce(nullif(trim(line), ''), 'Nothing changed.');
        ELSIF act = 'close' THEN
            -- every branch is dropped by the same rules; the refunds must all be affordable
            SELECT coalesce(sum(CASE WHEN arrears > setting_num('franchise.arrears_limit', 5000) * emp_index() THEN 0
                                     ELSE floor(fee_paid * setting_num('franchise.refund_share', 0.5)) END), 0)::bigint
            INTO total FROM franchise_branches WHERE franchise_id = f.id;
            IF total > 0 AND (SELECT cash + bank FROM players WHERE id = player) < total THEN
                PERFORM api_fail(402, format('closing %s refunds its branches %s', f.name, emp_usd(total)));
            END IF;
            FOR fb IN SELECT * FROM franchise_branches WHERE franchise_id = f.id FOR UPDATE LOOP
                PERFORM emp_franchise_drop(fb, f, CASE WHEN fb.arrears > setting_num('franchise.arrears_limit', 5000) * emp_index() THEN 0
                                                       ELSE floor(fb.fee_paid * setting_num('franchise.refund_share', 0.5))::bigint END, 'the brand closed');
            END LOOP;
            DELETE FROM franchises WHERE id = f.id;
            PERFORM emp_log(player, 'franchise.close', jsonb_build_object('franchise', f.id, 'refunds', total));
            line := format('%s closed%s.', f.name, CASE WHEN total > 0 THEN format('; %s refunded to its branches', emp_usd(total)) ELSE '' END);
        ELSE
            PERFORM api_fail(404, 'not found');
        END IF;
    END IF;
    RETURN emp_franchise_view(player) || jsonb_build_object('line', line);
END $$;

-- ================================================================ the routes: /api/empire/crafting and /api/empire/franchise (046's router)

CREATE FUNCTION emp_craft_route(player bigint, method text, sec text, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'GET' OR act IS NULL OR act = 'view' THEN
        IF sec = 'crafting' THEN RETURN emp_craft_view(player); END IF;
        RETURN emp_franchise_view(player);
    END IF;
    IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN PERFORM api_fail(423, 'you are in jail'); END IF;
    IF sec = 'crafting' THEN RETURN emp_craft_action(player, act, body); END IF;
    RETURN emp_franchise_action(player, act, body);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'emp\_craft%' OR p.proname LIKE 'emp\_franchise%' OR p.proname = 'emp_business_income') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
