-- 019_start_spread: a new player's flat is picked at random among the 200 run-down flats nearest the city's point
-- (start.nearest), not the 25 nearest: Natural Earth puts some cities' points on a landmark (Tokyo's is the Imperial
-- Palace), and the very nearest homes there are not where a newcomer would rent.

INSERT INTO settings (key, value) VALUES ('start.nearest', '200') ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION start_in_city(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE w world_places%ROWTYPE; centre geometry; flat bigint; has geometry;
BEGIN
    SELECT loc INTO has FROM players WHERE id = player FOR UPDATE;
    IF has IS NOT NULL THEN
        PERFORM api_fail(409, 'you have already started');
    END IF;
    BEGIN
        SELECT * INTO w FROM world_places WHERE id = (body->>'city')::integer;
    EXCEPTION WHEN others THEN
        PERFORM api_fail(400, 'city is needed');
    END;
    IF w.id IS NULL THEN
        PERFORM api_fail(404, 'no such city');
    END IF;
    centre := ST_SetSRID(ST_MakePoint(w.lon, w.lat), 4326);
    SELECT id INTO flat FROM (
        SELECT p.id FROM properties p
        WHERE p.centroid && ST_Expand(centre, setting_num('start.radius_m', 8000) / 60000.0)
          AND ST_DWithin(p.centroid::geography, centre::geography, setting_num('start.radius_m', 8000))
          AND rent_tier(p) = 'rundown' AND p.owner_player_id IS NULL
        ORDER BY p.centroid <-> centre LIMIT setting_num('start.nearest', 200)::int) near
    ORDER BY random() LIMIT 1;
    IF flat IS NULL THEN
        PERFORM api_fail(409, 'this city is not on the map yet: pick another');
    END IF;
    PERFORM rent_home(player, flat);
    UPDATE players SET loc = door_of(flat), loc_at = now() WHERE id = player;
    RETURN travel_state(player);
END $$;

REVOKE EXECUTE ON FUNCTION start_in_city(bigint, jsonb) FROM PUBLIC;
