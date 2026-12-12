-- Character training (owner, 2026-12-12; docs/TRAINING.md). Twelve stats, separate from the character level:
-- physical (strength, defense, speed, stamina, dexterity, endurance) and mental (intelligence, charisma, awareness,
-- luck, leadership, business). Each has its own experience and level, raised by training sessions at real places on
-- the map (gyms, boxing clubs, running tracks, libraries, universities, social clubs) or at home.
--
-- * Energy is 036's one energy: now it also comes back by itself (energy.regen_per_hour, 30: +5 every 10 minutes),
--   still runs down (energy.drain_per_hour) and still comes from food. A session costs energy up front.
-- * A session is timed by the server (started, ends_at, settled when read or by the training sweep): it completes
--   whether or not the player is online; the page's clock is never asked. While training the player cannot walk off
--   or take a job.
-- * XP curve: reaching level L takes 25 * L * (L - 1) XP in total (level 2: 50, 10: 2,250, 20: 9,500, 50: 61,250;
--   level 3: 150; at most 100). Effects grow with diminishing returns: bonus(L) = cap * (1 - exp(-(L - 1) / stats.k)), stats.k 30.
-- * Training places can be owned: the owner sets the fee (paid to them for each session), upgrades the equipment
--   (better gains) and hires a personal trainer for a day (better gains); a place also earns from people of the town
--   training there, more when its fee is low against the same kind of place nearby.

INSERT INTO settings (key, value) VALUES
    ('energy.regen_per_hour', '30'),       -- +5 every 10 minutes
    ('stats.k', '30'),                     -- how quickly an effect approaches its cap
    ('stats.max_level', '100'),
    ('stats.cap.strength', '0.5'),         -- carrying limit up to +50 %
    ('stats.cap.speed', '0.2'),            -- walking up to 20 % faster
    ('stats.cap.dexterity', '0.15'),       -- pickpocket and mug difficulty down by up to 0.15
    ('stats.cap.defense', '0.5'),          -- a gang takes up to half as much off you
    ('stats.cap.stamina', '0.3'),          -- training costs up to 30 % less energy
    ('stats.cap.charisma', '0.3'),         -- a bribe costs up to 30 % less
    ('stats.cap.intelligence', '0.25'),    -- errand pay up to +25 %, and learning up to 10 % faster
    ('stats.cap.business', '0.15'),        -- property income up to +15 %
    ('stats.cap.luck', '0.25'),            -- street loot up to +25 %
    ('stats.cap.endurance', '0'),          -- (health, when there is health)
    ('stats.cap.awareness', '0'),          -- (spotting loot and finds, later)
    ('stats.cap.leadership', '0'),         -- (recruits, later)
    ('stats.learn_share', '0.4'),          -- the part of intelligence's bonus that speeds up learning
    ('train.home_mult', '0.5'),            -- at home with nothing ...
    ('train.home_kit_mult', '0.8'),        -- ... and with the right kit in your pockets
    ('train.equipment_step', '0.12'),      -- each equipment level above 1 adds this to the gain
    ('train.equipment_max', '5'),
    ('train.trainer_bonus', '0.15'),
    ('train.trainer_day', '300'),          -- a personal trainer for 24 hours
    ('train.fee_max_mult', '10'),          -- the owner's fee: 0 .. this times the usual fee
    ('train.price_elasticity', '1.5'),     -- town customers: (usual fee / fee) ^ this ...
    ('train.competition_m', '1000')        -- ... fewer for each cheaper place of the kind within this
ON CONFLICT (key) DO NOTHING;

CREATE TABLE stat_kinds (
    code    text PRIMARY KEY,
    label   text NOT NULL,
    grp     text NOT NULL CHECK (grp IN ('physical', 'mental')),
    effect  text NOT NULL,
    ord     smallint NOT NULL
);
ALTER TABLE stat_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO stat_kinds (code, label, grp, effect, ord) VALUES
    ('strength', 'Strength', 'physical', 'carry more', 1),
    ('defense', 'Defense', 'physical', 'lose less in a fight', 2),
    ('speed', 'Speed', 'physical', 'walk faster', 3),
    ('stamina', 'Stamina', 'physical', 'training costs less energy', 4),
    ('dexterity', 'Dexterity', 'physical', 'easier pickpocketing and mugging', 5),
    ('endurance', 'Endurance', 'physical', 'more health (coming with health)', 6),
    ('intelligence', 'Intelligence', 'mental', 'better errand pay, faster learning', 7),
    ('charisma', 'Charisma', 'mental', 'cheaper bribes', 8),
    ('awareness', 'Awareness', 'mental', 'spot more (coming later)', 9),
    ('luck', 'Luck', 'mental', 'more loot on the street', 10),
    ('leadership', 'Leadership', 'mental', 'better recruits (coming later)', 11),
    ('business', 'Business', 'mental', 'more property income', 12);

CREATE TABLE player_stats (
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    stat        text NOT NULL REFERENCES stat_kinds(code),
    xp          bigint NOT NULL DEFAULT 0 CHECK (xp >= 0),
    PRIMARY KEY (player_id, stat)
);
ALTER TABLE player_stats ENABLE ROW LEVEL SECURITY;

CREATE TABLE training_intensities (
    code     text PRIMARY KEY,
    label    text NOT NULL,
    energy   integer NOT NULL,
    minutes  integer NOT NULL,
    xp       integer NOT NULL,
    ord      smallint NOT NULL
);
ALTER TABLE training_intensities ENABLE ROW LEVEL SECURITY;
INSERT INTO training_intensities VALUES
    ('light', 'Light', 5, 1, 5, 1),
    ('normal', 'Normal', 15, 5, 20, 2),
    ('intensive', 'Intensive', 30, 15, 50, 3),
    ('extreme', 'Extreme', 50, 30, 90, 4);

-- Where each stat is trained: a kind of place (or home), its gain, its usual fee and how many people of the town train
-- there an hour (an owner's income); home kit: the thing in your pockets that makes home training better.
CREATE TABLE training_kinds (
    place      text PRIMARY KEY,        -- a venue kind, or 'home'
    stats      text[] NOT NULL,
    mult       double precision NOT NULL DEFAULT 1,
    fee        bigint NOT NULL DEFAULT 0,
    npc_per_hour double precision NOT NULL DEFAULT 0,
    upgrade_cost bigint NOT NULL DEFAULT 0,
    kit        text                      -- home only: an item kind
);
ALTER TABLE training_kinds ENABLE ROW LEVEL SECURITY;
INSERT INTO training_kinds (place, stats, mult, fee, npc_per_hour, upgrade_cost) VALUES
    ('gym', ARRAY['strength', 'endurance', 'stamina'], 1, 20, 3, 4000),
    ('boxing', ARRAY['defense', 'dexterity'], 1, 25, 2, 5000),
    ('track', ARRAY['speed', 'stamina'], 1, 5, 4, 2000),
    ('library', ARRAY['intelligence', 'awareness'], 1, 0, 0, 3000),
    ('university', ARRAY['business', 'leadership'], 1.1, 60, 2, 12000),
    ('social', ARRAY['charisma', 'luck'], 1, 30, 3, 6000);
INSERT INTO training_kinds (place, stats, mult, fee, kit) VALUES
    ('home', ARRAY['strength', 'endurance', 'stamina', 'speed'], 1, 0, 'dumbbells'),
    ('home_study', ARRAY['intelligence', 'awareness', 'business'], 1, 0, 'study_books');

-- The training places on the map (029's places): our own names (tests/brand_check.py checks every combination).
INSERT INTO venue_kinds (code, label, colour, zoom, per_tile, buildings, opens, closes, hidden, ord) VALUES
    ('gym',        'Gym',            '#e0804a', 15, 1, ARRAY['retail', 'warehouse', 'complex'],      6, 23, false, 20),
    ('boxing',     'Boxing club',    '#c9503f', 14, 1, ARRAY['warehouse', 'retail', 'factory'],      8, 22, false, 21),
    ('track',      'Running track',  '#7fbf5a', 14, 1, ARRAY['vacant', 'complex', 'warehouse'],      0, 24, false, 22),
    ('library',    'Library',        '#8a9ad6', 14, 1, ARRAY['office', 'complex', 'retail'],         9, 20, false, 23),
    ('university', 'University',     '#5f6fb0', 13, 1, ARRAY['complex', 'office'],                   8, 21, false, 24),
    ('social',     'Social club',    '#d68ab7', 14, 1, ARRAY['restaurant', 'nightclub', 'retail'],   12, 2, false, 25)
ON CONFLICT (code) DO NOTHING;
INSERT INTO venue_words (kind, slot, word)
SELECT k, s, w FROM (VALUES
    ('gym', 1, ARRAY['Ironbark', 'Granite', 'Northside', 'Forge', 'Kettlebell', 'Redbrick', 'Stonewall', 'Harbourside']),
    ('gym', 2, ARRAY['Gym', 'Fitness', 'Strength House', 'Athletic Club', 'Barbell Hall']),
    ('boxing', 1, ARRAY['Southpaw', 'Red Corner', 'Ringside', 'Bell Lane', 'Leatherwork', 'Ninth Round']),
    ('boxing', 2, ARRAY['Boxing Club', 'Fight Gym', 'Boxing Hall']),
    ('track', 1, ARRAY['Riverside', 'Cinder Lane', 'Meadowbank', 'Eastfield', 'Long Mile', 'Westbrook']),
    ('track', 2, ARRAY['Running Track', 'Track', 'Athletics Ground']),
    ('library', 1, ARRAY['Lantern Street', 'Oakleaf', 'Quillmore', 'Elmwood', 'Ashgrove', 'Cobblestone']),
    ('library', 2, ARRAY['Library', 'Reading Rooms', 'Public Library']),
    ('university', 1, ARRAY['Halverton', 'Kingsmere', 'Brightwater', 'Corrandale', 'Wexley', 'Thornfield']),
    ('university', 2, ARRAY['College', 'Institute', 'University', 'School of Commerce']),
    ('social', 1, ARRAY['Velvet Room', 'Larkspur', 'Gaslight', 'Copper Kettle', 'Bluebell', 'Old Quarter']),
    ('social', 2, ARRAY['Social Club', 'Members Club', 'Lounge'])
) v(k, s, ws), unnest(ws) w;
-- parts of the map made before now top up with the new kinds the next time they are asked for (036's places_make)
UPDATE venue_tiles SET props = 0;

-- Home training kit, sold in general stores.
INSERT INTO item_kinds (code, label, icon, weight_g, stack_max, equip, pockets, carry_g, price, sort) VALUES
    ('dumbbells', 'Dumbbells', 'dumbbells', 4000, 1, NULL, 0, 0, 60, 80),
    ('study_books', 'Study books', 'books', 1200, 1, NULL, 0, 0, 35, 81)
ON CONFLICT (code) DO NOTHING;
ALTER FUNCTION inv_shop(bigint) RENAME TO inv_shop_032;
CREATE FUNCTION inv_shop(venue bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE sid bigint := inv_shop_032(venue); inv inventories; s integer; k text;
BEGIN
    SELECT * INTO inv FROM inventories WHERE inventories.id = sid;
    IF (SELECT kind FROM venues WHERE venues.id = venue) = 'shop' AND inv.created_at = now()
       AND NOT EXISTS (SELECT 1 FROM inv_items WHERE inventory_id = inv.id AND kind = 'dumbbells') THEN
        FOREACH k IN ARRAY ARRAY['dumbbells', 'study_books'] LOOP
            SELECT g INTO s FROM generate_series(0, inv.slots - 1) g
            WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = inv.id AND i.slot = g) ORDER BY g LIMIT 1;
            EXIT WHEN s IS NULL;
            INSERT INTO inv_items (inventory_id, slot, kind, qty) VALUES (inv.id, s, k, 2);
        END LOOP;
    END IF;
    RETURN sid;
END $$;

-- A training place as its owner runs it (made with the usual fee the first time).
CREATE TABLE training_venues (
    venue_id       bigint PRIMARY KEY REFERENCES venues(id) ON DELETE CASCADE,
    fee            bigint NOT NULL,
    equipment      smallint NOT NULL DEFAULT 1,
    trainer_until  timestamptz
);
ALTER TABLE training_venues ENABLE ROW LEVEL SECURITY;

CREATE TABLE training_sessions (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    venue_id    bigint REFERENCES venues(id) ON DELETE SET NULL,
    place       text NOT NULL,           -- the place's name, or 'Home'
    stat        text NOT NULL REFERENCES stat_kinds(code),
    intensity   text NOT NULL REFERENCES training_intensities(code),
    energy      integer NOT NULL,
    fee         bigint NOT NULL DEFAULT 0,
    xp          integer NOT NULL,
    started_at  timestamptz NOT NULL DEFAULT now(),
    ends_at     timestamptz NOT NULL,
    done_at     timestamptz,
    stopped     boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX training_one ON training_sessions (player_id) WHERE done_at IS NULL;
CREATE INDEX training_due ON training_sessions (ends_at) WHERE done_at IS NULL;
ALTER TABLE training_sessions ENABLE ROW LEVEL SECURITY;

-- ---- levels and effects

CREATE FUNCTION stat_level_of(xp bigint) RETURNS integer LANGUAGE sql IMMUTABLE AS $$
    SELECT least(100, floor((1 + sqrt(1 + 4 * greatest(xp, 0) / 25.0)) / 2))::int
$$;
CREATE FUNCTION stat_xp_for(level integer) RETURNS bigint LANGUAGE sql IMMUTABLE AS $$
    SELECT 25::bigint * level * (level - 1)
$$;
CREATE FUNCTION stat_level(player bigint, stat text) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT least(setting_num('stats.max_level', 100)::int,
                 stat_level_of(coalesce((SELECT xp FROM player_stats s WHERE s.player_id = player AND s.stat = stat_level.stat), 0)))
$$;
-- The bonus a stat gives (0 .. its cap), with diminishing returns.
CREATE FUNCTION stat_bonus(player bigint, stat text) RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN player IS NULL OR player = 0 THEN 0 ELSE
        setting_num('stats.cap.' || stat, 0) * (1 - exp(-(stat_level(player, stat) - 1) / greatest(setting_num('stats.k', 30), 1))) END
$$;

-- ---- energy: 036's, coming back by itself too

CREATE OR REPLACE FUNCTION energy_now(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT greatest(0, least(100, p.energy + extract(epoch FROM now() - p.energy_at) / 3600
        * (setting_num('energy.regen_per_hour', 30) - setting_num('energy.drain_per_hour', 6))))
    FROM players p WHERE p.id = player
$$;

-- ---- the stats at work (each a wrapper of what was there; docs/TRAINING.md has the list)

-- strength: carrying limit
ALTER FUNCTION inv_carry(inventories) RENAME TO inv_carry_032;
CREATE FUNCTION inv_carry(inv inventories) RETURNS integer LANGUAGE sql STABLE AS $$
    SELECT inv_carry_032(inv) + CASE WHEN inv.kind = 'player'
        THEN round(setting_num('inv.base_carry_g', 12000) * stat_bonus(inv.player_id, 'strength'))::int ELSE 0 END
$$;
-- speed: walking
ALTER FUNCTION inv_player_speed(bigint) RENAME TO inv_player_speed_036;
CREATE FUNCTION inv_player_speed(player bigint) RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT inv_player_speed_036(player) * (1 + stat_bonus(player, 'speed'))
$$;
-- dexterity: pickpocket and mug difficulty
ALTER FUNCTION street_difficulty(bigint, street_contacts, geometry, text) RENAME TO street_difficulty_028;
CREATE FUNCTION street_difficulty(player bigint, c street_contacts, pt geometry, kind text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT greatest(0.05, street_difficulty_028(player, c, pt, kind) - stat_bonus(player, 'dexterity'))
$$;
-- charisma: bribes
ALTER FUNCTION police_bribe_price(bigint) RENAME TO police_bribe_price_034;
CREATE FUNCTION police_bribe_price(player bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT round(police_bribe_price_034(player) * (1 - stat_bonus(player, 'charisma')))::bigint
$$;
-- defense: a gang takes less (the difference is handed back)
ALTER FUNCTION street_beating(bigint, text) RENAME TO street_beating_031;
CREATE FUNCTION street_beating(player bigint, gang text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE took bigint := street_beating_031(player, gang); back bigint := floor(took * stat_bonus(player, 'defense')); bal bigint;
BEGIN
    IF back > 0 THEN
        UPDATE players SET cash = cash + back WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, back, bal, 'gang_defended');
    END IF;
    RETURN took - back;
END $$;
-- intelligence: errand pay (an extra, paid with it)
ALTER FUNCTION errand_finish(bigint, jsonb) RENAME TO errand_finish_030;
CREATE FUNCTION errand_finish(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := errand_finish_030(player, body); extra bigint; bal bigint;
BEGIN
    extra := floor(coalesce((r->>'pay')::bigint, 0) * stat_bonus(player, 'intelligence'));
    IF extra > 0 THEN
        UPDATE players SET cash = cash + extra WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, extra, bal, 'errand');
        r := r || jsonb_build_object('pay', (r->>'pay')::bigint + extra, 'cash', bal,
            'line', (r->>'line') || format(' (+$%s: you thought it through)', extra));
    END IF;
    RETURN r;
END $$;
-- luck: street loot (a little more when it goes well)
ALTER FUNCTION street_resolve(bigint, jsonb) RENAME TO street_resolve_032;
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := street_resolve_032(player, body); extra bigint; bal bigint;
BEGIN
    extra := floor(coalesce((r->>'loot')::bigint, 0) * stat_bonus(player, 'luck'));
    IF coalesce((r->>'success')::boolean, false) AND extra > 0 THEN
        UPDATE players SET cash = cash + extra WHERE id = player RETURNING cash INTO bal;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, extra, bal, 'luck');
        r := r || jsonb_build_object('loot', (r->>'loot')::bigint + extra, 'cash', bal);
    END IF;
    RETURN r;
END $$;

-- ---- training places

CREATE FUNCTION training_venue(v venues) RETURNS training_venues
LANGUAGE plpgsql AS $$
DECLARE t training_venues;
BEGIN
    SELECT * INTO t FROM training_venues WHERE venue_id = v.id;
    IF t.venue_id IS NULL THEN
        INSERT INTO training_venues (venue_id, fee) SELECT v.id, k.fee FROM training_kinds k WHERE k.place = v.kind
        ON CONFLICT DO NOTHING;
        SELECT * INTO t FROM training_venues WHERE venue_id = v.id;
    END IF;
    RETURN t;
END $$;

-- How much a training place on this property earns an hour from people of the town: the usual number of members,
-- more when its fee is below the usual and fewer for each cheaper place of the kind nearby, better kit and a trainer
-- draw more. Only for an owned place (nobody collects otherwise).
CREATE FUNCTION training_income(p properties) RETURNS double precision LANGUAGE plpgsql STABLE AS $$
BEGIN
    IF p.owner_player_id IS NULL OR NOT EXISTS (SELECT 1 FROM venues v WHERE v.property_id = p.id) THEN
        RETURN 0;   -- most properties: no training place, nobody to pay
    END IF;
    RETURN (SELECT coalesce((SELECT CASE WHEN t.fee <= 0 THEN 0 ELSE
            k.npc_per_hour * t.fee
            * least(2.5, greatest(0.2, power(k.fee::double precision / t.fee, setting_num('train.price_elasticity', 1.5))))
            * (1 + setting_num('train.equipment_step', 0.12) * (t.equipment - 1))
            * CASE WHEN t.trainer_until > now() THEN 1 + setting_num('train.trainer_bonus', 0.15) ELSE 1 END
            / (1 + 0.5 * (SELECT count(*) FROM venues o JOIN training_venues ot ON ot.venue_id = o.id
                          WHERE o.kind = v.kind AND o.id <> v.id AND ot.fee < t.fee AND o.place && ST_Expand(v.place, 0.02)
                            AND ST_DWithin(o.place::geography, v.place::geography, setting_num('train.competition_m', 1000)))) END
            FROM venues v JOIN training_venues t ON t.venue_id = v.id JOIN training_kinds k ON k.place = v.kind
            WHERE v.property_id = p.id AND p.owner_player_id IS NOT NULL), 0));
END $$;

-- business: property income; and a training place earns from the town's members
ALTER FUNCTION property_income(properties) RENAME TO property_income_021;
CREATE FUNCTION property_income(p properties) RETURNS double precision LANGUAGE sql STABLE AS $$
    SELECT property_income_021(p) * (1 + stat_bonus(p.owner_player_id, 'business')) + training_income(p)
$$;

-- What a training place offers this player now.
CREATE FUNCTION training_place_json(player bigint, v venues) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE t training_venues := training_venue(v);   -- made first, so the query below sees it
BEGIN
    RETURN (SELECT jsonb_build_object('id', v.id, 'kind', v.kind, 'name', v.name, 'stats', to_jsonb(k.stats), 'fee', t.fee, 'usualFee', k.fee,
        'equipment', t.equipment, 'trainer', coalesce(t.trainer_until > now(), false),
        'open', place_open(vk, v.place), 'mine', coalesce(p.owner_player_id = player, false),
        'income', CASE WHEN p.owner_player_id = player THEN round(training_income(p))::bigint END,
        'upgradeCost', CASE WHEN t.equipment < setting_num('train.equipment_max', 5) THEN k.upgrade_cost * t.equipment END)
    FROM training_kinds k, venue_kinds vk, properties p
    WHERE k.place = v.kind AND vk.code = v.kind AND p.id = v.property_id);
END $$;

-- ---- sessions

-- Finished sessions get their XP (the server's clock decides; whether or not the player is here).
CREATE FUNCTION training_settle(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s training_sessions; before integer; after integer; done jsonb := NULL;
BEGIN
    FOR s IN SELECT * FROM training_sessions WHERE player_id = player AND done_at IS NULL AND ends_at <= now() FOR UPDATE LOOP
        before := stat_level(player, s.stat);
        INSERT INTO player_stats (player_id, stat, xp) VALUES (player, s.stat, s.xp)
        ON CONFLICT (player_id, stat) DO UPDATE SET xp = player_stats.xp + EXCLUDED.xp;
        UPDATE training_sessions SET done_at = s.ends_at WHERE id = s.id;
        after := stat_level(player, s.stat);
        done := jsonb_build_object('stat', s.stat, 'xp', s.xp, 'level', after, 'levelUp', after > before);
    END LOOP;
    RETURN done;
END $$;

-- The sweep (pg_cron every minute, docs/DEPLOY_SUPABASE.md): every finished session, for players who are away.
CREATE FUNCTION training_settle_all() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE pid bigint; n integer := 0;
BEGIN
    FOR pid IN SELECT DISTINCT player_id FROM training_sessions WHERE done_at IS NULL AND ends_at <= now() LIMIT 500 LOOP
        PERFORM training_settle(pid);
        n := n + 1;
    END LOOP;
    RETURN n;
END $$;

CREATE FUNCTION training_active(player bigint) RETURNS training_sessions LANGUAGE sql STABLE AS $$
    SELECT * FROM training_sessions WHERE player_id = player AND done_at IS NULL
$$;

-- GET /api/train/status: energy, the stats, the session under way (and one that just finished), the intensities, and
-- the training places within reach (and home, when there).
CREATE FUNCTION training_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE done jsonb := training_settle(player); s training_sessions := training_active(player); here geometry := travel_position(player);
        at_home boolean;
BEGIN
    at_home := here IS NOT NULL AND EXISTS (SELECT 1 FROM players pl JOIN properties p ON p.id = pl.home_property_id
        WHERE pl.id = player AND ST_DWithin(p.footprint::geography, here::geography, setting_num('presence.metres', 60)));
    RETURN jsonb_build_object(
        'energy', round(energy_now(player)::numeric, 1)::float8, 'energyMax', 100,
        'regenPerHour', setting_num('energy.regen_per_hour', 30) - setting_num('energy.drain_per_hour', 6),
        'stats', (SELECT jsonb_agg(jsonb_build_object('stat', k.code, 'label', k.label, 'group', k.grp, 'effect', k.effect,
                'level', stat_level_of(coalesce(ps.xp, 0)), 'xp', coalesce(ps.xp, 0),
                'levelXp', stat_xp_for(stat_level_of(coalesce(ps.xp, 0))), 'nextXp', stat_xp_for(stat_level_of(coalesce(ps.xp, 0)) + 1),
                'bonus', round((stat_bonus(player, k.code) * 100)::numeric, 1)::float8) ORDER BY k.ord)
            FROM stat_kinds k LEFT JOIN player_stats ps ON ps.player_id = player AND ps.stat = k.code),
        'session', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('id', s.id, 'stat', s.stat, 'place', s.place,
                'intensity', s.intensity, 'xp', s.xp, 'startedAt', s.started_at, 'endsAt', s.ends_at) END,
        'finished', done,
        'intensities', (SELECT jsonb_agg(jsonb_build_object('code', i.code, 'label', i.label,
                'energy', ceil(i.energy * (1 - stat_bonus(player, 'stamina')))::int, 'minutes', i.minutes, 'xp', i.xp) ORDER BY i.ord)
            FROM training_intensities i),
        'places', coalesce((SELECT jsonb_agg(training_place_json(player, v) ORDER BY v.place <-> here)
            FROM venues v WHERE here IS NOT NULL AND v.kind IN (SELECT place FROM training_kinds) AND v.place && ST_Expand(here, 0.002)
              AND ST_DWithin(v.place::geography, here::geography, setting_num('places.reach_m', 40))), '[]'),
        'home', CASE WHEN at_home THEN jsonb_build_object(
                'stats', (SELECT to_jsonb(array_agg(DISTINCT st)) FROM training_kinds k, unnest(k.stats) st WHERE k.place IN ('home', 'home_study')),
                'kit', (SELECT to_jsonb(array_agg(i.kind)) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id
                        WHERE v.player_id = player AND i.kind IN ('dumbbells', 'study_books'))) END,
        'line', NULL);
END $$;

-- POST /api/train/start {place: <venue id> | "home", stat, intensity}: in person, open, the stat taught there, enough
-- energy (paid now) and the fee (to the owner, if any); not while walking, working, jailed or already training.
CREATE FUNCTION training_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE here geometry := travel_position(player); st text := coalesce(body->>'stat', ''); i training_intensities;
        v venues; t training_venues; k training_kinds; vk venue_kinds; mult double precision; cost integer; fee bigint := 0;
        owner bigint; e double precision; xp integer; bal bigint; label text; s training_sessions; kit text;
BEGIN
    PERFORM training_settle(player);
    IF (training_active(player)).id IS NOT NULL THEN
        PERFORM api_fail(409, 'you are already training');
    END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN
        PERFORM api_fail(423, 'you are in jail');
    END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving' AND arrive_at > now()) THEN
        PERFORM api_fail(409, 'stop walking first');
    END IF;
    IF EXISTS (SELECT 1 FROM jobs WHERE player_id = player AND status = 'working') THEN
        PERFORM api_fail(409, 'finish your job first');
    END IF;
    SELECT * INTO i FROM training_intensities WHERE code = body->>'intensity';
    IF i.code IS NULL THEN
        PERFORM api_fail(400, 'light, normal, intensive or extreme');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM stat_kinds WHERE code = st) THEN
        PERFORM api_fail(400, 'train what?');
    END IF;
    IF here IS NULL THEN
        PERFORM api_fail(409, 'choose where you start first');
    END IF;
    IF body->>'place' = 'home' THEN
        IF NOT EXISTS (SELECT 1 FROM players pl JOIN properties p ON p.id = pl.home_property_id
                       WHERE pl.id = player AND ST_DWithin(p.footprint::geography, here::geography, setting_num('presence.metres', 60))) THEN
            PERFORM api_fail(403, 'go home first');
        END IF;
        SELECT * INTO k FROM training_kinds WHERE place IN ('home', 'home_study') AND st = ANY (stats);
        IF k.place IS NULL THEN
            PERFORM api_fail(409, 'you cannot train that at home: find the right place');
        END IF;
        kit := k.kit;
        mult := CASE WHEN EXISTS (SELECT 1 FROM inv_items x JOIN inventories y ON y.id = x.inventory_id WHERE y.player_id = player AND x.kind = kit)
                     THEN setting_num('train.home_kit_mult', 0.8) ELSE setting_num('train.home_mult', 0.5) END;
        label := 'Home';
    ELSE
        BEGIN
            SELECT * INTO v FROM venues WHERE id = (body->>'place')::bigint;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'where?');
        END;
        SELECT * INTO k FROM training_kinds WHERE place = v.kind;
        IF v.id IS NULL OR k.place IS NULL THEN
            PERFORM api_fail(404, 'no training here');
        END IF;
        IF NOT ST_DWithin(v.place::geography, here::geography, setting_num('places.reach_m', 40)) THEN
            PERFORM api_fail(403, format('walk there first: you have to be within %s m', setting_num('places.reach_m', 40)));
        END IF;
        SELECT * INTO vk FROM venue_kinds WHERE code = v.kind;
        IF NOT place_open(vk, v.place) THEN
            PERFORM api_fail(409, format('closed: open %s:00 to %s:00', vk.opens, vk.closes % 24));
        END IF;
        IF NOT st = ANY (k.stats) THEN
            PERFORM api_fail(409, format('a %s does not train %s', lower(vk.label), st));
        END IF;
        t := training_venue(v);
        mult := k.mult * (1 + setting_num('train.equipment_step', 0.12) * (t.equipment - 1))
                * CASE WHEN t.trainer_until > now() THEN 1 + setting_num('train.trainer_bonus', 0.15) ELSE 1 END;
        SELECT owner_player_id INTO owner FROM properties WHERE id = v.property_id;
        fee := CASE WHEN owner = player THEN 0 ELSE t.fee END;   -- your own place: free
        label := v.name;
    END IF;
    cost := ceil(i.energy * (1 - stat_bonus(player, 'stamina')));
    e := energy_now(player);
    IF e < cost THEN
        PERFORM api_fail(409, format('not enough energy: it takes %s and you have %s', cost, floor(e)));
    END IF;
    IF fee > 0 THEN
        UPDATE players SET cash = cash - fee WHERE id = player AND cash >= fee RETURNING cash INTO bal;
        IF bal IS NULL THEN
            PERFORM api_fail(402, format('the fee is $%s', fee));
        END IF;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -fee, bal, 'training_fee');
        IF owner IS NOT NULL THEN
            UPDATE players SET cash = cash + fee WHERE id = owner RETURNING cash INTO bal;
            INSERT INTO ledger (player_id, amount, balance, kind) VALUES (owner, fee, bal, 'membership');
        END IF;
    END IF;
    UPDATE players SET energy = e - cost, energy_at = now() WHERE id = player;
    xp := greatest(1, round((i.xp * mult * (1 + setting_num('stats.learn_share', 0.4) * stat_bonus(player, 'intelligence')))::numeric));
    INSERT INTO training_sessions (player_id, venue_id, place, stat, intensity, energy, fee, xp, ends_at)
    VALUES (player, v.id, label, st, i.code, cost, fee, xp, now() + make_interval(mins => i.minutes))
    RETURNING * INTO s;
    RETURN training_status(player) || jsonb_build_object('line', format('%s training at %s: back in %s min (+%s XP).',
        i.label, label, i.minutes, xp));
END $$;

-- POST /api/train/stop: give up the session (no XP; the energy and the fee are spent).
CREATE FUNCTION training_stop(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE s training_sessions;
BEGIN
    PERFORM training_settle(player);
    s := training_active(player);
    IF s.id IS NULL THEN
        PERFORM api_fail(404, 'you are not training');
    END IF;
    UPDATE training_sessions SET done_at = now(), stopped = true, xp = 0 WHERE id = s.id;
    RETURN training_status(player) || jsonb_build_object('line', 'You stopped training. No progress this time.');
END $$;

-- POST /api/train/fee {place, fee}, /upgrade {place}, /trainer {place}: the owner of a training place, there in person.
CREATE FUNCTION training_manage(player bigint, body jsonb, what text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE v venues; t training_venues; k training_kinds; here geometry := travel_position(player); cost bigint; bal bigint; f bigint; line text;
BEGIN
    BEGIN
        SELECT * INTO v FROM venues WHERE id = (body->>'place')::bigint;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which place?');
    END;
    SELECT * INTO k FROM training_kinds WHERE place = v.kind;
    IF v.id IS NULL OR k.place IS NULL THEN
        PERFORM api_fail(404, 'no training place there');
    END IF;
    IF (SELECT owner_player_id FROM properties WHERE id = v.property_id) IS DISTINCT FROM player THEN
        PERFORM api_fail(403, 'only the owner can do that: buy the building first');
    END IF;
    IF here IS NULL OR NOT ST_DWithin(v.place::geography, here::geography, setting_num('places.reach_m', 40)) THEN
        PERFORM api_fail(403, 'go there first');
    END IF;
    t := training_venue(v);
    IF what = 'fee' THEN
        BEGIN
            f := (body->>'fee')::bigint;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'how much?');
        END;
        IF f IS NULL OR f < 0 OR f > greatest(k.fee, 5) * setting_num('train.fee_max_mult', 10) THEN
            PERFORM api_fail(400, format('a fee from $0 to $%s', greatest(k.fee, 5) * setting_num('train.fee_max_mult', 10)::int));
        END IF;
        UPDATE training_venues SET fee = f WHERE venue_id = v.id;
        line := format('The fee at %s is $%s now.', v.name, f);
    ELSE
        cost := CASE WHEN what = 'upgrade' THEN k.upgrade_cost * t.equipment ELSE setting_num('train.trainer_day', 300)::bigint END;
        IF what = 'upgrade' AND t.equipment >= setting_num('train.equipment_max', 5) THEN
            PERFORM api_fail(409, 'the best equipment there is');
        END IF;
        UPDATE players SET cash = cash - cost WHERE id = player AND cash >= cost RETURNING cash INTO bal;
        IF bal IS NULL THEN
            PERFORM api_fail(402, format('that costs $%s', cost));
        END IF;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cost, bal, CASE WHEN what = 'upgrade' THEN 'equipment' ELSE 'trainer' END);
        IF what = 'upgrade' THEN
            UPDATE training_venues SET equipment = equipment + 1 WHERE venue_id = v.id;
            line := format('New equipment at %s (level %s).', v.name, t.equipment + 1);
        ELSE
            UPDATE training_venues SET trainer_until = greatest(coalesce(trainer_until, now()), now()) + interval '1 day' WHERE venue_id = v.id;
            line := format('A personal trainer works at %s for the next day.', v.name);
        END IF;
    END IF;
    RETURN training_status(player) || jsonb_build_object('line', line);
END $$;

-- While training, no walking off and no jobs (the jail guard's pattern).
CREATE FUNCTION training_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE s training_sessions;
BEGIN
    PERFORM training_settle(NEW.player_id);
    s := training_active(NEW.player_id);
    IF s.id IS NOT NULL THEN
        PERFORM api_fail(409, 'you are training until ' || to_char(s.ends_at AT TIME ZONE 'UTC', 'HH24:MI') || ' UTC: stop first');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER trips_training BEFORE INSERT ON trips FOR EACH ROW EXECUTE FUNCTION training_guard();
CREATE TRIGGER jobs_training BEFORE INSERT ON jobs FOR EACH ROW EXECUTE FUNCTION training_guard();

-- /api/train/*
CREATE FUNCTION training_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/train/status' THEN
        RETURN training_status(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/train/start' THEN RETURN training_start(player, body);
        WHEN '/api/train/stop' THEN RETURN training_stop(player);
        WHEN '/api/train/fee' THEN RETURN training_manage(player, body, 'fee');
        WHEN '/api/train/upgrade' THEN RETURN training_manage(player, body, 'upgrade');
        WHEN '/api/train/trainer' THEN RETURN training_manage(player, body, 'trainer');
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- 037's social_request, with /api/train/* too (the OkayScript server already sends /api/friends and /api/party there;
-- game/api.okay sends /api/train/ there as well).
ALTER FUNCTION social_request(bigint, text, text, jsonb) RENAME TO social_request_037;
CREATE FUNCTION social_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/train/%' THEN
        RETURN training_request(player, method, path, body);
    END IF;
    RETURN social_request_037(player, method, path, body);
END $$;
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_037;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/train/%' THEN
        RETURN social_request(api_player_of(token), method, path, body);
    END IF;
    RETURN api_route_037(method, path, query, body, token, ip);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'training\_%' OR p.proname LIKE 'stat\_%'
                   OR p.proname LIKE 'social\_request%' OR p.proname LIKE 'api\_route%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
