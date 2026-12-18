// The loading screens' stage (owner, 2026-12-17: "improve the loading screens with the new models"). A small lit
// plinth (client/loading.css: pure CSS, there on the first paint) with the game's characters on it, rendered from the
// wardrobe's live rig (the OD Wardrobe pack, the same rig the game draws everyone with) into strips once it is ready:
// the player's own body walking a loop through all 8 directions, with a mode's cast (a friend who turns to watch,
// zombies on your heels, a sparring partner).
//
// It never holds the loading up: the sheets are asked for at low priority, nothing waits on them, and each character
// simply fades in when its sheet has arrived. The loop stops by itself once its screen is removed, and idles (a cheap
// check a few times a second) while its screen is hidden. This module imports nothing, so a page can load it on its
// own (dist/loadscreen.js) long before the game's code arrives.

type Cast = "stroll" | "solo" | "chase" | "horde" | "fight" | "casino";
// rig: a strip rendered at runtime from the wardrobe's live rig (art/outfit8/wardrobe.js, the OD Wardrobe pack), eight
// rows (S, SE, E, NE, N, NW, W, SW) of `cols` poses, in the cells the CSS animation steps through; url: a picture
interface Sheet { url: string; cw: number; ch: number; fx: number; fy: number; fig: number; cols: number; rig?: { key: string; body: number; raw: boolean } }

const SHEETS = {
  walk: (body: number): Sheet => ({ url: "", cw: 168, ch: 252, fx: 84, fy: 237, fig: 214, cols: 8, rig: { key: "walk", body, raw: false } }),
  stand: (body: number): Sheet => ({ url: "", cw: 168, ch: 252, fx: 84, fy: 237, fig: 214, cols: 1, rig: { key: "idle", body, raw: false } }),
  punch: (body: number): Sheet => ({ url: "", cw: 294, ch: 294, fx: 147, fy: 237, fig: 214, cols: 9, rig: { key: "punch", body, raw: true } }),
  shamble: (): Sheet => ({ url: "art/people/zombie-shamble.webp", cw: 294, ch: 294, fx: 147, fy: 236.9, fig: 215, cols: 8 }),
};

// The live rig, loaded once by the stage (a classic script: the game's own npclooks.ts finds it already there). The
// stage's figures are rendered from it into strips once it is ready (a few dozen poses, once), then the browser's
// compositor animates them; before that the figures are not shown (no older art).
type Rig = { ready: Promise<unknown>; basics(body: 0 | 1): object; animate(out: HTMLCanvasElement, look: object, dir: number, key: string, phase: number, raw?: boolean): HTMLCanvasElement };
let rigP: Promise<Rig | null> | null = null;
function rig(): Promise<Rig | null> {
  rigP ??= new Promise<Rig | null>((done) => {
    const ready = (): void => { const w = (window as unknown as { Wardrobe?: Rig }).Wardrobe; if (w) void w.ready.then(() => done(w), () => done(null)); else done(null); };
    const src = new URL("art/outfit8/wardrobe.js", document.baseURI).href;
    const have = [...document.scripts].find((x) => x.src === src);
    if ((window as unknown as { Wardrobe?: Rig }).Wardrobe) { ready(); return; }
    const el = have ?? document.createElement("script");
    el.addEventListener("load", ready); el.addEventListener("error", () => done(null));
    if (!have) { el.src = src; document.head.append(el); }
  });
  return rigP;
}
const strips = new Map<string, Promise<string | null>>();
function rigStrip(s: Sheet): Promise<string | null> {
  const r = s.rig!, key = `${r.key}:${r.body}`;
  let p = strips.get(key);
  if (!p) {
    p = rig().then((w) => new Promise<string | null>((done) => {
      if (!w) { done(null); return; }
      const look = w.basics(r.body ? 1 : 0), tmp = document.createElement("canvas"), cv = document.createElement("canvas");
      cv.width = s.cols * s.cw; cv.height = 8 * s.ch;
      const c = cv.getContext("2d")!;
      for (let row = 0; row < 8; row++) for (let col = 0; col < s.cols; col++) {
        w.animate(tmp, look, row, r.key, s.cols > 1 ? col / (r.key === "walk" ? s.cols : s.cols - 1) : 0, r.raw);
        // (a raw frame is twice a cell, feet at (2 fx, 474); so is a walk's)
        c.drawImage(tmp, col * s.cw + s.fx - tmp.width / 4, row * s.ch + s.fy - (tmp.height > tmp.width * 1.2 && r.raw ? 638 : 474) / 2, tmp.width / 2, tmp.height / 2);
      }
      cv.toBlob((b) => done(b ? URL.createObjectURL(b) : null), "image/webp", 0.92);
    }));
    strips.set(key, p);
  }
  return p;
}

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

const running = new WeakSet<HTMLElement>();

// Starts (or keeps) a stage's characters going; a second call for the same stage does nothing.
export function startStage(el: HTMLElement): void {
  if (running.has(el)) return;
  running.add(el);
  const cast = (el.dataset["cast"] ?? "stroll") as Cast;
  const body = myBody(), me = body, other = body === 1 ? 0 : 1;
  const want: Record<string, Sheet> =
    cast === "solo" ? { me: SHEETS.walk(me) }
    : cast === "stroll" ? { me: SHEETS.walk(me), friend: SHEETS.stand(other) }
    : cast === "chase" || cast === "horde" ? { me: SHEETS.walk(me), zed: SHEETS.shamble() }
    : cast === "fight" ? { me: SHEETS.punch(me), foe: SHEETS.punch(other) }
    : { me: SHEETS.walk(me) };   // (only you, as the game draws you: owner, no second character on the casino's loading screens)
  const got: Record<string, HTMLImageElement | null> = {};
  // (a rig strip's picture goes into its figures as soon as it is rendered)
  const later: Array<[Sheet, HTMLImageElement]> = [];
  for (const [k, s] of Object.entries(want)) {
    if (s.rig) void rigStrip(s).then((url) => {
      if (!url) return;
      for (const [sh, im] of later) if (sh === s) im.src = url;
      if (k === "me") el.classList.add("live");
    });
    else void picture(s.url).then((im) => { got[k] = im; if (im && k === "me") el.classList.add("live"); });
  }

  // The characters are DOM sprites moved only by CSS animations made here once (transforms, stepped through the
  // sheet's frames), so the browser's compositor keeps them walking while the game's code is still loading and the
  // page's own thread is busy (owner, 2026-12-18: the canvas loop froze during those long tasks: "the animations dont run").
  const id = `ls${++stageCount}`;
  const layer = document.createElement("div");
  layer.className = "ls-sprites";   // (they walk even with reduced motion on, as the game's own characters do: owner, "there frozen")
  el.append(layer);
  const fit = (): void => { const w = el.clientWidth; if (w) layer.style.transform = `scale(${w / W})`; };
  fit();
  if (typeof ResizeObserver === "function") new ResizeObserver(fit).observe(el); else window.addEventListener("resize", fit);
  const css: string[] = [];
  let n = 0;
  const px = (v: number): string => `${Math.round(v * 100) / 100}px`;
  const pct = (f: number): string => `${Math.round(f * 10000) / 100}%`;
  // one character: its shadow, then its window on the sheet; returns the names to animate
  const first = new Map<string, string>();   // (each animation's first frame: where a character stands if animations are off)
  const sprite = (sheet: Sheet, h: number, pos: string, rows: string, cols: string, z: string): HTMLElement => {
    const k = h / sheet.fig, a = document.createElement("div"), r = 34 * h / 120;
    a.className = "ls-a";
    a.style.animation = `${pos}${z ? `, ${z}` : ""}`;
    a.style.cssText += `;${first.get(pos.split(" ")[0]!) ?? ""};${first.get(z.split(" ")[0]!) ?? ""}`;
    const row0 = first.get(rows.split(" ")[0]!) ?? "";
    a.innerHTML = `<i class="ls-sh" style="left:${px(-r)};top:${px(-r * 0.42)};width:${px(r * 2)};height:${px(r * 0.84)}"></i>`
      + `<div class="ls-w" style="left:${px(-sheet.fx * k)};top:${px(-sheet.fy * k)};width:${px(sheet.cw * k)};height:${px(sheet.ch * k)}">`
      + `<div class="ls-r" style="animation:${rows};${row0}"><img alt="" draggable="false" decoding="async"${sheet.url ? ` src="${new URL(sheet.url, document.baseURI).href}"` : ""}`
      + ` style="width:${px(sheet.cols * sheet.cw * k)};height:${px(8 * sheet.ch * k)};animation:${cols}"></div></div>`;
    layer.append(a);
    if (sheet.rig) { const im = a.querySelector("img")!; later.push([sheet, im]); const done = strips.get(`${sheet.rig.key}:${sheet.rig.body}`); void done?.then((url) => { if (url) im.src = url; }); }
    return a;
  };
  const kf = (frames: Array<[number, string]>): string => {
    const name = `${id}-${++n}`;
    first.set(name, frames[0]![1]);
    css.push(`@keyframes ${name}{${frames.map(([f, v]) => `${pct(f)}{${v}}`).join("")}}`);
    return name;
  };
  const still1 = (v: string): string => `${kf([[0, v], [1, v]])} 1s step-end infinite`;
  const rowY = (sheet: Sheet, h: number, row: number): string => `transform:translateY(${px(-row * sheet.ch * h / sheet.fig)})`;
  // the walk cycle: every column in turn, `cycle` seconds a stride
  const strideCols = (sheet: Sheet, h: number, cycle: number): string =>
    `${kf([[0, "transform:translateX(0)"], [1, `transform:translateX(${px(-sheet.cols * sheet.cw * h / sheet.fig)})`]])} ${cycle}s steps(${sheet.cols}) infinite`;
  // a walker on a circle of radius R about the plinth's centre (as before: `lag` radians behind the leader)
  const SAMPLES = 72;
  const walker = (sheet: Sheet, R: number, lag: number, speed: number, stride: number, h: number): { el: HTMLElement; xy: (f: number) => [number, number] } => {
    const lap = (Math.PI * 2) / speed;
    const xy = (f: number): [number, number] => { const th = f * Math.PI * 2; return at(R * Math.cos(th), R * Math.sin(th)); };
    const pos: Array<[number, string]> = [], rows: Array<[number, string]> = [], zs: Array<[number, string]> = [];
    for (let i = 0; i <= SAMPLES; i++) {
      const f = i / SAMPLES, [x, y] = xy(f), [x2, y2] = xy(f + 0.002);
      pos.push([f, `transform:translate(${px(x)},${px(y)})`]);
      rows.push([f, rowY(sheet, h, rowOf(x2 - x, y2 - y, 0))]);
      zs.push([f, `z-index:${Math.round(y)}`]);
    }
    const delay = -((((-lag) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / speed;
    const cycle = stride / (speed * R * Math.SQRT2);
    const el = sprite(sheet, h, `${kf(pos)} ${lap}s linear ${delay}s infinite`, `${kf(rows)} ${lap}s step-end ${delay}s infinite`,
      strideCols(sheet, h, cycle), `${kf(zs)} ${lap}s step-end ${delay}s infinite`);
    return { el, xy: (f: number) => xy((f + 1 - (((-delay) / lap) % 1)) % 1) };
  };
  const stand = (sheet: Sheet, x: number, y: number, h: number, rows: string, cols: string): HTMLElement =>
    sprite(sheet, h, still1(`transform:translate(${px(x)},${px(y)})`), rows, cols, still1(`z-index:${Math.round(y)}`));

  if (cast === "solo" || cast === "stroll" || cast === "casino") {
    const speed = cast === "casino" ? 0.55 : 0.75, R = cast === "casino" ? 64 : 62;
    const m = walker(want["me"]!, R, 0, speed, 84, 128);
    if (want["friend"]) {
      // the friend stands in the middle and turns to keep the walker in view
      const [fx, fy] = at(-6, -6), lap = (Math.PI * 2) / speed, s = want["friend"]!, rows: Array<[number, string]> = [];
      for (let i = 0; i <= SAMPLES; i++) { const [x, y] = m.xy(i / SAMPLES); rows.push([i / SAMPLES, rowY(s, 124, rowOf(x - fx, y - fy, 0))]); }
      stand(s, fx, fy, 124, `${kf(rows)} ${lap}s step-end infinite`, "none");
    }
  } else if (cast === "chase" || cast === "horde") {
    walker(want["me"]!, 64, 0, 0.62, 84, 124);
    walker(want["zed"]!, 64, 1.15, 0.62, 62, 120);
    if (cast === "horde") walker(want["zed"]!, 64, 2.25 - 0.37 * 0.62, 0.62, 62, 116);
  } else if (cast === "fight") {
    // a sparring round: one jabs, a beat, the other answers (the punch: 9 frames at 12 a second), a burst as each lands
    const CYC = 2.6, s1 = want["me"]!, s2 = want["foe"]!;
    const jab = (s: Sheet, h: number, start: number): string => {
      const w = s.cw * h / s.fig, fr: Array<[number, string]> = [[0, "transform:translateX(0)"]];
      for (let f = 0; f < 9; f++) fr.push([(start + f / 12) / CYC, `transform:translateX(${px(-f * w)})`]);
      fr.push([(start + 0.75) / CYC, "transform:translateX(0)"], [1, "transform:translateX(0)"]);
      return `${kf(fr)} ${CYC}s step-end infinite`;
    };
    const [ax, ay] = at(-2, 46), [bx, by] = at(26, -22);
    stand(s1, ax, ay, 132, still1(rowY(s1, 132, 3)), jab(s1, 132, 0));
    stand(s2, bx, by, 132, still1(rowY(s2, 132, 7)), jab(s2, 132, 1.3));
    for (const [x, y, t] of [[bx - 6, by - 82, 4 / 12], [ax + 6, ay - 82, 1.3 + 4 / 12]] as Array<[number, number, number]>) {
      const b = document.createElement("i");
      b.className = "ls-burst";
      b.style.cssText = `left:${px(x - 13)};top:${px(y - 13)};z-index:999;animation:${kf([[0, "opacity:0"], [t / CYC, "opacity:1"], [(t + 1 / 12) / CYC, "opacity:0"], [1, "opacity:0"]])} ${CYC}s step-end infinite`;
      layer.append(b);
    }
  }
  const style = document.createElement("style");
  style.textContent = css.join("\n");
  layer.prepend(style);
}
let stageCount = 0;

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
