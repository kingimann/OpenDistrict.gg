-- 090: experience from raids, zombie runs and extraction; levels up to 100 (owner: "i want users to earn experience
-- doing raids, zombies and extractions, expand the levels").
--
-- * One rule for every level: level = 1 + floor(sqrt(xp / xp.per_level)), at most level.max. A trigger keeps a
--   player's level in step with their XP whatever gives it (some older XP gains added XP without the level: everyone
--   owed levels gets them now). Guests stop at guest.level_cap, as before.
-- * A raid (the extraction yards, a neighbourhood, a place's inside: all raids, 086) pays XP when it ends: getting out
--   xp.raid_out (when it lasted at least xp.raid_min_s, so starting and leaving at once earns nothing) plus
--   xp.raid_find for each find carried out; a raid that went wrong (caught, out of time, died) xp.raid_try. Only the
--   first end of a raid pays.
-- * A zombie down on a zombie run (088) pays xp.zombie_kill plus xp.zombie_kill_per_wave for each wave (the run's own
--   capped wave), within the run's kill limit.
-- * The answers carry {xp: gained, xpTotal, level, levelTitle, levelUp}; the profile carries xpFloor and xpNext (the
--   XP where this level started and where the next begins) for a progress bar.
-- * Titles for levels 51 to 100.

INSERT INTO settings (key, value) VALUES
    ('xp.per_level', '250'),          -- the curve: level = 1 + floor(sqrt(xp / this))
    ('level.max', '100'),
    ('xp.raid_out', '120'),           -- getting out of a raid with your finds
    ('xp.raid_min_s', '45'),          -- a raid shorter than this earns only its finds' XP
    ('xp.raid_find', '15'),           -- each find carried out (counted up to xp.raid_finds_max)
    ('xp.raid_finds_max', '30'),
    ('xp.raid_try', '20'),            -- a raid that went wrong
    ('xp.zombie_kill', '4'),          -- each zombie down on a zombie run
    ('xp.zombie_kill_per_wave', '1')  -- plus this for each wave
ON CONFLICT (key) DO NOTHING;

CREATE FUNCTION level_for_xp(xp bigint) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('level.max', 100)::int, floor(sqrt(greatest(xp, 0) / greatest(1, setting_num('xp.per_level', 250))))::int + 1)
$$;
-- the XP where a level starts
CREATE FUNCTION xp_for_level(lvl integer) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT (greatest(lvl - 1, 0)::bigint * greatest(lvl - 1, 0) * greatest(1, setting_num('xp.per_level', 250)))::bigint
$$;

-- the level follows the XP (never down); a guest stops at the guests' cap
CREATE FUNCTION players_xp_level() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.xp IS DISTINCT FROM OLD.xp THEN
        NEW.level := greatest(NEW.level, level_for_xp(NEW.xp));
        IF NEW.is_guest THEN NEW.level := least(NEW.level, greatest(OLD.level, setting_num('guest.level_cap', 5)::int)); END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER players_xp_level BEFORE UPDATE OF xp ON players FOR EACH ROW EXECUTE FUNCTION players_xp_level();
-- everyone owed levels by XP gained before this
UPDATE players SET level = level_for_xp(xp) WHERE NOT is_guest AND level < level_for_xp(xp);

-- XP for a player: what they gained, their total, their level and title, whether it went up
CREATE FUNCTION raid_xp(player bigint, gained integer) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE before integer; p players;
BEGIN
    SELECT level INTO before FROM players WHERE id = player;
    UPDATE players SET xp = xp + greatest(0, gained) WHERE id = player RETURNING * INTO p;
    RETURN jsonb_build_object('xp', gained, 'xpTotal', p.xp, 'level', p.level, 'levelTitle', level_title(p.level), 'levelUp', p.level > before,
        'xpFloor', xp_for_level(p.level), 'xpNext', xp_for_level(p.level + 1));
END $$;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_090;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r raids; res jsonb; gained integer := 0; n integer;
BEGIN
    IF act = 'end' THEN
        BEGIN
            SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player;
        EXCEPTION WHEN OTHERS THEN r := NULL;
        END;
    END IF;
    res := raid_request_090(player, body);
    IF act = 'end' AND r.id IS NOT NULL AND r.state = 'on' AND r.mode <> 'waves' THEN
        IF res->>'state' = 'out' THEN
            n := least(jsonb_array_length(coalesce(res->'finds', '[]'::jsonb)), setting_num('xp.raid_finds_max', 30)::int);
            gained := (setting_num('xp.raid_find', 15) * n)::int
                + CASE WHEN now() - r.started_at >= make_interval(secs => setting_num('xp.raid_min_s', 45)) THEN setting_num('xp.raid_out', 120)::int ELSE 0 END;
        ELSIF res->>'state' IN ('dead', 'lost') THEN
            gained := setting_num('xp.raid_try', 20)::int;
        END IF;
    ELSIF act = 'kill' AND res ? 'pay' THEN
        gained := (setting_num('xp.zombie_kill', 4) + setting_num('xp.zombie_kill_per_wave', 1) * coalesce((res->>'wave')::int, 1))::int;
    END IF;
    IF gained > 0 THEN res := res || raid_xp(player, gained); END IF;
    RETURN res;
END $$;

-- the profile: where this level started and where the next begins (a progress bar)
ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_090;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_090(player) || (SELECT jsonb_build_object('xpFloor', xp_for_level(level), 'xpNext', xp_for_level(level + 1), 'levelMax', setting_num('level.max', 100)::int)
        FROM players WHERE id = player)
$$;

-- ---- titles for levels 51 to 100
INSERT INTO level_titles (level, title)
SELECT n + 50, t FROM unnest(ARRAY[
    'Ghost', 'Phantom', 'Shadow King', 'Night Mayor', 'Iron Hand', 'Black Crown', 'Warlord', 'High Roller', 'Empire Builder', 'Magnate',
    'Titan', 'Colossus', 'Untouchable', 'Mastermind', 'Architect', 'Puppet Master', 'Oracle', 'Visionary', 'Sovereign', 'Emperor',
    'Gilded Hand', 'Diamond Fist', 'Platinum Don', 'Golden Boss', 'Crown Prince', 'Duke', 'Archduke', 'Grand Duke', 'Prince', 'King',
    'High King', 'Overking', 'Dynast', 'Founder', 'Ancestor', 'Immortal', 'Eternal', 'Ascendant', 'Apex', 'Paragon',
    'Zenith', 'Pinnacle', 'Summit', 'Icon', 'Phenomenon', 'Living Legend', 'Myth of the City', 'Grand Kingpin', 'Last Word', 'Kingpin Supreme']) WITH ORDINALITY x(t, n)
ON CONFLICT (level) DO NOTHING;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_090(bigint, jsonb), raid_xp(bigint, integer), players_xp_level() FROM PUBLIC;
