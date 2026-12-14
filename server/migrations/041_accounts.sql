-- Accounts (owner, 2026-12-14): signing up asks for an email, a username, a name and a password; signing in takes the
-- email or the username. Email and password live in the Supabase project's Auth (022); the game keeps the username
-- (public, unique) and now the player's name (shown to friends, never on leaderboards).
--
-- * players.display_name, set by POST /api/auth/link {username, name} (022's link, extended).
-- * POST /api/auth/check {username}: is the username free? Asked before the Auth user is made, so a taken name is
--   said plainly instead of leaving an email account with no player.
-- * POST /api/auth/hint {username}: for clearer sign-in messages: is there such a player, and does it sign in with its
--   email? (Usernames are public already; no email is ever returned.)
-- * GET /api/online: how many players are on now (seen within friends.online_minutes), for the live count.
-- All three are rate-limited per address.

ALTER TABLE players ADD COLUMN display_name text CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 40);

CREATE FUNCTION auth_clean_display_name(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE n text := regexp_replace(btrim(coalesce(raw, '')), '\s+', ' ', 'g');
BEGIN
    IF n = '' THEN
        RETURN NULL;
    END IF;
    IF char_length(n) > 40 OR n !~ '^[[:alpha:]][[:alpha:] .''-]*$' THEN
        PERFORM api_fail(400, 'your name: up to 40 letters, spaces, apostrophes, dots or hyphens');
    END IF;
    RETURN n;
END $$;

-- 022's link, with the name: a new player gets it; a saved guest gets it; an existing player without one gets it.
ALTER FUNCTION auth_link(jsonb, text) RENAME TO auth_link_022;
CREATE FUNCTION auth_link(body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE who uuid := auth_request_user(); n text := auth_clean_display_name(body->>'name'); reply jsonb;
BEGIN
    reply := auth_link_022(body, token);
    IF n IS NOT NULL AND who IS NOT NULL THEN
        UPDATE players SET display_name = n WHERE auth_user = who AND (display_name IS NULL OR body ? 'name');
        reply := jsonb_set(reply, '{player,name}', to_jsonb(n));
    END IF;
    RETURN reply;
END $$;

CREATE FUNCTION auth_username_check(body jsonb, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := btrim(coalesce(body->>'username', ''));
BEGIN
    PERFORM api_limit('authcheck:' || ip, 60);
    IF u !~ '^[A-Za-z0-9_-]{3,20}$' THEN
        RETURN jsonb_build_object('available', false, 'reason', 'Usernames are 3 to 20 letters, digits, _ or -.');
    END IF;
    IF lower(u) LIKE 'guest-%' THEN
        RETURN jsonb_build_object('available', false, 'reason', 'Usernames starting with Guest- are kept for guests.');
    END IF;
    IF EXISTS (SELECT 1 FROM players WHERE lower(username) = lower(u)) THEN
        RETURN jsonb_build_object('available', false, 'reason', format('The username %s is taken. Try another one.', u));
    END IF;
    RETURN jsonb_build_object('available', true, 'reason', NULL);
END $$;

CREATE FUNCTION auth_signin_hint(body jsonb, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE u text := btrim(coalesce(body->>'username', '')); p players;
BEGIN
    PERFORM api_limit('authhint:' || ip, 30);
    SELECT * INTO p FROM players WHERE lower(username) = lower(u) AND NOT is_guest;
    RETURN jsonb_build_object('exists', p.id IS NOT NULL, 'email', p.id IS NOT NULL AND p.auth_user IS NOT NULL);
END $$;

CREATE FUNCTION api_online() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'online', count(*) FILTER (WHERE last_seen_at > now() - make_interval(mins => setting_num('friends.online_minutes', 5)::int)),
        'guests', count(*) FILTER (WHERE is_guest AND last_seen_at > now() - make_interval(mins => setting_num('friends.online_minutes', 5)::int)),
        'today', count(*) FILTER (WHERE last_seen_at > now() - interval '1 day'),
        'players', count(*) FILTER (WHERE NOT is_guest))
    FROM players
$$;
CREATE INDEX players_seen ON players (last_seen_at);

-- the profile carries the name
ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_040;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_040(player) || jsonb_build_object('name', p.display_name, 'email', p.auth_user IS NOT NULL) FROM players p WHERE p.id = player
$$;

ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_040;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/online' THEN
        PERFORM api_limit('online:' || ip, 30);
        RETURN api_online();
    ELSIF path = '/api/auth/check' AND method = 'POST' THEN
        RETURN auth_username_check(body, ip);
    ELSIF path = '/api/auth/hint' AND method = 'POST' THEN
        RETURN auth_signin_hint(body, ip);
    END IF;
    RETURN api_route_040(method, path, query, body, token, ip);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'auth\_%' OR p.proname LIKE 'api\_route%' OR p.proname LIKE 'api\_profile%' OR p.proname = 'api_online') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
