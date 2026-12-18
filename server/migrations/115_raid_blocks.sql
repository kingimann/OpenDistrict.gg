-- Raid zones cover a city block exactly (owner, 2026-12-18: "the raid squares i want them to be covering smaller
-- squares on the map perfectly"): a zone placed in the editor takes the shape of the block it stands in, the face the
-- roads around it close, pulled in by half a street (city.raid_inset_m) so its edge sits on the block, not on the
-- road's centre line. The page draws that outline (city_world()->raids[].ring) and counts a player inside the zone when
-- they stand inside it. A zone not in a closed block (the edge of the city, open ground) keeps its square.
-- Numbered 115 to stay clear of pending migrations (108-114).

INSERT INTO settings (key, value) VALUES ('city.raid_inset_m', '5'), ('city.raid_search_deg', '0.006')
ON CONFLICT (key) DO NOTHING;

-- The block a point stands in: the road face containing it, inset, simplified; null when the roads do not close one.
CREATE OR REPLACE FUNCTION city_raid_block(pt geometry) RETURNS geometry
LANGUAGE sql STABLE AS $$
    SELECT ST_SimplifyPreserveTopology(
               ST_Buffer(f.g::geography, -setting_num('city.raid_inset_m', 5))::geometry, 0.000003)
    FROM (SELECT (ST_Dump(ST_Polygonize(u.geom))).geom AS g
          FROM (SELECT ST_Union(r.geom) AS geom FROM roads r
                WHERE r.region_id = city_region() AND ST_DWithin(r.geom, pt, setting_num('city.raid_search_deg', 0.006))) u) f
    WHERE ST_Contains(f.g, pt) AND ST_Area(f.g::geography) < 400000
    ORDER BY ST_Area(f.g) LIMIT 1
$$;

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
                'danger', coalesce((p.data->>'danger')::integer, 1),
                'ring', (SELECT jsonb_agg(jsonb_build_array(round(ST_X(q.geom)::numeric, 6), round(ST_Y(q.geom)::numeric, 6)) ORDER BY q.path)
                         FROM ST_DumpPoints(ST_ExteriorRing(b.g)) q)) ORDER BY p.id), '[]')
                FROM city_pois p LEFT JOIN LATERAL (SELECT city_raid_block(p.geom) AS g) b ON true WHERE p.kind = 'raid')) END)
    FROM (SELECT 1) one LEFT JOIN city_state s ON s.id = 1
$$;
