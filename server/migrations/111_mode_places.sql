-- 111: the game's three big modes are places in the city (owner, 2026-12-18: "i want zombies, extraction and casino to
-- be in on map where user walks to goes to"). Until now a player picked them from the game menu and was taken
-- straight to their page from wherever they stood; now each is a building on the map of Port Calder that the player
-- walks to and goes into, like a bank or a gym:
--
-- * Three new kinds of place (venue_kinds): 'casino' (the Grand Casino, in Calder Centre, downtown: its page is
--   casino.html), 'zombies' (the Quarantine Zone, in the industrial north, Kilnworth or else Ironbridge: zombies.html,
--   whose lobby picks the map and the mode) and 'extraction' (The Yard, at Saltmarsh Docks: extraction.html, whose
--   lobby picks the map and who you raid with). The kind is 'extraction', not 'raid': the editor's place.add (107)
--   already reads kind 'raid' as "a raid zone" (city_pois), and a place kind of that name could never be put down.
--   They are open day and night, never hidden, and they are never scattered over the map by places_make (per_tile 0:
--   each is one building the owner chose, or this migration did).
-- * venue_kinds.page: the page a kind of place opens when the player goes in (null for every other kind, whose inside
--   is the pop-up room of visit.ts or the explore scene). The page draws the card's "Go in" from it; the place's card
--   shows "Walk there" until the player is within places.reach_m of it, exactly as for every other place.
-- * One of each is put down by city_mode_places(), as the editor would (a venues row on a free building of a fitting
--   kind, the area's places made first so nothing else lands on it later), on the city as loaded, and again by
--   city_import_end() whenever the city is generated anew (tools/city/load.sh). A kind that already has a place in the
--   city is left alone, so the owner can move one (remove it and put it down elsewhere in the editor's Place tool,
--   which offers the three kinds now) and it stays where they put it; run it again and nothing changes.
-- * GET /api/places/city/world (city_request, as of 110) lists them ('modes': id, kind, name, page, lon, lat), so the
--   page can show the three main destinations over the whole city, bigger than other places and named from mid zoom,
--   not only within a kilometre of where the map looks as /api/places/near does.
--
-- Safe on the live database: only adds (kinds, words, a column with no default work, functions), replaces city_request()
-- (110) and city_import_end() (106) with the same bodies plus the new bits, and puts down at most three places on free
-- buildings. Nothing here needs 115 (applied after it on a fresh database, before it on the live one).
-- (Numbered 111, a gap below 115 and 116; the runner applies files by name, each once.)

ALTER TABLE venue_kinds ADD COLUMN IF NOT EXISTS page text;

INSERT INTO venue_kinds (code, label, colour, zoom, per_tile, buildings, opens, closes, hidden, ord, page) VALUES
    ('casino',     'Casino',          '#e2b54f', 15, 0, ARRAY['casino', 'hotel', 'complex', 'nightclub'], 0, 24, false, 26, 'casino.html'),
    ('zombies',    'Quarantine zone', '#8fd14f', 15, 0, ARRAY['factory', 'warehouse'],                     0, 24, false, 27, 'zombies.html'),
    ('extraction', 'Extraction yard', '#e0703a', 15, 0, ARRAY['warehouse', 'factory'],                     0, 24, false, 28, 'extraction.html')
ON CONFLICT (code) DO UPDATE SET page = EXCLUDED.page;

-- Names for one the owner puts down in the editor without naming it (place_name: a word of each list; our own words,
-- tests/brand_check.py checks every combination). The ones this migration puts down have their own names.
INSERT INTO venue_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('casino', 1, ARRAY['Grand', 'Harbour Lights', 'Silver Dice', 'High Tide', 'Calder Bay', 'Lantern Row']),
    ('casino', 2, ARRAY['Casino', 'Card Club', 'Gaming Rooms']),
    ('zombies', 1, ARRAY['Quarantine', 'Containment', 'Red Cordon', 'Lockdown', 'Hazard']),
    ('zombies', 2, ARRAY['Zone', 'Area', 'Block', 'Ward']),
    ('extraction', 1, ARRAY['The', 'Old', 'Rust', 'Back', 'Night']),
    ('extraction', 2, ARRAY['Yard', 'Lot', 'Depot', 'Compound'])
) v(k, s, ws), unnest(ws) w
ON CONFLICT DO NOTHING;

-- Puts down the city's three mode places that are missing: for each, the biggest free building of the kinds it takes
-- (in that order of preference) in its district (by name; in an edited city whose district was renamed, any district
-- of the same kind), not anyone's, with nothing of a player's on it and no place with accounts in it. The area's
-- places are made first (places_make), so a store made there later cannot take the building; a store just made on
-- the chosen building (no accounts yet) gives way, as in the editor's place.add. What was put down, as JSON.
CREATE OR REPLACE FUNCTION city_mode_places() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r integer := city_region(); m record; p properties; t integer[]; vid bigint; done jsonb := '[]';
BEGIN
    IF r IS NULL OR NOT EXISTS (SELECT 1 FROM city_state) THEN
        RETURN done;   -- no city loaded: city_import_end() calls this once one is
    END IF;
    FOR m IN SELECT * FROM (VALUES
            ('casino', 'Grand Casino', ARRAY['Calder Centre'], 'downtown', ARRAY['casino', 'hotel', 'complex', 'nightclub']),
            ('zombies', 'Quarantine Zone', ARRAY['Kilnworth', 'Ironbridge'], 'industrial', ARRAY['factory', 'warehouse']),
            ('extraction', 'The Yard', ARRAY['Saltmarsh Docks'], 'docks', ARRAY['warehouse', 'factory'])
        ) x(kind, name, districts, dkind, cats) LOOP
        IF EXISTS (SELECT 1 FROM venues v JOIN properties q ON q.id = v.property_id WHERE v.kind = m.kind AND q.region_id = r) THEN
            CONTINUE;
        END IF;
        p := NULL;
        SELECT q.* INTO p FROM properties q JOIN city_districts d ON ST_Contains(d.geom, q.centroid)
        WHERE q.region_id = r AND q.category = ANY (m.cats) AND q.area_m2 >= 40
          AND (d.name = ANY (m.districts) OR (d.kind = m.dkind AND NOT EXISTS (SELECT 1 FROM city_districts e WHERE e.name = ANY (m.districts))))
          AND q.owner_player_id IS NULL AND q.owner_family_id IS NULL AND city_property_held(q.id) IS NULL
        ORDER BY coalesce(array_position(m.districts, d.name), 99), array_position(m.cats, q.category), q.area_m2 DESC, q.id
        LIMIT 1;
        IF p.id IS NULL THEN
            CONTINUE;   -- no fitting building (an edited city): the owner can put it down in the editor
        END IF;
        t := place_tile_xy(p.centroid, 15);
        PERFORM places_make(t[1], t[2]);
        DELETE FROM venues v WHERE v.property_id = p.id AND city_venue_held(v.id) IS NULL;
        INSERT INTO venues (kind, property_id, name, place, tile)
        VALUES (m.kind, p.id, m.name, p.centroid, t[1] || '/' || t[2])
        ON CONFLICT (property_id) DO NOTHING
        RETURNING id INTO vid;
        IF vid IS NOT NULL THEN
            done := done || jsonb_build_array(jsonb_build_object('id', vid, 'kind', m.kind, 'name', m.name, 'property', p.id,
                'lon', round(ST_X(p.centroid)::numeric, 6), 'lat', round(ST_Y(p.centroid)::numeric, 6)));
        END IF;
    END LOOP;
    RETURN done;
END $$;

-- The mode places as the page reads them: every place in the city whose kind has a page.
CREATE OR REPLACE FUNCTION city_mode_list() RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'name', v.name, 'page', k.page,
        'lon', round(ST_X(v.place)::numeric, 7), 'lat', round(ST_Y(v.place)::numeric, 7)) ORDER BY k.ord, v.id), '[]')
    FROM venues v JOIN venue_kinds k ON k.code = v.kind JOIN properties q ON q.id = v.property_id
    WHERE k.page IS NOT NULL AND q.region_id = city_region()
$$;

-- 110's door, with the mode places in GET /api/places/city/world ('modes', beside 'city'). (city_world() itself is
-- left to 115, which comes after this file on a fresh database and replaces it; this door is not replaced later.)
CREATE OR REPLACE FUNCTION city_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/places/city/world' AND method = 'GET' THEN
        RETURN city_world() || jsonb_build_object('editor', player > 0 AND coalesce(staff_can(player, 'map.edit'), false),
            'modes', city_mode_list());
    END IF;
    IF path ~ '^/api/places/city/market/[0-9]{1,18}$' AND method = 'GET' THEN
        RETURN city_market_info(player, substring(path FROM '[0-9]+$')::bigint);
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

-- 106's city_import_end, which now also puts the mode places down in a newly generated city.
CREATE OR REPLACE FUNCTION city_import_end() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, public, extensions, pg_temp AS $$
DECLARE r integer := city_region(); b geometry := city_bounds(); n integer;
BEGIN
    INSERT INTO places (osm_type, osm_id, region_id, name, kind, location)
    SELECT 'c', d.id, r, d.name, 'suburb', ST_PointOnSurface(d.geom) FROM city_districts d
    ON CONFLICT (osm_type, osm_id) DO UPDATE SET name = EXCLUDED.name, location = EXCLUDED.location;
    PERFORM import_mark_tiles(ST_XMin(b) - 0.03, ST_YMin(b) - 0.03, ST_XMax(b) + 0.03, ST_YMax(b) + 0.03, 'city: generated');
    UPDATE regions SET price_factor = setting_num('city.price_factor', 1.0) WHERE id = r;
    PERFORM city_mode_places();
    SELECT count(*) INTO n FROM properties WHERE region_id = r;
    RETURN n;
END $$;

REVOKE EXECUTE ON FUNCTION city_mode_places(), city_mode_list(), city_import_end(), city_request(bigint, text, text, jsonb) FROM PUBLIC;

-- The city as it is now (a no-op where there is none yet, or where the three are down already).
SELECT city_mode_places();
