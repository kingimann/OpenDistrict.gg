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

export async function mountRoulette(root: HTMLElement, setCash: (n: number) => void): Promise<() => void> {
  root.insertAdjacentHTML("beforeend", `<main class="rl-stage" id="rl-stage"><canvas id="rl-canvas"></canvas><div class="rl-banner" id="rl-banner"></div></main>
    <footer class="cs-bar" id="rl-bar"></footer>`);
  const stage = document.getElementById("rl-stage")!, cv = document.getElementById("rl-canvas") as HTMLCanvasElement, bar = document.getElementById("rl-bar")!;
  const banner = document.getElementById("rl-banner")!;
  const g = cv.getContext("2d")!;
  const load = (p: string): Promise<HTMLImageElement> => new Promise((ok) => { const im = new Image(); im.onload = im.onerror = () => ok(im); im.src = art(p); });
  const [base, bowl, rotor, spindle, light, ball, glow, dealer, push, player, dolly, flash, board] = await Promise.all([
    "table-base.webp", "wheel/bowl.webp", "wheel/rotor.webp", "wheel/spindle.webp", "wheel/light.webp", "wheel/ball.webp", "wheel/pocket-light.webp",
    "cast/dealer-launch.webp", "cast/dealer-push.webp", "cast/player.webp", "props/dolly.webp", "props/number-glow.webp", "props/history.webp"].map(load));
  const wheel: WheelImages = { bowl: bowl!, rotor: rotor!, spindle: spindle!, light: light!, ball: ball!, glow: glow! };
  const chipIm = new Map<number, HTMLImageElement>(), tossIm = new Map<number, HTMLImageElement>();
  await Promise.all(CHIPS.map(async (v) => { chipIm.set(v, await load(`chips/${v}.webp`)); tossIm.set(v, await load(`chips/toss-${v}.webp`)); }));
  let zones: Zone[] = [];
  try { zones = (await (await fetch(art("zones.json"))).json() as { zones: Zone[] }).zones; } catch { /* no betting without the layout */ }
  const zoneById = new Map(zones.map((z) => [z.id, z]));

  // ---- the state ----
  let st: Answer = { cash: 0, history: [], limits: { min: 5, spot: 5000, total: 10000 } };
  let chip = 25, hover: Zone | null = null, alive = true, busy = false, closed = false;
  const bets = new Map<string, number>(), undo: Array<{ spot: string; amount: number }> = [];
  let lastBets: Array<[string, number]> = [];
  const flying: Array<{ spot: string; value: number; start: number; landed: boolean }> = [];
  let spin: { number: number; t0: number; from: number; lines: Line[]; payout: number; win: boolean; cues: Set<string> } | null = null;
  let rest: { number: number; from: number } | null = null, angle = 0;
  const total = (): number => [...bets.values()].reduce((a, b) => a + b, 0);
  const inAir = (spot: string): number => flying.filter((f) => f.spot === spot && !f.landed).reduce((a, f) => a + f.value, 0);

  // ---- drawing ----
  function resize(): void {
    const r = stage.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    cv.width = Math.round(r.width * dpr); cv.height = Math.round(r.height * dpr);
  }
  new ResizeObserver(resize).observe(stage); resize();
  const circle = (x: number, y: number, r: number, c: string): void => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fillStyle = c; g.fill(); };
  function badge(n: number, x: number, y: number, size: number): void {
    g.save(); g.translate(x, y); g.scale(size / 96, size / 96);
    circle(0, 0, 46, "#e9bc6e"); circle(0, 0, 42, n === 0 ? "#018257" : RED.has(n) ? "#cf2336" : "#191c27");
    g.fillStyle = "#fff9e3"; g.font = "bold 51px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), 0, 2, 72);
    g.restore();
  }
  // a stack of chips on the felt: the largest at the bottom, 5 px a chip
  function stack(amount: number, x: number, y: number, alpha = 1, d = 66): void {
    if (amount <= 0) return;
    g.save(); g.globalAlpha = alpha;
    chipsOf(amount).forEach((v, k) => { circle(x + 2, y + 4 - k * 5, d * 0.47, "rgba(21,16,21,.55)"); g.drawImage(chipIm.get(v)!, x - d / 2, y - d / 2 - k * 5, d, d); });
    g.restore();
  }
  function cell(n: number): [number, number, number, number] { const [x, y] = centerOf(n); return n === 0 ? [x - 44, y - 186, 88, 372] : [x - 44, y - 62, 88, 124]; }

  function draw(now: number): void {
    if (!alive) return;
    requestAnimationFrame(draw);
    const k = cv.width / W;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
    g.setTransform(k, 0, 0, k, 0, 0);
    const t = spin ? (now - spin.t0) / 1000 : 0, el = t - LEAD;
    const zoom = spin ? smooth(LEAD + 0.54, LEAD + 2.14, t) * (1 - smooth(LEAD + 6.92, LEAD + 8.1, t)) : 0;
    const S = mix(1, 1.94, zoom);
    g.save(); g.translate(W / 2, H / 2); g.scale(S, S); g.translate(-mix(W / 2, X + 555, zoom), -mix(H / 2, Y + 560, zoom)); g.translate(X, Y);
    g.drawImage(base!, 0, 0, 2400, 1120);
    // the wheel: spinning to the server's number, or at rest where it stopped
    if (spin) drawWheel(g, wheel, spin.number, el, 555, 560, 880.64, spin.from);
    else if (rest) drawWheel(g, wheel, rest.number, SPIN_SECONDS, 555, 560, 880.64, rest.from);
    else drawWheel(g, wheel, 0, -1, 555, 560, 880.64, angle);
    // the history board: the newest first
    const settled = spin && el >= SETTLE;
    const hist = spin && !settled ? st.history.slice(1) : st.history;
    g.drawImage(board!, 1428, -192, 924, 924 * board!.naturalHeight / Math.max(1, board!.naturalWidth));
    hist.slice(0, 7).forEach((n, j) => badge(n, 1428 + (104.5 + j * 148) * 0.84, -111.36, settled && j === 0 ? 98 : 89));
    // where the chip would go
    if (!spin && hover && !closed) {
      g.save(); g.fillStyle = "rgba(255,214,120,.26)"; g.strokeStyle = "rgba(255,226,150,.9)"; g.lineWidth = 4;
      for (const n of hover.numbers) { const [x, y, w, h] = cell(n); g.beginPath(); g.roundRect(x, y, w, h, 10); g.fill(); g.stroke(); }
      g.restore();
      stack(chip, hover.x, hover.y - (bets.get(hover.id) ?? 0 ? chipsOf(bets.get(hover.id)!).length * 5 : 0), 0.5);
    }
    // the chips on the felt, and after the spin: the losers raked to the dealer, the winners paid and pushed back to you
    const lines = spin ? spin.lines : [...bets.entries()].map(([s, a]) => ({ spot: s, amount: a, win: false, payout: 0 }));
    lines.forEach((ln, j) => {
      const z = zoneById.get(ln.spot); if (!z) return;
      const shown = spin ? ln.amount : ln.amount - inAir(ln.spot);
      if (!spin || t < LEAD + 7.14) { stack(shown, z.x, z.y); return; }
      if (!ln.win) {
        const f = smooth(LEAD + 7.14 + j * 0.05, LEAD + 7.98 + j * 0.05, t);
        stack(ln.amount, mix(z.x, TRAY[0], f), mix(z.y, TRAY[1], f), 1 - smooth(0.84, 1, f)); return;
      }
      const p = smooth(LEAD + 7.34, LEAD + 8.27, t), q = smooth(LEAD + 8.28, LEAD + 9.18, t);
      const side = z.x > 2110 ? -69 : 69;
      stack(ln.payout - ln.amount, mix(mix(1450, z.x + side, p), HOME[0], q), mix(mix(215, z.y, p), HOME[1], q), smooth(LEAD + 7.34, LEAD + 7.48, t) * (1 - smooth(0.82, 1, q)));
      stack(ln.amount, mix(z.x, HOME[0], q), mix(z.y, HOME[1], q), 1 - smooth(0.82, 1, q));
    });
    // chips in the air, from your hand to the felt
    for (const f of flying) {
      const z = zoneById.get(f.spot); if (!z) continue;
      const s = (now - f.start) / 1000;
      if (s > 0.75) { if (!f.landed) f.landed = true; continue; }
      if (s > 0.56 && !f.landed) { f.landed = true; sound(Math.random() < 0.5 ? "chip-1" : "chip-2", 0.7); }
      const m = clamp(s / 0.58), prog = 1 - (1 - m) ** 1.58, lift = 145 * 4 * m * (1 - m);
      const below = chipsOf(Math.max(5, (bets.get(f.spot) ?? 0) - inAir(f.spot))).length;
      const x = mix(HAND[0], z.x, prog), y = mix(HAND[1], z.y - below * 5, prog), d = mix(92, 66, prog) + lift * 0.11;
      circle(x + 2, y + 4, d * 0.45, "rgba(19,6,21,.5)");
      const fr = Math.min(23, Math.floor(s * 32));
      g.drawImage(tossIm.get(f.value)!, (fr % 12) * 80, Math.floor(fr / 12) * 80, 80, 80, x - d / 2, y - d / 2 - lift, d, d);   // (the toss sheets: 12 x 2 frames of 80 px)
    }
    for (let i = flying.length - 1; i >= 0; i--) if ((now - flying[i]!.start) / 1000 > 0.75) flying.splice(i, 1);
    // the winning number marked once the ball has settled
    if (settled && spin) {
      const [nx, ny] = centerOf(spin.number), f = smooth(SETTLE, SETTLE + 0.27, el);
      g.save(); g.globalAlpha = f;
      g.drawImage(flash!, nx - 45, ny - 63, 90, 126);
      const d = 96 + 18 * (1 - f); g.drawImage(dolly!, nx - d / 2, ny - d / 2 - 33 * (1 - f), d, d);
      g.restore();
    }
    // the dealer: the launch (the ball leaves the hand on frame 17), across to the layout, the push when paying
    const df = spin ? Math.round(clamp((t - LEAD + 17 / 30) * 30 / 35) * 35) : 0;
    const track = spin ? smooth(LEAD + 3.62, LEAD + 5.5, t) - smooth(LEAD + 7.97, LEAD + 9.64, t) : 0;
    const pushing = !!spin && spin.win && t >= LEAD + 6.8 && t <= LEAD + 7.97;
    const pf = Math.round(clamp((t - (LEAD + 7.34) + 17 / 30) * 30 / 35) * 35), fr = pushing ? pf : df;
    g.drawImage(pushing ? push! : dealer!, (fr % 6) * 192, Math.floor(fr / 6) * 252, 192, 252, 750 + 310 * track, -245 + 5 * Math.sin(track * Math.PI * 4), 440, 577.5);
    // you, in front
    g.drawImage(player!, 1543 - 230, 1238 - 230, 460, 460);
    if (spin && zoom > 0.82 && settled) {
      g.save(); g.globalAlpha = smooth(SETTLE, SETTLE + 0.37, el) * smooth(0.82, 1, zoom);
      g.beginPath(); g.roundRect(1041, 450, 169, 178, 26); g.fillStyle = "rgba(17,14,21,.93)"; g.fill(); g.strokeStyle = "#f9d082"; g.lineWidth = 3; g.stroke();
      badge(spin.number, 1125, 518, 109);
      g.fillStyle = "#fce7ac"; g.font = "bold 27px system-ui"; g.textAlign = "center"; g.fillText(colorOf(spin.number).toUpperCase(), 1125, 596, 132);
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
  requestAnimationFrame(draw);

  // ---- the bar ----
  function drawBar(): void {
    if (!alive) return;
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
  const say = (text: string, kind = ""): void => { banner.textContent = text; banner.className = `rl-banner${text ? " on" : ""} ${kind}`; };
  function place(z: Zone, value: number): void {
    const have = bets.get(z.id) ?? 0;
    if (have + value > st.limits.spot) { say(`At most ${money(st.limits.spot)} on one place`, "bad"); return; }
    if (total() + value > Math.min(st.limits.total, st.cash)) { say(total() + value > st.cash ? "Not enough cash on you" : `At most ${money(st.limits.total)} a spin`, "bad"); return; }
    if (rest && !bets.size) say("");
    bets.set(z.id, have + value); undo.push({ spot: z.id, amount: value });
    flying.push({ spot: z.id, value, start: performance.now(), landed: false });
    drawBar();
  }
  function finish(): void {
    if (!spin) return;
    const s = spin, ans = st.spin!;
    rest = { number: s.number, from: s.from }; angle = s.from;
    spin = null; busy = false;
    const net = ans.payout - ans.total;
    say(`${s.number} ${colorOf(s.number).toUpperCase()} · ${ans.payout ? `You win ${money(ans.payout)}${net !== 0 ? ` (${net > 0 ? "+" : "−"}${money(Math.abs(net))})` : ""}` : `No win · −${money(ans.total)}`}`, net > 0 ? "good" : net < 0 ? "bad" : "even");
    drawBar();
  }
  async function doSpin(): Promise<void> {
    if (busy || spin || !bets.size) return;
    busy = true; drawBar();
    while (flying.some((f) => !f.landed)) await sleep(40);
    const sent: Array<[string, number]> = [...bets.entries()];
    try {
      const a = await Api.post<Answer>("/api/empire/roulette", { action: "spin", bets: sent.map(([spot, amount]) => ({ spot, amount })) });
      if (!alive || !a.spin) return;
      st = a; lastBets = sent; bets.clear(); undo.length = 0; say("");
      // the rotor carries on from where it stopped
      const from = rest ? drawWheelAngle(rest) : angle;
      spin = { number: a.spin.number, t0: performance.now(), from, lines: a.spin.bets, payout: a.spin.payout, win: a.spin.payout > 0, cues: new Set() };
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
    const r = cv.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width * W - X, (e.clientY - r.top) / r.height * H - Y];
  };
  const zoneAt = (x: number, y: number): Zone | null => zones.find(({ hit: r }) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h) ?? null;
  cv.addEventListener("pointermove", (e) => { const [x, y] = toTable(e); hover = spin ? null : zoneAt(x, y); cv.style.cursor = hover ? "pointer" : "default"; });
  cv.addEventListener("pointerleave", () => { hover = null; });
  cv.addEventListener("pointerdown", (e) => {
    if (spin || busy || closed) return;
    const [x, y] = toTable(e), z = zoneAt(x, y);
    if (z) place(z, chip);
  });
  bar.addEventListener("click", (e) => {
    const t = e.target as HTMLElement, c = t.closest<HTMLButtonElement>("[data-chip]"), b = t.closest<HTMLButtonElement>("[data-a]");
    if (c) { chip = Number(c.dataset.chip); drawBar(); return; }
    if (!b || b.disabled || busy || spin) return;
    const a = b.dataset.a;
    if (a === "undo") { const u = undo.pop(); if (u) { const v = (bets.get(u.spot) ?? 0) - u.amount; if (v > 0) bets.set(u.spot, v); else bets.delete(u.spot); } drawBar(); }
    else if (a === "clear") { bets.clear(); undo.length = 0; drawBar(); }
    else if (a === "rebet") {
      void (async () => {
        busy = true; drawBar();
        for (const [s, v] of lastBets) { const z = zoneById.get(s); if (z) { busy = false; place(z, v); busy = true; await sleep(90); } }
        busy = false; drawBar();
      })();
    }
    else if (a === "spin") void doSpin();
  });
  const onKey = (e: KeyboardEvent): void => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); void doSpin(); } };
  addEventListener("keydown", onKey);

  try { st = await Api.post<Answer>("/api/empire/roulette", { action: "state" }); }
  catch (e) { if ((e as { status?: number }).status === 404 || /not found/i.test(String((e as Error)?.message))) closed = true; }
  drawBar();
  return () => { alive = false; removeEventListener("keydown", onKey); };
}
const sleep = (ms: number): Promise<void> => new Promise((ok) => window.setTimeout(ok, ms));
