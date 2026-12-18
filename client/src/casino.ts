import {openRoom,fractionAt,type TableRoom} from "./casinoRoom.js";
// The casino (client/casino.html; owner, 2026-12-17: "make a casino section with blackjack for now. they can bet
// money"), with the owner's casino art (client/art/casino: the overhead emerald table, a 52-card deck, chips) and their
// animation pack (art/casino/anim, drawn by casinoStage.ts: the dealer, the player, the guests and the chips in motion).
// You walk in on the casino floor (casinoFloor.ts, the owner's walkable-casino pack: walk round, see the others, sit
// down at a table, get up again). Every casino game is here. Blackjack, two ways:
// * alone (migrations 097, 098: POST /api/empire/blackjack): your own dealer, at once;
// * at a shared table (099, POST /api/empire/bjtable; owner: "make blackjack multiplayer so players share a table"):
//   up to five players against one dealer, one round for all, the turns in seat order. The page asks the table
//   about once a second and plays out what changed: bets going down, the deal, every hit, the dealer's draw.
// Roulette (100, roulette.ts, the owner's roulette pack), and the daily prize wheel (prizewheel.ts, moved here from the
// empire's Daily tab). The server deals and keeps the money; this page shows the table and plays the cards out one at a time (owner: "i
// dont want it to be instant"), with every button locked while a card or a chip is moving (no spamming Deal).
import { Blend } from "./blend.js";
import * as Api from "./api.js";
import { reloadIfStale } from "./updater.js";
import { setSafe, watchUpdates } from "./netupdate.js";
import { play } from "./sound.js";
import { Stage, chipsOf, BET, type Pos } from "./casinoStage.js";
import { mountRoulette } from "./roulette.js";
import { mountPrizeWheel } from "./prizewheel.js";
import { mountFloor, type Floor, type TableDef, type Listing } from "./casinoFloor.js";
import { npcSpritesFor, spritesFor } from "./interior.js";
import { pose, sideOfRow, cleanLook, type KianLook, type NpcBody, type Sprites } from "./kian.js";
import { setupInventory } from "./inventory.js";
import { loadWardrobe, loadCatalog, wornPieces, lookOf, drawWalker, houseLook, wardrobe, myPieces, onMyPieces, setMyBody, setMyPieces } from "./npclooks.js";
import { Room, loadRoomConfig, roomsAvailable, guestId } from "./room.js";
import { chatServerUrl, leaveChannel, mountChat } from "./chat.js";   // (chat at a shared table: chat.ts)

type Result = "blackjack" | "win" | "push" | "lose" | "bust" | "surrender" | null;
interface Hand { cards: string[]; bet: number; doubled: boolean; done: boolean; split: boolean; aces: boolean; result: Result; payout: number; total: number; soft: boolean }
interface Can { bet?: boolean; insure?: boolean; hit?: boolean; stand?: boolean; double?: boolean; split?: boolean; surrender?: boolean }
interface Limits { min: number; max: number; blackjackPays: number; maxHands?: number }
// the solo table's answer (098), and 097's one-hand answer before it
interface Round { id: number; bet: number; phase: "insurance" | "playing" | "done"; active: number; hands: Hand[]; insurance: number;
  result: string | null; payout: number; dealer: string[]; dealerTotal: number; can: Can }
interface Answer { round: Round | null; cash: number; limits: Limits }
interface Old { hand: { id: number; bet: number; doubled: boolean; state: "playing" | "done"; result: Result; payout: number;
  cards: string[]; total: number; soft: boolean; dealer: string[]; dealerTotal: number; canDouble: boolean } | null; cash: number; limits: Limits }
// a shared table's answer (099)
interface TSeat { seat: number; name: string; you: boolean; bet: number; insurance: number; insured: boolean; payout: number; result: string | null; active: number; hands: Hand[] }
interface TAnswer { table: { id: number; name: string; min: number; max: number; seats: number }; seat: number | null; cash: number;
  seats: Array<{ seat: number; name: string; you: boolean }>;
  round: { id: number; phase: "betting" | "insurance" | "playing" | "done"; turn: number | null; left: number | null; dealer: string[]; dealerTotal: number; players: TSeat[] } | null;
  can: Can; limits: Limits }
interface Lobby { tables: Array<{ id: number; name: string; min: number; max: number; seats: number; players: string[] }>; seat: { table: number; seat: number } | null; cash: number }

// what the felt shows, from either answer: the seats in play (at their places), the dealer, whose turn it is
interface VSeat { pos: Pos; order: number; hands: Hand[]; active: number }
interface View { id: number; phase: string; dealer: string[]; dealerTotal: number; seats: VSeat[]; turn: Pos | null }

function readAnswer(a: Answer | Old): Answer {
  if ("round" in a) return a;
  const h = a.hand;
  if (!h) return { round: null, cash: a.cash, limits: a.limits };
  const playing = h.state === "playing";
  return { cash: a.cash, limits: a.limits, round: { id: h.id, bet: h.bet, phase: playing ? "playing" : "done", active: 0, insurance: 0, result: h.result, payout: h.payout,
    dealer: h.dealer, dealerTotal: h.dealerTotal, hands: [{ cards: h.cards, bet: h.bet, doubled: h.doubled, done: !playing, split: false, aces: false, result: h.result, payout: h.payout, total: h.total, soft: h.soft }],
    can: { hit: playing, stand: playing, double: playing && h.canDouble } } };
}
const staked = (hs: Array<Pick<Hand, "bet" | "doubled">>): number => hs.reduce((n, h) => n + h.bet * (h.doubled ? 2 : 1), 0);

const CHIPS = [5, 25, 100, 500, 1000];
const DEAL_MS = 330;
const art = (p: string): string => new URL(`art/casino/${p}`, document.baseURI).href;
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const sleep = (ms: number): Promise<void> => new Promise((ok) => window.setTimeout(ok, ms));
const VALUE: Record<string, number> = { A: 11, K: 10, Q: 10, J: 10, T: 10 };
function count(cards: string[]): { total: number; soft: boolean } {
  let t = 0, aces = 0;
  for (const c of cards) { if (c === "??") continue; const r = c.slice(0, -1); t += VALUE[r] ?? Number(r); if (r === "A") aces++; }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { total: t, soft: aces > 0 };
}
const RESULT: Record<string, [string, string]> = { blackjack: ["Blackjack", "good"], win: ["Win", "good"], push: ["Push", "even"], lose: ["Lose", "bad"], bust: ["Bust", "bad"], surrender: ["Surrender", "even"] };
// where each seat's cards sit (centre x, top y), as fractions of the table; the player's chair is the middle
const CARDS: Array<[number, number]> = [[0.75, 0.385], [0.67, 0.5], [0.5, 0.5], [0.33, 0.5], [0.25, 0.385]];
const SHOE: [number, number] = [0.79, 0.25];   // the card shoe in the table art

function styles(): void {
  const el = document.createElement("style");
  el.textContent = `
#casino { position: fixed; inset: 0; display: grid; grid-template-rows: auto 1fr auto; background:
  radial-gradient(62% 76% at 28% 20%, #f7b15e16, transparent 74%),
  radial-gradient(75% 95% at 52% 45%, #184139, #090e17 79%, #06080c); overflow: hidden; }
.cs-top { display: flex; align-items: center; gap: 14px; padding: 14px 18px; position: relative; z-index: 3; }
.cs-top h1 { margin: 0; font: 700 22px Georgia, serif; letter-spacing: .16em; color: #d4a843; }
.cs-top h1 small { display: block; font: 600 11px Inter, system-ui, sans-serif; letter-spacing: .24em; color: #9fb0c2; }
.cs-cash { margin-left: auto; padding: 8px 14px; border-radius: 12px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.12); text-align: right; }
.cs-cash small { display: block; font-size: 10px; letter-spacing: .16em; color: #9fb0c2; text-transform: uppercase; }
.cs-cash b { font-size: 18px; color: #7fe39a; }
.cs-back { width: 40px; height: 40px; border-radius: 50%; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #fff; font: 700 20px system-ui; cursor: pointer; }
.cs-leave { margin-left: auto; padding: 8px 12px; border-radius: 10px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #eef3f8; font: 700 13px system-ui; cursor: pointer; }
.cs-leave + .cs-cash { margin-left: 0; }
.cs-table { position: relative; align-self: start; justify-self: center; width: min(92vw, 960px, calc((100vh - 370px) * 1.3233)); aspect-ratio: 1400 / 1058;
  margin-top: clamp(40px, 9vh, 100px); --cw: clamp(44px, 6.6vw, 74px); }
.cs-table::before { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: url("${art("table.webp")}") center / contain no-repeat;
  filter: drop-shadow(2px 6px 0 #0b121b) drop-shadow(11px 20px 16px #02040acd); }
.cs-table.shared { --cw: clamp(34px, 4.6vw, 54px); }
.cs-table > *:not(canvas) { position: absolute; z-index: 1; }
.cs-dealer { left: 50%; top: 27%; transform: translateX(-50%); display: flex; align-items: center; gap: 10px; }
#cs-seats, #cs-tags { inset: 0; pointer-events: none; }
.cs-seat { position: absolute; transform: translateX(-50%); display: flex; gap: 6px; }
.cs-seat.many { --cw: clamp(28px, 3.6vw, 44px); }
.cs-hand { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 4px 6px 6px; border-radius: 12px; border: 2px solid transparent; transition: border-color .2s, background .2s; }
.cs-hand.active { border-color: rgba(212,168,67,.9); background: rgba(212,168,67,.12); box-shadow: 0 0 22px rgba(212,168,67,.3); }
.cs-hand .meta { display: flex; gap: 4px; align-items: center; }
.cs-res { padding: 2px 8px; border-radius: 999px; font: 900 11px system-ui; letter-spacing: .06em; text-transform: uppercase; animation: cs-pop .25s ease-out both; }
.cs-res.good { background: #1f6b3a; color: #c9ffd8; } .cs-res.bad { background: #6b231f; color: #ffd2cc; } .cs-res.even { background: #5c4a1a; color: #ffe7a8; }
@keyframes cs-pop { from { transform: scale(.4); opacity: 0; } }
.cs-cards { display: flex; height: calc(var(--cw) * 1.4); }
.cs-card { width: var(--cw); aspect-ratio: 240 / 336; margin-left: calc(var(--cw) * -0.42); }
.cs-card:first-child { margin-left: 0; }
.cs-card .in { position: relative; width: 100%; height: 100%; }
.cs-card.deal .in { animation: cs-deal ${DEAL_MS}ms cubic-bezier(.2,.9,.3,1) both; }
.cs-card img { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 6px; box-shadow: 0 1.5px 0 #b2aa94, 2px 4px 4px #02060a66, 5px 10px 14px #02111757; }
@keyframes cs-deal { from { transform: translate(var(--fx, 40vw), var(--fy, -30vh)) rotate(-30deg) scale(.8); } }
.cs-card.flip .in { animation: cs-flip .22s ease-in-out both; }
@keyframes cs-flip { 0% { transform: scaleX(1); } 50% { transform: scaleX(0); } 100% { transform: scaleX(1); } }
.cs-total { min-width: 36px; padding: 2px 8px; border-radius: 999px; background: rgba(4,8,6,.78); border: 1px solid rgba(255,255,255,.18); font: 800 13px system-ui; text-align: center; }
.cs-total:empty { visibility: hidden; }
.cs-tag { position: absolute; transform: translate(-50%, 0); display: flex; flex-direction: column; align-items: center; gap: 2px; white-space: nowrap; }
.cs-tag b { padding: 1px 8px; border-radius: 999px; background: rgba(4,8,6,.8); font: 800 11px system-ui; color: #e8eef5; }
.cs-tag b.you { color: #ffd27a; } .cs-tag i { font: 700 11px system-ui; font-style: normal; color: #ffd27a; text-shadow: 0 1px 2px #000; }
.cs-tag .clock { height: 4px; width: 56px; border-radius: 4px; background: rgba(255,255,255,.15); overflow: hidden; }
.cs-tag .clock span { display: block; height: 100%; width: 100%; background: #d4a843; transition: width .25s linear; }
.cs-msg { left: 50%; top: 45%; transform: translate(-50%, -50%) scale(.9); padding: 10px 22px; border-radius: 14px; font: 900 clamp(18px, 3vw, 30px) system-ui;
  letter-spacing: .04em; background: rgba(6,10,8,.85); border: 1px solid rgba(255,255,255,.16); opacity: 0; transition: opacity .25s, transform .25s; pointer-events: none; white-space: nowrap; z-index: 4 !important; }
.cs-msg.on { opacity: 1; transform: translate(-50%, -50%) scale(1); }
.cs-msg.good { color: #7fe39a; border-color: rgba(127,227,154,.5); } .cs-msg.bad { color: #ff8a7e; border-color: rgba(255,138,126,.5); } .cs-msg.even { color: #ffd27a; }
.cs-bar { position: relative; z-index: 3; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 10px; padding: 12px 16px calc(14px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(transparent, rgba(5,7,9,.85) 30%); }
.cs-chip { width: 58px; height: 58px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; transition: transform .12s; }
.cs-chip img { width: 100%; height: 100%; filter: drop-shadow(0 3px 4px rgba(0,0,0,.5)); }
.cs-chip:hover:not(:disabled) { transform: translateY(-4px); } .cs-chip:disabled { opacity: .35; cursor: default; }
.cs-btn { min-width: 92px; padding: 12px 16px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.07); color: #eef3f8; font: 800 15px system-ui; cursor: pointer; }
.cs-btn.go { background: #d4a843; color: #231a05; border-color: transparent; } .cs-btn:disabled { opacity: .4; cursor: default; }
.cs-note { width: 100%; text-align: center; font-size: 12px; color: #9fb0c2; }
.cs-wait { width: 100%; text-align: center; font: 700 15px system-ui; color: #ffd27a; }
.cs-signin { text-align: center; margin: auto; max-width: 420px; line-height: 1.6; color: #cfe0ee; }
.cs-signin a { color: #4fd1c5; }
.cs-lobby { align-self: center; justify-self: center; width: min(94vw, 900px); display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); padding: 10px; }
.cs-lobby h2 { grid-column: 1 / -1; margin: 0 0 4px; font: 700 18px Georgia, serif; color: #e8d9a8; letter-spacing: .08em; text-align: center; }
.cs-pick { text-align: left; padding: 16px; border-radius: 16px; border: 1px solid rgba(255,255,255,.14); background: linear-gradient(160deg, rgba(31,86,58,.55), rgba(10,20,16,.85)); color: #eef3f8; cursor: pointer; transition: transform .12s, border-color .12s; font: inherit; }
.cs-pick:hover:not(:disabled) { transform: translateY(-3px); border-color: rgba(212,168,67,.7); } .cs-pick:disabled { opacity: .5; cursor: default; }
.cs-pick b { display: block; font: 800 17px system-ui; } .cs-pick span { display: block; margin-top: 4px; font-size: 13px; color: #b9c7d3; }
.cs-pick .who { margin-top: 10px; display: flex; gap: 4px; flex-wrap: wrap; }
.cs-pick .who i { font-style: normal; font-size: 11px; padding: 2px 7px; border-radius: 999px; background: rgba(255,255,255,.1); }
.cs-pick .seats { margin-top: 8px; display: flex; gap: 4px; } .cs-pick .seats u { width: 14px; height: 14px; border-radius: 50%; border: 2px solid #d4a843; text-decoration: none; box-sizing: border-box; }
.cs-pick .seats u.on { background: #d4a843; }
.cs-pick.solo { background: linear-gradient(160deg, rgba(91,66,20,.55), rgba(20,14,6,.85)); }
.cs-pick.roulette { grid-column: 1 / -1; min-height: 150px; padding-right: 300px; background: url("${art("roulette/floor-roulette.webp")}") right 10px center / auto 150% no-repeat, linear-gradient(160deg, rgba(110,24,44,.6), rgba(24,8,14,.9)); }
.cs-pick.roulette b { font-size: 22px; }
.cs-pick.wheel { grid-column: 1 / -1; background: radial-gradient(70% 140% at 92% 50%, rgba(244,210,122,.35), transparent 60%), linear-gradient(160deg, rgba(90,66,18,.6), rgba(22,16,6,.9)); }
#casino.rl { background: radial-gradient(120% 100% at 50% 20%, #4a1426, #1a0710 75%); }
.rl-stage { position: relative; align-self: center; justify-self: center; width: min(98vw, calc((100vh - 190px) * 1.5385)); aspect-ratio: 2880 / 1872; }
.rl-stage canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: manipulation; }
.rl-banner { position: absolute; left: 30%; top: 80%; transform: translateX(-50%) scale(.9); padding: 8px 20px; border-radius: 14px; font: 900 clamp(16px, 2.4vw, 26px) system-ui; white-space: nowrap;
  background: rgba(10,6,10,.85); border: 1px solid rgba(255,255,255,.16); opacity: 0; transition: opacity .25s, transform .25s; pointer-events: none; }
.rl-banner.on { opacity: 1; transform: translateX(-50%) scale(1); }
.rl-banner.good { color: #7fe39a; } .rl-banner.bad { color: #ff8a7e; } .rl-banner.even { color: #ffd27a; }
.cs-chip.on { transform: translateY(-6px); filter: drop-shadow(0 0 8px rgba(255,210,110,.9)); }
@media (max-width: 640px) { .cs-pick.roulette { padding-right: 16px; background-size: auto 90%, auto; background-position: right -40px center, 0 0; } }
@media (max-width: 640px) { .cs-chip { width: 46px; height: 46px; } .cs-btn { min-width: 70px; padding: 10px 10px; } .cs-table { width: min(94vw, calc((100vh - 380px) * 1.3233)); } }`;
  document.head.append(el);
}

function cardHtml(c: string): string {
  const down = c === "??";
  return `<div class="cs-card${down ? " down" : ""}"><div class="in"><img src="${art(`cards/${down ? "back" : c}.webp`)}" alt="${down ? "face down" : esc(c)}"></div></div>`;
}
const chipBar = (bet: number, cash: number, lim: Limits, off: boolean, extra: string): string =>
  CHIPS.map((v) => `<button class="cs-chip" data-chip="${v}" aria-label="Add $${v}"${off || bet + v > Math.min(lim.max, cash) ? " disabled" : ""}><img src="${art(`chips/${v}.webp`)}" alt=""></button>`).join("") + extra;
const playBar = (can: Can, off: boolean, note: string): string => {
  const b = (k: keyof Can, label: string, go = false): string => `<button class="cs-btn${go ? " go" : ""}" data-a="${k}"${can[k] && !off ? "" : " disabled"}>${label}</button>`;
  return b("hit", "Hit", true) + b("stand", "Stand") + b("double", "Double") + b("split", "Split") + b("surrender", "Surrender") + `<div class="cs-note">${note}H hit · S stand · D double · P split · R surrender</div>`;
};
// the line over the table when your round ends
function resultLine(stake: number, payout: number, results: Result[], insured: boolean, dealerBj: boolean): [string, string] {
  const net = payout - stake, one = results.length === 1 ? results[0] : null;
  const line = one === "blackjack" ? `Blackjack! +${money(net)}` : one === "surrender" ? `Surrendered: half back (−${money(-net)})` : one === "bust" ? `Bust −${money(-net)}`
    : insured && dealerBj ? `Dealer blackjack · insurance paid 2:1${net === 0 ? ", you break even" : ` (${net > 0 ? "+" : "−"}${money(Math.abs(net))})`}`
    : net > 0 ? `You win +${money(net)}` : net < 0 ? `Dealer wins −${money(-net)}` : "Push: your money back";
  return [line, net > 0 ? "good" : net < 0 ? "bad" : "even"];
}

let chatUrl: string | null = null;
const sitChat = (ch: string): void => { if (Api.signedIn()) mountChat({ place: "casino", primary: { ch, label: "Table" }, server: chatUrl ?? chatServerUrl({}), enterKey: false }); };
async function main(): Promise<void> {
  if (await reloadIfStale()) return;
  try {
    const r = await fetch("config.json");
    if (r.ok) { const cfg = await r.json() as { api?: string; gameserver?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string } }; if (cfg.api) Api.setBase(cfg.api); if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key); if (cfg.rpc) Api.setRpc(cfg.rpc); chatUrl = chatServerUrl(cfg); }
  } catch { /* the same site */ }
  // chat (chat.ts): Party, Global and DMs on the floor, and the table's own channel while you sit at one (Enter is the
  // casino's: the chat opens with its button here)
  if (Api.signedIn()) mountChat({ place: "casino", server: chatUrl ?? chatServerUrl({}), enterKey: false });
  styles();
  const root = document.getElementById("casino")!;
  const loading = document.getElementById("cs-loading");
  const done = (): void => { loading?.classList.add("gone"); window.setTimeout(() => loading?.remove(), 500); };
  const toMap = (): void => { location.href = new URL("./", document.baseURI).href; };
  if (!Api.signedIn()) {
    root.innerHTML = `<div class="cs-signin"><h2>The casino</h2><p>Play on the map first (as a guest or with an account), then come back: the bets are in your own cash.</p><p><a href="./">Back to the map</a></p></div>`;
    done(); return;
  }
  const warm = [...["back", "AS", "KH"].map((c) => `cards/${c}.webp`), "table.webp", ...CHIPS.map((v) => `chips/${v}.webp`)];
  await Promise.all(warm.map((p) => new Promise<void>((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(); im.src = art(p); })));

  // ---- the page's frame: the header, then the room ----
  let mode: "floor" | "lobby" | "solo" | "table" | "roulette" | "wheel" = "floor";
  let roomView:TableRoom|null=null, closing=false, observing=false, visit=0;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cover:HTMLCanvasElement|null=null;
  function reveal(){
    const c=cover;cover=null;if(!c)return;
    const a=c.animate([{opacity:1,transform:"scale(1)"},{opacity:0,transform:"scale(1.18)"}],{duration:440,easing:"ease-in-out"});
    a.onfinish=a.oncancel=()=>c.remove();
  }
  async function leaveRoom(){
    if(closing||mode==="floor")return;
    closing=true;visit++;
    leaveChannel();
    root.inert=true;
    if(mode==="table"&&!observing)void Api.post("/api/empire/bjtable",{action:"leave"}).catch(()=>{});
    // (your own seat is free now: off the floor's roster at once, never a stand-in on the stool you leave)
    for(const [k,o] of occ){const i=o.names.indexOf(myName());if(i>=0)occ.set(k,{names:o.names.filter(n=>n!==myName()),max:o.max,...(o.seats?{seats:o.seats.filter(a=>a.name!==myName())}:{})});}
    pollSerial++;
    leave?.();leave=null;
    try{
      if(roomView){
        await roomView.exit();
        floor.show();
        if(!reduced)await root.animate([{opacity:1,transform:"scale(1)"},{opacity:0,transform:"scale(.88)"}],{duration:370,easing:"ease-in-out",fill:"forwards"}).finished.catch(()=>{});
      }
    }finally{
      root.getAnimations().forEach(a=>a.cancel());
      root.inert=false;closing=false;
      home();
      window.setTimeout(()=>{void pollTables();},700);   // (who sits where now, once your leave has reached the server)
    }
  }
  function view(key:string,take?:()=>void){
    roomView?.destroy();
    roomView=openRoom(root,floor,key,take);
    reveal();
  }
  let leave: (() => void) | null = null;   // ends the current room (its loops and keys)
  const $ = (id: string): HTMLElement => document.getElementById(id)!;
  function frame(title: string, sub: string, withLeave: boolean): void {
    root.innerHTML = `<header class="cs-top"><button class="cs-back" id="cs-back" aria-label="Back">←</button>
        <h1>${esc(title)}<small>${esc(sub)}</small></h1>${withLeave ? `<button class="cs-leave" id="cs-leave">Leave table</button>` : ""}
        <div class="cs-cash"><small>Cash on you</small><b id="cs-cash">…</b></div></header>`;
    $("cs-back").addEventListener("click",()=>{void leaveRoom();});
  }
  addEventListener("keydown",(e)=>{if(e.key==="Escape"&&mode!=="floor"&&!e.repeat){e.preventDefault();void leaveRoom();}});

  // ---- the floor: where you walk in, and where every game puts you back (where you stood) ----
  const meP = await Api.get<{ id: number; username: string; cash: number }>("/api/me").catch(() => null);
  await loadRoomConfig();
  const floorRoom = roomsAvailable() ? new Room("casino-floor", { id: meP ? `p${meP.id}` : guestId(), name: meP?.username ?? "Player" }) : null;
  // a newer build (deployed, or in use by players on the floor): reload on the floor, never in the middle of a game
  watchUpdates(floorRoom); setSafe(() => mode === "floor");
  const refreshCash = (): void => { void Api.get<{ cash: number }>("/api/empire/overview").then((o) => floor.setCash(o.cash)).catch(() => {}); };
  // your inventory, the same as everywhere (owner: "allow user to access inventory in casino")
  const say = (text: string, tone?: boolean | "good" | "bad"): void => {
    let box = document.getElementById("cs-toasts");
    if (!box) { box = document.createElement("div"); box.id = "cs-toasts"; box.style.cssText = "position:fixed;left:50%;bottom:90px;transform:translateX(-50%);z-index:60;display:grid;gap:6px;pointer-events:none"; document.body.append(box); }
    const t = document.createElement("div"); t.textContent = text;
    t.style.cssText = `padding:8px 14px;border-radius:12px;background:rgba(10,14,16,.92);border:1px solid ${tone === "bad" || tone === true ? "#e0584c" : "#4fd1c5"};color:#eef3f8;font:600 13px system-ui`;
    box.append(t); window.setTimeout(() => t.remove(), 2600);
  };
  const inv = setupInventory({ post: Api.post, get: Api.get, toast: say, message: (e) => (e instanceof Error ? e.message : String(e)),
    onCash: (c) => floor.setCash(c), who: () => ({ name: meP?.username ?? "Player", level: 1 }) });
  // health, hunger, thirst and energy, bottom left, as everywhere (kept up to date)
  void inv.peek(); window.setInterval(() => { if (!document.hidden) void inv.peek(); }, 30000);
  // ---- the people on the floor: your own character (owner: "the character should match the players character"), and
  // each other player's, from what they tell the live room (their look, and the wardrobe pieces they wear). Clothes the
  // wardrobe draws (the OD Wardrobe pack, npclooks.ts) dress whoever wears them; then the house's people are drawn in
  // the wardrobe too while you are (one model for everyone on your screen). Wearing none: the 3D character.
  interface Looks { lk: KianLook; o: string[] }
  let mine: Looks | null = null;
  const sprites = new Map<string, Sprites | null>();
  const playerReady=(async () => {
    const [l, v] = await Promise.allSettled([Api.get<{ look: unknown }>("/api/empire/look"), Api.post<{ me: { items: Array<{ slot: number; kind: string; look?: string | null }> } }>("/api/inv/me", {}), loadCatalog()]);
    const lk = cleanLook(l.status === "fulfilled" ? l.value.look : {});
    setMyBody(lk.body ?? 0);
    const o = v.status === "fulfilled" ? wornPieces(v.value.me.items) : [];
    setMyPieces(o);
    mine = { lk, o };
    floorRoom?.track({ lk, o });
    // Start the avatar in parallel with the room textures. Avoid showing a
    // different body while the first walks and the wardrobe are decoding.
    const [sp] = await Promise.all([spritesFor(lk), loadWardrobe()]);
    sprites.set(JSON.stringify(lk), sp);
  })().catch(()=>{});
  // (a change of clothes in the inventory: you, and what the others see of you)
  onMyPieces(() => { if (!mine) return; mine = { ...mine, o: myPieces() }; floorRoom?.track({ lk: mine.lk, o: mine.o }); });
  const npcSp = new Map<NpcBody, Sprites | null>();
  function npcOf(name: NpcBody): Sprites | null {
    if (!npcSp.has(name)) { npcSp.set(name, null); void npcSpritesFor(name).then((sp) => npcSp.set(name, sp)).catch(() => npcSp.delete(name)); }
    return npcSp.get(name) ?? null;
  }
  function spritesOf(lk: KianLook): Sprites | null {
    const key = JSON.stringify(lk);
    if (!sprites.has(key)) { sprites.set(key, null); void spritesFor(lk).then((sp) => sprites.set(key, sp)).catch(() => sprites.delete(key)); }
    return sprites.get(key) ?? null;
  }
  function looksOf(id: string | null): Looks | null {
    if (id === null) return mine ?? { lk: cleanLook({}), o: [] };   // (your look not loaded yet: the game's default character)
    const m = floorRoom?.members.get(id) as { lk?: unknown; o?: unknown } | undefined;
    // (a player whose look has not come through yet, or an older copy of the game that sends none: the game's own default
    // character, never the floor pack's stand-in, so nobody shows up as "the old character")
    if (!m?.lk) return { lk: cleanLook({}), o: [] };
    const o = Array.isArray(m.o) ? (m.o as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 5) : [];
    return { lk: cleanLook(m.lk), o };
  }
  // someone on the wardrobe's live rig (in what they wear, the basics in an empty slot), or null until it is in (the 3D
  // character meanwhile)
  const fitOf = (who: Looks): WardrobeLook | null => lookOf(who.o, who.lk.body ?? 0);
  const meDressed = (): boolean => !!wardrobe();
  // (each person's own kept pose, npclooks.ts drawActor: the floor's many people are posed a few at a time)
  const actors = new Map<string, object>();
  const actorOf = (k: string): object => { let o = actors.get(k); if (!o) { o = {}; actors.set(k, o); } return o; };
  // each person on the floor (you and the others) blends from one action or direction to the next (blend.ts)
  const blends = new Map<string, Blend>();
  function paintPerson(g: CanvasRenderingContext2D, id: string | null, x: number, y: number, dir: number, moving: boolean, phase: number, h: number, running = false): boolean {
    const k = id ?? "me";
    let b = blends.get(k);
    if (!b) { b = new Blend(); blends.set(k, b); }
    return b.draw(g, x, y, h, (c) => (paintRaw(c, id, x, y, dir, moving, phase, h, running) ? `${moving ? running ? "run" : "walk" : "idle"}:${dir}` : null));
  }
  function paintRaw(g: CanvasRenderingContext2D, id: string | null, x: number, y: number, dir: number, moving: boolean, phase: number, h: number, running = false): boolean {
    const who = looksOf(id);
    if (!who) return false;
    const wl = fitOf(who);
    if (wl && drawWalker(g, wl, dir, moving, running, phase, performance.now() / 1000, x, y, h, id === null ? undefined : actorOf("p:" + id))) return true;
    const sp = spritesOf(who.lk);
    if (!sp) return false;
    const t=performance.now()/1000;
    if (!moving && sp.stand8?.[dir] && sp.w8) {
      const width=h*sp.w8/sp.h;
      const height=h*(1+.003*Math.sin(t*2.42));
      g.drawImage(sp.stand8[dir]!, x-width/2, y-height, width, height);
      return true;
    }
    const { img, w } = pose(sp, moving, dir, sideOfRow(dir, 0), phase * 8, t, h);
    g.drawImage(img, x - w / 2, y - h, w, h);
    return true;
  }
  // who sits at each table, from the servers (the signs over the tables, and full tables turning you away)
  // (seats: who sits in which seat, when a table's own state said so; the listing has names in seat order only, so the
  // seat numbers are kept while the names stay the same)
  type Occ = { names: string[]; max: number; seats?: Array<{ seat: number; name: string }> };
  const occ = new Map<string, Occ>();
  const myName = (): string => meP?.username ?? "Player";
  function setOcc(key: string, names: string[], max: number): void {
    const old = occ.get(key);
    // (someone left: the others keep their seat numbers; someone new: unknown until the table's state says)
    const known = new Map((old?.seats ?? []).map((a) => [a.name, a.seat]));
    const all = names.every((n) => known.has(n));
    occ.set(key, { names, max, ...(all && old?.seats ? { seats: names.map((name) => ({ seat: known.get(name)!, name })) } : {}) });
  }
  let pollSerial = 0;
  async function pollTables(): Promise<void> {
    const serial = ++pollSerial;
    const [b, r] = await Promise.allSettled([
      Api.post<{ tables: Listing[] }>("/api/empire/bjtable", { action: "tables" }),
      Api.post<{ tables: Listing[] }>("/api/empire/rltable", { action: "tables" })]);
    if (serial !== pollSerial) return;   // (a newer poll went out: its answer is the one to keep)
    if (b.status === "fulfilled") for (const t of b.value.tables) setOcc(`bj:${t.id}`, t.players, t.seats);
    if (r.status === "fulfilled") for (const t of r.value.tables) setOcc(`rl:${t.id}`, t.players, t.seats);
    floor.directoryData(b.status==="fulfilled" ? b.value.tables : undefined, r.status==="fulfilled" ? r.value.tables : undefined);
  }
  void pollTables(); window.setInterval(() => { if (mode === "floor" && !document.hidden) void pollTables(); }, 3000);
  const floor: Floor = mountFloor({
    name: meP?.username ?? "Player", room: floorRoom,
    // the house's people, drawn with the game's own characters (the man or the woman, by who they are in the pack)
    paintNpc: (g, skin, x, y, dir, moving, phase, h) => {
      let seed = 0; for (const c of skin) seed = (seed * 31 + c.charCodeAt(0)) >>> 0;
      // (a seated player who is not in the live room, "guest:<name>": a guest of their own, the same each time)
      const body = ["gold", "violet", "lady", "dealer"].includes(skin) ? 1 : skin.startsWith("guest:") ? (seed >>> 3) % 2 : 0;
      // the house's people in the game's updated 3D models, as the players are drawn (owner: "the npcs dont match players",
      // "use all the updated models for 3d"): the man or the woman, and about a third of the guests in the 3D passers-by's jackets
      const staff = skin === "dealer" || skin === "ruby";
      // while you are dressed in the wardrobe, so are they: the staff in the house uniform, the guests in their own clothes
      const hl = meDressed() ? houseLook("floor:" + skin, staff ? "staff" : "civilian", seed, body as 0 | 1) : null;
      if (hl && drawWalker(g, hl, dir, moving, false, phase, performance.now() / 1000 + x * 0.003, x, y, h, actorOf("n:" + skin + ":" + Math.round(h) + ":" + dir + ":" + (moving ? 1 : 0)))) return true;
      const alt: NpcBody | null = !staff && (seed >>> 5) % 3 === 0 ? (body === 1 ? "bomber-female" : "varsity-male") : null;
      const sp = alt ? npcOf(alt) : spritesOf({ ...cleanLook({}), body } as KianLook);
      if (!sp) return false;
      const t = performance.now() / 1000 + x * 0.01;
      if (!moving && sp.stand8?.[dir] && sp.w8) {
        const width = h * sp.w8 / sp.h, height = h * (1 + .003 * Math.sin(t * 2.42));
        g.drawImage(sp.stand8[dir]!, x - width / 2, y - height, width, height);
        return true;
      }
      const { img, w } = pose(sp, moving, dir, sideOfRow(dir, 0), phase * 8, t, h);
      g.drawImage(img, x - w / 2, y - h, w, h);
      return true;
    },
    heroReady: () => { const who = looksOf(null); return !!spritesOf({ ...cleanLook({}), body: 0 } as KianLook) && !!spritesOf({ ...cleanLook({}), body: 1 } as KianLook) && !!mine && !!who && (!!wardrobe() || !!spritesOf(who.lk)); },
    inventory: () => { if (inv.shown()) inv.close(); else void inv.open(); },
    busy: () => inv.shown(),
    table: async (t:TableDef,watch=false)=>{
      await floor.focus(t.key);
      const cv=document.querySelector<HTMLCanvasElement>("canvas.cf-room");
      if(cv&&!reduced){
        cover=document.createElement("canvas");cover.width=cv.width;cover.height=cv.height;
        cover.style.cssText="position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:10";
        cover.getContext("2d")!.drawImage(cv,0,0);document.body.append(cover);
      }
      if(t.kind==="roulette")void roulette(t.id,watch);else void table(t.id,watch);
    },
    occupancy: (t) => occ.get(t.key) ?? null,
    // who sits in which seat of one table: its state (099 bjt_json / 101 rlt_json 'seats'), which anyone may read
    seats: async (t) => {
      try {
        const a = await Api.post<{ table: { id: number; seats: number }; seats: Array<{ seat: number; name: string }> }>(t.kind === "roulette" ? "/api/empire/rltable" : "/api/empire/bjtable", { action: "state", table: t.id });
        if (a.table?.id !== t.id || !Array.isArray(a.seats)) return null;   // (the answer is about your own table, not this one)
        const seats = a.seats.map((s) => ({ seat: Number(s.seat), name: String(s.name) }));
        occ.set(t.key, { names: seats.map((s) => s.name), max: occ.get(t.key)?.max ?? a.table.seats, seats });
        return seats;
      } catch { return null; }
    },
    // take a seat at a table now, before the walk to it (099/101 'join': the lowest free seat, the same answer again
    // when the table opens), so the stool you walk to is the server's seat; null when it could not
    join: async (t) => {
      try {
        const bj = t.kind !== "roulette";
        const a = await Api.post<{ table: { id: number; seats: number }; seat: number | null; seats: Array<{ seat: number; name: string }> }>(bj ? "/api/empire/bjtable" : "/api/empire/rltable", { action: "join", table: t.id });
        if (a.table?.id !== t.id || a.seat == null) return null;
        void Api.post(bj ? "/api/empire/rltable" : "/api/empire/bjtable", { action: "leave" }).catch(() => {});   // (one table at a time)
        if (Array.isArray(a.seats)) { const seats = a.seats.map((s) => ({ seat: Number(s.seat), name: String(s.name) })); occ.set(t.key, { names: seats.map((s) => s.name), max: occ.get(t.key)?.max ?? a.table.seats, seats }); }
        return Number(a.seat);
      } catch { return null; }
    },
    paint: paintPerson, playerReady,
    // a player's look, for the 3D figures at the tables (casinoCast.ts)
    lookOf: (id) => { const w = looksOf(id); return w ? { lk: w.lk, dressed: !!fitOf(w), o: w.o } : null; },
    wheel: () => void prizeWheel(), map: toMap,
  });
  // a room opens over the floor (which waits, hidden), and closes back onto it
  function enter(): void { floor.hide(); root.hidden = false; }
  function home(): void {
    visit++;roomView?.destroy();roomView=null;reveal();observing=false;
    leave?.(); leave = null; mode = "floor"; root.hidden = true; root.innerHTML = ""; root.className = "";
    history.replaceState(null, "", location.pathname + location.search);
    floor.show(); refreshCash();
  }

  // ---- the lobby: alone, or one of the shared tables ----
  async function lobby(only: "" | "blackjack" = ""): Promise<void> {
    leave?.(); leave = null; mode = "lobby"; enter(); history.replaceState(null, "", "#tables");
    frame(only ? "BLACKJACK" : "CASINO", only ? "CHOOSE A TABLE" : "OPENDISTRICT", false);
    root.insertAdjacentHTML("beforeend", `<main class="cs-lobby" id="cs-lobby"><h2>Wheels</h2><h2>Blackjack</h2></main><footer class="cs-bar"><div class="cs-note" id="cs-lnote"></div></footer>`);
    let alive = true, first = true;
    leave = () => { alive = false; };
    const draw = (l: Lobby | null, err = ""): void => {
      $("cs-cash").textContent = l ? money(l.cash) : "…";
      const tables = l?.tables ?? [];
      $("cs-lobby").innerHTML = (only ? "" : `<h2>Wheels</h2>
        <button class="cs-pick game roulette" data-game="roulette"><b>Roulette</b><span>European single zero · $5 to $10,000 a spin</span><span>Straight up pays 35 to 1</span></button>
        <button class="cs-pick game wheel" data-game="wheel"><b>Prize wheel</b><span>A free spin every day</span><span>Cash, XP, crates and a jackpot</span></button>`) + `
        <h2>Blackjack</h2>
        <button class="cs-pick solo" data-solo="1"><b>Play alone</b><span>Your own dealer · $5 to $5,000</span><span>Deal whenever you like</span></button>`
        + tables.map((t) => `<button class="cs-pick" data-table="${t.id}"${t.players.length >= t.seats ? " disabled" : ""}><b>${esc(t.name)}</b><span>${money(t.min)} to ${money(t.max)} · shared table</span>
            <div class="seats">${Array.from({ length: t.seats }, (_, i) => `<u class="${i < t.players.length ? "on" : ""}"></u>`).join("")}</div>
            <div class="who">${t.players.length ? t.players.map((p) => `<i>${esc(p)}</i>`).join("") : `<i>Empty: start it off</i>`}</div></button>`).join("");
      $("cs-lnote").textContent = err || (l ? "Shared tables: up to five players, one dealer, one round for everyone." : "");
    };
    draw(null);
    $("cs-lobby").addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>(".cs-pick");
      if (!b || b.disabled) return;
      play("click");
      if (b.dataset.game === "roulette") void roulette(); else if (b.dataset.game === "wheel") void prizeWheel(); else if (b.dataset.solo) void solo(); else void table(Number(b.dataset.table));
    });
    while (alive) {
      try {
        const l = await Api.post<Lobby>("/api/empire/bjtable", { action: "tables" });
        if (!alive) return;
        if (first && l.seat) { void table(l.seat.table); return; }   // back at the table you sat at (a reload)
        draw(l);
      } catch (e) {
        if (!alive) return;
        const missing = (e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message));
        draw(null, missing ? "Shared tables open soon. You can still play alone." : (e instanceof Error ? e.message : String(e)));
      }
      first = false;
      for (let i = 0; i < 8 && alive; i++) await sleep(500);
    }
  }

  // ---- the felt, for both rooms: the cards dealt one at a time (the chips are the stage's) ----
  function felt(shared: boolean): { stage: Stage; present: (v: View | null, instant: boolean) => Promise<void>; clear: () => void; msg: (t: string, k: string) => void } {
    root.insertAdjacentHTML("beforeend", `<main class="cs-table${shared ? " shared" : ""}" id="cs-table">
        <div class="cs-dealer"><div class="cs-cards" id="cs-dealer"></div><div class="cs-total" id="cs-dtotal"></div></div>
        <div id="cs-seats"></div><div id="cs-tags"></div><div class="cs-msg" id="cs-msg"></div></main>
      <footer class="cs-bar" id="cs-bar"></footer>`);
    const tableEl = $("cs-table"), stage = new Stage(tableEl);
    let view: { id: number; dealer: string[]; seats: Map<Pos, string[][]> } | null = null;
    const msg = (text: string, kind: string): void => { if(!tableEl.isConnected)return; const el = $("cs-msg"); el.textContent = text; el.className = `cs-msg${text ? " on" : ""} ${kind}`; };
    const seatEl = (p: Pos): HTMLElement | null => tableEl.querySelector<HTMLElement>(`.cs-seat[data-pos="${p}"]`);
    const handCards = (p: Pos, i: number): HTMLElement => seatEl(p)!.children[i]!.querySelector<HTMLElement>(".cs-cards")!;
    function totals(): void {
      if(!tableEl.isConnected)return;
      $("cs-dtotal").textContent = view && view.dealer.length ? String(count(view.dealer).total) : "";
      view?.seats.forEach((hs, p) => hs.forEach((cs, i) => {
        const el = seatEl(p)?.children[i]?.querySelector(".cs-total");
        if (el) { const t = count(cs); el.textContent = cs.length ? `${t.soft && t.total < 21 ? "soft " : ""}${t.total}` : ""; }
      }));
    }
    function seatDom(pos: Pos, shown: string[][]): void {
      let el = seatEl(pos);
      if (!el) {
        el = document.createElement("div"); el.className = "cs-seat"; el.dataset.pos = String(pos);
        const [x, y] = CARDS[pos]!; el.style.left = `${x * 100}%`; el.style.top = `${y * 100}%`;
        $("cs-seats").append(el);
      }
      el.classList.toggle("many", shown.length > 1);
      el.innerHTML = shown.map((cs) => `<div class="cs-hand"><div class="cs-cards">${cs.map((c) => cardHtml(c)).join("")}</div><div class="meta"><span class="cs-total"></span></div></div>`).join("");
    }
    function clear(): void { view = null; $("cs-dealer").innerHTML = ""; $("cs-seats").innerHTML = ""; totals(); }
    // one card from the shoe: it travels face down and turns over where it lands (the hole card stays down)
    async function deal(into: HTMLElement, c: string, instant: boolean): Promise<void> {
      into.insertAdjacentHTML("beforeend", cardHtml(instant ? c : "??"));
      if (instant) return;
      const el = into.lastElementChild as HTMLElement,r=el.getBoundingClientRect();
      const [u,v]=fractionAt(tableEl,r.left+r.width/2,r.top+r.height/2);
      root.dispatchEvent(new CustomEvent("od-play",{detail:{action:"deal",value:1}}));
      el.style.setProperty("--fx", `${(SHOE[0]-u)*tableEl.clientWidth}px`);
      el.style.setProperty("--fy", `${(SHOE[1]-v)*tableEl.clientHeight}px`);
      el.classList.add("deal"); play("click");
      await sleep(DEAL_MS);
      if (c !== "??") await turn(el, c);
    }
    async function turn(el: HTMLElement, c: string): Promise<void> {
      const im = el.querySelector<HTMLImageElement>("img")!;
      el.classList.remove("down", "deal"); void el.offsetWidth; el.classList.add("flip");
      await sleep(110); im.src = art(`cards/${c}.webp`); im.alt = c; await sleep(110);
    }
    async function present(v: View | null, instant: boolean): Promise<void> {
      if(!tableEl.isConnected)return;
      if (!v) { clear(); return; }
      const order = [...v.seats].sort((a, b) => a.order - b.order);
      if (!view || view.id !== v.id) { clear(); view = { id: v.id, dealer: [], seats: new Map() }; }
      const cur = view;
      for (const s of order) if (!cur.seats.has(s.pos)) { cur.seats.set(s.pos, [[]]); seatDom(s.pos, [[]]); }
      // the deal: one card each in seat order, the dealer's, again, the hole card
      if (!cur.dealer.length && v.dealer.length >= 2) {
        for (let pass = 0; pass < 2; pass++) {
          for (const s of order) {
            const c = s.hands[0]?.cards[pass], hs = cur.seats.get(s.pos)!;
            if (!c || hs.length !== 1 || hs[0]!.length > pass) continue;
            await deal(handCards(s.pos, 0), c, instant); if(!tableEl.isConnected)return; hs[0]!.push(c); totals();
            if (!instant) await sleep(DEAL_MS * 0.3); if(!tableEl.isConnected)return;
          }
          const c = pass === 0 ? v.dealer[0]! : (v.dealer[1] ?? "??");
          await deal($("cs-dealer"), c, instant); if(!tableEl.isConnected)return; cur.dealer.push(c); totals();
          if (!instant) await sleep(DEAL_MS * 0.3); if(!tableEl.isConnected)return;
        }
      }
      // splits (the pair parts into two hands) and every card since, seat by seat
      for (const s of order) {
        let hs = cur.seats.get(s.pos)!;
        if (hs.length !== s.hands.length) {
          const old = hs.map((h) => h.join());
          hs = s.hands.map((h, i) => (old.includes(h.cards.join()) ? [...h.cards] : hs.length === 1 && i === 0 && !hs[0]!.length ? [] : h.cards.slice(0, 1)));
          cur.seats.set(s.pos, hs); seatDom(s.pos, hs); totals();
          if (!instant && hs.length > 1) { play("click"); await sleep(DEAL_MS); if(!tableEl.isConnected)return; }
        }
        for (let i = 0; i < s.hands.length; i++) {
          const want = s.hands[i]!.cards, have = hs[i]!;
          for (let k = have.length; k < want.length; k++) { await deal(handCards(s.pos, i), want[k]!, instant); if(!tableEl.isConnected)return; have.push(want[k]!); totals(); if (!instant) await sleep(DEAL_MS * 0.3); if(!tableEl.isConnected)return; }
        }
      }
      // the dealer: the hole card turned over, then what they draw, one by one
      for (let i = 0; i < v.dealer.length; i++) {
        const c = v.dealer[i]!;
        if (i < cur.dealer.length) {
          if (cur.dealer[i] === "??" && c !== "??") {
            if (!instant) await sleep(DEAL_MS * 1.2); if(!tableEl.isConnected)return;
            const el = $("cs-dealer").children[i] as HTMLElement;
            if (instant) { el.querySelector<HTMLImageElement>("img")!.src = art(`cards/${c}.webp`); el.classList.remove("down"); } else await turn(el, c); if(!tableEl.isConnected)return;
            cur.dealer[i] = c; totals();
          }
        } else { if (!instant) await sleep(DEAL_MS * 1.4); if(!tableEl.isConnected)return; await deal($("cs-dealer"), c, instant); if(!tableEl.isConnected)return; cur.dealer.push(c); totals(); }
      }
      // whose hand is up, and each hand's result once the round is over
      for (const s of v.seats) {
        const el = seatEl(s.pos);
        if (!el) continue;
        [...el.children].forEach((h, i) => {
          h.classList.toggle("active", v.turn === s.pos && i === s.active && v.phase === "playing");
          const res = s.hands[i]?.result, meta = h.querySelector(".meta")!;
          meta.querySelector(".cs-res")?.remove();
          if (res && (v.phase === "done" || res === "surrender")) { const [t, k] = RESULT[res] ?? [res, "even"]; meta.insertAdjacentHTML("beforeend", `<span class="cs-res ${k}">${t}</span>`); }
        });
      }
      if (v.phase === "done") $("cs-dtotal").textContent = String(v.dealerTotal);
    }
    return { stage, present, clear, msg };
  }

  // ---- alone at the table ----
  async function solo(): Promise<void> {
    leave?.(); leave = null; mode = "solo"; enter(); history.replaceState(null, "", "#solo");
    frame("BLACKJACK", "PLAYING ALONE", false);
    const f = felt(false);
    view("bj:solo");
    roomView?.roster([{seat:3,name:"You",you:true}],3);
    f.stage.seat([null, null, null, null, null], true);
    let st: Answer | null = null, bet = 0, lastBet = 0, busy = false, closed = false, alive = true, tossing = 0;
    const toView = (r: Round): View => ({ id: r.id, phase: r.phase, dealer: r.dealer, dealerTotal: r.dealerTotal, turn: r.phase === "playing" ? 2 : null,
      seats: [{ pos: 2, order: 1, hands: r.hands, active: r.active }] });
    function drawBar(): void {
      if (!alive) return;
      const r = st?.round, live = r && r.phase !== "done", cash = st?.cash ?? 0, lim = st?.limits ?? { min: 5, max: 5000, blackjackPays: 1.5 };
      $("cs-cash").textContent = money(cash);
      if (closed) return;
      if (live && r.phase === "insurance") {
        $("cs-bar").innerHTML = `<div class="cs-wait">The dealer shows an ace. Insurance costs ${money(Math.floor(r.bet / 2))} and pays 2:1 if they have blackjack.</div>
          <button class="cs-btn go" data-a="insure"${r.can.insure && !busy ? "" : " disabled"}>Insure</button><button class="cs-btn" data-a="noinsure"${busy ? " disabled" : ""}>No thanks</button>`;
      } else if (live) {
        $("cs-bar").innerHTML = playBar(r.can, busy, r.hands.length > 1 ? `Hand ${r.active + 1} of ${r.hands.length} · ` : "");
      } else {
        $("cs-bar").innerHTML = chipBar(bet, cash, lim, busy,
          `<button class="cs-btn" data-a="clear"${bet && !busy ? "" : " disabled"}>Clear</button>`
          + (lastBet && !bet ? `<button class="cs-btn" data-a="rebet"${lastBet <= cash && !busy ? "" : " disabled"}>Rebet ${money(lastBet)}</button>` : "")
          + `<button class="cs-btn go" data-a="deal"${bet >= lim.min && bet <= cash && !busy ? "" : " disabled"}>Deal${bet ? ` ${money(bet)}` : ""}</button>`
          + `<div class="cs-note">Bets ${money(lim.min)} to ${money(lim.max)} · blackjack pays 3:2 · dealer stands on 17 · split up to ${lim.maxHands ?? 4} hands · insurance pays 2:1</div>`);
      }
    }
    // one request at a time, and nothing more until its cards and chips have all moved
    async function ask(action: string, extra: Record<string, unknown> = {}): Promise<void> {
      if (busy || closed) return;
      busy = true; drawBar();
      try {
        const before = st?.round ?? null;
        const a = readAnswer(await Api.post<Answer | Old>("/api/empire/blackjack", { action, ...extra }));
        if (!alive) return;
        if (action === "deal") f.msg("", "");
        st = a; $("cs-cash").textContent = money(a.cash);
        const r = a.round;
        if (action === "state") {
          if (r && r.phase !== "done") { f.stage.set(2, staked(r.hands)); await f.present(toView(r), true); }
          else st = { ...a, round: null };
          return;
        }
        // more on the table (a double, a split): the extra chips tossed on
        if (r && before && before.id === r.id) {
          const more = staked(r.hands) - staked(before.hands);
          if (more > 0) for (const v of chipsOf(more).slice(0, 4)) { void f.stage.toss(2, v); await sleep(110); }
        }
        await f.present(r ? toView(r) : null, false);
        if (r && r.phase === "done" && (!before || before.id !== r.id || before.phase !== "done")) {
          const dealerBj = r.dealer.length === 2 && r.dealerTotal === 21;
          await sleep(200);
          await f.stage.settle(2, staked(r.hands), Math.max(0, r.payout - (r.insurance && dealerBj ? r.insurance * 3 : 0)), r.result === "surrender");
          const [line, kind] = resultLine(staked(r.hands) + r.insurance, r.payout, r.hands.map((h) => h.result), r.insurance > 0, dealerBj);
          f.msg(line, kind); play(kind === "good" ? "coin" : kind === "bad" ? "no" : "click");
          lastBet = r.bet; bet = 0;
        }
      } catch (e) {
        if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) { closed = true; $("cs-bar").innerHTML = `<div class="cs-note">The casino opens soon.</div>`; f.msg("Opening soon", "even"); }
        else f.msg(e instanceof Error ? e.message : String(e), "bad");
      } finally { busy = false; drawBar(); }
    }
    // (Deal pressed while a chip is still in the air: the chips land first, then one deal)
    async function settleThen(go: () => Promise<void>): Promise<void> {
      busy = true; drawBar();
      while (tossing) await sleep(40);
      busy = false; await go();
    }
    // a fresh bet: last round's cards off the felt
    const fresh = (): void => { if (st?.round) { f.clear(); f.msg("", ""); st = { ...st, round: null }; } };
    $("cs-bar").addEventListener("click", (e) => {
      if (busy) return;
      const t = e.target as HTMLElement, chip = t.closest<HTMLButtonElement>("[data-chip]"), btn = t.closest<HTMLButtonElement>("[data-a]");
      if (chip && !chip.disabled) {
        // each chip tossed from its button onto the circle
        fresh(); const v = Number(chip.dataset.chip); bet += v; tossing++; play("click"); drawBar();
        void f.stage.toss(2, v, f.stage.frac(chip)).then(() => { tossing--; });
        return;
      }
      if (!btn || btn.disabled) return;
      act(btn.dataset.a!);
    });
    function act(a: string): void {
      if (a === "clear") { bet = 0; f.msg("", ""); void f.stage.clear(2); drawBar(); }
      else if (a === "rebet") {
        fresh();
        void (async () => { busy = true; drawBar(); for (const v of chipsOf(lastBet)) { void f.stage.toss(2, v); await sleep(120); } bet = lastBet; await sleep(700); busy = false; drawBar(); })();
      }
      else if (a === "deal") void settleThen(() => ask("deal", { bet }));
      else if (a === "insure") void ask("insurance", { take: true });
      else if (a === "noinsure") void ask("insurance", { take: false });
      else void ask(a);
    }
    const onKey = (e: KeyboardEvent): void => {
      if (busy || e.repeat) return;
      const r = st?.round;
      if (!r || r.phase === "done") { if (e.key === "Enter" && bet >= (st?.limits.min ?? 5)) act("deal"); return; }
      if (r.phase !== "playing") return;
      const k = ({ h: "hit", s: "stand", d: "double", p: "split", r: "surrender" } as Record<string, keyof Can>)[e.key.toLowerCase()];
      if (k && r.can[k]) act(k);
    };
    addEventListener("keydown", onKey);
    leave = () => { alive = false; removeEventListener("keydown", onKey); };
    await ask("state");
    drawBar();
  }

  // ---- roulette ----
  async function roulette(tableId?: number,watch=false): Promise<void> {
    observing=watch;
    leave?.(); leave = null; mode = "roulette"; enter(); history.replaceState(null, "", tableId ? `#roulette=${tableId}` : "#roulette");
    if (tableId) floor.locate("rl:" + tableId);
    frame("ROULETTE", tableId === 3 || tableId === 6 ? "HIGH STAKES · SINGLE ZERO" : "EUROPEAN · SINGLE ZERO", false);
    if (tableId&&!watch) void Api.post("/api/empire/bjtable", { action: "leave" }).catch(() => {});   // (one table at a time)
    root.classList.add("rl");
    view("rl:"+(tableId??"solo"),tableId?()=>{void roulette(tableId,false);}:undefined);
    if(!tableId)roomView?.roster([{name:"You",seat:3,you:true}],3);
    let stop: (() => void) | null = null, gone = false;
    leave = () => { gone = true; stop?.(); root.classList.remove("rl"); };
    const s = await mountRoulette(root, (n) => { const el = document.getElementById("cs-cash"); if (el) el.textContent = money(n); },
      tableId ? { id: tableId,watch, onSeat: (n) => {if(!gone){observing=n===null;floor.seat(n);if(n!==null)sitChat(`table:rl:${tableId}`);}} } : undefined);
    if (gone) s(); else stop = s;
  }

  // ---- the daily prize wheel ----
  async function prizeWheel(): Promise<void> {
    leave?.(); leave = null; mode = "wheel"; enter(); history.replaceState(null, "", "#wheel");
    frame("PRIZE WHEEL", "ONE FREE SPIN A DAY", false);
    let stop: (() => void) | null = null, gone = false;
    leave = () => { gone = true; stop?.(); };
    const setCash = (n: number): void => { const el = document.getElementById("cs-cash"); if (el) el.textContent = money(n); };
    const refresh = (): void => { void Api.get<{ cash: number }>("/api/empire/overview").then((o) => setCash(o.cash)).catch(() => {}); };
    const s = await mountPrizeWheel(root, setCash, refresh);
    if (gone) s(); else stop = s;
  }

  // ---- a shared table ----
  async function table(id:number,watch=false):Promise<void>{
    const serial=++visit;
    leave?.();leave=null;mode="table";enter();observing=watch;
    let st:TAnswer;
    try{
      if(watch)st=await Api.post<TAnswer>("/api/empire/bjtable",{action:"state",table:id});
      else{
        try{st=await Api.post<TAnswer>("/api/empire/bjtable",{action:"join",table:id});}
        catch(e){
          if((e as {status?:number}).status!==409)throw e;
          st=await Api.post<TAnswer>("/api/empire/bjtable",{action:"state",table:id});
        }
      }
      if(st.table.id!==id)throw new Error("Leave your other blackjack table first.");
    }catch(e){
      if(serial===visit){home();say(e instanceof Error?e.message:String(e),"bad");}
      return;
    }
    if(serial!==visit)return;
    observing=st.seat===null;
    if(!observing){void Api.post("/api/empire/rltable",{action:"leave"}).catch(()=>{});sitChat(`table:bj:${id}`);}
    floor.locate("bj:" + id); floor.seat(st.seat);
    history.replaceState(null, "", `#table=${id}`);
    frame("BLACKJACK", st.table.name.toUpperCase(), true);
    const f = felt(true);
    view("bj:"+id,()=>{void table(id,false);});
    let alive = true, busy = false, bet = 0, lastBet = 0, deadline = 0, shownRound = 0, settled = 0, tossing = 0;
    const placed = new Map<number, number>();   // what the stage shows at each seat number this round
    $("cs-leave").addEventListener("click",()=>{void leaveRoom();});
    // each seat at its own place on the felt, the same as its stool on the floor and its chair in the table view (seat 1
    // is place 0, the right-hand end; owner: "he doesnt sit at the right chair as in game vs if your not at the table");
    // your own place is the one of your seat (watching: the middle one)
    const posOf = (seat: number): Pos => Math.max(0, Math.min(4, Math.round(seat) - 1)) as Pos;
    const me = (): Pos => posOf(st.seat ?? 3);
    const betOf = (p: TSeat): number => (p.hands.length ? staked(p.hands) : p.bet);
    const toView = (a: TAnswer): View | null => a.round ? {
      id: a.round.id, phase: a.round.phase, dealer: a.round.dealer, dealerTotal: a.round.dealerTotal,
      turn: a.round.turn ? posOf(a.round.turn) : null,
      seats: a.round.players.filter((p) => p.hands.length).map((p) => ({ pos: posOf(p.seat), order: p.seat, hands: p.hands, active: p.active })) } : null;
    // the name tags under the betting circles, and the guests' figures in the seats taken
    function tags(): void {
      roomView?.roster(st.seats,st.seat);
      if(observing!==(st.seat==null)){observing=st.seat==null;floor.seat(st.seat);}
      const r = st.round, sitting = new Map(st.seats.map((s) => [s.seat, s]));
      const bets = new Map((r?.players ?? []).map((p) => [p.seat, p]));
      const seats = [...new Set([...sitting.keys(), ...bets.keys()])];
      $("cs-tags").innerHTML = seats.map((n) => {
        const pos = posOf(n), s = sitting.get(n), p = bets.get(n), [x, y] = BET[pos]!, you = s?.you ?? p?.you ?? false;
        const turn = r?.phase === "playing" && r.turn === n, amt = p ? betOf(p) : 0;
        return `<div class="cs-tag" style="left:${x * 100}%;top:${(y + 0.05) * 100}%"><b class="${you ? "you" : ""}">${esc(you ? "You" : (s?.name ?? p?.name ?? ""))}${s ? "" : " (left)"}</b>
          ${amt ? `<i>${money(amt)}</i>` : ""}${turn ? `<div class="clock"><span id="cs-clock"></span></div>` : ""}</div>`;
      }).join("");
      f.stage.seat([0, 1, 2, 3, 4].map((pos) => (pos !== me() && seats.some((n) => posOf(n) === pos && sitting.has(n)) ? "guest" : null)), st.seat != null);
    }
    function drawBar(): void {
      if (!alive) return;
      const r = st.round, can = st.can, cash = st.cash, lim = st.limits, mine = r?.players.find((p) => p.you), off = busy;
      $("cs-cash").textContent = money(cash);
      const left = `<span id="cs-left"></span>`;
      if (st.seat == null) $("cs-bar").innerHTML = `<div class="cs-wait">Watching · ${r?.phase==="playing"?"Hand in play":r?.phase==="done"?"Next round":"Bets open"}</div>`;
      else if (!r || r.phase === "betting") {
        if (can.bet) {
          $("cs-bar").innerHTML = chipBar(bet, cash, lim, off,
            `<button class="cs-btn" data-a="clear"${bet && !off ? "" : " disabled"}>Clear</button>`
            + (lastBet && !bet ? `<button class="cs-btn" data-a="rebet"${lastBet <= cash && lastBet >= lim.min && lastBet <= lim.max && !off ? "" : " disabled"}>Rebet ${money(lastBet)}</button>` : "")
            + `<button class="cs-btn go" data-a="bet"${bet >= lim.min && bet <= cash && !off ? "" : " disabled"}>Place bet${bet ? ` ${money(bet)}` : ""}</button>`
            + `<div class="cs-note">${r && r.players.length ? `Bets close in ${left} · ` : "Place a bet to start the round · "}${money(lim.min)} to ${money(lim.max)} · blackjack pays 3:2</div>`);
        } else $("cs-bar").innerHTML = `<div class="cs-wait">Your bet is down. Dealing in ${left}, or as soon as everyone has bet.</div>`;
      } else if (r.phase === "insurance") {
        if (can.insure || (mine && !mine.insured)) {
          $("cs-bar").innerHTML = `<div class="cs-wait">The dealer shows an ace. Insurance costs ${money(Math.floor(((mine?.bet ?? 0) + 1) / 2))} and pays 2:1 if they have blackjack. ${left}</div>
            <button class="cs-btn go" data-a="insure"${can.insure && !off ? "" : " disabled"}>Insure</button><button class="cs-btn" data-a="noinsure"${off ? " disabled" : ""}>No thanks</button>`;
        } else $("cs-bar").innerHTML = `<div class="cs-wait">Waiting for the others to decide on insurance… ${left}</div>`;
      } else if (r.phase === "playing") {
        if (mine && r.turn === mine.seat && can.stand) $("cs-bar").innerHTML = playBar(can, off, `Your turn: ${left} · ${mine.hands.length > 1 ? `hand ${mine.active + 1} of ${mine.hands.length} · ` : ""}`);
        else { const who = r.players.find((p) => p.seat === r.turn); $("cs-bar").innerHTML = `<div class="cs-wait">${who ? `${esc(who.name)}'s turn · ${left}` : "The dealer plays…"}</div>`; }
      } else $("cs-bar").innerHTML = `<div class="cs-wait">Next round in ${left}</div>`;
      tick();
    }
    function tick(): void {
      const s = Math.max(0, (deadline - performance.now()) / 1000), el = document.getElementById("cs-left");
      if (el) el.textContent = deadline ? `${Math.ceil(s)}s` : "";
      const c = document.getElementById("cs-clock");
      if (c) c.style.width = `${Math.min(100, s / 20 * 100)}%`;
    }
    // play an answer out: the bets going down, the cards, the round's end
    async function apply(a: TAnswer, instant: boolean): Promise<void> {
      st = a;
      deadline = a.round?.left != null ? performance.now() + a.round.left * 1000 : 0;
      const r = a.round;
      tags(); drawBar();   // (the bar says what is going on while the cards are still being played out)
      if (!r) return;
      if (r.id !== shownRound) {
        // a new round: last round's cards off the felt, the chips left there are the new bets
        if (shownRound) { f.clear(); f.msg("", ""); }
        shownRound = r.id; placed.clear();
        for (let p = 0; p < 5; p++) if (p !== me() || bet === 0) f.stage.set(p as Pos, 0);
      }
      const done = r.phase === "done", quiet = instant || (done && settled === r.id);
      // the bets: tossed in from each player's place (yours went on from the chips you clicked)
      for (const p of r.players) {
        const want = betOf(p), had = placed.get(p.seat) ?? 0;
        if (want <= had) continue;
        placed.set(p.seat, want);
        if (quiet || (p.you && had === 0)) { if (!(p.you && had === 0 && f.stage.amount(me()) === want)) f.stage.set(posOf(p.seat), want); }
        else for (const v of chipsOf(want - had).slice(0, 5)) { void f.stage.toss(posOf(p.seat), v); await sleep(100); }
      }
      if(!alive)return;
      await f.present(toView(a), quiet);
      if(!alive)return;
      if (done && settled !== r.id && !instant) {
        settled = r.id;
        await sleep(250);
        const dealerBj = r.dealer.length === 2 && r.dealerTotal === 21;
        await Promise.all(r.players.map((p) => f.stage.settle(posOf(p.seat), staked(p.hands),
          Math.max(0, p.payout - (p.insurance && dealerBj ? p.insurance * 3 : 0)), p.result === "surrender")));
        const mine = r.players.find((p) => p.you);
        if (mine) {
          const [line, kind] = resultLine(staked(mine.hands) + mine.insurance, mine.payout, mine.hands.map((h) => h.result), mine.insurance > 0, dealerBj);
          f.msg(line, kind); play(kind === "good" ? "coin" : kind === "bad" ? "no" : "click");
          lastBet = mine.bet;
        }
      } else if (done && instant) settled = r.id;
    }
    async function send(action: string, extra: Record<string, unknown> = {}): Promise<void> {
      if (busy||!alive||st.seat===null) return;
      busy = true; drawBar();
      try {
        const a = await Api.post<TAnswer>("/api/empire/bjtable", { action, ...extra });
        if (!alive) return;
        if (action === "bet") bet = 0;
        // (your figure at the table: a hit taps the felt, a stand waves it off; the casino motion pack, casinoRoom.ts)
        if (action === "hit" || action === "double" || action === "stand") root.dispatchEvent(new CustomEvent("od-play", { detail: { action: action === "stand" ? "stand" : "hit", value: me() } }));
        await apply(a, false);
      } catch (e) { f.msg(e instanceof Error ? e.message : String(e), "bad"); window.setTimeout(() => f.msg("", ""), 2200); }
      finally { busy = false; drawBar(); }
    }
    $("cs-bar").addEventListener("click", (e) => {
      if (busy||!alive||st.seat===null) return;
      const t = e.target as HTMLElement, chip = t.closest<HTMLButtonElement>("[data-chip]"), btn = t.closest<HTMLButtonElement>("[data-a]");
      if (chip && !chip.disabled) {
        if (st.round?.phase === "done") return;
        if (!bet) f.msg("", "");
        const v = Number(chip.dataset.chip); bet += v; tossing++; play("click"); drawBar();
        void f.stage.toss(me(), v).then(() => { tossing--; });
        return;
      }
      if (!btn || btn.disabled) return;
      const a = btn.dataset.a!;
      if (a === "clear") { bet = 0; void f.stage.clear(me()); drawBar(); }
      else if (a === "rebet") { void (async () => { busy = true; drawBar(); for (const v of chipsOf(lastBet)) { void f.stage.toss(me(), v); await sleep(120); } bet = lastBet; await sleep(700); busy = false; drawBar(); })(); }
      else if (a === "bet") void (async () => { busy = true; drawBar(); while (tossing) await sleep(40); busy = false; await send("bet", { amount: bet }); })();
      else if (a === "insure") void send("insurance", { take: true });
      else if (a === "noinsure") void send("insurance", { take: false });
      else void send(a);
    });
    const onKey = (e: KeyboardEvent): void => {
      if (busy||!alive||st.seat===null||e.repeat) return;
      const k = ({ h: "hit", s: "stand", d: "double", p: "split", r: "surrender" } as Record<string, keyof Can>)[e.key.toLowerCase()];
      if (k && st.can[k]) void send(k);
      else if (e.key === "Enter" && st.can.bet && bet >= st.limits.min && !tossing) void send("bet", { amount: bet });
    };
    addEventListener("keydown", onKey);
    const timer = window.setInterval(tick, 250);
    leave = () => { alive = false; removeEventListener("keydown", onKey); clearInterval(timer); };
    await apply(st, true); drawBar(); done();
    // the table, about once a second
    while (alive) {
      await sleep(1000);
      if (!alive) return;
      if (busy) continue;
      busy = true;
      try { const a = await Api.post<TAnswer>("/api/empire/bjtable", { action: "state", table: id }); if (alive) await apply(a, false); }
      catch (e) { if ((e as { status?: number }).status === 409 && alive) { busy = false; home(); return; } }
      finally { busy = false; drawBar(); }
    }
  }

  const h = location.hash;
  if (h === "#solo") await solo();
  else if (h === "#roulette") await roulette();
  else if (h.startsWith("#roulette=")) await roulette(Number(h.slice(10)));
  else if (h === "#wheel") await prizeWheel();
  else if (h.startsWith("#table=")) await table(Number(h.slice(7)));
  else if (h === "#tables") void lobby();
  else {
    home();
    // still sitting at a shared table (a reload): straight back to it
    void Api.post<Lobby>("/api/empire/bjtable", { action: "tables" }).then((l) => { if (l.seat && mode === "floor") void table(l.seat.table); }).catch(() => {});
  }
  done();
}
void main();
