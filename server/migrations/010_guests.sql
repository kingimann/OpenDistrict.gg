-- 010_guests: play as a guest (owner, 2026-12-12: "allow user to play as guest"). One click makes a player with a
-- generated name ("Guest-4821") and no password; the browser keeps its session token. "Save progress" later gives the
-- same player a name and password (is_guest becomes false), keeping everything it owns. Guests idle for 30 days are
-- removed by cleanup_guests() (a daily pg_cron job on Supabase), which puts their properties back on the market.

ALTER TABLE players ADD COLUMN is_guest boolean NOT NULL DEFAULT false;
CREATE INDEX players_idle_guests ON players (last_seen_at) WHERE is_guest;

-- Removes guests not seen for `days` days: their properties go back on the market (with an event for open maps), then
-- their sessions, ledger and private events go with them. The number of guests removed.
CREATE FUNCTION cleanup_guests(days int) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
    gone int := 0;
    g record;
BEGIN
    FOR g IN SELECT id FROM players WHERE is_guest AND last_seen_at < now() - make_interval(days => days)
             ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED LOOP
        INSERT INTO events (region_id, player_id, kind, payload)
        SELECT p.region_id, NULL, 'property.owner', jsonb_build_object('id', p.id, 'owner', NULL)
        FROM properties p WHERE p.owner_player_id = g.id;
        UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, upgrade_level = 0, security = 0,
               income_paid_at = NULL, income_carry = 0, version = version + 1
        WHERE owner_player_id = g.id;
        DELETE FROM ledger WHERE player_id = g.id;
        DELETE FROM events WHERE player_id = g.id;
        DELETE FROM players WHERE id = g.id;   -- sessions go with it (ON DELETE CASCADE)
        gone := gone + 1;
    END LOOP;
    RETURN gone;
END $$;


-- The same in the SQL API (009_sql_api.sql), which serves the page on Supabase until the OkayScript server runs there
-- (passwords there are pgcrypto bcrypt, as in 009; the OkayScript server accepts those and upgrades them).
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
        'channel', 'openwar:p:' || pl.channel_key, 'guest', pl.is_guest)
    INTO r FROM players pl WHERE pl.id = player;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    RETURN r;
END $$;

CREATE OR REPLACE FUNCTION api_register(body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := coalesce(body->>'username', ''); p text := coalesce(body->>'password', ''); id bigint; cash bigint;
BEGIN
    IF u !~ '^[A-Za-z0-9_-]{3,20}$' THEN
        PERFORM api_fail(400, 'usernames are 3 to 20 letters, digits, _ or -');
    END IF;
    IF lower(u) LIKE 'guest-%' THEN
        PERFORM api_fail(400, 'names starting with Guest- are for guests');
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

-- POST /api/guest: a guest with a generated name ("Guest-4821"), the starting cash, no password ("!" matches no hash).
CREATE OR REPLACE FUNCTION api_guest() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id bigint; cash bigint; attempt int := 0; name text;
BEGIN
    LOOP
        attempt := attempt + 1;
        name := 'Guest-' || CASE WHEN attempt <= 6 THEN (1000 + floor(random() * 9000))::int
                                 ELSE (100000 + floor(random() * 900000))::int END;
        INSERT INTO players (username, password_hash, is_guest, cash, protected_until, home_region_id)
        SELECT name, '!', true, setting_num('economy.starting_cash', 250000)::bigint,
               now() + make_interval(hours => setting_num('players.new_protection_hours', 72)::int),
               (SELECT min(r.id) FROM regions r WHERE r.active)
        ON CONFLICT DO NOTHING RETURNING players.id, players.cash INTO id, cash;
        EXIT WHEN id IS NOT NULL OR attempt >= 12;
    END LOOP;
    IF id IS NULL THEN
        PERFORM api_fail(503, 'no guest name free right now; try again');
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (id, cash, cash, 'signup');
    RETURN api_token_reply(api_new_session(id));
END $$;

-- POST /api/claim: the signed-in guest gets a name and password and becomes a normal account (same id, same
-- properties). The new profile.
CREATE OR REPLACE FUNCTION api_claim(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := coalesce(body->>'username', ''); p text := coalesce(body->>'password', ''); done bigint;
BEGIN
    IF u !~ '^[A-Za-z0-9_-]{3,20}$' THEN
        PERFORM api_fail(400, 'usernames are 3 to 20 letters, digits, _ or -');
    END IF;
    IF lower(u) LIKE 'guest-%' THEN
        PERFORM api_fail(400, 'choose a name that does not start with Guest-');
    END IF;
    IF octet_length(p) < 8 OR octet_length(p) > 72 THEN
        PERFORM api_fail(400, 'passwords are 8 to 72 characters');
    END IF;
    IF NOT (SELECT is_guest FROM players WHERE id = player) THEN
        PERFORM api_fail(409, 'this account already has a name and password');
    END IF;
    UPDATE players SET username = u, password_hash = crypt(p, gen_salt('bf', 10)), is_guest = false
    WHERE id = player AND NOT EXISTS (SELECT 1 FROM players o WHERE lower(o.username) = lower(u))
    RETURNING id INTO done;
    IF done IS NULL THEN
        PERFORM api_fail(409, 'that username is taken');
    END IF;
    RETURN api_profile(player);
END $$;

CREATE OR REPLACE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE me bigint; id bigint; action text; amount bigint; lim bigint; seg text[];
BEGIN
    IF path IN ('/api/register', '/api/login', '/api/guest') THEN
        PERFORM api_limit('auth:' || ip, 30);
    END IF;
    IF path = '/api/register' AND method = 'POST' THEN
        RETURN api_register(body);
    ELSIF path = '/api/login' AND method = 'POST' THEN
        RETURN api_login(body);
    ELSIF path = '/api/guest' AND method = 'POST' THEN
        RETURN api_guest();
    ELSIF path = '/api/claim' AND method = 'POST' THEN
        me := api_player_of(token);
        IF me = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        RETURN api_claim(me, body);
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

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE 'api\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
