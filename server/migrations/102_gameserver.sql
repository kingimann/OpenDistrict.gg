-- The dedicated game server (gameserver/, owner 2026-12-18: "I want server to have final say not player. Players
-- shouldn't be able to change anything or have the final say"). A zombie run played through the game server is
-- simulated there: movement, zombies, hits, damage, deaths, kills and waves. Only the game server may settle what
-- such a run earns or uses up, through the same raid API with a server credential:
--
-- * POST /api/empire/raid {action: "gs_<act>", gs: "<GAMESERVER_SECRET>", raid, ...} called by the game server with the
--   player's own session token (the player it is settling for). <act> is one of kill, ammo, build, repair, body, end;
--   it runs exactly as the player's own call did before (the same caps, prices, pay, XP and ledger lines).
--   gameserver.secret_sha256 holds the SHA-256 (hex) of the secret; empty (the default) turns every gs_ call away.
--   Set it with: UPDATE settings SET value = encode(sha256(convert_to('<secret>', 'UTF8')), 'hex')
--                WHERE key = 'gameserver.secret_sha256';
-- * zombie.server_authoritative (default 0): at 1, the page-reported actions on a zombie run (kill, ammo, build, repair,
--   body, end) are refused from players: only the game server settles them. Flip it once the game server is deployed
--   and the pages are configured to play through it (config.json "gameserver").
--
-- Buying at the truck, the inventory, and starting a run stay the player's own calls: the server decides those already.

INSERT INTO settings (key, value) VALUES
    ('zombie.server_authoritative', '0'),
    ('gameserver.secret_sha256', '')
ON CONFLICT (key) DO NOTHING;

-- true when `secret` is the game server's (its SHA-256 matches the setting; never with the setting empty)
CREATE OR REPLACE FUNCTION gameserver_ok(secret text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(secret, '') <> '' AND coalesce(s.value, '') <> ''
        AND encode(sha256(convert_to(secret, 'UTF8')), 'hex') = lower(s.value)
    FROM (SELECT (SELECT value FROM settings WHERE key = 'gameserver.secret_sha256') AS value) s
$$;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_102;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); inner_act text; m text;
BEGIN
    IF act LIKE 'gs\_%' THEN
        IF NOT coalesce(gameserver_ok(body->>'gs'), false) THEN PERFORM api_fail(403, 'only the game server can do that'); END IF;
        inner_act := substr(act, 4);
        IF inner_act NOT IN ('kill', 'ammo', 'build', 'repair', 'body', 'end') THEN PERFORM api_fail(400, 'which game server action?'); END IF;
        RETURN raid_request_102(player, (body - 'gs') || jsonb_build_object('action', inner_act));
    END IF;
    IF act IN ('kill', 'ammo', 'build', 'repair', 'body', 'end') AND setting_num('zombie.server_authoritative', 0) >= 1 THEN
        BEGIN
            SELECT mode INTO m FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player;
        EXCEPTION WHEN OTHERS THEN m := NULL;
        END;
        IF m = 'waves' THEN PERFORM api_fail(403, 'the game server settles zombie runs'); END IF;
    END IF;
    RETURN raid_request_102(player, body);
END $$;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_102(bigint, jsonb), gameserver_ok(text) FROM PUBLIC;
