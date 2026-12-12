-- 012_faster_grid: map_rings / map_line rewritten to be cheap. 011 sent each point as a difference from the one before,
-- built row by row in SQL (ST_DumpPoints and a window), which cost more time on Supabase than the bytes it saved. Now
-- PostGIS moves the geometry onto the grid (ST_Affine) and prints it with no decimals in C (ST_AsGeoJSON): each point
-- is its absolute position on the 4096 x 4096 grid over the box (x from the west edge, y from the north edge).
CREATE OR REPLACE FUNCTION map_grid(g geometry, w double precision, s double precision, e double precision, n double precision)
RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
    SELECT ST_Affine(g, 4096.0 / (e - w), 0, 0, -4096.0 / (n - s), -w * 4096.0 / (e - w), n * 4096.0 / (n - s))
$$;

CREATE OR REPLACE FUNCTION map_rings(g geometry, w double precision, s double precision, e double precision, n double precision)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_path_query_array(r.ring, '$[*][*]') ORDER BY r.k), '[]')
    FROM jsonb_array_elements(ST_AsGeoJSON(map_grid(g, w, s, e, n), 0)::jsonb -> 'coordinates') WITH ORDINALITY AS r(ring, k)
$$;

CREATE OR REPLACE FUNCTION map_line(g geometry, w double precision, s double precision, e double precision, n double precision)
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_path_query_array(ST_AsGeoJSON(map_grid(g, w, s, e, n), 0)::jsonb -> 'coordinates', '$[*][*]')
$$;

REVOKE EXECUTE ON FUNCTION map_grid(geometry, double precision, double precision, double precision, double precision) FROM PUBLIC;
