import { chipDepth, pool } from "./sceneDepth.js";
// Roulette in the casino (owner, 2026-12-17: "do roulette now, make sure everything casino related is in casino"), with
// the owner's roulette pack (art/casino/roulette): the table, the wheel in layers (rouletteWheel.ts turns it), the
// dealer who launches the ball, the chips and their toss, the winning marker, the history board and the sounds.
// European single zero. Pick a chip, tap the felt (every split, street, corner and line has its own place, from the
// pack's 157 targets), then Spin: the server takes the stakes, picks the number and pays (migration 100, POST
// /api/empire/roulette), and the page plays it out: the dealer's launch, the camera into the wheel, the ball's bounces,
// the marker on the number, the losing chips raked to the dealer, the winnings pushed out and back to you.
import * as Api from "./api.js";
import { drawWheel, ORDER, RED, SETTLE, SPIN_SECONDS, type WheelImages } from "./rouletteWheel.js";

interface Zone { id: string; kind: string; x: number; y: number; numbers: number[]; priority: number; hit: { x: number; y: number; w: number; h: number } }
interface Line { spot: string; amount: number; win: boolean; payout: number }
interface Answer { cash: number; history: number[]; limits: { min: number; spot: number; total: number };
  spin?: { number: number; color: string; bets: Line[]; total: number; payout: number } }
// a shared table (101): everyone seated plays the same spins
interface TPlayer { seat: number; name: string; you: boolean; total: number; bets: Line[]; payout: number }
interface TAnswer { table: { id: number; name: string; seats: number }; seat: number | null; cash: number; seats: Array<{ seat: number; name: string; you: boolean }>;
  round: { id: number; phase: "betting" | "spinning" | "done"; left: number | null; number: number | null; players: TPlayer[] } | null;
  can: { bet?: boolean; unbet?: boolean }; history: number[]; limits: { min: number; spot: number; total: number } }
interface FLine extends Line { owner: number }   // (whose chips: 0 you, else a colour for the seat)
const SPIN_SECS = 11;   // (casino.rl_spin_secs: how long a table's spin lasts)
const COLORS = ["mint", "orchid", "coral", "ivory", "azure", "gold"];
// where the others at the table sit, from the pack's placement (their winnings go there)
const SEAT_AT: Array<[number, number]> = [[2286, 1051], [2006, 1049], [1071, 1040], [212, 1226], [1300, 1100], [2150, 1150]];

const W = 2880, H = 1872, X = 240, Y = 320;   // the stage, and the table's place on it (the pack's preview frame)
const LEAD = 0.7;                             // from Spin to the ball leaving the dealer's hand
const CHIPS = [5, 25, 100, 500, 1000];
const HAND: [number, number] = [1677, 1262];  // the player's right hand, where your chips come from
const TRAY: [number, number] = [1560, 192], HOME: [number, number] = [1631, 1148];
const art = (p: string): string => new URL(`art/casino/roulette/${p}`, document.baseURI).href;
const money = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const clamp = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, t: number): number => { const m = clamp((t - a) / (b - a)); return m * m * (3 - 2 * m); };
const mix = (a: number, b: number, m: number): number => a + (b - a) * m;
const colorOf = (n: number): string => (n === 0 ? "green" : RED.has(n) ? "red" : "black");
// the centre of a number's box on the layout
function centerOf(n: number): [number, number] { return n === 0 ? [1075, 495] : [1165 + 90 * Math.floor((n - 1) / 3), 369 + 126 * (2 - (n - 1) % 3)]; }
function chipsOf(amount: number): number[] {
  const out: number[] = [];
  let left = amount;
  for (const v of [...CHIPS].reverse()) while (left >= v && out.length < 6) { out.push(v); left -= v; }
  return out.length ? out : [5];
}
const sfxOn = (): boolean => { try { return localStorage.getItem("ow.sfx") !== "0"; } catch { return true; } };
const sounds = new Map<string, HTMLAudioElement>();
function sound(name: string, vol = 0.8): void {
  if (!sfxOn()) return;
  let a = sounds.get(name);
  if (!a) { a = new Audio(art(`sounds/${name}.mp3`)); a.preload = "auto"; sounds.set(name, a); }
  const c = a.cloneNode() as HTMLAudioElement; c.volume = vol; void c.play().catch(() => {});
}

// The server identifies the seat by account. Finish the last seat change
// before the next join so an old exit cannot detach the new player.
let seatQueue=Promise.resolve();
function changeSeat<T>(work:()=>Promise<T>):Promise<T> {
  const request=seatQueue.then(work);
  seatQueue=request.then(()=>{},()=>{});
  return request;
}

export async function mountRoulette(root: HTMLElement, setCash: (n: number) => void, table?: { id: number; onSeat(n: number | null): void; watch?:boolean }): Promise<() => void> {
  root.insertAdjacentHTML("beforeend", `<main class="rl-stage" id="rl-stage"><canvas id="rl-canvas"></canvas><div class="rl-banner" id="rl-banner"></div></main>
    <footer class="cs-bar" id="rl-bar"></footer>`);
  const stage = document.getElementById("rl-stage")!, cv = document.getElementById("rl-canvas") as HTMLCanvasElement, bar = document.getElementById("rl-bar")!;
  const banner = document.getElementById("rl-banner")!;
  const g = cv.getContext("2d")!;
  const load = (p: string): Promise<HTMLImageElement> => new Promise((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(im); im.src = art(p); });
  const [base, bowl, rotor, spindle, ball, dolly, board] = await Promise.all([
    "table-base.webp", "wheel/bowl.webp", "wheel/rotor.webp", "wheel/spindle.webp", "wheel/ball.webp",
    "props/dolly.webp", "props/history.webp"].map(load));
  const wheel: WheelImages = { bowl: bowl!, rotor: rotor!, spindle: spindle!, ball: ball! };
  const chipIm = new Map<number, HTMLImageElement>(), tossIm = new Map<number, HTMLImageElement>();
  await Promise.all(CHIPS.map(async (v) => { chipIm.set(v, await load(`chips/${v}.webp`)); tossIm.set(v, await load(`chips/toss-${v}.webp`)); }));
  const colorIm = new Map<string, HTMLImageElement>();
  if (table) await Promise.all(COLORS.map(async (c) => { colorIm.set(c, await load(`chips/${c}.webp`)); }));
  let zones: Zone[] = [];
  try { zones = (await (await fetch(art("zones.json"))).json() as { zones: Zone[] }).zones; } catch { /* no betting without the layout */ }
  if (!stage.isConnected) return ()=>{};
  if(!zones.length || ![base,bowl,rotor,spindle,ball].every(im=>im?.naturalWidth)){
    bar.textContent = "The roulette layout could not load. Reopen this table to try again.";
    return ()=>{};
  }
  const zoneById = new Map(zones.map((z) => [z.id, z]));

  // ---- the state ----
  let st: Answer = { cash: 0, history: [], limits: { min: 5, spot: 5000, total: 10000 } };
  let chip = 25, hover: Zone | null = null, alive = true, busy = false, closed = false;
  const bets = new Map<string, number>(), undo: Array<{ spot: string; amount: number }> = [];
  let lastBets: Array<[string, number]> = [];
  const flying: Array<{ spot: string; value: number; start: number; landed: boolean }> = [];
  let spin: { number: number; t0: number; from: number; lines: FLine[]; payout: number; win: boolean; cues: Set<string>; total: number } | null = null;
  let tst: TAnswer | null = null, spunRound = 0, deadline = 0;
  let rest: { number: number; from: number } | null = null, angle = 0;
  const total = (): number => [...bets.values()].reduce((a, b) => a + b, 0);
  const inAir = (spot: string): number => flying.filter((f) => f.spot === spot && !f.landed).reduce((a, f) => a + f.value, 0);

  // The room renders upright players and the croupier in separate layers.
  let entered=false, watching=!!table?.watch, raf=0, timer=0, lastZoom=0;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)").matches;
  const cueRoom=(action:"launch"|"pay"|"bet"|"zoom",value=1):void=>{
    if(alive&&stage.isConnected) root.dispatchEvent(new CustomEvent("od-play",{detail:{action,value}}));
  };
  const roster=(seats:TAnswer["seats"],own:number|null):void=>{
    if(alive&&stage.isConnected) root.dispatchEvent(new CustomEvent("od-seats",{detail:{seats,own}}));
  };
  const seated=()=> !table || (!watching && tst?.seat!=null);
  const leaveSeat=async():Promise<void>=>{
    if(!entered)return;
    entered=false;
    await Api.post("/api/empire/rltable",{action:"leave"}).catch(()=>{});
  };
  function stop():void{
    if(!alive)return;
    alive=false;
    cancelAnimationFrame(raf);
    clearInterval(timer);

    removeEventListener("keydown",onKey);
    if(entered)void changeSeat(leaveSeat);
  }

  // ---- drawing ----
  // Keep the drawing buffer independent of the camera. Updating its size
  // in a ResizeObserver clears the finished frame between RAF and paint.
  function resize():void {
    const span=Math.min(innerWidth*.784,innerHeight*1.24);
    const px=Math.min(W,Math.max(1100,Math.round(span*1.2*Math.max(1.60,devicePixelRatio||1))));
    if(cv.width!==px){cv.width=px;cv.height=Math.round(px*H/W);}
  }
  banner.style.pointerEvents="none";
  const finishChip=(x:number,y:number,d:number):void=>{
    g.beginPath();g.arc(x,y,d*.426,Math.PI*1.1,Math.PI*1.65);
    g.strokeStyle="#fff6d7ba";g.lineWidth=2;g.stroke();
  };
  const circle = (x: number, y: number, r: number, c: string): void => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
  function badge(n: number, x: number, y: number, size: number): void {
    g.save(); g.translate(x, y); g.scale(size / 96, size / 96);
    circle(0, 0, 46, "#e9bc6e"); circle(0, 0, 42, n === 0 ? "#018257" : RED.has(n) ? "#cf2336" : "#191c27");
    g.fillStyle = "#fff9e3"; g.font = "bold 51px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), 0, 2, 72);
    g.restore();
  }
  // a stack of chips on the felt: the largest at the bottom, 5 px a chip
  function stack(amount: number, x: number, y: number, alpha = 1, d = 66, owner = 0): void {
    if (amount <= 0) return;
    g.save(); g.globalAlpha = alpha;
    chipDepth(g, x, y, d * 1.15);
    const col = owner ? colorIm.get(COLORS[(owner - 1) % COLORS.length]!) : undefined;
    const chips=chipsOf(amount);
    chips.forEach((v,k)=>{
      const cy=y-k*7,skin=col??chipIm.get(v)!;
      circle(x+2,cy+6,d*.47,"#0b101db5");
      if(skin.naturalWidth) g.drawImage(skin,x-d/2,cy-d/2,d,d);
      else circle(x,cy,d*.46,"#ffe390");
    });
    finishChip(x,y-7*(chips.length-1),d);
    g.restore();
  }
  // everyone's chips on the felt at a table: yours as you place them (or as placed), the others' in their colours
  function feltLines(): FLine[] {
    const mine: FLine[] = [...bets.entries()].map(([sp, a]) => ({ spot: sp, amount: a, win: false, payout: 0, owner: 0 }));
    if (!tst?.round) return mine;
    if (tst.round.phase!=="betting" && !spin) return [];
    const out: FLine[] = [];
    for (const p of tst.round.players) for (const l of p.bets) out.push({ ...l, win: false, payout: 0, owner: p.you ? 0 : p.seat });
    return [...out, ...(tst.round.players.some((p) => p.you) ? [] : mine)];
  }
  function cell(n: number): [number, number, number, number] { const [x, y] = centerOf(n); return n === 0 ? [x - 44, y - 186, 88, 372] : [x - 44, y - 62, 88, 124]; }

  function draw(now: number): void {
    if (!alive) return;
    if(!stage.isConnected){stop();return;}
    raf=requestAnimationFrame(draw);
    resize();
    const k = cv.width / W;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    const t = spin ? (now - spin.t0) / 1000 : 0, el = t - LEAD;
    const zoom = spin ? smooth(LEAD + 0.54, LEAD + 2.14, t) * (1 - smooth(LEAD + 6.92, LEAD + 8.1, t)) : 0;
    if(!reduced && zoom!==lastZoom) { lastZoom=zoom; cueRoom("zoom",zoom); }
    g.save();g.translate(X,Y);
    g.imageSmoothingQuality="medium";
    g.drawImage(base!,0,0,2400,1120);
    const sheen=g.createLinearGradient(1120,310,1790,970);
    sheen.addColorStop(0,"#ffde8600");sheen.addColorStop(.47,"#ffefc00d");sheen.addColorStop(1,"#040e250d");
    g.fillStyle=sheen;g.fillRect(1028,305,1260,620);
    // the wheel: spinning to the server's number, or at rest where it stopped
    if (spin) drawWheel(g, wheel, spin.number, el, 555, 560, 880.64, spin.from);
    else if (rest) drawWheel(g, wheel, rest.number, SPIN_SECONDS, 555, 560, 880.64, rest.from);
    else drawWheel(g, wheel, 0, -1, 555, 560, 880.64, angle);
    // the history board: the newest first
    const settled = spin && el >= SETTLE;
    const hist = table ? (spin && settled ? [spin.number, ...st.history] : st.history) : spin && !settled ? st.history.slice(1) : st.history;
    // Keep the rail just above the chip tray, clear of the dealer's hands.
    pool(g,1899,-46,513,107,"0,3,17",.62);
    if(board!.naturalWidth)g.drawImage(board!,1450,-146,880,153.6);
    hist.slice(0,7).forEach((n,j)=>badge(n,1450+(104.5+j*148)*.8,-69,settled&&j===0?95:83));
    // where the chip would go
    if (!spin && hover && !closed && seated() && (!table||tst?.can.bet)) {
      g.save(); g.fillStyle = "rgba(255,214,120,.26)"; g.strokeStyle = "rgba(255,226,150,.9)"; g.lineWidth = 4;
      for (const n of hover.numbers) { const [x, y, w, h] = cell(n); g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill(); g.stroke(); }
      g.restore();
      stack(chip, hover.x, hover.y - (bets.get(hover.id) ?? 0 ? chipsOf(bets.get(hover.id)!).length * 5 : 0), 0.5);
    }
    // the chips on the felt, and after the spin: the losers raked to the dealer, the winners paid and pushed back to you
    const lines: FLine[] = spin ? spin.lines : table ? feltLines() : [...bets.entries()].map(([s2, a]) => ({ spot: s2, amount: a, win: false, payout: 0, owner: 0 }));
    lines.forEach((ln, j) => {
      const z = zoneById.get(ln.spot); if (!z) return;
      const ox = ln.owner ? ((ln.owner * 37) % 5 - 2) * 9 : 0, oy = ln.owner ? -6 : 0;   // (the others' stacks a little aside of yours)
      const zx = z.x + ox, zy = z.y + oy, home = ln.owner ? SEAT_AT[(ln.owner - 1) % SEAT_AT.length]! : HOME;
      const shown = spin || ln.owner ? ln.amount : ln.amount - inAir(ln.spot);
      if (!spin || t < LEAD + 7.14) { stack(shown, zx, zy, 1, ln.owner ? 56 : 66, ln.owner); return; }
      if (!ln.win) {
        const f = smooth(LEAD + 7.14 + j * 0.05, LEAD + 7.98 + j * 0.05, t);
        stack(ln.amount, mix(zx, TRAY[0], f), mix(zy, TRAY[1], f), 1 - smooth(0.84, 1, f), ln.owner ? 56 : 66, ln.owner); return;
      }
      const p = smooth(LEAD + 7.34, LEAD + 8.27, t), q = smooth(LEAD + 8.28, LEAD + 9.18, t);
      const side = zx > 2110 ? -69 : 69;
      stack(ln.payout - ln.amount, mix(mix(1450, zx + side, p), home[0], q), mix(mix(215, zy, p), home[1], q), smooth(LEAD + 7.34, LEAD + 7.48, t) * (1 - smooth(0.82, 1, q)), ln.owner ? 56 : 66, ln.owner);
      stack(ln.amount, mix(zx, home[0], q), mix(zy, home[1], q), 1 - smooth(0.82, 1, q), ln.owner ? 56 : 66, ln.owner);
    });
    // chips in the air, from your hand to the felt
    for (const f of flying) {
      if(f.landed)continue;
      const z = zoneById.get(f.spot); if (!z) continue;
      const s = (now - f.start) / 1000;
      if (s > 0.75) { if (!f.landed) f.landed = true; continue; }
      if (s > 0.56 && !f.landed) { f.landed = true; sound(Math.random() < 0.5 ? "chip-1" : "chip-2", 0.7); }
      const m=clamp(s/.56), prog=1-(1-m)**1.58, lift=192*4*m*(1-m);
      const under=(bets.get(f.spot)??0)-inAir(f.spot);
      const below=under>0?chipsOf(under).length:0;
      const x = mix(HAND[0], z.x, prog), y = mix(HAND[1], z.y - below * 7, prog), d = mix(92, 66, prog) + lift * 0.11;
      pool(g, x + 3 + lift * 0.26, y + 4 + lift * 0.17, d * 0.55 + lift * 0.11, d * 0.52 + lift * 0.08, "3,7,19", 0.81 - lift * 0.003);
      const fr=Math.min(23,Math.floor(m*24)),skin=tossIm.get(f.value)!;
      g.save();g.translate(x,y-lift);g.rotate(Math.sin(m*Math.PI)*.23);
      if(skin.naturalWidth)g.drawImage(skin,(fr%12)*80,Math.floor(fr/12)*80,80,80,-d/2,-d/2,d,d);
      else if(chipIm.get(f.value)?.naturalWidth)g.drawImage(chipIm.get(f.value)!,-d/2,-d/2,d,d);
      else circle(0,0,d*.47,"#ffcc73");
      g.restore();
    }
    for(let j=flying.length-1;j>=0;j--) if(flying[j]!.landed)flying.splice(j,1);
    // the winning number marked once the ball has settled
    if (settled && spin) {
      const [nx, ny] = centerOf(spin.number), f = smooth(SETTLE, SETTLE + 0.27, el);
      g.save(); g.globalAlpha = f;
      pool(g,nx,ny,80,106,"255,199,54",.86);
      g.strokeStyle="#ffeb94";g.lineWidth=5;
      const [cx,cy,cw,ch]=cell(spin.number);
      g.beginPath();g.roundRect(cx+2,cy+2,cw-4,ch-4,6);g.stroke();
      const d = 96 + 18 * (1 - f); if(dolly!.naturalWidth)g.drawImage(dolly!, nx - d / 2, ny - d / 2 - 33 * (1 - f), d, d);
      g.restore();
    }
    if(spin && !spin.cues.has("launch-action")){
      spin.cues.add("launch-action");if(t<LEAD)cueRoom("launch");
    }
    // (the dealer pays a win out, or sweeps the losing chips in: value 1 or 0)
    if(spin && t>=LEAD+7.08 && !spin.cues.has("pay-action")){
      spin.cues.add("pay-action");if(t<LEAD+8.22)cueRoom("pay",spin.lines.some(l=>l.win)?1:0);
    }
    if (spin && zoom > 0.82 && settled) {
      g.save(); g.globalAlpha = smooth(SETTLE, SETTLE + 0.37, el) * smooth(0.82, 1, zoom);
      g.beginPath(); g.roundRect(466, 632, 178, 174, 26); g.fillStyle = "rgba(17,14,21,.93)"; g.fill(); g.strokeStyle = "#f9d082"; g.lineWidth = 3; g.stroke();
      badge(spin.number, 555, 691, 109);
      g.fillStyle = "#fce7ac"; g.font = "bold 27px system-ui"; g.textAlign = "center"; g.fillText(colorOf(spin.number).toUpperCase(), 555, 770, 150);
      g.restore();
    }
    g.restore();
    // the spin's sounds, each once
    if (spin) {
      const cue = (name: string, at: number, vol = 0.8): void => { if (t >= at && !spin!.cues.has(name)) { spin!.cues.add(name); sound(name, vol); } };
      cue("spin", LEAD); cue("chip-3", LEAD + 5.74, 0.6); cue("slide", LEAD + 7.19, 0.7);
      if (spin.win) cue("payout", LEAD + 8.01);
      if (t >= LEAD + 9.3) finish();
    }
  }
  draw(performance.now());

  // ---- the bar ----
  function drawBar(): void {
    if (!alive) return;
    if (table) { tableBar(); return; }
    setCash(spin ? st.cash - (st.spin?.payout ?? 0) : st.cash);
    if (closed) { bar.innerHTML = `<div class="cs-note">Roulette opens soon.</div>`; return; }
    const tot = total(), lim = st.limits, off = busy || !!spin;
    if (spin) { bar.innerHTML = `<div class="cs-wait">No more bets · ${money(spin.lines.reduce((a, l) => a + l.amount, 0))} on the table</div>`; return; }
    bar.innerHTML = CHIPS.map((v) => `<button class="cs-chip${v === chip ? " on" : ""}" data-chip="${v}" aria-label="$${v} chip"><img src="${art(`chips/${v}.webp`)}" alt=""></button>`).join("")
      + `<button class="cs-btn" data-a="undo"${undo.length && !off ? "" : " disabled"}>Undo</button>`
      + `<button class="cs-btn" data-a="clear"${bets.size && !off ? "" : " disabled"}>Clear</button>`
      + (lastBets.length && !bets.size ? `<button class="cs-btn" data-a="rebet"${!off && lastBets.reduce((a, [, v]) => a + v, 0) <= st.cash ? "" : " disabled"}>Rebet</button>` : "")
      + `<button class="cs-btn go" data-a="spin"${tot >= lim.min && tot <= st.cash && !off ? "" : " disabled"}>Spin${tot ? ` ${money(tot)}` : ""}</button>`
      + `<div class="cs-note">Pick a chip, tap the felt · straight up 35:1 · split 17:1 · street 11:1 · corner 8:1 · line 5:1 · dozen/column 2:1 · red/black, odd/even, 1–18/19–36 1:1 · up to ${money(lim.total)} a spin</div>`;
  }
  function tableBar(): void {
    const a = tst, r = a?.round, me = r?.players.find((p) => p.you);
    setCash((a?.cash ?? 0) - (spin && me ? me.payout : 0));
    const others = (a?.seats ?? []).filter((x) => !x.you).map((x) => esc(x.name));
    const who=others.length?`<div class="cs-note">${others.join(" · ")}</div>`:"";
    const left = `<span id="rl-left"></span>`;
    if(a&&!seated()){
      bar.innerHTML=`<div class="cs-wait">Watching · ${r?.phase==="spinning"||spin?"Wheel spinning":r?.phase==="done"?"Next round":"Bets open"}</div>${who}`;
      return;
    }
    if (!a || !r) { bar.innerHTML = `<div class="cs-wait">Sitting down…</div>`; return; }
    if (spin || r.phase === "spinning") { bar.innerHTML = `<div class="cs-wait">No more bets</div>${who}`; return; }
    if (r.phase === "done") { bar.innerHTML = `<div class="cs-wait">Next spin in ${left}</div>${who}`; tickLeft(); return; }
    if (me) { bar.innerHTML = `<div class="cs-wait">Your bets are down (${money(me.total)}) · ${others.length ? `waiting for the others · ${left}` : "spinning…"}</div><button class="cs-btn" data-a="unbet"${a.can.unbet && !busy ? "" : " disabled"}>Take them back</button>${who}`; tickLeft(); return; }
    const tot = total(), lim = a.limits, off = busy;
    bar.innerHTML = CHIPS.map((v) => `<button class="cs-chip${v === chip ? " on" : ""}" data-chip="${v}" aria-label="$${v} chip"><img src="${art(`chips/${v}.webp`)}" alt=""></button>`).join("")
      + `<button class="cs-btn" data-a="undo"${undo.length && !off ? "" : " disabled"}>Undo</button>`
      + `<button class="cs-btn" data-a="clear"${bets.size && !off ? "" : " disabled"}>Clear</button>`
      + (lastBets.length && !bets.size ? `<button class="cs-btn" data-a="rebet"${!off ? "" : " disabled"}>Rebet</button>` : "")
      + `<button class="cs-btn go" data-a="spin"${tot >= lim.min && tot <= a.cash && !off ? "" : " disabled"}>Place bets${tot ? ` ${money(tot)}` : ""}</button>`
      + `<div class="cs-note">${r.players.length ? `Bets close in ${left} · ` : ""}${money(lim.min)} to ${money(lim.spot)} a spot · up to ${money(lim.total)} a spin</div>${who}`;
    tickLeft();
  }
  const esc = (x: string): string => x.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  function tickLeft(): void { const el = document.getElementById("rl-left"); if (el) el.textContent = deadline ? `${Math.max(0, Math.ceil((deadline - performance.now()) / 1000))}s` : ""; }
  // a table's answer: who has bet, and when the spin comes, the ball's run (from where it is now, for a late arrival)
  function applyTable(a: TAnswer): void {
    if(!alive || !stage.isConnected || (table && table.id!==a.table.id)) return;
    const own=watching?null:a.seat;
    if(!tst || own!==tst.seat)table?.onSeat(own);
    roster(watching?a.seats.map(s=>({...s,you:false})):a.seats,own);
    tst = a; st = { ...st, cash: a.cash, history: a.history, limits: a.limits };
    deadline = a.round?.left != null ? performance.now() + a.round.left * 1000 : 0;
    const r = a.round;
    if (r && r.phase !== "betting" && r.number != null && r.id !== spunRound && !spin) {
      spunRound = r.id;
      const elapsed = r.phase === "spinning" ? Math.max(0, SPIN_SECS - (r.left ?? SPIN_SECS)) : 99;
      const me = r.players.find((p) => p.you);
      const from = rest ? drawWheelAngle(rest) : angle;
      const lines: FLine[] = r.players.flatMap((p) => p.bets.map((l) => ({ ...l, owner: p.you ? 0 : p.seat })));
      spin = { number: r.number, t0: performance.now() - elapsed * 1000, from, lines, payout: me?.payout ?? 0, win: (me?.payout ?? 0) > 0, cues: new Set(), total: me?.total ?? 0 };
      if (me) { lastBets = me.bets.map((l): [string, number] => [l.spot, l.amount]); }
      bets.clear(); undo.length = 0; say("");
      if (elapsed > LEAD + 9.3) finish();
    }
    if (r?.phase === "betting" && spunRound && r.id !== spunRound && !spin) { /* a new round: the felt is clear */ }
    drawBar();
  }
  async function placeBets(): Promise<void> {
    if (!table || !seated() || !tst?.can.bet || busy || spin || !bets.size) return;
    busy = true; drawBar();
    while (alive&&flying.some(f=>!f.landed)) await sleep(40);
    if(!alive||!stage.isConnected)return;
    try {
      const a = await Api.post<TAnswer>("/api/empire/rltable", { action: "bet", bets: [...bets.entries()].map(([spot, amount]) => ({ spot, amount })) });
      if (!alive) return;
      lastBets = [...bets.entries()]; bets.clear(); undo.length = 0;
      busy = false; applyTable(a);
    } catch (e) { busy = false; say(e instanceof Error ? e.message : String(e), "bad"); drawBar(); }
  }
  const say = (text: string, kind = ""): void => { banner.textContent = text; banner.className = `rl-banner${text ? " on" : ""} ${kind}`; };
  function place(z: Zone, value: number): void {
    const have = bets.get(z.id) ?? 0;
    if (have + value > st.limits.spot) { say(`At most ${money(st.limits.spot)} on one place`, "bad"); return; }
    if (total() + value > Math.min(st.limits.total, st.cash)) { say(total() + value > st.cash ? "Not enough cash on you" : `At most ${money(st.limits.total)} a spin`, "bad"); return; }
    if (rest && !bets.size) say("");
    bets.set(z.id, have + value); undo.push({ spot: z.id, amount: value });
    cueRoom("bet");
    flying.push({ spot: z.id, value, start: performance.now(), landed: false });
    drawBar();
  }
  function finish(): void {
    if (!spin) return;
    if(lastZoom){lastZoom=0;cueRoom("zoom",0);}
    if (table) {
      const s2 = spin; rest = { number: s2.number, from: s2.from }; angle = s2.from; spin = null; busy = false;
      const net = s2.payout - s2.total;
      say(`${s2.number} ${colorOf(s2.number).toUpperCase()}${s2.total ? ` · ${s2.payout ? `You win ${money(s2.payout)}${net !== 0 ? ` (${net > 0 ? "+" : "−"}${money(Math.abs(net))})` : ""}` : `No win · −${money(s2.total)}`}` : ""}`, net > 0 ? "good" : net < 0 ? "bad" : "even");
      drawBar(); return;
    }
    const s = spin, ans = st.spin!;
    rest = { number: s.number, from: s.from }; angle = s.from;
    spin = null; busy = false;
    const net = ans.payout - ans.total;
    say(`${s.number} ${colorOf(s.number).toUpperCase()} · ${ans.payout ? `You win ${money(ans.payout)}${net !== 0 ? ` (${net > 0 ? "+" : "−"}${money(Math.abs(net))})` : ""}` : `No win · −${money(ans.total)}`}`, net > 0 ? "good" : net < 0 ? "bad" : "even");
    drawBar();
  }
  async function doSpin(): Promise<void> {
    if(!alive||!seated()||!stage.isConnected||closed)return;
    if (table) { await placeBets(); return; }
    if (busy || spin || !bets.size) return;
    busy = true; drawBar();
    while (alive&&flying.some(f=>!f.landed)) await sleep(40);
    if(!alive||!stage.isConnected)return;
    const sent: Array<[string, number]> = [...bets.entries()];
    try {
      const a = await Api.post<Answer>("/api/empire/roulette", { action: "spin", bets: sent.map(([spot, amount]) => ({ spot, amount })) });
      if (!alive || !a.spin) return;
      st = a; lastBets = sent; bets.clear(); undo.length = 0; say("");
      // the rotor carries on from where it stopped
      const from = rest ? drawWheelAngle(rest) : angle;
      spin = { number: a.spin.number, t0: performance.now(), from, lines: a.spin.bets.map((l) => ({ ...l, owner: 0 })), total: a.spin.total, payout: a.spin.payout, win: a.spin.payout > 0, cues: new Set() };
      drawBar();
    } catch (e) {
      busy = false;
      if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) closed = true;
      else say(e instanceof Error ? e.message : String(e), "bad");
      drawBar();
    }
  }
  // the rotor's angle where a spin ended (the next spin starts from it)
  const drawWheelAngle = (r: { number: number; from: number }): number => {
    const turn = Math.PI * 2, wrap = (x: number): number => ((x % turn) + turn) % turn, target = ORDER.indexOf(r.number) * turn / 37;
    return wrap(r.from) + turn * 3 + wrap(-target - wrap(r.from));
  };

  // ---- input ----
  const toTable = (e: PointerEvent | MouseEvent): [number, number] => {
    // Browser hit testing already inverts the complete 3D transform for
    // offsetX/Y. Bounding-box interpolation would shift bets along the rail.
    return [e.offsetX / cv.clientWidth * W - X, e.offsetY / cv.clientHeight * H - Y];
  };
  const zoneAt = (x: number, y: number): Zone | null => zones.find(({ hit: r }) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) ?? null;
  cv.addEventListener("pointermove", (e) => { const [x, y] = toTable(e); hover = spin || busy || !seated() || (table&&!tst?.can.bet) ? null : zoneAt(x, y); cv.style.cursor = hover ? "pointer" : "default"; });
  cv.addEventListener("pointerleave", () => { hover = null; });
  cv.addEventListener("pointerdown", (e) => {
    if (!alive || !seated() || !e.isPrimary || e.button!==0 || spin || busy || closed || (table && (!tst?.can.bet))) return;
    const [x, y] = toTable(e), z = zoneAt(x, y);
    if (z) place(z, chip);
  });
  bar.addEventListener("click", (e) => {
    if(!alive||!seated())return;
    const t = e.target as HTMLElement, c = t.closest<HTMLButtonElement>("[data-chip]"), b = t.closest<HTMLButtonElement>("[data-a]");
    if (c) { chip = Number(c.dataset.chip); drawBar(); return; }
    if (!b || b.disabled || busy || spin) return;
    const a = b.dataset.a;
    if (a === "unbet" && table) {
      void (async () => { busy = true; drawBar(); try { applyTable(await Api.post<TAnswer>("/api/empire/rltable", { action: "unbet" })); } catch (err) { say(err instanceof Error ? err.message : String(err), "bad"); } busy = false; drawBar(); })();
      return;
    }
    if (a === "undo") { const u = undo.pop(); if (u) { const pending=flying.map(f=>f.spot).lastIndexOf(u.spot);if(pending>=0)flying.splice(pending,1); const v = (bets.get(u.spot) ?? 0) - u.amount; if (v > 0) bets.set(u.spot, v); else bets.delete(u.spot); } drawBar(); }
    else if (a === "clear") { flying.length=0; bets.clear(); undo.length = 0; drawBar(); }
    else if (a === "rebet") {
      void (async () => {
        busy = true; drawBar();
        for (const [s, v] of lastBets) { if(!alive||!stage.isConnected)return;const z = zoneById.get(s); if (z) { busy = false; place(z, v); busy = true; await sleep(90); } }
        busy = false; drawBar();
      })();
    }
    else if (a === "spin") void doSpin();
  });
  const onKey = (e: KeyboardEvent): void => { if (alive && stage.isConnected && !e.repeat && !(e.target instanceof Element && e.target.closest("button,input,select,textarea,a")) && (e.key === " " || e.key === "Enter")) { e.preventDefault(); void doSpin(); } };
  addEventListener("keydown", onKey);

  if (table) {
    // Viewing a full table only reads public state. No seat is consumed.
    const state=()=>Api.post<TAnswer>("/api/empire/rltable",{action:"state",table:table.id});
    try {
      const a=await changeSeat(async()=>{
        if(!alive||!stage.isConnected)return null;
        if(watching)return state();
        try {
          const joined=await Api.post<TAnswer>("/api/empire/rltable",{action:"join",table:table.id});
          entered=joined.seat!=null;
          if(!alive||!stage.isConnected){await leaveSeat();return null;}
          return joined;
        } catch(e){
          if((e as {status?:number}).status!==409)throw e;
          watching=true;
          return state();
        }
      });
      if(!a||!alive||!stage.isConnected){stop();return stop;}
      if(a.table.id!==table.id)throw new Error("Leave the other roulette table before watching this one.");
      applyTable(a);
    } catch (e) {
      if(!alive||!stage.isConnected){stop();return stop;}
      closed=true;
      bar.textContent=e instanceof Error?e.message:"Unable to open the table.";
      return stop;
    }
    timer=window.setInterval(tickLeft,250);
    void (async()=>{
      while(alive&&!closed){
        await sleep(1000);
        if(!alive||!stage.isConnected){stop();break;}
        if(busy)continue;
        const previous:TAnswer|null=tst;
        try{
          const a=await state();
          if(alive&&!busy&&previous===tst)applyTable(a);
        } catch { /* wait for the next snapshot */ }
      }
    })();
    return stop;
  }
  roster([{seat:3,you:true,name:"You"}],3);
  try { st = await Api.post<Answer>("/api/empire/roulette", { action: "state" }); }
  catch (e) { if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) closed = true; }
  drawBar();
  return stop;
}
const sleep = (ms: number): Promise<void> => new Promise((ok) => window.setTimeout(ok, ms));
