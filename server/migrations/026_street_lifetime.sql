-- People on the street last longer (owner, 2026-12-12: "make peds last longer so they dont disappear while your
-- interacting with them"). The page keeps each passer-by out for 3 minutes, and anyone the player is dealing with for 2
-- minutes after the last action; the server accepts a passer-by's id for street.ped_max_age_s after their window.

INSERT INTO settings (key, value) VALUES ('street.ped_max_age_s', '600') ON CONFLICT (key) DO NOTHING;

-- street_check as in 025_street_interactions.sql, with the age a setting.
CREATE OR REPLACE FUNCTION street_check(player bigint, body jsonb) RETURNS geometry
LANGUAGE plpgsql AS $$
DECLARE ped text := coalesce(body->>'ped', ''); pt geometry; here geometry; parts text[]; w bigint; tx bigint; ty bigint;
        n double precision := 2 ^ 17; px double precision; py double precision;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
        PERFORM api_fail(423, 'you are in jail until ' || to_char((SELECT jailed_until FROM players WHERE id = player) AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC');
    END IF;
    IF ped !~ '^[0-9]{1,7}/[0-9]{1,7}/(L[01]|[0-9]{1,12}/[0-9]{1,3})$' THEN
        PERFORM api_fail(400, 'who is that?');
    END IF;
    parts := string_to_array(ped, '/');
    IF parts[3] NOT LIKE 'L%' THEN
        w := parts[3]::bigint;
        IF w < floor(extract(epoch FROM now()) / 30) - setting_num('street.ped_max_age_s', 600) / 30
           OR w > floor(extract(epoch FROM now()) / 30) + 1 THEN
            PERFORM api_fail(410, 'they have gone on their way');
        END IF;
    END IF;
    BEGIN
        pt := ST_SetSRID(ST_MakePoint((body->'at'->>0)::double precision, (body->'at'->>1)::double precision), 4326);
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'where?');
    END;
    IF pt IS NULL OR ST_X(pt) NOT BETWEEN -180 AND 180 OR ST_Y(pt) NOT BETWEEN -85 AND 85 THEN
        PERFORM api_fail(400, 'where?');
    END IF;
    tx := parts[1]::bigint;
    ty := parts[2]::bigint;
    px := (ST_X(pt) + 180) / 360 * n;
    py := (1 - ln(tan(radians(ST_Y(pt))) + 1 / cos(radians(ST_Y(pt)))) / pi()) / 2 * n;
    IF abs(floor(px) - tx) > 1 OR abs(floor(py) - ty) > 1 THEN
        PERFORM api_fail(400, 'they are not there');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM roads r WHERE r.geom && ST_Expand(pt, 0.0005)
                   AND ST_DWithin(r.geom::geography, pt::geography, setting_num('street.road_m', 25))) THEN
        PERFORM api_fail(400, 'nobody walks there');
    END IF;
    here := travel_position(player);
    IF here IS NULL THEN
        PERFORM api_fail(409, 'choose where you start first');
    END IF;
    IF NOT ST_DWithin(here::geography, pt::geography, setting_num('street.reach_m', 30)) THEN
        PERFORM api_fail(403, format('walk closer: you have to be within %s m', setting_num('street.reach_m', 30)));
    END IF;
    RETURN pt;
END $$;
