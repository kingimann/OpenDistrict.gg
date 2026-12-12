-- Friends (owner, 2026-12-12: "add a friends system and party system too"; docs/SOCIAL.md).
--
-- Friend requests by player name (sent, accepted, declined, cancelled), removing, blocking; a friends list with online
-- status, last seen and, only when the friend allows it, the city they are in; a profile card (name, level, how many
-- properties, a notoriety band, mutual friends); and direct messages between friends: text only, length- and
-- rate-limited, links refused, rude words masked; a block stops them both ways. Accounts only: guests are refused
-- (guest_rules 'friends' and the existing 'chat').

INSERT INTO settings (key, value) VALUES
    ('friends.max', '200'),
    ('friends.requests_per_hour', '20'),
    ('friends.online_minutes', '5'),        -- seen within this long: online
    ('dm.max_length', '300'),
    ('dm.per_minute', '10'),
    ('dm.keep', '200')                      -- messages kept per pair of players
ON CONFLICT (key) DO NOTHING;
INSERT INTO guest_rules (action, allowed, message) VALUES
    ('friends', false, 'Create an account to add friends')
ON CONFLICT (action) DO NOTHING;

ALTER TABLE players ADD COLUMN share_location boolean NOT NULL DEFAULT false;

CREATE TABLE friend_requests (
    from_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    to_id       bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (from_id, to_id),
    CHECK (from_id <> to_id)
);
CREATE INDEX friend_requests_to ON friend_requests (to_id);
ALTER TABLE friend_requests ENABLE ROW LEVEL SECURITY;

-- A friendship, once per pair (a < b).
CREATE TABLE friends (
    a           bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    b           bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    since       timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (a, b),
    CHECK (a < b)
);
CREATE INDEX friends_b ON friends (b);
ALTER TABLE friends ENABLE ROW LEVEL SECURITY;

CREATE TABLE player_blocks (
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    blocked_id  bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    at          timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (player_id, blocked_id)
);
ALTER TABLE player_blocks ENABLE ROW LEVEL SECURITY;

CREATE TABLE direct_messages (
    id          bigserial PRIMARY KEY,
    from_id     bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    to_id       bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    body        text NOT NULL,
    at          timestamptz NOT NULL DEFAULT now(),
    read_at     timestamptz
);
CREATE INDEX direct_messages_pair ON direct_messages (least(from_id, to_id), greatest(from_id, to_id), id DESC);
CREATE INDEX direct_messages_unread ON direct_messages (to_id) WHERE read_at IS NULL;
ALTER TABLE direct_messages ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION social_are_friends(p bigint, q bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM friends WHERE a = least(p, q) AND b = greatest(p, q))
$$;
CREATE FUNCTION social_blocked(p bigint, q bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT EXISTS (SELECT 1 FROM player_blocks WHERE (player_id = p AND blocked_id = q) OR (player_id = q AND blocked_id = p))
$$;
CREATE FUNCTION social_online(p players) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT p.last_seen_at > now() - make_interval(mins => setting_num('friends.online_minutes', 5)::int)
$$;

-- The city a point is in or near (Natural Earth's populated places, 013), for "where they are".
CREATE FUNCTION social_area(pt geometry) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN pt IS NULL THEN NULL ELSE (
        SELECT w.name || ', ' || w.country FROM world_places w
        WHERE w.lon BETWEEN ST_X(pt) - 1.5 AND ST_X(pt) + 1.5 AND w.lat BETWEEN ST_Y(pt) - 1 AND ST_Y(pt) + 1
        ORDER BY (w.lon - ST_X(pt)) ^ 2 * cos(radians(ST_Y(pt))) ^ 2 + (w.lat - ST_Y(pt)) ^ 2 - least(w.pop, 5000000) / 1e9 LIMIT 1) END
$$;

-- A player as someone else sees them. Where they are only for a friend who shares it.
CREATE FUNCTION social_person(viewer bigint, p players) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'online', social_online(p),
        'lastSeen', p.last_seen_at,
        'area', CASE WHEN p.share_location AND social_are_friends(viewer, p.id) THEN social_area(travel_position(p.id)) END)
$$;

-- The player named, or a refusal (any letter case).
CREATE FUNCTION social_find(name text) RETURNS players
LANGUAGE plpgsql STABLE AS $$
DECLARE p players;
BEGIN
    SELECT * INTO p FROM players WHERE lower(username) = lower(btrim(coalesce(name, '')));
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'nobody by that name');
    END IF;
    RETURN p;
END $$;

CREATE FUNCTION social_other(player bigint, body jsonb) RETURNS players
LANGUAGE plpgsql STABLE AS $$
DECLARE p players;
BEGIN
    IF body ? 'name' THEN
        p := social_find(body->>'name');
    ELSE
        BEGIN
            SELECT * INTO p FROM players WHERE id = (body->>'id')::bigint;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'who?');
        END;
    END IF;
    IF p.id IS NULL THEN
        PERFORM api_fail(404, 'no such player');
    END IF;
    IF p.id = player THEN
        PERFORM api_fail(400, 'that is you');
    END IF;
    RETURN p;
END $$;

-- GET /api/friends/list
CREATE FUNCTION friends_list(player bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object(
        'friends', coalesce((SELECT jsonb_agg(social_person(player, p) || jsonb_build_object('unread',
                (SELECT count(*) FROM direct_messages d WHERE d.from_id = p.id AND d.to_id = player AND d.read_at IS NULL))
                ORDER BY social_online(p) DESC, p.last_seen_at DESC)
            FROM friends f JOIN players p ON p.id = CASE WHEN f.a = player THEN f.b ELSE f.a END
            WHERE f.a = player OR f.b = player), '[]'),
        'incoming', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'at', r.created_at) ORDER BY r.created_at DESC)
            FROM friend_requests r JOIN players p ON p.id = r.from_id WHERE r.to_id = player), '[]'),
        'outgoing', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'at', r.created_at) ORDER BY r.created_at DESC)
            FROM friend_requests r JOIN players p ON p.id = r.to_id WHERE r.from_id = player), '[]'),
        'blocked', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username, 'level', p.level, 'at', b.at) ORDER BY b.at DESC)
            FROM player_blocks b JOIN players p ON p.id = b.blocked_id WHERE b.player_id = player), '[]'),
        'shareLocation', (SELECT share_location FROM players WHERE id = player), 'line', NULL,
        'unread', (SELECT count(*) FROM direct_messages d WHERE d.to_id = player AND d.read_at IS NULL
                   AND NOT social_blocked(player, d.from_id)))
$$;

-- POST /api/friends/request {name}: a request, or friends at once if they had asked you.
CREATE FUNCTION friends_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body); n integer;
BEGIN
    IF (SELECT is_guest FROM players WHERE id = p.id) THEN
        PERFORM api_fail(409, format('%s is a guest: they need an account first', p.username));
    END IF;
    IF social_blocked(player, p.id) THEN
        PERFORM api_fail(403, 'you cannot add them');
    END IF;
    IF social_are_friends(player, p.id) THEN
        PERFORM api_fail(409, 'you are already friends');
    END IF;
    IF EXISTS (SELECT 1 FROM friend_requests WHERE from_id = p.id AND to_id = player) THEN
        RETURN friends_accept(player, jsonb_build_object('id', p.id));
    END IF;
    IF EXISTS (SELECT 1 FROM friend_requests WHERE from_id = player AND to_id = p.id) THEN
        PERFORM api_fail(409, 'you already asked them');
    END IF;
    SELECT count(*) INTO n FROM friend_requests WHERE from_id = player AND created_at > now() - interval '1 hour';
    IF n >= setting_num('friends.requests_per_hour', 20) THEN
        PERFORM api_fail(429, 'too many requests: try again later');
    END IF;
    SELECT count(*) INTO n FROM friends WHERE a = player OR b = player;
    IF n >= setting_num('friends.max', 200) THEN
        PERFORM api_fail(409, 'your friends list is full');
    END IF;
    INSERT INTO friend_requests (from_id, to_id) VALUES (player, p.id);
    RETURN friends_list(player) || jsonb_build_object('line', format('Friend request sent to %s.', p.username));
END $$;

-- POST /api/friends/accept {id}
CREATE FUNCTION friends_accept(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body);
BEGIN
    IF NOT EXISTS (SELECT 1 FROM friend_requests WHERE from_id = p.id AND to_id = player) THEN
        PERFORM api_fail(404, 'they have not asked you');
    END IF;
    DELETE FROM friend_requests WHERE (from_id = p.id AND to_id = player) OR (from_id = player AND to_id = p.id);
    INSERT INTO friends (a, b) VALUES (least(player, p.id), greatest(player, p.id)) ON CONFLICT DO NOTHING;
    RETURN friends_list(player) || jsonb_build_object('line', format('You and %s are friends now.', p.username));
END $$;

-- POST /api/friends/decline {id} (their request), /cancel {id} (yours), /remove {id} (a friend)
CREATE FUNCTION friends_drop(player bigint, body jsonb, what text) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body); n integer;
BEGIN
    IF what = 'decline' THEN
        DELETE FROM friend_requests WHERE from_id = p.id AND to_id = player;
    ELSIF what = 'cancel' THEN
        DELETE FROM friend_requests WHERE from_id = player AND to_id = p.id;
    ELSE
        DELETE FROM friends WHERE a = least(player, p.id) AND b = greatest(player, p.id);
    END IF;
    GET DIAGNOSTICS n = ROW_COUNT;
    IF n = 0 THEN
        PERFORM api_fail(404, 'nothing to undo');
    END IF;
    RETURN friends_list(player) || jsonb_build_object('line', CASE what WHEN 'decline' THEN 'Request declined.'
        WHEN 'cancel' THEN 'Request cancelled.' ELSE format('%s is no longer your friend.', p.username) END);
END $$;

-- POST /api/friends/block {id | name}: no requests, messages or party invites either way; ends a friendship.
CREATE FUNCTION friends_block(player bigint, body jsonb, on_ boolean) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body);
BEGIN
    IF on_ THEN
        INSERT INTO player_blocks (player_id, blocked_id) VALUES (player, p.id) ON CONFLICT DO NOTHING;
        DELETE FROM friends WHERE a = least(player, p.id) AND b = greatest(player, p.id);
        DELETE FROM friend_requests WHERE (from_id = p.id AND to_id = player) OR (from_id = player AND to_id = p.id);
    ELSE
        DELETE FROM player_blocks WHERE player_id = player AND blocked_id = p.id;
    END IF;
    RETURN friends_list(player) || jsonb_build_object('line', CASE WHEN on_ THEN format('%s is blocked.', p.username)
        ELSE format('%s is unblocked.', p.username) END);
END $$;

-- POST /api/friends/profile {id | name}: the card.
CREATE FUNCTION friends_profile(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body); n double precision := coalesce(street_notoriety(p.id), 0);
BEGIN
    RETURN social_person(player, p) || jsonb_build_object(
        'properties', (SELECT count(*) FROM properties WHERE owner_player_id = p.id),
        'notoriety', CASE WHEN n < 5 THEN 'unknown' WHEN n < 25 THEN 'known locally' WHEN n < 60 THEN 'notorious' ELSE 'infamous' END,
        'mutual', (SELECT count(*) FROM friends f1 JOIN friends f2
                     ON (CASE WHEN f1.a = player THEN f1.b ELSE f1.a END) = (CASE WHEN f2.a = p.id THEN f2.b ELSE f2.a END)
                   WHERE (f1.a = player OR f1.b = player) AND (f2.a = p.id OR f2.b = p.id)),
        'friend', social_are_friends(player, p.id),
        'requested', EXISTS (SELECT 1 FROM friend_requests WHERE from_id = player AND to_id = p.id),
        'blocked', EXISTS (SELECT 1 FROM player_blocks WHERE player_id = player AND blocked_id = p.id),
        'guest', p.is_guest);
END $$;

-- A message as the game keeps it: trimmed, one line breaks kept at most, no links, rude words masked.
CREATE FUNCTION social_clean(raw text, max_len integer) RETURNS text
LANGUAGE plpgsql STABLE AS $$
DECLARE t text := btrim(regexp_replace(regexp_replace(coalesce(raw, ''), '[[:cntrl:]]+', ' ', 'g'), '\s+', ' ', 'g')); bad text;
BEGIN
    IF t = '' THEN
        PERFORM api_fail(400, 'write something first');
    END IF;
    IF length(t) > max_len THEN
        PERFORM api_fail(400, format('at most %s characters', max_len));
    END IF;
    IF t ~* '(https?:|www\.|\.(com|net|org|io|gg|ly|me|co)\M|discord|t\.me/)' THEN
        PERFORM api_fail(400, 'no links, please');
    END IF;
    FOREACH bad IN ARRAY string_to_array((SELECT value FROM settings WHERE key = 'names.blocked'), ',') LOOP
        IF bad <> '' AND bad !~ '[./]' THEN
            t := regexp_replace(t, '(\w*' || bad || '\w*)', repeat('*', 4), 'gi');
        END IF;
    END LOOP;
    RETURN t;
END $$;

CREATE FUNCTION friends_thread(player bigint, other bigint) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'mine', d.from_id = player, 'body', d.body, 'at', d.at) ORDER BY d.id), '[]')
    FROM (SELECT * FROM direct_messages WHERE least(from_id, to_id) = least(player, other) AND greatest(from_id, to_id) = greatest(player, other)
          ORDER BY id DESC LIMIT 50) d
$$;

-- POST /api/friends/messages {id}: the conversation with a friend (marked read).
CREATE FUNCTION friends_messages(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body);
BEGIN
    UPDATE direct_messages SET read_at = now() WHERE from_id = p.id AND to_id = player AND read_at IS NULL;
    RETURN jsonb_build_object('friend', social_person(player, p), 'messages', friends_thread(player, p.id),
        'canSend', social_are_friends(player, p.id) AND NOT social_blocked(player, p.id));
END $$;

-- POST /api/friends/send {id, text}: to a friend only; not blocked either way; at most dm.per_minute a minute; the
-- same text twice in a row is refused.
CREATE FUNCTION friends_send(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE p players := social_other(player, body); t text; n integer; last text;
BEGIN
    IF NOT guest_can(player, 'chat') THEN
        PERFORM api_fail(403, guest_message('chat'));
    END IF;
    IF NOT social_are_friends(player, p.id) OR social_blocked(player, p.id) THEN
        PERFORM api_fail(403, 'you can only message your friends');
    END IF;
    t := social_clean(body->>'text', setting_num('dm.max_length', 300)::int);
    SELECT count(*) INTO n FROM direct_messages WHERE from_id = player AND at > now() - interval '1 minute';
    IF n >= setting_num('dm.per_minute', 10) THEN
        PERFORM api_fail(429, 'slow down a little');
    END IF;
    SELECT d.body INTO last FROM direct_messages d WHERE d.from_id = player AND d.to_id = p.id ORDER BY d.id DESC LIMIT 1;
    IF last = t THEN
        PERFORM api_fail(409, 'you just said that');
    END IF;
    INSERT INTO direct_messages (from_id, to_id, body) VALUES (player, p.id, t);
    DELETE FROM direct_messages WHERE least(from_id, to_id) = least(player, p.id) AND greatest(from_id, to_id) = greatest(player, p.id)
      AND id <= (SELECT id FROM direct_messages WHERE least(from_id, to_id) = least(player, p.id) AND greatest(from_id, to_id) = greatest(player, p.id)
                 ORDER BY id DESC OFFSET setting_num('dm.keep', 200)::int LIMIT 1);
    RETURN friends_messages(player, jsonb_build_object('id', p.id));
END $$;

-- /api/friends/*: the router both servers use (social_request also takes /api/party/*, migration 037).
CREATE FUNCTION friends_request_route(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF player = 0 THEN
        PERFORM api_fail(401, 'sign in first');
    END IF;
    IF NOT guest_can(player, 'friends') THEN
        PERFORM api_fail(403, guest_message('friends'));
    END IF;
    IF path = '/api/friends/list' AND method = 'GET' THEN
        RETURN friends_list(player);
    END IF;
    IF method <> 'POST' THEN
        PERFORM api_fail(405, 'method not allowed');
    END IF;
    CASE path
        WHEN '/api/friends/list' THEN RETURN friends_list(player);
        WHEN '/api/friends/request' THEN RETURN friends_request(player, body);
        WHEN '/api/friends/accept' THEN RETURN friends_accept(player, body);
        WHEN '/api/friends/decline' THEN RETURN friends_drop(player, body, 'decline');
        WHEN '/api/friends/cancel' THEN RETURN friends_drop(player, body, 'cancel');
        WHEN '/api/friends/remove' THEN RETURN friends_drop(player, body, 'remove');
        WHEN '/api/friends/block' THEN RETURN friends_block(player, body, true);
        WHEN '/api/friends/unblock' THEN RETURN friends_block(player, body, false);
        WHEN '/api/friends/privacy' THEN
            UPDATE players SET share_location = coalesce((body->>'shareLocation')::boolean, false) WHERE id = player;
            RETURN friends_list(player);
        WHEN '/api/friends/profile' THEN RETURN friends_profile(player, body);
        WHEN '/api/friends/messages' THEN RETURN friends_messages(player, body);
        WHEN '/api/friends/send' THEN RETURN friends_send(player, body);
        ELSE PERFORM api_fail(404, 'not found');
    END CASE;
    RETURN NULL;
END $$;

-- The router for friends and parties (037 adds /api/party/*).
CREATE FUNCTION social_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/friends/%' THEN
        RETURN friends_request_route(player, method, path, body);
    END IF;
    PERFORM api_fail(404, 'not found');
    RETURN NULL;
END $$;

-- api_route as before, with /api/friends/* and /api/party/* in front (the SQL API; the OkayScript server routes them
-- in game/api.okay).
ALTER FUNCTION api_route(text, text, jsonb, jsonb, text, text) RENAME TO api_route_031;
CREATE FUNCTION api_route(method text, path text, query jsonb, body jsonb, token text, ip text) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF path LIKE '/api/friends/%' OR path LIKE '/api/party/%' THEN
        RETURN social_request(api_player_of(token), method, path, body);
    END IF;
    RETURN api_route_031(method, path, query, body, token, ip);
END $$;

DO $$
DECLARE f regprocedure;
BEGIN
    FOR f IN SELECT p.oid::regprocedure FROM pg_proc p
             WHERE p.pronamespace = current_schema()::regnamespace AND (p.proname LIKE 'social\_%' OR p.proname LIKE 'friends\_%'
                   OR p.proname LIKE 'api\_route%') LOOP
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', f);
    END LOOP;
END $$;
