// Find match (owner, 2026-12-18: "Possible to do match making?", "Yes for extraction and zombies"): the page's side of
// the game server's matchmaking (gameserver/src/queue.ts). Over the zombie or extraction lobby: "Searching… 2 of 4",
// the time waited and Cancel; after a while "Start now" (with whoever is waiting, or alone); then the match lobby with
// everyone's name, Ready and a countdown; at the end the private room everyone starts in (resolves with it; null when
// cancelled). The live counts for the lobby ("12 playing · 3 searching") come from /mm/stats.
const MM_V = 1;

/** The matchmaking address from the game server's ("wss://host" or "wss://host/ws" -> "wss://host/mm"). */
export function matchmakerUrl(gs: string | null): string | null { return gs ? gs.replace(/\/ws$/, "").replace(/\/+$/, "") + "/mm" : null; }
const httpOf = (mm: string): string => mm.replace(/^ws/, "http").replace(/\/mm$/, "");

export interface MmCounts { waves: { playing: number; searching: number; lobby: number }; extract: { playing?: number; searching: number; lobby: number } }
export async function matchCounts(mm: string): Promise<MmCounts | null> {
  try { const r = await fetch(httpOf(mm) + "/mm/stats", { cache: "no-store" }); return r.ok ? await r.json() as MmCounts : null; } catch { return null; }
}

interface LobbyMsg { t: "lobby"; id: string; need: number; left: number; going: boolean; players: Array<{ name: string; level: number; ready: boolean; you: boolean }> }
interface QMsg { t: "q"; state: "searching"; waited: number; found: number; need: number; canStart: boolean }

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const clock = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export function findMatch(mm: string, who: { token: string; mode: "waves" | "extract"; map: string; party: number; partySize: number; mapName: string }): Promise<string | null> {
  styles();
  const el = document.createElement("div");
  el.className = "mm";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Find match");
  document.body.append(el);
  const title = who.mode === "extract" ? "Extraction" : "Zombies";
  let ws: WebSocket | null = null, done = false, t0 = performance.now(), lastQ: QMsg | null = null, lastL: LobbyMsg | null = null, err = "";
  let finish: (room: string | null) => void = () => undefined;
  const result = new Promise<string | null>((r) => { finish = r; });
  const end = (room: string | null): void => {
    if (done) return;
    done = true; clearInterval(timer); removeEventListener("keydown", key);
    try { if (!room && ws?.readyState === 1) ws.send(JSON.stringify({ t: "cancel" })); ws?.close(); } catch { /* gone */ }
    el.remove(); finish(room);
  };
  let shown = "";
  const put = (html: string): void => { if (html !== shown) { shown = html; el.innerHTML = html; } };   // (unchanged: the buttons stay, a tap is never lost)
  const render = (): void => {
    if (err) {
      put(`<div class="mm-card"><small>${title} · ${esc(who.mapName)}</small><h2>Matchmaking is not available</h2><p class="mm-err">${esc(err)}</p>
        <div class="mm-row"><button type="button" class="mm-btn" data-retry>Try again</button><button type="button" class="mm-btn ghost" data-cancel>Back</button></div></div>`);
      return;
    }
    if (lastL) {
      const L = lastL, me = L.players.find((p) => p.you);
      const seats = [...L.players.map((p) => `<li class="${p.ready ? "ready" : ""}${p.you ? " you" : ""}"><i>${p.level}</i><b>${esc(p.name)}</b><em>${p.ready ? "Ready" : "Not ready"}</em></li>`),
        ...Array.from({ length: Math.max(0, L.need - L.players.length) }, () => `<li class="open"><i>+</i><b>Open slot</b><em></em></li>`)];
      put(`<div class="mm-card"><small>${title} · ${esc(who.mapName)} · Match found</small>
        <h2>${L.going ? "Starting" : "Get ready"} <span class="mm-count"></span></h2>
        <ol class="mm-squad">${seats.join("")}</ol>
        <div class="mm-row">${me?.ready ? `<span class="mm-note">Waiting for the others…</span>` : `<button type="button" class="mm-btn" data-ready>Ready <kbd>Enter</kbd></button>`}
          <button type="button" class="mm-btn ghost" data-cancel>Leave <kbd>Esc</kbd></button></div></div>`);
      const n = el.querySelector(".mm-count"); if (n) n.textContent = String(L.left);   // (the numbers change each second; the buttons do not)
      return;
    }
    const waited = lastQ ? Math.max(lastQ.waited, Math.floor((performance.now() - t0) / 1000)) : Math.floor((performance.now() - t0) / 1000);
    const need = lastQ?.need ?? (who.mode === "extract" ? 6 : 4), found = lastQ?.found ?? 1;
    put(`<div class="mm-card"><small>${title} · ${esc(who.mapName)}</small>
      <h2>Searching<span class="mm-dots"><i>.</i><i>.</i><i>.</i></span></h2>
      <div class="mm-found" aria-live="polite"><b>${found}</b> of ${need} players found</div>
      <div class="mm-pips">${Array.from({ length: need }, (_, i) => `<i class="${i < found ? "on" : ""}"></i>`).join("")}</div>
      <div class="mm-time"></div>
      ${lastQ?.canStart ? `<p class="mm-note">Not enough players yet. Start now with ${found > 1 ? `the ${found} of you` : "just you"}, or keep waiting.</p>` : `<p class="mm-note">${who.party ? "Your party stays together. " : ""}A match starts as soon as there are enough players.</p>`}
      <div class="mm-row">${lastQ?.canStart ? `<button type="button" class="mm-btn" data-start>Start now</button>` : ""}<button type="button" class="mm-btn ghost" data-cancel>Cancel <kbd>Esc</kbd></button></div></div>`);
    const tm = el.querySelector(".mm-time"); if (tm) tm.textContent = clock(waited);
  };
  const connect = (): void => {
    err = ""; lastQ = null; lastL = null; t0 = performance.now();
    try { ws = new WebSocket(mm); } catch { err = "The game server could not be reached."; render(); return; }
    ws.onopen = () => ws!.send(JSON.stringify({ t: "q", v: MM_V, token: who.token, mode: who.mode, map: who.map, party: who.party, size: who.partySize }));
    ws.onmessage = (e) => {
      let m: { t?: string; room?: string; msg?: string } & Record<string, unknown>;
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.t === "q") { lastQ = m as unknown as QMsg; lastL = null; }
      else if (m.t === "lobby") { const was = !lastL; lastL = m as unknown as LobbyMsg; if (was) ping(); }
      else if (m.t === "go" && m.room) { end(String(m.room)); return; }
      else if (m.t === "err") { err = String(m.msg ?? "refused"); }
      render();
    };
    ws.onclose = () => { if (!done && !err) { err = "The connection to the game server dropped."; render(); } };
    render();
  };
  // (a short sound and a tab title when the match is found: the player may be looking elsewhere)
  const ping = (): void => {
    try { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); o.frequency.value = 660; g.gain.setValueAtTime(0.08, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + 0.5); o.connect(g).connect(a.destination); o.start(); o.stop(a.currentTime + 0.5); } catch { /* no sound */ }
    if (document.hidden) document.title = "Match found! · OpenDistrict";
  };
  const send = (t: string): void => { if (ws?.readyState === 1) ws.send(JSON.stringify({ t })); };
  const key = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); end(null); }
    else if (e.key === "Enter") { e.preventDefault(); e.stopImmediatePropagation(); if (lastL && !lastL.players.find((p) => p.you)?.ready) send("ready"); }
  };
  addEventListener("keydown", key, true);
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-cancel]")) end(null);
    else if (t.closest("[data-ready]")) send("ready");
    else if (t.closest("[data-start]")) send("start");
    else if (t.closest("[data-retry]")) { try { ws?.close(); } catch { /* gone */ } connect(); }
  });
  const timer = window.setInterval(() => { if (!lastL && !err) render(); }, 1000);
  connect();
  return result;
}

let styled = false;
function styles(): void {
  if (styled) return; styled = true;
  const s = document.createElement("style");
  s.textContent = `
.mm { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; background: rgba(6,8,12,.72); backdrop-filter: blur(6px); font: 15px/1.35 system-ui, sans-serif; color: #f2efe8; }
.mm-card { width: min(520px, 92vw); padding: 26px 28px; border-radius: 22px; background: rgba(24,30,40,.72); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); border: 1px solid rgba(255,255,255,.12); box-shadow: 0 30px 80px rgba(0,0,0,.55); text-align: center; }
.mm-card > small { color: #9fe7e0; letter-spacing: .14em; text-transform: uppercase; font-size: 11px; font-weight: 700; }
.mm-card h2 { margin: 8px 0 14px; font-size: 30px; text-transform: uppercase; letter-spacing: .05em; }
.mm-dots i { font-style: normal; animation: mmdot 1.2s infinite; } .mm-dots i:nth-child(2) { animation-delay: .2s; } .mm-dots i:nth-child(3) { animation-delay: .4s; }
@keyframes mmdot { 0%, 60%, 100% { opacity: .2; } 30% { opacity: 1; } }
.mm-found { font-size: 16px; color: #cfcac0; } .mm-found b { color: #fff; font-size: 22px; }
.mm-pips { display: flex; justify-content: center; gap: 8px; margin: 12px 0; } .mm-pips i { width: 28px; height: 8px; border-radius: 4px; background: rgba(255,255,255,.14); } .mm-pips i.on { background: linear-gradient(90deg, #7fe3da, #4fd1c5); }
.mm-time { font: 700 34px/1 ui-monospace, monospace; letter-spacing: .06em; margin: 6px 0 10px; }
.mm-note { color: #a7a39b; font-size: 13px; margin: 8px 0 0; } .mm-err { color: #ffb4a8; }
.mm-row { display: flex; gap: 10px; justify-content: center; align-items: center; margin-top: 18px; flex-wrap: wrap; }
.mm-btn { min-height: 46px; padding: 0 22px; border-radius: 999px; border: 0; font: 800 15px system-ui, sans-serif; text-transform: uppercase; letter-spacing: .06em; color: #052a26; background: linear-gradient(135deg, #7fe3da, #4fd1c5); cursor: pointer; }
.mm-btn.ghost { color: #f2efe8; background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.18); }
.mm-btn kbd { font: 600 11px ui-monospace, monospace; opacity: .7; margin-left: 6px; }
.mm-count { display: inline-grid; place-items: center; min-width: 44px; height: 44px; margin-left: 8px; border-radius: 50%; background: rgba(79,209,197,.18); color: #7fe3da; font-size: 24px; vertical-align: middle; }
.mm-squad { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; text-align: left; }
.mm-squad li { display: grid; grid-template-columns: 34px 1fr auto; gap: 10px; align-items: center; padding: 8px 12px; border-radius: 10px; background: rgba(255,255,255,.06); }
.mm-squad li i { font-style: normal; display: grid; place-items: center; width: 30px; height: 30px; font-weight: 900; color: #111; background: linear-gradient(135deg, #7fe3da, #4fd1c5); border-radius: 50%; color: #052a26; }
.mm-squad li b { text-transform: uppercase; letter-spacing: .04em; } .mm-squad li em { font-style: normal; font-size: 12px; text-transform: uppercase; letter-spacing: .08em; color: #a7a39b; }
.mm-squad li.ready em { color: #7ee08a; } .mm-squad li.you { outline: 1px solid rgba(79,209,197,.7); }
.mm-squad li.open { opacity: .45; } .mm-squad li.open i { background: rgba(255,255,255,.2); color: #fff; }
@media (max-width: 600px), (pointer: coarse) { .mm-btn kbd { display: none; } }
@media (max-width: 600px) { .mm-card { padding: 20px 16px; } .mm-card h2 { font-size: 24px; } .mm-btn { flex: 1; } }
`;
  document.head.append(s);
}
