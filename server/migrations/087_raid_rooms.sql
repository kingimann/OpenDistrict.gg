-- 087: more to search on a raid (owner, 2026-12-16: "allow user to loot building, vehicles, go inside containers, etc.",
-- "allow player to search the zombies too").
--
-- * More stash spots, in the order the page lays them out (client/src/extract/game.ts allSpots): six cars in the car
--   park (19-24), then the rooms you walk into: the warehouse, the workshop (with a car inside), the office, the
--   security booth, two containers and a trailer (25-44). New kinds of stash: car, shelf, desk, cabinet.
-- * A fallen zombie's pockets: {action: "body", raid, zombie} makes (once per zombie) a stash of the raid holding a few
--   things from raid_loot's 'zombie' list, and answers it to open like any other. The page says which zombie fell; the
--   server caps how many bodies a raid can have (raid.bodies_max) and keeps them to the raid's clock.
-- * Running out of time is dying (owner: "if time runs out they die. and lose everything"): a raid still on past its
--   clock loses everything the player carries and wears (086's raid_die: bank cards and phones stay), whether the page
--   says so (end after the clock) or the raid is settled later. Leaving a raid early still loses only the finds.

INSERT INTO settings (key, value) VALUES
    ('raid.bodies_max', '15'),      -- zombie bodies searched in one raid at most
    ('raid.body_items_max', '3')    -- things on a body (1 to this)
ON CONFLICT (key) DO NOTHING;

INSERT INTO raid_spots (n, kind, label) VALUES
    (19, 'car', 'Car'), (20, 'car', 'Car'), (21, 'car', 'Car'), (22, 'car', 'Car'), (23, 'car', 'Car'), (24, 'car', 'Car'),
    (25, 'shelf', 'Shelves'), (26, 'shelf', 'Shelves'), (27, 'crate', 'Crate'), (28, 'locker', 'Locker'),
    (29, 'toolbox', 'Toolbox'), (30, 'toolbox', 'Toolbox'), (31, 'locker', 'Locker'), (32, 'car', 'Car'),
    (33, 'desk', 'Desk'), (34, 'desk', 'Desk'), (35, 'cabinet', 'Filing cabinet'), (36, 'safe', 'Safe'),
    (37, 'desk', 'Desk'), (38, 'locker', 'Locker'),
    (39, 'crate', 'Crate'), (40, 'bag', 'Holdall'), (41, 'crate', 'Crate'), (42, 'crate', 'Crate'),
    (43, 'shelf', 'Shelves'), (44, 'crate', 'Crate')
ON CONFLICT (n) DO NOTHING;

INSERT INTO raid_loot (stash, kind, weight) VALUES
    ('car', 'wallet', 25), ('car', 'cash_envelope', 15), ('car', 'headphones', 15), ('car', 'car_battery', 10), ('car', 'spark_plugs', 15),
    ('car', 'duct_tape', 10), ('car', 'watch', 8), ('car', 'work_gloves', 12),
    ('shelf', 'copper_wire', 25), ('shelf', 'power_drill', 15), ('shelf', 'wrench_set', 15), ('shelf', 'angle_grinder', 8),
    ('shelf', 'spark_plugs', 20), ('shelf', 'duct_tape', 20), ('shelf', 'car_battery', 8),
    ('desk', 'laptop', 12), ('desk', 'wallet', 20), ('desk', 'keycard', 8), ('desk', 'headphones', 18), ('desk', 'cash_envelope', 15), ('desk', 'watch', 10),
    ('cabinet', 'cash_envelope', 25), ('cabinet', 'keycard', 12), ('cabinet', 'necklace', 8), ('cabinet', 'cash_bundle', 8), ('cabinet', 'wallet', 15),
    ('zombie', 'wallet', 30), ('zombie', 'watch', 12), ('zombie', 'cash_envelope', 15), ('zombie', 'work_gloves', 20), ('zombie', 'headphones', 10),
    ('zombie', 'duct_tape', 10), ('zombie', 'keycard', 3), ('zombie', 'necklace', 3)
ON CONFLICT (stash, kind) DO NOTHING;

ALTER TABLE inventories ADD COLUMN IF NOT EXISTS raid_body integer;   -- which zombie of the raid (a body's stash)
CREATE UNIQUE INDEX IF NOT EXISTS inventories_raid_body ON inventories (raid_id, raid_body) WHERE raid_body IS NOT NULL;

CREATE OR REPLACE FUNCTION raid_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r raids;
BEGIN
    FOR r IN SELECT * FROM raids WHERE player_id = player AND state IN ('on', 'out') FOR UPDATE LOOP
        IF r.state = 'on' AND now() > r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN PERFORM raid_die(r);
        ELSIF r.state = 'out' AND now() > r.ended_at + make_interval(mins => setting_num('raid.keep_minutes', 30)::int) THEN PERFORM raid_keep(r);
        END IF;
    END LOOP;
END $$;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_087;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r raids; z integer; inv bigint; n integer; i integer; k text;
BEGIN
    -- the end of a raid after its clock: out of time is dead
    IF coalesce(body->>'action', '') = 'end' THEN
        BEGIN SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player FOR UPDATE; EXCEPTION WHEN OTHERS THEN r := NULL; END;
        IF r.id IS NOT NULL AND r.state = 'on' AND now() > r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN
            n := raid_die(r);
            RETURN jsonb_build_object('raid', r.id, 'state', 'dead', 'finds', '[]'::jsonb, 'lost', n,
                'line', format('Time ran out: you lost everything you had on you (%s thing%s).', n, CASE WHEN n = 1 THEN '' ELSE 's' END));
        END IF;
    END IF;
    IF coalesce(body->>'action', '') <> 'body' THEN RETURN raid_request_087(player, body); END IF;
    PERFORM raid_settle(player);
    BEGIN
        SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player FOR UPDATE;
        z := (body->>'zombie')::int;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which body?');
    END;
    IF r.id IS NULL THEN PERFORM api_fail(404, 'no such raid'); END IF;
    IF r.state <> 'on' OR now() > r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) THEN PERFORM api_fail(409, 'that raid is over'); END IF;
    IF z IS NULL OR z < 1 OR z > 100000 THEN PERFORM api_fail(400, 'which body?'); END IF;
    SELECT id INTO inv FROM inventories WHERE raid_id = r.id AND raid_body = z;
    IF inv IS NULL THEN
        IF (SELECT count(*) FROM inventories WHERE raid_id = r.id AND raid_body IS NOT NULL) >= setting_num('raid.bodies_max', 15) THEN
            PERFORM api_fail(429, 'you have searched enough bodies for one raid');
        END IF;
        INSERT INTO inventories (kind, label, slots, raid_id, raid_body, expires_at)
        VALUES ('raid', 'Body', 4, r.id, z, r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)))
        RETURNING id INTO inv;
        n := 1 + floor(random() * greatest(1, setting_num('raid.body_items_max', 3)))::int;
        FOR i IN 0 .. least(n, 4) - 1 LOOP
            SELECT l.kind INTO k FROM raid_loot l WHERE l.stash = 'zombie' ORDER BY -ln(greatest(random(), 1e-9)) / l.weight LIMIT 1;
            IF k IS NOT NULL THEN INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv, i, k, 1, jsonb_build_object('raid', r.id)); END IF;
        END LOOP;
    END IF;
    RETURN jsonb_build_object('inv', inv, 'count', (SELECT count(*) FROM inv_items WHERE inventory_id = inv));
END $$;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_087(bigint, jsonb) FROM PUBLIC;
