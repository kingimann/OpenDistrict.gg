-- 082: a fight has money on it (owner, 2026-12-16: "when user loses they forfeit a certain amount of money").
-- The tactical battle (client/src/combat) is still worked out in the browser, so the money is held by the server:
-- starting a fight takes the stake from the cash on hand (fight.stake_share of it, between fight.stake_min and
-- fight.stake_max; nothing when the pockets are empty); a win gives it back; a loss or a surrender keeps it; a fight
-- never finished (the tab closed, a restart, a new fight started) is a loss. A false "won" can only give back the
-- player's own stake, never more, so it gains nothing. The stake leaves the game (a sink). Balancing values are
-- settings.
--
-- POST /api/empire/fight {action: "start", opponent} -> {fight, stake, cash}
--                        {action: "end", fight, result: "won" | "lost" | "surrendered"} -> {fight, result, refund, cash, line}

INSERT INTO settings (key, value) VALUES
    ('fight.stake_share', '0.1'),     -- of the cash on hand
    ('fight.stake_min', '10'),
    ('fight.stake_max', '500'),
    ('fight.per_hour', '60')          -- fights started an hour, at most
ON CONFLICT (key) DO NOTHING;
-- a stake given back is the player's own money again, not money earned (081: it cannot be passed on as a gift)
UPDATE settings SET value = value || ',fight_refund' WHERE key = 'give.unearned_kinds' AND value NOT LIKE '%fight_refund%';

CREATE TABLE IF NOT EXISTS fights (
    id          bigserial PRIMARY KEY,
    player_id   bigint NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    opponent    text NOT NULL,
    stake       bigint NOT NULL CHECK (stake >= 0),
    status      text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'won', 'lost', 'surrendered', 'abandoned')),
    started_at  timestamptz NOT NULL DEFAULT now(),
    ended_at    timestamptz
);
CREATE INDEX IF NOT EXISTS fights_player ON fights (player_id, started_at DESC);
ALTER TABLE fights ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION fight_request(player bigint, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
DECLARE act text := coalesce(body->>'action', ''); me players; f fights; stake bigint; bal bigint; res text; n int;
BEGIN
    SELECT * INTO me FROM players WHERE id = player FOR UPDATE;
    IF act = 'start' THEN
        SELECT count(*) INTO n FROM fights WHERE player_id = player AND started_at > now() - interval '1 hour';
        IF n >= setting_num('fight.per_hour', 60) THEN PERFORM api_fail(429, 'that is a lot of fighting: take a break'); END IF;
        -- an earlier fight never finished: lost (its stake was taken when it started)
        UPDATE fights SET status = 'abandoned', ended_at = now() WHERE player_id = player AND status = 'open';
        stake := CASE WHEN me.cash <= 0 THEN 0 ELSE least(me.cash, greatest(setting_num('fight.stake_min', 10)::bigint,
                     least(setting_num('fight.stake_max', 500)::bigint, floor(me.cash * setting_num('fight.stake_share', 0.1))::bigint))) END;
        INSERT INTO fights (player_id, opponent, stake) VALUES (player, left(coalesce(nullif(btrim(body->>'opponent'), ''), 'someone'), 40), stake) RETURNING * INTO f;
        IF stake > 0 THEN
            UPDATE players SET cash = cash - stake WHERE id = player RETURNING cash INTO bal;
            INSERT INTO ledger (player_id, amount, balance, kind, ref_id, note) VALUES (player, -stake, bal, 'fight_stake', f.id, format('on a fight with %s', f.opponent));
        END IF;
        RETURN jsonb_build_object('fight', f.id, 'stake', stake, 'cash', (SELECT cash FROM players WHERE id = player));
    ELSIF act = 'end' THEN
        res := body->>'result';
        IF res IS NULL OR res NOT IN ('won', 'lost', 'surrendered') THEN PERFORM api_fail(400, 'won, lost or surrendered?'); END IF;
        BEGIN
            SELECT * INTO f FROM fights WHERE id = (body->>'fight')::bigint AND player_id = player FOR UPDATE;
        EXCEPTION WHEN OTHERS THEN
            PERFORM api_fail(400, 'which fight?');
        END;
        IF f.id IS NULL THEN PERFORM api_fail(404, 'no such fight'); END IF;
        IF f.status <> 'open' THEN PERFORM api_fail(409, 'that fight is over'); END IF;
        UPDATE fights SET status = res, ended_at = now() WHERE id = f.id;
        IF res = 'won' AND f.stake > 0 THEN PERFORM api_credit(player, f.stake, 'fight_refund', f.id); END IF;
        RETURN jsonb_build_object('fight', f.id, 'result', res, 'refund', CASE WHEN res = 'won' THEN f.stake ELSE 0 END,
            'cash', (SELECT cash FROM players WHERE id = player),
            'line', CASE WHEN res = 'won' THEN format('You won: your $%s is safe.', f.stake)
                         WHEN f.stake > 0 THEN format('You lost $%s.', f.stake) ELSE 'You lost the fight.' END);
    END IF;
    PERFORM api_fail(400, 'start or end?');
END $$;

ALTER FUNCTION empire_request(bigint, text, text, jsonb) RENAME TO empire_request_082;
CREATE FUNCTION empire_request(player bigint, method text, path text, body jsonb) RETURNS jsonb
LANGUAGE plpgsql AS $$
BEGIN
    IF method = 'POST' AND rtrim(path, '/') = '/api/empire/fight' THEN RETURN fight_request(player, body); END IF;
    RETURN empire_request_082(player, method, path, body);
END $$;
REVOKE EXECUTE ON FUNCTION empire_request(bigint, text, text, jsonb), empire_request_082(bigint, text, text, jsonb), fight_request(bigint, jsonb) FROM PUBLIC;
