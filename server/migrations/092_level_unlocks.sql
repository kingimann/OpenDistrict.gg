-- 092: what a level unlocks (owner, 2026-12-17: "can you show when character levels up, what he has unlocked. etc").
-- Levels already gate a lot (business kinds, flats, jobs, courses, licences, ranks, vehicles, contacts, research...),
-- each in its own table (categories.min_level, rent_tiers.min_level, and the empire's req {"level": n}). One list
-- gathers them, so the page can say what a level-up opened and what comes next:
-- * level_unlocks(): [{level, kind, name, more}] for every level-gated thing, by level (more: it needs more than the
--   level, e.g. a rank that also wants businesses).
-- * GET /api/empire/levels adds `unlocks` (that list) to the titles.
-- * raid_xp (090) adds `unlocked` (the things between the old level and the new) when the level goes up.

CREATE FUNCTION level_unlocks() RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('level', u.lv, 'kind', u.kind, 'name', u.name, 'more', u.more) ORDER BY u.lv, u.ord, u.name), '[]'::jsonb)
    FROM (
        SELECT c.min_level AS lv, 'property' AS kind, c.label AS name, false AS more, 1 AS ord FROM categories c WHERE c.min_level > 1
        UNION ALL SELECT t.min_level, 'home', t.label || ' flats', t.min_cash > 0, 2 FROM rent_tiers t WHERE t.min_level > 1
        UNION ALL SELECT (r.req->>'level')::int, 'business', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 3 FROM business_types r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'job', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 4 FROM activities r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'vehicle', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 5 FROM vehicle_models r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'licence', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 6 FROM licenses r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'course', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 7 FROM courses r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'contract', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 8 FROM contract_templates r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'research', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 9 FROM research_nodes r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'contact', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 10 FROM npcs r WHERE r.req ? 'level'
        UNION ALL SELECT (r.req->>'level')::int, 'rank', r.name, (SELECT count(*) FROM jsonb_object_keys(r.req)) > 1, 11 FROM ranks r WHERE r.req ? 'level'
    ) u
    WHERE u.lv IS NOT NULL AND u.lv > 1
$$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_092;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/levels' THEN
        RETURN empire_request_092(player, method, path, body) || jsonb_build_object('unlocks', level_unlocks());
    END IF;
    RETURN empire_request_092(player, method, path, body);
END $$;

ALTER FUNCTION raid_xp(bigint, integer) RENAME TO raid_xp_092;
CREATE FUNCTION raid_xp(player bigint, gained integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE before integer := (SELECT level FROM players WHERE id = player); r jsonb := raid_xp_092(player, gained);
BEGIN
    IF coalesce((r->>'levelUp')::boolean, false) THEN
        r := r || jsonb_build_object('unlocked', coalesce((SELECT jsonb_agg(e) FROM jsonb_array_elements(level_unlocks()) e
            WHERE (e->>'level')::int > before AND (e->>'level')::int <= (r->>'level')::int), '[]'::jsonb));
    END IF;
    RETURN r;
END $$;

REVOKE EXECUTE ON FUNCTION level_unlocks(), empire_request(bigint, text, text, jsonb), empire_request_092(bigint, text, text, jsonb),
    raid_xp(bigint, integer), raid_xp_092(bigint, integer) FROM PUBLIC;
