// Live chat on the game server (src/chat.ts): who a socket is comes from the token (never from what the page says), a
// muted player is refused, the limits hold (and flooding turns into a strike), a line reaches only its channel's
// members (global, local by distance, a match, a party, a direct message), and a moderator's delete is taken off every
// page, as are deletes the database reports. The game API is a stand-in that judges a little like the database does.
import { Chat, CHAT, type ChatBackend, type ChatHello, type ChatVerdict } from "../src/chat.ts";
import type { WsLike } from "../src/lobby.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
const flush = async (): Promise<void> => { for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 0)); };

class FakeWs implements WsLike {
  readyState = 1; out: Array<Record<string, unknown>> = []; closed: number | null = null;
  private on: Record<string, Array<(e: { data: unknown }) => void>> = {};
  send(d: string): void { this.out.push(JSON.parse(d)); }
  close(code?: number): void { this.closed = code ?? 1000; this.readyState = 3; for (const f of this.on.close ?? []) f({ data: null }); }
  addEventListener(t: string, f: (e: { data: unknown }) => void): void { (this.on[t] ??= []).push(f); }
  say(m: Record<string, unknown>): void { for (const f of this.on.message ?? []) f({ data: JSON.stringify(m) }); }
  msgs(): Array<Record<string, any>> { return this.out.filter((m) => m.t === "msg").map((m) => m.m as Record<string, any>); }
  last(t: string): Record<string, any> | undefined { return [...this.out].reverse().find((m) => m.t === t); }
}

/** Players by token "tok<id>"; ids 1-9 have a party of their own number's parity; 7 is muted; 9 is a mod. */
class FakeBackend implements ChatBackend {
  seq = 0; sends: string[] = []; strikes = 0; deletes: string[] = []; polled: string[] = [];
  muted = new Set<number>([7]);
  where_: Record<string, [number, number]> = {};
  private id(token: string): number { return Number(token.replace("tok", "")) || 0; }
  hello(token: string): Promise<ChatHello | null> {
    const id = this.id(token);
    if (!id) return Promise.resolve(null);
    return Promise.resolve({ id, name: `P${id}`, role: id === 9 ? "mod" : null, perms: id === 9 ? ["chat.delete"] : [], guest: id === 8, guestLine: id === 8 ? "Create an account to chat" : null,
      showProfanity: id === 2, party: id % 2, muted: this.muted.has(id) ? { until: new Date(Date.now() + 5 * 60e3).toISOString(), line: "You are muted for 5 minutes" } : null });
  }
  private judge(id: number, text: string): ChatVerdict | null {
    if (this.muted.has(id)) return { ok: false, code: "muted", line: "You are muted for 5 minutes", until: new Date(Date.now() + 5 * 60e3).toISOString() };
    if (/slur/.test(text)) return { ok: false, code: "hate", line: "That message breaks the chat rules" };
    return null;
  }
  send(token: string, channel: string, text: string): Promise<ChatVerdict> {
    this.sends.push(`${channel}:${text}`);
    const no = this.judge(this.id(token), text);
    if (no) return Promise.resolve(no);
    return Promise.resolve({ ok: true, id: `c${++this.seq}`, body: text, masked: /darn/.test(text) ? text.replace(/darn/g, "****") : null, at: new Date().toISOString(), name: `P${this.id(token)}`, role: null });
  }
  relay(token: string, kind: "party" | "dm", to: number | null, text: string): Promise<ChatVerdict> {
    const id = this.id(token), no = this.judge(id, text);
    if (no) return Promise.resolve(no);
    const n = ++this.seq;
    const recipients = kind === "party" ? [1, 3, 5].includes(id) ? [1, 3, 5] : [id] : [id, to!];
    return Promise.resolve({ ok: true, line: { id: `${kind === "party" ? "p" : "d"}${n}`, at: new Date().toISOString(), ...(kind === "dm" ? { peer: { id: to, name: `P${to}` } } : {}) }, body: text, masked: null, to: recipients });
  }
  strike(): Promise<{ muted: null }> { this.strikes++; return Promise.resolve({ muted: null }); }
  member(token: string, channel: string): Promise<boolean> { return Promise.resolve(channel === "table:bj:1" && this.id(token) === 1); }
  remove(token: string, id: string): Promise<{ ok: boolean }> { this.deletes.push(id); return Promise.resolve({ ok: this.id(token) === 9 }); }
  where(): Promise<Record<string, [number, number]>> { return Promise.resolve(this.where_); }
  deleted(after: number | null): Promise<{ ids: string[]; last: number }> { const ids = after === null ? [] : this.polled.splice(0); return Promise.resolve({ ids, last: (after ?? 100) + ids.length }); }
}

async function setup(matches: Record<string, string[]> = {}): Promise<{ chat: Chat; be: FakeBackend; join: (id: number, extra?: Record<string, unknown>) => Promise<FakeWs> }> {
  const be = new FakeBackend();
  let t = Date.now();
  const chat = new Chat({ backend: be, now: () => t, matchHas: (m, pid) => !!matches[m]?.includes(pid) });
  (chat as unknown as { tick: (ms: number) => void }).tick = (ms) => { t += ms; };
  const join = async (id: number, extra: Record<string, unknown> = {}): Promise<FakeWs> => {
    const ws = new FakeWs(); chat.connect(ws);
    ws.say({ t: "hello", v: CHAT.v, token: id ? `tok${id}` : "", ...extra });
    await flush();
    return ws;
  };
  return { chat, be, join };
}
const tick = (chat: Chat, ms: number): void => (chat as unknown as { tick: (ms: number) => void }).tick(ms);

Deno.test("chat: who you are comes from the token; a bad token is refused", async () => {
  const { join } = await setup();
  const a = await join(1, { name: "TheOwner", id: 99, role: "owner" });
  const w = a.last("welcome")!;
  assert(w && w.you.id === 1 && w.you.name === "P1" && w.you.role === null, `the server's identity, not the page's claim (${JSON.stringify(w?.you)})`);
  const bad = await join(0);
  assert(bad.last("err")?.msg === "sign in to chat" && !bad.last("welcome"), "no token: refused");
  const old = new FakeWs(); const { chat } = await setup(); chat.connect(old); old.say({ t: "hello", v: 0, token: "tok1" }); await flush();
  assert(/reload/.test(String(old.last("err")?.msg)), "an old page is told to reload");
});

Deno.test("chat: a global line reaches everyone, with each reader's own masking", async () => {
  const { join, be } = await setup();
  const a = await join(1), b = await join(2), c = await join(3);
  a.say({ t: "say", ch: "global", text: "well darn it", n: 7 });
  await flush();
  assert(be.sends.length === 1 && be.sends[0] === "global:well darn it", "the database judged it once");
  const mine = a.last("msg")!;
  assert(mine.n === 7 && mine.m.mine === true && mine.m.from.name === "P1", "the sender gets it back with their nonce");
  assert(c.msgs()[0]?.body === "well **** it", "masked for a reader who did not ask to see profanity");
  assert(b.msgs()[0]?.body === "well darn it", "the words for a reader who chose to see them");
});

Deno.test("chat: a muted player is refused, by this server and by the database", async () => {
  const { join, be } = await setup();
  const m = await join(7);
  assert(m.last("welcome")!.muted?.line === "You are muted for 5 minutes", "told at once they are muted");
  m.say({ t: "say", ch: "global", text: "hello", n: 1 });
  await flush();
  const no = m.last("no")!;
  assert(no.code === "muted" && /You are muted for \d+ minutes?/.test(no.line), `refused with the minutes (${no.line})`);
  assert(be.sends.length === 0, "not even sent to the database (this server knew)");
  // a mute the server did not know about (put on after the hello): the database refuses, the server remembers
  const p = await join(5);
  be.muted.add(5);
  p.say({ t: "say", ch: "global", text: "hi there" }); await flush();
  assert(p.last("no")?.code === "muted" && p.last("muted"), "the database's mute comes back as a refusal and a notice");
  const before = be.sends.length;
  p.say({ t: "say", ch: "local", text: "again" }); await flush();
  assert(be.sends.length === before, "and the next line is refused here");
});

Deno.test("chat: the limits hold; global is slower; flooding becomes a strike", async () => {
  const { chat, join, be } = await setup();
  const a = await join(1);
  for (let i = 0; i < 7; i++) a.say({ t: "say", ch: "local", text: `line ${i}` });
  await flush();
  assert(a.msgs().length === CHAT.limits.localPer10s && a.out.filter((m) => m.t === "no" && m.code === "slow").length === 2, `${CHAT.limits.localPer10s} lines in 10 s, the rest refused`);
  tick(chat, 10_001);
  a.say({ t: "say", ch: "local", text: "after the wait" }); await flush();
  assert(a.msgs().at(-1)?.body === "after the wait", "allowed again after the window");
  a.say({ t: "say", ch: "global", text: "one" }); a.say({ t: "say", ch: "global", text: "two" }); await flush();
  assert(a.msgs().at(-1)?.body === "one" && /one message every/.test(String(a.last("no")?.line)), "global: one line per gap");
  for (let i = 0; i < 4; i++) a.say({ t: "say", ch: "global", text: `spam ${i}` });
  await flush();
  assert(be.strikes === 1, `flooding past floodStrikeAfter is one spam strike (${be.strikes})`);
  a.say({ t: "say", ch: "global", text: "x".repeat(CHAT.limits.maxLength + 1) }); await flush();
  assert(a.last("no")?.code === "long", "too long");
});

Deno.test("chat: the filter's refusal goes back to the sender only", async () => {
  const { join } = await setup();
  const a = await join(1), b = await join(3);
  a.say({ t: "say", ch: "global", text: "a slur here", n: "x" }); await flush();
  assert(a.last("no")?.code === "hate" && a.last("no")?.n === "x", "the sender is told why");
  assert(b.msgs().length === 0 && a.msgs().length === 0, "nobody gets the line");
});

Deno.test("chat: local is by distance (and by room without a position); a match only for its players", async () => {
  const { chat, join, be } = await setup({ "12": ["p1", "p3"] });
  const a = await join(1), near = await join(3), far = await join(5), casino = await join(4, { room: "casino" }), nopos = await join(6);
  be.where_ = { p1: [-0.1, 51.5], p3: [-0.1005, 51.5005], p5: [-0.2, 51.6], p4: [-0.1, 51.5] };
  await chat.pollWhere();
  a.say({ t: "say", ch: "local", text: "anyone near?" }); await flush();
  assert(near.msgs().length === 1, "a player 70 m away hears it");
  assert(far.msgs().length === 0, "a player kilometres away does not");
  assert(casino.msgs().length === 0, "a player in another room does not");
  assert(nopos.msgs().length === 1, "a player with no position, in the same room, does");
  a.say({ t: "say", ch: "match:12", text: "before joining" }); await flush();
  assert(a.last("no")?.code === "channel", "a match line needs the match joined");
  a.say({ t: "join", ch: "match:12" }); near.say({ t: "join", ch: "match:12" }); far.say({ t: "join", ch: "match:12" }); await flush();
  assert(a.last("joined")?.ch === "match:12" && far.last("no")?.code === "join", "players in the match join its chat; others are refused");
  a.say({ t: "say", ch: "match:12", text: "push left" }); await flush();
  assert(near.msgs().at(-1)?.body === "push left" && far.msgs().length === 0 && nopos.msgs().length === 1, "only the match hears it");
  const late = await join(3); late.say({ t: "join", ch: "match:12" }); await flush();
  assert((late.last("joined")?.lines as unknown[]).length === 1, "joining later: the match's history");
  casino.say({ t: "join", ch: "table:bj:1" }); a.say({ t: "join", ch: "table:bj:1" }); await flush();
  assert(casino.last("no")?.code === "join" && a.last("joined")?.ch === "table:bj:1", "a casino table: only who sits there (asked of the database)");
});

Deno.test("chat: party lines reach the party; direct messages the two players only (every tab)", async () => {
  const { join } = await setup();
  const p1 = await join(1), p3 = await join(3), p2 = await join(2), p1b = await join(1);
  p1.say({ t: "say", ch: "party", text: "to the bank" }); await flush();
  assert(p3.msgs().at(-1)?.body === "to the bank" && p3.msgs().at(-1)?.ch === "party", "a party member hears it");
  assert(p2.msgs().length === 0, "someone outside the party does not");
  assert(p1b.msgs().at(-1)?.body === "to the bank", "the sender's other tab does too");
  p2.say({ t: "say", ch: "dm:3", text: "psst" }); await flush();
  const got = p3.msgs().at(-1)!;
  assert(got.body === "psst" && got.ch === "dm:2" && got.peer?.id === 2, "the recipient sees it in the sender's conversation");
  assert(p2.msgs().at(-1)?.ch === "dm:3", "the sender sees it in the recipient's");
  assert(!p1.msgs().some((m) => m.body === "psst"), "nobody else");
});

Deno.test("chat: a moderator deletes a line and it goes from every page; deletes from the Staff panel too", async () => {
  const { chat, join, be } = await setup();
  const a = await join(1), b = await join(3), mod = await join(9);
  a.say({ t: "say", ch: "global", text: "something nasty" }); await flush();
  const id = b.msgs()[0]!.id as string;
  b.say({ t: "del", id, reason: "not a mod" }); await flush();
  assert(b.last("no")?.code === "staff" && !a.last("del") && be.deletes.length === 0, "a player cannot delete");
  mod.say({ t: "del", id, reason: "offensive" }); await flush();
  assert(be.deletes[0] === id, "the delete went through the API with the mod's token");
  assert(a.last("del")?.id === id && b.last("del")?.id === id && mod.last("del")?.id === id, "every page is told to take it off");
  await chat.pollDeleted();   // (the first poll only learns where the log is)
  be.polled.push("p77", id);
  assert(await chat.pollDeleted() === 1, "a delete from elsewhere is taken off once (the line already gone is not told again)");
  assert(b.last("del")?.id === "p77", "the party line deleted in the Staff panel goes from the pages too");
});

Deno.test("chat: a guest reads but cannot write", async () => {
  const { join } = await setup();
  const g = await join(8), a = await join(1);
  assert(g.last("welcome")!.you.guest === true, "the page knows it is a guest");
  g.say({ t: "say", ch: "global", text: "hi" }); await flush();
  assert(g.last("no")?.code === "guest", "refused");
  a.say({ t: "say", ch: "global", text: "welcome all" }); await flush();
  assert(g.msgs().at(-1)?.body === "welcome all", "but hears global chat");
});
