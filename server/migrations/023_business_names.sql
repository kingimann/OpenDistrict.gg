-- No real business or building names (owner, 2026-12-12): OpenStreetMap's names of buildings (shops, restaurants,
-- towers, hotels) are dropped, and every building that is a business gets a made-up name from our own word lists,
-- chosen by its id so it stays the same. The owner of a business can rename it (filtered); a new owner gets the made-up
-- name back. Street names, house numbers and neighbourhoods stay (they are addresses, not businesses).
--
-- `properties.name` keeps meaning "the name shown", so every query of both servers (cards, search, travel labels)
-- shows the made-up or chosen name without change. A trigger guards it: importers that send a name are ignored.

INSERT INTO settings (key, value) VALUES
    ('names.min_length', '3'),
    ('names.max_length', '32'),
    ('names.cooldown_minutes', '10')
ON CONFLICT (key) DO NOTHING;

ALTER TABLE properties ADD COLUMN named_by_owner boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN named_at timestamptz;

-- Words for made-up names, by kind of building. Our own words; any resemblance to a real business is by chance.
CREATE TABLE name_words (
    kind  text NOT NULL,          -- a category, or 'any'
    slot  smallint NOT NULL,      -- 1: first word, 2: second word, 3: what it is
    word  text NOT NULL,
    PRIMARY KEY (kind, slot, word)
);
INSERT INTO name_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('restaurant', 1, ARRAY['Golden', 'Blue', 'Lucky', 'Old', 'Little', 'Red', 'Silver', 'Corner', 'Harbour', 'Midnight', 'Green', 'Sunny', 'Copper', 'Velvet', 'Rusty']),
    ('restaurant', 2, ARRAY['Spoon', 'Lantern', 'Table', 'Kettle', 'Fork', 'Oven', 'Plate', 'Pepper', 'Olive', 'Garden', 'Ladle', 'Skillet', 'Basil', 'Barrel']),
    ('restaurant', 3, ARRAY['Kitchen', 'Diner', 'Bistro', 'Grill', 'Eatery', 'Café', 'Canteen', 'Noodle Bar']),
    ('retail', 1, ARRAY['Corner', 'Main Street', 'Bright', 'Penny', 'Union', 'Maple', 'Northside', 'Eastside', 'Daily', 'Lucky', 'Handy', 'Thrifty', 'Neighbourhood', 'Sunrise']),
    ('retail', 2, ARRAY['Market', 'Goods', 'Store', 'Shop', 'Mart', 'Emporium', 'Trading', 'Supply', 'Outfitters', 'Variety']),
    ('office', 1, ARRAY['Summit', 'Meridian', 'Keystone', 'Harbour', 'Crescent', 'Granite', 'Atlas', 'Beacon', 'Pinnacle', 'Cobalt', 'Sterling', 'Northpoint', 'Ironwood', 'Lakeshore']),
    ('office', 2, ARRAY['Tower', 'House', 'Plaza', 'Centre', 'Building', 'Court', 'Exchange', 'Place']),
    ('hotel', 1, ARRAY['Grand', 'Harbour', 'Royal', 'Parkview', 'Riverside', 'Crown', 'Starlight', 'Majestic', 'Garden', 'Ambassador', 'Silver', 'Westgate']),
    ('hotel', 2, ARRAY['Hotel', 'Inn', 'Suites', 'Lodge', 'House']),
    ('nightclub', 1, ARRAY['Velvet', 'Neon', 'Echo', 'Pulse', 'Midnight', 'Ember', 'Static', 'Luna', 'Voltage', 'Indigo', 'Mirage', 'Afterglow']),
    ('nightclub', 2, ARRAY['Club', 'Lounge', 'Room', 'Hall', 'Social']),
    ('casino', 1, ARRAY['Royal Flush', 'Lucky Seven', 'Golden Ace', 'Diamond', 'Crown', 'Jackpot', 'High Roller', 'Silver Dice', 'Wild Card', 'Full House']),
    ('casino', 2, ARRAY['Casino', 'Palace', 'Club', 'Gaming Hall']),
    ('warehouse', 1, ARRAY['Ironside', 'Northgate', 'Riverbend', 'Portside', 'Eastyard', 'Bluestone', 'Redbrick', 'Westfield', 'Dockside', 'Southpoint']),
    ('warehouse', 2, ARRAY['Storage', 'Depot', 'Logistics', 'Freight', 'Distribution', 'Warehousing']),
    ('factory', 1, ARRAY['Ironside', 'Northgate', 'Riverbend', 'Steelhead', 'Anvil', 'Foundry Row', 'Redbrick', 'Kiln', 'Gearwheel', 'Smokestack']),
    ('factory', 2, ARRAY['Works', 'Manufacturing', 'Industries', 'Mill', 'Fabrication', 'Assembly']),
    ('apartment', 1, ARRAY['Maple', 'Elm', 'Cedar', 'Oak', 'Birch', 'Willow', 'Park', 'Lake', 'Hill', 'River', 'Linden', 'Aspen', 'Juniper', 'Rowan']),
    ('apartment', 2, ARRAY['Court', 'Residences', 'Apartments', 'Terrace', 'Gardens', 'Mansions', 'House']),
    ('complex', 1, ARRAY['Maple', 'Elm', 'Cedar', 'Oak', 'Birch', 'Willow', 'Park', 'Lake', 'Hill', 'River', 'Skyline', 'Harbour', 'Meridian', 'Crescent']),
    ('complex', 2, ARRAY['Towers', 'Centre', 'Commons', 'Square', 'Heights', 'Point'])
) AS t(k, s, ws), unnest(ws) AS w;
ALTER TABLE name_words ENABLE ROW LEVEL SECURITY;   -- like every game table: no access through the Data API

-- A pick from a slot's words, the same for the same building every time.
CREATE FUNCTION name_word(kind text, slot smallint, seed bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT (array_agg(w.word ORDER BY w.word))[1 + abs(hashtextextended(name_word.seed::text || ':' || name_word.slot, 7)) % count(*)]
    FROM name_words w WHERE w.kind = name_word.kind AND w.slot = name_word.slot
$$;

-- The made-up name of building `id` of `category`, or null for homes and empty lots (shown by address and kind).
CREATE FUNCTION made_up_name(id bigint, category text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN category IN ('house', 'vacant') THEN NULL
        WHEN category IN ('restaurant') THEN
            name_word(category, 1::smallint, id) || ' ' || name_word(category, 2::smallint, id) || ' ' || name_word(category, 3::smallint, id)
        WHEN EXISTS (SELECT 1 FROM name_words w WHERE w.kind = category) THEN
            name_word(category, 1::smallint, id) || ' ' || name_word(category, 2::smallint, id)
        END
$$;

-- Guards properties.name: made up on insert, kept against importers, back to made up for a new owner or another kind.
-- An owner's rename (property_rename) sets openwar.naming = 'owner' for its own update.
CREATE FUNCTION properties_name_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'INSERT' THEN
        NEW.name := made_up_name(NEW.id, NEW.category);
        NEW.named_by_owner := false;
        RETURN NEW;
    END IF;
    IF NEW.owner_player_id IS DISTINCT FROM OLD.owner_player_id OR NEW.category IS DISTINCT FROM OLD.category THEN
        NEW.name := made_up_name(NEW.id, NEW.category);
        NEW.named_by_owner := false;
        NEW.named_at := NULL;
    ELSIF NEW.name IS DISTINCT FROM OLD.name AND coalesce(current_setting('openwar.naming', true), '') <> 'owner' THEN
        NEW.name := OLD.name;             -- an importer's name (OpenStreetMap's) is not taken
        NEW.named_by_owner := OLD.named_by_owner;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER properties_name_guard BEFORE INSERT OR UPDATE OF name, owner_player_id, category ON properties
FOR EACH ROW EXECUTE FUNCTION properties_name_guard();

-- Every building now: OpenStreetMap's names go, made-up names come (owners keep none yet: none could rename before).
SELECT set_config('openwar.naming', 'owner', true);
UPDATE properties SET name = made_up_name(id, category), named_by_owner = false
WHERE name IS DISTINCT FROM made_up_name(id, category);
SELECT set_config('openwar.naming', '', true);

-- A name an owner may give: letters (any alphabet), digits, spaces and & ' . , - only; no links; no word on the
-- blocklist (settings 'names.blocked', comma-separated, lower case). The cleaned name, or a refusal.
INSERT INTO settings (key, value) VALUES ('names.blocked', 'fuck,shit,cunt,nigg,fag,retard,nazi,hitler,whore,slut,rape,porn,http,www,.com,.net,.org')
ON CONFLICT (key) DO NOTHING;

CREATE FUNCTION clean_business_name(raw text) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE n text := regexp_replace(btrim(coalesce(raw, '')), '\s+', ' ', 'g'); bad text;
BEGIN
    IF length(n) < setting_num('names.min_length', 3) OR length(n) > setting_num('names.max_length', 32) THEN
        PERFORM api_fail(400, format('names are %s to %s characters', setting_num('names.min_length', 3), setting_num('names.max_length', 32)));
    END IF;
    IF n !~ '^[[:alpha:][:digit:] &''.,-]+$' OR n !~ '[[:alpha:]].*[[:alpha:]]' THEN
        PERFORM api_fail(400, 'use letters, digits, spaces and & '' . , - only');
    END IF;
    FOREACH bad IN ARRAY string_to_array((SELECT value FROM settings WHERE key = 'names.blocked'), ',') LOOP
        IF bad <> '' AND position(bad IN lower(n)) > 0 THEN
            PERFORM api_fail(400, 'choose another name');
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- POST /api/properties/{id}/name {name}: the owner names their business; {"name": ""} goes back to the made-up one.
-- Homes and empty lots have no business name. Once every names.cooldown_minutes.
CREATE FUNCTION property_rename(player bigint, prop bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; n text := btrim(coalesce(body->>'name', ''));
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop FOR UPDATE;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF p.owner_player_id IS DISTINCT FROM player THEN
        PERFORM api_fail(403, 'you do not own this property');
    END IF;
    IF p.category IN ('house', 'vacant') THEN
        PERFORM api_fail(400, 'homes and empty lots have no business name');
    END IF;
    IF p.named_at > now() - make_interval(mins => setting_num('names.cooldown_minutes', 10)::int) THEN
        PERFORM api_fail(429, 'you renamed it a moment ago; try again later');
    END IF;
    PERFORM set_config('openwar.naming', 'owner', true);
    IF n = '' THEN
        UPDATE properties SET name = made_up_name(id, category), named_by_owner = false, named_at = now() WHERE id = prop;
    ELSE
        UPDATE properties SET name = clean_business_name(n), named_by_owner = true, named_at = now() WHERE id = prop;
    END IF;
    PERFORM set_config('openwar.naming', '', true);
    RETURN jsonb_build_object('ok', true);
END $$;

-- property_request (021) with the rename added.
ALTER FUNCTION property_request(bigint, bigint, text, text, jsonb) RENAME TO property_request_021;
CREATE FUNCTION property_request(player bigint, prop bigint, method text, action text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF action = 'name' THEN
        IF player = 0 THEN
            PERFORM api_fail(401, 'sign in first');
        END IF;
        IF method <> 'POST' THEN
            PERFORM api_fail(405, 'method not allowed');
        END IF;
        RETURN property_rename(player, prop, body);
    END IF;
    RETURN property_request_021(player, prop, method, action, body);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('name_word', 'made_up_name', 'properties_name_guard', 'clean_business_name',
                                 'property_rename', 'property_request', 'property_request_021') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
