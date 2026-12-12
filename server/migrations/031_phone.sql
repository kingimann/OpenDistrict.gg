-- The phone (owner, 2026-12-12: "add a phone the player can use, go from flip to iphone type phone users can
-- upgrade"; docs/PHONE.md).
--
-- Four kinds of phone, our own made-up models (no real brands or look-alikes; tests/brand_check.py reads
-- phone_models): a flip phone (calls and texts), a keypad phone (adds a simple map and notes), an early smartphone
-- (adds routes, bank, properties, jobs) and a modern smartphone (adds market, news and camera). Bought in person at a
-- shop with earned cash; a new phone takes the old one in part exchange. The battery runs down with time and use and
-- charges at home (or at a property the player owns); a dead phone does nothing. A phone can break (dropped while
-- carrying, in a fight), be repaired at a phone shop, be stolen (a gang fight) or lost (running from a failed crime).
--
-- Everything is decided here: which apps work depends on the phone held, its battery and its state; the page only
-- draws it (client/src/phone.ts). Phones become inventory items when the inventory lands (they carry a weight).

INSERT INTO settings (key, value) VALUES
    ('phone.trade_in', '0.25'),          -- part exchange: this share of the old phone's price, times its condition
    ('phone.repair_share', '0.35'),      -- a repair costs this share of the price, times the damage
    ('phone.repair_min', '15'),
    ('phone.cost.calls', '1.0'),         -- battery percent each use costs
    ('phone.cost.texts', '0.3'),
    ('phone.cost.camera', '1.0'),
    ('phone.cost.app', '0.5'),           -- every other app
    ('phone.drop_chance', '0.3'),        -- a failed carrying or dog-walk errand drops the phone ...
    ('phone.drop_damage', '30'),         -- ... and takes this much condition (0 is broken)
    ('phone.beating_damage', '40'),      -- a gang fight: the phone is hurt ...
    ('phone.steal_chance', '0.35'),      -- ... or taken
    ('phone.lose_chance', '0.08'),       -- running from a failed pickpocket or mugging: dropped and gone
    ('phone.more_time_minutes', '5'),    -- ask the person who gave an errand for more time (once an errand)
    ('phone.notes_max', '30'),
    ('phone.texts_keep', '60')           -- texts kept per player
ON CONFLICT (key) DO NOTHING;

-- The models. drain: battery percent an hour, charge: percent a minute on the charger. weight_g for the inventory.
CREATE TABLE phone_models (
    tier        smallint PRIMARY KEY CHECK (tier BETWEEN 1 AND 4),
    code        text NOT NULL UNIQUE,
    name        text NOT NULL,
    blurb       text NOT NULL,
    price       bigint NOT NULL,
    drain       double precision NOT NULL,
    charge      double precision NOT NULL,
    apps        text[] NOT NULL,
    weight_g    integer NOT NULL
);
ALTER TABLE phone_models ENABLE ROW LEVEL SECURITY;
INSERT INTO phone_models (tier, code, name, blurb, price, drain, charge, apps, weight_g) VALUES
    (1, 'flip', 'Clamby Flip', 'Flip it open to call or text. The battery lasts for days.', 60, 1.0, 2.5,
        ARRAY['calls', 'texts'], 110),
    (2, 'keypad', 'Brickle K3', 'A tough keypad phone with a little map and a notes list.', 180, 1.5, 2.0,
        ARRAY['calls', 'texts', 'map', 'notes'], 95),
    (3, 'smart', 'Slabbit S', 'An early touch screen: routes, your bank, your properties and jobs nearby.', 650, 3.5, 1.6,
        ARRAY['calls', 'texts', 'map', 'notes', 'routes', 'bank', 'properties', 'jobs'], 140),
    (4, 'modern', 'Glimmer Pro', 'Edge to edge glass: the property market, the news and a camera.', 1600, 4.5, 2.2,
        ARRAY['calls', 'texts', 'map', 'notes', 'routes', 'bank', 'properties', 'jobs', 'market', 'news', 'camera'], 175);

-- A player's phones: one held at a time; the others are what became of earlier ones.
CREATE TABLE player_phones (
    id              bigserial PRIMARY KEY,
    player_id       bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    tier            smallint NOT NULL REFERENCES phone_models(tier),
    number          text NOT NULL,
    state           text NOT NULL DEFAULT 'held' CHECK (state IN ('held', 'broken', 'stolen', 'lost', 'traded')),
    battery         double precision NOT NULL DEFAULT 80 CHECK (battery BETWEEN 0 AND 100),
    battery_at      timestamptz NOT NULL DEFAULT now(),
    condition       integer NOT NULL DEFAULT 100 CHECK (condition BETWEEN 0 AND 100),
    charging_since  timestamptz,
    charging_at     bigint REFERENCES properties(id) ON DELETE SET NULL,
    bought_at       timestamptz NOT NULL DEFAULT now(),
    paid            bigint NOT NULL,
    gone_at         timestamptz,
    gone_why        text
);
-- one phone in hand (held or broken: a broken phone is still yours until replaced)
CREATE UNIQUE INDEX player_phones_one ON player_phones (player_id) WHERE state IN ('held', 'broken');
ALTER TABLE player_phones ENABLE ROW LEVEL SECURITY;

-- Texts: from people (an errand giver, a contact), the police, or the game; and what the player sent.
CREATE TABLE phone_texts (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    who         text NOT NULL,          -- a street contact's ped id, or 'police', 'taxi', 'network'
    who_name    text NOT NULL,
    mine        boolean NOT NULL DEFAULT false,
    body        text NOT NULL,
    at          timestamptz NOT NULL DEFAULT now(),
    read_at     timestamptz
);
CREATE INDEX phone_texts_player ON phone_texts (player_id, id DESC);
ALTER TABLE phone_texts ENABLE ROW LEVEL SECURITY;

CREATE TABLE phone_notes (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    body        text NOT NULL,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX phone_notes_player ON phone_notes (player_id, id DESC);
ALTER TABLE phone_notes ENABLE ROW LEVEL SECURITY;

ALTER TABLE street_tasks ADD COLUMN more_time boolean NOT NULL DEFAULT false;
ALTER TABLE street_contacts ADD COLUMN called_at timestamptz;

-- A text to the player (kept to phone.texts_keep).
CREATE FUNCTION phone_text(player bigint, who text, who_name text, body text, mine boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO phone_texts (player_id, who, who_name, body, mine) VALUES (player, who, who_name, left(body, 300), mine);
    DELETE FROM phone_texts WHERE player_id = player AND id <= (SELECT id FROM phone_texts WHERE player_id = player
        ORDER BY id DESC OFFSET setting_num('phone.texts_keep', 60)::int LIMIT 1);
END $$;

-- The phone in hand, its battery brought up to now: down with time; up while on the charger, until the player
-- walked away (the first journey since it went on) or it was full.
CREATE FUNCTION phone_settle(player bigint) RETURNS player_phones
LANGUAGE plpgsql AS $$
DECLARE ph player_phones; m phone_models; left_at timestamptz; b double precision;
BEGIN
    SELECT * INTO ph FROM player_phones WHERE player_id = player AND state IN ('held', 'broken') FOR UPDATE;
    IF ph.id IS NULL THEN
        RETURN ph;
    END IF;
    SELECT * INTO m FROM phone_models WHERE tier = ph.tier;
    b := ph.battery;
    IF ph.charging_since IS NOT NULL THEN
        SELECT min(depart_at) INTO left_at FROM trips WHERE player_id = player AND depart_at > ph.charging_since AND status <> 'cancelled';
        IF left_at IS NULL OR left_at > now() THEN
            b := least(100, b + m.charge * extract(epoch FROM now() - ph.battery_at) / 60);
            UPDATE player_phones SET battery = b, battery_at = now() WHERE id = ph.id RETURNING * INTO ph;
            RETURN ph;
        END IF;
        b := least(100, b + m.charge * greatest(0, extract(epoch FROM left_at - ph.battery_at)) / 60);
        b := greatest(0, b - m.drain * extract(epoch FROM now() - left_at) / 3600);
        UPDATE player_phones SET battery = b, battery_at = now(), charging_since = NULL, charging_at = NULL
        WHERE id = ph.id RETURNING * INTO ph;
        RETURN ph;
    END IF;
    b := greatest(0, b - m.drain * extract(epoch FROM now() - ph.battery_at) / 3600);
    UPDATE player_phones SET battery = b, battery_at = now() WHERE id = ph.id RETURNING * INTO ph;
    RETURN ph;
END $$;

CREATE FUNCTION phone_model_json(m phone_models) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('tier', m.tier, 'code', m.code, 'name', m.name, 'blurb', m.blurb, 'price', m.price,
        'apps', to_jsonb(m.apps), 'hours', round(100 / m.drain), 'weightG', m.weight_g)
$$;

CREATE FUNCTION phone_json(ph player_phones) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN ph.id IS NULL THEN NULL ELSE jsonb_build_object('id', ph.id, 'tier', ph.tier, 'code', m.code, 'name', m.name,
        'number', ph.number, 'state', ph.state, 'battery', round(ph.battery::numeric, 1)::double precision,
        'charging', ph.charging_since IS NOT NULL, 'condition', ph.condition,
        'apps', to_jsonb(CASE WHEN ph.state = 'held' AND ph.battery > 0 THEN m.apps ELSE ARRAY[]::text[] END),
        'unread', (SELECT count(*) FROM phone_texts t WHERE t.player_id = ph.player_id AND NOT t.mine AND t.read_at IS NULL)) END
    FROM phone_models m WHERE m.tier = ph.tier
$$;

-- GET /api/phone/status: the phone in hand (or null), what became of the last one if it is gone, and the models.
CREATE FUNCTION phone_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); last player_phones;
BEGIN
    SELECT * INTO last FROM player_phones WHERE player_id = player ORDER BY id DESC LIMIT 1;
    RETURN jsonb_build_object('phone', phone_json(ph),
        'gone', CASE WHEN ph.id IS NULL AND last.state IN ('stolen', 'lost') THEN last.gone_why END,
        'models', (SELECT jsonb_agg(phone_model_json(m) ORDER BY m.tier) FROM phone_models m));
END $$;

-- A property where the player is now (presence.metres): `prop` if given, else the nearest one that fits. A shop
-- (cats) to buy or repair a phone; for charging (cats NULL) home or a property the player owns.
CREATE FUNCTION phone_at(player bigint, prop bigint, cats text[]) RETURNS properties
LANGUAGE plpgsql AS $$
DECLARE p properties; pl players;
BEGIN
    SELECT * INTO pl FROM players WHERE id = player;
    IF prop IS NULL AND pl.loc IS NOT NULL AND NOT EXISTS (SELECT 1 FROM trips WHERE player_id = player AND status = 'moving') THEN
        SELECT x.id INTO prop FROM properties x
        WHERE x.footprint && ST_Expand(pl.loc, 0.002)
          AND ST_DWithin(x.footprint::geography, pl.loc::geography, setting_num('presence.metres', 60))
          AND CASE WHEN cats IS NULL THEN x.owner_player_id = player OR x.id = pl.home_property_id ELSE x.category = ANY (cats) END
        ORDER BY ST_Distance(x.footprint::geography, pl.loc::geography) LIMIT 1;
    END IF;
    IF prop IS NULL THEN
        PERFORM api_fail(403, CASE WHEN cats IS NULL THEN 'go home (or to a place you own) to charge it' ELSE 'go to a shop first' END);
    END IF;
    SELECT * INTO p FROM properties WHERE id = prop;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such place');
    END IF;
    IF cats IS NOT NULL AND NOT p.category = ANY (cats) THEN
        PERFORM api_fail(409, 'they don''t sell or fix phones here: find a shop');
    END IF;
    IF NOT travel_near(player, prop, setting_num('presence.metres', 60)) THEN
        PERFORM api_fail(403, 'go there first');
    END IF;
    RETURN p;
END $$;

-- POST /api/phone/buy {tier, property?}: at a shop (the one given, or the nearest); the phone in hand is taken in part exchange.
CREATE FUNCTION phone_buy(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE m phone_models; old player_phones := phone_settle(player); credit bigint := 0; cost bigint; bal bigint; nr text;
        om phone_models; ph player_phones;
BEGIN
    SELECT * INTO m FROM phone_models WHERE tier = (body->>'tier')::int;
    IF m.tier IS NULL THEN
        PERFORM api_fail(400, 'which phone?');
    END IF;
    PERFORM phone_at(player, (body->>'property')::bigint, ARRAY['retail', 'complex']);
    IF old.id IS NOT NULL AND old.tier = m.tier AND old.state = 'held' THEN
        PERFORM api_fail(409, 'you already have that phone');
    END IF;
    IF old.id IS NOT NULL THEN
        SELECT * INTO om FROM phone_models WHERE tier = old.tier;
        credit := round(om.price * setting_num('phone.trade_in', 0.25) * old.condition / 100.0);
    END IF;
    cost := greatest(0, m.price - credit);
    UPDATE players SET cash = cash - cost WHERE id = player AND cash >= cost RETURNING cash INTO bal;
    IF bal IS NULL THEN
        PERFORM api_fail(402, format('not enough cash: it costs $%s', cost));
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cost, bal, 'phone');
    IF old.id IS NOT NULL THEN
        UPDATE player_phones SET state = 'traded', gone_at = now(), gone_why = 'part exchange', charging_since = NULL
        WHERE id = old.id;
        nr := old.number;   -- the number moves to the new phone
    ELSE
        nr := '555-' || lpad((1000 + floor(random() * 9000))::text, 4, '0');
    END IF;
    INSERT INTO player_phones (player_id, tier, number, paid, battery) VALUES (player, m.tier, nr, cost, 80) RETURNING * INTO ph;
    IF old.id IS NULL THEN
        PERFORM phone_text(player, 'network', 'Network', format('Welcome! Your number is %s. Charge your phone at home.', nr));
    END IF;
    RETURN jsonb_build_object('phone', phone_json(ph), 'paid', cost, 'credit', credit, 'cash', bal);
END $$;

-- POST /api/phone/charge {property?}: on the charger at home (the place you rent) or at a property you own.
CREATE FUNCTION phone_charge(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); p properties;
BEGIN
    IF ph.id IS NULL THEN
        PERFORM api_fail(404, 'you have no phone');
    END IF;
    IF ph.state = 'broken' THEN
        PERFORM api_fail(409, 'it is broken: get it repaired at a phone shop');
    END IF;
    p := phone_at(player, (body->>'property')::bigint, NULL);
    IF p.owner_player_id IS DISTINCT FROM player AND (SELECT home_property_id FROM players WHERE id = player) IS DISTINCT FROM p.id THEN
        PERFORM api_fail(403, 'charge it at home or at a place you own');
    END IF;
    UPDATE player_phones SET charging_since = now(), charging_at = p.id, battery_at = now() WHERE id = ph.id RETURNING * INTO ph;
    RETURN jsonb_build_object('phone', phone_json(ph));
END $$;

-- POST /api/phone/repair {property?}: at a shop, for a share of the price by how damaged it is.
CREATE FUNCTION phone_repair(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); m phone_models; cost bigint; bal bigint;
BEGIN
    IF ph.id IS NULL THEN
        PERFORM api_fail(404, 'you have no phone');
    END IF;
    IF ph.condition >= 100 THEN
        PERFORM api_fail(409, 'nothing to fix');
    END IF;
    PERFORM phone_at(player, (body->>'property')::bigint, ARRAY['retail', 'complex']);
    SELECT * INTO m FROM phone_models WHERE tier = ph.tier;
    cost := greatest(setting_num('phone.repair_min', 15)::bigint, round(m.price * setting_num('phone.repair_share', 0.35) * (100 - ph.condition) / 100.0));
    UPDATE players SET cash = cash - cost WHERE id = player AND cash >= cost RETURNING cash INTO bal;
    IF bal IS NULL THEN
        PERFORM api_fail(402, format('not enough cash: the repair costs $%s', cost));
    END IF;
    INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cost, bal, 'phone_repair');
    UPDATE player_phones SET condition = 100, state = 'held' WHERE id = ph.id RETURNING * INTO ph;
    RETURN jsonb_build_object('phone', phone_json(ph), 'paid', cost, 'credit', 0, 'cash', bal);
END $$;

-- Something happened to the phone in hand: 'drop' (condition), 'beating' (hurt or taken), 'run' (lost). The line
-- to tell the player, or NULL if nothing happened.
CREATE FUNCTION phone_knock(player bigint, what text) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); hurt integer;
BEGIN
    IF ph.id IS NULL THEN
        RETURN NULL;
    END IF;
    IF what = 'beating' AND random() < setting_num('phone.steal_chance', 0.35) THEN
        UPDATE player_phones SET state = 'stolen', gone_at = now(), gone_why = 'Taken in a fight on the street.', charging_since = NULL WHERE id = ph.id;
        RETURN 'They took your phone too.';
    ELSIF what = 'run' AND random() < setting_num('phone.lose_chance', 0.08) THEN
        UPDATE player_phones SET state = 'lost', gone_at = now(), gone_why = 'Dropped while running away.', charging_since = NULL WHERE id = ph.id;
        RETURN 'You dropped your phone running away.';
    ELSIF what = 'drop' AND random() >= setting_num('phone.drop_chance', 0.3) THEN
        RETURN NULL;
    ELSIF what = 'run' THEN
        RETURN NULL;
    END IF;
    hurt := setting_num(CASE what WHEN 'beating' THEN 'phone.beating_damage' ELSE 'phone.drop_damage' END, 30)::int;
    UPDATE player_phones SET condition = greatest(0, condition - hurt),
        state = CASE WHEN condition - hurt <= 0 THEN 'broken' ELSE state END,
        charging_since = CASE WHEN condition - hurt <= 0 THEN NULL ELSE charging_since END
    WHERE id = ph.id RETURNING * INTO ph;
    RETURN CASE WHEN ph.state = 'broken' THEN 'Your phone smashed: get it repaired at a phone shop.' ELSE 'Your phone got knocked about.' END;
END $$;

-- A list row for the apps: one shape for contacts, texts, notes, payments, properties, jobs, listings and news.
CREATE FUNCTION phone_item(id text, title text, sub text, value text, lon double precision DEFAULT NULL,
                           lat double precision DEFAULT NULL, unread boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('id', id, 'title', title, 'sub', coalesce(sub, ''), 'value', value,
        'lon', round(lon::numeric, 7)::double precision, 'lat', round(lat::numeric, 7)::double precision, 'unread', unread)
$$;

CREATE FUNCTION phone_reply(app text, ph player_phones, line text, items jsonb DEFAULT '[]', places jsonb DEFAULT '[]')
RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('app', app, 'line', line, 'items', coalesce(items, '[]'), 'places', coalesce(places, '[]'),
        'phone', phone_json(ph))
$$;

-- Where the player is, home, and the errand under way: for the map and routes apps.
CREATE FUNCTION phone_places(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_agg(x) FROM (
        SELECT phone_item('me', 'You are here', NULL, NULL, ST_X(travel_position(player)), ST_Y(travel_position(player))) x
        WHERE travel_position(player) IS NOT NULL
        UNION ALL
        SELECT phone_item('home', 'Home', coalesce(nullif(concat_ws(' ', p.housenumber, p.street), ''), 'P-' || p.id), 'P-' || p.id,
            ST_X(p.centroid), ST_Y(p.centroid))
        FROM players pl JOIN properties p ON p.id = pl.home_property_id WHERE pl.id = player
        UNION ALL
        SELECT phone_item('errand', 'Errand', t.label, NULL, ST_X(t.dest), ST_Y(t.dest))
        FROM street_tasks t WHERE t.player_id = player AND t.done_at IS NULL AND t.expires_at > now()) s
$$;

-- POST /api/phone/app {app, ...}: use an app. It must be on the phone in hand, which must work and have battery.
CREATE FUNCTION phone_app(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ph player_phones := phone_settle(player); m phone_models; app text := coalesce(body->>'app', ''); act text := coalesce(body->>'do', 'open');
        cost double precision; items jsonb; line text; whom text := coalesce(body->>'to', ''); c street_contacts; t street_tasks;
        here geometry := travel_position(player); txt text; n integer; w integer;
BEGIN
    IF ph.id IS NULL THEN
        PERFORM api_fail(404, 'you have no phone: buy one at a phone shop');
    END IF;
    IF ph.state = 'broken' THEN
        PERFORM api_fail(409, 'the screen is smashed: get it repaired at a phone shop');
    END IF;
    SELECT * INTO m FROM phone_models WHERE tier = ph.tier;
    IF NOT app = ANY (m.apps) THEN
        PERFORM api_fail(403, format('the %s has no %s app: a better phone does', m.name, app));
    END IF;
    IF ph.battery <= 0 THEN
        PERFORM api_fail(409, 'the battery is dead: charge it at home');
    END IF;
    cost := setting_num('phone.cost.' || CASE WHEN app IN ('calls', 'texts', 'camera') THEN app ELSE 'app' END, 0.5);
    IF act = 'open' AND app IN ('calls', 'texts') THEN
        cost := 0;   -- looking at the list is free; calling and sending cost
    END IF;
    UPDATE player_phones SET battery = greatest(0, battery - cost) WHERE id = ph.id RETURNING * INTO ph;

    IF app = 'calls' THEN
        IF act = 'open' THEN
            -- who you can call: the police, a taxi, the person whose errand you are doing, people you know
            SELECT jsonb_agg(x) INTO items FROM (
                SELECT phone_item('police', 'Police', 'Non-emergency line', NULL) x
                UNION ALL SELECT phone_item('taxi', 'Taxi', 'City cabs', NULL)
                UNION ALL SELECT phone_item(t2.ped, coalesce(c2.name, 'Errand'), 'Your errand: ' || t2.label, 'errand')
                    FROM street_tasks t2 LEFT JOIN street_contacts c2 ON c2.player_id = player AND c2.ped = t2.ped
                    WHERE t2.player_id = player AND t2.done_at IS NULL AND t2.expires_at > now()
                UNION ALL SELECT * FROM (SELECT phone_item(c3.ped, c3.name, CASE WHEN c3.recruited THEN 'With you' ELSE 'Knows you' END, NULL) x
                    FROM street_contacts c3 WHERE c3.player_id = player AND (c3.rel >= 1 OR c3.recruited)
                      AND c3.ped NOT IN (SELECT ped FROM street_tasks WHERE player_id = player AND done_at IS NULL)
                    ORDER BY c3.recruited DESC, c3.rel DESC LIMIT 20) k) s;
            RETURN phone_reply(app, ph, NULL, items);
        END IF;
        IF whom = 'police' THEN
            w := street_wanted(player);
            line := CASE WHEN (SELECT jailed_until > now() FROM players WHERE id = player) THEN 'You get one call from in here, and this was it.'
                WHEN w > 0 THEN format('"Police. ... Wait, we know that voice. %s stars and you call us? Turn yourself in."', w)
                ELSE '"Police, non-emergency. Thanks for calling. Keep your eyes open out there."' END;
        ELSIF whom = 'taxi' THEN
            line := CASE WHEN (SELECT enabled FROM travel_modes WHERE mode = 'taxi')
                THEN '"City cabs. Pick where you''re going on the map and choose Taxi."'
                ELSE '"City cabs. Sorry, no cars running in your part of town yet."' END;
        ELSE
            SELECT * INTO t FROM street_tasks WHERE player_id = player AND ped = whom AND done_at IS NULL AND expires_at > now();
            SELECT * INTO c FROM street_contacts WHERE player_id = player AND ped = whom;
            IF c.ped IS NULL AND t.id IS NULL THEN
                PERFORM api_fail(404, 'you don''t have their number');
            END IF;
            IF t.id IS NOT NULL AND act = 'more_time' THEN
                IF t.more_time THEN
                    line := format('"%s"', 'I already gave you more time. Hurry up!');
                ELSE
                    UPDATE street_tasks SET more_time = true, expires_at = expires_at + make_interval(mins => setting_num('phone.more_time_minutes', 5)::int)
                    WHERE id = t.id;
                    line := format('"Fine, %s more minutes. Don''t let me down."', setting_num('phone.more_time_minutes', 5));
                END IF;
            ELSIF t.id IS NOT NULL THEN
                line := format('"Where are you? It''s %s, about %s m from you. %s minutes left."', t.label,
                    round(ST_Distance(here::geography, t.dest::geography)), ceil(extract(epoch FROM t.expires_at - now()) / 60));
            ELSIF c.mood = 'angry' OR c.rel < 0 THEN
                line := format('%s doesn''t pick up.', c.name);
            ELSE
                IF c.called_at IS NULL OR c.called_at < now() - interval '1 day' THEN
                    UPDATE street_contacts SET rel = least(10, rel + 1), called_at = now() WHERE player_id = player AND ped = whom;
                END IF;
                SELECT l.line INTO txt FROM street_lines l WHERE l.mood = c.mood AND NOT l.night ORDER BY random() LIMIT 1;
                line := format('%s: "Good to hear from you. %s"', c.name, coalesce(txt, ''));
            END IF;
        END IF;
        RETURN phone_reply(app, ph, line, NULL);
    ELSIF app = 'texts' THEN
        IF act = 'send' THEN
            -- the player sends one of a few set messages to someone they know; they may answer
            txt := CASE body->>'say' WHEN 'hi' THEN 'Hi! How are you?' WHEN 'omw' THEN 'On my way.' WHEN 'thanks' THEN 'Thanks!' ELSE NULL END;
            SELECT * INTO c FROM street_contacts WHERE player_id = player AND ped = whom;
            IF txt IS NULL OR c.ped IS NULL THEN
                PERFORM api_fail(400, 'send hi, omw or thanks to someone you know');
            END IF;
            PERFORM phone_text(player, c.ped, c.name, txt, true);
            IF c.mood <> 'angry' AND c.rel >= 0 THEN
                PERFORM phone_text(player, c.ped, c.name, CASE body->>'say' WHEN 'omw' THEN 'Great, see you soon.'
                    WHEN 'thanks' THEN 'Any time.' ELSE 'Not bad! You?' END);
            END IF;
        END IF;
        UPDATE phone_texts SET read_at = now() WHERE player_id = player AND read_at IS NULL;   -- the list is open: all read
        SELECT jsonb_agg(phone_item(x.id::text, CASE WHEN x.mine THEN 'To ' || x.who_name ELSE x.who_name END, x.body,
                   to_char(x.at AT TIME ZONE 'UTC', 'HH24:MI'), NULL, NULL, false) ORDER BY x.id DESC)
        INTO items FROM (SELECT * FROM phone_texts WHERE player_id = player ORDER BY id DESC LIMIT 30) x;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app = 'notes' THEN
        IF act = 'add' THEN
            txt := left(btrim(regexp_replace(coalesce(body->>'text', ''), '[[:cntrl:]<>]', '', 'g')), 140);
            IF txt = '' THEN
                PERFORM api_fail(400, 'write something first');
            END IF;
            SELECT count(*) INTO n FROM phone_notes WHERE player_id = player;
            IF n >= setting_num('phone.notes_max', 30) THEN
                PERFORM api_fail(409, 'your notes are full: delete one first');
            END IF;
            INSERT INTO phone_notes (player_id, body) VALUES (player, txt);
        ELSIF act = 'delete' THEN
            n := (body->>'id')::bigint;
            DELETE FROM phone_notes WHERE player_id = player AND id = n;
        END IF;
        SELECT jsonb_agg(phone_item(x.id::text, x.body, to_char(x.at AT TIME ZONE 'UTC', 'DD Mon HH24:MI'), NULL) ORDER BY x.id DESC)
        INTO items FROM phone_notes x WHERE x.player_id = player;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app IN ('map', 'routes') THEN
        RETURN phone_reply(app, ph, NULL, NULL, phone_places(player));
    ELSIF app = 'bank' THEN
        SELECT jsonb_agg(phone_item(x.id::text, initcap(replace(x.kind, '_', ' ')), to_char(x.created_at AT TIME ZONE 'UTC', 'DD Mon HH24:MI'),
                   CASE WHEN x.amount >= 0 THEN '+$' ELSE '-$' END || abs(x.amount)) ORDER BY x.id DESC)
        INTO items FROM (SELECT * FROM ledger WHERE player_id = player AND amount <> 0 ORDER BY id DESC LIMIT 20) x;
        RETURN phone_reply(app, ph, format('Balance: $%s', (SELECT cash FROM players WHERE id = player)), items);
    ELSIF app = 'properties' THEN
        SELECT jsonb_agg(phone_item(p.id::text, coalesce(p.name, nullif(concat_ws(' ', p.housenumber, p.street), ''), 'P-' || p.id),
                   c2.label || ' · level ' || p.level, '$' || round(property_income(p)) || '/h', ST_X(p.centroid), ST_Y(p.centroid)) ORDER BY p.id)
        INTO items FROM properties p JOIN categories c2 ON c2.code = p.category WHERE p.owner_player_id = player;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app = 'jobs' THEN
        IF here IS NULL THEN
            PERFORM api_fail(409, 'choose where you start first');
        END IF;
        SELECT jsonb_agg(x ORDER BY (x->>'value')) INTO items FROM (
            SELECT phone_item(p.id::text, coalesce(p.name, nullif(concat_ws(' ', p.housenumber, p.street), ''), 'P-' || p.id),
                       j.label || ' · ' || round(ST_Distance(p.centroid::geography, here::geography)) || ' m', '$' || j.pay,
                       ST_X(p.centroid), ST_Y(p.centroid)) x
            FROM properties p JOIN job_kinds j ON j.category = p.category
            WHERE p.centroid && ST_Expand(here, 0.02) AND ST_DWithin(p.centroid::geography, here::geography, 1500)
            ORDER BY p.centroid <-> here LIMIT 12) s;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app = 'market' THEN
        IF here IS NULL THEN
            PERFORM api_fail(409, 'choose where you start first');
        END IF;
        SELECT jsonb_agg(x) INTO items FROM (
            SELECT phone_item(p.id::text, coalesce(p.name, nullif(concat_ws(' ', p.housenumber, p.street), ''), 'P-' || p.id),
                       c2.label || ' · ' || round(ST_Distance(p.centroid::geography, here::geography)) || ' m', '$' || property_value(p),
                       ST_X(p.centroid), ST_Y(p.centroid)) x
            FROM properties p JOIN categories c2 ON c2.code = p.category
            WHERE p.owner_player_id IS NULL AND p.centroid && ST_Expand(here, 0.03) AND ST_DWithin(p.centroid::geography, here::geography, 2000)
            ORDER BY property_value(p) LIMIT 12) s;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app = 'news' THEN
        SELECT jsonb_agg(phone_item(e.id::text, CASE e.kind WHEN 'property.owner' THEN 'Property changes hands'
                WHEN 'property.seized' THEN 'Property seized for unpaid tax' WHEN 'bills.lien' THEN 'Tax lien on a property'
                WHEN 'home.evicted' THEN 'Tenant evicted' WHEN 'job.paid' THEN 'Someone got paid for a day''s work'
                ELSE initcap(replace(replace(e.kind, '.', ' '), '_', ' ')) END,
                to_char(e.created_at AT TIME ZONE 'UTC', 'DD Mon HH24:MI'), NULL) ORDER BY e.id DESC)
        INTO items FROM (SELECT * FROM events WHERE (player_id IS NULL OR player_id = player) AND kind NOT IN ('map.tile', 'travel.arrived')
                         ORDER BY id DESC LIMIT 15) e;
        RETURN phone_reply(app, ph, NULL, items);
    ELSIF app = 'camera' THEN
        IF here IS NULL THEN
            PERFORM api_fail(409, 'choose where you start first');
        END IF;
        RETURN phone_reply(app, ph, 'Click.', NULL, phone_places(player));
    END IF;
    PERFORM api_fail(400, 'no such app');
END $$;

-- /api/phone/*: the router both servers use.
CREATE FUNCTION phone_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path = '/api/phone/status' AND method = 'GET' THEN
        RETURN phone_status(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/phone/buy' THEN RETURN phone_buy(player, body);
        WHEN '/api/phone/charge' THEN RETURN phone_charge(player, body);
        WHEN '/api/phone/unplug' THEN
            PERFORM phone_settle(player);
            UPDATE player_phones SET charging_since = NULL, charging_at = NULL WHERE player_id = player AND state IN ('held', 'broken');
            RETURN phone_status(player);
        WHEN '/api/phone/repair' THEN RETURN phone_repair(player, body);
        WHEN '/api/phone/app' THEN RETURN phone_app(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- The phone and the street: an errand's giver texts; a gang fight can hurt or take the phone; running from a failed
-- crime can lose it; a failed carrying or dog-walk errand can drop it. 030's router wrapped once more.
ALTER FUNCTION street_beating(bigint, text) RENAME TO street_beating_028;
CREATE FUNCTION street_beating(player bigint, gang text) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE took bigint := street_beating_028(player, gang);
BEGIN
    PERFORM set_config('openwar.phone_line', coalesce(phone_knock(player, 'beating'), ''), true);
    RETURN took;
END $$;

ALTER FUNCTION street_request(bigint, text, text, jsonb) RENAME TO street_request_030;
CREATE FUNCTION street_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := street_request_030(player, method, path, body); extra text; t street_tasks; c street_contacts;
BEGIN
    IF player = 0 OR method <> 'POST' THEN
        RETURN r;
    END IF;
    IF path = '/api/street/resolve' AND NOT coalesce((r->>'success')::boolean, true) THEN
        extra := nullif(current_setting('openwar.phone_line', true), '');
        IF extra IS NULL AND r->>'line' NOT LIKE 'that was not a real try%' THEN
            extra := phone_knock(player, 'run');
        END IF;
    ELSIF path = '/api/street/resolve' THEN
        extra := nullif(current_setting('openwar.phone_line', true), '');
    ELSIF path = '/api/street/errand/finish' AND NOT coalesce((r->>'success')::boolean, true)
          AND r->>'game' = 'timing' AND r->>'line' NOT LIKE 'That was not a real try%' THEN
        extra := phone_knock(player, 'drop');
    ELSIF path = '/api/street/act' AND r->>'action' = 'hire' AND r->'task' IS NOT NULL AND r->>'task' <> 'null' THEN
        -- the person who gave the errand texts the details (once)
        SELECT * INTO t FROM street_tasks WHERE id = (r->'task'->>'id')::bigint;
        SELECT * INTO c FROM street_contacts WHERE player_id = player AND ped = t.ped;
        IF t.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM phone_texts WHERE player_id = player AND who = t.ped AND at >= t.created_at) THEN
            PERFORM phone_text(player, t.ped, coalesce(c.name, 'Someone'), format('It''s %s. The place is %s. $%s when it''s done.',
                coalesce(c.name, 'me'), t.label, t.pay));
        END IF;
    END IF;
    IF extra IS NOT NULL AND r ? 'line' THEN
        r := r || jsonb_build_object('line', (r->>'line') || ' ' || extra);
    END IF;
    RETURN r;
END $$;

-- api_route as before, with /api/phone/* in front (the SQL API; the OkayScript server routes it in game/api.okay).
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_030;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/phone/%' THEN
        RETURN phone_request(api_player_of(token), method, path, body);
    END IF;
    RETURN api_route_030(method, path, query, body, token, ip);
END $$;

-- Old texts of removed players go with them (ON DELETE CASCADE); notes and phones too.

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'phone\_%' OR p.proname LIKE 'street\_%'
                   OR p.proname LIKE 'api\_route%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
