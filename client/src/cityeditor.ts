// The owner's map editor (server migration 107; owner, 2026-12-18: "can you make it so I can edit the map and add what
// I want, roads, houses, etc"). Only shown to staff with the 'map.edit' permission (the owner and admins: /api/me's
// staff.perms, or the server's own answer in GET /api/places/city/world), and only on the made-up city; the server
// checks every call again and answers 403 to anyone else.
//
// It is a layer over the map (a canvas of its own, drawn after each map frame, so it moves with the map) with a tool
// bar and a panel:
//   Select (1): tap a road, building, area or place to see and change it; drag a selected one to move it; Delete
//     removes it (a building a player owns or lives in cannot be removed: the panel offers to move its owner to another
//     lot first); R turns a selected building by 15°.
//   Road (2): tap points (they snap to roads and junctions nearby, a ring shows where), then Finish (Enter, or tap the
//     last point again); a kind (expressway, main road, street, alley, footpath...) and a name.
//   Building (3): tap to put down a preset (house, shop, apartments, warehouse, tower), R turns it; or "Draw" to tap
//     its outline yourself; levels, and its market (for sale, for rent only, not available).
//   Area (4): tap an outline for a park, water, a square, a car park, grass, woods...
//   Place (5): tap a building to make it a store, bank, garage, police station... (every kind the game has), or tap
//     anywhere for a raid zone or to move where newcomers start.
//   District (6): tap a district to rename or remove it, or draw a new one with a name.
//   Land (7): put down an empty plot players can buy (preset sizes, or tap its corners), priced by its area (migration
//     110); not on a building, a road or water.
//   Market (8): what many buildings are at once (for sale, for rent only, not available): tap buildings to pick them,
//     or draw an outline around them, then set them. A single building's status (and a price of its own) is in its
//     panel with the Select tool. A building a player owns keeps its owner: the status is what happens once it is free.
// Undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y) go through the server, which keeps every change. Panning: drag empty
// map, the middle or right button, or hold Space; the wheel or two fingers zoom. On a phone the bar sits at the
// bottom and everything is a tap.
import * as Api from "./api.js";
import type { GameMap } from "./map.js";

type Tool = "select" | "road" | "building" | "area" | "place" | "district" | "land" | "market";
type Market = "sale" | "rent" | "none";
interface FRoad { id: number; kind: string; name: string | null; oneway: number; pts: number[] }
interface FArea { id: number; kind: string; name: string | null; m2: number; rings: number[][] }
interface FBuilding { id: number; category: string; levels: number; forSale: boolean; market?: Market; price?: number | null; rentable?: boolean;
  street: string | null; number: string | null; owned: boolean; held: string | null; m2: number; ring: number[] }
// a building's market as the property card has it (GET /api/places/city/market/<id>)
interface MarketInfo { id: number; market: Market; land: boolean; free: boolean; price: number | null; priceSet: boolean; rent: { label: string; perHour: number } | null }
interface MarketLimits { bulkMax: number; landPerM2: number; minM2: number; maxM2: number; minShare: number; maxShare: number }
interface FPlace { id: number; kind: string; name: string; building: number; lon: number; lat: number; held: string | null }
interface FPoi { id: number; kind: string; name: string; lon: number; lat: number; data: Record<string, unknown> }
interface FDistrict { id: number; name: string; kind: string; rings: number[][] }
interface Kinds { roads: string[]; areas: string[]; buildings: string[]; places: Array<{ code: string; label: string; colour: string }> }
interface Feats { roads: FRoad[]; areas: FArea[]; buildings: FBuilding[]; places: FPlace[]; pois: FPoi[]; districts: FDistrict[]; kinds: Kinds; market?: MarketLimits }
type Sel = { t: "road"; f: FRoad } | { t: "area"; f: FArea } | { t: "building"; f: FBuilding } | { t: "place"; f: FPlace }
  | { t: "poi"; f: FPoi } | { t: "district"; f: FDistrict };
interface EditReply { edit: number; op: string; summary: string; bbox: [number, number, number, number] | null }

const ROAD_LABEL: Record<string, string> = { motorway: "Expressway", primary: "Main road", secondary: "Avenue", tertiary: "Busy street",
  residential: "Street", unclassified: "Back road", living_street: "Quiet lane", service: "Alley", pedestrian: "Footpath" };
const AREA_LABEL: Record<string, string> = { park: "Park", water: "Water", pedestrian: "Square / plaza", parking: "Car park", grass: "Grass",
  wood: "Woods", sand: "Beach", cemetery: "Cemetery", residential: "Homes (land use)", commercial: "Offices (land use)", retail: "Shops (land use)",
  industrial: "Industry (land use)" };
// building presets: [label, width m, depth m, category, levels]
const PRESETS: Array<[string, number, number, string, number]> = [
  ["House", 10, 12, "house", 2], ["Shop", 14, 18, "retail", 2], ["Apartments", 22, 30, "apartment", 5],
  ["Restaurant", 16, 20, "restaurant", 1], ["Office tower", 28, 28, "office", 20], ["Warehouse", 40, 60, "warehouse", 1],
];
// land plot presets: [label, width m, depth m]
const PLOTS: Array<[string, number, number]> = [["Small 20×30", 20, 30], ["Medium 30×40", 30, 40], ["Large 50×50", 50, 50], ["Big 80×60", 80, 60]];
const MARKET_LABEL: Record<Market, string> = { sale: "For sale", rent: "For rent only", none: "Not available" };
const SNAP_PX = 13;
const money = (n: number): string => "$" + Math.round(n).toLocaleString("en-US");

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export class CityEditor {
  private open = false;
  private allowedMe = false;
  private allowedWorld = false;
  private readonly layer: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly bar: HTMLElement;
  private readonly panel: HTMLElement;
  private readonly button: HTMLButtonElement;
  private tool: Tool = "select";
  private feats: Feats | null = null;
  private featsKey = "";
  private sel: Sel | null = null;
  private draft: number[] = [];               // lon, lat, ... of the shape being drawn
  private rotation = 0;                       // degrees, for presets and turning
  private preset = 0;                         // -1: draw the outline
  private roadKind = "residential";
  private areaKind = "park";
  private placeKind = "shop";
  private plot = 1;                           // land preset (-1: draw the outline)
  private market: Market = "sale";            // the status new buildings and plots get, and the Market tool sets
  private picked = new Set<number>();         // the Market tool's picked buildings
  private outline = false;                    // the Market tool draws an outline instead of picking
  private selMarket: MarketInfo | null = null;    // the selected building's market as players see it
  private hover: [number, number] | null = null;    // screen point under the mouse
  private snap: [number, number] | null = null;     // lon, lat a road point would snap to
  private moving: { from: [number, number]; to: [number, number] } | null = null;
  private moveTo: FBuilding | null = null;    // the held building whose owner is being moved (waiting for a lot)
  private busy = false;
  private status = "";
  private space = false;
  private panelHtml = "";

  constructor(private readonly map: GameMap) {
    const st = document.createElement("style");
    st.textContent = CSS;
    document.head.append(st);
    this.layer = document.createElement("canvas");
    this.layer.id = "city-edit-layer";
    this.layer.hidden = true;
    document.body.append(this.layer);
    this.ctx = this.layer.getContext("2d")!;
    this.button = document.createElement("button");
    this.button.id = "city-edit-open";
    this.button.type = "button";
    this.button.title = "Edit the map";
    this.button.innerHTML = `<span aria-hidden="true">✎</span> Edit map`;
    this.button.hidden = true;
    this.button.addEventListener("click", () => this.toggle(true));
    document.body.append(this.button);
    this.bar = document.createElement("div");
    this.bar.id = "city-edit-bar";
    this.bar.hidden = true;
    this.bar.innerHTML = [
      ["select", "Select", "⬚"], ["road", "Road", "╱"], ["building", "Building", "▦"], ["area", "Area", "◩"], ["place", "Place", "◉"], ["district", "District", "⬡"],
      ["land", "Land", "▭"], ["market", "Market", "$"],
    ].map(([t, l, i], n) => `<button type="button" data-tool="${t}" title="${l} (${n + 1})"><b>${i}</b><span>${l}</span></button>`).join("")
      + `<i></i><button type="button" data-act="undo" title="Undo (Ctrl+Z)"><b>↶</b><span>Undo</span></button>`
      + `<button type="button" data-act="redo" title="Redo (Ctrl+Shift+Z)"><b>↷</b><span>Redo</span></button>`
      + `<button type="button" data-act="close" title="Close the editor (Esc twice)"><b>✕</b><span>Done</span></button>`;
    document.body.append(this.bar);
    this.panel = document.createElement("div");
    this.panel.id = "city-edit-panel";
    this.panel.hidden = true;
    document.body.append(this.panel);
    this.bar.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
      if (!b) return;
      if (b.dataset.tool) this.setTool(b.dataset.tool as Tool);
      else if (b.dataset.act === "undo") void this.undo(false);
      else if (b.dataset.act === "redo") void this.undo(true);
      else if (b.dataset.act === "close") this.toggle(false);
    });
    this.panel.addEventListener("click", (e) => this.onPanelClick(e));
    this.panel.addEventListener("change", (e) => this.onPanelChange(e));
    this.bindInput();
    map.onFrame(() => this.redraw());
    window.addEventListener("resize", () => this.resize());
    window.setInterval(() => { if (this.open) void this.loadFeatures(); }, 700);
  }

  // Whether this player may edit: from /api/me (staff.perms) and from the server's world answer; either is enough to
  // show the button (the server decides each call anyway).
  allowFromMe(perms: string[] | undefined | null): void { this.allowedMe = !!perms?.includes("map.edit"); this.showButton(); }
  allowFromWorld(editor: boolean | undefined): void { this.allowedWorld = !!editor; this.showButton(); }
  private showButton(): void {
    const ok = (this.allowedMe || this.allowedWorld) && this.map.isCity;
    this.button.hidden = !ok || this.open;
    if (!ok && this.open) this.toggle(false);
  }
  get isOpen(): boolean { return this.open; }

  toggle(on: boolean): void {
    this.open = on;
    this.layer.hidden = !on;
    this.bar.hidden = !on;
    this.panel.hidden = !on;
    document.body.classList.toggle("city-editing", on);
    this.showButton();
    this.draft = []; this.sel = null; this.moveTo = null; this.moving = null; this.picked.clear(); this.selMarket = null;
    if (on) {
      this.resize();
      this.setTool("select");
      void this.loadFeatures(true);
    }
    this.map.requestDraw();
  }

  private setTool(t: Tool): void {
    this.tool = t;
    this.draft = [];
    this.snap = null;
    if (t !== "select" && t !== "district") this.sel = null;
    this.moveTo = null;
    if (t !== "market") { this.picked.clear(); this.outline = false; }
    for (const b of this.bar.querySelectorAll<HTMLButtonElement>("[data-tool]")) b.classList.toggle("on", b.dataset.tool === t);
    this.renderPanel();
    this.map.requestDraw();
  }

  private resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.layer.width = Math.round(window.innerWidth * dpr);
    this.layer.height = Math.round(window.innerHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.map.requestDraw();
  }

  // ---- data

  private async loadFeatures(force = false): Promise<void> {
    if (this.busy && !force) return;
    if (this.map.zoomLevel < 14.5) {
      if (this.feats) { this.feats = null; this.featsKey = ""; this.renderPanel(); }
      return;
    }
    const [w, n] = this.map.lonLatAt(-40, -40), [e, s] = this.map.lonLatAt(window.innerWidth + 40, window.innerHeight + 40);
    const cx = (w + e) / 2, cy = (s + n) / 2, hw = Math.min(0.0148, (e - w) / 2), hh = Math.min(0.0148, (n - s) / 2);
    const box = [cx - hw, cy - hh, cx + hw, cy + hh].map((v) => Number(v.toFixed(5)));
    const key = box.join(",");
    if (!force && key === this.featsKey) return;
    this.featsKey = key;
    try {
      const f = await Api.post<Feats>("/api/places/city/features", { bbox: box });
      if (this.featsKey !== key) return;
      this.feats = f;
      // keep the selection pointing at the fresh copy
      if (this.sel) {
        const list = this.listOf(this.sel.t) as Array<{ id: number }>;
        const again = list.find((x) => x.id === this.sel!.f.id);
        this.sel = again ? ({ t: this.sel.t, f: again } as Sel) : null;
      }
      this.renderPanel();
      this.map.requestDraw();
    } catch (e) {
      this.say((e as Error).message, true);
    }
  }
  private listOf(t: Sel["t"]): unknown[] {
    const f = this.feats;
    if (!f) return [];
    return t === "road" ? f.roads : t === "area" ? f.areas : t === "building" ? f.buildings : t === "place" ? f.places : t === "poi" ? f.pois : f.districts;
  }

  private async send(body: Record<string, unknown>): Promise<EditReply | null> {
    if (this.busy) return null;
    this.busy = true;
    try {
      const r = await Api.post<EditReply>("/api/places/city/edit", body);
      this.after(r);
      return r;
    } catch (e) {
      this.say((e as Error).message, true);
      return null;
    } finally {
      this.busy = false;
    }
  }
  private after(r: EditReply): void {
    this.say(`${r.op === "undo" ? "Undone: " : r.op === "redo" ? "Redone: " : ""}${r.summary}`);
    if (r.bbox) this.map.refreshBox(r.bbox[0] - 0.0003, r.bbox[1] - 0.0003, r.bbox[2] + 0.0003, r.bbox[3] + 0.0003);
    void this.loadFeatures(true);
  }
  private async undo(redo: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      const r = await Api.post<EditReply>(redo ? "/api/places/city/redo" : "/api/places/city/undo", {});
      this.sel = null;
      this.after(r);
    } catch (e) {
      this.say((e as Error).message, true);
    } finally {
      this.busy = false;
    }
  }
  private say(t: string, bad = false): void {
    this.status = (bad ? "⚠ " : "✓ ") + t;
    const el = this.panel.querySelector(".ce-status");
    if (el) { el.textContent = this.status; el.classList.toggle("bad", bad); }
  }

  // ---- geometry

  private mPerDeg(lat: number): [number, number] { return [111320 * Math.cos((lat * Math.PI) / 180), 110574]; }
  private rect(lon: number, lat: number, w: number, d: number, deg: number): number[] {
    const [mx, my] = this.mPerDeg(lat), a = (deg * Math.PI) / 180, out: number[] = [];
    for (const [x, y] of [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] as Array<[number, number]>) {
      out.push(Number((lon + (x * Math.cos(a) - y * Math.sin(a)) / mx).toFixed(7)), Number((lat + (x * Math.sin(a) + y * Math.cos(a)) / my).toFixed(7)));
    }
    return out;
  }
  private turn(ring: number[], deg: number): number[] {
    let cx = 0, cy = 0;
    const n = ring.length / 2;
    for (let i = 0; i < ring.length; i += 2) { cx += ring[i]!; cy += ring[i + 1]!; }
    cx /= n; cy /= n;
    const [mx, my] = this.mPerDeg(cy), a = (deg * Math.PI) / 180, out: number[] = [];
    for (let i = 0; i < ring.length; i += 2) {
      const x = (ring[i]! - cx) * mx, y = (ring[i + 1]! - cy) * my;
      out.push(Number((cx + (x * Math.cos(a) - y * Math.sin(a)) / mx).toFixed(7)), Number((cy + (x * Math.sin(a) + y * Math.cos(a)) / my).toFixed(7)));
    }
    return out;
  }
  private shift(pts: number[], dlon: number, dlat: number): number[] {
    return pts.map((v, i) => Number((v + (i % 2 === 0 ? dlon : dlat)).toFixed(7)));
  }
  private open3(ring: number[]): number[] {
    // a ring without its closing point (the server closes it)
    const n = ring.length;
    return n >= 4 && ring[0] === ring[n - 2] && ring[1] === ring[n - 1] ? ring.slice(0, n - 2) : ring;
  }
  private inside(pts: number[], x: number, y: number): boolean {
    let c = false;
    for (let i = 0, j = pts.length - 2; i < pts.length; j = i, i += 2) {
      const [xi, yi] = this.map.screenOf(pts[i]!, pts[i + 1]!), [xj, yj] = this.map.screenOf(pts[j]!, pts[j + 1]!);
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    }
    return c;
  }
  private nearLine(pts: number[], x: number, y: number): { d: number; at: [number, number] } {
    let best = { d: Infinity, at: [0, 0] as [number, number] };
    for (let i = 2; i < pts.length; i += 2) {
      const [ax, ay] = this.map.screenOf(pts[i - 2]!, pts[i - 1]!), [bx, by] = this.map.screenOf(pts[i]!, pts[i + 1]!);
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L));
      const px = ax + dx * t, py = ay + dy * t, d = Math.hypot(px - x, py - y);
      if (d < best.d) best = { d, at: [px, py] };
    }
    return best;
  }
  // Where a road point tapped at (x, y) goes: a road's vertex nearby, else the nearest point on a road nearby, else there.
  private snapAt(x: number, y: number): [number, number] {
    let bestV: [number, number] | null = null, dv = SNAP_PX;
    let bestL: [number, number] | null = null, dl = SNAP_PX;
    const pts: number[][] = (this.feats?.roads ?? []).map((r) => r.pts);
    if (this.draft.length >= 4) pts.push(this.draft);
    for (const p of pts) {
      for (let i = 0; i < p.length; i += 2) {
        const [sx, sy] = this.map.screenOf(p[i]!, p[i + 1]!), d = Math.hypot(sx - x, sy - y);
        if (d < dv) { dv = d; bestV = [p[i]!, p[i + 1]!]; }
      }
      const n = this.nearLine(p, x, y);
      if (n.d < dl) { dl = n.d; bestL = this.map.lonLatAt(n.at[0], n.at[1]); }
    }
    const at = bestV ?? bestL ?? this.map.lonLatAt(x, y);
    return [Number(at[0].toFixed(7)), Number(at[1].toFixed(7))];
  }

  private hit(x: number, y: number): Sel | null {
    const f = this.feats;
    if (!f) return null;
    for (const p of f.places) { const [sx, sy] = this.map.screenOf(p.lon, p.lat); if (Math.hypot(sx - x, sy - y) < 14) return { t: "place", f: p }; }
    for (const p of f.pois) { const [sx, sy] = this.map.screenOf(p.lon, p.lat); if (Math.hypot(sx - x, sy - y) < 16) return { t: "poi", f: p }; }
    if (this.tool === "district") {
      for (const d of f.districts) if (this.inside(d.rings[0]!, x, y)) return { t: "district", f: d };
      return null;
    }
    for (const b of f.buildings) if (this.inside(b.ring, x, y)) return { t: "building", f: b };
    let road: FRoad | null = null, rd = 9;
    for (const r of f.roads) { const d = this.nearLine(r.pts, x, y).d; if (d < rd) { rd = d; road = r; } }
    if (road) return { t: "road", f: road };
    const areas = [...f.areas].sort((a, b) => a.m2 - b.m2);
    for (const a of areas) if (this.inside(a.rings[0]!, x, y)) return { t: "area", f: a };
    return null;
  }

  // ---- input

  private bindInput(): void {
    const L = this.layer;
    const ptrs = new Map<number, { x: number; y: number }>();
    let start: { x: number; y: number; t: number; button: number } | null = null;
    let last: { x: number; y: number } | null = null;
    let pinch: { d: number; z: number; mx: number; my: number } | null = null;
    let panning = false, dragSel = false, moved = false, lastTap = { x: -99, y: -99, t: 0 };
    L.addEventListener("contextmenu", (e) => e.preventDefault());
    L.addEventListener("wheel", (e) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.map.zoomAt(e.clientX, e.clientY, this.map.zoomLevel - delta * 0.0022);
    }, { passive: false });
    L.addEventListener("pointerdown", (e) => {
      L.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (ptrs.size === 2) {
        const [a, b] = [...ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: this.map.zoomLevel, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        start = null; dragSel = false; panning = false; this.moving = null;
        return;
      }
      start = { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button };
      last = { x: e.clientX, y: e.clientY };
      moved = false;
      panning = e.button === 1 || e.button === 2 || this.space;
      dragSel = false;
      if (!panning && this.tool === "select" && this.sel && this.sel.t !== "district" && this.selHit(e.clientX, e.clientY)) {
        dragSel = true;
        const at = this.map.lonLatAt(e.clientX, e.clientY);
        this.moving = { from: at, to: at };
      }
    });
    L.addEventListener("pointermove", (e) => {
      this.hover = [e.clientX, e.clientY];
      if (this.tool === "road" || (this.tool === "building" && this.preset >= 0) || (this.tool === "land" && this.plot >= 0) || this.draft.length) {
        this.snap = this.tool === "road" ? this.snapAt(e.clientX, e.clientY) : null;
        this.map.requestDraw();
      }
      if (!ptrs.has(e.pointerId)) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && ptrs.size === 2) {
        const [a, b] = [...ptrs.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 0 && pinch.d > 0) this.map.zoomAt(pinch.mx, pinch.my, pinch.z + Math.log2(d / pinch.d));
        return;
      }
      if (!start || !last) return;
      if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) moved = true;
      if (!moved) return;
      if (dragSel && this.moving) {
        this.moving.to = this.map.lonLatAt(e.clientX, e.clientY);
        this.map.requestDraw();
      } else {
        panning = true;
        this.map.panBy(e.clientX - last.x, e.clientY - last.y);
      }
      last = { x: e.clientX, y: e.clientY };
    });
    const end = (e: PointerEvent): void => {
      ptrs.delete(e.pointerId);
      if (ptrs.size > 0) return;
      if (pinch) { pinch = null; return; }
      const s = start;
      start = null;
      if (!s) return;
      if (dragSel && moved && this.moving) { void this.finishMove(); dragSel = false; return; }
      this.moving = null;
      dragSel = false;
      if (moved || panning || e.type !== "pointerup") return;
      const now = performance.now();
      const dbl = now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 12;
      lastTap = { x: e.clientX, y: e.clientY, t: now };
      void this.tap(e.clientX, e.clientY, dbl);
    };
    L.addEventListener("pointerup", end);
    L.addEventListener("pointercancel", end);
    window.addEventListener("keydown", (e) => {
      if (!this.open) return;
      const typing = (e.target as HTMLElement | null)?.closest?.("input, select, textarea");
      if (e.key === " " && !typing) { this.space = true; e.preventDefault(); return; }
      if ((e.ctrlKey || e.metaKey) && (e.key === "z" || e.key === "Z")) { e.preventDefault(); void this.undo(e.shiftKey); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === "y") { e.preventDefault(); void this.undo(true); return; }
      if (typing) { if (e.key === "Enter") (e.target as HTMLElement).blur(); return; }
      if (e.key === "Escape") {
        if (this.draft.length) this.draft = [];
        else if (this.moveTo) this.moveTo = null;
        else if (this.sel) this.sel = null;
        else this.toggle(false);
        this.renderPanel(); this.map.requestDraw();
      } else if (e.key === "Enter") void this.finishDraft();
      else if (e.key === "Backspace" && this.draft.length) { this.draft = this.draft.slice(0, -2); this.map.requestDraw(); e.preventDefault(); }
      else if ((e.key === "Delete" || e.key === "Backspace") && this.sel) { void this.remove(); e.preventDefault(); }
      else if (e.key === "r" || e.key === "R") {
        const d = e.shiftKey ? -15 : 15;
        if ((this.tool === "building" || this.tool === "land") && !this.sel) { this.rotation = (this.rotation + d + 360) % 360; this.renderPanel(); this.map.requestDraw(); }
        else if (this.sel?.t === "building") void this.send({ op: "building.update", id: this.sel.f.id, ring: this.open3(this.turn(this.sel.f.ring, d)) });
      } else if (/^[1-8]$/.test(e.key)) this.setTool((["select", "road", "building", "area", "place", "district", "land", "market"] as Tool[])[Number(e.key) - 1]!);
    });
    window.addEventListener("keyup", (e) => { if (e.key === " ") this.space = false; });
  }

  private selHit(x: number, y: number): boolean {
    const h = this.hit(x, y);
    return !!h && !!this.sel && h.t === this.sel.t && h.f.id === this.sel.f.id;
  }

  private async tap(x: number, y: number, dbl: boolean): Promise<void> {
    const at = this.map.lonLatAt(x, y);
    const lon = Number(at[0].toFixed(7)), lat = Number(at[1].toFixed(7));
    if (this.moveTo) {
      const h = this.hit(x, y);
      if (h?.t !== "building" || h.f.id === this.moveTo.id) { this.say("Tap the lot its owner moves to", true); return; }
      const from = this.moveTo;
      this.moveTo = null;
      const r = await this.send({ op: "building.delete", id: from.id, move_to: h.f.id });
      if (r) this.sel = null;
      this.renderPanel();
      return;
    }
    switch (this.tool) {
      case "select": {
        this.sel = this.hit(x, y);
        this.selMarket = null;
        this.renderPanel();
        if (this.sel) void this.loadFeatures(true);   // (fresh: whether it is owned may have changed since)
        if (this.sel?.t === "building") void this.loadMarket(this.sel.f.id);
        break;
      }
      case "land": {
        if (this.plot >= 0) {
          const [, w, d] = PLOTS[this.plot]!;
          await this.send(this.landBody(this.rect(lon, lat, w, d, this.rotation)));
        } else {
          this.draft.push(lon, lat);
          if (dbl && this.draft.length >= 6) void this.finishDraft();
        }
        break;
      }
      case "market": {
        if (this.outline) {
          this.draft.push(lon, lat);
          if (dbl && this.draft.length >= 6) void this.finishDraft();
          break;
        }
        const h = this.hit(x, y);
        if (h?.t === "building") { if (this.picked.has(h.f.id)) this.picked.delete(h.f.id); else this.picked.add(h.f.id); }
        break;
      }
      case "road": {
        const p = this.snapAt(x, y);
        const n = this.draft.length;
        if (n >= 2 && Math.abs(this.draft[n - 2]! - p[0]) < 1e-7 && Math.abs(this.draft[n - 1]! - p[1]) < 1e-7) { void this.finishDraft(); return; }
        this.draft.push(p[0], p[1]);
        if (dbl && this.draft.length >= 4) { void this.finishDraft(); return; }
        break;
      }
      case "building": {
        if (this.preset >= 0) {
          const [, w, d, cat, lv] = PRESETS[this.preset]!;
          const r = await this.send({ op: "building.add", category: this.val("ce-cat") || cat, levels: Number(this.val("ce-levels")) || lv,
            market: this.newMarket(), ring: this.rect(lon, lat, w, d, this.rotation) });
          void r;
        } else {
          this.draft.push(lon, lat);
          if (dbl && this.draft.length >= 6) void this.finishDraft();
        }
        break;
      }
      case "area": case "district": {
        if (this.tool === "district" && this.draft.length === 0) {
          const h = this.hit(x, y);
          if (h) { this.sel = h; this.renderPanel(); this.map.requestDraw(); return; }
        }
        this.sel = null;
        this.draft.push(lon, lat);
        if (dbl && this.draft.length >= 6) void this.finishDraft();
        break;
      }
      case "place": {
        const kind = this.placeKind;
        const name = this.val("ce-name");
        const body: Record<string, unknown> = { op: "place.add", kind, lon, lat };
        if (name) body.name = name;
        if (kind === "raid") { body.rarity = this.val("ce-rarity") || "common"; body.radius = Number(this.val("ce-radius")) || 260; body.danger = Number(this.val("ce-danger")) || 1; }
        await this.send(body);
        break;
      }
    }
    this.renderPanel();
    this.map.requestDraw();
  }

  private async finishDraft(): Promise<void> {
    const d = this.draft;
    if (this.tool === "road") {
      if (d.length < 4) { this.say("A road needs two points", true); return; }
      const body: Record<string, unknown> = { op: "road.add", kind: this.roadKind, pts: d };
      const name = this.val("ce-name");
      if (name) body.name = name;
      if (await this.send(body)) this.draft = [];
    } else if (this.tool === "building") {
      if (d.length < 6) { this.say("Tap at least three corners", true); return; }
      if (await this.send({ op: "building.add", category: this.val("ce-cat") || "house", levels: Number(this.val("ce-levels")) || 1, market: this.newMarket(), ring: d })) this.draft = [];
    } else if (this.tool === "land") {
      if (d.length < 6) { this.say("Tap at least three corners", true); return; }
      if (await this.send(this.landBody(d))) this.draft = [];
    } else if (this.tool === "market") {
      if (d.length < 6) { this.say("Tap at least three corners around the buildings", true); return; }
      if (await this.send({ op: "market.bulk", market: this.market, rings: [d] })) { this.draft = []; this.outline = false; }
    } else if (this.tool === "area") {
      if (d.length < 6) { this.say("Tap at least three corners", true); return; }
      const body: Record<string, unknown> = { op: "area.add", kind: this.areaKind, rings: [d] };
      const name = this.val("ce-name");
      if (name) body.name = name;
      if (await this.send(body)) this.draft = [];
    } else if (this.tool === "district") {
      const name = this.val("ce-name");
      if (!name) { this.say("Give the district a name first", true); return; }
      if (d.length < 6) { this.say("Tap at least three corners", true); return; }
      if (await this.send({ op: "district.add", name, rings: [d] })) this.draft = [];
    }
    this.renderPanel();
    this.map.requestDraw();
  }

  private async finishMove(): Promise<void> {
    const m = this.moving, s = this.sel;
    this.moving = null;
    if (!m || !s) return;
    const dl = m.to[0] - m.from[0], dt = m.to[1] - m.from[1];
    if (Math.abs(dl) + Math.abs(dt) < 1e-7) return;
    if (s.t === "building") await this.send({ op: "building.update", id: s.f.id, ring: this.open3(this.shift(s.f.ring, dl, dt)) });
    else if (s.t === "road") await this.send({ op: "road.update", id: s.f.id, pts: this.shift(s.f.pts, dl, dt) });
    else if (s.t === "area") await this.send({ op: "area.update", id: s.f.id, rings: s.f.rings.map((r) => this.open3(this.shift(r, dl, dt))) });
    else if (s.t === "poi" && s.f.kind === "raid") await this.send({ op: "place.move", id: s.f.id, lon: s.f.lon + dl, lat: s.f.lat + dt });
    else if (s.t === "poi" && s.f.kind === "spawn") await this.send({ op: "place.add", kind: "spawn", lon: s.f.lon + dl, lat: s.f.lat + dt });
    else this.say("Places on buildings move with a new place: remove this one and add it where you want it", true);
    this.map.requestDraw();
  }

  private async remove(): Promise<void> {
    const s = this.sel;
    if (!s) return;
    if (s.t === "building" && s.f.held) { this.say(`It cannot be removed: ${s.f.held}. Use "Move its owner" first.`, true); return; }
    const body: Record<string, unknown> =
      s.t === "road" ? { op: "road.delete", id: s.f.id } : s.t === "building" ? { op: "building.delete", id: s.f.id }
      : s.t === "area" ? { op: "area.delete", id: s.f.id } : s.t === "district" ? { op: "district.delete", id: s.f.id }
      : s.t === "place" ? { op: "place.delete", id: s.f.id, table: "venue" } : { op: "place.delete", id: s.f.id, table: "poi" };
    if (await this.send(body)) { this.sel = null; this.renderPanel(); }
  }

  // ---- the panel

  private val(id: string): string { return (this.panel.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)?.value ?? "").trim(); }
  private newMarket(): Market { return (this.val("ce-market") as Market) || this.market; }
  // a plot: its outline, the status (for sale or not available) and a price if one is typed
  private landBody(ring: number[]): Record<string, unknown> {
    const body: Record<string, unknown> = { op: "land.add", ring, market: this.newMarket() === "none" ? "none" : "sale" };
    const price = Number(this.val("ce-price"));
    if (price > 0) body.price = price;
    return body;
  }
  private async loadMarket(id: number): Promise<void> {
    try {
      const m = await Api.get<MarketInfo>(`/api/places/city/market/${id}`);
      if (this.sel?.t === "building" && this.sel.f.id === id) { this.selMarket = m; this.renderPanel(); }
    } catch { /* the panel works without it */ }
  }
  private marketOptions(cur: Market, rentable: boolean, land: boolean): string {
    return (["sale", "rent", "none"] as Market[]).filter((m) => !(land && m === "rent"))
      .map((m) => `<option value="${m}"${m === cur ? " selected" : ""}${m === "rent" && !rentable ? " disabled" : ""}>${MARKET_LABEL[m]}${m === "rent" && !rentable ? " (homes only)" : ""}</option>`).join("");
  }
  private options(list: string[], cur: string, label: (k: string) => string = (k) => k): string {
    return list.map((k) => `<option value="${esc(k)}"${k === cur ? " selected" : ""}>${esc(label(k))}</option>`).join("");
  }

  private renderPanel(): void {
    if (!this.open) return;
    const k = this.feats?.kinds;
    const parts: string[] = [];
    if (!this.feats) {
      parts.push(`<p class="ce-hint">${this.map.zoomLevel < 14.5 ? "Zoom in closer to edit." : "Loading…"}</p>`);
    } else if (this.moveTo) {
      parts.push(`<h4>Move the owner of P-${this.moveTo.id}</h4><p class="ce-hint">Tap the lot they move to. Their property keeps everything and takes that lot's place; this building goes. Esc to stop.</p>`);
    } else if (this.sel && (this.tool === "select" || this.tool === "district")) {
      parts.push(this.selPanel(this.sel, k!));
    } else if (this.tool === "select") {
      parts.push(`<p class="ce-hint">Tap something to change it. Drag a selected thing to move it. Drag the map to pan.</p>`);
    } else if (this.tool === "road") {
      parts.push(`<h4>New road</h4><label>Kind <select id="ce-roadkind">${this.options(k!.roads, this.roadKind, (x) => ROAD_LABEL[x] ?? x)}</select></label>
        <label>Name <input id="ce-name" maxlength="60" placeholder="(none)"></label>
        <p class="ce-hint">Tap points; it snaps to roads near it. Tap the last point again, double-tap or press Enter to finish.</p>
        <div class="ce-row"><button type="button" data-do="finish" class="gold">Finish road</button><button type="button" data-do="cancel">Cancel</button></div>`);
    } else if (this.tool === "building") {
      parts.push(`<h4>New building</h4><div class="ce-presets">${PRESETS.map(([l], i) => `<button type="button" data-preset="${i}" class="${i === this.preset ? "on" : ""}">${l}</button>`).join("")}<button type="button" data-preset="-1" class="${this.preset < 0 ? "on" : ""}">Draw</button></div>
        <label>Kind <select id="ce-cat">${this.options(k!.buildings, PRESETS[Math.max(0, this.preset)]![3])}</select></label>
        <label>Levels <input id="ce-levels" type="number" min="1" max="80" value="${PRESETS[Math.max(0, this.preset)]![4]}"></label>
        <label>Market <select id="ce-market">${this.marketOptions(this.market, true, false)}</select></label>
        ${this.preset >= 0 ? `<div class="ce-row"><button type="button" data-do="rot-">⟲ 15°</button><span>${this.rotation}°</span><button type="button" data-do="rot+">⟳ 15°</button></div><p class="ce-hint">Tap to put it down (R turns it).</p>`
          : `<p class="ce-hint">Tap its corners, then Finish.</p><div class="ce-row"><button type="button" data-do="finish" class="gold">Finish building</button><button type="button" data-do="cancel">Cancel</button></div>`}`);
    } else if (this.tool === "area") {
      parts.push(`<h4>New area</h4><label>Kind <select id="ce-areakind">${this.options(k!.areas, this.areaKind, (x) => AREA_LABEL[x] ?? x)}</select></label>
        <label>Name <input id="ce-name" maxlength="60" placeholder="(none)"></label>
        <p class="ce-hint">Tap its corners, then Finish.</p><div class="ce-row"><button type="button" data-do="finish" class="gold">Finish area</button><button type="button" data-do="cancel">Cancel</button></div>`);
    } else if (this.tool === "place") {
      const opts = [...k!.places.map((p) => p.code), "raid", "spawn"];
      const label = (c: string): string => c === "raid" ? "Raid zone" : c === "spawn" ? "Where newcomers start" : k!.places.find((p) => p.code === c)?.label ?? c;
      parts.push(`<h4>New place</h4><label>Kind <select id="ce-placekind">${this.options(opts, this.placeKind, label)}</select></label>
        <label>Name <input id="ce-name" maxlength="60" placeholder="${this.placeKind === "raid" ? "needed" : "(made up for you)"}"></label>
        ${this.placeKind === "raid" ? `<label>Rarity <select id="ce-rarity">${this.options(["common", "uncommon", "rare", "legendary"], "common")}</select></label>
        <label>Half-width (m) <input id="ce-radius" type="number" min="120" max="600" value="260"></label><label>Danger <input id="ce-danger" type="number" min="1" max="3" value="1"></label>` : ""}
        <p class="ce-hint">${this.placeKind === "raid" || this.placeKind === "spawn" ? "Tap where it goes." : "Tap the building it goes in."}</p>`);
    } else if (this.tool === "land") {
      const lim = this.feats.market;
      parts.push(`<h4>Land for sale</h4><div class="ce-presets">${PLOTS.map(([l], i) => `<button type="button" data-plot="${i}" class="${i === this.plot ? "on" : ""}">${l}</button>`).join("")}<button type="button" data-plot="-1" class="${this.plot < 0 ? "on" : ""}">Draw</button></div>
        <label>Market <select id="ce-market">${this.marketOptions(this.market === "rent" ? "sale" : this.market, false, true)}</select></label>
        <label>Price ($) <input id="ce-price" type="number" min="0" step="1000" placeholder="by its area"></label>
        <p class="ce-hint">An empty plot players can buy${lim ? `, priced by its area (${lim.minM2}–${lim.maxM2.toLocaleString()} m²)` : ""}. Not on a building, a road or water.</p>
        ${this.plot >= 0 ? `<div class="ce-row"><button type="button" data-do="rot-">⟲ 15°</button><span>${this.rotation}°</span><button type="button" data-do="rot+">⟳ 15°</button></div><p class="ce-hint">Tap to put it down (R turns it).</p>`
          : `<p class="ce-hint">Tap its corners, then Finish.</p><div class="ce-row"><button type="button" data-do="finish" class="gold">Finish plot</button><button type="button" data-do="cancel">Cancel</button></div>`}`);
    } else if (this.tool === "market") {
      const max = this.feats.market?.bulkMax ?? 500;
      parts.push(`<h4>Market: many at once</h4>
        <label>Set to <select id="ce-bulk">${this.marketOptions(this.market, true, false)}</select></label>
        <div class="ce-presets"><button type="button" data-do="pick" class="${this.outline ? "" : "on"}">Tap buildings</button><button type="button" data-do="outline" class="${this.outline ? "on" : ""}">Draw an outline</button></div>
        ${this.outline ? `<p class="ce-hint">Tap corners around the buildings (their centres inside count), then Set. At most ${max}.</p>
          <div class="ce-row"><button type="button" data-do="finish" class="gold">Set in outline</button><button type="button" data-do="cancel">Cancel</button></div>`
          : `<p class="ce-hint">Tap buildings to pick them (tap again to drop one). <b class="ce-count">${this.picked.size}</b> picked.</p>
          <div class="ce-row"><button type="button" data-do="bulk" class="gold"${this.picked.size ? "" : " disabled"}>Set ${this.picked.size || ""} picked</button><button type="button" data-do="clearpick">Clear</button></div>`}
        <p class="ce-hint">For rent only goes to homes (houses and small apartment buildings); the rest are skipped. Owners keep their buildings: it applies once one is free.</p>`);
    } else if (this.tool === "district") {
      parts.push(`<h4>Districts</h4><p class="ce-hint">Tap a district to rename or remove it, or give a name and tap the corners of a new one.</p>
        <label>Name <input id="ce-name" maxlength="60"></label><div class="ce-row"><button type="button" data-do="finish" class="gold">Finish district</button><button type="button" data-do="cancel">Cancel</button></div>`);
    }
    parts.push(`<p class="ce-status">${esc(this.status)}</p>`);
    // The panel is drawn again only when what it shows changes (not on every fresh load of the map's features), so
    // what is being typed in it is kept; the status line alone is updated otherwise.
    const html = parts.slice(0, -1).join("");
    if (html === this.panelHtml) {
      const st = this.panel.querySelector(".ce-status");
      if (st) st.textContent = this.status;
      return;
    }
    this.panelHtml = html;
    this.panel.innerHTML = parts.join("");
  }

  private selPanel(s: Sel, k: Kinds): string {
    const del = `<button type="button" data-do="delete" class="danger">Remove</button>`;
    if (s.t === "road") {
      return `<h4>Road #${s.f.id}</h4><label>Kind <select id="ce-sel-kind">${this.options(k.roads, s.f.kind, (x) => ROAD_LABEL[x] ?? x)}</select></label>
        <label>Name <input id="ce-sel-name" maxlength="60" value="${esc(s.f.name ?? "")}"></label>
        <label>One way <select id="ce-sel-oneway">${this.options(["0", "1", "-1"], String(s.f.oneway), (x) => x === "0" ? "Both ways" : x === "1" ? "Along it" : "Against it")}</select></label>
        <div class="ce-row"><button type="button" data-do="save" class="gold">Save</button>${del}</div>`;
    }
    if (s.t === "building") {
      const f = s.f, land = f.category === "land", cur: Market = f.market ?? (f.forSale ? "sale" : "none");
      const held = f.held ? `<p class="ce-held">🔒 ${esc(f.held)}: it can be moved or turned, not removed, resized or changed in kind. Its market applies once it is free.</p>` : "";
      const m = this.selMarket && this.selMarket.id === f.id ? this.selMarket : null;
      const now = m ? (!m.free ? "Owned: on the market again once it is free" : m.market === "sale" ? `For sale ${m.price != null ? money(m.price) : ""}${m.priceSet ? " (its own price)" : ""}`
        : m.market === "rent" ? `For rent${m.rent ? ` ${money(m.rent.perHour)}/hour (${esc(m.rent.label.toLowerCase())})` : ""}` : "Not available") : "";
      return `<h4>${land ? "Land plot" : "Building"} P-${f.id}</h4>${held}<p class="ce-hint">${esc([f.number, f.street].filter(Boolean).join(" ") || "no address")} · ${f.m2} m²</p>
        ${land ? "" : `<label>Kind <select id="ce-sel-kind"${f.held ? " disabled" : ""}>${this.options(k.buildings, f.category)}</select></label>
        <label>Levels <input id="ce-sel-levels" type="number" min="1" max="80" value="${f.levels}"${f.held ? " disabled" : ""}></label>`}
        <label>Market <select id="ce-sel-market">${this.marketOptions(cur, f.rentable ?? false, land)}</select></label>
        <label>Price ($) <input id="ce-sel-price" type="number" min="0" step="1000" value="${f.price ?? ""}" placeholder="usual rules"></label>
        ${now ? `<p class="ce-market">${now}</p>` : ""}
        <label>Street <input id="ce-sel-street" maxlength="60" value="${esc(f.street ?? "")}"></label><label>Number <input id="ce-sel-number" maxlength="8" value="${esc(f.number ?? "")}"></label>
        <div class="ce-row"><button type="button" data-do="rot-">⟲ 15°</button><button type="button" data-do="rot+">⟳ 15°</button></div>
        <div class="ce-row"><button type="button" data-do="save" class="gold">Save</button>${f.held ? `<button type="button" data-do="moveowner">Move its owner…</button>` : del}</div>`;
    }
    if (s.t === "area") {
      return `<h4>${esc(AREA_LABEL[s.f.kind] ?? s.f.kind)} #${s.f.id}</h4><p class="ce-hint">${s.f.m2.toLocaleString()} m²</p>
        <label>Kind <select id="ce-sel-kind">${this.options(k.areas, s.f.kind, (x) => AREA_LABEL[x] ?? x)}</select></label>
        <label>Name <input id="ce-sel-name" maxlength="60" value="${esc(s.f.name ?? "")}"></label>
        <div class="ce-row"><button type="button" data-do="save" class="gold">Save</button>${del}</div>`;
    }
    if (s.t === "district") {
      return `<h4>District</h4><label>Name <input id="ce-sel-name" maxlength="60" value="${esc(s.f.name)}"></label>
        <div class="ce-row"><button type="button" data-do="save" class="gold">Save</button>${del}</div>`;
    }
    if (s.t === "place") {
      return `<h4>${esc(s.f.name)}</h4><p class="ce-hint">${esc(k.places.find((p) => p.code === s.f.kind)?.label ?? s.f.kind)} in P-${s.f.building}</p>
        ${s.f.held ? `<p class="ce-held">🔒 ${esc(s.f.held)}</p>` : `<div class="ce-row">${del}</div>`}`;
    }
    return `<h4>${esc(s.f.kind === "raid" ? "Raid zone" : "Start point")}: ${esc(s.f.name)}</h4><p class="ce-hint">Drag it to move it.</p>
      ${s.f.kind === "raid" ? `<div class="ce-row">${del}</div>` : ""}`;
  }

  private onPanelChange(e: Event): void {
    const t = e.target as HTMLSelectElement;
    if (t.id === "ce-roadkind") this.roadKind = t.value;
    else if (t.id === "ce-areakind") this.areaKind = t.value;
    else if (t.id === "ce-market" || t.id === "ce-bulk") this.market = t.value as Market;
    else if (t.id === "ce-placekind") { this.placeKind = t.value; (document.activeElement as HTMLElement | null)?.blur(); this.renderPanel(); }
  }

  private onPanelClick(e: Event): void {
    const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
    if (!b) return;
    if (b.dataset.preset) { this.preset = Number(b.dataset.preset); this.draft = []; this.renderPanel(); this.map.requestDraw(); return; }
    if (b.dataset.plot) { this.plot = Number(b.dataset.plot); this.draft = []; this.renderPanel(); this.map.requestDraw(); return; }
    const s = this.sel;
    switch (b.dataset.do) {
      case "finish": void this.finishDraft(); break;
      case "cancel": this.draft = []; this.map.requestDraw(); break;
      case "rot-": case "rot+": {
        const d = b.dataset.do === "rot+" ? 15 : -15;
        if (s?.t === "building") void this.send({ op: "building.update", id: s.f.id, ring: this.open3(this.turn(s.f.ring, d)) });
        else { this.rotation = (this.rotation + d + 360) % 360; this.renderPanel(); this.map.requestDraw(); }
        break;
      }
      case "delete": void this.remove(); break;
      case "pick": this.outline = false; this.draft = []; this.renderPanel(); this.map.requestDraw(); break;
      case "outline": this.outline = true; this.renderPanel(); this.map.requestDraw(); break;
      case "clearpick": this.picked.clear(); this.renderPanel(); this.map.requestDraw(); break;
      case "bulk": void this.send({ op: "market.bulk", market: (this.val("ce-bulk") as Market) || this.market, ids: [...this.picked] })
        .then((r) => { if (r) { this.picked.clear(); this.renderPanel(); this.map.requestDraw(); } }); break;
      case "moveowner": if (s?.t === "building") { this.moveTo = s.f; this.renderPanel(); } break;
      case "save": {
        if (!s) break;
        if (s.t === "road") void this.send({ op: "road.update", id: s.f.id, kind: this.val("ce-sel-kind"), name: this.val("ce-sel-name"), oneway: Number(this.val("ce-sel-oneway")) });
        else if (s.t === "area") void this.send({ op: "area.update", id: s.f.id, kind: this.val("ce-sel-kind"), name: this.val("ce-sel-name") });
        else if (s.t === "district") void this.send({ op: "district.update", id: s.f.id, name: this.val("ce-sel-name") });
        else if (s.t === "building") {
          const f = s.f, land = f.category === "land";
          const body: Record<string, unknown> = { op: "building.update", id: f.id, street: this.val("ce-sel-street"), number: this.val("ce-sel-number") };
          if (!f.held && !land) { body.category = this.val("ce-sel-kind"); body.levels = Number(this.val("ce-sel-levels")) || 1; }
          // the market and the price only when changed (each is written in the change's summary)
          const mk = this.val("ce-sel-market") as Market, was: Market = f.market ?? (f.forSale ? "sale" : "none");
          if (mk && mk !== was) body.market = mk;
          const price = Math.round(Number(this.val("ce-sel-price")) || 0);
          if (price !== (f.price ?? 0)) body.price = price;
          void this.send(body).then((r) => { if (r) void this.loadMarket(f.id); });
        }
        break;
      }
    }
  }

  // ---- drawing (after each map frame)

  private redraw(): void {
    const c = this.ctx;
    c.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!this.open) return;
    const f = this.feats;
    const path = (pts: number[], close: boolean): void => {
      c.beginPath();
      for (let i = 0; i < pts.length; i += 2) { const [x, y] = this.map.screenOf(pts[i]!, pts[i + 1]!); if (i === 0) c.moveTo(x, y); else c.lineTo(x, y); }
      if (close) c.closePath();
    };
    if (f) {
      // districts, faintly, in the district tool
      if (this.tool === "district") {
        c.setLineDash([6, 6]); c.lineWidth = 1.5; c.strokeStyle = "rgba(120, 200, 255, 0.55)";
        for (const d of f.districts) { path(d.rings[0]!, true); c.stroke(); }
        c.setLineDash([]);
      }
      // road ends and junctions in the road tool
      if (this.tool === "road") {
        c.fillStyle = "rgba(255, 255, 255, 0.35)";
        for (const r of f.roads) for (const i of [0, r.pts.length - 2]) { const [x, y] = this.map.screenOf(r.pts[i]!, r.pts[i + 1]!); c.fillRect(x - 2, y - 2, 4, 4); }
      }
      // raid zones and the start point
      for (const p of f.pois) {
        const [x, y] = this.map.screenOf(p.lon, p.lat);
        c.beginPath(); c.arc(x, y, 9, 0, Math.PI * 2);
        c.fillStyle = p.kind === "spawn" ? "#4fd1c5" : "#e0566b"; c.fill();
        c.strokeStyle = "#fff"; c.lineWidth = 2; c.stroke();
        c.fillStyle = "#fff"; c.font = "700 11px Inter, system-ui, sans-serif"; c.textAlign = "center"; c.fillText(p.kind === "spawn" ? "S" : "R", x, y + 4);
      }
      // held buildings: a small lock
      if (this.map.zoomLevel >= 16.5) {
        c.font = "11px system-ui"; c.textAlign = "center";
        for (const b of f.buildings) if (b.held) { const [x, y] = this.map.screenOf(b.ring[0]!, b.ring[1]!); c.fillText("🔒", x, y); }
      }
    }
    // the selection (moved with the drag while dragging)
    const s = this.sel;
    if (s) {
      const dl = this.moving ? this.moving.to[0] - this.moving.from[0] : 0, dt = this.moving ? this.moving.to[1] - this.moving.from[1] : 0;
      c.lineWidth = 3; c.strokeStyle = "#ffd75e"; c.fillStyle = "rgba(255, 215, 94, 0.18)";
      if (s.t === "road") { path(this.shift(s.f.pts, dl, dt), false); c.stroke(); }
      else if (s.t === "building") { path(this.shift(s.f.ring, dl, dt), true); c.fill(); c.stroke(); }
      else if (s.t === "area" || s.t === "district") { for (const r of s.f.rings) { path(this.shift(r, dl, dt), true); c.fill(); c.stroke(); } }
      else { const [x, y] = this.map.screenOf(s.f.lon + dl, s.f.lat + dt); c.beginPath(); c.arc(x, y, 14, 0, Math.PI * 2); c.stroke(); }
    }
    if (this.moveTo) { c.lineWidth = 3; c.strokeStyle = "#ff6b6b"; path(this.moveTo.ring, true); c.stroke(); }
    // the Market tool: each building's status as a coloured edge, the picked ones filled
    if (f && this.tool === "market") {
      for (const b of f.buildings) {
        const m = b.market ?? (b.forSale ? "sale" : "none"), on = this.picked.has(b.id);
        path(b.ring, true);
        if (on) { c.fillStyle = "rgba(255, 215, 94, 0.35)"; c.fill(); }
        c.lineWidth = on ? 2.5 : 1.4;
        c.strokeStyle = on ? "#ffd75e" : m === "rent" ? "#6c9be0" : m === "none" ? "#7a808a" : b.category === "land" ? "#e0c070" : "#5fbf8f";
        c.stroke();
      }
    }
    // what is being drawn
    const h = this.hover;
    if (this.draft.length) {
      const pts = [...this.draft];
      const tip = this.tool === "road" ? this.snap : h ? this.map.lonLatAt(h[0], h[1]) : null;
      if (tip) pts.push(tip[0], tip[1]);
      c.lineWidth = this.tool === "road" ? 4 : 2; c.strokeStyle = "#4fd1c5"; c.fillStyle = "rgba(79, 209, 197, 0.15)";
      path(pts, this.tool !== "road");
      if (this.tool !== "road") c.fill();
      c.stroke();
      c.fillStyle = "#fff";
      for (let i = 0; i < this.draft.length; i += 2) { const [x, y] = this.map.screenOf(this.draft[i]!, this.draft[i + 1]!); c.beginPath(); c.arc(x, y, 4, 0, Math.PI * 2); c.fill(); }
    }
    if (this.tool === "road" && this.snap && h) {
      const [x, y] = this.map.screenOf(this.snap[0], this.snap[1]);
      c.beginPath(); c.arc(x, y, 7, 0, Math.PI * 2); c.strokeStyle = "#ffffff"; c.lineWidth = 2; c.stroke();
    }
    if (this.tool === "building" && this.preset >= 0 && h && !this.sel) {
      const [lon, lat] = this.map.lonLatAt(h[0], h[1]);
      const [, w, d] = PRESETS[this.preset]!;
      path(this.rect(lon, lat, w, d, this.rotation), true);
      c.fillStyle = "rgba(79, 209, 197, 0.25)"; c.fill(); c.strokeStyle = "#4fd1c5"; c.lineWidth = 2; c.stroke();
    }
    if (this.tool === "land" && this.plot >= 0 && h) {
      const [lon, lat] = this.map.lonLatAt(h[0], h[1]);
      const [, w, d] = PLOTS[this.plot]!;
      path(this.rect(lon, lat, w, d, this.rotation), true);
      c.fillStyle = "rgba(224, 192, 112, 0.22)"; c.fill(); c.setLineDash([6, 4]); c.strokeStyle = "#e0c070"; c.lineWidth = 2; c.stroke(); c.setLineDash([]);
    }
  }
}

const CSS = `
#city-edit-layer { position: fixed; inset: 0; width: 100%; height: 100%; z-index: 15; touch-action: none; cursor: crosshair; }
#city-edit-open { position: fixed; left: 16px; top: 124px; z-index: 19; padding: 8px 14px; border-radius: 18px; border: 1px solid rgba(212,168,67,.6);
  background: rgba(20,26,36,.88); color: #f3e2b0; font: 700 13px Inter, system-ui, sans-serif; cursor: pointer; }
#city-edit-bar { position: fixed; left: 12px; top: 50%; transform: translateY(-50%); z-index: 90; display: flex; flex-direction: column; gap: 4px;
  background: rgba(16,20,28,.94); border: 1px solid #2d3542; border-radius: 14px; padding: 6px; }
#city-edit-bar button { display: flex; flex-direction: column; align-items: center; gap: 1px; min-width: 58px; padding: 6px 4px; border-radius: 10px;
  border: 1px solid transparent; background: none; color: #cfd6df; font: 600 11px Inter, system-ui, sans-serif; cursor: pointer; }
#city-edit-bar button b { font-size: 18px; line-height: 20px; }
#city-edit-bar button.on { background: rgba(79,209,197,.16); border-color: rgba(79,209,197,.6); color: #fff; }
#city-edit-bar i { height: 1px; background: #2d3542; margin: 3px 0; }
#city-edit-panel { position: fixed; left: 96px; top: 120px; z-index: 90; width: 250px; max-height: calc(100vh - 160px); overflow: auto;
  background: rgba(16,20,28,.95); border: 1px solid #2d3542; border-radius: 14px; padding: 12px; color: #dfe5ec; font: 13px Inter, system-ui, sans-serif; }
#city-edit-panel h4 { margin: 0 0 8px; font-size: 14px; }
#city-edit-panel label { display: flex; justify-content: space-between; align-items: center; gap: 8px; margin: 6px 0; }
#city-edit-panel label.ce-check { justify-content: flex-start; }
#city-edit-panel input:not([type=checkbox]), #city-edit-panel select { width: 140px; padding: 5px 7px; border-radius: 8px; border: 1px solid #343d4b; background: #0f1319; color: #e8edf2; }
#city-edit-panel .ce-row { display: flex; gap: 6px; align-items: center; margin-top: 8px; flex-wrap: wrap; }
#city-edit-panel button { padding: 6px 10px; border-radius: 8px; border: 1px solid #3a4352; background: #1b222c; color: #e6ebf0; cursor: pointer; font-weight: 600; }
#city-edit-panel button.gold { background: #d4a843; color: #1a1408; border-color: #d4a843; }
#city-edit-panel button.danger { border-color: #b3261e; color: #ff8a80; }
#city-edit-panel .ce-presets { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 6px; }
#city-edit-panel .ce-presets button.on { border-color: #4fd1c5; color: #fff; background: rgba(79,209,197,.16); }
#city-edit-panel .ce-hint { color: #9aa5b3; margin: 6px 0; }
#city-edit-panel .ce-held { color: #ffcf8a; margin: 6px 0; }
#city-edit-panel .ce-market { color: #cfe3ff; margin: 4px 0 6px; font-weight: 600; }
#city-edit-panel button[disabled] { opacity: .5; cursor: default; }
#city-edit-panel .ce-status { color: #8fe3c2; margin: 10px 0 0; min-height: 16px; }
#city-edit-panel .ce-status.bad { color: #ff8a80; }
body.city-editing #streetbar, body.city-editing #placecard, body.city-editing #vitals, body.city-editing #hotbar,
  body.city-editing #tabbar, body.city-editing #city-edit-open { display: none !important; }
@media (max-width: 700px) {
  #city-edit-open { top: 210px; }
  #city-edit-bar { left: 0; right: 0; top: auto; bottom: 0; transform: none; flex-direction: row; overflow-x: auto; border-radius: 14px 14px 0 0; padding: 6px 6px calc(6px + env(safe-area-inset-bottom)); }
  #city-edit-bar button { min-width: 54px; }
  #city-edit-bar i { width: 1px; height: auto; margin: 0 3px; }
  #city-edit-panel { left: 8px; right: 8px; top: auto; bottom: calc(74px + env(safe-area-inset-bottom)); width: auto; max-height: 38vh; }
  #city-edit-panel input:not([type=checkbox]), #city-edit-panel select { width: 55%; }
}
`;
