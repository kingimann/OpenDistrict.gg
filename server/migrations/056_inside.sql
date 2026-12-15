-- Going inside (client/src/interior.ts). At a bank, shop, gym, school or job board the player walks into the
-- building, moves about, and uses its counters and equipment. This file adds the server side of that:
--   GET  /api/empire/here               the place the player is standing at (any kind they can see), or null
--   POST /api/empire/activities/push    {score}: work at the job in person; good work brings the end nearer
--   POST /api/train/push                {score}: a set on the equipment (or a lesson); a good one brings the end nearer
-- A push takes `score` (0..1, from the minigame) times a share of the whole job off the time left. The server sets how
-- often a push counts (the minigame cannot be hurried) and how much can come off in all, so a perfect player finishes
-- sooner and earns no more than the job pays. A job or session left alone still finishes on its own clock.

-- how often a push counts (seconds), the share of the whole a perfect push takes off, and the most that can come off
INSERT INTO settings (key, value) VALUES
    ('inside.job_gap_s', '1.2'),
    ('inside.job_share', '0.06'),
    ('inside.job_cap', '0.6'),
    ('inside.train_gap_s', '6'),
    ('inside.train_share', '0.04'),
    ('inside.train_cap', '0.5')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE activity_runs ADD COLUMN pushed_at timestamptz, ADD COLUMN pushed_s double precision NOT NULL DEFAULT 0;
ALTER TABLE training_sessions ADD COLUMN pushed_at timestamptz, ADD COLUMN pushed_s double precision NOT NULL DEFAULT 0;

-- The seconds a push takes off: nothing if it came too soon after the last, or if the cap is reached. A bad score is
-- clamped, and nothing comes off once there are 2 seconds or less left (the clock finishes it).
CREATE FUNCTION go_push_cut(started timestamptz, ends timestamptz, pushed_at timestamptz, pushed_s double precision,
                            score double precision, gap double precision, share double precision, cap double precision)
RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN pushed_at IS NOT NULL AND extract(epoch FROM now() - pushed_at) < gap THEN 0
                ELSE greatest(0, least(
                    greatest(0, least(1, coalesce(score, 0))) * share * (extract(epoch FROM ends - started) + pushed_s),
                    cap * (extract(epoch FROM ends - started) + pushed_s) - pushed_s,
                    extract(epoch FROM ends - now()) - 2)) END
$$;

-- ---- where the player is standing
CREATE FUNCTION go_here(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v venues := go_at(player, ARRAY(SELECT code FROM venue_kinds)); k venue_kinds; t training_kinds;
BEGIN
    IF v.id IS NULL THEN RETURN jsonb_build_object('place', NULL); END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = v.kind;
    SELECT * INTO t FROM training_kinds WHERE place = v.kind;
    RETURN jsonb_build_object('place', place_json(v, k) || jsonb_build_object('label', k.label, 'colour', k.colour,
        'trains', CASE WHEN t.place IS NOT NULL THEN to_jsonb(t.stats) END,
        'fee', CASE WHEN t.place IS NOT NULL THEN (training_venue(v)).fee END,
        'jobs', (SELECT coalesce(jsonb_agg(a.code ORDER BY a.tier, a.sort, a.code), '[]') FROM activities a
                 WHERE a.enabled AND a.near ? v.kind)));
END $$;

-- ---- working at a job in person
CREATE FUNCTION go_activity_push(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r activity_runs; a activities; cut double precision; sc double precision;
BEGIN
    BEGIN sc := (body->>'score')::double precision; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'score?'); END;
    SELECT * INTO r FROM activity_runs WHERE player_id = player AND NOT done FOR UPDATE;
    IF r.id IS NULL THEN PERFORM api_fail(409, 'you are not on a job'); END IF;
    SELECT * INTO a FROM activities WHERE code = r.code;
    IF NOT emp_near(player, a.near) THEN PERFORM api_fail(403, 'you left the job'); END IF;
    cut := go_push_cut(r.started_at, r.ends_at, r.pushed_at, r.pushed_s, sc,
                       setting_num('inside.job_gap_s', 1.2), setting_num('inside.job_share', 0.06), setting_num('inside.job_cap', 0.6));
    IF cut > 0 THEN
        UPDATE activity_runs SET ends_at = ends_at - make_interval(secs => cut), pushed_at = now(), pushed_s = pushed_s + cut
        WHERE id = r.id RETURNING * INTO r;
    END IF;
    RETURN jsonb_build_object('cut', round(cut::numeric, 2)::float8, 'endsAt', r.ends_at,
        'left', round(greatest(0, extract(epoch FROM r.ends_at - now()))::numeric, 1)::float8,
        'pushed', round(r.pushed_s::numeric, 1)::float8);
END $$;

-- ---- a set at the gym, a lesson at school
CREATE FUNCTION go_train_push(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s training_sessions; v venues; cut double precision; sc double precision;
BEGIN
    BEGIN sc := (body->>'score')::double precision; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'score?'); END;
    PERFORM training_settle(player);
    SELECT * INTO s FROM training_sessions WHERE player_id = player AND done_at IS NULL FOR UPDATE;
    IF s.id IS NULL THEN PERFORM api_fail(409, 'you are not training'); END IF;
    IF s.venue_id IS NOT NULL THEN
        SELECT * INTO v FROM venues WHERE id = s.venue_id;
        IF v.id IS NULL OR NOT ST_DWithin(v.place::geography, travel_position(player)::geography, setting_num('places.reach_m', 40)) THEN
            PERFORM api_fail(403, 'you left the place');
        END IF;
    END IF;
    cut := go_push_cut(s.started_at, s.ends_at, s.pushed_at, s.pushed_s, sc,
                       setting_num('inside.train_gap_s', 6), setting_num('inside.train_share', 0.04), setting_num('inside.train_cap', 0.5));
    IF cut > 0 THEN
        UPDATE training_sessions SET ends_at = ends_at - make_interval(secs => cut), pushed_at = now(), pushed_s = pushed_s + cut
        WHERE id = s.id RETURNING * INTO s;
    END IF;
    RETURN jsonb_build_object('cut', round(cut::numeric, 2)::float8, 'endsAt', s.ends_at,
        'left', round(greatest(0, extract(epoch FROM s.ends_at - now()))::numeric, 1)::float8,
        'pushed', round(s.pushed_s::numeric, 1)::float8);
END $$;

-- ---- routes
ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_055;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p text := rtrim(path, '/');
BEGIN
    IF player <> 0 AND p = '/api/empire/here' THEN RETURN go_here(player); END IF;
    IF player <> 0 AND method = 'POST' AND p = '/api/empire/activities/push' THEN RETURN go_activity_push(player, coalesce(body, '{}')); END IF;
    RETURN empire_request_055(player, method, path, body);
END $$;

ALTER FUNCTION training_request(bigint, text, text, jsonb) RENAME TO training_request_055;
CREATE FUNCTION training_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player <> 0 AND method = 'POST' AND path = '/api/train/push' THEN RETURN go_train_push(player, coalesce(body, '{}')); END IF;
    RETURN training_request_055(player, method, path, body);
END $$;

-- training_status shows how much has come off already
ALTER FUNCTION training_status(bigint) RENAME TO training_status_056;
CREATE FUNCTION training_status(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT CASE WHEN s ? 'session' AND jsonb_typeof(s->'session') = 'object'
                THEN jsonb_set(s, '{session,pushed}', to_jsonb((SELECT round(pushed_s::numeric, 1)::float8 FROM training_sessions
                                                                 WHERE player_id = player AND done_at IS NULL LIMIT 1)))
                ELSE s END
    FROM (SELECT training_status_056(player) AS s) x
$$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'go\_%' OR p.proname IN ('empire_request', 'empire_request_055',
                   'training_request', 'training_request_055', 'training_status', 'training_status_056')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
