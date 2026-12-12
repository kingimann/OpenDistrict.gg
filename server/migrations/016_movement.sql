-- 016_movement: player location and walking, phase 1a of docs/MOVEMENT.md (owner, 2026-12-12). Written once, in SQL,
-- for both servers: the SQL API routes /api/travel* to travel_request() (api_route below), and the OkayScript server's
-- handler (game/api.okay) calls the same function. The browser finds the route (A* over the roads it has loaded); the
-- server never trusts it: travel_start() checks it starts where the player is, stays on roads and ends at the
-- destination, then measures it and sets the time and price itself. Trips are timestamps, not ticks: the position is
-- interpolated from depart_at/arrive_at, arrival is settled lazily on the next read (travel_settle) or by a pg_cron
-- sweep (travel_settle_all), so travel goes on while the player is offline.

-- Ways of travelling. Prices, speeds and limits live here; walking is the only one open in phase 1.
CREATE TABLE IF NOT EXISTS travel_modes (
    mode         text PRIMARY KEY,
    label        text NOT NULL,
    speed_mps    double precision NOT NULL,       -- game speed, metres per second
    min_seconds  double precision NOT NULL DEFAULT 3,
    base_cost    bigint NOT NULL DEFAULT 0,
    per_km_cost  double precision NOT NULL DEFAULT 0,
    max_km       double precision NOT NULL,
    needs        text NOT NULL DEFAULT 'none' CHECK (needs IN ('none', 'vehicle', 'station', 'airport')),
    road_kinds   text[],                          -- roads it may use (null: any mapped road)
    guest_action text,                            -- the guest_rules action guests need (null: open to guests)
    enabled      boolean NOT NULL DEFAULT false,
    sort         int NOT NULL DEFAULT 0
);
ALTER TABLE travel_modes ENABLE ROW LEVEL SECURITY;
INSERT INTO travel_modes (mode, label, speed_mps, min_seconds, base_cost, per_km_cost, max_km, needs, road_kinds,
                          guest_action, enabled, sort) VALUES
    ('walk',     'Walk',            20,   3, 0,     0,    8,     'none',    NULL, 'walk', true, 1),
    ('bicycle',  'Bicycle',         45,   3, 0,     0,    25,    'vehicle', NULL, 'walk', false, 2),
    ('car',      'Your car',        90,   3, 0,     0,    400,   'vehicle', ARRAY['motorway','trunk','primary','secondary','tertiary','unclassified','residential','living_street','service','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link'], 'buy_vehicle', false, 3),
    ('taxi',     'Taxi',            85,   5, 15,    4,    80,    'none',    ARRAY['motorway','trunk','primary','secondary','tertiary','unclassified','residential','living_street','service','motorway_link','trunk_link','primary_link','secondary_link','tertiary_link'], 'public_transport', false, 4),
    ('bus',      'Bus',             50,   10, 3,    0,    40,    'none',    NULL, 'public_transport', false, 5),
    ('subway',   'Subway',          120,  20, 4,    0,    60,    'station', NULL, 'public_transport', false, 6),
    ('train',    'Train',           400,  60, 40,   0.2,  1500,  'station', NULL, 'intercity_train', false, 7),
    ('flight',   'Domestic flight', 2500, 120, 250, 0.15, 6000,  'airport', NULL, 'fly', false, 8),
    ('international', 'International flight', 3000, 180, 600, 0.12, 20000, 'airport', NULL, 'fly', false, 9),
    ('jet',      'Private jet',     3500, 90, 25000, 3,   20000, 'airport', NULL, 'fly', false, 10)
ON CONFLICT (mode) DO NOTHING;

INSERT INTO settings (key, value) VALUES
    ('travel.start_m', '25'),          -- a route must start this close to the player
    ('travel.road_m', '15'),           -- every point of a route (every 30 m) must be this close to a road
    ('travel.end_m', '40'),            -- and end this close to the destination
    ('travel.max_points', '2000'),
    ('presence.metres', '60')          -- how close a player must be for in-person actions
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN IF NOT EXISTS loc geometry(Point, 4326);
ALTER TABLE players ADD COLUMN IF NOT EXISTS loc_at timestamptz;
ALTER TABLE players ADD COLUMN IF NOT EXISTS busy_until timestamptz;   -- combat, pursuits (later phases)

CREATE TABLE IF NOT EXISTS trips (
    id             bigserial PRIMARY KEY,
    player_id      bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    mode           text NOT NULL REFERENCES travel_modes(mode),
    route          geometry(LineString, 4326) NOT NULL,
    length_m       double precision NOT NULL,
    from_pt        geometry(Point, 4326) NOT NULL,
    to_pt          geometry(Point, 4326) NOT NULL,
    to_label       text NOT NULL,
    to_property_id bigint REFERENCES properties(id) ON DELETE SET NULL,
    depart_at      timestamptz NOT NULL,
    arrive_at      timestamptz NOT NULL,
    cost           bigint NOT NULL DEFAULT 0,
    refunded       bigint NOT NULL DEFAULT 0,
    status         text NOT NULL DEFAULT 'moving' CHECK (status IN ('moving', 'arrived', 'cancelled')),
    idem_key       text NOT NULL,
    created_at     timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
CREATE UNIQUE INDEX IF NOT EXISTS trips_one_moving ON trips (player_id) WHERE status = 'moving';
CREATE UNIQUE INDEX IF NOT EXISTS trips_idem ON trips (player_id, idem_key);
CREATE INDEX IF NOT EXISTS trips_due ON trips (arrive_at) WHERE status = 'moving';

DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON travel_modes, trips FROM %I', r);
        END IF;
    END LOOP;
END $$;

-- A point as [lon, lat] (7 decimals), or null.
CREATE OR REPLACE FUNCTION travel_lonlat(g geometry) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN g IS NULL THEN NULL
                ELSE jsonb_build_array(round(ST_X(g)::numeric, 7), round(ST_Y(g)::numeric, 7)) END
$$;

-- Finishes `player`'s trip if it has arrived (the player is then at its end) and records a private event. Whether one
-- was finished.
CREATE OR REPLACE FUNCTION travel_settle(player bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE t trips%ROWTYPE;
BEGIN
    UPDATE trips SET status = 'arrived' WHERE player_id = player AND status = 'moving' AND arrive_at <= now()
    RETURNING * INTO t;
    IF t.id IS NULL THEN
        RETURN false;
    END IF;
    UPDATE players SET loc = t.to_pt, loc_at = t.arrive_at WHERE id = player;
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (NULL, player, 'travel.arrived', jsonb_build_object('trip', t.id, 'to', t.to_label, 'property', t.to_property_id));
    RETURN true;
END $$;

-- Settles every arrived trip (pg_cron, for players who are offline). How many.
CREATE OR REPLACE FUNCTION travel_settle_all() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE p bigint; n integer := 0;
BEGIN
    FOR p IN SELECT player_id FROM trips WHERE status = 'moving' AND arrive_at <= now() LIMIT 5000 LOOP
        IF travel_settle(p) THEN
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- The player's place and journey (TravelState), settled first.
CREATE OR REPLACE FUNCTION travel_state(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE loc geometry; t trips%ROWTYPE; route jsonb;
BEGIN
    PERFORM travel_settle(player);
    SELECT pl.loc INTO loc FROM players pl WHERE pl.id = player;
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving';
    IF t.id IS NOT NULL THEN
        SELECT jsonb_agg(v ORDER BY o) INTO route FROM (
            SELECT (d.path[1] - 1) * 2 AS o, round(ST_X(d.geom)::numeric, 7) AS v FROM ST_DumpPoints(t.route) d
            UNION ALL
            SELECT (d.path[1] - 1) * 2 + 1, round(ST_Y(d.geom)::numeric, 7) FROM ST_DumpPoints(t.route) d) x;
    END IF;
    RETURN jsonb_build_object(
        'loc', travel_lonlat(loc),
        'trip', CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object(
            'id', t.id, 'mode', t.mode, 'route', route, 'lengthM', round(t.length_m::numeric, 1),
            'departAt', t.depart_at, 'arriveAt', t.arrive_at, 'cost', t.cost, 'toLabel', t.to_label,
            'toProperty', t.to_property_id) END,
        'now', now());
END $$;

-- Where a moving player is right now (the trip's route at the elapsed fraction), or their place.
CREATE OR REPLACE FUNCTION travel_position(player bigint) RETURNS geometry
LANGUAGE plpgsql AS $$
DECLARE t trips%ROWTYPE; f double precision; here geometry;
BEGIN
    PERFORM travel_settle(player);
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving';
    IF t.id IS NULL THEN
        SELECT loc INTO here FROM players WHERE id = player;
        RETURN here;
    END IF;
    f := extract(epoch FROM (now() - t.depart_at)) / greatest(extract(epoch FROM (t.arrive_at - t.depart_at)), 0.001);
    RETURN ST_LineInterpolatePoint(t.route, least(1, greatest(0, f)));
END $$;

-- The name for a point: the address of a property there, else the nearest named street, else "Street".
CREATE OR REPLACE FUNCTION travel_label(pt geometry, property bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(
        (SELECT nullif(concat_ws(' ', housenumber, street), '') FROM properties WHERE id = property),
        (SELECT c.label FROM properties p JOIN categories c ON c.code = p.category WHERE p.id = property),
        (SELECT r.name FROM roads r WHERE r.name IS NOT NULL AND r.geom && ST_Expand(pt, 0.002)
         ORDER BY r.geom <-> pt LIMIT 1),
        'Street')
$$;

-- POST /api/travel/place {lon, lat}: a player who has no place yet chooses where to start (once; the start screen of
-- phase 1b will put new players at their rented home instead). The point is moved to the nearest road within 300 m.
CREATE OR REPLACE FUNCTION travel_place(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE lon double precision; lat double precision; pt geometry; snapped geometry; has geometry;
BEGIN
    SELECT loc INTO has FROM players WHERE id = player FOR UPDATE;
    IF has IS NOT NULL THEN
        PERFORM api_fail(409, 'you already have a place on the map: walk from there');
    END IF;
    BEGIN
        lon := (body->>'lon')::double precision;
        lat := (body->>'lat')::double precision;
    EXCEPTION WHEN others THEN
        PERFORM api_fail(400, 'lon and lat are needed');
    END;
    IF lon IS NULL OR lat IS NULL OR abs(lon) > 180 OR abs(lat) > 85 THEN
        PERFORM api_fail(400, 'lon and lat are needed');
    END IF;
    pt := ST_SetSRID(ST_MakePoint(lon, lat), 4326);
    SELECT ST_ClosestPoint(r.geom, pt) INTO snapped FROM roads r
    WHERE r.geom && ST_Expand(pt, 0.004) AND ST_DWithin(r.geom::geography, pt::geography, 300)
    ORDER BY r.geom <-> pt LIMIT 1;
    IF snapped IS NULL THEN
        PERFORM api_fail(409, 'there are no streets loaded here yet: zoom in until the streets show, then try again');
    END IF;
    UPDATE players SET loc = snapped, loc_at = now() WHERE id = player;
    RETURN travel_state(player);
END $$;

-- The travel modes and whether this player may use each now (TravelMode list).
CREATE OR REPLACE FUNCTION travel_modes_for(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'mode', m.mode, 'label', m.label, 'speedMps', m.speed_mps, 'minSeconds', m.min_seconds,
        'baseCost', m.base_cost, 'perKmCost', m.per_km_cost, 'maxKm', m.max_km,
        'available', m.enabled AND (m.guest_action IS NULL OR guest_can(player, m.guest_action)),
        'reason', CASE WHEN NOT m.enabled THEN 'coming soon'
                       WHEN m.guest_action IS NOT NULL AND NOT guest_can(player, m.guest_action)
                       THEN guest_message(m.guest_action) END) ORDER BY m.sort), '[]')
    FROM travel_modes m
$$;

-- POST /api/travel {mode, points: [[lon, lat], ...], to: {property} | {lon, lat}, key}: starts a journey (see the top
-- of this file). Repeating a key returns that journey and charges nothing.
CREATE OR REPLACE FUNCTION travel_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    m travel_modes%ROWTYPE;
    key text := coalesce(body->>'key', '');
    loc geometry; route geometry; dest geometry; prop bigint; foot geometry;
    n integer; off_road integer; len double precision; secs double precision; cost bigint;
    start_m double precision := setting_num('travel.start_m', 25);
    road_m double precision := setting_num('travel.road_m', 15);
    end_m double precision := setting_num('travel.end_m', 40);
    trip_id bigint;
BEGIN
    IF key !~ '^[A-Za-z0-9_-]{8,64}$' THEN
        PERFORM api_fail(400, 'a request key (8 to 64 letters, digits, - or _) is needed');
    END IF;
    PERFORM travel_settle(player);
    SELECT pl.loc INTO loc FROM players pl WHERE pl.id = player FOR UPDATE;
    -- the same request again: the same answer, no second charge
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND idem_key = key) THEN
        RETURN travel_state(player);
    END IF;
    IF loc IS NULL THEN
        PERFORM api_fail(409, 'choose where to start first');
    END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving') THEN
        PERFORM api_fail(409, 'you are already on your way: cancel first');
    END IF;
    SELECT * INTO m FROM travel_modes WHERE mode = coalesce(body->>'mode', 'walk');
    IF m.mode IS NULL OR NOT m.enabled THEN
        PERFORM api_fail(400, 'this way of travelling is not open yet');
    END IF;
    IF m.guest_action IS NOT NULL AND NOT guest_can(player, m.guest_action) THEN
        PERFORM api_fail(403, guest_message(m.guest_action));
    END IF;
    IF jsonb_typeof(body->'points') <> 'array' THEN
        PERFORM api_fail(400, 'points are needed');
    END IF;
    n := jsonb_array_length(body->'points');
    IF n < 2 OR n > setting_num('travel.max_points', 2000) THEN
        PERFORM api_fail(400, 'a route has 2 to ' || setting_num('travel.max_points', 2000)::int || ' points');
    END IF;
    BEGIN
        SELECT ST_SetSRID(ST_MakeLine(ST_MakePoint((p->>0)::double precision, (p->>1)::double precision) ORDER BY i), 4326)
        INTO route FROM jsonb_array_elements(body->'points') WITH ORDINALITY AS a(p, i);
    EXCEPTION WHEN others THEN
        PERFORM api_fail(400, 'points must be [lon, lat] pairs');
    END;
    IF route IS NULL OR ST_NPoints(route) <> n OR NOT ST_IsValid(route)
       OR ST_XMin(route) < -180 OR ST_XMax(route) > 180 OR ST_YMin(route) < -85 OR ST_YMax(route) > 85 THEN
        PERFORM api_fail(400, 'points must be [lon, lat] pairs');
    END IF;
    -- 1. it starts where the player is
    IF NOT ST_DWithin(ST_StartPoint(route)::geography, loc::geography, start_m) THEN
        PERFORM api_fail(409, 'the route does not start where you are');
    END IF;
    len := ST_Length(route::geography);
    IF len > m.max_km * 1000 THEN
        PERFORM api_fail(400, 'too far for ' || lower(m.label) || ' (at most ' || m.max_km || ' km)');
    END IF;
    -- 2. every point, and a point every 30 m between them, is on a road this mode may use
    SELECT count(*) INTO off_road
    FROM ST_DumpPoints(ST_Segmentize(route::geography, 30)::geometry) d
    WHERE NOT EXISTS (
        SELECT 1 FROM roads r
        WHERE r.geom && ST_Expand(d.geom, road_m / 70000.0)
          AND (m.road_kinds IS NULL OR r.kind = ANY (m.road_kinds))
          AND ST_DWithin(r.geom::geography, d.geom::geography, road_m));
    IF off_road > 0 THEN
        PERFORM api_fail(409, 'the route leaves the streets');
    END IF;
    -- 3. it ends at the destination
    IF body->'to' ? 'property' THEN
        prop := (body->'to'->>'property')::bigint;
        SELECT footprint INTO foot FROM properties WHERE id = prop;
        IF foot IS NULL THEN
            PERFORM api_fail(404, 'no such property');
        END IF;
        IF NOT ST_DWithin(ST_EndPoint(route)::geography, foot::geography, end_m) THEN
            PERFORM api_fail(409, 'the route does not reach the building');
        END IF;
    END IF;
    dest := ST_EndPoint(route);
    -- 4. the server's time and price
    secs := greatest(m.min_seconds, len / m.speed_mps);
    cost := (m.base_cost + m.per_km_cost * len / 1000.0)::bigint;
    INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, to_property_id, depart_at,
                       arrive_at, cost, idem_key)
    VALUES (player, m.mode, route, len, ST_StartPoint(route), dest, travel_label(dest, prop), prop, now(),
            now() + make_interval(secs => secs), cost, key)
    RETURNING id INTO trip_id;
    IF cost > 0 THEN
        PERFORM api_debit(player, cost, 'travel', trip_id);
    END IF;
    RETURN travel_state(player);
END $$;

-- POST /api/travel/cancel: stops where the player is now. Paid modes give back the unused share of the distance fare.
CREATE OR REPLACE FUNCTION travel_cancel(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t trips%ROWTYPE; here geometry; f double precision; back bigint; m travel_modes%ROWTYPE;
BEGIN
    PERFORM travel_settle(player);
    SELECT * INTO t FROM trips WHERE player_id = player AND status = 'moving' FOR UPDATE;
    IF t.id IS NULL THEN
        RETURN travel_state(player);
    END IF;
    f := least(1, greatest(0, extract(epoch FROM (now() - t.depart_at))
                              / greatest(extract(epoch FROM (t.arrive_at - t.depart_at)), 0.001)));
    here := ST_LineInterpolatePoint(t.route, f);
    SELECT * INTO m FROM travel_modes WHERE mode = t.mode;
    back := greatest(0, floor((t.cost - m.base_cost) * (1 - f)))::bigint;
    UPDATE trips SET status = 'cancelled', arrive_at = now(), to_pt = here, refunded = back WHERE id = t.id;
    UPDATE players SET loc = here, loc_at = now() WHERE id = player;
    IF back > 0 THEN
        PERFORM api_credit(player, back, 'travel_refund', t.id);
    END IF;
    RETURN travel_state(player);
END $$;

-- Whether the player stands within `metres` of the property (in-person actions).
CREATE OR REPLACE FUNCTION travel_near(player bigint, property bigint, metres double precision) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE here geometry; foot geometry;
BEGIN
    PERFORM travel_settle(player);
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving') THEN
        RETURN false;
    END IF;
    SELECT loc INTO here FROM players WHERE id = player;
    SELECT footprint INTO foot FROM properties WHERE id = property;
    RETURN here IS NOT NULL AND foot IS NOT NULL AND ST_DWithin(here::geography, foot::geography, metres);
END $$;

-- GET /api/travel/inspect?id=: a closer look, in person only (Inspection). The notes are the game's own words.
CREATE OR REPLACE FUNCTION travel_inspect(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; notes text[] := ARRAY[]::text[]; h integer;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF NOT travel_near(player, prop, setting_num('presence.metres', 60)) THEN
        PERFORM api_fail(403, 'you have to be there to inspect it: walk to it first');
    END IF;
    h := abs(hashtext('inspect:' || prop));
    notes := notes || CASE
        WHEN p.condition >= 85 THEN (ARRAY['Fresh paint and working lights in every hall.', 'Well kept: someone cares about this place.', 'Clean windows, new locks, quiet neighbours.'])[1 + h % 3]
        WHEN p.condition >= 55 THEN (ARRAY['Worn but sound. The stairwell needs a mop.', 'A few cracked tiles and a door that sticks.', 'Tired carpets, but the roof holds.'])[1 + h % 3]
        WHEN p.condition >= 25 THEN (ARRAY['Peeling paint and a buzzing light by the entrance.', 'Water stains on the ceiling. The boiler groans.', 'Broken mailboxes and a smell of damp.'])[1 + h % 3]
        ELSE (ARRAY['Boarded windows and a lock that has been forced.', 'It needs a lot of work before anyone pays rent here.', 'Pigeons have moved in upstairs.'])[1 + h % 3] END;
    notes := notes || CASE
        WHEN p.security >= 3 THEN 'Cameras on every corner and a guard at the door.'
        WHEN p.security >= 1 THEN 'A camera over the door, nothing more.'
        ELSE 'No cameras, no guard: anyone could walk in.' END;
    notes := notes || CASE WHEN p.owner_player_id IS NULL THEN 'A faded "For sale" sign hangs in the window.'
                           WHEN p.owner_player_id = player THEN 'Your name is on the lease board by the door.'
                           ELSE 'Someone else''s name is on the lease board.' END;
    RETURN jsonb_build_object('id', p.id, 'condition', p.condition, 'security', p.security,
        'storage', round(p.area_m2 * p.levels * coalesce((SELECT storage_per_m2 FROM categories c WHERE c.code = p.category), 0)),
        'upkeepPerHour', round(property_expenses(p)::numeric, 2), 'notes', to_jsonb(notes));
END $$;

-- Every /api/travel request, for both servers. `me` is the signed-in player (0: none). NULL: not a travel path.
CREATE OR REPLACE FUNCTION travel_request(me bigint, method text, path text, query jsonb, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id bigint;
BEGIN
    IF path <> '/api/travel' AND path NOT LIKE '/api/travel/%' THEN
        RETURN NULL;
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
    ELSIF path = '/api/travel/modes' AND method = 'GET' THEN
        RETURN travel_modes_for(me);
    ELSIF path = '/api/travel/inspect' AND method = 'GET' THEN
        id := api_query_long(query, 'id', 0);
        RETURN travel_inspect(me, id);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

-- The SQL API's router (as in 011) with the travel paths.
CREATE OR REPLACE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE me bigint; id bigint; action text; amount bigint; lim bigint; seg text[];
BEGIN
    IF path IN ('/api/register', '/api/login', '/api/guest') THEN
        PERFORM api_limit('auth:' || ip, 30);
    END IF;
    IF path = '/api/travel' OR path LIKE '/api/travel/%' THEN
        RETURN travel_request(api_player_of(token), method, path, query, body);
    END IF;
    IF path = '/api/register' AND method = 'POST' THEN
        RETURN api_register(body);
    ELSIF path = '/api/login' AND method = 'POST' THEN
        RETURN api_login(body);
    ELSIF path = '/api/guest' AND method = 'POST' THEN
        RETURN api_guest();
    ELSIF path = '/api/claim' AND method = 'POST' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_claim(me, body);
    ELSIF path = '/api/logout' AND method = 'POST' THEN
        IF token ~ '^[0-9a-f]{64}$' THEN
            DELETE FROM sessions WHERE token_hash = digest(token, 'sha256');
        END IF;
        RETURN '{"ok": true}';
    ELSIF path = '/api/me' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_profile(me);
    ELSIF path = '/api/regions' AND method = 'GET' THEN
        RETURN api_regions();
    ELSIF path = '/api/map/buildings' AND method = 'GET' THEN
        RETURN api_buildings(api_box(query->>'bbox'), api_query_long(query, 'z', 16), api_player_of(token),
                             coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/roads' AND method = 'GET' THEN
        RETURN api_roads(api_box(query->>'bbox'), api_query_long(query, 'z', 16), coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/areas' AND method = 'GET' THEN
        RETURN api_areas(api_box(query->>'bbox'), api_query_long(query, 'z', 16), coalesce(query->>'enc', '') = 'q');
    ELSIF path = '/api/map/want' AND method = 'POST' THEN
        RETURN api_want_tiles(query->>'tiles');
    ELSIF path = '/api/search' AND method = 'GET' THEN
        RETURN api_search(query->>'q');
    ELSIF path = '/api/leaderboard' AND method = 'GET' THEN
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 200 THEN lim := 50; END IF;
        RETURN api_leaderboard(api_query_long(query, 'region', 0), lim);
    ELSIF path = '/api/events' AND method = 'GET' THEN
        RETURN api_events(api_query_long(query, 'after', 0), api_player_of(token));
    ELSIF path = '/api/my/properties' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_owned(me);
    ELSIF path = '/api/my/ledger' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 500 THEN lim := 50; END IF;
        RETURN api_ledger(me, lim);
    ELSIF path LIKE '/api/properties/%' THEN
        seg := string_to_array(substr(path, 2), '/');
        IF coalesce(seg[3], '') !~ '^[0-9]{1,18}$' OR seg[3]::bigint <= 0 OR array_length(seg, 1) > 4 THEN
            PERFORM api_fail(404, 'no such property');
        END IF;
        id := seg[3]::bigint;
        action := coalesce(seg[4], '');
        IF action = '' AND method = 'GET' THEN
            RETURN api_property(id, api_player_of(token));
        END IF;
        IF method = 'POST' THEN
            me := api_player_of(token);
            IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
            IF action = 'buy' THEN
                amount := api_buy(id, me);
            ELSIF action = 'sell' THEN
                amount := api_sell(id, me);
            ELSIF action = 'upgrade' THEN
                amount := api_upgrade(id, me);
            ELSE
                PERFORM api_fail(404, 'no such action');
            END IF;
            RETURN jsonb_build_object('ok', true, 'amount', amount, 'property', api_property(id, me),
                                      'player', api_profile(me));
        END IF;
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'travel\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
