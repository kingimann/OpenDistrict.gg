// The extraction page (client/extraction.html): the real-time raid scene (extract/game.ts) with the player's own look
// when signed in (GET /api/empire/look). Signed in, the raid is the server's (086) and you loot with the game's own
// inventory (inventory.ts: the same grid, hotbar and drag and drop as on the map); a guest gets the local scene.
// With a game server in the page's config ("gameserver"; ?gs= in tests), a signed-in raid of the yard or the farm is
// played through it (servernet.ts, mode "raid"): it runs the raid and has the final word on where you are, what you can
// search and open, the blows between raiders, deaths and getting out (gameserver/src/match.ts; the database refuses the
// page's own word on those once raid.server_authoritative is on: 103). Without one (or when it cannot be reached) the
// raid is played as before, in the page, with the other raiders over Realtime. Neighbourhoods, places and duels stay
// in the page.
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
import { ServerNet, gameServerUrl } from "./servernet.js";
import { chatServerUrl, mountChat } from "../chat.js";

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
  const map = q.get("map") === "farm" ? "farm" : "yard";
  const kind = district ? "district" : place ? "place" : map;   // (103: what the raid is of)
  const server = duel ? null : Api.signedIn() ? raidServer(name, level, "raid", undefined, kind) : await mockRaidServer(name, { practice: false, mode: "raid" }).catch(() => null);   // (a guest: the same inventory, kept for the raid only)
  step("Scouting the yard…", 70);
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  // the game server: a yard or farm raid, signed in (the room is the lobby's: a matchmaking room or a shared link; your
  // party's yard; alone, a yard of your own; else the open yard, filled to eight by the server)
  let gs: ServerNet | null = null, party = 0;
  if (gsUrl && Api.signedIn() && !duel && !place && !district) {
    step("Joining the raid…", 60);
    try { party = (await Api.get<{ party: { id: number } | null }>("/api/party/status")).party?.id ?? 0; } catch { party = 0; }
    const room = q.get("room")?.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || (q.has("solo") ? `solo-${myId ?? Math.random().toString(36).slice(2, 8)}` : "");
    gs = new ServerNet(gsUrl, { token: Api.getToken(), name: name === "You" ? "Runner" : name, body: look.body, mode: "raid", map, party: q.has("party") ? party : 0, ...(room ? { room } : {}) });
    try { await gs.start(); } catch (e) { console.warn("game server:", e); gs.close(); gs = null; }
  }
  // the shared yard (joinroom.ts): other raiders are here too (on the game server the match is the yard)
  const mp = gs ? { room: null, seed: "", party } : district ? await joinRoom("district", { id: myId, name: name === "You" ? "Runner" : name }) : place ? { room: null, seed: "", party: 0 } : await joinRoom(duel ? "duel" : "yard", { id: myId, name: name === "You" ? (duel ? "Fighter" : "Runner") : name });
  const lobby = (): void => { gs?.close(); location.href = new URL("extraction.html", document.baseURI).href; };
  const x = openExtraction(document.body, { look, name, onClose: () => { gs?.close(); back(); }, ...(duel || place || district ? {} : { onLobby: lobby }), server, room: mp.room, roomSeed: mp.seed, party: mp.party, map, gameserver: gs, ...(place ? { place } : {}), ...(district ? { district } : {}), ...(duel ? { mode: "duel" as const } : {}) });
  await x.ready;
  // chat (client/src/chat.ts): the match's own channel when the game server runs it (only its players hear it), and
  // Party, Global and DMs; Enter opens it, and no key typed in it reaches the game
  if (gsUrl && Api.signedIn()) mountChat({ place: "match", primary: gs?.welcome ? { ch: `match:${gs.welcome.match}`, label: "Match" } : null, server: chatServerUrl({ gameserver: gsUrl }), enterKey: true });
  // counted in the zone on the city map (raidzones.ts: "N inside"), whether solo or with a party
  if (district && roomsAvailable()) new Room(`zc-${district.id}`, { id: myId ? `p${myId}` : guestId(), name });
  step("Go!", 100);
  const el = document.getElementById("bd-loading");
  if (el) { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }
}
void main();
