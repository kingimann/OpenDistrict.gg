// The loading screens' stage (owner, 2026-12-17: "improve the loading screens with the new models"). A small lit
// plinth (client/loading.css: pure CSS, there on the first paint) with the game's own Depth characters on it, drawn
// from the very sheets the game itself loads (art/people/<body>-walk.webp and friends), so the stage costs the page
// nothing the game would not fetch anyway: the player's own body walking a loop through all 8 directions, with a
// mode's cast (a friend who turns to watch, zombies on your heels, a sparring partner, the casino's dealer).
//
// It never holds the loading up: the sheets are asked for at low priority, nothing waits on them, and each character
// simply fades in when its sheet has arrived. The loop stops by itself once its screen is removed, and idles (a cheap
// check a few times a second) while its screen is hidden. This module imports nothing, so a page can load it on its
// own (dist/loadscreen.js) long before the game's code arrives.

type Cast = "stroll" | "solo" | "chase" | "horde" | "fight" | "casino";
interface Sheet { url: string; cw: number; ch: number; fx: number; fy: number; fig: number }

const SHEETS = {
  walk: (body: string): Sheet => ({ url: `art/people/${body}-walk.webp`, cw: 168, ch: 252, fx: 84, fy: 236.9, fig: 215 }),
  stand: (body: string): Sheet => ({ url: `art/people/${body}-stand.webp`, cw: 168, ch: 252, fx: 84, fy: 236.9, fig: 215 }),
  punch: (body: string): Sheet => ({ url: `art/people/${body}-punch.webp`, cw: 294, ch: 294, fx: 147, fy: 236.9, fig: 215 }),
  shamble: (): Sheet => ({ url: "art/people/zombie-shamble.webp", cw: 294, ch: 294, fx: 147, fy: 236.9, fig: 215 }),
  // the casino floor's people (casinoFloor.ts): 12 columns (4 idle, then 8 of the walk) by 8 directions
  floor: (skin: string): Sheet => ({ url: `art/casino/floor/people/${skin}.webp`, cw: 136, ch: 208, fx: 68, fy: 191, fig: 176 }),
};

// The player's body (0 the man, 1 the woman), remembered on this device by kian.ts when their look loads or changes,
// so a loading screen can show them before anything has been asked of the server.
export function myBody(): 0 | 1 {
  try { return localStorage.getItem("od.look.body") === "1" ? 1 : 0; } catch { return 0; }
}
export function rememberBody(body: number | undefined): void {
  try { localStorage.setItem("od.look.body", body === 1 ? "1" : "0"); } catch { /* private mode */ }
}

const images = new Map<string, Promise<HTMLImageElement | null>>();
function picture(url: string): Promise<HTMLImageElement | null> {
  let p = images.get(url);
  if (!p) {
    const im = new Image();
    im.decoding = "async";
    (im as HTMLImageElement & { fetchPriority?: string }).fetchPriority = "low";
    im.src = new URL(url, document.baseURI).href;
    p = im.decode().then(() => im, () => (im.complete && im.naturalWidth ? im : null));
    images.set(url, p);
  }
  return p;
}

// The stage's inside, for screens made in code (the map's cover, the casino floor's boot): the same as the pages' own.
export function stageHTML(theme: string, cast: Cast, small = false): string {
  return `<div class="ls-stage${small ? " ls-small" : ""}" data-theme="${theme}" data-cast="${cast}" aria-hidden="true"><div class="ls-glow"></div><div class="ls-beam"></div><div class="ls-floor"></div></div>`;
}

// The drawing space: 400 x 280, the plinth's centre at (200, 190); a floor point (u, v) is at (200 + u - v, 190 + (u + v) / 2).
const W = 400, H = 280, CX = 200, CY = 190;
const at = (u: number, v: number): [number, number] => [CX + u - v, CY + (u + v) / 2];
const rowOf = (dx: number, dy: number, keep: number): number => (Math.abs(dx) + Math.abs(dy) < 1e-6 ? keep : (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8);

interface Actor { sheet: Sheet; img: HTMLImageElement | null; x: number; y: number; row: number; col: number; h: number }

const running = new WeakSet<HTMLElement>();

// Starts (or keeps) a stage's characters going; a second call for the same stage does nothing.
export function startStage(el: HTMLElement): void {
  if (running.has(el)) return;
  running.add(el);
  const cast = (el.dataset["cast"] ?? "stroll") as Cast;
  const body = myBody(), me = body === 1 ? "female" : "male", other = body === 1 ? "male" : "female";
  let skin = body === 1 ? "lady" : "player";
  try { const v = localStorage.getItem("od.casino.look"); if (v === "player" || v === "lady") skin = v; } catch { /* default */ }
  const want: Record<string, Sheet> =
    cast === "solo" ? { me: SHEETS.walk(me) }
    : cast === "stroll" ? { me: SHEETS.walk(me), friend: SHEETS.stand(other) }
    : cast === "chase" || cast === "horde" ? { me: SHEETS.walk(me), zed: SHEETS.shamble() }
    : cast === "fight" ? { me: SHEETS.punch(me), foe: SHEETS.punch(other) }
    : { me: SHEETS.walk(me), dealer: SHEETS.floor("dealer") };   // (you, as the game draws you: never the floor pack's stand-in)
  const got: Record<string, HTMLImageElement | null> = {};
  for (const [k, s] of Object.entries(want)) {
    void picture(s.url).then((im) => { got[k] = im; if (im && k === "me") el.classList.add("live"); });
  }

  let canvas = el.querySelector("canvas");
  if (!canvas) { canvas = document.createElement("canvas"); el.append(canvas); }
  const g = canvas.getContext("2d")!;
  const t0 = performance.now();
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;   // (a single pose, no motion)

  const draw = (a: Actor): void => {
    if (!a.img) return;
    const k = a.h / a.sheet.fig, s = a.sheet;
    // the soft shadow under the feet, then the figure
    const r = 34 * a.h / 120;
    const sh = g.createRadialGradient(a.x, a.y, 0, a.x, a.y, r);
    sh.addColorStop(0, "rgba(0,0,0,.62)"); sh.addColorStop(0.55, "rgba(0,0,0,.3)"); sh.addColorStop(1, "rgba(0,0,0,0)");
    g.save(); g.translate(a.x, a.y); g.scale(1, 0.42); g.translate(-a.x, -a.y);
    g.fillStyle = sh; g.beginPath(); g.arc(a.x, a.y, r, 0, Math.PI * 2); g.fill(); g.restore();
    g.drawImage(a.img, a.col * s.cw, a.row * s.ch, s.cw, s.ch, a.x - s.fx * k, a.y - s.fy * k, s.cw * k, s.ch * k);
  };
  // a walker on a circle of radius R about the plinth's centre, `lag` radians behind the leader
  const walker = (sheet: Sheet, img: HTMLImageElement | null, t: number, R: number, lag: number, speed: number, stride: number, frames: number, col0: number, h: number): Actor => {
    const th = t * speed - lag, [x, y] = at(R * Math.cos(th), R * Math.sin(th));
    const [x2, y2] = at(R * Math.cos(th + 0.01), R * Math.sin(th + 0.01));
    const dist = t * speed * R * Math.SQRT2;   // (roughly the distance walked on the screen)
    return { sheet, img, x, y, row: rowOf(x2 - x, y2 - y, 0), col: col0 + Math.floor(dist / stride * frames) % frames, h };
  };

  const frame = (now: number): void => {
    const t = still ? 1.3 : (now - t0) / 1000;
    const dpr = Math.min(2, window.devicePixelRatio || 1), cw = canvas!.clientWidth, ch = canvas!.clientHeight;
    if (canvas!.width !== Math.round(cw * dpr) || canvas!.height !== Math.round(ch * dpr)) { canvas!.width = Math.round(cw * dpr); canvas!.height = Math.round(ch * dpr); }
    g.setTransform(canvas!.width / W, 0, 0, canvas!.height / H, 0, 0);
    g.clearRect(0, 0, W, H);
    g.imageSmoothingQuality = "high";
    const actors: Actor[] = [];
    if (cast === "solo" || cast === "stroll") {
      const m = walker(want["me"]!, got["me"] ?? null, t, 62, 0, 0.75, 84, 8, 0, 128);
      actors.push(m);
      if (want["friend"]) {
        // the friend stands in the middle and turns to keep the walker in view
        const [fx, fy] = at(-6, -6);
        actors.push({ sheet: want["friend"]!, img: got["friend"] ?? null, x: fx, y: fy, row: rowOf(m.x - fx, m.y - fy, 0), col: 0, h: 124 });
      }
    } else if (cast === "chase" || cast === "horde") {
      actors.push(walker(want["me"]!, got["me"] ?? null, t, 64, 0, 0.62, 84, 8, 0, 124));
      actors.push(walker(want["zed"]!, got["zed"] ?? null, t, 64, 1.15, 0.62, 62, 8, 0, 120));
      if (cast === "horde") actors.push(walker(want["zed"]!, got["zed"] ?? null, t + 0.37, 64, 2.25, 0.62, 62, 8, 0, 116));
    } else if (cast === "fight") {
      // a sparring round: one jabs, a beat, the other answers (the punch: 9 frames at 12 a second)
      const cyc = t % 2.6, A = cyc < 0.75 ? Math.floor(cyc * 12) : 0, B = cyc >= 1.3 && cyc < 2.05 ? Math.floor((cyc - 1.3) * 12) : 0;
      const bob = (p: number): number => Math.sin(t * 5 + p) * 1.2;
      const [ax, ay] = at(-2, 46), [bx, by] = at(26, -22);
      actors.push({ sheet: want["me"]!, img: got["me"] ?? null, x: ax, y: ay + bob(0), row: 3, col: Math.min(8, A), h: 132 });
      actors.push({ sheet: want["foe"]!, img: got["foe"] ?? null, x: bx, y: by + bob(2), row: 7, col: Math.min(8, B), h: 132 });
      const hit = A === 4 ? [bx - 6, by - 82] : B === 4 ? [ax + 6, ay - 82] : null;
      if (hit) {   // the blow lands: a small burst
        g.save(); g.translate(hit[0]!, hit[1]!); g.fillStyle = "rgba(255,240,190,.9)"; g.beginPath();
        for (let i = 0; i < 16; i++) { const r = i % 2 ? 5 : 13, a = i * Math.PI / 8; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        g.fill(); g.restore();
      }
    } else {
      // the casino: you stroll the carpet while the dealer waits at the middle, turning to greet you
      const m = walker(want["me"]!, got["me"] ?? null, t, 64, 0, 0.55, 84, 8, 0, 128);
      const [dx, dy] = at(-4, -4);
      actors.push(m, { sheet: want["dealer"]!, img: got["dealer"] ?? null, x: dx, y: dy, row: rowOf(m.x - dx, m.y - dy, 0), col: Math.floor(t * 2) % 4, h: 128 });
    }
    actors.sort((a, b) => a.y - b.y);
    for (const a of actors) draw(a);
  };

  const tick = (now: number): void => {
    if (!el.isConnected) { running.delete(el); return; }
    if (document.hidden || el.getClientRects().length === 0) { window.setTimeout(() => requestAnimationFrame(tick), 300); return; }
    frame(now);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// The casino's loading tips (casino.html #cs-loading and the floor's own boot screen).
export const CASINO_TIPS = [
  "Blackjack pays 3:2. The dealer stands on 17.",
  "Walk up to any table and press E (or tap it) to sit down.",
  "Bets come out of the cash on you, not the bank.",
  "The prize wheel gives one free spin every day.",
  "Roulette: red or black pays even money; a single number pays 35 to 1.",
  "Press M on the floor for the directory of every table.",
];

// Tips that change every few seconds, with a fade, until the element is gone.
export function rotateTips(el: HTMLElement, tips: string[], ms = 3600): void {
  let i = Math.floor(Math.random() * tips.length);
  el.textContent = tips[i]!;
  const timer = window.setInterval(() => {
    if (!el.isConnected) return window.clearInterval(timer);
    el.style.opacity = "0";
    window.setTimeout(() => { i = (i + 1) % tips.length; el.textContent = tips[i]!; el.style.opacity = "1"; }, 350);
  }, ms);
}
