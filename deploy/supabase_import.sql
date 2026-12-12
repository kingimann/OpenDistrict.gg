-- Supabase only, after migration 014_bulk_import.sql: the REST calls of the bulk loader (server/pbfload.okay,
-- build/openwar-pbf with OPENWAR_IMPORT_REST). Run as the project's postgres role. Three functions in `public` (the
-- schema Supabase's REST interface shows) forward to the openwar.import_* functions, which run as the game's role.
-- Only service_role may execute them: Supabase grants new functions in `public` to anon and authenticated by default,
-- so that is revoked here. The service-role key stays with whoever runs the loader (never in the repository or the page).
SET LOCAL ROLE openwar;
GRANT USAGE ON SCHEMA openwar TO service_role;
GRANT EXECUTE ON FUNCTION openwar.import_add(jsonb), openwar.import_flush(integer),
    openwar.import_mark_tiles(double precision, double precision, double precision, double precision, text) TO service_role;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.openwar_import(rows jsonb) RETURNS integer
LANGUAGE sql SET search_path = pg_temp
AS $$ SELECT openwar.import_add(rows) $$;

CREATE OR REPLACE FUNCTION public.openwar_import_flush(max_rows integer DEFAULT 20000) RETURNS integer
LANGUAGE sql SET search_path = pg_temp
AS $$ SELECT openwar.import_flush(max_rows) $$;

CREATE OR REPLACE FUNCTION public.openwar_import_tiles(min_lon double precision, min_lat double precision,
                                                       max_lon double precision, max_lat double precision, note text)
RETURNS integer
LANGUAGE sql SET search_path = pg_temp
AS $$ SELECT openwar.import_mark_tiles(min_lon, min_lat, max_lon, max_lat, note) $$;

REVOKE ALL ON FUNCTION public.openwar_import(jsonb), public.openwar_import_flush(integer),
    public.openwar_import_tiles(double precision, double precision, double precision, double precision, text)
    FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.openwar_import(jsonb), public.openwar_import_flush(integer),
    public.openwar_import_tiles(double precision, double precision, double precision, double precision, text)
    TO service_role;
NOTIFY pgrst, 'reload schema';
