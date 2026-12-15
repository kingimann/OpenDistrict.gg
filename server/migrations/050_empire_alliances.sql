-- 050: diplomacy between organisations (docs/EMPIRE.md, "Alliances and diplomacy").
--
-- Organisations (046: orgs, org_members with leader/officer/member roles) sign pacts with each other:
-- * alliance: allies cannot take each other's turf (influence gains in an area an ally holds are multiplied by
--   alliance.ally_area_gain, 0 by default), and each gets a share of the territory bonus in areas the other holds;
-- * non-aggression pact (nap): contesting the partner's turf is allowed but pays a big influence penalty
--   (alliance.nap_area_gain of the gain is kept) and costs trust;
-- * trade agreement: player-to-player market trades between members of the two orgs get part of the market fee back,
--   split between buyer (a discount) and seller. It only refunds the fee, so it never creates money.
-- Leaders (and officers, if alliance.officers_negotiate) propose, accept, decline and withdraw; only leaders break pacts
-- (alliance.officers_break) and declare rivals. Limits per kind, a cooldown after a break, and a trust score per pair of
-- orgs that rises with signed and kept pacts and trades and falls with declines, breaks, rivalry and contested turf.
-- Rivals: an org can name another as a rival; influence gains in areas a rival holds get alliance.rival_gain, and when an
-- ally names the same rival (a joint war) alliance.joint_war_gain more. Signing a nap or alliance ends rivalry between
-- the two. Everything is logged in a diplomacy log the members of both orgs see.
-- Effects plug in with triggers (influence, market_trades) and one replaced stub (emp_territory_bonus), so the
-- systems of 045/046 need no changes. Values are settings (alliance.*).

INSERT INTO settings (key, value) VALUES
    ('alliance.max_allies', '3'),             -- active alliances per organisation
    ('alliance.max_naps', '5'),               -- active non-aggression pacts per organisation
    ('alliance.max_trade', '5'),              -- active trade agreements per organisation
    ('alliance.max_rivals', '3'),             -- rivals an organisation can name
    ('alliance.proposal_hours', '48'),        -- an unanswered proposal expires after this
    ('alliance.break_cooldown_hours', '72'),  -- after a break, no new pact between the two for this long
    ('alliance.officers_negotiate', '1'),     -- 1: officers may propose, accept, decline and withdraw too
    ('alliance.officers_break', '0'),         -- 1: officers may break pacts and name rivals too
    ('alliance.trust_start', '0'),            -- trust between two orgs that never dealt with each other
    ('alliance.trust_max', '100'),            -- trust stays within -max .. max
    ('alliance.trust_min_alliance', '0'),     -- an alliance needs at least this much trust
    ('alliance.trust_min_trade', '-20'),      -- a trade agreement needs at least this much trust
    ('alliance.trust_accept', '5'),           -- a signed pact
    ('alliance.trust_decline', '1'),          -- a declined proposal (taken off)
    ('alliance.trust_break_alliance', '25'),  -- a broken alliance (taken off)
    ('alliance.trust_break_nap', '15'),       -- a broken non-aggression pact (taken off)
    ('alliance.trust_break_trade', '8'),      -- a broken trade agreement (taken off)
    ('alliance.trust_per_day', '1'),          -- each active pact, per day
    ('alliance.trust_per_trade', '0.2'),      -- each market trade under a trade agreement
    ('alliance.trust_contest', '2'),          -- contesting a nap partner's turf (taken off, at most once an hour)
    ('alliance.trust_rival', '10'),           -- naming them a rival (taken off)
    ('alliance.ally_area_gain', '0'),         -- share of influence gains kept in an area an ally holds (0: cannot attack)
    ('alliance.nap_area_gain', '0.25'),       -- share kept in an area a nap partner holds (the influence penalty)
    ('alliance.shared_bonus', '0.5'),         -- share of the territory bonus in areas an ally holds
    ('alliance.trade_fee_cut', '1'),          -- share of the market fee given back on trades between trade partners
    ('alliance.trade_buyer_share', '0.5'),    -- ... of which the buyer gets this share as a discount, the seller the rest
    ('alliance.rival_gain', '0.1'),           -- more influence in areas a rival holds
    ('alliance.joint_war_gain', '0.25')       -- and this much more when an ally named the same rival
ON CONFLICT (key) DO NOTHING;

CREATE TABLE org_pacts (
    id          bigserial PRIMARY KEY,
    kind        text NOT NULL CHECK (kind IN ('alliance', 'nap', 'trade')),
    org_a       bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,   -- proposed it
    org_b       bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,   -- was asked
    status      text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'active', 'declined', 'withdrawn', 'expired', 'broken')),
    message     text,
    proposed_by bigint REFERENCES players(id) ON DELETE SET NULL,
    decided_by  bigint REFERENCES players(id) ON DELETE SET NULL,
    broken_by   bigint REFERENCES orgs(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    decided_at  timestamptz,
    ended_at    timestamptz,
    CHECK (org_a <> org_b)
);
CREATE UNIQUE INDEX org_pacts_open ON org_pacts (least(org_a, org_b), greatest(org_a, org_b), kind) WHERE status IN ('proposed', 'active');
CREATE INDEX org_pacts_a ON org_pacts (org_a, status);
CREATE INDEX org_pacts_b ON org_pacts (org_b, status);

-- one row per pair of orgs that dealt with each other (lo < hi)
CREATE TABLE org_relations (
    org_lo         bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    org_hi         bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    trust          double precision NOT NULL DEFAULT 0,
    trust_at       timestamptz NOT NULL DEFAULT now(),   -- active pacts added trust up to here
    cooldown_until timestamptz,
    contest_at     timestamptz,
    PRIMARY KEY (org_lo, org_hi),
    CHECK (org_lo < org_hi)
);

CREATE TABLE org_rivals (
    org_id     bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    rival_id   bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    by_id      bigint REFERENCES players(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (org_id, rival_id),
    CHECK (org_id <> rival_id)
);
CREATE INDEX org_rivals_rival ON org_rivals (rival_id);

CREATE TABLE org_diplomacy_log (
    id         bigserial PRIMARY KEY,
    org_id     bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    other_id   bigint REFERENCES orgs(id) ON DELETE SET NULL,
    kind       text NOT NULL,
    actor_id   bigint REFERENCES players(id) ON DELETE SET NULL,
    text       text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX org_diplomacy_log_org ON org_diplomacy_log (org_id, id DESC);

ALTER TABLE org_pacts ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_relations ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_rivals ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_diplomacy_log ENABLE ROW LEVEL SECURITY;

-- achievement hooks (counters grow in emp_alliance_signed)
INSERT INTO achievements (code, name, description, counter, target, reward, effects, sort) VALUES
    ('diplomat', 'Diplomat', 'Be in an organisation when it signs a pact.', 'pacts_signed', 1, 2500, '{}'::jsonb, 900),
    ('grand_alliance', 'Grand alliance', 'Be in an organisation when it signs three alliances.', 'alliances_formed', 3, 25000, '{"territory.bonus":0.05}'::jsonb, 910)
ON CONFLICT (code) DO NOTHING;

-- ---------------------------------------------------------------- helpers

CREATE FUNCTION emp_pact_label(k text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE k WHEN 'alliance' THEN 'alliance' WHEN 'nap' THEN 'non-aggression pact' WHEN 'trade' THEN 'trade agreement' ELSE k END
$$;

CREATE FUNCTION emp_pact_a(k text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT CASE WHEN k = 'alliance' THEN 'an ' ELSE 'a ' END || emp_pact_label(k) $$;

CREATE FUNCTION emp_org_label(o bigint) RETURNS text
LANGUAGE sql STABLE AS $$ SELECT format('[%s] %s', tag, name) FROM orgs WHERE id = o $$;

CREATE FUNCTION emp_pact_active(a bigint, b bigint, k text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT a IS NOT NULL AND b IS NOT NULL AND EXISTS (SELECT 1 FROM org_pacts p WHERE p.kind = k AND p.status = 'active'
        AND ((p.org_a = a AND p.org_b = b) OR (p.org_a = b AND p.org_b = a)))
$$;

CREATE FUNCTION emp_pact_count(o bigint, k text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT count(*)::int FROM org_pacts p WHERE p.kind = k AND p.status = 'active' AND (p.org_a = o OR p.org_b = o)
$$;

CREATE FUNCTION emp_pact_max(k text) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT setting_num(CASE k WHEN 'alliance' THEN 'alliance.max_allies' WHEN 'nap' THEN 'alliance.max_naps' ELSE 'alliance.max_trade' END,
                       CASE k WHEN 'alliance' THEN 3 ELSE 5 END)::int
$$;

-- the relation row of two orgs, made on first use, with the trust active pacts earned since it was last read
CREATE FUNCTION emp_relation(a bigint, b bigint) RETURNS org_relations
LANGUAGE plpgsql AS $$
DECLARE r org_relations; lo bigint := least(a, b); hi bigint := greatest(a, b); days double precision; n integer; mx double precision;
BEGIN
    INSERT INTO org_relations (org_lo, org_hi, trust) VALUES (lo, hi, setting_num('alliance.trust_start', 0)) ON CONFLICT DO NOTHING;
    SELECT * INTO r FROM org_relations WHERE org_lo = lo AND org_hi = hi FOR UPDATE;
    days := extract(epoch FROM now() - r.trust_at) / 86400.0;
    SELECT count(*) INTO n FROM org_pacts p WHERE p.status = 'active' AND least(p.org_a, p.org_b) = lo AND greatest(p.org_a, p.org_b) = hi;
    IF days > 0 THEN
        mx := setting_num('alliance.trust_max', 100);
        UPDATE org_relations SET trust = CASE WHEN n > 0 THEN least(mx, greatest(-mx, trust + n * days * setting_num('alliance.trust_per_day', 1))) ELSE trust END,
               trust_at = now()
        WHERE org_lo = lo AND org_hi = hi RETURNING * INTO r;
    END IF;
    RETURN r;
END $$;

CREATE FUNCTION emp_trust_add(a bigint, b bigint, amount double precision) RETURNS double precision
LANGUAGE plpgsql AS $$
DECLARE mx double precision := setting_num('alliance.trust_max', 100); t double precision;
BEGIN
    PERFORM emp_relation(a, b);
    UPDATE org_relations SET trust = least(mx, greatest(-mx, trust + amount))
    WHERE org_lo = least(a, b) AND org_hi = greatest(a, b) RETURNING trust INTO t;
    RETURN t;
END $$;

-- a line in the diplomacy log of one org, and a note to its members (all of them, or only leaders and officers)
CREATE FUNCTION emp_diplo_log(o bigint, other bigint, k text, actor bigint, msg text, notify text DEFAULT 'none') RETURNS void
LANGUAGE plpgsql AS $$
DECLARE m bigint;
BEGIN
    INSERT INTO org_diplomacy_log (org_id, other_id, kind, actor_id, text) VALUES (o, other, k, actor, msg);
    IF notify <> 'none' THEN
        FOR m IN SELECT player_id FROM org_members WHERE org_id = o AND (notify = 'all' OR role <> 'member') AND player_id IS DISTINCT FROM actor LOOP
            PERFORM emp_note(m, 'alliance.' || k, msg);
        END LOOP;
    END IF;
END $$;

-- unanswered proposals run out
CREATE FUNCTION emp_pacts_expire() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE p org_pacts;
BEGIN
    FOR p IN UPDATE org_pacts SET status = 'expired', ended_at = now() WHERE status = 'proposed' AND expires_at < now() RETURNING * LOOP
        PERFORM emp_diplo_log(p.org_a, p.org_b, 'expired', NULL, format('Our %s offer to %s ran out.', emp_pact_label(p.kind), emp_org_label(p.org_b)));
        PERFORM emp_diplo_log(p.org_b, p.org_a, 'expired', NULL, format('The %s offer from %s ran out.', emp_pact_label(p.kind), emp_org_label(p.org_a)));
    END LOOP;
END $$;

-- counters (objectives, achievements) for every member of both orgs when a pact is signed
CREATE FUNCTION emp_alliance_signed(p org_pacts) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE m bigint;
BEGIN
    FOR m IN SELECT player_id FROM org_members WHERE org_id IN (p.org_a, p.org_b) LOOP
        PERFORM emp_track(m, 'pacts_signed', 1);
        IF p.kind = 'alliance' THEN PERFORM emp_track(m, 'alliances_formed', 1); END IF;
    END LOOP;
END $$;

-- ---------------------------------------------------------------- effects

-- an ally (an org in an active alliance with the player's org) holds the area
CREATE FUNCTION emp_ally_controls(player bigint, a text) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce((h->>'controls')::boolean AND (h->>'org') IS NOT NULL
                    AND emp_pact_active(emp_org_of(player), (h->>'org')::bigint, 'alliance'), false)
    FROM (SELECT emp_area_holder(a) AS h) x
$$;

-- 046's stub again: the territory bonus, plus a share of it where an ally holds the area
CREATE OR REPLACE FUNCTION emp_territory_bonus(player bigint, place jsonb, what text) RETURNS double precision
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN place IS NULL OR place->>'hood' IS NULL THEN 0
                WHEN emp_controls(player, place->>'hood') THEN setting_num('territory.bonus', 0.15) * (1 + emp_mod(player, 'territory.bonus'))
                WHEN emp_ally_controls(player, place->>'hood') THEN setting_num('territory.bonus', 0.15) * (1 + emp_mod(player, 'territory.bonus'))
                                                                   * setting_num('alliance.shared_bonus', 0.5)
                ELSE 0 END
$$;

-- What a gain of influence in an area held by another org is worth, by the pacts between the two:
-- an ally's turf (alliance.ally_area_gain), a nap partner's (alliance.nap_area_gain, and trust), a rival's (more).
CREATE FUNCTION emp_alliance_influence_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE cur double precision := 0; delta double precision; mine bigint; h jsonb; holder bigint; mult double precision; r org_relations;
BEGIN
    IF TG_OP = 'INSERT' THEN
        -- an upsert onto an existing row: the UPDATE that follows decides
        IF EXISTS (SELECT 1 FROM influence WHERE player_id = NEW.player_id AND area = NEW.area) THEN RETURN NEW; END IF;
    ELSE
        cur := emp_infl_now(OLD.points, OLD.updated_at);
    END IF;
    delta := NEW.points - cur;
    IF delta <= 1e-9 THEN RETURN NEW; END IF;
    mine := emp_org_of(NEW.player_id);
    IF mine IS NULL THEN RETURN NEW; END IF;
    h := emp_area_holder(NEW.area);
    holder := (h->>'org')::bigint;
    IF holder IS NULL OR holder = mine OR NOT coalesce((h->>'controls')::boolean, false) THEN RETURN NEW; END IF;
    IF emp_pact_active(mine, holder, 'alliance') THEN
        mult := setting_num('alliance.ally_area_gain', 0);
    ELSIF emp_pact_active(mine, holder, 'nap') THEN
        mult := setting_num('alliance.nap_area_gain', 0.25);
        r := emp_relation(mine, holder);
        IF r.contest_at IS NULL OR r.contest_at < now() - interval '1 hour' THEN
            UPDATE org_relations SET contest_at = now() WHERE org_lo = r.org_lo AND org_hi = r.org_hi;
            PERFORM emp_trust_add(mine, holder, -setting_num('alliance.trust_contest', 2));
            PERFORM emp_diplo_log(holder, mine, 'contest', NEW.player_id, format('%s is working our turf in %s despite our non-aggression pact.',
                emp_org_label(mine), NEW.area), 'officers');
            PERFORM emp_diplo_log(mine, holder, 'contest', NEW.player_id, format('Working the turf of %s in %s strains our non-aggression pact.',
                emp_org_label(holder), NEW.area));
        END IF;
    ELSIF EXISTS (SELECT 1 FROM org_rivals WHERE org_id = mine AND rival_id = holder) THEN
        mult := 1 + setting_num('alliance.rival_gain', 0.1);
        IF EXISTS (SELECT 1 FROM org_rivals x WHERE x.rival_id = holder AND x.org_id <> mine AND emp_pact_active(mine, x.org_id, 'alliance')) THEN
            mult := mult + setting_num('alliance.joint_war_gain', 0.25);
        END IF;
    ELSE
        RETURN NEW;
    END IF;
    NEW.points := cur + delta * mult;
    RETURN NEW;
END $$;
CREATE TRIGGER influence_alliance BEFORE INSERT OR UPDATE OF points ON influence FOR EACH ROW EXECUTE FUNCTION emp_alliance_influence_trg();

-- A market trade between members of two orgs with a trade agreement: part of the fee comes back (a discount for the
-- buyer, the rest to the seller). Only the fee is refunded, so no money is made out of nothing.
CREATE FUNCTION emp_alliance_trade_trg() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE ob bigint; os bigint; back bigint; to_buyer bigint;
BEGIN
    IF NEW.buyer_id IS NULL OR NEW.seller_id IS NULL OR NEW.fee <= 0 THEN RETURN NULL; END IF;
    ob := emp_org_of(NEW.buyer_id); os := emp_org_of(NEW.seller_id);
    IF ob IS NULL OR os IS NULL OR ob = os OR NOT emp_pact_active(ob, os, 'trade') THEN RETURN NULL; END IF;
    back := floor(NEW.fee * emp_clamp(setting_num('alliance.trade_fee_cut', 1), 0, 1));
    to_buyer := floor(back * emp_clamp(setting_num('alliance.trade_buyer_share', 0.5), 0, 1));
    PERFORM emp_credit(NEW.buyer_id, to_buyer, 'trade_pact', NEW.id);
    PERFORM emp_credit(NEW.seller_id, back - to_buyer, 'trade_pact', NEW.id);
    PERFORM emp_trust_add(ob, os, setting_num('alliance.trust_per_trade', 0.2));
    PERFORM emp_track(NEW.buyer_id, 'pact_trades', 1);
    PERFORM emp_track(NEW.seller_id, 'pact_trades', 1);
    PERFORM emp_log(NEW.buyer_id, 'alliance.trade', jsonb_build_object('trade', NEW.id, 'seller', NEW.seller_id, 'buyer_back', to_buyer, 'seller_back', back - to_buyer));
    IF to_buyer > 0 THEN
        PERFORM emp_note(NEW.buyer_id, 'alliance.trade', format('Trade agreement discount: %s back.', emp_usd(to_buyer)));
    END IF;
    RETURN NULL;
END $$;
CREATE TRIGGER market_trades_alliance AFTER INSERT ON market_trades FOR EACH ROW EXECUTE FUNCTION emp_alliance_trade_trg();

-- ---------------------------------------------------------------- view

CREATE FUNCTION emp_pact_json(p org_pacts, mine bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', p.id, 'kind', p.kind, 'label', emp_pact_label(p.kind), 'status', p.status,
        'other', jsonb_build_object('id', o.id, 'name', o.name, 'tag', o.tag,
                                    'members', (SELECT count(*) FROM org_members WHERE org_id = o.id)),
        'incoming', p.org_b = mine, 'message', p.message, 'createdAt', p.created_at, 'expiresAt', p.expires_at,
        'since', p.decided_at, 'endedAt', p.ended_at,
        'by', (SELECT username FROM players WHERE id = p.proposed_by))
    FROM orgs o WHERE o.id = CASE WHEN p.org_a = mine THEN p.org_b ELSE p.org_a END
$$;

-- the little summary the overview carries
CREATE FUNCTION emp_alliance_badge(player bigint) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN o IS NULL THEN NULL ELSE jsonb_build_object(
        'allies', emp_pact_count(o, 'alliance'), 'naps', emp_pact_count(o, 'nap'), 'trade', emp_pact_count(o, 'trade'),
        'rivals', (SELECT count(*) FROM org_rivals WHERE org_id = o),
        'incoming', (SELECT count(*) FROM org_pacts WHERE org_b = o AND status = 'proposed' AND expires_at > now())) END
    FROM (SELECT emp_org_of(player) AS o) x
$$;

CREATE FUNCTION emp_alliances_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE m org_members; o orgs; neg boolean; brk boolean; x bigint;
BEGIN
    PERFORM emp_pacts_expire();
    SELECT * INTO m FROM org_members WHERE player_id = player;
    IF m.org_id IS NULL THEN
        RETURN jsonb_build_object('org', NULL, 'kinds', jsonb_build_array('alliance', 'nap', 'trade'));
    END IF;
    SELECT * INTO o FROM orgs WHERE id = m.org_id;
    neg := m.role = 'leader' OR (m.role = 'officer' AND setting_num('alliance.officers_negotiate', 1) > 0);
    brk := m.role = 'leader' OR (m.role = 'officer' AND setting_num('alliance.officers_break', 0) > 0);
    -- bring trust up to date for every pair we have a pact with
    FOR x IN SELECT DISTINCT CASE WHEN org_a = o.id THEN org_b ELSE org_a END FROM org_pacts WHERE status = 'active' AND (org_a = o.id OR org_b = o.id) LOOP
        PERFORM emp_relation(o.id, x);
    END LOOP;
    RETURN jsonb_build_object(
        'org', jsonb_build_object('id', o.id, 'name', o.name, 'tag', o.tag, 'role', m.role),
        'canNegotiate', neg, 'canBreak', brk,
        'limits', jsonb_build_object('alliance', emp_pact_max('alliance'), 'nap', emp_pact_max('nap'), 'trade', emp_pact_max('trade'),
                                     'rivals', setting_num('alliance.max_rivals', 3)),
        'counts', emp_alliance_badge(player),
        'effects', jsonb_build_object('allyAreaGain', setting_num('alliance.ally_area_gain', 0), 'napAreaGain', setting_num('alliance.nap_area_gain', 0.25),
            'sharedBonus', setting_num('alliance.shared_bonus', 0.5), 'tradeFeeCut', setting_num('alliance.trade_fee_cut', 1),
            'buyerShare', setting_num('alliance.trade_buyer_share', 0.5), 'rivalGain', setting_num('alliance.rival_gain', 0.1),
            'jointWarGain', setting_num('alliance.joint_war_gain', 0.25), 'cooldownHours', setting_num('alliance.break_cooldown_hours', 72),
            'proposalHours', setting_num('alliance.proposal_hours', 48), 'trustMinAlliance', setting_num('alliance.trust_min_alliance', 0)),
        'pacts', (SELECT coalesce(jsonb_agg(emp_pact_json(p, o.id) || jsonb_build_object('trust',
                    (SELECT round(trust::numeric, 1) FROM org_relations r WHERE r.org_lo = least(p.org_a, p.org_b) AND r.org_hi = greatest(p.org_a, p.org_b)))
                  ORDER BY p.kind, p.decided_at), '[]')
            FROM org_pacts p WHERE p.status = 'active' AND (p.org_a = o.id OR p.org_b = o.id)),
        'incoming', (SELECT coalesce(jsonb_agg(emp_pact_json(p, o.id) ORDER BY p.id DESC), '[]')
            FROM org_pacts p WHERE p.status = 'proposed' AND p.org_b = o.id),
        'outgoing', (SELECT coalesce(jsonb_agg(emp_pact_json(p, o.id) ORDER BY p.id DESC), '[]')
            FROM org_pacts p WHERE p.status = 'proposed' AND p.org_a = o.id),
        'orgs', (SELECT coalesce(jsonb_agg(y ORDER BY (y->>'members')::int DESC, y->>'name'), '[]') FROM (
            SELECT jsonb_build_object('id', z.id, 'name', z.name, 'tag', z.tag,
                'members', (SELECT count(*) FROM org_members WHERE org_id = z.id),
                'trust', round(coalesce(r.trust, setting_num('alliance.trust_start', 0))::numeric, 1),
                'cooldownUntil', CASE WHEN r.cooldown_until > now() THEN r.cooldown_until END,
                'pacts', (SELECT coalesce(jsonb_agg(p.kind ORDER BY p.kind), '[]') FROM org_pacts p WHERE p.status = 'active'
                          AND ((p.org_a = o.id AND p.org_b = z.id) OR (p.org_a = z.id AND p.org_b = o.id))),
                'rival', EXISTS (SELECT 1 FROM org_rivals WHERE org_id = o.id AND rival_id = z.id),
                'rivalsUs', EXISTS (SELECT 1 FROM org_rivals WHERE org_id = z.id AND rival_id = o.id)) AS y
            FROM orgs z LEFT JOIN org_relations r ON r.org_lo = least(o.id, z.id) AND r.org_hi = greatest(o.id, z.id)
            WHERE z.id <> o.id ORDER BY (SELECT count(*) FROM org_members WHERE org_id = z.id) DESC LIMIT 50) q),
        'rivals', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'name', z.name, 'tag', z.tag,
                'joint', (SELECT coalesce(jsonb_agg(emp_org_label(a.org_id)), '[]') FROM org_rivals a
                          WHERE a.rival_id = z.id AND a.org_id <> o.id AND emp_pact_active(o.id, a.org_id, 'alliance'))) ORDER BY z.name), '[]')
            FROM org_rivals v JOIN orgs z ON z.id = v.rival_id WHERE v.org_id = o.id),
        'allyAreas', (SELECT coalesce(jsonb_agg(jsonb_build_object('area', q.area, 'holder', q.h->>'name') ORDER BY q.area), '[]') FROM (
            SELECT DISTINCT ON (i.area) i.area, emp_area_holder(i.area) AS h FROM influence i JOIN org_members am ON am.player_id = i.player_id
            WHERE emp_pact_active(o.id, am.org_id, 'alliance') AND i.points >= 1 LIMIT 40) q
            WHERE (q.h->>'controls')::boolean AND emp_pact_active(o.id, (q.h->>'org')::bigint, 'alliance')),
        'log', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'text', l.text, 'at', l.created_at,
                    'by', (SELECT username FROM players WHERE id = l.actor_id)) ORDER BY l.id DESC), '[]')
            FROM (SELECT * FROM org_diplomacy_log WHERE org_id = o.id ORDER BY id DESC LIMIT 30) l));
END $$;

-- ---------------------------------------------------------------- actions

CREATE FUNCTION emp_alliance_target(body jsonb) RETURNS orgs
LANGUAGE plpgsql AS $$
DECLARE t orgs;
BEGIN
    IF body ? 'org' AND (body->>'org') ~ '^[0-9]+$' THEN
        SELECT * INTO t FROM orgs WHERE id = (body->>'org')::bigint;
    ELSE
        SELECT * INTO t FROM orgs WHERE tag = upper(btrim(coalesce(body->>'tag', body->>'org', '')))
            OR lower(name) = lower(btrim(coalesce(body->>'tag', body->>'org', body->>'name', ''))) ORDER BY tag = upper(btrim(coalesce(body->>'tag', body->>'org', ''))) DESC LIMIT 1;
    END IF;
    IF t.id IS NULL THEN PERFORM api_fail(404, 'no such organisation'); END IF;
    RETURN t;
END $$;

CREATE FUNCTION emp_alliance_action(player bigint, act text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE m org_members; t orgs; p org_pacts; r org_relations; k text; line text; me text; other bigint; lost double precision;
        neg boolean; brk boolean;
BEGIN
    IF NOT guest_can(player, 'organization') THEN PERFORM api_fail(403, guest_message('organization')); END IF;
    PERFORM emp_pacts_expire();
    SELECT * INTO m FROM org_members WHERE player_id = player;
    IF m.org_id IS NULL THEN PERFORM api_fail(409, 'join or found an organisation first'); END IF;
    PERFORM 1 FROM orgs WHERE id = m.org_id FOR UPDATE;   -- one diplomatic act per org at a time
    neg := m.role = 'leader' OR (m.role = 'officer' AND setting_num('alliance.officers_negotiate', 1) > 0);
    brk := m.role = 'leader' OR (m.role = 'officer' AND setting_num('alliance.officers_break', 0) > 0);
    me := (SELECT username FROM players WHERE id = player);

    IF act = 'propose' THEN
        IF NOT neg THEN PERFORM api_fail(403, 'only your leader (and officers) negotiate'); END IF;
        k := coalesce(body->>'kind', '');
        IF k NOT IN ('alliance', 'nap', 'trade') THEN PERFORM api_fail(400, 'an alliance, a non-aggression pact (nap) or a trade agreement?'); END IF;
        t := emp_alliance_target(body);
        IF t.id = m.org_id THEN PERFORM api_fail(400, 'that is your own organisation'); END IF;
        IF EXISTS (SELECT 1 FROM org_pacts WHERE kind = k AND status IN ('proposed', 'active')
                   AND least(org_a, org_b) = least(m.org_id, t.id) AND greatest(org_a, org_b) = greatest(m.org_id, t.id)) THEN
            PERFORM api_fail(409, format('there is already %s with them, signed or on the table', emp_pact_a(k)));
        END IF;
        r := emp_relation(m.org_id, t.id);
        IF r.cooldown_until > now() THEN
            PERFORM api_fail(409, format('a pact was broken; no new pact with them for %s more hours', ceil(extract(epoch FROM r.cooldown_until - now()) / 3600)));
        END IF;
        IF k = 'alliance' AND r.trust < setting_num('alliance.trust_min_alliance', 0) THEN
            PERFORM api_fail(409, format('an alliance needs trust %s; you have %s', setting_num('alliance.trust_min_alliance', 0), round(r.trust::numeric, 1)));
        END IF;
        IF k = 'trade' AND r.trust < setting_num('alliance.trust_min_trade', -20) THEN PERFORM api_fail(409, 'they do not trust you enough to trade'); END IF;
        IF k = 'alliance' AND EXISTS (SELECT 1 FROM org_rivals WHERE (org_id = m.org_id AND rival_id = t.id) OR (org_id = t.id AND rival_id = m.org_id)) THEN
            PERFORM api_fail(409, 'rivals do not ally: offer a non-aggression pact first');
        END IF;
        IF emp_pact_count(m.org_id, k) >= emp_pact_max(k) THEN
            PERFORM api_fail(409, format('your organisation has the most %s it can have (%s)', emp_pact_label(k) || 's', emp_pact_max(k)));
        END IF;
        INSERT INTO org_pacts (kind, org_a, org_b, message, proposed_by, expires_at)
        VALUES (k, m.org_id, t.id, left(nullif(btrim(coalesce(body->>'message', '')), ''), 200), player,
                now() + make_interval(secs => setting_num('alliance.proposal_hours', 48) * 3600)) RETURNING * INTO p;
        PERFORM emp_diplo_log(m.org_id, t.id, 'proposed', player, format('%s offered %s %s.', me, emp_org_label(t.id), emp_pact_a(k)));
        PERFORM emp_diplo_log(t.id, m.org_id, 'proposed', player, format('%s offers us %s.', emp_org_label(m.org_id), emp_pact_a(k)), 'officers');
        PERFORM emp_log(player, 'alliance.propose', jsonb_build_object('pact', p.id, 'kind', k, 'to', t.id));
        line := format('Offered %s %s.', emp_org_label(t.id), emp_pact_a(k));

    ELSIF act IN ('accept', 'decline', 'withdraw') THEN
        IF NOT neg THEN PERFORM api_fail(403, 'only your leader (and officers) negotiate'); END IF;
        SELECT * INTO p FROM org_pacts WHERE id = CASE WHEN (body->>'pact') ~ '^[0-9]+$' THEN (body->>'pact')::bigint END AND status = 'proposed' FOR UPDATE;
        IF p.id IS NULL OR (act = 'withdraw' AND p.org_a <> m.org_id) OR (act <> 'withdraw' AND p.org_b <> m.org_id) THEN
            PERFORM api_fail(404, 'no such offer');
        END IF;
        other := CASE WHEN p.org_a = m.org_id THEN p.org_b ELSE p.org_a END;
        IF act = 'accept' THEN
            r := emp_relation(p.org_a, p.org_b);
            IF r.cooldown_until > now() THEN PERFORM api_fail(409, 'a pact was broken; wait for the cooldown'); END IF;
            IF p.kind = 'alliance' AND r.trust < setting_num('alliance.trust_min_alliance', 0) THEN PERFORM api_fail(409, 'not enough trust for an alliance'); END IF;
            IF p.kind = 'alliance' AND EXISTS (SELECT 1 FROM org_rivals WHERE (org_id = p.org_a AND rival_id = p.org_b) OR (org_id = p.org_b AND rival_id = p.org_a)) THEN
                PERFORM api_fail(409, 'rivals do not ally');
            END IF;
            IF emp_pact_count(m.org_id, p.kind) >= emp_pact_max(p.kind) THEN
                PERFORM api_fail(409, format('your organisation has the most %ss it can have (%s)', emp_pact_label(p.kind), emp_pact_max(p.kind)));
            END IF;
            IF emp_pact_count(other, p.kind) >= emp_pact_max(p.kind) THEN
                PERFORM api_fail(409, format('they have the most %ss they can have', emp_pact_label(p.kind)));
            END IF;
            UPDATE org_pacts SET status = 'active', decided_by = player, decided_at = now() WHERE id = p.id RETURNING * INTO p;
            UPDATE org_relations SET trust_at = now() WHERE org_lo = least(p.org_a, p.org_b) AND org_hi = greatest(p.org_a, p.org_b);
            PERFORM emp_trust_add(p.org_a, p.org_b, setting_num('alliance.trust_accept', 5));
            IF p.kind IN ('alliance', 'nap') THEN   -- peace ends rivalry between the two
                DELETE FROM org_rivals WHERE (org_id = p.org_a AND rival_id = p.org_b) OR (org_id = p.org_b AND rival_id = p.org_a);
            END IF;
            PERFORM emp_alliance_signed(p);
            PERFORM emp_diplo_log(m.org_id, other, 'signed', player, format('%s signed %s with %s.', me, emp_pact_a(p.kind), emp_org_label(other)), 'all');
            PERFORM emp_diplo_log(other, m.org_id, 'signed', player, format('%s accepted our %s.', emp_org_label(m.org_id), emp_pact_label(p.kind)), 'all');
            line := format('%s signed with %s.', initcap(emp_pact_label(p.kind)), emp_org_label(other));
        ELSIF act = 'decline' THEN
            UPDATE org_pacts SET status = 'declined', decided_by = player, decided_at = now(), ended_at = now() WHERE id = p.id;
            PERFORM emp_trust_add(p.org_a, p.org_b, -setting_num('alliance.trust_decline', 1));
            PERFORM emp_diplo_log(m.org_id, other, 'declined', player, format('%s declined %s with %s.', me, emp_pact_a(p.kind), emp_org_label(other)));
            PERFORM emp_diplo_log(other, m.org_id, 'declined', player, format('%s declined our %s.', emp_org_label(m.org_id), emp_pact_label(p.kind)), 'officers');
            line := 'Offer declined.';
        ELSE
            UPDATE org_pacts SET status = 'withdrawn', decided_by = player, ended_at = now() WHERE id = p.id;
            PERFORM emp_diplo_log(m.org_id, other, 'withdrawn', player, format('%s withdrew our %s offer to %s.', me, emp_pact_label(p.kind), emp_org_label(other)));
            PERFORM emp_diplo_log(other, m.org_id, 'withdrawn', player, format('%s withdrew their %s offer.', emp_org_label(m.org_id), emp_pact_label(p.kind)));
            line := 'Offer withdrawn.';
        END IF;
        PERFORM emp_log(player, 'alliance.' || act, jsonb_build_object('pact', p.id, 'kind', p.kind, 'other', other));

    ELSIF act = 'break' THEN
        IF NOT brk THEN PERFORM api_fail(403, 'only your leader can break a pact'); END IF;
        SELECT * INTO p FROM org_pacts WHERE id = CASE WHEN (body->>'pact') ~ '^[0-9]+$' THEN (body->>'pact')::bigint END AND status = 'active'
            AND (org_a = m.org_id OR org_b = m.org_id) FOR UPDATE;
        IF p.id IS NULL THEN PERFORM api_fail(404, 'no such pact'); END IF;
        other := CASE WHEN p.org_a = m.org_id THEN p.org_b ELSE p.org_a END;
        PERFORM emp_relation(p.org_a, p.org_b);   -- the trust it earned so far
        UPDATE org_pacts SET status = 'broken', broken_by = m.org_id, decided_by = player, ended_at = now() WHERE id = p.id;
        lost := setting_num('alliance.trust_break_' || p.kind, 10);
        PERFORM emp_trust_add(p.org_a, p.org_b, -lost);
        UPDATE org_relations SET cooldown_until = now() + make_interval(secs => setting_num('alliance.break_cooldown_hours', 72) * 3600)
        WHERE org_lo = least(p.org_a, p.org_b) AND org_hi = greatest(p.org_a, p.org_b);
        PERFORM emp_diplo_log(m.org_id, other, 'broken', player, format('%s broke our %s with %s (trust -%s).', me, emp_pact_label(p.kind), emp_org_label(other), lost), 'all');
        PERFORM emp_diplo_log(other, m.org_id, 'broken', player, format('%s broke their %s with us.', emp_org_label(m.org_id), emp_pact_label(p.kind)), 'all');
        PERFORM emp_log(player, 'alliance.break', jsonb_build_object('pact', p.id, 'kind', p.kind, 'other', other));
        line := format('The %s with %s is over.', emp_pact_label(p.kind), emp_org_label(other));

    ELSIF act = 'rival' THEN
        IF NOT brk THEN PERFORM api_fail(403, 'only your leader names rivals'); END IF;
        t := emp_alliance_target(body);
        IF t.id = m.org_id THEN PERFORM api_fail(400, 'that is your own organisation'); END IF;
        IF EXISTS (SELECT 1 FROM org_rivals WHERE org_id = m.org_id AND rival_id = t.id) THEN PERFORM api_fail(409, 'they are your rival already'); END IF;
        IF emp_pact_active(m.org_id, t.id, 'alliance') OR emp_pact_active(m.org_id, t.id, 'nap') THEN
            PERFORM api_fail(409, 'break your pact with them first');
        END IF;
        IF (SELECT count(*) FROM org_rivals WHERE org_id = m.org_id) >= setting_num('alliance.max_rivals', 3) THEN PERFORM api_fail(409, 'you have as many rivals as you can handle'); END IF;
        INSERT INTO org_rivals (org_id, rival_id, by_id) VALUES (m.org_id, t.id, player);
        PERFORM emp_trust_add(m.org_id, t.id, -setting_num('alliance.trust_rival', 10));
        PERFORM emp_diplo_log(m.org_id, t.id, 'rival', player, format('%s named %s our rival.', me, emp_org_label(t.id)), 'all');
        PERFORM emp_diplo_log(t.id, m.org_id, 'rival', player, format('%s named us their rival.', emp_org_label(m.org_id)), 'all');
        PERFORM emp_log(player, 'alliance.rival', jsonb_build_object('org', t.id));
        line := format('%s is now your rival.', emp_org_label(t.id));

    ELSIF act = 'unrival' THEN
        IF NOT brk THEN PERFORM api_fail(403, 'only your leader names rivals'); END IF;
        t := emp_alliance_target(body);
        DELETE FROM org_rivals WHERE org_id = m.org_id AND rival_id = t.id;
        IF NOT FOUND THEN PERFORM api_fail(404, 'they are not your rival'); END IF;
        PERFORM emp_diplo_log(m.org_id, t.id, 'unrival', player, format('%s dropped the rivalry with %s.', me, emp_org_label(t.id)));
        PERFORM emp_diplo_log(t.id, m.org_id, 'unrival', player, format('%s no longer calls us rivals.', emp_org_label(m.org_id)));
        line := 'Rivalry dropped.';
    ELSE
        PERFORM api_fail(404, 'not found');
    END IF;
    RETURN emp_alliances_view(player) || jsonb_build_object('line', line);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace
               AND p.proname IN ('emp_pact_label', 'emp_pact_a', 'emp_org_label', 'emp_pact_active', 'emp_pact_count', 'emp_pact_max', 'emp_relation',
                   'emp_trust_add', 'emp_diplo_log', 'emp_pacts_expire', 'emp_alliance_signed', 'emp_ally_controls', 'emp_territory_bonus',
                   'emp_alliance_influence_trg', 'emp_alliance_trade_trg', 'emp_pact_json', 'emp_alliance_badge', 'emp_alliances_view',
                   'emp_alliance_target', 'emp_alliance_action') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
