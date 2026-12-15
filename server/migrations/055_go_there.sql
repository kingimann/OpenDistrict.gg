-- 055: go there (owner, 2026-12-15): "jobs i want them to actually move around map to go to able to do them, bank i
-- want them to actually go to a bank. training depending if its physical or mental its a gym or school"; "they can see
-- available jobs on the menu but not actually do them until there"; "market they have to actually go to shops to buy";
-- "if they're not at a shop, bank, gym, school, etc don't show the menu".
--
-- * Every job (activity) is done at a kind of place on the map (029's venues). The menu lists them all with where;
--   starting one needs the player there (044's emp_near, activity.reach_m).
-- * The bank (borrow, repay, and now deposit and withdraw from the empire screen too) needs the player in a bank that
--   is open (places.reach_m, the bank's hours). The bank view says whether they are, and which bank.
-- * The market: buying and selling goods to the city needs a store (contraband: a pawn shop or the black market). The
--   market view says which of those the player is at.
-- * Training: a gym trains every physical stat, the new schools every mental one (the boxing clubs, tracks, libraries,
--   universities and social clubs stay, as the specialists they are). The training status names the nearest gym and
--   school, so the screen can send the player there.

-- ---- where each job is done (the content file content/empire/activities.json says the same)
UPDATE activities a SET near = v.near::jsonb FROM (VALUES
    ('flyers',        '["jobs"]'),
    ('odd_jobs',      '["jobs"]'),
    ('consulting',    '["jobs"]'),
    ('car_wash',      '["gas"]'),
    ('untaxed_run',   '["gas"]'),
    ('deliveries',    '["food"]'),
    ('home_baking',   '["food"]'),
    ('network',       '["food", "social"]'),
    ('taxi',          '["cars"]'),
    ('shoplift',      '["shop"]'),
    ('case_block',    '["shop", "food"]'),
    ('launder_cash',  '["pawn", "shop"]'),
    ('fence_goods',   '["pawn"]'),
    ('scrap_run',     '["garage"]'),
    ('warehouse_job', '["garage"]'),
    ('armored_hit',   '["bank"]'),
    ('import_deal',   '["social"]'),
    ('block_party',   '["social"]')
) v(code, near) WHERE a.code = v.code;

-- the nearest open-to-everyone place of any of these kinds that already exists near the player (no new places are
-- made here: the map makes them as it is looked at; /api/places/nearest makes them on the way)
CREATE FUNCTION go_nearest(player bigint, kinds text[]) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT place_json(q, k) || jsonb_build_object('label', k.label,
               'metres', round(ST_Distance(q.place::geography, here::geography)))
    FROM (SELECT travel_position(player) AS here) h, venues q JOIN venue_kinds k ON k.code = q.kind
    WHERE h.here IS NOT NULL AND q.kind = ANY (kinds) AND q.place && ST_Expand(h.here, 0.04)
      AND (NOT k.hidden OR EXISTS (SELECT 1 FROM venue_found f WHERE f.player_id = player AND f.place_id = q.id))
    ORDER BY q.place <-> h.here LIMIT 1
$$;
-- the place of one of these kinds the player is at (within places.reach_m), or NULL
CREATE FUNCTION go_at(player bigint, kinds text[]) RETURNS venues
LANGUAGE sql STABLE AS $$
    SELECT q.* FROM (SELECT travel_position(player) AS here) h, venues q JOIN venue_kinds k ON k.code = q.kind
    WHERE h.here IS NOT NULL AND q.kind = ANY (kinds) AND q.place && ST_Expand(h.here, 0.002)
      AND ST_DWithin(q.place::geography, h.here::geography, setting_num('places.reach_m', 40))
      AND (NOT k.hidden OR EXISTS (SELECT 1 FROM venue_found f WHERE f.player_id = player AND f.place_id = q.id))
    ORDER BY q.place <-> h.here LIMIT 1
$$;
CREATE FUNCTION go_labels(kinds jsonb) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('kind', k.code, 'label', k.label) ORDER BY x.n), '[]')
    FROM jsonb_array_elements_text(kinds) WITH ORDINALITY x(code, n) JOIN venue_kinds k ON k.code = x.code
$$;

-- ---- jobs: the menu says where each is done, and the nearest such place
ALTER FUNCTION emp_activity_json(bigint, activities) RENAME TO emp_activity_json_044;
CREATE FUNCTION emp_activity_json(player bigint, a activities) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT emp_activity_json_044(player, a) || jsonb_build_object('places', go_labels(a.near),
        'nearest', CASE WHEN jsonb_array_length(a.near) > 0 THEN go_nearest(player, ARRAY(SELECT jsonb_array_elements_text(a.near))) END)
$$;

-- ---- the bank: in person, while it is open
CREATE FUNCTION go_bank(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE v venues := go_at(player, ARRAY['bank']); k venue_kinds;
BEGIN
    IF v.id IS NULL THEN
        RETURN jsonb_build_object('at', NULL, 'nearest', go_nearest(player, ARRAY['bank']));
    END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = 'bank';
    RETURN jsonb_build_object('at', place_json(v, k), 'nearest', NULL);
END $$;
ALTER FUNCTION emp_bank_view(bigint) RENAME TO emp_bank_view_046;
CREATE FUNCTION emp_bank_view(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$ SELECT emp_bank_view_046(player) || jsonb_build_object('place', go_bank(player)) $$;
ALTER FUNCTION emp_bank_action(bigint, text, jsonb) RENAME TO emp_bank_action_046;
CREATE FUNCTION emp_bank_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues := go_at(player, ARRAY['bank']); k venue_kinds; r jsonb;
BEGIN
    IF v.id IS NULL THEN PERFORM api_fail(403, 'go to a bank first'); END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = 'bank';
    IF NOT place_open(k, v.place) THEN
        PERFORM api_fail(409, format('the bank is closed: open %s:00 to %s:00', k.opens, k.closes % 24));
    END IF;
    IF act IN ('deposit', 'withdraw') THEN   -- 029's counter (040's pocket limit on withdrawals included)
        r := places_use(player, jsonb_build_object('place', v.id, 'action', act, 'amount', body->'amount'));
        RETURN emp_bank_view(player) || jsonb_build_object('line', r->>'line');
    END IF;
    RETURN emp_bank_action_046(player, act, body) || jsonb_build_object('place', go_bank(player));
END $$;

-- ---- the market: goods are bought and sold over a counter
CREATE FUNCTION go_trade_kinds(good text) RETURNS text[]
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN (SELECT category FROM goods WHERE code = good) = 'contraband' THEN ARRAY['pawn', 'black'] ELSE ARRAY['shop', 'food'] END
$$;
ALTER FUNCTION emp_market_view(bigint, jsonb) RENAME TO emp_market_view_045;
CREATE FUNCTION emp_market_view(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE shop venues := go_at(player, ARRAY['shop', 'food']); fence venues := go_at(player, ARRAY['pawn', 'black']);
BEGIN
    RETURN emp_market_view_045(player, body) || jsonb_build_object('place', jsonb_build_object(
        'shop', CASE WHEN shop.id IS NOT NULL THEN place_json(shop, (SELECT k FROM venue_kinds k WHERE k.code = shop.kind)) END,
        'fence', CASE WHEN fence.id IS NOT NULL THEN place_json(fence, (SELECT k FROM venue_kinds k WHERE k.code = fence.kind)) END,
        'nearest', CASE WHEN shop.id IS NULL AND fence.id IS NULL THEN go_nearest(player, ARRAY['shop', 'food']) END,
        'nearestFence', CASE WHEN shop.id IS NULL AND fence.id IS NULL THEN go_nearest(player, ARRAY['pawn']) END));
END $$;
ALTER FUNCTION emp_market_action(bigint, text, jsonb) RENAME TO emp_market_action_045;
CREATE FUNCTION emp_market_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE g text := body->>'good'; kinds text[]; v venues;
BEGIN
    IF act = 'fill' THEN
        IF coalesce(body->>'to', 'storage') <> 'storage' THEN RETURN emp_market_action_045(player, act, body); END IF;
        g := (SELECT good FROM market_orders WHERE id::text = body->>'order');
    ELSIF act = 'list' AND coalesce(body->>'from', 'storage') <> 'storage' THEN
        RETURN emp_market_action_045(player, act, body);   -- from a business's stock: the business is the counter
    ELSIF act NOT IN ('buy', 'sell', 'list') THEN
        RETURN emp_market_action_045(player, act, body);
    END IF;
    IF g IS NOT NULL THEN
        kinds := go_trade_kinds(g);
        v := go_at(player, kinds);
        IF v.id IS NULL THEN
            PERFORM api_fail(403, CASE WHEN 'pawn' = ANY (kinds) THEN 'go to a pawn shop to deal in that' ELSE 'go to a store first' END);
        END IF;
        IF NOT place_open((SELECT k FROM venue_kinds k WHERE k.code = v.kind), v.place) THEN
            PERFORM api_fail(409, format('%s is closed', v.name));
        END IF;
    END IF;
    RETURN emp_market_action_045(player, act, body);
END $$;

-- ---- training: a gym for the body, a school for the mind
INSERT INTO venue_kinds (code, label, colour, zoom, per_tile, buildings, opens, closes, hidden, ord) VALUES
    ('school', 'School', '#6f8fd6', 15, 1, ARRAY['office', 'complex', 'retail'], 7, 22, false, 19)
ON CONFLICT (code) DO NOTHING;
INSERT INTO venue_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('school', 1, ARRAY['Hollybrook', 'Northgate', 'Larchfield', 'Millstone', 'Quarry Hill', 'Wrenfield', 'Saltmarsh', 'Brackenridge']),
    ('school', 2, ARRAY['Night School', 'Learning Centre', 'Academy', 'Adult College', 'Study Hall'])
) v(k, s, ws), unnest(ws) w
ON CONFLICT DO NOTHING;
UPDATE training_kinds SET stats = (SELECT array_agg(code ORDER BY ord) FROM stat_kinds WHERE grp = 'physical' AND code <> 'driving')
WHERE place = 'gym';
INSERT INTO training_kinds (place, stats, mult, fee, npc_per_hour, upgrade_cost)
SELECT 'school', (SELECT array_agg(code ORDER BY ord) FROM stat_kinds WHERE grp = 'mental'), 1, 15, 3, 5000
ON CONFLICT (place) DO NOTHING;
-- parts of the map made before now get schools the next time they are asked for (036's places_make)
UPDATE venue_tiles SET props = 0;

ALTER FUNCTION training_status(bigint) RENAME TO training_status_039;
CREATE FUNCTION training_status(player bigint) RETURNS jsonb
LANGUAGE sql AS $$
    SELECT training_status_039(player) || jsonb_build_object('nearest', jsonb_build_object(
        'physical', go_nearest(player, ARRAY['gym']), 'mental', go_nearest(player, ARRAY['school'])))
$$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND p.proname LIKE ANY (ARRAY['go\_%', 'emp\_%', 'training\_status%']) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
