-- 104_staff_ranks: staff roles for the people who look after the game (owner, 2026-12-18: "add admin, mod roles.").
--
-- Names: the empire's hired people already own the tables `staff` and `staff_roles` and the settings `staff.*` (044),
-- so the game's staff are `staff_members` (player_id, role, granted_by, granted_at), the ladder is `staff_ranks`, and
-- the limits are settings `roles.*`. staff_perms, staff_log and player_sanctions are as asked.
--
-- A strict ladder of three roles, each with a rank: owner (3) > admin (2) > mod (1); a player who is not staff is 0.
-- What each role may do is data, not code: staff_perms holds (role, perm) rows, and staff_can(player, perm) is the one
-- question every rule asks. The owner's row is the wildcard '*' (everything, including permissions added later). The
-- defaults below are the owner's list; the owner can change them with SQL (there is no page for it yet).
--
--   mod    chat.delete, chat.mute (timed), player.warn, player.kick (from a game-server match), player.ban_temp (up to
--          roles.mod_ban_max_minutes), reports.view, reports.resolve, player.view_basic, staff.log_view
--   admin  all of the mod's, and player.ban (any length, or for good), player.unban, staff.grant_mod, staff.revoke_mod,
--          map.edit (the map editor's gate), player.view_full (cash, bank, properties, recent ledger), settings.edit
--   owner  '*': all of it, and staff.grant_admin, staff.revoke_admin
--
-- The rules, checked here in SQL whatever page or server the request came through:
--   * nobody acts on someone of equal or higher rank (a mod cannot mute an admin; an admin cannot ban the owner), and
--     nobody acts on themselves;
--   * nobody grants a role at or above their own (the owner, at the top, can grant admin and mod, nothing else);
--   * nobody removes the owner: a trigger refuses to delete or change the owner's row, and there is exactly one owner
--     (a unique index). The owner is set in production by player id with staff_set_owner(id), from psql only: no
--     API reaches it, and never by email;
--   * no staff action makes money or items. Nothing here writes cash, bank, ledger or inventory rows; the player card
--     only reads them. (An admin money tool was not built: see the report that came with this migration.)
--   * a reason is required for every sanction, and staff actions are rate limited (roles.actions_per_minute).
--
-- Everything a staff member does is written to staff_log (who, action, target, reason, details, at), which is
-- append-only for everyone: a trigger refuses UPDATE, DELETE and TRUNCATE, even for the table's owner role.
--
-- Built into what was already there rather than beside it:
--   * reports are 071's ac_reports (POST /api/ac/report already existed; /api/report is the same thing with the
--     field names the staff panel's spec uses);
--   * bans are 071's ac_bans through ac_ban() and ac_lift(), so sign-in, every session and appeals keep working as they
--     did: players.banned_until is still what both servers obey. A staff ban is source 'admin' (a person decided it);
--   * players.is_admin (the anti-cheat review page, the empire's admin actions) now follows the staff table: true for
--     admins and the owner, false for everyone else. Players who had is_admin before this migration become admins;
--   * the anti-cheat review page (/api/ac/admin/*) now asks staff_can and the rank rules too, and logs to staff_log.
--
-- Sanctions are player_sanctions rows: warn (shown to the player once), mute (no chat until `until`), kick (dropped
-- from their game-server match and kept out of new ones until `until`, roles.kick_minutes) and ban (the row points at
-- its ac_bans row). Lifting writes lifted_by, lifted_at and lift_reason; nothing is deleted.
--
-- How each is enforced:
--   * ban: ac_ban signs the player out everywhere and sets players.banned_until, which sign-in and every session lookup
--     already refuse (009, auth.okay). Before the sessions go, their token hashes are kept in ban_sessions, so the
--     page that still holds one can ask why (POST /api/ac/staff/banned, no session needed) and show "You are banned
--     until ... Reason: ...". The SQL API's session lookup answers such a token with that 403 message directly.
--   * mute: a trigger on direct_messages and party_chat refuses a muted player's message with "You are muted for N
--     minutes", whatever path wrote it. Chat over Supabase Realtime (the map's "say") never reaches the database, so it
--     cannot be stopped at the server: the public staff list (/api/staff/list) carries the muted players' ids, and every
--     page hides their messages, and a muted page does not send. A modified page can still send; others' pages still
--     hide it. That is the honest limit of peer-to-peer chat.
--   * kick: the game server asks POST /api/ac/staff/gs_drops with its secret (gameserver_ok, 102) every few seconds for
--     the players in its matches, drops anyone kicked or banned, and refuses them at the door until it ends.
--
-- The API: one router, staff_request(player, method, path, args), reached two ways without rebuilding the OkayScript
-- server: /api/staff/* through the SQL API (api_route: query and body merged), and /api/ac/staff/* through ac_request,
-- which both the OkayScript server and the SQL API already forward with the body (the page always uses this one, with
-- POST and the arguments in the body, because the OkayScript server does not forward a GET's query there).
--   list (public), banned (public, by token), status (any player), me, players, player, act, grant, revoke, log,
--   reports, resolve (staff, each by permission), gs_drops (the game server); and /api/report for every player.

INSERT INTO settings (key, value) VALUES
    ('roles.mod_ban_max_minutes', '10080'),     -- the longest ban player.ban_temp allows (7 days)
    ('roles.ban_max_minutes', '525600'),        -- the longest timed ban anyone sets (a year; longer is "for good")
    ('roles.mute_max_minutes', '43200'),        -- the longest mute (30 days)
    ('roles.kick_minutes', '10'),               -- how long a kicked player is kept out of game-server matches
    ('roles.reason_min', '5'),                  -- characters a reason needs
    ('roles.actions_per_minute', '30'),         -- staff actions (act, grant, revoke, resolve) a minute
    ('roles.reads_per_minute', '120'),          -- staff reads (search, cards, log, reports) a minute
    ('roles.search_limit', '25'),
    ('roles.log_page', '50'),
    ('roles.list_cache_seconds', '60')          -- how long pages keep the public staff and mute list
ON CONFLICT (key) DO NOTHING;

-- ---- tables -------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS staff_ranks (
    role   text PRIMARY KEY,
    rank   integer NOT NULL UNIQUE CHECK (rank > 0),
    label  text NOT NULL
);
INSERT INTO staff_ranks (role, rank, label) VALUES ('mod', 1, 'Mod'), ('admin', 2, 'Admin'), ('owner', 3, 'Owner')
ON CONFLICT (role) DO NOTHING;

CREATE TABLE IF NOT EXISTS staff_perms (
    role  text NOT NULL REFERENCES staff_ranks(role) ON DELETE CASCADE,
    perm  text NOT NULL CHECK (perm ~ '^(\*|[a-z_]+\.[a-z_]+)$'),
    PRIMARY KEY (role, perm)
);
INSERT INTO staff_perms (role, perm)
SELECT r, p FROM (VALUES ('mod'), ('admin')) roles(r),
     unnest(ARRAY['chat.delete', 'chat.mute', 'player.warn', 'player.kick', 'player.ban_temp', 'reports.view',
                  'reports.resolve', 'player.view_basic', 'staff.log_view']) p
UNION ALL
SELECT 'admin', p FROM unnest(ARRAY['player.ban', 'player.unban', 'staff.grant_mod', 'staff.revoke_mod', 'map.edit',
                                    'player.view_full', 'settings.edit']) p
UNION ALL
SELECT 'owner', '*'
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS staff_members (
    player_id   bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    role        text NOT NULL REFERENCES staff_ranks(role),
    granted_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    granted_at  timestamptz NOT NULL DEFAULT now()
);
-- exactly one owner (at most one row; staff_set_owner puts the one there)
CREATE UNIQUE INDEX IF NOT EXISTS staff_one_owner ON staff_members ((true)) WHERE role = 'owner';

CREATE TABLE IF NOT EXISTS staff_log (
    id       bigserial PRIMARY KEY,
    who      bigint,                       -- the staff member (null: the system or psql)
    action   text NOT NULL,
    target   bigint,
    reason   text,
    details  jsonb NOT NULL DEFAULT '{}',
    at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_log_target ON staff_log (target, id DESC);
CREATE INDEX IF NOT EXISTS staff_log_who ON staff_log (who, at DESC);

CREATE TABLE IF NOT EXISTS player_sanctions (
    id           bigserial PRIMARY KEY,
    player_id    bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind         text NOT NULL CHECK (kind IN ('warn', 'mute', 'kick', 'ban')),
    reason       text NOT NULL,
    until        timestamptz,              -- mute, kick and a timed ban; null for a warning and a ban for good
    by_id        bigint REFERENCES players(id) ON DELETE SET NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    ban_id       bigint REFERENCES ac_bans(id) ON DELETE SET NULL,
    seen_at      timestamptz,              -- a warning: when the player saw it
    lifted_by    bigint REFERENCES players(id) ON DELETE SET NULL,
    lifted_at    timestamptz,
    lift_reason  text
);
CREATE INDEX IF NOT EXISTS player_sanctions_player ON player_sanctions (player_id, id DESC);
CREATE INDEX IF NOT EXISTS player_sanctions_live ON player_sanctions (kind, until) WHERE lifted_at IS NULL;

-- The session tokens (hashed) a ban signed out, so the page holding one can be told why. Dropped when the ban ends.
CREATE TABLE IF NOT EXISTS ban_sessions (
    token_hash  bytea PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ban_sessions_player ON ban_sessions (player_id);

DO $$
DECLARE r text; t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['staff_ranks', 'staff_perms', 'staff_members', 'staff_log', 'player_sanctions', 'ban_sessions'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON %I FROM %I', t, r);
            END IF;
        END LOOP;
    END LOOP;
END $$;

-- staff_log is append-only for everyone (the game's own role included): rows are added, never changed or removed.
CREATE OR REPLACE FUNCTION staff_log_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'staff_log is append-only';
END $$;
DROP TRIGGER IF EXISTS staff_log_frozen ON staff_log;
CREATE TRIGGER staff_log_frozen BEFORE UPDATE OR DELETE ON staff_log FOR EACH ROW EXECUTE FUNCTION staff_log_frozen();
DROP TRIGGER IF EXISTS staff_log_no_truncate ON staff_log;
CREATE TRIGGER staff_log_no_truncate BEFORE TRUNCATE ON staff_log FOR EACH STATEMENT EXECUTE FUNCTION staff_log_frozen();

-- Nobody removes the owner: the owner's row cannot be deleted or changed, except inside staff_set_owner (which sets
-- openwar.staff_owner_change for its own transaction only). This also keeps the owner's account from being deleted.
CREATE OR REPLACE FUNCTION staff_owner_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF coalesce(current_setting('openwar.staff_owner_change', true), '') = 'on' THEN
        RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
    END IF;
    IF TG_OP IN ('UPDATE', 'DELETE') AND OLD.role = 'owner' THEN
        RAISE EXCEPTION 'the owner cannot be removed' USING ERRCODE = 'OWAPI', DETAIL = '403';
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') AND NEW.role = 'owner' THEN
        RAISE EXCEPTION 'the owner is set with staff_set_owner, by player id' USING ERRCODE = 'OWAPI', DETAIL = '403';
    END IF;
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS staff_owner_guard ON staff_members;
CREATE TRIGGER staff_owner_guard BEFORE INSERT OR UPDATE OR DELETE ON staff_members FOR EACH ROW EXECUTE FUNCTION staff_owner_guard();

-- players.is_admin follows the staff table (what 046's empire admin and 071's review page read).
CREATE OR REPLACE FUNCTION staff_sync_admin() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE pid bigint := CASE WHEN TG_OP = 'DELETE' THEN OLD.player_id ELSE NEW.player_id END;
BEGIN
    UPDATE players SET is_admin = EXISTS (SELECT 1 FROM staff_members s WHERE s.player_id = pid AND s.role IN ('admin', 'owner'))
    WHERE id = pid;
    IF TG_OP = 'UPDATE' AND OLD.player_id <> NEW.player_id THEN
        UPDATE players SET is_admin = false WHERE id = OLD.player_id;
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS staff_sync_admin ON staff_members;
CREATE TRIGGER staff_sync_admin AFTER INSERT OR UPDATE OR DELETE ON staff_members FOR EACH ROW EXECUTE FUNCTION staff_sync_admin();

-- ---- the ladder ---------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION staff_role(player bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT role FROM staff_members WHERE player_id = player
$$;

CREATE OR REPLACE FUNCTION staff_rank(r text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT rank FROM staff_ranks WHERE role = r), 0)
$$;

CREATE OR REPLACE FUNCTION staff_rank_of(player bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT staff_rank(staff_role(player))
$$;

-- The question every rule asks: may this player do this? (The map editor gates on staff_can(player, 'map.edit').)
-- A map-editor migration may have shipped a stub of this with other argument names; it is replaced here.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'staff_can' AND pronamespace = current_schema()::regnamespace
               AND proargnames IS DISTINCT FROM ARRAY['player', 'perm']::text[]) THEN
        DROP FUNCTION staff_can(bigint, text);
    END IF;
END $$;
CREATE OR REPLACE FUNCTION staff_can(player bigint, perm text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(player, 0) > 0 AND EXISTS (
        SELECT 1 FROM staff_members s JOIN staff_perms p ON p.role = s.role
        WHERE s.player_id = staff_can.player AND (p.perm = staff_can.perm OR p.perm = '*'))
$$;

-- true when `actor` outranks `target` (strictly: equal ranks cannot act on each other)
CREATE OR REPLACE FUNCTION staff_outranks(actor bigint, target bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT actor <> target AND staff_rank_of(actor) > staff_rank_of(target)
$$;

-- What a role may do, as a list ('*' spelled out as every permission any role has, plus the owner's own).
CREATE OR REPLACE FUNCTION staff_perms_of(r text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(DISTINCT perm ORDER BY perm), '[]') FROM (
        SELECT perm FROM staff_perms WHERE role = r AND perm <> '*'
        UNION SELECT perm FROM staff_perms WHERE perm <> '*' AND EXISTS (SELECT 1 FROM staff_perms WHERE role = r AND perm = '*')
        UNION SELECT unnest(ARRAY['staff.grant_admin', 'staff.revoke_admin']) WHERE EXISTS (SELECT 1 FROM staff_perms WHERE role = r AND perm = '*')
    ) x
$$;

CREATE OR REPLACE FUNCTION staff_log_add(who bigint, action text, target bigint, reason text, details jsonb) RETURNS bigint
LANGUAGE sql AS $$
    INSERT INTO staff_log (who, action, target, reason, details) VALUES (who, action, target, left(reason, 500), coalesce(details, '{}'))
    RETURNING id
$$;

-- The owner, by player id, from psql only (no API reaches this). The old owner (if any) stops being staff.
--   SELECT openwar.staff_set_owner(<player id>);
CREATE OR REPLACE FUNCTION staff_set_owner(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; old bigint;
BEGIN
    SELECT * INTO pl FROM players WHERE id = player;
    IF pl.id IS NULL THEN
        RAISE EXCEPTION 'no player with id %', player;
    END IF;
    IF pl.is_guest THEN
        RAISE EXCEPTION 'player % is a guest account: the owner needs a saved account', player;
    END IF;
    PERFORM set_config('openwar.staff_owner_change', 'on', true);
    SELECT player_id INTO old FROM staff_members WHERE role = 'owner';
    DELETE FROM staff_members WHERE role = 'owner' OR player_id = player;
    INSERT INTO staff_members (player_id, role, granted_by) VALUES (player, 'owner', NULL);
    PERFORM set_config('openwar.staff_owner_change', '', true);
    PERFORM staff_log_add(NULL, 'set_owner', player, 'set from the database', jsonb_build_object('previous', old, 'username', pl.username));
    RETURN jsonb_build_object('owner', player, 'username', pl.username, 'previous', old);
END $$;

-- Players who were admins before staff roles (players.is_admin) keep that power as admins.
INSERT INTO staff_members (player_id, role, granted_by)
SELECT id, 'admin', NULL FROM players WHERE is_admin AND NOT is_guest
ON CONFLICT (player_id) DO NOTHING;
INSERT INTO staff_log (who, action, target, reason, details)
SELECT NULL, 'grant', s.player_id, 'was an admin (players.is_admin) before staff roles', jsonb_build_object('role', 'admin')
FROM staff_members s WHERE s.granted_by IS NULL AND s.role = 'admin'
  AND NOT EXISTS (SELECT 1 FROM staff_log l WHERE l.target = s.player_id AND l.action = 'grant');
UPDATE players SET is_admin = false WHERE is_admin AND id NOT IN (SELECT player_id FROM staff_members WHERE role IN ('admin', 'owner'));

-- ---- sanctions in force -------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION staff_muted_until(player bigint) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
    SELECT max(until) FROM player_sanctions
    WHERE player_id = player AND kind = 'mute' AND lifted_at IS NULL AND until > now()
$$;

CREATE OR REPLACE FUNCTION staff_mute_words(until timestamptz) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT format('You are muted for %s minute%s', m, CASE WHEN m = 1 THEN '' ELSE 's' END)
    FROM (SELECT greatest(1, ceil(extract(epoch FROM until - now()) / 60))::bigint AS m) x
$$;

CREATE OR REPLACE FUNCTION staff_when(t timestamptz) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN t IS NULL OR t = 'infinity' THEN 'for good' ELSE to_char(t AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI "UTC"') END
$$;

-- A muted player's chat is refused, whatever wrote it (friends' messages, party chat). System lines have no player.
CREATE OR REPLACE FUNCTION staff_mute_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE who bigint; u timestamptz;
BEGIN
    IF TG_TABLE_NAME = 'direct_messages' THEN
        who := NEW.from_id;
    ELSE
        who := NEW.player_id;
    END IF;
    IF who IS NULL THEN
        RETURN NEW;
    END IF;
    u := staff_muted_until(who);
    IF u IS NOT NULL THEN
        PERFORM api_fail(403, staff_mute_words(u));
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS staff_mute_check ON direct_messages;
CREATE TRIGGER staff_mute_check BEFORE INSERT ON direct_messages FOR EACH ROW EXECUTE FUNCTION staff_mute_check();
DROP TRIGGER IF EXISTS staff_mute_check ON party_chat;
CREATE TRIGGER staff_mute_check BEFORE INSERT ON party_chat FOR EACH ROW EXECUTE FUNCTION staff_mute_check();

-- 071's ban, with the signed-out sessions kept (hashed) so their pages can be told why.
CREATE OR REPLACE FUNCTION ac_ban(player bigint, hours double precision, perm boolean, why text, src text, actor bigint,
                                  report bigint, incident bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE id_ bigint; t timestamptz := now();
BEGIN
    IF src = 'auto' THEN
        perm := false;
        hours := least(greatest(coalesce(hours, 24), 0.1), 24);
    END IF;
    INSERT INTO ac_bans (player_id, reason, source, created_at, until, permanent, created_by, report_id, incident_id)
    VALUES (player, left(why, 300), src, t, CASE WHEN perm THEN NULL ELSE t + hours * interval '1 hour' END, perm, actor,
            report, incident)
    RETURNING id INTO id_;
    PERFORM ac_sync_ban(player);
    INSERT INTO ban_sessions (token_hash, player_id)
    SELECT token_hash, player_id FROM sessions WHERE player_id = player
    ON CONFLICT (token_hash) DO NOTHING;
    DELETE FROM sessions WHERE player_id = player;
    PERFORM ac_audit_add(actor, 'ban', player, jsonb_build_object('ban', id_, 'source', src, 'hours',
        CASE WHEN perm THEN NULL ELSE hours END, 'permanent', perm, 'reason', left(why, 300), 'report', report,
        'incident', incident));
    RETURN id_;
END $$;

-- 071's ban sync, with the end in the reason both servers' sign-in show ("this account is suspended: <reason>"), so
-- the OkayScript server says when it ends without a rebuild. No ban left: the kept sessions go too.
CREATE OR REPLACE FUNCTION ac_sync_ban(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE b ac_bans;
BEGIN
    SELECT * INTO b FROM ac_bans
    WHERE player_id = player AND lifted_at IS NULL AND (permanent OR until > now())
    ORDER BY permanent DESC, until DESC LIMIT 1;
    IF b.id IS NULL THEN
        UPDATE players SET banned_until = NULL, ban_reason = NULL WHERE id = player AND banned_until IS NOT NULL;
        DELETE FROM ban_sessions WHERE player_id = player;
    ELSE
        UPDATE players SET banned_until = CASE WHEN b.permanent THEN 'infinity'::timestamptz ELSE b.until END,
                           ban_reason = b.reason || CASE WHEN b.permanent THEN ' (banned for good)'
                                                         ELSE ' (banned until ' || staff_when(b.until) || ')' END
        WHERE id = player;
    END IF;
END $$;

-- What a banned page is told: the ban in force for the player a (signed-out) token belonged to.
CREATE OR REPLACE FUNCTION staff_ban_of_token(token text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE pid bigint; b ac_bans;
BEGIN
    IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN
        RETURN NULL;
    END IF;
    SELECT player_id INTO pid FROM ban_sessions WHERE token_hash = digest(token, 'sha256');
    IF pid IS NULL THEN
        SELECT s.player_id INTO pid FROM sessions s WHERE s.token_hash = digest(token, 'sha256');
    END IF;
    IF pid IS NULL THEN
        RETURN NULL;
    END IF;
    SELECT * INTO b FROM ac_bans WHERE player_id = pid AND lifted_at IS NULL AND (permanent OR until > now())
    ORDER BY permanent DESC, until DESC LIMIT 1;
    IF b.id IS NULL THEN
        RETURN NULL;
    END IF;
    RETURN jsonb_build_object('banned', true, 'until', b.until, 'permanent', b.permanent, 'reason', b.reason,
        'line', format('You are banned %s. Reason: %s', CASE WHEN b.permanent THEN 'for good' ELSE 'until ' || staff_when(b.until) END, b.reason));
END $$;

-- 009's session lookup for the SQL API: a token a ban signed out is answered with the ban (403), not "sign in first".
CREATE OR REPLACE FUNCTION api_player_of(token text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE pid bigint; banned boolean; ban jsonb;
BEGIN
    IF token IS NULL OR token !~ '^[0-9a-f]{64}$' THEN
        RETURN 0;
    END IF;
    SELECT s.player_id, coalesce(pl.banned_until > now(), false) INTO pid, banned
    FROM sessions s JOIN players pl ON pl.id = s.player_id
    WHERE s.token_hash = digest(token, 'sha256') AND s.expires_at > now();
    IF pid IS NULL OR banned THEN
        ban := staff_ban_of_token(token);
        IF ban IS NOT NULL THEN
            PERFORM api_fail(403, ban->>'line');
        END IF;
        RETURN 0;
    END IF;
    UPDATE players SET last_seen_at = now() WHERE players.id = pid AND last_seen_at < now() - interval '1 minute';
    RETURN pid;
END $$;

-- 020's evidence from refusals, minus the staff paths: a moderator's typo or a refused rank is not cheating.
CREATE OR REPLACE FUNCTION ac_observe(player bigint, ip text, method text, path text, status integer, message text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF player IS NULL OR player = 0 OR status < 400 OR path LIKE '/api/staff/%' OR path LIKE '/api/ac/staff/%' THEN
        RETURN;
    END IF;
    IF message = 'the route does not start where you are' THEN
        PERFORM ac_record(player, 'Teleport', 1, 1, method || ' ' || path, ip);
    ELSIF message = 'the route leaves the streets' THEN
        PERFORM ac_record(player, 'NoClip', 1, 1, method || ' ' || path, ip);
    ELSIF status = 429 AND message LIKE 'too many requests%' THEN
        PERFORM ac_record(player, 'MessageBurst', 1, 1, method || ' ' || path, ip);
    ELSIF status = 429 OR message LIKE 'no more work here%' THEN
        PERFORM ac_record(player, 'CooldownBypass', 1, 1, method || ' ' || path || ': ' || message, ip);
    ELSIF status = 400 THEN
        PERFORM ac_record(player, 'Malformed', 1, 1, method || ' ' || path || ': ' || message, ip);
    END IF;
END $$;

-- ---- helpers for the API ------------------------------------------------------------------------------------------

-- A staff member's budget: `bucket` (act or read) per minute, in 009's rate_limits.
CREATE OR REPLACE FUNCTION staff_limit(player bigint, bucket text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer; cap integer := setting_num(CASE WHEN bucket = 'act' THEN 'roles.actions_per_minute' ELSE 'roles.reads_per_minute' END,
                                             CASE WHEN bucket = 'act' THEN 30 ELSE 120 END)::int;
BEGIN
    INSERT INTO rate_limits AS r (key, window_start, hits) VALUES ('staff:' || bucket || ':' || player, date_trunc('minute', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1
    RETURNING r.hits INTO n;
    IF n > cap THEN
        PERFORM api_fail(429, 'staff: that is a lot at once; wait a minute');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION staff_need(player bigint, perm text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF coalesce(player, 0) = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF NOT staff_can(player, perm) THEN
        PERFORM api_fail(403, CASE WHEN staff_role(player) IS NULL THEN 'staff only' ELSE 'your role cannot do that (' || perm || ')' END);
    END IF;
END $$;

-- The player an argument names: {"target": id or name} (also "id").
CREATE OR REPLACE FUNCTION staff_target(args jsonb) RETURNS players
LANGUAGE plpgsql STABLE AS $$
DECLARE t text := btrim(coalesce(args->>'target', args->>'id', '')); pl players;
BEGIN
    IF t ~ '^[0-9]{1,18}$' THEN
        SELECT * INTO pl FROM players WHERE id = t::bigint;
    ELSIF t <> '' THEN
        SELECT * INTO pl FROM players WHERE lower(username) = lower(t);
    END IF;
    IF pl.id IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    RETURN pl;
END $$;

CREATE OR REPLACE FUNCTION staff_reason(args jsonb) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE r text := btrim(regexp_replace(coalesce(args->>'reason', ''), '[[:cntrl:]]+', ' ', 'g')); n integer := setting_num('roles.reason_min', 5)::int;
BEGIN
    IF length(r) < n THEN
        PERFORM api_fail(422, format('give a reason (%s characters or more)', n));
    END IF;
    RETURN left(r, 500);
END $$;

-- The rank rule, with the words a staff member sees.
CREATE OR REPLACE FUNCTION staff_need_outrank(actor bigint, target bigint) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF actor = target THEN
        PERFORM api_fail(403, 'not on yourself');
    END IF;
    IF NOT staff_outranks(actor, target) THEN
        PERFORM api_fail(403, format('you cannot act on %s: they are %s', CASE staff_role(target) WHEN 'owner' THEN 'the owner'
            ELSE 'staff of your rank or higher' END, coalesce(staff_role(target), 'not staff')));
    END IF;
END $$;

CREATE OR REPLACE FUNCTION staff_sanction_json(s player_sanctions) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', s.id, 'kind', s.kind, 'reason', s.reason, 'until', s.until, 'at', s.created_at,
        'by', (SELECT username FROM players WHERE id = s.by_id), 'banId', s.ban_id,
        'active', s.lifted_at IS NULL AND (s.kind = 'warn' OR (s.kind = 'ban' AND (s.until IS NULL OR s.until > now()))
                  OR (s.kind IN ('mute', 'kick') AND s.until > now())),
        'liftedAt', s.lifted_at, 'liftedBy', (SELECT username FROM players WHERE id = s.lifted_by), 'liftReason', s.lift_reason)
$$;

-- A player as a search result and at the top of a card.
CREATE OR REPLACE FUNCTION staff_brief(p players) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'guest', p.is_guest,
        'role', staff_role(p.id), 'created', p.created_at, 'lastSeen', p.last_seen_at,
        'banned', coalesce(p.banned_until > now(), false), 'bannedUntil', CASE WHEN p.banned_until > now() THEN p.banned_until END,
        'mutedUntil', staff_muted_until(p.id))
$$;

-- What the viewer may do to this player (the same rules the actions check), for the card's buttons.
CREATE OR REPLACE FUNCTION staff_actions_for(actor bigint, target bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN NOT staff_outranks(actor, target) THEN '[]'::jsonb ELSE (
        SELECT coalesce(jsonb_agg(a), '[]') FROM (VALUES
            ('warn', staff_can(actor, 'player.warn')),
            ('mute', staff_can(actor, 'chat.mute')),
            ('unmute', staff_can(actor, 'chat.mute')),
            ('kick', staff_can(actor, 'player.kick')),
            ('ban_temp', staff_can(actor, 'player.ban_temp') OR staff_can(actor, 'player.ban')),
            ('ban', staff_can(actor, 'player.ban')),
            ('unban', staff_can(actor, 'player.unban')),
            ('delete_message', staff_can(actor, 'chat.delete')),
            ('grant_mod', staff_can(actor, 'staff.grant_mod') AND staff_rank('mod') < staff_rank_of(actor)),
            ('grant_admin', staff_can(actor, 'staff.grant_admin') AND staff_rank('admin') < staff_rank_of(actor)),
            ('revoke', (staff_role(target) = 'mod' AND staff_can(actor, 'staff.revoke_mod'))
                       OR (staff_role(target) = 'admin' AND staff_can(actor, 'staff.revoke_admin')))
        ) v(a, ok) WHERE ok) END
$$;

-- ---- the endpoints ------------------------------------------------------------------------------------------------

-- GET /api/staff/list: public and cacheable. Staff (id, name, role) for the badges every page draws, and the players
-- muted now, whose Realtime chat every page hides.
CREATE OR REPLACE FUNCTION staff_list() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'staff', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.player_id, 'name', p.username, 'role', s.role)
                                            ORDER BY staff_rank(s.role) DESC, p.username), '[]')
                  FROM staff_members s JOIN players p ON p.id = s.player_id),
        'muted', (SELECT coalesce(jsonb_agg(DISTINCT player_id), '[]') FROM player_sanctions
                  WHERE kind = 'mute' AND lifted_at IS NULL AND until > now()),
        'ttl', setting_num('roles.list_cache_seconds', 60)::int)
$$;

-- POST /api/staff/status: for any signed-in player: their own role (if staff), mute and warnings not yet seen
-- (ack: true marks them seen).
CREATE OR REPLACE FUNCTION staff_status(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r text := staff_role(player); u timestamptz := staff_muted_until(player); w jsonb;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'reason', reason, 'at', created_at) ORDER BY id), '[]') INTO w
    FROM player_sanctions WHERE player_id = player AND kind = 'warn' AND seen_at IS NULL AND lifted_at IS NULL;
    IF coalesce((args->>'ack')::boolean, false) THEN
        UPDATE player_sanctions SET seen_at = now() WHERE player_id = player AND kind = 'warn' AND seen_at IS NULL;
    END IF;
    RETURN jsonb_build_object(
        'staff', CASE WHEN r IS NULL THEN NULL ELSE jsonb_build_object('role', r, 'perms', staff_perms_of(r)) END,
        'muted', CASE WHEN u IS NULL THEN NULL ELSE jsonb_build_object('until', u, 'line', staff_mute_words(u),
                 'reason', (SELECT reason FROM player_sanctions WHERE player_id = player AND kind = 'mute' AND lifted_at IS NULL
                            AND until > now() ORDER BY until DESC LIMIT 1)) END,
        'warnings', w);
END $$;

-- POST /api/staff/me: the staff member, their permissions and the limits the panel shows.
CREATE OR REPLACE FUNCTION staff_me(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r text := staff_role(player);
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF r IS NULL THEN
        PERFORM api_fail(403, 'staff only');
    END IF;
    RETURN jsonb_build_object('id', player, 'name', (SELECT username FROM players WHERE id = player), 'role', r,
        'rank', staff_rank(r), 'perms', staff_perms_of(r),
        'limits', jsonb_build_object('modBanMaxMinutes', setting_num('roles.mod_ban_max_minutes', 10080),
            'banMaxMinutes', setting_num('roles.ban_max_minutes', 525600), 'muteMaxMinutes', setting_num('roles.mute_max_minutes', 43200),
            'kickMinutes', setting_num('roles.kick_minutes', 10), 'reasonMin', setting_num('roles.reason_min', 5)),
        'roles', (SELECT jsonb_agg(jsonb_build_object('role', role, 'rank', rank, 'label', label, 'perms', staff_perms_of(role)) ORDER BY rank DESC) FROM staff_ranks),
        'team', CASE WHEN staff_can(player, 'staff.grant_mod') OR staff_can(player, 'staff.grant_admin') THEN
            (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.player_id, 'name', p.username, 'role', s.role, 'since', s.granted_at,
                    'by', (SELECT username FROM players WHERE id = s.granted_by)) ORDER BY staff_rank(s.role) DESC, p.username), '[]')
             FROM staff_members s JOIN players p ON p.id = s.player_id) END);
END $$;

-- POST /api/staff/players {q}: search by name (or an exact id).
CREATE OR REPLACE FUNCTION staff_players(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE q text := btrim(coalesce(args->>'q', ''));
BEGIN
    PERFORM staff_need(player, 'player.view_basic');
    PERFORM staff_limit(player, 'read');
    IF length(q) < 1 THEN
        RETURN jsonb_build_object('players', '[]'::jsonb);
    END IF;
    RETURN jsonb_build_object('players', (SELECT coalesce(jsonb_agg(staff_brief(p) ORDER BY (lower(p.username) = lower(q)) DESC,
                                                   (lower(p.username) LIKE lower(q) || '%') DESC, p.last_seen_at DESC), '[]')
        FROM (SELECT * FROM players p
              WHERE (q ~ '^[0-9]{1,18}$' AND p.id = q::bigint)
                 OR strpos(lower(p.username), lower(q)) > 0
              ORDER BY (lower(p.username) = lower(q)) DESC, (lower(p.username) LIKE lower(q) || '%') DESC, p.last_seen_at DESC
              LIMIT setting_num('roles.search_limit', 25)::int) p));
END $$;

-- POST /api/staff/player {id}: the card. Basic for player.view_basic; the money summary for player.view_full; the
-- reports about them for reports.view; their recent chat lines for chat.delete. Reading only.
CREATE OR REPLACE FUNCTION staff_player(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; r jsonb;
BEGIN
    PERFORM staff_need(player, 'player.view_basic');
    PERFORM staff_limit(player, 'read');
    pl := staff_target(args);
    r := staff_brief(pl) || jsonb_build_object(
        'sanctions', (SELECT coalesce(jsonb_agg(staff_sanction_json(s) ORDER BY s.id DESC), '[]')
                      FROM (SELECT * FROM player_sanctions WHERE player_id = pl.id ORDER BY id DESC LIMIT 50) s),
        'bans', (SELECT coalesce(jsonb_agg(ac_ban_json(b) ORDER BY b.id DESC), '[]')
                 FROM (SELECT * FROM ac_bans WHERE player_id = pl.id ORDER BY id DESC LIMIT 20) b),
        'can', staff_actions_for(player, pl.id));
    IF staff_can(player, 'reports.view') THEN
        r := r || jsonb_build_object('reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at,
                'reason', x.reason, 'note', x.note, 'status', x.status, 'by', u.username) ORDER BY x.id DESC), '[]')
            FROM (SELECT * FROM ac_reports WHERE subject_id = pl.id ORDER BY id DESC LIMIT 30) x JOIN players u ON u.id = x.reporter_id));
    END IF;
    IF staff_can(player, 'chat.delete') THEN
        r := r || jsonb_build_object('chat', (SELECT coalesce(jsonb_agg(c ORDER BY c->>'at' DESC), '[]') FROM (
            SELECT jsonb_build_object('kind', 'dm', 'id', d.id, 'body', d.body, 'at', d.at, 'to', (SELECT username FROM players WHERE id = d.to_id)) AS c
            FROM (SELECT * FROM direct_messages WHERE from_id = pl.id ORDER BY id DESC LIMIT 15) d
            UNION ALL
            SELECT jsonb_build_object('kind', 'party', 'id', c.id, 'body', c.body, 'at', c.at, 'to', 'party')
            FROM (SELECT * FROM party_chat WHERE player_id = pl.id ORDER BY id DESC LIMIT 15) c) q));
    END IF;
    IF staff_can(player, 'player.view_full') THEN
        r := r || jsonb_build_object('economy', jsonb_build_object('cash', pl.cash, 'bank', pl.bank, 'dirtyCash', pl.dirty_cash,
            'properties', (SELECT count(*) FROM properties WHERE owner_player_id = pl.id),
            'ledger', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', l.created_at, 'amount', l.amount, 'balance', l.balance,
                    'kind', l.kind, 'note', l.note) ORDER BY l.id DESC), '[]')
                FROM (SELECT * FROM ledger WHERE player_id = pl.id ORDER BY id DESC LIMIT 20) l)));
    END IF;
    RETURN r;
END $$;

-- POST /api/staff/act {action, target, reason, minutes?, report?, kind?, message?}
CREATE OR REPLACE FUNCTION staff_act(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE
    act text := lower(coalesce(args->>'action', ''));
    pl players; why text; mins double precision; perm boolean := false; ban_ bigint; sid bigint; n integer;
    msg_id bigint; body_ text; author bigint; mkind text; line text; until_ timestamptz; rep bigint;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF staff_role(player) IS NULL THEN
        PERFORM api_fail(403, 'staff only');
    END IF;
    IF act NOT IN ('warn', 'mute', 'unmute', 'kick', 'ban', 'unban', 'delete_message') THEN
        PERFORM api_fail(422, 'which action? warn, mute, unmute, kick, ban, unban or delete_message');
    END IF;
    PERFORM staff_limit(player, 'act');
    IF args->>'minutes' IS NOT NULL AND btrim(args->>'minutes') <> '' THEN
        BEGIN
            mins := (args->>'minutes')::double precision;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(422, 'minutes: a number');
        END;
    END IF;
    rep := CASE WHEN args->>'report' ~ '^[0-9]{1,18}$' THEN (args->>'report')::bigint END;

    IF act = 'delete_message' THEN
        -- a chat line: {kind: "dm" | "party", message: id}; its author is the target
        PERFORM staff_need(player, 'chat.delete');
        mkind := coalesce(args->>'kind', '');
        msg_id := CASE WHEN coalesce(args->>'message', '') ~ '^[0-9]{1,18}$' THEN (args->>'message')::bigint END;
        IF mkind = 'dm' THEN
            SELECT from_id, body INTO author, body_ FROM direct_messages WHERE id = msg_id;
        ELSIF mkind = 'party' THEN
            SELECT player_id, body INTO author, body_ FROM party_chat WHERE id = msg_id;
        ELSE
            PERFORM api_fail(422, 'which chat? kind "dm" or "party"');
        END IF;
        IF author IS NULL THEN
            PERFORM api_fail(404, 'no such message');
        END IF;
        why := staff_reason(args);
        PERFORM staff_need_outrank(player, author);
        IF mkind = 'dm' THEN DELETE FROM direct_messages WHERE id = msg_id; ELSE DELETE FROM party_chat WHERE id = msg_id; END IF;
        PERFORM staff_log_add(player, 'delete_message', author, why, jsonb_build_object('kind', mkind, 'message', msg_id, 'body', body_));
        RETURN jsonb_build_object('ok', true, 'line', 'Message deleted.');
    END IF;

    pl := staff_target(args);
    why := staff_reason(args);
    PERFORM staff_need_outrank(player, pl.id);

    IF act = 'warn' THEN
        PERFORM staff_need(player, 'player.warn');
        INSERT INTO player_sanctions (player_id, kind, reason, by_id) VALUES (pl.id, 'warn', why, player) RETURNING id INTO sid;
        line := format('%s was warned.', pl.username);
    ELSIF act = 'mute' THEN
        PERFORM staff_need(player, 'chat.mute');
        IF mins IS NULL OR mins < 1 OR mins > setting_num('roles.mute_max_minutes', 43200) THEN
            PERFORM api_fail(422, format('mute for how long? 1 to %s minutes', setting_num('roles.mute_max_minutes', 43200)::bigint));
        END IF;
        until_ := now() + mins * interval '1 minute';
        INSERT INTO player_sanctions (player_id, kind, reason, until, by_id) VALUES (pl.id, 'mute', why, until_, player) RETURNING id INTO sid;
        line := format('%s is muted for %s minutes.', pl.username, round(mins));
    ELSIF act = 'unmute' THEN
        PERFORM staff_need(player, 'chat.mute');
        UPDATE player_sanctions SET lifted_at = now(), lifted_by = player, lift_reason = why
        WHERE player_id = pl.id AND kind = 'mute' AND lifted_at IS NULL AND until > now();
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n = 0 THEN
            PERFORM api_fail(404, 'they are not muted');
        END IF;
        line := format('%s can chat again.', pl.username);
    ELSIF act = 'kick' THEN
        PERFORM staff_need(player, 'player.kick');
        until_ := now() + setting_num('roles.kick_minutes', 10) * interval '1 minute';
        INSERT INTO player_sanctions (player_id, kind, reason, until, by_id) VALUES (pl.id, 'kick', why, until_, player) RETURNING id INTO sid;
        line := format('%s is kicked from their match and kept out for %s minutes.', pl.username, setting_num('roles.kick_minutes', 10)::bigint);
    ELSIF act = 'ban' THEN
        -- minutes: a timed ban (player.ban_temp up to roles.mod_ban_max_minutes, player.ban up to roles.ban_max_minutes);
        -- no minutes, or permanent: for good (player.ban)
        perm := coalesce((args->>'permanent')::boolean, false) OR mins IS NULL;
        IF perm THEN
            PERFORM staff_need(player, 'player.ban');
        ELSE
            IF mins < 1 OR mins > setting_num('roles.ban_max_minutes', 525600) THEN
                PERFORM api_fail(422, format('ban for how long? 1 to %s minutes, or for good', setting_num('roles.ban_max_minutes', 525600)::bigint));
            END IF;
            IF NOT staff_can(player, 'player.ban') THEN
                PERFORM staff_need(player, 'player.ban_temp');
                IF mins > setting_num('roles.mod_ban_max_minutes', 10080) THEN
                    PERFORM api_fail(403, format('your role bans for at most %s minutes', setting_num('roles.mod_ban_max_minutes', 10080)::bigint));
                END IF;
            END IF;
        END IF;
        ban_ := ac_ban(pl.id, CASE WHEN perm THEN NULL ELSE mins / 60 END, perm, why, 'admin', player, rep, NULL);
        INSERT INTO player_sanctions (player_id, kind, reason, until, by_id, ban_id)
        VALUES (pl.id, 'ban', why, (SELECT until FROM ac_bans WHERE id = ban_), player, ban_) RETURNING id INTO sid;
        line := format('%s is banned %s.', pl.username, CASE WHEN perm THEN 'for good' ELSE 'for ' || round(mins) || ' minutes' END);
    ELSIF act = 'unban' THEN
        PERFORM staff_need(player, 'player.unban');
        n := 0;
        FOR ban_ IN SELECT id FROM ac_bans WHERE player_id = pl.id AND lifted_at IS NULL AND (permanent OR until > now()) LOOP
            PERFORM ac_lift(ban_, player, why);
            n := n + 1;
        END LOOP;
        IF n = 0 THEN
            PERFORM api_fail(404, 'they are not banned');
        END IF;
        UPDATE player_sanctions SET lifted_at = now(), lifted_by = player, lift_reason = why
        WHERE player_id = pl.id AND kind = 'ban' AND lifted_at IS NULL;
        line := format('%s is no longer banned.', pl.username);
    END IF;

    IF rep IS NOT NULL AND staff_can(player, 'reports.resolve') THEN
        UPDATE ac_reports SET status = 'actioned', reviewed_by = player, reviewed_at = now(), review_note = act || ': ' || why
        WHERE id = rep AND subject_id = pl.id AND status = 'open';
    END IF;
    PERFORM staff_log_add(player, act, pl.id, why, jsonb_strip_nulls(jsonb_build_object('minutes', mins, 'permanent', CASE WHEN act = 'ban' THEN perm END,
        'sanction', sid, 'ban', CASE WHEN act = 'ban' THEN ban_ END, 'report', rep, 'until', until_, 'role', staff_role(pl.id))));
    RETURN jsonb_build_object('ok', true, 'line', line, 'player', staff_brief((SELECT p FROM players p WHERE p.id = pl.id)));
END $$;

-- POST /api/staff/grant {target, role, reason?}: make someone a mod (staff.grant_mod) or an admin (staff.grant_admin),
-- always below your own rank; a role they already have at or above yours cannot be changed.
CREATE OR REPLACE FUNCTION staff_grant(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; r text := lower(coalesce(args->>'role', '')); was text; why text := left(btrim(coalesce(args->>'reason', '')), 500);
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF staff_role(player) IS NULL THEN
        PERFORM api_fail(403, 'staff only');
    END IF;
    PERFORM staff_limit(player, 'act');
    IF r NOT IN ('mod', 'admin') THEN
        PERFORM api_fail(422, CASE WHEN r = 'owner' THEN 'the owner is set from the database, never here' ELSE 'which role? mod or admin' END);
    END IF;
    PERFORM staff_need(player, 'staff.grant_' || r);
    IF staff_rank(r) >= staff_rank_of(player) THEN
        PERFORM api_fail(403, 'you cannot grant a role at or above your own');
    END IF;
    pl := staff_target(args);
    IF pl.is_guest THEN
        PERFORM api_fail(422, 'guests cannot be staff: they must save their account first');
    END IF;
    PERFORM staff_need_outrank(player, pl.id);
    was := staff_role(pl.id);
    IF was = r THEN
        PERFORM api_fail(409, format('%s is already %s', pl.username, r));
    END IF;
    IF was IS NOT NULL THEN
        -- changing a role takes the right to take the old one away too
        PERFORM staff_need(player, 'staff.revoke_' || was);
    END IF;
    INSERT INTO staff_members (player_id, role, granted_by) VALUES (pl.id, r, player)
    ON CONFLICT (player_id) DO UPDATE SET role = EXCLUDED.role, granted_by = EXCLUDED.granted_by, granted_at = now();
    PERFORM staff_log_add(player, 'grant', pl.id, nullif(why, ''), jsonb_build_object('role', r, 'was', was));
    RETURN jsonb_build_object('ok', true, 'line', format('%s is now %s.', pl.username, CASE r WHEN 'mod' THEN 'a mod' ELSE 'an admin' END),
        'player', staff_brief((SELECT p FROM players p WHERE p.id = pl.id)));
END $$;

-- POST /api/staff/revoke {target, reason?}: a mod (staff.revoke_mod) or an admin (staff.revoke_admin) stops being
-- staff. Never the owner.
CREATE OR REPLACE FUNCTION staff_revoke(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; was text; why text := left(btrim(coalesce(args->>'reason', '')), 500);
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF staff_role(player) IS NULL THEN
        PERFORM api_fail(403, 'staff only');
    END IF;
    PERFORM staff_limit(player, 'act');
    pl := staff_target(args);
    was := staff_role(pl.id);
    IF was IS NULL THEN
        PERFORM api_fail(404, format('%s is not staff', pl.username));
    END IF;
    IF was = 'owner' THEN
        PERFORM api_fail(403, 'the owner cannot be removed');
    END IF;
    PERFORM staff_need(player, 'staff.revoke_' || was);
    PERFORM staff_need_outrank(player, pl.id);
    DELETE FROM staff_members WHERE player_id = pl.id;
    PERFORM staff_log_add(player, 'revoke', pl.id, nullif(why, ''), jsonb_build_object('role', was));
    RETURN jsonb_build_object('ok', true, 'line', format('%s is no longer %s.', pl.username, CASE was WHEN 'mod' THEN 'a mod' ELSE 'an admin' END));
END $$;

-- POST /api/staff/log {before?, target?}: newest first, a page at a time. Read only: there is no way to change it.
CREATE OR REPLACE FUNCTION staff_log_page(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE before_ bigint := CASE WHEN args->>'before' ~ '^[0-9]{1,18}$' THEN (args->>'before')::bigint END;
        tgt bigint := CASE WHEN args->>'target' ~ '^[0-9]{1,18}$' THEN (args->>'target')::bigint END;
BEGIN
    PERFORM staff_need(player, 'staff.log_view');
    PERFORM staff_limit(player, 'read');
    RETURN jsonb_build_object('log', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'at', l.at, 'action', l.action,
            'who', w.username, 'whoId', l.who, 'target', t.username, 'targetId', l.target, 'reason', l.reason, 'details', l.details)
            ORDER BY l.id DESC), '[]')
        FROM (SELECT * FROM staff_log WHERE (before_ IS NULL OR id < before_) AND (tgt IS NULL OR target = tgt)
              ORDER BY id DESC LIMIT setting_num('roles.log_page', 50)::int) l
        LEFT JOIN players w ON w.id = l.who LEFT JOIN players t ON t.id = l.target));
END $$;

-- POST /api/staff/reports {status?}: the queue (071's ac_reports), open ones first by default.
CREATE OR REPLACE FUNCTION staff_reports(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE st text := coalesce(nullif(args->>'status', ''), 'open');
BEGIN
    PERFORM staff_need(player, 'reports.view');
    PERFORM staff_limit(player, 'read');
    IF st NOT IN ('open', 'dismissed', 'actioned', 'all') THEN
        PERFORM api_fail(422, 'status: open, dismissed, actioned or all');
    END IF;
    RETURN jsonb_build_object('reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at, 'reason', x.reason,
            'note', x.note, 'status', x.status, 'by', u.username, 'byId', x.reporter_id, 'subject', v.username, 'subjectId', x.subject_id,
            'subjectRole', staff_role(x.subject_id), 'reviewNote', x.review_note, 'reviewedBy', (SELECT username FROM players WHERE id = x.reviewed_by))
            ORDER BY x.id DESC), '[]')
        FROM (SELECT * FROM ac_reports WHERE st = 'all' OR status = st ORDER BY id DESC LIMIT 100) x
        JOIN players u ON u.id = x.reporter_id JOIN players v ON v.id = x.subject_id));
END $$;

-- POST /api/staff/resolve {id, status: dismissed | actioned, note?}
CREATE OR REPLACE FUNCTION staff_resolve(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE st text := coalesce(args->>'status', ''); rep ac_reports; note_ text := left(btrim(coalesce(args->>'note', args->>'reason', '')), 500);
BEGIN
    PERFORM staff_need(player, 'reports.resolve');
    PERFORM staff_limit(player, 'act');
    IF st NOT IN ('dismissed', 'actioned') THEN
        PERFORM api_fail(422, 'dismissed or actioned?');
    END IF;
    UPDATE ac_reports SET status = st, reviewed_by = player, reviewed_at = now(), review_note = note_
    WHERE id = CASE WHEN args->>'id' ~ '^[0-9]{1,18}$' THEN (args->>'id')::bigint END AND status = 'open' RETURNING * INTO rep;
    IF rep.id IS NULL THEN
        PERFORM api_fail(404, 'no such open report');
    END IF;
    PERFORM staff_log_add(player, 'report_' || st, rep.subject_id, nullif(note_, ''), jsonb_build_object('report', rep.id));
    RETURN jsonb_build_object('ok', true, 'line', CASE st WHEN 'dismissed' THEN 'Report dismissed.' ELSE 'Report marked as dealt with.' END);
END $$;

-- POST /api/staff/gs_drops {gs, ids}: the game server's question every few seconds: which of these players must leave
-- their match (kicked or banned now)? Ids are "p123" or 123. Needs the game server's secret (102).
CREATE OR REPLACE FUNCTION staff_gs_drops(args jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE ids bigint[];
BEGIN
    IF NOT coalesce(gameserver_ok(args->>'gs'), false) THEN
        PERFORM api_fail(403, 'only the game server can do that');
    END IF;
    SELECT coalesce(array_agg(DISTINCT substring(v FROM '([0-9]{1,18})$')::bigint), '{}') INTO ids
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(args->'ids') = 'array' THEN args->'ids' ELSE '[]' END) v
    WHERE v ~ '^p?[0-9]{1,18}$';
    IF array_length(ids, 1) > 500 THEN
        PERFORM api_fail(422, 'at most 500 players at a time');
    END IF;
    RETURN jsonb_build_object('drop', (SELECT coalesce(jsonb_agg(d), '[]') FROM (
        SELECT jsonb_build_object('id', 'p' || p.id, 'kind', 'ban', 'until', p.banned_until,
               'msg', 'You are banned ' || CASE WHEN p.banned_until = 'infinity' THEN 'for good' ELSE 'until ' || staff_when(p.banned_until) END) AS d
        FROM players p WHERE p.id = ANY (ids) AND p.banned_until > now()
        UNION ALL
        SELECT jsonb_build_object('id', 'p' || k.player_id, 'kind', 'kick', 'until', max(k.until),
               'msg', 'A moderator removed you from this match: ' || (array_agg(k.reason ORDER BY k.until DESC))[1])
        FROM player_sanctions k
        WHERE k.player_id = ANY (ids) AND k.kind = 'kick' AND k.lifted_at IS NULL AND k.until > now()
          AND NOT EXISTS (SELECT 1 FROM players p WHERE p.id = k.player_id AND p.banned_until > now())
        GROUP BY k.player_id) q));
END $$;

-- POST /api/report {target, reason, context}: a player reports another (071's ac_report: rate limited, one open report
-- per pair a day). A reason outside 071's list is kept in the note, as "other".
CREATE OR REPLACE FUNCTION staff_report(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE why text := lower(btrim(coalesce(args->>'reason', ''))); note_ text := btrim(coalesce(args->>'context', args->>'note', ''));
        t text := btrim(coalesce(args->>'target', args->>'id', args->>'name', ''));
BEGIN
    IF why NOT IN ('speed', 'bot', 'money', 'exploit', 'abuse', 'other') THEN
        IF why = '' THEN
            PERFORM api_fail(422, 'what for? say what happened');
        END IF;
        note_ := btrim(args->>'reason' || CASE WHEN note_ <> '' THEN ': ' || note_ ELSE '' END);
        why := 'other';
    END IF;
    RETURN ac_report(player, jsonb_build_object('reason', why, 'note', left(note_, 500))
        || CASE WHEN t ~ '^[0-9]{1,18}$' THEN jsonb_build_object('id', t) ELSE jsonb_build_object('name', t) END);
END $$;

-- The router. `path` is /api/staff/<name> (or /api/ac/staff/<name>, the same); `args` the body merged with the query.
CREATE OR REPLACE FUNCTION staff_request(player bigint, method text, path text, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE name text := regexp_replace(path, '^/api/(ac/)?staff/', '');
BEGIN
    player := coalesce(player, 0);
    args := CASE WHEN jsonb_typeof(args) = 'object' THEN args ELSE '{}' END;
    IF upper(coalesce(method, '')) NOT IN ('GET', 'POST') THEN
        PERFORM api_fail(405, 'use GET or POST');
    END IF;
    CASE name
        WHEN 'list' THEN RETURN staff_list();
        WHEN 'banned' THEN RETURN coalesce(staff_ban_of_token(args->>'token'), jsonb_build_object('banned', false));
        WHEN 'gs_drops' THEN RETURN staff_gs_drops(args);
        WHEN 'status' THEN RETURN staff_status(player, args);
        WHEN 'me' THEN RETURN staff_me(player);
        WHEN 'players' THEN RETURN staff_players(player, args);
        WHEN 'player' THEN RETURN staff_player(player, args);
        WHEN 'log' THEN RETURN staff_log_page(player, args);
        WHEN 'reports' THEN RETURN staff_reports(player, args);
        ELSE NULL;
    END CASE;
    -- the rest change something: POST only
    IF upper(coalesce(method, '')) <> 'POST' THEN
        PERFORM api_fail(405, 'use POST');
    END IF;
    CASE name
        WHEN 'act' THEN RETURN staff_act(player, args);
        WHEN 'grant' THEN RETURN staff_grant(player, args);
        WHEN 'revoke' THEN RETURN staff_revoke(player, args);
        WHEN 'resolve' THEN RETURN staff_resolve(player, args);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- ---- wired into what both servers already forward -----------------------------------------------------------------

-- 071's review page (/api/ac/admin/*) asks the staff rules too: it bans for any length, so it is player.ban's; lifting
-- and appeals are player.unban's; a ban there obeys the rank rule; and each change is in staff_log.
ALTER FUNCTION ac_admin(bigint, text, jsonb) RENAME TO ac_admin_071;
CREATE FUNCTION ac_admin(player bigint, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; tgt bigint; id_ bigint := CASE WHEN body->>'id' ~ '^[0-9]{1,18}$' THEN (body->>'id')::bigint END;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path IN ('/api/ac/admin/lift', '/api/ac/admin/appeal') THEN
        PERFORM staff_need(player, 'player.unban');
    ELSIF path = '/api/ac/admin/report' THEN
        PERFORM staff_need(player, 'reports.resolve');
        PERFORM staff_need(player, 'player.ban');
    ELSE
        PERFORM staff_need(player, 'player.ban');
    END IF;
    IF path = '/api/ac/admin/ban' AND id_ IS NOT NULL THEN
        PERFORM staff_need_outrank(player, id_);
    END IF;
    r := ac_admin_071(player, path, body);
    IF path <> '/api/ac/admin' AND path <> '/api/ac/admin/player' THEN
        tgt := CASE path
            WHEN '/api/ac/admin/ban' THEN id_
            WHEN '/api/ac/admin/lift' THEN (SELECT player_id FROM ac_bans WHERE id = id_)
            WHEN '/api/ac/admin/review' THEN (SELECT player_id FROM ac_bans WHERE id = id_)
            WHEN '/api/ac/admin/report' THEN (SELECT subject_id FROM ac_reports WHERE id = id_)
            WHEN '/api/ac/admin/appeal' THEN (SELECT player_id FROM ac_appeals WHERE id = id_) END;
        PERFORM staff_log_add(player, 'ac.' || regexp_replace(path, '^/api/ac/admin/', ''), tgt,
            nullif(coalesce(body->>'reason', body->>'note', ''), ''), body - 'reason' - 'note');
        IF path = '/api/ac/admin/ban' THEN
            INSERT INTO player_sanctions (player_id, kind, reason, until, by_id, ban_id)
            SELECT b.player_id, 'ban', b.reason, b.until, player, b.id FROM ac_bans b WHERE b.id = (r->>'ban')::bigint;
        END IF;
    END IF;
    RETURN r;
END $$;

-- 046's empire admin actions (settings, world events, settling a player) are settings.edit's, and logged.
ALTER FUNCTION emp_admin_action(bigint, text, jsonb) RENAME TO emp_admin_action_046;
CREATE FUNCTION emp_admin_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    PERFORM staff_need(player, 'settings.edit');
    r := emp_admin_action_046(player, act, body);
    PERFORM staff_log_add(player, 'empire.' || coalesce(act, ''), CASE WHEN body->>'player' ~ '^[0-9]{1,18}$' THEN (body->>'player')::bigint END,
        NULL, body);
    RETURN r;
END $$;

-- 071's /api/ac/* router, with /api/ac/staff/* (what the OkayScript server and the SQL API already forward, with
-- the body) and 071's report taking the staff panel's field names too.
ALTER FUNCTION ac_request(bigint, text, text, jsonb) RENAME TO ac_request_071;
CREATE FUNCTION ac_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/ac/staff/%' THEN
        RETURN staff_request(coalesce(player, 0), method, path, body);
    END IF;
    IF path = '/api/ac/report' AND jsonb_typeof(body) = 'object' AND body ? 'target' THEN
        IF upper(method) <> 'POST' THEN
            PERFORM api_fail(405, 'use POST');
        END IF;
        RETURN staff_report(coalesce(player, 0), body);
    END IF;
    RETURN ac_request_071(player, method, path, body);
END $$;

-- The SQL API: /api/staff/* (the query merged into the body) and /api/report.
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_103;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE args jsonb := coalesce(query, '{}') || CASE WHEN jsonb_typeof(body) = 'object' THEN body ELSE '{}' END;
BEGIN
    IF path LIKE '/api/staff/%' THEN
        RETURN staff_request(CASE WHEN path IN ('/api/staff/list', '/api/staff/banned', '/api/staff/gs_drops') THEN 0
                                  ELSE api_player_of(coalesce(token, '')) END, method, path, args);
    ELSIF path = '/api/report' THEN
        IF upper(method) <> 'POST' THEN
            PERFORM api_fail(405, 'use POST');
        END IF;
        RETURN staff_report(api_player_of(coalesce(token, '')), args);
    END IF;
    RETURN api_route_103(method, path, query, body, token, ip);
END $$;

-- /api/me on the SQL API says who is staff (staff only: {role, perms}). The OkayScript server's /api/me is written in
-- OkayScript (auth.okay) and does not carry it without a rebuild; pages ask /api/ac/staff/status instead.
ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_103;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_103(player) || CASE WHEN staff_role(player) IS NULL THEN '{}'::jsonb
        ELSE jsonb_build_object('staff', jsonb_build_object('role', staff_role(player), 'perms', staff_perms_of(staff_role(player)))) END
$$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'staff\_%' OR p.proname IN ('ac_admin', 'ac_admin_071', 'ac_request', 'ac_request_071',
                    'ac_ban', 'ac_sync_ban', 'ac_observe', 'api_player_of', 'api_route', 'api_route_103', 'api_profile',
                    'api_profile_103', 'emp_admin_action', 'emp_admin_action_046')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
