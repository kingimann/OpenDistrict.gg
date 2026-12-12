-- Parties (owner, 2026-12-12: "add a friends system and party system too"; docs/SOCIAL.md).
--
-- A party of up to party.max players: the leader invites friends, who accept or decline; anyone leaves; the leader
-- kicks and hands over the lead. Party chat. Members see each other on the map, can set one shared waypoint, and get
-- a route to the leader ("meet up", drawn by the page). Members give each other cash or a thing from their pockets in
-- person: both accounts, both in the party, within give.reach_m of each other, under per-gift and daily caps and a
-- rate limit; every gift is logged (party_gives), and a new account handing out a lot is OkayGuard evidence
-- (EconomyDelta), so guest or throwaway accounts cannot funnel money. Co-op crimes come later.

INSERT INTO settings (key, value) VALUES
    ('party.max', '5'),
    ('party.invite_minutes', '10'),
    ('party.chat_keep', '100'),
    ('party.chat_per_minute', '12'),
    ('give.reach_m', '15'),                 -- in person: this close to each other
    ('give.max_cash', '5000'),              -- one gift at most
    ('give.daily_cash', '20000'),           -- given by one player in 24 h at most
    ('give.per_hour', '20'),                -- gifts (cash or things) an hour
    ('give.new_account_hours', '48'),       -- an account younger than this ...
    ('give.new_account_flag', '2000')       -- ... giving more than this in 24 h is recorded as evidence
ON CONFLICT (key) DO NOTHING;
INSERT INTO guest_rules (action, allowed, message) VALUES
    ('party', false, 'Create an account to join a party')
ON CONFLICT (action) DO NOTHING;

CREATE TABLE parties (
    id              bigserial PRIMARY KEY,
    leader_id       bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at      timestamptz NOT NULL DEFAULT now(),
    waypoint        geometry(Point, 4326),
    waypoint_label  text,
    waypoint_by     bigint REFERENCES players(id) ON DELETE SET NULL,
    waypoint_at     timestamptz
);
ALTER TABLE parties ENABLE ROW LEVEL SECURITY;

CREATE TABLE party_members (
    party_id    bigint NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    player_id   bigint PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,   -- one party at a time
    joined_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX party_members_party ON party_members (party_id);
ALTER TABLE party_members ENABLE ROW LEVEL SECURITY;

CREATE TABLE party_invites (
    party_id    bigint NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    from_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    expires_at  timestamptz NOT NULL,
    PRIMARY KEY (party_id, player_id)
);
ALTER TABLE party_invites ENABLE ROW LEVEL SECURITY;

CREATE TABLE party_chat (
    id          bigserial PRIMARY KEY,
    party_id    bigint NOT NULL REFERENCES parties(id) ON DELETE CASCADE,
    player_id   bigint REFERENCES players(id) ON DELETE SET NULL,   -- NULL: the game (joined, left, ...)
    body        text NOT NULL,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX party_chat_party ON party_chat (party_id, id DESC);
ALTER TABLE party_chat ENABLE ROW LEVEL SECURITY;

-- Every gift between players, kept (anti-cheat and support).
CREATE TABLE party_gives (
    id          bigserial PRIMARY KEY,
    from_id     bigint REFERENCES players(id) ON DELETE SET NULL,
    to_id       bigint REFERENCES players(id) ON DELETE SET NULL,
    party_id    bigint,
    cash        bigint NOT NULL DEFAULT 0,
    item        text,
    qty         integer NOT NULL DEFAULT 0,
    metres      double precision,
    at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX party_gives_from ON party_gives (from_id, at DESC);
ALTER TABLE party_gives ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION party_of(player bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT party_id FROM party_members WHERE player_id = player
$$;

CREATE FUNCTION party_say(party bigint, who bigint, body text) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO party_chat (party_id, player_id, body) VALUES (party, who, body);
    DELETE FROM party_chat WHERE party_id = party AND id <= (SELECT id FROM party_chat WHERE party_id = party
        ORDER BY id DESC OFFSET setting_num('party.chat_keep', 100)::int LIMIT 1);
END $$;

-- GET /api/party/status: the party (members with where they are, the waypoint, the chat) and invites waiting.
CREATE FUNCTION party_status(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); pa parties;
BEGIN
    DELETE FROM party_invites WHERE expires_at < now();
    SELECT * INTO pa FROM parties WHERE id = pid;
    RETURN jsonb_build_object(
        'party', CASE WHEN pa.id IS NULL THEN NULL ELSE jsonb_build_object('id', pa.id, 'leader', pa.leader_id,
            'max', setting_num('party.max', 5)::int,
            'members', (SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'online', social_online(p),
                    'lon', round(ST_X(travel_position(p.id))::numeric, 7)::double precision,
                    'lat', round(ST_Y(travel_position(p.id))::numeric, 7)::double precision, 'leader', p.id = pa.leader_id)
                    ORDER BY p.id = pa.leader_id DESC, m.joined_at)
                FROM party_members m JOIN players p ON p.id = m.player_id WHERE m.party_id = pa.id),
            'waypoint', CASE WHEN pa.waypoint IS NULL THEN NULL ELSE jsonb_build_object('lon', round(ST_X(pa.waypoint)::numeric, 7)::double precision,
                    'lat', round(ST_Y(pa.waypoint)::numeric, 7)::double precision, 'label', pa.waypoint_label,
                    'by', (SELECT username FROM players WHERE id = pa.waypoint_by)) END,
            'invited', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username))
                FROM party_invites i JOIN players p ON p.id = i.player_id WHERE i.party_id = pa.id), '[]'),
            'chat', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'name', coalesce(p.username, ''), 'mine', coalesce(c.player_id = player, false),
                    'body', c.body, 'at', c.at) ORDER BY c.id)
                FROM (SELECT * FROM party_chat WHERE party_id = pa.id ORDER BY id DESC LIMIT 40) c LEFT JOIN players p ON p.id = c.player_id), '[]')) END,
        'invites', coalesce((SELECT jsonb_agg(jsonb_build_object('party', i.party_id, 'from', p.username,
                'members', (SELECT count(*) FROM party_members m WHERE m.party_id = i.party_id), 'expiresAt', i.expires_at))
            FROM party_invites i JOIN players p ON p.id = i.from_id WHERE i.player_id = player), '[]'),
        'line', NULL, 'cash', (SELECT cash FROM players WHERE id = player));
END $$;

-- POST /api/party/create
CREATE FUNCTION party_create(player bigint) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint;
BEGIN
    IF party_of(player) IS NOT NULL THEN
        PERFORM api_fail(409, 'you are already in a party');
    END IF;
    INSERT INTO parties (leader_id) VALUES (player) RETURNING id INTO pid;
    INSERT INTO party_members (party_id, player_id) VALUES (pid, player);
    PERFORM party_say(pid, NULL, format('%s started the party.', (SELECT username FROM players WHERE id = player)));
    RETURN party_status(player);
END $$;

-- POST /api/party/invite {id | name}: the leader invites a friend.
CREATE FUNCTION party_invite(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); p players := social_other(player, body); n integer;
BEGIN
    IF pid IS NULL THEN
        pid := (party_create(player)->'party'->>'id')::bigint;
    END IF;
    IF (SELECT leader_id FROM parties WHERE id = pid) <> player THEN
        PERFORM api_fail(403, 'only the leader invites');
    END IF;
    IF NOT social_are_friends(player, p.id) OR social_blocked(player, p.id) THEN
        PERFORM api_fail(403, 'you can only invite your friends');
    END IF;
    IF party_of(p.id) = pid THEN
        PERFORM api_fail(409, 'they are already in your party');
    END IF;
    SELECT count(*) INTO n FROM party_members WHERE party_id = pid;
    IF n + (SELECT count(*) FROM party_invites WHERE party_id = pid AND expires_at > now()) >= setting_num('party.max', 5) THEN
        PERFORM api_fail(409, format('a party is at most %s', setting_num('party.max', 5)));
    END IF;
    INSERT INTO party_invites (party_id, player_id, from_id, expires_at)
    VALUES (pid, p.id, player, now() + make_interval(mins => setting_num('party.invite_minutes', 10)::int))
    ON CONFLICT (party_id, player_id) DO UPDATE SET expires_at = EXCLUDED.expires_at, created_at = now();
    RETURN party_status(player) || jsonb_build_object('line', format('Invited %s.', p.username));
END $$;

-- POST /api/party/accept {party}, /decline {party}
CREATE FUNCTION party_answer(player bigint, body jsonb, yes boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE i party_invites; n integer; nm text := (SELECT username FROM players WHERE id = player);
BEGIN
    BEGIN
        SELECT * INTO i FROM party_invites WHERE party_id = (body->>'party')::bigint AND player_id = player AND expires_at > now();
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'which party?');
    END;
    IF i.party_id IS NULL THEN
        PERFORM api_fail(404, 'that invite has gone');
    END IF;
    DELETE FROM party_invites WHERE party_id = i.party_id AND player_id = player;
    IF NOT yes THEN
        PERFORM party_say(i.party_id, NULL, format('%s said no.', nm));
        RETURN party_status(player);
    END IF;
    IF party_of(player) IS NOT NULL THEN
        PERFORM api_fail(409, 'leave your party first');
    END IF;
    SELECT count(*) INTO n FROM party_members WHERE party_id = i.party_id;
    IF n >= setting_num('party.max', 5) THEN
        PERFORM api_fail(409, 'the party is full');
    END IF;
    INSERT INTO party_members (party_id, player_id) VALUES (i.party_id, player);
    PERFORM party_say(i.party_id, NULL, format('%s joined.', nm));
    RETURN party_status(player);
END $$;

-- A member goes (left or kicked): the lead passes to the longest member; an empty party ends.
CREATE FUNCTION party_remove(pid bigint, who bigint, line text) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE next_ bigint;
BEGIN
    DELETE FROM party_members WHERE party_id = pid AND player_id = who;
    SELECT player_id INTO next_ FROM party_members WHERE party_id = pid ORDER BY joined_at LIMIT 1;
    IF next_ IS NULL THEN
        DELETE FROM parties WHERE id = pid;
        RETURN;
    END IF;
    IF (SELECT leader_id FROM parties WHERE id = pid) = who THEN
        UPDATE parties SET leader_id = next_ WHERE id = pid;
        line := line || format(' %s leads now.', (SELECT username FROM players WHERE id = next_));
    END IF;
    PERFORM party_say(pid, NULL, line);
END $$;

-- POST /api/party/leave, /kick {id}, /lead {id}
CREATE FUNCTION party_manage(player bigint, body jsonb, what text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); p players;
BEGIN
    IF pid IS NULL THEN
        PERFORM api_fail(404, 'you are not in a party');
    END IF;
    IF what = 'leave' THEN
        PERFORM party_remove(pid, player, format('%s left.', (SELECT username FROM players WHERE id = player)));
        RETURN party_status(player);
    END IF;
    IF (SELECT leader_id FROM parties WHERE id = pid) <> player THEN
        PERFORM api_fail(403, 'only the leader can do that');
    END IF;
    p := social_other(player, body);
    IF party_of(p.id) IS DISTINCT FROM pid THEN
        PERFORM api_fail(404, 'they are not in your party');
    END IF;
    IF what = 'kick' THEN
        PERFORM party_remove(pid, p.id, format('%s was removed from the party.', p.username));
    ELSE
        UPDATE parties SET leader_id = p.id WHERE id = pid;
        PERFORM party_say(pid, NULL, format('%s leads now.', p.username));
    END IF;
    RETURN party_status(player);
END $$;

-- POST /api/party/chat {text}
CREATE FUNCTION party_chat_send(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); t text; n integer;
BEGIN
    IF pid IS NULL THEN
        PERFORM api_fail(404, 'you are not in a party');
    END IF;
    t := social_clean(body->>'text', setting_num('dm.max_length', 300)::int);
    SELECT count(*) INTO n FROM party_chat WHERE player_id = player AND at > now() - interval '1 minute';
    IF n >= setting_num('party.chat_per_minute', 12) THEN
        PERFORM api_fail(429, 'slow down a little');
    END IF;
    PERFORM party_say(pid, player, t);
    RETURN party_status(player);
END $$;

-- POST /api/party/waypoint {lon, lat, label} (or {} to clear): one shared place for the party.
CREATE FUNCTION party_waypoint(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); pt geometry; lbl text;
BEGIN
    IF pid IS NULL THEN
        PERFORM api_fail(404, 'you are not in a party');
    END IF;
    IF NOT body ? 'lon' THEN
        UPDATE parties SET waypoint = NULL, waypoint_label = NULL, waypoint_by = NULL, waypoint_at = NULL WHERE id = pid;
        RETURN party_status(player);
    END IF;
    BEGIN
        pt := ST_SetSRID(ST_MakePoint((body->>'lon')::double precision, (body->>'lat')::double precision), 4326);
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'where?');
    END;
    IF pt IS NULL OR ST_X(pt) NOT BETWEEN -180 AND 180 OR ST_Y(pt) NOT BETWEEN -85 AND 85 THEN
        PERFORM api_fail(400, 'where?');
    END IF;
    lbl := left(regexp_replace(coalesce(body->>'label', ''), '[^[:alpha:][:digit:] &''.,-]', '', 'g'), 40);
    UPDATE parties SET waypoint = pt, waypoint_label = nullif(lbl, ''), waypoint_by = player, waypoint_at = now() WHERE id = pid;
    PERFORM party_say(pid, NULL, format('%s set a meeting point%s.', (SELECT username FROM players WHERE id = player),
        CASE WHEN lbl <> '' THEN ': ' || lbl ELSE '' END));
    RETURN party_status(player);
END $$;

-- POST /api/party/give {to, cash} or {to, slot, qty?}: in person, to someone in your party. Checked: both accounts
-- (not guests), the same party, within give.reach_m (neither on a journey), caps per gift and per day, a rate limit;
-- logged; a new account handing out a lot is evidence for OkayGuard.
CREATE FUNCTION party_give(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE pid bigint := party_of(player); p players; me players; a geometry; b geometry; m double precision; cash_ bigint := 0;
        given bigint; n integer; mine bigint; theirs bigint; it inv_items; s integer; q integer; k item_kinds; line text;
BEGIN
    IF pid IS NULL THEN
        PERFORM api_fail(404, 'you are not in a party');
    END IF;
    BEGIN
        SELECT * INTO p FROM players WHERE id = (body->>'to')::bigint;
    EXCEPTION WHEN OTHERS THEN
        PERFORM api_fail(400, 'give to whom?');
    END;
    IF p.id IS NULL OR p.id = player OR party_of(p.id) IS DISTINCT FROM pid THEN
        PERFORM api_fail(404, 'they are not in your party');
    END IF;
    SELECT * INTO me FROM players WHERE id = player FOR UPDATE;
    PERFORM 1 FROM players WHERE id = p.id FOR UPDATE;
    IF me.is_guest OR p.is_guest OR NOT guest_can(player, 'send_money') THEN
        PERFORM api_fail(403, guest_message('send_money'));
    END IF;
    IF EXISTS (SELECT 1 FROM trips WHERE player_id IN (player, p.id) AND status = 'moving' AND arrive_at > now()) THEN
        PERFORM api_fail(409, 'stand still together first');
    END IF;
    a := travel_position(player);
    b := travel_position(p.id);
    IF a IS NULL OR b IS NULL OR NOT ST_DWithin(a::geography, b::geography, setting_num('give.reach_m', 15)) THEN
        PERFORM api_fail(403, format('hand it over in person: you have to be within %s m of them', setting_num('give.reach_m', 15)));
    END IF;
    m := ST_Distance(a::geography, b::geography);
    SELECT count(*) INTO n FROM party_gives WHERE from_id = player AND at > now() - interval '1 hour';
    IF n >= setting_num('give.per_hour', 20) THEN
        PERFORM api_fail(429, 'that is a lot of giving: wait a while');
    END IF;
    IF body ? 'cash' THEN
        BEGIN
            cash_ := (body->>'cash')::bigint;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'how much?');
        END;
        IF cash_ IS NULL OR cash_ <= 0 THEN
            PERFORM api_fail(400, 'how much?');
        END IF;
        IF cash_ > setting_num('give.max_cash', 5000) THEN
            PERFORM api_fail(400, format('at most $%s at a time', setting_num('give.max_cash', 5000)));
        END IF;
        SELECT coalesce(sum(g.cash), 0) INTO given FROM party_gives g WHERE g.from_id = player AND g.at > now() - interval '1 day';
        IF given + cash_ > setting_num('give.daily_cash', 20000) THEN
            PERFORM api_fail(409, format('you can give at most $%s a day', setting_num('give.daily_cash', 20000)));
        END IF;
        IF me.cash < cash_ THEN
            PERFORM api_fail(402, 'you do not have that much on you');
        END IF;
        UPDATE players SET cash = cash - cash_ WHERE id = player RETURNING cash INTO given;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (player, -cash_, given, 'gift_out');
        UPDATE players SET cash = cash + cash_ WHERE id = p.id RETURNING cash INTO given;
        INSERT INTO ledger (player_id, amount, balance, kind) VALUES (p.id, cash_, given, 'gift_in');
        INSERT INTO party_gives (from_id, to_id, party_id, cash, metres) VALUES (player, p.id, pid, cash_, m);
        line := format('You gave %s $%s.', p.username, cash_);
        PERFORM party_say(pid, NULL, format('%s gave %s $%s.', me.username, p.username, cash_));
        -- a new account handing out a lot: recorded for anti-cheat (money funnelled through throwaway accounts)
        SELECT coalesce(sum(g.cash), 0) INTO given FROM party_gives g WHERE g.from_id = player AND g.at > now() - interval '1 day';
        IF me.created_at > now() - make_interval(hours => setting_num('give.new_account_hours', 48)::int)
           AND given > setting_num('give.new_account_flag', 2000) THEN
            PERFORM ac_record(player, 'EconomyDelta', given, setting_num('give.new_account_flag', 2000),
                format('new account gave $%s in a day (last to player %s)', given, p.id), '');
        END IF;
    ELSE
        -- a thing from the giver's pockets (carried, not worn), into a free slot of the other's
        mine := inv_player(player);
        theirs := inv_player(p.id);
        BEGIN
            SELECT * INTO it FROM inv_items WHERE inventory_id = mine AND slot = (body->>'slot')::int AND slot >= 0 FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'give what?');
        END;
        IF it.kind IS NULL THEN
            PERFORM api_fail(404, 'nothing in that pocket');
        END IF;
        q := least(it.qty, greatest(1, coalesce((body->>'qty')::int, it.qty)));
        SELECT * INTO k FROM item_kinds WHERE code = it.kind;
        SELECT g INTO s FROM generate_series(0, inv_slots((SELECT x FROM inventories x WHERE x.id = theirs)) - 1) g
        WHERE NOT EXISTS (SELECT 1 FROM inv_items i WHERE i.inventory_id = theirs AND i.slot = g) ORDER BY g LIMIT 1;
        IF s IS NULL THEN
            PERFORM api_fail(409, format('%s has no room for it', p.username));
        END IF;
        INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (theirs, s, it.kind, q, it.meta);
        IF q >= it.qty THEN
            DELETE FROM inv_items WHERE inventory_id = mine AND slot = it.slot;
        ELSE
            UPDATE inv_items SET qty = qty - q WHERE inventory_id = mine AND slot = it.slot;
        END IF;
        BEGIN
            PERFORM inv_check(theirs);
        EXCEPTION WHEN SQLSTATE 'OWAPI' THEN
            PERFORM api_fail(409, format('%s cannot carry that much', p.username));
        END;
        INSERT INTO party_gives (from_id, to_id, party_id, item, qty, metres) VALUES (player, p.id, pid, it.kind, q, m);
        line := format('You gave %s %s%s.', p.username, k.label, CASE WHEN q > 1 THEN ' ×' || q ELSE '' END);
        PERFORM party_say(pid, NULL, format('%s gave %s %s.', me.username, p.username, k.label));
    END IF;
    RETURN party_status(player) || jsonb_build_object('line', line);
END $$;

-- /api/party/*
CREATE FUNCTION party_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF NOT guest_can(player, 'party') THEN
        PERFORM api_fail(403, guest_message('party'));
    END IF;
    IF path = '/api/party/status' AND method = 'GET' THEN
        RETURN party_status(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/party/status' THEN RETURN party_status(player);
        WHEN '/api/party/create' THEN RETURN party_create(player);
        WHEN '/api/party/invite' THEN RETURN party_invite(player, body);
        WHEN '/api/party/accept' THEN RETURN party_answer(player, body, true);
        WHEN '/api/party/decline' THEN RETURN party_answer(player, body, false);
        WHEN '/api/party/leave' THEN RETURN party_manage(player, body, 'leave');
        WHEN '/api/party/kick' THEN RETURN party_manage(player, body, 'kick');
        WHEN '/api/party/lead' THEN RETURN party_manage(player, body, 'lead');
        WHEN '/api/party/chat' THEN RETURN party_chat_send(player, body);
        WHEN '/api/party/waypoint' THEN RETURN party_waypoint(player, body);
        WHEN '/api/party/give' THEN RETURN party_give(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- 035's router, with /api/party/*.
CREATE OR REPLACE FUNCTION social_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/friends/%' THEN
        RETURN friends_request_route(player, method, path, body);
    END IF;
    IF path LIKE '/api/party/%' THEN
        RETURN party_request(player, method, path, body);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

-- Blocking someone also takes back an invite between you.
ALTER FUNCTION friends_block(bigint, jsonb, boolean) RENAME TO friends_block_035;
CREATE FUNCTION friends_block(player bigint, body jsonb, on_ boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE r jsonb := friends_block_035(player, body, on_); p players := social_other(player, body);
BEGIN
    IF on_ THEN
        DELETE FROM party_invites WHERE (player_id = p.id AND from_id = player) OR (player_id = player AND from_id = p.id);
    END IF;
    RETURN r;
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'party\_%' OR p.proname LIKE 'social\_%'
                   OR p.proname LIKE 'friends\_%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
