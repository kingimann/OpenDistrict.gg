// OpenWar API client: JSON over fetch, typed with the messages generated from the OkayScript server
// (generated/messages.ts). The session token is kept in localStorage.
import type { ErrorReply } from "./generated/messages.js";

const KEY = "openwar.token";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

let token = readToken();

// Where the game API is: "" (the same site, the native server) or a full URL such as
// https://<project>.supabase.co/functions/v1/openwar (the page on GitHub Pages, the API on Supabase), from config.json.
let base = "";
export function setBase(url: string): void {
  base = url.replace(/\/+$/, "");
}
export function apiUrl(path: string): string {
  return base + path;
}

// The game API as one SQL function behind Supabase's REST interface (server/migrations/009_sql_api.sql), used while
// the OkayScript server cannot run on Supabase yet: config.json's "rpc" {url, key}. Every call is then a POST of
// {method, path, query, body, token} that answers {status, body}, the same status and JSON as the server's.
interface Rpc {
  url: string;
  key: string;
}
let rpc: Rpc | null = null;
export function setRpc(r: Rpc): void {
  rpc = r;
  supa = r;
}
// The Supabase project's REST layer when the game API itself is elsewhere (the OkayScript server as an Edge
// Function): config.json's "supabase" {url, key}. Map blocks (cacheable GETs) and the email link go through it.
let supa: Rpc | null = null;
export function setSupabase(projectUrl: string, key: string): void {
  supa = { url: projectUrl.replace(/\/+$/, "") + "/rest/v1/rpc/openwar_api", key };
}
export function supabaseRpc(): Rpc | null {
  return supa;
}

function readToken(): string {
  try {
    return localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function getToken(): string {
  return token;
}

export function signedIn(): boolean {
  return token !== "";
}

const tokenListeners: Array<(t: string) => void> = [];

export function onTokenChange(f: (t: string) => void): void {
  tokenListeners.push(f);
}

// Called with the old token when the server refuses a session (401, or a ban's 403): staff.ts asks whether a ban did it.
const refusedListeners: Array<(oldToken: string) => void> = [];
export function onSessionRefused(f: (oldToken: string) => void): void {
  refusedListeners.push(f);
}

export function setToken(t: string): void {
  token = t;
  try {
    if (t) localStorage.setItem(KEY, t);
    else localStorage.removeItem(KEY);
  } catch {
    // private window: the token lives only in this page
  }
  for (const f of tokenListeners) f(t);
}

// A request that never reached the server (offline, blocked, dropped): fetch throws a TypeError ("Failed to fetch",
// "Load failed", "NetworkError ..."). Such a request is tried once more after a short wait before giving up.
export class NetworkError extends Error {
  constructor() {
    super("Can't reach the game server. Check your internet connection and try again.");
  }
}
export function isNetworkError(e: unknown): boolean {
  return e instanceof NetworkError || (e instanceof TypeError && /fetch|network|load failed/i.test(e.message));
}

async function send(method: string, path: string, body: unknown, auth: boolean, bearer = "", via: Rpc | null = rpc): Promise<{ status: number; data: unknown }> {
  try {
    return await sendOnce(method, path, body, auth, bearer, via);
  } catch (e) {
    if (!isNetworkError(e)) throw e;
    await new Promise((r) => setTimeout(r, 900));
    try {
      return await sendOnce(method, path, body, auth, bearer, via);
    } catch (e2) {
      if (isNetworkError(e2)) throw new NetworkError();
      throw e2;
    }
  }
}

async function sendOnce(method: string, path: string, body: unknown, auth: boolean, bearer = "", via: Rpc | null = rpc): Promise<{ status: number; data: unknown }> {
  if (via) {
    const headers: Record<string, string> = { apikey: via.key, "Content-Type": "application/json" };
    // a Supabase Auth user's access token (email sign-in): Supabase checks it and the game reads who it is
    if (bearer) headers.Authorization = "Bearer " + bearer;
    const at = path.indexOf("?");
    const query: Record<string, string> = {};
    if (at >= 0) new URLSearchParams(path.slice(at + 1)).forEach((v, k) => (query[k] = v));
    const res = await fetch(via.url, {
      method: "POST",
      headers,
      body: JSON.stringify({
        method,
        path: at >= 0 ? path.slice(0, at) : path,
        query,
        body: body ?? {},
        token: auth ? token : "",
      }),
    });
    let reply: { status?: number; body?: unknown } | null = null;
    try {
      reply = await res.json();
    } catch {
      // not JSON
    }
    if (!res.ok || typeof reply?.status !== "number") return { status: res.ok ? 500 : res.status, data: null };
    return { status: reply.status, data: reply.body ?? null };
  }
  const headers: Record<string, string> = {};
  if (auth && token) headers.Authorization = "Bearer " + token;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? null : JSON.stringify(body) });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // not JSON
  }
  return { status: res.status, data };
}

async function call<T>(method: string, path: string, body?: unknown, auth = true, bearer = "", via: Rpc | null = rpc): Promise<T> {
  const { status, data } = await send(method, path, body, auth, bearer, via);
  if (status < 200 || status >= 300) {
    const msg = (data as ErrorReply | null)?.error ?? "";
    if ((status === 401 || (status === 403 && /^You are banned/.test(msg))) && token && path !== "/api/login" && path !== "/api/auth/link") {
      // signed out by the server: a ban (server migration 104) signs a player out everywhere, so the page asks why
      // with the token it held (staff.ts checkBanned) before forgetting it
      const was = token;
      setToken("");
      for (const f of refusedListeners) f(was);
    }
    const message = (data as ErrorReply | null)?.error ?? `request failed (${status})`;
    throw new ApiError(message, status);
  }
  return data as T;
}

export function get<T>(path: string): Promise<T> {
  return call<T>("GET", path);
}

// A GET without the session token: answers that are the same for every player (map data), so they can be cached.
export function getPublic<T>(path: string): Promise<T> {
  return call<T>("GET", path, undefined, false);
}

export function post<T>(path: string, body: unknown = {}): Promise<T> {
  return call<T>("POST", path, body);
}

// POST /api/auth/link with a Supabase Auth user's access token (and the guest's session, to save it).
export function linkAuth<T>(accessToken: string, body: unknown): Promise<T> {
  // always through Supabase's REST layer, which checks the Auth token (the OkayScript server does not yet)
  return call<T>("POST", "/api/auth/link", body, true, accessToken, supa ?? rpc);
}

// An appeal against a suspension (server migration 071), from the sign-in screen: a suspended account has no session, so
// it goes with the player name and password, or an email account's Supabase Auth sign-in (always through Supabase's
// REST layer, which checks that token).
export function appeal<T>(body: unknown, accessToken = ""): Promise<T> {
  return accessToken ? call<T>("POST", "/api/ac/appeal", body, true, accessToken, supa ?? rpc) : call<T>("POST", "/api/ac/appeal", body, false);
}

// A block of map tiles (server migration 017): the same for everyone, so it is a plain GET the browser may cache. On
// Supabase it is the public GET function openwar_tiles beside openwar_api; else the server's /api/map/block.
// Blocks are also kept in the browser's Cache Storage for MAP_KEEP_MS (owner: "make map loading more smooth"): a place
// seen before shows at once from there, and is asked for again in the background when older than MAP_FRESH_MS
// (onFresh gets the new copy when it differs). Without Cache Storage (private windows, old browsers) it is as before.
const MAP_CACHE = "ow-map-v1", MAP_KEEP_MS = 3 * 86400000, MAP_FRESH_MS = 120000, MAP_MAX = 1500;
let mapPruned = false;
async function mapCache(): Promise<Cache | null> {
  try { return typeof caches === "undefined" ? null : await caches.open(MAP_CACHE); } catch { return null; }
}
// the oldest go when there are too many (once a session)
async function pruneMap(c: Cache): Promise<void> {
  if (mapPruned) return;
  mapPruned = true;
  try {
    const keys = await c.keys();
    if (keys.length <= MAP_MAX) return;
    for (const k of keys.slice(0, keys.length - MAP_MAX)) await c.delete(k);
  } catch { /* nothing to prune */ }
}
export async function getBlock<T>(layer: string, z: number, bx: number, by: number, detail: number, fresh = false, onFresh?: (data: T) => void): Promise<T> {
  const q = `layer=${layer}&z=${z}&bx=${bx}&by=${by}&detail=${detail}`;
  const r = rpc ?? supa;
  // The publishable key goes in the query, not an `apikey` header: a GET with no custom header is a "simple" request,
  // so the browser sends no CORS preflight (an OPTIONS round trip before every block: preflights are cached per URL,
  // and each block is a new URL). Supabase's gateway reads `apikey` from either place.
  const url = r ? `${r.url.replace(/openwar_api$/, "openwar_tiles")}?${q}&apikey=${encodeURIComponent(r.key)}` : "";
  const key = `https://map.openwar.cache/${q}`;
  const load = async (reload: boolean): Promise<string> => {
    // (past the browser's HTTP cache when fresh: the map just changed under it, e.g. the owner's editor saved)
    if (!r) return JSON.stringify(await call<T>("GET", `/api/map/block?${q}${reload ? `&fresh=${Date.now()}` : ""}`, undefined, false));
    const res = await fetch(url, { cache: reload ? "reload" : "default" });
    if (!res.ok) throw new ApiError(`map block failed (${res.status})`, res.status);
    return res.text();
  };
  const c = await mapCache();
  const keep = async (text: string): Promise<void> => {
    if (!c) return;
    try { await c.put(key, new Response(text, { headers: { "content-type": "application/json", "x-ow-at": String(Date.now()) } })); void pruneMap(c); } catch { /* full: fine */ }
  };
  if (c && !fresh) {
    try {
      const hit = await c.match(key);
      const at = Number(hit?.headers.get("x-ow-at") ?? 0);
      if (hit && Date.now() - at < MAP_KEEP_MS) {
        const text = await hit.text();
        if (Date.now() - at > MAP_FRESH_MS) {
          void load(false).then(async (t2) => { await keep(t2); if (t2 !== text) onFresh?.(JSON.parse(t2) as T); }).catch(() => undefined);
        }
        return JSON.parse(text) as T;
      }
    } catch { /* fall through to the network */ }
  }
  const text = await load(fresh);
  void keep(text);
  return JSON.parse(text) as T;
}

// Endpoints written only in SQL (migration 041: the username check, the sign-in hint, the live player count): through
// Supabase's REST layer when the page has it, else the game server itself.
export function sql<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  return call<T>(method, path, body, false, "", supa ?? rpc);
}
