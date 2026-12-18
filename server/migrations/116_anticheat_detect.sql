-- 116: OkayGuard sees more, acts on its own within limits, and shows staff what it saw (owner, 2026-12-18: "I want the
-- server to have final say on everything"). Builds on 020 and 071 (evidence, risk, the ladder, bans, appeals) and 104
-- (staff roles, staff_log, player_sanctions), and runs after 109 (chat on the game server), 110 and 115; 108 closed the
-- holes the page could still decide. Every threshold and window here is a setting; every detector writes ordinary ac_evidence rows,
-- so the risk, the ladder and the review page take them like any other.
--
-- The answer keys (hole 3). A pickpocket's windows, a mugging's moves and an errand's game reach the page before the
-- player plays them: the page must draw the cue at the right moment on the player's own screen, so whatever it draws a
-- script can read. Sending the cues one at a time from the server would not help: a 380 ms window over a 100-300 ms
-- round trip would be unplayable for people on phones, and a script would still react to the cue as it arrived,
-- faster than any person; the mugging is a memory game whose answer is shown to the player by design. So the cues stay
-- where they are, and the server watches how they are answered, which a script cannot hide without playing like a
-- person (and then it is no better than a person):
--   * every answer's reaction times are kept (ac_reactions: the milliseconds from each cue to the tap, and between
--     moves). Reaction times that barely vary over the last ac.react_attempts attempts (standard deviation under
--     ac.react_sd_ms), or the same answer to the millisecond again and again (ac.react_repeat attempts with the same
--     rounded times) are BotTiming evidence. People vary by 50 to 150 ms; the threshold is a fraction of that;
--   * win rates: street crimes won in ac.win_street_max of the last ac.win_n attempts at a real difficulty, errands
--     nearly perfect (score >= 0.97) in ac.win_errand_max of the last ac.win_n_errand, fights won in ac.win_fight_max of
--     the last ac.win_n_fight: WinRate evidence, once a day each. Lucky streaks do not reach these over that many tries.
--
-- New detectors (in ac_tick every 10 minutes unless said):
--   EarnRate    a player's earnings of one ledger kind in the last ac.earn_window_min far above the other players'
--               (ac.earn_x_median times the median of those who earned that kind, with at least ac.earn_min_pop of
--               them, and at least ac.earn_min), or above ac.earn_abs whatever the others did
--   WealthJump  money in over the window at least ac.jump_min and ac.jump_x times what the player had at its start
--   MoneyFlow   one account receiving from ac.flow_givers or more accounts (gifts, and market trades at
--               ac.flow_price_x times the going price or more), ac.flow_min in all over ac.flow_days, half of them or
--               more new (ac.flow_young_days) or guests: a funnel
--   AltFarm     guest or new accounts that share a device or a network with the account they give to: ac.farm_accounts
--               of them, ac.farm_min in all
--   Impossible  as it happens (a trigger on the ledger): street earnings while in jail (the rules refuse those, so one
--               means a broken rule or an exploit), or street earnings within ac.parallel_s of a game-server zombie kill
--               (two places at once)
--   NoSleep     active in ac.nosleep_hours of the last 48 hours with no break of ac.nosleep_gap_h hours (071's allDay
--               looks at one day; people sleep)
--   ServerSpeed, ServerFire, ServerReach  the game server's own refusals (gameserver/src/match.ts: moving faster than
--               real time, firing faster than the gun, reaching what is out of reach), sent in batches with its secret
--               (POST /api/ac/gs_signals); a batch counts from ac.gs_min_<kind> refusals
--   MultiAccount devices (new): the page sends a hash of a random id it keeps and a hash of what the browser is (POST
--               /api/ac/device); the server keeps only keyed hashes of those (as 071 does with networks), never an
--               address or the raw values. Linked accounts are shown to staff; sharing a device alone is not evidence
--               (families share computers): only money moving between them is
--
-- Acting on its own (ac_auto, after every piece of evidence; all logged in staff_log with who = null, "system"):
--   * risk at ac.auto_flag_at or more: the player goes on the review queue (ac_review) for a person to look at;
--   * risk at ac.auto_freeze_at or more with evidence from ac.auto_freeze_kinds different server detectors in a day
--     (or one economy detector): their earnings are frozen for ac.auto_freeze_hours, pending review (but not again within
--     ac.auto_freeze_respect_h of a staff member lifting a freeze: a person's decision stands). Frozen, any request
--     that would pay them (any positive ledger line they cause, except moving their own money: ac.freeze_allow_kinds)
--     is refused with "your earnings are on hold while a moderator reviews your account"; everything else works;
--   * the ladder's own automatic steps (071: ShadowRestrict, Kick, a temporary BanRequest of a day at most) are written
--     to staff_log too;
--   * never a permanent ban: 071's ac_bans_auto_short already refuses one, and an automatic freeze is at most 72 hours
--     (player_sanctions_auto_short below).
--
-- Staff: a freeze and unfreeze from the staff panel and the anti-cheat page (player.freeze: mods and admins), with a
-- reason, like the other sanctions (POST /api/ac/staff/act {action: "freeze" | "unfreeze", target, reason, minutes}).
-- The anti-cheat page (/api/ac/admin, staff with reports.view and player.ban) now has the review queue, and for each
-- player a risk timeline, the evidence, linked accounts (device, network, money), an economy chart and the actions.

INSERT INTO settings (key, value) VALUES
    -- answers
    ('ac.react_attempts', '8'),
    ('ac.react_min_samples', '12'),
    ('ac.react_sd_ms', '12'),
    ('ac.react_repeat', '3'),
    ('ac.win_n', '30'), ('ac.win_street_max', '0.95'), ('ac.win_min_difficulty', '0.3'),
    ('ac.win_n_errand', '20'), ('ac.win_errand_max', '0.9'),
    ('ac.win_n_fight', '20'), ('ac.win_fight_max', '0.95'),
    -- economy
    ('ac.earn_window_min', '60'), ('ac.earn_min', '3000'), ('ac.earn_x_median', '10'), ('ac.earn_min_pop', '5'),
    ('ac.earn_abs', '25000'),
    ('ac.earn_skip_kinds', 'signup,casino_win,income,bank_withdraw,bank_deposit,to_bank,fight_refund,auction_refund,franchise_refund,travel_refund,loan,card_advance,gift_in,admin'),
    ('ac.jump_min', '10000'), ('ac.jump_x', '5'), ('ac.jump_floor', '1000'),
    ('ac.flow_days', '7'), ('ac.flow_givers', '3'), ('ac.flow_min', '5000'), ('ac.flow_young_days', '7'), ('ac.flow_price_x', '3'),
    ('ac.farm_accounts', '2'), ('ac.farm_min', '1000'),
    ('ac.parallel_s', '20'),
    ('ac.jail_kinds', 'street_pickpocket,street_mug,street_threat,street_sale,errand,witness,tip'),
    ('ac.street_kinds', 'street_pickpocket,street_mug,street_threat,street_sale,errand,witness,tip,walk_coin,walk_cash,walk_wallet,walk_tourist'),
    -- activity
    ('ac.nosleep_hours', '40'), ('ac.nosleep_gap_h', '3'),
    -- the game server
    ('ac.gs_min_speed', '5'), ('ac.gs_min_fire', '8'), ('ac.gs_min_reach', '5'),
    ('ac.gs_threshold_speed', '20'), ('ac.gs_threshold_fire', '30'), ('ac.gs_threshold_reach', '15'),
    -- acting on its own
    ('ac.auto_flag_at', '25'),
    ('ac.auto_freeze', '1'),
    ('ac.auto_freeze_at', '70'),
    ('ac.auto_freeze_kinds', '2'),
    ('ac.auto_freeze_hours', '24'),
    ('ac.auto_freeze_respect_h', '24'),     -- after staff lift a freeze, the system does not freeze again for this long
    ('ac.economy_kinds', 'EarnRate,WealthJump,EconomyDelta,Impossible,MoneyFlow,AltFarm'),
    ('ac.freeze_allow_kinds', 'bank_withdraw,bank_deposit,to_bank,fight_refund,auction_refund,franchise_refund,travel_refund,loan,card_advance,signup'),
    ('ac.freeze_max_minutes', '43200'),
    ('ac.wealth_days', '14'),
    -- weights (020: risk added = weight x min(value / threshold, detect.severityCap))
    ('detect.weight.EarnRate', '5'),
    ('detect.weight.WealthJump', '4'),
    ('detect.weight.MoneyFlow', '4'),
    ('detect.weight.AltFarm', '5'),
    ('detect.weight.Impossible', '6'),
    ('detect.weight.NoSleep', '3'),
    ('detect.weight.WinRate', '3'),
    ('detect.weight.ServerSpeed', '4'),
    ('detect.weight.ServerFire', '3'),
    ('detect.weight.ServerReach', '3')
ON CONFLICT (key) DO NOTHING;

-- ---- tables -------------------------------------------------------------------------------------------------------

-- How each answer to a street game was played: milliseconds from each cue to the tap (pickpocket), or the first
-- move after the show and the gaps between moves (mugging).
CREATE TABLE IF NOT EXISTS ac_reactions (
    id         bigserial PRIMARY KEY,
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    game       text NOT NULL,
    ms         double precision[] NOT NULL,
    at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ac_reactions_player ON ac_reactions (player_id, game, id DESC);

-- A browser's keyed hashes: 'id' (a random id the page keeps) and 'fp' (what the browser is).
CREATE TABLE IF NOT EXISTS ac_devices (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    kind       text NOT NULL CHECK (kind IN ('id', 'fp')),
    hash       text NOT NULL,
    first_at   timestamptz NOT NULL DEFAULT now(),
    last_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, kind, hash)
);
CREATE INDEX IF NOT EXISTS ac_devices_hash ON ac_devices (kind, hash);

-- Cash and bank now and then, for the economy chart.
CREATE TABLE IF NOT EXISTS ac_wealth (
    player_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    at         timestamptz NOT NULL DEFAULT now(),
    cash       bigint NOT NULL,
    bank       bigint NOT NULL,
    PRIMARY KEY (player_id, at)
);

-- The review queue: players the system (or a report) put in front of staff.
CREATE TABLE IF NOT EXISTS ac_review (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    reason      text NOT NULL,
    risk        double precision,
    created_at  timestamptz NOT NULL DEFAULT now(),
    status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    closed_by   bigint REFERENCES players(id) ON DELETE SET NULL,
    closed_at   timestamptz,
    note        text
);
CREATE UNIQUE INDEX IF NOT EXISTS ac_review_one_open ON ac_review (player_id) WHERE status = 'open';

-- The periodic detectors read the last hour of the ledger and the last week of gifts and trades, for everyone: by time.
CREATE INDEX IF NOT EXISTS ledger_created ON ledger (created_at);
CREATE INDEX IF NOT EXISTS party_gives_at ON party_gives (at);
CREATE INDEX IF NOT EXISTS market_trades_created ON market_trades (created_at);

-- Freezing earnings is a sanction like the others (104), always for a time; an automatic one at most 72 hours.
ALTER TABLE player_sanctions DROP CONSTRAINT IF EXISTS player_sanctions_kind_check;
ALTER TABLE player_sanctions ADD CONSTRAINT player_sanctions_kind_check CHECK (kind IN ('warn', 'mute', 'kick', 'ban', 'freeze'));
ALTER TABLE player_sanctions ADD COLUMN IF NOT EXISTS auto boolean NOT NULL DEFAULT false;
ALTER TABLE player_sanctions DROP CONSTRAINT IF EXISTS player_sanctions_freeze_timed;
ALTER TABLE player_sanctions ADD CONSTRAINT player_sanctions_freeze_timed CHECK (kind <> 'freeze' OR until IS NOT NULL);
ALTER TABLE player_sanctions DROP CONSTRAINT IF EXISTS player_sanctions_auto_short;
ALTER TABLE player_sanctions ADD CONSTRAINT player_sanctions_auto_short
    CHECK (NOT auto OR (kind IN ('freeze', 'ban') AND until IS NOT NULL AND until <= created_at + interval '72 hours'));

INSERT INTO staff_perms (role, perm) VALUES ('mod', 'player.freeze'), ('admin', 'player.freeze') ON CONFLICT DO NOTHING;

DO $$
DECLARE r text; t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['ac_reactions', 'ac_devices', 'ac_wealth', 'ac_review'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON %I FROM %I', t, r);
            END IF;
        END LOOP;
    END LOOP;
END $$;

-- ---- helpers ------------------------------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION ac_list(k text, fallback text) RETURNS text[]
LANGUAGE sql STABLE AS $$
    SELECT coalesce(array_agg(btrim(x)) FILTER (WHERE btrim(x) <> ''), '{}')
    FROM unnest(string_to_array(ac_setting(k, fallback), ',')) x
$$;

-- Earnings frozen now (until when), or null.
CREATE OR REPLACE FUNCTION ac_frozen_until(player bigint) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
    SELECT max(until) FROM player_sanctions
    WHERE player_id = player AND kind = 'freeze' AND lifted_at IS NULL AND until > now()
$$;

-- Evidence once per (kind, ref): true the first time.
CREATE OR REPLACE FUNCTION ac_once(k text, ref text) RETURNS boolean
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO ac_counted (kind, ref) VALUES (k, ref) ON CONFLICT DO NOTHING;
    RETURN FOUND;
END $$;

-- ---- acting on its own --------------------------------------------------------------------------------------------

-- After a piece of evidence: the review queue, an automatic freeze, and the ladder's own steps written to staff_log.
CREATE OR REPLACE FUNCTION ac_auto(player bigint, kind text, before text, after text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE risk double precision := ac_risk_now(player); kinds integer; econ boolean; sid bigint; until_ timestamptz;
        ban_ ac_bans;
BEGIN
    IF player IS NULL OR player = 0 THEN
        RETURN;
    END IF;
    -- the ladder's automatic steps (071), told to staff
    IF ac_rung(after) > ac_rung(coalesce(before, 'None')) AND ac_rung(after) >= ac_rung('ShadowRestrict') THEN
        PERFORM staff_log_add(NULL, 'ac.auto_' || lower(after), player, 'system: risk ' || round(risk::numeric, 1) || ' after ' || kind,
                              jsonb_build_object('by', 'system', 'risk', round(risk::numeric, 1), 'kind', kind));
        IF after = 'BanRequest' THEN
            SELECT * INTO ban_ FROM ac_bans WHERE player_id = player AND source = 'auto' ORDER BY id DESC LIMIT 1;
            IF ban_.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM player_sanctions WHERE ban_id = ban_.id) THEN
                INSERT INTO player_sanctions (player_id, kind, reason, until, by_id, ban_id, auto)
                VALUES (player, 'ban', ban_.reason, ban_.until, NULL, ban_.id, true);
            END IF;
        END IF;
    END IF;
    -- the review queue
    IF risk >= setting_num('ac.auto_flag_at', 25) AND NOT EXISTS (SELECT 1 FROM ac_review WHERE player_id = player AND status = 'open') THEN
        INSERT INTO ac_review (player_id, reason, risk) VALUES (player, 'risk ' || round(risk::numeric, 1) || ' after ' || kind, risk)
        ON CONFLICT DO NOTHING;
        IF FOUND THEN
            PERFORM staff_log_add(NULL, 'ac.auto_flag', player, 'system: put on the review queue at risk ' || round(risk::numeric, 1),
                                  jsonb_build_object('by', 'system', 'risk', round(risk::numeric, 1), 'kind', kind));
        END IF;
    END IF;
    -- an automatic freeze: extreme risk with server evidence from two detectors, or from an economy detector
    -- (a person decides over the system: not again within ac.auto_freeze_respect_h of staff lifting a freeze)
    IF setting_num('ac.auto_freeze', 1) >= 1 AND risk >= setting_num('ac.auto_freeze_at', 70) AND ac_frozen_until(player) IS NULL
       AND NOT EXISTS (SELECT 1 FROM player_sanctions s WHERE s.player_id = player AND s.kind = 'freeze' AND s.lifted_by IS NOT NULL
                       AND s.lifted_at > now() - make_interval(secs => 3600 * setting_num('ac.auto_freeze_respect_h', 24))) THEN
        SELECT count(DISTINCT e.kind), coalesce(bool_or(e.kind = ANY (ac_list('ac.economy_kinds', ''))), false) INTO kinds, econ
        FROM ac_evidence e WHERE e.player_id = player AND e.t > now() - interval '24 hours' AND e.kind NOT IN ('Client', 'PlayerReports');
        IF kinds >= setting_num('ac.auto_freeze_kinds', 2) OR econ THEN
            until_ := now() + make_interval(secs => 3600 * least(72, greatest(1, setting_num('ac.auto_freeze_hours', 24))));
            INSERT INTO player_sanctions (player_id, kind, reason, until, by_id, auto)
            VALUES (player, 'freeze', 'Automatic: earnings on hold pending review (risk ' || round(risk::numeric, 1) || ')', until_, NULL, true)
            RETURNING id INTO sid;
            PERFORM staff_log_add(NULL, 'ac.auto_freeze', player, 'system: earnings frozen pending review at risk ' || round(risk::numeric, 1),
                                  jsonb_build_object('by', 'system', 'risk', round(risk::numeric, 1), 'kind', kind, 'sanction', sid, 'until', until_));
            PERFORM ac_audit_add(NULL, 'freeze', player, jsonb_build_object('sanction', sid, 'until', until_, 'risk', round(risk::numeric, 1)));
            INSERT INTO ac_review (player_id, reason, risk) VALUES (player, 'earnings frozen automatically', risk) ON CONFLICT DO NOTHING;
        END IF;
    END IF;
END $$;

-- 071's ac_record, then acting on what it found.
ALTER FUNCTION ac_record(bigint, text, double precision, double precision, text, text) RENAME TO ac_record_071;
CREATE FUNCTION ac_record(player bigint, kind text, value double precision, threshold double precision, detail text, ip text)
RETURNS text
LANGUAGE plpgsql AS $$
DECLARE before text; after text;
BEGIN
    SELECT action INTO before FROM ac_risk WHERE player_id = player;
    after := ac_record_071(player, kind, value, threshold, detail, ip);
    PERFORM ac_auto(player, kind, before, after);
    RETURN after;
END $$;

-- ---- the gate: who this request is for --------------------------------------------------------------------------

-- 071's gate, and the request's player remembered on the connection (the ledger trigger reads it: only what a
-- player's own requests pay them is frozen, never a background job's). Both servers call the gate first thing in a
-- signed-in action; the OkayScript server runs a request's statements one by one (no transaction around them), so the
-- setting is the session's, not the transaction's, and every gated request sets it afresh. The jobs thread has its own
-- connection and never sets it, so a job never trips the freeze. A setting left over on a pooled connection names the
-- last player who acted there: it can only ever match that player's own ledger lines.
ALTER FUNCTION ac_gate(bigint, text, text, text) RENAME TO ac_gate_071;
CREATE FUNCTION ac_gate(player bigint, ip text, method text, path text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM set_config('openwar.ac_player', CASE WHEN coalesce(player, 0) > 0 THEN player::text ELSE '' END, false);
    PERFORM ac_gate_071(player, ip, method, path);
END $$;

-- Money given to an account whose earnings are frozen is refused (a frozen account is not a place to park money).
CREATE OR REPLACE FUNCTION ac_gift_watch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF coalesce(NEW.cash, 0) > 0 AND NEW.to_id IS NOT NULL AND ac_frozen_until(NEW.to_id) IS NOT NULL THEN
        PERFORM api_fail(423, 'they cannot take money right now');
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ac_gift_watch ON party_gives;
CREATE TRIGGER ac_gift_watch BEFORE INSERT ON party_gives FOR EACH ROW EXECUTE FUNCTION ac_gift_watch();

-- Every positive ledger line a player's own request causes: refused while their earnings are frozen (except moving
-- their own money), and checked for what cannot happen (street earnings in jail, or in two places at once).
CREATE OR REPLACE FUNCTION ac_ledger_watch() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE me text := current_setting('openwar.ac_player', true); jail timestamptz; win interval;
BEGIN
    IF NEW.amount <= 0 OR NEW.player_id IS NULL OR coalesce(me, '') = '' OR me <> NEW.player_id::text THEN
        RETURN NEW;
    END IF;
    IF NOT (NEW.kind = ANY (ac_list('ac.freeze_allow_kinds', ''))) AND ac_frozen_until(NEW.player_id) IS NOT NULL THEN
        PERFORM api_fail(423, 'your earnings are on hold while a moderator reviews your account');
    END IF;
    IF NEW.kind = ANY (ac_list('ac.jail_kinds', '')) THEN
        SELECT jailed_until INTO jail FROM players WHERE id = NEW.player_id;
        IF jail > now() THEN
            PERFORM ac_record(NEW.player_id, 'Impossible', 1, 1, format('%s paid $%s while in jail', NEW.kind, NEW.amount), NULL);
        END IF;
    END IF;
    win := make_interval(secs => setting_num('ac.parallel_s', 20));
    IF (NEW.kind = ANY (ac_list('ac.street_kinds', '')) AND EXISTS (SELECT 1 FROM ledger l WHERE l.player_id = NEW.player_id
            AND l.kind = 'zombie_kill' AND l.created_at > now() - win))
       OR (NEW.kind = 'zombie_kill' AND EXISTS (SELECT 1 FROM ledger l WHERE l.player_id = NEW.player_id
            AND l.kind = ANY (ac_list('ac.street_kinds', '')) AND l.created_at > now() - win)) THEN
        IF ac_once('parallel', NEW.player_id || ':' || floor(extract(epoch FROM now()) / 600)) THEN
            PERFORM ac_record(NEW.player_id, 'Impossible', 1, 1, format('%s while also in a zombie match (within %s s)', NEW.kind,
                              setting_num('ac.parallel_s', 20)), NULL);
        END IF;
    END IF;
    RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ac_ledger_watch ON ledger;
CREATE TRIGGER ac_ledger_watch BEFORE INSERT ON ledger FOR EACH ROW EXECUTE FUNCTION ac_ledger_watch();

-- ---- the answers to street games (hole 3) -------------------------------------------------------------------------

-- The reaction times in an answer: pickpocket taps after their window opened; a mugging's first move after the show
-- and the gaps between moves. Empty when the answer is not one.
CREATE OR REPLACE FUNCTION ac_reaction_ms(kind text, params jsonb, body jsonb) RETURNS double precision[]
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE out double precision[] := '{}'; k integer; t double precision; prev double precision; w jsonb;
BEGIN
    BEGIN
        IF kind = 'pickpocket' AND jsonb_typeof(body->'taps') = 'array' THEN
            FOR k IN 0 .. least(jsonb_array_length(body->'taps'), 20) - 1 LOOP
                t := (body->'taps'->>k)::double precision;
                SELECT x INTO w FROM jsonb_array_elements(params->'windows') x
                WHERE t BETWEEN (x->>0)::double precision AND (x->>1)::double precision LIMIT 1;
                IF w IS NOT NULL THEN
                    out := out || (t - (w->>0)::double precision);
                END IF;
            END LOOP;
        ELSIF kind = 'mug' AND jsonb_typeof(body->'moves') = 'array' THEN
            FOR k IN 0 .. least(jsonb_array_length(body->'moves'), 20) - 1 LOOP
                t := (body->'moves'->k->>'t')::double precision;
                out := out || CASE WHEN k = 0 THEN t - (params->>'showMs')::double precision ELSE t - prev END;
                prev := t;
            END LOOP;
        END IF;
    EXCEPTION WHEN OTHERS THEN
        RETURN '{}';
    END;
    RETURN out;
END $$;

-- 040's resolve, then the answer's timing kept and compared with the player's last ones.
ALTER FUNCTION street_resolve(bigint, jsonb) RENAME TO street_resolve_040;
CREATE FUNCTION street_resolve(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE ch street_challenges; r jsonb; mine double precision[]; pooled double precision[]; sd double precision; n integer;
        same integer; key text;
BEGIN
    BEGIN
        SELECT * INTO ch FROM street_challenges WHERE id = (body->>'id')::uuid AND player_id = player;
    EXCEPTION WHEN OTHERS THEN
        ch := NULL;
    END;
    r := street_resolve_040(player, body);
    IF ch.id IS NULL OR ch.used_at IS NOT NULL THEN
        RETURN r;
    END IF;
    mine := ac_reaction_ms(ch.kind, ch.params, body);
    IF cardinality(mine) = 0 THEN
        RETURN r;
    END IF;
    INSERT INTO ac_reactions (player_id, game, ms) VALUES (player, ch.kind, mine);
    -- the last few answers to this game, pooled
    SELECT array_agg(v), count(DISTINCT q.id) INTO pooled, n FROM (
        SELECT a.id, a.ms FROM ac_reactions a WHERE a.player_id = player AND a.game = ch.kind ORDER BY a.id DESC
        LIMIT setting_num('ac.react_attempts', 8)::int) q, unnest(q.ms) v;
    IF cardinality(pooled) >= setting_num('ac.react_min_samples', 12) THEN
        SELECT stddev_pop(v) INTO sd FROM unnest(pooled) v;
        IF sd < setting_num('ac.react_sd_ms', 12) AND ac_once('react', player || ':' || ch.kind || ':' || floor(extract(epoch FROM now()) / 3600)) THEN
            PERFORM ac_record(player, 'BotTiming', setting_num('ac.react_sd_ms', 12) / greatest(sd, 1), 1,
                format('street %s: reaction times over %s answers vary by only %s ms', ch.kind, n, round(sd::numeric, 1)), NULL);
        END IF;
    END IF;
    -- the very same answer again and again (times rounded to 5 ms)
    key := array_to_string(ARRAY(SELECT round(v / 5) FROM unnest(mine) v), ',');
    SELECT count(*) INTO same FROM (
        SELECT a.ms FROM ac_reactions a WHERE a.player_id = player AND a.game = ch.kind ORDER BY a.id DESC LIMIT setting_num('ac.react_attempts', 8)::int) q
    WHERE array_to_string(ARRAY(SELECT round(v / 5) FROM unnest(q.ms) v), ',') = key;
    IF cardinality(mine) >= 2 AND same >= setting_num('ac.react_repeat', 3)
       AND ac_once('react_same', player || ':' || ch.kind || ':' || floor(extract(epoch FROM now()) / 3600)) THEN
        PERFORM ac_record(player, 'BotTiming', same, setting_num('ac.react_repeat', 3),
            format('street %s: the same answer to the 5 ms, %s times', ch.kind, same), NULL);
    END IF;
    DELETE FROM ac_reactions WHERE player_id = player AND id < (SELECT min(id) FROM (SELECT id FROM ac_reactions
        WHERE player_id = player ORDER BY id DESC LIMIT 100) x);
    RETURN r;
END $$;

-- ---- the periodic detectors ---------------------------------------------------------------------------------------

-- EarnRate and WealthJump: the last ac.earn_window_min of the ledger.
CREATE OR REPLACE FUNCTION ac_scan_earnings() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0; win interval := make_interval(mins => setting_num('ac.earn_window_min', 60)::int);
        skip text[] := ac_list('ac.earn_skip_kinds', ''); bucket text := floor(extract(epoch FROM now()) / 3600)::text; limit_ double precision;
BEGIN
    FOR r IN
        WITH per AS (
            SELECT l.player_id, l.kind, sum(l.amount)::double precision AS got FROM ledger l
            WHERE l.created_at > now() - win AND l.amount > 0 AND NOT (l.kind = ANY (skip)) AND l.player_id IS NOT NULL
            GROUP BY l.player_id, l.kind),
        pop AS (SELECT kind, count(*) AS cnt, percentile_cont(0.5) WITHIN GROUP (ORDER BY got) AS med FROM per GROUP BY kind)
        SELECT per.*, pop.cnt, pop.med FROM per JOIN pop USING (kind)
        WHERE per.got >= setting_num('ac.earn_min', 3000)
    LOOP
        limit_ := CASE WHEN r.cnt >= setting_num('ac.earn_min_pop', 5)
                       THEN least(setting_num('ac.earn_abs', 25000), greatest(setting_num('ac.earn_min', 3000), setting_num('ac.earn_x_median', 10) * r.med))
                       ELSE setting_num('ac.earn_abs', 25000) END;
        IF r.got >= limit_ AND ac_once('earn', r.player_id || ':' || r.kind || ':' || bucket) THEN
            PERFORM ac_record(r.player_id, 'EarnRate', r.got, limit_,
                format('$%s from %s in %s min (the median player earning it: $%s, %s players)', round(r.got), r.kind,
                       setting_num('ac.earn_window_min', 60), round(r.med), r.cnt), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    FOR r IN
        SELECT l.player_id, sum(l.amount) FILTER (WHERE l.amount > 0 AND NOT (l.kind = ANY (skip) AND l.kind <> 'gift_in')) AS inflow,
               sum(l.amount) AS net, (SELECT p.cash + p.bank FROM players p WHERE p.id = l.player_id) AS now_
        FROM ledger l WHERE l.created_at > now() - win AND l.player_id IS NOT NULL
        GROUP BY l.player_id
        HAVING sum(l.amount) FILTER (WHERE l.amount > 0) >= setting_num('ac.jump_min', 10000)
    LOOP
        IF coalesce(r.inflow, 0) >= setting_num('ac.jump_min', 10000)
           AND r.inflow >= setting_num('ac.jump_x', 5) * greatest(r.now_ - r.net, setting_num('ac.jump_floor', 1000))
           AND ac_once('jump', r.player_id || ':' || bucket) THEN
            PERFORM ac_record(r.player_id, 'WealthJump', r.inflow, setting_num('ac.jump_x', 5) * greatest(r.now_ - r.net, setting_num('ac.jump_floor', 1000)),
                format('$%s came in within %s min, starting from about $%s', r.inflow, setting_num('ac.earn_window_min', 60),
                       greatest(r.now_ - r.net, 0)), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- Money moving between accounts over ac.flow_days: gifts, and market trades between players at a rigged price.
CREATE OR REPLACE FUNCTION ac_flows(days double precision) RETURNS TABLE (from_id bigint, to_id bigint, amount bigint, via text)
LANGUAGE sql STABLE AS $$
    SELECT g.from_id, g.to_id, g.cash, 'gift' FROM party_gives g
    WHERE g.at > now() - make_interval(secs => days * 86400) AND g.cash > 0 AND g.from_id IS NOT NULL AND g.to_id IS NOT NULL
    UNION ALL
    SELECT t.buyer_id, t.seller_id, round(t.qty * t.price)::bigint, 'trade' FROM market_trades t
    WHERE t.created_at > now() - make_interval(secs => days * 86400) AND t.buyer_id IS NOT NULL AND t.seller_id IS NOT NULL
      AND t.buyer_id <> t.seller_id
      AND t.price >= setting_num('ac.flow_price_x', 3) * coalesce((SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY m.price) FROM market_trades m
                     WHERE m.region_id = t.region_id AND m.good = t.good AND m.created_at > t.created_at - interval '1 day'
                       AND m.created_at <= t.created_at), t.price)
$$;

-- Two accounts linked: the same device id, or the same network in the last 30 days.
CREATE OR REPLACE FUNCTION ac_linked(a bigint, b bigint) RETURNS text[]
LANGUAGE sql STABLE AS $$
    SELECT array_remove(ARRAY[
        CASE WHEN EXISTS (SELECT 1 FROM ac_devices x JOIN ac_devices y ON y.kind = x.kind AND y.hash = x.hash
                          WHERE x.player_id = a AND y.player_id = b AND x.kind = 'id') THEN 'device' END,
        CASE WHEN EXISTS (SELECT 1 FROM ac_devices x JOIN ac_devices y ON y.kind = x.kind AND y.hash = x.hash
                          WHERE x.player_id = a AND y.player_id = b AND x.kind = 'fp')
                  AND EXISTS (SELECT 1 FROM ac_seen x JOIN ac_seen y ON y.net = x.net WHERE x.player_id = a AND y.player_id = b)
             THEN 'browser' END,
        CASE WHEN EXISTS (SELECT 1 FROM ac_seen x JOIN ac_seen y ON y.net = x.net
                          WHERE x.player_id = a AND y.player_id = b AND x.last_at > now() - interval '30 days'
                            AND y.last_at > now() - interval '30 days') THEN 'network' END], NULL)
$$;

-- MoneyFlow and AltFarm.
CREATE OR REPLACE FUNCTION ac_scan_flows() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0; days double precision := setting_num('ac.flow_days', 7); day_ text := to_char(now(), 'YYYY-MM-DD');
        young interval := make_interval(days => setting_num('ac.flow_young_days', 7)::int);
BEGIN
    FOR r IN
        SELECT f.to_id, count(DISTINCT f.from_id) AS givers, sum(f.amount) AS total,
               count(DISTINCT f.from_id) FILTER (WHERE p.is_guest OR p.created_at > now() - young) AS fresh
        FROM ac_flows(days) f JOIN players p ON p.id = f.from_id
        GROUP BY f.to_id
        HAVING count(DISTINCT f.from_id) >= setting_num('ac.flow_givers', 3) AND sum(f.amount) >= setting_num('ac.flow_min', 5000)
    LOOP
        IF r.fresh * 2 >= r.givers AND ac_once('flow', r.to_id || ':' || day_) THEN
            PERFORM ac_record(r.to_id, 'MoneyFlow', r.total, setting_num('ac.flow_min', 5000),
                format('$%s from %s accounts in %s days (%s of them new or guests)', r.total, r.givers, days, r.fresh), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    FOR r IN
        SELECT f.to_id, count(DISTINCT f.from_id) AS alts, sum(f.amount) AS total, string_agg(DISTINCT p.username, ', ') AS names
        FROM ac_flows(days) f JOIN players p ON p.id = f.from_id
        WHERE (p.is_guest OR p.created_at > now() - young) AND cardinality(ac_linked(f.from_id, f.to_id)) > 0
        GROUP BY f.to_id
        HAVING count(DISTINCT f.from_id) >= setting_num('ac.farm_accounts', 2) AND sum(f.amount) >= setting_num('ac.farm_min', 1000)
    LOOP
        IF ac_once('farm', r.to_id || ':' || day_) THEN
            PERFORM ac_record(r.to_id, 'AltFarm', r.total, setting_num('ac.farm_min', 1000),
                format('$%s from %s new or guest accounts on the same device or network: %s', r.total, r.alts, left(r.names, 200)), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- NoSleep and WinRate.
CREATE OR REPLACE FUNCTION ac_scan_play() RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE r record; n integer := 0; day_ text := to_char(now(), 'YYYY-MM-DD');
BEGIN
    FOR r IN
        SELECT player_id, count(*) AS hrs,
               max(gap) AS biggest FROM (
            SELECT player_id, extract(epoch FROM hour - lag(hour) OVER (PARTITION BY player_id ORDER BY hour)) / 3600 AS gap
            FROM ac_activity WHERE hour > now() - interval '48 hours') q
        GROUP BY player_id HAVING count(*) >= setting_num('ac.nosleep_hours', 40)
    LOOP
        IF coalesce(r.biggest, 1) < setting_num('ac.nosleep_gap_h', 3) + 1 AND ac_once('nosleep', r.player_id || ':' || day_) THEN
            PERFORM ac_record(r.player_id, 'NoSleep', r.hrs, setting_num('ac.nosleep_hours', 40),
                format('active in %s of the last 48 hours, never away for %s hours', r.hrs, setting_num('ac.nosleep_gap_h', 3)), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    -- street crimes
    FOR r IN
        SELECT player_id, count(*) AS tries, avg((outcome = 'success')::int) AS rate, avg(difficulty) AS d FROM (
            SELECT player_id, outcome, difficulty, row_number() OVER (PARTITION BY player_id ORDER BY issued_at DESC) AS k
            FROM street_challenges WHERE issued_at > now() - interval '7 days' AND outcome IS NOT NULL) q
        WHERE k <= setting_num('ac.win_n', 30) GROUP BY player_id HAVING count(*) >= setting_num('ac.win_n', 30)
    LOOP
        IF r.rate >= setting_num('ac.win_street_max', 0.95) AND r.d >= setting_num('ac.win_min_difficulty', 0.3)
           AND ac_once('win_street', r.player_id || ':' || day_) THEN
            PERFORM ac_record(r.player_id, 'WinRate', r.rate, setting_num('ac.win_street_max', 0.95),
                format('won %s%% of the last %s street crimes at difficulty %s', round(r.rate * 100), r.tries, round(r.d::numeric, 2)), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    -- errands
    FOR r IN
        SELECT player_id, count(*) AS tries, avg((score >= 0.97)::int) AS rate FROM (
            SELECT player_id, score, row_number() OVER (PARTITION BY player_id ORDER BY issued_at DESC) AS k
            FROM errand_games WHERE issued_at > now() - interval '7 days' AND score IS NOT NULL) q
        WHERE k <= setting_num('ac.win_n_errand', 20) GROUP BY player_id HAVING count(*) >= setting_num('ac.win_n_errand', 20)
    LOOP
        IF r.rate >= setting_num('ac.win_errand_max', 0.9) AND ac_once('win_errand', r.player_id || ':' || day_) THEN
            PERFORM ac_record(r.player_id, 'WinRate', r.rate, setting_num('ac.win_errand_max', 0.9),
                format('a near-perfect score in %s%% of the last %s errands', round(r.rate * 100), r.tries), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    -- fights
    FOR r IN
        SELECT player_id, count(*) AS tries, avg((status = 'won')::int) AS rate FROM (
            SELECT player_id, status, row_number() OVER (PARTITION BY player_id ORDER BY started_at DESC) AS k
            FROM fights WHERE started_at > now() - interval '7 days' AND status <> 'open') q
        WHERE k <= setting_num('ac.win_n_fight', 20) GROUP BY player_id HAVING count(*) >= setting_num('ac.win_n_fight', 20)
    LOOP
        IF r.rate >= setting_num('ac.win_fight_max', 0.95) AND ac_once('win_fight', r.player_id || ':' || day_) THEN
            PERFORM ac_record(r.player_id, 'WinRate', r.rate, setting_num('ac.win_fight_max', 0.95),
                format('won %s%% of the last %s fights', round(r.rate * 100), r.tries), NULL);
            n := n + 1;
        END IF;
    END LOOP;
    RETURN n;
END $$;

-- 071's tick, then the new detectors, the wealth snapshots and the old rows.
ALTER FUNCTION ac_tick() RENAME TO ac_tick_071;
CREATE FUNCTION ac_tick() RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := ac_tick_071(); e integer; f integer; p integer;
BEGIN
    e := ac_scan_earnings();
    f := ac_scan_flows();
    p := ac_scan_play();
    INSERT INTO ac_wealth (player_id, at, cash, bank)
    SELECT p.id, date_trunc('minute', now()), p.cash, p.bank FROM players p
    WHERE p.id IN (SELECT player_id FROM ac_activity WHERE hour >= date_trunc('hour', now()) - interval '1 hour')
    ON CONFLICT DO NOTHING;
    DELETE FROM ac_wealth WHERE at < now() - make_interval(days => setting_num('ac.wealth_days', 14)::int);
    DELETE FROM ac_reactions WHERE at < now() - interval '14 days';
    DELETE FROM ac_devices WHERE last_at < now() - interval '90 days';
    DELETE FROM street_ped_seen WHERE at < now() - interval '2 days';
    RETURN r || jsonb_build_object('earnings', e, 'flows', f, 'play', p);
END $$;

-- 071's lift, with the sanction rows that point at the ban marked lifted too (an appeal accepted on the review page
-- lifted the ban but left its sanction row looking in force).
ALTER FUNCTION ac_lift(bigint, bigint, text) RENAME TO ac_lift_071;
CREATE FUNCTION ac_lift(ban bigint, actor bigint, why text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM ac_lift_071(ban, actor, why);
    UPDATE player_sanctions SET lifted_at = now(), lifted_by = actor, lift_reason = left(coalesce(why, ''), 500)
    WHERE ban_id = ban AND lifted_at IS NULL;
END $$;

-- ---- what the page and the game server send -----------------------------------------------------------------------

-- POST /api/ac/device {d, f}: SHA-256 (hex) of the page's own random id, and of what the browser is. Kept as keyed
-- hashes of those (never the values), refreshed at most every 10 minutes.
CREATE OR REPLACE FUNCTION ac_device(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE k text; v text; h text;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    FOREACH k IN ARRAY ARRAY['id', 'fp'] LOOP
        v := lower(coalesce(body->>CASE k WHEN 'id' THEN 'd' ELSE 'f' END, ''));
        IF v ~ '^[0-9a-f]{64}$' THEN
            h := encode(hmac(convert_to('device|' || k || '|' || v, 'UTF8'), (SELECT key FROM ac_secret WHERE id = 1), 'sha256'), 'hex');
            INSERT INTO ac_devices AS d (player_id, kind, hash) VALUES (player, k, h)
            ON CONFLICT (player_id, kind, hash) DO UPDATE SET last_at = now() WHERE d.last_at < now() - interval '10 minutes';
        END IF;
    END LOOP;
    RETURN jsonb_build_object('ok', true);
END $$;

-- POST /api/ac/gs_signals {gs, reports: [{id: "p12", speed, fire, reach, inputs, match}]}: the game server's refused
-- inputs since its last batch, per player. Only with its secret (102).
CREATE OR REPLACE FUNCTION ac_gs_signals(body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE rep jsonb; pid bigint; k text; c double precision; n integer := 0;
BEGIN
    IF NOT coalesce(gameserver_ok(body->>'gs'), false) THEN
        PERFORM api_fail(403, 'only the game server can do that');
    END IF;
    IF jsonb_typeof(body->'reports') <> 'array' OR jsonb_array_length(body->'reports') > 500 THEN
        PERFORM api_fail(400, 'reports: a list of at most 500');
    END IF;
    FOR rep IN SELECT * FROM jsonb_array_elements(body->'reports') LOOP
        pid := CASE WHEN coalesce(rep->>'id', '') ~ '^p?[0-9]{1,18}$' THEN substring(rep->>'id' FROM '([0-9]+)$')::bigint END;
        CONTINUE WHEN pid IS NULL OR NOT EXISTS (SELECT 1 FROM players WHERE id = pid);
        FOREACH k IN ARRAY ARRAY['speed', 'fire', 'reach'] LOOP
            BEGIN
                c := coalesce((rep->>k)::double precision, 0);
            EXCEPTION WHEN OTHERS THEN
                c := 0;
            END;
            IF c >= setting_num('ac.gs_min_' || k, 5) THEN
                PERFORM ac_record(pid, 'Server' || initcap(k), c, setting_num('ac.gs_threshold_' || k, 20),
                    format('game server: %s refused %s inputs (of %s) in match %s', round(c), k, coalesce(rep->>'inputs', '?'),
                           left(coalesce(rep->>'match', '?'), 40)), NULL);
                n := n + 1;
            END IF;
        END LOOP;
    END LOOP;
    RETURN jsonb_build_object('ok', true, 'recorded', n);
END $$;

-- What a detector found, in words a player understands (071's, with the new kinds).
CREATE OR REPLACE FUNCTION ac_kind_words(kind text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE kind
        WHEN 'Teleport' THEN 'impossible movement' WHEN 'SpeedWindow' THEN 'moving too fast' WHEN 'SpeedBurst' THEN 'moving too fast'
        WHEN 'NoClip' THEN 'going through walls' WHEN 'EconomyDelta' THEN 'money that did not add up'
        WHEN 'CooldownBypass' THEN 'skipping waits' WHEN 'MessageBurst' THEN 'flooding the server' WHEN 'Malformed' THEN 'tampered requests'
        WHEN 'InputRegularity' THEN 'automated play' WHEN 'MultiAccount' THEN 'money passed between your own accounts'
        WHEN 'DuplicateItem' THEN 'duplicated items' WHEN 'BotTiming' THEN 'automated play' WHEN 'EarnRate' THEN 'earnings far above everyone else'
        WHEN 'WealthJump' THEN 'money from nowhere' WHEN 'MoneyFlow' THEN 'money funnelled from other accounts'
        WHEN 'AltFarm' THEN 'money passed between your own accounts' WHEN 'Impossible' THEN 'things that cannot happen'
        WHEN 'NoSleep' THEN 'automated play' WHEN 'WinRate' THEN 'winning too often to be playing by hand'
        WHEN 'ServerSpeed' THEN 'moving too fast' WHEN 'ServerFire' THEN 'firing too fast' WHEN 'ServerReach' THEN 'reaching too far'
        ELSE lower(kind) END
$$;

-- ---- staff: freezing earnings -------------------------------------------------------------------------------------

ALTER FUNCTION staff_act(bigint, jsonb) RENAME TO staff_act_pre116;
CREATE FUNCTION staff_act(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := lower(coalesce(args->>'action', '')); pl players; why text; mins double precision; sid bigint;
        until_ timestamptz; n integer; line text;
BEGIN
    IF act NOT IN ('freeze', 'unfreeze') THEN
        RETURN staff_act_pre116(player, args);
    END IF;
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    PERFORM staff_need(player, 'player.freeze');
    PERFORM staff_limit(player, 'act');
    pl := staff_target(args);
    why := staff_reason(args);
    PERFORM staff_need_outrank(player, pl.id);
    IF act = 'freeze' THEN
        BEGIN
            mins := coalesce(nullif(btrim(coalesce(args->>'minutes', '')), '')::double precision, 1440);
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(422, 'minutes: a number');
        END;
        IF mins < 1 OR mins > setting_num('ac.freeze_max_minutes', 43200) THEN
            PERFORM api_fail(422, format('freeze for how long? 1 to %s minutes', setting_num('ac.freeze_max_minutes', 43200)::bigint));
        END IF;
        until_ := now() + mins * interval '1 minute';
        INSERT INTO player_sanctions (player_id, kind, reason, until, by_id) VALUES (pl.id, 'freeze', why, until_, player) RETURNING id INTO sid;
        line := format('%s''s earnings are frozen for %s minutes.', pl.username, round(mins));
    ELSE
        UPDATE player_sanctions SET lifted_at = now(), lifted_by = player, lift_reason = why
        WHERE player_id = pl.id AND kind = 'freeze' AND lifted_at IS NULL AND until > now();
        GET DIAGNOSTICS n = ROW_COUNT;
        IF n = 0 THEN
            PERFORM api_fail(404, 'their earnings are not frozen');
        END IF;
        line := format('%s can earn again.', pl.username);
    END IF;
    IF args->>'report' ~ '^[0-9]{1,18}$' AND staff_can(player, 'reports.resolve') THEN
        UPDATE ac_reports SET status = 'actioned', reviewed_by = player, reviewed_at = now(), review_note = act || ': ' || why
        WHERE id = (args->>'report')::bigint AND subject_id = pl.id AND status = 'open';
    END IF;
    PERFORM staff_log_add(player, act, pl.id, why, jsonb_strip_nulls(jsonb_build_object('minutes', mins, 'sanction', sid, 'until', until_)));
    RETURN jsonb_build_object('ok', true, 'line', line, 'player', staff_brief(pl), 'frozenUntil', ac_frozen_until(pl.id));
END $$;

-- The card's buttons (104's), with freeze and unfreeze for those who may.
ALTER FUNCTION staff_actions_for(bigint, bigint) RENAME TO staff_actions_for_104;
CREATE FUNCTION staff_actions_for(actor bigint, target bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT staff_actions_for_104(actor, target)
        || CASE WHEN staff_outranks(actor, target) AND staff_can(actor, 'player.freeze') THEN '["freeze", "unfreeze"]'::jsonb ELSE '[]'::jsonb END
$$;

-- A player in a list, with their frozen earnings.
ALTER FUNCTION staff_brief(players) RENAME TO staff_brief_104;
CREATE FUNCTION staff_brief(p players) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT staff_brief_104(p) || jsonb_build_object('frozenUntil', ac_frozen_until(p.id))
$$;

-- POST /api/ac/staff/status: a frozen player is told (the page shows it, like a mute).
ALTER FUNCTION staff_status(bigint, jsonb) RENAME TO staff_status_104;
CREATE FUNCTION staff_status(player bigint, args jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := staff_status_104(player, args); u timestamptz := ac_frozen_until(player);
BEGIN
    RETURN r || jsonb_build_object('frozen', CASE WHEN u IS NULL THEN NULL ELSE jsonb_build_object('until', u,
        'line', 'Your earnings are on hold until ' || staff_when(u) || ' while a moderator reviews your account.') END);
END $$;

-- ---- the anti-cheat page ------------------------------------------------------------------------------------------

-- A player's risk over the last 7 days, by hour: what each hour's evidence added (before the half-life).
CREATE OR REPLACE FUNCTION ac_timeline(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('h', h, 'add', round(add::numeric, 1), 'kinds', kinds) ORDER BY h), '[]'::jsonb) FROM (
        SELECT date_trunc('hour', t) AS h, sum(weight * least(value / greatest(threshold, 0.000001), setting_num('detect.severityCap', 4))) AS add,
               jsonb_agg(DISTINCT kind) AS kinds
        FROM ac_evidence WHERE player_id = player AND t > now() - interval '7 days' GROUP BY 1) q
$$;

-- Accounts linked to a player: a device, money either way, the same browser, a network; the strongest links first (a
-- shared network alone is common: homes, schools, phone networks), at most 50.
CREATE OR REPLACE FUNCTION ac_linked_accounts(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    WITH cand AS (
        SELECT y.player_id AS id, CASE x.kind WHEN 'id' THEN 4 ELSE 1 END AS w
        FROM ac_devices x JOIN ac_devices y ON y.kind = x.kind AND y.hash = x.hash AND y.player_id <> x.player_id WHERE x.player_id = player
        UNION ALL SELECT y.player_id, 0 FROM ac_seen x JOIN ac_seen y ON y.net = x.net AND y.player_id <> x.player_id WHERE x.player_id = player
        UNION ALL SELECT to_id, 3 FROM ac_flows(30) WHERE from_id = player
        UNION ALL SELECT from_id, 3 FROM ac_flows(30) WHERE to_id = player),
    top AS (SELECT id, max(w) AS w FROM cand WHERE id IS NOT NULL AND id <> player GROUP BY id ORDER BY max(w) DESC, id DESC LIMIT 50)
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username, 'guest', p.is_guest, 'created', p.created_at,
               'via', to_jsonb(ac_linked(player, p.id)),
               'gave', (SELECT coalesce(sum(amount), 0) FROM ac_flows(30) WHERE from_id = p.id AND to_id = player),
               'got', (SELECT coalesce(sum(amount), 0) FROM ac_flows(30) WHERE from_id = player AND to_id = p.id),
               'risk', round(ac_risk_now(p.id)::numeric, 1), 'banned', coalesce(p.banned_until > now(), false))
           ORDER BY t.w DESC, p.id DESC), '[]'::jsonb)
    FROM top t JOIN players p ON p.id = t.id
$$;

-- A player's money over the last 7 days: earned and spent by hour, earned by kind, and cash and bank as sampled.
CREATE OR REPLACE FUNCTION ac_economy(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'hours', (SELECT coalesce(jsonb_agg(jsonb_build_object('h', h, 'in', i, 'out', o) ORDER BY h), '[]'::jsonb) FROM (
            SELECT date_trunc('hour', created_at) AS h, sum(amount) FILTER (WHERE amount > 0) AS i, -sum(amount) FILTER (WHERE amount < 0) AS o
            FROM ledger WHERE player_id = player AND created_at > now() - interval '7 days' GROUP BY 1) q),
        'kinds', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'total', total) ORDER BY total DESC), '[]'::jsonb) FROM (
            SELECT kind, sum(amount) AS total FROM ledger WHERE player_id = player AND amount > 0 AND created_at > now() - interval '7 days'
            GROUP BY kind ORDER BY 2 DESC LIMIT 12) q),
        'wealth', (SELECT coalesce(jsonb_agg(jsonb_build_object('at', at, 'cash', cash, 'bank', bank) ORDER BY at), '[]'::jsonb)
                   FROM ac_wealth WHERE player_id = player AND at > now() - interval '7 days'),
        'cash', (SELECT cash FROM players WHERE id = player), 'bank', (SELECT bank FROM players WHERE id = player))
$$;

ALTER FUNCTION ac_admin(bigint, text, jsonb) RENAME TO ac_admin_104;
CREATE FUNCTION ac_admin(player bigint, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb; id_ bigint := CASE WHEN body->>'id' ~ '^[0-9]{1,18}$' THEN (body->>'id')::bigint END; q ac_review;
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF path IN ('/api/ac/admin', '/api/ac/admin/player') THEN
        PERFORM staff_need(player, 'reports.view');
    END IF;
    IF path = '/api/ac/admin/queue' THEN
        -- a review done: {id, note}
        PERFORM staff_need(player, 'reports.resolve');
        PERFORM staff_need(player, 'player.ban');
        UPDATE ac_review SET status = 'closed', closed_by = player, closed_at = now(), note = left(coalesce(body->>'note', ''), 500)
        WHERE id = id_ AND status = 'open' RETURNING * INTO q;
        IF q.id IS NULL THEN
            PERFORM api_fail(404, 'no such review waiting');
        END IF;
        PERFORM staff_log_add(player, 'ac.review_closed', q.player_id, nullif(btrim(coalesce(body->>'note', '')), ''), jsonb_build_object('review', q.id));
        RETURN jsonb_build_object('ok', true);
    END IF;
    r := ac_admin_104(player, path, body);
    IF path = '/api/ac/admin' THEN
        r := r || jsonb_build_object(
            'queue', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'playerId', v.player_id, 'player', p.username, 'reason', v.reason,
                        'at', v.created_at, 'risk', round(ac_risk_now(v.player_id)::numeric, 1), 'frozenUntil', ac_frozen_until(v.player_id))
                        ORDER BY v.id), '[]'::jsonb)
                      FROM ac_review v JOIN players p ON p.id = v.player_id WHERE v.status = 'open'),
            'frozen', (SELECT coalesce(jsonb_agg(jsonb_build_object('playerId', s.player_id, 'player', p.username, 'until', s.until,
                        'reason', s.reason, 'auto', s.auto) ORDER BY s.until), '[]'::jsonb)
                       FROM player_sanctions s JOIN players p ON p.id = s.player_id
                       WHERE s.kind = 'freeze' AND s.lifted_at IS NULL AND s.until > now()));
    ELSIF path = '/api/ac/admin/player' THEN
        r := r || jsonb_build_object(
            'timeline', ac_timeline(id_),
            'linked', ac_linked_accounts(id_),
            'economy', CASE WHEN staff_can(player, 'player.view_full') OR staff_can(player, 'player.ban') THEN ac_economy(id_) END,
            'sanctions', (SELECT coalesce(jsonb_agg(staff_sanction_json(s) || jsonb_build_object('auto', s.auto) ORDER BY s.id DESC), '[]'::jsonb)
                          FROM (SELECT * FROM player_sanctions WHERE player_id = id_ ORDER BY id DESC LIMIT 30) s),
            'review', (SELECT jsonb_build_object('id', id, 'reason', reason, 'at', created_at) FROM ac_review WHERE player_id = id_ AND status = 'open'),
            'frozenUntil', ac_frozen_until(id_),
            'mutedUntil', staff_muted_until(id_),
            'can', staff_actions_for(player, id_),
            'devices', (SELECT count(*) FROM ac_devices WHERE player_id = id_ AND kind = 'id'));
    END IF;
    RETURN r;
END $$;

-- The /api/ac/* router as 109 left it (104's, with /api/ac/chat/*), with what the page and the game server send, and
-- live-room identity (108).
ALTER FUNCTION ac_request(bigint, text, text, jsonb) RENAME TO ac_request_pre116;
CREATE FUNCTION ac_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    body := CASE WHEN jsonb_typeof(body) = 'object' THEN body ELSE '{}' END;
    IF path IN ('/api/ac/presence', '/api/ac/presence_check', '/api/ac/device', '/api/ac/gs_signals') AND upper(coalesce(method, '')) <> 'POST' THEN
        PERFORM api_fail(405, 'use POST');
    END IF;
    CASE path
        WHEN '/api/ac/presence' THEN RETURN ac_presence_token(coalesce(player, 0));
        WHEN '/api/ac/presence_check' THEN
            IF coalesce(player, 0) = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
            RETURN ac_presence_check(body);
        WHEN '/api/ac/device' THEN RETURN ac_device(coalesce(player, 0), body);
        WHEN '/api/ac/gs_signals' THEN RETURN ac_gs_signals(body);
        ELSE RETURN ac_request_pre116(player, method, path, body);
    END CASE;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND (p.proname LIKE 'ac\_%' OR p.proname LIKE 'staff\_%' OR p.proname LIKE 'street\_resolve%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
