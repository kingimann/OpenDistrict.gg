-- 107: the owner's map editor (owner, 2026-12-18: "can you make it so I can edit the map and add what I want, roads,
-- houses, etc"). In the browser (client/src/cityeditor.ts), on the made-up city of migration 106: roads (expressway,
-- main road, street, alley, footpath; a name; snapped onto the roads they meet, so they join the network), buildings
-- (presets or drawn; turned; levels; a property players can buy, or not), parks, water, squares, car parks and other
-- areas, places the game uses (stores, banks, garages, the police, every kind in venue_kinds; the owner's own raid
-- zones; where newcomers start), districts with names and outlines; select, move, delete; undo and redo.
--
-- * Who: staff_can(player, 'map.edit'), the roles system's check (the owner and admins; mods do not have it). Anyone
--   else gets 403 from every editor call, and the page shows no editor.
-- * The door: POST /api/places/city/... through places_request (106), so both servers have it with no server change.
--   features {bbox}: everything editable in a box, at full precision. edit {op, ...}: one change. undo, redo: the
--   editor's own last change. history: the last changes.
-- * Checks: shapes must be valid, inside the city, at most city.max_vertices points; buildings between
--   city.min_building_m2 and city.max_building_m2 and not on another building; areas at most city.max_area_m2; roads at
--   most city.max_road_m long; names at most 60 letters; kinds from fixed lists; at most city.edits_per_minute changes a
--   minute. A building somebody owns or lives in, or that a business, a lease or an auction is on, is never deleted:
--   the edit is refused, unless it says where its owner goes ({move_to: <lot id>}): then the property (its id, owner,
--   upgrades and all) takes over that lot's place, and the lot is the one removed. Its kind cannot change while owned,
--   and it can be moved or turned but not resized (its value goes by its size). A place with players' accounts, loans
--   or cards at it cannot be removed.
-- * Every change is a list of row images (city_edits.changes: table, row before, row after), so undo and redo are the
--   same code run backwards or forwards, with the same checks (an undo that would delete a building bought since is
--   refused). Each change is in admin_audit too.
-- * Live: each change drops a "map.tile" event for every zoom-16 piece it touched; every open map fetches those pieces
--   again (the event the map loader always sent), so all players see it within a moment.

INSERT INTO settings (key, value) VALUES
    ('city.edits_per_minute', '60'),
    ('city.max_vertices', '400'),
    ('city.min_building_m2', '12'),
    ('city.max_building_m2', '40000'),
    ('city.max_area_m2', '1500000'),
    ('city.max_road_m', '5000'),
    ('city.snap_m', '2.5'),                   -- road ends this close to a road join it
    ('city.resize_tolerance', '0.02')         -- an owned building may be moved and turned, its area kept within this share
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS city_edits (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id),
    at         timestamptz NOT NULL DEFAULT now(),
    op         text NOT NULL,
    summary    text NOT NULL,
    changes    jsonb NOT NULL,             -- [{"t": table, "b": row before or null, "a": row after or null}, ...]
    bbox       geometry(Polygon, 4326),
    undone_at  timestamptz
);
CREATE INDEX IF NOT EXISTS city_edits_player ON city_edits (player_id, id DESC);
ALTER TABLE city_edits ENABLE ROW LEVEL SECURITY;

-- ---- checks

CREATE OR REPLACE FUNCTION city_need_editor(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF player IS NULL OR player <= 0 OR NOT coalesce(staff_can(player, 'map.edit'), false) THEN
        PERFORM api_fail(403, 'only the game''s owner and admins can edit the map');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM city_state) THEN
        PERFORM api_fail(409, 'there is no city to edit (tools/city/load.sh)');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION city_rate(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
    INSERT INTO rate_limits AS r (key, window_start, hits) VALUES ('cityedit:' || player, date_trunc('minute', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1 RETURNING r.hits INTO n;
    IF n > setting_num('city.edits_per_minute', 60) THEN
        PERFORM api_fail(429, 'too many map changes at once; wait a minute');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION city_name_ok(t text) RETURNS text
LANGUAGE plpgsql AS $$
BEGIN
    t := nullif(btrim(regexp_replace(coalesce(t, ''), '\s+', ' ', 'g')), '');
    IF t IS NOT NULL AND (length(t) > 60 OR t ~ '[<>{}\\]') THEN
        PERFORM api_fail(400, 'a name is at most 60 letters, without <, >, { or }');
    END IF;
    RETURN t;
END $$;

-- A flat [lon, lat, ...] list checked: numbers, at most city.max_vertices points, every point in the city.
CREATE OR REPLACE FUNCTION city_points_ok(pts jsonb, min_points integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE b geometry := city_bounds(); n integer; i integer; x double precision; y double precision;
BEGIN
    IF jsonb_typeof(pts) <> 'array' OR jsonb_array_length(pts) % 2 <> 0 THEN
        PERFORM api_fail(400, 'points are [lon, lat, lon, lat, ...]');
    END IF;
    n := jsonb_array_length(pts) / 2;
    IF n < min_points THEN PERFORM api_fail(400, 'at least ' || min_points || ' points'); END IF;
    IF n > setting_num('city.max_vertices', 400) THEN PERFORM api_fail(400, 'too many points (at most ' || setting_num('city.max_vertices', 400) || ')'); END IF;
    FOR i IN 0 .. n - 1 LOOP
        IF jsonb_typeof(pts->(2 * i)) <> 'number' OR jsonb_typeof(pts->(2 * i + 1)) <> 'number' THEN
            PERFORM api_fail(400, 'points must be numbers');
        END IF;
        x := (pts->>(2 * i))::double precision; y := (pts->>(2 * i + 1))::double precision;
        IF NOT ST_Covers(b, ST_SetSRID(ST_MakePoint(x, y), 4326)) THEN
            PERFORM api_fail(400, 'that goes outside the city');
        END IF;
    END LOOP;
END $$;

-- A polygon from one ring (or [ring, hole, ...]), checked: valid, not empty, at most max_m2.
CREATE OR REPLACE FUNCTION city_shape_ok(rings jsonb, min_m2 double precision, max_m2 double precision) RETURNS geometry
LANGUAGE plpgsql AS $$
DECLARE g geometry; a double precision; i integer;
BEGIN
    IF jsonb_typeof(rings) <> 'array' OR jsonb_array_length(rings) = 0 THEN PERFORM api_fail(400, 'a shape is needed'); END IF;
    IF jsonb_typeof(rings->0) = 'number' THEN rings := jsonb_build_array(rings); END IF;
    IF jsonb_array_length(rings) > 20 THEN PERFORM api_fail(400, 'too many holes'); END IF;
    FOR i IN 0 .. jsonb_array_length(rings) - 1 LOOP
        PERFORM city_points_ok(rings->i, 3);
    END LOOP;
    g := city_polygon(rings);
    IF g IS NULL THEN PERFORM api_fail(400, 'that shape has no inside'); END IF;
    IF ST_NumGeometries(g) > 1 THEN PERFORM api_fail(400, 'the outline crosses itself'); END IF;
    a := ST_Area(g::geography);
    IF a < min_m2 THEN PERFORM api_fail(400, 'too small (at least ' || round(min_m2::numeric) || ' m²)'); END IF;
    IF a > max_m2 THEN PERFORM api_fail(400, 'too big (at most ' || round(max_m2::numeric) || ' m²)'); END IF;
    RETURN g;
END $$;

CREATE OR REPLACE FUNCTION city_venue_held(vid bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (SELECT 1 FROM bank_accounts WHERE venue_id = vid) OR EXISTS (SELECT 1 FROM loans WHERE venue_id = vid)
                  OR EXISTS (SELECT 1 FROM savings_accounts WHERE venue_id = vid) OR EXISTS (SELECT 1 FROM credit_cards WHERE venue_id = vid)
                  OR EXISTS (SELECT 1 FROM overdrafts WHERE venue_id = vid) OR EXISTS (SELECT 1 FROM insurance_policies WHERE insurer_venue_id = vid)
                THEN 'players have accounts, loans or cards there' END
$$;

-- Whether a property may not be removed: owned, lived in, or something of a player's is on it.
CREATE OR REPLACE FUNCTION city_property_held(pid bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN EXISTS (SELECT 1 FROM properties WHERE id = pid AND (owner_player_id IS NOT NULL OR owner_family_id IS NOT NULL)) THEN 'a player owns it'
        WHEN EXISTS (SELECT 1 FROM rentals WHERE property_id = pid AND ended_at IS NULL) THEN 'a player lives there'
        WHEN EXISTS (SELECT 1 FROM businesses WHERE property_id = pid) THEN 'a business is there'
        WHEN EXISTS (SELECT 1 FROM player_empire WHERE hq_property = pid) THEN 'it is a player''s headquarters'
        WHEN EXISTS (SELECT 1 FROM property_leases WHERE property_id = pid) THEN 'it is leased'
        WHEN EXISTS (SELECT 1 FROM property_auctions WHERE property_id = pid) THEN 'it is up for auction'
        WHEN EXISTS (SELECT 1 FROM jobs WHERE property_id = pid AND status = 'working') THEN 'somebody is working there now'
        WHEN EXISTS (SELECT 1 FROM venues v WHERE v.property_id = pid AND city_venue_held(v.id) IS NOT NULL) THEN 'players have accounts at the place there'
        END
$$;

-- ---- row images: what a change is made of, applied forwards or backwards

-- The columns a change may write, per table (ids and everything players own on a property are never written here).
CREATE OR REPLACE FUNCTION city_columns(t text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE t
        WHEN 'roads' THEN ARRAY['name', 'kind', 'geom', 'oneway']
        WHEN 'areas' THEN ARRAY['kind', 'name', 'geom', 'area_m2']
        WHEN 'properties' THEN ARRAY['osm_type', 'osm_id', 'region_id', 'category', 'street', 'housenumber', 'footprint', 'centroid', 'area_m2', 'levels',
                                     'block_key', 'hood_key', 'district_key', 'for_sale']
        WHEN 'venues' THEN ARRAY['kind', 'property_id', 'name', 'place', 'tile']
        WHEN 'city_pois' THEN ARRAY['kind', 'name', 'geom', 'data']
        WHEN 'city_districts' THEN ARRAY['name', 'kind', 'geom']
        WHEN 'places' THEN ARRAY['name', 'kind', 'location']
        WHEN 'world_places' THEN ARRAY['lon', 'lat'] END
$$;

-- The row image of t's row `id` (null when there is none).
CREATE OR REPLACE FUNCTION city_row(t text, id bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
#variable_conflict use_variable
DECLARE r jsonb;
BEGIN
    IF city_columns(t) IS NULL THEN RAISE EXCEPTION 'no table %', t; END IF;
    EXECUTE format('SELECT to_jsonb(x) FROM %I x WHERE x.id = $1', t) INTO r USING id;
    RETURN r;
END $$;

-- Makes t's row look like `want` (null: remove it), from what it is now. A property being removed must not be held.
CREATE OR REPLACE FUNCTION city_put(t text, id bigint, want jsonb) RETURNS void
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE cols text[] := city_columns(t); held text; sets text;
BEGIN
    IF want IS NULL THEN
        IF t = 'properties' THEN
            held := city_property_held(id);
            IF held IS NOT NULL THEN PERFORM api_fail(409, 'that building cannot be removed: ' || held); END IF;
            DELETE FROM venues WHERE property_id = id;
            DELETE FROM jobs WHERE property_id = id;
            UPDATE trips SET to_property_id = NULL WHERE to_property_id = id;
            UPDATE players SET home_property_id = NULL WHERE home_property_id = id;
            DELETE FROM rentals WHERE property_id = id;
            DELETE FROM property_decor WHERE property_id = id;
        ELSIF t = 'venues' THEN
            held := city_venue_held(id);
            IF held IS NOT NULL THEN PERFORM api_fail(409, 'that place cannot be removed: ' || held); END IF;
        END IF;
        EXECUTE format('DELETE FROM %I WHERE id = $1', t) USING id;
        RETURN;
    END IF;
    IF city_row(t, id) IS NULL THEN
        -- (only the columns the image has: a new row gets the table's defaults for the rest)
        SELECT string_agg(format('%I', a.attname), ', ') INTO sets FROM pg_attribute a
        WHERE a.attrelid = t::regclass AND a.attnum > 0 AND NOT a.attisdropped AND want ? a.attname;
        EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_record(NULL::%I, $1)', t, sets, sets, t) USING want;
    ELSE
        SELECT string_agg(format('%I = r.%I', c, c), ', ') INTO sets FROM unnest(cols) c;
        EXECUTE format('UPDATE %I x SET %s FROM jsonb_populate_record(NULL::%I, $1) r WHERE x.id = $2', t, sets, t) USING want, id;
    END IF;
END $$;

-- Applies a list of changes forwards (each row to its "a") or backwards (to its "b", in reverse order), checking that
-- each row is still as the change left it (or as it found it) where it matters: a property bought since is refused.
CREATE OR REPLACE FUNCTION city_apply(changes jsonb, forwards boolean) RETURNS geometry
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE ch jsonb; i integer; n integer := jsonb_array_length(changes); t text; id bigint; want jsonb; box geometry; g geometry;
BEGIN
    FOR k IN 0 .. n - 1 LOOP
        i := CASE WHEN forwards THEN k ELSE n - 1 - k END;
        ch := changes->i;
        t := ch->>'t';
        id := coalesce((ch->'a'->>'id')::bigint, (ch->'b'->>'id')::bigint);
        want := CASE WHEN forwards THEN ch->'a' ELSE ch->'b' END;
        IF t = 'properties' AND want IS NOT NULL AND jsonb_typeof(want) = 'object' THEN
            -- never undo or redo over a building's sale: owner and kind must be as they were when the change was made
            IF EXISTS (SELECT 1 FROM properties p WHERE p.id = id AND p.owner_player_id IS NOT NULL
                       AND (want->>'category') IS DISTINCT FROM p.category) THEN
                PERFORM api_fail(409, 'a player owns that building now: its kind cannot change');
            END IF;
        END IF;
        PERFORM city_put(t, id, CASE WHEN jsonb_typeof(want) = 'object' THEN want END);
        FOR g IN SELECT x FROM (VALUES (city_geom_of(t, ch->'a')), (city_geom_of(t, ch->'b'))) v(x) WHERE x IS NOT NULL LOOP
            box := CASE WHEN box IS NULL THEN ST_Envelope(g) ELSE ST_Envelope(ST_Collect(box, g)) END;
        END LOOP;
    END LOOP;
    RETURN box;
END $$;

CREATE OR REPLACE FUNCTION city_geom_of(t text, r jsonb) RETURNS geometry
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN r IS NULL OR jsonb_typeof(r) <> 'object' THEN NULL
                ELSE ST_SetSRID(ST_GeomFromGeoJSON(CASE t WHEN 'properties' THEN r->'footprint' WHEN 'venues' THEN r->'place'
                    WHEN 'places' THEN r->'location' WHEN 'world_places' THEN jsonb_build_object('type', 'Point', 'coordinates', jsonb_build_array(r->'lon', r->'lat'))
                    ELSE r->'geom' END), 4326) END
$$;

-- Every open map fetches the zoom-16 pieces under `box` again (at most 40 events; a bigger box: its corners' pieces and
-- a zoom-14 one over its middle, which the page treats the same).
CREATE OR REPLACE FUNCTION city_touch(box geometry) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE x0 integer; x1 integer; y0 integer; y1 integer; z integer := 16; n integer := 0;
BEGIN
    IF box IS NULL THEN RETURN 0; END IF;
    box := ST_Expand(box, 0.0004);
    LOOP
        x0 := (place_tile_xy(ST_SetSRID(ST_MakePoint(ST_XMin(box), ST_YMax(box)), 4326), z))[1];
        y0 := (place_tile_xy(ST_SetSRID(ST_MakePoint(ST_XMin(box), ST_YMax(box)), 4326), z))[2];
        x1 := (place_tile_xy(ST_SetSRID(ST_MakePoint(ST_XMax(box), ST_YMin(box)), 4326), z))[1];
        y1 := (place_tile_xy(ST_SetSRID(ST_MakePoint(ST_XMax(box), ST_YMin(box)), 4326), z))[2];
        EXIT WHEN (x1 - x0 + 1) * (y1 - y0 + 1) <= 40 OR z <= 10;
        z := z - 1;
    END LOOP;
    INSERT INTO events (region_id, player_id, kind, payload)
    SELECT NULL, NULL, 'map.tile', jsonb_build_object('z', z, 'x', x, 'y', y)
    FROM generate_series(x0, x1) x, generate_series(y0, y1) y;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END $$;

-- Records a change made of `changes` (already applied), tells every map, writes the audit. The change's id and box.
CREATE OR REPLACE FUNCTION city_commit(player bigint, op text, summary text, changes jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE box geometry; g geometry; ch jsonb; eid bigint;
BEGIN
    FOR ch IN SELECT * FROM jsonb_array_elements(changes) LOOP
        FOR g IN SELECT x FROM (VALUES (city_geom_of(ch->>'t', ch->'a')), (city_geom_of(ch->>'t', ch->'b'))) v(x) WHERE x IS NOT NULL LOOP
            box := CASE WHEN box IS NULL THEN ST_Envelope(g) ELSE ST_Envelope(ST_Collect(box, g)) END;
        END LOOP;
    END LOOP;
    -- a new change ends the redo trail
    DELETE FROM city_edits WHERE player_id = player AND undone_at IS NOT NULL;
    INSERT INTO city_edits (player_id, op, summary, changes, bbox) VALUES (player, op, summary, changes,
        CASE WHEN box IS NULL THEN NULL WHEN ST_GeometryType(box) = 'ST_Polygon' THEN box ELSE ST_Envelope(ST_Expand(box, 0.00001)) END)
    RETURNING id INTO eid;
    INSERT INTO admin_audit (admin_id, action, target, detail) VALUES (player, 'map.' || op, summary, jsonb_build_object('edit', eid));
    PERFORM city_touch(box);
    RETURN jsonb_build_object('edit', eid, 'op', op, 'summary', summary,
        'bbox', CASE WHEN box IS NULL THEN NULL ELSE jsonb_build_array(ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)) END,
        'changes', (SELECT jsonb_agg(jsonb_build_object('t', c->>'t', 'id', coalesce(c->'a'->>'id', c->'b'->>'id'),
            'was', CASE WHEN c->'b' IS NULL OR jsonb_typeof(c->'b') = 'null' THEN 'added' WHEN c->'a' IS NULL OR jsonb_typeof(c->'a') = 'null' THEN 'removed' ELSE 'changed' END))
            FROM jsonb_array_elements(changes) c));
END $$;

-- ---- roads join the network where they meet

-- The road line `g` (a new or changed road `self`) with its ends snapped onto roads within city.snap_m, and a vertex
-- wherever it crosses or touches another road; the other roads get the same vertex (their changes appended to `out`).
CREATE OR REPLACE FUNCTION city_join_road(g geometry, self bigint, kind text, INOUT out_changes jsonb, OUT joined geometry)
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE r record; e geometry; p geometry; snap double precision := setting_num('city.snap_m', 2.5) / 90000.0; before jsonb; pts geometry;
BEGIN
    -- ends: onto the nearest road (or its vertex) within the snap distance
    FOREACH e IN ARRAY ARRAY[ST_StartPoint(g), ST_EndPoint(g)] LOOP
        SELECT ST_ClosestPoint(x.geom, e) INTO p FROM roads x
        WHERE x.region_id = city_region() AND x.id IS DISTINCT FROM self AND x.geom && ST_Expand(e, snap)
          AND ST_Distance(x.geom::geography, e::geography) <= setting_num('city.snap_m', 2.5)
        ORDER BY x.geom <-> e LIMIT 1;
        IF p IS NOT NULL THEN
            SELECT coalesce((SELECT v.geom FROM roads x, ST_DumpPoints(x.geom) v
                             WHERE x.region_id = city_region() AND x.id IS DISTINCT FROM self AND x.geom && ST_Expand(p, snap)
                               AND ST_Distance(v.geom::geography, p::geography) <= setting_num('city.snap_m', 2.5)
                             ORDER BY v.geom <-> p LIMIT 1), p) INTO p;
            IF ST_Equals(e, ST_StartPoint(g)) THEN g := ST_SetPoint(g, 0, p); ELSE g := ST_SetPoint(g, ST_NPoints(g) - 1, p); END IF;
        END IF;
    END LOOP;
    -- crossings: a vertex in both (not between the expressway and other roads: those pass over or under)
    FOR r IN SELECT x.* FROM roads x WHERE x.region_id = city_region() AND x.id IS DISTINCT FROM self AND x.geom && g
             AND ST_Intersects(x.geom, g) AND ((x.kind = 'motorway') = (kind = 'motorway') OR ST_Touches(x.geom, g)) LOOP
        pts := ST_CollectionExtract(ST_Intersection(r.geom, g), 1);
        IF pts IS NULL OR ST_IsEmpty(pts) THEN CONTINUE; END IF;
        g := ST_Snap(g, pts, 1e-9);
        IF NOT EXISTS (SELECT 1 FROM ST_DumpPoints(pts) q WHERE NOT EXISTS (SELECT 1 FROM ST_DumpPoints(r.geom) v WHERE ST_DWithin(v.geom, q.geom, 1e-9))) THEN
            CONTINUE;   -- the other road has these vertices already
        END IF;
        before := city_row('roads', r.id);
        UPDATE roads SET geom = ST_Snap(geom, pts, 1e-9) WHERE id = r.id;
        out_changes := out_changes || jsonb_build_array(jsonb_build_object('t', 'roads', 'b', before, 'a', city_row('roads', r.id)));
    END LOOP;
    joined := g;
END $$;

-- ---- the editor's calls

CREATE OR REPLACE FUNCTION city_features(body jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE b geometry; w double precision; s double precision; e double precision; n double precision;
BEGIN
    BEGIN
        w := (body->'bbox'->>0)::double precision; s := (body->'bbox'->>1)::double precision;
        e := (body->'bbox'->>2)::double precision; n := (body->'bbox'->>3)::double precision;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'bbox is [west, south, east, north]');
    END;
    IF w IS NULL OR e - w <= 0 OR n - s <= 0 OR e - w > 0.03 OR n - s > 0.03 THEN
        PERFORM api_fail(400, 'zoom in to edit (a box at most 0.03° across)');
    END IF;
    b := ST_MakeEnvelope(w, s, e, n, 4326);
    RETURN jsonb_build_object(
        'roads', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'oneway', r.oneway,
            'pts', jsonb_path_query_array(ST_AsGeoJSON(r.geom, 7)::jsonb -> 'coordinates', '$[*][*]'))), '[]')
            FROM roads r WHERE r.region_id = city_region() AND r.geom && b),
        'areas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'name', a.name, 'm2', round(a.area_m2),
            'rings', (SELECT jsonb_agg(jsonb_path_query_array(rr, '$[*][*]')) FROM jsonb_array_elements(ST_AsGeoJSON(ST_GeometryN(a.geom, 1), 7)::jsonb -> 'coordinates') rr))
            ORDER BY a.area_m2 DESC), '[]')
            FROM areas a WHERE a.region_id = city_region() AND a.geom && b AND a.area_m2 < setting_num('city.max_area_m2', 1500000) * 4),
        'buildings', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'category', p.category, 'levels', p.levels, 'forSale', p.for_sale,
            'street', p.street, 'number', p.housenumber, 'owned', p.owner_player_id IS NOT NULL, 'held', city_property_held(p.id),
            'm2', round(p.area_m2),
            'ring', jsonb_path_query_array(ST_AsGeoJSON(ST_ExteriorRing(ST_GeometryN(p.footprint, 1)), 7)::jsonb -> 'coordinates', '$[*][*]'))), '[]')
            FROM properties p WHERE p.region_id = city_region() AND p.footprint && b),
        'places', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'name', v.name, 'building', v.property_id,
            'lon', ST_X(v.place), 'lat', ST_Y(v.place), 'held', city_venue_held(v.id))), '[]')
            FROM venues v JOIN properties p ON p.id = v.property_id WHERE p.region_id = city_region() AND v.place && b),
        'pois', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'name', q.name, 'lon', ST_X(q.geom), 'lat', ST_Y(q.geom), 'data', q.data)), '[]')
            FROM city_pois q WHERE q.geom && b),
        'districts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
            'rings', (SELECT jsonb_agg(jsonb_path_query_array(rr, '$[*][*]')) FROM jsonb_array_elements(ST_AsGeoJSON(ST_GeometryN(d.geom, 1), 7)::jsonb -> 'coordinates') rr))), '[]')
            FROM city_districts d WHERE d.geom && b),
        'kinds', jsonb_build_object(
            'roads', jsonb_build_array('motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'pedestrian', 'living_street', 'unclassified'),
            'areas', jsonb_build_array('park', 'water', 'pedestrian', 'parking', 'grass', 'wood', 'sand', 'cemetery', 'residential', 'commercial', 'retail', 'industrial'),
            'buildings', (SELECT jsonb_agg(code ORDER BY min_level, code) FROM categories),
            'places', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'colour', colour) ORDER BY ord) FROM venue_kinds)));
END $$;

-- A property's place fields from a footprint (centre, territory keys, area).
CREATE OR REPLACE FUNCTION city_building_row(base jsonb, g geometry) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT base || jsonb_build_object('footprint', ST_AsGeoJSON(g)::jsonb, 'centroid', ST_AsGeoJSON(c)::jsonb, 'area_m2', ST_Area(g::geography),
        'block_key', city_tile_key(c, 17), 'hood_key', city_tile_key(c, 15), 'district_key', city_tile_key(c, 13))
    FROM ST_PointOnSurface(g) c
$$;

-- One change ({op, ...}): see the top for the ops. Builds the list of row images, applies it, records it.
CREATE OR REPLACE FUNCTION city_edit(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE
    op text := body->>'op'; r integer := city_region(); id bigint; g geometry; before jsonb; after jsonb; changes jsonb := '[]';
    k text; nm text; row_ jsonb; held text; q properties%ROWTYPE; p properties%ROWTYPE; summary text; j geometry; v venues%ROWTYPE;
BEGIN
    PERFORM city_rate(player);
    IF op IN ('road.add', 'road.update') THEN
        id := CASE WHEN op = 'road.update' THEN (body->>'id')::bigint END;
        before := CASE WHEN id IS NULL THEN NULL ELSE city_row('roads', id) END;
        IF op = 'road.update' AND (before IS NULL OR (before->>'region_id')::integer <> r) THEN PERFORM api_fail(404, 'no such road'); END IF;
        k := coalesce(body->>'kind', before->>'kind', 'residential');
        IF k NOT IN ('motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'pedestrian', 'living_street', 'unclassified') THEN
            PERFORM api_fail(400, 'no such road kind');
        END IF;
        nm := CASE WHEN body ? 'name' THEN city_name_ok(body->>'name') ELSE before->>'name' END;
        IF body ? 'pts' THEN
            PERFORM city_points_ok(body->'pts', 2);
            g := city_line(body->'pts');
            IF ST_Length(g::geography) > setting_num('city.max_road_m', 5000) THEN PERFORM api_fail(400, 'too long (at most ' || setting_num('city.max_road_m', 5000) || ' m)'); END IF;
            IF ST_Length(g::geography) < 3 THEN PERFORM api_fail(400, 'too short'); END IF;
            IF NOT ST_IsSimple(g) THEN PERFORM api_fail(400, 'a road may not cross itself'); END IF;
            SELECT x.out_changes, x.joined INTO changes, g FROM city_join_road(g, id, k, '[]'::jsonb) x;
        ELSE
            g := ST_SetSRID(ST_GeomFromGeoJSON(before->'geom'), 4326);
        END IF;
        IF id IS NULL THEN
            id := nextval('roads_id_seq');
            after := jsonb_build_object('id', id, 'osm_id', -nextval('city_feature_seq'), 'region_id', r);
        ELSE
            after := before;
        END IF;
        after := after || jsonb_build_object('kind', k, 'name', nm, 'geom', ST_AsGeoJSON(g)::jsonb,
            'oneway', CASE WHEN body ? 'oneway' THEN greatest(-1, least(1, coalesce((body->>'oneway')::integer, 0))) ELSE coalesce((before->>'oneway')::integer, 0) END);
        PERFORM city_put('roads', id, after);
        changes := changes || jsonb_build_array(jsonb_build_object('t', 'roads', 'b', before, 'a', city_row('roads', id)));
        summary := CASE WHEN before IS NULL THEN 'added' ELSE 'changed' END || ' road ' || coalesce(nm, k);
    ELSIF op = 'road.delete' THEN
        id := (body->>'id')::bigint;
        before := city_row('roads', id);
        IF before IS NULL OR (before->>'region_id')::integer <> r THEN PERFORM api_fail(404, 'no such road'); END IF;
        PERFORM city_put('roads', id, NULL);
        changes := jsonb_build_array(jsonb_build_object('t', 'roads', 'b', before, 'a', NULL));
        summary := 'removed road ' || coalesce(before->>'name', before->>'kind');

    ELSIF op IN ('building.add', 'building.update') THEN
        id := CASE WHEN op = 'building.update' THEN (body->>'id')::bigint END;
        before := CASE WHEN id IS NULL THEN NULL ELSE city_row('properties', id) END;
        IF op = 'building.update' AND (before IS NULL OR (before->>'region_id')::integer <> r) THEN PERFORM api_fail(404, 'no such building'); END IF;
        k := coalesce(body->>'category', before->>'category', 'house');
        IF NOT EXISTS (SELECT 1 FROM categories WHERE code = k) THEN PERFORM api_fail(400, 'no such kind of building'); END IF;
        held := CASE WHEN id IS NULL THEN NULL ELSE city_property_held(id) END;
        IF held IS NOT NULL AND k <> before->>'category' THEN PERFORM api_fail(409, 'its kind cannot change: ' || held); END IF;
        IF held IS NOT NULL AND body ? 'levels' AND (body->>'levels')::integer IS DISTINCT FROM (before->>'levels')::integer THEN
            PERFORM api_fail(409, 'its levels cannot change: ' || held);
        END IF;
        IF held IS NOT NULL AND body ? 'forSale' AND NOT coalesce((body->>'forSale')::boolean, true) THEN
            PERFORM api_fail(409, 'it stays a property: ' || held);
        END IF;
        IF body ? 'ring' THEN
            g := city_shape_ok(body->'ring', setting_num('city.min_building_m2', 12), setting_num('city.max_building_m2', 40000));
            IF EXISTS (SELECT 1 FROM properties o WHERE o.region_id = r AND o.id IS DISTINCT FROM id AND o.footprint && g
                       AND ST_Area(ST_Intersection(o.footprint, g)::geography) > 0.5) THEN
                PERFORM api_fail(409, 'that is on top of another building');
            END IF;
            IF EXISTS (SELECT 1 FROM roads o WHERE o.region_id = r AND o.geom && g AND ST_Intersects(o.geom, g) AND o.kind <> 'pedestrian') THEN
                PERFORM api_fail(409, 'that is on a road');
            END IF;
            IF held IS NOT NULL AND abs(ST_Area(g::geography) / greatest((before->>'area_m2')::double precision, 1) - 1) > setting_num('city.resize_tolerance', 0.02) THEN
                PERFORM api_fail(409, 'it can be moved or turned, not resized: ' || held);
            END IF;
        ELSIF id IS NULL THEN
            PERFORM api_fail(400, 'a building needs an outline');
        ELSE
            g := ST_SetSRID(ST_GeomFromGeoJSON(before->'footprint'), 4326);
        END IF;
        IF id IS NULL THEN
            id := nextval('properties_id_seq');
            after := jsonb_build_object('id', id, 'osm_type', 'c', 'osm_id', nextval('city_feature_seq'), 'region_id', r, 'name', NULL,
                'owner_player_id', NULL, 'security', 0, 'condition', 100, 'upgrade_level', 0, 'income_carry', 0, 'version', 0, 'imported_at', now());
        ELSE
            after := before;
        END IF;
        after := city_building_row(after, g) || jsonb_build_object('category', k,
            'levels', greatest(1, least(80, coalesce((body->>'levels')::integer, (before->>'levels')::integer, 1))),
            'for_sale', coalesce((body->>'forSale')::boolean, (before->>'for_sale')::boolean, true),
            'street', CASE WHEN body ? 'street' THEN city_name_ok(body->>'street') ELSE before->>'street' END,
            'housenumber', CASE WHEN body ? 'number' THEN left(nullif(btrim(body->>'number'), ''), 8) ELSE before->>'housenumber' END);
        IF held IS NOT NULL THEN after := after || jsonb_build_object('area_m2', before->'area_m2'); END IF;   -- (its value stays)
        PERFORM city_put('properties', id, after);
        changes := jsonb_build_array(jsonb_build_object('t', 'properties', 'b', before, 'a', city_row('properties', id)));
        summary := CASE WHEN before IS NULL THEN 'added' ELSE 'changed' END || ' ' || k || ' P-' || id;
    ELSIF op = 'building.delete' THEN
        id := (body->>'id')::bigint;
        SELECT * INTO p FROM properties WHERE properties.id = id AND region_id = r;
        IF p.id IS NULL THEN PERFORM api_fail(404, 'no such building'); END IF;
        held := city_property_held(id);
        IF held IS NOT NULL AND body ? 'move_to' THEN
            -- its owner moves to another lot: the property takes over that lot's place, and that lot is what goes
            SELECT * INTO q FROM properties WHERE properties.id = (body->>'move_to')::bigint AND region_id = r;
            IF q.id IS NULL OR q.id = p.id THEN PERFORM api_fail(404, 'no such lot to move to'); END IF;
            IF city_property_held(q.id) IS NOT NULL THEN PERFORM api_fail(409, 'that lot is taken: ' || city_property_held(q.id)); END IF;
            before := to_jsonb(q);
            changes := jsonb_build_array(jsonb_build_object('t', 'properties', 'b', before, 'a', NULL));
            PERFORM city_put('properties', q.id, NULL);
            before := to_jsonb(p);
            after := before || jsonb_build_object('footprint', ST_AsGeoJSON(q.footprint)::jsonb, 'centroid', ST_AsGeoJSON(q.centroid)::jsonb,
                'street', q.street, 'housenumber', q.housenumber, 'osm_id', q.osm_id, 'block_key', q.block_key, 'hood_key', q.hood_key, 'district_key', q.district_key);
            PERFORM city_put('properties', p.id, after);
            changes := changes || jsonb_build_array(jsonb_build_object('t', 'properties', 'b', before, 'a', city_row('properties', p.id)));
            UPDATE players pl SET loc = door_of(p.id) WHERE pl.home_property_id = p.id AND ST_DWithin(pl.loc, p.centroid, 0.002);
            summary := 'removed P-' || p.id || '''s building; its owner moved to lot P-' || q.id || '''s place';
        ELSIF held IS NOT NULL THEN
            PERFORM api_fail(409, 'that building cannot be removed: ' || held || ' (move its owner to another lot first)');
        ELSE
            before := to_jsonb(p);
            PERFORM city_put('properties', id, NULL);
            changes := jsonb_build_array(jsonb_build_object('t', 'properties', 'b', before, 'a', NULL));
            summary := 'removed ' || p.category || ' P-' || id;
        END IF;

    ELSIF op IN ('area.add', 'area.update') THEN
        id := CASE WHEN op = 'area.update' THEN (body->>'id')::bigint END;
        before := CASE WHEN id IS NULL THEN NULL ELSE city_row('areas', id) END;
        IF op = 'area.update' AND (before IS NULL OR (before->>'region_id')::integer <> r) THEN PERFORM api_fail(404, 'no such area'); END IF;
        k := coalesce(body->>'kind', before->>'kind', 'park');
        IF k NOT IN ('park', 'water', 'pedestrian', 'parking', 'grass', 'wood', 'sand', 'cemetery', 'residential', 'commercial', 'retail', 'industrial') THEN
            PERFORM api_fail(400, 'no such kind of area');
        END IF;
        g := CASE WHEN body ? 'rings' THEN city_shape_ok(body->'rings', 4, setting_num('city.max_area_m2', 1500000))
                  WHEN id IS NULL THEN NULL ELSE ST_SetSRID(ST_GeomFromGeoJSON(before->'geom'), 4326) END;
        IF g IS NULL THEN PERFORM api_fail(400, 'an area needs an outline'); END IF;
        IF id IS NULL THEN
            id := nextval('areas_id_seq');
            after := jsonb_build_object('id', id, 'osm_type', 'c', 'osm_id', nextval('city_feature_seq'), 'region_id', r);
        ELSE
            after := before;
        END IF;
        after := after || jsonb_build_object('kind', k, 'name', CASE WHEN body ? 'name' THEN city_name_ok(body->>'name') ELSE before->>'name' END,
            'geom', ST_AsGeoJSON(g)::jsonb, 'area_m2', ST_Area(g::geography));
        PERFORM city_put('areas', id, after);
        changes := jsonb_build_array(jsonb_build_object('t', 'areas', 'b', before, 'a', city_row('areas', id)));
        summary := CASE WHEN before IS NULL THEN 'added' ELSE 'changed' END || ' ' || k || coalesce(' ' || (after->>'name'), '');
    ELSIF op = 'area.delete' THEN
        id := (body->>'id')::bigint;
        before := city_row('areas', id);
        IF before IS NULL OR (before->>'region_id')::integer <> r THEN PERFORM api_fail(404, 'no such area'); END IF;
        PERFORM city_put('areas', id, NULL);
        changes := jsonb_build_array(jsonb_build_object('t', 'areas', 'b', before, 'a', NULL));
        summary := 'removed ' || (before->>'kind');

    ELSIF op = 'place.add' THEN
        k := body->>'kind';
        g := ST_SetSRID(ST_MakePoint((body->>'lon')::double precision, (body->>'lat')::double precision), 4326);
        IF g IS NULL OR NOT ST_Covers(city_bounds(), g) THEN PERFORM api_fail(400, 'put it inside the city'); END IF;
        nm := city_name_ok(body->>'name');
        IF k IN ('raid', 'spawn') THEN
            IF k = 'spawn' THEN
                SELECT * INTO before FROM (SELECT to_jsonb(x) FROM city_pois x WHERE x.kind = 'spawn' LIMIT 1) z;
                IF before IS NULL THEN PERFORM api_fail(409, 'the city has no start point'); END IF;
                id := (before->>'id')::bigint;
                after := before || jsonb_build_object('geom', ST_AsGeoJSON(g)::jsonb);
                PERFORM city_put('city_pois', id, after);
                changes := jsonb_build_array(jsonb_build_object('t', 'city_pois', 'b', before, 'a', city_row('city_pois', id)));
                before := city_row('world_places', (SELECT w.id FROM world_places w WHERE w.name_ascii LIKE 'city:%' LIMIT 1));
                IF before IS NOT NULL THEN
                    PERFORM city_put('world_places', (before->>'id')::bigint, before || jsonb_build_object('lon', ST_X(g), 'lat', ST_Y(g)));
                    changes := changes || jsonb_build_array(jsonb_build_object('t', 'world_places', 'b', before, 'a', city_row('world_places', (before->>'id')::bigint)));
                END IF;
                summary := 'moved the start point';
            ELSE
                IF nm IS NULL THEN PERFORM api_fail(400, 'a raid zone needs a name'); END IF;
                id := nextval('city_pois_id_seq');
                after := jsonb_build_object('id', id, 'kind', 'raid', 'name', nm, 'geom', ST_AsGeoJSON(g)::jsonb, 'created_at', now(),
                    'data', jsonb_build_object('radius', greatest(120, least(600, coalesce((body->>'radius')::integer, 260))),
                        'rarity', CASE WHEN body->>'rarity' IN ('common', 'uncommon', 'rare', 'legendary') THEN body->>'rarity' ELSE 'common' END,
                        'danger', greatest(1, least(3, coalesce((body->>'danger')::integer, 1)))));
                PERFORM city_put('city_pois', id, after);
                changes := jsonb_build_array(jsonb_build_object('t', 'city_pois', 'b', NULL, 'a', city_row('city_pois', id)));
                summary := 'added raid zone ' || nm;
            END IF;
        ELSE
            IF NOT EXISTS (SELECT 1 FROM venue_kinds WHERE code = k) THEN PERFORM api_fail(400, 'no such kind of place'); END IF;
            SELECT * INTO p FROM properties x WHERE x.region_id = r AND x.footprint && ST_Expand(g, 0.0002)
            ORDER BY ST_Distance(x.footprint, g) LIMIT 1;
            IF p.id IS NULL OR ST_Distance(p.footprint::geography, g::geography) > 8 THEN PERFORM api_fail(400, 'put a place on a building'); END IF;
            IF p.owner_player_id IS NOT NULL THEN PERFORM api_fail(409, 'that building is a player''s'); END IF;
            before := (SELECT to_jsonb(x) FROM venues x WHERE x.property_id = p.id);
            IF before IS NOT NULL AND city_venue_held((before->>'id')::bigint) IS NOT NULL THEN
                PERFORM api_fail(409, 'there is a place there already: ' || city_venue_held((before->>'id')::bigint));
            END IF;
            IF before IS NOT NULL THEN
                PERFORM city_put('venues', (before->>'id')::bigint, NULL);
                changes := jsonb_build_array(jsonb_build_object('t', 'venues', 'b', before, 'a', NULL));
            END IF;
            id := nextval('venues_id_seq');
            after := jsonb_build_object('id', id, 'kind', k, 'property_id', p.id, 'name', coalesce(nm, place_name(k, k || ':' || p.id)),
                'place', ST_AsGeoJSON(p.centroid)::jsonb, 'tile', (place_tile_xy(p.centroid, 15))[1] || '/' || (place_tile_xy(p.centroid, 15))[2]);
            PERFORM city_put('venues', id, after);
            changes := changes || jsonb_build_array(jsonb_build_object('t', 'venues', 'b', NULL, 'a', city_row('venues', id)));
            summary := 'added ' || k || ' ' || (after->>'name');
        END IF;
    ELSIF op = 'place.delete' THEN
        id := (body->>'id')::bigint;
        k := CASE WHEN body->>'table' = 'poi' THEN 'city_pois' ELSE 'venues' END;
        before := city_row(k, id);
        IF before IS NULL THEN PERFORM api_fail(404, 'no such place'); END IF;
        IF k = 'city_pois' AND before->>'kind' = 'spawn' THEN PERFORM api_fail(409, 'the start point can be moved, not removed'); END IF;
        IF k = 'venues' AND NOT EXISTS (SELECT 1 FROM properties x WHERE x.id = (before->>'property_id')::bigint AND x.region_id = r) THEN
            PERFORM api_fail(404, 'no such place');
        END IF;
        PERFORM city_put(k, id, NULL);
        changes := jsonb_build_array(jsonb_build_object('t', k, 'b', before, 'a', NULL));
        summary := 'removed ' || (before->>'kind') || ' ' || (before->>'name');
    ELSIF op = 'place.move' THEN
        id := (body->>'id')::bigint;
        before := city_row('city_pois', id);
        IF before IS NULL OR before->>'kind' <> 'raid' THEN PERFORM api_fail(404, 'no such raid zone'); END IF;
        g := ST_SetSRID(ST_MakePoint((body->>'lon')::double precision, (body->>'lat')::double precision), 4326);
        IF g IS NULL OR NOT ST_Covers(city_bounds(), g) THEN PERFORM api_fail(400, 'put it inside the city'); END IF;
        PERFORM city_put('city_pois', id, before || jsonb_build_object('geom', ST_AsGeoJSON(g)::jsonb));
        changes := jsonb_build_array(jsonb_build_object('t', 'city_pois', 'b', before, 'a', city_row('city_pois', id)));
        summary := 'moved raid zone ' || (before->>'name');

    ELSIF op IN ('district.add', 'district.update') THEN
        id := CASE WHEN op = 'district.update' THEN (body->>'id')::bigint END;
        before := CASE WHEN id IS NULL THEN NULL ELSE city_row('city_districts', id) END;
        IF op = 'district.update' AND before IS NULL THEN PERFORM api_fail(404, 'no such district'); END IF;
        nm := CASE WHEN body ? 'name' THEN city_name_ok(body->>'name') ELSE before->>'name' END;
        IF nm IS NULL THEN PERFORM api_fail(400, 'a district needs a name'); END IF;
        IF EXISTS (SELECT 1 FROM city_districts d WHERE lower(d.name) = lower(nm) AND d.id IS DISTINCT FROM id) THEN PERFORM api_fail(409, 'there is a district of that name'); END IF;
        g := CASE WHEN body ? 'rings' THEN city_shape_ok(body->'rings', 100, setting_num('city.max_area_m2', 1500000) * 20)
                  WHEN id IS NULL THEN NULL ELSE ST_SetSRID(ST_GeomFromGeoJSON(before->'geom'), 4326) END;
        IF g IS NULL THEN PERFORM api_fail(400, 'a district needs an outline'); END IF;
        IF id IS NULL THEN id := nextval('city_districts_id_seq'); after := jsonb_build_object('id', id, 'kind', 'district'); ELSE after := before; END IF;
        after := after || jsonb_build_object('name', nm, 'geom', ST_AsGeoJSON(ST_Multi(g))::jsonb);
        PERFORM city_put('city_districts', id, after);
        changes := jsonb_build_array(jsonb_build_object('t', 'city_districts', 'b', before, 'a', city_row('city_districts', id)));
        summary := CASE WHEN before IS NULL THEN 'added' ELSE 'changed' END || ' district ' || nm;
    ELSIF op = 'district.delete' THEN
        id := (body->>'id')::bigint;
        before := city_row('city_districts', id);
        IF before IS NULL THEN PERFORM api_fail(404, 'no such district'); END IF;
        PERFORM city_put('city_districts', id, NULL);
        changes := jsonb_build_array(jsonb_build_object('t', 'city_districts', 'b', before, 'a', NULL));
        summary := 'removed district ' || (before->>'name');
    ELSE
        PERFORM api_fail(400, 'no such change');
    END IF;
    RETURN city_commit(player, op, summary, changes);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value THEN
    PERFORM api_fail(400, 'that change is not well formed');
    RETURN NULL;
END $$;

-- Undo the editor's last change still in force, or redo the last undone one.
CREATE OR REPLACE FUNCTION city_undo(player bigint, redo boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE e city_edits%ROWTYPE; box geometry;
BEGIN
    PERFORM city_rate(player);
    IF redo THEN
        -- (undo goes newest first, so the oldest undone change of the trail is the next to redo)
        SELECT * INTO e FROM city_edits WHERE player_id = player AND undone_at IS NOT NULL ORDER BY id ASC LIMIT 1;
    ELSE
        SELECT * INTO e FROM city_edits WHERE player_id = player AND undone_at IS NULL ORDER BY id DESC LIMIT 1;
    END IF;
    IF e.id IS NULL THEN PERFORM api_fail(409, CASE WHEN redo THEN 'nothing to redo' ELSE 'nothing to undo' END); END IF;
    box := city_apply(e.changes, redo);
    UPDATE city_edits SET undone_at = CASE WHEN redo THEN NULL ELSE now() END WHERE id = e.id;
    INSERT INTO admin_audit (admin_id, action, target, detail) VALUES (player, CASE WHEN redo THEN 'map.redo' ELSE 'map.undo' END, e.summary, jsonb_build_object('edit', e.id));
    PERFORM city_touch(box);
    RETURN jsonb_build_object('edit', e.id, 'op', CASE WHEN redo THEN 'redo' ELSE 'undo' END, 'summary', e.summary,
        'bbox', CASE WHEN box IS NULL THEN NULL ELSE jsonb_build_array(ST_XMin(box), ST_YMin(box), ST_XMax(box), ST_YMax(box)) END);
END $$;

CREATE OR REPLACE FUNCTION city_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/places/city/world' AND method = 'GET' THEN
        RETURN city_world() || jsonb_build_object('editor', player > 0 AND coalesce(staff_can(player, 'map.edit'), false));
    END IF;
    IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
    PERFORM city_need_editor(player);
    CASE path
        WHEN '/api/places/city/features' THEN RETURN city_features(body);
        WHEN '/api/places/city/edit' THEN RETURN city_edit(player, body);
        WHEN '/api/places/city/undo' THEN RETURN city_undo(player, false);
        WHEN '/api/places/city/redo' THEN RETURN city_undo(player, true);
        WHEN '/api/places/city/history' THEN
            RETURN jsonb_build_object('edits', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'op', op, 'summary', summary,
                'undone', undone_at IS NOT NULL) ORDER BY id DESC), '[]') FROM (SELECT * FROM city_edits WHERE player_id = player ORDER BY id DESC LIMIT 30) x),
                'undo', EXISTS (SELECT 1 FROM city_edits WHERE player_id = player AND undone_at IS NULL),
                'redo', EXISTS (SELECT 1 FROM city_edits WHERE player_id = player AND undone_at IS NOT NULL));
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

REVOKE EXECUTE ON FUNCTION city_need_editor(bigint), city_rate(bigint), city_name_ok(text), city_points_ok(jsonb, integer),
    city_shape_ok(jsonb, double precision, double precision), city_property_held(bigint), city_venue_held(bigint), city_row(text, bigint),
    city_put(text, bigint, jsonb), city_apply(jsonb, boolean), city_touch(geometry), city_commit(bigint, text, text, jsonb),
    city_features(jsonb), city_edit(bigint, jsonb), city_undo(bigint, boolean), city_request(bigint, text, text, jsonb),
    city_building_row(jsonb, geometry) FROM PUBLIC;
