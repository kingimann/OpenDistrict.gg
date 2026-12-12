// The OpenWar server (OkayScript, compiled to wasm32) as a Supabase Edge Function. Build:
//   okayscript build --target wasm32 server/main.okay -o deploy/edge/openwar/openwar.wasm   (also writes openwar.js)
// then tools/deploy_edge.sh. Settings come from the function's secrets (OPENWAR_*; docs/DEPLOY_SUPABASE.md).
//
// The function is reached at /functions/v1/openwar/...; the server's routes are /api/..., so the function's name is
// taken off the path. GET /openwar/__edge answers what the runtime offers (for checking a deploy), without the server.
import { serveOkayScript } from "./openwar.js";

const env = Deno.env.toObject();
const ca = env.OPENWAR_DB_CA ?? "";
const edge = {
  suspending: typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending,
  promising: typeof (WebAssembly as unknown as { promising?: unknown }).promising,
  deno: Deno.version?.deno ?? "",
  v8: Deno.version?.v8 ?? "",
};

let handler: ((r: Request) => Response | Promise<Response>) | null = null;
let failed = "";
const ready = (async () => {
  try {
    const wasm = await Deno.readFile(new URL("./openwar.wasm", import.meta.url));
    handler = await serveOkayScript(wasm, {
      env: { OPENWAR_THREADS: "0", OPENWAR_LISTEN: "0.0.0.0", ...env },
      tls: ca ? { caCerts: [ca] } : {},
      onExit: (code: number) => console.error(`the OpenWar server ended (exit code ${code})`),
    });
  } catch (err) {
    failed = String(err);
    console.error("OpenWar did not start:", err);
  }
})();

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  url.pathname = url.pathname.replace(/^\/openwar(?=\/|$)/, "") || "/";
  if (url.pathname === "/__edge") {
    await ready;
    return Response.json({ ...edge, started: handler !== null, failed });
  }
  await ready;
  if (!handler) return Response.json({ error: "the game server did not start" }, { status: 503 });
  return handler(new Request(url, req));
});
