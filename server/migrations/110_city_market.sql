-- 110: what is on the market in the made-up city, set in the owner's editor (owner, 2026-12-18: "for map editor put
-- properties for sale or just for rent, land for sale"). (108 and 109 are taken by pending anti-cheat and chat changes.)
--
-- * Market status per building: "for sale" (players can buy it, as every city building could until now), "for rent
--   only" (players can rent a flat in it, the rental system of migration 018, but nobody can buy it) or "not
--   available" (neither bought nor rented: migration 106's "not a property", for_sale = false). Stored as two flags on
--   properties so nothing that already reads for_sale changes meaning: for_sale false is "not available"; rent_only
--   true (with for_sale true) is "for rent only"; both as they were is "for sale". property_market(p) names it.
-- * Enforced where the owner changes hands, whoever does it (the native server's buy, the SQL API's buy, the empire
--   panel): migration 106's trigger now also refuses a rent-only building, with a clear message. A bank auction that is
--   already under way still settles (it was announced before the status changed). Renting (rent_home, the offer card)
--   refuses a building that is not available. The status applies to a building that is free: setting it on one that a
--   player owns never takes it from them, it only decides what happens once it is free again.
-- * A price per building (properties.price_override): what a free building costs instead of the usual rules
--   (property_value: size, kind, condition, upgrades, neighbours, the city's price factor). It is kept between
--   market.price_min_share and market.price_max_share of the usual price when it is read, so it can never go below what
--   selling it back pays (economy.sell_back_ratio: buying cheap and selling at once would print money), and once
--   somebody owns it the usual rules value it again (repairs, upgrades, net worth, selling).
-- * Land for sale: plots (category 'land', "Land plot") drawn or put down in the editor like a building, with the
--   building size limits (city.min_building_m2 .. city.max_building_m2), inside the city, not on a building, a road (a
--   footpath included) or water. A plot is priced by its area: land.price_per_m2 times the city's price factor and the
--   neighbourhood, nothing for floors or condition. It can be for sale or not available, not rented (nobody lives on
--   it). Owning one makes it a property like any other (the owner's list, net worth, a little influence, taxes; no
--   utilities, nothing standing on it). There is no upgrade for an empty plot; what can be built on it is a business
--   from the empire panel: the kinds that open on vacant land (an auto salvage yard, a chop shop, a backroom still) open
--   on a plot too.
-- * On the map: building tiles carry 's' ('r' for rent only, 'n' not available, for a free building), plots draw as
--   empty lots (client/src/map.ts) and the key says which is which. GET /api/places/city/market/<id> gives a building's
--   status, its price and its rent, for the property card.
-- * The editor (107): building.add / building.update take market ('sale', 'rent', 'none') and price (dollars; 0 or
--   null: the usual rules); land.add puts a plot down; market.bulk sets the status of many buildings at once (a list of
--   ids, or every building whose centre is in a drawn outline, at most market.bulk_max). Each is one change in the
--   editor's history, in the admin audit, and undone and redone like any other.
--
-- Safe on the live database (106 and 107 applied, the city loaded, players in it): new columns with defaults (no
-- table rewrite), nothing about owners is written, every statement can run twice.

INSERT INTO settings (key, value) VALUES
    ('market.price_min_share', '0.75'),   -- a set price is at least this share of the usual price (never below economy.sell_back_ratio)
    ('market.price_max_share', '10'),     -- and at most this many times it
    ('market.bulk_max', '500'),           -- buildings one bulk change may set
    ('land.price_per_m2', '150')          -- a plot's price per square metre, before the city's price factor, the neighbourhood and economy.price_scale
ON CONFLICT (key) DO NOTHING;

ALTER TABLE properties ADD COLUMN IF NOT EXISTS rent_only boolean NOT NULL DEFAULT false;
ALTER TABLE properties ADD COLUMN IF NOT EXISTS price_override bigint;
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'properties_price_override_check') THEN
        -- (NOT VALID: no scan of the whole table; every row written from now on is checked, and the column is new)
        ALTER TABLE properties ADD CONSTRAINT properties_price_override_check CHECK (price_override IS NULL OR price_override > 0) NOT VALID;
    END IF;
END $$;

INSERT INTO categories (code, label, price_per_m2, income_per_m2, expense_ratio, min_level, storage_per_m2, influence)
VALUES ('land', 'Land plot', 150, 0, 0, 2, 0, 0.5)
ON CONFLICT (code) DO NOTHING;

-- what can be built on a plot: the empire's businesses that open on vacant land
UPDATE business_types SET property_categories = property_categories || ARRAY['land']
WHERE 'vacant' = ANY (property_categories) AND NOT 'land' = ANY (property_categories);

CREATE OR REPLACE FUNCTION property_market(p properties) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN NOT p.for_sale THEN 'none' WHEN p.rent_only THEN 'rent' ELSE 'sale' END
$$;

-- A set price, kept within its shares of the usual price `base` (see the top).
CREATE OR REPLACE FUNCTION market_set_price(base bigint, wanted bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('economy.max_price', 500000000)::bigint,
        greatest(ceil(base * greatest(setting_num('market.price_min_share', 0.75), setting_num('economy.sell_back_ratio', 0.7)))::bigint,
                 least(floor(base * setting_num('market.price_max_share', 10))::bigint, wanted)))
$$;

-- What a property is worth (and what it costs to buy): migration 080's rules, a plot priced by its area, and a free
-- building's set price.
CREATE OR REPLACE FUNCTION property_value(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p.price_override IS NOT NULL AND p.owner_player_id IS NULL AND p.owner_family_id IS NULL
                THEN market_set_price(v.base, p.price_override) ELSE v.base END
    FROM (SELECT least(
              setting_num('economy.max_price', 500000000),
              greatest(100.0,
                  CASE WHEN p.category = 'land'
                       THEN p.area_m2 * setting_num('land.price_per_m2', 150) * r.price_factor * property_demand(p)
                            * (1.0 + 0.25 * p.upgrade_level)
                       ELSE property_floor_area(p) * c.price_per_m2 * r.price_factor * property_demand(p)
                            * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level) END
                  * setting_num('economy.price_scale', 1)))::bigint AS base
          FROM categories c, regions r
          WHERE c.code = p.category AND r.id = p.region_id) v
$$;

-- The price the map shows (011: without the neighbourhood, which is slow to count for every building), the same way.
CREATE OR REPLACE FUNCTION property_list_value(p properties) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN p.price_override IS NOT NULL AND p.owner_player_id IS NULL AND p.owner_family_id IS NULL
                THEN market_set_price(v.base, p.price_override) ELSE v.base END
    FROM (SELECT least(
              setting_num('economy.max_price', 500000000),
              greatest(1000.0,
                  CASE WHEN p.category = 'land'
                       THEN p.area_m2 * setting_num('land.price_per_m2', 150) * r.price_factor * (1.0 + 0.25 * p.upgrade_level)
                       ELSE property_floor_area(p) * c.price_per_m2 * r.price_factor
                            * (0.5 + 0.5 * p.condition / 100.0) * (1.0 + 0.25 * p.upgrade_level) END))::bigint AS base
          FROM categories c, regions r
          WHERE c.code = p.category AND r.id = p.region_id) v
$$;

-- Bills (021) as before, except that an empty plot uses no water or power.
CREATE OR REPLACE FUNCTION property_bill_lines(p properties) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH v AS (
        SELECT property_value(p)::double precision AS value, property_floor_area(p) AS floor,
               property_floor_area(p) * c.income_per_m2 * (1.0 + 0.2 * p.upgrade_level) * (p.condition / 100.0)
                   * setting_num('economy.income_multiplier', 1.0) AS gross,
               CASE WHEN p.category = 'land' THEN 0.0 WHEN p.category IN ('house', 'apartment') THEN 0.7 ELSE 1.0 END AS occupancy
        FROM categories c WHERE c.code = p.category)
    SELECT jsonb_build_object(
        'tax', round((v.value * setting_num('bills.tax_per_day', 0.002) / 24)::numeric, 2),
        'utilities', round((v.floor * setting_num('bills.utilities_m2_hour', 0.15) * v.occupancy)::numeric, 2),
        'maintenance', round((v.gross * (setting_num('bills.maintenance_share', 0.03)
                              + 0.01 * greatest(0, (80 - p.condition) / 10.0)))::numeric, 2),
        'insurance', round((CASE WHEN p.insured THEN v.value * setting_num('bills.insurance_per_day', 0.001) / 24 ELSE 0 END)::numeric, 2),
        'fees', round((CASE WHEN p.levels > 4 THEN v.floor * setting_num('bills.fees_m2_hour', 0.05) ELSE 0 END)::numeric, 2))
    FROM v
$$;

-- 106's guard, for every way a free property gets an owner: not available, or for rent only, is refused. (A bank
-- auction already running settles: its bidders were promised it before the status changed.)
CREATE OR REPLACE FUNCTION properties_for_sale_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.owner_player_id IS NOT NULL AND OLD.owner_player_id IS NULL AND (NOT NEW.for_sale OR NEW.rent_only)
       AND NOT EXISTS (SELECT 1 FROM property_auctions a WHERE a.property_id = NEW.id AND a.status = 'open'
                       AND a.high_bidder = NEW.owner_player_id) THEN
        PERFORM api_fail(409, CASE WHEN NOT NEW.for_sale THEN 'this building is not for sale'
                                   ELSE 'this building is for rent only: it cannot be bought, but you can rent a flat in it' END);
    END IF;
    RETURN NEW;
END $$;

-- An empty plot has nothing to upgrade (both servers' upgrade raise upgrade_level; this refuses it for a plot).
CREATE OR REPLACE FUNCTION properties_land_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.category = 'land' AND NEW.upgrade_level > OLD.upgrade_level THEN
        PERFORM api_fail(409, 'an empty plot has nothing to upgrade: open a business on it from your empire (a salvage yard, a chop shop, a still)');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS properties_land_guard ON properties;
CREATE TRIGGER properties_land_guard BEFORE UPDATE OF upgrade_level ON properties
    FOR EACH ROW EXECUTE FUNCTION properties_land_guard();

-- Renting (018) as before, but not in a building that is not available (whoever lives there already stays).
CREATE OR REPLACE FUNCTION rent_home(player bigint, prop bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; t rent_tiers%ROWTYPE; want text; lvl integer; have bigint;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF NOT p.for_sale THEN
        PERFORM api_fail(409, 'this building is not available to rent');
    END IF;
    want := rent_tier(p);
    IF want IS NULL THEN
        PERFORM api_fail(409, 'there are no flats to rent here: homes are houses and small apartment buildings');
    END IF;
    IF NOT guest_can(player, 'rent_starter') THEN
        PERFORM api_fail(403, guest_message('rent_starter'));
    END IF;
    SELECT * INTO t FROM rent_tiers WHERE rent_tiers.tier = want;
    SELECT pl.level, pl.cash INTO lvl, have FROM players pl WHERE pl.id = player FOR UPDATE;
    IF lvl < t.min_level OR have < t.min_cash THEN
        PERFORM api_fail(403, lower(t.label) || ' flats unlock at level ' || t.min_level
            || CASE WHEN t.min_cash > 0 THEN ' with $' || to_char(t.min_cash, 'FM999,999,999') ELSE '' END);
    END IF;
    IF EXISTS (SELECT 1 FROM rentals WHERE player_id = player AND property_id = prop AND ended_at IS NULL) THEN
        PERFORM api_fail(409, 'you already live here');
    END IF;
    -- the old lease: settle what is owed first, then end it
    PERFORM run_rent_for(player);
    UPDATE rentals SET ended_at = now(), end_reason = 'moved' WHERE player_id = player AND ended_at IS NULL;
    INSERT INTO rentals (player_id, property_id, tier, rent_per_hour) VALUES (player, prop, t.tier, t.rent_per_hour);
    UPDATE players SET home_property_id = prop WHERE id = player;
END $$;

-- The offer card (018): no flat to rent in a building that is not available (unless it is already your home); the
-- building's market status too.
CREATE OR REPLACE FUNCTION place_offer(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p properties%ROWTYPE; t rent_tiers%ROWTYPE; lvl integer; have bigint; home bigint; rent jsonb;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    SELECT pl.level, pl.cash, pl.home_property_id INTO lvl, have, home FROM players pl WHERE pl.id = player;
    IF p.for_sale OR home = prop THEN
        SELECT * INTO t FROM rent_tiers WHERE tier = rent_tier(p);
    END IF;
    IF t.tier IS NOT NULL THEN
        rent := jsonb_build_object('tier', t.tier, 'label', t.label, 'rentPerHour', t.rent_per_hour,
            'home', home = prop,
            'blocked', CASE WHEN home = prop THEN 'you live here'
                            WHEN lvl < t.min_level OR have < t.min_cash
                            THEN 'unlocks at level ' || t.min_level
                                 || CASE WHEN t.min_cash > 0 THEN ' with $' || to_char(t.min_cash, 'FM999,999,999') ELSE '' END
                       END);
    END IF;
    RETURN jsonb_build_object('id', prop, 'rent', rent, 'job', job_offer(player, prop), 'market', property_market(p));
END $$;

-- Building tiles (106) carry the market status of a free building: 's' 'r' (for rent only) or 'n' (not available);
-- neither is buyable on the page (its level is out of reach). A plot is category 'land'.
CREATE OR REPLACE FUNCTION map_buildings_shared(b double precision[], zoom bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH q AS (SELECT p.id, p.footprint, p.category, p.owner_player_id, p.area_m2, p.condition, p.utilities_off, p.lien,
                      property_list_value(p) AS value, CASE WHEN p.for_sale AND NOT p.rent_only THEN c.min_level ELSE 999 END AS min_level,
                      CASE WHEN p.owner_player_id IS NOT NULL OR p.owner_family_id IS NOT NULL THEN NULL
                           WHEN NOT p.for_sale THEN 'n' WHEN p.rent_only THEN 'r' END AS mk
               FROM properties p JOIN categories c ON c.code = p.category
               WHERE p.footprint && ST_MakeEnvelope(b[1], b[2], b[3], b[4], 4326)
               ORDER BY p.area_m2 DESC LIMIT 6000)
    SELECT jsonb_build_object('truncated', (SELECT count(*) FROM q) >= 6000, 'extent', 4096,
        'buildings', coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'c', s.category, 'o', s.owner_player_id,
            'm', false, 'n', NULL, 'v', s.value, 'l', s.min_level, 'k', s.condition,
            'x', CASE WHEN s.lien THEN 'lien' WHEN s.utilities_off THEN 'off' END,
            'rings', map_rings(s.geom, b[1], b[2], b[3], b[4]))
            || CASE WHEN s.mk IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('s', s.mk) END ORDER BY s.area_m2 DESC), '[]'))
    FROM (SELECT q.*, d.geom FROM q, ST_Dump(ST_SimplifyPreserveTopology(q.footprint, api_tolerance(zoom))) d) s
$$;

-- A property's market as the property card shows it: status, the price if it can be bought now, the rent if a flat
-- can be rented in it. GET /api/places/city/market/<id>, open to everyone (like the property itself).
CREATE OR REPLACE FUNCTION city_market_info(player bigint, prop bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE p properties%ROWTYPE; t rent_tiers%ROWTYPE; free boolean;
BEGIN
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN PERFORM api_fail(404, 'no such property'); END IF;
    free := p.owner_player_id IS NULL AND p.owner_family_id IS NULL;
    IF p.for_sale THEN SELECT * INTO t FROM rent_tiers WHERE tier = rent_tier(p); END IF;
    RETURN jsonb_build_object('id', p.id, 'market', property_market(p), 'land', p.category = 'land', 'free', free,
        'mine', player > 0 AND p.owner_player_id = player, 'm2', round(p.area_m2),
        'price', CASE WHEN free AND property_market(p) = 'sale' THEN property_value(p) END,
        'priceSet', p.price_override IS NOT NULL,
        'rent', CASE WHEN t.tier IS NOT NULL THEN jsonb_build_object('tier', t.tier, 'label', t.label, 'perHour', t.rent_per_hour,
            'minLevel', t.min_level, 'minCash', t.min_cash) END);
END $$;

-- ---- the editor (107)

-- Row images carry the two new columns (undo and redo put them back).
CREATE OR REPLACE FUNCTION city_columns(t text) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE t
        WHEN 'roads' THEN ARRAY['name', 'kind', 'geom', 'oneway']
        WHEN 'areas' THEN ARRAY['kind', 'name', 'geom', 'area_m2']
        WHEN 'properties' THEN ARRAY['osm_type', 'osm_id', 'region_id', 'category', 'street', 'housenumber', 'footprint', 'centroid', 'area_m2', 'levels',
                                     'block_key', 'hood_key', 'district_key', 'for_sale', 'rent_only', 'price_override']
        WHEN 'venues' THEN ARRAY['kind', 'property_id', 'name', 'place', 'tile']
        WHEN 'city_pois' THEN ARRAY['kind', 'name', 'geom', 'data']
        WHEN 'city_districts' THEN ARRAY['name', 'kind', 'geom']
        WHEN 'places' THEN ARRAY['name', 'kind', 'location']
        WHEN 'world_places' THEN ARRAY['lon', 'lat'] END
$$;

-- 107's city_put, except that an update writes only the columns the image has: changes recorded before this migration
-- have no rent_only or price_override, and undoing one of them leaves those as they are.
CREATE OR REPLACE FUNCTION city_put(t text, id bigint, want jsonb) RETURNS void
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE cols text[] := city_columns(t); held text; sets text;
BEGIN
    IF want IS NULL THEN
        IF t = 'properties' THEN
            held := city_property_held(id);
            IF held IS NOT NULL THEN PERFORM api_fail(409, 'that building cannot be removed: ' || held); END IF;
            DELETE FROM venues WHERE property_id = id;
            DELETE FROM jobs WHERE property_id = id;
            UPDATE trips SET to_property_id = NULL WHERE to_property_id = id;
            UPDATE players SET home_property_id = NULL WHERE home_property_id = id;
            DELETE FROM rentals WHERE property_id = id;
            DELETE FROM property_decor WHERE property_id = id;
        ELSIF t = 'venues' THEN
            held := city_venue_held(id);
            IF held IS NOT NULL THEN PERFORM api_fail(409, 'that place cannot be removed: ' || held); END IF;
        END IF;
        EXECUTE format('DELETE FROM %I WHERE id = $1', t) USING id;
        RETURN;
    END IF;
    IF city_row(t, id) IS NULL THEN
        -- (only the columns the image has: a new row gets the table's defaults for the rest)
        SELECT string_agg(format('%I', a.attname), ', ') INTO sets FROM pg_attribute a
        WHERE a.attrelid = t::regclass AND a.attnum > 0 AND NOT a.attisdropped AND want ? a.attname;
        EXECUTE format('INSERT INTO %I (%s) SELECT %s FROM jsonb_populate_record(NULL::%I, $1)', t, sets, sets, t) USING want;
    ELSE
        SELECT string_agg(format('%I = r.%I', c, c), ', ') INTO sets FROM unnest(cols) c WHERE want ? c;
        IF sets IS NOT NULL THEN
            EXECUTE format('UPDATE %I x SET %s FROM jsonb_populate_record(NULL::%I, $1) r WHERE x.id = $2', t, sets, t) USING want, id;
        END IF;
    END IF;
END $$;

-- The editor's features (107), with each building's market status, set price and whether a flat can be rented in it;
-- 'land' is not one of the building kinds (plots have their own tool).
CREATE OR REPLACE FUNCTION city_features(body jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE b geometry; w double precision; s double precision; e double precision; n double precision;
BEGIN
    BEGIN
        w := (body->'bbox'->>0)::double precision; s := (body->'bbox'->>1)::double precision;
        e := (body->'bbox'->>2)::double precision; n := (body->'bbox'->>3)::double precision;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'bbox is [west, south, east, north]');
    END;
    IF w IS NULL OR e - w <= 0 OR n - s <= 0 OR e - w > 0.03 OR n - s > 0.03 THEN
        PERFORM api_fail(400, 'zoom in to edit (a box at most 0.03° across)');
    END IF;
    b := ST_MakeEnvelope(w, s, e, n, 4326);
    RETURN jsonb_build_object(
        'roads', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'name', r.name, 'oneway', r.oneway,
            'pts', jsonb_path_query_array(ST_AsGeoJSON(r.geom, 7)::jsonb -> 'coordinates', '$[*][*]'))), '[]')
            FROM roads r WHERE r.region_id = city_region() AND r.geom && b),
        'areas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', a.kind, 'name', a.name, 'm2', round(a.area_m2),
            'rings', (SELECT jsonb_agg(jsonb_path_query_array(rr, '$[*][*]')) FROM jsonb_array_elements(ST_AsGeoJSON(ST_GeometryN(a.geom, 1), 7)::jsonb -> 'coordinates') rr))
            ORDER BY a.area_m2 DESC), '[]')
            FROM areas a WHERE a.region_id = city_region() AND a.geom && b AND a.area_m2 < setting_num('city.max_area_m2', 1500000) * 4),
        'buildings', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'category', p.category, 'levels', p.levels, 'forSale', p.for_sale,
            'market', property_market(p), 'price', p.price_override, 'rentable', rent_tier(p) IS NOT NULL,
            'street', p.street, 'number', p.housenumber, 'owned', p.owner_player_id IS NOT NULL, 'held', city_property_held(p.id),
            'm2', round(p.area_m2),
            'ring', jsonb_path_query_array(ST_AsGeoJSON(ST_ExteriorRing(ST_GeometryN(p.footprint, 1)), 7)::jsonb -> 'coordinates', '$[*][*]'))), '[]')
            FROM properties p WHERE p.region_id = city_region() AND p.footprint && b),
        'places', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'kind', v.kind, 'name', v.name, 'building', v.property_id,
            'lon', ST_X(v.place), 'lat', ST_Y(v.place), 'held', city_venue_held(v.id))), '[]')
            FROM venues v JOIN properties p ON p.id = v.property_id WHERE p.region_id = city_region() AND v.place && b),
        'pois', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'name', q.name, 'lon', ST_X(q.geom), 'lat', ST_Y(q.geom), 'data', q.data)), '[]')
            FROM city_pois q WHERE q.geom && b),
        'districts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'kind', d.kind,
            'rings', (SELECT jsonb_agg(jsonb_path_query_array(rr, '$[*][*]')) FROM jsonb_array_elements(ST_AsGeoJSON(ST_GeometryN(d.geom, 1), 7)::jsonb -> 'coordinates') rr))), '[]')
            FROM city_districts d WHERE d.geom && b),
        'kinds', jsonb_build_object(
            'roads', jsonb_build_array('motorway', 'primary', 'secondary', 'tertiary', 'residential', 'service', 'pedestrian', 'living_street', 'unclassified'),
            'areas', jsonb_build_array('park', 'water', 'pedestrian', 'parking', 'grass', 'wood', 'sand', 'cemetery', 'residential', 'commercial', 'retail', 'industrial'),
            'buildings', (SELECT jsonb_agg(code ORDER BY min_level, code) FROM categories WHERE code <> 'land'),
            'places', (SELECT jsonb_agg(jsonb_build_object('code', code, 'label', label, 'colour', colour) ORDER BY ord) FROM venue_kinds)),
        'market', jsonb_build_object('bulkMax', setting_num('market.bulk_max', 500), 'landPerM2', setting_num('land.price_per_m2', 150),
            'minM2', setting_num('city.min_building_m2', 12), 'maxM2', setting_num('city.max_building_m2', 40000),
            'minShare', greatest(setting_num('market.price_min_share', 0.75), setting_num('economy.sell_back_ratio', 0.7)),
            'maxShare', setting_num('market.price_max_share', 10)));
END $$;

-- Market status for many buildings at once: {op: 'market.bulk', market, ids: [...]} or {..., rings: [[lon, lat, ...]]}
-- (every building whose centre is inside). For rent, only buildings a flat can be rented in change; the rest are
-- counted as skipped. Owners keep their buildings: the status is what happens once one is free. One change.
CREATE OR REPLACE FUNCTION city_market_bulk(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE
    mk text := body->>'market'; r integer := city_region(); maxn integer := setting_num('market.bulk_max', 500)::integer;
    ids bigint[]; g geometry; p properties%ROWTYPE; changes jsonb := '[]'; n integer := 0; skipped integer := 0; summary text;
BEGIN
    PERFORM city_rate(player);
    IF mk IS NULL OR mk NOT IN ('sale', 'rent', 'none') THEN PERFORM api_fail(400, 'market is sale, rent or none'); END IF;
    IF body ? 'ids' THEN
        IF jsonb_typeof(body->'ids') <> 'array' THEN PERFORM api_fail(400, 'ids is a list of building ids'); END IF;
        IF jsonb_array_length(body->'ids') > maxn THEN PERFORM api_fail(400, 'too many buildings at once (at most ' || maxn || ')'); END IF;
        SELECT array_agg(DISTINCT x::bigint) INTO ids FROM jsonb_array_elements_text(body->'ids') x;
    ELSIF body ? 'rings' THEN
        g := city_shape_ok(body->'rings', 4, setting_num('city.max_area_m2', 1500000));
        SELECT array_agg(q.id) INTO ids FROM (SELECT x.id FROM properties x WHERE x.region_id = r AND x.centroid && g
                                              AND ST_Intersects(g, x.centroid) LIMIT maxn + 1) q;
    ELSE
        PERFORM api_fail(400, 'pick buildings (ids) or draw an outline (rings)');
    END IF;
    IF coalesce(cardinality(ids), 0) = 0 THEN PERFORM api_fail(409, 'there are no buildings there'); END IF;
    IF cardinality(ids) > maxn THEN PERFORM api_fail(400, 'too many buildings at once (at most ' || maxn || '): draw a smaller outline'); END IF;
    FOR p IN SELECT * FROM properties x WHERE x.id = ANY (ids) AND x.region_id = r ORDER BY x.id FOR UPDATE LOOP
        IF mk = 'rent' AND rent_tier(p) IS NULL THEN skipped := skipped + 1; CONTINUE; END IF;
        IF property_market(p) = mk THEN CONTINUE; END IF;
        UPDATE properties SET for_sale = (mk <> 'none'), rent_only = (mk = 'rent') WHERE properties.id = p.id;
        changes := changes || jsonb_build_array(jsonb_build_object('t', 'properties', 'b', to_jsonb(p), 'a', city_row('properties', p.id)));
        n := n + 1;
    END LOOP;
    IF n = 0 THEN
        PERFORM api_fail(409, CASE WHEN skipped > 0 THEN 'none of them can be rented: only homes (houses and apartment buildings up to 4 floors) have flats'
                                   ELSE 'they are all like that already' END);
    END IF;
    summary := 'set ' || n || ' building' || CASE WHEN n = 1 THEN '' ELSE 's' END || ' '
        || CASE mk WHEN 'sale' THEN 'for sale' WHEN 'rent' THEN 'for rent only' ELSE 'not available' END
        || CASE WHEN skipped > 0 THEN ' (' || skipped || ' skipped: no flats to rent)' ELSE '' END;
    RETURN city_commit(player, 'market.bulk', summary, changes) || jsonb_build_object('changed', n, 'skipped', skipped);
END $$;

-- 107's city_edit stays as it is (city_edit_107); this one in front of it adds the market to building.add and
-- building.update ({market, price}), land.add (a plot) and market.bulk. The status and price are written after 107 has
-- made its change, in the same transaction, and the change's "after" image is taken again, so the one change in the
-- history (and its undo and redo) has them.
DO $$
BEGIN
    IF to_regprocedure('city_edit_107(bigint, jsonb)') IS NULL THEN
        ALTER FUNCTION city_edit(bigint, jsonb) RENAME TO city_edit_107;
    END IF;
END $$;

CREATE OR REPLACE FUNCTION city_edit(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
#variable_conflict use_variable
DECLARE
    op text := body->>'op'; mk text := body->>'market'; has_price boolean := body ? 'price'; pr bigint; r integer := city_region();
    before properties%ROWTYPE; p properties%ROWTYPE; land boolean; g geometry; res jsonb; eid bigint; pid bigint; extra text := '';
BEGIN
    IF op = 'market.bulk' THEN RETURN city_market_bulk(player, body); END IF;
    IF op = 'land.add' THEN
        body := body || jsonb_build_object('op', 'building.add', 'category', 'land');
        op := 'building.add';
    END IF;
    IF op IS NULL OR op NOT IN ('building.add', 'building.update') THEN RETURN city_edit_107(player, body); END IF;

    IF mk IS NOT NULL AND mk NOT IN ('sale', 'rent', 'none') THEN PERFORM api_fail(400, 'market is sale, rent or none'); END IF;
    IF has_price THEN
        IF jsonb_typeof(body->'price') NOT IN ('number', 'null') THEN PERFORM api_fail(400, 'a price is a number of dollars'); END IF;
        pr := CASE WHEN jsonb_typeof(body->'price') = 'number' THEN round((body->>'price')::numeric)::bigint END;
        IF pr IS NOT NULL AND pr <= 0 THEN pr := NULL; END IF;     -- 0: back to the usual rules
        IF pr > setting_num('economy.max_price', 500000000) THEN
            PERFORM api_fail(400, 'too dear (at most $' || to_char(setting_num('economy.max_price', 500000000), 'FM999,999,999,999') || ')');
        END IF;
    END IF;

    -- plots and buildings do not turn into each other (their checks differ); a plot has one level and is never rented
    IF op = 'building.update' THEN
        SELECT * INTO before FROM properties x WHERE x.id = (body->>'id')::bigint AND x.region_id = r;
        land := before.category = 'land';
        IF before.id IS NOT NULL AND body ? 'category' AND (body->>'category' = 'land') IS DISTINCT FROM land THEN
            PERFORM api_fail(409, 'a land plot and a building cannot turn into each other: remove one and draw the other');
        END IF;
    ELSE
        land := body->>'category' = 'land';
    END IF;
    IF coalesce(land, false) THEN
        body := body || '{"levels": 1}';
        IF mk = 'rent' THEN PERFORM api_fail(409, 'land cannot be rented: a plot is for sale or not available'); END IF;
        IF body ? 'ring' THEN
            g := city_shape_ok(body->'ring', setting_num('city.min_building_m2', 12), setting_num('city.max_building_m2', 40000));
            -- (107 keeps buildings off other buildings and roads other than footpaths; a plot keeps off footpaths and water too)
            IF EXISTS (SELECT 1 FROM roads o WHERE o.region_id = r AND o.geom && g AND ST_Intersects(o.geom, g)) THEN
                PERFORM api_fail(409, 'that is on a road');
            END IF;
            IF EXISTS (SELECT 1 FROM areas o WHERE o.region_id = r AND o.kind = 'water' AND o.geom && g
                       AND ST_Area(ST_Intersection(o.geom, g)::geography) > 0.5) THEN
                PERFORM api_fail(409, 'that is in the water');
            END IF;
        END IF;
    END IF;

    -- 107 writes for_sale from forSale and refuses "not a property" on a held building; with a market here the status is
    -- written below instead, for a held building too (it only decides what happens once the building is free)
    IF mk IS NOT NULL THEN
        body := body - 'forSale';
        IF op = 'building.add' THEN body := body || jsonb_build_object('forSale', mk <> 'none'); END IF;
    END IF;
    res := city_edit_107(player, body - 'market' - 'price');
    eid := (res->>'edit')::bigint;
    pid := (res->'changes'->0->>'id')::bigint;
    IF mk IS NOT NULL OR has_price THEN
        UPDATE properties x SET for_sale = CASE WHEN mk IS NULL THEN x.for_sale ELSE mk <> 'none' END,
                                rent_only = CASE WHEN mk IS NULL THEN x.rent_only ELSE mk = 'rent' END,
                                price_override = CASE WHEN has_price THEN pr ELSE x.price_override END
        WHERE x.id = pid RETURNING * INTO p;
        IF p.rent_only AND rent_tier(p) IS NULL THEN
            PERFORM api_fail(409, 'only homes can be rented (houses and apartment buildings up to 4 floors, at least 25 m²): set it for sale or not available');
        END IF;
        extra := CASE WHEN mk IS NULL THEN '' ELSE ', ' || CASE mk WHEN 'sale' THEN 'for sale' WHEN 'rent' THEN 'for rent only' ELSE 'not available' END END
              || CASE WHEN NOT has_price THEN '' WHEN pr IS NULL THEN ', usual price' ELSE ', price $' || to_char(pr, 'FM999,999,999,999') END
              || CASE WHEN mk IS NOT NULL AND (p.owner_player_id IS NOT NULL OR p.owner_family_id IS NOT NULL) THEN ' (once it is free)' ELSE '' END;
        UPDATE city_edits SET changes = jsonb_set(changes, '{0,a}', city_row('properties', pid)), summary = summary || extra WHERE id = eid;
        UPDATE admin_audit SET target = target || extra WHERE admin_id = player AND action = 'map.' || op AND detail->>'edit' = eid::text;
        res := res || jsonb_build_object('summary', (res->>'summary') || extra);
    ELSE
        SELECT * INTO p FROM properties x WHERE x.id = pid;
    END IF;
    RETURN res || jsonb_build_object('market', property_market(p), 'price', p.price_override);
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range OR invalid_parameter_value THEN
    PERFORM api_fail(400, 'that change is not well formed');
    RETURN NULL;
END $$;

-- 107's door, with the market of a property open to everyone (the property card asks it).
CREATE OR REPLACE FUNCTION city_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path = '/api/places/city/world' AND method = 'GET' THEN
        RETURN city_world() || jsonb_build_object('editor', player > 0 AND coalesce(staff_can(player, 'map.edit'), false));
    END IF;
    IF path ~ '^/api/places/city/market/[0-9]{1,18}$' AND method = 'GET' THEN
        RETURN city_market_info(player, substring(path FROM '[0-9]+$')::bigint);
    END IF;
    IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
    PERFORM city_need_editor(player);
    CASE path
        WHEN '/api/places/city/features' THEN RETURN city_features(body);
        WHEN '/api/places/city/edit' THEN RETURN city_edit(player, body);
        WHEN '/api/places/city/undo' THEN RETURN city_undo(player, false);
        WHEN '/api/places/city/redo' THEN RETURN city_undo(player, true);
        WHEN '/api/places/city/history' THEN
            RETURN jsonb_build_object('edits', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'at', at, 'op', op, 'summary', summary,
                'undone', undone_at IS NOT NULL) ORDER BY id DESC), '[]') FROM (SELECT * FROM city_edits WHERE player_id = player ORDER BY id DESC LIMIT 30) x),
                'undo', EXISTS (SELECT 1 FROM city_edits WHERE player_id = player AND undone_at IS NULL),
                'redo', EXISTS (SELECT 1 FROM city_edits WHERE player_id = player AND undone_at IS NOT NULL));
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

REVOKE EXECUTE ON FUNCTION property_market(properties), market_set_price(bigint, bigint), properties_land_guard(),
    city_market_info(bigint, bigint), city_market_bulk(bigint, jsonb), city_edit(bigint, jsonb), city_edit_107(bigint, jsonb),
    city_put(text, bigint, jsonb), city_features(jsonb), city_request(bigint, text, text, jsonb) FROM PUBLIC;
