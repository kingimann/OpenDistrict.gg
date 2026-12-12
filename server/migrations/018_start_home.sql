-- 018_start_home: the start, homes, rent, odd jobs and the guest deadline (docs/PROGRESSION.md; phase 1b of
-- docs/MOVEMENT.md). Owner, 2026-12-12: "at the start i want user to choose which country, city ... start wtih 5k they
-- can only rent apartments that are really beat up"; "small apartments nothing big, no condos"; "if guest users dont
-- claim there account with 24 hours, there properties should go back up for sale". Rules in SQL for both servers, under
-- the /api/travel/* paths both already route to travel_request() (redefined at the end). Existing players keep their
-- cash and what they own; the new start applies to new players.

UPDATE settings SET value = '5000' WHERE key = 'economy.starting_cash';
INSERT INTO settings (key, value) VALUES
    ('guest.deadline_hours', '24'),
    ('home.return_minutes', '30'),
    ('rent.evict_hours', '24'),
    ('start.radius_m', '8000'),          -- Natural Earth city points can be a few km from the centre
    ('jobs.cooldown_minutes', '10'),
    ('jobs.level_bonus', '0.1'),
    ('jobs.xp', '25')
ON CONFLICT (key) DO NOTHING;

-- Buying unlocks later (PROGRESSION.md section 4): a starting player rents first.
UPDATE categories SET min_level = CASE code
    WHEN 'house' THEN 4 WHEN 'vacant' THEN 5 WHEN 'retail' THEN 5 WHEN 'apartment' THEN 6 WHEN 'restaurant' THEN 6
    WHEN 'office' THEN 7 WHEN 'warehouse' THEN 7 WHEN 'factory' THEN 8 WHEN 'hotel' THEN 9 WHEN 'nightclub' THEN 10
    WHEN 'complex' THEN 11 WHEN 'casino' THEN 12 ELSE min_level END;

-- ---- rent ------------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS rent_tiers (
    tier          text PRIMARY KEY,
    label         text NOT NULL,
    rent_per_hour bigint NOT NULL,
    min_level     integer NOT NULL,
    min_cash      bigint NOT NULL DEFAULT 0,
    share         integer NOT NULL,          -- per cent of homes in this tier
    sort          integer NOT NULL
);
ALTER TABLE rent_tiers ENABLE ROW LEVEL SECURITY;
INSERT INTO rent_tiers (tier, label, rent_per_hour, min_level, min_cash, share, sort) VALUES
    ('rundown', 'Run-down', 15, 1, 0, 40, 1),
    ('basic', 'Basic', 45, 2, 0, 30, 2),
    ('good', 'Good', 120, 4, 20000, 20, 3),
    ('luxury', 'Luxury', 400, 7, 100000, 10, 4)
ON CONFLICT (tier) DO NOTHING;

-- A home's tier, or null when it is not a home one can rent (not a house or an apartment building of at most 4
-- floors: no condos, no towers). Fixed per building, the game's own (it does not use the owner's condition meter).
CREATE OR REPLACE FUNCTION rent_tier(p properties) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p.category NOT IN ('house', 'apartment') OR p.levels > 4 OR p.area_m2 < 25 THEN NULL
        ELSE (SELECT t.tier FROM rent_tiers t
              WHERE (SELECT coalesce(sum(u.share), 0) FROM rent_tiers u WHERE u.sort <= t.sort)
                    > abs(hashtext('tier:' || p.id)) % 100
              ORDER BY t.sort LIMIT 1) END
$$;

CREATE TABLE IF NOT EXISTS rentals (
    id            bigserial PRIMARY KEY,
    player_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    property_id   bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    tier          text NOT NULL REFERENCES rent_tiers(tier),
    rent_per_hour bigint NOT NULL,
    started_at    timestamptz NOT NULL DEFAULT now(),
    paid_until    timestamptz NOT NULL DEFAULT now(),
    owed          bigint NOT NULL DEFAULT 0,
    arrears_since timestamptz,
    ended_at      timestamptz,
    end_reason    text
);
ALTER TABLE rentals ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS rentals_one_home ON rentals (player_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS rentals_due ON rentals (paid_until) WHERE ended_at IS NULL;

ALTER TABLE players ADD COLUMN IF NOT EXISTS home_property_id bigint REFERENCES properties(id) ON DELETE SET NULL;
ALTER TABLE players ADD COLUMN IF NOT EXISTS home_return_at timestamptz;

-- Charges rent up to now for at most max_rows leases (pg_cron every minute, beside run_income). A player who cannot
-- pay owes the rest; after rent.evict_hours of arrears the lease ends (evicted: no home; the player keeps their place
-- on the map and their cash). How many leases were charged.
CREATE OR REPLACE FUNCTION run_rent(max_rows integer) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r rentals%ROWTYPE; due bigint; have bigint; paid bigint; bal bigint; still bigint; n integer := 0;
BEGIN
    FOR r IN SELECT * FROM rentals WHERE ended_at IS NULL AND paid_until < now() - interval '1 minute'
             ORDER BY paid_until LIMIT max_rows FOR UPDATE SKIP LOCKED LOOP
        due := floor(r.rent_per_hour * extract(epoch FROM (now() - r.paid_until)) / 3600.0)::bigint + r.owed;
        SELECT cash INTO have FROM players WHERE id = r.player_id FOR UPDATE;
        paid := greatest(0, least(have, due));
        IF paid > 0 THEN
            UPDATE players SET cash = cash - paid WHERE id = r.player_id RETURNING cash INTO bal;
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (r.player_id, -paid, bal, 'rent', r.property_id);
        END IF;
        still := due - paid;
        UPDATE rentals SET paid_until = now(), owed = still,
               arrears_since = CASE WHEN still > 0 THEN coalesce(arrears_since, now()) END
        WHERE id = r.id;
        IF still > 0 AND r.arrears_since IS NOT NULL
           AND r.arrears_since < now() - make_interval(hours => setting_num('rent.evict_hours', 24)::int) THEN
            UPDATE rentals SET ended_at = now(), end_reason = 'evicted' WHERE id = r.id;
            UPDATE players SET home_property_id = NULL WHERE id = r.player_id AND home_property_id = r.property_id;
            INSERT INTO events (region_id, player_id, kind, payload)
            VALUES (NULL, r.player_id, 'home.evicted', jsonb_build_object('property', r.property_id, 'owed', still));
        END IF;
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

-- Starts a lease on `prop` for `player` (ending any other): the rent is checked against the player's level and cash.
CREATE OR REPLACE FUNCTION rent_home(player bigint, prop bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; t rent_tiers%ROWTYPE; want text; lvl integer; have bigint;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    want := rent_tier(p);
    IF want IS NULL THEN
        PERFORM api_fail(409, 'there are no flats to rent here: homes are houses and small apartment buildings');
    END IF;
    IF NOT guest_can(player, 'rent_starter') THEN
        PERFORM api_fail(403, guest_message('rent_starter'));
    END IF;
    SELECT * INTO t FROM rent_tiers WHERE rent_tiers.tier = want;
    SELECT pl.level, pl.cash INTO lvl, have FROM players pl WHERE pl.id = player FOR UPDATE;
    IF lvl < t.min_level OR have < t.min_cash THEN
        PERFORM api_fail(403, lower(t.label) || ' flats unlock at level ' || t.min_level
            || CASE WHEN t.min_cash > 0 THEN ' with $' || to_char(t.min_cash, 'FM999,999,999') ELSE '' END);
    END IF;
    IF EXISTS (SELECT 1 FROM rentals WHERE player_id = player AND property_id = prop AND ended_at IS NULL) THEN
        PERFORM api_fail(409, 'you already live here');
    END IF;
    -- the old lease: settle what is owed first, then end it
    PERFORM run_rent_for(player);
    UPDATE rentals SET ended_at = now(), end_reason = 'moved' WHERE player_id = player AND ended_at IS NULL;
    INSERT INTO rentals (player_id, property_id, tier, rent_per_hour) VALUES (player, prop, t.tier, t.rent_per_hour);
    UPDATE players SET home_property_id = prop WHERE id = player;
END $$;

-- Charges one player's rent now (before moving out).
CREATE OR REPLACE FUNCTION run_rent_for(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r rentals%ROWTYPE; due bigint; have bigint; paid bigint; bal bigint;
BEGIN
    SELECT * INTO r FROM rentals WHERE player_id = player AND ended_at IS NULL FOR UPDATE;
    IF r.id IS NULL THEN
        RETURN;
    END IF;
    due := floor(r.rent_per_hour * extract(epoch FROM (now() - r.paid_until)) / 3600.0)::bigint + r.owed;
    SELECT cash INTO have FROM players WHERE id = player FOR UPDATE;
    paid := greatest(0, least(have, due));
    IF paid > 0 THEN
        UPDATE players SET cash = cash - paid WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (player, -paid, bal, 'rent', r.property_id);
    END IF;
    UPDATE rentals SET paid_until = now(), owed = due - paid WHERE id = r.id;
END $$;

-- The street point at a building's door: the nearest point of the nearest road (within 300 m), else its centre.
CREATE OR REPLACE FUNCTION door_of(prop bigint) RETURNS geometry
LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT ST_ClosestPoint(r.geom, p.centroid) FROM roads r
         WHERE r.geom && ST_Expand(p.centroid, 0.004) AND ST_DWithin(r.geom::geography, p.centroid::geography, 300)
         ORDER BY r.geom <-> p.centroid LIMIT 1),
        p.centroid)
    FROM properties p WHERE p.id = prop
$$;

-- ---- the start --------------------------------------------------------------------------------------------------------

-- Cities a new player can start in: world cities with run-down starter flats loaded within start.radius_m of the
-- centre (StartCity list), the biggest first.
CREATE OR REPLACE FUNCTION start_cities() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'admin1', w.admin1, 'country', w.country,
        'lon', w.lon, 'lat', w.lat) ORDER BY w.pop DESC), '[]')
    FROM world_places w
    WHERE EXISTS (SELECT 1 FROM properties p
                  WHERE p.centroid && ST_Expand(ST_SetSRID(ST_MakePoint(w.lon, w.lat), 4326), setting_num('start.radius_m', 8000) / 60000.0)
                    AND ST_DWithin(p.centroid::geography, ST_SetSRID(ST_MakePoint(w.lon, w.lat), 4326)::geography,
                                   setting_num('start.radius_m', 8000))
                    AND rent_tier(p) = 'rundown' AND p.owner_player_id IS NULL)
$$;

-- POST /api/travel/start {city}: a new player (no place yet) starts in a city: the server rents them a run-down flat
-- near the centre (one of the 25 nearest, at random), and they stand at its door. Their home.
CREATE OR REPLACE FUNCTION start_in_city(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w world_places%ROWTYPE; centre geometry; flat bigint; has geometry;
BEGIN
    SELECT loc INTO has FROM players WHERE id = player FOR UPDATE;
    IF has IS NOT NULL THEN
        PERFORM api_fail(409, 'you have already started');
    END IF;
    BEGIN
        SELECT * INTO w FROM world_places WHERE id = (body->>'city')::integer;
    EXCEPTION WHEN others THEN
        PERFORM api_fail(400, 'city is needed');
    END;
    IF w.id IS NULL THEN
        PERFORM api_fail(404, 'no such city');
    END IF;
    centre := ST_SetSRID(ST_MakePoint(w.lon, w.lat), 4326);
    SELECT id INTO flat FROM (
        SELECT p.id FROM properties p
        WHERE p.centroid && ST_Expand(centre, setting_num('start.radius_m', 8000) / 60000.0)
          AND ST_DWithin(p.centroid::geography, centre::geography, setting_num('start.radius_m', 8000))
          AND rent_tier(p) = 'rundown' AND p.owner_player_id IS NULL
        ORDER BY p.centroid <-> centre LIMIT 25) near
    ORDER BY random() LIMIT 1;
    IF flat IS NULL THEN
        PERFORM api_fail(409, 'this city is not on the map yet: pick another');
    END IF;
    PERFORM rent_home(player, flat);
    UPDATE players SET loc = door_of(flat), loc_at = now() WHERE id = player;
    RETURN travel_state(player);
END $$;

-- POST /api/travel/home: back home, free and at once, once every home.return_minutes; not while travelling, working
-- or busy (combat, pursuits: players.busy_until).
CREATE OR REPLACE FUNCTION travel_go_home(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE home bigint; last timestamptz; busy timestamptz; wait interval;
BEGIN
    PERFORM travel_settle(player);
    PERFORM job_settle(player);
    SELECT home_property_id, home_return_at, busy_until INTO home, last, busy FROM players WHERE id = player FOR UPDATE;
    IF home IS NULL THEN
        PERFORM api_fail(409, 'you have no home: rent a flat first');
    END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving') THEN
        PERFORM api_fail(409, 'you are on your way somewhere: stop first');
    END IF;
    IF EXISTS (SELECT 1 FROM jobs WHERE player_id = player AND status = 'working') THEN
        PERFORM api_fail(409, 'finish your job first');
    END IF;
    IF busy IS NOT NULL AND busy > now() THEN
        PERFORM api_fail(409, 'not now: you are busy');
    END IF;
    wait := make_interval(mins => setting_num('home.return_minutes', 30)::int);
    IF last IS NOT NULL AND last + wait > now() THEN
        PERFORM api_fail(429, 'you can go home for free again in ' || ceil(extract(epoch FROM (last + wait - now())) / 60)::int || ' min');
    END IF;
    UPDATE players SET loc = door_of(home), loc_at = now(), home_return_at = now() WHERE id = player;
    RETURN travel_state(player);
END $$;

-- ---- odd jobs ---------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS job_kinds (
    category   text PRIMARY KEY REFERENCES categories(code),
    label      text NOT NULL,       -- what the job is, in the game's own words
    pay        bigint NOT NULL,
    seconds    integer NOT NULL
);
ALTER TABLE job_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO job_kinds (category, label, pay, seconds) VALUES
    ('retail', 'Stack shelves', 90, 20),
    ('restaurant', 'Wash dishes', 110, 25),
    ('office', 'Run errands', 140, 30),
    ('warehouse', 'Unload a truck', 180, 35),
    ('factory', 'Work a shift on the line', 220, 40),
    ('hotel', 'Carry luggage', 120, 25),
    ('nightclub', 'Work the door', 250, 40),
    ('complex', 'Clean the atrium', 100, 25),
    ('casino', 'Count chips', 230, 40)
ON CONFLICT (category) DO NOTHING;

CREATE TABLE IF NOT EXISTS jobs (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    property_id bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    label       text NOT NULL,
    pay         bigint NOT NULL,
    xp          bigint NOT NULL,
    started_at  timestamptz NOT NULL DEFAULT now(),
    done_at     timestamptz NOT NULL,
    status      text NOT NULL DEFAULT 'working' CHECK (status IN ('working', 'paid')),
    idem_key    text NOT NULL
);
ALTER TABLE jobs ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS jobs_one_working ON jobs (player_id) WHERE status = 'working';
CREATE UNIQUE INDEX IF NOT EXISTS jobs_idem ON jobs (player_id, idem_key);
CREATE INDEX IF NOT EXISTS jobs_recent ON jobs (player_id, property_id, started_at);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs (done_at) WHERE status = 'working';

-- Pays the player's finished job (lazily, on the next read, or by the sweep). Whether one was paid.
CREATE OR REPLACE FUNCTION job_settle(player bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE j jobs%ROWTYPE;
BEGIN
    UPDATE jobs SET status = 'paid' WHERE player_id = player AND status = 'working' AND done_at <= now()
    RETURNING * INTO j;
    IF j.id IS NULL THEN
        RETURN false;
    END IF;
    PERFORM api_credit(player, j.pay, 'job', j.property_id);
    PERFORM api_add_xp(player, j.xp);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (NULL, player, 'job.paid', jsonb_build_object('job', j.id, 'pay', j.pay, 'label', j.label));
    RETURN true;
END $$;

CREATE OR REPLACE FUNCTION job_settle_all() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE p bigint; n integer := 0;
BEGIN
    FOR p IN SELECT player_id FROM jobs WHERE status = 'working' AND done_at <= now() LIMIT 5000 LOOP
        IF job_settle(p) THEN
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- The job at a building for this player now: label, pay, seconds, and why not (null: it can be taken).
CREATE OR REPLACE FUNCTION job_offer(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE k job_kinds%ROWTYPE; lvl integer; pay bigint; why text; next_at timestamptz;
BEGIN
    SELECT j.* INTO k FROM job_kinds j JOIN properties p ON p.category = j.category WHERE p.id = prop;
    IF k.category IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT level INTO lvl FROM players WHERE id = player;
    pay := round(k.pay * (1 + setting_num('jobs.level_bonus', 0.1) * (coalesce(lvl, 1) - 1)));
    SELECT max(started_at) + make_interval(mins => setting_num('jobs.cooldown_minutes', 10)::int) INTO next_at
    FROM jobs WHERE player_id = player AND property_id = prop;
    why := CASE
        WHEN NOT guest_can(player, 'local_jobs') THEN guest_message('local_jobs')
        WHEN EXISTS (SELECT 1 FROM jobs WHERE player_id = player AND status = 'working') THEN 'you are already working'
        WHEN next_at IS NOT NULL AND next_at > now()
            THEN 'no more work here for ' || ceil(extract(epoch FROM (next_at - now())) / 60)::int || ' min'
        WHEN NOT travel_near(player, prop, setting_num('presence.metres', 60)) THEN 'you have to be there: walk to it first'
        END;
    RETURN jsonb_build_object('label', k.label, 'pay', pay, 'seconds', k.seconds,
        'xp', setting_num('jobs.xp', 25)::bigint, 'blocked', why);
END $$;

-- POST /api/travel/job {property, key}: starts the job there (in person, one at a time). Repeating a key returns the
-- state and starts nothing.
CREATE OR REPLACE FUNCTION job_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE prop bigint; key text := coalesce(body->>'key', ''); o jsonb;
BEGIN
    IF key !~ '^[A-Za-z0-9_-]{8,64}$' THEN
        PERFORM api_fail(400, 'a request key (8 to 64 letters, digits, - or _) is needed');
    END IF;
    PERFORM job_settle(player);
    PERFORM 1 FROM players WHERE id = player FOR UPDATE;
    IF EXISTS (SELECT 1 FROM jobs WHERE player_id = player AND idem_key = key) THEN
        RETURN travel_state(player);
    END IF;
    BEGIN
        prop := (body->>'property')::bigint;
    EXCEPTION WHEN others THEN
        PERFORM api_fail(400, 'property is needed');
    END;
    o := job_offer(player, prop);
    IF o IS NULL THEN
        PERFORM api_fail(409, 'there is no work here');
    END IF;
    IF o->>'blocked' IS NOT NULL THEN
        PERFORM api_fail(409, o->>'blocked');
    END IF;
    INSERT INTO jobs (player_id, property_id, label, pay, xp, done_at, idem_key)
    VALUES (player, prop, o->>'label', (o->>'pay')::bigint, (o->>'xp')::bigint,
            now() + make_interval(secs => (o->>'seconds')::int), key);
    RETURN travel_state(player);
END $$;

-- No walking while working, and no working while walking: checked where the rows are made, whoever makes them.
CREATE OR REPLACE FUNCTION trips_not_while_working() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM jobs WHERE player_id = NEW.player_id AND status = 'working' AND done_at > now()) THEN
        PERFORM api_fail(409, 'finish your job first');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trips_not_while_working ON trips;
CREATE TRIGGER trips_not_while_working BEFORE INSERT ON trips FOR EACH ROW EXECUTE FUNCTION trips_not_while_working();

CREATE OR REPLACE FUNCTION jobs_not_while_moving() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = NEW.player_id AND status = 'moving' AND arrive_at > now()) THEN
        PERFORM api_fail(409, 'you are on your way somewhere: stop first');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS jobs_not_while_moving ON jobs;
CREATE TRIGGER jobs_not_while_moving BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION jobs_not_while_moving();

-- GET /api/travel/offer?id=: what a building offers this player (PlaceOffer): a flat to rent (tier, rent, locked
-- reason) and odd work (job_offer).
CREATE OR REPLACE FUNCTION place_offer(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; t rent_tiers%ROWTYPE; lvl integer; have bigint; home bigint; rent jsonb;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    SELECT * INTO t FROM rent_tiers WHERE tier = rent_tier(p);
    SELECT pl.level, pl.cash, pl.home_property_id INTO lvl, have, home FROM players pl WHERE pl.id = player;
    IF t.tier IS NOT NULL THEN
        rent := jsonb_build_object('tier', t.tier, 'label', t.label, 'rentPerHour', t.rent_per_hour,
            'home', home = prop,
            'blocked', CASE WHEN home = prop THEN 'you live here'
                            WHEN lvl < t.min_level OR have < t.min_cash
                            THEN 'unlocks at level ' || t.min_level
                                 || CASE WHEN t.min_cash > 0 THEN ' with $' || to_char(t.min_cash, 'FM999,999,999') ELSE '' END
                       END);
    END IF;
    RETURN jsonb_build_object('id', prop, 'rent', rent, 'job', job_offer(player, prop));
END $$;

-- ---- the guest deadline -------------------------------------------------------------------------------------------------

-- Guests who did not save their progress within guest.deadline_hours: what they held goes back on the market (with an
-- event for open maps) and the guest is deleted, with their leases, trips, jobs and sessions (pg_cron every 10
-- minutes). How many.
CREATE OR REPLACE FUNCTION expire_guests() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE gone integer := 0; g record;
BEGIN
    FOR g IN SELECT id FROM players
             WHERE is_guest AND created_at < now() - make_interval(hours => setting_num('guest.deadline_hours', 24)::int)
             ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED LOOP
        INSERT INTO events (region_id, player_id, kind, payload)
        SELECT p.region_id, NULL, 'property.owner', jsonb_build_object('id', p.id, 'owner', NULL)
        FROM properties p WHERE p.owner_player_id = g.id;
        UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, upgrade_level = 0, security = 0,
               income_paid_at = NULL, income_carry = 0, version = version + 1
        WHERE owner_player_id = g.id;
        DELETE FROM ledger WHERE player_id = g.id;
        DELETE FROM events WHERE player_id = g.id;
        DELETE FROM players WHERE id = g.id;   -- sessions, leases, trips and jobs go with it (ON DELETE CASCADE)
        gone := gone + 1;
    END LOOP;
    RETURN gone;
END $$;

-- The SQL API's profile (as in 015) with the guest's deadline.
CREATE OR REPLACE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    PERFORM job_settle(player);
    SELECT jsonb_build_object('id', pl.id, 'username', pl.username, 'cash', pl.cash, 'level', pl.level, 'xp', pl.xp,
        'reputation', pl.reputation, 'isAdmin', pl.is_admin, 'protectedUntil', pl.protected_until,
        'homeRegion', pl.home_region_id,
        'properties', (SELECT count(*) FROM properties WHERE owner_player_id = pl.id),
        'incomePerHour', (SELECT coalesce(round(sum(property_income(x) - property_expenses(x))), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'netWorth', pl.cash + (SELECT coalesce(sum(property_value(x)), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'channel', 'openwar:p:' || pl.channel_key, 'guest', pl.is_guest,
        'cashCap', CASE WHEN pl.is_guest THEN setting_num('guest.cash_cap', 25000)::bigint END,
        'levelCap', CASE WHEN pl.is_guest THEN setting_num('guest.level_cap', 5)::bigint END,
        'guestExpiresAt', CASE WHEN pl.is_guest
            THEN pl.created_at + make_interval(hours => setting_num('guest.deadline_hours', 24)::int) END)
    INTO r FROM players pl WHERE pl.id = player;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    RETURN r;
END $$;

-- ---- the state, with home and job -----------------------------------------------------------------------------------

-- The player's place, journey, home and job (TravelState), settled first.
CREATE OR REPLACE FUNCTION travel_state(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE loc geometry; t trips%ROWTYPE; route jsonb; home bigint; back_at timestamptz; j jobs%ROWTYPE; homej jsonb;
        r rentals%ROWTYPE;
BEGIN
    PERFORM travel_settle(player);
    PERFORM job_settle(player);
    SELECT pl.loc, pl.home_property_id,
           pl.home_return_at + make_interval(mins => setting_num('home.return_minutes', 30)::int)
    INTO loc, home, back_at FROM players pl WHERE pl.id = player;
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving';
    IF t.id IS NOT NULL THEN
        SELECT jsonb_agg(v ORDER BY o) INTO route FROM (
            SELECT (d.path[1] - 1) * 2 AS o, round(ST_X(d.geom)::numeric, 7) AS v FROM ST_DumpPoints(t.route) d
            UNION ALL
            SELECT (d.path[1] - 1) * 2 + 1, round(ST_Y(d.geom)::numeric, 7) FROM ST_DumpPoints(t.route) d) x;
    END IF;
    SELECT * INTO j FROM jobs WHERE player_id = player AND status = 'working';
    IF home IS NOT NULL THEN
        SELECT * INTO r FROM rentals WHERE player_id = player AND ended_at IS NULL;
        SELECT jsonb_build_object('id', p.id, 'label', travel_label(p.centroid, p.id), 'lon', ST_X(door_of(p.id)),
               'lat', ST_Y(door_of(p.id)), 'rentPerHour', r.rent_per_hour, 'owed', coalesce(r.owed, 0),
               'freeReturnAt', CASE WHEN back_at > now() THEN back_at END)
        INTO homej FROM properties p WHERE p.id = home;
    END IF;
    RETURN jsonb_build_object(
        'loc', travel_lonlat(loc),
        'trip', CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', t.id, 'mode', t.mode, 'route', route, 'lengthM', round(t.length_m::numeric, 1),
            'departAt', t.depart_at, 'arriveAt', t.arrive_at, 'cost', t.cost, 'toLabel', t.to_label,
            'toProperty', t.to_property_id) END,
        'home', homej,
        'job', CASE WHEN j.id IS NULL THEN NULL ELSE jsonb_build_object('id', j.id, 'property', j.property_id,
            'label', j.label, 'pay', j.pay, 'startedAt', j.started_at, 'doneAt', j.done_at) END,
        'now', now());
END $$;

-- Every /api/travel request (as in 016, with the start, home, rent and jobs).
CREATE OR REPLACE FUNCTION travel_request(me bigint, method text, path text, query jsonb, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id bigint;
BEGIN
    IF path <> '/api/travel' AND path NOT LIKE '/api/travel/%' THEN
        RETURN NULL;
    END IF;
    IF path = '/api/travel/cities' AND method = 'GET' THEN
        RETURN start_cities();
    END IF;
    IF me = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/travel' AND method = 'GET' THEN
        RETURN travel_state(me);
    ELSIF path = '/api/travel' AND method = 'POST' THEN
        RETURN travel_start(me, coalesce(body, '{}'));
    ELSIF path = '/api/travel/cancel' AND method = 'POST' THEN
        RETURN travel_cancel(me);
    ELSIF path = '/api/travel/place' AND method = 'POST' THEN
        RETURN travel_place(me, coalesce(body, '{}'));
    ELSIF path = '/api/travel/start' AND method = 'POST' THEN
        RETURN start_in_city(me, coalesce(body, '{}'));
    ELSIF path = '/api/travel/home' AND method = 'POST' THEN
        RETURN travel_go_home(me);
    ELSIF path = '/api/travel/rent' AND method = 'POST' THEN
        BEGIN
            id := (body->>'property')::bigint;
        EXCEPTION WHEN others THEN
            PERFORM api_fail(400, 'property is needed');
        END;
        PERFORM rent_home(me, id);
        RETURN travel_state(me);
    ELSIF path = '/api/travel/job' AND method = 'POST' THEN
        RETURN job_start(me, coalesce(body, '{}'));
    ELSIF path = '/api/travel/offer' AND method = 'GET' THEN
        RETURN place_offer(me, api_query_long(query, 'id', 0));
    ELSIF path = '/api/travel/modes' AND method = 'GET' THEN
        RETURN travel_modes_for(me);
    ELSIF path = '/api/travel/inspect' AND method = 'GET' THEN
        id := api_query_long(query, 'id', 0);
        RETURN travel_inspect(me, id);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('rent_tier', 'run_rent', 'rent_home', 'run_rent_for', 'door_of', 'start_cities',
                                 'start_in_city', 'travel_go_home', 'job_settle', 'job_settle_all', 'job_offer',
                                 'job_start', 'trips_not_while_working', 'jobs_not_while_moving', 'place_offer',
                                 'expire_guests', 'travel_state', 'travel_request') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON rent_tiers, rentals, job_kinds, jobs FROM %I', r);
        END IF;
    END LOOP;
END $$;
