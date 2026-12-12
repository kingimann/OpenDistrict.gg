-- The map loads in small pieces (owner, 2026-12-12: "can load smaller parts of the map, keep loading the map as the
-- player walks around"): pages want zoom-16 tiles (about 500 m) around the player instead of zoom-14 ones (about 2 km),
-- so each is quick to fetch from Overpass and to load, and arrives without a hitch. A zoom-16 tile inside a zoom-14 tile
-- already loaded (the bulk-loaded centres, earlier loads) is done already. Zoom 14 is still taken from older pages.
-- One function for both servers (the OkayScript server's /api/map/want calls it too).

CREATE OR REPLACE FUNCTION api_want_tiles(list text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    IF length(coalesce(list, '')) > 2000 THEN
        PERFORM api_fail(400, 'too many tiles');
    END IF;
    WITH req AS (SELECT DISTINCT split_part(t, '/', 1)::int AS z, split_part(t, '/', 2)::int AS x,
                        split_part(t, '/', 3)::int AS y
                 FROM unnest(string_to_array(coalesce(list, ''), ',')) t WHERE t ~ '^1[46]/[0-9]{1,6}/[0-9]{1,6}$'),
         ok AS (SELECT req.z, req.x, req.y,
                       req.z = 16 AND EXISTS (SELECT 1 FROM map_tiles p WHERE p.z = 14 AND p.x = req.x / 4
                                              AND p.y = req.y / 4 AND p.state = 'done') AS covered
                FROM req WHERE req.x < (1 << req.z) AND req.y < (1 << req.z) LIMIT 60),
         ins AS (INSERT INTO map_tiles (z, x, y) SELECT ok.z, ok.x, ok.y FROM ok WHERE NOT ok.covered
                 ON CONFLICT (z, x, y) DO UPDATE SET state = 'wanted', requested_at = now(), note = NULL,
                     tries = CASE WHEN map_tiles.state = 'failed' THEN 0 ELSE map_tiles.tries END
                     WHERE map_tiles.state = 'wanted'
                        OR (map_tiles.state = 'failed' AND map_tiles.requested_at < now() - interval '10 minutes')
                 RETURNING map_tiles.z, map_tiles.x, map_tiles.y, map_tiles.state)
    SELECT jsonb_build_object('tiles', coalesce(jsonb_agg(jsonb_build_object('z', ok.z, 'x', ok.x, 'y', ok.y,
        'state', CASE WHEN ok.covered THEN 'done' ELSE coalesce(ins.state, m.state, 'wanted') END)), '[]'))
    INTO r
    FROM ok LEFT JOIN ins USING (z, x, y) LEFT JOIN map_tiles m USING (z, x, y);
    RETURN r;
END $$;
REVOKE EXECUTE ON FUNCTION api_want_tiles(text) FROM PUBLIC;
