// The casino (client/casino.html; owner, 2026-12-17: "make a casino section with blackjack for now. they can bet
// money"), with the owner's casino art (client/art/casino: the overhead emerald table, a 52-card deck, chips). The
// server deals and keeps the money (migration 097, POST /api/empire/blackjack): this page shows the table, takes the
// bet from the chips, and plays out what the server answers, card by card.
import * as Api from "./api.js";
import { reloadIfStale } from "./updater.js";
import { play } from "./sound.js";

interface Seat { cards: string[]; bet: number; doubled: boolean; done: boolean; split: boolean; aces: boolean;
  result: "blackjack" | "win" | "push" | "lose" | "bust" | "surrender" | null; payout: number; total: number; soft: boolean }
interface Round { id: number; bet: number; phase: "insurance" | "playing" | "done"; active: number; hands: Seat[]; insurance: number;
  result: string | null; payout: number; dealer: string[]; dealerTotal: number;
  can: { insure?: boolean; hit?: boolean; stand?: boolean; double?: boolean; split?: boolean; surrender?: boolean } }
interface Limits { min: number; max: number; blackjackPays: number; maxHands?: number }
interface Answer { round: Round | null; cash: number; limits: Limits }
// the first casino (migration 097) answered one hand with no split: read it as a round of one until 098 is live
interface Old { hand: { id: number; bet: number; doubled: boolean; state: "playing" | "done"; result: Seat["result"]; payout: number;
  cards: string[]; total: number; soft: boolean; dealer: string[]; dealerTotal: number; canDouble: boolean } | null; cash: number; limits: Limits }
function readAnswer(a: Answer | Old): Answer {
  if ("round" in a) return a;
  const h = a.hand;
  if (!h) return { round: null, cash: a.cash, limits: a.limits };
  const playing = h.state === "playing";
  return { cash: a.cash, limits: a.limits, round: { id: h.id, bet: h.bet, phase: playing ? "playing" : "done", active: 0, insurance: 0, result: h.result, payout: h.payout,
    dealer: h.dealer, dealerTotal: h.dealerTotal, hands: [{ cards: h.cards, bet: h.bet, doubled: h.doubled, done: !playing, split: false, aces: false, result: h.result, payout: h.payout, total: h.total, soft: h.soft }],
    can: { hit: playing, stand: playing, double: playing && h.canDouble } } };
}

// how long one card takes from the shoe to the felt (the owner: "i dont want it to be instant")
const DEAL_MS = 330;
const sleep = (ms: number): Promise<void> => new Promise((ok) => window.setTimeout(ok, ms));
const VALUE: Record<string, number> = { A: 11, K: 10, Q: 10, J: 10, T: 10 };
// the total of the cards on the felt so far (the server's own total is the truth once a hand ends)
function count(cards: string[]): { total: number; soft: boolean } {
  let t = 0, aces = 0;
  for (const c of cards) { if (c === "??") continue; const r = c.slice(0, -1); const v = VALUE[r] ?? Number(r); t += v; if (r === "A") aces++; }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}
const RESULT: Record<string, [string, string]> = { blackjack: ["Blackjack", "good"], win: ["Win", "good"], push: ["Push", "even"], lose: ["Lose", "bad"], bust: ["Bust", "bad"], surrender: ["Surrender", "even"] };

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
.cs-dealer { top: 11%; flex-direction: row; gap: 12px; } .cs-player { top: 45%; width: 96%; }
#cs-table { --cw: clamp(60px, 9.3vw, 100px); }
#cs-table.n2 { --cw: clamp(52px, 8vw, 88px); } #cs-table.n3, #cs-table.n4 { --cw: clamp(40px, 6.2vw, 72px); }
.cs-hands { display: flex; justify-content: center; gap: clamp(10px, 3vw, 36px); }
.cs-hand { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 6px 8px 8px; border-radius: 14px; border: 2px solid transparent; transition: border-color .2s, background .2s; }
.cs-hand.active { border-color: rgba(212,168,67,.85); background: rgba(212,168,67,.10); box-shadow: 0 0 22px rgba(212,168,67,.25); }
.cs-hand .meta { display: flex; gap: 6px; align-items: center; }
.cs-hbet { padding: 2px 8px; border-radius: 999px; background: rgba(4,8,6,.72); font: 700 12px system-ui; color: #ffd27a; }
.cs-res { padding: 2px 9px; border-radius: 999px; font: 900 12px system-ui; letter-spacing: .06em; text-transform: uppercase; animation: cs-pop .25s ease-out both; }
.cs-res.good { background: #1f6b3a; color: #c9ffd8; } .cs-res.bad { background: #6b231f; color: #ffd2cc; } .cs-res.even { background: #5c4a1a; color: #ffe7a8; }
@keyframes cs-pop { from { transform: scale(.4); opacity: 0; } }
.cs-cards { display: flex; height: calc(var(--cw) * 1.4); }
.cs-card { width: var(--cw); aspect-ratio: 240 / 336; margin-left: calc(var(--cw) * -0.42); perspective: 800px; }
.cs-card:first-child { margin-left: 0; }
.cs-card .in { position: relative; width: 100%; height: 100%; }
.cs-card.deal .in { animation: cs-deal ${DEAL_MS}ms cubic-bezier(.2,.9,.3,1) both; }
.cs-card img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 7px; box-shadow: 0 6px 14px rgba(0,0,0,.45); }
@keyframes cs-deal { from { transform: translate(40vw, -38vh) rotate(-30deg); } }
.cs-card.flip .in { animation: cs-flip .22s ease-in-out both; }
.cs-shoe { position: absolute; right: 6%; top: 5%; width: calc(var(--cw) * .9); aspect-ratio: 240 / 336; border-radius: 7px; background: url("${art("cards/back.webp")}") center / cover;
  box-shadow: 3px 3px 0 #2a1d10, 6px 6px 0 #1b130a, 0 10px 18px rgba(0,0,0,.5); transform: rotate(8deg); opacity: .95; }
.cs-ins { width: 100%; text-align: center; font: 700 15px system-ui; color: #ffd27a; }
@keyframes cs-flip { 0% { transform: scaleX(1); } 50% { transform: scaleX(0); } 100% { transform: scaleX(1); } }
.cs-total { min-width: 44px; padding: 3px 10px; border-radius: 999px; background: rgba(4,8,6,.72); border: 1px solid rgba(255,255,255,.18); font: 800 15px system-ui; text-align: center; }
.cs-total:empty { visibility: hidden; }
.cs-bet { position: absolute; left: 50%; top: 79%; transform: translate(-50%, -50%); display: grid; place-items: center; }
.cs-bet .stack { position: relative; width: 64px; height: 64px; }
.cs-bet .stack img { position: absolute; left: 0; width: 64px; height: 64px; filter: drop-shadow(0 3px 3px rgba(0,0,0,.5)); }
.cs-bet b { margin-top: 4px; padding: 2px 10px; border-radius: 999px; background: rgba(4,8,6,.75); font-size: 14px; color: #ffd27a; }
.cs-msg { position: absolute; left: 50%; top: 35.5%; transform: translate(-50%, -50%) scale(.9); padding: 10px 22px; border-radius: 14px; font: 900 clamp(20px, 3.4vw, 34px) system-ui;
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
      <div class="cs-shoe" aria-hidden="true"></div>
      <div class="cs-zone cs-dealer"><div class="cs-cards" id="cs-dealer"></div><div class="cs-total" id="cs-dtotal"></div></div>
      <div class="cs-zone cs-player"><div class="cs-hands" id="cs-hands"></div></div>
      <div class="cs-bet" id="cs-betzone"><div class="stack" id="cs-stack"></div><b id="cs-bet">$0</b></div>
      <div class="cs-msg" id="cs-msg"></div>
    </main>
    <footer class="cs-bar" id="cs-bar"></footer>`;
  const $ = (id: string): HTMLElement => document.getElementById(id)!;
  $("cs-back").addEventListener("click", back);
  // st: the server's last answer; view: the cards on the felt right now (behind st while the cards are dealt)
  let st: Answer | null = null, bet = 0, lastBet = 0, busy = false, closed = false;
  let view: { id: number; dealer: string[]; hands: string[][] } | null = null;

  const msg = (text: string, kind: "good" | "bad" | "even" | ""): void => {
    const el = $("cs-msg"); el.textContent = text; el.className = `cs-msg${text ? " on" : ""} ${kind}`;
  };
  const handEl = (i: number): HTMLElement => $("cs-hands").children[i] as HTMLElement;
  const handCards = (i: number): HTMLElement => handEl(i).querySelector<HTMLElement>(".cs-cards")!;
  function totals(): void {
    if (!view) { $("cs-dtotal").textContent = ""; return; }
    $("cs-dtotal").textContent = view.dealer.length ? String(count(view.dealer).total) : "";
    view.hands.forEach((cs, i) => {
      const t = count(cs), el = handEl(i)?.querySelector(".cs-total");
      if (el) el.textContent = cs.length ? `${t.soft && t.total < 21 ? "soft " : ""}${t.total}` : "";
    });
  }
  function handsDom(r: Round, shown: string[][]): void {
    $("cs-table").className = `cs-table n${Math.max(1, r.hands.length)}`;
    $("cs-hands").innerHTML = r.hands.map((h, i) => `<div class="cs-hand"><div class="cs-cards">${shown[i]!.map((c) => cardHtml(c)).join("")}</div>
      <div class="meta"><span class="cs-total"></span><span class="cs-hbet">${money(h.bet * (h.doubled ? 2 : 1))}</span></div></div>`).join("");
  }
  function clearTable(): void {
    view = null; $("cs-dealer").innerHTML = ""; $("cs-hands").innerHTML = ""; $("cs-table").className = "cs-table n1";
    $("cs-betzone").style.display = ""; $("cs-stack").innerHTML = stackHtml(bet); $("cs-bet").textContent = money(bet); totals();
  }
  // one card from the shoe: it travels face down and turns over where it lands (the hole card stays down)
  async function deal(into: HTMLElement, c: string, instant: boolean): Promise<void> {
    into.insertAdjacentHTML("beforeend", cardHtml(instant ? c : "??"));
    if (instant) return;
    const el = into.lastElementChild as HTMLElement;
    el.classList.add("deal"); play("click");
    await sleep(DEAL_MS);
    if (c !== "??") await turn(el, c);
  }
  async function turn(el: HTMLElement, c: string): Promise<void> {
    const im = el.querySelector<HTMLImageElement>("img")!;
    el.classList.remove("down", "deal"); void el.offsetWidth; el.classList.add("flip");
    await sleep(110); im.src = art(`cards/${c}.webp`); im.alt = c; await sleep(110);
  }
  // play the server's answer out on the felt, one card at a time
  async function present(r: Round | null, instant: boolean): Promise<void> {
    if (!r) { clearTable(); return; }
    $("cs-betzone").style.display = "none";
    if (!view || view.id !== r.id) {
      view = { id: r.id, dealer: [], hands: r.hands.map(() => []) };
      $("cs-dealer").innerHTML = ""; handsDom(r, view.hands);
      if (!instant && r.hands.length === 1) {
        // the real order: player, dealer, player, the dealer's hole card
        const order: Array<[number, number]> = [[0, 0], [-1, 0], [0, 1], [-1, 1]];
        for (const [who, k] of order) {
          if (who < 0) { const c = k === 1 ? "??" : r.dealer[k]!; await deal($("cs-dealer"), c, false); view.dealer.push(c); }
          else { const c = r.hands[0]!.cards[k]; if (!c) continue; await deal(handCards(0), c, false); view.hands[0]!.push(c); }
          totals();
          await sleep(DEAL_MS * 0.35);
        }
      }
    }
    // a split: the pair parts into two hands; each gets its second card from the shoe
    if (r.hands.length !== view.hands.length) {
      const old = view.hands.map((h) => h.join());
      view.hands = r.hands.map((h) => (old.includes(h.cards.join()) ? [...h.cards] : h.cards.slice(0, 1)));
      handsDom(r, view.hands); totals(); play("click");
      if (!instant) await sleep(DEAL_MS);
    } else r.hands.forEach((h, i) => { const b = handEl(i)?.querySelector(".cs-hbet"); if (b) b.textContent = money(h.bet * (h.doubled ? 2 : 1)); });
    for (let i = 0; i < r.hands.length; i++) {
      const want = r.hands[i]!.cards, have = view.hands[i]!;
      for (let k = have.length; k < want.length; k++) { await deal(handCards(i), want[k]!, instant); have.push(want[k]!); totals(); if (!instant) await sleep(DEAL_MS * 0.3); }
    }
    // the dealer: the hole card turned over, then what they draw, one by one
    for (let i = 0; i < r.dealer.length; i++) {
      const c = r.dealer[i]!;
      if (i < view.dealer.length) {
        if (view.dealer[i] === "??" && c !== "??") {
          if (!instant) await sleep(DEAL_MS * 1.2);
          const el = $("cs-dealer").children[i] as HTMLElement;
          if (instant) { el.querySelector<HTMLImageElement>("img")!.src = art(`cards/${c}.webp`); el.classList.remove("down"); } else await turn(el, c);
          view.dealer[i] = c; totals();
        }
      } else { if (!instant) await sleep(DEAL_MS * 1.4); await deal($("cs-dealer"), c, instant); view.dealer.push(c); totals(); }
    }
    // whose turn it is, and each hand's result once the round is over
    [...$("cs-hands").children].forEach((el, i) => {
      el.classList.toggle("active", r.phase === "playing" && i === r.active);
      const res = r.hands[i]!.result, meta = el.querySelector(".meta")!;
      meta.querySelector(".cs-res")?.remove();
      if (res && (r.phase === "done" || res === "surrender")) { const [t, k] = RESULT[res] ?? [res, "even"]; meta.insertAdjacentHTML("beforeend", `<span class="cs-res ${k}">${t}</span>`); }
    });
    if (r.phase === "done") $("cs-dtotal").textContent = String(r.dealerTotal);
  }
  function drawBar(): void {
    const a = st, r = a?.round, live = r && r.phase !== "done", cash = a?.cash ?? 0, lim = a?.limits ?? { min: 5, max: 5000, blackjackPays: 1.5 };
    const off = busy ? " disabled" : "";
    $("cs-cash").textContent = money(cash);
    if (closed) return;
    if (live && r.phase === "insurance") {
      $("cs-bar").innerHTML = `<div class="cs-ins">The dealer shows an ace. Insurance costs ${money(Math.floor(r.bet / 2))} and pays 2:1 if they have blackjack.</div>
        <button class="cs-btn go" data-a="insure"${r.can.insure && !busy ? "" : " disabled"}>Insure</button><button class="cs-btn" data-a="noinsure"${off}>No thanks</button>`;
    } else if (live) {
      const b = (k: keyof Round["can"], label: string, go = false): string => `<button class="cs-btn${go ? " go" : ""}" data-a="${k}"${r.can[k] && !busy ? "" : " disabled"}>${label}</button>`;
      $("cs-bar").innerHTML = b("hit", "Hit", true) + b("stand", "Stand") + b("double", "Double") + b("split", "Split") + b("surrender", "Surrender")
        + `<div class="cs-note">${r.hands.length > 1 ? `Hand ${r.active + 1} of ${r.hands.length} · ` : ""}H hit · S stand · D double · P split · R surrender</div>`;
    } else {
      $("cs-bar").innerHTML = CHIPS.map((v) => `<button class="cs-chip" data-chip="${v}" aria-label="Add $${v}"${busy || bet + v > Math.min(lim.max, cash) ? " disabled" : ""}><img src="${art(`chips/${v}.webp`)}" alt=""></button>`).join("")
        + `<button class="cs-btn" data-a="clear"${bet && !busy ? "" : " disabled"}>Clear</button>`
        + (lastBet && !bet ? `<button class="cs-btn" data-a="rebet"${lastBet <= cash && !busy ? "" : " disabled"}>Rebet ${money(lastBet)}</button>` : "")
        + `<button class="cs-btn go" data-a="deal"${bet >= lim.min && bet <= cash && !busy ? "" : " disabled"}>Deal</button>`
        + `<div class="cs-note">Bets ${money(lim.min)} to ${money(lim.max)} · blackjack pays 3:2 · dealer stands on 17 · split up to ${lim.maxHands ?? 4} hands · insurance pays 2:1</div>`;
    }
  }
  // one request at a time, and nothing more until its cards have all been dealt (no spamming Deal or Hit)
  async function ask(action: string, extra: Record<string, unknown> = {}): Promise<void> {
    if (busy || closed) return;
    busy = true; drawBar();
    try {
      const before = st?.round ?? null;
      const a = readAnswer(await Api.post<Answer | Old>("/api/empire/blackjack", { action, ...extra }));
      if (action === "deal") msg("", "");
      st = a;
      $("cs-cash").textContent = money(a.cash);
      const r = a.round;
      await present(r && action === "state" && r.phase === "done" ? null : r, action === "state");
      if (r && r.phase === "done" && action !== "state" && (!before || before.id !== r.id || before.phase !== "done")) {
        const staked = r.hands.reduce((n, h) => n + h.bet * (h.doubled ? 2 : 1), 0) + r.insurance;
        const net = r.payout - staked, many = r.hands.length > 1;
        const line = !many && r.result === "blackjack" ? `Blackjack! +${money(net)}`
          : !many && r.result === "surrender" ? `Surrendered: half back (−${money(-net)})`
          : !many && r.result === "bust" ? `Bust −${money(-net)}`
          : r.insurance && r.dealer.length === 2 && r.dealerTotal === 21 ? `Dealer blackjack · insurance paid 2:1${net === 0 ? ", you break even" : ` (${net > 0 ? "+" : "−"}${money(Math.abs(net))})`}`
          : net > 0 ? `You win +${money(net)}` : net < 0 ? `Dealer wins −${money(-net)}` : "Push: your money back";
        await sleep(250);
        msg(line, net > 0 ? "good" : net < 0 ? "bad" : "even"); play(net > 0 ? "coin" : net < 0 ? "no" : "click");
        lastBet = r.bet; bet = 0;
      }
    } catch (e) {
      // a server without the casino yet (before 097): say so plainly
      if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) { closed = true; $("cs-bar").innerHTML = `<div class="cs-note">The casino opens soon.</div>`; msg("Opening soon", "even"); }
      else msg(e instanceof Error ? e.message : String(e), "bad");
    } finally { busy = false; drawBar(); }
  }
  $("cs-bar").addEventListener("click", (e) => {
    if (busy) return;
    const t = e.target as HTMLElement, chip = t.closest<HTMLButtonElement>("[data-chip]"), btn = t.closest<HTMLButtonElement>("[data-a]");
    if (chip && !chip.disabled) {
      if (view) { msg("", ""); clearTable(); }
      bet += Number(chip.dataset.chip); play("click"); $("cs-stack").innerHTML = stackHtml(bet); $("cs-bet").textContent = money(bet); drawBar(); return;
    }
    if (!btn || btn.disabled) return;
    act(btn.dataset.a!);
  });
  function act(a: string): void {
    if (a === "clear") { bet = 0; msg("", ""); clearTable(); drawBar(); }
    else if (a === "rebet") { bet = lastBet; msg("", ""); clearTable(); drawBar(); }
    else if (a === "deal") void ask("deal", { bet });
    else if (a === "insure") void ask("insurance", { take: true });
    else if (a === "noinsure") void ask("insurance", { take: false });
    else void ask(a);
  }
  addEventListener("keydown", (e) => {
    if (e.key === "Escape") { back(); return; }
    if (busy || e.repeat) return;
    const r = st?.round;
    if (!r || r.phase === "done") { if (e.key === "Enter" && bet >= (st?.limits.min ?? 5)) act("deal"); return; }
    if (r.phase !== "playing") return;
    const k = ({ h: "hit", s: "stand", d: "double", p: "split", r: "surrender" } as Record<string, keyof Round["can"]>)[e.key.toLowerCase()];
    if (k && r.can[k]) act(k);
  });
  // the cards, before the first hand
  const warm = [...["back", "AS", "KH"].map((c) => `cards/${c}.webp`), "table.webp", ...CHIPS.map((v) => `chips/${v}.webp`)];
  await Promise.all(warm.map((p) => new Promise<void>((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(); im.src = art(p); })));
  clearTable();
  await ask("state");
  done();
}
void main();
