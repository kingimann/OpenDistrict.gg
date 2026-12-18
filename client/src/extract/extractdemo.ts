// The extraction page (client/extraction.html): the real-time raid scene (extract/game.ts) with the player's own look
// when signed in (GET /api/empire/look). Signed in, the raid is the server's (086) and you loot with the game's own
// inventory (inventory.ts: the same grid, hotbar and drag and drop as on the map); a guest gets the local scene.
import * as Api from "../api.js";
import { reloadIfStale } from "../updater.js";
import { watchUpdates } from "../netupdate.js";
import { rememberBody } from "../loadstage.js";
import { openExtraction } from "./game.js";
import { raidServer } from "./raidserver.js";
import { mockRaidServer } from "./mockserver.js";
import { joinRoom, roomConfigFrom } from "./joinroom.js";
import { Room, roomsAvailable, guestId } from "../room.js";
import { chosenInAddress, showLobby } from "./zombielobby.js";
import { matchmakerUrl } from "./matchmaking.js";
import { gameServerUrl } from "./servernet.js";

async function main(): Promise<void> {
  const step = (t: string, pct: number): void => {
    const s = document.getElementById("bl-step"), p = document.getElementById("bl-pct"), bar = document.getElementById("bl-bar");
    if (s) s.textContent = t; if (p) p.textContent = `${pct}%`; if (bar) bar.style.width = `${Math.max(4, pct)}%`;
  };
  step("Getting ready…", 15);
  let gsUrl: string | null = null;   // (the game server: its matchmaking finds other raiders, matchmaking.ts)
  if (await reloadIfStale()) return;   // (an old copy of the page: get the new one)
  watchUpdates();   // (a newer build while here: in the lobby at once, in the raid when it is safe: game.ts)
  try {
    const r = await fetch("config.json");
    if (r.ok) { const cfg = await r.json() as { gameserver?: string; api?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string }; realtime?: { url: string; key: string } }; roomConfigFrom(cfg); if (cfg.api) Api.setBase(cfg.api); if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key); if (cfg.rpc) Api.setRpc(cfg.rpc); gsUrl = gameServerUrl(cfg); }
  } catch { /* the same site */ }
  step(Api.signedIn() ? "Finding your character…" : "Picking a runner…", 40);
  let look = { body: 0 }, name = "You", level = 1, myId: number | null = null;
  if (Api.signedIn()) {
    const [l, me] = await Promise.allSettled([Api.get<{ look: { body?: number } }>("/api/empire/look"), Api.get<{ id?: number; username: string; level?: number }>("/api/me")]);
    if (l.status === "fulfilled" && l.value.look?.body === 1) look = { body: 1 };
    if (l.status === "fulfilled") rememberBody(look.body);   // (the loading screen shows your body next time)
    if (me.status === "fulfilled") { name = me.value.username; level = me.value.level ?? 1; myId = me.value.id ?? null; }
  }
  // a duel (extraction.html?duel=<code>): a private yard for fighting friends; no raid, nothing at stake
  const duel = new URLSearchParams(location.search).has("duel");
  // exploring a place on the city map (extraction.html?explore=<place id>&kind=&name=&open=): its inside, alone
  const q = new URLSearchParams(location.search), exploreId = Number(q.get("explore") ?? 0);
  // raiding a neighbourhood (extraction.html?district=<zone id>&name=&danger=&solo|party): its streets and buildings
  const districtId = Number(q.get("district") ?? 0);
  const district = districtId ? { id: districtId, name: (q.get("name") ?? "The district").slice(0, 40), danger: Math.max(1, Math.min(3, Number(q.get("danger") ?? 1) || 1)), rarity: (["common", "uncommon", "rare", "legendary"] as const).find((t) => t === q.get("rarity")) ?? "uncommon" } : null;
  const place = exploreId ? { id: exploreId, kind: (q.get("kind") ?? "shop").replace(/[^a-z]/g, ""), name: (q.get("name") ?? "A place").slice(0, 60), open: q.get("open") !== "0" } : null;
  if (!duel && !place && !district && !chosenInAddress()) {
    let mates: Array<{ name: string }> = [];
    if (Api.signedIn()) { try { mates = ((await Api.get<{ party: { members: Array<{ id: number; name: string }> } | null }>("/api/party/status")).party?.members ?? []).filter((m) => m.id !== myId); } catch { /* none */ } }
    const load = document.getElementById("bd-loading");
    if (load) load.hidden = true;
    await showLobby({ name: name === "You" ? "Runner" : name, level, body: look.body, signedIn: Api.signedIn(), party: mates }, "extract", { matchmaker: matchmakerUrl(gsUrl), token: Api.getToken() ?? "" });
    if (load) load.hidden = false;
  }
  const server = duel ? null : Api.signedIn() ? raidServer(name, level) : await mockRaidServer(name, { practice: false, mode: "raid" }).catch(() => null);   // (a guest: the same inventory, kept for the raid only)
  step("Scouting the yard…", 70);
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  // the shared yard (joinroom.ts): other raiders are here too
  const mp = district ? await joinRoom("district", { id: myId, name: name === "You" ? "Runner" : name }) : place ? { room: null, seed: "", party: 0 } : await joinRoom(duel ? "duel" : "yard", { id: myId, name: name === "You" ? (duel ? "Fighter" : "Runner") : name });
  const lobby = (): void => { location.href = new URL("extraction.html", document.baseURI).href; };
  const x = openExtraction(document.body, { look, name, onClose: back, ...(duel || place || district ? {} : { onLobby: lobby }), server, room: mp.room, roomSeed: mp.seed, party: mp.party, map: new URLSearchParams(location.search).get("map") === "farm" ? "farm" : "yard", ...(place ? { place } : {}), ...(district ? { district } : {}), ...(duel ? { mode: "duel" as const } : {}) });
  await x.ready;
  // counted in the zone on the city map (raidzones.ts: "N inside"), whether solo or with a party
  if (district && roomsAvailable()) new Room(`zc-${district.id}`, { id: myId ? `p${myId}` : guestId(), name });
  step("Go!", 100);
  const el = document.getElementById("bd-loading");
  if (el) { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }
}
void main();
