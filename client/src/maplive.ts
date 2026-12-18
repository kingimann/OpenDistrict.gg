// Other players on the city map, live (owner, 2026-12-16: "improve the multiplayer", "all of them"): everyone signed in
// shares one map room (room.ts). A player says where they stand, or the trip they are on (its route and when it starts
// and ends), only when that changes and once in a while; everyone else moves them along it smoothly by the clock,
// the same way the map moves your own character. Names over them, chat bubbles and emotes (a small bar), and a tap on
// a name to report someone (guard.ts). Nothing here is the server's record of anything: positions and words only.
import { Room, roomsAvailable } from "./room.js";
import { netBadge } from "./net.js";
import { setSafe, watchUpdates } from "./netupdate.js";
import { latToY, lonToX, TILE } from "./geo.js";
import { reportPlayer } from "./guard.js";
import { addFriend, inviteToParty } from "./social.js";
// staff badges and mutes (server migration 104): a badge only when the id AND the name a player announces match the
// server's public staff list (presence is self-reported, so a claimed badge means nothing); a muted player's words
// are hidden here, and a muted page does not send them (chat over Realtime never reaches the server to be refused)
import { badgeHtml, injectStaffStyles, isMuted, muteLine, roleOfClaim } from "./staff.js";

export interface MapLiveHooks {
  me(): { id: number; name: string; level: number } | null;   // signed in (guests are not on the map)
  view(): { lon: number; lat: number; zoom: number };
  where(): { loc: [number, number] | null; route: number[] | null; depart: number; arrive: number };   // (performance.now ms)
  myAt(): [number, number] | null;                              // my character, now
  partyIds(): Set<number>;
}
interface Other {
  id: string; pid: number; name: string; level: number; loc: [number, number] | null; route: number[] | null; cum: number[];
  depart: number; arrive: number; seen: number; said: string; saidAt: number; emote: string; emoteAt: number;
}
const EMOTES = ["👋", "😂", "👍", "🔥", "😡", "💸"];
const SAY_S = 7, EMOTE_S = 4, SAY_MAX = 80, SAY_GAP_MS = 2500, BEAT_MS = 25000, GONE_MS = 70000;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

let hooks: MapLiveHooks | null = null;
let room: Room | null = null, roomFor = 0;
const others = new Map<string, Other>();
let lastSaid = 0, mySaid = "", mySaidAt = 0, myEmote = "", myEmoteAt = 0, lastKey = "", beat = 0;

// whether a player is shown live here (the party layer leaves them to this one)
export const liveHas = (pid: number): boolean => [...others.values()].some((o) => o.pid === pid && performance.now() - o.seen < GONE_MS);

export function initMapLive(h: MapLiveHooks): void {
  hooks = h;
  injectStaffStyles();
  const layer = document.createElement("div"); layer.id = "live-layer"; document.body.appendChild(layer);
  const bar = document.createElement("div"); bar.id = "live-bar"; bar.hidden = true;
  bar.innerHTML = `<button type="button" class="lb-toggle" aria-expanded="false" title="Chat with players near you">💬<b id="lb-n"></b></button>
    <form class="lb-box" hidden><div class="lb-emotes">${EMOTES.map((e) => `<button type="button" data-emote="${e}">${e}</button>`).join("")}</div>
      <div class="lb-say"><input maxlength="${SAY_MAX}" placeholder="Say something to players nearby" aria-label="Say something"><button type="submit" class="gold small">Say</button></div></form>`;
  document.body.appendChild(bar);
  const box = bar.querySelector<HTMLFormElement>(".lb-box")!, input = bar.querySelector("input")!, toggle = bar.querySelector<HTMLButtonElement>(".lb-toggle")!;
  toggle.addEventListener("click", () => { box.hidden = !box.hidden; toggle.setAttribute("aria-expanded", String(!box.hidden)); if (!box.hidden) input.focus(); });
  box.addEventListener("submit", (e) => { e.preventDefault(); say(input.value); input.value = ""; });
  bar.addEventListener("click", (e) => { const em = (e.target as HTMLElement).closest<HTMLElement>("[data-emote]")?.dataset.emote; if (em) emote(em); });
  // a tap on someone: a small card (add them as a friend, invite them to your party, report them)
  const card = document.createElement("div"); card.id = "live-card"; card.hidden = true; document.body.appendChild(card);
  layer.addEventListener("click", (e) => {
    const m = (e.target as HTMLElement).closest<HTMLElement>("[data-pid]");
    if (!m) return;
    const pid = Number(m.dataset.pid), name = m.dataset.name ?? "", r = m.getBoundingClientRect(), mate = hooks?.partyIds().has(pid);
    card.innerHTML = `<b>${esc(name)}</b><button type="button" data-c="friend">Add friend</button>${mate ? "" : `<button type="button" data-c="party">Invite to party</button>`}<button type="button" data-c="report" class="bad">Report</button>`;
    card.dataset.pid = String(pid); card.dataset.name = name;
    card.style.left = `${Math.min(window.innerWidth - 170, Math.max(8, r.left + r.width / 2 - 80))}px`; card.style.top = `${Math.max(8, r.top - 120)}px`;
    card.hidden = false;
    e.stopPropagation();
  });
  card.addEventListener("click", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>("[data-c]")?.dataset.c, pid = Number(card.dataset.pid), name = card.dataset.name ?? "";
    if (!c) return;
    card.hidden = true;
    if (c === "friend") addFriend(name);
    else if (c === "party") inviteToParty(pid);
    else if (c === "report") reportPlayer(pid, name);
  });
  document.addEventListener("click", (e) => { if (!card.hidden && !card.contains(e.target as Node)) card.hidden = true; });
  window.setInterval(check, 2000);
  requestAnimationFrame(draw);
}

// Signing in or out joins or leaves the room.
function check(): void {
  const me = hooks?.me() ?? null;
  const want = me && roomsAvailable() ? me.id : 0;
  if (want !== roomFor) {
    room?.close(); room = null; others.clear(); roomFor = want;
    (document.getElementById("live-bar") as HTMLElement).hidden = !want;
    if (want && me) {
      room = new Room("map-1", { id: `p${me.id}`, name: me.name });
      room.track({ level: me.level });
      // a newer build (deployed, or players here on a newer protocol): the map reloads at once, unless you are typing
      watchUpdates(room); setSafe(() => !document.querySelector("input:focus, textarea:focus, dialog[open]"));
      document.querySelector("#live-bar .od-net")?.remove();
      netBadge(room, document.getElementById("live-bar")!, "margin-left:6px;vertical-align:middle");
      room.onJoin(() => announce(true));
      room.onHello(() => announce(true));   // (someone came back after a drop: where everyone is, at once)
      room.onState((st) => { if (st === "live") announce(true); });
      room.onLeave((id) => others.delete(id));
      room.on("here", (p, from) => heard(from, p), { latest: true });
      room.on("say", (p, from) => { const o = others.get(from); if (o && !isMuted(o.pid)) { o.said = String(p.t ?? "").slice(0, SAY_MAX); o.saidAt = performance.now(); o.seen = o.saidAt; } });
      room.on("emote", (p, from) => { const o = others.get(from); const e = String(p.e ?? ""); if (o && EMOTES.includes(e)) { o.emote = e; o.emoteAt = performance.now(); o.seen = o.emoteAt; } });
    }
  }
  if (room) announce(false);
}

// What I tell the others: where I am, or my trip; when it changes, and every so often anyway
function announce(force: boolean): void {
  if (!room || !hooks) return;
  const w = hooks.where(), now = performance.now();
  let route: number[] | null = null;
  if (w.route && w.route.length >= 4 && w.arrive > now) {
    const step = Math.max(1, Math.ceil(w.route.length / 2 / 300));   // (at most about 300 points)
    route = [];
    for (let i = 0; i + 1 < w.route.length; i += 2 * step) route.push(+w.route[i]!.toFixed(5), +w.route[i + 1]!.toFixed(5));
    const n = w.route.length; if (route[route.length - 2] !== +w.route[n - 2]!.toFixed(5)) route.push(+w.route[n - 2]!.toFixed(5), +w.route[n - 1]!.toFixed(5));
  }
  const me = hooks.me();
  const key = JSON.stringify([w.loc?.map((v) => v.toFixed(5)), route ? [route.length, route[0], Math.round(w.depart / 1000)] : null]);
  if (!force && key === lastKey && now - beat < BEAT_MS) return;
  lastKey = key; beat = now;
  room.send("here", { loc: w.loc ? [+w.loc[0].toFixed(5), +w.loc[1].toFixed(5)] : null, route, d: Math.round(w.depart - now), a: Math.round(w.arrive - now), n: me?.name ?? "", l: me?.level ?? 1 });
}
function heard(from: string, p: Record<string, unknown>): void {
  const now = performance.now();
  let o = others.get(from);
  if (!o) { o = { id: from, pid: Number(from.slice(1)) || 0, name: "", level: 1, loc: null, route: null, cum: [], depart: 0, arrive: 0, seen: now, said: "", saidAt: -1e9, emote: "", emoteAt: -1e9 }; others.set(from, o); }
  o.name = String(p.n ?? o.name).slice(0, 24); o.level = Number(p.l) || 1; o.seen = now;
  // someone claiming an account whose token the API did not vouch for (room.ts, migration 108): shown as such
  if (room?.verifiedOf(from) === false) o.name = `${o.name.slice(0, 24)} (unverified)`;
  const loc = p.loc as number[] | null;
  o.loc = loc && loc.length === 2 ? [Number(loc[0]), Number(loc[1])] : null;
  const r = (p.route as number[] | null) ?? null;
  if (r && r.length >= 4) {
    o.route = r.map(Number); o.depart = now + Number(p.d); o.arrive = now + Number(p.a);
    o.cum = [0]; for (let i = 2; i + 1 < o.route.length; i += 2) o.cum.push(o.cum[o.cum.length - 1]! + Math.hypot(o.route[i]! - o.route[i - 2]!, o.route[i + 1]! - o.route[i - 1]!));
  } else o.route = null;
}
// where another player is now: along their trip by the clock, else where they stand
function atNow(o: Other, now: number): [number, number] | null {
  if (!o.route || now >= o.arrive) return o.route ? [o.route[o.route.length - 2]!, o.route[o.route.length - 1]!] : o.loc;
  const f = Math.max(0, Math.min(1, (now - o.depart) / Math.max(1, o.arrive - o.depart))), total = o.cum[o.cum.length - 1]!, want = f * total;
  let k = 1; while (k < o.cum.length - 1 && o.cum[k]! < want) k++;
  const a = o.cum[k - 1]!, b = o.cum[k]!, t = b > a ? (want - a) / (b - a) : 1, i = (k - 1) * 2;
  return [o.route[i]! + (o.route[i + 2]! - o.route[i]!) * t, o.route[i + 1]! + (o.route[i + 3]! - o.route[i + 1]!) * t];
}

function say(text: string): void {
  const t = text.replace(/\s+/g, " ").trim().slice(0, SAY_MAX);
  if (!t || !room) return;
  const muted = muteLine();
  if (muted) { const input = document.querySelector<HTMLInputElement>("#live-bar input"); if (input) { input.value = ""; input.placeholder = muted; } return; }
  const now = performance.now();
  if (now - lastSaid < SAY_GAP_MS) return;
  lastSaid = now; mySaid = t; mySaidAt = now;
  room.sendReliable("say", { t });
}
function emote(e: string): void {
  if (!room || !EMOTES.includes(e)) return;
  const now = performance.now();
  if (now - lastSaid < 800) return;
  lastSaid = now; myEmote = e; myEmoteAt = now;
  room.sendReliable("emote", { e });
}

let drawn = "";
function draw(): void {
  requestAnimationFrame(draw);
  const layer = document.getElementById("live-layer");
  if (!layer || !hooks) return;
  const now = performance.now();
  if (!room) { if (drawn) { layer.innerHTML = ""; drawn = ""; } return; }
  const v = hooks.view(), canvas = document.getElementById("map");
  const w = canvas?.clientWidth ?? window.innerWidth, h = canvas?.clientHeight ?? window.innerHeight;
  const scale = TILE * 2 ** v.zoom, cx = lonToX(v.lon), cy = latToY(v.lat);
  const at = (lon: number, lat: number): [number, number] => [(lonToX(lon) - cx) * scale + w / 2, (latToY(lat) - cy) * scale + h / 2];
  const party = hooks.partyIds(), marks: string[] = [];
  let inView = 0;
  const bubble = (said: string, saidAt: number, em: string, emAt: number): string =>
    (now - emAt < EMOTE_S * 1000 ? `<em class="lv-emote">${em}</em>` : "") + (now - saidAt < SAY_S * 1000 ? `<q>${esc(said)}</q>` : "");
  for (const o of others.values()) {
    if (now - o.seen > GONE_MS) { others.delete(o.id); continue; }
    const p = atNow(o, now); if (!p) continue;
    const [x, y] = at(p[0], p[1]);
    if (x < -80 || y < -80 || x > w + 80 || y > h + 80) continue;
    inView++;
    const far = v.zoom < 14;   // (zoomed out: just a dot)
    marks.push(`<div class="lv-mark${party.has(o.pid) ? " mate" : ""}${o.route && now < o.arrive ? " moving" : ""}${far ? " far" : ""}" style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)" data-pid="${o.pid}" data-name="${esc(o.name)}">`
      + `${bubble(isMuted(o.pid) ? "" : o.said, isMuted(o.pid) ? -1e9 : o.saidAt, o.emote, o.emoteAt)}<i></i>${far ? "" : `<span>${esc(o.name)}${badgeHtml(roleOfClaim(o.pid, o.name))} <small>${o.level}</small></span>`}</div>`);
  }
  // my own words, over my character
  const mine = hooks.myAt();
  if (mine && (now - mySaidAt < SAY_S * 1000 || now - myEmoteAt < EMOTE_S * 1000)) {
    const [x, y] = at(mine[0], mine[1]);
    marks.push(`<div class="lv-mark me" style="transform:translate(${x.toFixed(1)}px,${(y - 26).toFixed(1)}px)">${bubble(mySaid, mySaidAt, myEmote, myEmoteAt)}</div>`);
  }
  // (positions are rounded to whole pixels in the key so an idle map is not redrawn every frame)
  const html = marks.join("");
  if (html !== drawn) { layer.innerHTML = html; drawn = html; }
  const n = document.getElementById("lb-n"); if (n) { const t = inView ? String(inView) : ""; if (n.textContent !== t) n.textContent = t; }
}
