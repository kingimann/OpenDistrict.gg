-- Water, parks, woods and land use for the map (OpenStreetMap closed ways and multipolygon relations). Drawn under
-- the buildings; not properties. Lake Ontario and large parks are multipolygon relations, assembled by the importer
-- with PostGIS (ST_BuildArea over the merged member ways).
CREATE TABLE areas (
    id          bigserial PRIMARY KEY,
    osm_type    char(1) NOT NULL,                  -- 'w' way, 'r' relation
    osm_id      bigint NOT NULL,
    region_id   int NOT NULL REFERENCES regions(id),
    kind        text NOT NULL,                     -- water, park, wood, grass, residential, commercial, ...
    name        text,
    geom        geometry(MultiPolygon, 4326) NOT NULL,
    area_m2     double precision NOT NULL,
    UNIQUE (osm_type, osm_id)
);
CREATE INDEX areas_geom ON areas USING gist (geom);
ALTER TABLE areas ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON areas FROM %I', r);
            EXECUTE format('REVOKE ALL ON SEQUENCE areas_id_seq FROM %I', r);
        END IF;
    END LOOP;
END $$;
