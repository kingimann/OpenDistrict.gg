-- Bulk loading of whole cities from OpenStreetMap PBF extracts (owner, 2026-12-12: load the biggest cities ahead of
-- time instead of tile by tile from Overpass). The loader (server/pbfload.okay, build/openwar-pbf) reads the file, does
-- the same filtering as game/osmload.okay (categories, territory keys, which roads and areas), and sends rows here in
-- JSON batches: import_add() stores them in import_stage, import_flush() moves a chunk of them into properties, roads,
-- areas and places with the same rules as osmload.okay (owned properties keep owner, category and upgrades), and
-- import_mark_tiles() marks the zoom-14 tiles the file covers as loaded so the mapper does not fetch them again.
-- On Supabase the loader calls these through the REST interface with the service role (deploy/supabase_import.sql):
-- they run as the game's role (SECURITY DEFINER, fixed search_path with pg_temp last), and are closed to PUBLIC, so
-- anon and authenticated cannot call them.
-- Map data (c) OpenStreetMap contributors, ODbL 1.0 (docs/MAP_DATA.md).

-- One row per object to load. k: 'p' property, 'r' road, 'a' area, 'l' place. g is WKT in EPSG:4326; b: g is a
-- MULTILINESTRING of a multipolygon's member ways, to be built into polygons (ST_BuildArea).
CREATE UNLOGGED TABLE IF NOT EXISTS import_stage (
    seq  bigserial PRIMARY KEY,
    k    text NOT NULL CHECK (k IN ('p', 'r', 'a', 'l')),
    t    text NOT NULL CHECK (t IN ('n', 'w', 'r')),
    id   bigint NOT NULL,
    cat  text,
    name text,
    st   text,
    hn   text,
    lv   integer,
    bk   text,
    hk   text,
    dk   text,
    g    text NOT NULL,
    b    boolean NOT NULL DEFAULT false
);
ALTER TABLE import_stage ENABLE ROW LEVEL SECURITY;

-- Stores a JSON array of rows (objects with the columns above but seq). How many.
CREATE OR REPLACE FUNCTION import_add(rows jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE n integer;
BEGIN
    INSERT INTO import_stage (k, t, id, cat, name, st, hn, lv, bk, hk, dk, g, b)
    SELECT k, t, id, cat, name, st, hn, lv, bk, hk, dk, g, coalesce(b, false)
    FROM jsonb_to_recordset(rows) AS x(k text, t text, id bigint, cat text, name text, st text, hn text, lv integer,
                                       bk text, hk text, dk text, g text, b boolean);
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

-- Moves up to max_rows of the oldest staged rows into the game's tables, in region 'world'. How many were taken from
-- the stage (0 when it is empty). Rows whose geometry PostGIS cannot make valid are dropped.
CREATE OR REPLACE FUNCTION import_flush(max_rows integer DEFAULT 20000) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE
    world bigint;
    n integer;
BEGIN
    SELECT id INTO world FROM regions WHERE slug = 'world';
    IF world IS NULL THEN
        RAISE EXCEPTION 'no region world (migration 007)';
    END IF;
    CREATE TEMP TABLE IF NOT EXISTS import_batch (LIKE import_stage) ON COMMIT DROP;
    TRUNCATE import_batch;
    WITH d AS (DELETE FROM import_stage WHERE seq IN (SELECT seq FROM import_stage ORDER BY seq LIMIT max_rows)
               RETURNING *)
    INSERT INTO import_batch SELECT * FROM d;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN
        RETURN 0;
    END IF;

    INSERT INTO places (osm_type, osm_id, region_id, name, kind, location)
    SELECT DISTINCT ON (id) 'n', id, world, name, cat, ST_GeomFromText(g, 4326)
    FROM import_batch WHERE k = 'l' ORDER BY id, seq DESC
    ON CONFLICT (osm_type, osm_id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind,
        location = EXCLUDED.location;

    INSERT INTO roads (osm_id, region_id, name, kind, geom)
    SELECT DISTINCT ON (id) id, world, name, cat, ST_GeomFromText(g, 4326)
    FROM import_batch WHERE k = 'r' ORDER BY id, seq DESC
    ON CONFLICT (osm_id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, geom = EXCLUDED.geom;

    INSERT INTO areas (osm_type, osm_id, region_id, kind, name, geom, area_m2)
    SELECT t, id, world, cat, name, geom, ST_Area(geom::geography)
    FROM (SELECT DISTINCT ON (t, id) t, id, cat, name,
                 ST_Multi(ST_CollectionExtract(ST_MakeValid(
                     CASE WHEN b THEN ST_BuildArea(ST_LineMerge(ST_GeomFromText(g, 4326)))
                          ELSE ST_GeomFromText(g, 4326) END), 3)) AS geom
          FROM import_batch WHERE k = 'a' ORDER BY t, id, seq DESC) x
    WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
    ON CONFLICT (osm_type, osm_id) DO UPDATE SET kind = EXCLUDED.kind, name = EXCLUDED.name,
        geom = EXCLUDED.geom, area_m2 = EXCLUDED.area_m2;

    INSERT INTO properties (osm_type, osm_id, region_id, category, name, street, housenumber, footprint,
                            centroid, area_m2, levels, block_key, hood_key, district_key)
    SELECT t, id, world, cat, name, st, hn, geom, ST_PointOnSurface(geom), ST_Area(geom::geography), lv, bk, hk, dk
    FROM (SELECT DISTINCT ON (t, id) t, id, cat, name, st, hn, coalesce(lv, 1) AS lv, bk, hk, dk,
                 ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_GeomFromText(g, 4326)), 3)) AS geom
          FROM import_batch WHERE k = 'p' ORDER BY t, id, seq DESC) x
    WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)
    ON CONFLICT (osm_type, osm_id) DO UPDATE SET
        footprint = EXCLUDED.footprint, centroid = EXCLUDED.centroid, area_m2 = EXCLUDED.area_m2,
        name = EXCLUDED.name, street = EXCLUDED.street, housenumber = EXCLUDED.housenumber,
        levels = EXCLUDED.levels, block_key = EXCLUDED.block_key, hood_key = EXCLUDED.hood_key,
        district_key = EXCLUDED.district_key, imported_at = now(),
        category = CASE WHEN properties.owner_player_id IS NULL AND properties.owner_family_id IS NULL
                        THEN EXCLUDED.category ELSE properties.category END;

    TRUNCATE import_batch;
    RETURN n;
END $$;

-- Marks every zoom-14 tile wholly inside the box (degrees) as loaded, with `note` (the source). How many.
CREATE OR REPLACE FUNCTION import_mark_tiles(min_lon double precision, min_lat double precision,
                                             max_lon double precision, max_lat double precision, note text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE
    x0 integer := ceil((min_lon + 180) / 360 * 16384);
    x1 integer := floor((max_lon + 180) / 360 * 16384) - 1;
    y0 integer := ceil((1 - ln(tan(radians(max_lat)) + 1 / cos(radians(max_lat))) / pi()) / 2 * 16384);
    y1 integer := floor((1 - ln(tan(radians(min_lat)) + 1 / cos(radians(min_lat))) / pi()) / 2 * 16384) - 1;
    n integer;
BEGIN
    IF x1 < x0 OR y1 < y0 OR (x1 - x0 + 1)::bigint * (y1 - y0 + 1) > 200000 THEN
        RETURN 0;
    END IF;
    INSERT INTO map_tiles (z, x, y, state, done_at, note)
    SELECT 14, x, y, 'done', now(), import_mark_tiles.note
    FROM generate_series(x0, x1) x, generate_series(y0, y1) y
    ON CONFLICT (z, x, y) DO UPDATE SET state = 'done', done_at = now(), note = EXCLUDED.note;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

REVOKE ALL ON FUNCTION import_add(jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION import_flush(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION import_mark_tiles(double precision, double precision, double precision, double precision, text)
    FROM PUBLIC;
