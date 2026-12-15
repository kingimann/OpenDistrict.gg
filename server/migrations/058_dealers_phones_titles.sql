-- Three of the owner's rules (2026-12-15):
--  1. "vehicles should be bought at dealerships, bikes should be bought at bike shops": buying a vehicle needs the
--     player at a car dealer (cars, vans, trucks) or a new kind of place, a bike shop (bicycles and scooters), while it
--     is open. Buying away from one, with delivery, is gone (vehicle.delivery_fee 0).
--  2. "with phones i want them to be able access online banking etc, not flip phones": a phone with the bank app (the
--     Slabbit S and up, held, with battery) does the bank's business from anywhere: the balance, loans and repaying.
--     Cash goes in and out only at a bank. A phone with the market app (the Glimmer Pro) trades legal goods from
--     anywhere; contraband still goes through a pawn shop or the black market. Flip and keypad phones have neither.
--  3. "each level should have a rank name": level_titles, a title for each level from 1 to 50 (past 50: the last
--     title and a number). GET /api/empire/levels lists them; the profile carries the player's.

-- ---- 1. dealers and bike shops
INSERT INTO venue_kinds (code, label, colour, zoom, per_tile, buildings, opens, closes, hidden, ord) VALUES
    ('bikes', 'Bike shop', '#7cc46a', 15, 1, ARRAY['retail'], 9, 19, false, 20)
ON CONFLICT (code) DO NOTHING;
INSERT INTO venue_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('bikes', 1, ARRAY['Spoke', 'Freewheel', 'Chainring', 'Kickstand', 'Two Wheel', 'Downhill', 'Sprocket', 'Tailwind']),
    ('bikes', 2, ARRAY['Cycles', 'Bike Shop', 'Scooters', 'Wheels', 'Bike Works'])
) v(k, s, ws), unnest(ws) w
ON CONFLICT DO NOTHING;
UPDATE venue_tiles SET props = 0;   -- parts of the map made before now get bike shops the next time they are asked for
UPDATE settings SET value = '0' WHERE key = 'vehicle.delivery_fee';
INSERT INTO settings (key, value) VALUES ('vehicle.delivery_fee', '0') ON CONFLICT (key) DO NOTHING;

CREATE FUNCTION go_vehicle_kind(model text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN (SELECT class FROM vehicle_models WHERE code = model) = 'bike' THEN 'bikes' ELSE 'cars' END
$$;
CREATE FUNCTION go_place_or_near(player bigint, kind text) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v venues := go_at(player, ARRAY[kind]);
BEGIN
    IF v.id IS NULL THEN RETURN jsonb_build_object('at', NULL, 'nearest', go_nearest(player, ARRAY[kind])); END IF;
    RETURN jsonb_build_object('at', place_json(v, (SELECT k FROM venue_kinds k WHERE k.code = kind)), 'nearest', NULL);
END $$;

ALTER FUNCTION emp_vehicles_view(bigint) RENAME TO emp_vehicles_view_058;
CREATE FUNCTION emp_vehicles_view(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT v || jsonb_build_object('place', jsonb_build_object('cars', go_place_or_near(player, 'cars'), 'bikes', go_place_or_near(player, 'bikes')),
        'models', (SELECT jsonb_agg(m || jsonb_build_object('soldAt', go_vehicle_kind(m->>'code'))) FROM jsonb_array_elements(v->'models') m))
    FROM (SELECT emp_vehicles_view_058(player) AS v) x
$$;

ALTER FUNCTION emp_vehicle_action(bigint, text, jsonb) RENAME TO emp_vehicle_action_058;
CREATE FUNCTION emp_vehicle_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE kind text; v venues; k venue_kinds;
BEGIN
    IF act = 'buy' AND EXISTS (SELECT 1 FROM vehicle_models WHERE code = body->>'model') THEN
        kind := go_vehicle_kind(body->>'model');
        v := go_at(player, ARRAY[kind]);
        IF v.id IS NULL THEN
            PERFORM api_fail(403, CASE kind WHEN 'bikes' THEN 'go to a bike shop to buy that' ELSE 'go to a car dealer to buy that' END);
        END IF;
        SELECT * INTO k FROM venue_kinds WHERE code = kind;
        IF NOT place_open(k, v.place) THEN
            PERFORM api_fail(409, format('%s is closed: open %s:00 to %s:00', v.name, k.opens, k.closes % 24));
        END IF;
    END IF;
    RETURN emp_vehicle_action_058(player, act, body);
END $$;

-- ---- 2. phones: online banking and trading
-- Whether the player's phone runs this app now (held, not broken, with battery; 031's phone_settle runs the battery down).
CREATE FUNCTION go_phone_app(player bigint, app text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player);
BEGIN
    RETURN ph.id IS NOT NULL AND ph.state = 'held' AND ph.battery > 0
       AND EXISTS (SELECT 1 FROM phone_models m WHERE m.tier = ph.tier AND app = ANY (m.apps));
END $$;
CREATE FUNCTION go_phone_name(player bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT m.name FROM player_phones ph JOIN phone_models m ON m.tier = ph.tier
    WHERE ph.player_id = player AND ph.state IN ('held', 'broken') ORDER BY ph.id DESC LIMIT 1
$$;

ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_058;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT emp_bank_view_058(player) || jsonb_build_object('online', go_phone_app(player, 'bank'), 'phone', go_phone_name(player))
$$;
ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_058;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF (go_at(player, ARRAY['bank'])).id IS NULL THEN
        IF NOT go_phone_app(player, 'bank') THEN
            PERFORM api_fail(403, 'go to a bank first, or bank on a smartphone');
        END IF;
        IF act IN ('deposit', 'withdraw') THEN
            PERFORM api_fail(403, 'cash goes in and out at a bank: online banking does the rest');
        END IF;
        RETURN emp_bank_action_046(player, act, body) || jsonb_build_object('place', go_bank(player), 'online', true,
            'phone', go_phone_name(player));
    END IF;
    RETURN emp_bank_action_058(player, act, body);
END $$;

ALTER FUNCTION emp_market_view(bigint, jsonb) RENAME TO emp_market_view_058;
CREATE FUNCTION emp_market_view(player bigint, body jsonb) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT emp_market_view_058(player, body) || jsonb_build_object('online', go_phone_app(player, 'market'), 'phone', go_phone_name(player))
$$;
ALTER FUNCTION emp_market_action(bigint, text, jsonb) RENAME TO emp_market_action_058;
CREATE FUNCTION emp_market_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE g text := body->>'good';
BEGIN
    IF act = 'fill' THEN g := (SELECT good FROM market_orders WHERE id::text = body->>'order'); END IF;
    IF act IN ('buy', 'sell', 'list', 'fill') AND g IS NOT NULL AND NOT 'pawn' = ANY (go_trade_kinds(g))
       AND go_phone_app(player, 'market') THEN
        RETURN emp_market_action_045(player, act, body);   -- legal goods, on the phone
    END IF;
    RETURN emp_market_action_058(player, act, body);
END $$;

-- ---- 3. a title for every level
CREATE TABLE level_titles (
    level integer PRIMARY KEY CHECK (level >= 1),
    title text NOT NULL
);
ALTER TABLE level_titles ENABLE ROW LEVEL SECURITY;
INSERT INTO level_titles (level, title)
SELECT n, t FROM unnest(ARRAY[
    'Drifter', 'Street Rat', 'Corner Kid', 'Lookout', 'Runner', 'Hustler', 'Gofer', 'Small-Timer', 'Pickpocket', 'Regular',
    'Fixer''s Hand', 'Wheelman', 'Fence', 'Grifter', 'Enforcer', 'Soldier', 'Muscle', 'Collector', 'Smuggler', 'Made Hand',
    'Crew Lead', 'Bookmaker', 'Racketeer', 'Shot Caller', 'Lieutenant', 'Operator', 'Fixer', 'Captain', 'Rising Boss', 'Street Boss',
    'Block Boss', 'District Boss', 'Broker', 'Consigliere', 'Power Broker', 'Baron', 'Underboss', 'Boss', 'Big Boss', 'Don',
    'City Don', 'Shadow Mayor', 'Overlord', 'Kingmaker', 'Godfather', 'Mogul', 'Tycoon', 'Legend', 'Myth', 'Kingpin']) WITH ORDINALITY x(t, n)
ON CONFLICT (level) DO NOTHING;

CREATE FUNCTION level_title(lvl integer) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT title FROM level_titles WHERE level = greatest(1, lvl)),
        (SELECT title || ' ' || (lvl - level + 1) FROM level_titles ORDER BY level DESC LIMIT 1), 'Drifter')
$$;

ALTER FUNCTION api_profile(bigint) RENAME TO api_profile_058;
CREATE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT api_profile_058(player) || jsonb_build_object('levelTitle', level_title((SELECT level FROM players WHERE id = player)::int))
$$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_058;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF rtrim(path, '/') = '/api/empire/levels' THEN
        RETURN jsonb_build_object('titles', (SELECT jsonb_agg(jsonb_build_object('level', level, 'title', title) ORDER BY level) FROM level_titles));
    END IF;
    RETURN empire_request_058(player, method, path, body);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'go\_%' OR p.proname LIKE '%\_058' OR p.proname IN
                   ('emp_vehicles_view', 'emp_vehicle_action', 'emp_bank_view', 'emp_bank_action', 'emp_market_view',
                    'emp_market_action', 'level_title', 'api_profile', 'empire_request')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
