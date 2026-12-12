-- 007_world: the whole world, streamed in as players explore (owner, 2026-12-12: "i want it to be worldwide").
-- Nothing is imported in advance. The map is cut into Web Mercator tiles at zoom 14 (about 2.4 km across at the
-- equator, less towards the poles); when a player looks at a tile that has never been loaded, the server marks it
-- wanted, openwar-mapper downloads that one tile from the Overpass API, loads it (game/osmload.okay) and sends a
-- "map.tile" event so every open map reloads it. Loaded tiles stay: their buildings must exist to be bought.

-- Everything loaded on demand belongs to this region (regions imported by hand, like Toronto, keep theirs).
INSERT INTO regions (slug, name, country, bounds)
VALUES ('world', 'World', '--', ST_MakeEnvelope(-180, -85.0511, 180, 85.0511, 4326))
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE map_tiles (
    z           int NOT NULL,
    x           int NOT NULL,
    y           int NOT NULL,
    state       text NOT NULL DEFAULT 'wanted' CHECK (state IN ('wanted', 'loading', 'done', 'failed')),
    tries       int NOT NULL DEFAULT 0,
    requested_at timestamptz NOT NULL DEFAULT now(),
    done_at     timestamptz,
    elements    int,                                  -- OSM objects in the download
    note        text,                                 -- why it failed
    PRIMARY KEY (z, x, y)
);
CREATE INDEX map_tiles_queue ON map_tiles (requested_at) WHERE state = 'wanted';
ALTER TABLE map_tiles ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON map_tiles FROM %I', r);
        END IF;
    END LOOP;
END $$;
