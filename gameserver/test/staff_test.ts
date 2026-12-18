// Staff kicks and bans on the game server (server/migrations/104_staff_roles.sql): the lobby asks the API which of its
// players must go, drops them with the reason (an "err" the page shows), takes them out of their match, and refuses
// them at the door until the kick ends; a player nobody kicked plays on; an API that is down drops nobody. The API and
// the sockets are stand-ins.
import { Lobby, type WsLike } from "../src/lobby.ts";
import type { Api, Drop } from "../src/api.ts";
import { PROTOCOL } from "../../client/src/sim/protocol.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

class FakeWs implements WsLike {
  readyState = 1; out: Array<Record<string, unknown>> = []; closed: number | null = null;
  private on: Record<string, Array<(e: { data: unknown }) => void>> = {};
  send(d: string): void { this.out.push(JSON.parse(d)); }
  close(code?: number): void { this.closed = code ?? 1000; this.readyState = 3; for (const f of this.on.close ?? []) f({ data: null }); }
  addEventListener(t: string, f: (e: { data: unknown }) => void): void { (this.on[t] ??= []).push(f); }
  say(m: Record<string, unknown>): void { for (const f of this.on.message ?? []) f({ data: JSON.stringify(m) }); }
}
/** Players by token; `drop` is what the database would answer gs_drops with; `down` makes every drops call fail. */
class FakeApi {
  configured = true; asked: string[][] = []; drop: Drop[] = []; down = false;
  me(token: string): Promise<{ id: number; username: string } | null> { const n = Number(token.replace("tok", "")); return Promise.resolve(n ? { id: n, username: `P${n}` } : null); }
  call<T>(): Promise<T> { return Promise.resolve({ party: null, cash: 0, me: { items: [], speed: 1 } } as T); }
  settle<T>(): Promise<T> { return Promise.resolve({} as T); }
  drops(ids: string[]): Promise<Drop[]> {
    this.asked.push(ids);
    if (this.down) return Promise.reject(new Error("unreachable"));
    return Promise.resolve(this.drop.filter((d) => ids.includes(d.id)));
  }
}
async function join(l: Lobby, n: number): Promise<FakeWs> {
  const ws = new FakeWs(); l.connect(ws);
  ws.say({ t: "hello", v: PROTOCOL, token: `tok${n}`, mode: "waves", map: "yard" });
  for (let i = 0; i < 5; i++) await flush();
  return ws;
}
const later = (min: number): string => new Date(Date.now() + min * 60e3).toISOString();

Deno.test("staff: a kicked player is dropped from the match with the reason, the others play on", async () => {
  const api = new FakeApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 0 });
  const a = await join(l, 1), b = await join(l, 2);
  assert(a.out.some((m) => m.t === "welcome") && b.out.some((m) => m.t === "welcome"), "both are in");
  const match = [...l.matches.values()][0]!;
  assert(match.players.size === 2, "one match of two");
  api.drop = [{ id: "p2", kind: "kick", msg: "A moderator removed you from this match: griefing", until: later(10) }];
  assert(await l.pollDrops() === 1, "one player dropped");
  assert(api.asked.at(-1)!.sort().join() === "p1,p2", "the lobby asked about everyone in its matches");
  const err = b.out.find((m) => m.t === "err");
  assert(err && err.code === "kick" && String(err.msg).includes("griefing"), "the kicked player is told why");
  await wait(80);
  assert(b.closed === 4003, "and their socket is closed");
  assert(!a.out.some((m) => m.t === "err") && a.closed === null, "the other player is untouched");
  assert(match.players.get("p2")!.sock === null, "the kicked player is out of the match");
});

Deno.test("staff: a kicked player cannot join again until the kick ends", async () => {
  const api = new FakeApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 0 });
  await join(l, 3);
  api.drop = [{ id: "p3", kind: "kick", msg: "A moderator removed you from this match: spam", until: later(10) }];
  await l.pollDrops();
  api.drop = [];   // (the lobby remembers the kick without asking again)
  const again = await join(l, 3);
  const err = again.out.find((m) => m.t === "err");
  assert(err && String(err.msg).includes("spam") && !again.out.some((m) => m.t === "welcome"), "refused at the door with the reason");
});

Deno.test("staff: a kick from before joining is caught at the door; a ban too", async () => {
  const api = new FakeApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 0 });
  api.drop = [{ id: "p4", kind: "ban", msg: "You are banned until 2027-01-01 00:00 UTC", until: "2027-01-01T00:00:00Z" }];
  const ws = await join(l, 4);
  const err = ws.out.find((m) => m.t === "err");
  assert(err && String(err.msg).startsWith("You are banned"), "a banned player is refused");
  assert(!ws.out.some((m) => m.t === "welcome") && l.matches.size === 0, "and never put in a match");
});

Deno.test("staff: the API down drops nobody and keeps nobody out", async () => {
  const api = new FakeApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 0 });
  api.down = true;
  const ws = await join(l, 5);
  assert(ws.out.some((m) => m.t === "welcome"), "joins while the API cannot answer");
  assert(await l.pollDrops() === 0 && ws.closed === null, "and is not dropped");
});

Deno.test("staff: the lobby polls on its own clock", async () => {
  const api = new FakeApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 30 });
  l.start();
  try {
    const ws = await join(l, 6);
    api.drop = [{ id: "p6", kind: "kick", msg: "A moderator removed you from this match: afk", until: later(5) }];
    await wait(150);
    assert(ws.out.some((m) => m.t === "err" && m.code === "kick"), "dropped by the timer, without being asked");
  } finally { l.stop(); }
});
