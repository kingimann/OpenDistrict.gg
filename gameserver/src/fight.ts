// Fights with money on them, settled by the game server (owner, 2026-12-18: "I want the server to have final say on
// everything"; server/migrations/108_server_authority.sql). The tactical battle is deterministic: the same facts and
// the same moves give the same fight. The database starts a fight and keeps its facts (a seed it picked, the mode, the
// arena, the opponent, and the player as it read them); the page plays it and, when it is over, sends this server its
// moves (POST /fight {token, fight, moves}). This server asks the database for the facts ({action: "gs_setup"}),
// replays the fight with the very code the page ran (client/src/combat/setup.ts, sim.ts, ai.ts: one copy of the rules,
// so a replay never drifts from the page), and settles what the replay says ({action: "gs_end", result, blows, hits}),
// with its secret and the player's own token, so it only ever reaches that player's own fight. A page that claims a
// win the moves do not give, or moves that break the rules, gets a loss.
import combat from "../../client/data/combat.json" with { type: "json" };
import { replayFight, type FightData, type FightSetup, type Move, type Replay } from "../../client/src/combat/setup.ts";
import { ApiError, type Api } from "./api.ts";

const data = combat as unknown as FightData;
const MAX_MOVES = 2000;

export interface FightAnswer { status: number; body: Record<string, unknown> }

/** Replays a fight from its facts and the player's moves (exported for the tests). */
export function replay(setup: FightSetup, moves: Move[]): Replay { return replayFight(data, setup, moves); }

/** POST /fight: the page's moves in, the database's settlement out. */
export async function settleFight(api: Api | null, body: unknown, log?: (m: string) => void): Promise<FightAnswer> {
  const b = (body && typeof body === "object" ? body : {}) as { token?: unknown; fight?: unknown; moves?: unknown };
  const token = typeof b.token === "string" ? b.token : "", fight = Number(b.fight);
  if (!api) return { status: 503, body: { error: "this game server settles nothing (dev)" } };
  if (!token) return { status: 401, body: { error: "sign in first" } };
  if (!Number.isSafeInteger(fight) || fight <= 0) return { status: 400, body: { error: "which fight?" } };
  if (!Array.isArray(b.moves) || b.moves.length > MAX_MOVES) return { status: 400, body: { error: `moves: a list of at most ${MAX_MOVES}` } };
  const moves: Move[] = [];
  for (const m of b.moves as Array<{ n?: unknown; a?: unknown }>) {
    const a = m?.a as Move["a"] | undefined;
    if (!a || typeof a !== "object" || typeof a.type !== "string" || !Number.isSafeInteger(m.n)) return { status: 400, body: { error: "a move is not a move" } };
    moves.push({ n: Number(m.n), a });
  }
  try {
    const s = await api.fight<{ status: string; setup: FightSetup | null }>(token, "setup", { fight });
    if (s.status !== "open") return { status: 409, body: { error: "that fight is over" } };
    if (!s.setup) return { status: 409, body: { error: "that fight has no facts to replay" } };
    let r: Replay;
    try { r = replayFight(data, s.setup, moves); }
    catch (e) { r = { result: "invalid", blows: 0, hits: 0, rounds: 0, why: (e as Error).message }; }
    // only a win the moves give is a win; moves that stop short or break the rules are a loss
    const result = r.result === "won" ? "won" : r.result === "surrendered" ? "surrendered" : "lost";
    const end = await api.fight<Record<string, unknown>>(token, "end", { fight, result, blows: r.blows, hits: r.hits, actions: moves });
    log?.(`fight ${fight}: replayed ${r.result} in ${r.rounds} rounds${r.why ? ` (${r.why})` : ""}`);
    return { status: 200, body: { ...end, replay: { result: r.result, rounds: r.rounds, blows: r.blows, hits: r.hits, ...(r.why ? { why: r.why } : {}) } } };
  } catch (e) {
    if (e instanceof ApiError) return { status: e.status, body: { error: e.message } };
    return { status: 502, body: { error: "the game API did not answer" } };
  }
}
