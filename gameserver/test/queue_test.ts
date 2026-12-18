// Unit tests of matchmaking (src/queue.ts): full groups at once, parties kept together, filling after FILL_S, start
// now, ready-up, leaving, and the same player in two tabs. deno task test (gameserver/deno.json).
import { Matchmaker, MM, type QSock } from "../src/queue.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
class Clock { t = 100; now = (): number => this.t; }
class S implements QSock { out: Array<Record<string, unknown>> = []; closed = false; send(t: string): void { this.out.push(JSON.parse(t)); } close(): void { this.closed = true; } last(t?: string): Record<string, unknown> | undefined { return [...this.out].reverse().find((m) => !t || m.t === t); } }
let n = 0;
function setup(): { mm: Matchmaker; c: Clock; join: (mode: string, map: string, party?: number, name?: string, size?: number) => Promise<[S, ReturnType<Matchmaker["admit"]> extends Promise<infer T> ? T : never]> } {
  const c = new Clock(); let r = 0;
  const mm = new Matchmaker({ api: null, dev: true, now: c.now, room: () => `room${++r}` });
  return { mm, c, join: async (mode, map, party = 0, name, size = 1) => { const s = new S(); const id = name ?? `u${++n}`; const t = await mm.admit({ t: "q", v: MM.v, token: `dev:${id}:${id}`, mode, map, party, size }, s); return [s, t]; } };
}
const tick = (mm: Matchmaker, c: Clock, s: number): void => { for (let i = 0; i < s * 4; i++) { c.t += 0.25; mm.step(); } };

Deno.test("a full group of four forms at once, into a lobby; strangers on another map wait", async () => {
  const { mm, c, join } = setup();
  const ps = [await join("waves", "yard"), await join("waves", "yard"), await join("waves", "yard")];
  const other = await join("waves", "farm");
  assert(ps.every(([, t]) => !t.group), "three of four: still searching");
  assert(ps[0]![0].last("q")?.found === 3, "the page sees 3 of 4 found");
  ps.push(await join("waves", "yard"));
  const g = ps[0]![1].group;
  assert(g && ps.every(([, t]) => t.group === g) && g.tickets.length === 4, "the fourth makes a group of all four");
  assert(!other[1].group, "the farm player is still searching");
  const lob = ps[2]![0].last("lobby") as { players: Array<{ you: boolean }>; need: number };
  assert(lob && lob.players.length === 4 && lob.players.filter((p) => p.you).length === 1 && lob.need === 4, "each sees the lobby with themselves marked");
  tick(mm, c, MM.LOBBY_S + 1);
  const rooms = new Set(ps.map(([s]) => s.last("go")?.room));
  assert(rooms.size === 1 && [...rooms][0] === g.id, "all four get the same room when the lobby time is up");
  assert(mm.tickets.size === 1, "only the farm player is left");
});

Deno.test("everyone ready: go in GO_S, not the whole lobby time", async () => {
  const { mm, c, join } = setup();
  const ps = [await join("extract", "yard"), await join("extract", "yard")];
  tick(mm, c, MM.FILL_S + 0.5);
  const g = ps[0]![1].group!;
  assert(g && g.tickets.length === 2, "two waiting FILL_S form a group");
  for (const [, t] of ps) mm.ready(t);
  assert(g.going, "all ready: going");
  tick(mm, c, MM.GO_S + 0.5);
  assert(ps.every(([s]) => s.last("go")?.room === g.id && s.last("go")?.mode === "extract"), "both go to the extraction room");
});

Deno.test("alone after FILL_S: start now goes alone at once; before it, start is refused", async () => {
  const { mm, c, join } = setup();
  const [s, t] = await join("waves", "arena");
  mm.startNow(t); assert(!t.group, "start before FILL_S is refused");
  tick(mm, c, MM.FILL_S + 0.5);
  assert(!t.group && s.last("q")?.canStart === true, "alone: still searching, but may start now");
  mm.startNow(t);
  assert(s.last("go")?.room, "started alone at once");
});

Deno.test("a party stays together; a group never splits it or goes over the cap", async () => {
  const { mm, join } = setup();
  const a = [await join("extract", "farm"), await join("extract", "farm"), await join("extract", "farm")];
  // a party of four, its members queueing one after another (each page says the party has four)
  const party = [await join("extract", "farm", 7, undefined, 4)];
  const g = party[0]![1].group!;
  assert(g && mm.seats(g.tickets) === MM.cap.extract, "the oldest single, the party (four seats held) and one more single make six");
  assert(g.tickets.includes(a[0]![1]) && !a[2]![1].group, "the oldest is in; the third single waits for the next group");
  for (let i = 0; i < 3; i++) party.push(await join("extract", "farm", 7, undefined, 4));
  assert(party.every(([, t]) => t.group === g), "the party's late members take their held seats in the same lobby");
  assert(g.tickets.length === 6 && mm.seats(g.tickets) === 6, `six in the lobby (${g.tickets.length})`);
  const stranger = await join("extract", "farm");
  assert(stranger[1].group !== g, "a stranger cannot take a held seat once the lobby is full");
});

Deno.test("a new player joins a lobby that has not started; leaving a lobby tells the others", async () => {
  const { mm, c, join } = setup();
  const ps = [await join("waves", "yard"), await join("waves", "yard")];
  tick(mm, c, MM.FILL_S + 0.5);
  const g = ps[0]![1].group!;
  const late = await join("waves", "yard");
  assert(late[1].group === g && g.tickets.length === 3, "the newcomer goes into the open lobby");
  mm.leave(ps[1]![1]);
  assert((g.tickets.length as number) === 2 && (ps[0]![0].last("lobby") as { players: unknown[] }).players.length === 2, "the one who left is gone from the others' lobby");
});

Deno.test("the same player from a second tab takes the place of the first", async () => {
  const { mm, join } = setup();
  const [s1] = await join("waves", "yard", 0, "same");
  const [, t2] = await join("waves", "yard", 0, "same");
  assert(s1.closed && s1.last("err")?.code === "elsewhere", "the first tab is told and closed");
  assert(mm.tickets.size === 1 && mm.tickets.get("psame") === t2, "one ticket, the newer");
});

Deno.test("refusals: no sign-in, an old page", async () => {
  const { mm } = setup();
  let e1 = "", e2 = "";
  await mm.admit({ v: MM.v, mode: "waves", map: "yard", token: "" }, new S()).catch((e) => { e1 = e.message; });
  await mm.admit({ v: 0, mode: "waves", map: "yard", token: "dev:a:a" }, new S()).catch((e) => { e2 = e.message; });
  assert(/sign in/.test(e1) && /reload/.test(e2), `${e1} / ${e2}`);
});
