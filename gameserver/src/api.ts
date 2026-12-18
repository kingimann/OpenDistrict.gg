// The game API, as the game server calls it: the OkayScript server's REST paths (OPENWAR_API) or Supabase's single
// RPC function (OPENWAR_RPC_URL + OPENWAR_RPC_KEY), the same two ways the page reaches it (client/src/api.ts). Calls
// are made with the player's own session token; settlement calls also carry the game server's secret
// (GAMESERVER_SECRET), which the database checks (server/migrations/102_gameserver.sql).
export interface ApiConfig { base?: string; rpcUrl?: string; rpcKey?: string; secret: string; timeoutMs?: number }
/** What the game server settles: a zombie run's kills, rounds, barricades and repairs (102); a raid's reading, the
 *  stash it unlocks and holds open, and locks again (103); a body searched and the end, for both. */
export type SettleAct = "kill" | "ammo" | "build" | "repair" | "body" | "end" | "raid" | "open" | "close";
/** A player the staff removed: kicked (kept out until `until`) or banned. */
export interface Drop { id: string; kind: "kick" | "ban"; msg: string; until: string | null }
/** One player's refused inputs over a reporting period (gameserver/src/lobby.ts pollSignals). */
export interface SignalReport { id: string; speed: number; fire: number; reach: number; inputs: number; match: string }
export class ApiError extends Error { constructor(readonly status: number, message: string) { super(message); } }

export class Api {
  constructor(readonly cfg: ApiConfig) {}
  get configured(): boolean { return !!(this.cfg.base || this.cfg.rpcUrl); }
  async call<T>(method: string, path: string, body: unknown, token: string): Promise<T> {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), this.cfg.timeoutMs ?? 8000);
    try {
      if (this.cfg.rpcUrl) {
        const res = await fetch(this.cfg.rpcUrl, { method: "POST", signal: ctl.signal,
          headers: { apikey: this.cfg.rpcKey ?? "", "Content-Type": "application/json" },
          body: JSON.stringify({ method, path, query: {}, body: body ?? {}, token }) });
        const reply = await res.json().catch(() => null) as { status?: number; body?: unknown } | null;
        if (!res.ok || typeof reply?.status !== "number") throw new ApiError(res.ok ? 500 : res.status, "the API did not answer");
        if (reply.status >= 400) throw new ApiError(reply.status, errText(reply.body));
        return reply.body as T;
      }
      const headers: Record<string, string> = token ? { Authorization: "Bearer " + token } : {};
      if (body !== undefined) headers["Content-Type"] = "application/json";
      const res = await fetch(this.cfg.base!.replace(/\/+$/, "") + path, { method, headers, signal: ctl.signal, body: body === undefined ? null : JSON.stringify(body) });
      const data = await res.json().catch(() => null);
      if (res.status >= 400) throw new ApiError(res.status, errText(data));
      return data as T;
    } finally { clearTimeout(timer); }
  }
  /** Who a session token belongs to (null: not signed in). */
  async me(token: string): Promise<{ id: number; username: string; level?: number } | null> {
    try { const r = await this.call<{ id?: number; username?: string; level?: number }>("GET", "/api/me", undefined, token); return r?.id ? { id: r.id, username: r.username ?? "Player", ...(r.level ? { level: r.level } : {}) } : null; }
    catch (e) { if (e instanceof ApiError && (e.status === 401 || e.status === 403)) return null; throw e; }
  }
  /** Which of these players must leave their match now: kicked or banned by staff (server/migrations/104_staff_roles.sql).
   *  Asked with the game server's secret and no player token, through /api/ac/staff/gs_drops, which both the OkayScript
   *  server and the SQL API already forward to the database. */
  async drops(ids: string[]): Promise<Drop[]> {
    if (!ids.length) return [];
    const r = await this.call<{ drop?: Drop[] }>("POST", "/api/ac/staff/gs_drops", { gs: this.cfg.secret, ids }, "");
    return Array.isArray(r?.drop) ? r.drop : [];
  }
  /** The inputs this server refused since its last report, per player (server/migrations/109_anticheat_detect.sql:
   *  ServerSpeed, ServerFire, ServerReach evidence), with the game server's secret and no player token. */
  async signals(reports: SignalReport[]): Promise<number> {
    if (!reports.length) return 0;
    const r = await this.call<{ recorded?: number }>("POST", "/api/ac/gs_signals", { gs: this.cfg.secret, reports }, "");
    return Number(r?.recorded) || 0;
  }
  /** A fight with money on it (108): its facts (gs_setup) and its end as this server replayed it (gs_end). */
  fight<T>(token: string, act: "setup" | "end", body: Record<string, unknown>): Promise<T> {
    return this.call<T>("POST", "/api/empire/fight", { ...body, action: "gs_" + act, gs: this.cfg.secret }, token);
  }
  /** A settlement as the game server (action gs_<act>): a zombie run's (102) or a raid's (103: raid, open, close). */
  settle<T>(token: string, act: SettleAct, body: Record<string, unknown>): Promise<T> {
    return this.call<T>("POST", "/api/empire/raid", { ...body, action: "gs_" + act, gs: this.cfg.secret }, token);
  }
}
function errText(b: unknown): string {
  if (b && typeof b === "object" && "error" in b) return String((b as { error: unknown }).error);
  return typeof b === "string" ? b : "refused";
}
