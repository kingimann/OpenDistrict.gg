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

// the program's last lines of output, shown by /__edge (also in the function's log)
const recent: string[] = [];
const keep = (t: string): void => {
  recent.push(t.replace(/\n$/, ""));
  if (recent.length > 40) recent.shift();
};

// errors the loader reports itself (an exception in the program ends it with 134)
const consoleError = console.error.bind(console);
console.error = (...a: unknown[]): void => {
  keep(a.map((x) => (x instanceof Error ? `${x.name}: ${x.message} ${x.stack ?? ""}` : String(x))).join(" ").slice(0, 2000));
  consoleError(...a);
};

let handler: ((r: Request) => Response | Promise<Response>) | null = null;
let failed = "";
let restarts = 0;
let wasmBytes: Uint8Array | null = null;
// Starts the server; if it ever ends (a panic ends it with 70), the next request starts a fresh copy rather than the
// isolate answering "the server program has ended" until Supabase recycles it.
const start = async (): Promise<void> => {
  try {
    wasmBytes ??= await Deno.readFile(new URL("./openwar.wasm", import.meta.url));
    let ended = false;
    let mine: typeof handler = null;
    mine = await serveOkayScript(wasmBytes, {
      env: { OPENWAR_THREADS: "0", OPENWAR_LISTEN: "0.0.0.0", ...env },
      tls: ca ? { caCerts: [ca] } : {},
      stdout: (t: string) => { keep(t); console.log(t.replace(/\n$/, "")); },
      stderr: (t: string) => console.error(t.replace(/\n$/, "")),
      onExit: (code: number) => {
        console.error(`the OpenWar server ended (exit code ${code})`);
        ended = true;
        if (handler === mine || mine === null) {
          handler = null;
          ready = null;
        }
      },
    });
    if (!ended) handler = mine;
    failed = "";
  } catch (err) {
    failed = String(err);
    console.error("OpenWar did not start:", err);
  }
};
let ready: Promise<void> | null = start();
// The server, started again if it has ended (at most once every 2 s, so a crash at start cannot spin).
let lastStart = Date.now();
const running = async (): Promise<void> => {
  if (!ready) {
    const wait = 2000 - (Date.now() - lastStart);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (!ready) {
      restarts++;
      lastStart = Date.now();
      console.error(`starting the OpenWar server again (restart ${restarts})`);
      ready = start();
    }
  }
  await ready;
};

Deno.serve(async (req: Request) => {
  const url = new URL(req.url);
  url.pathname = url.pathname.replace(/^\/openwar(?=\/|$)/, "") || "/";
  if (url.pathname === "/__edge") {
    await running();
    // ?try=/healthz: send that request into the server here, in this isolate, and report how it went
    const path = url.searchParams.get("try");
    let tried: unknown = null;
    if (path && handler) {
      try {
        const r = await handler(new Request(new URL(path, url)));
        tried = { status: r.status, body: (await r.text()).slice(0, 500) };
      } catch (err) {
        tried = { thrown: String(err) };
      }
    }
    return Response.json({ ...edge, started: handler !== null, restarts, failed, tried, output: recent });
  }
  await running();
  if (!handler) return Response.json({ error: "the game server did not start" }, { status: 503 });
  const r = await handler(new Request(url, req));
  // a request that found the server ending: try once more on a fresh one
  if (r.status === 503 && !handler && req.method === "GET") {
    await running();
    if (handler) return (handler as (r: Request) => Response | Promise<Response>)(new Request(url, req));
  }
  return r;
});
