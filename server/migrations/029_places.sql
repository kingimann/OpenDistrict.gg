-- Places players can visit (owner, 2026-12-12: "add a legend to the map, i want npc locations like stores, banks, etc
-- player can visit"): stores, banks, gas stations, garages, hospitals, police stations, pawn shops, job boards, phone
-- shops and car dealers, and two kinds only shown to players who have found them (chop shops, the black market).
-- Each is a real building from the map (one whose kind fits), chosen the same way every time for an area, with a
-- made-up name from our own word lists, opening hours and a panel of services. The server decides everything: a
-- player has to be there (within places.reach_m) and it has to be open.
--
-- (The table is `venues`: `places` is the search index of 001.) Places are made when someone first looks at an area (places_make, per zoom-15 tile, about 1.2 km); the ones that
-- are rarer (hospitals, police, dealers, chop shops, the black market) are given to one zoom-15 tile of each zoom-13 or
-- zoom-14 tile, chosen by its hash.

INSERT INTO settings (key, value) VALUES
    ('places.reach_m', '40'),               -- how near a player must be to use a place
    ('places.discover_m', '60'),            -- walking this near a hidden place finds it
    ('places.police_fine_per_star', '150'), -- paying off a wanted level at a police station, per star
    ('places.bank_max', '100000000'),       -- the most one deposit or withdrawal moves
    ('places.board_pay_min', '40'),         -- errands from a job board
    ('places.board_pay_max', '180')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE players ADD COLUMN bank bigint NOT NULL DEFAULT 0 CHECK (bank >= 0);

-- The kinds of place: icon colour, the zoom they are spread at and how many per tile of it, the building kinds they
-- may take, opening hours (local, 0-24; closes < opens: open over midnight), hidden until found.
CREATE TABLE venue_kinds (
    code       text PRIMARY KEY,
    label      text NOT NULL,
    colour     text NOT NULL,
    zoom       smallint NOT NULL,
    per_tile   smallint NOT NULL,
    buildings  text[] NOT NULL,
    opens      smallint NOT NULL,
    closes     smallint NOT NULL,
    hidden     boolean NOT NULL DEFAULT false,
    ord        smallint NOT NULL
);
ALTER TABLE venue_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO venue_kinds (code, label, colour, zoom, per_tile, buildings, opens, closes, hidden, ord) VALUES
    ('food',     'Food & drink',      '#e0a04a', 15, 3, ARRAY['retail', 'restaurant'],           7, 23, false, 1),
    ('shop',     'General store',     '#d6c15a', 15, 2, ARRAY['retail'],                         9, 21, false, 2),
    ('bank',     'Bank',              '#5fbf8f', 15, 1, ARRAY['office', 'retail'],               9, 17, false, 3),
    ('gas',      'Gas station',       '#e06a5a', 15, 1, ARRAY['retail', 'warehouse', 'vacant'],  0, 24, false, 4),
    ('garage',   'Garage & repairs',  '#9a8f80', 15, 1, ARRAY['warehouse', 'retail', 'factory'], 8, 18, false, 5),
    ('hospital', 'Hospital',          '#f06b8a', 13, 1, ARRAY['complex', 'office', 'hotel'],     0, 24, false, 6),
    ('police',   'Police station',    '#5a82e0', 14, 1, ARRAY['office', 'complex'],              0, 24, false, 7),
    ('pawn',     'Pawn shop',         '#b78ad6', 15, 1, ARRAY['retail'],                         10, 19, false, 8),
    ('jobs',     'Job board',         '#6fc7d9', 15, 1, ARRAY['office', 'retail'],               8, 20, false, 9),
    ('phone',    'Phone shop',        '#4fa3e0', 15, 1, ARRAY['retail'],                         10, 20, false, 10),
    ('cars',     'Car dealer',        '#c9c2b0', 14, 1, ARRAY['retail', 'warehouse'],            9, 19, false, 11),
    ('chop',     'Chop shop',         '#8c5a3c', 14, 1, ARRAY['warehouse', 'factory'],           20, 4, true, 12),
    ('black',    'Black market',      '#7a3a8c', 14, 1, ARRAY['warehouse', 'nightclub', 'retail'], 22, 5, true, 13);

-- Our own words for the names (no real business: tests/brand_check.py checks every combination).
CREATE TABLE venue_words (kind text NOT NULL, slot smallint NOT NULL, word text NOT NULL, PRIMARY KEY (kind, slot, word));
ALTER TABLE venue_words ENABLE ROW LEVEL SECURITY;
INSERT INTO venue_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('food', 1, ARRAY['Corner', 'Sunrise', 'Night Owl', 'Larder', 'Brightside', 'Fernhill', 'Lantern', 'Copperpot', 'Hearth', 'Morning Bell']),
    ('food', 2, ARRAY['Grocer', 'Deli', 'Pantry', 'Provisions', 'Foods', 'Market', 'Kitchen', 'Goods']),
    ('shop', 1, ARRAY['Odds & Ends', 'Millbrook', 'Twinpine', 'Everyday', 'Bramble', 'Thimble', 'Nook', 'Tinker']),
    ('shop', 2, ARRAY['Store', 'Supply', 'Sundries', 'Mercantile', 'Goods', 'Trading']),
    ('bank', 1, ARRAY['Larkspur', 'Ashgrove', 'Millstone', 'Kestrel', 'Oakhollow', 'Silverbirch', 'Quarryfield', 'Lindenhall']),
    ('bank', 2, ARRAY['Trust', 'Savings', 'Savings & Loan', 'Mutual', 'Credit House']),
    ('gas', 1, ARRAY['Roadrunner', 'Milepost', 'Crossroads', 'Fuel Stop', 'Highline', 'Pumpkin Hill', 'Waypoint']),
    ('gas', 2, ARRAY['Fuel', 'Gas', 'Petrol', 'Service Station']),
    ('garage', 1, ARRAY['Wrench & Sons', 'Gearbox', 'Axle Row', 'Rustbucket', 'Torque', 'Sprocket']),
    ('garage', 2, ARRAY['Garage', 'Repairs', 'Auto Works', 'Motors']),
    ('hospital', 1, ARRAY['St. Brennan''s', 'Harborview', 'Gracefield', 'Northgate', 'Mercyhill', 'Elmwood']),
    ('hospital', 2, ARRAY['General Hospital', 'Medical Centre', 'Infirmary']),
    ('police', 1, ARRAY['Precinct', 'Division', 'Station']),
    ('police', 2, ARRAY['North', 'South', 'East', 'West', 'Central', 'Harbour']),
    ('pawn', 1, ARRAY['Second Chance', 'Goldtooth', 'Fair Trade', 'Lucky Find', 'Treasure Trove', 'Swapmeet']),
    ('pawn', 2, ARRAY['Pawn', 'Loans', 'Exchange', 'Resale']),
    ('jobs', 1, ARRAY['Neighbourhood', 'Community', 'Day Work', 'Odd Jobs', 'Hire Hall']),
    ('jobs', 2, ARRAY['Board', 'Notices', 'Jobs Board', 'Hiring']),
    ('phone', 1, ARRAY['Ringtone', 'Dial-Up', 'Handset', 'Signal Box', 'Static', 'Pocket Line']),
    ('phone', 2, ARRAY['Phones', 'Mobile', 'Cellular', 'Phone Shop']),
    ('cars', 1, ARRAY['Big Lot', 'Wheelhouse', 'Chrome Row', 'Second Gear', 'Open Road', 'Tailfin']),
    ('cars', 2, ARRAY['Motors', 'Autos', 'Car Sales', 'Cars']),
    ('chop', 1, ARRAY['Back Lot', 'Quiet Bay', 'No Questions', 'Midnight', 'Spare Parts']),
    ('chop', 2, ARRAY['Salvage', 'Breakers', 'Parts', 'Recycling']),
    ('black', 1, ARRAY['The Cellar', 'Backroom', 'The Basement', 'Under the Stairs', 'The Annex']),
    ('black', 2, ARRAY['Trade', 'Exchange', 'Market', 'Club'])
) v(k, s, ws), unnest(ws) w;

CREATE TABLE venues (
    id           bigserial PRIMARY KEY,
    kind         text NOT NULL REFERENCES venue_kinds(code),
    property_id  bigint NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
    name         text NOT NULL,
    place        geometry(Point, 4326) NOT NULL,
    tile         text NOT NULL,             -- the zoom-15 tile it was made for
    UNIQUE (property_id)
);
CREATE INDEX venues_place ON venues USING gist (place);
CREATE INDEX venues_tile ON venues (tile);
ALTER TABLE venues ENABLE ROW LEVEL SECURITY;

CREATE TABLE venue_tiles (tile text PRIMARY KEY, made_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE venue_tiles ENABLE ROW LEVEL SECURITY;

CREATE TABLE venue_found (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    place_id   bigint NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    found_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, place_id)
);
ALTER TABLE venue_found ENABLE ROW LEVEL SECURITY;

-- A zoom-z tile's x and y for a point, and the point's zoom-15 tile key "x/y".
CREATE FUNCTION place_tile_xy(pt geometry, z integer) RETURNS integer[] LANGUAGE sql IMMUTABLE AS $$
    SELECT ARRAY[floor((ST_X(pt) + 180) / 360 * 2 ^ z)::integer,
                 floor((1 - ln(tan(radians(ST_Y(pt))) + 1 / cos(radians(ST_Y(pt)))) / pi()) / 2 * 2 ^ z)::integer]
$$;

-- A made-up name for a place of this kind, from its id: two words of the kind's lists.
CREATE FUNCTION place_name(kind text, seed text) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN kind = 'police'
        THEN (SELECT word FROM venue_words WHERE venue_words.kind = 'police' AND slot = 2 ORDER BY word
              OFFSET floor(street_hash01(seed || ':b') * (SELECT count(*) FROM venue_words WHERE venue_words.kind = 'police' AND slot = 2))::int LIMIT 1)
             || ' ' || (SELECT word FROM venue_words WHERE venue_words.kind = 'police' AND slot = 1 ORDER BY word
              OFFSET floor(street_hash01(seed || ':a') * (SELECT count(*) FROM venue_words WHERE venue_words.kind = 'police' AND slot = 1))::int LIMIT 1)
        ELSE (SELECT word FROM venue_words WHERE venue_words.kind = place_name.kind AND slot = 1 ORDER BY word
              OFFSET floor(street_hash01(seed || ':a') * (SELECT count(*) FROM venue_words WHERE venue_words.kind = place_name.kind AND slot = 1))::int LIMIT 1)
             || ' ' || (SELECT word FROM venue_words WHERE venue_words.kind = place_name.kind AND slot = 2 ORDER BY word
              OFFSET floor(street_hash01(seed || ':b') * (SELECT count(*) FROM venue_words WHERE venue_words.kind = place_name.kind AND slot = 2))::int LIMIT 1)
        END
$$;

-- Makes the places of the zoom-15 tile (x, y), once. For each kind: whether this tile gets them (always at zoom 15; for
-- rarer kinds, when this is the zoom-15 tile its zoom-13/14 tile picked), then that many buildings of a fitting kind in
-- the tile, not anyone's yet and not a place already, chosen by hash.
CREATE FUNCTION places_make(x integer, y integer) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE k venue_kinds; key text := x || '/' || y; box geometry; f integer; px integer; py integer;
BEGIN
    INSERT INTO venue_tiles (tile) VALUES (key) ON CONFLICT DO NOTHING;
    IF NOT FOUND THEN
        RETURN;
    END IF;
    box := ST_MakeEnvelope(x / 32768.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * (y + 1) / 32768.0)))),
                           (x + 1) / 32768.0 * 360 - 180, degrees(atan(sinh(pi() * (1 - 2 * y / 32768.0)))), 4326);
    FOR k IN SELECT * FROM venue_kinds ORDER BY ord LOOP
        IF k.zoom < 15 THEN
            f := 2 ^ (15 - k.zoom);
            px := x / f;
            py := y / f;
            IF floor(street_hash01('place:' || k.code || ':' || k.zoom || ':' || px || '/' || py || ':x') * f) <> x - px * f
               OR floor(street_hash01('place:' || k.code || ':' || k.zoom || ':' || px || '/' || py || ':y') * f) <> y - py * f THEN
                CONTINUE;
            END IF;
        END IF;
        INSERT INTO venues (kind, property_id, name, place, tile)
        SELECT k.code, p.id, place_name(k.code, k.code || ':' || p.id), p.centroid, key
        FROM properties p
        WHERE p.centroid && box AND p.category = ANY (k.buildings) AND p.owner_player_id IS NULL AND p.area_m2 >= 40
          AND NOT EXISTS (SELECT 1 FROM venues q WHERE q.property_id = p.id)
        ORDER BY street_hash01(k.code || ':' || p.id)
        LIMIT greatest(k.per_tile, 0)
        ON CONFLICT (property_id) DO NOTHING;
    END LOOP;
END $$;

-- Whether a place of this kind is open now, by the local hour at the place.
CREATE FUNCTION place_open(k venue_kinds, pt geometry) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN k.opens = 0 AND k.closes = 24 THEN true
                WHEN k.opens < k.closes THEN street_hour(pt) >= k.opens AND street_hour(pt) < k.closes
                ELSE street_hour(pt) >= k.opens OR street_hour(pt) < k.closes END
$$;

CREATE FUNCTION place_json(q venues, k venue_kinds) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', q.id, 'kind', q.kind, 'name', q.name,
        'lon', round(ST_X(q.place)::numeric, 7), 'lat', round(ST_Y(q.place)::numeric, 7),
        'opens', k.opens, 'closes', k.closes, 'open', place_open(k, q.place))
$$;

-- POST /api/places/near {lon, lat}: the places within about a kilometre (made on the way), with hidden ones only for a
-- player who has found them; walking near a hidden one finds it.
CREATE FUNCTION places_near(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pt geometry; t integer[]; here geometry; dx integer; dy integer;
BEGIN
    BEGIN
        pt := ST_SetSRID(ST_MakePoint((body->>'lon')::double precision, (body->>'lat')::double precision), 4326);
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'where?');
    END;
    IF pt IS NULL OR ST_X(pt) NOT BETWEEN -180 AND 180 OR ST_Y(pt) NOT BETWEEN -85 AND 85 THEN
        PERFORM api_fail(400, 'where?');
    END IF;
    t := place_tile_xy(pt, 15);
    FOR dx IN -1 .. 1 LOOP
        FOR dy IN -1 .. 1 LOOP
            PERFORM places_make(t[1] + dx, t[2] + dy);
        END LOOP;
    END LOOP;
    IF player > 0 THEN
        here := travel_position(player);
        IF here IS NOT NULL THEN
            INSERT INTO venue_found (player_id, place_id)
            SELECT player, q.id FROM venues q JOIN venue_kinds k ON k.code = q.kind
            WHERE k.hidden AND q.place && ST_Expand(here, 0.002)
              AND ST_DWithin(q.place::geography, here::geography, setting_num('places.discover_m', 60))
            ON CONFLICT DO NOTHING;
        END IF;
    END IF;
    RETURN jsonb_build_object('places', coalesce((
        SELECT jsonb_agg(place_json(q, k) ORDER BY k.ord, q.id)
        FROM venues q JOIN venue_kinds k ON k.code = q.kind
        WHERE q.place && ST_Expand(pt, 0.016)
          AND (NOT k.hidden OR EXISTS (SELECT 1 FROM venue_found f WHERE f.player_id = player AND f.place_id = q.id))), '[]'));
END $$;

-- POST /api/places/nearest {kind}: the nearest place of a kind to the player (made on the way, within about 3 km).
CREATE FUNCTION places_nearest(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE here geometry := travel_position(player); t integer[]; dx integer; dy integer; want_kind text := body->>'kind'; r jsonb;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF here IS NULL THEN
        PERFORM api_fail(409, 'choose where you start first');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM venue_kinds WHERE code = want_kind) THEN
        PERFORM api_fail(400, 'what kind of place?');
    END IF;
    t := place_tile_xy(here, 15);
    FOR dx IN -2 .. 2 LOOP
        FOR dy IN -2 .. 2 LOOP
            PERFORM places_make(t[1] + dx, t[2] + dy);
        END LOOP;
    END LOOP;
    SELECT place_json(q, k) || jsonb_build_object('metres', round(ST_Distance(q.place::geography, here::geography))) INTO r
    FROM venues q JOIN venue_kinds k ON k.code = q.kind
    WHERE q.kind = want_kind AND q.place && ST_Expand(here, 0.04)
      AND (NOT k.hidden OR EXISTS (SELECT 1 FROM venue_found f WHERE f.player_id = player AND f.place_id = q.id))
    ORDER BY q.place <-> here LIMIT 1;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'none near here');
    END IF;
    RETURN r;
END $$;

-- POST /api/places/use {place, action, amount?, key}: a service, in person, while open. What each place does now:
--   bank:     balance, deposit, withdraw (money in the bank cannot be stolen on the street)
--   police:   pay off your wanted level (a fine per star)
--   jobs:     an errand from the board (as one from a person: walk there in time, paid on arrival)
--   others:   look round (their goods come with the inventory)
CREATE FUNCTION places_use(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE q venues; k venue_kinds; here geometry := travel_position(player); action text := coalesce(body->>'action', '');
        amount bigint; cash bigint; bank bigint; w integer; fine bigint; dest jsonb; pay bigint; line text;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    BEGIN
        SELECT * INTO q FROM venues WHERE id = (body->>'place')::bigint;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which place?');
    END;
    IF q.id IS NULL THEN
        PERFORM api_fail(404, 'no such place');
    END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = q.kind;
    IF k.hidden AND NOT EXISTS (SELECT 1 FROM venue_found f WHERE f.player_id = player AND f.place_id = q.id) THEN
        PERFORM api_fail(404, 'no such place');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
        PERFORM api_fail(423, 'you are in jail');
    END IF;
    IF here IS NULL OR NOT ST_DWithin(here::geography, q.place::geography, setting_num('places.reach_m', 40)) THEN
        PERFORM api_fail(403, format('walk there first: you have to be within %s m', setting_num('places.reach_m', 40)));
    END IF;
    IF NOT place_open(k, q.place) THEN
        PERFORM api_fail(409, format('closed: open %s:00 to %s:00', k.opens, k.closes % 24));
    END IF;
    SELECT p.cash, p.bank INTO cash, bank FROM players p WHERE id = player FOR UPDATE;
    IF q.kind = 'bank' AND action IN ('deposit', 'withdraw') THEN
        BEGIN
            amount := (body->>'amount')::bigint;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'how much?');
        END;
        IF amount IS NULL OR amount <= 0 OR amount > setting_num('places.bank_max', 100000000) THEN
            PERFORM api_fail(400, 'how much?');
        END IF;
        IF action = 'deposit' THEN
            IF amount > cash THEN
                PERFORM api_fail(409, 'you do not have that much on you');
            END IF;
            UPDATE players SET cash = players.cash - amount, bank = players.bank + amount WHERE id = player RETURNING players.cash, players.bank INTO cash, bank;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -amount, cash, 'bank_deposit');
            line := format('Deposited $%s.', amount);
        ELSE
            IF amount > bank THEN
                PERFORM api_fail(409, 'you do not have that much in the bank');
            END IF;
            UPDATE players SET cash = players.cash + amount, bank = players.bank - amount WHERE id = player RETURNING players.cash, players.bank INTO cash, bank;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, amount, cash, 'bank_withdraw');
            line := format('Withdrew $%s.', amount);
        END IF;
    ELSIF q.kind = 'bank' AND action = 'balance' THEN
        line := format('On you: $%s. In the bank: $%s.', cash, bank);
    ELSIF q.kind = 'police' AND action = 'pay' THEN
        w := street_wanted(player);
        IF w <= 0 THEN
            PERFORM api_fail(409, 'nobody is looking for you');
        END IF;
        fine := (w * setting_num('places.police_fine_per_star', 150))::bigint;
        IF fine > cash THEN
            PERFORM api_fail(409, format('the fine is $%s and you do not have it on you', fine));
        END IF;
        UPDATE players SET cash = players.cash - fine, wanted = 0, wanted_at = NULL WHERE id = player RETURNING players.cash INTO cash;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -fine, cash, 'fine');
        UPDATE police_reports SET settled_at = now(), outcome = 'paid' WHERE player_id = player AND settled_at IS NULL;
        line := format('You paid a $%s fine. Your record is clean for now.', fine);
    ELSIF q.kind = 'jobs' AND action = 'errand' THEN
        IF street_task_json(player) IS NOT NULL THEN
            PERFORM api_fail(409, 'you are already doing an errand: finish that first');
        END IF;
        UPDATE street_tasks SET done_at = now() WHERE player_id = player AND done_at IS NULL;
        dest := street_place_near(q.place, ARRAY['house', 'apartment', 'retail', 'restaurant', 'office', 'hotel'],
            setting_num('street.task_max_m', 600), setting_num('street.task_min_m', 150), false, random());
        IF dest IS NULL THEN
            PERFORM api_fail(404, 'nothing on the board today');
        END IF;
        pay := round(setting_num('places.board_pay_min', 40) + (setting_num('places.board_pay_max', 180) - setting_num('places.board_pay_min', 40)) * random());
        INSERT INTO street_tasks (player_id, ped, kind, label, dest, pay, expires_at)
        VALUES (player, 'board:' || q.id, CASE WHEN random() < 0.5 THEN 'delivery' ELSE 'moving' END, dest->>'label',
                ST_SetSRID(ST_MakePoint((dest->>'lon')::double precision, (dest->>'lat')::double precision), 4326), pay,
                now() + make_interval(mins => setting_num('street.task_minutes', 15)::int));
        line := format('A note on the board: take a parcel to %s for $%s.', dest->>'label', pay);
    ELSIF action = 'look' THEN
        line := CASE q.kind
            WHEN 'food' THEN 'Shelves of snacks and drinks. (Buying things comes with your inventory.)'
            WHEN 'shop' THEN 'A bit of everything on the shelves. (Buying things comes with your inventory.)'
            WHEN 'gas' THEN 'Pumps out front, a counter inside. (Fuel comes with cars.)'
            WHEN 'garage' THEN 'Cars up on the lifts. (Repairs come with cars.)'
            WHEN 'hospital' THEN 'A busy waiting room. (Treatment comes with health.)'
            WHEN 'pawn' THEN 'Watches, guitars, a stuffed owl. (Selling things comes with your inventory.)'
            WHEN 'phone' THEN 'Phones behind glass, from flip phones up. (Phones are coming.)'
            WHEN 'cars' THEN 'A lot full of cars with prices on the windscreens. (Cars are coming.)'
            WHEN 'chop' THEN 'Someone in overalls looks you up and down. "Bring me a car, then we talk."'
            WHEN 'black' THEN 'A low room, a long counter, nobody looking at anybody. "Cash only."'
            ELSE 'You look around.' END;
    ELSE
        PERFORM api_fail(400, 'they do not do that here');
    END IF;
    RETURN jsonb_build_object('line', line, 'cash', cash, 'bank', bank, 'task', street_task_json(player));
END $$;

CREATE FUNCTION places_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/places/near' THEN RETURN places_near(player, body);
        WHEN '/api/places/nearest' THEN RETURN places_nearest(player, body);
        WHEN '/api/places/use' THEN RETURN places_use(player, body);
        WHEN '/api/places/kinds' THEN
            RETURN jsonb_build_object('kinds', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'colour', colour,
                'opens', opens, 'closes', closes, 'hidden', hidden) ORDER BY ord) FROM venue_kinds));
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- The Supabase entry point (025's), with /api/places/ routed here too.
CREATE OR REPLACE FUNCTION api_call(method text, path text, query jsonb, body jsonb, token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = openwar, extensions, pg_temp AS $$
DECLARE result jsonb; msg text; detail text; state text; ip text; me bigint := 0; key text; kept jsonb;
BEGIN
    ip := coalesce(split_part(current_setting('request.headers', true)::jsonb ->> 'x-forwarded-for', ',', 1), '?');
    method := upper(coalesce(method, 'GET'));
    body := coalesce(body, '{}');
    BEGIN
        IF method = 'POST' AND coalesce(token, '') <> '' THEN
            me := api_player_of(token);
            PERFORM ac_before(me);
            key := CASE WHEN jsonb_typeof(body) = 'object' THEN body->>'key' END;
            IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
                kept := idem_get(me, key);
                IF kept IS NOT NULL THEN
                    RETURN jsonb_build_object('status', 200, 'body', kept);
                END IF;
            END IF;
        END IF;
        IF method = 'POST' AND path = '/api/auth/link' THEN
            result := auth_link(body, coalesce(token, ''));
        ELSIF path LIKE '/api/street/%' THEN
            result := street_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSIF path LIKE '/api/places/%' THEN
            result := places_request(CASE WHEN me > 0 THEN me ELSE api_player_of(coalesce(token, '')) END, method, path, body);
        ELSE
            result := api_route(method, coalesce(path, ''), coalesce(query, '{}'), body, coalesce(token, ''), btrim(ip));
        END IF;
        IF me > 0 AND key ~ '^[A-Za-z0-9_-]{8,64}$' THEN
            PERFORM idem_put(me, key, coalesce(path, ''), result);
        END IF;
        RETURN jsonb_build_object('status', 200, 'body', result);
    EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
        GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT, detail = PG_EXCEPTION_DETAIL;
        BEGIN
            IF me = 0 AND coalesce(token, '') <> '' THEN
                me := api_player_of(token);
            END IF;
            PERFORM ac_observe(me, btrim(ip), method, coalesce(path, ''), detail::int, msg);
        EXCEPTION WHEN OTHERS THEN
            NULL;   -- recording evidence never breaks the answer
        END;
        RETURN jsonb_build_object('status', detail::int, 'body', jsonb_build_object('error', msg));
    WHEN serialization_failure OR deadlock_detected THEN
        RETURN jsonb_build_object('status', 503, 'body', jsonb_build_object('error', 'busy, try again'));
    WHEN OTHERS THEN
        GET STACKED DIAGNOSTICS state = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
        RAISE LOG 'openwar api % %: % %', method, path, state, msg;
        RETURN jsonb_build_object('status', 500, 'body', jsonb_build_object('error', 'server error'));
    END;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'place\_%' OR p.proname LIKE 'places\_%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
