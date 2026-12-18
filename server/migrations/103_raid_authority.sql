-- 103: the game server has the final say on extraction raids too (owner, 2026-12-18: "the server to have final say on
-- everything"). Zombie runs went first (102). A raid trusted the page: it said when you got out (end {out: true},
-- wherever you stood), any of the raid's stashes opened by id from anywhere and at once, any zombie it named had
-- pockets, and a death another page claimed (Realtime "hurt" and "pvp", unchecked) made your own page throw away
-- everything you carried. Now:
--
-- * raids.kind says what was raided: 'yard' or 'farm' (extraction.html?map=), 'district' (?district=), 'place'
--   (?explore=). The page sends it with {action: "start", kind}; without it a raid is the yard's. A duel has no raid.
-- * raid.server_authoritative (default 0). At 1, a yard or farm raid started from then on is "served" (raids.served):
--   the game server runs it (gameserver/src/match.ts, mode "raid") and is the only one that can
--     - open a stash: a search is timed on the server where the raider stands, then {action: "gs_open", raid, spot}
--       unlocks that one stash for that raid (inventories.unlocked_at) and holds it open (raids.open_inv); walking away
--       locks it again ({action: "gs_close", raid}). /api/inv/open, move and take on any other stash of a served raid
--       answer 403 (inv_reach below), whatever inventory id the page knows;
--     - search a body ({action: "gs_body", raid, zombie}: only a zombie the server saw fall; it opens at once);
--     - end it as out (stood EXTRACT_S in the raid's way out, on the server) or as a death (the server's health and
--       blows: gs_end {died: true}).
--   The raider's own {action: "end", out: true}, {..., died: true} and {action: "body"} on a served raid answer 403.
--   Leaving ({action: "end"} without either) is still theirs: it only loses their finds, as before.
--   {action: "gs_raid", raid} tells the game server the raid (its mode, kind, seed, exact seconds left, stashes and
--   which are unlocked, bodies). Every gs_ action needs the game server's secret (102's gameserver_ok) and runs with
--   the raider's own session token, so it only ever reaches that raider's own raid.
--   Flip it once the game server is deployed and config.json has "gameserver": a served raid cannot be looted from a
--   page that does not play through the game server. Raids started before the flip keep the old rules to their end.
-- * Whatever the switch says, every raid that is not served (district and place raids always; yard and farm ones with
--   the switch at 0) gets the holes the database can close by itself:
--     - only the stash spots its kind lays out (raid.spots_<kind>: the yard and the farm 1-44; a place the spots its
--       blueprints use; a neighbourhood the spots any district can lay out; client/src/sim/world.ts allSpots,
--       placeSpots, buildDistrict); the others answer 404 and are left out of the start reply;
--     - one new stash at a time: a stash not opened before opens only raid.open_gap_s after the raid's start and after
--       the last first opening (the page's own search takes SEARCH_S = 1.2 s; walking to the next takes longer);
--     - getting out keeps the finds only after raid.min_out_s on the raid (raid.min_out_s_place in a place, whose front
--       door is where you came in); sooner, the finds are lost (a raid left, not a death);
--     - bodies: a place has at most raid.bodies_max_place (its guards), a neighbourhood raid.bodies_max_district (its
--       guards and police); the yard and the farm keep 087's raid.bodies_max.
-- * XP (090): a raid that went wrong pays xp.raid_try only when it lasted xp.raid_min_s, like getting out's own XP (a
--   start-and-quit loop paid it every 20 s).
--
-- Zombie runs (mode 'waves'), duels, the casino and everything else are unchanged.

INSERT INTO settings (key, value) VALUES
    ('raid.server_authoritative', '0'),
    ('raid.min_out_s', '40'),            -- a raid not run by the game server keeps its finds only after this long
    ('raid.min_out_s_place', '20'),      -- the same in a place (in and out by the front door)
    ('raid.open_gap_s', '1.2'),          -- between first openings of two stashes on a raid not run by the game server
    ('raid.spots_yard', '1-44'),
    ('raid.spots_farm', '1-44'),
    ('raid.spots_place', '1-13,15-20,25,26,29,33-37,43'),
    ('raid.spots_district', '1-13,15-28,31,33-67,69-74,76-83'),
    ('raid.bodies_max_place', '4'),      -- a place's guards (one more when it was closed)
    ('raid.bodies_max_district', '15')   -- a neighbourhood's guards inside and its police outside, at most
ON CONFLICT (key) DO NOTHING;

ALTER TABLE raids ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'yard';
ALTER TABLE raids DROP CONSTRAINT IF EXISTS raids_kind_check;
ALTER TABLE raids ADD CONSTRAINT raids_kind_check CHECK (kind IN ('yard', 'farm', 'district', 'place'));
ALTER TABLE raids ADD COLUMN IF NOT EXISTS served boolean NOT NULL DEFAULT false;   -- run by the game server (set at start)
ALTER TABLE raids ADD COLUMN IF NOT EXISTS open_inv bigint;                         -- the stash the game server holds open
ALTER TABLE inventories ADD COLUMN IF NOT EXISTS unlocked_at timestamptz;            -- a raid stash's first opening

-- true when stash spot n belongs to that kind of raid (raid.spots_<kind>: "1-13,15,20-24")
CREATE FUNCTION raid_spot_ok(k text, n integer) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(bool_or(CASE WHEN part ~ '^[0-9]+-[0-9]+$' THEN n BETWEEN split_part(part, '-', 1)::int AND split_part(part, '-', 2)::int
                                 WHEN part ~ '^[0-9]+$' THEN n = part::int ELSE false END), false)
    FROM unnest(string_to_array(replace(coalesce((SELECT value FROM settings WHERE key = 'raid.spots_' || k), ''), ' ', ''), ',')) part
$$;

-- A raid's stash: its kind's spots only; on a served raid only the one the game server unlocked and holds open; on any
-- other, one new stash at a time.
ALTER FUNCTION inv_reach(bigint, bigint) RENAME TO inv_reach_103;
CREATE FUNCTION inv_reach(player bigint, inv_id bigint) RETURNS inventories
LANGUAGE plpgsql AS $$
DECLARE inv inventories; r raids; gap interval := make_interval(secs => setting_num('raid.open_gap_s', 1.2));
BEGIN
    inv := inv_reach_103(player, inv_id);   -- (086: the raider's own raid, on, within its clock)
    IF inv.kind IS DISTINCT FROM 'raid' THEN RETURN inv; END IF;
    SELECT * INTO r FROM raids WHERE id = inv.raid_id;
    IF r.mode <> 'raid' THEN RETURN inv; END IF;   -- (zombie runs: 102)
    IF inv.raid_spot IS NOT NULL AND NOT raid_spot_ok(r.kind, inv.raid_spot) THEN PERFORM api_fail(404, 'there is nothing like that here'); END IF;
    IF r.served THEN
        IF inv.unlocked_at IS NULL OR r.open_inv IS DISTINCT FROM inv.id THEN PERFORM api_fail(403, 'search it where it stands first'); END IF;
    ELSIF inv.unlocked_at IS NULL THEN
        SELECT * INTO r FROM raids WHERE id = inv.raid_id FOR UPDATE;   -- (two stashes opened at once: one waits, then counts the other)
        IF now() < r.started_at + gap OR EXISTS (SELECT 1 FROM inventories WHERE raid_id = r.id AND unlocked_at > now() - gap) THEN
            PERFORM api_fail(429, 'one thing at a time: you are still searching');
        END IF;
        UPDATE inventories SET unlocked_at = now() WHERE id = inv.id;
        inv.unlocked_at := now();
    END IF;
    RETURN inv;
END $$;

-- the stashes of a start reply that this kind of raid has
CREATE FUNCTION raid_kind_stashes(stashes jsonb, k text) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(s ORDER BY (s->>'n')::int), '[]'::jsonb) FROM jsonb_array_elements(coalesce(stashes, '[]'::jsonb)) s WHERE raid_spot_ok(k, (s->>'n')::int)
$$;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_103;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r raids; had bigint; res jsonb; k text; inv inventories; spot integer; z integer;
        grace interval := make_interval(secs => setting_num('raid.grace_s', 20));
BEGIN
    -- ---- the game server's raid actions (its secret; the raider's own token)
    IF act IN ('gs_raid', 'gs_open', 'gs_close') THEN
        IF NOT coalesce(gameserver_ok(body->>'gs'), false) THEN PERFORM api_fail(403, 'only the game server can do that'); END IF;
        PERFORM raid_settle(player);
        BEGIN
            SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which raid?');
        END;
        IF r.id IS NULL THEN PERFORM api_fail(404, 'no such raid'); END IF;
        IF act = 'gs_raid' THEN
            RETURN raid_json(r) || jsonb_build_object('mode', r.mode, 'kind', r.kind, 'served', r.served,
                'leftS', greatest(0, extract(epoch FROM r.ends_at - now()))::double precision,
                'stashes', (SELECT coalesce(jsonb_agg(jsonb_build_object('n', i.raid_spot, 'inv', i.id, 'unlocked', i.unlocked_at IS NOT NULL) ORDER BY i.raid_spot), '[]'::jsonb)
                            FROM inventories i WHERE i.raid_id = r.id AND i.raid_spot IS NOT NULL AND raid_spot_ok(r.kind, i.raid_spot)),
                'bodies', (SELECT coalesce(jsonb_agg(i.raid_body ORDER BY i.raid_body), '[]'::jsonb) FROM inventories i WHERE i.raid_id = r.id AND i.raid_body IS NOT NULL));
        END IF;
        IF r.mode <> 'raid' OR r.state <> 'on' OR now() > r.ends_at + grace THEN PERFORM api_fail(409, 'that raid is over'); END IF;
        IF act = 'gs_close' THEN
            UPDATE raids SET open_inv = NULL WHERE id = r.id;
            RETURN jsonb_build_object('raid', r.id, 'open', NULL);
        END IF;
        BEGIN spot := (body->>'spot')::int; EXCEPTION WHEN OTHERS THEN spot := NULL; END;
        SELECT * INTO inv FROM inventories WHERE raid_id = r.id AND raid_spot = spot;
        IF inv.id IS NULL OR NOT raid_spot_ok(r.kind, inv.raid_spot) THEN PERFORM api_fail(404, 'there is nothing like that here'); END IF;
        UPDATE inventories SET unlocked_at = coalesce(unlocked_at, now()) WHERE id = inv.id;
        UPDATE raids SET open_inv = inv.id WHERE id = r.id;
        RETURN jsonb_build_object('raid', r.id, 'n', spot, 'inv', inv.id, 'count', (SELECT count(*) FROM inv_items WHERE inventory_id = inv.id));
    END IF;
    -- a body as the game server: as 087 and 102 have it, and then it opens for that raider at once
    IF act = 'gs_body' THEN
        res := raid_request_103(player, body);
        IF res ? 'inv' THEN
            UPDATE inventories SET unlocked_at = coalesce(unlocked_at, now()) WHERE id = (res->>'inv')::bigint AND raid_id = (body->>'raid')::bigint;
            UPDATE raids SET open_inv = (res->>'inv')::bigint WHERE id = (body->>'raid')::bigint AND player_id = player AND mode = 'raid';
        END IF;
        RETURN res;
    END IF;
    IF act LIKE 'gs\_%' THEN RETURN raid_request_103(player, body); END IF;   -- (102: a zombie run's, and any raid's end)

    -- ---- the raider's own calls
    IF act = 'start' AND coalesce(body->>'mode', '') <> 'waves' THEN
        k := CASE WHEN body->>'kind' IN ('yard', 'farm', 'district', 'place') THEN body->>'kind' ELSE 'yard' END;
        SELECT id INTO had FROM raids WHERE player_id = player AND state = 'on' AND mode = 'raid' ORDER BY id DESC LIMIT 1;
        res := raid_request_103(player, body);
        IF (res->>'raid')::bigint IS DISTINCT FROM had THEN   -- (a new raid: what it is, and who runs it, are set once)
            UPDATE raids SET kind = k, served = setting_num('raid.server_authoritative', 0) >= 1 AND k IN ('yard', 'farm')
            WHERE id = (res->>'raid')::bigint AND player_id = player AND mode = 'raid';
        END IF;
        SELECT * INTO r FROM raids WHERE id = (res->>'raid')::bigint;
        IF r.mode <> 'raid' THEN RETURN res; END IF;
        RETURN res || jsonb_build_object('kind', r.kind, 'served', r.served, 'stashes', raid_kind_stashes(res->'stashes', r.kind));
    END IF;
    IF act IN ('body', 'end') THEN
        BEGIN
            SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player;
            z := (body->>'zombie')::int;
        EXCEPTION WHEN OTHERS THEN r := NULL;
        END;
        IF r.id IS NOT NULL AND r.mode = 'raid' AND act = 'body' THEN
            IF r.served THEN PERFORM api_fail(403, 'the game server searches the bodies on this raid'); END IF;
            IF r.kind IN ('place', 'district')
               AND NOT EXISTS (SELECT 1 FROM inventories WHERE raid_id = r.id AND raid_body = z)
               AND (SELECT count(*) FROM inventories WHERE raid_id = r.id AND raid_body IS NOT NULL) >= setting_num('raid.bodies_max_' || r.kind, 4) THEN
                PERFORM api_fail(429, 'nobody else has fallen here');
            END IF;
            res := raid_request_103(player, body);
            IF res ? 'inv' THEN UPDATE inventories SET unlocked_at = coalesce(unlocked_at, now()) WHERE id = (res->>'inv')::bigint AND raid_id = r.id; END IF;
            RETURN res;
        END IF;
        IF r.id IS NOT NULL AND r.mode = 'raid' AND act = 'end' AND r.state = 'on' THEN
            IF r.served AND coalesce((body->>'out')::boolean, false) THEN PERFORM api_fail(403, 'the game server says when you are out of this raid'); END IF;
            IF r.served AND coalesce((body->>'died')::boolean, false) THEN PERFORM api_fail(403, 'the game server says who dies on this raid'); END IF;
            IF NOT r.served AND coalesce((body->>'out')::boolean, false)
               AND now() - r.started_at < make_interval(secs => setting_num(CASE WHEN r.kind = 'place' THEN 'raid.min_out_s_place' ELSE 'raid.min_out_s' END, 40)) THEN
                -- too quick to be real: a raid left, the finds lost
                res := raid_request_103(player, body || jsonb_build_object('out', false, 'died', false));
                RETURN res || jsonb_build_object('line', 'Nobody gets in and out that fast: what you found is lost.');
            END IF;
        END IF;
    END IF;
    RETURN raid_request_103(player, body);
END $$;

-- 090's XP for a raid's end, again: a raid that went wrong pays only when it lasted xp.raid_min_s
CREATE OR REPLACE FUNCTION raid_request_091(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r raids; res jsonb; gained integer := 0; n integer; long_enough boolean;
BEGIN
    IF act = 'end' THEN
        BEGIN
            SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player;
        EXCEPTION WHEN OTHERS THEN r := NULL;
        END;
    END IF;
    res := raid_request_090(player, body);
    IF act = 'end' AND r.id IS NOT NULL AND r.state = 'on' AND r.mode <> 'waves' THEN
        long_enough := now() - r.started_at >= make_interval(secs => setting_num('xp.raid_min_s', 45));
        IF res->>'state' = 'out' THEN
            n := least(jsonb_array_length(coalesce(res->'finds', '[]'::jsonb)), setting_num('xp.raid_finds_max', 30)::int);
            gained := (setting_num('xp.raid_find', 15) * n)::int + CASE WHEN long_enough THEN setting_num('xp.raid_out', 120)::int ELSE 0 END;
        ELSIF res->>'state' IN ('dead', 'lost') AND long_enough THEN
            gained := setting_num('xp.raid_try', 20)::int;
        END IF;
    ELSIF act = 'kill' AND res ? 'pay' THEN
        gained := (setting_num('xp.zombie_kill', 4) + setting_num('xp.zombie_kill_per_wave', 1) * coalesce((res->>'wave')::int, 1))::int;
    END IF;
    IF gained > 0 THEN res := res || raid_xp(player, gained); END IF;
    RETURN res;
END $$;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_103(bigint, jsonb), raid_request_091(bigint, jsonb), inv_reach(bigint, bigint),
    inv_reach_103(bigint, bigint), raid_spot_ok(text, integer), raid_kind_stashes(jsonb, text) FROM PUBLIC;
