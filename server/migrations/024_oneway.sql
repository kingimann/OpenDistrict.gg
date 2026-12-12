-- One-way roads (owner, 2026-12-12: arrows to show which way each road goes). roads.oneway: 1 traffic only along the
-- line's points, -1 only against them, 0 both ways; from OpenStreetMap's oneway tag (roundabouts and motorways are
-- one-way unless tagged otherwise). Map answers carry it as `o`; the page draws arrows, and street traffic keeps to it.
-- People on foot may walk either way, as in life.

ALTER TABLE roads ADD COLUMN oneway smallint NOT NULL DEFAULT 0 CHECK (oneway IN (-1, 0, 1));
UPDATE roads SET oneway = 1 WHERE kind IN ('motorway', 'motorway_link');

-- api_roads as in 011_speed.sql, with `o`.
CREATE OR REPLACE FUNCTION api_roads(b double precision[], zoom bigint, enc boolean) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('extent', CASE WHEN enc THEN 4096 ELSE 0 END,
        'roads', coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'k', q.kind, 'n', q.name, 'o', q.oneway,
            'line', CASE WHEN enc THEN map_line(q.g, b[1], b[2], b[3], b[4])
                    ELSE jsonb_path_query_array(ST_AsGeoJSON(q.g, 6)::jsonb -> 'coordinates', '$[*][*]') END)), '[]'))
    FROM (SELECT id, kind, name, oneway, ST_Simplify(geom, api_tolerance(zoom)) AS g FROM roads
          WHERE geom && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
            AND (zoom >= 15 OR kind IN ('motorway', 'trunk', 'primary', 'secondary', 'tertiary',
                                        'motorway_link', 'trunk_link', 'primary_link'))
          LIMIT 8000) q
$$;

-- import_flush as in 014_bulk_import.sql; a road row's lv is its oneway value (openwar-pbf).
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

    INSERT INTO roads (osm_id, region_id, name, kind, geom, oneway)
    SELECT DISTINCT ON (id) id, world, name, cat, ST_GeomFromText(g, 4326), greatest(-1, least(1, coalesce(lv, 0)))
    FROM import_batch WHERE k = 'r' ORDER BY id, seq DESC
    ON CONFLICT (osm_id) DO UPDATE SET name = EXCLUDED.name, kind = EXCLUDED.kind, geom = EXCLUDED.geom,
        oneway = EXCLUDED.oneway;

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

-- Filling in roads loaded before this migration: oneway values for OpenStreetMap ways, as (osm id, value) pairs. How
-- many roads changed. Run as the game's owner with data from OpenStreetMap (tools/backfill_oneway.sh).
CREATE OR REPLACE FUNCTION import_oneway(pairs jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE n integer;
BEGIN
    UPDATE roads r SET oneway = x.o
    FROM jsonb_to_recordset(pairs) AS x(id bigint, o smallint)
    WHERE r.osm_id = x.id AND x.o IN (-1, 0, 1) AND r.oneway IS DISTINCT FROM x.o;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;
REVOKE EXECUTE ON FUNCTION import_oneway(jsonb) FROM PUBLIC;
