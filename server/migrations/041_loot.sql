-- Loot spots and random finds (owner, 2026-12-12; docs/LOOT.md).
--
-- * Spots: bins, dumpsters, benches and parked cars along the streets near the player, placed by the server from the
--   road data, the same for everyone (made once per zoom-17 part of the map, like 029's places).
-- * Searching: in person (loot.reach_m), takes a few seconds (the server's clock: the search is started, and opened
--   only once loot.search_ms have passed), then what was found sits in a container (032's inventory, kind 'bin') for
--   a few minutes to drag into your pockets. Each spot once per loot.cooldown_minutes per player.
-- * A parked car is broken into, a crime: a lockpick game the server sets and checks (like 030's timing game: seed,
--   difficulty, expiry, answered once, human timing, BotTiming evidence); a failure sets off the alarm (a wanted star,
--   a report: 028/034's police); success may still be seen; either way notoriety.
-- * Finds while walking: when a walk arrives, its length (checked by 016's movement rules) gives a few chances to find
--   coins, a bottle, or now and then a lost wallet or phone; at most loot.finds_per_hour an hour.
-- * A lost wallet or phone can be kept (the wallet's cash is yours, and it is a crime: notoriety) or handed in at a
--   police station (029's places) for a reward and reputation.
-- * Luck (039) raises every chance; awareness now counts too: a chance of one more thing.
-- Cash goes through loot_pay (one place to switch to physical cash when it lands, with clean or dirty).

INSERT INTO settings (key, value) VALUES
    ('loot.reach_m', '15'),
    ('loot.search_ms', '3000'),
    ('loot.cooldown_minutes', '45'),
    ('loot.container_minutes', '3'),
    ('loot.per_tile.bin', '3'),
    ('loot.per_tile.dumpster', '1'),
    ('loot.per_tile.bench', '1'),
    ('loot.per_tile.car', '3'),
    ('loot.find_per_100m', '0.05'),
    ('loot.finds_per_hour', '6'),
    ('loot.return_share', '0.25'),          -- handing in a wallet: this share of what was in it (at least return_min)
    ('loot.return_min', '20'),
    ('loot.phone_reward', '40'),
    ('loot.car.pins_min', '3'),
    ('loot.car.pins_max', '5'),
    ('loot.car.time_ms', '15000'),
    ('loot.car.seen', '0.2'),               -- a clean break-in is still seen with this chance
    ('stats.cap.awareness', '0.3')          -- 039 left awareness for later: a chance of one more find
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value WHERE settings.key = 'stats.cap.awareness';
UPDATE stat_kinds SET effect = 'spot more when searching' WHERE code = 'awareness';

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort) VALUES
    ('empty_bottle', 'Empty bottle', 'bottle', 300, 10, NULL, 0, 0, 3, 90),
    ('scrap_metal', 'Scrap metal', 'scrap', 800, 5, NULL, 0, 0, 8, 91),
    ('lost_wallet', 'Lost wallet', 'wallet', 150, 1, NULL, 0, 0, 20, 92),
    ('lost_phone', 'Lost phone', 'phone2', 120, 1, NULL, 0, 0, 60, 93)
ON CONFLICT (code) DO NOTHING;

-- What each kind of spot can give: chance per roll, how many; '$' is cash (from .. to dollars).
CREATE TABLE loot_table (
    spot    text NOT NULL,
    item    text NOT NULL,       -- an item kind, or '$'
    chance  double precision NOT NULL,
    lo      integer NOT NULL,
    hi      integer NOT NULL,
    PRIMARY KEY (spot, item)
);
ALTER TABLE loot_table ENABLE ROW LEVEL SECURITY;
INSERT INTO loot_table VALUES
    ('bin', 'empty_bottle', 0.45, 1, 3), ('bin', 'chips', 0.12, 1, 1), ('bin', 'soda', 0.08, 1, 1),
    ('bin', 'screwdriver', 0.03, 1, 1), ('bin', '$', 0.3, 1, 6), ('bin', 'lost_wallet', 0.02, 1, 1),
    ('dumpster', 'scrap_metal', 0.4, 1, 2), ('dumpster', 'empty_bottle', 0.3, 1, 4), ('dumpster', 'flashlight', 0.05, 1, 1),
    ('dumpster', 'hoodie', 0.05, 1, 1), ('dumpster', 'cap', 0.05, 1, 1), ('dumpster', 'screwdriver', 0.06, 1, 1), ('dumpster', '$', 0.15, 1, 8),
    ('bench', '$', 0.35, 1, 10), ('bench', 'sandwich', 0.1, 1, 1), ('bench', 'energy_bar', 0.1, 1, 1), ('bench', 'water', 0.1, 1, 1),
    ('bench', 'lost_wallet', 0.05, 1, 1), ('bench', 'lost_phone', 0.03, 1, 1),
    ('car', '$', 0.7, 5, 60), ('car', 'headphones', 0.2, 1, 1), ('car', 'laptop', 0.06, 1, 1), ('car', 'small_backpack', 0.1, 1, 1),
    ('car', 'watch', 0.08, 1, 1), ('car', 'flashlight', 0.15, 1, 1), ('car', 'water', 0.2, 1, 2),
    ('walk', '$', 0.6, 1, 5), ('walk', 'empty_bottle', 0.25, 1, 1), ('walk', 'lost_wallet', 0.1, 1, 1), ('walk', 'lost_phone', 0.05, 1, 1);

CREATE TABLE loot_tiles (tile text PRIMARY KEY, made_at timestamptz NOT NULL DEFAULT now(), roads integer NOT NULL DEFAULT 0);
ALTER TABLE loot_tiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE loot_spots (
    id      bigserial PRIMARY KEY,
    tile    text NOT NULL,
    kind    text NOT NULL CHECK (kind IN ('bin', 'dumpster', 'bench', 'car')),
    place   geometry(Point, 4326) NOT NULL,
    seed    text NOT NULL,
    UNIQUE (tile, seed)
);
CREATE INDEX loot_spots_place ON loot_spots USING gist (place);
ALTER TABLE loot_spots ENABLE ROW LEVEL SECURITY;

-- A player's search of a spot: started, ready (server time), opened.
CREATE TABLE loot_searches (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    spot_id     bigint NOT NULL REFERENCES loot_spots(id) ON DELETE CASCADE,
    started_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
    ready_at    timestamptz NOT NULL,
    opened_at   timestamptz,
    container   bigint
);
CREATE INDEX loot_searches_player ON loot_searches (player_id, spot_id, started_at DESC);
ALTER TABLE loot_searches ENABLE ROW LEVEL SECURITY;

-- A car break-in: the lockpick game, answered once.
CREATE TABLE loot_breakins (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    spot_id     bigint NOT NULL REFERENCES loot_spots(id) ON DELETE CASCADE,
    difficulty  double precision NOT NULL,
    params      jsonb NOT NULL,
    issued_at   timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at  timestamptz NOT NULL,
    used_at     timestamptz,
    outcome     text
);
ALTER TABLE loot_breakins ENABLE ROW LEVEL SECURITY;

-- What a player found while walking (shown once by the page).
CREATE TABLE loot_finds (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    label       text NOT NULL,
    at          timestamptz NOT NULL DEFAULT now(),
    seen        boolean NOT NULL DEFAULT false
);
CREATE INDEX loot_finds_player ON loot_finds (player_id, at DESC);
ALTER TABLE loot_finds ENABLE ROW LEVEL SECURITY;

-- Cash found or given back: the one place to change when physical cash (clean and dirty) arrives.
CREATE FUNCTION loot_pay(player bigint, amount bigint, dirty boolean, kind text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE bal bigint;
BEGIN
    IF amount <= 0 THEN
        RETURN (SELECT cash FROM players WHERE id = player);
    END IF;
    -- dirty money as marked bills once physical cash (session 1's migration 040) is there: what cannot be carried is lost
    IF dirty AND to_regprocedure('cash_dirty_add(bigint,bigint)') IS NOT NULL THEN
        EXECUTE 'SELECT cash_dirty_add($1, $2)' USING player, amount;
        SELECT cash INTO bal FROM players WHERE id = player;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, 0, bal, kind || '_dirty');
        RETURN bal;
    END IF;
    UPDATE players SET cash = cash + amount WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, amount, bal, kind || CASE WHEN dirty THEN '_dirty' ELSE '' END);
    RETURN bal;
END $$;

-- ---- spots

-- A point `metres` to the side of a road, at `f` of the way along it (side: 1 or -1).
CREATE FUNCTION loot_beside(g geometry, f double precision, metres double precision, side integer) RETURNS geometry
LANGUAGE sql IMMUTABLE AS $$
    SELECT ST_Project(ST_LineInterpolatePoint(g, f)::geography, metres,
        ST_Azimuth(ST_LineInterpolatePoint(g, greatest(0, f - 0.01)), ST_LineInterpolatePoint(g, least(1, f + 0.01))) + side * pi() / 2)::geometry
$$;

-- The spots of a zoom-17 part of the map, made once (and again when more roads have arrived since).
CREATE FUNCTION loot_make(x integer, y integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE key text := x || '/' || y; box geometry; n integer; had integer; k text; i integer; r record; f double precision;
        m double precision; kinds text[] := ARRAY['bin', 'dumpster', 'bench', 'car'];
BEGIN
    box := ST_MakeEnvelope(x / 131072.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * (y + 1) / 131072.0)))),
                           (x + 1) / 131072.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * y / 131072.0)))), 4326);
    SELECT roads INTO had FROM loot_tiles WHERE tile = key FOR UPDATE;
    SELECT count(*) INTO n FROM roads WHERE geom && box;
    IF had IS NOT NULL AND n <= had THEN
        RETURN;
    END IF;
    INSERT INTO loot_tiles (tile, roads) VALUES (key, n) ON CONFLICT (tile) DO UPDATE SET roads = EXCLUDED.roads;
    FOREACH k IN ARRAY kinds LOOP
        FOR i IN 1 .. setting_num('loot.per_tile.' || k, 1)::int LOOP
            SELECT rd.id, rd.geom INTO r FROM roads rd
            WHERE rd.geom && box AND ST_Intersects(rd.geom, box)
              AND CASE k WHEN 'car' THEN rd.kind IN ('residential', 'tertiary', 'secondary', 'unclassified', 'living_street', 'service')
                         WHEN 'bench' THEN rd.kind IN ('footway', 'pedestrian', 'path', 'residential', 'living_street', 'tertiary')
                         ELSE rd.kind NOT IN ('motorway', 'motorway_link', 'trunk', 'trunk_link') END
            ORDER BY street_hash01('loot:' || key || ':' || k || ':' || i || ':' || rd.id) LIMIT 1;
            CONTINUE WHEN r.id IS NULL;
            f := 0.1 + 0.8 * street_hash01('loot:f:' || key || ':' || k || ':' || i);
            m := CASE k WHEN 'car' THEN 3.5 WHEN 'bench' THEN 4 WHEN 'bin' THEN 6 ELSE 10 END;
            INSERT INTO loot_spots (tile, kind, place, seed)
            SELECT key, k, p, k || ':' || i FROM (SELECT loot_beside(r.geom, f, m, CASE WHEN street_hash01('loot:s:' || key || k || i) < 0.5 THEN 1 ELSE -1 END) p) q
            WHERE ST_Intersects(p, ST_Expand(box, 0.0005))
            ON CONFLICT (tile, seed) DO NOTHING;
        END LOOP;
    END LOOP;
END $$;

CREATE FUNCTION loot_tile_xy(pt geometry) RETURNS integer[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY[floor((ST_X(pt) + 180) / 360 * 131072)::int,
                 floor((1 - ln(tan(radians(ST_Y(pt))) + 1 / cos(radians(ST_Y(pt)))) / pi()) / 2 * 131072)::int]
$$;

-- POST /api/loot/near {lon, lat}: the spots round a point (made on the way), with when each can be searched again by
-- this player, and what they found while walking since the last time (shown once).
CREATE FUNCTION loot_near(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry; t integer[]; dx integer; dy integer; finds jsonb;
BEGIN
    BEGIN
        pt := ST_SetSRID(ST_MakePoint((body->>'lon')::double precision, (body->>'lat')::double precision), 4326);
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'where?');
    END;
    IF pt IS NULL OR ST_X(pt) NOT BETWEEN -180 AND 180 OR ST_Y(pt) NOT BETWEEN -85 AND 85 THEN
        PERFORM api_fail(400, 'where?');
    END IF;
    t := loot_tile_xy(pt);
    FOR dx IN -1 .. 1 LOOP
        FOR dy IN -1 .. 1 LOOP
            PERFORM loot_make(t[1] + dx, t[2] + dy);
        END LOOP;
    END LOOP;
    SELECT coalesce(jsonb_agg(f.label ORDER BY f.id), '[]') INTO finds FROM loot_finds f WHERE f.player_id = player AND NOT f.seen;
    UPDATE loot_finds SET seen = true WHERE player_id = player AND NOT seen;
    RETURN jsonb_build_object('spots', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind,
            'lon', round(ST_X(s.place)::numeric, 7)::float8, 'lat', round(ST_Y(s.place)::numeric, 7)::float8,
            'again', (SELECT max(ls.started_at) + make_interval(mins => setting_num('loot.cooldown_minutes', 45)::int)
                      FROM loot_searches ls WHERE ls.player_id = player AND ls.spot_id = s.id
                      HAVING max(ls.started_at) > now() - make_interval(mins => setting_num('loot.cooldown_minutes', 45)::int))) ORDER BY s.id)
        FROM loot_spots s WHERE s.place && ST_Expand(pt, 0.004)), '[]'),
        'finds', finds);
END $$;

-- The spot, in reach of the player, not on cooldown for them; or a refusal.
CREATE FUNCTION loot_spot_here(player bigint, body jsonb) RETURNS loot_spots
LANGUAGE plpgsql AS $$
DECLARE s loot_spots; here geometry := travel_position(player);
BEGIN
    BEGIN
        SELECT * INTO s FROM loot_spots WHERE id = (body->>'spot')::bigint;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which?');
    END;
    IF s.id IS NULL THEN
        PERFORM api_fail(404, 'nothing there');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
        PERFORM api_fail(423, 'you are in jail');
    END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving' AND arrive_at > now()) THEN
        PERFORM api_fail(409, 'stop walking first');
    END IF;
    IF here IS NULL OR NOT ST_DWithin(here::geography, s.place::geography, setting_num('loot.reach_m', 15)) THEN
        PERFORM api_fail(403, format('walk closer: you have to be within %s m', setting_num('loot.reach_m', 15)));
    END IF;
    RETURN s;
END $$;

-- Rolls what a spot gives into a new container there (cash paid at once). The container's id, or NULL if nothing,
-- and the cash, as (container, cash).
CREATE FUNCTION loot_roll(player bigint, s loot_spots, what text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE c bigint; n integer := 0; cash bigint := 0; r loot_table; luck double precision := stat_bonus(player, 'luck');
        extra boolean := random() < stat_bonus(player, 'awareness'); q integer; took text[] := ARRAY[]::text[];
BEGIN
    INSERT INTO inventories (kind, label, place, slots, expires_at)
    VALUES (CASE WHEN what = 'car' THEN 'car' ELSE 'bin' END,
            CASE what WHEN 'bin' THEN 'Bin' WHEN 'dumpster' THEN 'Dumpster' WHEN 'bench' THEN 'Under the bench' ELSE 'The car' END,
            s.place, 6, now() + make_interval(mins => setting_num('loot.container_minutes', 3)::int))
    RETURNING id INTO c;
    FOR r IN SELECT * FROM loot_table WHERE spot = what ORDER BY random() LOOP
        IF random() < r.chance * (1 + luck) OR (extra AND n = 0 AND r.item <> '$') THEN
            IF r.item <> '$' AND r.item <> 'lost_wallet' THEN
                extra := false;
            END IF;
            q := r.lo + floor(random() * (r.hi - r.lo + 1))::int;
            IF r.item = '$' THEN
                cash := cash + q;
            ELSIF n < 6 THEN
                INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (c, n, r.item, q,
                    CASE r.item WHEN 'lost_wallet' THEN jsonb_build_object('cash', 15 + floor(random() * 90)::int, 'owner', loot_owner_name())
                                WHEN 'lost_phone' THEN jsonb_build_object('owner', loot_owner_name()) ELSE '{}' END);
                n := n + 1;
                took := took || (SELECT label FROM item_kinds WHERE code = r.item);
            END IF;
        END IF;
    END LOOP;
    IF n = 0 THEN
        DELETE FROM inventories WHERE id = c;
        c := NULL;
    END IF;
    IF cash > 0 THEN
        PERFORM loot_pay(player, cash, what = 'car', 'found');
    END IF;
    RETURN jsonb_build_object('container', c, 'cash', cash, 'things', to_jsonb(took));
END $$;

-- A made-up owner for a lost wallet or phone (street.ts's kind of names: ours, brand-checked with the people's names).
CREATE FUNCTION loot_owner_name() RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT (ARRAY['Ada', 'Bo', 'Cass', 'Dev', 'Eli', 'Fay', 'Gus', 'Hana', 'Ivo', 'Jun', 'Kit', 'Lena', 'Milo', 'Nia', 'Oren', 'Pia'])[1 + floor(random() * 16)::int]
        || ' ' || (ARRAY['Branby', 'Calder', 'Dunmore', 'Fenwick', 'Galloway', 'Hartley', 'Ingram', 'Kessler', 'Lowry', 'Marlow', 'Norcott', 'Pembry'])[1 + floor(random() * 12)::int]
$$;

-- POST /api/loot/search {spot}: start looking (a few seconds by the server's clock). Not a parked car (that is a
-- break-in).
CREATE FUNCTION loot_search(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s loot_spots := loot_spot_here(player, body); ls loot_searches;
BEGIN
    IF s.kind = 'car' THEN
        PERFORM api_fail(409, 'that is a parked car: break in, or leave it');
    END IF;
    SELECT * INTO ls FROM loot_searches WHERE player_id = player AND spot_id = s.id ORDER BY started_at DESC LIMIT 1;
    IF ls.id IS NOT NULL AND ls.opened_at IS NULL AND ls.started_at > now() - interval '1 minute' THEN
        RETURN jsonb_build_object('spot', s.id, 'readyAt', ls.ready_at, 'ms', greatest(0, round(extract(epoch FROM ls.ready_at - clock_timestamp()) * 1000))::bigint);
    END IF;
    IF ls.id IS NOT NULL AND ls.started_at > now() - make_interval(mins => setting_num('loot.cooldown_minutes', 45)::int) THEN
        PERFORM api_fail(429, 'you looked there already: nothing new yet');
    END IF;
    INSERT INTO loot_searches (player_id, spot_id, ready_at)
    VALUES (player, s.id, clock_timestamp() + make_interval(secs => setting_num('loot.search_ms', 3000) / 1000.0)) RETURNING * INTO ls;
    RETURN jsonb_build_object('spot', s.id, 'readyAt', ls.ready_at, 'ms', setting_num('loot.search_ms', 3000)::bigint);
END $$;

-- POST /api/loot/open {spot}: once the search's time is up (the server's clock), what was found.
CREATE FUNCTION loot_open(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s loot_spots := loot_spot_here(player, body); ls loot_searches; r jsonb;
BEGIN
    SELECT * INTO ls FROM loot_searches WHERE player_id = player AND spot_id = s.id ORDER BY started_at DESC LIMIT 1 FOR UPDATE;
    IF ls.id IS NULL OR ls.opened_at IS NOT NULL OR ls.started_at < now() - interval '1 minute' THEN
        PERFORM api_fail(404, 'search it first');
    END IF;
    IF clock_timestamp() < ls.ready_at THEN
        PERFORM api_fail(409, 'still looking');
    END IF;
    r := loot_roll(player, s, s.kind);
    UPDATE loot_searches SET opened_at = clock_timestamp(), container = (r->>'container')::bigint WHERE id = ls.id;
    RETURN jsonb_build_object('container', r->'container', 'things', r->'things', 'found', (r->>'cash')::bigint,
        'cash', (SELECT cash FROM players WHERE id = player), 'line', loot_line(r));
END $$;

CREATE FUNCTION loot_line(r jsonb) RETURNS text LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN (r->>'cash')::int = 0 AND jsonb_array_length(r->'things') = 0 THEN 'Nothing worth taking.'
        ELSE 'You find: ' || array_to_string(ARRAY(SELECT x FROM jsonb_array_elements_text(r->'things') x)
            || CASE WHEN (r->>'cash')::int > 0 THEN ARRAY['$' || (r->>'cash')] ELSE ARRAY[]::text[] END, ', ') || '.' END
$$;

-- POST /api/loot/breakin {spot}: a parked car, a crime: the lockpick game (pins: tap while the pick is in the zone).
CREATE FUNCTION loot_breakin(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s loot_spots := loot_spot_here(player, body); d double precision; seed bigint; g jsonb; b loot_breakins; k integer;
        rounds jsonb := '[]'; per double precision; w double precision; p double precision; r integer;
BEGIN
    IF s.kind <> 'car' THEN
        PERFORM api_fail(409, 'search it instead');
    END IF;
    IF NOT guest_can(player, 'street_crime') THEN
        PERFORM api_fail(403, guest_message('street_crime'));
    END IF;
    IF EXISTS (SELECT 1 FROM loot_searches WHERE player_id = player AND spot_id = s.id
               AND started_at > now() - make_interval(mins => setting_num('loot.cooldown_minutes', 45)::int)) THEN
        PERFORM api_fail(429, 'you have been at that car already');
    END IF;
    IF EXISTS (SELECT 1 FROM loot_breakins WHERE player_id = player AND issued_at > now() - make_interval(secs => setting_num('street.crime_cooldown_s', 120))) THEN
        PERFORM api_fail(429, 'lie low for a bit before trying again');
    END IF;
    d := greatest(0.05, least(0.95, 0.35 + 0.4 * street_hash01('car:' || s.id) - stat_bonus(player, 'dexterity')));
    seed := floor(random() * 2147483647)::bigint;
    r := round(setting_num('loot.car.pins_min', 3) + (setting_num('loot.car.pins_max', 5) - setting_num('loot.car.pins_min', 3)) * d);
    per := round(1500 - 600 * d);
    w := 0.28 - 0.12 * d;
    FOR k IN 0 .. r - 1 LOOP
        p := street_hash01(seed || ':z' || k) * (1 - w);
        rounds := rounds || jsonb_build_object('phase', round(street_hash01(seed || ':ph' || k)::numeric, 3),
            'lo', round(p::numeric, 3), 'hi', round((p + w)::numeric, 3));
    END LOOP;
    g := jsonb_build_object('rounds', rounds, 'periodMs', per, 'gapMs', 600, 'firstMs', 600,
        'timeMs', setting_num('loot.car.time_ms', 15000));
    INSERT INTO loot_breakins (player_id, spot_id, difficulty, params, expires_at)
    VALUES (player, s.id, d, g, clock_timestamp() + make_interval(secs => ((g->>'timeMs')::double precision + setting_num('street.challenge_grace_ms', 2500)) / 1000.0))
    RETURNING * INTO b;
    INSERT INTO loot_searches (player_id, spot_id, ready_at, opened_at) VALUES (player, s.id, clock_timestamp(), clock_timestamp());
    RETURN jsonb_build_object('id', b.id, 'difficulty', round(d::numeric, 2)::float8, 'timeMs', (g->>'timeMs')::bigint,
        'rounds', g->'rounds', 'periodMs', per::bigint, 'gapMs', 600, 'firstMs', 600);
END $$;

-- POST /api/loot/pick {id, taps: [ms...]}: one tap a pin, checked like 030's timing game.
CREATE FUNCTION loot_pick(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE b loot_breakins; s loot_spots; real_ms double precision; prm jsonb; n integer; total integer; k integer; tm double precision;
        cue double precision; quick integer := 0; bad boolean := false; hits integer := 0; last_t double precision := 0;
        pos double precision; ok boolean; r jsonb := '{}'; line text; w integer; seen boolean := false;
BEGIN
    BEGIN
        SELECT * INTO b FROM loot_breakins WHERE id = (body->>'id')::uuid AND player_id = player FOR UPDATE;
    EXCEPTION WHEN invalid_text_representation THEN
        PERFORM api_fail(404, 'no such attempt');
    END;
    IF b.id IS NULL THEN
        PERFORM api_fail(404, 'no such attempt');
    END IF;
    IF b.used_at IS NOT NULL THEN
        PERFORM api_fail(409, 'that attempt is over');
    END IF;
    SELECT * INTO s FROM loot_spots WHERE id = b.spot_id;
    real_ms := extract(epoch FROM clock_timestamp() - b.issued_at) * 1000;
    UPDATE loot_breakins SET used_at = clock_timestamp() WHERE id = b.id;
    prm := b.params;
    total := jsonb_array_length(prm->'rounds');
    n := jsonb_array_length(coalesce(body->'taps', '[]'));
    cue := (prm->>'firstMs')::double precision;
    IF n > total THEN
        bad := true;
    END IF;
    FOR k IN 0 .. least(n, total) - 1 LOOP
        tm := (body->'taps'->>k)::double precision;
        IF tm IS NULL OR tm < cue OR tm > (prm->>'timeMs')::double precision THEN
            bad := true;
            EXIT;
        END IF;
        IF tm - cue < setting_num('street.human_ms', 130) THEN
            quick := quick + 1;
        END IF;
        pos := errand_marker(tm, cue, (prm->>'periodMs')::double precision, (prm->'rounds'->k->>'phase')::double precision);
        IF pos BETWEEN (prm->'rounds'->k->>'lo')::double precision - 0.02 AND (prm->'rounds'->k->>'hi')::double precision + 0.02 THEN
            hits := hits + 1;
        END IF;
        cue := tm + (prm->>'gapMs')::double precision;
        last_t := tm;
    END LOOP;
    IF last_t > real_ms + 1500 THEN
        bad := true;
    END IF;
    IF bad OR quick >= 2 THEN
        UPDATE loot_breakins SET outcome = 'refused' WHERE id = b.id;
        PERFORM ac_record(player, 'BotTiming', greatest(quick, 1), 1,
            format('car break-in: %s quick reactions%s, claimed %s ms in %s ms', quick, CASE WHEN bad THEN ', impossible answer' ELSE '' END,
                   round(last_t), round(real_ms)), '');
        RETURN jsonb_build_object('success', false, 'line', 'That was not a real try.', 'container', NULL, 'cash', (SELECT cash FROM players WHERE id = player),
            'wanted', street_wanted(player));
    END IF;
    ok := clock_timestamp() <= b.expires_at AND hits >= total;
    IF ok THEN
        r := loot_roll(player, s, 'car');
        PERFORM street_infamy(player, s.place, 3);
        line := 'The lock gives. ' || loot_line(r);
        IF random() < setting_num('loot.car.seen', 0.2) THEN
            seen := true;
            w := street_add_wanted(player, 1);
            PERFORM street_report(player, NULL, s.place, 'car break-in');
            line := line || ' Someone saw you, though.';
        END IF;
    ELSE
        w := street_add_wanted(player, 1);
        PERFORM street_infamy(player, s.place, 4);
        PERFORM street_report(player, NULL, s.place, 'car alarm');
        line := 'The alarm goes off! Someone is calling the police.';
    END IF;
    UPDATE loot_breakins SET outcome = CASE WHEN ok THEN 'success' ELSE 'failed' END WHERE id = b.id;
    RETURN jsonb_build_object('success', ok, 'line', line, 'container', r->'container', 'cash', (SELECT cash FROM players WHERE id = player),
        'wanted', street_wanted(player));
END $$;

-- ---- lost wallets and phones

-- POST /api/loot/keep {slot}: empty a lost wallet into your own pockets (a crime: notoriety; the cash is dirty).
CREATE FUNCTION loot_keep(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); it inv_items; amount bigint; here geometry := travel_position(player);
BEGIN
    BEGIN
        SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = (body->>'slot')::int FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which?');
    END;
    IF it.kind IS DISTINCT FROM 'lost_wallet' THEN
        PERFORM api_fail(409, 'only a lost wallet can be emptied');
    END IF;
    amount := coalesce((it.meta->>'cash')::bigint, 0);
    UPDATE inv_items SET kind = 'wallet', meta = '{}' WHERE inventory_id = mine AND slot = it.slot;
    PERFORM loot_pay(player, amount, true, 'kept_wallet');
    IF here IS NOT NULL THEN
        PERFORM street_infamy(player, here, 1);
    END IF;
    RETURN inv_view(player, NULL, format('You keep the $%s that was in %s''s wallet.', amount, coalesce(it.meta->>'owner', 'someone')));
END $$;

-- POST /api/loot/return {slot}: hand a lost wallet or phone in at a police station (in reach): a reward and +1
-- reputation; the cash in the wallet goes back to its owner.
CREATE FUNCTION loot_return(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE mine bigint := inv_player(player); it inv_items; reward bigint; here geometry := travel_position(player);
BEGIN
    BEGIN
        SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = (body->>'slot')::int FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which?');
    END;
    IF it.kind IS NULL OR it.kind NOT IN ('lost_wallet', 'lost_phone') THEN
        PERFORM api_fail(409, 'hand in a lost wallet or phone');
    END IF;
    IF here IS NULL OR NOT EXISTS (SELECT 1 FROM venues v WHERE v.kind = 'police' AND v.place && ST_Expand(here, 0.002)
                                   AND ST_DWithin(v.place::geography, here::geography, setting_num('places.reach_m', 40))) THEN
        PERFORM api_fail(403, 'hand it in at a police station');
    END IF;
    reward := CASE WHEN it.kind = 'lost_phone' THEN setting_num('loot.phone_reward', 40)::bigint
        ELSE greatest(setting_num('loot.return_min', 20)::bigint, round(coalesce((it.meta->>'cash')::bigint, 0) * setting_num('loot.return_share', 0.25))) END;
    DELETE FROM inv_items WHERE inventory_id = mine AND slot = it.slot;
    PERFORM loot_pay(player, reward, false, 'returned_reward');
    UPDATE players SET reputation = reputation + 1 WHERE id = player;
    RETURN inv_view(player, NULL, format('%s gets it back. The officer hands you a $%s reward (+1 reputation).',
        coalesce(it.meta->>'owner', 'Its owner'), reward));
END $$;

-- ---- finds while walking

-- When a walk arrives: a chance per 100 m walked (the server's own route length), capped an hour.
CREATE FUNCTION loot_walk_finds() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE k integer; n integer; got integer; r loot_table; q integer; mine bigint; s integer; luck double precision;
BEGIN
    IF NEW.mode <> 'walk' THEN
        RETURN NEW;
    END IF;
    luck := stat_bonus(NEW.player_id, 'luck');
    SELECT count(*) INTO got FROM loot_finds WHERE player_id = NEW.player_id AND at > now() - interval '1 hour';
    FOR k IN 1 .. least(50, floor(NEW.length_m / 100)::int) LOOP
        EXIT WHEN got >= setting_num('loot.finds_per_hour', 6);
        CONTINUE WHEN random() >= setting_num('loot.find_per_100m', 0.05) * (1 + luck);
        SELECT * INTO r FROM loot_table WHERE spot = 'walk' ORDER BY random() * (1 / chance) LIMIT 1;
        q := r.lo + floor(random() * (r.hi - r.lo + 1))::int;
        IF r.item = '$' THEN
            PERFORM loot_pay(NEW.player_id, q, false, 'found');
            INSERT INTO loot_finds (player_id, label) VALUES (NEW.player_id, format('You found $%s on the pavement.', q));
        ELSE
            mine := inv_player(NEW.player_id);
            SELECT g INTO s FROM generate_series(0, inv_slots((SELECT x FROM inventories x WHERE x.id = mine)) - 1) g
            WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = mine AND i.slot = g) ORDER BY g LIMIT 1;
            IF s IS NULL THEN
                INSERT INTO loot_finds (player_id, label) VALUES (NEW.player_id,
                    format('You saw a %s on the ground, but your pockets are full.', lower((SELECT label FROM item_kinds WHERE code = r.item))));
            ELSE
                INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (mine, s, r.item, 1,
                    CASE r.item WHEN 'lost_wallet' THEN jsonb_build_object('cash', 15 + floor(random() * 90)::int, 'owner', loot_owner_name())
                                WHEN 'lost_phone' THEN jsonb_build_object('owner', loot_owner_name()) ELSE '{}' END);
                INSERT INTO loot_finds (player_id, label) VALUES (NEW.player_id,
                    format('You found a %s and picked it up.', lower((SELECT label FROM item_kinds WHERE code = r.item))));
            END IF;
        END IF;
        got := got + 1;
    END LOOP;
    RETURN NEW;
END $$;
CREATE TRIGGER trips_loot AFTER UPDATE OF status ON trips FOR EACH ROW
    WHEN (OLD.status = 'moving' AND NEW.status = 'arrived') EXECUTE FUNCTION loot_walk_finds();

-- ---- routes

CREATE FUNCTION loot_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/loot/near' THEN RETURN loot_near(player, body);
        WHEN '/api/loot/search' THEN RETURN loot_search(player, body);
        WHEN '/api/loot/open' THEN RETURN loot_open(player, body);
        WHEN '/api/loot/breakin' THEN RETURN loot_breakin(player, body);
        WHEN '/api/loot/pick' THEN RETURN loot_pick(player, body);
        WHEN '/api/loot/keep' THEN RETURN loot_keep(player, body);
        WHEN '/api/loot/return' THEN RETURN loot_return(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

ALTER FUNCTION social_request(bigint, text, text, jsonb) RENAME TO social_request_039;
CREATE FUNCTION social_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/loot/%' THEN
        RETURN loot_request(player, method, path, body);
    END IF;
    RETURN social_request_039(player, method, path, body);
END $$;
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_039;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/loot/%' THEN
        RETURN social_request(api_player_of(token), method, path, body);
    END IF;
    RETURN api_route_039(method, path, query, body, token, ip);
END $$;

-- old searches, break-ins and finds go after a week
CREATE OR REPLACE FUNCTION street_cleanup() RETURNS void
LANGUAGE sql AS $$
    DELETE FROM street_contacts WHERE last_at < now() - interval '7 days';
    DELETE FROM street_challenges WHERE issued_at < now() - interval '7 days';
    DELETE FROM street_tasks WHERE created_at < now() - interval '7 days';
    DELETE FROM street_peds WHERE last_at < now() - interval '1 day';
    DELETE FROM loot_searches WHERE started_at < now() - interval '7 days';
    DELETE FROM loot_breakins WHERE issued_at < now() - interval '7 days';
    DELETE FROM loot_finds WHERE at < now() - interval '7 days';
$$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'loot\_%' OR p.proname LIKE 'social\_request%'
                   OR p.proname LIKE 'api\_route%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
