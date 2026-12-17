import { pool } from "./sceneDepth.js";
// The rooms inside every kind of place but the bank (interior.ts: bankRoom): a kit of furniture drawn in the same
// 2.5D style, and one room per kind of place, each with its own staff and customers. What a counter does is the
// caller's (visit.ts): each thing's `use` code names a service the server already offers for that kind of place
// (the shop's shelves, the police desk, the job board, the hospital's treatment, training, vehicles, phones), or
// `info` with a `note` to read. Rooms are tiles of about a metre; the door is on the front edge (y = d).
import { P, shade, cyl, disc, leaves, line, ft, fx, fy, onWall, wallText, wallRect, wallWindow, scaled, view, type Room, type Thing, type Staff, type Visitor } from "./interior.js";
import * as Art from "./streetart.js";
import { drawCar, pickCar } from "./carsprites.js";
import type { KianLook } from "./kian.js";

const man: KianLook = { body: 0 }, woman: KianLook = { body: 1 };
type Face = "back" | "left";   // which wall a thing stands against: its front faces +y (back wall) or +x (left wall)

// a seeded random stream: the same room for the same place every visit
function rng(text: string): () => number {
  let a = 2166136261;
  for (let i = 0; i < text.length; i++) a = Math.imul(a ^ text.charCodeAt(i), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const GOODS = ["#d9534f", "#f0ad4e", "#5cb85c", "#5bc0de", "#428bca", "#e8e0c8", "#9b59b6", "#e67e22", "#f7d14c", "#7f8c8d", "#c0392b", "#16a085"];

// ---------------------------------------------------------------- the kit
// A counter: a body with panels, a top slab, a till; `use` it from `stand`.
function counter(x: number, y: number, w: number, d: number, col: string, top: string, use?: string, label?: string, stand?: [number, number], ref?: number, till = true): Thing[] {
  const out: Thing[] = [
    { x, y, w, d, h: 1.0, top: col, side: shade(col, -0.1), front: shade(col, -0.22), use, label, stand, ref,
      paint: (ctx) => {
        const n = Math.max(1, Math.round(w / 1.1));
        for (let k = 0; k < n; k++) fy(ctx, y + d, x + 0.12 + k * w / n, x + (k + 1) * w / n - 0.12, 0.15, 0.85, shade(col, -0.12));
        fy(ctx, y + d, x, x + w, 0, 0.08, shade(col, -0.4));
      } },
    { x: x - 0.04, y: y - 0.04, w: w + 0.08, d: d + 0.08, h: 0.06, z: 1.0, top, side: shade(top, -0.12), front: shade(top, -0.2), solid: false },
  ];
  if (till) out.push({ x: x + w * 0.62, y: y + 0.12, w: 0.45, d: 0.4, h: 0.22, z: 1.06, top: "#3a3e45", side: "#2b2f36", front: "#22252b", solid: false,
    paint: (ctx) => { fy(ctx, y + 0.52, x + w * 0.62 + 0.06, x + w * 0.62 + 0.39, 0.1, 0.18, "#7fd6a0"); } });
  return out;
}
// Products on a shelf's front, as they look: bottles with caps, cans, cereal boxes, crisp bags, jars, cups. Drawn in
// the plane of the shelf's front (u along it from a to b, height z0 up): `face` draws one rectangle there.
type Face_ = (a: number, b: number, z0: number, z1: number, col: string) => void;
const PRODUCTS = ["bottle", "can", "box", "bag", "jar", "cup"] as const;
function product(face: Face_, kind: typeof PRODUCTS[number], a: number, b: number, z0: number, h: number, col: string): void {
  const w = b - a, m = (a + b) / 2;
  if (kind === "bottle") {
    face(a + w * 0.18, b - w * 0.18, z0, z0 + h * 0.62, col);                         // the body
    face(a + w * 0.18, b - w * 0.18, z0 + h * 0.22, z0 + h * 0.42, "#f4f1e8");        // its label
    face(m - w * 0.12, m + w * 0.12, z0 + h * 0.62, z0 + h * 0.88, shade(col, 0.15)); // the neck
    face(m - w * 0.14, m + w * 0.14, z0 + h * 0.88, z0 + h, "#2a2a2a");               // the cap
  } else if (kind === "can") {
    face(a + w * 0.08, b - w * 0.08, z0, z0 + h * 0.55, col);
    face(a + w * 0.08, b - w * 0.08, z0 + h * 0.5, z0 + h * 0.55, "#c9ccd0");
    face(a + w * 0.08, b - w * 0.08, z0, z0 + h * 0.04, "#c9ccd0");
    face(a + w * 0.3, b - w * 0.3, z0 + h * 0.18, z0 + h * 0.36, "#ffffff");
  } else if (kind === "box") {
    face(a + w * 0.04, b - w * 0.04, z0, z0 + h * 0.95, col);
    face(a + w * 0.04, b - w * 0.04, z0 + h * 0.62, z0 + h * 0.8, "#fff4d8");
    face(a + w * 0.3, b - w * 0.3, z0 + h * 0.15, z0 + h * 0.45, shade(col, 0.35));
  } else if (kind === "bag") {
    face(a + w * 0.06, b - w * 0.06, z0, z0 + h * 0.7, col);
    for (let k = 0; k < 4; k++) face(a + w * (0.06 + k * 0.22), a + w * (0.17 + k * 0.22), z0 + h * 0.7, z0 + h * 0.76, col);   // the crimp
    face(a + w * 0.22, b - w * 0.22, z0 + h * 0.2, z0 + h * 0.48, "#f7d14c");
  } else if (kind === "jar") {
    face(a + w * 0.12, b - w * 0.12, z0, z0 + h * 0.5, col);
    face(a + w * 0.1, b - w * 0.1, z0 + h * 0.5, z0 + h * 0.6, "#b8a070");
    face(a + w * 0.12, b - w * 0.12, z0 + h * 0.16, z0 + h * 0.34, "#f4f1e8");
  } else {
    face(a + w * 0.16, b - w * 0.16, z0, z0 + h * 0.45, "#f4f1e8");
    face(a + w * 0.12, b - w * 0.12, z0 + h * 0.45, z0 + h * 0.52, col);
    face(a + w * 0.16, b - w * 0.16, z0 + h * 0.12, z0 + h * 0.26, col);
  }
}
// Shelves against a wall, stocked: each shelf a run of one kind of product (bottles, cans, boxes...), in its brands' colours.
function shelves(x: number, y: number, w: number, d: number, h: number, face: Face, r: () => number, use?: string, label?: string, stand?: [number, number], col = "#8a6a4a", only?: Array<typeof PRODUCTS[number]>): Thing {
  const rows = Math.max(2, Math.floor(h / 0.42));
  const len = face === "back" ? w : d;
  // decided once (the same room every visit), drawn every frame
  const plan = Array.from({ length: rows }, () => {
    const kind = (only ?? PRODUCTS)[Math.floor(r() * (only ?? PRODUCTS).length)]!;
    const size = kind === "box" ? 0.24 : kind === "bag" ? 0.22 : kind === "bottle" ? 0.12 : kind === "jar" ? 0.13 : 0.11;
    const n = Math.max(2, Math.floor((len - 0.08) / size));
    const brands = [GOODS[Math.floor(r() * GOODS.length)]!, GOODS[Math.floor(r() * GOODS.length)]!, GOODS[Math.floor(r() * GOODS.length)]!];
    return { kind, n, items: Array.from({ length: n }, (_, k) => (r() < 0.08 ? null : brands[Math.floor(k / Math.max(1, Math.ceil(n / 3)))] ?? brands[0]!)) };
  });
  return { x, y, w, d, h, top: shade(col, 0.1), side: col, front: shade(col, -0.18), use, label, stand,
    paint: (ctx) => {
      const draw: Face_ = (a, b, z0, z1, c) => (face === "back" ? fy(ctx, y + d + 0.001, x + a, x + b, z0, z1, c) : fx(ctx, x + w + 0.001, y + a, y + b, z0, z1, c));
      for (let row = 0; row < rows; row++) {
        const z0 = 0.12 + row * (h - 0.2) / rows, z1 = z0 + (h - 0.2) / rows;
        draw(0, len, z0, z1, shade(col, -0.32));   // the dark back of the shelf
        const pl = plan[row]!, step = (len - 0.08) / pl.n;
        pl.items.forEach((c, k) => { if (c) product(draw, pl.kind, 0.04 + k * step, 0.04 + (k + 1) * step - 0.01, z0 + 0.01, (z1 - z0) * 0.86, c); });
        draw(0, len, z0 - 0.035, z0, shade(col, 0.15));   // the shelf's edge, with price tags
        for (let k = 0; k < pl.n; k += 3) draw(0.06 + k * step, 0.06 + k * step + 0.07, z0 - 0.03, z0 - 0.005, "#fffbe8");
      }
    } };
}
// A drinks fridge: a steel box with a lit glass door, bottles and cans on its shelves.
function fridge(x: number, y: number, w: number, d: number, face: Face, r: () => number, use?: string, label?: string, stand?: [number, number]): Thing {
  const len = face === "back" ? w : d;
  const rows = Array.from({ length: 4 }, (_, row) => ({ kind: (row % 2 ? "can" : "bottle") as typeof PRODUCTS[number], cols: Array.from({ length: Math.floor((len - 0.16) / 0.12) }, () => GOODS[Math.floor(r() * GOODS.length)]!) }));
  return { x, y, w, d, h: 1.95, top: "#cfd4d8", side: "#b8bec3", front: "#a8aeb4", use, label, stand,
    paint: (ctx) => {
      const draw: Face_ = (a, b, z0, z1, c) => (face === "back" ? fy(ctx, y + d + 0.001, x + a, x + b, z0, z1, c) : fx(ctx, x + w + 0.001, y + a, y + b, z0, z1, c));
      draw(0.06, len - 0.06, 0.12, 1.85, "#dff3ff");
      rows.forEach((row, ri) => {
        const z0 = 0.18 + ri * 0.4;
        draw(0.06, len - 0.06, z0 - 0.03, z0, "#9aa4ae");
        row.cols.forEach((c, k) => product(draw, row.kind, 0.09 + k * 0.12, 0.2 + k * 0.12, z0, 0.34, c));
      });
      draw(0.06, len - 0.06, 1.65, 1.85, "#2f7fd0");
      draw(0.06, len - 0.06, 0.12, 1.85, "rgba(255,255,255,.14)");   // the glass's shine
    } };
}
// A low glass case with things on show inside.
function glassCase(x: number, y: number, w: number, d: number, r: () => number, use?: string, label?: string, stand?: [number, number], note?: string): Thing[] {
  return [
    { x, y, w, d, h: 0.62, top: "#5a4636", side: "#4a3a2c", front: "#3e3024", use, label, stand, note },
    { x: x + 0.05, y: y + 0.05, w: w - 0.1, d: d - 0.1, h: 0.01, z: 0.62, top: "#2a2420", solid: false, bare: true,
      paint: (ctx) => {
        for (let k = 0; k < Math.round(w / 0.3); k++) {
          const cx = x + 0.2 + k * 0.3, cy = y + d / 2 + (r() - 0.5) * d * 0.4;
          if (cx > x + w - 0.15) break;
          disc(ctx, cx, cy, 0.64, 0.08, r() < 0.5 ? "#e8cf7a" : GOODS[Math.floor(r() * GOODS.length)]!);
        }
      } },
    { x, y, w, d, h: 0.38, z: 0.62, top: "#bfe3f5", glass: true, solid: false },
  ];
}
function chair(x: number, y: number, col: string, back: "y" | "x" | "-y" = "y"): Thing[] {
  return [
    { x, y, w: 0.5, d: 0.5, h: 0.08, z: 0.4, top: col, solid: true },
    { x: x + 0.22, y: y + 0.22, w: 0.06, d: 0.06, h: 0.4, top: "#555", solid: false },
    back === "y" ? { x, y, w: 0.5, d: 0.08, h: 0.5, z: 0.48, top: col, solid: false }
      : back === "-y" ? { x, y: y + 0.42, w: 0.5, d: 0.08, h: 0.5, z: 0.48, top: col, solid: false }
      : { x, y, w: 0.08, d: 0.5, h: 0.5, z: 0.48, top: col, solid: false },
  ];
}
function desk(x: number, y: number, w: number, d: number, col: string, use?: string, label?: string, stand?: [number, number], screen = true): Thing[] {
  const out: Thing[] = [
    { x, y, w, d, h: 0.74, top: col, side: shade(col, -0.15), front: shade(col, -0.28), use, label, stand,
      paint: (ctx) => fy(ctx, y + d, x + 0.1, x + w - 0.1, 0.1, 0.62, shade(col, -0.18)) },
  ];
  if (screen) out.push(
    { x: x + w / 2 - 0.3, y: y + 0.08, w: 0.6, d: 0.07, h: 0.4, z: 0.86, top: "#2b2f36", side: "#22252b", front: "#1a1c21", solid: false,
      paint: (ctx) => fy(ctx, y + 0.15, x + w / 2 - 0.25, x + w / 2 + 0.25, 0.9, 1.22, "#4a9fd8") },
    { x: x + w / 2 - 0.08, y: y + 0.12, w: 0.16, d: 0.08, h: 0.12, z: 0.74, top: "#2b2f36", solid: false },
    { x: x + w / 2 - 0.28, y: y + 0.3, w: 0.56, d: 0.18, h: 0.03, z: 0.74, top: "#3a3e45", solid: false });
  return out;
}
function bench(x: number, y: number, w: number, d: number, col: string, use?: string, stand?: [number, number]): Thing[] {
  return [
    { x, y, w, d, h: 0.1, z: 0.4, top: col, side: shade(col, -0.15), front: shade(col, -0.25), use, label: use ? "Bench" : undefined, stand },
    ...[[x + 0.06, y + 0.06], [x + w - 0.12, y + 0.06], [x + 0.06, y + d - 0.12], [x + w - 0.12, y + d - 0.12]].map(([a, b]): Thing => ({ x: a!, y: b!, w: 0.06, d: 0.06, h: 0.4, top: "#333", solid: false })),
  ];
}
function cooler(x: number, y: number, stand: [number, number]): Thing {
  return { x, y, w: 0.45, d: 0.45, h: 0.95, top: "#e8e8e4", side: "#d4d4cf", front: "#c4c4bf", use: "water", label: "Water cooler", stand,
    paint: (ctx) => { cyl(ctx, x + 0.225, y + 0.225, 0.17, 0.95, 1.4, "#8fd0f0"); fy(ctx, y + 0.45, x + 0.08, x + 0.18, 0.62, 0.7, "#3a8fd0"); fy(ctx, y + 0.45, x + 0.26, x + 0.36, 0.62, 0.7, "#d04a3a"); } };
}
function plant(x: number, y: number, seed: number, pot = "#b08a62"): Thing {
  return { x: x - 0.25, y: y - 0.25, w: 0.5, d: 0.5, h: 0.5, top: pot, bare: true,
    paint: (ctx) => { cyl(ctx, x, y, 0.24, 0, 0.42, pot); disc(ctx, x, y, 0.42, 0.2, "#3a2a1c"); leaves(ctx, x, y, 0.85, 0.42, "#3f8a4a", seed); } };
}
function bin(x: number, y: number): Thing {
  return { x: x - 0.15, y: y - 0.15, w: 0.3, d: 0.3, h: 0.45, top: "#555", bare: true,
    paint: (ctx) => { cyl(ctx, x, y, 0.14, 0, 0.42, "#6d7378"); disc(ctx, x, y, 0.42, 0.11, "#2a2c30"); } };
}
function crates(x: number, y: number, r: () => number, n = 3): Thing[] {
  const out: Thing[] = [];
  for (let k = 0; k < n; k++) {
    const s = 0.55 + r() * 0.2, c = k % 2 ? "#9a7a4e" : "#b08a5a";
    out.push({ x: x + (k % 2) * 0.62, y: y + Math.floor(k / 2) * 0.62, w: s, d: s, h: s, z: k >= 2 && r() < 0.5 ? 0 : 0, top: shade(c, 0.1), side: c, front: shade(c, -0.15),
      paint: (ctx) => { const xx = x + (k % 2) * 0.62, yy = y + Math.floor(k / 2) * 0.62; line(ctx, [P(xx, yy + s, 0), P(xx + s, yy + s, s)], shade(c, -0.35), 1.5); line(ctx, [P(xx + s, yy + s, 0), P(xx, yy + s, s)], shade(c, -0.35), 1.5); } });
  }
  return out;
}
const CAR_K = 2.2;                    // a street car's units to the room's tiles: 3.9 long, 1.9 wide (beside a 1.9-tile person)
const CAR_KZ = 1.4 / (1.32 * CAR_K);  // and its roof at 1.4, below the person's shoulders
// A street car (streetart.ts), drawn at room scale: its 1.75-tile body made about 4.5 m. `lift`: up on a lift.
// `pic`: one of the owner's car pictures (carsprites.ts) by id, or "auto" (picked by the colour, nose to +x or -x).
function car(x: number, y: number, col: string, kind: Art.VehicleKind = "car", lift = 0, use?: string, label?: string, stand?: [number, number], note?: string, pic: string | null = "auto"): Thing[] {
  const K = CAR_K, L = 1.75 * K, Wd = 0.95 * K;
  const out: Thing[] = [];
  if (lift) {
    for (const px of [x - 0.3, x + L + 0.05]) out.push({ x: px, y: y - 0.3, w: 0.25, d: 0.25, h: 2.6, top: "#c0392b", side: "#a03020", front: "#8a2a1c" },
      { x: px, y: y + Wd, w: 0.25, d: 0.25, h: 2.6, top: "#c0392b", side: "#a03020", front: "#8a2a1c" });
    out.push({ x: x - 0.1, y: y + 0.1, w: L + 0.2, d: 0.15, h: 0.08, z: lift, top: "#555", solid: false }, { x: x - 0.1, y: y + Wd - 0.3, w: L + 0.2, d: 0.15, h: 0.08, z: lift, top: "#555", solid: false });
  }
  out.push({ x, y, w: L, d: Wd, h: 1.4, z: lift, top: col, bare: true, use, label, stand, note, solid: !lift,
    paint: (ctx) => {
      const v = view();
      // the owner's picture of a car, when there is one for this kind and it has loaded
      if (kind === "car" && pic) {
        const seed = [...col].reduce((t, c) => t + c.charCodeAt(0), 0);
        const id = pic === "auto" ? pickCar(seed % 2 ? "lr" : "ul", seed >> 1) : pic;
        // (drawn a little inside its box, 3.6 by 1.8: the pictures are chunky cartoon cars)
        if (id && drawCar(ctx, id, x + (L - 3.6) / 2, y + (Wd - 1.8) / 2, x + (L + 3.6) / 2, y + (Wd + 1.8) / 2, lift)) return;
      }
      // the street car's 1.32-unit roof made 1.4 tiles high (its length 3.9), beside a 1.9-tile person
      scaled(K, () => {
        const sv = view();
        if (lift) { ctx.save(); ctx.translate(0, -lift * v.ZH); }
        Art.vehicle({ ctx, TW: sv.TW, TH: sv.TH, ZH: sv.ZH, night: false, dusk: false, now: 0 }, (x + 0.1) / K, (y + 0.1) / K, 1, kind, col, false);
        if (lift) ctx.restore();
      }, CAR_KZ);
    } });
  return out;
}
// A bike on a stand: two wheels and a frame, side on along x.
function bike(x: number, y: number, col: string): Thing {
  return { x, y: y - 0.1, w: 1.7, d: 0.2, h: 1.0, top: col, bare: true,
    paint: (ctx) => {
      const wheel = (cx: number): void => {
        const [sx, sy] = P(cx, y, 0.34), r = view().ZH * 0.34;
        ctx.strokeStyle = "#1e1e1e"; ctx.lineWidth = Math.max(1.5, r * 0.12); ctx.beginPath(); ctx.ellipse(sx, sy, r * 0.62, r, -0.45, 0, Math.PI * 2); ctx.stroke();
      };
      wheel(x + 0.35); wheel(x + 1.35);
      line(ctx, [P(x + 0.35, y, 0.34), P(x + 0.8, y, 0.75), P(x + 1.35, y, 0.34)], col, 3);
      line(ctx, [P(x + 0.8, y, 0.75), P(x + 0.7, y, 0.34), P(x + 0.35, y, 0.34)], col, 3);
      line(ctx, [P(x + 0.8, y, 0.75), P(x + 1.25, y, 0.82), P(x + 1.35, y, 0.34)], col, 3);
      line(ctx, [P(x + 1.25, y, 0.82), P(x + 1.2, y, 1.0), P(x + 1.05, y, 1.0)], "#222", 3);
      line(ctx, [P(x + 0.72, y, 0.75), P(x + 0.7, y, 0.9)], "#222", 3);
      line(ctx, [P(x + 0.58, y, 0.92), P(x + 0.82, y, 0.92)], "#222", 4);
    } };
}
function bed(x: number, y: number, blanket: string, use?: string, stand?: [number, number]): Thing[] {
  return [
    { x, y, w: 2.0, d: 1.0, h: 0.5, top: "#f4f4f2", side: "#c9ced3", front: "#b8bec3", use, label: use ? "Bed" : undefined, stand },
    { x: x + 0.7, y: y + 0.04, w: 1.26, d: 0.92, h: 0.08, z: 0.5, top: blanket, side: shade(blanket, -0.15), front: shade(blanket, -0.25), solid: false },
    { x: x + 0.08, y: y + 0.15, w: 0.45, d: 0.7, h: 0.12, z: 0.5, top: "#ffffff", side: "#e4e4e0", front: "#d8d8d4", solid: false },
    { x: x - 0.02, y, w: 0.08, d: 1.0, h: 0.9, top: "#9aa4ae", solid: false },
  ];
}
function bookshelf(x: number, y: number, w: number, d: number, face: Face, r: () => number, use?: string, label?: string, stand?: [number, number], note?: string): Thing {
  const col = "#6b4a30";
  return { x, y, w, d, h: 2.1, top: shade(col, 0.1), side: col, front: shade(col, -0.2), use, label, stand, note,
    paint: (ctx) => {
      const len = face === "back" ? w : d;
      for (let row = 0; row < 5; row++) {
        const z0 = 0.1 + row * 0.4;
        let a = 0.05;
        while (a < len - 0.08) {
          const bw = 0.04 + r() * 0.05, bh = 0.24 + r() * 0.1, c = GOODS[Math.floor(r() * GOODS.length)]!;
          if (face === "back") fy(ctx, y + d, x + a, x + a + bw, z0, z0 + bh, shade(c, -0.15)); else fx(ctx, x + w, y + a, y + a + bw, z0, z0 + bh, shade(c, -0.15));
          a += bw + 0.008;
        }
        if (face === "back") fy(ctx, y + d, x, x + w, z0 - 0.04, z0, shade(col, -0.35)); else fx(ctx, x + w, y, y + d, z0 - 0.04, z0, shade(col, -0.35));
      }
    } };
}
function table(x: number, y: number, w: number, d: number, col: string, r: () => number, books = false): Thing[] {
  const out: Thing[] = [
    { x, y, w, d, h: 0.06, z: 0.72, top: col, side: shade(col, -0.15), front: shade(col, -0.25) },
    ...[[x + 0.06, y + 0.06], [x + w - 0.12, y + 0.06], [x + 0.06, y + d - 0.12], [x + w - 0.12, y + d - 0.12]].map(([a, b]): Thing => ({ x: a!, y: b!, w: 0.06, d: 0.06, h: 0.72, top: shade(col, -0.3), solid: false })),
  ];
  if (books) for (let k = 0; k < 2; k++) { const c = GOODS[Math.floor(r() * GOODS.length)]!; out.push({ x: x + 0.2 + k * (w - 0.7), y: y + 0.2, w: 0.4, d: 0.3, h: 0.06, z: 0.78, top: c, solid: false }); }
  return out;
}
function treadmill(x: number, y: number, use: string, stand: [number, number]): Thing[] {
  return [
    { x, y, w: 0.8, d: 1.8, h: 0.2, top: "#2b2f36", side: "#22252b", front: "#1a1c21", use, label: "Treadmill", stand,
      paint: (ctx) => ft(ctx, x + 0.12, y + 0.15, x + 0.68, y + 1.6, 0.21, "#3a3e45") },
    { x: x + 0.05, y, w: 0.08, d: 0.12, h: 1.2, top: "#9aa4ae", solid: false }, { x: x + 0.67, y, w: 0.08, d: 0.12, h: 1.2, top: "#9aa4ae", solid: false },
    { x: x + 0.05, y, w: 0.7, d: 0.25, h: 0.12, z: 1.2, top: "#2b2f36", side: "#22252b", front: "#1a1c21", solid: false,
      paint: (ctx) => fy(ctx, y + 0.25, x + 0.15, x + 0.65, 1.23, 1.3, "#58c4ff") },
  ];
}
function benchPress(x: number, y: number, use: string, stand: [number, number]): Thing[] {
  return [
    { x: x + 0.3, y, w: 0.4, d: 1.4, h: 0.1, z: 0.42, top: "#c0392b", side: "#a03020", front: "#8a2a1c", use, label: "Bench press", stand },
    { x: x + 0.45, y: y + 0.6, w: 0.1, d: 0.1, h: 0.42, top: "#555", solid: false },
    { x: x + 0.05, y: y + 0.1, w: 0.08, d: 0.08, h: 1.1, top: "#9aa4ae" }, { x: x + 0.87, y: y + 0.1, w: 0.08, d: 0.08, h: 1.1, top: "#9aa4ae" },
    { x: x - 0.4, y: y + 0.12, w: 1.8, d: 0.04, h: 0.04, z: 1.05, top: "#c9ccd0", solid: false },
    { x: x - 0.35, y: y - 0.05, w: 0.1, d: 0.38, h: 0.38, z: 0.87, top: "#1e1e1e", solid: false }, { x: x + 1.25, y: y - 0.05, w: 0.1, d: 0.38, h: 0.38, z: 0.87, top: "#1e1e1e", solid: false },
  ];
}
function dumbbells(x: number, y: number, w: number, use: string, stand: [number, number]): Thing[] {
  const out: Thing[] = [{ x, y, w, d: 0.5, h: 0.7, top: "#3a3e45", side: "#2b2f36", front: "#22252b", use, label: "Dumbbells", stand }];
  for (let k = 0; k < Math.round(w / 0.3); k++) out.push({ x: x + 0.08 + k * 0.3, y: y + 0.12, w: 0.22, d: 0.26, h: 0.12, z: 0.7, top: k % 2 ? "#1e1e1e" : "#555", solid: false });
  return out;
}
function punchBag(x: number, y: number, use: string, stand: [number, number]): Thing {
  return { x: x - 0.3, y: y - 0.3, w: 0.6, d: 0.6, h: 1.8, top: "#8c1f2a", bare: true, use, label: "Punching bag", stand, solid: true,
    // a free-standing bag on a weighted base (nothing hangs from the ceiling: the rooms have none)
    paint: (ctx) => {
      cyl(ctx, x, y, 0.3, 0, 0.18, "#2a2c30"); disc(ctx, x, y, 0.18, 0.3, "#3a3d42");
      cyl(ctx, x, y, 0.06, 0.18, 0.6, "#4a4d52");
      cyl(ctx, x, y, 0.22, 0.6, 1.75, "#8c1f2a"); disc(ctx, x, y, 1.75, 0.22, "#a8323f");
    } };
}
// A boxing ring: a raised canvas, posts and three ropes.
function ring(x: number, y: number, s: number, use: string, stand: [number, number]): Thing[] {
  return [
    { x, y, w: s, d: s, h: 0.5, top: "#e8e2d0", side: "#2c4a6e", front: "#24324a", use, label: "The ring", stand },
    ...[[x, y], [x + s - 0.15, y], [x, y + s - 0.15], [x + s - 0.15, y + s - 0.15]].map(([a, b]): Thing => ({ x: a!, y: b!, w: 0.15, d: 0.15, h: 1.3, z: 0, top: "#c0392b", solid: false })),
    { x, y, w: s, d: s, h: 0.01, z: 1.3, top: "#000", bare: true, solid: false,
      paint: (ctx) => {
        for (const z of [0.85, 1.05, 1.25]) {
          line(ctx, [P(x + 0.07, y + 0.07, z), P(x + s - 0.07, y + 0.07, z), P(x + s - 0.07, y + s - 0.07, z), P(x + 0.07, y + s - 0.07, z), P(x + 0.07, y + 0.07, z)], z === 1.05 ? "#f2f2f2" : "#c0392b", 2);
        }
      } },
  ];
}
function bar(x: number, y: number, w: number, col: string, use: string, label: string, stand: [number, number], ref?: number): Thing[] {
  const out = counter(x, y, w, 0.7, col, "#2a2420", use, label, stand, ref, false);
  for (let k = 0; k < Math.round(w / 1.1); k++) {
    const sx = x + 0.4 + k * 1.1;
    out.push({ x: sx - 0.2, y: y + 1.0, w: 0.4, d: 0.4, h: 0.06, z: 0.72, top: "#8c1f2a", bare: true, solid: true,
      paint: (ctx) => { cyl(ctx, sx, y + 1.2, 0.04, 0, 0.72, "#9aa4ae"); cyl(ctx, sx, y + 1.2, 0.2, 0.68, 0.76, "#8c1f2a"); } });
  }
  return out;
}

// ---------------------------------------------------------------- walls
function sign(ctx: CanvasRenderingContext2D, u: number, w: number, text: string, bg: string, fg: string): void {
  wallRect(ctx, "back", u, 2.05, w, 0.62, bg, shade(bg, -0.3));
  wallText(ctx, "back", u + w / 2, 2.36, text.toUpperCase(), Math.min(0.32, (w * 0.85) / Math.max(4, text.length * 0.62)), fg);
}
function poster(ctx: CanvasRenderingContext2D, wall: Face, u: number, v: number, w: number, h: number, bg: string, fg: string, text: string): void {
  wallRect(ctx, wall, u, v, w, h, bg, shade(bg, -0.35));
  wallText(ctx, wall, u + w / 2, v + h * 0.72, text, Math.min(0.16, h * 0.2), fg, "system-ui, sans-serif");
  wallRect(ctx, wall, u + w * 0.2, v + h * 0.12, w * 0.6, h * 0.42, shade(bg, 0.25));
}
function clock(ctx: CanvasRenderingContext2D, u: number, v: number): void {
  onWall(ctx, "back", () => {
    ctx.beginPath(); ctx.arc(u, v, 0.26, 0, Math.PI * 2); ctx.fillStyle = "#f7f3ea"; ctx.fill();
    ctx.lineWidth = 0.05; ctx.strokeStyle = "#333"; ctx.stroke();
    const t = new Date(), hr = (t.getHours() % 12 + t.getMinutes() / 60) / 12 * Math.PI * 2, mn = t.getMinutes() / 60 * Math.PI * 2;
    ctx.strokeStyle = "#222"; ctx.lineWidth = 0.035;
    ctx.beginPath(); ctx.moveTo(u, v); ctx.lineTo(u + Math.sin(hr) * 0.13, v + Math.cos(hr) * 0.13); ctx.moveTo(u, v); ctx.lineTo(u + Math.sin(mn) * 0.2, v + Math.cos(mn) * 0.2); ctx.stroke();
  });
}
function board(ctx: CanvasRenderingContext2D, wall: Face, u: number, v: number, w: number, h: number, r: () => number): void {
  wallRect(ctx, wall, u, v, w, h, "#b88a5a", "#6b4a30");
  for (let k = 0; k < 9; k++) {
    const pw = 0.3 + r() * 0.15, ph = 0.22 + r() * 0.12, pu = u + 0.1 + r() * (w - pw - 0.2), pv = v + 0.1 + r() * (h - ph - 0.2);
    wallRect(ctx, wall, pu, pv, pw, ph, ["#fdf8e8", "#fff4a8", "#d8ecff", "#ffd8d8"][k % 4]!);
    wallRect(ctx, wall, pu + pw / 2 - 0.02, pv + ph - 0.05, 0.04, 0.04, "#c0392b");
  }
}
// a light pool on the floor under a lamp
function pools(ctx: CanvasRenderingContext2D, at: Array<[number, number]>, col = "255,236,190"): void {
  const { TW, TH } = view();
  for (const [x, y] of at) {
    const [sx, sy] = P(x, y);
    pool(ctx, sx, sy, TW * 1.37, TH * 1.37, col, 0.25);
    pool(ctx, sx, sy, TW * 0.52, TH * 0.52, col, 0.13);
  }
}
// Hanging lamps: none (owner, 2026-12-15, "remove roof decoration, it doesnt make sense": the rooms have no ceiling for
// them to hang from). The rooms still name where they were; nothing is drawn.
function lamps(_at: Array<[number, number]>, _shadeCol?: string, _glow?: string): Thing[] { return []; }

// ---------------------------------------------------------------- the rooms
interface Theme { floor: [string, string]; wall: string; wallLow: string; trim: string }
function room(name: string, kind: string, w: number, d: number, t: Theme, things: Thing[], staff: Staff[], visitors: Visitor[],
  walls?: Room["walls"], floorArt?: Room["floorArt"]): Room {
  const r: Room = { name, kind, w, d, wallH: 3, ...t, things, staff, visitors, door: [w / 2, d] };
  if (walls) r.walls = walls;
  if (floorArt) r.floorArt = floorArt;
  return r;
}

// a corner shop or a food store: shelves, fridges, a till by the door
function store(name: string, kind: string, r: () => number): Room {
  const food = kind === "food";
  const things: Thing[] = [
    ...counter(6.6, 5.4, 2.6, 0.8, "#4a6b8a", "#e8e4d8", "till", "Till", [7.9, 6.9], 0),
    shelves(0.3, 0.3, 3.0, 0.6, 2.0, "back", r, "shelf", "Shelves", [1.8, 1.7]),
    shelves(3.6, 0.3, 2.6, 0.6, 2.0, "back", r, "shelf", "Shelves", [4.9, 1.7]),
    food ? fridge(6.5, 0.3, 2.8, 0.7, "back", r, "shelf", "Drinks fridge", [7.9, 1.8]) : shelves(6.5, 0.3, 2.8, 0.6, 2.0, "back", r, "shelf", "Shelves", [7.9, 1.7]),
    shelves(0.3, 2.4, 0.6, 3.6, 1.8, "left", r, "shelf", "Shelves", [1.6, 4.2]),
    shelves(3.0, 2.8, 1.0, 2.4, 1.4, "back", r, "shelf", "Aisle", [3.5, 5.7]),
    shelves(5.0, 2.8, 1.0, 2.4, 1.4, "back", r, "shelf", "Aisle", [5.5, 5.7]),
    { x: 0.4, y: 6.2, w: 0.9, d: 0.6, h: 0.9, top: "#c0392b", side: "#a03020", front: "#8a2a1c", use: "info", label: "Newspapers", stand: [1.6, 6.5], note: "Today's papers. The front page is about rents going up again." },
    bin(9.4, 6.9), plant(9.3, 3.0, 4),
    ...lamps([[2.5, 2.5], [6.0, 4.0]]),
  ];
  return room(name, kind, 10, 8, { floor: ["#ece8de", "#d8d2c4"], wall: food ? "#f3ead8" : "#e8eef0", wallLow: food ? "#2f6b4a" : "#4a6b8a", trim: "#c9a84a" },
    things,
    [{ x: 7.9, y: 4.75, look: woman, name: food ? "Rosa" : "Ari", role: "Cashier", badge: "cashier", stand: [7.9, 6.9] }],
    [{ look: man, name: "Sam", stops: [[1.8, 1.7], [4.0, 6.0], [7.4, 6.9]], wait: [4, 8] }],
    (ctx) => { sign(ctx, 3.2, 3.6, name, food ? "#2f6b4a" : "#4a6b8a", "#fff7e0"); wallWindow(ctx, "left", 6.2, 1.1, 1.4, 1.4); clock(ctx, 9.4, 2.5); },
    (ctx) => { ft(ctx, 6.4, 6.6, 9.4, 7.6, 0, "#b8b2a4"); pools(ctx, [[2.5, 3.5], [6.0, 5.0]]); });
}

function gasStation(name: string, r: () => number): Room {
  const things: Thing[] = [
    ...counter(0.4, 3.4, 0.8, 3.2, "#c0392b", "#e8e4d8", "till", "Till", [2.0, 5.0], 0),
    shelves(3.2, 0.3, 2.6, 0.6, 1.8, "back", r, "shelf", "Snacks", [4.5, 1.6], "#8a6a4a", ["bag", "box", "jar"]),
    fridge(6.2, 0.3, 3.4, 0.7, "back", r, "shelf", "Drinks fridge", [7.9, 1.8]),
    shelves(4.0, 3.0, 1.0, 2.2, 1.3, "back", r, "shelf", "Aisle", [4.5, 5.8]),
    { x: 0.4, y: 0.4, w: 0.9, d: 0.6, h: 1.1, top: "#3a3e45", side: "#2b2f36", front: "#22252b", use: "info", label: "Coffee", stand: [1.0, 1.8], note: "Fresh coffee, said the sign. It is not fresh." },
    { x: 7.4, y: 4.4, w: 1.2, d: 0.7, h: 0.8, top: "#2f7fd0", side: "#2468a8", front: "#1e5a90", use: "info", label: "Ice", stand: [8.0, 5.8], note: "A chest freezer full of bags of ice." },
    bin(9.4, 7.1),
    ...lamps([[3.0, 3.0], [7.0, 3.0]], "#f0f0f0", "240,250,255"),
  ];
  return room(name, "gas", 10, 8, { floor: ["#e4e4e0", "#cfcfca"], wall: "#f4f4f2", wallLow: "#c0392b", trim: "#e8b23a" }, things,
    [{ x: 0.75, y: 2.6, look: man, name: "Vic", role: "Clerk", badge: "clerk", stand: [2.0, 5.0] }],
    [{ look: woman, name: "Jo", stops: [[4.5, 1.6], [8.0, 5.8], [2.0, 5.4]], wait: [3, 7] }],
    (ctx) => { sign(ctx, 3.2, 3.4, name, "#c0392b", "#ffffff"); wallWindow(ctx, "left", 0.6, 1.2, 1.8, 1.4); poster(ctx, "back", 0.4, 1.3, 1.0, 0.7, "#e8b23a", "#222", "2 FOR $3"); },
    (ctx) => pools(ctx, [[3.0, 4.0], [7.0, 4.0]], "240,250,255"));
}

function garage(name: string, kind: string, r: () => number): Room {
  const chop = kind === "chop";
  const things: Thing[] = [
    ...car(1.4, 1.2, chop ? "#2c3e50" : "#c0392b", "car", chop ? 0 : 1.4, chop ? "info" : "jobs", chop ? "Stripped car" : "Lift", [3.6, 4.4],
      chop ? "Half a car on blocks: no doors, no wheels, the plates gone. Nobody asks where it came from." : undefined),
    ...(chop ? [] : car(5.9, 4.3, "#27ae60", "car", 0, "jobs", "Car to fix", [7.8, 7.2])),
    { x: 7.0, y: 0.3, w: 2.6, d: 0.6, h: 1.0, top: "#c0392b", side: "#a03020", front: "#8a2a1c", use: chop ? "info" : "jobs", label: "Tool chest", stand: [8.3, 1.7],
      note: chop ? "Cutters, a grinder, and a box of number plates." : undefined,
      paint: (ctx) => { for (let k = 0; k < 4; k++) fy(ctx, 0.9, 7.1, 9.5, 0.12 + k * 0.22, 0.3 + k * 0.22, "#a8302a"); } },
    ...crates(0.4, 5.8, r, 3),
    ...desk(8.0, 2.2, 1.6, 0.8, "#5a5650", "look", chop ? "Desk" : "Front desk", [8.8, 3.7], false),
    { x: 9.3, y: 6.9, w: 0.5, d: 0.5, h: 0.9, top: "#2c4a6e", side: "#24324a", front: "#1e2a3e" },
    ...lamps([[3.5, 2.4], [7.5, 5.0]], "#3a3a3a", "255,245,220"),
  ];
  return room(name, kind, 10, 8, { floor: chop ? ["#6a6a66", "#5c5c58"] : ["#9a9a94", "#8a8a84"], wall: chop ? "#8a8278" : "#d8d4cc", wallLow: chop ? "#3a3632" : "#2c4a6e", trim: "#e8b23a" }, things,
    chop ? [{ x: 5.0, y: 3.6, look: man, name: "Knuckles", role: "Fixer", badge: "fixer", badgeCol: "#333", stand: [5.0, 4.6] }]
      : [{ x: 3.6, y: 3.6, look: man, name: "Gus", role: "Mechanic", badge: "mechanic", stand: [3.6, 4.4] }, { x: 8.8, y: 1.7, look: woman, name: "Dee", role: "Clerk", badge: "clerk", stand: [8.8, 3.7] }],
    chop ? [] : [{ look: man, name: "Rob", stops: [[8.8, 3.9], [7.4, 7.5]], wait: [6, 10] }],
    (ctx) => {
      if (!chop) sign(ctx, 0.6, 3.2, name, "#2c4a6e", "#ffffff");
      onWall(ctx, "back", () => {   // a pegboard of tools
        ctx.fillStyle = "#b88a5a"; ctx.fillRect(4.0, 1.4, 2.6, 1.1);
        ctx.strokeStyle = "#333"; ctx.lineWidth = 0.05;
        for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.moveTo(4.2 + k * 0.33, 2.35); ctx.lineTo(4.2 + k * 0.33, 1.75 + (k % 3) * 0.12); ctx.stroke(); }
      });
      wallRect(ctx, "left", 2.0, 0.3, 3.2, 2.3, "#9aa4ae", "#6d7378");   // the roller door
      for (let k = 0; k < 8; k++) wallRect(ctx, "left", 2.0, 0.4 + k * 0.28, 3.2, 0.03, "#6d7378");
    },
    (ctx) => { ft(ctx, 1.0, 0.9, 6.2, 3.9, 0, "rgba(40,40,40,.25)"); ft(ctx, 1.2, 1.8, 2.0, 2.2, 0.002, "rgba(20,20,20,.35)"); pools(ctx, [[3.5, 3.4], [7.5, 6.0]]); });
}

function hospital(name: string, r: () => number): Room {
  void r;
  const things: Thing[] = [
    ...counter(3.6, 1.4, 3.4, 0.8, "#e8eef0", "#ffffff", "treat", "Reception", [5.3, 3.0], 0, false),
    ...desk(3.9, 0.3, 1.2, 0.6, "#cfd8dc", undefined, undefined, undefined, true),
    ...[0, 1, 2, 3].flatMap((k) => chair(0.5, 3.2 + k * 0.7, "#2f7fd0", "x")),
    ...[0, 1, 2].flatMap((k) => chair(2.6 + k * 0.7, 5.6, "#2f7fd0", "-y")),
    ...bed(7.6, 3.4, "#7fb3d5", "rest", [8.6, 5.0]),
    ...bed(7.6, 5.6, "#7fb3d5"),
    { x: 7.3, y: 3.2, w: 0.05, d: 3.6, h: 2.0, top: "#d8ecf4", glass: true, solid: false },
    cooler(0.4, 1.2, [1.4, 1.5]),
    { x: 9.2, y: 0.4, w: 0.6, d: 0.6, h: 1.5, top: "#ffffff", side: "#e4e4e0", front: "#d0d0cc", use: "info", label: "First aid", stand: [9.0, 1.6], note: "Bandages, plasters and a sign: please ask at reception." ,
      paint: (ctx) => { fy(ctx, 1.0, 9.38, 9.62, 0.95, 1.05, "#d04a3a"); fy(ctx, 1.0, 9.45, 9.55, 0.85, 1.15, "#d04a3a"); } },
    plant(9.4, 7.2, 6),
    ...lamps([[5.3, 3.4]], "#ffffff", "240,248,255"),
  ];
  return room(name, "hospital", 10, 8, { floor: ["#eef2f4", "#dfe6ea"], wall: "#f6fafb", wallLow: "#7fb3d5", trim: "#2f7fd0" }, things,
    [{ x: 5.3, y: 0.95, look: woman, name: "Nurse Kim", role: "Nurse", badge: "nurse", badgeCol: "#2f7fd0", stand: [5.3, 3.0] },
     { x: 6.6, y: 4.2, look: man, name: "Dr Okafor", role: "Doctor", badge: "doctor", badgeCol: "#2f7fd0" }],
    [{ look: man, name: "Pete", stops: [[1.2, 3.45], [5.3, 3.1], [3.1, 5.4]], wait: [6, 12] }],
    (ctx) => {
      sign(ctx, 3.4, 3.8, name, "#2f7fd0", "#ffffff");
      onWall(ctx, "back", () => { ctx.fillStyle = "#d04a3a"; ctx.fillRect(1.15, 2.2, 0.5, 0.15); ctx.fillRect(1.325, 2.025, 0.15, 0.5); });
      poster(ctx, "left", 3.4, 1.4, 1.2, 0.9, "#ffffff", "#2f7fd0", "WASH YOUR HANDS");
      clock(ctx, 8.3, 2.4);
    },
    (ctx) => { ft(ctx, 4.6, 2.6, 6.0, 7.9, 0, "#d0e4ee"); pools(ctx, [[5.3, 4.4]], "240,248,255"); });
}

function police(name: string, r: () => number): Room {
  const things: Thing[] = [
    ...counter(3.0, 1.6, 4.0, 0.8, "#24324a", "#cfd4d8", "pay", "Front desk", [5.0, 3.2], 0, false),
    { x: 3.0, y: 2.36, w: 4.0, d: 0.06, h: 0.9, z: 1.06, top: "#bfe3f5", glass: true, solid: false },
    ...desk(0.5, 0.5, 1.6, 0.8, "#5a5650"), ...chair(1.0, 1.5, "#333", "-y"),
    ...bench(0.4, 4.0, 0.6, 2.6, "#5a4636", "rest", [1.5, 5.3]),
    { x: 8.6, y: 0.4, w: 1.1, d: 0.6, h: 1.4, top: "#6d7378", side: "#5a6066", front: "#4a5056", use: "info", label: "Lockers", stand: [9.1, 1.7], note: "Officers' lockers. One has a sticker: 'World's okayest cop'." },
    plant(9.3, 7.2, 2), bin(7.4, 7.2),
    ...lamps([[5.0, 3.6]], "#2a2a2a", "240,245,255"),
  ];
  void r;
  return room(name, "police", 10, 8, { floor: ["#c8ccd0", "#b4b8bc"], wall: "#dfe4ea", wallLow: "#24324a", trim: "#c9a84a" }, things,
    [{ x: 5.0, y: 1.0, look: man, name: "Sgt. Doyle", role: "Officer", badge: "police", badgeCol: "#24324a", stand: [5.0, 3.2] },
     { x: 1.3, y: 1.2, look: woman, name: "Officer Reyes", role: "Officer", badge: "police", badgeCol: "#24324a" }],
    [{ look: man, name: "Vinnie", stops: [[1.5, 5.3], [4.3, 3.3]], wait: [8, 14] }],
    (ctx) => {
      sign(ctx, 3.1, 3.8, name, "#24324a", "#e8cf7a");
      for (let k = 0; k < 3; k++) poster(ctx, "left", 1.0 + k * 1.1, 1.3, 0.9, 1.1, "#fdf8e8", "#8c1f2a", "WANTED");
      onWall(ctx, "back", () => { ctx.fillStyle = "#3a3e45"; for (let k = 0; k < 7; k++) ctx.fillRect(7.6 + k * 0.14, 0.2, 0.04, 1.8); ctx.fillRect(7.55, 1.95, 1.0, 0.08); });   // a cell's bars
    },
    (ctx) => { ft(ctx, 4.0, 3.0, 6.0, 7.9, 0, "#9aa4ae"); pools(ctx, [[5.0, 4.6]], "240,245,255"); });
}

function pawn(name: string, kind: string, r: () => number): Room {
  const black = kind === "black";
  const things: Thing[] = black ? [
    ...crates(0.4, 0.4, r, 4), ...crates(7.8, 0.4, r, 3),
    ...table(3.6, 3.0, 2.6, 1.2, "#5a4636", r),
    { x: 3.8, y: 3.15, w: 2.2, d: 0.9, h: 0.04, z: 0.78, top: "#2a2420", solid: false, use: "look", label: "Goods on the table", stand: [4.9, 4.9] },
    ...chair(4.6, 2.3, "#3a3632", "y"),
    { x: 0.4, y: 5.4, w: 1.2, d: 1.6, h: 0.9, top: "#3a3632", side: "#2a2622", front: "#22201c", use: "info", label: "Tarp", stand: [2.0, 6.2], note: "Something big under a tarp. You decide not to look." },
    ...lamps([[4.9, 3.6]], "#1e1e1e", "255,220,150"),
  ] : [
    ...glassCase(2.6, 2.2, 3.2, 0.8, r, "shelf", "Display case", [4.2, 3.7]),
    ...glassCase(6.2, 2.2, 2.4, 0.8, r, "shelf", "Display case", [7.4, 3.7]),
    ...counter(6.6, 5.6, 2.4, 0.7, "#5a4636", "#2a2420", "till", "Counter", [7.8, 7.0], 0),
    shelves(0.3, 0.3, 2.6, 0.6, 2.0, "back", r, "shelf", "Shelves", [1.6, 1.6], "#5a4636", ["box", "jar"]),
    { x: 0.5, y: 4.4, w: 0.9, d: 0.9, h: 1.3, top: "#3a3e45", side: "#2b2f36", front: "#22252b", use: "info", label: "Safe", stand: [1.9, 4.8], note: "A heavy old safe. The dial has been polished by a lot of nervous fingers.",
      paint: (ctx) => { const [sx, sy] = P(1.4, 4.85, 0.75); ctx.fillStyle = "#9aa4ae"; ctx.beginPath(); ctx.arc(sx, sy, view().TW * 0.08, 0, Math.PI * 2); ctx.fill(); } },
    { x: 9.0, y: 0.5, w: 0.6, d: 0.6, h: 1.0, top: "#7a5234", bare: true, use: "info", label: "Stuffed owl", stand: [8.9, 1.7], note: "A stuffed owl, glaring. Not for sale, says the tag. Make an offer, says another.",
      paint: (ctx) => { cyl(ctx, 9.3, 0.8, 0.12, 0, 0.6, "#5a4636"); cyl(ctx, 9.3, 0.8, 0.2, 0.6, 1.0, "#8a6a4a"); disc(ctx, 9.3, 0.8, 1.0, 0.18, "#a88a6a"); } },
    ...lamps([[4.2, 2.6], [7.4, 2.6]], "#5a4636", "255,230,170"),
  ];
  return room(name, kind, 10, 8, black ? { floor: ["#4a4642", "#3e3a36"], wall: "#5a544c", wallLow: "#2a2622", trim: "#7a3a8c" } : { floor: ["#8a6a4a", "#7a5c3e"], wall: "#e4d4b8", wallLow: "#5a4636", trim: "#c9a84a" }, things,
    black ? [{ x: 4.9, y: 2.5, look: man, name: "Mr. Grey", role: "Dealer", badge: "dealer", badgeCol: "#7a3a8c", stand: [4.9, 4.9] }]
      : [{ x: 7.8, y: 5.0, look: man, name: "Abe", role: "Pawnbroker", badge: "pawn", stand: [7.8, 7.0] }],
    black ? [] : [{ look: woman, name: "Tess", stops: [[4.2, 3.7], [7.4, 3.7], [7.4, 7.0]], wait: [4, 8] }],
    (ctx) => {
      if (!black) {
        sign(ctx, 3.2, 3.4, name, "#5a4636", "#e8cf7a");
        onWall(ctx, "back", () => {   // guitars on the wall
          for (let k = 0; k < 3; k++) {
            const u = 7.0 + k * 0.85;
            ctx.fillStyle = ["#b0522a", "#2a2420", "#d9a441"][k]!; ctx.beginPath(); ctx.ellipse(u, 1.2, 0.22, 0.28, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = "#3a2a1c"; ctx.fillRect(u - 0.04, 1.4, 0.08, 0.75);
          }
        });
      } else {
        onWall(ctx, "back", () => { ctx.fillStyle = "rgba(255,255,255,.08)"; ctx.fillRect(3.4, 1.6, 2.4, 0.8); });
        wallText(ctx, "back", 4.6, 2.0, "NO QUESTIONS", 0.22, "#a87ab8", "system-ui, sans-serif");
      }
    },
    (ctx) => pools(ctx, black ? [[4.9, 4.4]] : [[4.2, 3.6], [7.4, 3.6]], "255,225,160"));
}

function jobsOffice(name: string, r: () => number): Room {
  const things: Thing[] = [
    { x: 3.0, y: 0.15, w: 3.6, d: 0.15, h: 2.2, top: "#b88a5a", side: "#8a6a4a", front: "#6b4a30", use: "errand", label: "Job board", stand: [4.8, 1.5], solid: true,
      paint: (ctx) => {
        for (let k = 0; k < 10; k++) {
          const a = 3.15 + (k % 5) * 0.68, z = 1.1 + Math.floor(k / 5) * 0.55;
          fy(ctx, 0.3, a, a + 0.5, z, z + 0.4, ["#fdf8e8", "#fff4a8", "#d8ecff", "#ffd8d8"][k % 4]!);
        }
      } },
    ...desk(0.6, 2.6, 1.6, 0.8, "#7a5234", "jobs", "Jobs desk", [1.4, 4.2]), ...chair(1.1, 1.8, "#2f3a4f", "y"),
    ...desk(7.4, 2.6, 1.6, 0.8, "#7a5234"), ...chair(7.9, 1.8, "#2f3a4f", "y"),
    ...[0, 1, 2].flatMap((k) => chair(3.6 + k * 0.8, 5.2, "#8c1f2a", "-y")),
    cooler(9.1, 5.0, [8.8, 6.0]),
    ...bench(0.4, 5.6, 0.6, 1.8, "#6b4a30", "rest", [1.5, 6.5]),
    plant(9.3, 0.8, 1), bin(6.9, 7.2),
    ...lamps([[4.8, 2.6]]),
  ];
  void r;
  return room(name, "jobs", 10, 8, { floor: ["#d4cfc4", "#c4bfb4"], wall: "#eae4d6", wallLow: "#2c4a6e", trim: "#c9a84a" }, things,
    [{ x: 1.4, y: 2.0, look: woman, name: "Gloria", role: "Clerk", badge: "jobs", stand: [1.4, 4.2] }],
    [{ look: man, name: "Eddie", stops: [[4.8, 1.6], [4.4, 5.0], [8.8, 6.0]], wait: [5, 9] }],
    (ctx) => { sign(ctx, 0.4, 2.4, "JOBS", "#2c4a6e", "#ffffff"); wallWindow(ctx, "left", 1.4, 1.1, 1.6, 1.4); wallText(ctx, "back", 8.2, 2.3, name, 0.2, "#2c4a6e"); clock(ctx, 8.2, 1.6); },
    (ctx) => { ft(ctx, 3.6, 1.5, 6.0, 4.5, 0, "#b8b2a4"); pools(ctx, [[4.8, 3.6]]); });
}

function phoneShop(name: string, r: () => number): Room {
  const things: Thing[] = [
    ...[[1.4, 2.6], [5.4, 2.6], [3.4, 5.0]].flatMap(([x, y]): Thing[] => [
      { x: x!, y: y!, w: 1.8, d: 0.9, h: 0.9, top: "#f4f4f2", side: "#d8d8d4", front: "#c8c8c4", use: "phone", label: "Phones on show", stand: [x! + 0.9, y! + 1.6] },
      { x: x! + 0.1, y: y! + 0.1, w: 1.6, d: 0.7, h: 0.01, z: 0.9, top: "#f4f4f2", bare: true, solid: false,
        paint: (ctx) => { for (let k = 0; k < 4; k++) ft(ctx, x! + 0.2 + k * 0.38, y! + 0.25, x! + 0.42 + k * 0.38, y! + 0.6, 0.91, k % 2 ? "#1e1e1e" : "#4a9fd8"); } },
    ]),
    ...counter(7.4, 5.6, 2.2, 0.7, "#f4f4f2", "#2b2f36", "phone", "Counter", [8.5, 7.0], 0),
    shelves(0.3, 0.3, 6.0, 0.4, 2.0, "back", r, "info", "Accessories", [3.3, 1.5], "#e4e4e0"),
    ...lamps([[2.3, 3.0], [6.3, 3.0]], "#f0f0f0", "240,250,255"),
  ].map((t) => (t.use === "info" ? { ...t, note: "Cases, chargers and screen protectors, all very expensive." } : t));
  return room(name, "phone", 10, 8, { floor: ["#f0f0ee", "#e2e2de"], wall: "#ffffff", wallLow: "#4fa3e0", trim: "#4fa3e0" }, things,
    [{ x: 8.5, y: 5.0, look: man, name: "Jun", role: "Salesperson", badge: "sales", badgeCol: "#4fa3e0", stand: [8.5, 7.0] }],
    [{ look: woman, name: "Nia", stops: [[2.3, 4.2], [6.3, 4.2], [4.3, 6.6]], wait: [4, 8] }],
    (ctx) => { sign(ctx, 6.6, 3.0, name, "#4fa3e0", "#ffffff"); poster(ctx, "left", 2.0, 1.2, 2.0, 1.3, "#1e1e1e", "#ffffff", "THE NEW ONE"); },
    (ctx) => pools(ctx, [[2.3, 4.0], [6.3, 4.0]], "240,250,255"));
}

function dealer(name: string, kind: string, r: () => number): Room {
  const bikes = kind === "bikes";
  const things: Thing[] = bikes ? [
    bike(1.0, 1.0, "#c0392b"), bike(3.2, 1.0, "#2f7fd0"), bike(5.4, 1.0, "#27ae60"),
    bike(1.0, 3.0, "#f1c40f"), bike(3.2, 3.0, "#1e1e1e"),
    { x: 0.8, y: 0.7, w: 6.4, d: 2.8, h: 0.01, top: "#000", bare: true, solid: true, use: "vehicles", label: "Bikes", stand: [4.0, 4.4] },
    ...counter(7.2, 5.4, 2.4, 0.7, "#7cc46a", "#2a2420", "vehicles", "Counter", [8.4, 6.9], 0),
    shelves(7.6, 0.3, 2.0, 0.5, 1.8, "back", r, "info", "Parts", [8.6, 1.5], "#5a5650"),
    ...lamps([[3.0, 2.4]], "#2a2a2a"),
  ] : [
    ...car(0.8, 1.0, "#c0392b", "car", 0, "vehicles", "Cars for sale", [3.0, 4.0]),
    ...car(5.2, 1.0, "#2f7fd0", "car", 0, "vehicles", "Cars for sale", [7.4, 4.0]),
    ...desk(1.0, 5.4, 1.8, 0.8, "#2b2f36", "vehicles", "Sales desk", [1.9, 7.0]), ...chair(1.6, 4.6, "#c9a84a", "y"),
    { x: 8.6, y: 4.6, w: 0.5, d: 0.6, h: 1.3, top: "#2b2f36", use: "info", label: "Brochures", stand: [8.2, 5.8],
      note: "Glossy brochures: easy finance, low monthly payments, and a small print that runs to four pages.",
      paint: (ctx) => { for (let k = 0; k < 3; k++) fy(ctx, 5.2, 8.65, 9.05, 0.6 + k * 0.22, 0.78 + k * 0.22, ["#c9a84a", "#c0392b", "#2f7fd0"][k]!); } },
    plant(9.4, 7.2, 8), plant(4.6, 7.2, 3),
    ...lamps([[3.0, 2.2], [7.4, 2.2]], "#f0f0f0", "255,250,235"),
  ];
  return room(name, kind, 10, 8, bikes ? { floor: ["#d8d4cc", "#c8c4bc"], wall: "#eef4ea", wallLow: "#7cc46a", trim: "#2a2420" } : { floor: ["#f4f2ee", "#e8e4dc"], wall: "#ffffff", wallLow: "#2b2f36", trim: "#c9a84a" }, things,
    bikes ? [{ x: 8.4, y: 4.8, look: woman, name: "Fern", role: "Salesperson", badge: "sales", badgeCol: "#7cc46a", stand: [8.4, 6.9] }]
      : [{ x: 1.9, y: 4.6, look: man, name: "Chuck", role: "Salesperson", badge: "sales", badgeCol: "#c9a84a", stand: [1.9, 7.0] }],
    [{ look: man, name: "Ollie", stops: bikes ? [[4.0, 4.4], [8.4, 6.9]] : [[3.0, 4.0], [7.4, 4.0], [1.9, 7.0]], wait: [5, 9] }],
    (ctx) => { sign(ctx, 3.0, 4.0, name, bikes ? "#7cc46a" : "#2b2f36", bikes ? "#2a2420" : "#e8cf7a"); wallWindow(ctx, "left", 1.0, 0.6, 2.4, 2.0); wallWindow(ctx, "left", 4.2, 0.6, 2.4, 2.0); },
    (ctx) => pools(ctx, bikes ? [[3.0, 3.4]] : [[3.0, 3.0], [7.4, 3.0]]));
}

function gym(name: string, kind: string, r: () => number): Room {
  void r;
  const box = kind === "boxing", track = kind === "track";
  const things: Thing[] = track ? [
    ...counter(0.4, 0.4, 2.2, 0.7, "#7fbf5a", "#2a2420", "train", "Sign in", [1.5, 1.8], 0, false),
    { x: 1.0, y: 2.6, w: 8.2, d: 4.4, h: 0.01, top: "#000", bare: true, solid: false, use: "train", label: "The track", stand: [5.0, 4.8] },
    ...bench(8.6, 0.4, 1.0, 0.5, "#5a4636"), cooler(7.6, 0.4, [7.8, 1.5]),
  ] : box ? [
    ...ring(4.6, 0.6, 4.2, "train", [6.7, 5.6]),
    punchBag(1.4, 1.6, "train", [1.4, 2.6]), punchBag(2.9, 1.6, "train", [2.9, 2.6]),
    ...counter(0.4, 5.6, 2.2, 0.7, "#c9503f", "#2a2420", "train", "Front desk", [1.5, 7.0], 0, false),
    ...bench(4.0, 6.0, 2.0, 0.5, "#5a4636", undefined), cooler(9.2, 6.2, [8.9, 7.2]),
  ] : [
    ...treadmill(0.6, 0.5, "train", [1.0, 2.8]), ...treadmill(1.8, 0.5, "train", [2.2, 2.8]),
    ...benchPress(4.4, 0.6, "train", [4.9, 2.6]), ...dumbbells(6.6, 0.4, 2.4, "train", [7.8, 1.6]),
    punchBag(8.8, 4.0, "train", [8.8, 5.0]),
    ...counter(0.4, 5.6, 2.2, 0.7, "#e0804a", "#2a2420", "train", "Front desk", [1.5, 7.0], 0, false),
    cooler(3.6, 6.8, [3.8, 6.2]),
    ...bench(5.2, 6.4, 2.0, 0.5, "#5a4636"),
  ];
  const col = box ? "#c9503f" : track ? "#7fbf5a" : "#e0804a";
  return room(name, kind, 10, 8, { floor: track ? ["#b24a3a", "#a8443a"] : ["#3a3e45", "#33373e"], wall: box ? "#e4d8cc" : "#eceae6", wallLow: col, trim: "#2a2420" }, things,
    [{ x: 1.5, y: box || !track ? 5.0 : 1.3, look: woman, name: box ? "Coach Mo" : track ? "Coach Ivy" : "Bree", role: "Coach", badge: "coach", badgeCol: col, stand: box || !track ? [1.5, 7.0] : [1.5, 1.8] }],
    [{ look: man, name: "Tony", stops: track ? [[2.0, 3.0], [8.4, 3.0], [8.4, 6.6], [2.0, 6.6]] : box ? [[1.4, 2.6], [2.9, 2.6], [8.9, 7.2]] : [[1.0, 2.8], [4.9, 2.6], [7.8, 1.6]], wait: track ? [0, 1] : [5, 9] }],
    (ctx) => {
      sign(ctx, track ? 3.2 : 0.6, 3.6, name, col, "#ffffff");
      if (!track) for (let k = 0; k < 3; k++) wallRect(ctx, "left", 1.0 + k * 1.6, 0.4, 1.4, 2.0, "rgba(200,225,240,.55)", "#9aa4ae");   // mirrors
      if (box) poster(ctx, "back", 4.6, 1.2, 1.2, 0.8, "#fdf8e8", "#8c1f2a", "FIGHT NIGHT");
    },
    (ctx) => {
      if (track) for (let k = 0; k < 4; k++) {   // lanes
        const o = 0.3 + k * 0.5;
        ft(ctx, 1.0 + o, 2.6 + o, 9.2 - o, 2.64 + o, 0.002, "#f4f4f2"); ft(ctx, 1.0 + o, 6.96 - o, 9.2 - o, 7.0 - o, 0.002, "#f4f4f2");
        ft(ctx, 1.0 + o, 2.6 + o, 1.04 + o, 7.0 - o, 0.002, "#f4f4f2"); ft(ctx, 9.16 - o, 2.6 + o, 9.2 - o, 7.0 - o, 0.002, "#f4f4f2");
      } else ft(ctx, 0.3, 0.3, 4.2, 3.4, 0, "#2a2e34");
    });
}

function study(name: string, kind: string, r: () => number): Room {
  const lib = kind === "library", uni = kind === "university";
  const things: Thing[] = lib ? [
    bookshelf(0.3, 0.3, 3.0, 0.5, "back", r, "train", "Books", [1.8, 1.5]),
    bookshelf(3.6, 0.3, 3.0, 0.5, "back", r, "train", "Books", [5.1, 1.5]),
    bookshelf(0.3, 1.4, 0.5, 3.4, "left", r, "train", "Books", [1.4, 3.1]),
    ...table(3.0, 3.2, 2.4, 1.1, "#8a6a4a", r, true), ...chair(3.4, 4.5, "#2f3a4f", "-y"), ...chair(4.5, 4.5, "#2f3a4f", "-y"),
    ...counter(7.2, 5.4, 2.4, 0.7, "#6b4a30", "#c9b48a", "train", "Front desk", [8.4, 6.9], 0, false),
    ...bench(0.4, 6.0, 0.6, 1.6, "#6b4a30", "rest", [1.5, 6.8]), plant(9.3, 0.9, 3),
    ...lamps([[4.2, 3.7]], "#2f6b4a"),
  ] : [
    { x: 2.6, y: 0.2, w: 3.6, d: 0.1, h: 1.4, z: 0.8, top: "#2a3a2e", solid: false, bare: true, use: "train", label: "Blackboard", stand: [4.4, 1.6],
      paint: (ctx) => { fy(ctx, 0.3, 2.6, 6.2, 0.8, 2.2, "#7a5234"); fy(ctx, 0.3, 2.7, 6.1, 0.9, 2.1, "#2a3a2e"); line(ctx, [P(3.0, 0.3, 1.7), P(4.2, 0.3, 1.9), P(5.0, 0.3, 1.5)], "#e8e8e0", 1.5); line(ctx, [P(3.2, 0.3, 1.2), P(5.6, 0.3, 1.2)], "#e8e8e0", 1); } },
    ...desk(3.8, 1.2, 1.4, 0.7, "#7a5234", "train", "Teacher's desk", [4.5, 2.4], false),
    ...[0, 1, 2].flatMap((c) => [0, 1].flatMap((rr) => [...desk(1.6 + c * 2.2, 3.4 + rr * 1.8, 1.2, 0.6, "#c9a46a", undefined, undefined, undefined, false), ...chair(1.95 + c * 2.2, 4.1 + rr * 1.8, "#2f3a4f", "-y")])),
    bookshelf(0.3, 0.6, 0.5, 2.4, "left", r, "info", "Books", [1.4, 1.8], uni ? "Thick books on economics, law and leadership." : "Workbooks for the night classes, well thumbed."),
    plant(9.3, 0.9, 7), bin(9.3, 7.2),
    ...lamps([[3.0, 4.3], [6.6, 4.3]], "#f0f0f0", "245,250,255"),
  ];
  const col = lib ? "#8a9ad6" : uni ? "#5f6fb0" : "#6f8fd6";
  return room(name, kind, 10, 8, { floor: lib ? ["#8a6a4a", "#7a5c3e"] : ["#d8d0bc", "#c8c0ac"], wall: "#efe8da", wallLow: col, trim: "#c9a84a" }, things,
    [lib ? { x: 8.4, y: 4.8, look: woman, name: "Mrs. Hale", role: "Librarian", badge: "library", badgeCol: col, stand: [8.4, 6.9] }
         : { x: 4.5, y: 0.8, look: man, name: uni ? "Prof. Lin" : "Mr. Brook", role: "Teacher", badge: uni ? "faculty" : "teacher", badgeCol: col, stand: [4.5, 2.4] }],
    lib ? [{ look: man, name: "Ravi", stops: [[1.8, 1.5], [4.0, 5.2], [5.1, 1.5]], wait: [6, 12] }] : [{ look: woman, name: "Ana", stops: [[2.2, 4.4], [6.6, 6.2]], wait: [8, 14] }],
    (ctx) => { if (!lib) { wallText(ctx, "back", 8.2, 2.4, name, 0.18, col); clock(ctx, 8.2, 1.7); } else sign(ctx, 7.0, 2.8, name, col, "#ffffff"); wallWindow(ctx, "left", 3.4, 1.0, 1.4, 1.5); wallWindow(ctx, "left", 5.6, 1.0, 1.4, 1.5); },
    (ctx) => pools(ctx, lib ? [[4.2, 4.7]] : [[3.0, 5.3], [6.6, 5.3]]));
}

function socialClub(name: string, r: () => number): Room {
  const things: Thing[] = [
    ...bar(0.6, 1.2, 4.4, "#5a2a3a", "train", "The bar", [2.8, 3.4], 0),
    shelves(0.4, 0.2, 4.8, 0.4, 1.6, "back", r, undefined, undefined, undefined, "#3a2a2a"),
    ...table(6.0, 1.4, 1.2, 1.2, "#5a4636", r), ...chair(6.35, 0.7, "#8c1f2a", "y"), ...chair(6.35, 2.7, "#8c1f2a", "-y"),
    ...table(6.0, 4.4, 1.2, 1.2, "#5a4636", r), ...chair(5.3, 4.75, "#8c1f2a", "x"), ...chair(7.3, 4.75, "#8c1f2a", "x"),
    { x: 1.0, y: 4.8, w: 2.6, d: 2.2, h: 0.01, top: "#000", bare: true, solid: false, use: "train", label: "Dance floor", stand: [2.3, 5.9] },
    ...bench(8.8, 2.0, 0.8, 3.0, "#5a2a3a", "rest", [8.0, 3.5]),
    ...lamps([[2.8, 2.6], [6.6, 3.0]], "#5a2a3a", "255,190,220"),
  ];
  return room(name, "social", 10, 8, { floor: ["#3a2a2e", "#32242a"], wall: "#4a2a3a", wallLow: "#2a1820", trim: "#d68ab7" }, things,
    [{ x: 2.8, y: 0.85, look: man, name: "Lou", role: "Bartender", badge: "bar", badgeCol: "#d68ab7", stand: [2.8, 3.4] }],
    [{ look: woman, name: "Gina", stops: [[2.3, 5.9], [6.6, 3.4], [2.0, 3.4]], wait: [5, 10] }, { look: man, name: "Al", stops: [[6.6, 3.2], [8.0, 3.5]], wait: [6, 12] }],
    (ctx) => { onWall(ctx, "back", () => { ctx.fillStyle = "rgba(214,138,183,.25)"; ctx.fillRect(5.6, 1.7, 3.6, 0.8); }); wallText(ctx, "back", 7.4, 2.1, name, 0.26, "#ffb8e0"); },
    (ctx) => {
      const t = Date.now() / 700;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) ft(ctx, 1.0 + i * 0.65, 4.8 + j * 0.73, 1.62 + i * 0.65, 5.5 + j * 0.73, 0.002, `hsla(${(i * 60 + j * 90 + t * 40) % 360},70%,55%,.55)`);
      pools(ctx, [[2.8, 3.6], [6.6, 4.0]], "255,190,220");
    });
}

// A pump: the column with its screen and price, a hose to the nozzle in its holster.
function pumpThing(x: number, y: number, n: number, stand: [number, number]): Thing {
  return { x, y, w: 0.7, d: 0.5, h: 1.8, top: "#e8e4d8", side: "#c0392b", front: "#a03020", use: "pump", label: `Pump ${n}`, stand,
    paint: (ctx) => {
      fy(ctx, y + 0.5, x + 0.08, x + 0.62, 1.15, 1.55, "#1e2a3e"); fy(ctx, y + 0.5, x + 0.13, x + 0.57, 1.22, 1.48, "#7fd6a0");
      fy(ctx, y + 0.5, x + 0.08, x + 0.62, 1.62, 1.8, "#e8b23a");
      fy(ctx, y + 0.5, x + 0.2, x + 0.34, 0.55, 0.9, "#2a2a2a");
      fx(ctx, x + 0.7, y + 0.08, y + 0.42, 1.2, 1.5, "#2a2a2a");
      // the hose: from the column, a short loop hanging down its side, up to the nozzle in its holster
      line(ctx, [P(x + 0.71, y + 0.2, 1.05), P(x + 0.78, y + 0.24, 0.55), P(x + 0.8, y + 0.32, 0.35), P(x + 0.78, y + 0.4, 0.55), P(x + 0.72, y + 0.42, 1.18)], "#1e1e1e", 2.5);
      fx(ctx, x + 0.72, y + 0.36, y + 0.46, 1.12, 1.34, "#3a3a3a");   // the nozzle, holstered
      const [sx, sy] = P(x + 0.35, y + 0.5, 1.7);
      ctx.fillStyle = "#1a1408"; ctx.font = `800 ${Math.round(view().TH * 0.22)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(n), sx, sy);
    } };
}
// The forecourt of a gas station: the pumps under the canopy, cars at them, the shop's front with its door, the price
// on a board. `mine`: the player's own vehicle, parked at pump 1 (null: they came on foot). `price`: today's, a litre.
export function forecourtRoom(name: string, mine: { kind: Art.VehicleKind; col: string; pic?: string | null } | null, price: number | null): Room {
  const r = rng("forecourt:" + name);
  const oil = rng("oil:" + name);
  const stains = Array.from({ length: 8 }, () => ({ x: 4.5 + oil() * 4, y: 2 + oil() * 8, size: 0.18 + oil() * 0.52 }));
  const things: Thing[] = [
    // the islands: kerbed concrete with two pumps each, and a bin
    { x: 4.2, y: 3.9, w: 4.6, d: 0.9, h: 0.15, top: "#cfcac0", side: "#e8b23a", front: "#d4a030" },
    pumpThing(4.6, 4.1, 1, [5.0, 5.6]), pumpThing(7.4, 4.1, 2, [7.8, 5.6]),
    { x: 4.2, y: 8.0, w: 4.6, d: 0.9, h: 0.15, top: "#cfcac0", side: "#e8b23a", front: "#d4a030" },
    pumpThing(4.6, 8.2, 3, [5.0, 7.6]), pumpThing(7.4, 8.2, 4, [7.8, 7.6]),
    bin(6.5, 4.35), bin(6.5, 8.45),
    // the canopy's posts (its roof is drawn overhead)
    ...[[3.6, 3.6], [9.2, 3.6], [3.6, 8.9], [9.2, 8.9]].map(([x, y]): Thing => ({ x: x!, y: y!, w: 0.3, d: 0.3, h: 4.2, top: "#f4f4f2", side: "#d8d8d4", front: "#c8c8c4" })),
    // the shop's door in its glass front (back wall)
    { x: 9.9, y: 0.05, w: 1.4, d: 0.25, h: 2.3, top: "#bfe3f5", side: "#9fc8de", front: "#8fb8ce", use: "inside", label: "Shop", stand: [10.6, 1.2],
      paint: (ctx) => { fy(ctx, 0.3, 10.6, 10.62, 0.05, 2.25, "#5a6068"); fy(ctx, 0.3, 10.45, 10.5, 1.0, 1.3, "#c9ccd0"); fy(ctx, 0.3, 10.7, 10.75, 1.0, 1.3, "#c9ccd0"); } },
    // the air and water machine, an ice chest, gas bottles in a cage, cones
    { x: 0.5, y: 2.2, w: 0.6, d: 0.5, h: 1.3, top: "#2f7fd0", side: "#2468a8", front: "#1e5a90", use: "info", label: "Air & water", stand: [1.6, 2.5],
      note: "Air for your tyres, $1. The water's free, says a handwritten note, and the hose is missing." },
    { x: 12.0, y: 0.5, w: 1.4, d: 0.8, h: 0.9, top: "#ffffff", side: "#e4e4e0", front: "#2f7fd0", use: "info", label: "Ice", stand: [12.7, 1.9],
      note: "A chest freezer of ice bags. Pay inside.", paint: (ctx) => fy(ctx, 1.3, 12.2, 13.2, 0.4, 0.7, "#ffffff") },
    { x: 0.4, y: 6.0, w: 0.9, d: 1.6, h: 1.4, top: "#9aa4ae", side: "#8a939c", front: "#7d848c", use: "info", label: "Gas bottles", stand: [1.8, 6.8],
      note: "A locked cage of propane bottles for barbecues. Ask inside.",
      paint: (ctx) => { for (let k = 0; k < 6; k++) fx(ctx, 1.3, 6.08 + k * 0.25, 6.12 + k * 0.25, 0, 1.4, "#5a6068"); } },
    ...[[11.5, 7.0], [12.4, 7.6]].map(([x, y]): Thing => ({ x: x! - 0.2, y: y! - 0.2, w: 0.4, d: 0.4, h: 0.7, top: "#e8692a", bare: true,
      paint: (ctx) => { const [cx, cy] = P(x!, y!, 0); const t = view(); ctx.fillStyle = "#e8692a"; ctx.beginPath(); ctx.moveTo(cx, cy - t.ZH * 0.7); ctx.lineTo(cx + t.TW * 0.12, cy); ctx.lineTo(cx - t.TW * 0.12, cy); ctx.fill(); ctx.fillStyle = "#fff"; ctx.fillRect(cx - t.TW * 0.06, cy - t.ZH * 0.4, t.TW * 0.12, t.ZH * 0.08); } })),
    // someone else's car at pump 4
    ...car(4.4, 9.0, GOODS[Math.floor(r() * GOODS.length)]!, "car"),
  ];
  // the player's own, at pump 1
  if (mine) things.push(...car(4.3, 1.4, mine.col, mine.kind, 0, "pump", "Your car", [5.0, 3.5], undefined, mine.pic ?? "auto"));
  const room: Room = {
    name, kind: "gas_forecourt", w: 14, d: 11.5, wallH: 3,
    floor: ["#5a5e66", "#53575e"], wall: "#e8e4dc", wallLow: "#c0392b", trim: "#e8b23a",
    things,
    staff: [],
    visitors: [{ look: woman, name: "Kay", stops: [[9.8, 7.4], [10.6, 1.4], [9.8, 7.4]], wait: [6, 10] }],
    door: [11.6, 11.5],   // the way out to the road, clear of the cars
    floorArt: (ctx) => {
      // bays painted on the tarmac, oil stains, the road beyond
      for (const y of [1.2, 5.2, 7.2, 9.2]) ft(ctx, 3.6, y, 9.4, y + 0.08, 0.002, "rgba(240,240,230,.5)");
      for (const { x, y, size } of stains) {
        pool(ctx, ...P(x, y), view().TW * size, view().TH * size * 0.7, "9,13,25", 0.48, 0.27);
        disc(ctx, x, y, 0.004, size * 0.35, "rgba(5,16,21,.19)");
        disc(ctx, x + size * 0.5, y, 0.004, size * 0.105, "rgba(8,16,22,.33)");
      }
      for (const y of [3.9, 8]) for (let x = 4.16; x < 8.72; x += 0.39) {
        line(ctx, [P(x, y - 0.05), P(x + 0.11, y - 0.23)], "#efb64b", 2.45);
        line(ctx, [P(x, y + 1.12), P(x + 0.11, y + 0.94)], "#efb64b", 2.45);
      }
      ft(ctx, 0, 10.6, 14, 11.5, 0.001, "#cfcac0");
      pools(ctx, [[5, 3], [8, 3], [5, 7], [8, 7]], "255,250,235");
    },
    walls: (ctx) => {
      // the shop's front: glass, a sign over it, offers in the windows
      wallRect(ctx, "back", 3.0, 0.15, 9.0, 2.1, "rgba(180,220,240,.55)", "#9aa4ae");
      for (let u = 4.5; u < 12; u += 1.5) wallRect(ctx, "back", u, 0.15, 0.06, 2.1, "#9aa4ae");
      wallRect(ctx, "back", 3.0, 2.3, 9.0, 0.6, "#c0392b", "#8a2a1c");
      wallText(ctx, "back", 7.5, 2.6, name.toUpperCase(), 0.34, "#ffffff");
      poster(ctx, "back", 3.4, 0.6, 1.0, 0.8, "#e8b23a", "#222", "COFFEE $3");
      poster(ctx, "back", 6.2, 0.6, 1.0, 0.8, "#2f7fd0", "#fff", "SCRATCH & WIN");
      // the price board on the side wall
      wallRect(ctx, "left", 2.6, 0.4, 2.4, 2.4, "#1a1a1a", "#e8b23a");
      wallText(ctx, "left", 3.8, 2.45, "REGULAR", 0.22, "#e8b23a", "system-ui, sans-serif");
      wallText(ctx, "left", 3.8, 1.55, price !== null ? "$" + price.toFixed(2) : "$-.--", 0.6, "#ff5a4a", "ui-monospace, Menlo, monospace");
      wallText(ctx, "left", 3.8, 0.75, "PER LITRE · CHANGES DAILY", 0.13, "#cfcac0", "system-ui, sans-serif");
      wallRect(ctx, "left", 6.4, 0.2, 4.8, 1.2, "#3a6a3a", "#2a4a2a");   // a hedge along the fence
      wallRect(ctx, "left", 6.4, 1.4, 4.8, 0.05, "#9aa4ae");
    },
  };
  // the canopy over the pumps: a roof on its four posts, the station's red fascia round its edge with a yellow stripe,
  // a light strip under it; drawn half see-through so whoever stands under it still shows (owner: "fix the gas station")
  room.over = (ctx) => {
    const x0 = 3.3, y0 = 3.3, x1 = 9.8, y1 = 9.5, z0 = 4.2, z1 = 4.75;
    ctx.save();
    ctx.globalAlpha = 0.62;
    ft(ctx, x0, y0, x1, y1, z1, "#f2f1ed");                              // the roof
    ctx.globalAlpha = 0.9;
    fy(ctx, y1, x0, x1, z0, z1, "#c0392b"); fx(ctx, x1, y0, y1, z0, z1, "#a83226");   // the fascia, front and side
    fy(ctx, y1 + 0.001, x0, x1, z0 + 0.12, z0 + 0.2, "#e8b23a"); fx(ctx, x1 + 0.001, y0, y1, z0 + 0.12, z0 + 0.2, "#e8b23a");
    ctx.globalAlpha = 1;
    // the name along the front fascia
    const [tx, ty] = P((x0 + x1) / 2, y1, (z0 + z1) / 2 + 0.05);
    ctx.fillStyle = "#ffffff"; ctx.font = `800 ${Math.max(9, Math.round(view().TH * 0.3))}px system-ui, sans-serif`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.save(); ctx.translate(tx, ty); ctx.transform(1, -0.5, 0, 1, 0, 0); ctx.fillText("FUEL", 0, 0); ctx.restore();
    ctx.restore();
  };
  return room;
}

// The rooms there are, by kind of place (the bank's is interior.ts: bankRoom).
const ROOMS: Record<string, (name: string, r: () => number, kind: string) => Room> = {
  food: (n, r, k) => store(n, k, r), shop: (n, r, k) => store(n, k, r), gas: (n, r) => gasStation(n, r),
  garage: (n, r, k) => garage(n, k, r), chop: (n, r, k) => garage(n, k, r), hospital: (n, r) => hospital(n, r), police: (n, r) => police(n, r),
  pawn: (n, r, k) => pawn(n, k, r), black: (n, r, k) => pawn(n, k, r), jobs: (n, r) => jobsOffice(n, r), phone: (n, r) => phoneShop(n, r),
  cars: (n, r, k) => dealer(n, k, r), bikes: (n, r, k) => dealer(n, k, r),
  gym: (n, r, k) => gym(n, k, r), boxing: (n, r, k) => gym(n, k, r), track: (n, r, k) => gym(n, k, r),
  library: (n, r, k) => study(n, k, r), university: (n, r, k) => study(n, k, r), school: (n, r, k) => study(n, k, r),
  social: (n, r) => socialClub(n, r),
};
export const hasRoom = (kind: string): boolean => kind in ROOMS;
export function placeRoom(kind: string, name: string): Room | null {
  const f = ROOMS[kind];
  return f ? f(name, rng(kind + ":" + name), kind) : null;
}

// What people in these rooms say (visit.ts asks them): by role. `then` takes the player to that service.
export const ROOM_LINES: Record<string, Array<{ ask: string; say: string[]; then?: string }>> = {
  Cashier: [
    { ask: "How's business?", say: ["Steady. People always need milk.", "Busy mornings, quiet afternoons.", "Can't complain. Well, I can, but I won't."] },
    { ask: "Anything on offer?", say: ["Two for one on crisps, while they last.", "Check the end of the aisles, that's where the deals are."] },
    { ask: "I'd like to pay.", say: ["Sure, what have you got?"], then: "till" },
  ],
  Clerk: [
    { ask: "Busy today?", say: ["On and off.", "You're the first person I've seen in an hour.", "Too busy to chat, honestly."] },
    { ask: "Any work going?", say: ["Check the board, it changes all day.", "There's always a parcel needs taking somewhere."], then: "errand" },
    { ask: "What do you do here?", say: ["Keep things moving. Paperwork, mostly.", "Whatever the boss says."] },
  ],
  Mechanic: [
    { ask: "What's wrong with that one?", say: ["Gearbox. Again.", "Somebody filled it with the wrong fuel.", "Nothing a hammer can't fix."] },
    { ask: "Need a hand?", say: ["Always. Grab a wrench.", "If you know engines, there's work."], then: "jobs" },
    { ask: "Know any good cars?", say: ["Buy boring. Boring runs forever.", "Anything but the red one. Trust me."] },
  ],
  Fixer: [
    { ask: "What is this place?", say: ["A garage. Obviously.", "You didn't see anything, and I didn't see you."] },
    { ask: "Got any work?", say: ["Bring me a car, then we talk.", "Not for people I don't know."] },
  ],
  Nurse: [
    { ask: "I'm not feeling great.", say: ["Let's have a look at you.", "Come to reception and we'll sort you out."], then: "treat" },
    { ask: "Is it always this busy?", say: ["Every night. Every single night.", "Fridays are worse."] },
    { ask: "Any advice?", say: ["Eat, drink water, don't get into fights.", "Rest when you're tired. Your body keeps score."] },
  ],
  Doctor: [
    { ask: "How bad is it, doc?", say: ["You'll live. Probably.", "Seen worse. Today, even."] },
    { ask: "How do I stay healthy?", say: ["Sleep, food, and stay out of dark alleys.", "Train at a gym. Strong people heal faster."] },
  ],
  Officer: [
    { ask: "Any trouble round here?", say: ["Always some.", "A string of muggings on the high street. Keep your cash in the bank.", "Quiet tonight. Don't jinx it."] },
    { ask: "I need to sort something out.", say: ["Step up to the desk."], then: "pay" },
    { ask: "Are you hiring?", say: ["Fill in a form. Then wait. Then wait some more.", "Not people with a record."] },
  ],
  Pawnbroker: [
    { ask: "What's worth the most here?", say: ["The watches. Don't touch the watches.", "The owl. Sentimental value."] },
    { ask: "Will you buy from me?", say: ["Depends what you've got.", "Show me. I'll make you an offer."], then: "till" },
  ],
  Dealer: [
    { ask: "What have you got?", say: ["Depends who's asking.", "Things you can't buy anywhere else."], then: "look" },
    { ask: "Is this safe?", say: ["Safer than talking too much.", "Nothing's safe. That's why it costs."] },
  ],
  Salesperson: [
    { ask: "What's popular?", say: ["The new one. Everyone wants the new one.", "This one. Great value, great colours."] },
    { ask: "I want to buy.", say: ["Let's get you sorted."] },
    { ask: "Any deals?", say: ["Not today. Maybe tomorrow.", "Buy two? I'm kidding."] },
  ],
  Coach: [
    { ask: "Can you train me?", say: ["That's what I'm here for. Let's work.", "Sign in and pick a session."], then: "train" },
    { ask: "Any tips?", say: ["Little and often beats once in a while.", "Rest days count too.", "Eat, sleep, train, repeat."] },
  ],
  Librarian: [
    { ask: "Can I study here?", say: ["Of course. Quietly.", "Pick a table, any table."], then: "train" },
    { ask: "Anything good to read?", say: ["Everything here is good. That's the point.", "The business shelf is popular lately."] },
  ],
  Teacher: [
    { ask: "Can I join a class?", say: ["Always room for one more.", "Take a seat, we're about to start."], then: "train" },
    { ask: "Is it worth it?", say: ["Knowledge compounds. Like interest.", "Smarter people make better deals."] },
  ],
  Bartender: [
    { ask: "What's good tonight?", say: ["The house special. Don't ask what's in it.", "Whatever's cold."] },
    { ask: "Meet anyone interesting?", say: ["Everyone's interesting after midnight.", "The fella in the corner says he owns half the city."], then: "train" },
  ],
  Customer: [
    { ask: "Hi there.", say: ["Hey.", "Oh, hi!", "Hello."] },
    { ask: "Come here often?", say: ["Too often.", "First time, actually.", "Every week, like clockwork."] },
    { ask: "Got any tips?", say: ["Bank your cash before you walk home.", "Property's the thing. Rent pays while you sleep.", "Train when you can. It adds up."] },
  ],
};

// ---------------------------------------------------------------- furniture for homes (homes.ts; server 080)
// A piece of the catalog (furniture_kinds) at (x, y), turned (r = 1: its width along y). `i`: its place in the
// layout, given to the caller with use "decor" (tapped to move, turn or sell it, in Customize).
const WOOD = "#8a6a4a", DARKWOOD = "#5a4636", FABRIC = ["#5a6f8a", "#8c3a3a", "#4a7a5a", "#c9a46a", "#6a5a8a"];
export function furniturePiece(code: string, x: number, y: number, r: number, i: number, w: number, d: number, tappable: boolean, name = ""): Thing[] {
  const W = r ? d : w, D = r ? w : d;
  const tag = (t: Thing): Thing => (tappable ? { ...t, use: "decor", ref: i, label: name || undefined } : t);
  const seedCol = FABRIC[(Math.floor(x * 7 + y * 13) + i) % FABRIC.length]!;
  const front = (ctx: CanvasRenderingContext2D, a: number, b: number, z0: number, z1: number, col: string): void =>
    (r ? fx(ctx, x + W, y + a, y + b, z0, z1, col) : fy(ctx, y + D, x + a, x + b, z0, z1, col));
  const len = r ? D : W;
  switch (code) {
    case "sofa": return [
      tag({ x, y, w: W, d: D, h: 0.42, top: seedCol, side: shade(seedCol, -0.15), front: shade(seedCol, -0.28) }),
      r ? { x, y, w: 0.22, d: D, h: 0.42, z: 0.42, top: shade(seedCol, 0.08), solid: false } : { x, y, w: W, d: 0.22, h: 0.42, z: 0.42, top: shade(seedCol, 0.08), solid: false },
      ...(r ? [{ x, y, w: W, d: 0.18, h: 0.2, z: 0.42, top: shade(seedCol, 0.05), solid: false }, { x, y: y + D - 0.18, w: W, d: 0.18, h: 0.2, z: 0.42, top: shade(seedCol, 0.05), solid: false }]
            : [{ x, y, w: 0.18, d: D, h: 0.2, z: 0.42, top: shade(seedCol, 0.05), solid: false }, { x: x + W - 0.18, y, w: 0.18, d: D, h: 0.2, z: 0.42, top: shade(seedCol, 0.05), solid: false }]) as Thing[],
    ];
    case "armchair": return [tag({ x, y, w: W, d: D, h: 0.42, top: seedCol, side: shade(seedCol, -0.15), front: shade(seedCol, -0.28) }),
      r ? { x, y, w: 0.2, d: D, h: 0.45, z: 0.42, top: shade(seedCol, 0.08), solid: false } : { x, y, w: W, d: 0.2, h: 0.45, z: 0.42, top: shade(seedCol, 0.08), solid: false }];
    case "coffee_table": return table(x, y, W, D, DARKWOOD, () => 0.5).map((t, k) => (k === 0 ? tag({ ...t, z: 0.4, h: 0.05 }) : { ...t, h: 0.4 }));
    case "dining_table": return table(x, y, W, D, WOOD, () => 0.5).map((t, k) => (k === 0 ? tag(t) : t));
    case "tv": return [tag({ x, y, w: W, d: D, h: 0.5, top: DARKWOOD, side: shade(DARKWOOD, -0.1), front: shade(DARKWOOD, -0.25) }),
      r ? { x: x + 0.1, y: y + 0.05, w: 0.08, d: D - 0.1, h: 0.62, z: 0.5, top: "#1a1c21", solid: false, paint: (ctx) => fx(ctx, x + 0.18, y + 0.1, y + D - 0.1, 0.56, 1.06, "#2a4a6a") }
        : { x: x + 0.05, y: y + 0.1, w: W - 0.1, d: 0.08, h: 0.62, z: 0.5, top: "#1a1c21", solid: false, paint: (ctx) => fy(ctx, y + 0.18, x + 0.1, x + W - 0.1, 0.56, 1.06, "#2a4a6a") }];
    case "rug": return [tag({ x, y, w: W, d: D, h: 0.02, top: seedCol, side: shade(seedCol, -0.2), front: shade(seedCol, -0.3), solid: false,
      paint: (ctx) => { ft(ctx, x + 0.12, y + 0.12, x + W - 0.12, y + D - 0.12, 0.021, shade(seedCol, 0.15)); ft(ctx, x + 0.25, y + 0.25, x + W - 0.25, y + D - 0.25, 0.022, seedCol); } })];
    case "bed": return [...bed(x, y, seedCol).map((t, k) => (k === 0 ? tag(t) : t))].map((t) => (r ? { ...t, x: x + (t.y - y), y: y + (t.x - x), w: t.d, d: t.w } : t));
    case "wardrobe": return [tag({ x, y, w: W, d: D, h: 2.0, top: WOOD, side: shade(WOOD, -0.1), front: shade(WOOD, -0.2),
      paint: (ctx) => { front(ctx, 0.05, len / 2 - 0.02, 0.1, 1.9, shade(WOOD, -0.1)); front(ctx, len / 2 + 0.02, len - 0.05, 0.1, 1.9, shade(WOOD, -0.1)); front(ctx, len / 2 - 0.1, len / 2 - 0.05, 0.9, 1.1, "#c9a84a"); front(ctx, len / 2 + 0.05, len / 2 + 0.1, 0.9, 1.1, "#c9a84a"); } })];
    case "dresser": return [tag({ x, y, w: W, d: D, h: 0.85, top: WOOD, side: shade(WOOD, -0.1), front: shade(WOOD, -0.2),
      paint: (ctx) => { for (let k = 0; k < 3; k++) { front(ctx, 0.06, len - 0.06, 0.08 + k * 0.26, 0.3 + k * 0.26, shade(WOOD, -0.08)); front(ctx, len / 2 - 0.08, len / 2 + 0.08, 0.17 + k * 0.26, 0.21 + k * 0.26, "#c9a84a"); } } })];
    case "chair": return chair(x, y, seedCol, r ? "x" : "y").map((t, k) => (k === 0 ? tag(t) : t));
    case "office_chair": return chair(x, y, "#2b2f36", r ? "x" : "y").map((t, k) => (k === 0 ? tag(t) : t));
    case "fridge": return [tag(fridge(x, y, W, D, r ? "left" : "back", () => 0.3))];
    case "stove": return [tag({ x, y, w: W, d: D, h: 0.9, top: "#2b2f36", side: "#c9ccd0", front: "#b8bec3",
      paint: (ctx) => { for (const [a, b] of [[0.2, 0.2], [0.55, 0.2], [0.2, 0.45], [0.55, 0.45]]) disc(ctx, x + a! * W / 0.8, y + b! * D / 0.65, 0.91, 0.1, "#555"); front(ctx, 0.1, len - 0.1, 0.15, 0.6, "#1e1e1e"); } })];
    case "kitchen": return counter(x, y, W, D, "#e8e4dc", "#3a3e45", undefined, undefined, undefined, undefined, false).map((t, k) => (k === 0 ? tag({ ...t, h: 0.9 }) : { ...t, z: 0.9 }));
    case "bookshelf": return [tag(bookshelf(x, y, W, D, r ? "left" : "back", rng("book" + i + x)))];
    case "desk": return desk(x, y, W, D, WOOD).map((t, k) => (k === 0 ? tag(t) : t));
    case "plant": return [tag(plant(x + W / 2, y + D / 2, i + 3))];
    case "lamp": return [tag({ x, y, w: W, d: D, h: 1.6, top: "#2a2a2a", bare: true,
      paint: (ctx) => { cyl(ctx, x + W / 2, y + D / 2, 0.15, 0, 0.05, "#2a2a2a"); line(ctx, [P(x + W / 2, y + D / 2, 0.05), P(x + W / 2, y + D / 2, 1.4)], "#2a2a2a", 2); cyl(ctx, x + W / 2, y + D / 2, 0.2, 1.35, 1.65, "#f0e0b0"); } })];
    case "treadmill": return treadmill(x, y, "decor", [x + 0.4, y + 2.2]).map((t, k) => (k === 0 ? tag(t) : t));
    case "safe": return [tag({ x, y, w: W, d: D, h: 1.0, top: "#3a3e45", side: "#2b2f36", front: "#22252b",
      paint: (ctx) => { const [sx, sy] = P(x + W / 2, y + D, 0.55); ctx.fillStyle = "#9aa4ae"; ctx.beginPath(); ctx.arc(sx, sy, view().TW * 0.07, 0, Math.PI * 2); ctx.fill(); } })];
    case "pool_table": return [tag({ x, y, w: W, d: D, h: 0.8, top: "#2f7a4a", side: DARKWOOD, front: shade(DARKWOOD, -0.2),
      paint: (ctx) => { ft(ctx, x + 0.12, y + 0.12, x + W - 0.12, y + D - 0.12, 0.81, "#3a9a5a"); for (const [a, b] of [[0.3, 0.4], [0.5, 0.6], [0.7, 0.45]]) disc(ctx, x + a! * W, y + b! * D, 0.83, 0.05, ["#e8e4dc", "#c0392b", "#f1c40f"][Math.round(a! * 10) % 3]!); } })];
    case "counter": return counter(x, y, W, D, "#4a6b8a", "#e8e4d8").map((t, k) => (k === 0 ? tag(t) : t));
    case "shelves": return [tag(shelves(x, y, W, D, 1.8, r ? "left" : "back", rng("sh" + i + x)))];
    case "crates": return crates(x, y, rng("cr" + i), 3).map((t, k) => (k === 0 ? tag(t) : t));
  }
  return [tag({ x, y, w: W, d: D, h: 0.6, top: WOOD })];
}
export { lamps as roomLamps, plant as roomPlant };
