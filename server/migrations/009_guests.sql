-- 009_guests: play as a guest (owner, 2026-12-12: "allow user to play as guest"). One click makes a player with a
-- generated name ("Guest-4821") and no password; the browser keeps its session token. "Save progress" later gives the
-- same player a name and password (is_guest becomes false), keeping everything it owns. Guests idle for 30 days are
-- removed by cleanup_guests() (a daily pg_cron job on Supabase), which puts their properties back on the market.

ALTER TABLE players ADD COLUMN is_guest boolean NOT NULL DEFAULT false;
CREATE INDEX players_idle_guests ON players (last_seen_at) WHERE is_guest;

-- Removes guests not seen for `days` days: their properties go back on the market (with an event for open maps), then
-- their sessions, ledger and private events go with them. The number of guests removed.
CREATE FUNCTION cleanup_guests(days int) RETURNS int
LANGUAGE plpgsql AS $$
DECLARE
    gone int := 0;
    g record;
BEGIN
    FOR g IN SELECT id FROM players WHERE is_guest AND last_seen_at < now() - make_interval(days => days)
             ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED LOOP
        INSERT INTO events (region_id, player_id, kind, payload)
        SELECT p.region_id, NULL, 'property.owner', jsonb_build_object('id', p.id, 'owner', NULL)
        FROM properties p WHERE p.owner_player_id = g.id;
        UPDATE properties SET owner_player_id = NULL, acquired_at = NULL, upgrade_level = 0, security = 0,
               income_paid_at = NULL, income_carry = 0, version = version + 1
        WHERE owner_player_id = g.id;
        DELETE FROM ledger WHERE player_id = g.id;
        DELETE FROM events WHERE player_id = g.id;
        DELETE FROM players WHERE id = g.id;   -- sessions go with it (ON DELETE CASCADE)
        gone := gone + 1;
    END LOOP;
    RETURN gone;
END $$;
