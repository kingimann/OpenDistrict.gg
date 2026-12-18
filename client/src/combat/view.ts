import { Blend } from "../blend.js";
import { cast, actorShadow, paintAlley, packingCrate } from "../extract/sceneDepth.js";
// Tactical combat, the page: draws a battle (combat/sim.ts) on an 8 x 8 board in the rooms' 2:1 view (interior.ts's
// projection and drawing helpers), with the game's own characters and their 8-way walks (kian.ts), and the controls:
// select, Move / Attack / Defend / Items / End turn, a preview to confirm, portraits and bars, the history, victory
// and defeat. The rules are all in sim.ts and the NPC's choices in ai.ts: this file only shows and animates what
// they return, so the same battle could be run by the server later and only watched here.
import { setView, P, box, ft, fx, fy, cyl, disc, poly, spritesFor, type Thing } from "../interior.js";
import { pose, drawClip, CLIP_INFO, ensureClips, setWear, type Sprites } from "../kian.js";
import { loadWardrobe, wardrobe, drawPerson, hasMotion, lookOf, wornPieces, loadCatalog } from "../npclooks.js";
import { stockArt } from "../wardrobeBridge.js";
import { wearFromCondition } from "../wear.js";
// Every clip a fight plays (the owner's art: the first combat pack and the action pack, tools/assets/action_sprites.py):
// its frames, its fps, the frame the blow lands on, and whether it is held on its last frame.
const CLIPS: Record<string, { frames: number; fps: number; event: number; hold?: boolean }> = {
  punch: { frames: 9, fps: 12, event: 4 }, kick: { frames: 9, fps: 12, event: 4 }, hurt: { frames: 8, fps: 15, event: 2 },
  death: { frames: CLIP_INFO.death.frames, fps: CLIP_INFO.death.fps, event: 8, hold: true }, surrender: { frames: 9, fps: 12, event: 8, hold: true },
  victory: { frames: 9, fps: 10, event: 8, hold: true }, defeat: { frames: 9, fps: 10, event: 8, hold: true },
  block: { frames: 9, fps: 12, event: 4, hold: true }, shoved: { frames: 9, fps: 12, event: 2 }, rest: { frames: 9, fps: 6, event: 4 },
  pushlight: { frames: 9, fps: 15, event: 4 }, pushmedium: { frames: 9, fps: 12, event: 4 }, pushheavy: { frames: 9, fps: 10, event: 4 },
  bandage: { frames: 9, fps: 7, event: 5 }, eat: { frames: 9, fps: 8, event: 4 }, drink: { frames: 9, fps: 8, event: 4 },
  batswing: { frames: 9, fps: 12, event: 4 }, pipeswing: { frames: 9, fps: 12, event: 4 }, slingshot: { frames: 9, fps: 12, event: 5 },
};
const FIGHT_CLIPS = ["block", "shoved", "rest", "pushlight", "pushmedium", "pushheavy", "bandage", "eat", "drink", "batswing", "pipeswing", "slingshot"];
const DRINKS = new Set(["water", "soda", "coffee", "slushie"]), MEDS = new Set(["bandage", "first_aid"]);
// The clothes' wear on the figure (owner's "OpenDistrict-Wear" pack, wear.ts): each worn thing's condition (085), less
// the wear this fight's hits will give it (085's wear.clothing_per_hit, 2 a hit), so it frays as the blows land.
const WEAR_PER_HIT = 2;
import { ICON } from "../inventory.js";
import { play } from "../sound.js";
import {
  type Battle, type BattleEvent, type CombatData, type FighterSpec, type Unit, type Action, type Preview,
  createBattle, current, moves, targets, preview, pushPreview, apply, check, unit, facingOf, dist, STAT_KEYS, STAT_LABEL,
} from "./sim.js";
import { decide } from "./ai.js";

export interface Obstacle { x: number; y: number; kind: "crate" | "crates" | "barrel" | "bin" | "barrier" | "cone" }
export type Outcome = "won" | "lost" | "surrendered";
export interface BattleHooks {
  onRestart?(): void; onClose?(): void; title?: string; extra?: { label: string; onClick(): void };
  stake?: number;                                       // money on the fight (shown; the server holds it)
  // the fight is over: what the money did, what wore out. `moves`: the player's own moves, each with how many actions
  // (anyone's) came before it, for the game server to replay the fight (combat/setup.ts replayFight)
  onOver?(result: Outcome, blows: number, hits: number, moves: Array<{ n: number; a: Action }>): Promise<string | null>;
  // before the player uses an item: take it from their real pockets (the server); a reason when it cannot be done
  onUseItem?(code: string): Promise<string | null>;
  // the Items button opens the game's own inventory instead of the pockets panel (the page wires it up)
  onItems?(): void;
}
// useItem: the hotbar (the shared inventory) asks to use a thing on the player's turn: it opens the usual confirm; a
// reason when it cannot be used now
export interface BattleView { close(): void; battle(): Battle; ready: Promise<void>; useItem(code: string): string | null }

type Mode = "idle" | "move" | "attack" | "push" | "items";
interface Float { x: number; y: number; text: string; col: string; t0: number; big: boolean; lift: number }
interface Look { x: number; y: number; walking: boolean; walked: number; lunge: number; shake: number; fall: number; spr: Sprites | null;
  clip: { kind: string; t0: number } | null }   // a combat clip playing (the punch, the fall), when the body has the art

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
// line drawings (24 x 24) for the combat-only things the inventory has no picture of yet
const COMBAT_ICON: Record<string, string> = {
  knuckles: "M5 10h14v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM5 10V8a1.5 1.5 0 0 1 3 0v2M8 10V7a1.5 1.5 0 0 1 3 0v3M11 10V7a1.5 1.5 0 0 1 3 0v3M14 10V8a1.5 1.5 0 0 1 3 0v2",
  bat: "M4 20l2 0 11-11a3 3 0 0 0-4-4L4 16zM4 20l-1 1",
  pipe: "M5 19L19 5M4 18l2 2M18 4l2 2",
  slingshot: "M12 21v-8M12 13L7 4M12 13l5-9M7 4c2 3 8 3 10 0",
  vest: "M8 3l4 2 4-2 3 3v15H5V6zM5 11h14M12 5v16",
};
// the action buttons' pictures (24 x 24, stroked)
const itemImages = new Set(["cap", "sunglasses", "hoodie", "jacket", "jeans", "cargo_pants", "sneakers", "small_backpack", "large_backpack", "duffel", "brass_knuckles", "baseball_bat", "pipe", "slingshot", "riot_vest", "running_shoes", "bandage", "first_aid", "water", "soda", "coffee", "energy_bar", "sandwich", "candy_bar", "chips", "donut", "hot_dog", "jerky", "slushie"]);
const svg = (d: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const SVG = {
  move: svg("M4 18c3-1 4-4 6-7s4-5 8-6M14 4h5v5M5 21a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"),
  attack: svg("M14.5 3.5l6 6-9 9-2.5-.5-.5-2.5 9-9M5 16l3 3M3 21l3-3M9.5 14.5l-3-3"),
  defend: svg("M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM12 7v10M8 11h8"),
  items: svg("M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2M12 11v6M9 14h6"),
  end: svg("M5 12h12M13 6l6 6-6 6"),
  rest: svg("M4 18h16M6 18v-4a6 6 0 0 1 12 0v4M14 4h4l-4 4h4"),
  push: svg("M4 12h9M10 8l4 4-4 4M17 5v14M20 7v10"),
  flag: svg("M5 21V4M5 4h11l-2 4 2 4H5"),
};
const WALL = 1.5;   // the back walls' height, in tiles
const TEAM_COL = ["#4aa3ff", "#ff5a4f", "#5fd08a", "#e8c35a", "#b07cff", "#4fd6d0"];

export function openBattle(host: HTMLElement, data: CombatData, specs: FighterSpec[], obstacles: Obstacle[], hooks: BattleHooks = {}, size?: number, seed?: number): BattleView {
  injectStyles();
  // a fresh seed each battle: the NPCs play it differently every time (ai.ts decide)
  const b = createBattle(data, specs, obstacles.map((o) => [o.x, o.y]), size, seed ?? Math.floor(Math.random() * 2 ** 31));
  // one action a turn (rules.apPerTurn 1): every action ends the turn, and the buttons say so
  const oneAction = data.rules.apPerTurn === 1, apCost = oneAction ? "Ends turn" : "1 AP";
  const root = document.createElement("div");
  root.className = "bt";
  root.innerHTML = `
    <header class="bt-top">
      <div class="bt-title"><b>${esc(hooks.title ?? "Street fight")}</b><span id="bt-round"></span></div>
      <div class="bt-turn" id="bt-turn"></div>
      ${hooks.stake ? `<div class="bt-stake" title="Lose (or give up) and this is gone; win and you keep it">At stake <b>$${hooks.stake.toLocaleString()}</b></div>` : ""}
      <div class="bt-topbtns"><button type="button" class="bt-ghost bt-flag" id="bt-surrender" title="Give up the fight">${SVG.flag}<span>Surrender</span></button>${hooks.extra ? `<button type="button" class="bt-ghost" id="bt-extra">${esc(hooks.extra.label)}</button>` : ""}${hooks.onRestart ? '<button type="button" class="bt-ghost" id="bt-restart">Restart</button>' : ""}${hooks.onClose ? '<button type="button" class="bt-x" id="bt-close" aria-label="Close">×</button>' : ""}</div>
    </header>
    <div class="bt-main">
      <div class="bt-stage" id="bt-stage"><canvas></canvas>
        <div class="bt-hud left" id="bt-hud0"></div><div class="bt-hud right" id="bt-hud1"></div>
        <div class="bt-banner" id="bt-banner"></div><div class="bt-confirm" id="bt-confirm" hidden></div></div>
      <aside class="bt-side">
        <div class="bt-tabs"><button type="button" data-tab="info" class="on">Fighter</button><button type="button" data-tab="log">History <span id="bt-logn"></span></button></div>
        <section class="bt-info" id="bt-info"></section>
        <section class="bt-log" id="bt-logbox" hidden><ol id="bt-log"></ol></section>
      </aside>
    </div>
    <nav class="bt-actions" id="bt-actions">
      <div class="bt-apbox" id="bt-apbox"></div>
      <button type="button" data-act="move" title="Move (M)">${SVG.move}<span>Move</span><small>${apCost} · ${data.rules.stamina.moveCost}⚡</small></button>
      <button type="button" data-act="attack" title="Attack (A)">${SVG.attack}<span>Attack</span><small>${apCost} · ${data.rules.stamina.attackCost}⚡</small></button>
      ${data.rules.push ? `<button type="button" data-act="push" title="Push (P): shove someone next to you one tile back">${SVG.push}<span>Push</span><small>${apCost} · ${data.rules.push.costs[0]}+⚡</small></button>` : ""}
      <button type="button" data-act="defend" title="Defend (D)">${SVG.defend}<span>Defend</span><small>${apCost}</small></button>
      <button type="button" data-act="rest" title="Rest (R): get energy back; it takes your whole turn">${SVG.rest}<span>Rest</span><small>${oneAction ? "Ends turn" : "Whole turn"} · +${data.rules.stamina.restGain}⚡</small></button>
      <button type="button" data-act="items" title="Items (I)">${SVG.items}<span>Items</span><small>${apCost}</small></button>
      <button type="button" data-act="end" class="bt-end" title="${oneAction ? "Skip your turn" : "End turn"} (E)">${SVG.end}<span>${oneAction ? "Skip turn" : "End turn"}</span></button>
    </nav>
    <div class="bt-items" id="bt-items" hidden></div>
    <div class="bt-over" id="bt-over" hidden></div>`;
  host.appendChild(root);
  const $ = <T extends HTMLElement>(id: string): T => root.querySelector<T>("#" + id)!;
  const stage = $("bt-stage"), cv = stage.querySelector("canvas")!, ctx = cv.getContext("2d")!;
  const confirmEl = $("bt-confirm"), itemsEl = $("bt-items"), overEl = $("bt-over"), banner = $("bt-banner");

  // what is shown for each unit (moved smoothly between tiles by the animations)
  const looks = new Map<string, Look>();

  async function dressWear(u: Unit): Promise<void> {
    const l = looks.get(u.id);
    if (!l?.spr) return;
    const cond = (slot: string): number | undefined => {
      const code = u.spec.equipped.find((c) => data.items[c]?.slot === slot);
      if (!code) return undefined;
      return Math.max(0, (u.spec.condition?.[code] ?? 100) - u.hits * WEAR_PER_HIT);
    };
    await setWear(l.spr, wearFromCondition({ shirt: cond("body"), pants: cond("legs"), shoes: cond("feet") }));
  }
  const loading: Array<Promise<unknown>> = [];
  for (const u of b.units) {
    const l: Look = { x: u.x, y: u.y, walking: false, walked: 0, lunge: 0, shake: 0, fall: 0, spr: null, clip: null };
    looks.set(u.id, l);
    loading.push(spritesFor(u.look).then(async (s) => { l.spr = s; drawCards(); await ensureClips(s, FIGHT_CLIPS).catch(() => undefined); await dressWear(u).catch(() => undefined); }).catch(() => undefined));
  }
  // The wardrobe's live rig (the OD Wardrobe pack, npclooks.ts): every fighter is drawn on it once it is in, a new pose
  // every display frame, with the battle's own clip timing and hit events (CLIPS); nothing until then. What they wear is
  // their equipped stock gear's stand-in (wardrobeBridge.ts stockArt) on their own body.
  loading.push(loadWardrobe().then(() => loadCatalog()).catch(() => undefined));
  const fitLooks = new Map<string, WardrobeLook | null>();
  function fitOf(u: Unit): WardrobeLook | null {
    if (!wardrobe()) return null;
    if (!fitLooks.has(u.id)) {
      const ids = u.spec.equipped.flatMap((c) => { const slot = ({ head: -1, body: -2, legs: -3, feet: -4, back: -5 } as Record<string, number>)[data.items[c]?.slot ?? ""]; return slot !== undefined && stockArt[c] ? [{ slot, kind: c }] : []; });
      fitLooks.set(u.id, lookOf(wornPieces(ids), (u.look as { body?: number }).body ?? 0));
    }
    return fitLooks.get(u.id) ?? null;
  }
  // a fighter can play a motion: on the rig (or with an older character's clip)
  const can = (l: Look | undefined, kind: string): boolean => !!l?.spr?.clips?.[kind] || (!!wardrobe() && hasMotion(kind));
  const mine = (u: Unit): boolean => u.control === "player";
  const myTeam = (): number => b.units.find(mine)?.team ?? 0;
  let mode: Mode = "idle", selected = (b.units.find(mine) ?? b.units[0]!).id, busy = false, alive = true;
  // the player's moves as made, and how many actions there have been (the replay's record: combat/setup.ts)
  const played: Array<{ n: number; a: Action }> = [];
  let applied = 0;
  let pending: { kind: "move"; to: [number, number] } | { kind: "attack"; target: string; p: Preview } | { kind: "item"; code: string } | { kind: "surrender" } | { kind: "push"; target: string; power: number } | null = null;
  let hover: [number, number] | null = null;
  const floats: Float[] = [];
  let W = 0, H = 0, dpr = 1, TW = 64, TH = 32, ZH = 34, OX = 0, OY = 0, raf = 0;

  // ---- the camera: the board fits the stage, centred, with room above for the people at the back
  function fit(): void {
    const r = stage.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(200, r.width); H = Math.max(200, r.height);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    const n = b.size;
    // the board (n/2 tile widths high) and the back walls above it (WALL tiles of height)
    TW = Math.min((W - 16) / n, (H - 16) / (n / 2 + WALL * 0.56 + 0.12));
    TH = TW / 2; ZH = TW * 0.56;
    OX = W / 2;
    OY = (H - n * TH - WALL * ZH) / 2 + WALL * ZH;
    // on a narrow screen the fighters' cards sit over the top of the stage: keep the board (and the names) below them
    if (W < 760) {
      const hud = Math.max($("bt-hud0").offsetHeight, $("bt-hud1").offsetHeight) + 14;
      TW = Math.min((W - 16) / n, (H - hud - 10) / (n / 2 + 0.75));
      TH = TW / 2; ZH = TW * 0.56;
      OY = hud + 0.75 * ZH + Math.max(0, (H - hud - 10 - TW * (n / 2 + 0.75)) / 2);
    }
    setView(TW, TH, ZH, OX, OY);
  }
  const tileAt = (sx: number, sy: number): [number, number] | null => {
    const a = (sx - OX) / (TW / 2), c = (sy - OY) / (TH / 2);
    const x = Math.floor((a + c) / 2), y = Math.floor((c - a) / 2);
    return x >= 0 && y >= 0 && x < b.size && y < b.size ? [x, y] : null;
  };
  const figH = (): number => ZH * 1.95;
  // a unit's picture on the screen, for taps (people are taller than their tile)
  const unitAt = (sx: number, sy: number): Unit | null => {
    let best: Unit | null = null;
    for (const u of b.units) {
      if (!u.alive) continue;
      const l = looks.get(u.id)!, [px, py] = P(l.x + 0.5, l.y + 0.5), h = figH();
      if (sx > px - h * 0.2 && sx < px + h * 0.2 && sy > py - h && sy < py + TH * 0.3 && (!best || u.x + u.y > best.x + best.y)) best = u;
    }
    return best;
  };

  // ---- drawing
  const moveSet = (): Map<string, Array<[number, number]>> => (mode === "move" && !busy && mine(current(b)) && current(b).ap > 0 && current(b).stamina >= data.rules.stamina.moveCost ? moves(b, current(b).id, data.rules.movesPerTurn) : new Map());
  const pushSet = (): Unit[] => {
    const cu = current(b);
    if (mode !== "push" || busy || !mine(cu) || cu.ap <= 0 || !data.rules.push || cu.stamina < data.rules.push.costs[0]!) return [];
    return b.units.filter((t) => t.alive && t.team !== cu.team && dist(cu.x, cu.y, t.x, t.y) === 1);
  };
  const attackSet = (): Unit[] => (mode === "attack" && !busy && mine(current(b)) && current(b).ap > 0 && current(b).attacks < data.rules.attacksPerTurn && current(b).stamina >= data.rules.stamina.attackCost ? targets(b, current(b).id) : []);
  function tile(x: number, y: number, fill: string, stroke?: string, inset = 0.04): void {
    poly(ctx, [P(x + inset, y + inset), P(x + 1 - inset, y + inset), P(x + 1 - inset, y + 1 - inset), P(x + inset, y + 1 - inset)]);
    ctx.fillStyle = fill; ctx.fill();
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 1.5; ctx.stroke(); }
  }
  const setCanvas = document.createElement("canvas");
  let lastSet = "";
  function ground(now: number): void {
    // Paint the stationary slab and the obstacles' footprints below every marker.
    // Include the actual projection because the mobile heads-up layout can change
    // the origin even if the stage dimensions themselves stay the same.
    const revision = [cv.width, cv.height, b.size, TW, OX, OY, dpr].join("/");
    if (revision !== lastSet) {
      setCanvas.width = cv.width; setCanvas.height = cv.height;
      const base = setCanvas.getContext("2d")!;
      base.setTransform(dpr,0,0,dpr,0,0);
      paintAlley(base, b.size, TW, WALL);
      poly(base, [P(0,0),P(b.size,0),P(b.size,b.size),P(0,b.size)]); base.clip();
      for (const o of obstacles) {
        const size = o.kind === "cone" ? 0.36 : 0.74;
        cast(base,TW,{x:o.x+(1-size)/2,y:o.y+(1-size)/2,w:size,d:size},
          o.kind === "crates" ? 1.2 : o.kind === "bin" ? 1 : 0.75, o.kind === "cone" || o.kind === "barrel");
      }
      lastSet = revision;
    }
    ctx.save(); ctx.resetTransform(); ctx.drawImage(setCanvas,0,0); ctx.restore();
    ctx.save(); poly(ctx, [P(0,0),P(b.size,0),P(b.size,b.size),P(0,b.size)]); ctx.clip();
    for (const u of b.units) {
      const l = looks.get(u.id)!;
      actorShadow(ctx, TW, l.x + 0.5, l.y + 0.5, 1 - l.fall);
    }
    ctx.restore();
    // highlights: where the selected one can go (blue), whom they can hit (red), the tile under the pointer
    const ms = moveSet();
    for (const k of ms.keys()) { const [x, y] = k.split(",").map(Number) as [number, number]; tile(x, y, "rgba(64,140,255,.32)", "rgba(120,180,255,.85)"); }
    for (const t of attackSet()) tile(t.x, t.y, `rgba(255,70,60,${0.3 + 0.15 * Math.sin(now / 200)})`, "rgba(255,120,110,.95)");
    for (const t of pushSet()) {
      tile(t.x, t.y, `rgba(255,150,40,${0.3 + 0.15 * Math.sin(now / 200)})`, "rgba(255,190,110,.95)");
      // where they would go: an arrow to the next tile back, or a red X where they would slam
      const pp = pushPreview(b, data, current(b).id, t.id, pending?.kind === "push" && pending.target === t.id ? pending.power : 1);
      if (pp.to) tile(pp.to[0], pp.to[1], "rgba(255,150,40,.15)", "rgba(255,190,110,.6)", 0.2);
    }
    if (pending?.kind === "push") {
      const t = unit(b, pending.target), pp = pushPreview(b, data, current(b).id, t.id, pending.power);
      tile(t.x, t.y, "rgba(255,150,40,.5)", "#fff");
      // the path back, and where they land
      const dx = Math.sign(t.x - current(b).x), dy = Math.sign(t.y - current(b).y);
      for (let i = 1; i < pp.tiles; i++) tile(t.x + dx * i, t.y + dy * i, "rgba(255,190,110,.22)", "rgba(255,190,110,.7)", 0.25);
      if (pp.to) tile(pp.to[0], pp.to[1], "rgba(255,190,110,.45)", "#fff", 0.12);
    }
    const cu = current(b);
    if (b.winner === null) tile(cu.x, cu.y, "rgba(0,0,0,0)", `rgba(232,207,122,${0.55 + 0.35 * Math.sin(now / 260)})`, 0.08);
    const sel = b.units.find((u) => u.id === selected);
    if (sel && sel.alive) tile(sel.x, sel.y, "rgba(232,207,122,.22)");
    if (hover && (ms.has(`${hover[0]},${hover[1]}`) || mode === "idle")) tile(hover[0], hover[1], "rgba(255,255,255,.14)");
    // the path to the chosen (or pointed at) tile
    const goal = pending?.kind === "move" ? pending.to : hover && ms.has(`${hover[0]},${hover[1]}`) ? hover : null;
    const path = goal ? ms.get(`${goal[0]},${goal[1]}`) : null;
    if (path) {
      ctx.fillStyle = "rgba(255,255,255,.9)";
      for (const [x, y] of path) { const [px, py] = P(x + 0.5, y + 0.5); ctx.beginPath(); ctx.ellipse(px, py, TW * 0.06, TH * 0.06, 0, 0, Math.PI * 2); ctx.fill(); }
      const [gx, gy] = goal!; tile(gx, gy, "rgba(120,180,255,.45)", "#fff");
    }
    if (pending?.kind === "attack") { const t = unit(b, pending.target); tile(t.x, t.y, "rgba(255,60,50,.55)", "#fff"); }
  }
  function obstacle(o: Obstacle): void {
    const x = o.x, y = o.y;
    if (o.kind === "crate" || o.kind === "crates") {
      packingCrate(ctx, x+0.12, y+0.12, 0.76, 0.7, 0);
      if (o.kind === "crates") packingCrate(ctx, x+0.22, y+0.21, 0.55, 0.5, 0.7);
    } else if (o.kind === "barrel") {
      const drum = (u: number, v: number, r: number, h: number, col: string): void => {
        cyl(ctx, u, v, r, 0, h, col);
        const radius = r*TW/Math.SQRT2;
        for (const z of [0.025,h*0.32,h*0.71,h]) {
          const [px,py] = P(u,v,z);
          ctx.beginPath(); ctx.ellipse(px,py,radius,radius/2,0,0,z === h ? Math.PI*2 : Math.PI);
          ctx.strokeStyle="#303746"; ctx.lineWidth=TW*0.025; ctx.stroke();
          ctx.strokeStyle="#b6a891"; ctx.lineWidth=TW*0.009; ctx.stroke();
        }
        disc(ctx,u,v,h,r*0.88,col); disc(ctx,u+r*0.47,v,h,0.034,"#203044");
      };
      drum(x+0.35,y+0.4,0.24,0.85,"#327997"); drum(x+0.68,y+0.66,0.22,0.8,"#b3432b");
    } else if (o.kind === "bin") {
      box(ctx, { x: x + 0.15, y: y + 0.2, w: 0.7, d: 0.6, h: 0.95, top: "#2f5a3a", side: "#3d6b48", front: "#2a4f33" } as Thing);
      box(ctx, { x: x + 0.12, y: y + 0.17, w: 0.76, d: 0.66, h: 0.06, z: 0.95, top: "#244a2e" } as Thing);
      for (const offset of [0.22,0.7]) {
        fy(ctx,y+0.8,x+offset,x+offset+0.04,0.08,0.91,"#214536");
        fx(ctx,x+0.85,y+offset,y+offset+0.04,0.08,0.91,"#203c30");
      }
      fy(ctx,y+0.8,x+0.35,x+0.65,0.56,0.74,"#e3b043");
      fy(ctx,y+0.8,x+0.32,x+0.68,0.82,0.89,"#222e37");
    } else if (o.kind === "barrier") {
      box(ctx, { x: x + 0.05, y: y + 0.3, w: 0.9, d: 0.4, h: 0.65, top: "#c9c6bd", side: "#b3afa5", front: "#9d998f" } as Thing);
      box(ctx, { x: x + 0.05, y: y + 0.28, w: 0.9, d: 0.44, h: 0.08, z: 0.4, top: "#d8642a", side: "#c0561f", front: "#a8491a" } as Thing);
      for (let i=0;i<5;i++) fy(ctx,y+0.72,x+0.07+i*0.18,x+0.145+i*0.18,0.41,0.48,"#f7e3b4");
    } else {
      box(ctx,{x:x+0.31,y:y+0.31,w:0.38,d:0.38,h:0.05,top:"#323843"} as Thing);
      const [cx, cy] = P(x+0.5,y+0.5,0.055);
      const g=ctx.createLinearGradient(cx-TW*0.12,0,cx+TW*0.12,0);
      g.addColorStop(0,"#ff7a21");g.addColorStop(0.34,"#ffa13f");g.addColorStop(1,"#9f3419");
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(cx,cy,TW*0.12,TW*0.058,0,0,Math.PI);
      ctx.lineTo(cx-TW*0.023,cy-ZH*0.55);ctx.lineTo(cx+TW*0.023,cy-ZH*0.55);ctx.fill();
      poly(ctx, [[cx-TW*0.076,cy-ZH*0.22],[cx-TW*0.056,cy-ZH*0.33],
        [cx+TW*0.056,cy-ZH*0.33],[cx+TW*0.076,cy-ZH*0.22],[cx,cy-ZH*0.19]]);
      ctx.fillStyle = "#fff9ed"; ctx.fill();
    }
  }
  const blends = new Map<number | string, Blend>();
  function person(u: Unit, now: number): void {
    const l = looks.get(u.id)!;
    // a lunge toward whoever they hit, a shake when hit
    const [px0, py0] = P(l.x + 0.5, l.y + 0.5);
    let px = px0, py = py0;
    if (l.lunge) { const dir = facingVec(u.facing); px += dir[0] * TW * 0.22 * l.lunge; py += dir[1] * TH * 0.22 * l.lunge; }
    if (l.shake) px += Math.sin(now / 22) * TW * 0.05 * l.shake;
    const h = figH();
    // a ring in the team's colour, and a shield while defending
    ctx.save();
    ctx.globalAlpha = 1 - l.fall * 0.6;
    ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.28, TH * 0.28, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = TEAM_COL[u.team % TEAM_COL.length]!; ctx.lineWidth = Math.max(2, TW * 0.035);
    ctx.beginPath(); ctx.ellipse(px, py, TW * 0.3, TH * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
    // a combat clip, when one is playing and the body has its art (the punch returns to standing; the fall is held)
    // the fighter blends from one action or direction to the next (blend.ts: a punch, a block, a step, a turn)
    let bl = blends.get(u.id);
    if (!bl) { bl = new Blend(); blends.set(u.id, bl); }
    bl.draw(ctx, px, py, h, (g) => {
      const fit = fitOf(u);
      if (fit) {
        // the clip at the battle's own timing (held ones stay on their last pose), the fall, the step, else breathing
        let key = l.walking ? "walk" : "idle", ph = l.walking ? (l.walked / 0.96) % 1 : ((now / 1000 + u.team) / 2.6) % 1;
        if (l.clip) {
          const c = CLIPS[l.clip.kind] ?? { frames: 9, fps: 12, event: 4 }, f = (now - l.clip.t0) / 1000 * c.fps;
          if (!c.hold && f >= c.frames) l.clip = null;
          else if (l.clip.kind === "block" && !u.defending) l.clip = null;
          else if (hasMotion(l.clip.kind)) { key = l.clip.kind; ph = Math.min(1, f / Math.max(1, c.frames - 1)); }
        }
        if (!l.clip && l.fall) { key = "death"; ph = l.fall; }
        if (drawPerson(g, fit, key, u.facing, ph, px, py + TH * 0.05, h * 0.97)) return `fit-${key}:${u.facing}`;
      }
      let clipped = false;
      if (l.spr && l.clip) {
        const c = CLIPS[l.clip.kind] ?? { frames: 9, fps: 12, event: 4 }, f = (now - l.clip.t0) / 1000 * c.fps;
        if (!c.hold && f >= c.frames) l.clip = null;   // (they end standing; the fall, the surrender and the results are held)
        else if (l.clip.kind === "block" && !u.defending) l.clip = null;
        else clipped = drawClip(g, l.spr, l.clip.kind, u.facing, f, px, py - h + TH * 0.05, h);
      }
      if (clipped) return `${l.clip!.kind}:${u.facing}`;
      if (!l.spr) return null;
      const { img, w } = pose(l.spr, l.walking, u.facing, u.facing >= 5 ? 1 : 0, l.walked / 0.12, now / 1000 + u.team, h);
      g.save();
      if (l.fall) { g.translate(px, py); g.rotate((u.facing >= 4 ? -1 : 1) * l.fall * Math.PI / 2.2); g.translate(-px, -py); }
      g.drawImage(img, px - w / 2, py - h + TH * 0.05, w, h);
      g.restore();
      return `${l.fall ? "fall" : l.walking ? "walk" : "idle"}:${u.facing}`;
    });
    if (u.defending && u.alive) {
      ctx.strokeStyle = "rgba(120,190,255,.8)"; ctx.lineWidth = Math.max(2, TW * 0.04);
      ctx.beginPath(); ctx.ellipse(px, py - h * 0.5, h * 0.3, h * 0.55, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = "rgba(120,190,255,.10)"; ctx.fill();
    }
    ctx.restore();
    // a small health bar over the head
    if (u.alive) {
      const bw = TW * 0.62, bh = Math.max(4, TW * 0.06), bx = px - bw / 2, by = py - h - bh * 2.2;
      ctx.fillStyle = "rgba(10,12,16,.75)"; ctx.fillRect(bx - 1, by - 1, bw + 2, bh + 2);
      ctx.fillStyle = u.hp / u.d.maxHealth > 0.5 ? "#4fc36a" : u.hp / u.d.maxHealth > 0.25 ? "#e8b53a" : "#e2483d";
      ctx.fillRect(bx, by, bw * u.hp / u.d.maxHealth, bh);
      // the name, in the team's colour
      const fs = Math.max(10, Math.round(TW * 0.15));
      ctx.font = `700 ${fs}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const label = mine(u) ? (u.name === "You" ? "You" : u.name) : u.name, tw = ctx.measureText(label).width + fs;
      const ny = by - bh * 1.2 - fs * 0.75;
      ctx.fillStyle = "rgba(10,12,16,.78)"; ctx.beginPath(); ctx.roundRect(px - tw / 2, ny - fs * 0.62, tw, fs * 1.24, fs * 0.62); ctx.fill();
      ctx.fillStyle = TEAM_COL[u.team % TEAM_COL.length]!; ctx.fillText(label, px, ny + 0.5);
    }
  }
  function frame(now: number): void {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    fit();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ground(now);
    // depth order: further back (smaller x + y) first
    const items: Array<{ k: number; draw: () => void }> = [];
    for (const o of obstacles) items.push({ k: o.x + o.y + 1, draw: () => obstacle(o) });
    for (const u of b.units) { const l = looks.get(u.id)!; items.push({ k: l.x + l.y + 1.05 - (u.alive ? 0 : 0.5), draw: () => person(u, now) }); }
    items.sort((a, c) => a.k - c.k).forEach((i) => i.draw());
    // floating numbers
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i]!, t = (now - f.t0) / 1100;
      if (t < 0) continue;
      if (t >= 1) { floats.splice(i, 1); continue; }
      const [px, py] = P(f.x + 0.5, f.y + 0.5, 2.3 + f.lift + t * 0.9);
      ctx.globalAlpha = 1 - t * t;
      ctx.font = `800 ${Math.round((f.big ? 0.42 : 0.3) * TW)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.7)"; ctx.strokeText(f.text, px, py);
      ctx.fillStyle = f.col; ctx.fillText(f.text, px, py);
      ctx.globalAlpha = 1;
    }
  }
  const float = (u: Unit, text: string, col: string, big = false, delay = 0): void => {
    const l = looks.get(u.id)!;
    // stacked: each new one starts above those still rising over the same person
    const t0 = performance.now() + delay;
    const above = floats.filter((f) => f.x === l.x && f.y === l.y && t0 - f.t0 < 500).length;
    floats.push({ x: l.x, y: l.y, text, col, t0, big, lift: above * 0.34 });
  };

  // ---- the panels
  function bar(cls: string, v: number, max: number, label: string): string {
    const pct = max ? Math.max(0, Math.min(100, v / max * 100)) : 0;
    return `<div class="bt-bar ${cls}"><b>${label}</b><div class="bt-track"><span style="width:${pct}%"></span></div><em>${Math.max(0, Math.round(v))}<small>/${max}</small></em></div>`;
  }
  function portrait(u: Unit): string {
    return `<canvas class="bt-face" data-face="${esc(u.id)}" width="112" height="112"></canvas>`;
  }
  function paintFaces(): void {
    for (const c of root.querySelectorAll<HTMLCanvasElement>("canvas[data-face]")) {
      const u = b.units.find((x) => x.id === c.dataset.face), s = u && looks.get(u.id)?.spr;
      const g = c.getContext("2d")!;
      g.clearRect(0, 0, c.width, c.height);
      g.fillStyle = TEAM_COL[(u?.team ?? 0) % TEAM_COL.length]! + "33"; g.fillRect(0, 0, c.width, c.height);
      if (s) { const img = s.still[0]!; const cw = img.width, ch = img.height; g.drawImage(img, cw * 0.18, 0, cw * 0.64, ch * 0.34, 4, 6, c.width - 8, c.height - 6); }
      if (u && !u.alive) { g.fillStyle = "rgba(0,0,0,.55)"; g.fillRect(0, 0, c.width, c.height); }
    }
  }
  function card(u: Unit): string {
    const cur = current(b).id === u.id && b.winner === null;
    return `<button type="button" class="bt-card${cur ? " cur" : ""}${u.id === selected ? " sel" : ""}${u.alive ? "" : " down"}" data-unit="${esc(u.id)}" style="--team:${TEAM_COL[u.team % TEAM_COL.length]}">
      <div class="bt-facebox">${portrait(u)}${cur ? '<i class="bt-curdot"></i>' : ""}</div>
      <div class="bt-cardbody"><div class="bt-name"><b>${esc(u.name)}</b>${mine(u) ? "" : u.team === myTeam() ? '<small class="ally">Ally</small>' : "<small>NPC</small>"}${u.defending ? '<small class="def">Defending</small>' : ""}${u.alive ? "" : u.surrendered ? '<small class="ko">Gave up</small>' : '<small class="ko">KO</small>'}</div>
        ${bar("hp", u.hp, u.d.maxHealth, "HP")}${bar("st", u.stamina, u.d.maxStamina, "EN")}
      </div></button>`;
  }
  function drawCards(): void {
    $("bt-hud0").innerHTML = b.units.filter((u) => u.team === 0).map(card).join("");
    $("bt-hud1").innerHTML = b.units.filter((u) => u.team !== 0).map(card).join("");
    paintFaces();
  }
  function drawInfo(): void {
    const u = b.units.find((x) => x.id === selected) ?? current(b);
    const eq = u.spec.equipped.map((c) => data.items[c]).filter((i) => i?.slot);
    const sty = !mine(u) && u.spec.style ? data.styles?.[u.spec.style] : undefined;
    $("bt-info").innerHTML = `<h4>${esc(u.name)} <small>${mine(u) ? "you" : "NPC"}</small></h4>
      ${sty ? `<p class="bt-style"><b>${esc(sty.label)}</b> ${esc(sty.about)}</p>` : ""}
      <dl class="bt-stats">
        <div><dt>Attack</dt><dd>${u.d.attack}</dd></div><div><dt>${esc(u.d.abilityLabel)}</dt><dd>range ${u.d.range}</dd></div>
        <div><dt>Move</dt><dd>${u.d.move} tile${u.d.move === 1 ? "" : "s"}</dd></div><div><dt>Armour</dt><dd>${u.d.armour}</dd></div>
        <div><dt>Damage taken</dt><dd>×${u.d.damageFactor.toFixed(2)}</dd></div><div><dt>Initiative</dt><dd>${Math.round(u.d.initiative)}</dd></div>
        ${STAT_KEYS.map((k) => `<div><dt>${STAT_LABEL[k]}</dt><dd>${u.d.stats[k]}${u.d.stats[k] !== Math.round(u.spec.stats[k]) ? ` <small>(${Math.round(u.spec.stats[k])})</small>` : ""}</dd></div>`).join("")}
      </dl>
      <h5>Weapon: ${esc(u.d.weaponLabel)}</h5>
      <ul class="bt-eq">${eq.length ? u.spec.equipped.filter((c) => data.items[c]?.slot).map((c) => {
        const i = data.items[c]!, cond = u.spec.condition?.[c] ?? 100;
        return `<li class="${cond <= 0 ? "broken" : ""}">${icon(i.icon, c)}<span>${esc(i.label)}</span>${cond < 100 ? `<em class="bt-cond" style="--c:${cond}">${cond <= 0 ? "broken" : `${cond}%`}</em>` : ""}</li>`;
      }).join("") : '<li class="muted">Nothing worn that helps</li>'}</ul>
      ${u.d.bonuses.length ? `<ul class="bt-bon">${u.d.bonuses.map((x) => `<li><b>${esc(x.from)}</b> ${esc(x.text)}</li>`).join("")}</ul>` : ""}
      ${u.carried.length ? `<h5>Items</h5><ul class="bt-eq">${u.carried.map((c) => `<li>${icon(data.items[c.code]?.icon, c.code)}<span>${esc(data.items[c.code]?.label ?? c.code)} ×${c.qty}</span></li>`).join("")}</ul>` : ""}`;
  }
  function icon(name: string | undefined, id?: string): string {
    if (id && itemImages.has(id)) return `<img class="bt-ico" src="art/stock3d/icons/${id}.webp" draggable="false" alt="">`;
    const d = name ? ICON[name] ?? COMBAT_ICON[name] : undefined;
    return d ? `<svg viewBox="0 0 24 24" class="bt-ico"><path d="${d}"/></svg>` : '<svg viewBox="0 0 24 24" class="bt-ico"><rect x="5" y="5" width="14" height="14" rx="3"/></svg>';
  }
  function drawLog(): void {
    const ol = $("bt-log");
    $("bt-logn").textContent = String(b.log.length);
    ol.innerHTML = b.log.slice(-60).map((l) => `<li>${esc(l)}</li>`).join("");
    ol.scrollTop = ol.scrollHeight;
  }
  function drawTop(): void {
    $("bt-round").textContent = `Round ${b.round}`;
    const cu = current(b);
    $("bt-turn").innerHTML = b.winner !== null ? "Battle over" : `<i style="background:${TEAM_COL[cu.team % TEAM_COL.length]}"></i>${mine(cu) ? "Your turn" : `${esc(cu.name)}'s turn`}`;
    const myTurn = mine(cu) && !busy && b.winner === null;
    $("bt-apbox").innerHTML = b.winner !== null ? "<span>Battle over</span>"
      : mine(cu) && oneAction ? `<span>Your move</span><div class="bt-pips"><i class="on"></i></div>`
      : mine(cu) ? `<span>Action points</span><div class="bt-pips">${Array.from({ length: data.rules.apPerTurn }, (_, i) => `<i class="${i < cu.ap ? "on" : ""}"></i>`).join("")}</div>`
      : `<span class="bt-think"><i></i><i></i><i></i></span><span>${esc(cu.name)} is thinking</span>`;
    $("bt-actions").classList.toggle("wait", !mine(cu) && b.winner === null);
    root.querySelector<HTMLButtonElement>("#bt-surrender")!.disabled = busy || b.winner !== null;
    for (const btn of root.querySelectorAll<HTMLButtonElement>("#bt-actions button")) {
      const a = btn.dataset.act!;
      let ok = myTurn && (a === "end" || cu.ap > 0);
      if (a === "attack") ok &&= cu.attacks < data.rules.attacksPerTurn && cu.stamina >= data.rules.stamina.attackCost;
      if (a === "push") ok &&= !!data.rules.push && cu.stamina >= (data.rules.push?.costs[0] ?? 0) && b.units.some((t) => t.alive && t.team !== cu.team && dist(cu.x, cu.y, t.x, t.y) === 1);
      if (a === "rest") ok &&= cu.stamina < cu.d.maxStamina && cu.ap === data.rules.apPerTurn;   // (resting is the whole turn)
      if (a === "items") ok &&= cu.carried.length > 0;
      if (a === "move") ok &&= moves(b, cu.id, data.rules.movesPerTurn).size > 0 && cu.stamina >= data.rules.stamina.moveCost && !cu.rested;
      btn.disabled = !ok;
      btn.classList.toggle("on", mode === a);
    }
  }
  function drawConfirm(): void {
    if (!pending || busy) { confirmEl.hidden = true; return; }
    const cu = current(b);
    let html = "";
    if (pending.kind === "move") {
      const n = moves(b, cu.id).get(`${pending.to[0]},${pending.to[1]}`)?.length ?? 0;
      html = `<p><b>Move ${n} tile${n === 1 ? "" : "s"}</b> · ${apCost.toLowerCase()}</p>`;
    } else if (pending.kind === "attack") {
      const t = unit(b, pending.target), p = pending.p;
      html = `<p><b>${esc(cu.d.abilityLabel)} ${esc(t.name)}</b> · ${apCost.toLowerCase()}</p>
        <p class="bt-prev"><span class="dmg">${p.damage} damage</span>${p.toArmour ? ` <span class="arm">${p.toArmour} to armour</span>` : ""} <span>${p.toHealth} to health</span></p>
        <div class="bt-ghost-bar"><span class="keep" style="width:${p.hpAfter / t.d.maxHealth * 100}%"></span><span class="lose" style="width:${(t.hp - p.hpAfter) / t.d.maxHealth * 100}%"></span></div>
        <p class="bt-prev">${esc(t.name)}: HP ${t.hp} → <b>${p.hpAfter}</b>${t.d.armour ? ` · armour cuts each hit` : ""}${p.lethal ? ' · <b class="dmg">knocks them out</b>' : ""}</p>`;
    } else if (pending.kind === "push") {
      const t = unit(b, pending.target), pp = pushPreview(b, data, cu.id, t.id, pending.power), costs = data.rules.push?.costs ?? [];
      const strengths = costs.map((c, i) => `<button type="button" class="bt-pw${pending!.kind === "push" && (pending as { power: number }).power === i + 1 ? " on" : ""}" data-pw="${i + 1}"${cu.stamina < c ? " disabled" : ""}><b>${["Shove", "Hard push", "Full force"][i] ?? `${i + 1} tiles`}</b><small>${i + 1} tile${i ? "s" : ""} · ${c}⚡</small></button>`).join("");
      html = `<p><b>Push ${esc(t.name)}</b> · ${apCost.toLowerCase()}</p><div class="bt-pws">${strengths}</div>
        <p class="bt-prev">${pp.tiles ? `${pp.tiles} tile${pp.tiles === 1 ? "" : "s"} back` : "They cannot go back"}${pp.slam ? `${pp.tiles ? ", then" : ":"} into ${esc(pp.into)}: <span class="dmg">${pp.slam} damage</span> (HP ${t.hp} → ${Math.max(0, t.hp - pp.slam)})${pp.lethal ? ' · <b class="dmg">knocks them out</b>' : ""}` : "."}</p>`;
    } else if (pending.kind === "surrender") {
      html = `<p><b>Surrender?</b></p><p class="bt-prev">You lose the fight${hooks.stake ? ` and the <b class="dmg">$${hooks.stake.toLocaleString()}</b> on it` : ""}.</p>`;
    } else {
      const def = data.items[pending.code]!, heal = Math.min(def.use?.heal ?? 0, cu.d.maxHealth - cu.hp), st = Math.min(def.use?.stamina ?? 0, cu.d.maxStamina - cu.stamina);
      html = `<p><b>Use ${esc(def.label)}</b> · ${apCost.toLowerCase()}</p><p class="bt-prev">${heal ? `<span class="heal">+${heal} health</span> (HP ${cu.hp} → ${cu.hp + heal}) ` : ""}${st ? `<span class="arm">+${st} energy</span>` : ""}${!heal && !st ? "No effect now" : ""}</p>`;
    }
    confirmEl.innerHTML = `${html}<div class="bt-cbtns"><button type="button" class="bt-ghost" data-c="no">Cancel</button><button type="button" class="${pending.kind === "surrender" ? "bt-red" : "bt-gold"}" data-c="yes">${pending.kind === "surrender" ? "Surrender" : "Confirm"}</button></div>`;
    confirmEl.hidden = false;
  }
  function drawItems(): void {
    const cu = current(b);
    if (mode !== "items" || busy || !mine(cu) || pending) { itemsEl.hidden = true; return; }   // (out of the way of the confirm)
    // your pockets, as the inventory shows them: a tile for each thing, its count in the corner
    itemsEl.innerHTML = `<h4>${hooks.onUseItem ? "Your pockets" : "Items"} <small>${apCost.toLowerCase()}${hooks.onUseItem ? " · used up for good" : ""}</small></h4><div class="bt-pockets">${cu.carried.map((c) => {
      const d = data.items[c.code]!;
      const fxs = [d.use?.heal ? `+${d.use.heal} HP` : "", d.use?.stamina ? `+${d.use.stamina}⚡` : ""].filter(Boolean).join(" ");
      const useless = !!check(b, data, { type: "item", unit: cu.id, code: c.code });
      return `<button type="button" class="bt-pocket" data-item="${esc(c.code)}"${useless ? " disabled" : ""} title="${esc(d.label)}">${icon(d.icon, c.code)}<b class="bt-qty">${c.qty}</b><span>${esc(d.label)}</span><small>${fxs}</small></button>`;
    }).join("") || '<p class="muted">Nothing in your pockets you can use.</p>'}</div>`;
    itemsEl.hidden = false;
  }
  function refresh(): void { drawTop(); drawCards(); drawInfo(); drawLog(); drawConfirm(); drawItems(); }

  // ---- doing things
  function setMode(m: Mode): void {
    mode = mode === m && m !== "idle" ? "idle" : m;
    pending = null;
    if (mine(current(b))) selected = current(b).id;
    if (mode === "attack" && !targets(b, current(b).id).length) banner_("No one in reach: move closer first", 1400);
    if (mode === "push" && !pushSet().length) banner_("Get next to someone to push them", 1400);
    refresh();
  }
  async function act(a: Action): Promise<void> {
    if (check(b, data, a)) return;
    // the player's items are their real pockets: the server takes the thing first; nothing happens if it says no
    if (a.type === "item" && hooks.onUseItem && mine(unit(b, a.unit))) {
      busy = true; refresh();
      const why = await hooks.onUseItem(a.code).catch((e: unknown) => (e instanceof Error ? e.message : String(e)));
      busy = false;
      if (why) { pending = null; banner_(why, 2200); refresh(); return; }
    }
    pending = null;
    busy = true; mode = "idle"; refresh();
    played.push({ n: applied, a: structuredClone(a) });
    const ev = apply(b, data, a);
    applied++;
    await animate(ev);
    busy = false;
    refresh();
    if (b.winner !== null) return showOver();
    await runAi();
  }
  async function runAi(): Promise<void> {
    while (alive && b.winner === null && current(b).control === "ai") {
      busy = true; refresh();
      await sleep(450);
      const a = decide(b, data);
      const ev = apply(b, data, a);
      applied++;
      await animate(ev);
    }
    busy = false;
    if (!alive) return;
    if (mine(current(b))) selected = current(b).id;
    refresh();
    if (b.winner !== null) showOver();
  }
  async function animate(ev: BattleEvent[]): Promise<void> {
    for (const e of ev) {
      if (!alive) return;
      if (e.t === "move") {
        const u = unit(b, e.unit), l = looks.get(u.id)!;
        l.walking = true;
        let px = l.x, py = l.y;
        for (const [tx, ty] of e.path) {
          u.facing = facingOf(tx - px, ty - py, u.facing);
          const sx = px, sy = py, t0 = performance.now(), ms = 300 * Math.hypot(tx - px, ty - py);
          await new Promise<void>((done) => {
            const step = (): void => {
              const k = Math.min(1, (performance.now() - t0) / ms);
              const nx = sx + (tx - sx) * k, ny = sy + (ty - sy) * k;
              l.walked += Math.hypot(nx - l.x, ny - l.y);
              l.x = nx; l.y = ny;
              if (k < 1 && alive) requestAnimationFrame(step); else done();
            };
            step();
          });
          px = tx; py = ty;
        }
        l.walking = false; l.x = u.x; l.y = u.y;
        refresh();
      } else if (e.t === "attack") {
        const u = unit(b, e.unit), t = unit(b, e.target), lu = looks.get(u.id)!, lt = looks.get(t.id)!;
        // the swing for what is in their hands (bat, pipe, slingshot), else the punch; the blow lands on its event
        // frame; with no art, a lunge
        const held = u.spec.equipped.includes("baseball_bat") ? "batswing" : u.spec.equipped.includes("pipe") ? "pipeswing" : u.spec.equipped.includes("slingshot") ? "slingshot" : "punch";
        const kind = can(lu, held) ? held : "punch", cc = CLIPS[kind]!;
        const clip = !!can(lu, kind);
        if (clip) { lu.clip = { kind, t0: performance.now() }; await sleep(cc.event / cc.fps * 1000); }
        else await tween(160, (k) => { lu.lunge = k; });
        play("no");
        // the hit reaction when they stay up and the body has it; else a shake
        const hurtClip = !e.killed && !!can(lt, "hurt");
        void dressWear(t).catch(() => undefined);
        if (hurtClip) lt.clip = { kind: "hurt", t0: performance.now() }; else lt.shake = 1;
        if (e.toHealth) float(t, `-${e.toHealth}`, "#ff6b5e", true);
        if (e.toArmour) float(t, e.toHealth ? `-${e.toArmour} armour` : `-${e.toArmour}`, "#a9c8ea", !e.toHealth, 120);
        if (e.toArmour && !e.toHealth) float(t, "armour", "#a9c8ea", false, 160);
        if (e.tired) float(u, "tired", "#e8c35a", false);
        refresh();
        await tween(200, (k) => { if (!clip) lu.lunge = 1 - k; if (!hurtClip) lt.shake = 1 - k; });
        lu.lunge = 0; lt.shake = 0;
        if (clip || hurtClip) await sleep(Math.max(0, Math.max(clip ? (cc.frames - cc.event) / cc.fps * 1000 : 0, hurtClip ? CLIPS.hurt!.frames / CLIPS.hurt!.fps * 1000 : 0) - 200));
        if (e.killed) {
          // the fall clip, held on its last frame; else a tilt
          if (can(lt, "death")) { lt.clip = { kind: "death", t0: performance.now() }; await sleep(CLIP_INFO.death.frames / CLIP_INFO.death.fps * 1000); }
          else await tween(500, (k) => { lt.fall = k; });
          float(t, "KO", "#ffffff", true);
        }
        await sleep(250);
      } else if (e.t === "push") {
        const u = unit(b, e.unit), t = unit(b, e.target), lu = looks.get(u.id)!, lt = looks.get(t.id)!;
        // the push for its strength (light, medium, heavy), the blow on its event frame; the one pushed staggers back
        const pk = e.tiles >= 3 ? "pushheavy" : e.tiles === 2 ? "pushmedium" : "pushlight", pc = CLIPS[pk]!;
        const clip = !!can(lu, pk);
        if (clip) { lu.clip = { kind: pk, t0: performance.now() }; await sleep(pc.event / pc.fps * 1000); }
        else await tween(160, (k) => { lu.lunge = k; });
        if (can(lt, "shoved")) lt.clip = { kind: "shoved", t0: performance.now() };
        play(e.slam ? "no" : "click");
        if (e.to) {
          const sx = lt.x, sy = lt.y, [tx, ty] = e.to;
          await tween(200 + 110 * e.tiles, (k) => { const q = 1 - (1 - k) * (1 - k); lt.x = sx + (tx - sx) * q; lt.y = sy + (ty - sy) * q; lu.lunge = clip ? 0 : 1 - k; });
          lt.x = tx; lt.y = ty;
          if (!e.slam) float(t, e.tiles > 1 ? `Pushed ${e.tiles} tiles` : "Pushed", "#ffc27a", false);
        }
        if (e.slam) {
          lt.shake = 1;
          float(t, `-${e.slam}`, "#ff6b5e", true);
          float(t, "Slammed", "#ffc27a", false, 120);
          await tween(260, (k) => { lt.shake = 1 - k; lu.lunge = clip ? 0 : 1 - k; });
          lt.shake = 0;
          if (e.killed) {
            if (can(lt, "death")) { lt.clip = { kind: "death", t0: performance.now() }; await sleep(CLIP_INFO.death.frames / CLIP_INFO.death.fps * 1000); }
            else await tween(500, (k) => { lt.fall = k; });
            float(t, "KO", "#ffffff", true);
          }
        }
        lu.lunge = 0;
        refresh();
        await sleep(clip ? Math.max(200, (pc.frames - pc.event) / pc.fps * 1000 - 300) : 200);
      } else if (e.t === "rest") {
        play("ok");
        { const l = looks.get(e.unit); if (l && can(l, "rest")) { l.clip = { kind: "rest", t0: performance.now() }; await sleep(900); } }
        float(unit(b, e.unit), `+${e.energy} energy`, "#ecc865", true);
        refresh();
        await sleep(600);
      } else if (e.t === "defend") {
        play("ok");
        float(unit(b, e.unit), "Defending", "#8fc3ff");
        { const l = looks.get(e.unit); if (l && can(l, "block")) l.clip = { kind: "block", t0: performance.now() }; }   // (held while they defend)
        refresh();
        await sleep(500);
      } else if (e.t === "item") {
        play("coin");
        const u = unit(b, e.unit);
        // bandaging, drinking or eating, the effect shown on its event frame
        { const l = looks.get(e.unit), ik = MEDS.has(e.code) ? "bandage" : DRINKS.has(e.code) ? "drink" : "eat", ic = CLIPS[ik]!;
          if (l && can(l, ik)) { l.clip = { kind: ik, t0: performance.now() }; await sleep(ic.event / ic.fps * 1000); } }
        if (e.heal) float(u, `+${e.heal}`, "#6fe08a", true);
        if (e.stamina) float(u, `+${e.stamina} energy`, "#ecc865", false, 150);
        refresh();
        await sleep(550);
      } else if (e.t === "turn") {
        const u = unit(b, e.unit);
        refresh();
        banner_(mine(u) ? "Your turn" : `${u.name}'s turn`, 900);
        await sleep(mine(u) ? 300 : 650);
      } else if (e.t === "surrender") {
        play("close");
        // hands up, held (when the body has the art)
        const now0 = performance.now();
        let anim = false;
        for (const u of b.units) if (u.surrendered) {
          const l = looks.get(u.id)!;
          if (can(l, "surrender")) { l.clip = { kind: "surrender", t0: now0 }; anim = true; }
          float(u, "Gave up", "#ffffff", true);
        }
        refresh();
        await sleep(anim ? CLIP_INFO.surrender.frames / CLIP_INFO.surrender.fps * 1000 + 250 : 700);
      } else if (e.t === "over") {
        // the results: the winners still standing celebrate, any loser still standing hangs his head (when the body
        // has the art); the knocked out and those who gave up keep their poses. Held under the end screen.
        await sleep(350);
        const t0 = performance.now();
        let anim = false;
        for (const u of b.units) {
          const l = looks.get(u.id)!;
          if (!u.alive || u.surrendered) continue;
          const kind = u.team === e.winner ? "victory" : "defeat";
          if (can(l, kind)) { l.clip = { kind, t0 }; anim = true; }
        }
        await sleep(anim ? CLIP_INFO.victory.frames / CLIP_INFO.victory.fps * 1000 + 300 : 400);
      }
    }
  }
  const tween = (ms: number, f: (k: number) => void): Promise<void> => new Promise((done) => {
    const t0 = performance.now();
    const step = (): void => { const k = Math.min(1, (performance.now() - t0) / ms); f(k); if (k < 1 && alive) requestAnimationFrame(step); else done(); };
    step();
  });
  let bannerTimer = 0;
  function banner_(text: string, ms: number): void {
    banner.textContent = text; banner.classList.add("show");
    clearTimeout(bannerTimer);
    bannerTimer = window.setTimeout(() => banner.classList.remove("show"), ms);
  }
  let reported = false;
  function showOver(): void {
    const myTeam = b.units.find(mine)?.team ?? 0, won = b.winner === myTeam;
    const gaveUp = b.units.some((u) => u.team === myTeam && u.surrendered);
    const outcome: Outcome = won ? "won" : gaveUp ? "surrendered" : "lost";
    play(won ? "coin" : "no");
    overEl.innerHTML = `<div class="bt-overbox ${won ? "won" : "lost"}"><h2>${won ? "Victory" : gaveUp ? "You gave up" : "Defeat"}</h2>
      <p>${won ? "You won the fight" : gaveUp ? "You surrendered" : "You were knocked out"} in ${b.round} round${b.round === 1 ? "" : "s"}.</p>
      <p class="bt-money" id="bt-money">${hooks.stake ? (won ? `Your $${hooks.stake.toLocaleString()} is safe.` : `You lose $${hooks.stake.toLocaleString()}.`) : ""}</p>
      <ul>${b.units.map((u) => `<li><b>${esc(u.name)}</b> HP ${u.hp}/${u.d.maxHealth}</li>`).join("")}</ul>
      <div class="bt-cbtns">${hooks.onRestart ? '<button type="button" class="bt-gold" data-over="again">Fight again</button>' : ""}${hooks.onClose ? '<button type="button" class="bt-ghost" data-over="close">Close</button>' : ""}<button type="button" class="bt-ghost" data-over="board">See the board</button></div></div>`;
    overEl.hidden = false;
    if (!reported && hooks.onOver) {
      reported = true;
      const me = b.units.find(mine);
      void hooks.onOver(outcome, me?.blows ?? 0, me?.hits ?? 0, played).then((line) => { const m = root.querySelector("#bt-money"); if (line && m) m.innerHTML = line; }).catch(() => undefined);
    }
  }
  // whether the battle is over, for a page that asks before leaving an unfinished fight
  (root as HTMLElement & { over?: () => boolean }).over = () => b.winner !== null;

  // ---- input: tap or click a tile or a person; Move / Attack / Defend / Items / End turn
  function tap(sx: number, sy: number): void {
    const cu = current(b), my = mine(cu) && !busy && b.winner === null;
    const who = unitAt(sx, sy), t = tileAt(sx, sy);
    if (my && mode === "attack") {
      const tg = who ?? (t ? b.units.find((u) => u.alive && u.x === t[0] && u.y === t[1]) : undefined);
      if (tg && targets(b, cu.id).some((x) => x.id === tg.id)) {
        if (pending?.kind === "attack" && pending.target === tg.id) { void act({ type: "attack", unit: cu.id, target: tg.id }); return; }
        pending = { kind: "attack", target: tg.id, p: preview(b, data, cu.id, tg.id) }; selected = tg.id; refresh(); return;
      }
    }
    if (my && mode === "push") {
      const tg = who ?? (t ? b.units.find((u) => u.alive && u.x === t[0] && u.y === t[1]) : undefined);
      if (tg && pushSet().some((x) => x.id === tg.id)) {
        if (pending?.kind === "push" && pending.target === tg.id) { void act({ type: "push", unit: cu.id, target: tg.id, power: pending.power }); return; }
        pending = { kind: "push", target: tg.id, power: 1 }; selected = tg.id; refresh(); return;
      }
    }
    if (my && mode === "move" && t && !who) {
      // one tile a move: the blue tile is the preview, one tap walks there
      if (moves(b, cu.id, data.rules.movesPerTurn).has(`${t[0]},${t[1]}`)) { void act({ type: "move", unit: cu.id, to: t }); return; }
    }
    if (who) {
      selected = who.id;
      // tapping your own active character opens Move; an enemy in reach opens Attack with its preview
      if (my && who.id === cu.id && cu.ap > 0 && mode !== "move" && moves(b, cu.id, data.rules.movesPerTurn).size) { mode = "move"; pending = null; }
      else if (my && who.team !== cu.team && cu.ap > 0 && cu.attacks < data.rules.attacksPerTurn && targets(b, cu.id).some((x) => x.id === who.id)) {
        mode = "attack"; pending = { kind: "attack", target: who.id, p: preview(b, data, cu.id, who.id) };
      }
      refresh(); return;
    }
    pending = null; if (mode !== "items") mode = "idle"; refresh();
  }
  const local = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let down: { x: number; y: number; id: number } | null = null;
  cv.addEventListener("pointerdown", (e) => { const [x, y] = local(e); down = { x, y, id: e.pointerId }; });
  cv.addEventListener("pointerup", (e) => {
    const d = down; down = null;
    const [x, y] = local(e);
    if (!d || d.id !== e.pointerId || Math.hypot(x - d.x, y - d.y) > 12) return;
    tap(x, y);
  });
  cv.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const [x, y] = local(e);
    hover = tileAt(x, y);
    cv.style.cursor = unitAt(x, y) || (hover && moveSet().has(`${hover[0]},${hover[1]}`)) ? "pointer" : "default";
  });
  cv.addEventListener("pointerleave", () => { hover = null; });
  root.querySelector("#bt-actions")!.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
    if (!btn || btn.disabled) return;
    play("click");
    const a = btn.dataset.act!, cu = current(b);
    if (a === "end") { mode = "idle"; void act({ type: "end", unit: cu.id }); }
    else if (a === "defend") { mode = "idle"; void act({ type: "defend", unit: cu.id }); }
    else if (a === "rest") { mode = "idle"; void act({ type: "rest", unit: cu.id }); }
    else if (a === "items" && hooks.onItems) { mode = "idle"; pending = null; refresh(); hooks.onItems(); }
    else setMode(a as Mode);
  });
  confirmEl.addEventListener("click", (e) => {
    // how hard to push: the strength buttons change the preview
    const pwb = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-pw]");
    if (pwb && !pwb.disabled && pending?.kind === "push") { pending = { ...pending, power: Number(pwb.dataset.pw) }; play("click"); refresh(); return; }
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-c]")?.dataset.c;
    if (!c || !pending) return;
    const cu = current(b), p = pending;
    if (c === "no") { pending = null; play("close"); refresh(); return; }
    if (p.kind === "surrender") { const me = b.units.find(mine); if (me) void act({ type: "surrender", unit: me.id }); return; }
    if (p.kind === "push") { void act({ type: "push", unit: cu.id, target: p.target, power: p.power }); return; }
    if (p.kind === "move") void act({ type: "move", unit: cu.id, to: p.to });
    else if (p.kind === "attack") void act({ type: "attack", unit: cu.id, target: p.target });
    else void act({ type: "item", unit: cu.id, code: p.code });
  });
  itemsEl.addEventListener("click", (e) => {
    const code = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-item]")?.dataset.item;
    if (!code) return;
    play("click");
    pending = { kind: "item", code }; refresh();   // (the pockets close, the confirm opens)
  });
  stage.addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>("[data-unit]")?.dataset.unit;
    if (id) { selected = id; refresh(); }
  });
  root.querySelector(".bt-tabs")!.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-tab]")?.dataset.tab;
    if (!t) return;
    root.querySelectorAll<HTMLButtonElement>(".bt-tabs button").forEach((x) => x.classList.toggle("on", x.dataset.tab === t));
    $("bt-info").hidden = t !== "info"; $("bt-logbox").hidden = t !== "log";
    drawLog();
  });
  overEl.addEventListener("click", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-over]")?.dataset.over;
    if (c === "again") hooks.onRestart?.();
    else if (c === "close") hooks.onClose?.();
    else if (c === "board") overEl.hidden = true;
  });
  root.querySelector("#bt-surrender")!.addEventListener("click", () => {
    if (busy || b.winner !== null || !b.units.some((u) => mine(u) && u.alive)) return;
    play("click"); mode = "idle"; pending = { kind: "surrender" }; refresh();
  });
  root.querySelector("#bt-extra")?.addEventListener("click", () => hooks.extra?.onClick());
  root.querySelector("#bt-restart")?.addEventListener("click", () => hooks.onRestart?.());
  root.querySelector("#bt-close")?.addEventListener("click", () => hooks.onClose?.());
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { pending = null; mode = "idle"; refresh(); return; }
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.key === "Enter" && pending && !confirmEl.hidden) { confirmEl.querySelector<HTMLButtonElement>('[data-c="yes"]')?.click(); return; }
    const k = ({ m: "move", a: "attack", p: "push", d: "defend", r: "rest", i: "items", e: "end" } as Record<string, string>)[e.key.toLowerCase()];
    if (k) root.querySelector<HTMLButtonElement>(`#bt-actions [data-act="${k}"]`)?.click();
  };
  window.addEventListener("keydown", onKey);

  // the dev page and tests read the state from here
  (root as HTMLElement & { battle?: Battle }).battle = b;
  // where a tile's centre is in the page (for tests that tap the board)
  (root as HTMLElement & { tileXY?: (x: number, y: number) => [number, number] }).tileXY = (x, y) => {
    const r = cv.getBoundingClientRect();
    setView(TW, TH, ZH, OX, OY);
    const [px, py] = P(x + 0.5, y + 0.5);
    return [r.left + px, r.top + py];
  };
  root.dataset.ready = "1";
  refresh();
  raf = requestAnimationFrame(frame);
  banner_(mine(current(b)) ? "Your turn" : `${current(b).name}'s turn`, 1100);
  void runAi();

  return {
    close(): void { alive = false; cancelAnimationFrame(raf); window.removeEventListener("keydown", onKey); root.remove(); },
    // every fighter's picture loaded (or given up on after a few seconds): the page can take its loading screen away
    ready: Promise.race([Promise.all(loading).then(() => undefined), new Promise<void>((r) => setTimeout(r, 6000))]),
    battle: () => b,
    useItem(code: string): string | null {
      const cu = current(b);
      if (b.winner !== null) return "the fight is over";
      if (!mine(cu) || busy) return "wait for your turn";
      const d = data.items[code];
      if (!d) return "you cannot use that in a fight";
      const why = check(b, data, { type: "item", unit: cu.id, code });
      if (why) return why;
      play("click"); mode = "idle"; pending = { kind: "item", code }; refresh();
      return null;
    },
  };
}

// a screen step for facing row r (S, SE, E, NE, N, NW, W, SW), for the lunge
function facingVec(r: number): [number, number] {
  const a = r * Math.PI / 4;
  return [Math.sin(a), Math.cos(a)];
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
.bt [hidden] { display: none !important; }
.bt { position: fixed; inset: 0; z-index: 60; display: grid; grid-template-rows: auto 1fr auto; background: radial-gradient(ellipse at 50% 40%, #232831, #0d0f13 75%);
  color: #f2ead8; font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; user-select: none; -webkit-user-select: none; touch-action: manipulation; }
.bt > *, .bt-main > *, .bt-side > * { min-width: 0; }
.bt-top { display: flex; align-items: center; gap: 12px; padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,.07); background: rgba(10,12,16,.6); }
.bt-title { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.bt-title b { font-size: 16px; margin-right: 10px; }
.bt-title span { color: #b9b2a2; font-size: 13px; }
.bt-turn { margin: 0 auto; display: flex; align-items: center; gap: 8px; font-weight: 700; padding: 5px 14px; border-radius: 99px; background: rgba(255,255,255,.07); }
.bt-turn i { width: 10px; height: 10px; border-radius: 50%; display: inline-block; }
.bt-topbtns { display: flex; gap: 8px; }
.bt button { font: inherit; color: inherit; cursor: pointer; }
.bt-ghost, .bt-gold, .bt-x { border: 0; border-radius: 10px; padding: 8px 14px; font-weight: 700; }
.bt-ghost { background: rgba(255,255,255,.1); }
.bt-ghost:hover { background: rgba(255,255,255,.16); }
.bt-gold { background: #d4a843; color: #17130a !important; }
.bt-red { background: #c0453a; color: #fff !important; }
.bt-flag { display: flex; align-items: center; gap: 6px; }
.bt-flag svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
.bt-flag:disabled { opacity: .4; cursor: default; }
.bt-stake { font-size: 13px; color: #d9cfae; background: rgba(212,168,67,.12); border: 1px solid rgba(212,168,67,.35); border-radius: 99px; padding: 4px 12px; white-space: nowrap; }
.bt-stake b { color: #e8cf7a; }
.bt-money { font-weight: 800; color: #e8cf7a; min-height: 1.2em; }
.bt-overbox.lost .bt-money { color: #ff8a7e; }
.bt-x { width: 36px; height: 36px; padding: 0; font-size: 20px; background: rgba(255,255,255,.1); border-radius: 50%; }
.bt-hud { position: absolute; top: 10px; display: grid; gap: 6px; z-index: 1; width: min(300px, 44%); }
.bt-hud.left { left: 10px; } .bt-hud.right { right: 10px; }
.bt-card { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; padding: 8px 10px 8px 8px; border-radius: 14px;
  border: 1px solid rgba(255,255,255,.08); background: rgba(16,18,23,.86); backdrop-filter: blur(6px); box-shadow: 0 6px 18px rgba(0,0,0,.35), inset 3px 0 0 var(--team); }

.bt-card.cur { border-color: rgba(232,207,122,.9); box-shadow: 0 0 0 1px rgba(232,207,122,.5), 0 6px 22px rgba(232,207,122,.18), inset 3px 0 0 var(--team); }
.bt-card.sel { background: rgba(30,34,43,.92); }
.bt-card.down { opacity: .5; filter: grayscale(.7); }
.bt-facebox { position: relative; flex: none; }
.bt-face { width: 52px; height: 52px; border-radius: 12px; display: block; border: 2px solid var(--team); }
.bt-curdot { position: absolute; right: -3px; top: -3px; width: 12px; height: 12px; border-radius: 50%; background: #e8cf7a; box-shadow: 0 0 8px #e8cf7a; animation: btpulse 1.2s infinite; }
@keyframes btpulse { 50% { transform: scale(.7); opacity: .6; } }
.bt-cardbody { flex: 1; min-width: 0; display: grid; gap: 4px; }
.bt-name { display: flex; gap: 5px; align-items: center; }
.bt-name b { font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.bt-name small { font-size: 10px; color: #cfc7b5; background: rgba(255,255,255,.1); border-radius: 6px; padding: 1px 6px; font-weight: 700; }
.bt-name small.ally { background: rgba(74,163,255,.3); color: #dbe9ff; }
.bt-name small.def { background: rgba(80,140,230,.35); color: #dbe9ff; } .bt-name small.ko { background: rgba(200,60,50,.5); color: #fff; }
.bt-bar { display: grid; grid-template-columns: 22px 1fr auto; align-items: center; gap: 6px; }
.bt-bar b { font-size: 10px; color: #a9a291; letter-spacing: .04em; }
.bt-track { height: 10px; border-radius: 5px; background: rgba(255,255,255,.09); overflow: hidden; }
.bt-track span { display: block; height: 100%; border-radius: 5px; transition: width .4s ease; }
.bt-bar.hp span { background: linear-gradient(90deg, #36a653, #6ad883); }
.bt-bar.ar span { background: linear-gradient(90deg, #5f86b3, #a3c6ea); }
.bt-bar.st span { background: linear-gradient(90deg, #c4922a, #ecc865); }
.bt-bar em { font-style: normal; font-size: 12px; font-weight: 800; font-variant-numeric: tabular-nums; min-width: 44px; text-align: right; }
.bt-bar em small { color: #8e887a; font-weight: 600; font-size: 10px; }
.bt-tabs { display: flex; gap: 4px; background: rgba(22,25,31,.9); border-radius: 12px; padding: 4px; }
.bt-tabs button { flex: 1; border: 0; border-radius: 9px; padding: 7px; background: none; color: #b9b2a2 !important; font-weight: 700; }
.bt-tabs button.on { background: rgba(255,255,255,.1); color: #f2ead8 !important; }
.bt-tabs span { font-size: 10px; background: rgba(255,255,255,.12); border-radius: 8px; padding: 0 6px; margin-left: 3px; }
.bt-ghost-bar { display: flex; height: 8px; border-radius: 5px; overflow: hidden; background: rgba(255,255,255,.08); margin: 6px 0 2px; }
.bt-ghost-bar .keep { background: #4fc36a; } .bt-ghost-bar .lose { background: repeating-linear-gradient(45deg, #e2483d 0 4px, #a8322a 4px 8px); animation: btpulse 1s infinite; }
.bt-apbox { display: grid; justify-items: center; gap: 4px; min-width: 110px; font-size: 11px; color: #b9b2a2; font-weight: 700; }
.bt-pips { display: flex; gap: 6px; }
.bt-pips i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid rgba(232,207,122,.55); }
.bt-pips i.on { background: radial-gradient(circle at 35% 35%, #fff3c4, #e8cf7a 60%, #b8952e); border-color: #e8cf7a; box-shadow: 0 0 10px rgba(232,207,122,.6); }
.bt-think { display: flex; gap: 4px; } .bt-think i { width: 7px; height: 7px; border-radius: 50%; background: #ff8a7e; animation: btpulse 1s infinite; }
.bt-think i:nth-child(2) { animation-delay: .2s; } .bt-think i:nth-child(3) { animation-delay: .4s; }
.bt-actions.wait button { filter: saturate(.3); }
.bt-actions svg { width: 22px; height: 22px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; }
.bt-actions button small { font-size: 10px; font-weight: 600; opacity: .65; }
.bt-main { display: grid; grid-template-columns: 1fr 300px; min-height: 0; }
.bt-stage { position: relative; min-height: 0; }
.bt-stage > canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; }
.bt-banner { position: absolute; left: 50%; top: 14px; transform: translate(-50%, -10px); opacity: 0; transition: .3s; pointer-events: none;
  background: rgba(10,12,16,.82); border: 1px solid rgba(232,207,122,.5); padding: 8px 20px; border-radius: 99px; font-weight: 800; font-size: 16px; }
.bt-banner.show { opacity: 1; transform: translate(-50%, 0); }
.bt-confirm { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%); width: min(92%, 420px); background: rgba(14,16,21,.95);
  border: 1px solid rgba(255,255,255,.12); border-radius: 14px; padding: 10px 14px; box-shadow: 0 10px 30px rgba(0,0,0,.5); }
.bt-confirm p { margin: 2px 0; }
.bt-prev { font-size: 13px; color: #d8d0bf; }
.bt-prev span { margin-right: 6px; }
.bt .dmg { color: #ff7a6e; font-weight: 800; } .bt .arm { color: #a9c8ea; font-weight: 700; } .bt .heal { color: #6fe08a; font-weight: 800; } .bt .warn { color: #e8c35a; }
.bt-pws { display: flex; gap: 6px; margin: 6px 0; }
.bt-pw { flex: 1; display: grid; gap: 1px; text-align: center; border: 1px solid rgba(255,190,110,.35); border-radius: 10px; padding: 6px 4px; background: rgba(255,150,40,.08); }
.bt-pw small { font-size: 10px; color: #cfc7b5; }
.bt-pw.on { background: rgba(255,150,40,.35); border-color: #ffc27a; }
.bt-pw:disabled { opacity: .35; cursor: default; }
.bt-cbtns { display: flex; gap: 8px; justify-content: flex-end; margin-top: 8px; }
.bt-side { display: grid; grid-template-rows: auto 1fr; gap: 8px; padding: 10px 14px 10px 0; min-height: 0; }
.bt-info { overflow: auto; }
.bt-info, .bt-log { background: rgba(22,25,31,.9); border-radius: 14px; padding: 10px 12px; min-height: 0; }
.bt-info h4, .bt-log h4, .bt-items h4 { margin: 0 0 6px; font-size: 14px; }
.bt-info h4 small, .bt-items h4 small { color: #b9b2a2; font-weight: 500; font-size: 11px; }
.bt-style { margin: 0 0 8px; font-size: 12px; color: #cfc7b5; background: rgba(255,90,79,.1); border-left: 3px solid #ff5a4f; padding: 5px 8px; border-radius: 0 8px 8px 0; }
.bt-style b { color: #ff9a90; margin-right: 4px; }
.bt-info h5 { margin: 8px 0 4px; font-size: 12px; color: #d9cfae; }
.bt-stats { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 10px; margin: 0; font-size: 12px; }
.bt-stats div { display: flex; justify-content: space-between; border-bottom: 1px solid rgba(255,255,255,.05); padding: 1px 0; }
.bt-stats dt { color: #b9b2a2; } .bt-stats dd { margin: 0; font-weight: 700; } .bt-stats dd small { color: #8e887a; font-weight: 500; }
.bt-eq { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 4px; }
.bt-eq li { display: flex; align-items: center; gap: 4px; background: rgba(255,255,255,.06); border-radius: 8px; padding: 3px 7px 3px 4px; font-size: 12px; }
.bt-cond { font-style: normal; font-size: 10px; font-weight: 800; margin-left: 2px; color: hsl(calc(var(--c) * 1.2), 70%, 60%); }
.bt-eq li.broken { opacity: .55; text-decoration: line-through; }
.bt-ico { width: 18px; height: 18px; fill: none; stroke: #e8dcc0; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.bt-bon { margin: 6px 0 0; padding-left: 16px; font-size: 11.5px; color: #cfc7b5; }
.bt-log { display: flex; flex-direction: column; overflow: hidden; }
.bt-log ol { margin: 0; padding-left: 20px; overflow: auto; font-size: 12px; color: #d8d0bf; flex: 1; min-height: 60px; }
.bt-log li { padding: 1px 0; }
.bt .muted { color: #8e887a; }
.bt-actions { display: flex; gap: 8px; padding: 10px 14px calc(10px + env(safe-area-inset-bottom)); justify-content: center; background: rgba(10,12,16,.7); border-top: 1px solid rgba(255,255,255,.07); }
.bt-actions button { flex: 1; max-width: 140px; display: flex; flex-direction: column; align-items: center; gap: 2px; border: 0; border-radius: 12px; padding: 8px 6px;
  background: rgba(255,255,255,.08); font-weight: 700; font-size: 13px; }
.bt-actions button i { font-style: normal; font-size: 18px; line-height: 1; }
.bt-actions button.on { background: #2f5e9e; box-shadow: inset 0 0 0 2px #7fb3ff; }
.bt-actions button[data-act="push"].on { background: #8e5a1e; box-shadow: inset 0 0 0 2px #ffc27a; }
.bt-actions button[data-act="attack"].on { background: #8e2f28; box-shadow: inset 0 0 0 2px #ff8a7e; }
.bt-actions button:disabled { opacity: .35; cursor: default; }
.bt-actions .bt-end { background: #d4a843; color: #17130a !important; }
.bt-items { position: absolute; left: 50%; bottom: 84px; transform: translateX(-50%); width: min(92%, 420px); background: rgba(14,16,21,.96); border: 1px solid rgba(255,255,255,.12);
  border-radius: 14px; padding: 10px 12px; z-index: 2; }
.bt-pockets { display: grid; grid-template-columns: repeat(auto-fill, minmax(84px, 1fr)); gap: 6px; }
.bt-pocket { position: relative; display: grid; justify-items: center; gap: 2px; border: 1px solid rgba(255,255,255,.1); border-radius: 10px; padding: 8px 4px 6px;
  background: linear-gradient(180deg, rgba(255,255,255,.07), rgba(255,255,255,.03)); }
.bt-pocket:hover:not(:disabled) { border-color: rgba(232,207,122,.6); background: rgba(232,207,122,.1); }
.bt-pocket:disabled { opacity: .4; cursor: default; }
.bt-pocket .bt-ico { width: 28px; height: 28px; }
.bt-pocket span { font-size: 11px; font-weight: 700; text-align: center; line-height: 1.15; }
.bt-pocket small { font-size: 10px; color: #b9b2a2; }
.bt-qty { position: absolute; top: 4px; right: 6px; font-size: 11px; color: #e8cf7a; }
.bt-itemlist { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.bt-itemlist button { display: flex; gap: 8px; align-items: center; text-align: left; border: 0; border-radius: 10px; padding: 8px; background: rgba(255,255,255,.07); }
.bt-itemlist button:hover { background: rgba(255,255,255,.13); }
.bt-itemlist span { display: grid; } .bt-itemlist small { color: #b9b2a2; font-size: 11px; }
.bt-over { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(5,6,9,.6); z-index: 3; }
.bt-overbox { width: min(90%, 380px); text-align: center; padding: 22px; border-radius: 18px; background: #15181e; border: 2px solid #d4a843; box-shadow: 0 20px 60px rgba(0,0,0,.6); }
.bt-overbox.lost { border-color: #c0453a; }
.bt-overbox h2 { margin: 0 0 6px; font-size: 30px; letter-spacing: .04em; color: #e8cf7a; }
.bt-overbox.lost h2 { color: #ff7a6e; }
.bt-overbox ul { list-style: none; padding: 0; margin: 10px 0; color: #d8d0bf; }
.bt-overbox .bt-cbtns { justify-content: center; flex-wrap: wrap; }
@media (max-width: 860px) {
  .bt-main { grid-template-columns: 1fr; grid-template-rows: minmax(260px, 1fr) auto; }
  .bt-side { padding: 0 8px 6px; max-height: 26vh; }
  .bt-hud { width: 47%; top: 6px; } .bt-hud.left { left: 6px; } .bt-hud.right { right: 6px; }
  .bt-card { padding: 6px; gap: 6px; }
  .bt-face { width: 38px; height: 38px; }
  .bt-apbox { min-width: 70px; }
  .bt-main { grid-template-rows: minmax(300px, 1fr) auto; }
  .bt-top { padding: 8px 10px; gap: 8px; } .bt-title b { font-size: 14px; } .bt-turn { font-size: 13px; padding: 4px 10px; white-space: nowrap; }
  .bt-ghost { padding: 7px 10px; white-space: nowrap; } .bt-flag span { display: none; } .bt-stake { font-size: 11px; padding: 3px 8px; } .bt-topbtns { flex: none; } .bt-turn { margin: 0 0 0 auto; }
  .bt-title span { display: none; }
}
@media (max-width: 520px) {
  .bt-bar em small { display: none; } .bt-bar em { min-width: 24px; } .bt-name b { font-size: 12px; }
  .bt-apbox span { display: none; }
  .bt-actions { gap: 5px; padding-left: 6px; padding-right: 6px; }
  .bt-actions button { font-size: 11.5px; padding: 7px 2px; }
  .bt-itemlist { grid-template-columns: 1fr; }
}`;
  document.head.appendChild(s);
}
