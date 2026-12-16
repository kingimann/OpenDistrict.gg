-- 088: zombie mode with the game's own inventory (owner, 2026-12-16: "i want zombie mode to share the same inventory as
-- the rest"). A zombie run is a raid (086) of mode 'waves': the same 44 stashes rolled by the server and opened with the
-- ordinary inventory, finds tagged until the run is settled; no clock to beat (zombie.run_minutes is only a limit).
--
-- * {action: "start", mode: "waves"} starts a run (or answers the one on).
-- * {action: "kill", raid, wave}: a zombie down pays zombie.kill_base + zombie.kill_per_wave each wave (real cash,
--   ledger 'zombie_kill'). The wave is the page's word, capped by the run's time (zombie.wave_per_minute), and so are
--   the kills (zombie.kills_per_minute).
-- * {action: "buy", raid, code}: the supply truck sells a real thing (zombie_shop: the code, its price, how many) for
--   cash, into your pockets. {action: "build", raid, kind}: a barricade or spikes, paid in cash (they belong to the run);
--   {action: "repair", raid, cost}: mending one (the page's price, at most zombie.repair_max).
-- * {action: "ammo", raid, used}: rounds fired come out of your 9mm ammo.
-- * {action: "end", raid, out}: leaving alive keeps the finds (086's keep or sell); dying in a zombie run loses only
--   what you found on it, not what you brought (the waves never stop: everyone dies in the end).
-- * The pistol and 9mm ammo are things now; ammo and medical things also turn up in stashes.

INSERT INTO settings (key, value) VALUES
    ('zombie.run_minutes', '180'),
    ('zombie.kill_base', '10'),
    ('zombie.kill_per_wave', '3'),
    ('zombie.wave_per_minute', '1.5'),       -- the highest wave believed: 1 + this times the minutes played (plus 2)
    ('zombie.kills_per_minute', '40'),       -- the most kills paid for: this times the minutes played (plus 10)
    ('zombie.build_wood', '90'),
    ('zombie.build_metal', '260'),
    ('zombie.build_spikes', '140'),
    ('zombie.repair_max', '150')
ON CONFLICT (key) DO NOTHING;

INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort, w, h) VALUES
    ('pistol',   'Pistol',     'pistol', 900, 1, 'hands', 0, 0, 500, 63, 2, 1),
    ('ammo_9mm', '9mm ammo',   'ammo',   12, 60, NULL, 0, 0, 2, 64, 1, 1)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE zombie_shop (
    code  text PRIMARY KEY REFERENCES item_kinds(code),
    price bigint NOT NULL CHECK (price > 0),
    qty   integer NOT NULL DEFAULT 1 CHECK (qty > 0),
    sort  smallint NOT NULL DEFAULT 100
);
ALTER TABLE zombie_shop ENABLE ROW LEVEL SECURITY;
INSERT INTO zombie_shop (code, price, qty, sort) VALUES
    ('brass_knuckles', 150, 1, 1), ('baseball_bat', 400, 1, 2), ('pipe', 650, 1, 3), ('pistol', 500, 1, 4), ('ammo_9mm', 40, 24, 5),
    ('bandage', 60, 1, 10), ('first_aid', 180, 1, 11), ('energy_bar', 40, 1, 12), ('water', 20, 1, 13)
ON CONFLICT (code) DO NOTHING;

-- ammo and medicine turn up when searching too (on raids as well)
INSERT INTO raid_loot (stash, kind, weight) VALUES
    ('locker', 'ammo_9mm', 10), ('safe', 'ammo_9mm', 10), ('car', 'ammo_9mm', 8), ('cabinet', 'ammo_9mm', 8), ('bag', 'ammo_9mm', 8),
    ('zombie', 'ammo_9mm', 12), ('locker', 'bandage', 10), ('bag', 'bandage', 10), ('car', 'first_aid', 5), ('cabinet', 'first_aid', 6),
    ('zombie', 'bandage', 10), ('safe', 'pistol', 4)
ON CONFLICT (stash, kind) DO NOTHING;

ALTER TABLE raids ADD COLUMN IF NOT EXISTS mode text NOT NULL DEFAULT 'raid' CHECK (mode IN ('raid', 'waves'));
ALTER TABLE raids ADD COLUMN IF NOT EXISTS kills integer NOT NULL DEFAULT 0;
ALTER TABLE raids ADD COLUMN IF NOT EXISTS earned bigint NOT NULL DEFAULT 0;

-- Something into the player's pockets (stacks first, then a free place); false when there is no room.
CREATE FUNCTION zombie_give(player bigint, code text, n integer) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE inv bigint := inv_player(player); k item_kinds; ex inv_items; s integer; w integer; h integer; room integer;
BEGIN
    SELECT * INTO k FROM item_kinds WHERE item_kinds.code = zombie_give.code;
    WHILE n > 0 LOOP
        SELECT * INTO ex FROM inv_items WHERE inventory_id = inv AND kind = k.code AND slot >= 0 AND qty < k.stack_max AND NOT (meta ? 'raid') ORDER BY slot LIMIT 1 FOR UPDATE;
        IF ex.kind IS NOT NULL THEN
            room := least(n, k.stack_max - ex.qty);
            UPDATE inv_items SET qty = qty + room WHERE inventory_id = inv AND slot = ex.slot;
            n := n - room;
        ELSE
            SELECT d.w, d.h INTO w, h FROM inv_dims(k.code, '{}'::jsonb) d;
            s := inv_place(inv, w, h, NULL);
            IF s IS NULL THEN RETURN false; END IF;
            room := least(n, k.stack_max);
            INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv, s, k.code, room, '{}'::jsonb);
            n := n - room;
        END IF;
    END LOOP;
    PERFORM inv_check(inv);
    RETURN true;
END $$;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_088;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); r raids; mins double precision; wave integer; pay bigint; bal bigint;
        sh zombie_shop; k item_kinds; price bigint; used integer; left_ integer; it inv_items; inv bigint; n integer; r0 jsonb;
BEGIN
    IF act = 'start' AND body->>'mode' = 'waves' THEN
        PERFORM raid_settle(player);
        SELECT * INTO r FROM raids WHERE player_id = player AND state = 'on' AND mode = 'waves' ORDER BY id DESC LIMIT 1;
        IF r.id IS NULL THEN
            -- a run is a raid with a long limit: started the usual way, then made a zombie run
            r0 := raid_request_088(player, jsonb_build_object('action', 'start'));
            UPDATE raids SET mode = 'waves', ends_at = started_at + make_interval(mins => setting_num('zombie.run_minutes', 180)::int)
            WHERE id = (r0->>'raid')::bigint RETURNING * INTO r;
            UPDATE inventories SET expires_at = r.ends_at + make_interval(secs => setting_num('raid.grace_s', 20)) WHERE raid_id = r.id;
        END IF;
        RETURN raid_json(r) || jsonb_build_object('mode', 'waves', 'cash', (SELECT cash FROM players WHERE id = player),
            'shop', (SELECT jsonb_agg(jsonb_build_object('code', s.code, 'label', ik.label, 'icon', ik.icon, 'price', s.price, 'qty', s.qty) ORDER BY s.sort) FROM zombie_shop s JOIN item_kinds ik ON ik.code = s.code),
            'builds', jsonb_build_object('wood', setting_num('zombie.build_wood', 90), 'metal', setting_num('zombie.build_metal', 260), 'spikes', setting_num('zombie.build_spikes', 140)));
    END IF;
    IF act NOT IN ('kill', 'buy', 'build', 'repair', 'ammo', 'end') THEN RETURN raid_request_088(player, body); END IF;
    BEGIN
        SELECT * INTO r FROM raids WHERE id = (body->>'raid')::bigint AND player_id = player FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which run?');
    END;
    IF r.id IS NULL OR r.mode <> 'waves' THEN
        IF act = 'end' THEN RETURN raid_request_088(player, body); END IF;
        PERFORM api_fail(404, 'no such zombie run');
    END IF;
    IF act = 'end' THEN
        -- dying on a zombie run loses only what was found on it
        IF r.state = 'on' AND NOT coalesce((body->>'out')::boolean, false) THEN
            n := raid_lose(r);
            RETURN jsonb_build_object('raid', r.id, 'state', 'dead', 'finds', '[]'::jsonb, 'lost', n, 'kills', r.kills, 'earned', r.earned,
                'line', format('You were overrun. You lost what you found (%s thing%s); what you brought and bought is yours.', n, CASE WHEN n = 1 THEN '' ELSE 's' END));
        END IF;
        RETURN raid_request_088(player, body || jsonb_build_object('out', true));
    END IF;
    IF r.state <> 'on' OR now() > r.ends_at THEN PERFORM api_fail(409, 'that run is over'); END IF;
    mins := greatest(0, extract(epoch FROM now() - r.started_at) / 60);
    IF act = 'kill' THEN
        IF r.kills >= 10 + setting_num('zombie.kills_per_minute', 40) * mins THEN PERFORM api_fail(429, 'slow down'); END IF;
        wave := least(greatest(1, coalesce((body->>'wave')::int, 1)), 3 + floor(setting_num('zombie.wave_per_minute', 1.5) * mins)::int);
        pay := (setting_num('zombie.kill_base', 10) + setting_num('zombie.kill_per_wave', 3) * wave)::bigint;
        bal := street_pay(player, pay, 'zombie_kill');
        UPDATE raids SET kills = kills + 1, earned = earned + pay WHERE id = r.id;
        RETURN jsonb_build_object('pay', pay, 'cash', bal, 'wave', wave);
    ELSIF act = 'buy' THEN
        SELECT * INTO sh FROM zombie_shop WHERE code = body->>'code';
        IF sh.code IS NULL THEN PERFORM api_fail(404, 'the truck does not sell that'); END IF;
        SELECT * INTO k FROM item_kinds WHERE code = sh.code;
        bal := street_pay(player, -sh.price, 'zombie_shop');
        IF bal IS NULL THEN PERFORM api_fail(402, format('that is $%s and you do not have that much cash on you', sh.price)); END IF;
        IF NOT zombie_give(player, sh.code, sh.qty) THEN PERFORM api_fail(409, 'no room in your pockets for that'); END IF;
        RETURN jsonb_build_object('bought', sh.code, 'qty', sh.qty, 'price', sh.price, 'cash', bal, 'line', format('%s%s for $%s.', k.label, CASE WHEN sh.qty > 1 THEN ' × ' || sh.qty ELSE '' END, sh.price));
    ELSIF act = 'build' THEN
        IF body->>'kind' NOT IN ('wood', 'metal', 'spikes') THEN PERFORM api_fail(400, 'build what?'); END IF;
        price := setting_num('zombie.build_' || (body->>'kind'), 100)::bigint;
        bal := street_pay(player, -price, 'zombie_build');
        IF bal IS NULL THEN PERFORM api_fail(402, format('that is $%s and you do not have that much cash on you', price)); END IF;
        RETURN jsonb_build_object('kind', body->>'kind', 'price', price, 'cash', bal);
    ELSIF act = 'repair' THEN
        price := greatest(1, least(setting_num('zombie.repair_max', 150), coalesce((body->>'cost')::int, 0)))::bigint;
        bal := street_pay(player, -price, 'zombie_build');
        IF bal IS NULL THEN PERFORM api_fail(402, 'not enough cash on you to mend it'); END IF;
        RETURN jsonb_build_object('cost', price, 'cash', bal);
    ELSE   -- ammo fired
        used := greatest(0, least(500, coalesce((body->>'used')::int, 0)));
        left_ := used; inv := inv_player(player);
        FOR it IN SELECT * FROM inv_items WHERE inventory_id = inv AND kind = 'ammo_9mm' AND slot >= 0 ORDER BY qty, slot FOR UPDATE LOOP
            EXIT WHEN left_ <= 0;
            IF it.qty <= left_ THEN DELETE FROM inv_items WHERE inventory_id = inv AND slot = it.slot; left_ := left_ - it.qty;
            ELSE UPDATE inv_items SET qty = qty - left_ WHERE inventory_id = inv AND slot = it.slot; left_ := 0; END IF;
        END LOOP;
        RETURN jsonb_build_object('used', used - left_, 'ammo', (SELECT coalesce(sum(qty), 0) FROM inv_items WHERE inventory_id = inv AND kind = 'ammo_9mm' AND slot >= 0));
    END IF;
END $$;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_088(bigint, jsonb), zombie_give(bigint, text, integer) FROM PUBLIC;
