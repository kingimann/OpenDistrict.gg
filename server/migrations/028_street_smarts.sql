-- Smarter street life (owner, 2026-12-12): people remember players who do crime ("have them remember you, so players
-- who do a lot of crime are more in danger, peds can call police"), more detail about each person so players can
-- decide ("can you add more details about the peds"), and gangs ("add random npc that are part of gangs").
--
-- * Notoriety: a lasting score per player that grows with each crime (more when seen) and halves every
--   street.notoriety_halflife_days; separate from the wanted stars. Areas remember too (street_area_heat, per zoom-15
--   tile, fading over about a day), so a neighbourhood knows a criminal after the people in it have gone.
-- * A person recognises a known criminal (the same answer for the same person and player): they will not talk or help,
--   and may call the police.
-- * Witness calls: a crime someone saw, or a recognised criminal, makes a police report at the place; officers arrive
--   after street.police_delay_s. A player still near the place then may be caught; one who left gets away with it.
-- * Each person has a profile from their id (occupation, age, what they are doing, wealth, what they carry, how alert
--   they are, how they would react), the same every time, used by the server for difficulty and loot; the page shows
--   only the visible hints, with a risk and a reward of low, medium or high.
-- * Gangs: three made-up gangs per area of about 20 km (our own names and colours), each holding some 2 km tiles as
--   turf; their members hang around there in small groups (ids tile/tile/window/gN). Dealing with them is riskier.

-- No real brands (owner, 2026-12-12, a hard rule; tests/brand_check.py): two business-name words were real brands.
SELECT set_config('openwar.naming', 'owner', true);
UPDATE name_words SET word = 'Cornerstone' WHERE word = 'Keystone';
UPDATE name_words SET word = 'Lucky Star' WHERE kind = 'casino' AND word = 'Crown';
UPDATE name_words SET word = 'Regent' WHERE kind = 'hotel' AND word = 'Crown';
UPDATE name_words SET word = 'Teacup' WHERE kind = 'restaurant' AND word = 'Spoon';
UPDATE properties SET name = made_up_name(id, category)
WHERE NOT named_by_owner AND name IS DISTINCT FROM made_up_name(id, category);
SELECT set_config('openwar.naming', '', true);

INSERT INTO settings (key, value) VALUES
    ('street.notoriety_halflife_days', '3'),
    ('street.heat_halflife_hours', '24'),
    ('street.recognise_per_notoriety', '0.012'),   -- chance a person recognises you per point of notoriety ...
    ('street.recognise_per_heat', '0.05'),         -- ... and per point of the area's memory, at most:
    ('street.recognise_max', '0.85'),
    ('street.recognised_call', '0.35'),            -- a recognising person calls the police
    ('street.police_delay_s', '25'),               -- how long the police take to arrive at a report
    ('street.police_catch_m', '80'),               -- caught if still this close when they arrive ...
    ('street.police_catch_base', '0.35'),          -- ... with this chance, plus per wanted star:
    ('street.police_catch_per_star', '0.12'),
    ('street.gang_turf_share', '0.3'),             -- share of 2 km tiles that are some gang's turf
    ('street.gang_beating_pct', '12'),             -- a gang member who catches you takes this share of your cash
    ('street.infamy_pickpocket', '2'),             -- notoriety for a pickpocketing that worked ...
    ('street.infamy_mug', '5'),                    -- ... and a mugging ...
    ('street.infamy_failed_pickpocket', '3'),      -- ... and for ones that went wrong (a scene)
    ('street.infamy_failed_mug', '6'),
    ('street.infamy_seen_x', '1.5'),               -- times this when someone saw it, and when it was a gang's member
    ('street.infamy_gang_x', '1.5'),
    ('street.rich_mark_bonus', '0.6')              -- a well-dressed mark carries this much more
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN notoriety double precision NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN notoriety_at timestamptz;

CREATE TABLE street_area_heat (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    area      text NOT NULL,                 -- the zoom-15 tile 'x/y'
    heat      double precision NOT NULL,
    at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, area)
);
ALTER TABLE street_area_heat ENABLE ROW LEVEL SECURITY;

CREATE TABLE police_reports (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    ped         text,                        -- who called it in
    place       geometry(Point, 4326) NOT NULL,
    reason      text NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    due_at      timestamptz NOT NULL,        -- when the police arrive
    settled_at  timestamptz,
    outcome     text
);
CREATE INDEX police_reports_open ON police_reports (player_id) WHERE settled_at IS NULL;
ALTER TABLE police_reports ENABLE ROW LEVEL SECURITY;

-- ---- notoriety and the areas' memory

CREATE FUNCTION street_tile_key(pt geometry, z integer) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT floor((ST_X(pt) + 180) / 360 * (2 ^ z))::bigint || '/' ||
           floor((1 - ln(tan(radians(ST_Y(pt))) + 1 / cos(radians(ST_Y(pt)))) / pi()) / 2 * (2 ^ z))::bigint
$$;

-- The player's notoriety now (faded since it was last stored), stored back.
CREATE FUNCTION street_notoriety(player bigint) RETURNS double precision
LANGUAGE plpgsql AS $$
DECLARE n double precision; at0 timestamptz;
BEGIN
    SELECT notoriety, notoriety_at INTO n, at0 FROM players WHERE id = player FOR UPDATE;
    IF n > 0 AND at0 IS NOT NULL THEN
        n := n * power(0.5, extract(epoch FROM now() - at0) / 86400 / greatest(setting_num('street.notoriety_halflife_days', 3), 0.01));
        IF n < 0.05 THEN n := 0; END IF;
        UPDATE players SET notoriety = n, notoriety_at = now() WHERE id = player;
    END IF;
    RETURN coalesce(n, 0);
END $$;

CREATE FUNCTION street_heat(player bigint, pt geometry) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT heat * power(0.5, extract(epoch FROM now() - at) / 3600 / greatest(setting_num('street.heat_halflife_hours', 24), 0.01))
                     FROM street_area_heat WHERE player_id = player AND area = street_tile_key(pt, 15)), 0)
$$;

-- A crime of `points` at pt: notoriety and the area's memory grow.
CREATE FUNCTION street_infamy(player bigint, pt geometry, points double precision) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM street_notoriety(player);
    UPDATE players SET notoriety = least(100, notoriety + points), notoriety_at = now() WHERE id = player;
    INSERT INTO street_area_heat (player_id, area, heat, at) VALUES (player, street_tile_key(pt, 15), points, now())
    ON CONFLICT (player_id, area) DO UPDATE SET heat = least(50, street_heat(player, pt) + points), at = now();
END $$;

-- Whether this person recognises the player as a criminal (the same answer for the same person and player, more
-- likely the more notorious the player is, and in an area that remembers them).
CREATE FUNCTION street_recognises(player bigint, ped text, pt geometry) RETURNS boolean
LANGUAGE sql AS $$
    SELECT street_hash01(ped || ':' || player || ':know') <
        least(setting_num('street.recognise_max', 0.85),
              street_notoriety(player) * setting_num('street.recognise_per_notoriety', 0.012)
              + street_heat(player, pt) * setting_num('street.recognise_per_heat', 0.05))
$$;

-- ---- police reports

CREATE FUNCTION street_report(player bigint, ped text, pt geometry, reason text) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO police_reports (player_id, ped, place, reason, due_at)
    VALUES (player, ped, pt, reason, now() + make_interval(secs => setting_num('street.police_delay_s', 25)))
$$;

-- Reports whose police have arrived: a player still near the place may be caught (a fine, or jail from the third
-- star); one who left got away with it. The outcomes, as text, for the page to show.
CREATE FUNCTION street_police_settle(player bigint) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE r police_reports; here geometry; p double precision; w integer; fine bigint; bal bigint; jail timestamptz;
        said text := '';
BEGIN
    FOR r IN SELECT * FROM police_reports WHERE player_id = player AND settled_at IS NULL AND due_at <= now()
             ORDER BY due_at FOR UPDATE LOOP
        here := travel_position(player);
        w := street_wanted(player);
        IF here IS NOT NULL AND ST_DWithin(here::geography, r.place::geography, setting_num('street.police_catch_m', 80)) THEN
            p := setting_num('street.police_catch_base', 0.35) + setting_num('street.police_catch_per_star', 0.12) * w;
            IF random() < p THEN
                IF w + 1 >= setting_num('street.jail_from_wanted', 3) THEN
                    jail := now() + make_interval(mins => (setting_num('street.jail_minutes_per_star', 4) * (w + 1))::int);
                    UPDATE players SET jailed_until = jail, wanted = 0, wanted_at = NULL WHERE id = player;
                    UPDATE police_reports SET settled_at = now(), outcome = 'jailed' WHERE id = r.id;
                    said := said || 'The police found you: jail until ' || to_char(jail AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC. ';
                ELSE
                    SELECT least(cash, greatest(setting_num('street.fine_min', 50)::bigint, round(cash * setting_num('street.fine_pct', 10) / 100)))
                    INTO fine FROM players WHERE id = player;
                    UPDATE players SET cash = cash - fine, wanted = 0, wanted_at = NULL WHERE id = player RETURNING cash INTO bal;
                    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -fine, bal, 'fine');
                    UPDATE police_reports SET settled_at = now(), outcome = 'fined' WHERE id = r.id;
                    said := said || format('The police found you: a $%s fine. ', fine);
                END IF;
                CONTINUE;
            END IF;
            UPDATE police_reports SET settled_at = now(), outcome = 'searched' WHERE id = r.id;
            said := said || 'The police searched the area but did not find you. ';
        ELSE
            UPDATE police_reports SET settled_at = now(), outcome = 'gone' WHERE id = r.id;
            said := said || 'The police came, but you were long gone. ';
        END IF;
    END LOOP;
    RETURN nullif(btrim(said), '');
END $$;

CREATE FUNCTION street_report_json(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', r.id, 'ped', r.ped, 'lon', round(ST_X(r.place)::numeric, 7), 'lat', round(ST_Y(r.place)::numeric, 7),
        'reason', r.reason, 'dueAt', r.due_at)
    FROM police_reports r WHERE r.player_id = player AND r.settled_at IS NULL ORDER BY r.due_at LIMIT 1
$$;

-- ---- gangs (our own names and colours; no real gang's)

CREATE TABLE gang_words (slot smallint NOT NULL, word text NOT NULL, PRIMARY KEY (slot, word));
ALTER TABLE gang_words ENABLE ROW LEVEL SECURITY;
INSERT INTO gang_words (slot, word)
SELECT 1, w FROM unnest(ARRAY['Copper', 'Iron', 'Velvet', 'Ash', 'Night', 'Rust', 'Silver', 'Cinder', 'Static', 'Hollow',
    'Bitter', 'Paper', 'Glass', 'Dusk', 'Salt', 'Thorn']) w
UNION ALL SELECT 2, w FROM unnest(ARRAY['Vipers', 'Wolves', 'Hounds', 'Ravens', 'Herons', 'Jackals', 'Foxes', 'Hornets',
    'Moths', 'Crows', 'Lynxes', 'Weasels', 'Owls', 'Stags', 'Eels', 'Mantises']) w;

CREATE FUNCTION street_gang(area text, k integer) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', area || ':' || k,
        'name', 'The ' || (SELECT word FROM gang_words WHERE slot = 1 ORDER BY word
                           OFFSET floor(street_hash01(area || ':' || k || ':a') * 16)::int LIMIT 1)
             || ' ' || (SELECT word FROM gang_words WHERE slot = 2 ORDER BY word
                        OFFSET floor(street_hash01(area || ':' || k || ':b') * 16)::int LIMIT 1),
        'colour', (ARRAY['#e0457b', '#3fc1c9', '#f2a541', '#8e6cf0', '#5fd068', '#f06b3c'])[1 + (floor(street_hash01(area || ':' || k || ':c') * 6)::int + k * 2) % 6])
$$;

-- The gang whose turf the zoom-14 tile (x, y) is, as its index 0..2 in the area's gangs, or null.
CREATE FUNCTION street_turf(x bigint, y bigint) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN street_hash01('turf:' || x || '/' || y) < setting_num('street.gang_turf_share', 0.3) THEN floor(street_hash01('gang:' || x || '/' || y) * 3)::int END
$$;

-- GET /api/street/gangs?lon=&lat=: the gangs of the area around the point and their turf (zoom-14 tiles within 4).
CREATE FUNCTION street_gangs(lon double precision, lat double precision) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry := ST_SetSRID(ST_MakePoint(lon, lat), 4326); k text := street_tile_key(pt, 14); cx bigint; cy bigint;
        area text := street_tile_key(pt, 11); out jsonb := '[]'; g integer; turf jsonb;
BEGIN
    cx := split_part(k, '/', 1)::bigint;
    cy := split_part(k, '/', 2)::bigint;
    FOR g IN 0 .. 2 LOOP
        SELECT coalesce(jsonb_agg(jsonb_build_array(x, y)), '[]') INTO turf
        FROM generate_series(cx - 4, cx + 4) x, generate_series(cy - 4, cy + 4) y
        WHERE street_turf(x, y) = g AND street_tile_key(ST_SetSRID(ST_MakePoint((x + 0.5) / 16384.0 * 360 - 180,
              degrees(atan(sinh(pi() * (1 - 2 * (y + 0.5) / 16384.0))))), 4326), 11) = area;
        out := out || jsonb_build_array(street_gang(area, g) || jsonb_build_object('turf', turf));
    END LOOP;
    RETURN jsonb_build_object('area', area, 'gangs', out);
END $$;

-- The gang of a person, from their id (tile/tile/window/gN) and where they are, or null.
CREATE FUNCTION street_gang_of(ped text, pt geometry) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN split_part(ped, '/', 4) LIKE 'g%' AND street_turf(split_part(street_tile_key(pt, 14), '/', 1)::bigint,
                     split_part(street_tile_key(pt, 14), '/', 2)::bigint) IS NOT NULL
        THEN street_gang(street_tile_key(pt, 11), street_turf(split_part(street_tile_key(pt, 14), '/', 1)::bigint,
                     split_part(street_tile_key(pt, 14), '/', 2)::bigint)) END
$$;

-- ---- who a person is (from their id; the same every time)

CREATE FUNCTION street_profile(ped text, pt geometry) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH h AS (SELECT street_hash01(ped || ':occ') a, street_hash01(ped || ':age') b, street_hash01(ped || ':rich') c,
                      street_hash01(ped || ':bag') d, street_hash01(ped || ':alert') e, street_hash01(ped || ':fight') f,
                      street_hour(pt) hr, street_gang_of(ped, pt) gang)
    SELECT jsonb_build_object(
        'occupation', CASE WHEN gang IS NOT NULL THEN 'gang member'
                           WHEN a < 0.22 THEN 'office worker' WHEN a < 0.36 THEN 'student' WHEN a < 0.48 THEN 'shop worker'
                           WHEN a < 0.58 THEN 'tourist' WHEN a < 0.68 THEN 'builder' WHEN a < 0.76 THEN 'nurse'
                           WHEN a < 0.84 THEN 'retiree' WHEN a < 0.92 THEN 'delivery rider' WHEN a < 0.96 THEN 'business owner'
                           ELSE 'off-duty police officer' END,
        'ageRange', CASE WHEN gang IS NOT NULL THEN '18-30' WHEN b < 0.2 THEN '18-25' WHEN b < 0.45 THEN '25-35'
                         WHEN b < 0.7 THEN '35-50' WHEN b < 0.88 THEN '50-65' ELSE '65+' END,
        'doing', CASE WHEN gang IS NOT NULL THEN 'hanging around' WHEN hr < 6 THEN 'heading home'
                      WHEN hr < 10 THEN 'going to work' WHEN hr < 16 THEN (CASE WHEN d < 0.5 THEN 'running errands' ELSE 'shopping' END)
                      WHEN hr < 20 THEN 'heading home' ELSE 'out for the evening' END,
        'wealth', CASE WHEN c < 0.3 THEN 'worn' WHEN c < 0.8 THEN 'ordinary' ELSE 'well-dressed' END,
        'carrying', to_jsonb(array_remove(ARRAY[CASE WHEN d < 0.4 THEN 'bag' END, CASE WHEN e < 0.5 THEN 'phone' END,
                                                CASE WHEN c > 0.6 AND d > 0.7 THEN 'wallet showing' END], NULL)),
        'alertness', CASE WHEN e < 0.35 THEN 'on their phone' WHEN e < 0.55 THEN 'wearing headphones' WHEN e < 0.85 THEN 'aware'
                          ELSE 'watchful' END,
        'reaction', CASE WHEN gang IS NOT NULL OR a >= 0.96 OR f > 0.8 THEN 'would fight back' WHEN f > 0.45 THEN 'would shout' ELSE 'would run' END,
        'gang', gang)
    FROM h
$$;

-- Risk and reward of a crime against this person, as the page shows them (low, medium, high).
CREATE FUNCTION street_odds(profile jsonb, d double precision) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object(
        'risk', CASE WHEN profile->>'occupation' IN ('off-duty police officer', 'gang member') OR d > 0.62 THEN 'high'
                     WHEN d > 0.42 OR profile->>'reaction' = 'would fight back' THEN 'medium' ELSE 'low' END,
        'reward', CASE WHEN profile->>'wealth' = 'well-dressed' OR profile->'carrying' ? 'wallet showing' THEN 'high'
                       WHEN profile->>'wealth' = 'worn' THEN 'low' ELSE 'medium' END)
$$;

-- How hard a crime on this person is (025's, now with how alert they are and their occupation).
CREATE OR REPLACE FUNCTION street_difficulty(player bigint, c street_contacts, pt geometry, kind text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    WITH pr AS (SELECT street_profile(c.ped, pt) p)
    SELECT greatest(0.05, least(0.95,
        0.45
        + CASE c.mood WHEN 'drunk' THEN -0.2 WHEN 'tired' THEN -0.1 WHEN 'busy' THEN -0.05 WHEN 'scared' THEN 0.15
                      WHEN 'angry' THEN 0.1 ELSE 0 END
        + CASE pr.p->>'alertness' WHEN 'on their phone' THEN -0.1 WHEN 'wearing headphones' THEN -0.06 WHEN 'watchful' THEN 0.12 ELSE 0 END
        + CASE WHEN pr.p->>'occupation' IN ('off-duty police officer', 'gang member') THEN 0.12 ELSE 0 END
        + CASE WHEN street_hour(pt) BETWEEN 9 AND 20 THEN 0.05 ELSE -0.05 END
        + CASE WHEN kind = 'mug' THEN 0.05 ELSE 0 END
        - least(setting_num('street.skill_cap', 0.25), setting_num('street.skill_step', 0.012) * (SELECT street_skill FROM players WHERE id = player))))
    FROM pr
$$;

-- POST /api/street/look {ped, at, name, mood}: what the player can see of someone within reach: who they look like,
-- whether they recognise the player, and the risk and reward of a crime against them. Hidden numbers stay here.
CREATE FUNCTION street_look(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry := street_check(player, body); c street_contacts := street_contact(player, body); pr jsonb;
BEGIN
    pr := street_profile(c.ped, pt);
    RETURN pr || street_odds(pr, street_difficulty(player, c, pt, 'pickpocket'))
        || jsonb_build_object('recognises', street_recognises(player, c.ped, pt), 'contact', street_contact_json(c));
END $$;

-- ---- the actions, now with recognition, notoriety, reports and gangs (025's, wrapped)

ALTER FUNCTION street_act(bigint, jsonb) RENAME TO street_act_025;
CREATE FUNCTION street_act(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry; c street_contacts; action text := coalesce(body->>'action', ''); line text; r jsonb; gang jsonb;
BEGIN
    pt := street_check(player, body);
    c := street_contact(player, body);
    gang := street_gang_of(c.ped, pt);
    IF action IN ('talk', 'directions', 'hire', 'recruit', 'compliment', 'give') AND street_recognises(player, c.ped, pt)
       AND NOT (action = 'give' AND gang IS NOT NULL) THEN
        line := 'I know who you are. Stay away from me.';
        IF random() < setting_num('street.recognised_call', 0.35) THEN
            PERFORM street_report(player, c.ped, pt, 'recognised');
            line := line || ' (they are calling the police)';
        END IF;
        PERFORM street_set_mood(c.ped, 'scared', 10);
        UPDATE street_contacts SET mood = 'scared' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, line, NULL, NULL);
    END IF;
    IF gang IS NOT NULL AND action = 'insult' THEN
        -- you do not insult them on their turf
        PERFORM street_beating(player, gang->>'name');
        UPDATE street_contacts SET rel = greatest(-10, rel - 3), mood = 'angry' WHERE player_id = player AND ped = c.ped RETURNING * INTO c;
        RETURN street_reply(player, action, c, format('Wrong crowd. %s made you pay for that.', gang->>'name'), NULL, NULL);
    END IF;
    IF gang IS NOT NULL AND action = 'recruit' THEN
        RETURN street_reply(player, action, c, CASE WHEN street_notoriety(player) >= 20
            THEN format('You''ve got a name round here. Come see %s when you''re ready to run with us.', gang->>'name')
            ELSE 'Recruit me? Prove yourself on the street first.' END, NULL, NULL);
    END IF;
    r := street_act_025(player, body);
    IF gang IS NOT NULL AND action = 'talk' THEN
        r := r || jsonb_build_object('line', format('This is %s turf. Watch yourself.', gang->>'name'));
    END IF;
    IF action = 'insult' AND (r->>'wanted')::int > 0 AND r->>'line' LIKE '%calling the police%' THEN
        PERFORM street_report(player, c.ped, pt, 'insult');
    END IF;
    RETURN r;
END $$;

-- A gang member who catches the player takes a share of their cash.
CREATE FUNCTION street_beating(player bigint, gang text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE took bigint; bal bigint;
BEGIN
    SELECT least(cash, greatest(20, round(cash * setting_num('street.gang_beating_pct', 12) / 100)))::bigint INTO took
    FROM players WHERE id = player;
    UPDATE players SET cash = cash - took WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -took, bal, 'gang');
    RETURN took;
END $$;

ALTER FUNCTION street_resolve(bigint, jsonb) RENAME TO street_resolve_025;
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch street_challenges; r jsonb; pt geometry; pr jsonb; extra bigint := 0; bal bigint; took bigint;
        seen boolean; line text;
BEGIN
    BEGIN
        SELECT * INTO ch FROM street_challenges WHERE id = (body->>'id')::uuid AND player_id = player;
    EXCEPTION WHEN invalid_text_representation THEN
        NULL;
    END;
    pt := travel_position(player);
    r := street_resolve_025(player, body);
    IF ch.id IS NULL OR pt IS NULL OR r->>'line' = 'that was not a real try.' THEN
        RETURN r;
    END IF;
    pr := street_profile(ch.ped, pt);
    line := r->>'line';
    IF (r->>'success')::boolean THEN
        -- a well-dressed mark carries more
        IF pr->>'wealth' = 'well-dressed' THEN
            extra := round((r->>'loot')::bigint * setting_num('street.rich_mark_bonus', 0.6));
            UPDATE players SET cash = cash + extra WHERE id = player RETURNING cash INTO bal;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, extra, bal, 'street_' || ch.kind);
        END IF;
        seen := line LIKE '%Someone saw you%';
        PERFORM street_infamy(player, pt, setting_num('street.infamy_' || ch.kind, CASE ch.kind WHEN 'mug' THEN 5 ELSE 2 END)
            * CASE WHEN seen THEN setting_num('street.infamy_seen_x', 1.5) ELSE 1 END
            * CASE WHEN pr->'gang' IS NOT NULL AND pr->>'gang' <> 'null' THEN setting_num('street.infamy_gang_x', 1.5) ELSE 1 END);
        IF seen THEN
            PERFORM street_report(player, ch.ped, pt, ch.kind);
            line := line || ' A witness is calling the police.';
        END IF;
    ELSE
        PERFORM street_infamy(player, pt, setting_num('street.infamy_failed_' || ch.kind, CASE ch.kind WHEN 'mug' THEN 6 ELSE 3 END));
        IF pr->>'occupation' = 'gang member' AND NOT (r->>'caught')::boolean THEN
            took := street_beating(player, coalesce(pr->'gang'->>'name', 'the gang'));
            line := line || format(' They fought back and took $%s off you.', took);
        ELSIF pr->>'occupation' = 'off-duty police officer' AND NOT (r->>'caught')::boolean THEN
            PERFORM street_add_wanted(player, 1);
            PERFORM street_report(player, ch.ped, pt, 'officer');
            line := line || ' That was an off-duty police officer: backup is on the way.';
        ELSIF NOT (r->>'caught')::boolean THEN
            PERFORM street_report(player, ch.ped, pt, ch.kind);
        END IF;
    END IF;
    RETURN r || jsonb_build_object('loot', (r->>'loot')::bigint + extra, 'line', line,
        'cash', (SELECT cash FROM players WHERE id = player), 'wanted', street_wanted(player));
END $$;

-- GET /api/street/status: 025's, plus notoriety, the open police report and what the police did since.
CREATE OR REPLACE FUNCTION street_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE said text := street_police_settle(player);
BEGIN
    RETURN jsonb_build_object('wanted', street_wanted(player),
        'jailedUntil', (SELECT CASE WHEN jailed_until > now() THEN jailed_until END FROM players WHERE id = player),
        'skill', (SELECT street_skill FROM players WHERE id = player), 'task', street_task_json(player),
        'contacts', coalesce((SELECT jsonb_agg(street_contact_json(c) ORDER BY c.recruited DESC, c.rel DESC, c.last_at DESC)
                              FROM (SELECT * FROM street_contacts WHERE player_id = player AND last_at > now() - interval '7 days'
                                    ORDER BY recruited DESC, rel DESC, last_at DESC LIMIT 30) c), '[]'),
        'notoriety', round(street_notoriety(player)::numeric, 1), 'report', street_report_json(player), 'police', said);
END $$;

CREATE OR REPLACE FUNCTION street_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/street/gangs' AND method IN ('GET', 'POST') THEN
        RETURN street_gangs((body->>'lon')::double precision, (body->>'lat')::double precision);
    END IF;
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/street/status' AND method = 'GET' THEN
        RETURN street_status(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    PERFORM street_police_settle(player);
    CASE path
        WHEN '/api/street/act' THEN RETURN street_act(player, body);
        WHEN '/api/street/look' THEN RETURN street_look(player, body);
        WHEN '/api/street/challenge' THEN RETURN street_challenge(player, body);
        WHEN '/api/street/resolve' THEN RETURN street_resolve(player, body);
        WHEN '/api/street/deliver' THEN RETURN street_deliver(player);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- street_check as in 026, with gang members' ids (tile/tile/window/gN).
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
    IF ped !~ '^[0-9]{1,7}/[0-9]{1,7}/(L[01]|[0-9]{1,12}/(g?[0-9]{1,3}))$' THEN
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

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'street\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
