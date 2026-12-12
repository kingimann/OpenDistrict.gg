-- 020_anticheat: OkayGuard for OpenWar, phase A (docs/ANTICHEAT.md). Owner, 2026-12-12: "can implement our okay engine
-- anti cheat and add anti cheat features to stop cheating or prevent it". Same concepts and shapes as OkayGuard
-- (OkaySpaceGameEngine docs/online/okay_anticheat.md): evidence (DetectKind, value, threshold, weight, detail) feeding a
-- per-player risk with a half-life, the DetectAction ladder (Log, Flag, RateLimit; ShadowRestrict, Kick and BanRequest
-- come with phase B and its review page), and ac_incidents rows. Plus the prevention phase A adds: request keys for
-- every action (a repeated request gets the first answer and does nothing twice) and a per-player rate limit. Both
-- servers call these functions: the SQL API from api_call (below), the OkayScript server from game/api.okay.

INSERT INTO settings (key, value) VALUES
    ('detect.riskHalfLifeMinutes', '30'),
    ('detect.riskCap', '200'),
    ('detect.severityCap', '4'),
    ('detect.logAt', '10'),
    ('detect.flagAt', '25'),
    ('detect.rateLimitAt', '40'),
    ('detect.releaseRatio', '0.6'),
    ('detect.rateLimitFactor', '0.5'),
    ('detect.weight.Teleport', '6'),
    ('detect.weight.NoClip', '3'),
    ('detect.weight.CooldownBypass', '2'),
    ('detect.weight.MessageBurst', '3'),
    ('detect.weight.Malformed', '1'),
    ('detect.weight.EconomyDelta', '8'),
    ('limits.player_per_minute', '120')
ON CONFLICT (key) DO NOTHING;

-- OkayGuard's Evidence: one observation. kind is a DetectKind name.
CREATE TABLE IF NOT EXISTS ac_evidence (
    id        bigserial PRIMARY KEY,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind      text NOT NULL,
    t         timestamptz NOT NULL DEFAULT now(),
    value     double precision NOT NULL,
    threshold double precision NOT NULL,
    weight    double precision NOT NULL,
    detail    text NOT NULL DEFAULT '',
    ip        text
);
CREATE INDEX IF NOT EXISTS ac_evidence_player ON ac_evidence (player_id, t DESC);

-- The risk ladder state per player (DetectAction: None, Log, Flag, RateLimit).
CREATE TABLE IF NOT EXISTS ac_risk (
    player_id  bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    risk       double precision NOT NULL DEFAULT 0,
    updated_at timestamptz NOT NULL DEFAULT now(),
    action     text NOT NULL DEFAULT 'None' CHECK (action IN ('None', 'Log', 'Flag', 'RateLimit', 'ShadowRestrict', 'Kick', 'BanRequest')),
    action_at  timestamptz
);

-- OkayGuard's incident log (ac_incidents), hash-chained. A client finding never bans (OkayGuard's constraint).
CREATE TABLE IF NOT EXISTS ac_incidents (
    id           bigserial PRIMARY KEY,
    created_at   timestamptz NOT NULL DEFAULT now(),
    subject      text NOT NULL,                     -- the player id
    rule         text NOT NULL CHECK (rule ~ '^[a-z0-9._-]{1,64}$'),
    category     text NOT NULL,
    severity     integer NOT NULL CHECK (severity BETWEEN 1 AND 5),
    source       text NOT NULL CHECK (source IN ('client', 'server')),
    level        text NOT NULL CHECK (level IN ('log', 'warn', 'block', 'disconnect', 'ban')),
    why          text NOT NULL,
    evidence     jsonb NOT NULL DEFAULT '{}',
    prev_hash    text,
    record_hash  text NOT NULL,
    CONSTRAINT ac_incidents_no_client_ban CHECK (NOT (level = 'ban' AND source = 'client'))
);

-- Request keys: the first answer to (player, key) is kept for a day; the same key again gets it back.
CREATE TABLE IF NOT EXISTS idem_keys (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    key        text NOT NULL,
    path       text NOT NULL,
    reply      jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, key)
);

ALTER TABLE ac_evidence ENABLE ROW LEVEL SECURITY;
ALTER TABLE ac_risk ENABLE ROW LEVEL SECURITY;
ALTER TABLE ac_incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE idem_keys ENABLE ROW LEVEL SECURITY;
DO $$
DECLARE r text;
BEGIN
    FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
            EXECUTE format('REVOKE ALL ON ac_evidence, ac_risk, ac_incidents, idem_keys FROM %I', r);
        END IF;
    END LOOP;
END $$;

-- The ladder rung for a risk (OkayGuard's thresholds; phase A stops at RateLimit). `current` keeps a rung until the
-- risk falls below threshold x releaseRatio.
CREATE OR REPLACE FUNCTION ac_action_for(risk double precision, current text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE
    rel double precision := setting_num('detect.releaseRatio', 0.6);
    lim double precision := setting_num('detect.rateLimitAt', 40);
    flag double precision := setting_num('detect.flagAt', 25);
    lg double precision := setting_num('detect.logAt', 10);
BEGIN
    IF risk >= lim OR (current = 'RateLimit' AND risk >= lim * rel) THEN RETURN 'RateLimit'; END IF;
    IF risk >= flag OR (current IN ('RateLimit', 'Flag') AND risk >= flag * rel) THEN RETURN 'Flag'; END IF;
    IF risk >= lg OR (current IN ('RateLimit', 'Flag', 'Log') AND risk >= lg * rel) THEN RETURN 'Log'; END IF;
    RETURN 'None';
END $$;

-- The player's risk now (decayed by the half-life since its last change).
CREATE OR REPLACE FUNCTION ac_risk_now(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT r.risk * power(0.5, extract(epoch FROM (now() - r.updated_at)) / 60.0
                                       / setting_num('detect.riskHalfLifeMinutes', 30))
                     FROM ac_risk r WHERE r.player_id = player), 0)
$$;

-- Records evidence and moves the risk and the ladder (OkayGuard: weight x min(value / threshold, severityCap)). When
-- the rung goes up, an incident is written. The rung after.
CREATE OR REPLACE FUNCTION ac_record(player bigint, kind text, value double precision, threshold double precision,
                                     detail text, ip text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE
    w double precision := setting_num('detect.weight.' || kind, 1);
    add double precision;
    before text;
    after text;
    r double precision;
    prev text;
    body jsonb;
BEGIN
    IF player IS NULL OR player = 0 OR NOT EXISTS (SELECT 1 FROM players WHERE id = player) THEN
        RETURN 'None';
    END IF;
    add := w * least(value / greatest(threshold, 0.000001), setting_num('detect.severityCap', 4));
    INSERT INTO ac_evidence (player_id, kind, value, threshold, weight, detail, ip)
    VALUES (player, kind, value, threshold, w, left(detail, 500), ip);
    SELECT action INTO before FROM ac_risk WHERE player_id = player FOR UPDATE;
    r := least(ac_risk_now(player) + add, setting_num('detect.riskCap', 200));
    after := ac_action_for(r, coalesce(before, 'None'));
    INSERT INTO ac_risk (player_id, risk, updated_at, action, action_at) VALUES (player, r, now(), after, now())
    ON CONFLICT (player_id) DO UPDATE SET risk = EXCLUDED.risk, updated_at = now(), action = EXCLUDED.action,
        action_at = CASE WHEN ac_risk.action = EXCLUDED.action THEN ac_risk.action_at ELSE now() END;
    IF array_position(ARRAY['None', 'Log', 'Flag', 'RateLimit'], after)
       > array_position(ARRAY['None', 'Log', 'Flag', 'RateLimit'], coalesce(before, 'None')) THEN
        SELECT record_hash INTO prev FROM ac_incidents ORDER BY id DESC LIMIT 1;
        body := jsonb_build_object('risk', round(r::numeric, 1), 'kind', kind, 'value', value, 'threshold', threshold,
                                   'detail', left(detail, 200));
        INSERT INTO ac_incidents (subject, rule, category, severity, source, level, why, evidence, prev_hash, record_hash)
        VALUES (player::text, 'srv.' || lower(kind), 'Gameplay',
                CASE after WHEN 'RateLimit' THEN 3 WHEN 'Flag' THEN 2 ELSE 1 END, 'server',
                CASE after WHEN 'RateLimit' THEN 'warn' ELSE 'log' END,
                'risk ' || round(r::numeric, 1) || ' reached ' || after, body, prev,
                encode(digest(coalesce(prev, '') || player || kind || body::text || clock_timestamp()::text, 'sha256'), 'hex'));
    END IF;
    RETURN after;
END $$;

-- Looks at a refused request and records it as evidence when it is a sign of cheating (the refusal itself already
-- stopped it). Called after the request's own work was rolled back.
CREATE OR REPLACE FUNCTION ac_observe(player bigint, ip text, method text, path text, status integer, message text)
RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF player IS NULL OR player = 0 OR status < 400 THEN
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

-- Before a signed-in player's action: the per-player budget (halved on the RateLimit rung). Raises 429 when spent.
CREATE OR REPLACE FUNCTION ac_before(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE budget integer := setting_num('limits.player_per_minute', 120)::int; rung text; hits integer;
BEGIN
    IF player IS NULL OR player = 0 THEN
        RETURN;
    END IF;
    SELECT action INTO rung FROM ac_risk WHERE player_id = player;
    IF rung = 'RateLimit' AND ac_action_for(ac_risk_now(player), rung) = 'RateLimit' THEN
        budget := greatest(1, floor(budget * setting_num('detect.rateLimitFactor', 0.5))::int);
    END IF;
    INSERT INTO rate_limits AS r (key, window_start, hits) VALUES ('player:' || player, date_trunc('minute', now()), 1)
    ON CONFLICT ON CONSTRAINT rate_limits_pkey DO UPDATE SET hits = r.hits + 1
    RETURNING r.hits INTO hits;
    IF hits > budget THEN
        PERFORM api_fail(429, 'too many requests; slow down');
    END IF;
END $$;

-- The answer already given to this request key, or null.
CREATE OR REPLACE FUNCTION idem_get(player bigint, key text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT reply FROM idem_keys WHERE player_id = player AND idem_keys.key = idem_get.key
      AND created_at > now() - interval '1 day'
$$;

CREATE OR REPLACE FUNCTION idem_put(player bigint, key text, path text, reply jsonb) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO idem_keys (player_id, key, path, reply) VALUES (player, key, path, reply)
    ON CONFLICT (player_id, key) DO NOTHING
$$;

-- EconomyDelta (pg_cron every 10 minutes): players whose income in the last hour is far above what their properties
-- pay (1.5 times plus $500). Income only comes from server rules, so this watches for a broken rule as much as a cheat.
CREATE OR REPLACE FUNCTION ac_scan_economy() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0;
BEGIN
    FOR r IN
        SELECT l.player_id, sum(l.amount) AS got,
               (SELECT coalesce(sum(greatest(property_income(p) - property_expenses(p), 0)), 0)
                FROM properties p WHERE p.owner_player_id = l.player_id) AS expected
        FROM ledger l WHERE l.kind = 'income' AND l.amount > 0 AND l.created_at > now() - interval '1 hour'
        GROUP BY l.player_id
    LOOP
        IF r.got > r.expected * 1.5 + 500 THEN
            PERFORM ac_record(r.player_id, 'EconomyDelta', r.got, r.expected * 1.5 + 500,
                              'income ' || r.got || ' in an hour, expected about ' || round(r.expected), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    DELETE FROM idem_keys WHERE created_at < now() - interval '1 day';
    RETURN n;
END $$;

-- The SQL API's entry (as in 009) with OkayGuard: the per-player budget before an action, request keys (a POST whose
-- body has "key" gets the first answer back), and refusals recorded as evidence after they were rolled back.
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
        result := api_route(method, coalesce(path, ''), coalesce(query, '{}'), body, coalesce(token, ''), btrim(ip));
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
               AND p.proname IN ('ac_action_for', 'ac_risk_now', 'ac_record', 'ac_observe', 'ac_before', 'idem_get',
                                 'idem_put', 'ac_scan_economy') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
