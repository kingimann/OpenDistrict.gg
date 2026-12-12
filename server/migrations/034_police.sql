-- Police that really come (owner, 2026-12-12: "when peds call the police i want the police to actually come. you
-- should be able to lose the police or pay them off"; "add cars the police can chase you in").
--
-- A report (028) now sends real officers: police_units, each on foot or in a car, with a route along the streets
-- (worked out by the game server: game/police.okay, a shortest path over the roads round them), departure and arrival
-- times, and a state:
--   responding  on the way to the reported place, timed to arrive when the report says
--   searching   looking round the place (or where they last saw the player) in a growing circle, until a time
--   chasing     they can see the player: after them, re-routed as the player moves
--   stopped     close enough to stop the player: pay them off, come quietly, or run
--   done        gave up, or dealt with the player
-- Everything is decided here, at each request (police_tick): where each officer is (along their route by time), whether
-- they can see the player (within sight, the line between them crossing no building, the player not inside one), the
-- chase, the stop. The game server asks for the routes police_tick wants and stores them (police_route_set). A car
-- cannot follow the player off the roads cars use: an officer gets out and goes on foot.

INSERT INTO settings (key, value) VALUES
    ('police.units_base', '1'),            -- officers per report, plus per wanted star, at most units_max
    ('police.units_per_star', '1'),
    ('police.units_max', '4'),
    ('police.units_gang', '1'),            -- more for a gang member's crime
    ('police.spawn_min_m', '250'),         -- they set out this far from the place ...
    ('police.spawn_max_m', '600'),
    ('police.sight_foot_m', '70'),         -- how far an officer sees the player (on foot / from a car)
    ('police.sight_car_m', '90'),
    ('police.catch_foot_m', '12'),         -- close enough to stop the player
    ('police.catch_car_m', '18'),
    ('police.speed_foot', '18'),           -- game metres a second: searching and chasing on foot (the player walks 20)
    ('police.speed_car', '38'),            -- in a car (much faster than walking: get off the roads)
    ('police.search_s', '60'),             -- how long they look round, plus per wanted star
    ('police.search_s_per_star', '30'),
    ('police.search_m', '60'),             -- the circle they search, growing by search_grow_m a second
    ('police.search_grow_m', '2'),
    ('police.stop_s', '25'),               -- a stopped player who does nothing is taken in after this
    ('police.bribe_base', '150'),          -- a bribe: base times (wanted + 1) times (1 + notoriety / 50)
    ('police.bribe_refuse', '0.12'),       -- an honest officer: refused with this chance, plus per point of notoriety
    ('police.bribe_refuse_per_notoriety', '0.004'),
    ('police.bribe_big', '2000'),          -- a bribe this big is refused more often
    ('police.bribe_big_refuse', '0.2')
ON CONFLICT (key) DO NOTHING;

CREATE TABLE police_units (
    id            bigserial PRIMARY KEY,
    player_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    report_id     bigint REFERENCES police_reports(id) ON DELETE SET NULL,
    kind          text NOT NULL CHECK (kind IN ('foot', 'car')),
    name          text NOT NULL,
    state         text NOT NULL CHECK (state IN ('responding', 'searching', 'chasing', 'stopped', 'done')),
    from_pt       geometry(Point, 4326) NOT NULL,      -- where the current route starts
    target        geometry(Point, 4326) NOT NULL,      -- where it goes
    route         geometry(LineString, 4326),          -- null until the game server has worked it out
    route_wanted  boolean NOT NULL DEFAULT true,
    depart_at     timestamptz NOT NULL DEFAULT now(),
    arrive_at     timestamptz NOT NULL DEFAULT now(),
    due_at        timestamptz,                         -- responding: when they should get there
    last_seen     geometry(Point, 4326),
    last_seen_at  timestamptz,
    search_from   timestamptz,
    search_until  timestamptz,
    stopped_at    timestamptz,
    created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX police_units_player ON police_units (player_id) WHERE state <> 'done';
ALTER TABLE police_units ENABLE ROW LEVEL SECURITY;

-- What the police did, for the page to say (once).
CREATE TABLE police_news (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    line       text NOT NULL,
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX police_news_player ON police_news (player_id, id);
ALTER TABLE police_news ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION police_say(player bigint, line text) RETURNS void LANGUAGE sql AS $$
    INSERT INTO police_news (player_id, line) VALUES (player, line)
$$;

-- Where an officer is now: along their route by time (at the start until it is worked out).
CREATE FUNCTION police_pos(u police_units) RETURNS geometry LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN u.route IS NULL OR now() <= u.depart_at THEN u.from_pt
                WHEN now() >= u.arrive_at THEN ST_EndPoint(u.route)
                ELSE ST_LineInterpolatePoint(u.route, extract(epoch FROM now() - u.depart_at)
                                                      / greatest(extract(epoch FROM u.arrive_at - u.depart_at), 0.001)) END
$$;

-- Whether the player is inside a building (they walked to one and are there): out of sight.
CREATE FUNCTION police_player_inside(player bigint, here geometry) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM trips t WHERE t.player_id = player AND t.to_property_id IS NOT NULL AND t.arrive_at <= now()
                   AND t.id = (SELECT max(id) FROM trips WHERE player_id = player)
                   AND ST_DWithin(t.to_pt::geography, here::geography, 3))
$$;

-- Whether an officer at `pos` can see the player at `here`: near enough, and no building in between.
CREATE FUNCTION police_sees(pos geometry, here geometry, metres double precision) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT ST_DWithin(pos::geography, here::geography, metres)
       AND NOT EXISTS (SELECT 1 FROM properties p WHERE p.footprint && ST_MakeLine(pos, here)
                       AND ST_Intersects(p.footprint, ST_MakeLine(pos, here)))
$$;

-- A road point between min_m and max_m from the place (for cars, on a road cars use).
CREATE FUNCTION police_spawn(place geometry, car boolean) RETURNS geometry
LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT dp.geom FROM roads r, ST_DumpPoints(r.geom) dp
         WHERE r.geom && ST_Expand(place, setting_num('police.spawn_max_m', 600) / 70000.0)
           AND (NOT car OR r.kind IN ('primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'primary_link',
                                      'secondary_link', 'tertiary_link', 'trunk', 'trunk_link', 'road'))
           AND ST_DWithin(dp.geom::geography, place::geography, setting_num('police.spawn_max_m', 600))
           AND NOT ST_DWithin(dp.geom::geography, place::geography, setting_num('police.spawn_min_m', 250))
         ORDER BY random() LIMIT 1),
        ST_Translate(place, 0.004, 0.003))
$$;

CREATE FUNCTION police_name(seed text) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT 'Officer ' || (ARRAY['Brannick', 'Corley', 'Dalton', 'Fenwick', 'Garrow', 'Halloran', 'Kessler', 'Lorimer',
                                'Marsh', 'Pellow', 'Quill', 'Rourke', 'Stanton', 'Tolliver', 'Varga', 'Wexley'])[1 + floor(street_hash01(seed) * 16)::int]
$$;

-- A report sends officers: more for a wanted player and for a gang member's crime. On foot first, then a car.
CREATE FUNCTION police_dispatch(r police_reports) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer; k integer; car boolean; from_ geometry;
BEGIN
    n := least(setting_num('police.units_max', 4)::int,
               setting_num('police.units_base', 1)::int + (setting_num('police.units_per_star', 1) * street_wanted(r.player_id))::int
               + CASE WHEN r.reason LIKE 'gang%' THEN setting_num('police.units_gang', 1)::int ELSE 0 END);
    FOR k IN 0 .. n - 1 LOOP
        car := k % 2 = 1;
        from_ := police_spawn(r.place, car);
        INSERT INTO police_units (player_id, report_id, kind, name, state, from_pt, target, due_at)
        VALUES (r.player_id, r.id, CASE WHEN car THEN 'car' ELSE 'foot' END, police_name(r.id || ':' || k), 'responding',
                from_, r.place, r.due_at);
    END LOOP;
END $$;

-- 028's report, now with officers sent.
CREATE OR REPLACE FUNCTION street_report(player bigint, ped text, pt geometry, reason text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r police_reports;
BEGIN
    INSERT INTO police_reports (player_id, ped, place, reason, due_at)
    VALUES (player, ped, pt, reason, now() + make_interval(secs => setting_num('street.police_delay_s', 25)))
    RETURNING * INTO r;
    PERFORM police_dispatch(r);
END $$;

-- Sends an officer somewhere: the route is worked out by the game server next (route_wanted).
CREATE FUNCTION police_go(u police_units, pos geometry, dest geometry, state text) RETURNS void LANGUAGE sql AS $$
    UPDATE police_units SET state = police_go.state, from_pt = pos, target = dest, route = NULL, route_wanted = true,
                            depart_at = now(), arrive_at = now()
    WHERE id = u.id
$$;

-- A random point to look at, round `centre`, within the circle searched so far.
CREATE FUNCTION police_search_point(centre geometry, since timestamptz) RETURNS geometry LANGUAGE sql VOLATILE AS $$
    SELECT ST_Project(centre::geography,
                      random() * (setting_num('police.search_m', 60) + setting_num('police.search_grow_m', 2) * extract(epoch FROM now() - since)),
                      random() * 2 * pi())::geometry
$$;

-- The police, now: for each officer after the player, what they see and do. Returns the routes wanted, for the game
-- server: [{id, from: [lon, lat], to: [lon, lat], car}].
CREATE FUNCTION police_tick(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u police_units; here geometry; inside boolean; pos geometry; sight double precision; catch double precision;
        seen boolean; any_seen boolean := false; w integer; centre geometry; on_road boolean; left_ integer;
BEGIN
    IF NOT EXISTS (SELECT 1 FROM police_units WHERE player_id = player AND state <> 'done') THEN
        RETURN '[]';
    END IF;
    here := travel_position(player);
    inside := here IS NULL OR police_player_inside(player, here);
    w := street_wanted(player);
    -- a car cannot follow the player off the roads cars use
    on_road := here IS NOT NULL AND EXISTS (SELECT 1 FROM roads r WHERE r.geom && ST_Expand(here, 0.0004)
        AND r.kind IN ('primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'primary_link', 'secondary_link',
                       'tertiary_link', 'trunk', 'trunk_link', 'road', 'living_street', 'service')
        AND ST_DWithin(r.geom::geography, here::geography, 20));
    FOR u IN SELECT * FROM police_units WHERE player_id = player AND state <> 'done' ORDER BY id FOR UPDATE LOOP
        -- no route from the game server after a few seconds (a server without it): straight there
        IF u.route_wanted AND u.depart_at < now() - interval '5 seconds' THEN
            PERFORM police_route_set(u.id, '[]');
            SELECT * INTO u FROM police_units WHERE id = u.id;
        END IF;
        pos := police_pos(u);
        sight := setting_num(CASE u.kind WHEN 'car' THEN 'police.sight_car_m' ELSE 'police.sight_foot_m' END, 70);
        catch := setting_num(CASE u.kind WHEN 'car' THEN 'police.catch_car_m' ELSE 'police.catch_foot_m' END, 12);
        seen := NOT inside AND police_sees(pos, here, sight);
        IF u.state = 'stopped' THEN
            -- the player ran: after them; did nothing for too long: taken in
            IF NOT ST_DWithin(pos::geography, here::geography, catch * 2) THEN
                PERFORM street_add_wanted(player, 1);
                PERFORM police_say(player, 'You ran from the police. They are after you.');
                PERFORM police_go(u, pos, here, 'chasing');
                UPDATE police_units SET last_seen = here, last_seen_at = now() WHERE id = u.id;
            ELSIF u.stopped_at < now() - make_interval(secs => setting_num('police.stop_s', 25)) THEN
                PERFORM police_arrest(player, u.name || ' takes you in.');
            END IF;
            any_seen := true;
            CONTINUE;
        END IF;
        IF seen THEN
            any_seen := true;
            UPDATE police_units SET last_seen = here, last_seen_at = now() WHERE id = u.id;
            IF ST_DWithin(pos::geography, here::geography, catch) THEN
                -- caught up: one officer stops the player; the rest wait
                IF NOT EXISTS (SELECT 1 FROM police_units WHERE player_id = player AND state = 'stopped') THEN
                    UPDATE police_units SET state = 'stopped', stopped_at = now(), from_pt = pos, target = pos, route = NULL,
                                            route_wanted = false WHERE id = u.id;
                    PERFORM police_say(player, u.name || ': "Stop right there."');
                END IF;
                CONTINUE;
            END IF;
            IF u.kind = 'car' AND NOT on_road THEN
                -- the car goes no further: an officer gets out and follows on foot
                UPDATE police_units SET state = 'done' WHERE id = u.id;
                INSERT INTO police_units (player_id, report_id, kind, name, state, from_pt, target, last_seen, last_seen_at)
                VALUES (player, u.report_id, 'foot', u.name, 'chasing', pos, here, here, now());
                CONTINUE;
            END IF;
            IF u.state <> 'chasing' OR NOT ST_DWithin(u.target::geography, here::geography, 15) THEN
                IF u.state <> 'chasing' THEN
                    PERFORM police_say(player, u.name || ' has seen you.');
                END IF;
                PERFORM police_go(u, pos, here, 'chasing');
            END IF;
            CONTINUE;
        END IF;
        -- not seen
        IF u.route_wanted OR now() < u.arrive_at THEN
            CONTINUE;   -- on the way
        END IF;
        IF u.state IN ('responding', 'chasing') THEN
            -- there (where it was reported, or where they last saw the player): look round
            centre := coalesce(u.last_seen, u.target);
            UPDATE police_units SET state = 'searching', search_from = now(),
                search_until = now() + make_interval(secs => setting_num('police.search_s', 60) + setting_num('police.search_s_per_star', 30) * w)
            WHERE id = u.id RETURNING * INTO u;
            PERFORM police_go(u, pos, police_search_point(centre, now()), 'searching');
        ELSIF u.state = 'searching' THEN
            IF now() > u.search_until THEN
                UPDATE police_units SET state = 'done' WHERE id = u.id;
            ELSE
                centre := coalesce(u.last_seen, (SELECT r.place FROM police_reports r WHERE r.id = u.report_id), u.target);
                PERFORM police_go(u, pos, police_search_point(centre, u.search_from), 'searching');
            END IF;
        END IF;
    END LOOP;
    -- all gone: the report is settled and the wanted level starts fading again
    SELECT count(*) INTO left_ FROM police_units WHERE player_id = player AND state <> 'done';
    IF left_ = 0 THEN
        IF EXISTS (SELECT 1 FROM police_reports WHERE player_id = player AND settled_at IS NULL) THEN
            UPDATE police_reports SET settled_at = now(), outcome = 'gone' WHERE player_id = player AND settled_at IS NULL;
            UPDATE players SET wanted_at = now() WHERE id = player AND wanted > 0;
            PERFORM police_say(player, 'The police gave up looking for you.');
        END IF;
    END IF;
    RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'car', kind = 'car',
            'from', jsonb_build_array(round(ST_X(from_pt)::numeric, 7), round(ST_Y(from_pt)::numeric, 7)),
            'to', jsonb_build_array(round(ST_X(target)::numeric, 7), round(ST_Y(target)::numeric, 7))) ORDER BY id)
        FROM police_units WHERE player_id = player AND state <> 'done' AND route_wanted), '[]');
END $$;

-- The game server's route for an officer (flat [lon, lat, ...]; a straight line if it found none): stored, with the
-- arrival time from the speed: responding, timed to arrive when the report said (between half and twice the normal
-- speed); otherwise their speed on foot or in a car.
CREATE FUNCTION police_route_set(unit bigint, pts jsonb) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE u police_units; line geometry; len double precision; speed double precision; secs double precision;
BEGIN
    SELECT * INTO u FROM police_units WHERE id = unit FOR UPDATE;
    IF u.id IS NULL OR NOT u.route_wanted THEN
        RETURN;
    END IF;
    BEGIN
        SELECT ST_SetSRID(ST_MakeLine(ST_MakePoint((pts->>(2 * i))::double precision, (pts->>(2 * i + 1))::double precision) ORDER BY i), 4326)
        INTO line FROM generate_series(0, jsonb_array_length(pts) / 2 - 1) i;
    EXCEPTION WHEN OTHERS THEN
        line := NULL;
    END;
    IF line IS NULL OR ST_NPoints(line) < 2 THEN
        line := ST_MakeLine(u.from_pt, u.target);
    END IF;
    len := ST_Length(line::geography);
    speed := setting_num(CASE u.kind WHEN 'car' THEN 'police.speed_car' ELSE 'police.speed_foot' END, 18);
    secs := len / speed;
    IF u.state = 'responding' AND u.due_at IS NOT NULL THEN
        secs := least(greatest(extract(epoch FROM u.due_at - now()), secs * 0.5), secs * 2);
    ELSIF u.state = 'searching' THEN
        secs := secs * 1.6;   -- looking round, not running
    END IF;
    UPDATE police_units SET route = line, route_wanted = false, depart_at = now(),
                            arrive_at = now() + make_interval(secs => greatest(secs, 1)) WHERE id = unit;
END $$;

-- Taken in: the jail or fine of 025, the officers stand down, the reports are closed.
CREATE FUNCTION police_arrest(player bigint, said text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE w integer := street_wanted(player); jail timestamptz; fine bigint; bal bigint; line text;
BEGIN
    IF w + 1 >= setting_num('street.jail_from_wanted', 3) THEN
        jail := now() + make_interval(mins => (setting_num('street.jail_minutes_per_star', 4) * (w + 1))::int);
        UPDATE players SET jailed_until = jail, wanted = 0, wanted_at = NULL WHERE id = player;
        line := said || ' Jail until ' || to_char(jail AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC.';
    ELSE
        SELECT least(cash, greatest(setting_num('street.fine_min', 50)::bigint, round(cash * setting_num('street.fine_pct', 10) / 100)))
        INTO fine FROM players WHERE id = player;
        UPDATE players SET cash = cash - fine, wanted = 0, wanted_at = NULL WHERE id = player RETURNING cash INTO bal;
        IF fine > 0 THEN
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -fine, bal, 'fine');
        END IF;
        line := said || format(' A $%s fine.', fine);
    END IF;
    UPDATE police_units SET state = 'done' WHERE player_id = player AND state <> 'done';
    UPDATE police_reports SET settled_at = now(), outcome = 'arrested' WHERE player_id = player AND settled_at IS NULL;
    PERFORM police_say(player, line);
    RETURN line;
END $$;

-- What a bribe would cost now.
CREATE FUNCTION police_bribe_price(player bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT round(setting_num('police.bribe_base', 150) * (street_wanted(player) + 1) * (1 + street_notoriety(player) / 50))::bigint
$$;

-- POST /api/street/police {action: bribe | surrender}: when stopped. A bribe: paid, the police go and the wanted
-- level is cleared, unless the officer is honest (refused: a crime of its own, and you are taken in).
CREATE FUNCTION police_answer(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u police_units; price bigint := police_bribe_price(player); cash_ bigint; p double precision; said text;
BEGIN
    SELECT * INTO u FROM police_units WHERE player_id = player AND state = 'stopped' FOR UPDATE;
    IF u.id IS NULL THEN
        PERFORM api_fail(409, 'nobody has stopped you');
    END IF;
    IF body->>'action' = 'bribe' THEN
        SELECT cash INTO cash_ FROM players WHERE id = player FOR UPDATE;
        IF cash_ < price THEN
            PERFORM api_fail(409, format('you do not have $%s on you', price));
        END IF;
        p := setting_num('police.bribe_refuse', 0.12) + setting_num('police.bribe_refuse_per_notoriety', 0.004) * street_notoriety(player)
             + CASE WHEN price >= setting_num('police.bribe_big', 2000) THEN setting_num('police.bribe_big_refuse', 0.2) ELSE 0 END;
        IF random() < p THEN
            PERFORM street_add_wanted(player, 1);
            said := police_arrest(player, format('%s will not take your money: "Trying to bribe an officer, are we?"', u.name));
        ELSE
            UPDATE players SET cash = cash - price, wanted = 0, wanted_at = NULL WHERE id = player RETURNING cash INTO cash_;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -price, cash_, 'bribe');
            UPDATE police_units SET state = 'done' WHERE player_id = player AND state <> 'done';
            UPDATE police_reports SET settled_at = now(), outcome = 'bribed' WHERE player_id = player AND settled_at IS NULL;
            said := format('%s pockets the $%s and looks the other way. "I never saw you."', u.name, price);
            PERFORM police_say(player, said);
        END IF;
    ELSIF body->>'action' = 'surrender' THEN
        said := police_arrest(player, format('You go quietly with %s.', u.name));
    ELSE
        PERFORM api_fail(400, 'bribe or surrender');
    END IF;
    -- the news is in `line`: not said twice
    DELETE FROM police_news WHERE player_id = player AND police_news.line = said;
    RETURN jsonb_build_object('line', said, 'cash', (SELECT cash FROM players WHERE id = player), 'wanted', street_wanted(player),
        'jailedUntil', (SELECT CASE WHEN jailed_until > now() THEN jailed_until END FROM players WHERE id = player));
END $$;

-- The officers after the player, for the page to draw: route, times and state ("now" for the page's clock).
CREATE FUNCTION police_units_json(player bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'name', u.name, 'state', u.state,
            'route', jsonb_path_query_array(ST_AsGeoJSON(coalesce(u.route, ST_MakeLine(u.from_pt, u.from_pt)), 7)::jsonb -> 'coordinates', '$[*][*]'),
            'departAt', u.depart_at, 'arriveAt', CASE WHEN u.route IS NULL THEN u.depart_at ELSE u.arrive_at END) ORDER BY u.id), '[]')
    FROM police_units u WHERE u.player_id = player AND u.state <> 'done'
$$;

-- 028's check when a report fell due (caught if still within 80 m) is gone: the officers decide now. What they did is
-- their news, read (once) by the street status.
CREATE OR REPLACE FUNCTION street_police_settle(player bigint) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION police_news_take(player bigint) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE said text;
BEGIN
    SELECT string_agg(line, ' ' ORDER BY id) INTO said FROM police_news WHERE player_id = player;
    DELETE FROM police_news WHERE player_id = player;
    RETURN said;
END $$;

-- 028's street status, with the officers and the stop.
CREATE OR REPLACE FUNCTION street_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE said text := police_news_take(player); u police_units;
BEGIN
    SELECT * INTO u FROM police_units WHERE player_id = player AND state = 'stopped';
    RETURN jsonb_build_object('wanted', street_wanted(player),
        'jailedUntil', (SELECT CASE WHEN jailed_until > now() THEN jailed_until END FROM players WHERE id = player),
        'skill', (SELECT street_skill FROM players WHERE id = player), 'task', street_task_json(player),
        'contacts', coalesce((SELECT jsonb_agg(street_contact_json(c) ORDER BY c.recruited DESC, c.rel DESC, c.last_at DESC)
                              FROM (SELECT * FROM street_contacts WHERE player_id = player AND last_at > now() - interval '7 days'
                                    ORDER BY recruited DESC, rel DESC, last_at DESC LIMIT 30) c), '[]'),
        'notoriety', round(street_notoriety(player)::numeric, 1), 'report', street_report_json(player), 'police', said,
        'units', police_units_json(player), 'now', now(),
        'stopped', CASE WHEN u.id IS NOT NULL THEN jsonb_build_object('unit', u.id, 'officer', u.name, 'bribe', police_bribe_price(player),
            'until', u.stopped_at + make_interval(secs => setting_num('police.stop_s', 25))) END);
END $$;

-- /api/street/police and /api/street/tick (the game server's routes: POST {routes: [{id, pts}]}) join 028's routes.
ALTER FUNCTION street_request(bigint, text, text, jsonb) RENAME TO street_request_pre_police;
CREATE FUNCTION street_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/street/police' AND method = 'POST' THEN
        IF player = 0 THEN
            PERFORM api_fail(401, 'sign in first');
        END IF;
        RETURN police_answer(player, body);
    END IF;
    RETURN street_request_pre_police(player, method, path, body);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'police\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
