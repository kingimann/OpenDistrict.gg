-- Walking into places (owner, 2026-12-15: "Fix the walking to places it never works"). A route had to stay on the
-- streets from end to end (016), so a walk to a building stopped on the street nearest it: for a big building or one
-- set back from the road that was further than a place lets you use it from (places.reach_m from its centre) or than
-- the panel counted as "here", so the player arrived, was told to walk there again, and was offered a walk of 0 m.
--
-- Now a route may begin with one short leg out of a building to the street and end with one short leg from the street
-- into a building: an end that is not on a street has to be within travel.door_near_m of a building's outline (or
-- inside it), and its leg at most travel.door_m long. Everything else is checked as before. travel_start is written
-- out again here (016's checks and 032's speed for what you carry) instead of wrapped, since the legs change what the
-- street check covers.

INSERT INTO settings (key, value) VALUES
    ('travel.door_m', '150'),        -- the longest leg between a building and the street at either end of a route
    ('travel.door_near_m', '8')      -- such a leg's end must be this near a building's outline (or inside it)
ON CONFLICT (key) DO NOTHING;

-- Whether point `pt` is on a street that mode `kinds` may use (NULL: any).
CREATE OR REPLACE FUNCTION travel_on_road(pt geometry, kinds text[]) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM roads r
                   WHERE r.geom && ST_Expand(pt, setting_num('travel.road_m', 15) / 70000.0)
                     AND (kinds IS NULL OR r.kind = ANY (kinds))
                     AND ST_DWithin(r.geom::geography, pt::geography, setting_num('travel.road_m', 15)))
$$;

-- Whether point `pt` is at a building (inside it or within travel.door_near_m of its outline).
CREATE OR REPLACE FUNCTION travel_at_building(pt geometry) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM properties p
                   WHERE p.footprint && ST_Expand(pt, 0.001)
                     AND ST_DWithin(p.footprint::geography, pt::geography, setting_num('travel.door_near_m', 8)))
$$;

-- POST /api/travel {mode, points: [[lon, lat], ...], to: {property} | {lon, lat}, key}: starts a journey (016, with
-- the legs into and out of buildings above). Repeating a key returns that journey and charges nothing.
CREATE OR REPLACE FUNCTION travel_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    m travel_modes%ROWTYPE;
    key text := coalesce(body->>'key', '');
    loc geometry; route geometry; street geometry; dest geometry; prop bigint; foot geometry;
    n integer; i0 integer; i1 integer; off_road integer; len double precision; secs double precision; cost bigint;
    f double precision;
    start_m double precision := setting_num('travel.start_m', 25);
    end_m double precision := setting_num('travel.end_m', 40);
    door_m double precision := setting_num('travel.door_m', 150);
    trip_id bigint;
BEGIN
    IF key !~ '^[A-Za-z0-9_-]{8,64}$' THEN
        PERFORM api_fail(400, 'a request key (8 to 64 letters, digits, - or _) is needed');
    END IF;
    PERFORM travel_settle(player);
    SELECT pl.loc INTO loc FROM players pl WHERE pl.id = player FOR UPDATE;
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
    IF jsonb_typeof(body->'points') IS DISTINCT FROM 'array' THEN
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
    -- 2. the legs out of a building and into one (points 1 and n, 1-based), then the rest: every point, and a point
    --    every 30 m between them, on a road this mode may use
    i0 := 1;
    i1 := n;
    IF NOT travel_on_road(ST_PointN(route, 1), m.road_kinds) THEN
        IF ST_Distance(ST_PointN(route, 1)::geography, ST_PointN(route, 2)::geography) > door_m
           OR NOT travel_at_building(ST_PointN(route, 1)) THEN
            PERFORM api_fail(409, 'the route leaves the streets');
        END IF;
        i0 := 2;
    END IF;
    IF i1 > i0 AND NOT travel_on_road(ST_PointN(route, n), m.road_kinds) THEN
        IF ST_Distance(ST_PointN(route, n - 1)::geography, ST_PointN(route, n)::geography) > door_m
           OR NOT travel_at_building(ST_PointN(route, n)) THEN
            PERFORM api_fail(409, 'the route leaves the streets');
        END IF;
        i1 := n - 1;
    END IF;
    street := CASE WHEN i1 > i0 THEN ST_MakeLine(ARRAY(SELECT ST_PointN(route, j) FROM generate_series(i0, i1) j))
                   ELSE ST_PointN(route, i0) END;
    SELECT count(*) INTO off_road
    FROM ST_DumpPoints(CASE WHEN i1 > i0 THEN ST_Segmentize(street::geography, 30)::geometry ELSE street END) d
    WHERE NOT travel_on_road(d.geom, m.road_kinds);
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
    -- 4. the server's time and price (walking: slower when carrying a lot or tired, 032 and 036)
    secs := greatest(m.min_seconds, len / m.speed_mps);
    IF m.mode = 'walk' THEN
        f := inv_player_speed(player);
        IF f < 0.999 THEN
            secs := secs / f;
        END IF;
    END IF;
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

DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['travel_start(bigint, jsonb)', 'travel_on_road(geometry, text[])',
                             'travel_at_building(geometry)'] LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
