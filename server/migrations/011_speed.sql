-- 011_speed: faster, smaller map answers (owner, 2026-12-12: "making the map load faster").
-- * property_list_value: the price shown on the map (it colours what a player can afford): property_value without
--   the demand factor, which counts owned properties within 250 m for every building and made a busy tile take ~0.5 s.
--   The property panel and every purchase still use property_value.
-- * map_rings / map_line: geometry as whole numbers on a 4096 x 4096 grid over the requested box (x from the west
--   edge, y from the north edge), each point stored as the difference from the one before (the first from 0,0): about
--   half the size of 6-decimal degrees. Asked for with enc=q; without it the old degrees are sent, so a page that has
--   not been updated keeps working.

CREATE FUNCTION property_list_value(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT least(
        setting_num('economy.max_price', 500000000),
        greatest(1000.0,
            property_floor_area(p) * c.price_per_m2 * r.price_factor
            * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level)))::bigint
    FROM categories c, regions r
    WHERE c.code = p.category AND r.id = p.region_id
$$;

-- The rings of polygon `g` as [[dx, dy, dx, dy, ...], ...] on the grid over box (w, s, e, n).
CREATE FUNCTION map_rings(g geometry, w double precision, s double precision, e double precision, n double precision)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(r.ring ORDER BY r.ri), '[]') FROM (
        SELECT b.ri, jsonb_agg(v.d ORDER BY b.pi, v.k) AS ring
        FROM (SELECT a.ri, a.pi,
                     a.x - coalesce(lag(a.x) OVER (PARTITION BY a.ri ORDER BY a.pi), 0) AS dx,
                     a.y - coalesce(lag(a.y) OVER (PARTITION BY a.ri ORDER BY a.pi), 0) AS dy
              FROM (SELECT pt.path[1] AS ri, pt.path[2] AS pi,
                           round((ST_X(pt.geom) - w) * 4096.0 / (e - w))::int AS x,
                           round((n - ST_Y(pt.geom)) * 4096.0 / (n - s))::int AS y
                    FROM ST_DumpPoints(g) pt) a) b
        CROSS JOIN LATERAL (VALUES (1, b.dx), (2, b.dy)) v(k, d)
        GROUP BY b.ri) r
$$;

-- A line as [dx, dy, dx, dy, ...] on the same grid.
CREATE FUNCTION map_line(g geometry, w double precision, s double precision, e double precision, n double precision)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(v.d ORDER BY b.pi, v.k), '[]')
    FROM (SELECT a.pi, a.x - coalesce(lag(a.x) OVER (ORDER BY a.pi), 0) AS dx,
                 a.y - coalesce(lag(a.y) OVER (ORDER BY a.pi), 0) AS dy
          FROM (SELECT pt.path[1] AS pi,
                       round((ST_X(pt.geom) - w) * 4096.0 / (e - w))::int AS x,
                       round((n - ST_Y(pt.geom)) * 4096.0 / (n - s))::int AS y
                FROM ST_DumpPoints(g) pt) a) b
    CROSS JOIN LATERAL (VALUES (1, b.dx), (2, b.dy)) v(k, d)
$$;


-- The same in the SQL API (009_sql_api.sql), with enc as a fourth (third) argument; the old forms stay for callers
-- that do not pass it.
CREATE OR REPLACE FUNCTION api_buildings(b double precision[], zoom bigint, viewer bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.name, p.area_m2,
                      property_list_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', coalesce(s.owner_player_id = viewer, false), 'n', s.name, 'v', s.value, 'l', s.min_level,
            'rings', CASE WHEN enc THEN map_rings(s.geom, b[1], b[2], b[3], b[4]) ELSE api_rings(s.geom) END)
            ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

CREATE OR REPLACE FUNCTION api_buildings(b double precision[], zoom bigint, viewer bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT api_buildings(b, zoom, viewer, false) $$;

CREATE OR REPLACE FUNCTION api_roads(b double precision[], zoom bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'roads', coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'k', q.kind, 'n', q.name,
            'line', CASE WHEN enc THEN map_line(q.g, b[1], b[2], b[3], b[4])
                    ELSE jsonb_path_query_array(ST_AsGeoJSON(q.g, 6)::jsonb -> 'coordinates', '$[*][*]') END)), '[]'))
    FROM (SELECT id, kind, name, ST_Simplify(geom, api_tolerance(zoom)) AS g FROM roads
          WHERE geom && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
            AND (zoom >= 15 OR kind IN ('motorway', 'trunk', 'primary', 'secondary', 'tertiary',
                                        'motorway_link', 'trunk_link', 'primary_link'))
          LIMIT 8000) q
$$;

CREATE OR REPLACE FUNCTION api_areas(b double precision[], zoom bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'areas', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'k', s.kind, 'n', s.name,
            'rings', CASE WHEN enc THEN map_rings(s.geom, b[1], b[2], b[3], b[4]) ELSE api_rings(s.geom) END)
            ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT a.id, a.kind, a.name, a.area_m2, d.geom
          FROM areas a, ST_Dump(ST_SimplifyPreserveTopology(
                   ST_ClipByBox2D(a.geom, ST_Expand(ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326), api_tolerance(zoom) * 4)),
                   api_tolerance(zoom))) d
          WHERE a.geom && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
            AND a.area_m2 > (api_tolerance(zoom) * 111000.0) * (api_tolerance(zoom) * 111000.0)
            AND ST_GeometryType(d.geom) = 'ST_Polygon'
          ORDER BY a.area_m2 DESC LIMIT 4000) s
$$;

CREATE OR REPLACE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE me bigint; id bigint; action text; amount bigint; lim bigint; seg text[];
BEGIN
    IF path IN ('/api/register', '/api/login', '/api/guest') THEN
        PERFORM api_limit('auth:' || ip, 30);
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
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'api\_%' OR p.proname LIKE 'map\_%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
