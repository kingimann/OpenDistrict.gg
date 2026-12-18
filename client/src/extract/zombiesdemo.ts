// The zombie mode page (client/zombies.html; owner, 2026-12-16: "do a zombie mode, where its endless zombie waves,
// where you can go to shop to buy weapons, items, and build a base. and you earn money by killing zombies"). The
// extraction yard (extract/game.ts) in its "waves" mode, with the player's own look when signed in. Signed in, it is a
// zombie run on the server (088): your own inventory, real cash for kills, the truck's real goods. A guest (and the
// test zone) plays with the run's own cash and kit. The best wave is kept on this device.
import * as Api from "../api.js";
import { reloadIfStale } from "../updater.js";
import { watchUpdates } from "../netupdate.js";
import { rememberBody } from "../loadstage.js";
import { openExtraction } from "./game.js";
import { raidServer } from "./raidserver.js";
import { joinRoom, roomConfigFrom } from "./joinroom.js";
import { mockRaidServer } from "./mockserver.js";
import { ServerNet, gameServerUrl } from "./servernet.js";
import { chatServerUrl, mountChat } from "../chat.js";
import { matchmakerUrl } from "./matchmaking.js";
import { chosenInAddress, showLobby } from "./zombielobby.js";

async function main(): Promise<void> {
  const step = (t: string, pct: number): void => {
    const s = document.getElementById("bl-step"), p = document.getElementById("bl-pct"), bar = document.getElementById("bl-bar");
    if (s) s.textContent = t; if (p) p.textContent = `${pct}%`; if (bar) bar.style.width = `${Math.max(4, pct)}%`;
  };
  step("Getting ready…", 15);
  let gsUrl: string | null = null;
  if (await reloadIfStale()) return;   // (an old copy of the page: get the new one)
  watchUpdates();   // (a newer build while here: in the lobby at once, in the run when it is safe: game.ts)
  try {
    const r = await fetch("config.json");
    if (r.ok) { const cfg = await r.json() as { gameserver?: string; api?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string }; realtime?: { url: string; key: string } }; roomConfigFrom(cfg); if (cfg.api) Api.setBase(cfg.api); if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key); if (cfg.rpc) Api.setRpc(cfg.rpc); gsUrl = gameServerUrl(cfg); }
  } catch { /* the same site */ }
  step("Finding your character…", 40);
  let look = { body: 0 }, name = "You", level = 1, myId: number | null = null;
  if (Api.signedIn()) {
    const [l, me] = await Promise.allSettled([Api.get<{ look: { body?: number } }>("/api/empire/look"), Api.get<{ id?: number; username: string; level?: number }>("/api/me")]);
    if (l.status === "fulfilled" && l.value.look?.body === 1) look = { body: 1 };
    if (l.status === "fulfilled") rememberBody(look.body);   // (the loading screen shows your body next time)
    if (me.status === "fulfilled") { name = me.value.username; level = me.value.level ?? 1; myId = me.value.id ?? null; }
  }
  // the lobby (zombielobby.ts): the map, the mode and who you play with, unless the address already says (a shared
  // link, "play again")
  if (!chosenInAddress()) {
    // your party (the others in it: your squad in the lobby)
    let mates: Array<{ name: string }> = [];
    if (Api.signedIn()) { try { mates = ((await Api.get<{ party: { members: Array<{ id: number; name: string }> } | null }>("/api/party/status")).party?.members ?? []).filter((m) => m.id !== myId); } catch { /* none */ } }
    const load = document.getElementById("bd-loading");
    if (load) load.hidden = true;
    await showLobby({ name: name === "You" ? "Survivor" : name, level, body: look.body, signedIn: Api.signedIn(), party: mates }, "zombies", { matchmaker: matchmakerUrl(gsUrl), token: Api.getToken() ?? "" });
    if (load) load.hidden = false;
  }
  step("Boarding up the yard…", 70);
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  const sandbox = new URLSearchParams(location.search).get("test") === "1";   // (the test zone: everything bought, waves when asked)
  // signed in (and not the test zone): a real run with your own inventory (088); a guest plays with the run's own cash
  // the test zone: the same inventory, its own copy in the page (never the account's)
  // the game server (config.json "gameserver"), signed in and not the test zone: the server runs the match and has the
  // final word; without it (or when it cannot be reached) the run is played as before, in the page
  const useVia: { f: ((slot: number, code: string) => boolean) | null } = { f: null };
  const server = sandbox ? await mockRaidServer(name).catch(() => null) : Api.signedIn() ? raidServer(name, level, "waves", useVia) : await mockRaidServer(name, { practice: false }).catch(() => null);   // (a guest: the same inventory, kept for the run only)
  const q = new URLSearchParams(location.search), map = (["farm", "arena"] as const).find((m) => m === q.get("map")) ?? "yard";
  let gs: ServerNet | null = null;
  if (gsUrl && Api.signedIn() && !sandbox) {
    step("Joining the match…", 60);
    let party = 0;
    if (!q.has("solo")) { try { party = (await Api.get<{ party: { id: number } | null }>("/api/party/status")).party?.id ?? 0; } catch { party = 0; } }
    // (a named room; else your party's match; alone, a match of your own, as before; ?public=1 joins strangers)
    const room = q.get("room")?.replace(/[^a-z0-9_-]/gi, "").slice(0, 24) || (party || q.has("public") ? "" : `solo-${myId ?? Math.random().toString(36).slice(2, 8)}`);
    gs = new ServerNet(gsUrl, { token: Api.getToken(), name: name === "You" ? "Survivor" : name, body: look.body, mode: "waves", map, party, ...(room ? { room } : {}) });
    try { await gs.start(); useVia.f = (slot, code) => { gs!.act({ k: "use", code, slot }); return true; }; }
    catch (e) { console.warn("game server:", e); gs.close(); gs = null; }
  }
  // co-op: your party's room (joinroom.ts); on the game server the match is the room
  const mp = gs ? { room: null, seed: "", party: 0 } : await joinRoom("zombies", { id: myId, name: name === "You" ? "Survivor" : name }, sandbox);
  const lobby = (): void => { location.href = new URL("zombies.html", document.baseURI).href; };
  const x = openExtraction(document.body, { look, name, onClose: () => { gs?.close(); back(); }, onLobby: () => { gs?.close(); lobby(); }, mode: "waves", sandbox, server, room: mp.room, roomSeed: mp.seed, party: mp.party, map, gameserver: gs });
  await x.ready;
  // chat (client/src/chat.ts): the match's own channel when the game server runs it (only its players hear it), and
  // Party, Global and DMs; Enter opens it, and no key typed in it reaches the game
  if (gsUrl && Api.signedIn()) mountChat({ place: "match", primary: gs?.welcome ? { ch: `match:${gs.welcome.match}`, label: "Match" } : null, server: chatServerUrl({ gameserver: gsUrl }), enterKey: true });
  step("Here they come", 100);
  const el = document.getElementById("bd-loading");
  if (el) { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }
}
void main();
