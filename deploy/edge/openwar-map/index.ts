// The map loader (server/mapper.okay, compiled to wasm32) as a Supabase Edge Function: each POST loads the next few
// map tiles players are waiting for (openwar.map_tiles, newest wanted first) from OpenStreetMap's Overpass servers
// into the database, then ends. The page calls it while it shows parts of the map still loading, so the map fills in
// around players as they walk, and each tile is loaded once for everyone. Settings come from the project's function
// secrets (OPENWAR_DB_*, as the game server) plus:
//   OPENWAR_OVERPASS_URL    comma-separated Overpass servers, tried in turn when one is busy or fails
//   OPENWAR_MAPPER_MAX      tiles per call (default 1 here)
// and the tile cache (Storage bucket openwar-osm, tools/tile_cache.py), read with the runtime's service key.
// GET /openwar-map/__edge reports what the runtime offers.
import { loadOkayScript } from "./openwar-mapper.js";

const env = Deno.env.toObject();
const ca = env.OPENWAR_DB_CA ?? "";
const module = await WebAssembly.compile(await Deno.readFile(new URL("./openwar-mapper.wasm", import.meta.url)));
const CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type" };
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"];
const shuffled = <T>(a: T[]): T[] => a.map((x) => [Math.random(), x] as const).sort((p, q) => p[0] - q[0]).map((p) => p[1]);
let running = 0;
const MAX_RUNNING = 3;   // loads at once in one instance (each its own program; they wait on the network, not the CPU)

const net = {
  connect: (a: Deno.ConnectOptions) => Deno.connect(a),
  resolveDns: (name: string, kind: Deno.RecordType) => Deno.resolveDns(name, kind),
  startTls: (c: Deno.TcpConn, o: Deno.StartTlsOptions) => Deno.startTls(c, { ...o, ...(ca ? { caCerts: [ca] } : {}) }),
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(req.url);
  if (url.pathname.endsWith("/__edge")) {
    return Response.json({ deno: Deno.version?.deno ?? "", running }, { headers: CORS });
  }
  if (req.method !== "POST") return Response.json({ error: "POST to load waiting map tiles" }, { status: 405, headers: CORS });
  // a few runs at a time per instance (each claims its own tile in the database, so they never clash)
  if (running >= MAX_RUNNING) return Response.json({ busy: true }, { status: 202, headers: CORS });
  running++;
  const lines: string[] = [];
  const started = Date.now();
  try {
    const prog = await loadOkayScript(module, {
      args: ["openwar-mapper", "once"],
      env: {
        OPENWAR_MAPPER_MAX: "1", OPENWAR_MAPPER_GAP_MS: "0",
        // the tile cache: city extracts cut into zoom-16 pieces in the project's private Storage bucket, read with the
        // service key the runtime provides (never sent to the page); a piece found there skips Overpass
        ...(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY ? {
          OPENWAR_TILE_CACHE: `${env.SUPABASE_URL}/storage/v1/object/openwar-osm`,
          OPENWAR_TILE_CACHE_KEY: env.SUPABASE_SERVICE_ROLE_KEY,
        } : {}),
        // the servers in a different order each call, so the load (and any server's limits) is spread
        OPENWAR_OVERPASS_URL: shuffled(OVERPASS).join(","),
        ...env,
      },
      net,
      stdout: (t: string) => { lines.push(t.replace(/\n$/, "")); },
      stderr: (t: string) => { lines.push(t.replace(/\n$/, "")); },
    });
    const code = await prog.run();
    return Response.json({ exit: code, ms: Date.now() - started, output: lines.slice(-20) }, { headers: CORS });
  } catch (err) {
    return Response.json({ error: String(err), ms: Date.now() - started, output: lines.slice(-20) }, { status: 500, headers: CORS });
  } finally {
    running--;
  }
});
