// Extraction mode (owner, 2026-12-16: "i want to do an extraction, where the user can move with wasd. just give me a
// basic scene for now", "extraction mode isnt turn based"). Real time, not turns: an industrial yard at night; walk
// with WASD or the arrows (Shift to sprint; a joystick on a touch screen), search stashes for loot with E, and get out
// through one of the extraction zones (stand in it for EXTRACT_S seconds) before the raid clock runs out. A first scene:
// nothing found here goes to the real inventory yet, and there are no enemies.
//
// Drawn with the rooms' 2:1 projection and helpers (interior.ts), the player's own character and its 8-way walk
// (kian.ts), the owner's car pictures (carsprites.ts). The camera follows the player.
import { setView, P, box, ft, fx, fy, cyl, disc, poly, spritesFor, type Thing } from "../interior.js";
import { dir8, pose, type Sprites, type KianLook } from "../kian.js";
import { loadCars, pickCar, drawCar } from "../carsprites.js";
import { play } from "../sound.js";

const N = 28;                 // the yard: N x N tiles
const RAID_S = 6 * 60;        // the raid clock
const EXTRACT_S = 5;          // seconds in a zone to get out
const SEARCH_S = 1.6;         // seconds to search a stash
const WALK = 3.2, SPRINT = 5.4;   // tiles a second
const R = 0.28;               // the player's footprint radius (tiles)

type Kind = "wall" | "warehouse" | "container" | "car" | "crates" | "barrel" | "pallet" | "skip";
interface Obj { x: number; y: number; w: number; d: number; kind: Kind; col?: string; seed: number; car?: string | null }
interface Stash { id: number; x: number; y: number; kind: "crate" | "locker" | "bag" | "safe"; done: boolean; label: string }
interface Loot { label: string; value: number; icon: string }
interface Zone { x: number; y: number; r: number; name: string }

const LOOT: Record<Stash["kind"], Loot[]> = {
  crate: [{ label: "Copper wire", value: 40, icon: "🧵" }, { label: "Power drill", value: 85, icon: "🛠️" }, { label: "Spark plugs", value: 25, icon: "🔩" }, { label: "Bottle of water", value: 2, icon: "💧" }],
  locker: [{ label: "Wristwatch", value: 120, icon: "⌚" }, { label: "Headphones", value: 60, icon: "🎧" }, { label: "Bandage", value: 10, icon: "🩹" }, { label: "Cash", value: 75, icon: "💵" }],
  bag: [{ label: "Wallet", value: 45, icon: "👛" }, { label: "Phone", value: 90, icon: "📱" }, { label: "Energy bar", value: 4, icon: "🍫" }, { label: "Cash", value: 40, icon: "💵" }],
  safe: [{ label: "Gold necklace", value: 260, icon: "📿" }, { label: "Cash bundle", value: 400, icon: "💰" }, { label: "Laptop", value: 220, icon: "💻" }],
};

// ---- the yard (the same every raid for now; a seed would vary it later)
function buildYard(): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number] } {
  const objs: Obj[] = [];
  let s = 1;
  const add = (x: number, y: number, w: number, d: number, kind: Kind, col?: string): void => { objs.push({ x, y, w, d, kind, seed: s++, ...(col ? { col } : {}) }); };
  // the perimeter wall, with gaps where the extraction zones are
  for (let i = 0; i < N; i++) {
    if (!(i >= 12 && i <= 14)) add(i, 0, 1, 0.3, "wall");              // north: a gap (the gate)
    if (!(i >= 20 && i <= 22)) add(0, i, 0.3, 1, "wall");              // west: a gap (a hole in the fence)
    add(i, N - 0.3, 1, 0.3, "wall"); add(N - 0.3, i, 0.3, 1, "wall");
  }
  // warehouses
  add(3, 3, 6, 5, "warehouse", "#5d6670"); add(18, 3, 7, 5, "warehouse", "#6b5a4c"); add(3, 15, 5, 7, "warehouse", "#566158");
  add(19, 17, 6, 6, "warehouse", "#5b5466");
  // shipping containers, rows of them
  const cont = ["#a33a2c", "#2f6b8f", "#3f7a4a", "#c08a2c", "#6b4a7a"];
  for (let k = 0; k < 4; k++) add(11 + k * 1.3, 9, 1.1, 3, "container", cont[k % cont.length]);
  for (let k = 0; k < 3; k++) add(12, 15 + k * 1.3, 3, 1.1, "container", cont[(k + 2) % cont.length]);
  add(23, 11, 3, 1.1, "container", cont[4]); add(9, 24, 3, 1.1, "container", cont[1]);
  // parked cars
  add(14, 2, 1.8, 3.6, "car"); add(5, 10, 3.6, 1.8, "car"); add(16, 22, 3.6, 1.8, "car"); add(25, 24, 1.8, 3.6, "car");
  // crates, barrels, pallets, a skip
  add(10, 5, 1, 1, "crates"); add(16, 13, 1, 1, "crates"); add(8, 20, 1, 1, "crates"); add(22, 9, 1, 1, "crates");
  add(17, 9, 1, 1, "barrel"); add(9, 13, 1, 1, "barrel"); add(24, 15, 1, 1, "barrel"); add(5, 24, 1, 1, "barrel");
  add(20, 13, 1.2, 1.2, "pallet"); add(6, 12, 1.2, 1.2, "pallet"); add(2, 9, 2, 1.2, "skip");
  for (const o of objs) if (o.kind === "car") o.car = pickCar(o.w > o.d ? "lr" : "ll", o.seed * 13);
  const stashes: Stash[] = [
    { id: 1, x: 9.5, y: 8.6, kind: "crate", done: false, label: "Crate" }, { id: 2, x: 17.4, y: 8.6, kind: "locker", done: false, label: "Locker" },
    { id: 3, x: 8.6, y: 16, kind: "bag", done: false, label: "Holdall" }, { id: 4, x: 18.4, y: 20, kind: "safe", done: false, label: "Safe" },
    { id: 5, x: 26, y: 5, kind: "crate", done: false, label: "Crate" }, { id: 6, x: 15.6, y: 19.4, kind: "bag", done: false, label: "Holdall" },
    { id: 7, x: 2.5, y: 13, kind: "locker", done: false, label: "Locker" }, { id: 8, x: 22, y: 26, kind: "crate", done: false, label: "Crate" },
  ];
  const zones: Zone[] = [{ x: 13.5, y: 1.2, r: 1.6, name: "North gate" }, { x: 1.3, y: 21.5, r: 1.6, name: "Fence hole" }];
  return { objs, stashes, zones, spawn: [26.2, 21.5] };
}

export interface ExtractHooks { look: KianLook; name: string; onClose(): void; onDone?(result: { extracted: boolean; loot: Loot[] }): void }

export function openExtraction(host: HTMLElement, hooks: ExtractHooks): { close(): void; ready: Promise<void> } {
  injectStyles();
  const { objs, stashes, zones, spawn } = buildYard();
  const blocked = new Uint8Array(N * N);
  for (const o of objs) for (let x = Math.floor(o.x); x < Math.ceil(o.x + o.w - 0.001); x++) for (let y = Math.floor(o.y); y < Math.ceil(o.y + o.d - 0.001); y++) if (x >= 0 && y >= 0 && x < N && y < N) blocked[y * N + x] = 1;
  const solidAt = (x: number, y: number): boolean => {
    if (x < 0.3 || y < 0.3 || x > N - 0.3 || y > N - 0.3) {
      // out through a gap of the wall only inside a zone (the gaps are where the zones are)
      return !zones.some((z) => Math.hypot(z.x - x, z.y - y) < z.r + 0.6);
    }
    return blocked[Math.floor(y) * N + Math.floor(x)] === 1 && objs.some((o) => x >= o.x && x <= o.x + o.w && y >= o.y && y <= o.y + o.d);
  };
  const free = (x: number, y: number): boolean => !solidAt(x - R, y - R) && !solidAt(x + R, y - R) && !solidAt(x - R, y + R) && !solidAt(x + R, y + R);

  const root = document.createElement("div");
  root.className = "xr";
  root.innerHTML = `<canvas></canvas>
    <header class="xr-top"><div class="xr-title"><b>Extraction</b><span>Night shift · the yard</span></div>
      <div class="xr-clock" id="xr-clock">6:00</div>
      <button type="button" class="xr-x" id="xr-close" aria-label="Leave">×</button></header>
    <div class="xr-bag" id="xr-bag"></div>
    <div class="xr-compass" id="xr-compass"></div>
    <div class="xr-prompt" id="xr-prompt" hidden></div>
    <div class="xr-help" id="xr-help">WASD or arrows to move · Shift to sprint · E to search · reach a green zone to get out</div>
    <div class="xr-stick" id="xr-stick"><i></i></div><button type="button" class="xr-use" id="xr-use">E</button>
    <div class="xr-over" id="xr-over" hidden></div>`;
  host.appendChild(root);
  const cv = root.querySelector("canvas")!, ctx = cv.getContext("2d")!;
  const $ = (id: string): HTMLElement => root.querySelector<HTMLElement>("#" + id)!;

  const me = { x: spawn[0], y: spawn[1], row: 4, walking: false, walked: 0 };
  // never start inside something: the nearest free spot to the spawn
  if (!free(me.x, me.y)) {
    let best: [number, number] | null = null, bd = Infinity;
    for (let y = 1; y < N - 1; y++) for (let x = 1; x < N - 1; x++) { const d = Math.hypot(x + 0.5 - spawn[0], y + 0.5 - spawn[1]); if (d < bd && free(x + 0.5, y + 0.5)) { bd = d; best = [x + 0.5, y + 0.5]; } }
    if (best) { me.x = best[0]; me.y = best[1]; }
  }
  let spr: Sprites | null = null;
  const ready = Promise.all([spritesFor(hooks.look).then((s) => { spr = s; }).catch(() => undefined), loadCars().catch(() => undefined)]).then(() => undefined);
  const bag: Loot[] = [];
  let searching: { st: Stash; t: number } | null = null, inZone: { z: Zone; t: number } | null = null;
  let clock = RAID_S, over = false, alive = true, last = performance.now(), raf = 0;
  const keys = new Set<string>();
  const stick = { x: 0, y: 0, on: false };
  let W = 0, H = 0, dpr = 1, TW = 64;

  // ---- input
  const onKey = (e: KeyboardEvent, down: boolean): void => {
    const k = e.key.toLowerCase();
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", "e"].includes(k)) e.preventDefault();
    if (down) keys.add(k); else keys.delete(k);
    if (down && k === "e") use();
  };
  const kd = (e: KeyboardEvent): void => onKey(e, true), ku = (e: KeyboardEvent): void => onKey(e, false);
  window.addEventListener("keydown", kd); window.addEventListener("keyup", ku);
  const blur = (): void => keys.clear();
  window.addEventListener("blur", blur);
  const st = $("xr-stick"), knob = st.querySelector("i")!;
  st.addEventListener("pointerdown", (e) => { stick.on = true; st.setPointerCapture(e.pointerId); moveStick(e); });
  st.addEventListener("pointermove", (e) => { if (stick.on) moveStick(e); });
  const stickUp = (): void => { stick.on = false; stick.x = stick.y = 0; knob.style.transform = ""; };
  st.addEventListener("pointerup", stickUp); st.addEventListener("pointercancel", stickUp);
  function moveStick(e: PointerEvent): void {
    const r = st.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    stick.x = dx; stick.y = dy;
    knob.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`;
  }
  $("xr-use").addEventListener("click", () => use());
  $("xr-close").addEventListener("click", () => hooks.onClose());

  // the stash in reach (in front of you, within 1.3 tiles)
  const nearStash = (): Stash | null => {
    let best: Stash | null = null, bd = 1.3;
    for (const s of stashes) if (!s.done) { const d = Math.hypot(s.x - me.x, s.y - me.y); if (d < bd) { bd = d; best = s; } }
    return best;
  };
  function use(): void {
    if (over || searching) return;
    const s = nearStash();
    if (s) { searching = { st: s, t: 0 }; play("click"); }
  }

  // ---- the loop
  function step(dt: number): void {
    if (over) return;
    clock -= dt;
    if (clock <= 0) { clock = 0; finish(false); return; }
    // screen directions to the yard's: up on the screen is (-1, -1) in tiles, right is (+1, -1)
    let sx = 0, sy = 0;
    if (keys.has("w") || keys.has("arrowup")) sy -= 1;
    if (keys.has("s") || keys.has("arrowdown")) sy += 1;
    if (keys.has("a") || keys.has("arrowleft")) sx -= 1;
    if (keys.has("d") || keys.has("arrowright")) sx += 1;
    if (stick.on) { sx = stick.x; sy = stick.y; }
    const m = Math.hypot(sx, sy);
    me.walking = m > 0.15 && !searching;
    if (me.walking) {
      const nx = sx / Math.max(1, m), ny = sy / Math.max(1, m);
      // the screen's x is (tx - ty), its y (tx + ty) / 2: walking the same speed in every screen direction
      let tx = nx + ny * 2, ty = -nx + ny * 2;
      const tm = Math.hypot(tx, ty); tx /= tm; ty /= tm;
      const sp = (keys.has("shift") ? SPRINT : WALK) * Math.min(1, m) * dt;
      const ox = me.x, oy = me.y;
      if (free(me.x + tx * sp, me.y)) me.x += tx * sp;
      if (free(me.x, me.y + ty * sp)) me.y += ty * sp;
      me.walked += Math.hypot(me.x - ox, me.y - oy);
      const r = dir8(sx, sy); if (r !== null) me.row = r;
    }
    // searching a stash: stand still for SEARCH_S
    if (searching) {
      if (Math.hypot(searching.st.x - me.x, searching.st.y - me.y) > 1.5) searching = null;
      else {
        searching.t += dt;
        if (searching.t >= SEARCH_S) {
          const s = searching.st; s.done = true; searching = null;
          const pool = LOOT[s.kind], n = s.kind === "safe" ? 2 : 1 + (s.id % 2);
          const got: Loot[] = [];
          const first = (s.id * 7 + Math.floor(clock)) % pool.length;
          for (let k = 0; k < n; k++) got.push(pool[(first + k) % pool.length]!);   // (different things from one stash)
          bag.push(...got);
          play("coin");
          toast(`${s.label}: ${got.map((g) => `${g.icon} ${g.label}`).join(", ")}`);
          drawBag();
        }
      }
    }
    // standing in an extraction zone
    const z = zones.find((q) => Math.hypot(q.x - me.x, q.y - me.y) < q.r);
    if (z) { inZone = inZone?.z === z ? { z, t: inZone.t + dt } : { z, t: 0 }; if (inZone.t >= EXTRACT_S) finish(true); }
    else inZone = null;
  }

  function fit(): void {
    const r = root.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    TW = Math.max(54, Math.min(96, Math.min(W, H * 1.6) / 11));
    // the camera on the player
    const ox = W / 2 - (me.x - me.y) * TW / 2, oy = H * 0.56 - (me.x + me.y) * TW / 4;
    setView(TW, TW / 2, TW * 0.56, ox, oy);
  }
  const onScreen = (x: number, y: number, pad = 3): boolean => Math.abs(x - me.x) + Math.abs(y - me.y) < 16 + pad;

  function frame(now: number): void {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    step(dt);
    fit();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0b0d10"; ctx.fillRect(0, 0, W, H);
    // the ground: cracked tarmac in squares, painted lines
    const x0 = Math.max(0, Math.floor(me.x - 14)), x1 = Math.min(N, Math.ceil(me.x + 14)), y0 = Math.max(0, Math.floor(me.y - 14)), y1 = Math.min(N, Math.ceil(me.y + 14));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      if (!onScreen(x, y)) continue;
      ft(ctx, x, y, x + 1, y + 1, 0, (x * 7 + y * 13) % 5 === 0 ? "#3a3d40" : (x + y) % 2 ? "#33363a" : "#36393d");
    }
    ctx.strokeStyle = "rgba(230,200,90,.35)"; ctx.lineWidth = 2;
    for (const [a, b, c, d] of [[2, 12, 26, 12], [11, 2, 11, 26], [17, 2, 17, 26]] as Array<[number, number, number, number]>) {
      ctx.setLineDash([TW * 0.4, TW * 0.4]); ctx.beginPath(); const [p1x, p1y] = P(a, b), [p2x, p2y] = P(c, d); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
    }
    ctx.setLineDash([]);
    // the extraction zones: a pulsing green ring and a flare
    for (const z of zones) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      ctx.save();
      ctx.beginPath();
      for (let k = 0; k <= 32; k++) { const a = k / 32 * Math.PI * 2; const [px, py] = P(z.x + Math.cos(a) * z.r, z.y + Math.sin(a) * z.r); if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.fillStyle = `rgba(60,220,120,${0.12 + 0.08 * pulse})`; ctx.fill();
      ctx.strokeStyle = `rgba(90,255,150,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 2.5; ctx.stroke();
      const [fxp, fyp] = P(z.x, z.y, 0.1);
      const g = ctx.createRadialGradient(fxp, fyp, 0, fxp, fyp, TW * 1.6);
      g.addColorStop(0, `rgba(90,255,150,${0.35 + 0.2 * pulse})`); g.addColorStop(1, "rgba(90,255,150,0)");
      ctx.fillStyle = g; ctx.fillRect(fxp - TW * 1.6, fyp - TW * 1.6, TW * 3.2, TW * 3.2);
      ctx.restore();
    }
    // everything that stands, back to front; the player among them
    const items: Array<{ k: number; draw: () => void }> = [];
    for (const o of objs) if (onScreen(o.x + o.w / 2, o.y + o.d / 2, Math.max(o.w, o.d))) items.push({ k: o.x + o.w + o.y + o.d - Math.min(o.w, o.d) * 0.5, draw: () => drawObj(o) });
    for (const s of stashes) if (onScreen(s.x, s.y)) items.push({ k: s.x + s.y + 0.4, draw: () => drawStash(s, now) });
    items.push({ k: me.x + me.y + 0.5, draw: () => drawMe(now) });
    items.sort((a, b) => a.k - b.k).forEach((i) => i.draw());
    // the zone labels on top
    for (const z of zones) {
      const [lx, ly] = P(z.x, z.y, 1.9);
      label(lx, ly, inZone?.z === z ? `Extracting… ${Math.ceil(EXTRACT_S - inZone.t)}` : `EXTRACT · ${z.name}`, "#5dff9a");
    }
    // night: dark beyond the player's lamp
    const [mx, my] = P(me.x, me.y, 0.8);
    const dark = ctx.createRadialGradient(mx, my, TW * 2.2, mx, my, TW * 7.5);
    dark.addColorStop(0, "rgba(5,7,12,0)"); dark.addColorStop(1, "rgba(5,7,12,.82)");
    ctx.fillStyle = dark; ctx.fillRect(0, 0, W, H);
    hud();
  }

  function drawObj(o: Obj): void {
    const t = (top: string, h: number, z = 0, extra: Partial<Thing> = {}): void => { box(ctx, { x: o.x, y: o.y, w: o.w, d: o.d, h, z, top, ...extra } as Thing); };
    if (o.kind === "wall") { t("#4a4e54", 1.7); return; }
    if (o.kind === "warehouse") {
      t(o.col ?? "#5d6670", 3.2);
      // a roller door and a lit sign on the front, a roof ridge
      fy(ctx, o.y + o.d + 0.001, o.x + o.w * 0.3, o.x + o.w * 0.7, 0, 2, "#3b3f45");
      for (let k = 1; k < 8; k++) fy(ctx, o.y + o.d + 0.002, o.x + o.w * 0.3, o.x + o.w * 0.7, k * 0.25, k * 0.25 + 0.03, "#2f3338");
      fy(ctx, o.y + o.d + 0.002, o.x + o.w * 0.1, o.x + o.w * 0.22, 2.4, 2.6, "#ffd27a");
      ft(ctx, o.x, o.y + o.d * 0.45, o.x + o.w, o.y + o.d * 0.55, 3.21, "rgba(0,0,0,.18)");
      return;
    }
    if (o.kind === "container") {
      t(o.col ?? "#a33a2c", 1.3);
      const along = o.w > o.d;
      for (let k = 1; k < 10; k++) {
        if (along) fy(ctx, o.y + o.d + 0.001, o.x + k * o.w / 10, o.x + k * o.w / 10 + 0.03, 0.05, 1.25, "rgba(0,0,0,.2)");
        else fx(ctx, o.x + o.w + 0.001, o.y + k * o.d / 10, o.y + k * o.d / 10 + 0.03, 0.05, 1.25, "rgba(0,0,0,.2)");
      }
      return;
    }
    if (o.kind === "car") { if (!o.car || !drawCar(ctx, o.car, o.x, o.y, o.x + o.w, o.y + o.d)) t("#6d7378", 0.8); return; }
    if (o.kind === "crates") { box(ctx, { x: o.x + 0.1, y: o.y + 0.1, w: 0.8, d: 0.8, h: 0.7, top: "#b98a52" } as Thing); box(ctx, { x: o.x + 0.2, y: o.y + 0.2, w: 0.55, d: 0.55, h: 0.5, z: 0.7, top: "#c79a60" } as Thing); return; }
    if (o.kind === "barrel") { cyl(ctx, o.x + 0.5, o.y + 0.5, 0.3, 0, 0.9, o.seed % 2 ? "#2f6b8f" : "#a33a2c"); disc(ctx, o.x + 0.5, o.y + 0.5, 0.9, 0.3, o.seed % 2 ? "#3d82ad" : "#c04a3a"); return; }
    if (o.kind === "pallet") { box(ctx, { x: o.x, y: o.y, w: o.w, d: o.d, h: 0.15, top: "#a07a4a" } as Thing); box(ctx, { x: o.x + 0.15, y: o.y + 0.15, w: o.w - 0.3, d: o.d - 0.3, h: 0.6, z: 0.15, top: "#d6d1c4" } as Thing); return; }
    if (o.kind === "skip") { box(ctx, { x: o.x, y: o.y, w: o.w, d: o.d, h: 0.9, top: "#2c2c2c", side: "#d9a62c", front: "#c0911f" } as Thing); return; }
  }
  function drawStash(s: Stash, now: number): void {
    const col = s.kind === "safe" ? "#4a4f57" : s.kind === "locker" ? "#5b6f86" : s.kind === "bag" ? "#3b4a2f" : "#8a6234";
    const h = s.kind === "locker" ? 1.5 : s.kind === "safe" ? 0.8 : s.kind === "bag" ? 0.35 : 0.6;
    box(ctx, { x: s.x - 0.3, y: s.y - 0.25, w: 0.6, d: 0.5, h, top: s.done ? "#3a3a3a" : col } as Thing);
    if (!s.done) {
      // a glint over what is still to search
      const [gx, gy] = P(s.x, s.y, h + 0.35), gl = 0.5 + 0.5 * Math.sin(now / 250 + s.id);
      ctx.fillStyle = `rgba(255,230,140,${0.4 + 0.5 * gl})`;
      ctx.beginPath(); ctx.arc(gx, gy, 3 + gl * 2, 0, Math.PI * 2); ctx.fill();
    }
  }
  function drawMe(now: number): void {
    const [px, py] = P(me.x, me.y);
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    const h = TW * 0.56 * 1.95;
    if (spr) { const { img, w } = pose(spr, me.walking, me.row, me.row >= 5 ? 1 : 0, me.walked / 0.16, now / 1000, h); ctx.drawImage(img, px - w / 2, py - h + TW * 0.03, w, h); }
    else { ctx.fillStyle = "#e8692a"; ctx.beginPath(); ctx.arc(px, py - h * 0.5, TW * 0.15, 0, Math.PI * 2); ctx.fill(); }
    // the search ring
    if (searching) {
      ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = 4; ctx.beginPath();
      ctx.arc(px, py - h - 12, 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * searching.t / SEARCH_S); ctx.stroke();
    }
  }
  function label(x: number, y: number, text: string, col: string): void {
    ctx.font = `800 ${Math.max(11, TW * 0.17)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = "rgba(8,10,14,.8)"; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 11, w, 22, 11); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(text, x, y + 0.5);
  }

  // ---- the HUD: the clock, the bag, the way out, what you can do
  function hud(): void {
    const m = Math.floor(clock / 60), s = Math.floor(clock % 60);
    const c = $("xr-clock"); c.textContent = `${m}:${String(s).padStart(2, "0")}`; c.classList.toggle("low", clock < 60);
    const z = zones.map((q) => ({ q, d: Math.hypot(q.x - me.x, q.y - me.y) })).sort((a, b) => a.d - b.d)[0]!;
    // the arrow points the way on the screen
    const [ax, ay] = P(z.q.x, z.q.y), [bx, by] = P(me.x, me.y);
    const ang = Math.atan2(ay - by, ax - bx) * 180 / Math.PI;
    $("xr-compass").innerHTML = `<i style="transform:rotate(${ang}deg)">➜</i><span><b>${z.q.name}</b>${Math.round(z.d * 1.5)} m</span>`;
    const pr = $("xr-prompt"), st2 = nearStash();
    if (searching) { pr.hidden = false; pr.textContent = `Searching the ${searching.st.label.toLowerCase()}…`; }
    else if (inZone) { pr.hidden = false; pr.textContent = `Hold on… out in ${Math.ceil(EXTRACT_S - inZone.t)}`; }
    else if (st2) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Search the ${st2.label.toLowerCase()}`; }
    else pr.hidden = true;
  }
  function drawBag(): void {
    const total = bag.reduce((t, l) => t + l.value, 0);
    $("xr-bag").innerHTML = `<h5>Raid bag <small>$${total}</small></h5><div>${Array.from({ length: 8 }, (_, i) => bag[i] ? `<span title="${bag[i]!.label} ($${bag[i]!.value})">${bag[i]!.icon}</span>` : "<span></span>").join("")}</div>`;
  }
  let toastTimer = 0;
  function toast(text: string): void {
    const pr = $("xr-help"); pr.textContent = text; pr.classList.add("hot");
    clearTimeout(toastTimer); toastTimer = window.setTimeout(() => { pr.classList.remove("hot"); pr.textContent = "WASD or arrows to move · Shift to sprint · E to search · reach a green zone to get out"; }, 2600);
  }
  function finish(extracted: boolean): void {
    over = true; searching = null; inZone = null;
    play(extracted ? "coin" : "no");
    const total = bag.reduce((t, l) => t + l.value, 0);
    $("xr-over").innerHTML = `<div class="xr-overbox ${extracted ? "won" : "lost"}"><h2>${extracted ? "Extracted" : "Missing in action"}</h2>
      <p>${extracted ? `You got out with ${bag.length} thing${bag.length === 1 ? "" : "s"}, worth about $${total}.` : "The raid clock ran out before you got out. Everything in the bag is lost."}</p>
      ${extracted && bag.length ? `<ul>${bag.map((l) => `<li>${l.icon} ${l.label} <small>$${l.value}</small></li>`).join("")}</ul>` : ""}
      <p class="xr-note">A first scene: nothing goes to your real inventory yet.</p>
      <div class="xr-btns"><button type="button" class="xr-gold" data-x="again">Raid again</button><button type="button" class="xr-ghost" data-x="leave">Leave</button></div></div>`;
    $("xr-over").hidden = false;
    hooks.onDone?.({ extracted, loot: [...bag] });
  }
  $("xr-over").addEventListener("click", (e) => {
    const x = (e.target as HTMLElement).closest<HTMLElement>("[data-x]")?.dataset.x;
    if (x === "again") { close(); openExtraction(host, hooks); } else if (x === "leave") hooks.onClose();
  });

  drawBag();
  raf = requestAnimationFrame(frame);
  // (for tests) where the player is, and the state
  (root as HTMLElement & { state?: () => unknown }).state = () => ({ x: me.x, y: me.y, clock, bag: bag.length, over, searching: !!searching, inZone: inZone?.t ?? 0 });
  (root as HTMLElement & { teleport?: (x: number, y: number) => void }).teleport = (x, y) => { me.x = x; me.y = y; };   // (tests)
  root.dataset.ready = "1";
  function close(): void {
    alive = false; cancelAnimationFrame(raf);
    window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku); window.removeEventListener("blur", blur);
    root.remove();
  }
  return { close, ready };
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
.xr { position: fixed; inset: 0; z-index: 60; background: #0b0d10; color: #f2ead8; font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; user-select: none; -webkit-user-select: none; overflow: hidden; touch-action: none; }
.xr canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.xr [hidden] { display: none !important; }
.xr-top { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; gap: 12px; padding: 10px 14px; background: linear-gradient(rgba(8,10,14,.85), rgba(8,10,14,0)); }
.xr-title b { font-size: 16px; margin-right: 8px; } .xr-title span { color: #b9b2a2; font-size: 12px; }
.xr-clock { margin: 0 auto; font: 800 22px ui-monospace, Menlo, monospace; padding: 3px 14px; border-radius: 10px; background: rgba(8,10,14,.75); border: 1px solid rgba(255,255,255,.12); }
.xr-clock.low { color: #ff7a6e; border-color: rgba(255,90,79,.6); animation: xrp 1s infinite; }
@keyframes xrp { 50% { opacity: .55; } }
.xr-x { width: 36px; height: 36px; border: 0; border-radius: 50%; background: rgba(255,255,255,.12); color: inherit; font-size: 20px; cursor: pointer; }
.xr-bag { position: absolute; right: 12px; top: 60px; background: rgba(8,10,14,.8); border: 1px solid rgba(255,255,255,.1); border-radius: 12px; padding: 8px; }
.xr-bag h5 { margin: 0 0 6px; font-size: 12px; } .xr-bag h5 small { color: #e8cf7a; margin-left: 6px; }
.xr-bag div { display: grid; grid-template-columns: repeat(4, 34px); gap: 4px; }
.xr-bag span { height: 34px; border-radius: 7px; background: rgba(255,255,255,.06); display: grid; place-items: center; font-size: 18px; }
.xr-compass { position: absolute; left: 12px; top: 60px; display: flex; align-items: center; gap: 8px; background: rgba(8,10,14,.8); border: 1px solid rgba(90,255,150,.35); border-radius: 12px; padding: 6px 10px; }
.xr-compass i { font-style: normal; font-size: 20px; color: #5dff9a; display: inline-block; }
.xr-compass span { display: grid; font-size: 12px; color: #cfc7b5; } .xr-compass b { color: #5dff9a; font-size: 12px; }
.xr-prompt { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); background: rgba(8,10,14,.85); border: 1px solid rgba(255,210,122,.5); border-radius: 99px; padding: 7px 16px; font-weight: 700; }
.xr-prompt kbd { display: inline-block; min-width: 20px; padding: 0 5px; margin-right: 6px; border-radius: 5px; background: #ffd27a; color: #17130a; font: 800 12px system-ui; text-align: center; }
.xr-help { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); font-size: 12px; color: #b9b2a2; background: rgba(8,10,14,.7); padding: 5px 12px; border-radius: 99px; white-space: nowrap; max-width: 92vw; overflow: hidden; text-overflow: ellipsis; }
.xr-help.hot { color: #ffe3a3; border: 1px solid rgba(255,210,122,.5); }
.xr-stick { position: absolute; left: 22px; bottom: 60px; width: 110px; height: 110px; border-radius: 50%; background: rgba(255,255,255,.06); border: 2px solid rgba(255,255,255,.15); display: none; }
.xr-stick i { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255,255,255,.25); }
.xr-use { position: absolute; right: 26px; bottom: 76px; width: 64px; height: 64px; border-radius: 50%; border: 0; background: #ffd27a; color: #17130a; font: 800 20px system-ui; display: none; }
@media (pointer: coarse) { .xr-stick, .xr-use { display: block; } .xr-help { display: none; } }
.xr-over { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(4,6,9,.6); }
.xr-overbox { width: min(90%, 400px); text-align: center; padding: 22px; border-radius: 18px; background: #14171d; border: 2px solid #5dff9a; }
.xr-overbox.lost { border-color: #ff5a4f; }
.xr-overbox h2 { margin: 0 0 8px; font-size: 28px; color: #5dff9a; letter-spacing: .04em; } .xr-overbox.lost h2 { color: #ff7a6e; }
.xr-overbox ul { list-style: none; padding: 0; margin: 10px 0; text-align: left; display: grid; gap: 4px; }
.xr-overbox li { background: rgba(255,255,255,.05); border-radius: 8px; padding: 5px 9px; } .xr-overbox li small { color: #e8cf7a; float: right; }
.xr-note { color: #8e887a; font-size: 12px; }
.xr-btns { display: flex; gap: 8px; justify-content: center; margin-top: 12px; }
.xr-gold, .xr-ghost { border: 0; border-radius: 10px; padding: 9px 16px; font: 700 14px system-ui; cursor: pointer; }
.xr-gold { background: #d4a843; color: #17130a; } .xr-ghost { background: rgba(255,255,255,.1); color: #f2ead8; }`;
  document.head.appendChild(s);
}
