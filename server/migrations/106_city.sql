-- 106: the made-up city (owner, 2026-12-18: "I was thinking to make a fake map. Same style but fake"). The real-world
-- map (OpenStreetMap, streamed in from Overpass as players walk) can be swapped for a fictional city, Port Calder,
-- drawn ahead of time by tools/city/gen.ts from a fixed seed and loaded with tools/city/load.sh. It is stored in the
-- same tables the map is drawn from (roads, areas, properties), so the page draws it exactly as it draws the real map,
-- and every building in it is a property players can buy, with a made-up address. Nothing loads while anyone waits.
--
-- * Where it is: around longitude -79.40, latitude 31.00, open Atlantic about 190 km off the coast of Georgia (Toronto's
--   meridian, so the game's clocks, which go by longitude, keep the time of day players have now). Nothing real is
--   anywhere near, so the city's rows and the old OpenStreetMap rows never share a map tile. Its rows carry the
--   region 'city' (regions.slug), properties and areas osm_type 'c' with the generator's own numbers, roads a negative
--   osm_id (real OpenStreetMap ids are positive).
-- * The switch: settings 'map.source' is 'osm' (as before) or 'city'. With 'city' the map serves nothing outside the
--   city, no map piece is ever "wanted" from Overpass (api_want_tiles answers every piece done), the open play area is
--   the city alone (play_areas 'city'; Ontario is closed and remembered), so new players start there and nobody can
--   walk off it. city_go_live() moves everything players have into the city and flips the switch; city_go_back()
--   undoes both. Nothing of the OpenStreetMap map is dropped.
-- * Moving players' things ("re-homing", city_rehome()): every property that is owned or that anything of a player's
--   points at (a rented home, a business, a headquarters, a lease, an auction, furniture, a phone on charge) keeps its
--   id, owner, category, size (area_m2, levels), condition, upgrades, bills and everything else, and takes over the
--   place of a fresh city lot of the same kind and nearest size (the lot itself is set aside in city_rehome, to be put
--   back by the undo). Its listed value does not change at all (it is worked out from size, kind, condition and
--   upgrades); its market value can move a little with its new neighbours (property_demand). Banks and other places a
--   player has an account, a loan, a card or a policy at keep their ids and names and move onto a city building of a
--   fitting kind. Players stand at their home's door, or near the city's start point; journeys under way stop where they
--   are and police chases end; errands point at a new spot near the player. Influence over a neighbourhood follows the
--   player's properties to their new neighbourhood. Cash, bank money, items and every ledger row are untouched, and
--   city_rehome() checks that before it commits.
-- * The owner's map editor (migration 107) edits these same tables.

INSERT INTO settings (key, value) VALUES
    ('map.source', 'osm'),                    -- 'osm': the real-world map; 'city': the made-up city only
    ('city.price_factor', '1.0'),             -- the city's regions.price_factor (every price in it scales with this)
    ('city.start_spread_m', '400'),           -- players with no home here are put down within this of the start point
    ('city.lot_size_tolerance', '0.6')        -- re-homing: a lot within this share of the size is a match (log scale)
ON CONFLICT (key) DO NOTHING;

-- A city lot may be a building that is not for sale (a school, a shed in the park: the editor's "not a property"):
-- drawn like any other, never bought (the trigger below refuses it).
ALTER TABLE properties DROP CONSTRAINT IF EXISTS properties_osm_type_check;
ALTER TABLE properties ADD CONSTRAINT properties_osm_type_check CHECK (osm_type IN ('n', 'w', 'r', 'c'));
ALTER TABLE properties ADD COLUMN IF NOT EXISTS for_sale boolean NOT NULL DEFAULT true;

CREATE OR REPLACE FUNCTION properties_for_sale_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.owner_player_id IS NOT NULL AND OLD.owner_player_id IS NULL AND NOT NEW.for_sale THEN
        PERFORM api_fail(409, 'this building is not for sale');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS properties_for_sale_guard ON properties;
CREATE TRIGGER properties_for_sale_guard BEFORE UPDATE OF owner_player_id ON properties
    FOR EACH ROW EXECUTE FUNCTION properties_for_sale_guard();

-- The city as loaded: its name, seed, box and centre (one row).
CREATE TABLE IF NOT EXISTS city_state (
    id         integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    name       text NOT NULL,
    seed       integer NOT NULL,
    bounds     geometry(Polygon, 4326) NOT NULL,
    centre     geometry(Point, 4326) NOT NULL,
    meta       jsonb NOT NULL DEFAULT '{}',
    loaded_at  timestamptz NOT NULL DEFAULT now()
);
-- Its districts (named areas: labels on the map, search, the editor's district tool).
CREATE TABLE IF NOT EXISTS city_districts (
    id     bigserial PRIMARY KEY,
    name   text NOT NULL UNIQUE,
    kind   text NOT NULL DEFAULT 'district',
    geom   geometry(MultiPolygon, 4326) NOT NULL
);
CREATE INDEX IF NOT EXISTS city_districts_geom ON city_districts USING gist (geom);
-- Its special places that are not buildings: where new players start ('spawn'), raid zones the owner put down ('raid').
CREATE TABLE IF NOT EXISTS city_pois (
    id         bigserial PRIMARY KEY,
    kind       text NOT NULL,
    name       text NOT NULL,
    geom       geometry(Point, 4326) NOT NULL,
    data       jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS city_pois_geom ON city_pois USING gist (geom);
-- Ids for features the editor adds (the generator's own numbers stay below this).
CREATE SEQUENCE IF NOT EXISTS city_feature_seq START 10000000;

-- What re-homing changed, to undo it: each moved property's row before (old) and the city lot it took over (lot).
CREATE TABLE IF NOT EXISTS city_rehome (
    property_id bigint PRIMARY KEY,
    old         jsonb NOT NULL,
    lot         jsonb NOT NULL,
    moved_at    timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS city_rehome_venues (
    venue_id        bigint PRIMARY KEY,
    old_property_id bigint NOT NULL,
    old_place       geometry(Point, 4326) NOT NULL,
    old_tile        text NOT NULL
);
CREATE TABLE IF NOT EXISTS city_rehome_points (
    tbl   text NOT NULL,             -- players.loc, inventories.place, street_tasks.dest, parties.waypoint
    id    bigint NOT NULL,
    old   geometry(Point, 4326),
    PRIMARY KEY (tbl, id)
);
CREATE TABLE IF NOT EXISTS city_rehome_influence (
    player_id bigint NOT NULL,
    area      text NOT NULL,
    region_id integer,
    points    double precision NOT NULL,
    PRIMARY KEY (player_id, area)
);
CREATE TABLE IF NOT EXISTS city_rehome_wars (war_id bigint PRIMARY KEY, old_area text NOT NULL);
CREATE TABLE IF NOT EXISTS city_rehome_log (
    id     bigserial PRIMARY KEY,
    at     timestamptz NOT NULL DEFAULT now(),
    action text NOT NULL,
    report jsonb NOT NULL
);
DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['city_state', 'city_districts', 'city_pois', 'city_rehome', 'city_rehome_venues',
                             'city_rehome_points', 'city_rehome_influence', 'city_rehome_wars', 'city_rehome_log'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    END LOOP;
END $$;

-- ---- helpers

CREATE OR REPLACE FUNCTION city_region() RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT id FROM regions WHERE slug = 'city'
$$;
CREATE OR REPLACE FUNCTION city_mode() RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT value FROM settings WHERE key = 'map.source'), 'osm') = 'city'
$$;
CREATE OR REPLACE FUNCTION city_bounds() RETURNS geometry LANGUAGE sql STABLE AS $$
    SELECT bounds FROM city_state WHERE id = 1
$$;
-- A territory key ("z/x/y") for a point (game/territory.okay's BlockKey, HoodKey, DistrictKey).
CREATE OR REPLACE FUNCTION city_tile_key(pt geometry, z integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT z || '/' || (place_tile_xy(pt, z))[1] || '/' || (place_tile_xy(pt, z))[2]
$$;
-- A flat list [lon, lat, lon, lat, ...] as a line, a ring (closed here) as a polygon.
CREATE OR REPLACE FUNCTION city_line(a jsonb) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
    SELECT ST_SetSRID(ST_MakeLine(array_agg(ST_MakePoint((a->>(2 * i))::double precision, (a->>(2 * i + 1))::double precision) ORDER BY i)), 4326)
    FROM generate_series(0, jsonb_array_length(a) / 2 - 1) i
$$;
CREATE OR REPLACE FUNCTION city_ring(a jsonb) RETURNS geometry LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN ST_NPoints(l) < 3 THEN NULL
                ELSE ST_MakeLine(l, ST_StartPoint(l)) END
    FROM (SELECT city_line(a) AS l) x
$$;
-- A polygon from [[outline], [hole], ...], made valid; NULL if nothing is left.
CREATE OR REPLACE FUNCTION city_polygon(rings jsonb) RETURNS geometry LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE outer_ring geometry; holes geometry[] := '{}'; g geometry; i integer;
BEGIN
    outer_ring := city_ring(rings->0);
    IF outer_ring IS NULL THEN RETURN NULL; END IF;
    FOR i IN 1 .. jsonb_array_length(rings) - 1 LOOP
        g := city_ring(rings->i);
        IF g IS NOT NULL THEN holes := holes || g; END IF;
    END LOOP;
    g := ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_MakePolygon(outer_ring, holes)), 3));
    RETURN CASE WHEN g IS NULL OR ST_IsEmpty(g) THEN NULL ELSE g END;
END $$;

-- ---- loading (tools/city/load.sh: the SQL tools/city/gen.ts --sql prints)

-- Starts a load: the region 'city' with the city's box, city_state, the play area (closed until the switch). Any city
-- already loaded is cleared first, unless players have anything in it (then it refuses: re-generating would take their
-- buildings away; the editor changes a live city instead).
CREATE OR REPLACE FUNCTION city_import_begin(meta jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE b geometry; r integer;
BEGIN
    b := ST_MakeEnvelope((meta->'bounds'->>0)::double precision, (meta->'bounds'->>1)::double precision,
                         (meta->'bounds'->>2)::double precision, (meta->'bounds'->>3)::double precision, 4326);
    r := city_region();
    IF r IS NOT NULL THEN
        IF EXISTS (SELECT 1 FROM city_rehome) OR EXISTS (SELECT 1 FROM properties WHERE region_id = r
                   AND (owner_player_id IS NOT NULL OR owner_family_id IS NOT NULL))
           OR EXISTS (SELECT 1 FROM rentals x JOIN properties p ON p.id = x.property_id WHERE p.region_id = r) THEN
            RAISE EXCEPTION 'the city already has players'' things in it; it cannot be generated again over them';
        END IF;
        DELETE FROM venues WHERE property_id IN (SELECT id FROM properties WHERE region_id = r);
        DELETE FROM jobs WHERE property_id IN (SELECT id FROM properties WHERE region_id = r);
        UPDATE trips SET to_property_id = NULL WHERE to_property_id IN (SELECT id FROM properties WHERE region_id = r);
        DELETE FROM properties WHERE region_id = r;
        DELETE FROM roads WHERE region_id = r;
        DELETE FROM areas WHERE region_id = r;
        DELETE FROM places WHERE region_id = r;
        UPDATE regions SET bounds = b, name = meta->>'name' WHERE id = r;
    ELSE
        INSERT INTO regions (slug, name, country, bounds, active, price_factor)
        VALUES ('city', meta->>'name', '--', b, true, setting_num('city.price_factor', 1.0)) RETURNING id INTO r;
    END IF;
    DELETE FROM city_districts;
    DELETE FROM city_pois;
    DELETE FROM venue_tiles WHERE tile IN (SELECT (place_tile_xy(ST_SetSRID(ST_MakePoint(x, y), 4326), 15))[1] || '/'
        || (place_tile_xy(ST_SetSRID(ST_MakePoint(x, y), 4326), 15))[2]
        FROM generate_series(ST_XMin(b)::numeric, ST_XMax(b)::numeric, 0.005) x, generate_series(ST_YMin(b)::numeric, ST_YMax(b)::numeric, 0.005) y);
    INSERT INTO city_state (id, name, seed, bounds, centre, meta)
    VALUES (1, meta->>'name', (meta->>'seed')::integer, b,
            ST_SetSRID(ST_MakePoint((meta->'centre'->>0)::double precision, (meta->'centre'->>1)::double precision), 4326), meta)
    ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, seed = EXCLUDED.seed, bounds = EXCLUDED.bounds,
        centre = EXCLUDED.centre, meta = EXCLUDED.meta, loaded_at = now();
    INSERT INTO play_areas (code, name, open, area) VALUES ('city', meta->>'name', city_mode(), b)
    ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, area = EXCLUDED.area;
END $$;

-- One batch of features: {"districts"|"areas"|"roads"|"lots"|"pois": [...]} (shapes as tools/city/gen.ts toSql writes).
CREATE OR REPLACE FUNCTION city_import_batch(j jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE r integer := city_region(); n integer := 0; m integer; e jsonb; pt geometry; w world_places%ROWTYPE;
BEGIN
    IF r IS NULL THEN RAISE EXCEPTION 'city_import_begin first'; END IF;
    IF j ? 'districts' THEN
        -- (one shape per superblock; those of one name are joined into one district)
        INSERT INTO city_districts AS d (name, kind, geom)
        SELECT x.name, min(x.kind), ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(x.g)), 3))
        FROM (SELECT dd->>'n' AS name, dd->>'k' AS kind, city_polygon(jsonb_build_array(dd->'g')) AS g
              FROM jsonb_array_elements(j->'districts') dd) x
        WHERE x.g IS NOT NULL GROUP BY x.name
        ON CONFLICT (name) DO UPDATE SET geom = ST_Multi(ST_CollectionExtract(ST_UnaryUnion(ST_Collect(d.geom, EXCLUDED.geom)), 3));
        GET DIAGNOSTICS m = ROW_COUNT; n := n + m;
    END IF;
    IF j ? 'areas' THEN
        INSERT INTO areas (osm_type, osm_id, region_id, kind, name, geom, area_m2)
        SELECT 'c', (x->>'i')::bigint, r, x->>'k', x->>'n', g, ST_Area(g::geography)
        FROM jsonb_array_elements(j->'areas') x, city_polygon(x->'g') g WHERE g IS NOT NULL;
        GET DIAGNOSTICS m = ROW_COUNT; n := n + m;
    END IF;
    IF j ? 'roads' THEN
        INSERT INTO roads (osm_id, region_id, name, kind, geom, oneway)
        SELECT -(x->>'i')::bigint, r, x->>'n', x->>'k', city_line(x->'g'), coalesce((x->>'o')::smallint, 0)
        FROM jsonb_array_elements(j->'roads') x;
        GET DIAGNOSTICS m = ROW_COUNT; n := n + m;
    END IF;
    IF j ? 'lots' THEN
        INSERT INTO properties (osm_type, osm_id, region_id, category, name, street, housenumber, footprint, centroid,
                                area_m2, levels, block_key, hood_key, district_key, for_sale)
        SELECT 'c', (x->>'i')::bigint, r, x->>'c', NULL, x->>'s', x->>'h', g, c, ST_Area(g::geography),
               greatest(1, coalesce((x->>'l')::integer, 1)), city_tile_key(c, 17), city_tile_key(c, 15), city_tile_key(c, 13),
               coalesce((x->>'f')::boolean, true)
        FROM jsonb_array_elements(j->'lots') x, city_polygon(jsonb_build_array(x->'g')) g, ST_PointOnSurface(g) c
        WHERE g IS NOT NULL;
        GET DIAGNOSTICS m = ROW_COUNT; n := n + m;
    END IF;
    IF j ? 'pois' THEN
        FOR e IN SELECT * FROM jsonb_array_elements(j->'pois') LOOP
            pt := ST_SetSRID(ST_MakePoint((e->'g'->>0)::double precision, (e->'g'->>1)::double precision), 4326);
            INSERT INTO city_pois (kind, name, geom) VALUES (e->>'k', e->>'n', pt);
            IF e->>'k' = 'spawn' THEN
                PERFORM city_set_spawn(e->>'n', pt);
            END IF;
            n := n + 1;
        END LOOP;
    END IF;
    RETURN n;
END $$;

-- The city as a start city (world_places, which start_cities() and POST /api/travel/start read): its point is where new
-- players start (their flat is one of the run-down ones nearest it). One row, found by its name ascii 'city:<name>'.
CREATE OR REPLACE FUNCTION city_set_spawn(city_name text, pt geometry) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE wid integer;
BEGIN
    SELECT id INTO wid FROM world_places WHERE name_ascii LIKE 'city:%';
    IF wid IS NULL THEN
        INSERT INTO world_places (name, name_ascii, admin1, country, pop, lon, lat)
        VALUES (city_name, 'city:' || city_name, NULL, 'Calder Bay', 1, ST_X(pt), ST_Y(pt)) RETURNING id INTO wid;
    ELSE
        UPDATE world_places SET name = city_name, name_ascii = 'city:' || city_name, lon = ST_X(pt), lat = ST_Y(pt) WHERE id = wid;
    END IF;
    RETURN wid;
END $$;

-- Ends a load: district names into the search index, the city's pieces marked loaded (so even with 'osm' nothing is
-- fetched from Overpass over it), statistics for the planner. How many buildings the city has.
CREATE OR REPLACE FUNCTION city_import_end() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE r integer := city_region(); b geometry := city_bounds(); n integer;
BEGIN
    INSERT INTO places (osm_type, osm_id, region_id, name, kind, location)
    SELECT 'c', d.id, r, d.name, 'suburb', ST_PointOnSurface(d.geom) FROM city_districts d
    ON CONFLICT (osm_type, osm_id) DO UPDATE SET name = EXCLUDED.name, location = EXCLUDED.location;
    PERFORM import_mark_tiles(ST_XMin(b) - 0.03, ST_YMin(b) - 0.03, ST_XMax(b) + 0.03, ST_YMax(b) + 0.03, 'city: generated');
    UPDATE regions SET price_factor = setting_num('city.price_factor', 1.0) WHERE id = r;
    SELECT count(*) INTO n FROM properties WHERE region_id = r;
    RETURN n;
END $$;

-- ---- the switch

-- The page's first question (GET /api/places/city/world, migration 107): which map, and the city's box and name.
CREATE OR REPLACE FUNCTION city_world() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('source', CASE WHEN city_mode() AND s.id IS NOT NULL THEN 'city' ELSE 'osm' END,
        'city', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('name', s.name,
            'bbox', jsonb_build_array(round(ST_XMin(s.bounds)::numeric, 6), round(ST_YMin(s.bounds)::numeric, 6),
                                      round(ST_XMax(s.bounds)::numeric, 6), round(ST_YMax(s.bounds)::numeric, 6)),
            'centre', jsonb_build_array(round(ST_X(s.centre)::numeric, 6), round(ST_Y(s.centre)::numeric, 6)),
            'districts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
                'lon', round(ST_X(ST_PointOnSurface(d.geom))::numeric, 6), 'lat', round(ST_Y(ST_PointOnSurface(d.geom))::numeric, 6))
                ORDER BY d.id), '[]') FROM city_districts d),
            'raids', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'lon', ST_X(p.geom), 'lat', ST_Y(p.geom),
                'radius', coalesce((p.data->>'radius')::integer, 260), 'rarity', coalesce(p.data->>'rarity', 'common'),
                'danger', coalesce((p.data->>'danger')::integer, 1)) ORDER BY p.id), '[]') FROM city_pois p WHERE p.kind = 'raid')) END)
    FROM (SELECT 1) one LEFT JOIN city_state s ON s.id = 1
$$;

-- Flips map.source. 'city' closes every other play area (remembered in settings 'city.closed_areas') and opens the
-- city's; 'osm' opens them again and closes the city's. Run as part of city_go_live / city_go_back.
CREATE OR REPLACE FUNCTION city_switch(source text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE kept text;
BEGIN
    IF source NOT IN ('osm', 'city') THEN RAISE EXCEPTION 'source is osm or city'; END IF;
    IF source = 'city' THEN
        IF city_region() IS NULL OR NOT EXISTS (SELECT 1 FROM city_state) THEN
            RAISE EXCEPTION 'no city loaded (tools/city/load.sh)';
        END IF;
        IF NOT city_mode() THEN
            SELECT string_agg(code, ',') INTO kept FROM play_areas WHERE open AND code <> 'city';
            INSERT INTO settings (key, value) VALUES ('city.closed_areas', coalesce(kept, ''))
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
            UPDATE play_areas SET open = (code = 'city');
        END IF;
    ELSIF city_mode() THEN
        UPDATE play_areas SET open = false WHERE code = 'city';
        UPDATE play_areas SET open = true
        WHERE code = ANY (string_to_array(coalesce((SELECT value FROM settings WHERE key = 'city.closed_areas'), ''), ','));
    END IF;
    INSERT INTO settings (key, value) VALUES ('map.source', source)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now();
    -- every open map draws again (the page also asks which map it is on its next start)
    INSERT INTO events (region_id, player_id, kind, payload) VALUES (NULL, NULL, 'map.source', jsonb_build_object('source', source));
    RETURN city_world();
END $$;

-- ---- the map with the switch on

-- map_block as before (017), but with 'city' a block outside the city answers empty tiles without looking at anything.
ALTER FUNCTION map_block(text, integer, integer, integer, integer) RENAME TO map_block_106;
CREATE FUNCTION map_block(layer text, z integer, bx integer, by integer, detail integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE
    size integer := CASE WHEN layer = 'buildings' THEN 2 ELSE 4 END;
    n integer := 2 ^ z;
    b geometry;
    out jsonb := '[]';
    box double precision[];
    empty jsonb;
BEGIN
    IF city_mode() AND z IN (11, 12, 13, 15) AND bx >= 0 AND by >= 0 AND bx * size < n AND by * size < n
       AND layer IN ('buildings', 'roads', 'areas') THEN
        b := city_bounds();
        box := map_tile_box(z, bx * size, least(by * size + size, n) - 1);
        box[3] := (map_tile_box(z, least(bx * size + size, n) - 1, by * size))[3];
        box[4] := (map_tile_box(z, bx * size, by * size))[4];
        IF b IS NOT NULL AND NOT ST_Intersects(b, ST_MakeEnvelope(box[1], box[2], box[3], box[4], 4326)) THEN
            empty := CASE layer WHEN 'buildings' THEN '{"truncated": false, "extent": 4096, "buildings": []}'
                                WHEN 'roads' THEN '{"extent": 4096, "roads": []}' ELSE '{"extent": 4096, "areas": []}' END;
            FOR x IN bx * size .. least(bx * size + size, n) - 1 LOOP
                FOR y IN by * size .. least(by * size + size, n) - 1 LOOP
                    out := out || jsonb_build_object('t', z || '/' || x || '/' || y, 'box', to_jsonb(map_tile_box(z, x, y)), 'd', empty);
                END LOOP;
            END LOOP;
            PERFORM set_config('response.headers', '[{"Cache-Control": "public, max-age=120, stale-while-revalidate=600"}]', true);
            RETURN jsonb_build_object('tiles', out);
        END IF;
    END IF;
    RETURN map_block_106(layer, z, bx, by, detail);
END $$;
REVOKE EXECUTE ON FUNCTION map_block_106(text, integer, integer, integer, integer) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION map_block(text, integer, integer, integer, integer) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        -- (deploy/supabase_api.sql's public.openwar_tiles runs map_block as the game's role; nothing to grant here)
        NULL;
    END IF;
END $$;

-- Buildings not for sale never show as buyable (their level is out of reach on the page).
CREATE OR REPLACE FUNCTION map_buildings_shared(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2, p.condition, p.utilities_off, p.lien,
                      property_list_value(p) AS value, CASE WHEN p.for_sale THEN c.min_level ELSE 999 END AS min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', 4096,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', false, 'n', NULL, 'v', s.value, 'l', s.min_level, 'k', s.condition,
            'x', CASE WHEN s.lien THEN 'lien' WHEN s.utilities_off THEN 'off' END,
            'rings', map_rings(s.geom, b[1], b[2], b[3], b[4])) ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- With 'city' no piece of the map is ever wanted from Overpass: every piece asked about is done (and nothing is queued).
ALTER FUNCTION api_want_tiles(text) RENAME TO api_want_tiles_106;
CREATE FUNCTION api_want_tiles(list text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF NOT city_mode() THEN
        RETURN api_want_tiles_106(list);
    END IF;
    IF length(coalesce(list, '')) > 2000 THEN
        PERFORM api_fail(400, 'too many tiles');
    END IF;
    RETURN (SELECT jsonb_build_object('tiles', coalesce(jsonb_agg(jsonb_build_object('z', z, 'x', x, 'y', y, 'state', 'done')), '[]'))
            FROM (SELECT DISTINCT split_part(t, '/', 1)::int AS z, split_part(t, '/', 2)::int AS x, split_part(t, '/', 3)::int AS y
                  FROM unnest(string_to_array(coalesce(list, ''), ',')) t WHERE t ~ '^1[46]/[0-9]{1,6}/[0-9]{1,6}$' LIMIT 60) q);
END $$;
REVOKE EXECUTE ON FUNCTION api_want_tiles(text), api_want_tiles_106(text) FROM PUBLIC;

-- ---- starting in the city: the city is the one start city, and a newcomer's flat is one of the run-down ones within
-- city.start_radius_m of its start point (the real-world start.radius_m is for real cities' centres).
INSERT INTO settings (key, value) VALUES ('city.start_radius_m', '1500') ON CONFLICT (key) DO NOTHING;
ALTER FUNCTION start_cities() RENAME TO start_cities_106;
CREATE FUNCTION start_cities() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN city_mode() THEN
        (SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'admin1', w.admin1, 'country', w.country,
            'lon', w.lon, 'lat', w.lat)), '[]') FROM world_places w WHERE w.name_ascii LIKE 'city:%')
        ELSE start_cities_106() END
$$;
ALTER FUNCTION start_in_city(bigint, jsonb) RENAME TO start_in_city_106;
CREATE FUNCTION start_in_city(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w world_places%ROWTYPE; centre geometry; flat bigint; has geometry;
BEGIN
    IF NOT city_mode() THEN
        RETURN start_in_city_106(player, body);
    END IF;
    SELECT loc INTO has FROM players WHERE id = player FOR UPDATE;
    IF has IS NOT NULL THEN
        PERFORM api_fail(409, 'you have already started');
    END IF;
    SELECT * INTO w FROM world_places WHERE name_ascii LIKE 'city:%' LIMIT 1;
    IF w.id IS NULL THEN
        PERFORM api_fail(404, 'no such city');
    END IF;
    centre := ST_SetSRID(ST_MakePoint(w.lon, w.lat), 4326);
    SELECT id INTO flat FROM (
        SELECT p.id FROM properties p
        WHERE p.region_id = city_region() AND p.centroid && ST_Expand(centre, setting_num('city.start_radius_m', 1500) / 90000.0)
          AND rent_tier(p) = 'rundown' AND p.owner_player_id IS NULL AND p.for_sale
        ORDER BY p.centroid <-> centre LIMIT setting_num('start.nearest', 200)::int) near
    ORDER BY random() LIMIT 1;
    IF flat IS NULL THEN
        PERFORM api_fail(409, 'there is no flat free to rent in the city just now');
    END IF;
    PERFORM rent_home(player, flat);
    UPDATE players SET loc = door_of(flat), loc_at = now() WHERE id = player;
    RETURN travel_state(player);
END $$;
REVOKE EXECUTE ON FUNCTION start_cities(), start_cities_106(), start_in_city(bigint, jsonb), start_in_city_106(bigint, jsonb) FROM PUBLIC;

-- ---- the city's own API: /api/places/city/... (both servers send /api/places/* to places_request; the editor's calls,
-- migration 107, go through the same door, so no server code changes)

-- Whether a player may edit the map. The roles migration (staff_can: the owner and admins) defines it; until it is
-- here nobody may. This stub is made only when no staff_can exists, so it never replaces the real one.
DO $$
BEGIN
    IF to_regprocedure('staff_can(bigint, text)') IS NULL THEN
        EXECUTE $f$CREATE FUNCTION staff_can(player bigint, perm text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false'$f$;
        EXECUTE $f$COMMENT ON FUNCTION staff_can(bigint, text) IS 'stub from 106_city.sql: the roles migration replaces it'$f$;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION city_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/places/city/world' AND method = 'GET' THEN
        RETURN city_world() || jsonb_build_object('editor', player > 0 AND coalesce(staff_can(player, 'map.edit'), false));
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

ALTER FUNCTION places_request(bigint, text, text, jsonb) RENAME TO places_request_106;
CREATE FUNCTION places_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/places/city/%' THEN
        RETURN city_request(player, method, path, coalesce(body, '{}'));
    END IF;
    RETURN places_request_106(player, method, path, body);
END $$;
REVOKE EXECUTE ON FUNCTION places_request(bigint, text, text, jsonb), places_request_106(bigint, text, text, jsonb),
    city_request(bigint, text, text, jsonb) FROM PUBLIC;

-- ---- re-homing

-- Lots a moved property may take: same category first; then the same family of buildings; then any.
CREATE OR REPLACE FUNCTION city_category_family(c text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN c IN ('house', 'apartment') THEN 'home'
                WHEN c IN ('retail', 'restaurant', 'nightclub') THEN 'shop'
                WHEN c IN ('office', 'hotel', 'complex', 'casino') THEN 'big'
                WHEN c IN ('warehouse', 'factory', 'vacant') THEN 'works' ELSE 'other' END
$$;

-- A point near the city's start point for player `pid` (a door on a city street, the same one each time for a player).
CREATE OR REPLACE FUNCTION city_drop_point(pid bigint) RETURNS geometry
LANGUAGE sql STABLE AS $$
    SELECT coalesce((
        SELECT door_of(p.id) FROM properties p, (SELECT ST_SetSRID(ST_MakePoint(lon, lat), 4326) AS c FROM world_places WHERE name_ascii LIKE 'city:%' LIMIT 1) s
        WHERE p.region_id = city_region() AND p.centroid && ST_Expand(s.c, setting_num('city.start_spread_m', 400) / 90000.0)
        ORDER BY street_hash01('drop:' || pid || ':' || p.id) LIMIT 1),
        (SELECT centre FROM city_state WHERE id = 1))
$$;

-- What players have, summed, to check that re-homing changed none of it.
CREATE OR REPLACE FUNCTION city_holdings() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'cash', (SELECT coalesce(sum(cash), 0) FROM players),
        'bank', (SELECT coalesce(sum(bank), 0) FROM players),
        'dirty', (SELECT coalesce(sum(dirty_cash), 0) FROM players),
        'accounts', (SELECT count(*) FROM bank_accounts),
        'savings', (SELECT coalesce(round(sum(balance)::numeric, 2), 0) FROM savings_accounts),
        'items', (SELECT coalesce(sum(i.qty), 0) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id IS NOT NULL),
        'ledger', (SELECT count(*) FROM ledger),
        'owned', (SELECT count(*) FROM properties WHERE owner_player_id IS NOT NULL),
        'list_value', (SELECT coalesce(sum(property_list_value(p)), 0) FROM properties p WHERE owner_player_id IS NOT NULL),
        'upgrades', (SELECT coalesce(sum(upgrade_level), 0) FROM properties WHERE owner_player_id IS NOT NULL))
$$;

-- Moves everything players have out of the real-world map into the city (see the top). A report of what happened to
-- each kind of thing. Refuses to run twice; city_rehome_undo() puts it all back.
CREATE OR REPLACE FUNCTION city_rehome() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    r integer := city_region(); b geometry := city_bounds();
    before jsonb; after jsonb; fk record; m record; q properties%ROWTYPE; v record; x bigint;
    tol double precision := setting_num('city.lot_size_tolerance', 0.6);
    report jsonb := '{}'; n_same integer := 0; n_family integer := 0; n_any integer := 0; n_none integer := 0;
    ratios double precision[] := '{}'; n integer;
BEGIN
    IF r IS NULL OR b IS NULL THEN RAISE EXCEPTION 'no city loaded (tools/city/load.sh)'; END IF;
    IF EXISTS (SELECT 1 FROM city_rehome) THEN RAISE EXCEPTION 'already re-homed; city_rehome_undo() first'; END IF;
    LOCK TABLE properties IN SHARE ROW EXCLUSIVE MODE;
    before := city_holdings();

    -- 1. what moves: owned properties and every property a player's row points at (not history: past jobs, past trips,
    --    the lease log, seizures; not the map's places, which follow in step 3)
    CREATE TEMP TABLE city_move (pid bigint PRIMARY KEY) ON COMMIT DROP;
    INSERT INTO city_move SELECT id FROM properties WHERE region_id <> r AND (owner_player_id IS NOT NULL OR owner_family_id IS NOT NULL);
    FOR fk IN SELECT c.conrelid::regclass::text AS tbl, a.attname AS col FROM pg_constraint c
              JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
              WHERE c.contype = 'f' AND c.confrelid = 'properties'::regclass
                AND c.conrelid::regclass::text NOT IN ('jobs', 'trips', 'property_lease_log', 'property_seizures', 'venues') LOOP
        EXECUTE format('INSERT INTO city_move SELECT DISTINCT t.%I FROM %s t JOIN properties p ON p.id = t.%I
                        WHERE p.region_id <> $1 ON CONFLICT DO NOTHING', fk.col, fk.tbl, fk.col) USING r;
    END LOOP;

    -- 2. each takes over a fresh city lot of its kind and nearest size, biggest first
    CREATE TEMP TABLE city_free ON COMMIT DROP AS
        SELECT p.id, p.category, city_category_family(p.category) AS fam, p.area_m2 FROM properties p
        WHERE p.region_id = r AND p.osm_type = 'c' AND p.owner_player_id IS NULL AND p.owner_family_id IS NULL AND p.for_sale
          AND NOT EXISTS (SELECT 1 FROM venues w WHERE w.property_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM rentals w WHERE w.property_id = p.id)
          AND NOT EXISTS (SELECT 1 FROM jobs w WHERE w.property_id = p.id);
    CREATE INDEX ON city_free (category, area_m2);
    FOR m IN SELECT p.* FROM properties p JOIN city_move c ON c.pid = p.id ORDER BY p.area_m2 * greatest(p.levels, 1) DESC, p.id LOOP
        SELECT f.id INTO x FROM city_free f WHERE f.category = m.category
        ORDER BY abs(ln(greatest(f.area_m2, 1) / greatest(m.area_m2, 1))), street_hash01('rehome:' || m.id || ':' || f.id) LIMIT 1;
        IF x IS NOT NULL THEN n_same := n_same + 1;
        ELSE
            SELECT f.id INTO x FROM city_free f WHERE f.fam = city_category_family(m.category)
            ORDER BY abs(ln(greatest(f.area_m2, 1) / greatest(m.area_m2, 1))), f.id LIMIT 1;
            IF x IS NOT NULL THEN n_family := n_family + 1;
            ELSE
                SELECT f.id INTO x FROM city_free f ORDER BY abs(ln(greatest(f.area_m2, 1) / greatest(m.area_m2, 1))), f.id LIMIT 1;
                IF x IS NOT NULL THEN n_any := n_any + 1; ELSE n_none := n_none + 1; CONTINUE; END IF;
            END IF;
        END IF;
        DELETE FROM city_free WHERE id = x;
        SELECT * INTO q FROM properties WHERE id = x;
        INSERT INTO city_rehome (property_id, old, lot) VALUES (m.id, to_jsonb(m), to_jsonb(q));
        ratios := ratios || (q.area_m2 / greatest(m.area_m2, 1));
        DELETE FROM properties WHERE id = q.id;
        UPDATE properties SET osm_type = 'c', osm_id = q.osm_id, region_id = r, footprint = q.footprint, centroid = q.centroid,
               street = q.street, housenumber = q.housenumber, block_key = q.block_key, hood_key = q.hood_key,
               district_key = q.district_key, version = version + 1
        WHERE id = m.id;
    END LOOP;
    IF n_none > 0 THEN
        RAISE EXCEPTION 'the city has too few free lots: % properties found no lot (generate a bigger city)', n_none;
    END IF;
    report := report || jsonb_build_object('properties', jsonb_build_object(
        'moved', n_same + n_family + n_any, 'same_category', n_same, 'same_family', n_family, 'other', n_any,
        'by_category', (SELECT coalesce(jsonb_object_agg(cat, k), '{}') FROM (SELECT old->>'category' AS cat, count(*) AS k FROM city_rehome GROUP BY 1) z),
        'lot_size_ratio', CASE WHEN cardinality(ratios) = 0 THEN NULL ELSE jsonb_build_object(
            'median', (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY u) FROM unnest(ratios) u),
            'within_tolerance', (SELECT count(*) FROM unnest(ratios) u WHERE abs(ln(u)) <= tol),
            'min', (SELECT min(u) FROM unnest(ratios) u), 'max', (SELECT max(u) FROM unnest(ratios) u)) END,
        'note', 'ids, owners, categories, sizes, condition and upgrades kept; listed values unchanged'));

    -- 3. places a player has an account, a loan, a card, a policy, a crew job or a training session at
    n := 0;
    FOR v IN SELECT w.* FROM venues w JOIN venue_kinds k ON k.code = w.kind
             WHERE NOT ST_Intersects(w.place, b) AND (
                EXISTS (SELECT 1 FROM bank_accounts t WHERE t.venue_id = w.id) OR EXISTS (SELECT 1 FROM loans t WHERE t.venue_id = w.id)
                OR EXISTS (SELECT 1 FROM savings_accounts t WHERE t.venue_id = w.id) OR EXISTS (SELECT 1 FROM credit_cards t WHERE t.venue_id = w.id)
                OR EXISTS (SELECT 1 FROM overdrafts t WHERE t.venue_id = w.id) OR EXISTS (SELECT 1 FROM insurance_policies t WHERE t.insurer_venue_id = w.id)
                OR EXISTS (SELECT 1 FROM crew_runs t WHERE t.venue_id = w.id) OR EXISTS (SELECT 1 FROM training_sessions t WHERE t.venue_id = w.id))
             ORDER BY w.id LOOP
        SELECT f.id INTO x FROM city_free f JOIN venue_kinds k ON k.code = v.kind
        WHERE f.category = ANY (k.buildings) AND f.area_m2 >= 40 ORDER BY street_hash01('venue:' || v.id || ':' || f.id) LIMIT 1;
        IF x IS NULL THEN
            SELECT f.id INTO x FROM city_free f ORDER BY street_hash01('venue:' || v.id || ':' || f.id) LIMIT 1;
        END IF;
        IF x IS NULL THEN RAISE EXCEPTION 'the city has no building left for place %', v.id; END IF;
        DELETE FROM city_free WHERE id = x;
        INSERT INTO city_rehome_venues (venue_id, old_property_id, old_place, old_tile) VALUES (v.id, v.property_id, v.place, v.tile);
        UPDATE venues w SET property_id = x, place = p.centroid,
               tile = (place_tile_xy(p.centroid, 15))[1] || '/' || (place_tile_xy(p.centroid, 15))[2]
        FROM properties p WHERE p.id = x AND w.id = v.id;
        n := n + 1;
    END LOOP;
    -- a store's shelves stand where the store is
    INSERT INTO city_rehome_points (tbl, id, old)
    SELECT 'inventories', i.id, i.place FROM inventories i JOIN city_rehome_venues c ON c.venue_id = i.venue_id WHERE i.place IS NOT NULL;
    UPDATE inventories i SET place = w.place FROM city_rehome_venues c, venues w WHERE c.venue_id = i.venue_id AND w.id = c.venue_id AND i.place IS NOT NULL;
    report := report || jsonb_build_object('places', jsonb_build_object('moved', n,
        'note', 'banks and other places with players'' accounts, loans, cards, policies, crew jobs or training keep their id and name; other real-world places stay where they were, off the city map'));

    -- 4. where players are: a home's door, else near the start point; journeys stop, chases end, errands move
    UPDATE trips SET status = 'cancelled' WHERE status = 'moving' AND NOT ST_Intersects(to_pt, b);
    GET DIAGNOSTICS n = ROW_COUNT;
    report := report || jsonb_build_object('journeys_stopped', n);
    DELETE FROM police_units u USING players p WHERE p.id = u.player_id AND p.loc IS NOT NULL AND NOT ST_Intersects(p.loc, b);
    GET DIAGNOSTICS n = ROW_COUNT;
    report := report || jsonb_build_object('police_units_called_off', n);
    INSERT INTO city_rehome_points (tbl, id, old)
    SELECT 'players', id, loc FROM players WHERE loc IS NOT NULL AND NOT ST_Intersects(loc, b);
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE players p SET loc = CASE WHEN h.id IS NOT NULL AND h.region_id = r THEN door_of(h.id) ELSE city_drop_point(p.id) END, loc_at = now()
    FROM city_rehome_points c LEFT JOIN players pl2 ON pl2.id = c.id LEFT JOIN properties h ON h.id = pl2.home_property_id
    WHERE c.tbl = 'players' AND c.id = p.id;
    report := report || jsonb_build_object('players_moved', n,
        'players_at_home', (SELECT count(*) FROM players p JOIN city_rehome_points c ON c.tbl = 'players' AND c.id = p.id JOIN properties h ON h.id = p.home_property_id WHERE h.region_id = r));
    INSERT INTO city_rehome_points (tbl, id, old)
    SELECT 'street_tasks', t.id, t.dest FROM street_tasks t WHERE t.done_at IS NULL AND t.expires_at > now() AND NOT ST_Intersects(t.dest, b);
    GET DIAGNOSTICS n = ROW_COUNT;
    UPDATE street_tasks t SET dest = coalesce((SELECT door_of(p.id) FROM properties p, players pl WHERE pl.id = t.player_id AND p.region_id = r
                                               AND p.centroid && ST_Expand(pl.loc, 0.006) ORDER BY street_hash01('task:' || t.id || ':' || p.id) LIMIT 1), t.dest)
    FROM city_rehome_points c WHERE c.tbl = 'street_tasks' AND c.id = t.id;
    report := report || jsonb_build_object('errands_moved', n);
    INSERT INTO city_rehome_points (tbl, id, old) SELECT 'parties', id, waypoint FROM parties WHERE waypoint IS NOT NULL AND NOT ST_Intersects(waypoint, b);
    UPDATE parties SET waypoint = NULL WHERE id IN (SELECT id FROM city_rehome_points WHERE tbl = 'parties');
    -- things lying about that do not go away by themselves (no expiry, no store): near the start point
    INSERT INTO city_rehome_points (tbl, id, old)
    SELECT 'inventories', id, place FROM inventories WHERE place IS NOT NULL AND venue_id IS NULL AND expires_at IS NULL AND player_id IS NULL
      AND NOT ST_Intersects(place, b) ON CONFLICT DO NOTHING;
    UPDATE inventories i SET place = city_drop_point(-i.id) FROM city_rehome_points c
    WHERE c.tbl = 'inventories' AND c.id = i.id AND i.venue_id IS NULL;

    -- 5. influence follows a player's properties to their new neighbourhood; wars over a neighbourhood move with it
    CREATE TEMP TABLE city_hoods ON COMMIT DROP AS
        SELECT DISTINCT ON (old->>'hood_key') old->>'hood_key' AS old_area, p.hood_key AS new_area
        FROM city_rehome c JOIN properties p ON p.id = c.property_id
        GROUP BY old->>'hood_key', p.hood_key ORDER BY old->>'hood_key', count(*) DESC;
    INSERT INTO city_rehome_influence (player_id, area, region_id, points)
    SELECT i.player_id, i.area, i.region_id, i.points FROM influence i JOIN city_hoods h ON h.old_area = i.area;
    GET DIAGNOSTICS n = ROW_COUNT;
    DELETE FROM influence i USING city_hoods h WHERE h.old_area = i.area;
    INSERT INTO influence (player_id, area, region_id, points, updated_at)
    SELECT c.player_id, h.new_area, r, sum(c.points), now() FROM city_rehome_influence c JOIN city_hoods h ON h.old_area = c.area
    GROUP BY c.player_id, h.new_area
    ON CONFLICT (player_id, area) DO UPDATE SET points = influence.points + EXCLUDED.points;
    INSERT INTO city_rehome_wars (war_id, old_area) SELECT g.id, g.area FROM gang_wars g JOIN city_hoods h ON h.old_area = g.area WHERE g.status = 'active';
    UPDATE gang_wars g SET area = h.new_area, region_id = r FROM city_hoods h, city_rehome_wars w WHERE w.war_id = g.id AND h.old_area = w.old_area;
    report := report || jsonb_build_object('influence_rows_moved', n, 'wars_moved', (SELECT count(*) FROM city_rehome_wars));

    -- 6. nothing players own changed
    after := city_holdings();
    IF (before - 'list_value') <> (after - 'list_value') OR abs((before->>'list_value')::numeric - (after->>'list_value')::numeric) > 0 THEN
        RAISE EXCEPTION 'players'' holdings changed (% -> %): nothing was moved', before, after;
    END IF;
    report := report || jsonb_build_object('holdings', after, 'holdings_unchanged', true);
    INSERT INTO city_rehome_log (action, report) VALUES ('rehome', report);
    RETURN report;
END $$;

-- Puts everything city_rehome() moved back where it was (the city lots it took over come back as fresh lots).
CREATE OR REPLACE FUNCTION city_rehome_undo() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE cr city_rehome%ROWTYPE; o properties%ROWTYPE; before jsonb; after jsonb; n integer := 0; report jsonb;
BEGIN
    LOCK TABLE properties IN SHARE ROW EXCLUSIVE MODE;
    before := city_holdings();
    FOR cr IN SELECT * FROM city_rehome ORDER BY property_id LOOP
        o := jsonb_populate_record(NULL::properties, cr.old);
        UPDATE properties SET osm_type = o.osm_type, osm_id = o.osm_id, region_id = o.region_id, footprint = o.footprint,
               centroid = o.centroid, street = o.street, housenumber = o.housenumber, block_key = o.block_key,
               hood_key = o.hood_key, district_key = o.district_key, version = version + 1
        WHERE id = cr.property_id;
        INSERT INTO properties SELECT (jsonb_populate_record(NULL::properties, cr.lot)).* ON CONFLICT DO NOTHING;
        n := n + 1;
    END LOOP;
    UPDATE venues w SET property_id = c.old_property_id, place = c.old_place, tile = c.old_tile
    FROM city_rehome_venues c WHERE c.venue_id = w.id;
    UPDATE players p SET loc = c.old, loc_at = now() FROM city_rehome_points c WHERE c.tbl = 'players' AND c.id = p.id;
    UPDATE inventories i SET place = c.old FROM city_rehome_points c WHERE c.tbl = 'inventories' AND c.id = i.id;
    UPDATE street_tasks t SET dest = c.old FROM city_rehome_points c WHERE c.tbl = 'street_tasks' AND c.id = t.id;
    UPDATE parties t SET waypoint = c.old FROM city_rehome_points c WHERE c.tbl = 'parties' AND c.id = t.id;
    UPDATE trips SET status = 'cancelled' WHERE status = 'moving' AND player_id IN (SELECT id FROM city_rehome_points WHERE tbl = 'players');
    -- influence: the moved points come off the city neighbourhoods and go back to the old ones
    UPDATE influence i SET points = greatest(0, i.points - z.pts)
    FROM (SELECT c.player_id, p.hood_key AS area, sum(c.points) AS pts FROM city_rehome_influence c
          JOIN LATERAL (SELECT (r.lot->>'hood_key') AS hood_key FROM city_rehome r WHERE r.old->>'hood_key' = c.area LIMIT 1) p ON true
          GROUP BY 1, 2) z WHERE z.player_id = i.player_id AND z.area = i.area;
    INSERT INTO influence (player_id, area, region_id, points)
    SELECT player_id, area, region_id, points FROM city_rehome_influence
    ON CONFLICT (player_id, area) DO UPDATE SET points = influence.points + EXCLUDED.points;
    UPDATE gang_wars g SET area = w.old_area FROM city_rehome_wars w WHERE w.war_id = g.id;
    report := jsonb_build_object('properties_back', n, 'places_back', (SELECT count(*) FROM city_rehome_venues),
        'players_back', (SELECT count(*) FROM city_rehome_points WHERE tbl = 'players'));
    DELETE FROM city_rehome; DELETE FROM city_rehome_venues; DELETE FROM city_rehome_points;
    DELETE FROM city_rehome_influence; DELETE FROM city_rehome_wars;
    after := city_holdings();
    IF (before - 'list_value') <> (after - 'list_value') THEN
        RAISE EXCEPTION 'players'' holdings changed (% -> %): nothing was put back', before, after;
    END IF;
    INSERT INTO city_rehome_log (action, report) VALUES ('undo', report);
    RETURN report;
END $$;

-- The two steps the owner approves: everything into the city and the switch on; and back again.
CREATE OR REPLACE FUNCTION city_go_live() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE rep jsonb;
BEGIN
    rep := city_rehome();
    RETURN rep || jsonb_build_object('world', city_switch('city'));
END $$;
CREATE OR REPLACE FUNCTION city_go_back() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w jsonb;
BEGIN
    w := city_switch('osm');
    RETURN city_rehome_undo() || jsonb_build_object('world', w);
END $$;

-- What re-homing would do, without doing it (counts of each kind of thing that would move).
CREATE OR REPLACE FUNCTION city_rehome_plan() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    BEGIN
        r := city_rehome();
        RAISE EXCEPTION USING ERRCODE = 'OWDRY', MESSAGE = r::text;
    EXCEPTION WHEN SQLSTATE 'OWDRY' THEN
        GET STACKED DIAGNOSTICS r = MESSAGE_TEXT;
    END;
    RETURN r || '{"dry_run": true}';
END $$;

REVOKE EXECUTE ON FUNCTION city_import_begin(jsonb), city_import_batch(jsonb), city_import_end(), city_switch(text),
    city_rehome(), city_rehome_undo(), city_go_live(), city_go_back(), city_rehome_plan(), city_set_spawn(text, geometry) FROM PUBLIC;

-- (added after go-live) map_block above replaced the public one, and REVOKE ... FROM PUBLIC left only openwar able to
-- run it: on Supabase the page reads map blocks through the public GET function openwar_tiles as the anon and
-- authenticated roles, which then got "permission denied for function map_block" and drew an empty map. Those roles
-- exist only on Supabase, hence the check.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        GRANT EXECUTE ON FUNCTION map_block(text, integer, integer, integer, integer) TO anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        GRANT EXECUTE ON FUNCTION map_block(text, integer, integer, integer, integer) TO authenticated;
    END IF;
END $$;
