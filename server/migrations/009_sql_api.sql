-- The game API in SQL, for Supabase until the OkayScript server can run there (owner, 2026-12-12: "we can do sql now
-- while we wait for webassembly"). It answers the same paths with the same JSON as server/game/api.okay, through ONE
-- function the browser calls over Supabase's REST interface: POST /rest/v1/rpc/openwar_api with
--   {"method": "GET", "path": "/api/me", "query": {"bbox": "..."}, "body": {...}, "token": "<session token>"}
-- and gets {"status": 200, "body": <the same JSON the server sends>}. Each query below is the one the OkayScript
-- handler sends (game/auth, property, map, economy); when the OkayScript server runs as an Edge Function, the page's
-- config.json points back at it and this file can be dropped.
--
-- Differences from the OkayScript server, on purpose:
-- * New passwords are hashed with bcrypt (pgcrypto's crypt with gen_salt('bf', 10)): PBKDF2 with 600,000 rounds is not
--   possible in SQL. The OkayScript server already reads bcrypt hashes and re-hashes them with PBKDF2 at the next
--   sign-in, so accounts made here keep working there. Accounts made by the OkayScript server (PBKDF2, Argon2id)
--   cannot sign in here; there are none on Supabase yet.
-- * Rate limits are per address from the X-Forwarded-For header PostgREST passes on, per minute, in a table.
-- * /api/stream (SSE) and /internal/* are not here: the page uses Supabase Realtime (008_realtime.sql).
--
-- Security: api_call is SECURITY DEFINER and runs with its owner's rights (the game's role, which owns the tables), with
-- a fixed search_path; it is the only OpenWar function anon may execute (deploy/supabase_api.sql); every other api_*
-- function is closed to PUBLIC below. The tables keep RLS with no policies (004_lockdown.sql), so the Data API still cannot read
-- them directly. Session tokens are 32 random bytes from pgcrypto, stored as their SHA-256, as the server does.

CREATE TABLE IF NOT EXISTS rate_limits (
    key text NOT NULL,
    window_start timestamptz NOT NULL,
    hits integer NOT NULL DEFAULT 0,
    PRIMARY KEY (key, window_start)
);
ALTER TABLE rate_limits ENABLE ROW LEVEL SECURITY;

-- An API error: the status goes in DETAIL, the message is the error's text.
CREATE OR REPLACE FUNCTION api_fail(status integer, message text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION USING ERRCODE = 'OWAPI', MESSAGE = message, DETAIL = status::text;
END $$;

-- At most `per_minute` hits for `key` in the current minute; older windows are cleaned as we go.
CREATE OR REPLACE FUNCTION api_limit(bucket text, per_minute integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer;
BEGIN
    INSERT INTO rate_limits AS r (key, window_start, hits) VALUES (bucket, date_trunc('minute', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1
    RETURNING r.hits INTO n;
    IF random() < 0.01 THEN
        DELETE FROM rate_limits WHERE window_start < now() - interval '10 minutes';
    END IF;
    IF n > per_minute THEN
        PERFORM api_fail(429, 'too many sign-in attempts; wait a little');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION api_player_of(token text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE pid bigint; banned boolean;
BEGIN
    IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN
        RETURN 0;
    END IF;
    SELECT s.player_id, coalesce(pl.banned_until > now(), false) INTO pid, banned
    FROM sessions s JOIN players pl ON pl.id = s.player_id
    WHERE s.token_hash = digest(token, 'sha256') AND s.expires_at > now();
    IF pid IS NULL OR banned THEN
        RETURN 0;
    END IF;
    UPDATE players SET last_seen_at = now() WHERE players.id = pid AND last_seen_at < now() - interval '1 minute';
    RETURN pid;
END $$;

CREATE OR REPLACE FUNCTION api_new_session(player bigint) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE token text := encode(gen_random_bytes(32), 'hex');
BEGIN
    INSERT INTO sessions (token_hash, player_id, expires_at) VALUES (digest(token, 'sha256'), player, now() + interval '30 days');
    RETURN token;
END $$;

CREATE OR REPLACE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    SELECT jsonb_build_object('id', pl.id, 'username', pl.username, 'cash', pl.cash, 'level', pl.level, 'xp', pl.xp,
        'reputation', pl.reputation, 'isAdmin', pl.is_admin, 'protectedUntil', pl.protected_until,
        'homeRegion', pl.home_region_id,
        'properties', (SELECT count(*) FROM properties WHERE owner_player_id = pl.id),
        'incomePerHour', (SELECT coalesce(round(sum(property_income(x) - property_expenses(x))), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'netWorth', pl.cash + (SELECT coalesce(sum(property_value(x)), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'channel', 'openwar:p:' || pl.channel_key)
    INTO r FROM players pl WHERE pl.id = player;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION api_token_reply(token text) RETURNS jsonb
LANGUAGE sql AS $$ SELECT jsonb_build_object('token', token, 'player', api_profile(api_player_of(token))) $$;

CREATE OR REPLACE FUNCTION api_register(body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := coalesce(body->>'username', ''); p text := coalesce(body->>'password', ''); id bigint; cash bigint;
BEGIN
    IF u !~ '^[A-Za-z0-9_-]{3,20}$' THEN
        PERFORM api_fail(400, 'usernames are 3 to 20 letters, digits, _ or -');
    END IF;
    IF octet_length(p) < 8 OR octet_length(p) > 72 THEN
        PERFORM api_fail(400, 'passwords are 8 to 72 characters');
    END IF;
    INSERT INTO players (username, password_hash, cash, protected_until, home_region_id)
    SELECT u, crypt(p, gen_salt('bf', 10)), setting_num('economy.starting_cash', 250000)::bigint,
           now() + make_interval(hours => setting_num('players.new_protection_hours', 72)::int),
           (SELECT min(r.id) FROM regions r WHERE r.active)
    ON CONFLICT DO NOTHING RETURNING players.id, players.cash INTO id, cash;
    IF id IS NULL THEN
        PERFORM api_fail(409, 'that username is taken');
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (id, cash, cash, 'signup');
    RETURN api_token_reply(api_new_session(id));
END $$;

CREATE OR REPLACE FUNCTION api_login(body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := coalesce(body->>'username', ''); p text := coalesce(body->>'password', '');
        pl record;
BEGIN
    SELECT id, password_hash, coalesce(banned_until > now(), false) AS banned, ban_reason INTO pl
    FROM players WHERE lower(username) = lower(u);
    IF pl.id IS NULL THEN
        -- the same work as a real check, so a missing name takes as long as a wrong password
        PERFORM crypt(p, '$2a$10$abcdefghijklmnopqrstuu');
        PERFORM api_fail(401, 'wrong username or password');
    END IF;
    IF pl.password_hash NOT LIKE '$2%' OR pl.password_hash <> crypt(p, pl.password_hash) THEN
        PERFORM api_fail(401, 'wrong username or password');
    END IF;
    IF pl.banned THEN
        PERFORM api_fail(403, 'this account is suspended: ' || coalesce(pl.ban_reason, ''));
    END IF;
    RETURN api_token_reply(api_new_session(pl.id));
END $$;

CREATE OR REPLACE FUNCTION api_property(id bigint, viewer bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    SELECT jsonb_build_object(
        'id', p.id, 'code', 'P-' || p.id, 'osm', p.osm_type || p.osm_id, 'region', p.region_id,
        'category', p.category, 'categoryLabel', c.label, 'name', p.name, 'street', p.street,
        'housenumber', p.housenumber, 'areaM2', round(p.area_m2), 'levels', p.levels,
        'lon', ST_X(p.centroid), 'lat', ST_Y(p.centroid),
        'block', p.block_key, 'neighbourhood', p.hood_key, 'district', p.district_key,
        'owner', CASE WHEN o.id IS NULL THEN NULL ELSE jsonb_build_object('id', o.id, 'username', o.username) END,
        'mine', coalesce(p.owner_player_id = viewer, false),
        'security', p.security, 'condition', p.condition, 'upgradeLevel', p.upgrade_level,
        'maxUpgrade', 5, 'minLevel', c.min_level,
        'value', property_value(p), 'incomePerHour', round(property_income(p)::numeric, 2),
        'expensesPerHour', round(property_expenses(p)::numeric, 2),
        'storage', round(property_floor_area(p) * c.storage_per_m2), 'influence', c.influence,
        'upgradeCost', CASE WHEN p.upgrade_level < 5 THEN (property_value(p) * 0.3 * (p.upgrade_level + 1))::bigint END,
        'acquiredAt', p.acquired_at, 'lastPrice', p.last_price)
    INTO r
    FROM properties p JOIN categories c ON c.code = p.category LEFT JOIN players o ON o.id = p.owner_player_id
    WHERE p.id = api_property.id;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION api_debit(player bigint, amount bigint, kind text, ref_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE bal bigint;
BEGIN
    UPDATE players SET cash = cash - amount WHERE id = player AND cash >= amount RETURNING cash INTO bal;
    IF bal IS NULL THEN
        PERFORM api_fail(402, 'not enough cash');
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (player, -amount, bal, kind, ref_id);
END $$;

CREATE OR REPLACE FUNCTION api_credit(player bigint, amount bigint, kind text, ref_id bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE bal bigint;
BEGIN
    UPDATE players SET cash = cash + amount WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id) VALUES (player, amount, bal, kind, ref_id);
END $$;

CREATE OR REPLACE FUNCTION api_add_xp(player bigint, gained bigint) RETURNS void
LANGUAGE sql AS $$
    UPDATE players SET xp = xp + gained, level = greatest(level, floor(sqrt((xp + gained) / 250.0))::int + 1)
    WHERE id = player
$$;

CREATE OR REPLACE FUNCTION api_buy(id bigint, player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE owned boolean; price bigint; min_level integer; lvl integer; region bigint;
BEGIN
    SELECT p.owner_player_id IS NOT NULL OR p.owner_family_id IS NOT NULL, property_value(p), c.min_level,
           (SELECT level FROM players WHERE players.id = player), p.region_id
    INTO owned, price, min_level, lvl, region
    FROM properties p JOIN categories c ON c.code = p.category WHERE p.id = api_buy.id FOR UPDATE OF p;
    IF owned IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF owned THEN
        PERFORM api_fail(409, 'this property is already owned');
    END IF;
    IF lvl < min_level THEN
        PERFORM api_fail(403, 'this kind of business unlocks at level ' || min_level);
    END IF;
    PERFORM api_debit(player, price, 'purchase', id);
    UPDATE properties SET owner_player_id = player, acquired_at = now(), last_price = price,
        income_paid_at = now(), income_carry = 0, version = version + 1 WHERE properties.id = api_buy.id;
    PERFORM api_add_xp(player, 10 + price / 2000);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (region, NULL, 'property.owner', jsonb_build_object('id', id, 'owner', player));
    RETURN price;
END $$;

CREATE OR REPLACE FUNCTION api_sell(id bigint, player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE owner bigint; back bigint; region bigint; pending bigint; amount bigint; found_it boolean := false;
BEGIN
    SELECT true, p.owner_player_id, (property_value(p) * setting_num('economy.sell_back_ratio', 0.7))::bigint, p.region_id,
           floor((property_income(p) - property_expenses(p))
                 * extract(epoch FROM (now() - coalesce(p.income_paid_at, now()))) / 3600.0 + p.income_carry)::bigint
    INTO found_it, owner, back, region, pending
    FROM properties p WHERE p.id = api_sell.id FOR UPDATE;
    IF NOT coalesce(found_it, false) THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF owner IS NULL OR owner <> player THEN
        PERFORM api_fail(403, 'you do not own this property');
    END IF;
    amount := greatest(back + pending, 0);
    UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, upgrade_level = 0, security = 0,
        income_paid_at = NULL, income_carry = 0, version = version + 1 WHERE properties.id = api_sell.id;
    PERFORM api_credit(player, amount, 'sale', id);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (region, NULL, 'property.owner', jsonb_build_object('id', id, 'owner', NULL));
    RETURN amount;
END $$;

CREATE OR REPLACE FUNCTION api_upgrade(id bigint, player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE owner bigint; lvl integer; cost bigint; found_it boolean := false;
BEGIN
    SELECT true, p.owner_player_id, p.upgrade_level, (property_value(p) * 0.3 * (p.upgrade_level + 1))::bigint
    INTO found_it, owner, lvl, cost
    FROM properties p WHERE p.id = api_upgrade.id FOR UPDATE;
    IF NOT coalesce(found_it, false) THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF owner IS NULL OR owner <> player THEN
        PERFORM api_fail(403, 'you do not own this property');
    END IF;
    IF lvl >= 5 THEN
        PERFORM api_fail(409, 'this property is fully upgraded');
    END IF;
    PERFORM api_debit(player, cost, 'upgrade', id);
    UPDATE properties SET upgrade_level = upgrade_level + 1, version = version + 1 WHERE properties.id = api_upgrade.id;
    PERFORM api_add_xp(player, 5 + cost / 2000);
    RETURN cost;
END $$;

-- "west,south,east,north", checked as map.ParseBox does (at most 0.5 degrees each way).
CREATE OR REPLACE FUNCTION api_box(text text) RETURNS double precision[]
LANGUAGE plpgsql AS $$
DECLARE parts text[] := string_to_array(coalesce(text, ''), ','); v double precision[] := '{}'; t text;
BEGIN
    IF array_length(parts, 1) IS DISTINCT FROM 4 THEN
        PERFORM api_fail(400, 'bbox must be west,south,east,north');
    END IF;
    FOREACH t IN ARRAY parts LOOP
        IF btrim(t) !~ '^[-+]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][-+]?[0-9]+)?$' THEN
            PERFORM api_fail(400, 'bbox must be west,south,east,north');
        END IF;
        v := v || btrim(t)::double precision;
    END LOOP;
    IF v[1] < -180 OR v[3] > 180 OR v[2] < -90 OR v[4] > 90 OR v[1] >= v[3] OR v[2] >= v[4] THEN
        PERFORM api_fail(400, 'bbox is out of range');
    END IF;
    IF v[3] - v[1] > 0.5 OR v[4] - v[2] > 0.5 THEN
        PERFORM api_fail(400, 'bbox is too large; zoom in');
    END IF;
    RETURN v;
END $$;

CREATE OR REPLACE FUNCTION api_tolerance(zoom bigint) RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$ SELECT 360.0 / (2.0 ^ least(greatest(zoom, 1), 22)) / 512.0 $$;

CREATE OR REPLACE FUNCTION api_rings(g geometry) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_agg(jsonb_path_query_array(r.ring, '$[*][*]') ORDER BY r.n)
    FROM jsonb_array_elements(ST_AsGeoJSON(g, 6)::jsonb -> 'coordinates') WITH ORDINALITY AS r(ring, n)
$$;

CREATE OR REPLACE FUNCTION api_buildings(b double precision[], zoom bigint, viewer bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.name, p.area_m2,
                      property_value(p) AS value, c.min_level
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', coalesce(s.owner_player_id = viewer, false), 'n', s.name, 'v', s.value, 'l', s.min_level,
            'rings', api_rings(s.geom)) ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

CREATE OR REPLACE FUNCTION api_roads(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('roads', coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'k', q.kind, 'n', q.name,
            'line', jsonb_path_query_array(ST_AsGeoJSON(q.g, 6)::jsonb -> 'coordinates', '$[*][*]'))), '[]'))
    FROM (SELECT id, kind, name, ST_Simplify(geom, api_tolerance(zoom)) AS g FROM roads
          WHERE geom && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
            AND (zoom >= 15 OR kind IN ('motorway', 'trunk', 'primary', 'secondary', 'tertiary',
                                        'motorway_link', 'trunk_link', 'primary_link'))
          LIMIT 8000) q
$$;

CREATE OR REPLACE FUNCTION api_areas(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('areas', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'k', s.kind, 'n', s.name,
            'rings', api_rings(s.geom)) ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT a.id, a.kind, a.name, a.area_m2, d.geom
          FROM areas a, ST_Dump(ST_SimplifyPreserveTopology(
                   ST_ClipByBox2D(a.geom, ST_Expand(ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326), api_tolerance(zoom) * 4)),
                   api_tolerance(zoom))) d
          WHERE a.geom && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
            AND a.area_m2 > (api_tolerance(zoom) * 111000.0) * (api_tolerance(zoom) * 111000.0)
            AND ST_GeometryType(d.geom) = 'ST_Polygon'
          ORDER BY a.area_m2 DESC LIMIT 4000) s
$$;

CREATE OR REPLACE FUNCTION api_want_tiles(list text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    IF length(coalesce(list, '')) > 1000 THEN
        PERFORM api_fail(400, 'too many tiles');
    END IF;
    WITH req AS (SELECT DISTINCT split_part(t, '/', 1)::int AS z, split_part(t, '/', 2)::int AS x,
                        split_part(t, '/', 3)::int AS y
                 FROM unnest(string_to_array(coalesce(list, ''), ',')) t WHERE t ~ '^14/[0-9]{1,5}/[0-9]{1,5}$'),
         ok AS (SELECT * FROM req WHERE req.x < 16384 AND req.y < 16384 LIMIT 40),
         ins AS (INSERT INTO map_tiles (z, x, y) SELECT ok.z, ok.x, ok.y FROM ok
                 ON CONFLICT (z, x, y) DO UPDATE SET state = 'wanted', tries = 0, requested_at = now(), note = NULL
                     WHERE map_tiles.state = 'failed' AND map_tiles.requested_at < now() - interval '1 hour'
                 RETURNING map_tiles.z, map_tiles.x, map_tiles.y, map_tiles.state)
    SELECT jsonb_build_object('tiles', coalesce(jsonb_agg(jsonb_build_object('z', ok.z, 'x', ok.x, 'y', ok.y,
        'state', coalesce(ins.state, m.state, 'wanted'))), '[]'))
    INTO r
    FROM ok LEFT JOIN ins USING (z, x, y) LEFT JOIN map_tiles m USING (z, x, y);
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION api_regions() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.id, 'slug', g.slug, 'name', g.name, 'country', g.country,
        'bbox', jsonb_build_array(ST_XMin(g.bounds), ST_YMin(g.bounds), ST_XMax(g.bounds), ST_YMax(g.bounds)),
        'properties', (SELECT count(*) FROM properties p WHERE p.region_id = g.id)) ORDER BY g.id), '[]')
    FROM regions g WHERE g.active
$$;

CREATE OR REPLACE FUNCTION api_search(text text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t text := btrim(coalesce(text, '')); r jsonb;
BEGIN
    IF length(t) < 2 OR length(t) > 100 THEN
        PERFORM api_fail(400, 'search for 2 to 100 characters');
    END IF;
    WITH q AS (SELECT t AS t, lower(t) AS l,
                      substring(t from '^[Pp]-?([0-9]{1,15})$')::bigint AS code,
                      substring(t from '^([0-9]+[A-Za-z]?)\s') AS num,
                      lower(regexp_replace(t, '^[0-9]+[A-Za-z]?\s+', '')) AS street)
    SELECT coalesce(jsonb_agg(x), '[]') INTO r FROM (
        (SELECT 'property' AS kind, p.id, coalesce(p.name, concat_ws(' ', p.housenumber, p.street), 'P-' || p.id) AS label,
                ST_X(p.centroid) AS lon, ST_Y(p.centroid) AS lat
         FROM properties p, q WHERE p.id = q.code)
        UNION ALL
        (SELECT 'property', p.id, concat_ws(' ', p.housenumber, p.street), ST_X(p.centroid), ST_Y(p.centroid)
         FROM properties p, q WHERE q.num IS NOT NULL AND p.housenumber = q.num AND lower(p.street) = q.street LIMIT 5)
        UNION ALL
        (SELECT 'property', p.id, p.name, ST_X(p.centroid), ST_Y(p.centroid)
         FROM properties p, q WHERE lower(p.name) LIKE q.l || '%' ORDER BY p.area_m2 DESC LIMIT 8)
        UNION ALL
        (SELECT 'street', min(rd.id), rd.name, ST_X(ST_Centroid(ST_Collect(rd.geom))), ST_Y(ST_Centroid(ST_Collect(rd.geom)))
         FROM roads rd, q WHERE lower(rd.name) LIKE q.l || '%' GROUP BY rd.name LIMIT 8)
        UNION ALL
        (SELECT 'place', pl.id, pl.name, ST_X(pl.location), ST_Y(pl.location)
         FROM places pl, q WHERE lower(pl.name) LIKE q.l || '%' LIMIT 8)
    ) x;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION api_leaderboard(region bigint, lim bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(x ORDER BY x."netWorth" DESC), '[]') FROM (
        SELECT pl.id, pl.username, pl.level, pl.cash,
               pl.cash + coalesce(sum(property_value(p)), 0) AS "netWorth", count(p.id) AS properties
        FROM players pl LEFT JOIN properties p ON p.owner_player_id = pl.id AND (region = 0 OR p.region_id = region)
        WHERE pl.banned_until IS NULL OR pl.banned_until < now()
        GROUP BY pl.id ORDER BY "netWorth" DESC LIMIT lim) x
$$;

CREATE OR REPLACE FUNCTION api_events(after bigint, player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'kind', kind, 'region', region_id, 'player', player_id,
        'payload', payload, 'at', created_at) ORDER BY id), '[]')
    FROM (SELECT * FROM events WHERE id > after AND (player_id IS NULL OR player_id = player)
          ORDER BY id LIMIT 200) e
$$;

CREATE OR REPLACE FUNCTION api_owned(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'street', p.street,
        'housenumber', p.housenumber, 'category', p.category, 'value', property_value(p),
        'netPerHour', round((property_income(p) - property_expenses(p))::numeric, 2),
        'upgradeLevel', p.upgrade_level, 'condition', p.condition, 'lon', ST_X(p.centroid), 'lat', ST_Y(p.centroid))
        ORDER BY p.acquired_at DESC), '[]')
    FROM properties p WHERE p.owner_player_id = player
$$;

CREATE OR REPLACE FUNCTION api_ledger(player bigint, lim bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'amount', amount, 'balance', balance, 'kind', kind,
        'ref', ref_id, 'at', created_at) ORDER BY id DESC), '[]')
    FROM (SELECT * FROM ledger WHERE player_id = player ORDER BY id DESC LIMIT lim) l
$$;

-- A whole number from the query, or `fallback` (as web.QueryLong).
CREATE OR REPLACE FUNCTION api_query_long(query jsonb, name text, fallback bigint) RETURNS bigint
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN query->>name ~ '^-?[0-9]{1,18}$' THEN (query->>name)::bigint ELSE fallback END
$$;

-- The router (server/game/api.okay's Route), with the signed-in player looked up only where needed.
CREATE OR REPLACE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE me bigint; id bigint; action text; amount bigint; lim bigint; seg text[];
BEGIN
    IF path IN ('/api/register', '/api/login') THEN
        PERFORM api_limit('auth:' || ip, 30);
    END IF;
    IF path = '/api/register' AND method = 'POST' THEN
        RETURN api_register(body);
    ELSIF path = '/api/login' AND method = 'POST' THEN
        RETURN api_login(body);
    ELSIF path = '/api/logout' AND method = 'POST' THEN
        IF token ~ '^[0-9a-f]{64}$' THEN
            DELETE FROM sessions WHERE token_hash = digest(token, 'sha256');
        END IF;
        RETURN '{"ok": true}';
    ELSIF path = '/api/me' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_profile(me);
    ELSIF path = '/api/regions' AND method = 'GET' THEN
        RETURN api_regions();
    ELSIF path = '/api/map/buildings' AND method = 'GET' THEN
        RETURN api_buildings(api_box(query->>'bbox'), api_query_long(query, 'z', 16), api_player_of(token));
    ELSIF path = '/api/map/roads' AND method = 'GET' THEN
        RETURN api_roads(api_box(query->>'bbox'), api_query_long(query, 'z', 16));
    ELSIF path = '/api/map/areas' AND method = 'GET' THEN
        RETURN api_areas(api_box(query->>'bbox'), api_query_long(query, 'z', 16));
    ELSIF path = '/api/map/want' AND method = 'POST' THEN
        RETURN api_want_tiles(query->>'tiles');
    ELSIF path = '/api/search' AND method = 'GET' THEN
        RETURN api_search(query->>'q');
    ELSIF path = '/api/leaderboard' AND method = 'GET' THEN
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 200 THEN lim := 50; END IF;
        RETURN api_leaderboard(api_query_long(query, 'region', 0), lim);
    ELSIF path = '/api/events' AND method = 'GET' THEN
        RETURN api_events(api_query_long(query, 'after', 0), api_player_of(token));
    ELSIF path = '/api/my/properties' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_owned(me);
    ELSIF path = '/api/my/ledger' AND method = 'GET' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        lim := api_query_long(query, 'limit', 50);
        IF lim < 1 OR lim > 500 THEN lim := 50; END IF;
        RETURN api_ledger(me, lim);
    ELSIF path LIKE '/api/properties/%' THEN
        seg := string_to_array(substr(path, 2), '/');
        IF coalesce(seg[3], '') !~ '^[0-9]{1,18}$' OR seg[3]::bigint <= 0 OR array_length(seg, 1) > 4 THEN
            PERFORM api_fail(404, 'no such property');
        END IF;
        id := seg[3]::bigint;
        action := coalesce(seg[4], '');
        IF action = '' AND method = 'GET' THEN
            RETURN api_property(id, api_player_of(token));
        END IF;
        IF method = 'POST' THEN
            me := api_player_of(token);
            IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
            IF action = 'buy' THEN
                amount := api_buy(id, me);
            ELSIF action = 'sell' THEN
                amount := api_sell(id, me);
            ELSIF action = 'upgrade' THEN
                amount := api_upgrade(id, me);
            ELSE
                PERFORM api_fail(404, 'no such action');
            END IF;
            RETURN jsonb_build_object('ok', true, 'amount', amount, 'property', api_property(id, me),
                                      'player', api_profile(me));
        END IF;
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

-- The one entry point the page calls. Errors become {"status": N, "body": {"error": "..."}}; everything a failed call
-- changed is rolled back (the exception block is a subtransaction).
CREATE OR REPLACE FUNCTION api_call(method text, path text, query jsonb, body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, extensions, pg_temp AS $$
DECLARE result jsonb; msg text; detail text; state text; ip text;
BEGIN
    ip := coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), '?');
    BEGIN
        result := api_route(upper(coalesce(method, 'GET')), coalesce(path, ''), coalesce(query, '{}'),
                            coalesce(body, '{}'), coalesce(token, ''), btrim(ip));
        RETURN jsonb_build_object('status', 200, 'body', result);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL;
        RETURN jsonb_build_object('status', detail::int, 'body', jsonb_build_object('error', msg));
    WHEN serialization_failure OR deadlock_detected THEN
        RETURN jsonb_build_object('status', 503, 'body', jsonb_build_object('error', 'busy, try again'));
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
        RAISE LOG 'openwar api % %: % %', method, path, state, msg;
        RETURN jsonb_build_object('status', 500, 'body', jsonb_build_object('error', 'server error'));
    END;
END $$;

-- Only the owner may run the helpers; api_call is opened to Supabase's API roles by deploy/supabase_api.sql.
DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'api\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
