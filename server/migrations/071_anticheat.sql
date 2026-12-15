-- 071_anticheat: OkayGuard for OpenWar, phases B and C (docs/ANTICHEAT.md). Owner, 2026-12-15: "Look at okayengine at
-- anticheat and add some anti cheat measures so people can't cheat". Built after OkaySpaceGameEngine's OkayAntiCheat
-- (engine/include/okay/AntiCheat: CheatDetect.hpp's DetectKind and DetectAction ladder, Enforcement.hpp's safeguards),
-- in SQL beside the game's rules, because a browser is never trusted: the server decides, the client only adds evidence.
--
-- Enforce: the rest of the DetectAction ladder.
--   ShadowRestrict  money-making actions answer a neutral "busy, try again later" (detect.shadowPaths)
--   Kick            every session ended: sign in again
--   BanRequest      a TEMPORARY ban of at most 24 hours, queued for review. Enforcement.hpp's rule 4: only when the
--                   server has evidence from two different server detectors in the last day (or one named in
--                   detect.proofKinds). Otherwise the ladder stops at Kick. Client evidence and player reports never
--                   count towards a ban.
-- Bans (ac_bans) drive players.banned_until, which sign-in and every session already obey (009, auth.okay). Only an
-- admin bans for longer or for good, and every ban, lift and decision is written to ac_audit, which is append-only.
--
-- Detect (new evidence kinds; every threshold is a setting):
--   InputRegularity  bot timing: the last detect.regularityActions player actions (detect.regularityPaths) at
--                    near-constant gaps (CheatDetect.hpp's regularityMaxCv), or actions in detect.allDayHours of the
--                    last 24 hours
--   MultiAccount     gifts between accounts that signed in from the same network (a keyed hash of the address,
--                    never the address itself) in the last detect.sharedIpDays days
--   PlayerReports    detect.reportsToFlag different players reported someone in a day
--   Client           the page's own signals (a webdriver, automation markers, scripted clicks): weak evidence, never
--                    taking anyone past Flag on its own (Enforcement.hpp's rule 1 and 2)
--
-- Players: report a cheater (POST /api/ac/report), and appeal a suspension from the sign-in screen with their password
-- (POST /api/ac/appeal: one open appeal per ban, three in all). Admins (players.is_admin): /api/ac/admin/*.
-- ac_tick() runs the periodic detectors (pg_cron every 10 minutes on Supabase; the native server's job loop).

INSERT INTO settings (key, value) VALUES
    ('detect.shadowAt', '60'),
    ('detect.kickAt', '90'),
    ('detect.banAt', '140'),
    ('detect.banHours', '24'),                -- an automatic ban's length (never more than 24)
    ('detect.proofKinds', ''),                -- kinds whose evidence alone may ban (Enforcement.hpp: severity 5)
    ('detect.shadowPaths', '/api/street/act,/api/street/resolve,/api/street/errand/finish,/api/claim,/api/places/use,/api/empire/,/api/party/give,/api/properties/,/api/train/start'),
    ('detect.regularityPaths', '/api/street/act,/api/street/resolve,/api/street/challenge,/api/street/errand/,/api/places/use,/api/claim,/api/travel/start,/api/party/give,/api/empire/,/api/train/start'),
    ('detect.regularitySkip', '/api/empire/overview,/api/empire/levels,/api/empire/look,/api/empire/wars,/api/empire/crew'),
    ('detect.regularityActions', '20'),       -- gaps looked at
    ('detect.regularityMaxCv', '0.04'),       -- spread (standard deviation / mean) below this is a machine
    ('detect.regularityMinGap', '0.3'),       -- seconds: faster than this is a burst (MessageBurst's job)
    ('detect.regularityMaxGap', '120'),
    ('detect.allDayHours', '20'),             -- hours with actions out of the last 24
    ('detect.sharedIpDays', '7'),
    ('detect.multiGift', '2000'),             -- a gift of this much between such accounts counts once
    ('detect.reportsToFlag', '3'),
    ('detect.weight.InputRegularity', '6'),
    ('detect.weight.MultiAccount', '5'),
    ('detect.weight.PlayerReports', '4'),
    ('detect.weight.Client', '2'),
    ('report.per_hour', '20'),
    ('report.per_day', '60'),
    ('appeal.max', '3'),
    ('appeal.tries_per_hour', '10')
ON CONFLICT (key) DO NOTHING;

-- ---- tables -------------------------------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS ac_reports (
    id           bigserial PRIMARY KEY,
    reporter_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    subject_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reason       text NOT NULL CHECK (reason IN ('speed', 'bot', 'money', 'exploit', 'abuse', 'other')),
    note         text NOT NULL DEFAULT '',
    created_at   timestamptz NOT NULL DEFAULT now(),
    status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'dismissed', 'actioned')),
    reviewed_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    reviewed_at  timestamptz,
    review_note  text,
    CHECK (reporter_id <> subject_id)
);
CREATE INDEX IF NOT EXISTS ac_reports_subject ON ac_reports (subject_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ac_reports_reporter ON ac_reports (reporter_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ac_bans (
    id           bigserial PRIMARY KEY,
    player_id    bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reason       text NOT NULL,
    source       text NOT NULL CHECK (source IN ('auto', 'admin')),
    created_at   timestamptz NOT NULL DEFAULT now(),
    until        timestamptz,                       -- null: permanent
    permanent    boolean NOT NULL DEFAULT false,
    created_by   bigint REFERENCES players(id) ON DELETE SET NULL,
    report_id    bigint REFERENCES ac_reports(id) ON DELETE SET NULL,
    incident_id  bigint,
    reviewed_at  timestamptz,
    reviewed_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    lifted_at    timestamptz,
    lifted_by    bigint REFERENCES players(id) ON DELETE SET NULL,
    lift_reason  text,
    CHECK (permanent = (until IS NULL)),
    -- OkayGuard: an automatic ban is temporary, 24 hours at most; people decide permanent bans
    CONSTRAINT ac_bans_auto_short CHECK (source = 'admin' OR (NOT permanent AND until <= created_at + interval '24 hours'))
);
CREATE INDEX IF NOT EXISTS ac_bans_player ON ac_bans (player_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ac_appeals (
    id            bigserial PRIMARY KEY,
    ban_id        bigint NOT NULL REFERENCES ac_bans(id) ON DELETE CASCADE,
    player_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    message       text NOT NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'accepted', 'rejected')),
    decided_by    bigint REFERENCES players(id) ON DELETE SET NULL,
    decided_at    timestamptz,
    decision_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS ac_appeals_one_open ON ac_appeals (ban_id) WHERE status = 'open';

-- Append-only: who did what (an admin, or null for the system) to whom, and why.
CREATE TABLE IF NOT EXISTS ac_audit (
    id       bigserial PRIMARY KEY,
    at       timestamptz NOT NULL DEFAULT now(),
    actor    bigint,
    action   text NOT NULL,
    subject  bigint,
    detail   jsonb NOT NULL DEFAULT '{}'
);
CREATE OR REPLACE FUNCTION ac_audit_frozen() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'ac_audit is append-only';
END $$;
DROP TRIGGER IF EXISTS ac_audit_frozen ON ac_audit;
CREATE TRIGGER ac_audit_frozen BEFORE UPDATE OR DELETE ON ac_audit FOR EACH ROW EXECUTE FUNCTION ac_audit_frozen();

-- The times of a player's last actions (InputRegularity), the hours they acted in, and the networks they came from.
CREATE TABLE IF NOT EXISTS ac_timing (
    player_id  bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    at         timestamptz[] NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS ac_activity (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hour       timestamptz NOT NULL,
    PRIMARY KEY (player_id, hour)
);
CREATE TABLE IF NOT EXISTS ac_seen (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    net        text NOT NULL,                       -- HMAC-SHA256 of the address under ac_secret: never the address
    first_at   timestamptz NOT NULL DEFAULT now(),
    last_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, net)
);
CREATE INDEX IF NOT EXISTS ac_seen_net ON ac_seen (net, last_at DESC);
CREATE TABLE IF NOT EXISTS ac_secret (
    id   integer PRIMARY KEY CHECK (id = 1),
    key  bytea NOT NULL
);
INSERT INTO ac_secret (id, key) VALUES (1, gen_random_bytes(32)) ON CONFLICT (id) DO NOTHING;
-- What a periodic detector already counted (so a gift or a day is counted once).
CREATE TABLE IF NOT EXISTS ac_counted (
    kind  text NOT NULL,
    ref   text NOT NULL,
    at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (kind, ref)
);

DO $$
DECLARE r text; t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['ac_reports', 'ac_bans', 'ac_appeals', 'ac_audit', 'ac_timing', 'ac_activity', 'ac_seen',
                             'ac_secret', 'ac_counted'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON %I FROM %I', t, r);
            END IF;
        END LOOP;
    END LOOP;
END $$;

-- ---- helpers ------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ac_setting(k text, fallback text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT value FROM settings WHERE key = k), fallback)
$$;

-- Whether a path starts with one of a setting's comma-separated prefixes.
CREATE OR REPLACE FUNCTION ac_path_in(path text, k text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM unnest(string_to_array(ac_setting(k, ''), ',')) p
                   WHERE btrim(p) <> '' AND left(coalesce(path, ''), length(btrim(p))) = btrim(p))
$$;

CREATE OR REPLACE FUNCTION ac_rung(a text) RETURNS integer
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(array_position(ARRAY['None', 'Log', 'Flag', 'RateLimit', 'ShadowRestrict', 'Kick', 'BanRequest'], a), 1)
$$;

-- A network, as a keyed hash: the same address gives the same value, and the address can't be read back from it.
CREATE OR REPLACE FUNCTION ac_net(ip text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN coalesce(btrim(ip), '') IN ('', '?') THEN NULL
                ELSE encode(hmac(convert_to(btrim(ip), 'UTF8'), (SELECT key FROM ac_secret WHERE id = 1), 'sha256'), 'hex') END
$$;

-- A stored password against a typed one: bcrypt (the SQL API) or PBKDF2-SHA256 (the native server, auth.okay).
CREATE OR REPLACE FUNCTION ac_password_ok(stored text, pw text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE parts text[]; it integer; salt bytea; want bytea; k bytea := convert_to(coalesce(pw, ''), 'UTF8');
        u bytea; t bit(256); i integer;
BEGIN
    IF stored IS NULL OR pw IS NULL OR pw = '' THEN
        RETURN false;
    END IF;
    IF stored LIKE '$2%' THEN
        RETURN stored = crypt(pw, stored);
    END IF;
    IF stored LIKE '$pbkdf2-sha256$%' THEN
        parts := string_to_array(stored, '$');
        BEGIN
            it := parts[3]::integer;
            salt := decode(parts[4], 'base64');
            want := decode(parts[5], 'base64');
        EXCEPTION WHEN OTHERS THEN
            RETURN false;
        END;
        IF it < 1000 OR it > 10000000 OR length(want) <> 32 THEN
            RETURN false;
        END IF;
        u := hmac(salt || '\x00000001'::bytea, k, 'sha256');
        t := ('x' || encode(u, 'hex'))::bit(256);
        FOR i IN 2..it LOOP
            u := hmac(u, k, 'sha256');
            t := t # ('x' || encode(u, 'hex'))::bit(256);
        END LOOP;
        RETURN t = ('x' || encode(want, 'hex'))::bit(256);
    END IF;
    RETURN false;
END $$;

CREATE OR REPLACE FUNCTION ac_audit_add(actor bigint, action text, subject bigint, detail jsonb) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO ac_audit (actor, action, subject, detail) VALUES (actor, action, subject, coalesce(detail, '{}'))
$$;

-- ---- the ladder ---------------------------------------------------------------------------------------------------

-- The rung for a risk, all of OkayGuard's: a rung is kept until the risk falls below its threshold x releaseRatio.
CREATE OR REPLACE FUNCTION ac_action_for(risk double precision, current text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    rel double precision := setting_num('detect.releaseRatio', 0.6);
    names text[] := ARRAY['BanRequest', 'Kick', 'ShadowRestrict', 'RateLimit', 'Flag', 'Log'];
    keys text[] := ARRAY['detect.banAt', 'detect.kickAt', 'detect.shadowAt', 'detect.rateLimitAt', 'detect.flagAt', 'detect.logAt'];
    defs double precision[] := ARRAY[140, 90, 60, 40, 25, 10];
    cur integer := ac_rung(coalesce(current, 'None'));
    t double precision;
BEGIN
    FOR i IN 1..6 LOOP
        t := setting_num(keys[i], defs[i]);
        IF risk >= t OR (cur >= ac_rung(names[i]) AND risk >= t * rel) THEN
            RETURN names[i];
        END IF;
    END LOOP;
    RETURN 'None';
END $$;

-- Enforcement.hpp's rule 4: an automatic ban needs server evidence from two different detectors in the last day, or
-- one of the kinds named in detect.proofKinds. Client signals and player reports never count.
CREATE OR REPLACE FUNCTION ac_ban_allowed(player bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT count(DISTINCT kind) >= 2
           OR coalesce(bool_or(kind = ANY (string_to_array(ac_setting('detect.proofKinds', ''), ','))), false)
    FROM ac_evidence
    WHERE player_id = player AND t > now() - interval '24 hours' AND kind NOT IN ('Client', 'PlayerReports')
$$;

-- The player's ban now, from their bans: players.banned_until and ban_reason (what sign-in and sessions obey).
CREATE OR REPLACE FUNCTION ac_sync_ban(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE b ac_bans;
BEGIN
    SELECT * INTO b FROM ac_bans
    WHERE player_id = player AND lifted_at IS NULL AND (permanent OR until > now())
    ORDER BY permanent DESC, until DESC LIMIT 1;
    IF b.id IS NULL THEN
        UPDATE players SET banned_until = NULL, ban_reason = NULL WHERE id = player AND banned_until IS NOT NULL;
    ELSE
        UPDATE players SET banned_until = CASE WHEN b.permanent THEN 'infinity'::timestamptz ELSE b.until END,
                           ban_reason = b.reason
        WHERE id = player;
    END IF;
END $$;

-- A ban: written, the player signed out everywhere, the ban in force, the audit told. An automatic one is temporary.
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
    DELETE FROM sessions WHERE player_id = player;
    PERFORM ac_audit_add(actor, 'ban', player, jsonb_build_object('ban', id_, 'source', src, 'hours',
        CASE WHEN perm THEN NULL ELSE hours END, 'permanent', perm, 'reason', left(why, 300), 'report', report,
        'incident', incident));
    RETURN id_;
END $$;

CREATE OR REPLACE FUNCTION ac_lift(ban bigint, actor bigint, why text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE b ac_bans;
BEGIN
    UPDATE ac_bans SET lifted_at = now(), lifted_by = actor, lift_reason = left(why, 300)
    WHERE id = ban AND lifted_at IS NULL RETURNING * INTO b;
    IF b.id IS NULL THEN
        PERFORM api_fail(404, 'no such ban in force');
    END IF;
    PERFORM ac_sync_ban(b.player_id);
    PERFORM ac_audit_add(actor, 'lift', b.player_id, jsonb_build_object('ban', ban, 'reason', left(why, 300)));
END $$;

-- What a detector found, in words a player understands (shown with a suspension).
CREATE OR REPLACE FUNCTION ac_kind_words(kind text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE kind
        WHEN 'Teleport' THEN 'impossible movement' WHEN 'SpeedWindow' THEN 'moving too fast' WHEN 'SpeedBurst' THEN 'moving too fast'
        WHEN 'NoClip' THEN 'going through walls' WHEN 'EconomyDelta' THEN 'money that did not add up'
        WHEN 'CooldownBypass' THEN 'skipping waits' WHEN 'MessageBurst' THEN 'flooding the server' WHEN 'Malformed' THEN 'tampered requests'
        WHEN 'InputRegularity' THEN 'automated play' WHEN 'MultiAccount' THEN 'money passed between your own accounts'
        WHEN 'DuplicateItem' THEN 'duplicated items' ELSE lower(kind) END
$$;

-- 020's ac_record with the whole ladder. A client signal never takes the risk past flagAt (Enforcement.hpp's rule 1:
-- a client-only finding never bans); a ban without the evidence rule 4 wants stops at Kick.
CREATE OR REPLACE FUNCTION ac_record(player bigint, kind text, value double precision, threshold double precision,
                                     detail text, ip text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
    w double precision := setting_num('detect.weight.' || kind, 1);
    client boolean := kind = 'Client';
    add double precision; cur double precision; r double precision;
    before text; after text; prev text; body jsonb; inc bigint; sev integer; lvl text;
BEGIN
    IF player IS NULL OR player = 0 OR NOT EXISTS (SELECT 1 FROM players WHERE id = player) THEN
        RETURN 'None';
    END IF;
    add := w * least(value / greatest(threshold, 0.000001), setting_num('detect.severityCap', 4));
    SELECT action INTO before FROM ac_risk WHERE player_id = player FOR UPDATE;
    cur := ac_risk_now(player);
    IF client THEN
        add := least(add, greatest(0, setting_num('detect.flagAt', 25) - cur));
    END IF;
    INSERT INTO ac_evidence (player_id, kind, value, threshold, weight, detail, ip)
    VALUES (player, kind, value, threshold, w, left(coalesce(detail, ''), 500), ip);
    r := least(cur + add, setting_num('detect.riskCap', 200));
    after := ac_action_for(r, coalesce(before, 'None'));
    IF after = 'BanRequest' AND NOT ac_ban_allowed(player) THEN
        after := 'Kick';
    END IF;
    INSERT INTO ac_risk (player_id, risk, updated_at, action, action_at) VALUES (player, r, now(), after, now())
    ON CONFLICT (player_id) DO UPDATE SET risk = EXCLUDED.risk, updated_at = now(), action = EXCLUDED.action,
        action_at = CASE WHEN ac_risk.action = EXCLUDED.action THEN ac_risk.action_at ELSE now() END;
    IF ac_rung(after) > ac_rung(coalesce(before, 'None')) THEN
        sev := CASE after WHEN 'BanRequest' THEN 5 WHEN 'Kick' THEN 4 WHEN 'ShadowRestrict' THEN 4
                          WHEN 'RateLimit' THEN 3 WHEN 'Flag' THEN 2 ELSE 1 END;
        lvl := CASE after WHEN 'BanRequest' THEN 'ban' WHEN 'Kick' THEN 'disconnect' WHEN 'ShadowRestrict' THEN 'block'
                          WHEN 'RateLimit' THEN 'warn' ELSE 'log' END;
        SELECT record_hash INTO prev FROM ac_incidents ORDER BY id DESC LIMIT 1;
        body := jsonb_build_object('risk', round(r::numeric, 1), 'kind', kind, 'value', value, 'threshold', threshold,
                                   'detail', left(coalesce(detail, ''), 200));
        INSERT INTO ac_incidents (subject, rule, category, severity, source, level, why, evidence, prev_hash, record_hash)
        VALUES (player::text, CASE WHEN client THEN 'web.' ELSE 'srv.' END || lower(kind),
                CASE WHEN client THEN 'Automation' ELSE 'Gameplay' END, sev,
                CASE WHEN client THEN 'client' ELSE 'server' END, lvl,
                'risk ' || round(r::numeric, 1) || ' reached ' || after, body, prev,
                encode(digest(coalesce(prev, '') || player || kind || body::text || clock_timestamp()::text, 'sha256'), 'hex'))
        RETURNING id INTO inc;
        IF ac_rung(after) >= ac_rung('ShadowRestrict') THEN
            PERFORM ac_audit_add(NULL, lower(after), player, body || jsonb_build_object('incident', inc));
        END IF;
        IF after = 'Kick' THEN
            DELETE FROM sessions WHERE player_id = player;
        ELSIF after = 'BanRequest' THEN
            PERFORM ac_ban(player, setting_num('detect.banHours', 24), false,
                           'Automatic, for ' || (SELECT string_agg(DISTINCT ac_kind_words(e.kind), ' and ') FROM ac_evidence e
                                                 WHERE e.player_id = player AND e.t > now() - interval '24 hours'
                                                   AND e.kind NOT IN ('Client', 'PlayerReports')) || '. A moderator will review it.',
                           'auto', NULL, NULL, inc);
        END IF;
    END IF;
    RETURN after;
END $$;

-- 020's budget, halved from the RateLimit rung up (not only on it).
CREATE OR REPLACE FUNCTION ac_before(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE budget integer := setting_num('limits.player_per_minute', 120)::int; rung text; hits integer;
BEGIN
    IF player IS NULL OR player = 0 THEN
        RETURN;
    END IF;
    SELECT action INTO rung FROM ac_risk WHERE player_id = player;
    IF ac_rung(rung) >= ac_rung('RateLimit') AND ac_rung(ac_action_for(ac_risk_now(player), rung)) >= ac_rung('RateLimit') THEN
        budget := greatest(1, floor(budget * setting_num('detect.rateLimitFactor', 0.5))::int);
    END IF;
    INSERT INTO rate_limits AS r (key, window_start, hits) VALUES ('player:' || player, date_trunc('minute', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1
    RETURNING r.hits INTO hits;
    IF hits > budget THEN
        PERFORM api_fail(429, 'too many requests; slow down');
    END IF;
END $$;

-- ---- InputRegularity ----------------------------------------------------------------------------------------------

-- One player action: its time joins the last few; when they are as even as a machine's, that is evidence (and the
-- count starts again). The hour joins the hours they were active in.
CREATE OR REPLACE FUNCTION ac_note_action(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE n integer := greatest(5, setting_num('detect.regularityActions', 20)::int);
        stamps timestamptz[]; m double precision; sd double precision; cv double precision;
        maxcv double precision := setting_num('detect.regularityMaxCv', 0.04);
BEGIN
    INSERT INTO ac_activity (player_id, hour) VALUES (player, date_trunc('hour', now())) ON CONFLICT DO NOTHING;
    INSERT INTO ac_timing AS a (player_id, at) VALUES (player, ARRAY[clock_timestamp()])
    ON CONFLICT (player_id) DO UPDATE SET at = a.at || clock_timestamp()
    RETURNING at INTO stamps;
    IF cardinality(stamps) > n + 1 THEN
        stamps := stamps[cardinality(stamps) - n : cardinality(stamps)];
        UPDATE ac_timing SET at = stamps WHERE player_id = player;
    END IF;
    IF cardinality(stamps) < n + 1 THEN
        RETURN;
    END IF;
    SELECT avg(g), stddev_pop(g) INTO m, sd FROM (
        SELECT extract(epoch FROM (s - lag(s) OVER (ORDER BY i))) AS g FROM unnest(stamps) WITH ORDINALITY u(s, i)
    ) q WHERE g IS NOT NULL;
    IF m BETWEEN setting_num('detect.regularityMinGap', 0.3) AND setting_num('detect.regularityMaxGap', 120) THEN
        cv := sd / m;
        IF cv < maxcv THEN
            PERFORM ac_record(player, 'InputRegularity', maxcv / greatest(cv, maxcv / 4), 1,
                format('%s actions %s s apart, spread %s%%', n, round(m::numeric, 2), round((cv * 100)::numeric, 1)), NULL);
            UPDATE ac_timing SET at = '{}' WHERE player_id = player;
        END IF;
    END IF;
END $$;

-- ---- the gate before every signed-in action -----------------------------------------------------------------------

-- Both servers call this where 020 called ac_before: the request budget, where the player came from, the
-- ShadowRestrict refusal, and the action's timing.
CREATE OR REPLACE FUNCTION ac_gate(player bigint, ip text, method text, path text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE net_ text; rung text;
BEGIN
    PERFORM ac_before(player);
    IF player IS NULL OR player = 0 THEN
        RETURN;
    END IF;
    net_ := ac_net(ip);
    IF net_ IS NOT NULL THEN
        INSERT INTO ac_seen AS s (player_id, net) VALUES (player, net_)
        ON CONFLICT (player_id, net) DO UPDATE SET last_at = now() WHERE s.last_at < now() - interval '10 minutes';
    END IF;
    IF upper(coalesce(method, '')) <> 'POST' THEN
        RETURN;
    END IF;
    SELECT action INTO rung FROM ac_risk WHERE player_id = player;
    IF ac_rung(rung) >= ac_rung('ShadowRestrict') AND ac_path_in(path, 'detect.shadowPaths')
       AND ac_rung(ac_action_for(ac_risk_now(player), rung)) >= ac_rung('ShadowRestrict') THEN
        PERFORM api_fail(503, 'busy, try again later');
    END IF;
    IF ac_path_in(path, 'detect.regularityPaths') AND NOT ac_path_in(path, 'detect.regularitySkip') THEN
        PERFORM ac_note_action(player);
    END IF;
END $$;

-- ---- the periodic detectors ---------------------------------------------------------------------------------------

-- Every 10 minutes: the earnings scan (020), players active nearly round the clock, gifts between accounts on one
-- network, and the old rows. What it found.
CREATE OR REPLACE FUNCTION ac_tick() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r record; econ integer; allday integer := 0; multi integer := 0;
        hours integer := setting_num('detect.allDayHours', 20)::int;
BEGIN
    econ := ac_scan_economy();
    FOR r IN
        SELECT a.player_id, count(*) AS n FROM ac_activity a
        WHERE a.hour > now() - interval '24 hours' GROUP BY a.player_id HAVING count(*) >= hours
    LOOP
        INSERT INTO ac_counted (kind, ref) VALUES ('allday', r.player_id || ':' || to_char(now(), 'YYYY-MM-DD'))
        ON CONFLICT DO NOTHING;
        IF FOUND THEN
            PERFORM ac_record(r.player_id, 'InputRegularity', r.n, hours,
                              format('actions in %s of the last 24 hours', r.n), NULL);
            allday := allday + 1;
        END IF;
    END LOOP;
    FOR r IN
        SELECT g.id, g.from_id, g.to_id, g.cash FROM party_gives g
        WHERE g.at > now() - interval '1 day' AND coalesce(g.cash, 0) > 0
          AND NOT EXISTS (SELECT 1 FROM ac_counted c WHERE c.kind = 'gift' AND c.ref = g.id::text)
          AND EXISTS (SELECT 1 FROM ac_seen a JOIN ac_seen b ON b.net = a.net
                      WHERE a.player_id = g.from_id AND b.player_id = g.to_id
                        AND a.last_at > now() - make_interval(days => setting_num('detect.sharedIpDays', 7)::int)
                        AND b.last_at > now() - make_interval(days => setting_num('detect.sharedIpDays', 7)::int))
    LOOP
        INSERT INTO ac_counted (kind, ref) VALUES ('gift', r.id::text) ON CONFLICT DO NOTHING;
        PERFORM ac_record(r.to_id, 'MultiAccount', r.cash, setting_num('detect.multiGift', 2000),
                          format('$%s from player %s, who signs in from the same network', r.cash, r.from_id), NULL);
        multi := multi + 1;
    END LOOP;
    DELETE FROM ac_activity WHERE hour < now() - interval '2 days';
    DELETE FROM ac_seen WHERE last_at < now() - interval '30 days';
    DELETE FROM ac_counted WHERE at < now() - interval '3 days';
    -- bans that ran out: players.banned_until stays as the record of when, the session rules already let them in
    RETURN jsonb_build_object('economy', econ, 'allDay', allday, 'multiAccount', multi);
END $$;

-- ---- the API: /api/ac/* -------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ac_ban_json(b ac_bans) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', b.id, 'reason', b.reason, 'source', b.source, 'at', b.created_at, 'until', b.until,
        'permanent', b.permanent, 'lifted', b.lifted_at IS NOT NULL, 'liftedAt', b.lifted_at, 'reviewed', b.reviewed_at IS NOT NULL,
        'appeals', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'at', a.created_at, 'status', a.status,
                        'text', a.message, 'note', a.decision_note) ORDER BY a.id), '[]') FROM ac_appeals a WHERE a.ban_id = b.id),
        'appealsLeft', greatest(0, setting_num('appeal.max', 3)::int - (SELECT count(*) FROM ac_appeals a WHERE a.ban_id = b.id)))
$$;

-- A report of another player. Several different players reporting someone in a day is evidence.
CREATE OR REPLACE FUNCTION ac_report(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE subj players; why text := lower(coalesce(body->>'reason', '')); n integer; flag integer;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF (SELECT is_guest FROM players WHERE id = player) THEN
        PERFORM api_fail(403, 'make an account to report players');
    END IF;
    IF body->>'id' ~ '^[0-9]{1,18}$' THEN
        SELECT * INTO subj FROM players WHERE id = (body->>'id')::bigint;
    ELSE
        SELECT * INTO subj FROM players WHERE lower(username) = lower(coalesce(body->>'name', ''));
    END IF;
    IF subj.id IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    IF subj.id = player THEN
        PERFORM api_fail(400, 'you cannot report yourself');
    END IF;
    IF why NOT IN ('speed', 'bot', 'money', 'exploit', 'abuse', 'other') THEN
        PERFORM api_fail(400, 'what for? speed, bot, money, exploit, abuse or other');
    END IF;
    SELECT count(*) INTO n FROM ac_reports WHERE reporter_id = player AND created_at > now() - interval '1 hour';
    IF n >= setting_num('report.per_hour', 20) THEN
        PERFORM api_fail(429, 'that is a lot of reports: try again later');
    END IF;
    SELECT count(*) INTO n FROM ac_reports WHERE reporter_id = player AND created_at > now() - interval '1 day';
    IF n >= setting_num('report.per_day', 60) THEN
        PERFORM api_fail(429, 'that is a lot of reports: try again tomorrow');
    END IF;
    IF EXISTS (SELECT 1 FROM ac_reports WHERE reporter_id = player AND subject_id = subj.id AND status = 'open'
               AND created_at > now() - interval '1 day') THEN
        PERFORM api_fail(409, 'you already reported them: a moderator will look at it');
    END IF;
    INSERT INTO ac_reports (reporter_id, subject_id, reason, note)
    VALUES (player, subj.id, why, left(btrim(coalesce(body->>'note', '')), 500));
    flag := setting_num('detect.reportsToFlag', 3)::int;
    SELECT count(DISTINCT reporter_id) INTO n FROM ac_reports
    WHERE subject_id = subj.id AND created_at > now() - interval '1 day';
    IF n >= flag THEN
        INSERT INTO ac_counted (kind, ref) VALUES ('reports', subj.id || ':' || to_char(now(), 'YYYY-MM-DD'))
        ON CONFLICT DO NOTHING;
        IF FOUND THEN
            PERFORM ac_record(subj.id, 'PlayerReports', n, flag, format('%s players reported them today', n), NULL);
        END IF;
    END IF;
    RETURN jsonb_build_object('ok', true, 'line', 'Thanks. A moderator will look at it.');
END $$;

-- An appeal, from the sign-in screen: the account's name and password (or an email account's Supabase sign-in), since
-- a suspended account has no session.
-- With no text: what bans there are and what became of the appeals. A wrong password is an answer, not an error,
-- so the tries per hour are kept.
CREATE OR REPLACE FUNCTION ac_appeal(body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pl players; tries integer; txt text := btrim(coalesce(body->>'text', '')); b ac_bans; who uuid := auth_request_user();
BEGIN
    -- an email account: its Supabase Auth sign-in says who it is (022); else the player name and password
    IF who IS NOT NULL THEN
        SELECT * INTO pl FROM players WHERE auth_user = who;
    ELSE
        SELECT * INTO pl FROM players WHERE lower(username) = lower(coalesce(body->>'username', ''));
    END IF;
    INSERT INTO rate_limits AS r (key, window_start, hits)
    VALUES ('appeal:' || coalesce(who::text, lower(coalesce(body->>'username', ''))), date_trunc('hour', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1
    RETURNING r.hits INTO tries;
    IF tries > setting_num('appeal.tries_per_hour', 10) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'too many tries: wait an hour');
    END IF;
    IF pl.id IS NULL OR (who IS NULL AND NOT ac_password_ok(pl.password_hash, body->>'password')) THEN
        RETURN jsonb_build_object('ok', false, 'error', 'wrong username or password');
    END IF;
    IF txt <> '' THEN
        IF length(txt) < 10 THEN
            PERFORM api_fail(400, 'say a little more (10 characters or more)');
        END IF;
        IF body->>'ban' ~ '^[0-9]{1,18}$' THEN
            SELECT * INTO b FROM ac_bans WHERE id = (body->>'ban')::bigint AND player_id = pl.id;
        ELSE
            SELECT * INTO b FROM ac_bans WHERE player_id = pl.id AND lifted_at IS NULL AND (permanent OR until > now())
            ORDER BY id DESC LIMIT 1;
        END IF;
        IF b.id IS NULL OR b.lifted_at IS NOT NULL OR NOT (b.permanent OR b.until > now()) THEN
            PERFORM api_fail(404, 'there is no suspension to appeal');
        END IF;
        IF EXISTS (SELECT 1 FROM ac_appeals WHERE ban_id = b.id AND status = 'open') THEN
            PERFORM api_fail(409, 'your appeal is waiting for a moderator');
        END IF;
        IF (SELECT count(*) FROM ac_appeals WHERE ban_id = b.id) >= setting_num('appeal.max', 3) THEN
            PERFORM api_fail(409, 'no appeals left for this suspension');
        END IF;
        INSERT INTO ac_appeals (ban_id, player_id, message) VALUES (b.id, pl.id, left(txt, 2000));
        PERFORM ac_audit_add(pl.id, 'appeal', pl.id, jsonb_build_object('ban', b.id));
    END IF;
    RETURN jsonb_build_object('ok', true, 'bans', (SELECT coalesce(jsonb_agg(ac_ban_json(x) ORDER BY x.id DESC), '[]')
                                                   FROM ac_bans x WHERE x.player_id = pl.id
                                                     AND (x.lifted_at IS NULL OR x.lifted_at > now() - interval '30 days')
                                                     AND (x.permanent OR x.until > now() - interval '30 days')));
END $$;

-- The page's own signals. Weak evidence: once an hour per signal, never past Flag (ac_record).
CREATE OR REPLACE FUNCTION ac_signal(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s text := lower(coalesce(body->>'signal', ''));
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF s NOT IN ('webdriver', 'automation', 'untrusted_input', 'devtools') THEN
        PERFORM api_fail(400, 'unknown signal');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM ac_evidence WHERE player_id = player AND kind = 'Client' AND detail = s
                   AND t > now() - interval '1 hour') THEN
        PERFORM ac_record(player, 'Client', 1, 1, s, NULL);
    END IF;
    RETURN jsonb_build_object('ok', true);
END $$;

-- The admin's review page.
CREATE OR REPLACE FUNCTION ac_admin(player bigint, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE id_ bigint; s text; rep ac_reports; app ac_appeals; ban_ ac_bans; hours double precision; pl players;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF NOT coalesce((SELECT is_admin FROM players WHERE id = player), false) THEN
        PERFORM api_fail(403, 'admins only');
    END IF;
    IF body->>'id' ~ '^[0-9]{1,18}$' THEN
        id_ := (body->>'id')::bigint;
    END IF;
    IF path = '/api/ac/admin' THEN
        RETURN jsonb_build_object(
            'players', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'risk')::numeric DESC), '[]') FROM (
                SELECT jsonb_build_object('id', p.id, 'name', p.username, 'risk', round(ac_risk_now(p.id)::numeric, 1),
                    'action', ac_action_for(ac_risk_now(p.id), k.action), 'banned', coalesce(p.banned_until > now(), false),
                    'last', (SELECT jsonb_build_object('kind', e.kind, 'at', e.t, 'detail', e.detail) FROM ac_evidence e
                             WHERE e.player_id = p.id ORDER BY e.id DESC LIMIT 1)) AS x
                FROM ac_risk k JOIN players p ON p.id = k.player_id
                WHERE ac_risk_now(p.id) >= 1 OR k.updated_at > now() - interval '1 day'
                ORDER BY ac_risk_now(p.id) DESC LIMIT 40) q),
            'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at, 'reason', x.reason,
                    'note', x.note, 'by', u.username, 'subjectId', x.subject_id, 'subject', v.username) ORDER BY x.id DESC), '[]')
                FROM (SELECT * FROM ac_reports WHERE status = 'open' ORDER BY id DESC LIMIT 50) x
                JOIN players u ON u.id = x.reporter_id JOIN players v ON v.id = x.subject_id),
            'bans', (SELECT coalesce(jsonb_agg(ac_ban_json(x) || jsonb_build_object('playerId', x.player_id, 'player', u.username)
                    ORDER BY x.id DESC), '[]')
                FROM (SELECT * FROM ac_bans WHERE (lifted_at IS NULL AND (permanent OR until > now())) OR created_at > now() - interval '7 days'
                      ORDER BY id DESC LIMIT 50) x JOIN players u ON u.id = x.player_id),
            'appeals', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'ban', x.ban_id, 'at', x.created_at,
                    'text', x.message, 'player', u.username, 'playerId', x.player_id, 'reason', bn.reason) ORDER BY x.id), '[]')
                FROM ac_appeals x JOIN players u ON u.id = x.player_id JOIN ac_bans bn ON bn.id = x.ban_id
                WHERE x.status = 'open'));
    ELSIF path = '/api/ac/admin/player' THEN
        SELECT * INTO pl FROM players WHERE id = id_;
        IF pl.id IS NULL THEN
            PERFORM api_fail(404, 'no such player');
        END IF;
        RETURN jsonb_build_object('id', pl.id, 'name', pl.username, 'created', pl.created_at, 'guest', pl.is_guest,
            'risk', round(ac_risk_now(pl.id)::numeric, 1), 'action', ac_action_for(ac_risk_now(pl.id), (SELECT action FROM ac_risk WHERE player_id = pl.id)),
            'evidence', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', e.kind, 'at', e.t, 'value', round(e.value::numeric, 2),
                    'threshold', round(e.threshold::numeric, 2), 'detail', e.detail) ORDER BY e.id DESC), '[]')
                FROM (SELECT * FROM ac_evidence WHERE player_id = pl.id ORDER BY id DESC LIMIT 50) e),
            'bans', (SELECT coalesce(jsonb_agg(ac_ban_json(x) ORDER BY x.id DESC), '[]') FROM ac_bans x WHERE x.player_id = pl.id),
            'reports', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'at', x.created_at, 'reason', x.reason,
                    'note', x.note, 'status', x.status) ORDER BY x.id DESC), '[]')
                FROM (SELECT * FROM ac_reports WHERE subject_id = pl.id ORDER BY id DESC LIMIT 30) x),
            -- other accounts seen on one of this player's networks in the last 30 days (names only, never the address)
            'sameNetwork', (SELECT coalesce(jsonb_agg(DISTINCT u.username), '[]') FROM ac_seen mine
                JOIN ac_seen o ON o.net = mine.net AND o.player_id <> mine.player_id JOIN players u ON u.id = o.player_id
                WHERE mine.player_id = pl.id));
    ELSIF path = '/api/ac/admin/ban' THEN
        s := btrim(coalesce(body->>'reason', ''));
        IF length(s) < 5 THEN
            PERFORM api_fail(400, 'give a reason (5 characters or more)');
        END IF;
        IF id_ IS NULL OR NOT EXISTS (SELECT 1 FROM players WHERE id = id_) THEN
            PERFORM api_fail(404, 'no such player');
        END IF;
        IF id_ = player THEN
            PERFORM api_fail(400, 'not yourself');
        END IF;
        IF coalesce((body->>'permanent')::boolean, false) THEN
            hours := NULL;
        ELSE
            BEGIN
                hours := (body->>'hours')::double precision;
            EXCEPTION WHEN OTHERS THEN
                hours := NULL;
            END;
            IF hours IS NULL OR hours < 0.1 OR hours > 24 * 365 THEN
                PERFORM api_fail(400, 'how long? 0.1 to 8760 hours');
            END IF;
        END IF;
        id_ := ac_ban(id_, hours, coalesce((body->>'permanent')::boolean, false), s, 'admin', player,
                      CASE WHEN body->>'report' ~ '^[0-9]{1,18}$' THEN (body->>'report')::bigint END, NULL);
        IF body->>'report' ~ '^[0-9]{1,18}$' THEN
            UPDATE ac_reports SET status = 'actioned', reviewed_by = player, reviewed_at = now(), review_note = s
            WHERE id = (body->>'report')::bigint AND status = 'open';
            IF FOUND THEN
                PERFORM ac_audit_add(player, 'report_actioned', (SELECT subject_id FROM ac_reports WHERE id = (body->>'report')::bigint),
                                     jsonb_build_object('report', (body->>'report')::bigint, 'ban', id_));
            END IF;
        END IF;
        RETURN jsonb_build_object('ok', true, 'ban', id_);
    ELSIF path = '/api/ac/admin/lift' THEN
        PERFORM ac_lift(id_, player, coalesce(body->>'reason', ''));
        RETURN jsonb_build_object('ok', true);
    ELSIF path = '/api/ac/admin/review' THEN
        UPDATE ac_bans SET reviewed_at = now(), reviewed_by = player WHERE id = id_ AND reviewed_at IS NULL RETURNING * INTO ban_;
        IF ban_.id IS NULL THEN
            PERFORM api_fail(404, 'no such ban waiting for review');
        END IF;
        PERFORM ac_audit_add(player, 'review', ban_.player_id, jsonb_build_object('ban', ban_.id));
        RETURN jsonb_build_object('ok', true);
    ELSIF path = '/api/ac/admin/report' THEN
        s := coalesce(body->>'status', '');
        IF s NOT IN ('dismissed', 'actioned') THEN
            PERFORM api_fail(400, 'dismissed or actioned?');
        END IF;
        UPDATE ac_reports SET status = s, reviewed_by = player, reviewed_at = now(), review_note = left(coalesce(body->>'note', ''), 500)
        WHERE id = id_ AND status = 'open' RETURNING * INTO rep;
        IF rep.id IS NULL THEN
            PERFORM api_fail(404, 'no such open report');
        END IF;
        PERFORM ac_audit_add(player, 'report_' || s, rep.subject_id, jsonb_build_object('report', rep.id));
        RETURN jsonb_build_object('ok', true);
    ELSIF path = '/api/ac/admin/appeal' THEN
        UPDATE ac_appeals SET status = CASE WHEN coalesce((body->>'accept')::boolean, false) THEN 'accepted' ELSE 'rejected' END,
            decided_by = player, decided_at = now(), decision_note = left(coalesce(body->>'note', ''), 500)
        WHERE id = id_ AND status = 'open' RETURNING * INTO app;
        IF app.id IS NULL THEN
            PERFORM api_fail(404, 'no such open appeal');
        END IF;
        PERFORM ac_audit_add(player, 'appeal_' || app.status, app.player_id, jsonb_build_object('appeal', app.id, 'ban', app.ban_id));
        IF app.status = 'accepted' AND EXISTS (SELECT 1 FROM ac_bans WHERE id = app.ban_id AND lifted_at IS NULL) THEN
            PERFORM ac_lift(app.ban_id, player, 'appeal accepted: ' || coalesce(app.decision_note, ''));
        END IF;
        RETURN jsonb_build_object('ok', true);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION ac_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    player := coalesce(player, 0);
    body := CASE WHEN jsonb_typeof(body) = 'object' THEN body ELSE '{}' END;
    IF path = '/api/ac/admin' OR path LIKE '/api/ac/admin/%' THEN
        RETURN ac_admin(player, path, body);
    END IF;
    IF upper(method) <> 'POST' THEN
        PERFORM api_fail(405, 'use POST');
    END IF;
    CASE path
        WHEN '/api/ac/report' THEN RETURN ac_report(player, body);
        WHEN '/api/ac/appeal' THEN RETURN ac_appeal(body);
        WHEN '/api/ac/signal' THEN RETURN ac_signal(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- ---- the SQL API's entry: 032's api_call with ac_gate in place of ac_before, and /api/ac/* ------------------------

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
            PERFORM ac_gate(me, btrim(ip), method, coalesce(path, ''));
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
        ELSIF path LIKE '/api/ac/%' OR path = '/api/ac/admin' THEN
            result := ac_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/street/%' THEN
            result := street_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/places/%' THEN
            result := places_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/inv/%' THEN
            result := inv_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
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

-- On Supabase: the periodic detectors every 10 minutes (where pg_cron is there and this role may schedule).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
        BEGIN
            EXECUTE $c$SELECT cron.schedule('openwar-anticheat', '*/10 * * * *',
                $job$SET search_path TO openwar, public, extensions; SELECT ac_tick()$job$)$c$;
        EXCEPTION WHEN OTHERS THEN
            RAISE NOTICE 'ac_tick not scheduled here (%): schedule it as in docs/DEPLOY_SUPABASE.md', SQLERRM;
        END;
    END IF;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname LIKE 'ac\_%' LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
