-- 008_realtime: live events through Supabase Realtime (owner, 2026-12-12: OpenWar in the browser, hosted only on
-- Supabase, so no long-running server holds event streams). Every row added to events is broadcast with
-- realtime.send: public events (player_id NULL) on the topic "openwar", a player's own events on "openwar:p:<key>",
-- where <key> is the player's random channel_key (OpenWar's accounts are not Supabase Auth users, so private channels
-- with RLS cannot name them; the key is given only to the player, in their profile). Where Supabase Realtime is not
-- installed (a local PostgreSQL), the trigger does nothing and the native server's SSE stream is used.
-- Needs, run once by an admin on Supabase (docs/DEPLOY_SUPABASE.md): GRANT USAGE ON SCHEMA realtime TO openwar;
-- GRANT EXECUTE ON FUNCTION realtime.send(jsonb, text, text, boolean) TO openwar;

ALTER TABLE players ADD COLUMN channel_key uuid NOT NULL DEFAULT gen_random_uuid();

CREATE FUNCTION broadcast_event() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    topic text := 'openwar';
    msg jsonb;
BEGIN
    IF to_regprocedure('realtime.send(jsonb, text, text, boolean)') IS NULL THEN
        RETURN NULL;
    END IF;
    IF NEW.player_id IS NOT NULL THEN
        SELECT 'openwar:p:' || channel_key INTO topic FROM players WHERE id = NEW.player_id;
        IF topic IS NULL THEN
            RETURN NULL;
        END IF;
    END IF;
    msg := jsonb_build_object('id', NEW.id, 'kind', NEW.kind, 'region', NEW.region_id, 'player', NEW.player_id,
                              'payload', NEW.payload, 'at', NEW.created_at);
    -- a broadcast that fails must not undo the game action that made the event
    BEGIN
        EXECUTE 'SELECT realtime.send($1, $2, $3, false)' USING msg, NEW.kind, topic;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'openwar: realtime broadcast failed: %', SQLERRM;
    END;
    RETURN NULL;
END $$;

CREATE TRIGGER events_broadcast AFTER INSERT ON events FOR EACH ROW EXECUTE FUNCTION broadcast_event();
