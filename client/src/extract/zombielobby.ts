// Zombie mode's lobby (owner: "I want zombie mode to be all in one. Allow them to choose which etc", then "make the
// lobby call of duty style"): one entry in the game menu, then a full-screen menu before the waves start, over the
// chosen map: big menu rows on the left (the map, the mode: a survival run or practice with everything unlocked, and
// who you play with: alone, your party, or a private room with a link to share), your character and squad on the
// right, START MATCH at the bottom (Enter starts, Esc goes back). The choice goes into the page's address (map, test,
// solo, room), which the rest of the page reads (zombiesdemo.ts, joinroom.ts), so "play again" and a shared link start
// the same game. The last choice is remembered on this device; the best wave is kept per map.
// Extraction has the same lobby (owner: "combine the extraction", "like zombie mode"): the map, then who you raid with
// (alone, your party, the open yard with whoever is there, or a private match), its ways out and clock in place of a
// best wave; extraction.html and joinroom.ts read the same address (map, solo, party, open, room).
// Find match (both modes, when the page has a game server): matchmaking.ts finds other players, then the address gets
// their shared room (room=<id>&mm=1), so the zombie match on the server, or the extraction yard, is the same for all.
import { loadWardrobe, drawPerson } from "../npclooks.js";
import { findMatch, matchCounts } from "./matchmaking.js";
export type LobbyKind = "zombies" | "extract";
export interface LobbyChoice { map: "yard" | "farm" | "arena"; practice: boolean; play: "solo" | "party" | "room" | "open" | "match"; room: string }
/** Find match (matchmaking.ts): the game server's matchmaking address and the session token; without them, no Find match. */
export interface LobbyOptions { matchmaker?: string | null; token?: string }
export interface LobbyPlayer { name: string; level: number; body: number; signedIn: boolean; party: Array<{ name: string }> }

const MAPS: Array<{ id: LobbyChoice["map"]; name: string; tag: string; about: string; intel: string[]; raid: string[]; exits: string; pic: string }> = [
  { id: "yard", name: "The Yard", tag: "Industrial · Night", about: "A container yard after dark. Warehouses, a fuel forecourt and a car park, with narrow aisles to hold.",
    intel: ["Supply truck by the crossroads", "Tight aisles between containers", "Walk-in warehouse, workshop, office"],
    raid: ["Ways out: the north gate, a hole in the fence, the rail tunnel", "Walk-in warehouse, workshop, office, containers", "Cars to search in the car park"], exits: "3 ways out", pic: "art/maps/yard.webp" },
  { id: "farm", name: "The Countryside", tag: "Rural · Dusk", about: "A farm at dusk. A barn and farmhouse, a forest, a lake, and a river with two bridges to choke.",
    intel: ["Supply truck in the meadow", "Two bridges: the only ways across the river", "Walk-in barn, garage, farmhouse"],
    raid: ["Ways out: the jetty, the north track, the east track", "Walk-in barn, garage, farmhouse, shed, containers", "Two bridges over the river"], exits: "3 ways out", pic: "art/maps/farm.webp" },
  { id: "arena", name: "The Arena", tag: "Open ground · Floodlit", about: "Flat concrete inside a low wall, floodlit, with the supply truck in the middle. Nowhere to hide: they come from every side.",
    intel: ["Supply truck in the middle", "Nothing to hide behind", "Zombies from every side"], raid: [], exits: "zombie mode only", pic: "art/maps/arena.webp" },
];
const keyOf = (kind: LobbyKind): string => (kind === "extract" ? "openwar.extract.lobby" : "openwar.zombies.lobby");
const bestOn = (map: string): number => { try { return Number(localStorage.getItem(map === "farm" ? "openwar.zombies.best.farm" : map === "arena" ? "openwar.zombies.best.arena" : "openwar.zombies.best") ?? 0) || 0; } catch { return 0; } };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newCode = (): string => Math.random().toString(36).slice(2, 8);

// Whether the address already says what to play (a shared link, "play again"): then there is no lobby.
export function chosenInAddress(): boolean {
  const q = new URLSearchParams(location.search);
  return q.has("map") || q.has("room") || q.has("test") || q.has("solo") || q.has("party") || q.has("open");
}

// Shows the lobby and resolves with the choice (also written into the address).
export function showLobby(me: LobbyPlayer, kind: LobbyKind = "zombies", opt: LobbyOptions = {}): Promise<LobbyChoice> {
  const X = kind === "extract", KEY = keyOf(kind);
  const canMatch = !!opt.matchmaker && !!opt.token && me.signedIn, cap = X ? 6 : 4;
  let counts = "", busy = false;
  lobbyStyles();
  let saved: Partial<LobbyChoice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LobbyChoice>; } catch { /* none */ }
  const party = me.party.length;
  const c: LobbyChoice = { map: saved.map === "farm" ? "farm" : saved.map === "arena" && kind !== "extract" ? "arena" : "yard", practice: !!saved.practice, play: saved.play === "room" ? "room" : saved.play === "open" && X ? "open" : saved.play === "match" && canMatch ? "match" : party ? "party" : "solo", room: newCode() };
  const el = document.createElement("div");
  el.className = "zl";
  document.body.append(el);
  const link = (): string => { const u = new URL(location.href); u.search = `?map=${c.map}&room=${c.room}`; return u.href; };
  const row = (attr: string, on: boolean, title: string, sub: string, disabled = false): string =>
    `<button type="button" class="zl-item${on ? " on" : ""}" ${attr} ${disabled ? "disabled" : ""}><b>${title}</b><small>${sub}</small></button>`;
  const render = (): void => {
    const m = MAPS.find((x) => x.id === c.map)!;
    // the squad: you, your party (or whoever takes the link), empty slots up to four
    const mates = c.play === "party" ? me.party.slice(0, 3).map((p) => p.name) : [];
    const slots = [`<li class="me"><i>${me.level}</i><b>${esc(me.name)}</b><em>Ready</em></li>`,
      ...mates.map((n) => `<li><i>·</i><b>${esc(n)}</b><em>In party</em></li>`),
      ...Array.from({ length: c.play === "solo" ? 0 : 3 - mates.length }, () => `<li class="open"><i>+</i><b>${c.play === "room" ? "Invite with the link" : c.play === "open" ? "Whoever is in the yard" : c.play === "match" ? "Found by matchmaking" : "Open slot"}</b><em></em></li>`)];
    el.innerHTML = `<div class="zl-bg" style="background-image:url('${m.pic}')"></div><div class="zl-shade"></div>
      <div class="zl-card">
        <header class="zl-top">
          <div class="zl-brand"><small>OpenDistrict</small><h1>${X ? "Extraction" : "Zombies"}</h1></div>
          <nav class="zl-tabs"><span class="on">Play</span><span>${X ? "Raid" : c.practice ? "Practice" : "Survival"}</span></nav>
          <div class="zl-player"><div><b>${esc(me.name)}</b><small>${me.signedIn ? `Level ${me.level}` : "Guest"}</small></div><i>${me.level}</i></div>
          <a class="zl-x" href="./" aria-label="Back to the city">✕</a>
        </header>
        <section class="zl-menu">
          <h2>Map</h2>
          ${MAPS.filter((x) => !X || x.id !== "arena").map((x) => row(`data-map="${x.id}"`, c.map === x.id, x.name, X ? `${x.tag} · ${x.exits}` : `${x.tag} · Best wave ${bestOn(x.id)}`)).join("")}
          ${X ? "" : `<h2>Mode</h2>
          ${row('data-practice="0"', !c.practice, "Survival", me.signedIn ? "Your own inventory · kills pay real cash" : "Earn as you go · sign in to keep it")}
          ${row('data-practice="1"', c.practice, "Practice", "Everything unlocked · zombies on demand · nothing kept")}`}
          <h2>Squad</h2>
          ${canMatch ? row('data-play="match"', c.play === "match", "Find match", `Matched with other players · up to ${cap}${counts ? ` · ${counts}` : ""}`, !X && c.practice) : ""}
          ${row('data-play="solo"', c.play === "solo", "Solo", X ? "A yard to yourself" : "Just you")}
          ${row('data-play="party"', c.play === "party", "Party", party ? `${party} in your party` : "You are not in a party", !party)}
          ${X ? row('data-play="open"', c.play === "open", "Open yard", "Raid with whoever is there (up to 8)") : ""}
          ${row('data-play="room"', c.play === "room", "Private match", "Friends join with a link")}
          ${c.play === "room" ? `<div class="zl-link"><input readonly value="${esc(link())}" aria-label="Invite link"><button type="button" data-copy>Copy</button></div>` : ""}
        </section>
        <section class="zl-side">
          <div class="zl-map"><small>${m.tag}</small><h3>${m.name}</h3><p>${m.about}</p>
            <ul>${(X ? m.raid : m.intel).map((t) => `<li>${t}</li>`).join("")}</ul>
            <div class="zl-stat">${X ? "<span>Clock</span><b>6:00</b>" : `<span>Best wave</span><b>${bestOn(m.id)}</b>`}</div></div>
          <div class="zl-squad"><canvas class="zl-me" width="160" height="320" aria-hidden="true"></canvas><ol>${slots.join("")}</ol></div>
        </section>
        <footer class="zl-foot"><span><kbd>Esc</kbd> Back</span><span><kbd>Enter</kbd> Start</span>
          <button type="button" class="zl-go" data-go>${c.play === "match" ? "Find match" : X ? "Start raid" : "Start match"}</button></footer>
      </div>`;
    // you, on the wardrobe's live rig (the OD Wardrobe pack): standing, facing you, once it is in
    const cv = document.querySelector<HTMLCanvasElement>(".zl-me");
    if (cv) void loadWardrobe().then((w) => { if (!w || !cv.isConnected) return; const g = cv.getContext("2d")!; g.clearRect(0, 0, 160, 320); drawPerson(g, w.basics(me.body === 1 ? 1 : 0), "stand", 0, 0, 80, 306, 280); });
  };
  render();
  return new Promise((done) => {
    const start = (): void => {
      try { localStorage.setItem(KEY, JSON.stringify({ map: c.map, practice: c.practice, play: c.play })); } catch { /* not kept */ }
      // Find match: the queue and the match lobby over this one; then everyone found plays in the same private room
      if (c.play === "match" && canMatch) {
        if (busy) return;
        busy = true;
        void findMatch(opt.matchmaker!, { token: opt.token!, mode: X ? "extract" : "waves", map: c.map, party: party ? 1 : 0, partySize: party + 1, mapName: MAPS.find((x) => x.id === c.map)!.name })
          .then((room) => { busy = false; if (room) { c.room = room; go(); } });
        return;
      }
      go();
    };
    const go = (): void => {
      const q = new URLSearchParams();
      q.set("map", c.map);
      if (c.practice && !X) q.set("test", "1");
      if (c.play === "solo") q.set("solo", "1");
      if (c.play === "party") q.set("party", "1");
      if (c.play === "open") q.set("open", "1");
      if (c.play === "room" || c.play === "match") q.set("room", c.room);
      if (c.play === "match") q.set("mm", "1");
      history.replaceState(null, "", `${location.pathname}?${q}`);
      removeEventListener("keydown", key);
      clearInterval(countTimer);
      el.remove();
      done(c);
    };
    // the live counts on Find match ("3 searching · 12 playing"), every few seconds while the lobby is open
    const count = async (): Promise<void> => {
      if (!canMatch) return;
      const n = await matchCounts(opt.matchmaker!);
      if (!n) return;
      const m = X ? n.extract : n.waves, searching = m.searching + m.lobby;
      const playing = (X ? n.extract.playing : n.waves.playing) ?? 0;   // (raiders in raid matches on the game server, 103)
      const next = [searching ? `${searching} searching` : "", playing ? `${playing} playing` : ""].filter(Boolean).join(" · ");
      if (next !== counts) { counts = next; if (!busy && el.isConnected) render(); }
    };
    void count();
    const countTimer = window.setInterval(() => { void count(); }, 5000);
    const key = (e: KeyboardEvent): void => {
      if (busy) return;
      if (e.key === "Enter") { e.preventDefault(); start(); } else if (e.key === "Escape") location.href = new URL("./", document.baseURI).href;
    };
    addEventListener("keydown", key);
    el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const m = t.closest<HTMLElement>("[data-map]")?.dataset.map, pr = t.closest<HTMLElement>("[data-practice]")?.dataset.practice, pl = t.closest<HTMLElement>("[data-play]")?.dataset.play;
      if (m) c.map = m === "farm" ? "farm" : m === "arena" && !X ? "arena" : "yard";
      if (pr) { c.practice = pr === "1"; if (c.practice && c.play === "match") c.play = party ? "party" : "solo"; }   // (practice is played alone or with friends, never matched)
      if (pl && !(pl === "party" && !party) && !(pl === "match" && (!canMatch || (!X && c.practice)))) c.play = pl as LobbyChoice["play"];
      if (t.closest("[data-copy]")) { void navigator.clipboard?.writeText(link()).catch(() => undefined); const b = t.closest("button")!; b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); return; }
      if (t.closest("[data-go]")) { start(); return; }
      if (m || pr || pl) render();
    });
  });
}

// The lobby's look (zombie mode and extraction share it): put into the page once, with the lobby's own code.
let styled = false;
function lobbyStyles(): void {
  if (styled) return;
  styled = true;
  const el = document.createElement("style");
  el.textContent = `/* the lobby (extract/zombielobby.ts), a shooter's front end: the map full screen behind, menu rows on the left, the
   map's intel and your squad on the right, START MATCH bottom right */
.zl { position: fixed; inset: 0; z-index: 110; overflow: auto; color: #f4f1ea; background: #07080a;
  font: 14px/1.35 "Arial Narrow", "Roboto Condensed", "Helvetica Neue", system-ui, sans-serif; font-stretch: condensed; }
.zl-bg { position: fixed; inset: -20px; background: center / cover no-repeat; filter: blur(6px) saturate(1.1) brightness(.55); transform: scale(1.04); }
.zl-shade { position: fixed; inset: 0; background: linear-gradient(90deg, rgba(4,5,7,.94) 0%, rgba(4,5,7,.78) 34%, rgba(4,5,7,.25) 62%, rgba(4,5,7,.7) 100%),
  linear-gradient(0deg, rgba(4,5,7,.9), transparent 30%), repeating-linear-gradient(0deg, rgba(255,255,255,.025) 0 1px, transparent 1px 3px); }
.zl-card { position: relative; min-height: 100%; box-sizing: border-box; padding: 16px 40px 16px; display: grid; gap: 12px 40px;
  grid-template: "top top" auto "menu side" 1fr "foot foot" auto / minmax(300px, 420px) 1fr; }
.zl button { font: inherit; color: inherit; cursor: pointer; }
.zl h1, .zl h2, .zl h3 { font-family: "Arial Narrow", "Roboto Condensed", "Helvetica Neue", system-ui, sans-serif !important; font-stretch: condensed; }
.zl-top { grid-area: top; display: flex; align-items: center; gap: 28px; border-bottom: 1px solid rgba(255,255,255,.12); padding-bottom: 14px; }
.zl-brand small { display: block; font-size: 11px; letter-spacing: .4em; text-transform: uppercase; color: #ffb400; }
.zl-brand h1 { margin: 0; font-size: 46px; line-height: .9; font-weight: 900; text-transform: uppercase; letter-spacing: .02em; font-style: italic; }
.zl-tabs { display: flex; gap: 22px; text-transform: uppercase; letter-spacing: .14em; font-weight: 700; color: #8f8c86; align-self: flex-end; }
.zl-tabs .on { color: #fff; box-shadow: inset 0 -3px #ffb400; padding-bottom: 6px; }
.zl-player { margin-left: auto; display: flex; align-items: center; gap: 10px; text-align: right; }
.zl-player b { display: block; font-size: 16px; text-transform: uppercase; letter-spacing: .06em; } .zl-player small { color: #ffb400; letter-spacing: .1em; text-transform: uppercase; font-size: 11px; }
.zl-player i, .zl-squad li i { font-style: normal; display: grid; place-items: center; width: 34px; height: 34px; font-weight: 900; color: #111; background: linear-gradient(135deg, #ffd45e, #ff9d00); clip-path: polygon(50% 0, 100% 25%, 100% 75%, 50% 100%, 0 75%, 0 25%); }
.zl-x { color: #bbb; text-decoration: none; font-size: 20px; padding: 4px 6px; }
.zl-menu { grid-area: menu; display: grid; align-content: start; gap: 4px; }
.zl-menu h2 { margin: 10px 0 3px; font-size: 11px; letter-spacing: .38em; text-transform: uppercase; color: #ffb400; font-weight: 700; }
.zl-menu h2:first-child { margin-top: 0; }
.zl-item { display: grid; text-align: left; padding: 6px 14px 6px 18px; border: 0; position: relative; background: linear-gradient(90deg, rgba(255,255,255,.06), rgba(255,255,255,0)); transition: background .15s, transform .15s; }
.zl-item b { font-size: 22px; line-height: 1.05; font-weight: 800; text-transform: uppercase; letter-spacing: .03em; }
.zl-item small { color: #a7a39b; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; }
.zl-item::before { content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 4px; background: transparent; }
.zl-item:hover:not(:disabled) { background: linear-gradient(90deg, rgba(255,255,255,.16), rgba(255,255,255,0)); transform: translateX(4px); }
.zl-item.on { background: linear-gradient(90deg, rgba(255,180,0,.32), rgba(255,180,0,0) 85%); }
.zl-item.on::before { background: #ffb400; box-shadow: 0 0 14px #ffb400; }
.zl-item.on b { color: #fff; }
.zl-item:disabled { opacity: .35; cursor: default; }
.zl-link { display: flex; gap: 6px; margin: 4px 0 0 18px; }
.zl-link input { flex: 1; min-width: 0; background: rgba(0,0,0,.6); color: #ddd; border: 1px solid rgba(255,255,255,.2); padding: 8px 10px; font: 12px ui-monospace, monospace; }
.zl-link button { border: 1px solid #ffb400; background: transparent; padding: 0 14px; text-transform: uppercase; font-weight: 700; letter-spacing: .1em; }
.zl-side { grid-area: side; display: grid; grid-template-columns: 1fr auto; gap: 24px; align-items: end; }
.zl-map { align-self: start; max-width: 460px; justify-self: end; text-align: right; }
.zl-map small { color: #ffb400; letter-spacing: .3em; text-transform: uppercase; font-size: 11px; font-weight: 700; }
.zl-map h3 { margin: 2px 0 6px; font-size: clamp(38px, 5vw, 64px); line-height: .9; font-weight: 900; text-transform: uppercase; font-style: italic; text-shadow: 0 4px 24px rgba(0,0,0,.6); }
.zl-map p { margin: 0 0 10px; color: #d6d2ca; font-size: 15px; }
.zl-map ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; color: #bdb8ae; text-transform: uppercase; letter-spacing: .06em; font-size: 12px; }
.zl-map ul li::after { content: " ◆"; color: #ffb400; font-size: 9px; }
.zl-stat { display: inline-grid; margin-top: 14px; padding: 8px 14px; background: rgba(0,0,0,.5); border-right: 3px solid #ffb400; }
.zl-stat span { font-size: 11px; letter-spacing: .3em; text-transform: uppercase; color: #a7a39b; } .zl-stat b { font-size: 34px; line-height: 1; font-weight: 900; }
.zl-squad { grid-column: 1 / -1; display: flex; align-items: flex-end; justify-content: flex-end; gap: 18px; }
.zl-squad img { height: min(32vh, 280px); width: auto; filter: drop-shadow(0 18px 24px rgba(0,0,0,.7)); }
.zl-squad ol { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; min-width: 240px; }
.zl-squad li { display: grid; grid-template-columns: 34px 1fr auto; align-items: center; gap: 10px; padding: 6px 12px 6px 8px; background: rgba(0,0,0,.55); border-left: 3px solid rgba(255,255,255,.2); }
.zl-squad li.me { border-left-color: #ffb400; }
.zl-squad li b { text-transform: uppercase; letter-spacing: .06em; } .zl-squad li em { font-style: normal; font-size: 11px; color: #7ddc6a; text-transform: uppercase; letter-spacing: .12em; }
.zl-squad li.open { opacity: .55; } .zl-squad li.open i { background: rgba(255,255,255,.15); color: #ddd; }
.zl-foot { grid-area: foot; position: sticky; bottom: 0; z-index: 2; background: linear-gradient(0deg, rgba(4,5,7,.95) 60%, transparent); display: flex; align-items: center; gap: 22px; color: #a7a39b; text-transform: uppercase; letter-spacing: .12em; font-size: 12px; border-top: 1px solid rgba(255,255,255,.12); padding-top: 14px; }
.zl-foot kbd { display: inline-block; min-width: 18px; padding: 2px 6px; margin-right: 6px; border: 1px solid rgba(255,255,255,.35); border-radius: 3px; color: #fff; font: 700 11px system-ui, sans-serif; }
.zl-go { margin-left: auto; padding: 12px 54px; border: 0; background: #ffb400; color: #111 !important; font-size: 22px !important; font-weight: 900 !important; text-transform: uppercase; letter-spacing: .08em; font-style: italic;
  clip-path: polygon(14px 0, 100% 0, calc(100% - 14px) 100%, 0 100%); box-shadow: 0 0 30px rgba(255,180,0,.35); transition: filter .15s, transform .15s; }
.zl-go:hover { filter: brightness(1.12); transform: translateY(-1px); }
@media (max-width: 760px) {
  .zl-card { padding: 14px 14px 18px; grid-template: "top" auto "menu" auto "side" auto "foot" auto / 1fr; gap: 14px; }
  .zl-brand h1 { font-size: 34px; } .zl-tabs { display: none; } .zl-player div { display: none; }
  .zl-item b { font-size: 20px; } .zl-map { justify-self: start; text-align: left; } .zl-map h3 { font-size: 38px; }
  .zl-side { grid-template-columns: 1fr; } .zl-squad { justify-content: flex-start; } .zl-squad img { height: 150px; }
  .zl-foot span { display: none; } .zl-go { width: 100%; margin: 0; }
  .zl-shade { background: linear-gradient(0deg, rgba(4,5,7,.92), rgba(4,5,7,.7)); }
}

/* Glass (owner: "apply that to the other menus"): the lobby's layout kept, its panels frosted, a teal accent */
.zl { font-family: "Inter", "Segoe UI", system-ui, sans-serif; font-stretch: normal; }
.zl h1, .zl h2, .zl h3 { font-family: "Inter", "Segoe UI", system-ui, sans-serif !important; font-stretch: normal; }
.zl-shade { background: linear-gradient(90deg, rgba(8,12,18,.7) 0%, rgba(8,12,18,.45) 40%, rgba(8,12,18,.15) 65%, rgba(8,12,18,.5) 100%), linear-gradient(0deg, rgba(8,12,18,.7), transparent 35%); }
.zl-bg { filter: blur(10px) saturate(1.2) brightness(.7); animation: none; }   /* (owner: "the main menu for zombies camera shakes": the picture stands still) */
.zl-brand small, .zl-menu h2, .zl-map small, .zl-player small { color: #9fe7e0; }
.zl-brand h1, .zl-map h3 { font-style: normal; font-weight: 800; letter-spacing: -0.02em; }
.zl-tabs .on { box-shadow: inset 0 -3px #4fd1c5; }
.zl-top, .zl-foot { border-color: rgba(255,255,255,.14); }
.zl-item { border-radius: 16px; margin-bottom: 2px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.1); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
.zl-item b { font-size: 19px; font-weight: 700; letter-spacing: -0.01em; text-transform: none; }
.zl-item small { text-transform: none; letter-spacing: 0; font-size: 12.5px; }
.zl-item::before { display: none; }
.zl-item:hover:not(:disabled) { background: rgba(255,255,255,.12); transform: none; }
.zl-item.on { background: rgba(79,209,197,.2); border-color: rgba(79,209,197,.7); box-shadow: 0 0 0 1px rgba(79,209,197,.35) inset; }
.zl-player i, .zl-squad li i { background: linear-gradient(135deg, #7fe3da, #4fd1c5); color: #052a26; clip-path: none; border-radius: 50%; }
.zl-map ul li::after { color: #4fd1c5; }
.zl-map ul { text-transform: none; letter-spacing: 0; font-size: 13px; }
.zl-stat { border-right: 0; border-radius: 14px; background: rgba(24,30,40,.55); border: 1px solid rgba(255,255,255,.16); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
.zl-squad li { border-left: 0; border-radius: 14px; background: rgba(24,30,40,.55); border: 1px solid rgba(255,255,255,.12); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); }
.zl-squad li.me { border-color: rgba(79,209,197,.7); }
.zl-squad li b { text-transform: none; letter-spacing: 0; }
.zl-link input { border-radius: 999px; background: rgba(0,0,0,.35); }
.zl-link button { border-radius: 999px; border-color: #4fd1c5; }
.zl-foot { background: linear-gradient(0deg, rgba(8,12,18,.85) 60%, transparent); }
.zl-foot kbd { border-radius: 6px; }
.zl-go { background: #4fd1c5; color: #052a26 !important; clip-path: none; border-radius: 999px; font-style: normal; letter-spacing: .02em; text-transform: none; font-weight: 800 !important; box-shadow: 0 10px 30px rgba(79,209,197,.35); }
`;
  document.head.append(el);
}
