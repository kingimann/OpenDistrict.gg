// Zombie mode's lobby (owner: "I want zombie mode to be all in one. Allow them to choose which etc", then "make the
// lobby call of duty style"): one entry in the game menu, then a full-screen menu before the waves start, over the
// chosen map: big menu rows on the left (the map, the mode: a survival run or practice with everything unlocked, and
// who you play with: alone, your party, or a private room with a link to share), your character and squad on the
// right, START MATCH at the bottom (Enter starts, Esc goes back). The choice goes into the page's address (map, test,
// solo, room), which the rest of the page reads (zombiesdemo.ts, joinroom.ts), so "play again" and a shared link start
// the same game. The last choice is remembered on this device; the best wave is kept per map.
export interface LobbyChoice { map: "yard" | "farm"; practice: boolean; play: "solo" | "party" | "room"; room: string }
export interface LobbyPlayer { name: string; level: number; body: number; signedIn: boolean; party: Array<{ name: string }> }

const MAPS: Array<{ id: LobbyChoice["map"]; name: string; tag: string; about: string; intel: string[]; pic: string }> = [
  { id: "yard", name: "The Yard", tag: "Industrial · Night", about: "A container yard after dark. Warehouses, a fuel forecourt and a car park, with narrow aisles to hold.",
    intel: ["Supply truck by the crossroads", "Tight aisles between containers", "Walk-in warehouse, workshop, office"], pic: "art/maps/yard.webp" },
  { id: "farm", name: "The Countryside", tag: "Rural · Dusk", about: "A farm at dusk. A barn and farmhouse, a forest, a lake, and a river with two bridges to choke.",
    intel: ["Supply truck in the meadow", "Two bridges: the only ways across the river", "Walk-in barn, garage, farmhouse"], pic: "art/maps/farm.webp" },
];
const KEY = "openwar.zombies.lobby";
const bestOn = (map: string): number => { try { return Number(localStorage.getItem(map === "farm" ? "openwar.zombies.best.farm" : "openwar.zombies.best") ?? 0) || 0; } catch { return 0; } };
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const newCode = (): string => Math.random().toString(36).slice(2, 8);

// Whether the address already says what to play (a shared link, "play again"): then there is no lobby.
export function chosenInAddress(): boolean {
  const q = new URLSearchParams(location.search);
  return q.has("map") || q.has("room") || q.has("test") || q.has("solo");
}

// Shows the lobby and resolves with the choice (also written into the address).
export function showLobby(me: LobbyPlayer): Promise<LobbyChoice> {
  let saved: Partial<LobbyChoice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LobbyChoice>; } catch { /* none */ }
  const party = me.party.length;
  const c: LobbyChoice = { map: saved.map === "farm" ? "farm" : "yard", practice: !!saved.practice, play: saved.play === "room" ? "room" : party ? "party" : "solo", room: newCode() };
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
      ...Array.from({ length: c.play === "solo" ? 0 : 3 - mates.length }, () => `<li class="open"><i>+</i><b>${c.play === "room" ? "Invite with the link" : "Open slot"}</b><em></em></li>`)];
    el.innerHTML = `<div class="zl-bg" style="background-image:url('${m.pic}')"></div><div class="zl-shade"></div>
      <div class="zl-card">
        <header class="zl-top">
          <div class="zl-brand"><small>OpenDistrict</small><h1>Zombies</h1></div>
          <nav class="zl-tabs"><span class="on">Play</span><span>${c.practice ? "Practice" : "Survival"}</span></nav>
          <div class="zl-player"><div><b>${esc(me.name)}</b><small>${me.signedIn ? `Level ${me.level}` : "Guest"}</small></div><i>${me.level}</i></div>
          <a class="zl-x" href="./" aria-label="Back to the city">✕</a>
        </header>
        <section class="zl-menu">
          <h2>Map</h2>
          ${MAPS.map((x) => row(`data-map="${x.id}"`, c.map === x.id, x.name, `${x.tag} · Best wave ${bestOn(x.id)}`)).join("")}
          <h2>Mode</h2>
          ${row('data-practice="0"', !c.practice, "Survival", me.signedIn ? "Your own inventory · kills pay real cash" : "Earn as you go · sign in to keep it")}
          ${row('data-practice="1"', c.practice, "Practice", "Everything unlocked · zombies on demand · nothing kept")}
          <h2>Squad</h2>
          ${row('data-play="solo"', c.play === "solo", "Solo", "Just you")}
          ${row('data-play="party"', c.play === "party", "Party", party ? `${party} in your party` : "You are not in a party", !party)}
          ${row('data-play="room"', c.play === "room", "Private match", "Friends join with a link")}
          ${c.play === "room" ? `<div class="zl-link"><input readonly value="${esc(link())}" aria-label="Invite link"><button type="button" data-copy>Copy</button></div>` : ""}
        </section>
        <section class="zl-side">
          <div class="zl-map"><small>${m.tag}</small><h3>${m.name}</h3><p>${m.about}</p>
            <ul>${m.intel.map((t) => `<li>${t}</li>`).join("")}</ul>
            <div class="zl-stat"><span>Best wave</span><b>${bestOn(m.id)}</b></div></div>
          <div class="zl-squad"><img src="art/people/${me.body === 1 ? "female" : "male"}-front.webp" alt="" width="160" height="320"><ol>${slots.join("")}</ol></div>
        </section>
        <footer class="zl-foot"><span><kbd>Esc</kbd> Back</span><span><kbd>Enter</kbd> Start</span>
          <button type="button" class="zl-go" data-go>Start match</button></footer>
      </div>`;
  };
  render();
  return new Promise((done) => {
    const start = (): void => {
      try { localStorage.setItem(KEY, JSON.stringify({ map: c.map, practice: c.practice, play: c.play })); } catch { /* not kept */ }
      const q = new URLSearchParams();
      q.set("map", c.map);
      if (c.practice) q.set("test", "1");
      if (c.play === "solo") q.set("solo", "1");
      if (c.play === "room") q.set("room", c.room);
      history.replaceState(null, "", `${location.pathname}?${q}`);
      removeEventListener("keydown", key);
      el.remove();
      done(c);
    };
    const key = (e: KeyboardEvent): void => {
      if (e.key === "Enter") { e.preventDefault(); start(); } else if (e.key === "Escape") location.href = new URL("./", document.baseURI).href;
    };
    addEventListener("keydown", key);
    el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const m = t.closest<HTMLElement>("[data-map]")?.dataset.map, pr = t.closest<HTMLElement>("[data-practice]")?.dataset.practice, pl = t.closest<HTMLElement>("[data-play]")?.dataset.play;
      if (m) c.map = m === "farm" ? "farm" : "yard";
      if (pr) c.practice = pr === "1";
      if (pl && !(pl === "party" && !party)) c.play = pl as LobbyChoice["play"];
      if (t.closest("[data-copy]")) { void navigator.clipboard?.writeText(link()).catch(() => undefined); const b = t.closest("button")!; b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); return; }
      if (t.closest("[data-go]")) { start(); return; }
      if (m || pr || pl) render();
    });
  });
}
