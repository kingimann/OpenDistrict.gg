// Zombie mode's lobby (owner: "I want zombie mode to be all in one. Allow them to choose which etc"): one entry in the
// game menu, then a choice before the waves start: the map (the yard or the countryside), the mode (a survival run,
// or practice: everything unlocked, zombies when you ask) and who you play with (alone, your party, or a private room
// with a link to share). The choice goes into the page's address (map, test, solo, room), which the rest of the page
// reads (zombiesdemo.ts, joinroom.ts), so "play again" and a shared link start the same game. The last choice is
// remembered on this device; the best wave is kept per map.
export interface LobbyChoice { map: "yard" | "farm"; practice: boolean; play: "solo" | "party" | "room"; room: string }

const MAPS: Array<{ id: LobbyChoice["map"]; name: string; about: string; pic: string }> = [
  { id: "yard", name: "The yard", about: "A container yard at night: warehouses, a fuel forecourt, a car park, narrow aisles to hold.", pic: "art/maps/yard.webp" },
  { id: "farm", name: "The countryside", about: "A farm at dusk: a barn and farmhouse, a forest, a lake and a river with two bridges to choke.", pic: "art/maps/farm.webp" },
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

// Shows the lobby and resolves with the choice (also written into the address). party: your party's size, or 0.
export function showLobby(party: number, signedIn: boolean): Promise<LobbyChoice> {
  let saved: Partial<LobbyChoice> = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<LobbyChoice>; } catch { /* none */ }
  const c: LobbyChoice = { map: saved.map === "farm" ? "farm" : "yard", practice: !!saved.practice, play: saved.play === "room" ? "room" : saved.play === "party" && party ? "party" : party ? "party" : "solo", room: newCode() };
  const el = document.createElement("div");
  el.className = "zl";
  document.body.append(el);
  const link = (): string => { const u = new URL(location.href); u.search = `?map=${c.map}&room=${c.room}`; return u.href; };
  const render = (): void => {
    el.innerHTML = `<div class="zl-card">
      <header><span class="zl-icon">🧟</span><div><h1>Zombie mode</h1><p>Endless waves: kill for cash, buy weapons at the supply truck, build barricades.</p></div>
        <a class="zl-x" href="./" aria-label="Back to the city">×</a></header>
      <h2>Map</h2>
      <div class="zl-maps">${MAPS.map((m) => `<button type="button" class="zl-map${c.map === m.id ? " on" : ""}" data-map="${m.id}">
        <img src="${m.pic}" alt="" width="240" height="154"><b>${m.name}</b><small>${m.about}</small><em>Best: wave ${bestOn(m.id)}</em></button>`).join("")}</div>
      <h2>Mode</h2>
      <div class="zl-row">
        <button type="button" class="zl-opt${!c.practice ? " on" : ""}" data-practice="0"><b>Survival</b><small>${signedIn ? "Your own inventory; kills pay real cash" : "Earn cash as you go (sign in to keep what you earn)"}</small></button>
        <button type="button" class="zl-opt${c.practice ? " on" : ""}" data-practice="1"><b>Practice</b><small>Everything unlocked; zombies when you ask; nothing kept</small></button>
      </div>
      <h2>Play</h2>
      <div class="zl-row">
        <button type="button" class="zl-opt${c.play === "solo" ? " on" : ""}" data-play="solo"><b>Solo</b><small>Just you</small></button>
        <button type="button" class="zl-opt${c.play === "party" ? " on" : ""}" data-play="party" ${party ? "" : "disabled"}><b>With my party</b><small>${party ? `${party} in your party: whoever comes in joins you` : "You are not in a party"}</small></button>
        <button type="button" class="zl-opt${c.play === "room" ? " on" : ""}" data-play="room"><b>Private room</b><small>Send friends a link</small></button>
      </div>
      ${c.play === "room" ? `<div class="zl-link"><input readonly value="${esc(link())}" aria-label="Invite link"><button type="button" data-copy>Copy link</button></div>` : ""}
      <button type="button" class="zl-go" data-go>Start</button>
    </div>`;
  };
  render();
  return new Promise((done) => {
    el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      const m = t.closest<HTMLElement>("[data-map]")?.dataset.map, pr = t.closest<HTMLElement>("[data-practice]")?.dataset.practice, pl = t.closest<HTMLElement>("[data-play]")?.dataset.play;
      if (m) c.map = m === "farm" ? "farm" : "yard";
      if (pr) c.practice = pr === "1";
      if (pl && !(pl === "party" && !party)) c.play = pl as LobbyChoice["play"];
      if (t.closest("[data-copy]")) { void navigator.clipboard?.writeText(link()).catch(() => undefined); const b = t.closest("button")!; b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy link"; }, 1500); return; }
      if (t.closest("[data-go]")) {
        try { localStorage.setItem(KEY, JSON.stringify({ map: c.map, practice: c.practice, play: c.play })); } catch { /* not kept */ }
        const q = new URLSearchParams();
        q.set("map", c.map);
        if (c.practice) q.set("test", "1");
        if (c.play === "solo") q.set("solo", "1");
        if (c.play === "room") q.set("room", c.room);
        history.replaceState(null, "", `${location.pathname}?${q}`);
        el.remove();
        done(c);
        return;
      }
      if (m || pr || pl) render();
    });
  });
}
