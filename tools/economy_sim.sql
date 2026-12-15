-- Economy simulation (tools/economy_sim.sh): a simulated clock for the game's own functions, a population of
-- simulated players with play styles, and a driver that advances time and makes every player act through the real
-- /api/empire/* router (openwar.empire_request) and the older economy's functions (api_buy, job_start, run_income,
-- run_rent, run_bills, emp_sweep). Loaded into a throwaway database after the migrations; never part of the game.
--
-- The clock. The game reads time only through now() (and a few current_date / clock_timestamp() calls); settlement is
-- computed from stored timestamps. The simulation shadows pg_catalog.now() with openwar.now(), which returns the
-- simulated time kept in sim.clock: every session runs with search_path = openwar, pg_catalog, ... so unqualified
-- now() in every function body resolves to openwar.now(). Three things are bound to pg_catalog.now() before this
-- file runs and are rewritten mechanically (see sim_clock_patch): column DEFAULT now() expressions, functions that
-- pin their own search_path (pg_catalog is searched first when it is not listed), and functions that use
-- current_date / clock_timestamp() / CURRENT_TIMESTAMP. Nothing else in the game is changed.

DROP SCHEMA IF EXISTS sim CASCADE;
CREATE SCHEMA sim;

CREATE TABLE sim.clock (t timestamptz NOT NULL);
INSERT INTO sim.clock VALUES (date_trunc('day', pg_catalog.now()) + interval '1 day');

CREATE FUNCTION openwar.now() RETURNS timestamptz LANGUAGE sql STABLE AS $$ SELECT t FROM sim.clock $$;

CREATE FUNCTION sim.set_clock(ts timestamptz) RETURNS void LANGUAGE sql AS $$ UPDATE sim.clock SET t = ts $$;

-- mechanical rewrite of everything bound to the real clock (see the header)
DO $$
DECLARE r record; def text; n_def int := 0; n_fn int := 0; n_path int := 0;
BEGIN
    FOR r IN SELECT c.relname, a.attname, pg_get_expr(d.adbin, d.adrelid) AS expr
             FROM pg_attrdef d JOIN pg_class c ON c.oid = d.adrelid JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
             JOIN pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'openwar' AND pg_get_expr(d.adbin, d.adrelid) ~* '(now\(\)|clock_timestamp\(\)|current_timestamp|current_date)' LOOP
        def := regexp_replace(r.expr, 'pg_catalog\.(now|clock_timestamp)\(\)', 'openwar.now()', 'gi');
        def := regexp_replace(def, '(^|[^.a-z_])(now|clock_timestamp)\(\)', '\1openwar.now()', 'gi');
        def := regexp_replace(def, '\mCURRENT_TIMESTAMP\M', 'openwar.now()', 'gi');
        def := regexp_replace(def, '\mCURRENT_DATE\M', '(openwar.now())::date', 'gi');
        EXECUTE format('ALTER TABLE openwar.%I ALTER COLUMN %I SET DEFAULT %s', r.relname, r.attname, def);
        n_def := n_def + 1;
    END LOOP;
    FOR r IN SELECT p.oid, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND p.prokind = 'f' AND p.proname <> 'now'
               AND p.prosrc ~* '(clock_timestamp\(\)|\mcurrent_date\M|\mcurrent_timestamp\M|\mlocaltimestamp\M)' LOOP
        def := pg_get_functiondef(r.oid);
        def := regexp_replace(def, 'clock_timestamp\(\)', 'now()', 'gi');
        def := regexp_replace(def, '\mcurrent_date\M', '(now())::date', 'gi');
        def := regexp_replace(def, '\mcurrent_timestamp\M', 'now()', 'gi');
        def := regexp_replace(def, '\mlocaltimestamp\M', 'now()::timestamp', 'gi');
        EXECUTE def;
        n_fn := n_fn + 1;
    END LOOP;
    FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%') LOOP
        EXECUTE format('ALTER FUNCTION %s SET search_path = openwar, pg_catalog, public, extensions, pg_temp', r.f);
        n_path := n_path + 1;
    END LOOP;
    RAISE NOTICE 'clock patch: % column defaults, % functions rewritten, % search paths', n_def, n_fn, n_path;
END $$;

-- ---------------------------------------------------------------- simulation tables

CREATE TABLE sim.config (key text PRIMARY KEY, value text NOT NULL);

-- the play styles: when they play (UTC hours), for how many 5-minute steps, what they do
CREATE TABLE sim.styles (
    style      text PRIMARY KEY,
    label      text NOT NULL,
    hours      int[] NOT NULL,
    steps      int NOT NULL,          -- 5-minute steps per session
    acts       text[] NOT NULL,       -- activities by preference (the best one whose needs are met is done)
    research   text[] NOT NULL,
    biz        text[] NOT NULL,       -- business types it opens, in order
    vehicles   text[] NOT NULL,       -- vehicle models it buys, in order
    flags      text[] NOT NULL        -- daily, spin, sell, jobs, staff, loans, upgrades, hq, contracts, goals, automate, buyspin
);
INSERT INTO sim.styles VALUES
 ('casual', 'Casual (2 short sessions a day)', '{8,19}', 3,
  '{odd_jobs,deliveries,car_wash,flyers,case_block}', '{warehousing,marketing_1,credit_line}', '{}', '{bicycle}',
  '{daily,spin,sell,jobs,goals}'),
 ('grinder', 'Grinder (9 sessions a day)', '{7,9,11,13,15,17,19,21,23}', 4,
  '{import_deal,consulting,taxi,odd_jobs,deliveries,scrap_run,car_wash,flyers,case_block}',
  '{delegation,warehousing,marketing_1,team_structure,automation_1,trading,supply_chain,credit_line,training_program,hr,remote_ops,franchising,route_planning,rnd_lab,automation_2,fleet}',
  '{home_kitchen,bakery,coffee_shop,restaurant,laundromat,clothing_store}', '{bicycle,hatchback,sedan}',
  '{daily,spin,sell,jobs,staff,loans,upgrades,hq,contracts,goals,automate,buyspin}'),
 ('idle', 'Idle / automation (1 session a day)', '{9}', 6,
  '{flyers,odd_jobs,case_block}', '{delegation,automation_1,team_structure,remote_ops,warehousing,marketing_1,automation_2,hr,supply_chain,franchising}',
  '{home_kitchen,home_kitchen,bakery}', '{}',
  '{daily,spin,sell,staff,automate,upgrades}'),
 ('criminal', 'Criminal (4 sessions a day)', '{10,14,18,22}', 6,
  '{armored_hit,warehouse_job,untaxed_run,launder_cash,fence_goods,shoplift,flyers}',
  '{safehouse,laundering_1,low_profile,street_presence,delegation,crew_tactics,protection,automation_1}',
  '{still,still,laundromat,chop_shop,counterfeit_workshop}', '{hatchback,van,sports_car}',
  '{daily,spin,sell,staff,loans,contracts,automate}'),
 ('business', 'Business-heavy (3 sessions a day)', '{8,13,20}', 4,
  '{consulting,odd_jobs,flyers,case_block}',
  '{marketing_1,team_structure,supply_chain,warehousing,hr,trading,training_program,franchising,credit_line,delegation,automation_1,rnd_lab,remote_ops,security_1}',
  '{home_kitchen,home_kitchen,home_kitchen,bakery,coffee_shop,restaurant,clothing_store,laundromat,garment_workshop,brewery,electronics_lab}', '{bicycle}',
  '{daily,spin,sell,staff,loans,upgrades,hq,contracts,goals}'),
 ('daily', 'Daily reward only (1 visit a day)', '{12}', 1,
  '{}', '{}', '{}', '{}', '{daily,spin}');

CREATE TABLE sim.players (pid bigint PRIMARY KEY, style text NOT NULL REFERENCES sim.styles, name text NOT NULL);

-- every call: ok / refused (api_fail: the game said no) / error (anything else: a bug)
CREATE TABLE sim.calls (
    style text, what text, outcome text, status text, message text, n bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (style, what, outcome, status, message)
);
CREATE TABLE sim.errors (
    id bigserial PRIMARY KEY, day int, at timestamptz, pid bigint, style text, call text, body jsonb,
    sqlstate text, message text, context text
);
CREATE TABLE sim.snap (
    day int, pid bigint, style text, cash bigint, bank bigint, dirty bigint, stash bigint, networth bigint, level int, xp bigint,
    rank text, rank_ord int, businesses int, staff int, research int, properties int, vehicles int, loans bigint,
    notoriety double precision, PRIMARY KEY (day, pid)
);
CREATE TABLE sim.flows (day int, style text, src text, category text, amount bigint, PRIMARY KEY (day, style, src, category));
CREATE TABLE sim.daily (day int PRIMARY KEY, money bigint, per_player double precision, price_index double precision,
                        nw_median_all double precision, market_basket double precision, businesses int, active_events int);
CREATE TABLE sim.prices (day int, good text, mid double precision, base double precision, PRIMARY KEY (day, good));
CREATE TABLE sim.milestones (pid bigint, key text, day double precision, PRIMARY KEY (pid, key));
CREATE TABLE sim.state (key text PRIMARY KEY, value text);

CREATE FUNCTION sim.cfg(k text, d text) RETURNS text LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT value FROM sim.config WHERE key = k), d) $$;
CREATE FUNCTION sim.day() RETURNS int LANGUAGE sql STABLE AS $$ SELECT coalesce((SELECT value::int FROM sim.state WHERE key = 'day'), 0) $$;
CREATE FUNCTION sim.style_of(p bigint) RETURNS text LANGUAGE sql STABLE AS $$ SELECT style FROM sim.players WHERE pid = p $$;

CREATE FUNCTION sim.count(st text, what text, outcome text, status text, msg text) RETURNS void LANGUAGE sql AS $$
    INSERT INTO sim.calls VALUES (coalesce(st, '-'), what, outcome, coalesce(status, ''), coalesce(msg, ''), 1)
    ON CONFLICT ON CONSTRAINT calls_pkey DO UPDATE SET n = sim.calls.n + 1
$$;

-- refusal messages carry numbers ("that costs $1,234"): keep the words so they group
CREATE FUNCTION sim.norm(m text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT left(regexp_replace(regexp_replace(coalesce(m, ''), '\$?-?[0-9][0-9.,]*[KMB]?', '#', 'g'), '\s+', ' ', 'g'), 160)
$$;

-- one /api/empire request, as the server makes it (one transaction: a subtransaction here)
CREATE FUNCTION sim.req(p bigint, method text, path text, body jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; msg text; det text; st text; ctx text; what text := method || ' ' || regexp_replace(path, '^/api/empire/', '');
BEGIN
    UPDATE players SET last_seen_at = now() WHERE id = p AND last_seen_at < now() - interval '1 minute';   -- auth.okay does this
    BEGIN
        r := empire_request(p, method, path, body);
        PERFORM sim.count(sim.style_of(p), what, 'ok', '200', '');
        RETURN coalesce(r, '{}');
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, det = PG_EXCEPTION_DETAIL;
        PERFORM sim.count(sim.style_of(p), what, 'refused', det, sim.norm(msg));
        RETURN NULL;
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, st = RETURNED_SQLSTATE, ctx = PG_EXCEPTION_CONTEXT;
        PERFORM sim.count(sim.style_of(p), what, 'error', st, left(msg, 160));
        INSERT INTO sim.errors (day, at, pid, style, call, body, sqlstate, message, context)
        VALUES (sim.day(), now(), p, sim.style_of(p), method || ' ' || path, body, st, msg, ctx);
        RETURN NULL;
    END;
END $$;
CREATE FUNCTION sim.post(p bigint, path text, body jsonb DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
    SELECT sim.req(p, 'POST', '/api/empire/' || path, body) $$;
CREATE FUNCTION sim.get(p bigint, path text) RETURNS jsonb LANGUAGE sql AS $$
    SELECT sim.req(p, 'GET', '/api/empire/' || path, '{}') $$;

-- any other game function (the older economy, background jobs), the same way
CREATE FUNCTION sim.exec(p bigint, what text, q text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE r text; msg text; det text; st text; ctx text;
BEGIN
    BEGIN
        EXECUTE q INTO r;
        PERFORM sim.count(coalesce(sim.style_of(p), 'world'), what, 'ok', '200', '');
        RETURN coalesce(r, '');
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, det = PG_EXCEPTION_DETAIL;
        PERFORM sim.count(coalesce(sim.style_of(p), 'world'), what, 'refused', det, sim.norm(msg));
        RETURN NULL;
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, st = RETURNED_SQLSTATE, ctx = PG_EXCEPTION_CONTEXT;
        PERFORM sim.count(coalesce(sim.style_of(p), 'world'), what, 'error', st, left(msg, 160));
        INSERT INTO sim.errors (day, at, pid, style, call, body, sqlstate, message, context)
        VALUES (sim.day(), now(), p, sim.style_of(p), q, NULL, st, msg, ctx);
        RETURN NULL;
    END;
END $$;

-- ---------------------------------------------------------------- the world: where things are

-- stands the player next to a building of one of these categories, or a venue of one of these kinds (the trip itself
-- is not simulated: travel is time on foot, not money). Whether that worked.
CREATE FUNCTION sim.goto(p bigint, kinds text[]) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE here geometry; there geometry;
BEGIN
    IF kinds IS NULL OR cardinality(kinds) = 0 THEN RETURN true; END IF;
    SELECT loc INTO here FROM players WHERE id = p;
    SELECT x.g INTO there FROM (
        SELECT pr.centroid AS g FROM properties pr WHERE pr.category = ANY (kinds)
        UNION ALL SELECT v.place FROM venues v WHERE v.kind = ANY (kinds)) x
    ORDER BY CASE WHEN here IS NULL THEN 0 ELSE ST_Distance(x.g, here) END LIMIT 1;
    IF there IS NULL THEN RETURN false; END IF;
    UPDATE players SET loc = there, loc_at = now() WHERE id = p;
    RETURN true;
END $$;

CREATE FUNCTION sim.reachable(kinds jsonb) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT jsonb_array_length(coalesce(kinds, '[]')) = 0
        OR EXISTS (SELECT 1 FROM properties pr WHERE pr.category IN (SELECT jsonb_array_elements_text(kinds)))
        OR EXISTS (SELECT 1 FROM venues v WHERE v.kind IN (SELECT jsonb_array_elements_text(kinds)))
$$;

CREATE FUNCTION sim.money(p bigint) RETURNS bigint LANGUAGE sql STABLE AS $$ SELECT cash + bank FROM players WHERE id = p $$;

-- ---------------------------------------------------------------- players

CREATE FUNCTION sim.make_players(per_style int) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE s record; i int; r jsonb; pid bigint; flat bigint; nm text; t0 int[]; t1 int[]; x int; y int;
BEGIN
    -- the places (shops, gas stations, job boards, car dealers: 029) are made per map tile when a client looks at it;
    -- make them for the whole test map, as players walking around it would
    SELECT place_tile_xy(ST_SetSRID(ST_MakePoint(min(ST_X(centroid)), max(ST_Y(centroid))), 4326), 15),
           place_tile_xy(ST_SetSRID(ST_MakePoint(max(ST_X(centroid)), min(ST_Y(centroid))), 4326), 15) INTO t0, t1 FROM properties;
    FOR x IN t0[1]..t1[1] LOOP
        FOR y IN t0[2]..t1[2] LOOP
            PERFORM sim.exec(NULL, 'places_make', format('SELECT places_make(%s, %s)::text', x, y));
        END LOOP;
    END LOOP;
    FOR s IN SELECT * FROM sim.styles ORDER BY style LOOP
        FOR i IN 1..per_style LOOP
            nm := left(s.style, 8) || '_' || i;
            r := api_register(jsonb_build_object('username', nm, 'password', 'sim-password-' || nm));
            pid := coalesce((r #>> '{player,id}')::bigint, (r->>'id')::bigint, (SELECT id FROM players WHERE username = nm));
            INSERT INTO sim.players VALUES (pid, s.style, nm);
            -- the start (018's start_in_city without the world-city list): a run-down flat to rent, standing at its door
            SELECT p.id INTO flat FROM properties p WHERE rent_tier(p) = 'rundown' AND p.owner_player_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM rentals x WHERE x.property_id = p.id AND x.ended_at IS NULL) ORDER BY random() LIMIT 1;
            IF flat IS NOT NULL THEN
                PERFORM sim.exec(pid, 'rent_home', format('SELECT rent_home(%s, %s)::text', pid, flat));
                UPDATE players SET loc = door_of(flat), loc_at = now(), home_region_id = (SELECT region_id FROM properties WHERE id = flat) WHERE id = pid;
            END IF;
            PERFORM emp_player(pid);
        END LOOP;
    END LOOP;
END $$;

-- ---------------------------------------------------------------- deciding what to do

-- the best activity in the style's list whose needs are met now
CREATE FUNCTION sim.pick_activity(p bigint, prefs text[]) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE c text; a activities; calc jsonb; pa player_activities; e double precision := energy_now(p); pl players;
BEGIN
    SELECT * INTO pl FROM players WHERE id = p;
    FOREACH c IN ARRAY prefs LOOP
        SELECT * INTO a FROM activities WHERE code = c AND enabled;
        CONTINUE WHEN a.code IS NULL;
        CONTINUE WHEN NOT emp_req_ok(p, a.req);
        CONTINUE WHEN NOT sim.reachable(a.near);
        SELECT * INTO pa FROM player_activities WHERE player_id = p AND code = c;
        CONTINUE WHEN pa.cooldown_until > now();
        IF a.vehicle IS NOT NULL THEN
            CONTINUE WHEN NOT EXISTS (SELECT 1 FROM vehicles v JOIN vehicle_models m ON m.code = v.model WHERE v.player_id = p
                                      AND m.class = a.vehicle AND v.condition >= 20);
        END IF;
        IF a.crew > 0 THEN
            CONTINUE WHEN (SELECT count(*) FROM staff s WHERE s.player_id = p AND s.assignment = 'none' AND emp_staff_available(s)) < a.crew;
        END IF;
        IF a.consumes <> '{}' THEN
            CONTINUE WHEN EXISTS (SELECT 1 FROM jsonb_each(a.consumes) x WHERE coalesce((SELECT qty FROM player_goods WHERE player_id = p AND good = x.key), 0) < x.value::text::float8);
        END IF;
        IF a.mechanic = 'launder' THEN
            CONTINUE WHEN pl.dirty_cash + coalesce((SELECT stash FROM player_empire WHERE player_id = p), 0) < 300;
        END IF;
        IF a.mechanic IN ('produce', 'smuggle') AND a.produces <> '{}' THEN
            CONTINUE WHEN emp_storage_max(p) - emp_storage_used(p) < 2;
        END IF;
        calc := emp_activity_calc(p, a);
        CONTINUE WHEN e < (calc->>'energy')::int;
        RETURN c;
    END LOOP;
    RETURN NULL;
END $$;

-- one 5-minute step of a session: an activity if nothing is running (else a local job when out of energy)
CREATE FUNCTION sim.step(p bigint, s sim.styles) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE c text; a activities; prop bigint; jk text;
BEGIN
    IF (SELECT jailed_until > now() FROM players WHERE id = p) THEN RETURN; END IF;
    IF EXISTS (SELECT 1 FROM activity_runs WHERE player_id = p AND NOT done AND ends_at > now()) THEN RETURN; END IF;
    c := sim.pick_activity(p, s.acts);
    IF c IS NOT NULL THEN
        SELECT * INTO a FROM activities WHERE code = c;
        PERFORM sim.goto(p, ARRAY(SELECT jsonb_array_elements_text(a.near)));
        PERFORM sim.post(p, 'activities/start', jsonb_build_object('code', c));
        RETURN;
    END IF;
    IF 'jobs' = ANY (s.flags) AND NOT EXISTS (SELECT 1 FROM jobs WHERE player_id = p AND status = 'working' AND done_at > now()) THEN
        -- a local job (018): the best-paid building nearby that has work now
        SELECT pr.id INTO prop FROM properties pr JOIN job_kinds k ON k.category = pr.category
        WHERE NOT EXISTS (SELECT 1 FROM jobs j WHERE j.player_id = p AND j.property_id = pr.id
                          AND j.started_at > now() - make_interval(mins => setting_num('jobs.cooldown_minutes', 10)::int))
        ORDER BY k.pay * 1.0 / k.seconds DESC, pr.id LIMIT 1;
        IF prop IS NOT NULL THEN
            UPDATE players SET loc = door_of(prop), loc_at = now() WHERE id = p;
            jk := 'sim' || p || 'x' || extract(epoch FROM now())::bigint;
            PERFORM sim.exec(p, 'job_start', format('SELECT job_start(%s, %L::jsonb)::text', p, jsonb_build_object('property', prop, 'key', jk)));
        END IF;
    END IF;
END $$;

-- the first step of a session: collect, claim, sell, research, staff, businesses, loans, upgrades
CREATE FUNCTION sim.manage(p bigint, s sim.styles) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE d player_daily; i int; cc text; n research_nodes; m bigint; reserve bigint; r jsonb; x jsonb; g record; t business_types;
        prop bigint; slots int; nbiz int; b record; need int; have int; cand jsonb; sid bigint; mdl vehicle_models; cost bigint;
        u record; l loans; lim bigint; a activities; pl players; idx double precision := emp_index();
BEGIN
    PERFORM sim.get(p, 'overview');   -- the page opens: settles everything
    SELECT * INTO pl FROM players WHERE id = p;
    IF pl.jailed_until > now() THEN RETURN; END IF;

    -- daily reward and the wheel
    IF 'daily' = ANY (s.flags) THEN
        d := emp_daily_row(p);
        IF d.last_claim IS DISTINCT FROM emp_today() THEN PERFORM sim.post(p, 'daily/claim'); END IF;
    END IF;
    IF 'spin' = ANY (s.flags) THEN
        FOR i IN 1..8 LOOP
            d := emp_daily_row(p);
            EXIT WHEN d.free_spin_on = emp_today() AND d.spins <= 0;
            EXIT WHEN sim.post(p, 'daily/spin') IS NULL;
        END LOOP;
        IF 'buyspin' = ANY (s.flags) AND sim.money(p) > 60000 THEN
            d := emp_daily_row(p);
            IF d.bought_on IS DISTINCT FROM emp_today() THEN PERFORM sim.post(p, 'daily/spin', '{"buy": true}'); END IF;
        END IF;
    END IF;
    IF NOT ('sell' = ANY (s.flags)) THEN RETURN; END IF;   -- the daily-only player leaves here

    -- sell what is in storage
    FOR g IN SELECT good, qty FROM player_goods WHERE player_id = p AND qty >= 1 LOOP
        -- keep inputs a business of ours needs, and what an activity consumes
        CONTINUE WHEN EXISTS (SELECT 1 FROM activities ac WHERE ac.code = ANY (s.acts) AND ac.consumes ? g.good);
        PERFORM sim.post(p, 'market/sell', jsonb_build_object('good', g.good, 'qty', floor(g.qty)));
    END LOOP;

    m := sim.money(p);
    reserve := 1500 + 24 * coalesce((SELECT sum(salary) FROM staff WHERE player_id = p), 0)
               + 24 * coalesce((SELECT sum(bt.operating_hour) FROM businesses bz JOIN business_types bt ON bt.code = bz.type WHERE bz.player_id = p), 0) * idx;

    -- objectives
    IF 'goals' = ANY (s.flags) THEN
        r := sim.get(p, 'goals');
        FOR x IN SELECT * FROM jsonb_array_elements(coalesce(r->'objectives', '[]')) LOOP
            IF NOT (x->>'claimed')::boolean AND (x->>'progress')::float8 >= (x->>'target')::float8 THEN
                PERFORM sim.post(p, 'goals/claim', jsonb_build_object('id', x->'id'));
            END IF;
        END LOOP;
    END IF;

    -- contracts that complete themselves (counters)
    IF 'contracts' = ANY (s.flags) THEN
        r := sim.get(p, 'contracts');
        FOR x IN SELECT * FROM jsonb_array_elements(coalesce(r->'contracts', '[]')) LOOP
            IF x->>'status' = 'offer' AND x->>'kind' = 'counter'
               AND (SELECT count(*) FROM contracts WHERE player_id = p AND status = 'active') < 3 THEN
                PERFORM sim.post(p, 'contracts/accept', jsonb_build_object('id', x->'id'));
            ELSIF x->>'status' = 'active' AND x->>'kind' = 'deliver' AND coalesce((x->>'progress')::float8, 0) >= (x->>'qty')::float8 THEN
                PERFORM sim.post(p, 'contracts/deliver', jsonb_build_object('id', x->'id'));
            END IF;
        END LOOP;
    END IF;

    -- loans: repay when there is money for it
    FOR l IN SELECT * FROM loans WHERE player_id = p AND status = 'open' LOOP
        IF sim.money(p) > ceil(l.balance) + reserve THEN
            PERFORM sim.post(p, 'bank/repay', jsonb_build_object('id', l.id));
        END IF;
    END LOOP;

    -- research: the next project in the list that is open and affordable
    IF NOT EXISTS (SELECT 1 FROM research_active WHERE player_id = p) THEN
        FOREACH cc IN ARRAY s.research LOOP
            SELECT * INTO n FROM research_nodes WHERE research_nodes.code = cc;
            CONTINUE WHEN n.code IS NULL OR EXISTS (SELECT 1 FROM player_research WHERE player_id = p AND player_research.code = n.code);
            CONTINUE WHEN NOT emp_req_ok(p, n.req);
            IF ceil(n.cost * idx) <= sim.money(p) - reserve THEN
                PERFORM sim.post(p, 'research/start', jsonb_build_object('code', n.code));
            END IF;
            EXIT;   -- in order: wait for this one
        END LOOP;
    END IF;

    -- vehicles: the next one in the list, when there is room and money (and repairs)
    FOR b IN SELECT v.id, v.condition FROM vehicles v WHERE v.player_id = p AND v.condition < 40 LOOP
        PERFORM sim.post(p, 'vehicles/repair', jsonb_build_object('id', b.id));
    END LOOP;
    FOREACH cc IN ARRAY s.vehicles LOOP
        SELECT * INTO mdl FROM vehicle_models WHERE vehicle_models.code = cc;
        CONTINUE WHEN mdl.code IS NULL OR EXISTS (SELECT 1 FROM vehicles v JOIN vehicle_models vm ON vm.code = v.model WHERE v.player_id = p AND vm.class = mdl.class AND vm.price >= mdl.price);
        EXIT WHEN NOT emp_req_ok(p, mdl.req);
        EXIT WHEN ceil(mdl.price * idx * 1.05) > sim.money(p) - reserve - 2000;
        IF (SELECT count(*) FROM vehicles WHERE player_id = p) >= emp_vehicle_slots(p) THEN
            -- make room: sell the cheapest vehicle of a class we have a better one for, or the cheapest of all
            SELECT v.id INTO sid FROM vehicles v JOIN vehicle_models vm ON vm.code = v.model WHERE v.player_id = p ORDER BY vm.price LIMIT 1;
            EXIT WHEN (SELECT vm.price FROM vehicles v JOIN vehicle_models vm ON vm.code = v.model WHERE v.id = sid) >= mdl.price;
            PERFORM sim.post(p, 'vehicles/sell', jsonb_build_object('id', sid));
        END IF;
        PERFORM sim.post(p, 'vehicles/buy', jsonb_build_object('model', mdl.code));
        EXIT;
    END LOOP;

    -- staff, businesses
    IF 'staff' = ANY (s.flags) THEN
        nbiz := (SELECT count(*) FROM businesses WHERE player_id = p);
        slots := emp_business_slots(p);
        -- open the next business of the list when there is a slot
        IF nbiz < slots THEN
            FOR i IN 1..coalesce(cardinality(s.biz), 0) LOOP
                cc := s.biz[i];
                SELECT * INTO t FROM business_types WHERE business_types.code = cc;
                -- a type listed k times is opened up to k times
                CONTINUE WHEN t.code IS NULL OR (SELECT count(*) FROM businesses WHERE player_id = p AND type = t.code)
                                                 >= cardinality(array_positions(s.biz[1:i], cc));
                EXIT WHEN NOT emp_req_ok(p, t.req);
                -- a building: one we own and do not use, or buy the cheapest we may buy
                SELECT pr.id INTO prop FROM properties pr WHERE pr.owner_player_id = p AND pr.category = ANY (t.property_categories)
                    AND NOT EXISTS (SELECT 1 FROM businesses bz WHERE bz.property_id = pr.id) AND pr.id IS DISTINCT FROM pl.home_property_id LIMIT 1;
                cost := ceil(t.setup_cost * idx);
                IF prop IS NULL THEN
                    SELECT pr.id, property_value(pr) AS v INTO b FROM properties pr JOIN categories c ON c.code = pr.category
                    WHERE pr.category = ANY (t.property_categories) AND pr.owner_player_id IS NULL AND pr.owner_family_id IS NULL
                      AND c.min_level <= pl.level AND NOT pr.lien
                      AND NOT EXISTS (SELECT 1 FROM rentals x WHERE x.property_id = pr.id AND x.ended_at IS NULL)
                    ORDER BY property_value(pr) LIMIT 1;
                    EXIT WHEN b.id IS NULL;
                    -- borrow the shortfall if the style does that and the bank agrees
                    IF 'loans' = ANY (s.flags) AND b.v + cost + reserve > sim.money(p) AND NOT EXISTS (SELECT 1 FROM loans WHERE player_id = p AND status = 'open') THEN
                        lim := emp_loan_limit(p);
                        IF lim >= b.v + cost + reserve - sim.money(p) AND b.v + cost + reserve - sim.money(p) >= 100 THEN
                            PERFORM sim.post(p, 'bank/borrow', jsonb_build_object('amount', b.v + cost + reserve - sim.money(p)));
                        END IF;
                    END IF;
                    EXIT WHEN b.v + cost + reserve > sim.money(p);
                    -- buildings are paid in cash (api_debit), empire income lands in the bank: withdraw at a bank
                    -- (029/040), as much as the pockets hold
                    IF (SELECT cash FROM players WHERE id = p) < b.v THEN
                        SELECT v.id INTO sid FROM venues v WHERE v.kind = 'bank' ORDER BY v.id LIMIT 1;
                        UPDATE players SET loc = (SELECT place FROM venues WHERE id = sid), loc_at = now() WHERE id = p AND sid IS NOT NULL;
                        IF sid IS NOT NULL AND least(b.v - (SELECT cash FROM players WHERE id = p), cash_room(p, 'cash'), (SELECT bank FROM players WHERE id = p)) > 0 THEN
                            PERFORM sim.exec(p, 'places_use (bank withdraw)', format('SELECT places_use(%s, %L::jsonb)::text', p,
                                jsonb_build_object('place', sid, 'action', 'withdraw',
                                    'amount', least(b.v - (SELECT cash FROM players WHERE id = p), cash_room(p, 'cash'), (SELECT bank FROM players WHERE id = p)))));
                        END IF;
                    END IF;
                    IF sim.exec(p, 'api_buy (property)', format('SELECT api_buy(%s, %s)::text', b.id, p)) IS NOT NULL THEN prop := b.id; END IF;
                    EXIT WHEN prop IS NULL;
                END IF;
                EXIT WHEN cost > sim.money(p);
                r := sim.post(p, 'business/open', jsonb_build_object('type', t.code, 'property', prop));
                IF r IS NOT NULL AND t.sells = '{}' AND t.recipe ? 'out' THEN
                    PERFORM sim.post(p, 'business/toggle', jsonb_build_object('id', r #> '{business,id}', 'autoSell', true));
                END IF;
                EXIT;
            END LOOP;
        END IF;
        -- the headquarters: the first building we own
        IF 'hq' = ANY (s.flags) AND (SELECT hq_property FROM player_empire WHERE player_id = p) IS NULL THEN
            SELECT id INTO prop FROM properties WHERE owner_player_id = p ORDER BY id LIMIT 1;
            IF prop IS NOT NULL THEN PERFORM sim.post(p, 'hq/set', jsonb_build_object('property', prop)); END IF;
        END IF;
        -- staff each business needs (and crew for heists, workers for automation)
        need := coalesce((SELECT sum(greatest(0, bt.staff_needed - (SELECT count(*) FROM staff st WHERE st.assignment = 'business' AND st.assign_id = bz.id)))
                          FROM businesses bz JOIN business_types bt ON bt.code = bz.type WHERE bz.player_id = p), 0)::int;
        IF s.style = 'criminal' THEN
            need := need + greatest(0, CASE WHEN emp_req_ok(p, (SELECT req FROM activities WHERE code = 'armored_hit')) THEN 4
                                            WHEN emp_req_ok(p, (SELECT req FROM activities WHERE code = 'warehouse_job')) THEN 2 ELSE 0 END
                                       - (SELECT count(*) FROM staff WHERE player_id = p AND assignment = 'none'));
        END IF;
        IF 'automate' = ANY (s.flags) AND emp_mod(p, 'automation.unlocked') >= 1
           AND (SELECT count(*) FROM activity_automations WHERE player_id = p) < 1 + floor(emp_mod(p, 'automation.slots'))
           AND NOT EXISTS (SELECT 1 FROM staff WHERE player_id = p AND assignment = 'none') THEN
            need := need + 1;
        END IF;
        FOR i IN 1..least(need, 3) LOOP
            EXIT WHEN (SELECT count(*) FROM staff WHERE player_id = p) >= emp_staff_max(p);
            r := sim.get(p, 'staff');
            SELECT c INTO cand FROM jsonb_array_elements(coalesce(r->'candidates', '[]')) c
            WHERE (c->>'signing')::bigint + (c->>'salary')::bigint * 24 < sim.money(p) - reserve
            ORDER BY CASE WHEN c->>'role' IN ('worker', 'salesperson') THEN 0 ELSE 1 END, (c->>'skill')::float8 / greatest((c->>'salary')::float8, 1) DESC LIMIT 1;
            EXIT WHEN cand IS NULL;
            PERFORM sim.post(p, 'staff/hire', jsonb_build_object('candidate', cand->'id'));
        END LOOP;
        -- put idle people to work: businesses first, then an automated activity
        FOR b IN SELECT bz.id, bt.staff_needed FROM businesses bz JOIN business_types bt ON bt.code = bz.type WHERE bz.player_id = p ORDER BY bz.id LOOP
            have := (SELECT count(*) FROM staff WHERE assignment = 'business' AND assign_id = b.id);
            WHILE have < b.staff_needed LOOP
                SELECT id INTO sid FROM staff st WHERE st.player_id = p AND st.assignment = 'none' AND emp_staff_available(st)
                ORDER BY CASE WHEN role IN ('worker', 'salesperson', 'accountant') THEN 0 ELSE 1 END, skill DESC LIMIT 1;
                EXIT WHEN sid IS NULL;
                EXIT WHEN sim.post(p, 'staff/assign', jsonb_build_object('staff', sid, 'kind', 'business', 'id', b.id)) IS NULL;
                have := have + 1;
            END LOOP;
        END LOOP;
        IF 'automate' = ANY (s.flags) AND emp_mod(p, 'automation.unlocked') >= 1 THEN
            FOR a IN SELECT ac.* FROM activities ac WHERE ac.code = ANY (s.acts) AND ac.automatable AND ac.crew = 0 AND ac.enabled
                     AND emp_mastery_level(p, ac.code) >= setting_num('activity.auto_mastery', 3) AND emp_req_ok(p, ac.req)
                     AND NOT EXISTS (SELECT 1 FROM activity_automations au WHERE au.player_id = p AND au.code = ac.code)
                     ORDER BY ac.reward_max DESC LOOP
                EXIT WHEN (SELECT count(*) FROM activity_automations WHERE player_id = p) >= 1 + floor(emp_mod(p, 'automation.slots'));
                SELECT id INTO sid FROM staff st WHERE st.player_id = p AND st.assignment = 'none' AND emp_staff_available(st) ORDER BY skill DESC LIMIT 1;
                EXIT WHEN sid IS NULL;
                PERFORM sim.goto(p, ARRAY(SELECT jsonb_array_elements_text(a.near)));
                PERFORM sim.post(p, 'staff/assign', jsonb_build_object('staff', sid, 'kind', 'activity', 'code', a.code));
            END LOOP;
        END IF;
    END IF;

    -- business and HQ upgrades with money to spare: the cheapest open one
    IF 'upgrades' = ANY (s.flags) THEN
        SELECT bz.id AS bid, bu.code, ceil(bu.cost * power(bu.cost_growth, coalesce((bz.upgrades->>bu.code)::int, 0)) * idx) AS c INTO u
        FROM businesses bz JOIN business_upgrades bu ON bu.business_type IN (bz.type, '*')
        WHERE bz.player_id = p AND coalesce((bz.upgrades->>bu.code)::int, 0) < bu.max_level AND emp_req_ok(p, bu.req)
          AND NOT EXISTS (SELECT 1 FROM jsonb_each_text(bu.needs) nd WHERE coalesce((bz.upgrades->>nd.key)::int, 0) < nd.value::int)
        ORDER BY 3 LIMIT 1;
        IF u.bid IS NOT NULL AND u.c * 3 < sim.money(p) - reserve THEN
            PERFORM sim.post(p, 'business/upgrade', jsonb_build_object('id', u.bid, 'code', u.code));
        END IF;
        IF 'hq' = ANY (s.flags) AND (SELECT hq_property FROM player_empire WHERE player_id = p) IS NOT NULL THEN
            SELECT h.code, ceil(h.cost * power(h.cost_growth, coalesce(hl.level, 0)) * idx) AS c INTO u
            FROM hq_parts h LEFT JOIN hq_levels hl ON hl.player_id = p AND hl.part = h.code
            WHERE coalesce(hl.level, 0) < h.max_level AND emp_req_ok(p, h.req) ORDER BY 2 LIMIT 1;
            IF u.code IS NOT NULL AND u.c * 4 < sim.money(p) - reserve THEN
                PERFORM sim.post(p, 'hq/upgrade', jsonb_build_object('part', u.code));
            END IF;
        END IF;
    END IF;
END $$;

-- ---------------------------------------------------------------- recording

CREATE FUNCTION sim.record_milestones(dayf double precision) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO sim.milestones (pid, key, day)
    SELECT sp.pid, k.key, dayf FROM sim.players sp CROSS JOIN LATERAL (VALUES
        ('first business', EXISTS (SELECT 1 FROM businesses WHERE player_id = sp.pid)),
        ('first property bought', EXISTS (SELECT 1 FROM properties WHERE owner_player_id = sp.pid)),
        ('first staff hired', EXISTS (SELECT 1 FROM staff WHERE player_id = sp.pid) OR emp_counter(sp.pid, 'staff_hired') > 0),
        ('first research done', EXISTS (SELECT 1 FROM player_research WHERE player_id = sp.pid)),
        ('first vehicle', emp_counter(sp.pid, 'vehicles_bought') > 0),
        ('first loan', EXISTS (SELECT 1 FROM loans WHERE player_id = sp.pid)),
        ('first automation', EXISTS (SELECT 1 FROM activity_automations WHERE player_id = sp.pid)),
        ('rank: hustler', (SELECT r.ord FROM ranks r JOIN player_empire e ON e.rank = r.code WHERE e.player_id = sp.pid) >= 2),
        ('rank: operator', (SELECT r.ord FROM ranks r JOIN player_empire e ON e.rank = r.code WHERE e.player_id = sp.pid) >= 3),
        ('rank: business owner', (SELECT r.ord FROM ranks r JOIN player_empire e ON e.rank = r.code WHERE e.player_id = sp.pid) >= 4),
        ('rank: boss', (SELECT r.ord FROM ranks r JOIN player_empire e ON e.rank = r.code WHERE e.player_id = sp.pid) >= 5),
        ('rank: tycoon', (SELECT r.ord FROM ranks r JOIN player_empire e ON e.rank = r.code WHERE e.player_id = sp.pid) >= 6),
        ('level 3', (SELECT level FROM players WHERE id = sp.pid) >= 3),
        ('level 5', (SELECT level FROM players WHERE id = sp.pid) >= 5),
        ('level 7', (SELECT level FROM players WHERE id = sp.pid) >= 7),
        ('level 10', (SELECT level FROM players WHERE id = sp.pid) >= 10),
        ('net worth $100K', emp_net_worth(sp.pid) >= 100000),
        ('net worth $1M', emp_net_worth(sp.pid) >= 1000000),
        ('evicted', EXISTS (SELECT 1 FROM rentals WHERE player_id = sp.pid AND end_reason = 'evicted')),
        ('jailed', (SELECT jailed_until IS NOT NULL FROM players WHERE id = sp.pid))
    ) AS k(key, reached)
    WHERE k.reached ON CONFLICT DO NOTHING
$$;

CREATE FUNCTION sim.record_day(d int, full_snap boolean) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE region int := (SELECT min(id) FROM regions); t0 timestamptz := now() - interval '1 day';
BEGIN
    -- money in and out by category: the empire's hourly book (emp_flows, kept 14 days by the game, so copied daily)
    INSERT INTO sim.flows (day, style, src, category, amount)
    SELECT d, sp.style, 'empire', f.category, sum(f.amount) FROM emp_flows f JOIN sim.players sp ON sp.pid = f.player_id
    WHERE f.hour >= t0 AND f.hour < now() GROUP BY sp.style, f.category
    ON CONFLICT ON CONSTRAINT flows_pkey DO UPDATE SET amount = sim.flows.amount + EXCLUDED.amount;
    -- and the older economy's cash ledger, for the kinds the empire book does not carry
    INSERT INTO sim.flows (day, style, src, category, amount)
    SELECT d, sp.style, 'ledger', l.kind, sum(l.amount) FROM ledger l JOIN sim.players sp ON sp.pid = l.player_id
    WHERE l.created_at >= t0 AND l.created_at < now() GROUP BY sp.style, l.kind
    ON CONFLICT ON CONSTRAINT flows_pkey DO UPDATE SET amount = sim.flows.amount + EXCLUDED.amount;
    INSERT INTO sim.daily
    SELECT d, sum(p.cash + p.bank + p.dirty_cash + coalesce(e.stash, 0)), avg(p.cash + p.bank + p.dirty_cash + coalesce(e.stash, 0)),
        emp_index(), percentile_cont(0.5) WITHIN GROUP (ORDER BY emp_net_worth(p.id)),
        (SELECT avg(emp_market_mid(region, g.code) / g.base_price) FROM goods g),
        (SELECT count(*) FROM businesses), (SELECT count(*) FROM world_events WHERE ends_at > now())
    FROM sim.players sp JOIN players p ON p.id = sp.pid LEFT JOIN player_empire e ON e.player_id = p.id
    ON CONFLICT DO NOTHING;
    INSERT INTO sim.prices SELECT d, g.code, emp_market_mid(region, g.code), g.base_price FROM goods g ON CONFLICT DO NOTHING;
    PERFORM sim.record_milestones(d);
    IF full_snap THEN
        INSERT INTO sim.snap
        SELECT d, sp.pid, sp.style, p.cash, p.bank, p.dirty_cash, coalesce(e.stash, 0), emp_net_worth(p.id), p.level, p.xp, e.rank,
            coalesce((SELECT ord FROM ranks WHERE code = e.rank), 1),
            (SELECT count(*) FROM businesses WHERE player_id = p.id), (SELECT count(*) FROM staff WHERE player_id = p.id),
            (SELECT count(*) FROM player_research WHERE player_id = p.id), (SELECT count(*) FROM properties WHERE owner_player_id = p.id),
            (SELECT count(*) FROM vehicles WHERE player_id = p.id),
            coalesce((SELECT sum(ceil(balance)) FROM loans WHERE player_id = p.id AND status = 'open'), 0), p.notoriety
        FROM sim.players sp JOIN players p ON p.id = sp.pid LEFT JOIN player_empire e ON e.player_id = p.id
        ON CONFLICT DO NOTHING;
    END IF;
END $$;

-- ---------------------------------------------------------------- the driver

-- Day by day, hour by hour: the background jobs every hour (run_income as the server's job does; run_rent, run_bills,
-- job_settle_all and emp_sweep as their pg_cron comments say), then the players whose session is this hour, in
-- 5-minute steps. One transaction per hour.
CREATE PROCEDURE sim.run(first_day int, last_day int, checkpoints int[])
LANGUAGE plpgsql AS $$
DECLARE d int; h int; st int; base timestamptz := (SELECT value::timestamptz FROM sim.state WHERE key = 'start');
        s sim.styles; sp record; t0 timestamptz; nsteps int;
BEGIN
    FOR d IN first_day..last_day LOOP
        t0 := clock_timestamp();
        INSERT INTO sim.state VALUES ('day', d::text) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
        FOR h IN 0..23 LOOP
            PERFORM sim.set_clock(base + make_interval(days => d - 1, hours => h));
            PERFORM sim.exec(NULL, 'run_income', 'SELECT row(r.*)::text FROM run_income(2000) r');
            PERFORM sim.exec(NULL, 'run_rent', 'SELECT run_rent(2000)::text');
            PERFORM sim.exec(NULL, 'run_bills', 'SELECT run_bills(2000)::text');
            PERFORM sim.exec(NULL, 'job_settle_all', 'SELECT job_settle_all()::text');
            -- emp_sweep: hourly for its world part (economy statistics and price index, events, order expiry: lim 0
            -- settles nobody), and every sweep_hours for the players away (settlement is computed from timestamps, so
            -- the cadence only changes when away-players' money shows up, not how much)
            IF sim.cfg('sweep', '1') = '1' THEN
                PERFORM sim.exec(NULL, 'emp_sweep', format('SELECT emp_sweep(%s)::text',
                    CASE WHEN h % sim.cfg('sweep_hours', '6')::int = 0 THEN 500 ELSE 0 END));
            END IF;
            nsteps := coalesce((SELECT max(x.steps) FROM sim.styles x WHERE h = ANY (x.hours)), 0);
            FOR st IN 0..nsteps - 1 LOOP
                PERFORM sim.set_clock(base + make_interval(days => d - 1, hours => h, mins => 5 * st));
                FOR sp IN SELECT p.pid, p.style FROM sim.players p JOIN sim.styles y ON y.style = p.style
                          WHERE h = ANY (y.hours) AND st < y.steps ORDER BY p.pid LOOP
                    SELECT * INTO s FROM sim.styles WHERE style = sp.style;
                    IF st = 0 THEN PERFORM sim.manage(sp.pid, s); END IF;
                    IF cardinality(s.acts) > 0 THEN PERFORM sim.step(sp.pid, s); END IF;
                END LOOP;
            END LOOP;
            COMMIT;
        END LOOP;
        PERFORM sim.set_clock(base + make_interval(days => d));
        PERFORM sim.record_day(d, d = ANY (checkpoints) OR d = last_day);
        COMMIT;
        RAISE NOTICE 'day % done in % s (errors so far: %)', d, round(extract(epoch FROM clock_timestamp() - t0)::numeric, 1), (SELECT count(*) FROM sim.errors);
    END LOOP;
END $$;
