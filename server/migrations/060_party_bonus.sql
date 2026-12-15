-- Playing together pays (owner, 2026-12-15: "add a friend system and party system"; the systems themselves are 035 and
-- 037). Party members who are online and near each other work better: each other member within party.bonus_m adds
-- party.bonus_reward to what jobs pay and party.bonus_success to their chance of going well, up to party.bonus_max
-- members. It goes through the empire's modifiers (emp_mod 'activity.reward' and 'activity.success'), so everything
-- that already reads them (activities, pushes, crimes) gets it. The party status says how much it is now.
-- All numbers are settings.

INSERT INTO settings (key, value) VALUES
    ('party.bonus_m', '75'),            -- this close to count as together
    ('party.bonus_reward', '0.1'),      -- more pay per member together
    ('party.bonus_success', '0.05'),    -- better chance per member together
    ('party.bonus_max', '2')            -- members that count at most
ON CONFLICT (key) DO NOTHING;

-- the other members of the player's party who are online and within party.bonus_m of them
CREATE FUNCTION party_nearby(player bigint) RETURNS integer
LANGUAGE plpgsql STABLE AS $$
DECLARE pid bigint := party_of(player); here geometry; n integer;
BEGIN
    IF pid IS NULL THEN RETURN 0; END IF;
    here := travel_position(player);
    IF here IS NULL THEN RETURN 0; END IF;
    SELECT count(*) INTO n FROM party_members m JOIN players p ON p.id = m.player_id
    WHERE m.party_id = pid AND m.player_id <> player AND social_online(p)
      AND ST_DWithin(travel_position(p.id)::geography, here::geography, setting_num('party.bonus_m', 75));
    RETURN coalesce(n, 0);
END $$;

CREATE FUNCTION party_bonus(player bigint, k text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT least(party_nearby(player), setting_num('party.bonus_max', 2)::int)
         * CASE k WHEN 'activity.reward' THEN setting_num('party.bonus_reward', 0.1)
                  WHEN 'activity.success' THEN setting_num('party.bonus_success', 0.05) ELSE 0 END
$$;

ALTER FUNCTION emp_mod(bigint, text) RENAME TO emp_mod_060;
CREATE FUNCTION emp_mod(player bigint, k text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT emp_mod_060(player, k) + CASE WHEN k IN ('activity.reward', 'activity.success') THEN party_bonus(player, k) ELSE 0 END
$$;

-- the party status says what being together is worth now
ALTER FUNCTION party_status(bigint) RENAME TO party_status_060;
CREATE FUNCTION party_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := party_status_060(player); n integer;
BEGIN
    IF r->'party' IS NULL OR jsonb_typeof(r->'party') = 'null' THEN
        RETURN r || jsonb_build_object('bonus', NULL);
    END IF;
    n := least(party_nearby(player), setting_num('party.bonus_max', 2)::int);
    RETURN r || jsonb_build_object('bonus', jsonb_build_object('nearby', n, 'metres', setting_num('party.bonus_m', 75)::int,
        'reward', n * setting_num('party.bonus_reward', 0.1), 'success', n * setting_num('party.bonus_success', 0.05),
        'perMember', setting_num('party.bonus_reward', 0.1), 'max', setting_num('party.bonus_max', 2)::int));
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND p.proname IN ('party_nearby', 'party_bonus', 'emp_mod', 'emp_mod_060',
                                                          'party_status', 'party_status_060') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
