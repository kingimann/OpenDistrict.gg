-- Crew jobs and gang wars (owner, 2026-12-15: "allow friends to do jobs together, gang wars, etc").
--
-- Crew jobs: jobs only a party can do, together, in person. The party's leader starts one at the right kind of place
-- (a job board, a store, a chop shop, a bank ...); every member who is online and within crew.reach_m of it takes part,
-- and the job needs at least its min_members of them. It runs for its minutes; then it is settled once, for everyone:
-- one roll for the crew (a bigger crew does better), pay for each member (each with their own modifiers, so the
-- together bonus of 060 counts too), XP, and for crimes heat, influence where it happened, and on a failure arrests or
-- fines. The result goes to the party chat and to each member's notes.
--
-- Gang wars: an organisation's leader or officer declares war on another organisation over a neighbourhood, standing in
-- it (in person), with a stake. For war.hours both sides score: members standing in that neighbourhood make hits
-- (a cooldown, energy, and a risk of getting hurt that grows with the enemies around), and crime crew jobs done there
-- count too. At the end the side with more points wins (a tie: the defender): the winners each gain influence there,
-- the losers lose war.loser_cut of theirs, and the stake goes back to the attacker if they won, or to the defenders who
-- fought if they lost. Orgs with an alliance or a non-aggression pact cannot go to war (break it first).
-- Every number is a setting or a row in crew_jobs.

INSERT INTO settings (key, value) VALUES
    ('crew.reach_m', '60'),               -- members this close to the place take part
    ('crew.size_bonus', '0.05'),          -- success per member above the minimum
    ('crew.size_pay', '0.1'),             -- pay per member above one (crews earn more each)
    ('crew.fail_pay', '0.4'),             -- a legal job that goes wrong still pays this share
    ('crew.result_minutes', '30'),        -- a finished job's result shows this long
    ('war.hours', '24'),
    ('war.stake', '2000'),                -- what declaring costs (times the price index)
    ('war.max_active', '2'),              -- wars an org is in at once
    ('war.cooldown_hours', '24'),         -- after a war, the same two orgs cannot fight again for this long
    ('war.min_points', '5'),              -- the defender needs at least this much influence in the area
    ('war.hit_minutes', '5'),             -- between two hits by one player
    ('war.hit_energy', '8'),
    ('war.hit_points', '10'),
    ('war.hurt_base', '0.12'),            -- chance to get hurt on a hit ...
    ('war.hurt_per_enemy', '0.08'),       -- ... plus this per enemy online in the area
    ('war.hurt_max', '0.6'),
    ('war.hurt_health', '18'),            -- health lost when hurt
    ('war.hit_heat', '2'),                -- notoriety per hit
    ('war.crew_points', '0.02'),          -- a crime crew job in the area: this many points per dollar it paid
    ('war.win_influence', '40'),          -- each winner who fought gains this much influence there
    ('war.loser_cut', '0.6')              -- the losers lose this share of their influence there
ON CONFLICT (key) DO NOTHING;

CREATE TABLE crew_jobs (
    code        text PRIMARY KEY,
    name        text NOT NULL,
    blurb       text NOT NULL,
    kinds       text[] NOT NULL,              -- where it is done (venue kinds)
    min_members integer NOT NULL CHECK (min_members >= 2),
    max_members integer NOT NULL,
    minutes     integer NOT NULL CHECK (minutes >= 1),
    pay         integer NOT NULL,             -- per member, before the price index and modifiers
    xp          integer NOT NULL DEFAULT 20,
    crime       boolean NOT NULL DEFAULT false,
    success     double precision NOT NULL,    -- base chance
    heat        double precision NOT NULL DEFAULT 0,   -- notoriety per member
    arrest      double precision NOT NULL DEFAULT 0,   -- on a failure, per member
    jail_minutes integer NOT NULL DEFAULT 0,
    fine        double precision NOT NULL DEFAULT 0,   -- on a failure without arrest: this share of the pay
    influence   double precision NOT NULL DEFAULT 0,   -- per member, where it was done
    energy      integer NOT NULL DEFAULT 10,
    level       integer NOT NULL DEFAULT 1,           -- the leader's level needed
    sort        integer NOT NULL DEFAULT 100
);
ALTER TABLE crew_jobs ENABLE ROW LEVEL SECURITY;
INSERT INTO crew_jobs (code, name, blurb, kinds, min_members, max_members, minutes, pay, xp, crime, success, heat, arrest, jail_minutes, fine, influence, energy, level, sort) VALUES
    ('moving_crew',   'Moving crew',       'Carry a family''s life up four flights of stairs. Honest, sweaty work.', ARRAY['jobs'], 2, 4, 15, 110, 25, false, 0.92, 0, 0, 0, 0, 0, 12, 1, 10),
    ('night_restock', 'Night restock',     'Unload the night delivery and fill the shelves before opening.',        ARRAY['shop', 'food'], 2, 3, 12, 85, 20, false, 0.95, 0, 0, 0, 0, 0, 10, 1, 20),
    ('street_promo',  'Street promotion',  'Flyers, posters and loud talk all over the neighbourhood.',             ARRAY['jobs', 'social'], 2, 5, 10, 60, 18, false, 0.9, 0, 0, 0, 0, 4, 8, 1, 30),
    ('stick_up',      'Store stick-up',    'One watches the door, one empties the till. In and out.',               ARRAY['shop', 'food', 'gas'], 2, 4, 6, 320, 40, true, 0.66, 6, 0.15, 15, 0.5, 6, 12, 3, 40),
    ('car_ring',      'Car theft ring',    'Lift three cars across town and bring them in before the plates are called in.', ARRAY['chop'], 2, 4, 18, 720, 70, true, 0.6, 9, 0.2, 25, 0.6, 8, 15, 5, 50),
    ('bank_job',      'Bank job',          'The big one: a crew, a plan and a vault. It needs everyone.',          ARRAY['bank'], 3, 5, 25, 2600, 160, true, 0.45, 18, 0.35, 60, 0.8, 15, 20, 10, 60)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE crew_runs (
    id          bigserial PRIMARY KEY,
    party_id    bigint REFERENCES parties(id) ON DELETE SET NULL,
    job         text NOT NULL REFERENCES crew_jobs(code),
    venue_id    bigint REFERENCES venues(id) ON DELETE SET NULL,
    leader_id   bigint REFERENCES players(id) ON DELETE SET NULL,
    members     bigint[] NOT NULL,
    place       jsonb,                         -- emp_where at the start (the neighbourhood, for influence and wars)
    started_at  timestamptz NOT NULL DEFAULT now(),
    ends_at     timestamptz NOT NULL,
    status      text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'success', 'failed')),
    result      jsonb,
    settled_at  timestamptz
);
CREATE INDEX crew_runs_party ON crew_runs (party_id, id DESC);
CREATE INDEX crew_runs_running ON crew_runs (ends_at) WHERE status = 'running';
CREATE INDEX crew_runs_members ON crew_runs USING gin (members);
ALTER TABLE crew_runs ENABLE ROW LEVEL SECURITY;

CREATE TABLE gang_wars (
    id            bigserial PRIMARY KEY,
    attacker_org  bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    defender_org  bigint NOT NULL REFERENCES orgs(id) ON DELETE CASCADE,
    area          text NOT NULL,              -- a neighbourhood (properties.hood_key)
    region_id     integer,
    stake         bigint NOT NULL DEFAULT 0,
    declared_by   bigint REFERENCES players(id) ON DELETE SET NULL,
    started_at    timestamptz NOT NULL DEFAULT now(),
    ends_at       timestamptz NOT NULL,
    attacker_pts  double precision NOT NULL DEFAULT 0,
    defender_pts  double precision NOT NULL DEFAULT 0,
    status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'over')),
    winner_org    bigint,
    settled_at    timestamptz,
    CHECK (attacker_org <> defender_org)
);
CREATE INDEX gang_wars_active ON gang_wars (ends_at) WHERE status = 'active';
CREATE INDEX gang_wars_area ON gang_wars (area) WHERE status = 'active';
ALTER TABLE gang_wars ENABLE ROW LEVEL SECURITY;

CREATE TABLE war_hits (
    war_id    bigint NOT NULL REFERENCES gang_wars(id) ON DELETE CASCADE,
    player_id bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    org_id    bigint NOT NULL,
    points    double precision NOT NULL,
    kind      text NOT NULL DEFAULT 'hit',     -- hit, crew
    hurt      boolean NOT NULL DEFAULT false,
    at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX war_hits_war ON war_hits (war_id, player_id);
CREATE INDEX war_hits_player ON war_hits (player_id, at DESC);
ALTER TABLE war_hits ENABLE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- neighbourhood names

-- A neighbourhood's made-up name, the same every time (its key is a map tile: 15/x/y).
CREATE FUNCTION area_name(k text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE WHEN k IS NULL THEN NULL ELSE
        (ARRAY['Ash', 'Briar', 'Cedar', 'Copper', 'Elm', 'Fern', 'Flint', 'Granite', 'Harbour', 'Hazel', 'Iron', 'Juniper',
               'Kings', 'Lark', 'Linden', 'Maple', 'Marsh', 'Mill', 'North', 'Oak', 'Pine', 'Quarry', 'Raven', 'Rose', 'Salt',
               'Silver', 'Stone', 'Thorn', 'Union', 'Vine', 'West', 'Willow'])[1 + abs(hashtext(k || ':a')) % 32]
        || ' ' ||
        (ARRAY['Heights', 'Park', 'Row', 'End', 'Flats', 'Yard', 'Gardens', 'Hill', 'Square', 'Side', 'Point', 'Court',
               'Market', 'Docks', 'Village', 'Cross'])[1 + abs(hashtext(k || ':b')) % 16] END
$$;

-- the turf screen names the neighbourhoods
ALTER FUNCTION emp_territory_view(bigint) RENAME TO emp_territory_view_061;
CREATE FUNCTION emp_territory_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := emp_territory_view_061(player);
BEGIN
    RETURN r || jsonb_build_object(
        'here', CASE WHEN jsonb_typeof(r->'here') = 'object' THEN (r->'here') || jsonb_build_object('hoodName', area_name(r->'here'->>'hood'),
                                                          'districtName', area_name(r->'here'->>'district')) ELSE r->'here' END,
        'areas', (SELECT coalesce(jsonb_agg(a || jsonb_build_object('name', area_name(a->>'area'))), '[]') FROM jsonb_array_elements(r->'areas') a));
END $$;

-- ---------------------------------------------------------------- crew jobs

-- the party members online and within reach of a place (the leader first)
CREATE FUNCTION crew_present(pid bigint, v venues) RETURNS bigint[]
LANGUAGE sql STABLE AS $$
    SELECT coalesce(array_agg(p.id ORDER BY p.id = (SELECT leader_id FROM parties WHERE id = pid) DESC, m.joined_at), '{}')
    FROM party_members m JOIN players p ON p.id = m.player_id
    WHERE m.party_id = pid AND social_online(p) AND travel_position(p.id) IS NOT NULL
      AND ST_DWithin(travel_position(p.id)::geography, v.place::geography, setting_num('crew.reach_m', 60))
$$;

-- points to a gang war for something an org member did in an area at war
CREATE FUNCTION war_score(player bigint, area_ text, pts double precision, k text) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE o bigint := emp_org_of(player); w gang_wars;
BEGIN
    IF o IS NULL OR area_ IS NULL OR pts <= 0 THEN RETURN false; END IF;
    SELECT * INTO w FROM gang_wars WHERE status = 'active' AND area = area_ AND ends_at > now()
        AND o IN (attacker_org, defender_org) ORDER BY id LIMIT 1 FOR UPDATE;
    IF w.id IS NULL THEN RETURN false; END IF;
    IF o = w.attacker_org THEN UPDATE gang_wars SET attacker_pts = attacker_pts + pts WHERE id = w.id;
    ELSE UPDATE gang_wars SET defender_pts = defender_pts + pts WHERE id = w.id; END IF;
    INSERT INTO war_hits (war_id, player_id, org_id, points, kind) VALUES (w.id, player, o, pts, k);
    RETURN true;
END $$;

-- settles one finished crew job (once), for everyone in it
CREATE FUNCTION crew_settle_run(rid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE r crew_runs; j crew_jobs; n integer; chance double precision; ok boolean; m bigint; pay bigint; lines jsonb := '[]';
        jailed boolean; lost bigint; war boolean := false; who text;
BEGIN
    SELECT * INTO r FROM crew_runs WHERE id = rid AND status = 'running' AND ends_at <= now() FOR UPDATE SKIP LOCKED;
    IF r.id IS NULL THEN RETURN; END IF;
    SELECT * INTO j FROM crew_jobs WHERE code = r.job;
    n := cardinality(r.members);
    chance := j.success + setting_num('crew.size_bonus', 0.05) * greatest(0, n - j.min_members)
        + (SELECT avg(emp_mod(x, 'activity.success')) FROM unnest(r.members) x);
    chance := least(0.95, greatest(0.05, chance));
    ok := random() < chance;
    FOREACH m IN ARRAY r.members LOOP
        CONTINUE WHEN NOT EXISTS (SELECT 1 FROM players WHERE id = m);
        PERFORM emp_player(m);
        pay := ceil(j.pay * emp_index() * (1 + setting_num('crew.size_pay', 0.1) * (n - 1)) * (1 + emp_mod(m, 'activity.reward'))
                    * CASE WHEN ok THEN 1 WHEN j.crime THEN 0 ELSE setting_num('crew.fail_pay', 0.4) END)::bigint;
        jailed := false; lost := 0;
        IF pay > 0 THEN PERFORM emp_credit_cash(m, pay, 'crew', r.id); END IF;
        PERFORM api_add_xp(m, ceil(j.xp * CASE WHEN ok THEN 1 ELSE 0.4 END)::bigint);
        IF j.crime THEN
            UPDATE players SET notoriety = notoriety + j.heat * CASE WHEN ok THEN 1 ELSE 1.5 END, notoriety_at = now() WHERE id = m;
            IF ok THEN
                PERFORM emp_influence_add(m, r.place, j.influence);
                IF war_score(m, r.place->>'hood', pay * setting_num('war.crew_points', 0.02), 'crew') THEN war := true; END IF;
            ELSIF random() < j.arrest THEN
                UPDATE players SET jailed_until = now() + make_interval(mins => j.jail_minutes), wanted = 0 WHERE id = m;
                jailed := true;
            ELSIF j.fine > 0 THEN
                lost := emp_charge(m, ceil(j.pay * emp_index() * j.fine)::bigint, 'fines');
            END IF;
        ELSIF ok AND j.influence > 0 THEN
            PERFORM emp_influence_add(m, r.place, j.influence);
        END IF;
        who := (SELECT username FROM players WHERE id = m);
        lines := lines || jsonb_build_object('id', m, 'name', who, 'pay', pay, 'jailed', jailed, 'fined', lost);
        PERFORM emp_note(m, 'crew', CASE WHEN ok THEN format('%s went well: you made %s.', j.name, emp_usd(pay))
            WHEN jailed THEN format('%s went wrong and you were arrested (%s min).', j.name, j.jail_minutes)
            WHEN pay > 0 THEN format('%s went wrong: you still made %s.', j.name, emp_usd(pay))
            ELSE format('%s went wrong.%s', j.name, CASE WHEN lost > 0 THEN ' Fined ' || emp_usd(lost) || '.' ELSE '' END) END);
        PERFORM emp_track(m, 'crew_jobs', 1);
    END LOOP;
    UPDATE crew_runs SET status = CASE WHEN ok THEN 'success' ELSE 'failed' END, settled_at = now(),
        result = jsonb_build_object('ok', ok, 'chance', round(chance::numeric, 2), 'members', lines, 'war', war) WHERE id = r.id;
    IF r.party_id IS NOT NULL AND EXISTS (SELECT 1 FROM parties WHERE id = r.party_id) THEN
        PERFORM party_say(r.party_id, NULL, CASE WHEN ok THEN format('%s: done, %s each.', j.name,
                emp_usd((SELECT max((x->>'pay')::bigint) FROM jsonb_array_elements(lines) x)))
            ELSE format('%s went wrong.', j.name) END || CASE WHEN war THEN ' It counts in the war.' ELSE '' END);
    END IF;
END $$;

-- every finished crew job a player was in (called whenever they look)
CREATE FUNCTION crew_settle(player bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE rid bigint;
BEGIN
    FOR rid IN SELECT id FROM crew_runs WHERE status = 'running' AND ends_at <= now() AND members @> ARRAY[player] ORDER BY id LOOP
        PERFORM crew_settle_run(rid);
    END LOOP;
END $$;

CREATE FUNCTION crew_run_json(r crew_runs) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', r.id, 'job', r.job, 'name', j.name, 'crime', j.crime, 'status', r.status,
        'startedAt', r.started_at, 'endsAt', r.ends_at, 'place', (SELECT name FROM venues WHERE id = r.venue_id),
        'members', (SELECT coalesce(jsonb_agg(p.username ORDER BY array_position(r.members, p.id)), '[]') FROM players p WHERE p.id = ANY (r.members)),
        'result', r.result)
    FROM crew_jobs j WHERE j.code = r.job
$$;

-- GET /api/empire/crew
CREATE FUNCTION crew_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); pa parties; lead_ boolean; run crew_runs; last crew_runs; lvl integer;
BEGIN
    PERFORM crew_settle(player);
    SELECT * INTO pa FROM parties WHERE id = pid;
    lead_ := pa.leader_id = player;
    SELECT * INTO run FROM crew_runs WHERE members @> ARRAY[player] AND status = 'running' ORDER BY id DESC LIMIT 1;
    SELECT * INTO last FROM crew_runs WHERE members @> ARRAY[player] AND status <> 'running'
        AND settled_at > now() - make_interval(mins => setting_num('crew.result_minutes', 30)::int) ORDER BY id DESC LIMIT 1;
    SELECT level INTO lvl FROM players WHERE id = pa.leader_id;
    RETURN jsonb_build_object('party', pid IS NOT NULL, 'leader', coalesce(lead_, false),
        'size', (SELECT count(*) FROM party_members WHERE party_id = pid),
        'run', CASE WHEN run.id IS NOT NULL THEN crew_run_json(run) END,
        'last', CASE WHEN last.id IS NOT NULL THEN crew_run_json(last) END,
        'jobs', (SELECT coalesce(jsonb_agg(x.j ORDER BY x.sort), '[]') FROM (
            SELECT c.sort, jsonb_build_object('code', c.code, 'name', c.name, 'blurb', c.blurb, 'kinds', c.kinds,
                'kindLabels', (SELECT jsonb_agg(k.label ORDER BY array_position(c.kinds, k.code)) FROM venue_kinds k WHERE k.code = ANY (c.kinds)),
                'min', c.min_members, 'max', c.max_members, 'minutes', c.minutes, 'crime', c.crime, 'level', c.level,
                'pay', ceil(c.pay * emp_index())::bigint, 'xp', c.xp, 'success', c.success, 'heat', c.heat,
                'here', CASE WHEN at.id IS NOT NULL THEN at.name END,
                'present', CASE WHEN at.id IS NOT NULL AND pid IS NOT NULL THEN cardinality(crew_present(pid, at)) END,
                'nearest', CASE WHEN at.id IS NULL THEN go_nearest(player, c.kinds) END,
                'levelOk', coalesce(lvl, 0) >= c.level) AS j
            FROM crew_jobs c LEFT JOIN LATERAL (SELECT * FROM venues v WHERE v.id = (go_at(player, c.kinds)).id) at ON true) x));
END $$;

-- POST /api/empire/crew/start {job}: the leader, at the place, with enough of the party there
CREATE FUNCTION crew_start(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); pa parties; j crew_jobs; v venues; k venue_kinds; who bigint[]; m bigint; r crew_runs;
        tired text;
BEGIN
    IF NOT guest_can(player, 'party') THEN PERFORM api_fail(403, guest_message('party')); END IF;
    IF pid IS NULL THEN PERFORM api_fail(409, 'crew jobs are for a party: start one and invite friends'); END IF;
    SELECT * INTO pa FROM parties WHERE id = pid FOR UPDATE;
    IF pa.leader_id <> player THEN PERFORM api_fail(403, 'only the party leader starts a crew job'); END IF;
    SELECT * INTO j FROM crew_jobs WHERE code = body->>'job';
    IF j.code IS NULL THEN PERFORM api_fail(404, 'no such crew job'); END IF;
    IF (SELECT level FROM players WHERE id = player) < j.level THEN PERFORM api_fail(403, format('%s needs level %s', j.name, j.level)); END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN PERFORM api_fail(423, 'you are in jail'); END IF;
    v := go_at(player, j.kinds);
    IF v.id IS NULL THEN
        PERFORM api_fail(403, format('go to a %s to do this', lower((SELECT string_agg(label, ' or ') FROM venue_kinds WHERE code = ANY (j.kinds)))));
    END IF;
    SELECT * INTO k FROM venue_kinds WHERE code = v.kind;
    IF NOT place_open(k, v.place) THEN PERFORM api_fail(409, format('%s is closed', v.name)); END IF;
    who := crew_present(pid, v);
    who := who[1:j.max_members];
    IF cardinality(who) < j.min_members THEN
        PERFORM api_fail(409, format('%s needs %s of the party here (within %s m); %s %s', j.name, j.min_members,
            setting_num('crew.reach_m', 60)::int, cardinality(who), CASE WHEN cardinality(who) = 1 THEN 'is' ELSE 'are' END));
    END IF;
    IF EXISTS (SELECT 1 FROM crew_runs WHERE status = 'running' AND members && who) THEN
        PERFORM api_fail(409, 'someone in the crew is already on a crew job');
    END IF;
    SELECT string_agg(p.username, ', ') INTO tired FROM players p WHERE p.id = ANY (who)
        AND (energy_now(p.id) < j.energy OR coalesce(p.jailed_until > now(), false));
    IF tired IS NOT NULL THEN PERFORM api_fail(409, format('too tired or locked up: %s', tired)); END IF;
    FOREACH m IN ARRAY who LOOP
        UPDATE players SET energy = greatest(0, energy_now(m) - j.energy), energy_at = now() WHERE id = m;
    END LOOP;
    INSERT INTO crew_runs (party_id, job, venue_id, leader_id, members, place, ends_at)
    VALUES (pid, j.code, v.id, player, who, emp_where(player), now() + make_interval(mins => j.minutes)) RETURNING * INTO r;
    PERFORM party_say(pid, NULL, format('%s started at %s with %s. Back in %s min.', j.name, v.name,
        (SELECT string_agg(username, ', ' ORDER BY array_position(who, id)) FROM players WHERE id = ANY (who)), j.minutes));
    RETURN crew_view(player) || jsonb_build_object('line', format('%s started with %s of you.', j.name, cardinality(who)));
END $$;

-- ---------------------------------------------------------------- gang wars

CREATE FUNCTION war_settle_one(wid bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE w gang_wars; win bigint; lose bigint; m bigint; fighters bigint[]; share bigint; att boolean; t text;
BEGIN
    SELECT * INTO w FROM gang_wars WHERE id = wid AND status = 'active' AND ends_at <= now() FOR UPDATE SKIP LOCKED;
    IF w.id IS NULL THEN RETURN; END IF;
    att := w.attacker_pts > w.defender_pts;
    win := CASE WHEN att THEN w.attacker_org ELSE w.defender_org END;
    lose := CASE WHEN att THEN w.defender_org ELSE w.attacker_org END;
    -- the winners who fought gain influence there; the losers' influence there is cut
    FOR m IN SELECT DISTINCT player_id FROM war_hits WHERE war_id = w.id AND org_id = win LOOP
        PERFORM emp_influence_add(m, jsonb_build_object('hood', w.area, 'region', w.region_id), setting_num('war.win_influence', 40));
    END LOOP;
    UPDATE influence i SET points = emp_infl_now(i.points, i.updated_at) * (1 - setting_num('war.loser_cut', 0.6)), updated_at = now()
    FROM org_members om WHERE om.player_id = i.player_id AND om.org_id = lose AND i.area = w.area;
    -- the stake: back to the attacker if they won, else shared by the defenders who fought (or their leader)
    IF w.stake > 0 THEN
        IF att THEN
            IF w.declared_by IS NOT NULL THEN PERFORM emp_credit(w.declared_by, w.stake, 'war', w.id); END IF;
        ELSE
            SELECT array_agg(DISTINCT player_id) INTO fighters FROM war_hits WHERE war_id = w.id AND org_id = w.defender_org;
            fighters := coalesce(fighters, ARRAY(SELECT leader_id FROM orgs WHERE id = w.defender_org AND leader_id IS NOT NULL));
            IF cardinality(fighters) > 0 THEN
                share := floor(w.stake / cardinality(fighters));
                FOREACH m IN ARRAY fighters LOOP PERFORM emp_credit(m, share, 'war', w.id); END LOOP;
            END IF;
        END IF;
    END IF;
    UPDATE gang_wars SET status = 'over', winner_org = win, settled_at = now() WHERE id = w.id;
    t := format('The war for %s is over: %s won, %s to %s.', area_name(w.area), (SELECT name FROM orgs WHERE id = win),
        round(greatest(w.attacker_pts, w.defender_pts)::numeric), round(least(w.attacker_pts, w.defender_pts)::numeric));
    FOR m IN SELECT player_id FROM org_members WHERE org_id IN (w.attacker_org, w.defender_org) LOOP
        PERFORM emp_note(m, 'war', t);
    END LOOP;
END $$;

CREATE FUNCTION war_settle() RETURNS void
LANGUAGE plpgsql AS $$
DECLARE wid bigint;
BEGIN
    FOR wid IN SELECT id FROM gang_wars WHERE status = 'active' AND ends_at <= now() ORDER BY id LIMIT 20 LOOP
        PERFORM war_settle_one(wid);
    END LOOP;
END $$;

CREATE FUNCTION war_json(player bigint, w gang_wars) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', w.id, 'area', w.area, 'areaName', area_name(w.area), 'status', w.status, 'startedAt', w.started_at, 'endsAt', w.ends_at,
        'attacker', jsonb_build_object('id', w.attacker_org, 'name', a.name, 'tag', a.tag, 'points', round(w.attacker_pts::numeric, 1)),
        'defender', jsonb_build_object('id', w.defender_org, 'name', d.name, 'tag', d.tag, 'points', round(w.defender_pts::numeric, 1)),
        'side', CASE emp_org_of(player) WHEN w.attacker_org THEN 'attacker' WHEN w.defender_org THEN 'defender' END,
        'stake', w.stake, 'winner', w.winner_org,
        'myPoints', (SELECT round(coalesce(sum(points), 0)::numeric, 1) FROM war_hits h WHERE h.war_id = w.id AND h.player_id = player),
        'fighters', (SELECT count(DISTINCT player_id) FROM war_hits h WHERE h.war_id = w.id),
        'top', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', t.username, 'tag', t.tag, 'points', round(t.pts::numeric, 1)) ORDER BY t.pts DESC), '[]')
                FROM (SELECT p.username, o.tag, sum(h.points) AS pts FROM war_hits h JOIN players p ON p.id = h.player_id JOIN orgs o ON o.id = h.org_id
                      WHERE h.war_id = w.id GROUP BY p.username, o.tag ORDER BY sum(h.points) DESC LIMIT 5) t))
    FROM orgs a, orgs d WHERE a.id = w.attacker_org AND d.id = w.defender_org
$$;

-- the enemies online in the area (for the risk of a hit)
CREATE FUNCTION war_enemies_here(player bigint, w gang_wars) RETURNS integer
LANGUAGE sql STABLE AS $$
    SELECT count(*)::int FROM org_members om JOIN players p ON p.id = om.player_id
    WHERE om.org_id = CASE WHEN emp_org_of(player) = w.attacker_org THEN w.defender_org ELSE w.attacker_org END
      AND social_online(p) AND (emp_where(p.id)->>'hood') = w.area
$$;

-- GET /api/empire/wars
CREATE FUNCTION war_view(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE o bigint := emp_org_of(player); here jsonb := emp_where(player); role_ text; last timestamptz;
BEGIN
    PERFORM war_settle();
    SELECT role INTO role_ FROM org_members WHERE player_id = player;
    SELECT max(at) INTO last FROM war_hits WHERE player_id = player AND kind = 'hit';
    RETURN jsonb_build_object('org', CASE WHEN o IS NOT NULL THEN (SELECT jsonb_build_object('id', id, 'name', name, 'tag', tag) FROM orgs WHERE id = o) END,
        'canDeclare', coalesce(role_ IN ('leader', 'officer'), false),
        'here', here->>'hood', 'hereName', area_name(here->>'hood'),
        'stake', ceil(setting_num('war.stake', 2000) * emp_index())::bigint, 'hours', setting_num('war.hours', 24),
        'hitMinutes', setting_num('war.hit_minutes', 5), 'hitEnergy', setting_num('war.hit_energy', 8),
        'nextHitAt', CASE WHEN last IS NOT NULL AND last > now() - make_interval(mins => setting_num('war.hit_minutes', 5)::int)
                          THEN last + make_interval(mins => setting_num('war.hit_minutes', 5)::int) END,
        'wars', (SELECT coalesce(jsonb_agg(war_json(player, w) ORDER BY w.ends_at), '[]') FROM gang_wars w
                 WHERE w.status = 'active' AND o IN (w.attacker_org, w.defender_org)),
        'past', (SELECT coalesce(jsonb_agg(war_json(player, w) ORDER BY w.settled_at DESC), '[]') FROM (
                 SELECT * FROM gang_wars w WHERE w.status = 'over' AND o IN (w.attacker_org, w.defender_org) ORDER BY settled_at DESC LIMIT 5) w),
        'targets', CASE WHEN o IS NULL OR here->>'hood' IS NULL THEN '[]'::jsonb ELSE (
            SELECT coalesce(jsonb_agg(jsonb_build_object('id', g.org_id, 'name', og.name, 'tag', og.tag, 'points', round(g.pts::numeric, 1),
                    'pact', EXISTS (SELECT 1 FROM org_pacts pc WHERE pc.status = 'active' AND pc.kind IN ('alliance', 'nap')
                                    AND least(pc.org_a, pc.org_b) = least(o, g.org_id) AND greatest(pc.org_a, pc.org_b) = greatest(o, g.org_id)),
                    'atWar', EXISTS (SELECT 1 FROM gang_wars w WHERE w.status = 'active' AND w.area = here->>'hood'))
                ORDER BY g.pts DESC), '[]')
            FROM (SELECT om.org_id, sum(emp_infl_now(i.points, i.updated_at)) AS pts FROM influence i JOIN org_members om ON om.player_id = i.player_id
                  WHERE i.area = here->>'hood' AND om.org_id <> o GROUP BY om.org_id) g JOIN orgs og ON og.id = g.org_id
            WHERE g.pts >= setting_num('war.min_points', 5)) END,
        'holder', CASE WHEN here->>'hood' IS NOT NULL THEN emp_area_holder(here->>'hood') END);
END $$;

-- POST /api/empire/wars/declare {org}: over the neighbourhood the player stands in
CREATE FUNCTION war_declare(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE o bigint := emp_org_of(player); target bigint; here jsonb := emp_where(player); stake bigint; w gang_wars; pts double precision;
        m bigint;
BEGIN
    IF o IS NULL THEN PERFORM api_fail(409, 'join or start an organisation first'); END IF;
    IF (SELECT role FROM org_members WHERE player_id = player) NOT IN ('leader', 'officer') THEN
        PERFORM api_fail(403, 'only a leader or officer declares war');
    END IF;
    BEGIN target := (body->>'org')::bigint; EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'war on whom?'); END;
    IF target IS NULL OR target = o OR NOT EXISTS (SELECT 1 FROM orgs WHERE id = target) THEN PERFORM api_fail(400, 'war on whom?'); END IF;
    IF here->>'hood' IS NULL THEN PERFORM api_fail(409, 'stand in the neighbourhood you want to fight over'); END IF;
    SELECT sum(emp_infl_now(i.points, i.updated_at)) INTO pts FROM influence i JOIN org_members om ON om.player_id = i.player_id
    WHERE i.area = here->>'hood' AND om.org_id = target;
    IF coalesce(pts, 0) < setting_num('war.min_points', 5) THEN
        PERFORM api_fail(409, 'they have no hold here to fight over');
    END IF;
    IF EXISTS (SELECT 1 FROM org_pacts pc WHERE pc.status = 'active' AND pc.kind IN ('alliance', 'nap')
               AND least(pc.org_a, pc.org_b) = least(o, target) AND greatest(pc.org_a, pc.org_b) = greatest(o, target)) THEN
        PERFORM api_fail(409, 'you have a pact with them: break it first');
    END IF;
    IF EXISTS (SELECT 1 FROM gang_wars WHERE status = 'active' AND area = here->>'hood') THEN
        PERFORM api_fail(409, 'there is already a war here');
    END IF;
    IF (SELECT count(*) FROM gang_wars WHERE status = 'active' AND o IN (attacker_org, defender_org)) >= setting_num('war.max_active', 2) THEN
        PERFORM api_fail(409, 'your organisation is already fighting enough wars');
    END IF;
    IF EXISTS (SELECT 1 FROM gang_wars WHERE least(attacker_org, defender_org) = least(o, target) AND greatest(attacker_org, defender_org) = greatest(o, target)
               AND (status = 'active' OR settled_at > now() - make_interval(hours => setting_num('war.cooldown_hours', 24)::int))) THEN
        PERFORM api_fail(409, 'you fought them too recently');
    END IF;
    stake := ceil(setting_num('war.stake', 2000) * emp_index())::bigint;
    PERFORM emp_pay(player, stake, 'war');
    INSERT INTO gang_wars (attacker_org, defender_org, area, region_id, stake, declared_by, ends_at)
    VALUES (o, target, here->>'hood', (here->>'region')::int, stake, player, now() + make_interval(hours => setting_num('war.hours', 24)::int))
    RETURNING * INTO w;
    -- naming them at war makes them rivals too (050's influence rules for rivals apply)
    INSERT INTO org_rivals (org_id, rival_id, by_id) VALUES (o, target, player) ON CONFLICT DO NOTHING;
    FOR m IN SELECT player_id FROM org_members WHERE org_id IN (o, target) LOOP
        PERFORM emp_note(m, 'war', format('%s declared war on %s over %s. It ends in %s hours: go there and fight.',
            (SELECT name FROM orgs WHERE id = o), (SELECT name FROM orgs WHERE id = target), area_name(w.area), setting_num('war.hours', 24)));
    END LOOP;
    RETURN war_view(player) || jsonb_build_object('line', format('War declared over %s. Stake: %s.', area_name(w.area), emp_usd(stake)));
END $$;

-- POST /api/empire/wars/hit {war}: fight for your side, in the neighbourhood
CREATE FUNCTION war_hit(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE o bigint := emp_org_of(player); w gang_wars; here jsonb := emp_where(player); last timestamptz; risk double precision;
        enemies integer; pts double precision; hurt boolean; line text; strength integer;
BEGIN
    PERFORM war_settle();
    BEGIN SELECT * INTO w FROM gang_wars WHERE id = (body->>'war')::bigint FOR UPDATE;
    EXCEPTION WHEN OTHERS THEN PERFORM api_fail(400, 'which war?'); END;
    IF w.id IS NULL OR o IS NULL OR o NOT IN (w.attacker_org, w.defender_org) THEN PERFORM api_fail(404, 'you are not in that war'); END IF;
    IF w.status <> 'active' OR w.ends_at <= now() THEN PERFORM api_fail(409, 'that war is over'); END IF;
    IF (SELECT jailed_until > now() FROM players WHERE id = player) THEN PERFORM api_fail(423, 'you are in jail'); END IF;
    IF here->>'hood' IS DISTINCT FROM w.area THEN PERFORM api_fail(403, format('go to %s to fight', area_name(w.area))); END IF;
    SELECT max(at) INTO last FROM war_hits WHERE player_id = player AND kind = 'hit';
    IF last > now() - make_interval(mins => setting_num('war.hit_minutes', 5)::int) THEN
        PERFORM api_fail(429, format('catch your breath: %s s', ceil(extract(epoch FROM last + make_interval(mins => setting_num('war.hit_minutes', 5)::int) - now()))));
    END IF;
    IF energy_now(player) < setting_num('war.hit_energy', 8) THEN PERFORM api_fail(409, 'too tired to fight: eat or rest'); END IF;
    UPDATE players SET energy = greatest(0, energy_now(player) - setting_num('war.hit_energy', 8)), energy_at = now(),
        notoriety = notoriety + setting_num('war.hit_heat', 2), notoriety_at = now() WHERE id = player;
    enemies := war_enemies_here(player, w);
    strength := coalesce(stat_level(player, 'strength'), 1);
    risk := least(setting_num('war.hurt_max', 0.6), setting_num('war.hurt_base', 0.12) + setting_num('war.hurt_per_enemy', 0.08) * enemies);
    hurt := random() < risk;
    pts := setting_num('war.hit_points', 10) * (1 + 0.03 * (strength - 1)) * (1 + 0.25 * party_nearby(player))
         * (0.75 + 0.5 * random()) * CASE WHEN hurt THEN 0.5 ELSE 1 END;
    IF o = w.attacker_org THEN UPDATE gang_wars SET attacker_pts = attacker_pts + pts WHERE id = w.id;
    ELSE UPDATE gang_wars SET defender_pts = defender_pts + pts WHERE id = w.id; END IF;
    INSERT INTO war_hits (war_id, player_id, org_id, points, kind, hurt) VALUES (w.id, player, o, pts, 'hit', hurt);
    IF hurt THEN PERFORM vitals_add(player, -setting_num('war.hurt_health', 18), 0, 0); END IF;
    line := format('You hit them for %s points%s.', round(pts::numeric, 1),
        CASE WHEN hurt THEN format(', but took a beating (health -%s)', setting_num('war.hurt_health', 18)::int) ELSE '' END);
    RETURN war_view(player) || jsonb_build_object('line', line);
END $$;

-- ---------------------------------------------------------------- routing

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_061;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p text := rtrim(path, '/');
BEGIN
    IF p IN ('/api/empire/crew', '/api/empire/crew/start', '/api/empire/wars', '/api/empire/wars/declare', '/api/empire/wars/hit') THEN
        IF player = 0 THEN PERFORM api_fail(401, 'sign in first'); END IF;
        PERFORM api_limit('player:' || player, setting_num('limits.player_per_minute', 120)::int);
        PERFORM emp_player(player);
        IF p = '/api/empire/crew' THEN RETURN crew_view(player); END IF;
        IF p = '/api/empire/wars' THEN RETURN war_view(player); END IF;
        IF method <> 'POST' THEN PERFORM api_fail(405, 'method not allowed'); END IF;
        IF p = '/api/empire/crew/start' THEN RETURN crew_start(player, body); END IF;
        IF p = '/api/empire/wars/declare' THEN RETURN war_declare(player, body); END IF;
        RETURN war_hit(player, body);
    END IF;
    RETURN empire_request_061(player, method, path, body);
END $$;

-- the party status settles finished crew jobs (members see the result in the chat without opening anything)
ALTER FUNCTION party_status(bigint) RENAME TO party_status_061;
CREATE FUNCTION party_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM crew_settle(player);
    RETURN party_status_061(player);
END $$;

DO $$
DECLARE f text;
BEGIN
    FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
             WHERE n.nspname = 'openwar' AND (p.proname LIKE 'crew\_%' OR p.proname LIKE 'war\_%' OR p.proname IN
                   ('empire_request', 'empire_request_061', 'party_status', 'party_status_061', 'area_name',
                    'emp_territory_view', 'emp_territory_view_061')) LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
