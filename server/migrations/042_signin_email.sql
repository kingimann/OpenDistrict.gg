-- Clearer email sign-in errors (owner, 2026-12-14: "i cant tell if its failing or im entering wrong passord or email").
-- Supabase Auth answers a failed email sign-in with one message for both a wrong password and an unknown email. The
-- game keeps the SHA-256 of each linked account's email (lower-cased; never the address itself), so POST
-- /api/auth/hint {email} can say which it was. The game's role cannot read Supabase's auth.users, so the hash is
-- written when an account links (the email is in the request's verified token claims); accounts linked before this
-- are filled in once from auth.users by whoever can read it (docs/SUPABASE_HOSTING.md, "042").

ALTER TABLE players ADD COLUMN email_hash text;
CREATE INDEX players_email_hash ON players (email_hash) WHERE email_hash IS NOT NULL;

CREATE FUNCTION auth_email_hash(e text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN coalesce(btrim(e), '') = '' THEN NULL
                ELSE encode(sha256(convert_to(lower(btrim(e)), 'UTF8')), 'hex') END
$$;

-- The verified email of this request's Supabase Auth user, or null.
CREATE FUNCTION auth_request_email() RETURNS text
LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF auth_request_user() IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN nullif(btrim(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email'), '');
EXCEPTION WHEN OTHERS THEN
    RETURN NULL;
END $$;

-- Linking (sign-up or sign-in by email) keeps the email's hash up to date.
ALTER FUNCTION auth_link(jsonb, text) RENAME TO auth_link_041;
CREATE FUNCTION auth_link(body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE reply jsonb := auth_link_041(body, token); who uuid := auth_request_user(); h text := auth_email_hash(auth_request_email());
BEGIN
    IF who IS NOT NULL AND h IS NOT NULL THEN
        UPDATE players SET email_hash = h WHERE auth_user = who AND email_hash IS DISTINCT FROM h;
    END IF;
    RETURN reply;
END $$;

-- POST /api/auth/hint {username} as in 041, or {email}: {exists, email}. For an email, exists says whether a player
-- signs in with it (so the page can tell "no account with that email" from "wrong password").
ALTER FUNCTION auth_signin_hint(jsonb, text) RENAME TO auth_signin_hint_041;
CREATE FUNCTION auth_signin_hint(body jsonb, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE h text := auth_email_hash(body->>'email');
BEGIN
    IF h IS NULL THEN
        RETURN auth_signin_hint_041(body, ip);
    END IF;
    PERFORM api_limit('authhint:' || ip, 30);
    RETURN jsonb_build_object('exists', EXISTS (SELECT 1 FROM players WHERE email_hash = h AND NOT is_guest), 'email', true);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('auth_email_hash', 'auth_request_email', 'auth_link', 'auth_link_041', 'auth_signin_hint',
                                 'auth_signin_hint_041') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
