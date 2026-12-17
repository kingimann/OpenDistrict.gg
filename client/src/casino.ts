// The casino (client/casino.html; owner, 2026-12-17: "make a casino section with blackjack for now. they can bet
// money"), with the owner's casino art (client/art/casino: the overhead emerald table, a 52-card deck, chips). The
// server deals and keeps the money (migration 097, POST /api/empire/blackjack): this page shows the table, takes the
// bet from the chips, and plays out what the server answers, card by card.
import * as Api from "./api.js";
import { reloadIfStale } from "./updater.js";
import { play } from "./sound.js";

interface Hand { id: number; bet: number; doubled: boolean; state: "playing" | "done"; result: "blackjack" | "win" | "push" | "lose" | "bust" | null; payout: number;
  cards: string[]; total: number; soft: boolean; dealer: string[]; dealerTotal: number; canDouble: boolean }
interface Answer { hand: Hand | null; cash: number; limits: { min: number; max: number; blackjackPays: number } }

const CHIPS = [5, 25, 100, 500, 1000];
const art = (p: string): string => new URL(`art/casino/${p}`, document.baseURI).href;
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function styles(): void {
  const el = document.createElement("style");
  el.textContent = `
#casino { position: fixed; inset: 0; display: grid; grid-template-rows: auto 1fr auto; background: radial-gradient(130% 100% at 50% 0%, #14231b, #07090c 70%); }
.cs-top { display: flex; align-items: center; gap: 14px; padding: 14px 18px; }
.cs-top h1 { margin: 0; font: 700 22px Georgia, serif; letter-spacing: .16em; color: #d4a843; }
.cs-top h1 small { display: block; font: 600 11px Inter, system-ui, sans-serif; letter-spacing: .24em; color: #9fb0c2; }
.cs-cash { margin-left: auto; padding: 8px 14px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); text-align: right; }
.cs-cash small { display: block; font-size: 10px; letter-spacing: .16em; color: #9fb0c2; text-transform: uppercase; }
.cs-cash b { font-size: 18px; color: #7fe39a; }
.cs-back { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font: 700 20px system-ui; cursor: pointer; }
.cs-table { position: relative; align-self: center; justify-self: center; width: min(96vw, 1100px); aspect-ratio: 1400 / 1058; max-height: calc(100vh - 220px);
  background: url("${art("table.webp")}") center / contain no-repeat; }
.cs-zone { position: absolute; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 8px; }
.cs-dealer { top: 13%; } .cs-player { top: 49%; }
.cs-cards { display: flex; height: clamp(84px, 13vw, 140px); }
.cs-card { width: clamp(60px, 9.3vw, 100px); aspect-ratio: 240 / 336; margin-left: calc(clamp(60px, 9.3vw, 100px) * -0.42); perspective: 800px; }
.cs-card:first-child { margin-left: 0; }
.cs-card .in { position: relative; width: 100%; height: 100%; animation: cs-deal .38s cubic-bezier(.2,.9,.3,1) both; }
.cs-card img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 7px; box-shadow: 0 6px 14px rgba(0,0,0,.45); }
@keyframes cs-deal { from { transform: translate(38vw, -32vh) rotate(-25deg); opacity: 0; } }
.cs-card.flip .in { animation: cs-flip .32s ease-in-out both; }
@keyframes cs-flip { 0% { transform: scaleX(1); } 50% { transform: scaleX(0); } 100% { transform: scaleX(1); } }
.cs-total { min-width: 44px; padding: 3px 10px; border-radius: 999px; background: rgba(4,8,6,.72); border: 1px solid rgba(255,255,255,.18); font: 800 15px system-ui; text-align: center; }
.cs-total:empty { visibility: hidden; }
.cs-bet { position: absolute; left: 50%; top: 79%; transform: translate(-50%, -50%); display: grid; place-items: center; }
.cs-bet .stack { position: relative; width: 64px; height: 64px; }
.cs-bet .stack img { position: absolute; left: 0; width: 64px; height: 64px; filter: drop-shadow(0 3px 3px rgba(0,0,0,.5)); }
.cs-bet b { margin-top: 4px; padding: 2px 10px; border-radius: 999px; background: rgba(4,8,6,.75); font-size: 14px; color: #ffd27a; }
.cs-msg { position: absolute; left: 50%; top: 36%; transform: translate(-50%, -50%) scale(.9); padding: 10px 22px; border-radius: 14px; font: 900 clamp(20px, 3.4vw, 34px) system-ui;
  letter-spacing: .05em; background: rgba(6,10,8,.82); border: 1px solid rgba(255,255,255,.16); opacity: 0; transition: opacity .25s, transform .25s; pointer-events: none; white-space: nowrap; }
.cs-msg.on { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.cs-msg.good { color: #7fe39a; border-color: rgba(127,227,154,.5); } .cs-msg.bad { color: #ff8a7e; border-color: rgba(255,138,126,.5); } .cs-msg.even { color: #ffd27a; }
.cs-bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; padding: 12px 16px calc(16px + env(safe-area-inset-bottom, 0px)); }
.cs-chip { width: 58px; height: 58px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; transition: transform .12s; }
.cs-chip img { width: 100%; height: 100%; filter: drop-shadow(0 3px 4px rgba(0,0,0,.5)); }
.cs-chip:hover:not(:disabled) { transform: translateY(-4px); } .cs-chip:disabled { opacity: .35; cursor: default; }
.cs-btn { min-width: 96px; padding: 13px 18px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.07); color: #eef3f8; font: 800 15px system-ui; cursor: pointer; }
.cs-btn.go { background: #d4a843; color: #231a05; border-color: transparent; } .cs-btn:disabled { opacity: .4; cursor: default; }
.cs-note { width: 100%; text-align: center; font-size: 12px; color: #9fb0c2; }
.cs-signin { text-align: center; margin: auto; max-width: 420px; line-height: 1.6; color: #cfe0ee; }
.cs-signin a { color: #4fd1c5; }
@media (max-width: 640px) { .cs-chip { width: 46px; height: 46px; } .cs-btn { min-width: 76px; padding: 11px 12px; } .cs-table { max-height: calc(100vh - 260px); } }`;
  document.head.append(el);
}

// a card: face down shows only its back (the server does not say what it is until the hand ends)
function cardHtml(c: string): string {
  const down = c === "??";
  return `<div class="cs-card${down ? " down" : ""}"><div class="in"><img src="${art(`cards/${down ? "back" : c}.webp`)}" alt="${down ? "face down" : esc(c)}"></div></div>`;
}
// the bet as a stack of chips: the largest that fit first
function stackHtml(bet: number): string {
  const out: number[] = [];
  let left = bet;
  for (const v of [...CHIPS].reverse()) while (left >= v && out.length < 14) { out.push(v); left -= v; }
  return out.map((v, i) => `<img src="${art(`chips/${v}.webp`)}" alt="" style="top:${-i * 5}px">`).join("");
}

async function main(): Promise<void> {
  if (await reloadIfStale()) return;
  try {
    const r = await fetch("config.json");
    if (r.ok) { const cfg = await r.json() as { api?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string } }; if (cfg.api) Api.setBase(cfg.api); if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key); if (cfg.rpc) Api.setRpc(cfg.rpc); }
  } catch { /* the same site */ }
  styles();
  const root = document.getElementById("casino")!;
  const loading = document.getElementById("cs-loading");
  const done = (): void => { loading?.classList.add("gone"); window.setTimeout(() => loading?.remove(), 500); };
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  if (!Api.signedIn()) {
    root.innerHTML = `<div class="cs-signin"><h2>The casino</h2><p>Play on the map first (as a guest or with an account), then come back: the bets are in your own cash.</p><p><a href="./">Back to the map</a></p></div>`;
    done(); return;
  }
  root.innerHTML = `<header class="cs-top"><button class="cs-back" id="cs-back" aria-label="Back to the map">←</button>
      <h1>BLACKJACK<small>OPENDISTRICT CASINO</small></h1><div class="cs-cash"><small>Cash on you</small><b id="cs-cash">…</b></div></header>
    <main class="cs-table" id="cs-table">
      <div class="cs-zone cs-dealer"><div class="cs-cards" id="cs-dealer"></div><div class="cs-total" id="cs-dtotal"></div></div>
      <div class="cs-zone cs-player"><div class="cs-cards" id="cs-hand"></div><div class="cs-total" id="cs-ptotal"></div></div>
      <div class="cs-bet"><div class="stack" id="cs-stack"></div><b id="cs-bet">$0</b></div>
      <div class="cs-msg" id="cs-msg"></div>
    </main>
    <footer class="cs-bar" id="cs-bar"></footer>`;
  const $ = (id: string): HTMLElement => document.getElementById(id)!;
  $("cs-back").addEventListener("click", back);
  let st: Answer | null = null, bet = 0, lastBet = 0, busy = false, shown: Hand | null = null;

  const msg = (text: string, kind: "good" | "bad" | "even" | ""): void => {
    const el = $("cs-msg"); el.textContent = text; el.className = `cs-msg${text ? " on" : ""} ${kind}`;
  };
  // the table: the hand's cards (new ones dealt in, the hole card turned over when the hand ends)
  function drawTable(h: Hand | null): void {
    const hand = h?.cards ?? [], dealer = h?.dealer ?? [];
    const same = shown && h && shown.id === h.id;
    const ph = $("cs-hand"), dh = $("cs-dealer");
    if (!same) { ph.innerHTML = ""; dh.innerHTML = ""; }
    for (let i = ph.children.length; i < hand.length; i++) ph.insertAdjacentHTML("beforeend", cardHtml(hand[i]!));
    // the dealer: the first card, the hole card (face down until the end), then what they draw
    for (let i = 0; i < dealer.length; i++) {
      const el = dh.children[i] as HTMLElement | undefined, c = dealer[i]!;
      if (!el) dh.insertAdjacentHTML("beforeend", cardHtml(c));
      else if (el.classList.contains("down") && c !== "??") {   // the hole card turned over: half a flip, the face, the other half
        const im = el.querySelector<HTMLImageElement>("img")!;
        el.classList.remove("down"); el.classList.add("flip");
        window.setTimeout(() => { im.src = art(`cards/${c}.webp`); im.alt = c; }, 160);
      }
    }
    $("cs-ptotal").textContent = h ? `${h.soft && h.total < 21 && h.state === "playing" ? "soft " : ""}${h.total}` : "";
    $("cs-dtotal").textContent = h ? String(h.dealerTotal) : "";
    const b = h && h.state === "playing" ? h.bet * (h.doubled ? 2 : 1) : h && h.state === "done" ? h.bet * (h.doubled ? 2 : 1) : bet;
    $("cs-stack").innerHTML = stackHtml(b); $("cs-bet").textContent = money(b);
    shown = h;
  }
  function drawBar(): void {
    const a = st, h = a?.hand, playing = h?.state === "playing", cash = a?.cash ?? 0, lim = a?.limits ?? { min: 5, max: 5000, blackjackPays: 1.5 };
    $("cs-cash").textContent = money(cash);
    if (playing) {
      $("cs-bar").innerHTML = `<button class="cs-btn go" data-a="hit">Hit</button><button class="cs-btn" data-a="stand">Stand</button>
        <button class="cs-btn" data-a="double"${h!.canDouble && cash >= h!.bet ? "" : " disabled"}>Double</button>`;
    } else {
      $("cs-bar").innerHTML = CHIPS.map((v) => `<button class="cs-chip" data-chip="${v}" aria-label="Add $${v}"${bet + v > Math.min(lim.max, cash) ? " disabled" : ""}><img src="${art(`chips/${v}.webp`)}" alt=""></button>`).join("")
        + `<button class="cs-btn" data-a="clear"${bet ? "" : " disabled"}>Clear</button>`
        + (lastBet && !bet ? `<button class="cs-btn" data-a="rebet"${lastBet <= cash ? "" : " disabled"}>Rebet ${money(lastBet)}</button>` : "")
        + `<button class="cs-btn go" data-a="deal"${bet >= lim.min && bet <= cash ? "" : " disabled"}>Deal</button>`
        + `<div class="cs-note">Bets ${money(lim.min)} to ${money(lim.max)} · blackjack pays 3:2 · the dealer stands on 17</div>`;
    }
  }
  async function ask(action: string, extra: Record<string, unknown> = {}): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const prev = st?.hand ?? null;
      const a = await Api.post<Answer>("/api/empire/blackjack", { action, ...extra });
      st = a;
      const h = a.hand;
      if (action === "deal") { msg("", ""); play("click"); }
      drawTable(h);
      if (h && h.state === "done" && (!prev || prev.state === "playing" || prev.id !== h.id) && action !== "state") {
        const net = h.payout - h.bet * (h.doubled ? 2 : 1);
        const line = h.result === "blackjack" ? `Blackjack! +${money(net)}` : h.result === "win" ? `You win +${money(net)}` : h.result === "push" ? "Push: your bet back" : h.result === "bust" ? `Bust −${money(-net)}` : `Dealer wins −${money(-net)}`;
        window.setTimeout(() => { msg(line, net > 0 ? "good" : net < 0 ? "bad" : "even"); play(net > 0 ? "coin" : net < 0 ? "no" : "click"); }, 520);
        lastBet = h.bet; bet = 0;
      }
      drawBar();
    } catch (e) {
      // a server without the casino yet (before 097): say so plainly
      if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) { $("cs-bar").innerHTML = `<div class="cs-note">The casino opens soon.</div>`; msg("Opening soon", "even"); }
      else msg(e instanceof Error ? e.message : String(e), "bad");
    } finally { busy = false; }
  }
  $("cs-bar").addEventListener("click", (e) => {
    const t = e.target as HTMLElement, chip = t.closest<HTMLElement>("[data-chip]"), act = t.closest<HTMLElement>("[data-a]")?.dataset.a;
    if (chip && !(chip as HTMLButtonElement).disabled) {
      if (st?.hand?.state === "done") { drawTable(null); msg("", ""); }
      bet += Number(chip.dataset.chip); play("click"); $("cs-stack").innerHTML = stackHtml(bet); $("cs-bet").textContent = money(bet); drawBar(); return;
    }
    if (!act) return;
    if (act === "clear") { bet = 0; drawTable(null); drawBar(); }
    else if (act === "rebet") { bet = lastBet; drawTable(null); msg("", ""); drawBar(); }
    else if (act === "deal") void ask("deal", { bet });
    else void ask(act);
  });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") back();
    if (st?.hand?.state !== "playing") { if (e.key === "Enter" && bet) void ask("deal", { bet }); return; }
    if (e.key === "h" || e.key === "H") void ask("hit"); else if (e.key === "s" || e.key === "S") void ask("stand"); else if (e.key === "d" || e.key === "D") void ask("double");
  });
  // the cards, before the first hand
  const warm = [...["back", "AS", "KH"].map((c) => `cards/${c}.webp`), "table.webp", ...CHIPS.map((v) => `chips/${v}.webp`)];
  await Promise.all(warm.map((p) => new Promise<void>((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(); im.src = art(p); })));
  await ask("state");
  if ((st as Answer | null)?.hand?.state === "done") { drawTable(null); }
  done();
}
void main();
