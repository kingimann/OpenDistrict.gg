-- 017_map_blocks: the map in a few cacheable requests (owner, 2026-12-12: "work on making the map load faster and
-- easier"). Before, the page sent one request per tile per layer (about 120 for a city view, each a POST through the
-- SQL API that no browser or CDN can cache). Now it asks for fixed blocks of tiles: map_block(layer, z, bx, by, detail)
-- answers every tile of block (bx, by) (2 x 2 tiles of zoom z for buildings, 4 x 4 for roads and areas) in one go. The
-- blocks are the same for every player and every visit, and the answers name no viewer, so on Supabase they are GET
-- requests (public.openwar_tiles, deploy/supabase_api.sql) with a Cache-Control header the browser keeps. The OkayScript
-- server answers GET /api/map/block with the same function.
--
-- Building tiles no longer carry names (owner, 2026-12-12: no real building or business names); the client never drew
-- them. The older per-tile functions drop them too.

-- The box of slippy-map tile (z, x, y) in degrees: west, south, east, north (as the client's geo.ts tileBox).
CREATE OR REPLACE FUNCTION map_tile_box(z integer, x integer, y integer) RETURNS double precision[]
LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY[x::double precision / 2 ^ z * 360 - 180,
                 degrees(atan(sinh(pi() * (1 - 2 * (y + 1)::double precision / 2 ^ z)))),
                 (x + 1)::double precision / 2 ^ z * 360 - 180,
                 degrees(atan(sinh(pi() * (1 - 2 * y::double precision / 2 ^ z))))]
$$;

-- Buildings of a box for everyone (no viewer, no names): the shape of MapBuildings.
CREATE OR REPLACE FUNCTION map_buildings_shared(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2,
                      property_list_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', 4096,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', false, 'n', NULL, 'v', s.value, 'l', s.min_level,
            'rings', map_rings(s.geom, b[1], b[2], b[3], b[4])) ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- The older per-tile building function without names (the viewer flag stays for old pages).
CREATE OR REPLACE FUNCTION api_buildings(b double precision[], zoom bigint, viewer bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2,
                      property_list_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', coalesce(s.owner_player_id = viewer, false), 'n', NULL, 'v', s.value, 'l', s.min_level,
            'rings', CASE WHEN enc THEN map_rings(s.geom, b[1], b[2], b[3], b[4]) ELSE api_rings(s.geom) END)
            ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- Every tile of a block (MapBlock): {"tiles": [{"t": "z/x/y", "box": [w, s, e, n], "d": <MapBuildings | MapRoads |
-- MapAreas>}]}. Buildings come in blocks of 2 x 2 tiles, roads and areas in 4 x 4. Only zooms the page uses are served.
CREATE OR REPLACE FUNCTION map_block(layer text, z integer, bx integer, by integer, detail integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE
    size integer := CASE WHEN layer = 'buildings' THEN 2 ELSE 4 END;
    n integer := 2 ^ z;
    out jsonb := '[]';
    box double precision[];
BEGIN
    IF layer NOT IN ('buildings', 'roads', 'areas') THEN
        PERFORM api_fail(400, 'layer is buildings, roads or areas');
    END IF;
    IF z NOT IN (11, 12, 13, 15) OR detail < 10 OR detail > 18 OR bx < 0 OR by < 0
       OR bx * size >= n OR by * size >= n THEN
        PERFORM api_fail(400, 'no such block');
    END IF;
    FOR x IN bx * size .. least(bx * size + size, n) - 1 LOOP
        FOR y IN by * size .. least(by * size + size, n) - 1 LOOP
            box := map_tile_box(z, x, y);
            out := out || jsonb_build_object('t', z || '/' || x || '/' || y, 'box', to_jsonb(box),
                'd', CASE layer WHEN 'buildings' THEN map_buildings_shared(box, detail)
                                WHEN 'roads' THEN api_roads(box, detail, true)
                                ELSE api_areas(box, detail, true) END);
        END LOOP;
    END LOOP;
    -- PostgREST sends this header with a GET answer: the browser may keep a block for 2 minutes, and show the kept
    -- one for up to 10 more while it fetches a fresh one (owners change; the page also gets ownership events live).
    PERFORM set_config('response.headers',
        '[{"Cache-Control": "public, max-age=120, stale-while-revalidate=600"}]', true);
    RETURN jsonb_build_object('tiles', out);
END $$;

REVOKE EXECUTE ON FUNCTION map_tile_box(integer, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION map_buildings_shared(double precision[], bigint) FROM PUBLIC;
-- map_block stays callable by the game's own roles; on Supabase, deploy/supabase_api.sql opens public.openwar_tiles
-- (a GET RPC that runs it as the game's role) to the page.
REVOKE EXECUTE ON FUNCTION map_block(text, integer, integer, integer, integer) FROM PUBLIC;
