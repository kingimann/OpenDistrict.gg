-- The empire layer, part 1: the shared machinery every empire system uses (docs/EMPIRE.md).
--
-- * Modifiers: every effect in the game is a named key ("business.capacity", "activity.reward", ...). Content rows
--   (research, HQ upgrades, ranks, licences, collections, NPC tiers, achievements) carry an `effects` object of keys to
--   numbers; `emp_mods_refresh` adds them up into `player_mods`, and `emp_mod(player, key)` reads that plus what the
--   player's trained stats give (`stat_mods`, diminishing returns like 039). Code asks for a key, never for a source,
--   so new content needs no new code.
-- * Requirements: one checker (`emp_req`) for every unlock (activities, businesses, research, licences, vehicles,
--   upgrades), returning what is missing in words, so the page can show "unlocks at ..." before anything is bought.
-- * Money: `emp_credit` (into the bank), `emp_pay` (cash then bank, all or nothing), `emp_charge` (as much as there is,
--   for running costs) and `emp_flow`, an hourly book of income and expenses by category for the breakdowns and graphs.
-- * Notifications, an audit log, counters (for objectives and achievements), and the price index that keeps prices in
--   step with the money in the game.
-- Values are settings; nothing here is a permanent balancing decision.

INSERT INTO settings (key, value) VALUES
    ('empire.offline_hours', '10'),          -- production and automation keep going this long after the last visit
    ('empire.settle_minutes', '5'),          -- the sweep settles players not settled for this long
    ('empire.active_days', '30'),            -- ... who visited within this many days
    ('empire.notes_keep', '150'),
    ('empire.price_index', '1'),             -- costs in the empire scale with this (economy controls, a later empire migration)
    ('empire.index_min', '0.8'),
    ('empire.index_max', '3'),
    ('empire.money_target_growth', '0.04'),  -- per day, money per active player
    ('empire.stash_base', '20000'),          -- dirty money a player can keep in a stash before HQ vaults
    ('stats.cap.endurance', '0.25'),         -- energy comes back faster (was 0: endurance had no effect yet)
    ('stats.cap.awareness', '0.2'),          -- finds on activities (collectibles, encounters)
    ('stats.cap.leadership', '0.4'),         -- more staff, better morale
    ('stats.cap.driving', '0.3'),
    ('stats.cap.negotiation', '0.2'),
    ('stats.cap.stealth', '0.4'),
    ('stats.cap.construction', '0.35'),
    ('stats.cap.logistics', '0.4')
ON CONFLICT (key) DO NOTHING;
UPDATE settings SET value = '0.25' WHERE key = 'stats.cap.endurance' AND value = '0';
UPDATE settings SET value = '0.2' WHERE key = 'stats.cap.awareness' AND value = '0';
UPDATE settings SET value = '0.4' WHERE key = 'stats.cap.leadership' AND value = '0';

-- Five more stats (the twelve of 039 stay): driving, negotiation, stealth, construction, logistics. Agility is 039's
-- dexterity and speed; business management is 039's business.
INSERT INTO stat_kinds (code, label, grp, effect, ord) VALUES
    ('driving', 'Driving', 'physical', 'faster deliveries and driving jobs', 13),
    ('negotiation', 'Negotiation', 'mental', 'better prices, lower fees and salaries', 14),
    ('stealth', 'Stealth', 'physical', 'less heat, safer crimes', 15),
    ('construction', 'Construction', 'physical', 'cheaper, quicker renovations', 16),
    ('logistics', 'Logistics', 'mental', 'bigger, cheaper shipments', 17)
ON CONFLICT (code) DO NOTHING;
UPDATE stat_kinds SET effect = 'energy comes back faster' WHERE code = 'endurance';
UPDATE stat_kinds SET effect = 'more finds and encounters' WHERE code = 'awareness';
UPDATE stat_kinds SET effect = 'more staff, better morale' WHERE code = 'leadership';
UPDATE stat_kinds SET effect = 'more property and business income' WHERE code = 'business';

-- where the new stats are trained (039's places): garages teach driving
INSERT INTO training_kinds (place, stats, mult, fee, npc_per_hour, upgrade_cost, kit) VALUES
    ('garage', '{driving}', 1, 15, 2, 3000, NULL) ON CONFLICT (place) DO NOTHING;
UPDATE training_kinds SET stats = stats || '{negotiation,logistics}' WHERE place = 'university' AND NOT 'logistics' = ANY (stats);
UPDATE training_kinds SET stats = stats || '{negotiation}' WHERE place = 'social' AND NOT 'negotiation' = ANY (stats);
UPDATE training_kinds SET stats = stats || '{stealth}' WHERE place = 'boxing' AND NOT 'stealth' = ANY (stats);
UPDATE training_kinds SET stats = stats || '{construction}' WHERE place = 'gym' AND NOT 'construction' = ANY (stats);
UPDATE training_kinds SET stats = stats || '{logistics}' WHERE place = 'home_study' AND NOT 'logistics' = ANY (stats);

-- Endurance now matters: energy comes back faster (039's energy_now with the regeneration scaled).
ALTER FUNCTION energy_now(bigint) RENAME TO energy_now_039;
CREATE FUNCTION energy_now(player bigint) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT least(100, greatest(0, p.energy + (energy_now_039(player) - p.energy)
        * CASE WHEN energy_now_039(player) > p.energy THEN 1 + stat_bonus(player, 'endurance') ELSE 1 END))
    FROM players p WHERE p.id = player
$$;

-- What each stat adds to which modifier key (bonus = cap * (1 - exp(-(level - 1) / stats.k)), as in 039).
CREATE TABLE stat_mods (
    stat     text NOT NULL REFERENCES stat_kinds(code),
    mod_key  text NOT NULL,
    cap      double precision NOT NULL,
    PRIMARY KEY (stat, mod_key)
);
ALTER TABLE stat_mods ENABLE ROW LEVEL SECURITY;
INSERT INTO stat_mods (stat, mod_key, cap) VALUES
    ('strength', 'activity.success.physical', 0.15),
    ('dexterity', 'activity.success.crime', 0.12),
    ('speed', 'activity.speed', 0.10),
    ('intelligence', 'research.speed', 0.35),
    ('intelligence', 'education.speed', 0.35),
    ('charisma', 'business.demand', 0.12),
    ('charisma', 'npc.points', 0.3),
    ('awareness', 'activity.finds', 0.5),
    ('luck', 'activity.reward', 0.08),
    ('leadership', 'staff.max', 8),
    ('leadership', 'staff.morale', 15),
    ('leadership', 'staff.direct', 6),
    ('business', 'business.capacity', 0.15),
    ('business', 'business.cost', 0.10),
    ('driving', 'logistics.speed', 0.30),
    ('driving', 'activity.success.driving', 0.15),
    ('negotiation', 'market.fee', 0.4),
    ('negotiation', 'staff.salary', 0.15),
    ('negotiation', 'purchase.discount', 0.08),
    ('stealth', 'activity.heat', 0.45),
    ('stealth', 'activity.success.crime', 0.10),
    ('construction', 'property.renovation_cost', 0.30),
    ('construction', 'property.renovation_speed', 0.40),
    ('logistics', 'logistics.capacity', 0.40),
    ('logistics', 'logistics.cost', 0.25)
ON CONFLICT DO NOTHING;

-- One row per player who has touched the empire layer.
CREATE TABLE player_empire (
    player_id     bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
    rank          text NOT NULL DEFAULT 'individual',
    rank_at       timestamptz NOT NULL DEFAULT now(),
    settled_at    timestamptz NOT NULL DEFAULT now(),
    active_at     timestamptz NOT NULL DEFAULT now(),   -- last visit: the offline window counts from here
    stash         bigint NOT NULL DEFAULT 0 CHECK (stash >= 0),   -- dirty money kept in a safehouse, not on you
    hq_property   bigint REFERENCES properties(id) ON DELETE SET NULL,
    interest_at   timestamptz NOT NULL DEFAULT now(),
    candidates_at timestamptz,
    offers_at     date,
    created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE player_empire ENABLE ROW LEVEL SECURITY;
CREATE INDEX player_empire_due ON player_empire (settled_at);

CREATE TABLE player_mods (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    key       text NOT NULL,
    value     double precision NOT NULL,
    PRIMARY KEY (player_id, key)
);
ALTER TABLE player_mods ENABLE ROW LEVEL SECURITY;

-- Income and expenses by hour and category (positive in, negative out): the finance screen and the economy statistics.
CREATE TABLE emp_flows (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    hour      timestamptz NOT NULL,
    category  text NOT NULL,
    amount    bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, hour, category)
);
ALTER TABLE emp_flows ENABLE ROW LEVEL SECURITY;
CREATE INDEX emp_flows_hour ON emp_flows (hour);

CREATE TABLE emp_notes (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind       text NOT NULL,
    text       text NOT NULL,
    data       jsonb,
    read       boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE emp_notes ENABLE ROW LEVEL SECURITY;
CREATE INDEX emp_notes_player ON emp_notes (player_id, id DESC);

-- Money moves and decisions worth keeping (trades, loans, admin changes): who, what, when.
CREATE TABLE emp_audit (
    id         bigserial PRIMARY KEY,
    player_id  bigint,
    action     text NOT NULL,
    detail     jsonb,
    created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE emp_audit ENABLE ROW LEVEL SECURITY;
CREATE INDEX emp_audit_player ON emp_audit (player_id, id DESC);

CREATE TABLE player_counters (
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    counter   text NOT NULL,
    value     double precision NOT NULL DEFAULT 0,
    PRIMARY KEY (player_id, counter)
);
ALTER TABLE player_counters ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- helpers

CREATE FUNCTION emp_index() RETURNS double precision
LANGUAGE sql STABLE AS $$ SELECT setting_num('empire.price_index', 1) $$;

CREATE FUNCTION emp_money(n double precision) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN n IS NULL THEN '$0'
        WHEN abs(n) >= 1e9 THEN to_char(n / 1e9, 'FM999990.0') || 'B'
        WHEN abs(n) >= 1e6 THEN to_char(n / 1e6, 'FM999990.0') || 'M'
        WHEN abs(n) >= 1e4 THEN to_char(n / 1e3, 'FM999990') || 'K'
        ELSE to_char(round(n::numeric), 'FM999999990') END
$$;
CREATE FUNCTION emp_usd(n double precision) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN n < 0 THEN '-$' || emp_money(-n) ELSE '$' || emp_money(n) END
$$;

CREATE FUNCTION emp_clamp(x double precision, lo double precision, hi double precision) RETURNS double precision
LANGUAGE sql IMMUTABLE AS $$ SELECT least(hi, greatest(lo, x)) $$;

-- the empire row, made on first use
CREATE FUNCTION emp_player(player bigint) RETURNS player_empire
LANGUAGE plpgsql AS $$
DECLARE e player_empire;
BEGIN
    SELECT * INTO e FROM player_empire WHERE player_id = player;
    IF e.player_id IS NULL THEN
        INSERT INTO player_empire (player_id) VALUES (player) ON CONFLICT DO NOTHING;
        SELECT * INTO e FROM player_empire WHERE player_id = player;
    END IF;
    RETURN e;
END $$;

-- A modifier: content effects (player_mods) plus trained stats (stat_mods) plus world events where the player is.
CREATE FUNCTION emp_mod(player bigint, k text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT value FROM player_mods WHERE player_id = player AND key = k), 0)
         + coalesce((SELECT sum(m.cap * (1 - exp(-(stat_level(player, m.stat) - 1) / greatest(setting_num('stats.k', 30), 1))))
                     FROM stat_mods m WHERE m.mod_key = k), 0)
$$;

-- adds an effects object to a running total (used by emp_mods_refresh): {"a": 1} + {"a": 2, "b": 1} = {"a": 3, "b": 1}
CREATE FUNCTION emp_effects_add(acc jsonb, more jsonb, times double precision DEFAULT 1) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_object_agg(k, v), '{}') FROM (
        SELECT k, sum(v) AS v FROM (
            SELECT key AS k, value::text::double precision AS v FROM jsonb_each(coalesce(acc, '{}')) WHERE jsonb_typeof(value) = 'number'
            UNION ALL
            SELECT key, value::text::double precision * times FROM jsonb_each(coalesce(more, '{}')) WHERE jsonb_typeof(value) = 'number') x
        GROUP BY k) y
$$;

-- ---------------------------------------------------------------- money

CREATE FUNCTION emp_flow(player bigint, cat text, amount bigint) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO emp_flows (player_id, hour, category, amount) VALUES (player, date_trunc('hour', now()), cat, amount)
    ON CONFLICT (player_id, hour, category) DO UPDATE SET amount = emp_flows.amount + EXCLUDED.amount
$$;

-- clean money into the bank (income while away), with a ledger line and the flow
CREATE FUNCTION emp_credit(player bigint, amount bigint, cat text, ref bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF amount <= 0 THEN RETURN; END IF;
    PERFORM money_to_bank(player, amount, cat, ref);
    PERFORM emp_flow(player, cat, amount);
END $$;

-- clean money into the pockets (paid in person); what does not fit goes to the bank (040's trigger)
CREATE FUNCTION emp_credit_cash(player bigint, amount bigint, cat text, ref bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF amount <= 0 THEN RETURN; END IF;
    PERFORM api_credit(player, amount, cat, ref);
    PERFORM emp_flow(player, cat, amount);
END $$;

-- a price: cash first, then the bank; all or nothing (402)
CREATE FUNCTION emp_pay(player bigint, amount bigint, cat text, ref bigint DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    IF amount <= 0 THEN RETURN; END IF;
    IF money_pay(player, amount, cat, ref) IS NULL THEN
        PERFORM api_fail(402, format('that costs %s and you have %s', emp_usd(amount),
            emp_usd((SELECT cash + bank FROM players WHERE id = player))));
    END IF;
    PERFORM emp_flow(player, cat, -amount);
END $$;

-- a running cost: from the bank first, then cash; pays what it can and returns what was paid
CREATE FUNCTION emp_charge(player bigint, amount bigint, cat text, ref bigint DEFAULT NULL) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE p players; from_bank bigint; from_cash bigint; bal bigint;
BEGIN
    IF amount <= 0 THEN RETURN 0; END IF;
    SELECT * INTO p FROM players WHERE id = player FOR UPDATE;
    from_bank := least(p.bank, amount);
    from_cash := least(p.cash, amount - from_bank);
    IF from_bank + from_cash = 0 THEN RETURN 0; END IF;
    UPDATE players SET bank = bank - from_bank, cash = cash - from_cash WHERE id = player RETURNING cash INTO bal;
    INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note)
    VALUES (player, -from_cash, bal, cat, ref, CASE WHEN from_bank > 0 THEN format('$%s from the bank', from_bank) END);
    PERFORM emp_flow(player, cat, -(from_bank + from_cash));
    RETURN from_bank + from_cash;
END $$;

-- dirty money: into the pockets first, the rest into the stash (up to its size); returns what was lost
CREATE FUNCTION emp_dirty(player bigint, amount bigint, to_stash boolean DEFAULT false) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE left_over bigint := amount; room bigint;
BEGIN
    IF amount <= 0 THEN RETURN 0; END IF;
    IF NOT to_stash THEN
        left_over := cash_dirty_add(player, amount);
    END IF;
    PERFORM emp_player(player);
    room := greatest(0, emp_stash_max(player) - (SELECT stash FROM player_empire WHERE player_id = player));
    UPDATE player_empire SET stash = stash + least(room, left_over) WHERE player_id = player;
    PERFORM emp_flow(player, 'dirty', amount - greatest(0, left_over - room));
    RETURN greatest(0, left_over - room);
END $$;

CREATE FUNCTION emp_stash_max(player bigint) RETURNS bigint
LANGUAGE sql STABLE AS $$
    SELECT (setting_num('empire.stash_base', 20000) * (1 + emp_mod(player, 'storage.stash')))::bigint
$$;

-- ---------------------------------------------------------------- notifications, audit, counters

CREATE FUNCTION emp_note(player bigint, k text, msg text, d jsonb DEFAULT NULL) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO emp_notes (player_id, kind, text, data) VALUES (player, k, msg, d);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (NULL, player, 'empire.note', jsonb_build_object('kind', k, 'text', msg));
END $$;

CREATE FUNCTION emp_log(player bigint, act text, d jsonb) RETURNS void
LANGUAGE sql AS $$ INSERT INTO emp_audit (player_id, action, detail) VALUES (player, act, d) $$;

-- ---------------------------------------------------------------- requirements

-- What a player still lacks for `req` (an object such as {"level": 4, "stats": {"stealth": 5}, "research":
-- ["logistics_1"], "license": "liquor", "rank": "business_owner", "items": ["lockpick"], "mastery": {"shoplift": 3},
-- "cash": 10000, "hq": 2, "business": "warehouse", "vehicle": "van", "org": true}), as a list of
-- {"key", "need", "have", "text"}. Empty: unlocked.
CREATE FUNCTION emp_req(player bigint, req jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE out jsonb := '[]'; k text; v jsonb; have double precision; need double precision; t text; x text; pl players;
BEGIN
    IF req IS NULL OR jsonb_typeof(req) <> 'object' THEN RETURN out; END IF;
    SELECT * INTO pl FROM players WHERE id = player;
    FOR k, v IN SELECT * FROM jsonb_each(req) LOOP
        CASE k
        WHEN 'level' THEN
            IF pl.level < v::text::int THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', pl.level, 'text', format('level %s', v));
            END IF;
        WHEN 'rep' THEN
            IF pl.reputation < v::text::bigint THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', pl.reputation, 'text', format('%s reputation', v));
            END IF;
        WHEN 'cash' THEN
            IF pl.cash + pl.bank < v::text::bigint THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', pl.cash + pl.bank, 'text', format('%s in cash and bank', emp_usd(v::text::bigint)));
            END IF;
        WHEN 'rank' THEN
            IF coalesce((SELECT ord FROM ranks WHERE code = (SELECT rank FROM player_empire WHERE player_id = player)), 1)
               < coalesce((SELECT ord FROM ranks WHERE code = v #>> '{}'), 1) THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'text', 'rank: ' || coalesce((SELECT name FROM ranks WHERE code = v #>> '{}'), v #>> '{}'));
            END IF;
        WHEN 'stats' THEN
            FOR t, need IN SELECT key, value::text::double precision FROM jsonb_each(v) LOOP
                have := stat_level(player, t);
                IF have < need THEN
                    out := out || jsonb_build_object('key', 'stat:' || t, 'need', need, 'have', have,
                        'text', format('%s %s', coalesce((SELECT label FROM stat_kinds WHERE code = t), t), need));
                END IF;
            END LOOP;
        WHEN 'mastery' THEN
            FOR t, need IN SELECT key, value::text::double precision FROM jsonb_each(v) LOOP
                have := emp_mastery_level(player, t);
                IF have < need THEN
                    out := out || jsonb_build_object('key', 'mastery:' || t, 'need', need, 'have', have,
                        'text', format('mastery %s in %s', need, coalesce((SELECT name FROM activities WHERE code = t), t)));
                END IF;
            END LOOP;
        WHEN 'research' THEN
            FOR x IN SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(v) = 'array' THEN v ELSE jsonb_build_array(v) END) LOOP
                IF NOT EXISTS (SELECT 1 FROM player_research WHERE player_id = player AND code = x) THEN
                    out := out || jsonb_build_object('key', 'research:' || x, 'text', 'research: ' || coalesce((SELECT name FROM research_nodes WHERE code = x), x));
                END IF;
            END LOOP;
        WHEN 'license' THEN
            FOR x IN SELECT jsonb_array_elements_text(CASE WHEN jsonb_typeof(v) = 'array' THEN v ELSE jsonb_build_array(v) END) LOOP
                IF NOT EXISTS (SELECT 1 FROM player_licenses WHERE player_id = player AND code = x AND (expires_at IS NULL OR expires_at > now())) THEN
                    out := out || jsonb_build_object('key', 'license:' || x, 'text', 'licence: ' || coalesce((SELECT name FROM licenses WHERE code = x), x));
                END IF;
            END LOOP;
        WHEN 'items' THEN
            FOR x IN SELECT jsonb_array_elements_text(v) LOOP
                IF NOT EXISTS (SELECT 1 FROM inv_items i JOIN inventories n ON n.id = i.inventory_id WHERE n.player_id = player AND i.kind = x) THEN
                    out := out || jsonb_build_object('key', 'item:' || x, 'text', 'carry: ' || coalesce((SELECT label FROM item_kinds WHERE code = x), x));
                END IF;
            END LOOP;
        WHEN 'hq' THEN
            have := coalesce((SELECT sum(level) FROM hq_levels WHERE player_id = player), 0);
            IF (SELECT hq_property FROM player_empire WHERE player_id = player) IS NULL OR have < v::text::int THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', have, 'text', format('headquarters with %s upgrade levels', v));
            END IF;
        WHEN 'business' THEN
            IF NOT EXISTS (SELECT 1 FROM businesses WHERE player_id = player AND type = v #>> '{}') THEN
                out := out || jsonb_build_object('key', k, 'text', 'own a ' || lower(coalesce((SELECT name FROM business_types WHERE code = v #>> '{}'), v #>> '{}')));
            END IF;
        WHEN 'businesses' THEN
            have := (SELECT count(*) FROM businesses WHERE player_id = player);
            IF have < v::text::int THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', have, 'text', format('%s businesses', v));
            END IF;
        WHEN 'vehicle' THEN
            IF NOT EXISTS (SELECT 1 FROM vehicles x JOIN vehicle_models m ON m.code = x.model WHERE x.player_id = player AND m.class = v #>> '{}') THEN
                out := out || jsonb_build_object('key', k, 'text', 'own a vehicle: ' || (v #>> '{}'));
            END IF;
        WHEN 'org' THEN
            IF NOT EXISTS (SELECT 1 FROM org_members WHERE player_id = player) THEN
                out := out || jsonb_build_object('key', k, 'text', 'be in an organisation');
            END IF;
        WHEN 'properties' THEN
            have := (SELECT count(*) FROM properties WHERE owner_player_id = player);
            IF have < v::text::int THEN
                out := out || jsonb_build_object('key', k, 'need', v, 'have', have, 'text', format('own %s properties', v));
            END IF;
        WHEN 'account' THEN
            IF pl.is_guest THEN
                out := out || jsonb_build_object('key', k, 'text', 'a saved account (not a guest)');
            END IF;
        ELSE
            NULL;   -- unknown keys are ignored here and reported by the content tool
        END CASE;
    END LOOP;
    RETURN out;
END $$;

CREATE FUNCTION emp_req_ok(player bigint, req jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT jsonb_array_length(emp_req(player, req)) = 0 $$;

-- fails with what is missing, in words
CREATE FUNCTION emp_req_need(player bigint, req jsonb, what text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE miss jsonb := emp_req(player, req);
BEGIN
    IF jsonb_array_length(miss) > 0 THEN
        PERFORM api_fail(403, format('%s needs %s', what, (SELECT string_agg(x->>'text', ', ') FROM jsonb_array_elements(miss) x)));
    END IF;
END $$;

-- Where the player stands, for location-based content: the nearest named street, and the neighbourhood, district and
-- city of the nearest building.
CREATE FUNCTION emp_where(player bigint) RETURNS jsonb
LANGUAGE plpgsql STABLE AS $$
DECLARE here geometry := travel_position(player); r record; p record;
BEGIN
    IF here IS NULL THEN RETURN NULL; END IF;
    SELECT name, region_id INTO r FROM roads WHERE name IS NOT NULL AND geom && ST_Expand(here, 0.0015)
        ORDER BY geom <-> here LIMIT 1;
    SELECT hood_key, district_key, region_id INTO p FROM properties WHERE centroid && ST_Expand(here, 0.003)
        ORDER BY centroid <-> here LIMIT 1;
    RETURN jsonb_build_object(
        'street', r.name, 'streetKey', CASE WHEN r.name IS NOT NULL THEN r.region_id || ':' || lower(r.name) END,
        'hood', p.hood_key, 'district', p.district_key, 'region', coalesce(p.region_id, r.region_id),
        'country', (SELECT country FROM regions WHERE id = coalesce(p.region_id, r.region_id)),
        'lon', ST_X(here), 'lat', ST_Y(here));
END $$;

-- Hooks the later empire migrations fill in (CREATE OR REPLACE in 044 and 045); declared here so that functions written
-- before them can name them.
CREATE FUNCTION emp_event_mod(region integer, k text) RETURNS double precision LANGUAGE sql STABLE AS $$ SELECT 0::float8 $$;
CREATE FUNCTION emp_property_effect(prop bigint, k text) RETURNS double precision LANGUAGE sql STABLE AS $$ SELECT 0::float8 $$;
CREATE FUNCTION emp_territory_bonus(player bigint, place jsonb, what text) RETURNS double precision LANGUAGE sql STABLE AS $$ SELECT 0::float8 $$;
CREATE FUNCTION emp_influence_add(player bigint, place jsonb, amount double precision) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION emp_track(player bigint, counter text, amount double precision) RETURNS void LANGUAGE sql AS $$ SELECT $$;
CREATE FUNCTION emp_collect_drop(player bigint, tier integer) RETURNS text LANGUAGE sql AS $$ SELECT NULL::text $$;
CREATE FUNCTION emp_offline_hours(player bigint) RETURNS double precision LANGUAGE sql STABLE AS $$ SELECT setting_num('empire.offline_hours', 10) $$;
