-- 091: clothes to find (owner, 2026-12-17: "add different npcs and allow user to find different clothing", with the
-- Outfit Studio 8 wardrobe pack in client/art/outfit8). The wardrobe's hats, tops, trousers and shoes are things in
-- the game: four kinds (wd_hat, wd_top, wd_legs, wd_shoes), worn in the head, body, legs and feet places like a cap
-- or a hoodie, each found piece saying which of the wardrobe's items it is in its meta ({"w": "top-0-night-shift"}).
-- inv_json gives that to the page as `look`, which draws the player in what they wear.
-- * wardrobe_items: the 232 pieces the server can hand out (from the pack's catalog.json), each with a rarity
--   (0 common, 1 uncommon, 2 rare, 3 very rare); wardrobe_rarity says how often each turns up. Both are tables, so
--   balancing is an UPDATE, not a code change.
-- * wardrobe_stash: the chance that a stash of each kind holds a piece of clothing (rolled when a raid starts, once
--   per raid), and 'zombie' for a searched body.
-- Only the server makes these things, so a piece's look cannot be chosen by the page.

CREATE TABLE wardrobe_items (
    id     text PRIMARY KEY,
    slot   text NOT NULL CHECK (slot IN ('hat', 'top', 'legs', 'shoes')),
    name   text NOT NULL,
    style  text NOT NULL,
    rarity smallint NOT NULL CHECK (rarity BETWEEN 0 AND 3)
);
CREATE TABLE wardrobe_rarity (
    rarity smallint PRIMARY KEY CHECK (rarity BETWEEN 0 AND 3),
    label  text NOT NULL,
    weight integer NOT NULL CHECK (weight > 0)
);
CREATE TABLE wardrobe_stash (
    stash  text PRIMARY KEY,
    chance numeric NOT NULL CHECK (chance BETWEEN 0 AND 1)
);
ALTER TABLE wardrobe_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE wardrobe_rarity ENABLE ROW LEVEL SECURITY;
ALTER TABLE wardrobe_stash ENABLE ROW LEVEL SECURITY;

INSERT INTO wardrobe_rarity (rarity, label, weight) VALUES
    (0, 'Common', 60), (1, 'Uncommon', 25), (2, 'Rare', 10), (3, 'Very rare', 3)
ON CONFLICT (rarity) DO NOTHING;
INSERT INTO wardrobe_stash (stash, chance) VALUES
    ('locker', 0.45), ('bag', 0.4), ('cabinet', 0.35), ('car', 0.3), ('shelf', 0.25), ('desk', 0.15), ('crate', 0.12),
    ('zombie', 0.12)
ON CONFLICT (stash) DO NOTHING;

-- the four kinds: sized and pocketed like the cap, hoodie, jeans and sneakers they stand beside
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort, use, restore, hunger, thirst, health, w, h, grid_cols, grid_rows)
SELECT n.code, n.label, n.icon, k.weight_g, 1, k.equip, k.pockets, k.carry_g, n.price, k.sort, k.use, k.restore, k.hunger, k.thirst, k.health, k.w, k.h, k.grid_cols, k.grid_rows
FROM (VALUES ('wd_hat', 'Hat', 'cap', 'cap', 25), ('wd_top', 'Top', 'hoodie', 'hoodie', 55),
             ('wd_legs', 'Trousers', 'jeans', 'jeans', 50), ('wd_shoes', 'Shoes', 'shoes', 'sneakers', 55)) n(code, label, icon, base, price)
JOIN item_kinds k ON k.code = n.base
ON CONFLICT (code) DO NOTHING;

INSERT INTO wardrobe_items (id, slot, name, style, rarity) VALUES
    ('top-0-original', 'top', 'Original', 'Varsity / Bomber', 0),
    ('top-0-night-shift', 'top', 'Night shift', 'Varsity / Bomber', 0),
    ('top-0-brush-camo', 'top', 'Brush camo', 'Varsity / Bomber', 0),
    ('top-0-cherry-check', 'top', 'Cherry check', 'Varsity / Bomber', 0),
    ('top-0-sea-spray', 'top', 'Sea spray', 'Varsity / Bomber', 1),
    ('top-0-speedway', 'top', 'Speedway', 'Varsity / Bomber', 1),
    ('top-0-ash-fleck', 'top', 'Ash fleck', 'Varsity / Bomber', 2),
    ('top-0-wildflower', 'top', 'Wildflower', 'Varsity / Bomber', 3),
    ('legs-0-original', 'legs', 'Original', 'Cargos / Cuffed jeans', 0),
    ('legs-0-midnight', 'legs', 'Midnight', 'Cargos / Cuffed jeans', 0),
    ('legs-0-woodland', 'legs', 'Woodland', 'Cargos / Cuffed jeans', 0),
    ('legs-0-tattersall', 'legs', 'Tattersall', 'Cargos / Cuffed jeans', 0),
    ('legs-0-indigo', 'legs', 'Indigo', 'Cargos / Cuffed jeans', 1),
    ('legs-0-granite', 'legs', 'Granite', 'Cargos / Cuffed jeans', 1),
    ('legs-0-honeycomb', 'legs', 'Honeycomb', 'Cargos / Cuffed jeans', 2),
    ('legs-0-summer', 'legs', 'Summer', 'Cargos / Cuffed jeans', 3),
    ('top-1-original', 'top', 'Original', 'Stripe tee', 0),
    ('top-1-night-shift', 'top', 'Night shift', 'Stripe tee', 0),
    ('top-1-brush-camo', 'top', 'Brush camo', 'Stripe tee', 0),
    ('top-1-cherry-check', 'top', 'Cherry check', 'Stripe tee', 0),
    ('top-1-sea-spray', 'top', 'Sea spray', 'Stripe tee', 1),
    ('top-1-speedway', 'top', 'Speedway', 'Stripe tee', 1),
    ('top-1-ash-fleck', 'top', 'Ash fleck', 'Stripe tee', 2),
    ('top-1-wildflower', 'top', 'Wildflower', 'Stripe tee', 3),
    ('legs-1-original', 'legs', 'Original', 'Cargo shorts', 0),
    ('legs-1-midnight', 'legs', 'Midnight', 'Cargo shorts', 0),
    ('legs-1-woodland', 'legs', 'Woodland', 'Cargo shorts', 0),
    ('legs-1-tattersall', 'legs', 'Tattersall', 'Cargo shorts', 0),
    ('legs-1-indigo', 'legs', 'Indigo', 'Cargo shorts', 1),
    ('legs-1-granite', 'legs', 'Granite', 'Cargo shorts', 1),
    ('legs-1-honeycomb', 'legs', 'Honeycomb', 'Cargo shorts', 2),
    ('legs-1-summer', 'legs', 'Summer', 'Cargo shorts', 3),
    ('top-2-original', 'top', 'Original', 'Hoodie', 0),
    ('top-2-night-shift', 'top', 'Night shift', 'Hoodie', 0),
    ('top-2-brush-camo', 'top', 'Brush camo', 'Hoodie', 0),
    ('top-2-cherry-check', 'top', 'Cherry check', 'Hoodie', 0),
    ('top-2-sea-spray', 'top', 'Sea spray', 'Hoodie', 1),
    ('top-2-speedway', 'top', 'Speedway', 'Hoodie', 1),
    ('top-2-ash-fleck', 'top', 'Ash fleck', 'Hoodie', 2),
    ('top-2-wildflower', 'top', 'Wildflower', 'Hoodie', 3),
    ('legs-2-original', 'legs', 'Original', 'Track pants', 0),
    ('legs-2-midnight', 'legs', 'Midnight', 'Track pants', 0),
    ('legs-2-woodland', 'legs', 'Woodland', 'Track pants', 0),
    ('legs-2-tattersall', 'legs', 'Tattersall', 'Track pants', 0),
    ('legs-2-indigo', 'legs', 'Indigo', 'Track pants', 1),
    ('legs-2-granite', 'legs', 'Granite', 'Track pants', 1),
    ('legs-2-honeycomb', 'legs', 'Honeycomb', 'Track pants', 2),
    ('legs-2-summer', 'legs', 'Summer', 'Track pants', 3),
    ('top-3-original', 'top', 'Original', 'Flannel', 0),
    ('top-3-night-shift', 'top', 'Night shift', 'Flannel', 0),
    ('top-3-brush-camo', 'top', 'Brush camo', 'Flannel', 0),
    ('top-3-cherry-check', 'top', 'Cherry check', 'Flannel', 0),
    ('top-3-sea-spray', 'top', 'Sea spray', 'Flannel', 1),
    ('top-3-speedway', 'top', 'Speedway', 'Flannel', 1),
    ('top-3-ash-fleck', 'top', 'Ash fleck', 'Flannel', 2),
    ('top-3-wildflower', 'top', 'Wildflower', 'Flannel', 3),
    ('legs-3-original', 'legs', 'Original', 'Denim and boots', 0),
    ('legs-3-midnight', 'legs', 'Midnight', 'Denim and boots', 0),
    ('legs-3-woodland', 'legs', 'Woodland', 'Denim and boots', 0),
    ('legs-3-tattersall', 'legs', 'Tattersall', 'Denim and boots', 0),
    ('legs-3-indigo', 'legs', 'Indigo', 'Denim and boots', 1),
    ('legs-3-granite', 'legs', 'Granite', 'Denim and boots', 1),
    ('legs-3-honeycomb', 'legs', 'Honeycomb', 'Denim and boots', 2),
    ('legs-3-summer', 'legs', 'Summer', 'Denim and boots', 3),
    ('top-4-original', 'top', 'Original', 'Biker jacket', 0),
    ('top-4-night-shift', 'top', 'Night shift', 'Biker jacket', 0),
    ('top-4-brush-camo', 'top', 'Brush camo', 'Biker jacket', 0),
    ('top-4-cherry-check', 'top', 'Cherry check', 'Biker jacket', 0),
    ('top-4-sea-spray', 'top', 'Sea spray', 'Biker jacket', 1),
    ('top-4-speedway', 'top', 'Speedway', 'Biker jacket', 1),
    ('top-4-ash-fleck', 'top', 'Ash fleck', 'Biker jacket', 2),
    ('top-4-wildflower', 'top', 'Wildflower', 'Biker jacket', 3),
    ('legs-4-original', 'legs', 'Original', 'Ripped jeans', 0),
    ('legs-4-midnight', 'legs', 'Midnight', 'Ripped jeans', 0),
    ('legs-4-woodland', 'legs', 'Woodland', 'Ripped jeans', 0),
    ('legs-4-tattersall', 'legs', 'Tattersall', 'Ripped jeans', 0),
    ('legs-4-indigo', 'legs', 'Indigo', 'Ripped jeans', 1),
    ('legs-4-granite', 'legs', 'Granite', 'Ripped jeans', 1),
    ('legs-4-honeycomb', 'legs', 'Honeycomb', 'Ripped jeans', 2),
    ('legs-4-summer', 'legs', 'Summer', 'Ripped jeans', 3),
    ('top-5-original', 'top', 'Original', 'Basketball jersey', 0),
    ('top-5-night-shift', 'top', 'Night shift', 'Basketball jersey', 0),
    ('top-5-brush-camo', 'top', 'Brush camo', 'Basketball jersey', 0),
    ('top-5-cherry-check', 'top', 'Cherry check', 'Basketball jersey', 0),
    ('top-5-sea-spray', 'top', 'Sea spray', 'Basketball jersey', 1),
    ('top-5-speedway', 'top', 'Speedway', 'Basketball jersey', 1),
    ('top-5-ash-fleck', 'top', 'Ash fleck', 'Basketball jersey', 2),
    ('top-5-wildflower', 'top', 'Wildflower', 'Basketball jersey', 3),
    ('legs-5-original', 'legs', 'Original', 'Basketball shorts', 0),
    ('legs-5-midnight', 'legs', 'Midnight', 'Basketball shorts', 0),
    ('legs-5-woodland', 'legs', 'Woodland', 'Basketball shorts', 0),
    ('legs-5-tattersall', 'legs', 'Tattersall', 'Basketball shorts', 0),
    ('legs-5-indigo', 'legs', 'Indigo', 'Basketball shorts', 1),
    ('legs-5-granite', 'legs', 'Granite', 'Basketball shorts', 1),
    ('legs-5-honeycomb', 'legs', 'Honeycomb', 'Basketball shorts', 2),
    ('legs-5-summer', 'legs', 'Summer', 'Basketball shorts', 3),
    ('top-6-original', 'top', 'Original', 'Tactical vest', 0),
    ('top-6-night-shift', 'top', 'Night shift', 'Tactical vest', 0),
    ('top-6-brush-camo', 'top', 'Brush camo', 'Tactical vest', 0),
    ('top-6-cherry-check', 'top', 'Cherry check', 'Tactical vest', 0),
    ('top-6-sea-spray', 'top', 'Sea spray', 'Tactical vest', 1),
    ('top-6-speedway', 'top', 'Speedway', 'Tactical vest', 1),
    ('top-6-ash-fleck', 'top', 'Ash fleck', 'Tactical vest', 2),
    ('top-6-wildflower', 'top', 'Wildflower', 'Tactical vest', 3),
    ('legs-6-original', 'legs', 'Original', 'Field trousers', 0),
    ('legs-6-midnight', 'legs', 'Midnight', 'Field trousers', 0),
    ('legs-6-woodland', 'legs', 'Woodland', 'Field trousers', 0),
    ('legs-6-tattersall', 'legs', 'Tattersall', 'Field trousers', 0),
    ('legs-6-indigo', 'legs', 'Indigo', 'Field trousers', 1),
    ('legs-6-granite', 'legs', 'Granite', 'Field trousers', 1),
    ('legs-6-honeycomb', 'legs', 'Honeycomb', 'Field trousers', 2),
    ('legs-6-summer', 'legs', 'Summer', 'Field trousers', 3),
    ('top-7-original', 'top', 'Original', 'Work jacket', 0),
    ('top-7-night-shift', 'top', 'Night shift', 'Work jacket', 0),
    ('top-7-brush-camo', 'top', 'Brush camo', 'Work jacket', 0),
    ('top-7-cherry-check', 'top', 'Cherry check', 'Work jacket', 0),
    ('top-7-sea-spray', 'top', 'Sea spray', 'Work jacket', 1),
    ('top-7-speedway', 'top', 'Speedway', 'Work jacket', 1),
    ('top-7-ash-fleck', 'top', 'Ash fleck', 'Work jacket', 2),
    ('top-7-wildflower', 'top', 'Wildflower', 'Work jacket', 3),
    ('legs-7-original', 'legs', 'Original', 'Utility pants', 0),
    ('legs-7-midnight', 'legs', 'Midnight', 'Utility pants', 0),
    ('legs-7-woodland', 'legs', 'Woodland', 'Utility pants', 0),
    ('legs-7-tattersall', 'legs', 'Tattersall', 'Utility pants', 0),
    ('legs-7-indigo', 'legs', 'Indigo', 'Utility pants', 1),
    ('legs-7-granite', 'legs', 'Granite', 'Utility pants', 1),
    ('legs-7-honeycomb', 'legs', 'Honeycomb', 'Utility pants', 2),
    ('legs-7-summer', 'legs', 'Summer', 'Utility pants', 3),
    ('hat-1-original', 'hat', 'Original', 'Cap', 0),
    ('hat-1-jet', 'hat', 'Jet', 'Cap', 0),
    ('hat-1-clay', 'hat', 'Clay', 'Cap', 0),
    ('hat-1-wine', 'hat', 'Wine', 'Cap', 0),
    ('hat-1-amber', 'hat', 'Amber', 'Cap', 1),
    ('hat-1-ranger', 'hat', 'Ranger', 'Cap', 1),
    ('hat-1-ocean', 'hat', 'Ocean', 'Cap', 2),
    ('hat-1-cobalt', 'hat', 'Cobalt', 'Cap', 3),
    ('hat-2-original', 'hat', 'Original', 'Beanie', 0),
    ('hat-2-jet', 'hat', 'Jet', 'Beanie', 0),
    ('hat-2-clay', 'hat', 'Clay', 'Beanie', 0),
    ('hat-2-wine', 'hat', 'Wine', 'Beanie', 0),
    ('hat-2-amber', 'hat', 'Amber', 'Beanie', 1),
    ('hat-2-ranger', 'hat', 'Ranger', 'Beanie', 1),
    ('hat-2-ocean', 'hat', 'Ocean', 'Beanie', 2),
    ('hat-2-cobalt', 'hat', 'Cobalt', 'Beanie', 3),
    ('hat-3-original', 'hat', 'Original', 'Bucket', 0),
    ('hat-3-jet', 'hat', 'Jet', 'Bucket', 0),
    ('hat-3-clay', 'hat', 'Clay', 'Bucket', 0),
    ('hat-3-wine', 'hat', 'Wine', 'Bucket', 0),
    ('hat-3-amber', 'hat', 'Amber', 'Bucket', 1),
    ('hat-3-ranger', 'hat', 'Ranger', 'Bucket', 1),
    ('hat-3-ocean', 'hat', 'Ocean', 'Bucket', 2),
    ('hat-3-cobalt', 'hat', 'Cobalt', 'Bucket', 3),
    ('hat-4-original', 'hat', 'Original', 'Field helmet', 0),
    ('hat-4-jet', 'hat', 'Jet', 'Field helmet', 0),
    ('hat-4-clay', 'hat', 'Clay', 'Field helmet', 0),
    ('hat-4-wine', 'hat', 'Wine', 'Field helmet', 0),
    ('hat-4-amber', 'hat', 'Amber', 'Field helmet', 1),
    ('hat-4-ranger', 'hat', 'Ranger', 'Field helmet', 1),
    ('hat-4-ocean', 'hat', 'Ocean', 'Field helmet', 2),
    ('hat-4-cobalt', 'hat', 'Cobalt', 'Field helmet', 3),
    ('hat-5-original', 'hat', 'Original', 'Snapback', 0),
    ('hat-5-jet', 'hat', 'Jet', 'Snapback', 0),
    ('hat-5-clay', 'hat', 'Clay', 'Snapback', 0),
    ('hat-5-wine', 'hat', 'Wine', 'Snapback', 0),
    ('hat-5-amber', 'hat', 'Amber', 'Snapback', 1),
    ('hat-5-ranger', 'hat', 'Ranger', 'Snapback', 1),
    ('hat-5-ocean', 'hat', 'Ocean', 'Snapback', 2),
    ('hat-5-cobalt', 'hat', 'Cobalt', 'Snapback', 3),
    ('shoes-1-original', 'shoes', 'Original', 'Retro', 0),
    ('shoes-1-jet', 'shoes', 'Jet', 'Retro', 0),
    ('shoes-1-clay', 'shoes', 'Clay', 'Retro', 0),
    ('shoes-1-wine', 'shoes', 'Wine', 'Retro', 0),
    ('shoes-1-amber', 'shoes', 'Amber', 'Retro', 1),
    ('shoes-1-ranger', 'shoes', 'Ranger', 'Retro', 1),
    ('shoes-1-ocean', 'shoes', 'Ocean', 'Retro', 2),
    ('shoes-1-cobalt', 'shoes', 'Cobalt', 'Retro', 3),
    ('shoes-2-original', 'shoes', 'Original', 'Runners', 0),
    ('shoes-2-jet', 'shoes', 'Jet', 'Runners', 0),
    ('shoes-2-clay', 'shoes', 'Clay', 'Runners', 0),
    ('shoes-2-wine', 'shoes', 'Wine', 'Runners', 0),
    ('shoes-2-amber', 'shoes', 'Amber', 'Runners', 1),
    ('shoes-2-ranger', 'shoes', 'Ranger', 'Runners', 1),
    ('shoes-2-ocean', 'shoes', 'Ocean', 'Runners', 2),
    ('shoes-2-cobalt', 'shoes', 'Cobalt', 'Runners', 3),
    ('shoes-3-original', 'shoes', 'Original', 'High tops', 0),
    ('shoes-3-jet', 'shoes', 'Jet', 'High tops', 0),
    ('shoes-3-clay', 'shoes', 'Clay', 'High tops', 0),
    ('shoes-3-wine', 'shoes', 'Wine', 'High tops', 0),
    ('shoes-3-amber', 'shoes', 'Amber', 'High tops', 1),
    ('shoes-3-ranger', 'shoes', 'Ranger', 'High tops', 1),
    ('shoes-3-ocean', 'shoes', 'Ocean', 'High tops', 2),
    ('shoes-3-cobalt', 'shoes', 'Cobalt', 'High tops', 3),
    ('shoes-4-original', 'shoes', 'Original', 'Work boots', 0),
    ('shoes-4-jet', 'shoes', 'Jet', 'Work boots', 0),
    ('shoes-4-clay', 'shoes', 'Clay', 'Work boots', 0),
    ('shoes-4-wine', 'shoes', 'Wine', 'Work boots', 0),
    ('shoes-4-amber', 'shoes', 'Amber', 'Work boots', 1),
    ('shoes-4-ranger', 'shoes', 'Ranger', 'Work boots', 1),
    ('shoes-4-ocean', 'shoes', 'Ocean', 'Work boots', 2),
    ('shoes-4-cobalt', 'shoes', 'Cobalt', 'Work boots', 3),
    ('shoes-5-original', 'shoes', 'Original', 'Biker boots', 0),
    ('shoes-5-jet', 'shoes', 'Jet', 'Biker boots', 0),
    ('shoes-5-clay', 'shoes', 'Clay', 'Biker boots', 0),
    ('shoes-5-wine', 'shoes', 'Wine', 'Biker boots', 0),
    ('shoes-5-amber', 'shoes', 'Amber', 'Biker boots', 1),
    ('shoes-5-ranger', 'shoes', 'Ranger', 'Biker boots', 1),
    ('shoes-5-ocean', 'shoes', 'Ocean', 'Biker boots', 2),
    ('shoes-5-cobalt', 'shoes', 'Cobalt', 'Biker boots', 3),
    ('shoes-6-original', 'shoes', 'Original', 'Court shoes', 0),
    ('shoes-6-jet', 'shoes', 'Jet', 'Court shoes', 0),
    ('shoes-6-clay', 'shoes', 'Clay', 'Court shoes', 0),
    ('shoes-6-wine', 'shoes', 'Wine', 'Court shoes', 0),
    ('shoes-6-amber', 'shoes', 'Amber', 'Court shoes', 1),
    ('shoes-6-ranger', 'shoes', 'Ranger', 'Court shoes', 1),
    ('shoes-6-ocean', 'shoes', 'Ocean', 'Court shoes', 2),
    ('shoes-6-cobalt', 'shoes', 'Cobalt', 'Court shoes', 3),
    ('shoes-7-original', 'shoes', 'Original', 'Field boots', 0),
    ('shoes-7-jet', 'shoes', 'Jet', 'Field boots', 0),
    ('shoes-7-clay', 'shoes', 'Clay', 'Field boots', 0),
    ('shoes-7-wine', 'shoes', 'Wine', 'Field boots', 0),
    ('shoes-7-amber', 'shoes', 'Amber', 'Field boots', 1),
    ('shoes-7-ranger', 'shoes', 'Ranger', 'Field boots', 1),
    ('shoes-7-ocean', 'shoes', 'Ocean', 'Field boots', 2),
    ('shoes-7-cobalt', 'shoes', 'Cobalt', 'Field boots', 3),
    ('shoes-8-original', 'shoes', 'Original', 'Utility boots', 0),
    ('shoes-8-jet', 'shoes', 'Jet', 'Utility boots', 0),
    ('shoes-8-clay', 'shoes', 'Clay', 'Utility boots', 0),
    ('shoes-8-wine', 'shoes', 'Wine', 'Utility boots', 0),
    ('shoes-8-amber', 'shoes', 'Amber', 'Utility boots', 1),
    ('shoes-8-ranger', 'shoes', 'Ranger', 'Utility boots', 1),
    ('shoes-8-ocean', 'shoes', 'Ocean', 'Utility boots', 2),
    ('shoes-8-cobalt', 'shoes', 'Cobalt', 'Utility boots', 3)

ON CONFLICT (id) DO NOTHING;

-- A piece of clothing, by rarity's weight: {kind, meta} (meta has the piece's id and the raid it came from).
CREATE FUNCTION wardrobe_roll(rid bigint) RETURNS jsonb
LANGUAGE sql VOLATILE AS $$
    SELECT jsonb_build_object('kind', 'wd_' || w.slot, 'meta', jsonb_build_object('raid', rid, 'w', w.id))
    FROM wardrobe_items w JOIN wardrobe_rarity r ON r.rarity = w.rarity
    ORDER BY -ln(greatest(random(), 1e-9)) / r.weight LIMIT 1
$$;

-- Puts a piece of clothing in a raid's container (the next free place), by the stash kind's chance.
CREATE FUNCTION wardrobe_stash_drop(inv bigint, stash text, rid bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE c numeric := (SELECT s.chance FROM wardrobe_stash s WHERE s.stash = wardrobe_stash_drop.stash); at integer; p jsonb;
BEGIN
    IF c IS NULL OR random() >= c THEN RETURN false; END IF;
    SELECT coalesce(max(i.slot) + 1, 0) INTO at FROM inv_items i WHERE i.inventory_id = inv;
    IF at >= (SELECT v.slots FROM inventories v WHERE v.id = inv) THEN RETURN false; END IF;
    p := wardrobe_roll(rid);
    IF p IS NULL THEN RETURN false; END IF;
    INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv, at, p->>'kind', 1, p->'meta');
    RETURN true;
END $$;

-- each raid's stashes are dressed once, when it starts
ALTER TABLE raids ADD COLUMN IF NOT EXISTS dressed boolean NOT NULL DEFAULT false;
UPDATE raids SET dressed = true WHERE NOT dressed;

ALTER FUNCTION raid_request(bigint, jsonb) RENAME TO raid_request_091;
CREATE FUNCTION raid_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); res jsonb; rid bigint; z integer; had bigint; v record;
BEGIN
    IF act = 'body' THEN
        BEGIN
            z := (body->>'zombie')::int;
            SELECT i.id INTO had FROM inventories i JOIN raids r ON r.id = i.raid_id
            WHERE r.id = (body->>'raid')::bigint AND r.player_id = player AND i.raid_body = z;
        EXCEPTION WHEN OTHERS THEN had := NULL;
        END;
    END IF;
    res := raid_request_091(player, body);
    IF act = 'start' AND res ? 'raid' THEN
        UPDATE raids SET dressed = true WHERE id = (res->>'raid')::bigint AND player_id = player AND state = 'on' AND NOT dressed
        RETURNING id INTO rid;
        IF rid IS NOT NULL THEN
            FOR v IN SELECT i.id, s.kind FROM inventories i JOIN raid_spots s ON s.n = i.raid_spot WHERE i.raid_id = rid ORDER BY i.raid_spot LOOP
                PERFORM wardrobe_stash_drop(v.id, v.kind, rid);
            END LOOP;
        END IF;
    ELSIF act = 'body' AND had IS NULL AND res ? 'inv' THEN
        IF wardrobe_stash_drop((res->>'inv')::bigint, 'zombie', (body->>'raid')::bigint) THEN
            res := res || jsonb_build_object('count', (SELECT count(*) FROM inv_items WHERE inventory_id = (res->>'inv')::bigint));
        END IF;
    END IF;
    RETURN res;
END $$;

-- every thing says whether it is a piece of clothing from the wardrobe (InvItem.look, .name, .rarity; null if not)
ALTER FUNCTION inv_json(bigint) RENAME TO inv_json_091;
CREATE FUNCTION inv_json(inv_id bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := inv_json_091(inv_id);
BEGIN
    IF r IS NULL THEN RETURN r; END IF;
    RETURN r || jsonb_build_object('items', coalesce((SELECT jsonb_agg(e || jsonb_build_object(
                'look', w.id, 'name', CASE WHEN w.id IS NOT NULL THEN w.name || ' ' || lower(k.label) END, 'rarity', w.rarity) ORDER BY (e->>'slot')::int)
        FROM jsonb_array_elements(r->'items') e
        JOIN inv_items i ON i.inventory_id = inv_id AND i.slot = (e->>'slot')::int
        LEFT JOIN wardrobe_items w ON w.id = i.meta->>'w'
        LEFT JOIN item_kinds k ON k.code = i.kind), '[]'::jsonb));
END $$;

REVOKE EXECUTE ON FUNCTION raid_request(bigint, jsonb), raid_request_091(bigint, jsonb), inv_json(bigint), inv_json_091(bigint),
    wardrobe_roll(bigint), wardrobe_stash_drop(bigint, text, bigint) FROM PUBLIC;
