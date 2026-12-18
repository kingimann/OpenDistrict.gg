import { pool, wallShade } from "./sceneDepth.js";
// Detailed street pieces for the walk (walkgame.ts), drawn from shapes in the same 2.5D projection as the rooms
// (interior.ts: P): vehicles with shaped bodies (bonnet, windscreen, boot), wheels, lights and doors; dogs, cats and
// pigeons that move; trees of three kinds; lamp posts by neighbourhood with their light; street-name plates, stop
// and one-way signs; traffic lights. No pictures: everything is drawn here.
import { P, poly, shade, line, disc, cyl, leaves, fpx } from "./interior.js";
import type { Sprites } from "./kian.js";

export interface Art { ctx: CanvasRenderingContext2D; TW: number; TH: number; ZH: number; night: boolean; dusk: boolean; now: number }
type Pt = [number, number];

// A box whose top may be smaller than its bottom (a windscreen's slope), each face its own colour. The faces that look
// away from the viewer go first.
export interface Faces { top: string; px: string; py: string; nx?: string; ny?: string }
export function prism(a: Art, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number,
  inX0: number, inX1: number, inY: number, f: Faces): void {
  const c = a.ctx;
  const A = P(x0, y0, z0), B = P(x1, y0, z0), C = P(x1, y1, z0), D = P(x0, y1, z0);
  const ta = P(x0 + inX0, y0 + inY, z1), tb = P(x1 - inX1, y0 + inY, z1), tc = P(x1 - inX1, y1 - inY, z1), td = P(x0 + inX0, y1 - inY, z1);
  const face = (pts: Pt[], col: string): void => { poly(c, pts); c.fillStyle = col; c.fill(); };
  face([A, B, tb, ta], f.ny ?? shade(f.top, -0.3));
  face([A, D, td, ta], f.nx ?? shade(f.top, -0.25));
  face([B, C, tc, tb], f.px);
  wallShade(c, C, tc, B, true);
  face([D, C, tc, td], f.py);
  wallShade(c, C, tc, D);
  face([ta, tb, tc, td], f.top);
  const sheen = c.createLinearGradient(...td, ...tb);
  sheen.addColorStop(0, "#fff1bd40"); sheen.addColorStop(1, "#06152f30");
  c.fillStyle = sheen; c.fill();
  line(c, [td, tc, tb], "rgba(255,243,215,.58)", Math.min(1.5, a.TW * 0.01));
  c.strokeStyle = "rgba(0,0,0,.18)"; c.lineWidth = 0.8;
  poly(c, [D, C, tc, td]); c.stroke();
}

// ---------------------------------------------------------------- vehicles

export type VehicleKind = "car" | "taxi" | "van" | "bus" | "bike" | "moto";
// A vehicle along the street (x), its nose toward `dir`; y is its near-kerb side, 0.85 wide.
// someone riding: the character's upper body on the saddle (cut at the hips from their picture), legs pedalling round
// the crank, hands on the bars
function riding(a: Art, s: Sprites, side: number, sx: number, sy: number, crank: [number, number], bars: [number, number], phase: number, moto: boolean): void {
  const c = a.ctx;
  const img = s.still[side]!;
  const h = a.ZH * 1.95 * 0.85, w = h * s.w / s.h, cut = 0.56;   // the picture's top 56%: head, body and arms
  // the legs first (behind the body): thigh to knee to foot on the pedal, the far leg darker
  const pr = moto ? 0 : a.TW * 0.07;
  for (const k of [1, 0]) {
    const ang = phase * 7 + k * Math.PI;
    const foot: [number, number] = moto ? [crank[0] + (side ? -1 : 1) * a.TW * 0.05 * (k ? 1 : -0.4), crank[1]] : [crank[0] + Math.cos(ang) * pr, crank[1] + Math.sin(ang) * pr];
    const hip: [number, number] = [sx, sy];
    const mx = (hip[0] + foot[0]) / 2 + (side ? -1 : 1) * a.TW * 0.09, my = (hip[1] + foot[1]) / 2 - a.TH * 0.15;
    c.strokeStyle = k ? "#1f2533" : "#2b3346"; c.lineWidth = Math.max(3, a.TW * 0.07); c.lineCap = "round"; c.lineJoin = "round";
    c.beginPath(); c.moveTo(...hip); c.lineTo(mx, my); c.lineTo(...foot); c.stroke();
    c.fillStyle = "#f2f2f0"; c.beginPath(); c.ellipse(foot[0] + (side ? -1 : 1) * 2, foot[1], a.TW * 0.05, a.TW * 0.025, 0, 0, Math.PI * 2); c.fill();
  }
  // the body, leaning a little toward the bars
  c.save(); c.translate(sx, sy); c.rotate((side ? -1 : 1) * 0.12);
  c.drawImage(img, 0, 0, img.width, img.height * cut, -w / 2, -h * cut, w, h * cut);
  c.restore();
  // arms to the handlebars
  const sh: [number, number] = [sx + (side ? -1 : 1) * w * 0.12, sy - h * cut * 0.72];
  c.strokeStyle = "#e6b991"; c.lineWidth = Math.max(2, a.TW * 0.04);
  c.beginPath(); c.moveTo(...sh); c.lineTo(...bars); c.stroke();
}

export function vehicle(a: Art, x: number, y: number, dir: number, kind: VehicleKind, col: string, moving: boolean,
  rider?: { s: Sprites | null; phase: number }): void {
  const c = a.ctx;
  if (kind === "bike" || kind === "moto") {
    const [bx, by] = P(x, y + 0.45, 0);
    const r = a.TW * (kind === "moto" ? 0.15 : 0.13);
    for (const k of [-1, 1]) {
      c.strokeStyle = "#1a1a1c"; c.lineWidth = kind === "moto" ? 3.5 : 2;
      c.beginPath(); c.arc(bx + k * a.TW * 0.24, by - r, r, 0, Math.PI * 2); c.stroke();
      c.fillStyle = "#9aa0a6"; c.beginPath(); c.arc(bx + k * a.TW * 0.24, by - r, 2, 0, Math.PI * 2); c.fill();
    }
    const f = dir > 0 ? 1 : -1;
    const seat: [number, number] = [bx - f * a.TW * 0.06, by - r * (kind === "moto" ? 2.2 : 2.5)];
    const bars: [number, number] = [bx + f * a.TW * 0.2, by - r * (kind === "moto" ? 2.6 : 2.7)];
    const crank: [number, number] = [bx, by - r * 0.9];
    if (kind === "moto") {
      c.fillStyle = col; c.beginPath(); c.ellipse(bx, by - r * 1.6, a.TW * 0.22, a.TH * 0.18, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = shade(col, -0.3); c.beginPath(); c.ellipse(bx + f * a.TW * 0.08, by - r * 1.95, a.TW * 0.11, a.TH * 0.1, 0, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#222"; c.fillRect(seat[0] - a.TW * 0.1, seat[1] - 2, a.TW * 0.16, 4);
      line(c, [[bx + f * a.TW * 0.24, by - r], [bars[0], bars[1]]], "#3a3a3c", 2.5);
    } else {
      // the frame: back wheel to crank to front fork, the seat post and saddle, the bars
      line(c, [[bx - f * a.TW * 0.24, by - r], crank, [bx + f * a.TW * 0.12, by - r * 2.3], [bx + f * a.TW * 0.24, by - r]], col, 2.2);
      line(c, [crank, [seat[0], seat[1] + 2]], col, 2.2);
      line(c, [[bx - f * a.TW * 0.24, by - r], [seat[0], seat[1] + 3]], col, 1.6);
      line(c, [[bx + f * a.TW * 0.12, by - r * 2.3], bars], "#3a3a3c", 2);
      c.fillStyle = "#1a1a1c"; c.fillRect(seat[0] - 5, seat[1] - 1.5, 10, 3);
      c.fillStyle = "#555"; c.beginPath(); c.arc(crank[0], crank[1], 2.5, 0, Math.PI * 2); c.fill();
    }
    if (rider?.s) riding(a, rider.s, dir > 0 ? 0 : 1, seat[0], seat[1], crank, bars, rider.phase, kind === "moto");
    if (a.night && moving) { c.fillStyle = "rgba(255,245,200,.95)"; c.beginPath(); c.arc(bx + dir * a.TW * 0.3, by - r * 2, 2.2, 0, Math.PI * 2); c.fill(); }
    return;
  }
  const len = kind === "bus" ? 3.4 : kind === "van" ? 2.1 : 1.75;
  const x0 = x - len / 2, x1 = x + len / 2, y0 = y, y1 = y + 0.85, base = 0.16;
  const glass = a.night ? "#2a3446" : "#8fb4cc", glassLit = "#f0e0a8";
  const body = { top: shade(col, 0.08), px: shade(col, -0.22), py: shade(col, -0.08), nx: shade(col, -0.3), ny: shade(col, -0.35) };
  // the wheels' shadow and the wheels behind first (the far side)
  c.fillStyle = "rgba(0,0,0,.28)";
  poly(c, [P(x0 + 0.05, y0 + 0.05, 0), P(x1 + 0.08, y0 + 0.05, 0), P(x1 + 0.08, y1 + 0.12, 0), P(x0 + 0.05, y1 + 0.12, 0)]); c.fill();
  if (kind === "bus") {
    prism(a, x0, x1, y0, y1, base, 1.45, 0.02, 0.02, 0.02, body);
    // a row of windows, the door, the route sign at the front, a stripe
    const wz0 = 0.72, wz1 = 1.25;
    for (let k = 0; k < 6; k++) {
      const wx = x0 + 0.25 + k * (len - 0.5) / 6;
      poly(c, [P(wx, y1, wz0), P(wx + (len - 0.5) / 6 - 0.06, y1, wz0), P(wx + (len - 0.5) / 6 - 0.06, y1, wz1), P(wx, y1, wz1)]);
      c.fillStyle = a.night ? glassLit : glass; c.fill();
    }
    const dx = dir > 0 ? x1 - 0.55 : x0 + 0.2;
    poly(c, [P(dx, y1, base + 0.05), P(dx + 0.35, y1, base + 0.05), P(dx + 0.35, y1, 1.2), P(dx, y1, 1.2)]); c.fillStyle = shade(glass, -0.2); c.fill();
    poly(c, [P(x0, y1, 0.5), P(x1, y1, 0.5), P(x1, y1, 0.6), P(x0, y1, 0.6)]); c.fillStyle = "#f2ede0"; c.fill();
    const [sx0, sy0] = P(x1, y0 + 0.42, 1.32);
    if (dir > 0) { c.fillStyle = "#1a1a1a"; c.fillRect(sx0 - 9, sy0 - 5, 18, 9); c.fillStyle = "#ffb43a"; c.font = `700 ${fpx(Math.max(7, a.TH * 0.22))}px monospace`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("42", sx0, sy0); }
  } else if (kind === "van") {
    const cab = dir > 0 ? [x1 - 0.55, x1] : [x0, x0 + 0.55];
    const box = dir > 0 ? [x0, x1 - 0.55] : [x0 + 0.55, x1];
    prism(a, box[0]!, box[1]!, y0, y1, base, 1.05, 0.02, 0.02, 0.02, body);
    prism(a, cab[0]!, cab[1]!, y0, y1, base, 0.82, dir > 0 ? 0 : 0.18, dir > 0 ? 0.18 : 0, 0.04, { ...body, py: glass, px: dir > 0 ? glass : body.px });
    // the sliding door's line and a company stripe
    line(c, [P(box[0]! + (box[1]! - box[0]!) * 0.55, y1, base + 0.05), P(box[0]! + (box[1]! - box[0]!) * 0.55, y1, 0.95)], "rgba(0,0,0,.35)", 1);
    poly(c, [P(box[0]! + 0.1, y1, 0.55), P(box[1]! - 0.1, y1, 0.55), P(box[1]! - 0.1, y1, 0.68), P(box[0]! + 0.1, y1, 0.68)]); c.fillStyle = shade(col, 0.35); c.fill();
  } else {
    // a car: the body, then the cabin with its windscreen sloping toward the front and the back window to the rear
    prism(a, x0, x1, y0, y1, base, 0.5, 0.06, 0.06, 0.04, body);
    const ca = dir > 0 ? x0 + 0.3 : x0 + 0.42, cb = dir > 0 ? x1 - 0.42 : x1 - 0.3;
    prism(a, ca, cb, y0 + 0.06, y1 - 0.06, 0.5, 0.86, dir > 0 ? 0.12 : 0.22, dir > 0 ? 0.22 : 0.12, 0.06,
      { top: shade(col, 0.12), px: glass, py: glass, nx: glass, ny: glass });
    // the pillar between the windows, a door line, the mirror, the handle
    const mid = (ca + cb) / 2;
    line(c, [P(mid, y1 - 0.06, 0.5), P(mid, y1 - 0.12, 0.86)], shade(col, -0.2), 2);
    line(c, [P(mid, y1, base + 0.06), P(mid, y1, 0.48)], "rgba(0,0,0,.3)", 1);
    const [mx, my] = P(dir > 0 ? cb : ca, y1 + 0.06, 0.55);
    c.fillStyle = shade(col, -0.25); c.fillRect(mx - 3, my - 2, 6, 4);
    const [hx, hy] = P(mid - dir * 0.2, y1, 0.4);
    c.fillStyle = "rgba(0,0,0,.4)"; c.fillRect(hx - 3, hy - 1, 6, 2);
    if (kind === "taxi") {
      prism(a, x - 0.18, x + 0.18, y0 + 0.3, y0 + 0.55, 0.86, 1.0, 0, 0, 0, { top: "#fff7d0", px: "#f2e6a0", py: "#fff3b8" });
      const [tx, ty] = P(x, y0 + 0.55, 0.93);
      c.fillStyle = "#2a2420"; c.font = `800 ${fpx(Math.max(6, a.TH * 0.18))}px system-ui`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("TAXI", tx, ty);
      // a checker stripe along the side
      for (let k = 0; k < 8; k++) {
        const sx0 = x0 + 0.2 + k * (len - 0.4) / 8;
        poly(c, [P(sx0, y1, 0.3), P(sx0 + (len - 0.4) / 16, y1, 0.3), P(sx0 + (len - 0.4) / 16, y1, 0.37), P(sx0, y1, 0.37)]); c.fillStyle = "#1a1a1a"; c.fill();
      }
    }
  }
  // bumpers, wheels with hubs, the lights front (white) or back (red), whichever end shows (the +x end)
  poly(c, [P(x1, y0 + 0.05, base), P(x1, y1 - 0.05, base), P(x1, y1 - 0.05, base + 0.1), P(x1, y0 + 0.05, base + 0.1)]); c.fillStyle = "#2a2a2c"; c.fill();
  for (const k of kind === "bus" ? [0.18, 0.78] : [0.22, 0.78]) {
    const [wx, wy] = P(x0 + k * len, y1, base);
    // (a car drawn squashed to its true height, rooms.ts and walkgame.ts, has wheels in proportion)
    const squash = Math.sqrt(Math.min(1, (a.ZH / a.TH) / (34 / 32)));
    const rx = a.TW * (kind === "bus" ? 0.13 : 0.11) * squash, ry = a.TH * 0.2 * squash;
    c.fillStyle = "#121214"; c.beginPath(); c.ellipse(wx, wy, rx, ry, 0, 0, Math.PI * 2); c.fill();
    const hub = c.createLinearGradient(wx - rx * 0.26, wy - ry * 0.43, wx + rx * 0.26, wy + ry * 0.43);
    hub.addColorStop(0, "#f4eeee"); hub.addColorStop(0.5, "#9bacbc"); hub.addColorStop(1, "#566573");
    c.fillStyle = hub; c.beginPath(); c.ellipse(wx, wy, rx * 0.54, ry * 0.54, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#2c3845"; c.beginPath(); c.ellipse(wx, wy, rx * 0.2, ry * 0.2, 0, 0, Math.PI * 2); c.fill();
  }
  const lz = kind === "bus" ? 0.4 : 0.36;
  for (const ly of [y0 + 0.16, y1 - 0.16]) {
    const [lx, lyy] = P(x1, ly, lz);
    const front = dir > 0;
    if (a.night || a.dusk) pool(c, lx, lyy, a.TW * 0.15, a.TW * 0.15, front ? "255,227,157" : "242,73,54", 0.55);
    c.fillStyle = front ? (a.night || a.dusk || moving ? "#fff6d0" : "#e8e4d8") : (a.night ? "#ff4a3a" : "#c0392b");
    c.beginPath(); c.ellipse(lx, lyy, 3, 2.2, 0, 0, Math.PI * 2); c.fill();
  }
  // (the headlights' beams are drawn with the ground, before anything stands on it: see beam())
}

// A vehicle's headlight beams on the road: a fan on the floor from its front (x, y centre, facing dir along x), length
// m long, fading out; drawn with the ground so cars and people pass over it.
export function beam(a: Art, x: number, y: number, dir: number, m: number, halfWidth: number): void {
  const c = a.ctx;
  const p0 = P(x, y - halfWidth * 0.7, 0.01), p1 = P(x, y + halfWidth * 0.7, 0.01);
  const p2 = P(x + dir * m, y + halfWidth * 1.8, 0.01), p3 = P(x + dir * m, y - halfWidth * 1.8, 0.01);
  const [fx, fy] = P(x, y, 0), [tx, ty] = P(x + dir * m, y, 0);
  const g = c.createLinearGradient(fx, fy, tx, ty);
  g.addColorStop(0, "rgba(255,240,190,.42)"); g.addColorStop(0.6, "rgba(255,240,190,.12)"); g.addColorStop(1, "rgba(255,240,190,0)");
  c.save(); c.globalCompositeOperation = "lighter";
  poly(c, [p0, p1, p2, p3]); c.fillStyle = g; c.fill();
  c.restore();
}

// ---------------------------------------------------------------- animals (side on, facing +1 right / -1 left)

export function dog(a: Art, x: number, y: number, col: string, walking: boolean, phase: number, facing: number, scale = 1): void {
  const c = a.ctx;
  const [px, py] = P(x, y, 0);
  const s = a.TW / 64 * scale;
  c.save(); c.translate(px, py); c.scale(facing * s, s);
  c.fillStyle = "rgba(0,0,0,.25)"; c.beginPath(); c.ellipse(0, 0, 16, 5, 0, 0, Math.PI * 2); c.fill();
  const dark = shade(col, -0.3);
  // legs (far pair darker), swinging when walking
  const sw = walking ? Math.sin(phase * 9) * 5 : 0;
  for (const [lx, k, cc] of [[-8, 1, dark], [7, -1, dark], [-10, -1, col], [9, 1, col]] as Array<[number, number, string]>) {
    c.strokeStyle = cc; c.lineWidth = 3.2; c.lineCap = "round";
    c.beginPath(); c.moveTo(lx, -13); c.lineTo(lx + sw * k * 0.6, -1); c.stroke();
  }
  // the tail, wagging
  const wag = Math.sin(phase * 14) * 6;
  c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(-13, -16); c.quadraticCurveTo(-20, -22, -19 + wag * 0.3, -29 + Math.abs(wag) * 0.4); c.stroke();
  // body and chest
  c.fillStyle = col; c.beginPath(); c.ellipse(-1, -16, 14, 7, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = shade(col, 0.25); c.beginPath(); c.ellipse(4, -13, 7, 4.5, 0, 0, Math.PI * 2); c.fill();
  // neck, head, snout, nose, ear, eye, collar
  c.fillStyle = col; c.beginPath(); c.ellipse(10, -22, 5, 7, 0.4, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.ellipse(14, -28, 6.5, 5.5, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = shade(col, 0.15); c.beginPath(); c.ellipse(20, -26.5, 4.5, 3, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#1a1412"; c.beginPath(); c.arc(24, -27, 1.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = dark; c.beginPath(); c.ellipse(11, -27, 3, 6, -0.3, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#fff"; c.beginPath(); c.arc(16, -30, 1.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#1a1412"; c.beginPath(); c.arc(16.4, -30, 0.9, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#c0392b"; c.lineWidth = 2.2; c.beginPath(); c.moveTo(7, -23); c.lineTo(12, -19); c.stroke();
  c.fillStyle = "#e8c040"; c.beginPath(); c.arc(10, -20, 1.4, 0, Math.PI * 2); c.fill();
  c.restore();
}
// where a walked dog's collar is (for the lead)
export function dogCollar(a: Art, x: number, y: number, facing: number, scale = 1): Pt {
  const [px, py] = P(x, y, 0);
  const s = a.TW / 64 * scale;
  return [px + facing * 10 * s, py - 21 * s];
}

export function cat(a: Art, x: number, y: number, z: number, col: string, phase: number, facing: number): void {
  const c = a.ctx;
  const [px, py] = P(x, y, z);
  const s = a.TW / 64;
  c.save(); c.translate(px, py); c.scale(facing * s, s);
  c.fillStyle = "rgba(0,0,0,.2)"; c.beginPath(); c.ellipse(0, 0, 9, 3, 0, 0, Math.PI * 2); c.fill();
  const sway = Math.sin(phase * 1.5) * 4;
  c.strokeStyle = col; c.lineWidth = 2.6; c.lineCap = "round";
  c.beginPath(); c.moveTo(-6, -3); c.quadraticCurveTo(-15, -4, -13 + sway, -14); c.stroke();
  c.fillStyle = col; c.beginPath(); c.ellipse(0, -8, 7, 8, 0, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.arc(2, -19, 5.5, 0, Math.PI * 2); c.fill();
  for (const ex of [-2, 5]) { c.beginPath(); c.moveTo(ex - 2.5, -22); c.lineTo(ex, -28); c.lineTo(ex + 2.5, -22); c.fill(); }
  c.fillStyle = a.night ? "#c8f060" : "#e0c040";
  for (const ex of [0, 4.5]) { c.beginPath(); c.ellipse(ex, -19.5, 1.2, a.night ? 1.4 : 1, 0, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = "#f0a0a0"; c.beginPath(); c.arc(2.5, -17, 0.9, 0, Math.PI * 2); c.fill();
  c.restore();
}

export function pigeon(a: Art, x: number, y: number, z: number, flap: number, facing: number, pecking: boolean): void {
  const c = a.ctx;
  const [px, py] = P(x, y, z);
  const s = a.TW / 64;
  c.save(); c.translate(px, py); c.scale(facing * s, s);
  if (z < 0.05) { c.fillStyle = "rgba(0,0,0,.2)"; c.beginPath(); c.ellipse(0, 0, 5, 1.6, 0, 0, Math.PI * 2); c.fill(); }
  c.fillStyle = "#8a8f98"; c.beginPath(); c.ellipse(0, -5, 6, 3.6, -0.15, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#6a7078"; c.beginPath(); c.moveTo(-5, -5); c.lineTo(-10, -4); c.lineTo(-5, -3); c.fill();
  const hy = pecking ? -3 : -9;
  c.fillStyle = "#5a7a6a"; c.beginPath(); c.ellipse(4, hy + 2, 2.5, 3, 0, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#6a6f78"; c.beginPath(); c.arc(5.5, hy, 2.6, 0, Math.PI * 2); c.fill();
  c.fillStyle = "#e0a070"; c.beginPath(); c.moveTo(7.8, hy); c.lineTo(10, hy + 0.8); c.lineTo(7.8, hy + 1.2); c.fill();
  c.fillStyle = "#e05030"; c.beginPath(); c.arc(6.2, hy - 0.6, 0.6, 0, Math.PI * 2); c.fill();
  if (flap) {   // wings up and down
    const up = Math.sin(flap * 30) * 7;
    c.fillStyle = "#9aa0a8";
    c.beginPath(); c.moveTo(-2, -6); c.lineTo(-6, -6 - 6 - up); c.lineTo(3, -6); c.fill();
  } else {
    c.fillStyle = "#7a8088"; c.beginPath(); c.ellipse(-1, -5, 4, 2.2, -0.2, 0, Math.PI * 2); c.fill();
    c.strokeStyle = "#c06050"; c.lineWidth = 1; c.beginPath(); c.moveTo(0, -2); c.lineTo(0, 0); c.moveTo(2, -2); c.lineTo(2, 0); c.stroke();
  }
  c.restore();
}

// ---------------------------------------------------------------- trees, lamps, signs, lights

export type TreeKind = "round" | "pine" | "blossom";
export function tree(a: Art, x: number, y: number, kind: TreeKind, seed: number, tint: string): void {
  const c = a.ctx;
  // an iron grate round the foot, then the trunk with a shaded side and two branches into the crown
  const [gx, gy] = P(x, y, 0.01);
  c.fillStyle = "#3a3632"; c.beginPath(); c.ellipse(gx, gy, a.TW * 0.3, a.TH * 0.3, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "#5a5650"; c.lineWidth = 1;
  for (let k = -2; k <= 2; k++) { c.beginPath(); c.moveTo(gx + k * a.TW * 0.1, gy - a.TH * 0.24); c.lineTo(gx + k * a.TW * 0.1, gy + a.TH * 0.24); c.stroke(); }
  const h = kind === "pine" ? 0.9 : 1.25;
  cyl(c, x, y, 0.07, 0, h, "#6b4a30");
  if (kind !== "pine") {
    line(c, [P(x, y, h * 0.8), P(x + 0.25, y - 0.1, h + 0.3)], "#5a3c26", 2.5);
    line(c, [P(x, y, h * 0.85), P(x - 0.22, y + 0.1, h + 0.25)], "#5a3c26", 2);
  }
  if (kind === "pine") {
    for (let k = 0; k < 4; k++) {
      const z = 0.6 + k * 0.45, w = 0.62 - k * 0.13;
      const [bx, by] = P(x, y, z), [tx, ty] = P(x, y, z + 0.75);
      c.fillStyle = shade("#2f6b45", -0.1 + k * 0.06);
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(bx + a.TW * w, by); c.quadraticCurveTo(bx, by + a.TH * w * 0.6, bx - a.TW * w, by); c.closePath(); c.fill();
      c.fillStyle = "rgba(255,255,255,.08)"; c.beginPath(); c.moveTo(tx, ty); c.lineTo(bx - a.TW * w * 0.2, by); c.lineTo(bx - a.TW * w, by); c.closePath(); c.fill();
    }
    return;
  }
  // a crown in layers: dark underneath, the colour, lighter on top where the light falls
  const col = kind === "blossom" ? "#5f9a4e" : tint;
  leaves(c, x, y, h + 0.35, 0.78, shade(col, -0.25), seed);
  leaves(c, x - 0.05, y + 0.05, h + 0.6, 0.7, col, seed + 3);
  leaves(c, x - 0.1, y + 0.1, h + 0.85, 0.48, shade(col, 0.18), seed + 7);
  if (kind === "blossom") {
    let s = seed * 7 + 1;
    const rnd = (): number => ((s = (s * 9301 + 49297) % 233280) / 233280);
    const [cx, cy] = P(x, y, h + 0.65);
    for (let k = 0; k < 26; k++) {
      c.fillStyle = rnd() < 0.5 ? "#f4b8cc" : "#fbd8e4";
      c.beginPath(); c.arc(cx + (rnd() - 0.5) * a.TW * 1.2, cy + (rnd() - 0.6) * a.TH * 1.8, 1.6 + rnd() * 1.4, 0, Math.PI * 2); c.fill();
    }
  }
}

export type LampKind = "modern" | "classic" | "simple";
// `reach`: where the lamp's arm reaches across the street (y; toward the road from the kerb)
export function lamp(a: Art, x: number, y: number, kind: LampKind, reach = -0.45): void {
  const c = a.ctx, lit = a.night || a.dusk;
  if (kind === "classic") {
    // a black cast-iron post, a lantern with glass sides and a finial
    cyl(c, x, y, 0.09, 0, 0.25, "#1e2024");
    cyl(c, x, y, 0.04, 0.25, 1.95, "#26292e");
    const [lx, ly] = P(x, y, 2.0);
    c.fillStyle = "#1e2024"; c.beginPath(); c.moveTo(lx - 7, ly + 2); c.lineTo(lx + 7, ly + 2); c.lineTo(lx + 5, ly - 12); c.lineTo(lx - 5, ly - 12); c.fill();
    c.fillStyle = lit ? "#ffe4a0" : "#d8dde2"; c.fillRect(lx - 4, ly - 10, 8, 10);
    c.fillStyle = "#1e2024"; c.beginPath(); c.moveTo(lx - 7, ly - 12); c.lineTo(lx, ly - 18); c.lineTo(lx + 7, ly - 12); c.fill();
    if (lit) glow(a, lx, ly - 5, 0.8);
    return;
  }
  const h = kind === "modern" ? 2.6 : 2.2;
  cyl(c, x, y, 0.05, 0, h, kind === "modern" ? "#7a8088" : "#2b2e33");
  line(c, [P(x, y, h), P(x, y + reach, h + 0.08)], kind === "modern" ? "#7a8088" : "#2b2e33", 2.5);
  const [lx, ly] = P(x, y + reach, h + 0.02);
  if (kind === "modern") { c.fillStyle = "#5a6068"; c.fillRect(lx - 9, ly - 3, 18, 4); c.fillStyle = lit ? "#fff2c8" : "#e8ecef"; c.fillRect(lx - 7, ly + 1, 14, 2); }
  else { c.fillStyle = lit ? "#ffe6a8" : "#e8e8e0"; c.beginPath(); c.ellipse(lx, ly, a.TW * 0.09, a.TH * 0.07, 0, 0, Math.PI * 2); c.fill(); }
  if (lit) {
    pool(c, lx, ly + 2, a.TW * 0.43, a.TW * 0.055, "255,238,174", 0.65);
    glow(a, lx, ly + 2, 0.9);
  }
}
function glow(a: Art, x: number, y: number, k: number): void {
  const c = a.ctx;
  const g = c.createRadialGradient(x, y, 0, x, y, a.TW * 0.7 * k);
  g.addColorStop(0, "rgba(255,226,150,.65)"); g.addColorStop(1, "rgba(255,226,150,0)");
  c.fillStyle = g; c.beginPath(); c.arc(x, y, a.TW * 0.7 * k, 0, Math.PI * 2); c.fill();
}
// the pool of light a lamp throws on the pavement (drawn with the ground)
// (a circle squashed onto the floor: a radial gradient in a scaled frame, so it fades evenly to its rim)
export function lampPool(a: Art, x: number, y: number, reach = -0.3): void {
  const c = a.ctx;
  const [px, py] = P(x, y + reach, 0), r = a.TW * 1.4;
  c.save();
  c.globalCompositeOperation = "lighter";
  c.translate(px, py); c.scale(1, a.TH / a.TW);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, "rgba(255,215,140,.28)"); g.addColorStop(0.5, "rgba(255,215,140,.12)"); g.addColorStop(1, "rgba(255,215,140,0)");
  c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
  c.restore();
}

// a street-name plate on a post, the name along the street
export function nameSign(a: Art, x: number, y: number, name: string): void {
  const c = a.ctx;
  cyl(c, x, y, 0.03, 0, 2.0, "#3a3d42");
  const w = Math.min(1.6, 0.25 + name.length * 0.09);
  const p0 = P(x - w / 2, y, 1.75), p1 = P(x + w / 2, y, 1.75), p2 = P(x + w / 2, y, 2.05), p3 = P(x - w / 2, y, 2.05);
  poly(c, [p0, p1, p2, p3]); c.fillStyle = "#1f5f3a"; c.fill(); c.strokeStyle = "#e8efe8"; c.lineWidth = 1.2; c.stroke();
  const [nx, ny] = P(x, y, 1.9);
  c.save(); c.translate(nx, ny); c.transform(1, 0.5, 0, 1, 0, 0);
  c.fillStyle = "#fff"; c.font = `700 ${fpx(Math.max(7, a.TH * 0.24))}px system-ui, sans-serif`; c.textAlign = "center"; c.textBaseline = "middle";
  c.fillText(name, 0, 0); c.restore();
}
export function stopSign(a: Art, x: number, y: number): void {
  const c = a.ctx;
  cyl(c, x, y, 0.025, 0, 1.6, "#8a9096");
  const [sx, sy] = P(x, y, 1.75), r = a.TW * 0.16;
  c.fillStyle = "#c0392b"; c.beginPath();
  for (let k = 0; k < 8; k++) { const t = Math.PI / 8 + k * Math.PI / 4; c.lineTo(sx + Math.cos(t) * r, sy + Math.sin(t) * r); }
  c.closePath(); c.fill(); c.strokeStyle = "#fff"; c.lineWidth = 1.2; c.stroke();
  c.fillStyle = "#fff"; c.font = `800 ${fpx(Math.max(6, r * 0.55))}px system-ui`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("STOP", sx, sy);
}
export function oneWay(a: Art, x: number, y: number, dir: number): void {
  const c = a.ctx;
  cyl(c, x, y, 0.025, 0, 1.7, "#8a9096");
  const p0 = P(x - 0.32, y, 1.6), p1 = P(x + 0.32, y, 1.6), p2 = P(x + 0.32, y, 1.85), p3 = P(x - 0.32, y, 1.85);
  poly(c, [p0, p1, p2, p3]); c.fillStyle = "#1f4fa0"; c.fill();
  const a0 = P(x - dir * 0.22, y, 1.725), a1 = P(x + dir * 0.18, y, 1.725);
  line(c, [a0, a1], "#fff", 2.5);
  const tip = P(x + dir * 0.24, y, 1.725), w1 = P(x + dir * 0.12, y, 1.79), w2 = P(x + dir * 0.12, y, 1.66);
  c.fillStyle = "#fff"; c.beginPath(); c.moveTo(...tip); c.lineTo(...w1); c.lineTo(...w2); c.fill();
}
// a traffic light: "red", "amber" or "green" for the road
export function trafficLight(a: Art, x: number, y: number, state: "red" | "amber" | "green"): void {
  const c = a.ctx;
  cyl(c, x, y, 0.04, 0, 2.3, "#2b2e33");
  const [bx, by] = P(x, y, 2.3);
  const w = a.TW * 0.12, h = a.TH * 0.75;
  c.fillStyle = "#1a1c20"; c.beginPath(); c.roundRect(bx - w, by - h, w * 2, h * 1.05, 3); c.fill();
  const cols: Array<[string, string]> = [["red", "#ff3b2f"], ["amber", "#ffb020"], ["green", "#3ad06a"]];
  cols.forEach(([k, col], i) => {
    const cy = by - h + h * (0.2 + i * 0.32);
    const on = k === state;
    c.fillStyle = on ? col : "#3a3c40"; c.beginPath(); c.arc(bx, cy, w * 0.62, 0, Math.PI * 2); c.fill();
    if (on) { const g = c.createRadialGradient(bx, cy, 0, bx, cy, w * 2.4); g.addColorStop(0, col + "aa"); g.addColorStop(1, col + "00"); c.fillStyle = g; c.beginPath(); c.arc(bx, cy, w * 2.4, 0, Math.PI * 2); c.fill(); }
  });
}
// a lit shop sign at night: the name with a glow in the awning's colour
export function neon(a: Art, x: number, y: number, text: string, col: string): void {
  const c = a.ctx;
  const [nx, ny] = P(x, y, 1.32);
  c.save(); c.translate(nx, ny); c.transform(1, 0.5, 0, 1, 0, 0);
  c.font = `700 ${fpx(Math.max(8, a.TH * 0.28))}px Georgia, serif`; c.textAlign = "center"; c.textBaseline = "middle";
  c.shadowColor = col; c.shadowBlur = 10; c.fillStyle = shade(col, 0.6); c.fillText(text, 0, 0);
  c.shadowBlur = 0; c.restore();
}
export { disc };
