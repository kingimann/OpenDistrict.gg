-- 015_guest_rules: what guests may do (owner, 2026-12-12: "guest users should not appear on leaderboards unless they
-- register an account"; "they should be restricted with what they can do"). The rules live here once, for both the
-- OkayScript server and the SQL API: guest_rules says which actions a guest may take (tunable by an admin without a
-- release), guest_can() is what both ask before acting, and a trigger on players holds guests to the cash and level
-- caps whatever paid them (income, sales, the admin). Saving progress (POST /api/claim) lifts every rule and cap: the
-- level is worked out again from the XP earned while capped. Guests are left off every leaderboard.

CREATE TABLE IF NOT EXISTS guest_rules (
    action  text PRIMARY KEY,
    allowed boolean NOT NULL,
    message text NOT NULL          -- shown to the guest when the action is refused: "Create an account to ..."
);
ALTER TABLE guest_rules ENABLE ROW LEVEL SECURITY;

-- Actions that exist today are checked now (buy_property, leaderboard); the others are checked by each feature as it
-- arrives (vehicles, flights, chat, organisations, reports...), so the table already holds the owner's full list.
INSERT INTO guest_rules (action, allowed, message) VALUES
    ('buy_property',     false, 'Create an account to buy property'),
    ('bid',              false, 'Create an account to bid on property'),
    ('trade',            false, 'Create an account to trade with other players'),
    ('send_money',       false, 'Create an account to send or receive money'),
    ('chat',             false, 'Create an account to message other players'),
    ('organization',     false, 'Create an account to join or start an organisation'),
    ('territory',        false, 'Create an account to fight for territory'),
    ('pvp',              false, 'Create an account to take on other players'),
    ('buy_vehicle',      false, 'Create an account to buy a vehicle'),
    ('fly',              false, 'Create an account to fly'),
    ('intercity_train',  false, 'Create an account to take trains between cities'),
    ('extra_residence',  false, 'Create an account to have more than one home'),
    ('report',           false, 'Create an account to send property reports'),
    ('name_business',    false, 'Create an account to name your business'),
    ('leaderboard',      false, 'Create an account to appear on the leaderboard'),
    ('rent_starter',     true,  ''),
    ('walk',             true,  ''),
    ('public_transport', true,  ''),
    ('local_jobs',       true,  '')
ON CONFLICT (action) DO NOTHING;

INSERT INTO settings (key, value) VALUES ('guest.cash_cap', '25000'), ('guest.level_cap', '5')
ON CONFLICT (key) DO NOTHING;

-- Whether `player` may take `action`: accounts always; guests when guest_rules allows it (an action not listed is
-- refused to guests, so a new feature is closed to them until it is listed).
CREATE OR REPLACE FUNCTION guest_can(player bigint, action text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT NOT coalesce((SELECT is_guest FROM players WHERE id = player), false)
        OR coalesce((SELECT allowed FROM guest_rules r WHERE r.action = guest_can.action), false)
$$;

-- The message for a refused action.
CREATE OR REPLACE FUNCTION guest_message(action text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT coalesce(nullif((SELECT message FROM guest_rules r WHERE r.action = guest_message.action), ''),
                    'Create an account to do this')
$$;

-- The caps: a new guest starts with the starting cash or the cap, whichever is less; a guest's cash does not rise above
-- guest.cash_cap (it may already be above it, e.g. the old starting cash:
-- then it cannot rise at all) and the level stops at guest.level_cap (XP keeps counting). Claiming lifts both.
CREATE OR REPLACE FUNCTION guest_caps() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE cap bigint; lcap integer;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.is_guest THEN
            NEW.cash := least(NEW.cash, setting_num('guest.cash_cap', 25000)::bigint);
        END IF;
        RETURN NEW;
    END IF;
    IF NEW.is_guest THEN
        cap := setting_num('guest.cash_cap', 25000)::bigint;
        lcap := setting_num('guest.level_cap', 5)::integer;
        IF NEW.cash > OLD.cash AND NEW.cash > cap THEN
            NEW.cash := greatest(OLD.cash, cap);
        END IF;
        IF NEW.level > lcap AND NEW.level > OLD.level THEN
            NEW.level := greatest(OLD.level, lcap);
        END IF;
    ELSIF OLD.is_guest THEN
        NEW.level := greatest(NEW.level, floor(sqrt(NEW.xp / 250.0))::int + 1);
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS players_guest_caps ON players;
CREATE TRIGGER players_guest_caps BEFORE INSERT OR UPDATE OF cash, level, is_guest ON players
    FOR EACH ROW EXECUTE FUNCTION guest_caps();

-- The SQL API's leaderboard without guests (the OkayScript one is in game/economy.okay).
CREATE OR REPLACE FUNCTION api_leaderboard(region bigint, lim bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(x ORDER BY x."netWorth" DESC), '[]') FROM (
        SELECT pl.id, pl.username, pl.level, pl.cash,
               pl.cash + coalesce(sum(property_value(p)), 0) AS "netWorth", count(p.id) AS properties
        FROM players pl LEFT JOIN properties p ON p.owner_player_id = pl.id AND (region = 0 OR p.region_id = region)
        WHERE (pl.banned_until IS NULL OR pl.banned_until < now()) AND NOT pl.is_guest
        GROUP BY pl.id ORDER BY "netWorth" DESC LIMIT lim) x
$$;

-- The SQL API's purchase (as in 009), refused to guests first.
CREATE OR REPLACE FUNCTION api_buy(id bigint, player bigint) RETURNS bigint
LANGUAGE plpgsql AS $$
DECLARE owned boolean; price bigint; min_level integer; lvl integer; region bigint;
BEGIN
    IF NOT guest_can(player, 'buy_property') THEN
        PERFORM api_fail(403, guest_message('buy_property'));
    END IF;
    SELECT p.owner_player_id IS NOT NULL OR p.owner_family_id IS NOT NULL, property_value(p), c.min_level,
           (SELECT level FROM players WHERE players.id = player), p.region_id
    INTO owned, price, min_level, lvl, region
    FROM properties p JOIN categories c ON c.code = p.category WHERE p.id = api_buy.id FOR UPDATE OF p;
    IF owned IS NULL THEN
        PERFORM api_fail(404, 'no such property');
    END IF;
    IF owned THEN
        PERFORM api_fail(409, 'this property is already owned');
    END IF;
    IF lvl < min_level THEN
        PERFORM api_fail(403, 'this kind of business unlocks at level ' || min_level);
    END IF;
    PERFORM api_debit(player, price, 'purchase', id);
    UPDATE properties SET owner_player_id = player, acquired_at = now(), last_price = price,
        income_paid_at = now(), income_carry = 0, version = version + 1 WHERE properties.id = api_buy.id;
    PERFORM api_add_xp(player, 10 + price / 2000);
    INSERT INTO events (region_id, player_id, kind, payload)
    VALUES (region, NULL, 'property.owner', jsonb_build_object('id', id, 'owner', player));
    RETURN price;
END $$;

-- The SQL API's profile (as in 010) with the guest caps (null for accounts), so the page can say "Register to keep
-- growing".
CREATE OR REPLACE FUNCTION api_profile(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb;
BEGIN
    SELECT jsonb_build_object('id', pl.id, 'username', pl.username, 'cash', pl.cash, 'level', pl.level, 'xp', pl.xp,
        'reputation', pl.reputation, 'isAdmin', pl.is_admin, 'protectedUntil', pl.protected_until,
        'homeRegion', pl.home_region_id,
        'properties', (SELECT count(*) FROM properties WHERE owner_player_id = pl.id),
        'incomePerHour', (SELECT coalesce(round(sum(property_income(x) - property_expenses(x))), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'netWorth', pl.cash + (SELECT coalesce(sum(property_value(x)), 0) FROM properties x WHERE x.owner_player_id = pl.id),
        'channel', 'openwar:p:' || pl.channel_key, 'guest', pl.is_guest,
        'cashCap', CASE WHEN pl.is_guest THEN setting_num('guest.cash_cap', 25000)::bigint END,
        'levelCap', CASE WHEN pl.is_guest THEN setting_num('guest.level_cap', 5)::bigint END)
    INTO r FROM players pl WHERE pl.id = player;
    IF r IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    RETURN r;
END $$;

REVOKE EXECUTE ON FUNCTION guest_can(bigint, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION guest_message(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION guest_caps() FROM PUBLIC;
