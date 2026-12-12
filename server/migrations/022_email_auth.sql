-- Email sign-in through the Supabase project's own Auth (owner, 2026-12-12: "Share Supabase sign-in"). The browser signs
-- up or in with Supabase Auth (email and password), then calls POST /api/auth/link with the Auth user's access token in
-- the Authorization header. Supabase's REST layer checks that token's signature and puts its claims in the setting
-- request.jwt.claims before any of this runs, so `sub` there is a user Supabase vouches for; a request without one
-- (the publishable key alone) has role anon and no sub. auth_link finds the player of that Auth user, or saves the
-- signed-in guest under it, or makes a new player, and answers with the game's own session token as sign-in does.
-- Nothing in the project's Auth settings is changed by this (only its redirect allow-list, for password-reset links).

ALTER TABLE players ADD COLUMN auth_user uuid;
CREATE UNIQUE INDEX players_auth_user ON players (auth_user) WHERE auth_user IS NOT NULL;

-- The Supabase Auth user of this request, or null (no verified token, an anonymous Auth user, or not on Supabase).
CREATE FUNCTION auth_request_user() RETURNS uuid
LANGUAGE plpgsql STABLE AS $$
DECLARE c jsonb;
BEGIN
    BEGIN
        c := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
    EXCEPTION WHEN OTHERS THEN
        RETURN NULL;
    END;
    IF c IS NULL OR c->>'role' IS DISTINCT FROM 'authenticated' OR coalesce(c->>'sub', '') !~ '^[0-9a-fA-F-]{36}$'
       OR coalesce(c->>'is_anonymous', 'false') = 'true' THEN
        RETURN NULL;
    END IF;
    RETURN (c->>'sub')::uuid;
END $$;

-- A player name as sign-up takes it, or a refusal.
CREATE FUNCTION auth_check_name(u text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF u = '' THEN
        PERFORM api_fail(404, 'choose a player name');
    END IF;
    IF u !~ '^[A-Za-z0-9_-]{3,20}$' THEN
        PERFORM api_fail(400, 'player names are 3 to 20 letters, digits, _ or -');
    END IF;
    IF lower(u) LIKE 'guest-%' THEN
        PERFORM api_fail(400, 'choose a name that does not start with Guest-');
    END IF;
END $$;

-- POST /api/auth/link {username?}: the game session of the request's Supabase Auth user. An existing player signs in.
-- Otherwise a name is needed (404 "choose a player name" without one): a signed-in guest (`token`) is saved under it,
-- keeping everything it has, or a new player is made with it.
CREATE FUNCTION auth_link(body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE who uuid := auth_request_user(); me bigint; guest bigint := 0; u text := btrim(coalesce(body->>'username', ''));
        cash bigint;
BEGIN
    IF who IS NULL THEN
        PERFORM api_fail(401, 'sign in with your email first');
    END IF;
    SELECT id INTO me FROM players WHERE auth_user = who;
    IF me IS NOT NULL THEN
        IF (SELECT banned_until > now() FROM players WHERE id = me) THEN
            PERFORM api_fail(403, 'this account is suspended');
        END IF;
        RETURN api_token_reply(api_new_session(me));
    END IF;
    PERFORM auth_check_name(u);
    IF token <> '' THEN
        guest := api_player_of(token);
    END IF;
    IF guest > 0 AND (SELECT is_guest FROM players WHERE id = guest) THEN
        UPDATE players SET username = u, is_guest = false, auth_user = who
        WHERE id = guest AND NOT EXISTS (SELECT 1 FROM players o WHERE lower(o.username) = lower(u))
        RETURNING id INTO me;
        IF me IS NULL THEN
            PERFORM api_fail(409, 'that player name is taken');
        END IF;
        RETURN api_token_reply(api_new_session(me));
    END IF;
    INSERT INTO players (username, password_hash, cash, protected_until, home_region_id, auth_user)
    SELECT u, '!', setting_num('economy.starting_cash', 5000)::bigint,
           now() + make_interval(hours => setting_num('players.new_protection_hours', 72)::int),
           (SELECT min(r.id) FROM regions r WHERE r.active), who
    ON CONFLICT DO NOTHING RETURNING players.id, players.cash INTO me, cash;
    IF me IS NULL THEN
        PERFORM api_fail(409, 'that player name is taken');
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (me, cash, cash, 'signup');
    RETURN api_token_reply(api_new_session(me));
END $$;

-- api_call as in 020_anticheat.sql, with POST /api/auth/link before the other routes.
CREATE OR REPLACE FUNCTION api_call(method text, path text, query jsonb, body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, extensions, pg_temp AS $$
DECLARE result jsonb; msg text; detail text; state text; ip text; me bigint := 0; key text; kept jsonb;
BEGIN
    ip := coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), '?');
    method := upper(coalesce(method, 'GET'));
    body := coalesce(body, '{}');
    BEGIN
        IF method = 'POST' AND coalesce(token, '') <> '' THEN
            me := api_player_of(token);
            PERFORM ac_before(me);
            key := CASE WHEN jsonb_typeof(body) = 'object' THEN body->>'key' END;
            IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
                kept := idem_get(me, key);
                IF kept IS NOT NULL THEN
                    RETURN jsonb_build_object('status', 200, 'body', kept);
                END IF;
            END IF;
        END IF;
        IF method = 'POST' AND path = '/api/auth/link' THEN
            result := auth_link(body, coalesce(token, ''));
        ELSE
            result := api_route(method, coalesce(path, ''), coalesce(query, '{}'), body, coalesce(token, ''), btrim(ip));
        END IF;
        IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
            PERFORM idem_put(me, key, coalesce(path, ''), result);
        END IF;
        RETURN jsonb_build_object('status', 200, 'body', result);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL;
        BEGIN
            IF me = 0 AND coalesce(token, '') <> '' THEN
                me := api_player_of(token);
            END IF;
            PERFORM ac_observe(me, btrim(ip), method, coalesce(path, ''), detail::int, msg);
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- recording evidence never breaks the answer
        END;
        RETURN jsonb_build_object('status', detail::int, 'body', jsonb_build_object('error', msg));
    WHEN serialization_failure OR deadlock_detected THEN
        RETURN jsonb_build_object('status', 503, 'body', jsonb_build_object('error', 'busy, try again'));
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
        RAISE LOG 'openwar api % %: % %', method, path, state, msg;
        RETURN jsonb_build_object('status', 500, 'body', jsonb_build_object('error', 'server error'));
    END;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('auth_request_user', 'auth_check_name', 'auth_link') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
