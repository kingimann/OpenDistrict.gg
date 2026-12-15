-- Every new player starts with a flip phone (owner, 2026-12-15: "Give all starter players a flip phone"): the cheapest
-- model (phone.starter_tier), in their pockets, with their own number and the network's welcome text, free. It is
-- given when their inventory is first made (inv_player), which a new player's first look at it, or anything that
-- touches it, does; and at sign-up (a trigger on players). Players who never had a phone get one now too.

INSERT INTO settings (key, value) VALUES
    ('phone.starter_tier', '1')      -- the model a new player starts with (0: none)
ON CONFLICT (key) DO NOTHING;

-- The starter phone, once: only for a player who has never had one. Nothing when there is no room for it.
CREATE OR REPLACE FUNCTION phone_starter(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE t integer := setting_num('phone.starter_tier', 1)::int; nr text; ph player_phones;
BEGIN
    IF t <= 0 OR EXISTS (SELECT 1 FROM player_phones WHERE player_id = player)
       OR NOT EXISTS (SELECT 1 FROM phone_models WHERE tier = t) THEN
        RETURN;
    END IF;
    nr := '555-' || lpad((1000 + floor(random() * 9000))::text, 4, '0');
    BEGIN
        INSERT INTO player_phones (player_id, tier, number, paid, battery) VALUES (player, t, nr, 0, 100) RETURNING * INTO ph;
        PERFORM phone_item_give(player, ph);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        RETURN;   -- no room in the pockets: no phone (it can be bought)
    END;
    PERFORM phone_text(player, 'network', 'Network',
        format('Welcome! Here is a flip phone to get you started. Your number is %s. Charge it at home.', nr));
END $$;

-- A player's inventory, made the first time (032: a hoodie, jeans and sneakers), now with the starter phone.
ALTER FUNCTION inv_player(bigint) RENAME TO inv_player_032;
CREATE FUNCTION inv_player(player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE id bigint;
BEGIN
    SELECT i.id INTO id FROM inventories i WHERE i.player_id = player;
    IF id IS NOT NULL THEN
        RETURN id;
    END IF;
    id := inv_player_032(player);
    PERFORM phone_starter(player);
    RETURN id;
END $$;

-- At sign-up (any way a player row is made): their inventory and phone straight away.
CREATE OR REPLACE FUNCTION players_starter_kit() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    BEGIN
        PERFORM inv_player(NEW.id);
    EXCEPTION WHEN OTHERS THEN
        RAISE LOG 'openwar starter kit for player %: %', NEW.id, SQLERRM;   -- never in the way of signing up
    END;
    RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS players_starter_kit ON players;
CREATE TRIGGER players_starter_kit AFTER INSERT ON players FOR EACH ROW EXECUTE FUNCTION players_starter_kit();

-- Everyone who never had a phone: one now (their inventory is made if it was not).
DO $$
DECLARE p bigint;
BEGIN
    FOR p IN SELECT pl.id FROM players pl WHERE NOT EXISTS (SELECT 1 FROM player_phones f WHERE f.player_id = pl.id) ORDER BY pl.id LOOP
        PERFORM inv_player(p);
        PERFORM phone_starter(p);
    END LOOP;
END $$;

DO $$
DECLARE f text;
BEGIN
    FOREACH f IN ARRAY ARRAY['phone_starter(bigint)', 'inv_player(bigint)', 'inv_player_032(bigint)', 'players_starter_kit()'] LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
