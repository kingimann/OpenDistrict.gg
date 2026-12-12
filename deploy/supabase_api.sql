-- Supabase only, after migration 009_sql_api.sql: what the page may call through the REST interface.
-- Run as the project's postgres role. The browser calls POST /rest/v1/rpc/openwar_api; that function, the only OpenWar
-- object in `public` (the schema Supabase's REST interface shows), only forwards to openwar.api_call, which runs as the
-- game's role (SECURITY DEFINER). The API roles get USAGE on schema openwar and EXECUTE on api_call only: no table
-- grants (RLS with no policies stays, 004_lockdown.sql), and the other api_* helpers are closed to PUBLIC (009).
SET LOCAL ROLE openwar;
GRANT USAGE ON SCHEMA openwar TO anon, authenticated;
GRANT EXECUTE ON FUNCTION openwar.api_call(text, text, jsonb, jsonb, text) TO anon, authenticated;
RESET ROLE;

CREATE OR REPLACE FUNCTION public.openwar_api(method text, path text, query jsonb DEFAULT '{}', body jsonb DEFAULT '{}',
                                              token text DEFAULT '') RETURNS jsonb
LANGUAGE sql SET search_path = pg_temp
AS $$ SELECT openwar.api_call(method, path, query, body, token) $$;

REVOKE ALL ON FUNCTION public.openwar_api(text, text, jsonb, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.openwar_api(text, text, jsonb, jsonb, text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';

-- After migration 017_map_blocks.sql: the map's tiles in blocks, as a GET the browser can keep
-- (GET /rest/v1/rpc/openwar_tiles?layer=buildings&z=15&bx=..&by=..&detail=17). map_block runs as the game's role
-- (SECURITY DEFINER) and only reads; it names no player and no building, so its answers can be shared and cached.
SET LOCAL ROLE openwar;
GRANT EXECUTE ON FUNCTION openwar.map_block(text, integer, integer, integer, integer) TO anon, authenticated;
RESET ROLE;
CREATE OR REPLACE FUNCTION public.openwar_tiles(layer text, z integer, bx integer, by integer, detail integer)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = pg_temp
AS $$ SELECT openwar.map_block(layer, z, bx, by, detail) $$;
REVOKE ALL ON FUNCTION public.openwar_tiles(text, integer, integer, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.openwar_tiles(text, integer, integer, integer, integer) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
