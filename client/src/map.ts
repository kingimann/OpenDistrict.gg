// OpenWar's map: draws the game's OpenStreetMap data (water, parks, land use, roads, building footprints coloured by
// owner) on a canvas, in Web Mercator. Our own renderer: no map library and no third-party tile server. Data comes
// from the game server in tiles (the slippy-map grid), each tile one request, cached, so the map loads as the player
// moves and old tiles are reused. Pan with a drag (with inertia), zoom with the wheel, a pinch, a double tap or +/-,
// tap a building to select it.
import { RARITY, type RaidZone } from "./raidzones.js";
import { getBlock, getPublic, post } from "./api.js";
import { TILE, boundsOf, inRing, latToY, lonToX, project, tileBox, xToLon, yToLat, type Bounds } from "./geo.js";
import { STREET_Z, Street, drawPerson, isVehicle, type Person, type TileInfo } from "./street.js";
import { drawCluster, drawPlace } from "./places.js";
import { isModeKind } from "./modeplaces.js";
import { FrameCache } from "./framecache.js";
import { RasterCache } from "./rastercache.js";
import { PLAY_AREA, inPlay } from "./playarea.js";
import { dir8, sideOfRow, pose, type Sprites } from "./kian.js";

// A place on the map (server migration 029), in world units.
export interface MapPlace {
  id: number;
  kind: string;
  name: string;
  lon: number;
  lat: number;
  open: boolean;
  opens: number;
  closes: number;
  x: number;
  y: number;
}
import type { BuildingShape, MapAreas, MapBlock, MapBuildings, MapRoads, MapTiles } from "./generated/messages.js";

const MIN_ZOOM = 2;
// Below this zoom the world outline (Natural Earth, public domain) is drawn instead of streamed map data.
const OUTLINE_BELOW = 11;
const MAX_ZOOM = 20;
export const BUILDINGS_FROM = 15;
const ROADS_FROM = 12;
const AREAS_FROM = 10;
const MAX_TILES = 300;

interface Building extends Bounds {
  id: number;
  c: string;
  o: number | null;
  n: string | null;
  v: number;
  l: number;
  k: number;          // condition 0-100 (bills, migration 021)
  x: string | null;   // "off": utilities cut off, "lien": tax lien
  s: string | null;   // a free building's market (server migration 110): "r" for rent only, "n" not available; null: for sale
  rings: Float64Array[];
}
// (the tile's "s" is newer than the generated message types)
const marketOf = (b: BuildingShape): string | null => (b as BuildingShape & { s?: string }).s ?? null;
interface Road extends Bounds {
  k: string;
  n: string | null;
  o: number;          // which way traffic may go along pts: 1 forwards, -1 backwards, 0 both (migration 024)
  pts: Float64Array;
}
interface Area extends Bounds {
  k: string;
  rings: Float64Array[];
}

type Layer = "areas" | "roads" | "buildings";

interface QueuedTile {
  layer: Layer;
  z: number;
  x: number;
  y: number;
  detail: number;
}

const MAX_IN_FLIGHT = 8;   // (blocks come from a slow-ish database call each: more at once fills the view sooner)
// ?routes=1: draw everyone's planned route over the street (to watch how they move)
const ROUTES = typeof location !== "undefined" && new URLSearchParams(location.search).get("routes") === "1";
// building kinds that bring people out (street life)
const BUSY = new Set(["retail", "office", "restaurant", "nightclub", "hotel", "complex", "casino"]);
// Tiles are fetched in fixed blocks (server migration 017): 2 x 2 tiles of buildings, 4 x 4 of roads and areas, so a
// city view takes a handful of requests, and the same block is the same URL for every player (cacheable).
const blockSize = (layer: Layer): number => (layer === "buildings" ? 2 : 4);
let blocksMissing = false;   // a server without /api/map/block: one request per tile as before

interface Tile {
  key: string;
  layer: Layer;
  z: number;
  x: number;
  y: number;
  state: "loading" | "ready" | "failed";
  used: number;
  buildings: Building[];
  roads: Road[];
  areas: Area[];
  // its outlines by cell of a GRID x GRID grid over the tile, so a bitmap of part of it finds its outlines quickly
  grid?: { cells: Uint32Array[]; seen: Uint32Array };
}
const GRID = 8;
let gridStamp = 0;

// The tile zoom each layer is fetched at for a view zoom, and the detail (`z` parameter) asked of the server.
function dataZoom(layer: Layer, zoom: number): { dz: number; detail: number } | null {
  if (layer === "buildings") return zoom >= BUILDINGS_FROM ? { dz: 15, detail: 17 } : null;
  if (layer === "roads") {
    if (zoom >= 15) return { dz: 15, detail: 15 };
    return zoom >= ROADS_FROM ? { dz: 12, detail: 13 } : null;
  }
  if (zoom >= 15) return { dz: 15, detail: 17 };
  if (zoom >= 13) return { dz: 13, detail: 15 };
  return zoom >= AREAS_FROM ? { dz: 11, detail: 13 } : null;
}

// The map style (owner: "a map style like gta"): an original night-city look in that spirit: charcoal land, muted dark
// teal water, dark muted greens, roads as clean light-grey lines with the big roads in warm amber, soft dark blocks.
const LAND = "#1c2025";
const SEA = "#172f38";
const AREA_FILL: Record<string, string> = {
  water: "#18323b",
  park: "#1d3123",
  wood: "#1a2d20",
  grass: "#1f3326",
  sand: "#2f2c25",
  cemetery: "#1f2d25",
  residential: "#1f2328",
  commercial: "#22242b",
  retail: "#24242b",
  industrial: "#212428",
  railway: "#202227",
  // the made-up city's squares and car parks (server migration 106; OpenStreetMap areas never have these kinds)
  pedestrian: "#26272d",
  parking: "#24262b",
};

// [colour, width in pixels at zoom 16]
const ROAD_STYLE: Record<string, [string, number]> = {
  motorway: ["#e2a33c", 6.5], trunk: ["#d69a3e", 6], primary: ["#cbb06a", 5.2], secondary: ["#9da2a8", 4.6],
  tertiary: ["#878c93", 4], residential: ["#6a7078", 3.1], unclassified: ["#6a7078", 3.1],
  motorway_link: ["#c48d36", 3.2], trunk_link: ["#b98838", 3.2], primary_link: ["#a8925a", 3],
  secondary_link: ["#868a90", 2.7], tertiary_link: ["#767b82", 2.5],
  living_street: ["#5a6068", 2.2], pedestrian: ["#4d535b", 1.8], service: ["#4a5058", 1.4],
};
// the big roads get a thin dark edge under them, so the amber reads clean over blocks and other roads
const ROAD_CASED = new Set(["motorway", "trunk", "primary"]);
const ROAD_ORDER = ["service", "pedestrian", "living_street", "residential", "unclassified", "tertiary_link",
  "secondary_link", "primary_link", "trunk_link", "motorway_link", "tertiary", "secondary", "primary", "trunk",
  "motorway"];

export interface ViewInfo {
  zoom: number;
  buildingsShown: boolean;
  loading: number;
  // tiles of the world in view that the server is still fetching from OpenStreetMap
  streaming: number;
}

// The world is streamed in small pieces of this zoom, about 500 m (server migrations 007 and 027, openwar-mapper), and
// only from WANT_FROM: zoomed out further, the map shows what is there without asking for more (no whole city at once).
const WORLD_Z = 16;
const WANT_FROM = 15;

export class GameMap {
  private readonly ctx: CanvasRenderingContext2D;
  private dpr = 1;
  private width = 0;
  private height = 0;
  // The view: the centre in world units and a fractional zoom.
  private cx = 0.5;
  private cy = 0.5;
  private zoom = 4;
  private readonly tiles = new Map<string, Tile>();
  private useClock = 0;
  // Something on the map canvas changed: it is drawn on the next frame. Setting it asks for that frame (frames run only
  // while something changes or moves: docs/MAP_SPEED.md).
  private redraw = true;
  private get dirty(): boolean {
    return this.redraw;
  }
  private set dirty(v: boolean) {
    this.redraw = v;
    if (v) this.wake();
  }
  // The static layers (areas, roads, buildings, arrows, road names) are drawn once into cached bitmaps (rastercache.ts);
  // a frame copies them and draws only what moves or is selected over them.
  private pinching = false;   // two fingers on the map
  private readonly raster = new RasterCache((ctx, rz, box) => this.drawStatic(ctx, rz, box), LAND);
  // the layer under the character (framecache.ts), and a count bumped when what the overlays show changes (places, their
  // kinds, raid zones and their counts)
  private readonly under = new FrameCache();
  private overlayVersion = 0;
  private looping = false;
  private started = false;
  private selected = 0;
  private me = 0;
  // the player's character for close zooms (kian.ts sprites), which way they last moved (0 right, 1 left)
  private sprites: Sprites | null = null;
  private facing = 0;
  private row = 0;   // the 8-way facing on the screen (kian.ts dir8)
  private lastAt: { x: number; y: number } | null = null;
  // The map marker's heading (radians clockwise from north) from the character's last step; null until it moves.
  private heading: number | null = null;
  private headAt: { x: number; y: number } | null = null;
  private cash = 0;
  private level = 0;
  // Ownership learned after a tile loaded (events, our own actions): property id -> owner (null: for sale).
  private readonly owners = new Map<number, number | null>();
  private anim: { from: [number, number, number]; to: [number, number, number]; start: number; ms: number } | null = null;
  private velocity: { vx: number; vy: number; t: number } | null = null;
  private fetchTimer = 0;
  private queue: QueuedTile[] = [];
  private inFlight = 0;
  // state of each streamed world tile we asked about ("14/x/y" -> wanted, loading, done, failed), and when we last asked
  private readonly world = new Map<string, { state: string; asked: number }>();
  // after a world tile loads, map blocks are fetched past the browser's cache (an empty block may be cached there)
  private freshUntil = 0;
  // the world outline: land polygons and country borders, projected
  private outline: { land: Float64Array[]; borders: Float64Array[] } | null = null;
  private readonly selectListeners: Array<(id: number) => void> = [];
  private readonly streetListeners: Array<(lon: number, lat: number) => void> = [];
  // the player's character (docs/MOVEMENT.md): where they stand, or the journey they are on (positioned from the times)
  private character: { x: number; y: number } | null = null;
  private journey: { pts: Float64Array; cum: number[]; depart: number; arrive: number } | null = null;
  private preview: Float64Array | null = null;
  private readonly viewListeners: Array<(v: ViewInfo) => void> = [];
  // street life (docs/STREET_LIFE.md): people drawn on a canvas of their own over the map, so the map itself is only
  // redrawn when it changes
  private readonly street = new Street();
  private readonly overlay: HTMLCanvasElement;
  private readonly octx: CanvasRenderingContext2D;
  private streetDrawn = 0;
  private streetShown = false;
  private idleFrame = -1;
  private readonly tileInfos = new Map<string, TileInfo>();
  private buildingsVersion = 0;
  private hookAt = 0;   // when the browser-test hooks on the street overlay were last written
  private readonly personListeners: Array<(p: Person, lon: number, lat: number) => void> = [];
  // street life can be turned off (?street=off, or the setting kept in this browser): slow devices, and the older
  // browser tests, which tap streets where people may be walking
  private readonly streetOff = ((): boolean => {
    try {
      return new URLSearchParams(location.search).get("street") === "off" || localStorage.getItem("openwar.street") === "off";
    } catch {
      return false;
    }
  })();

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2D canvas");
    this.ctx = ctx;
    this.overlay = document.createElement("canvas");
    this.overlay.id = "street";
    this.overlay.setAttribute("aria-hidden", "true");
    canvas.after(this.overlay);
    const octx = this.overlay.getContext("2d");
    if (!octx) throw new Error("no 2D canvas");
    this.octx = octx;
    this.bindInput();
    window.addEventListener("resize", () => this.resize());
  }

  start(): void {
    this.resize();
    void fetch("world/world110m.json")
      .then((r) => r.json() as Promise<{ land: number[][]; borders: number[][] }>)
      .then((w) => {
        if (this.cityMode) return;
        this.outline = { land: w.land.map(project), borders: w.borders.map(project) };
        this.raster.invalidate();
        this.dirty = true;
      })
      .catch(() => undefined);
    this.started = true;
    this.wake();
  }

  // The view follows the character (owner, 2026-12-18: "the map should automatically go on to player, allow user to
  // scroll in and out with scroll wheel, only keep locate in case player decides to move"): on by default; dragging the
  // map, or flying it somewhere away from the character (a search result, a place card), lets go; Locate (findMe)
  // takes it up again. Zooming keeps following, so the wheel zooms on the character.
  follow = true;
  findMe(z?: number): void {
    const at = this.characterAt();
    if (!at) return;
    this.flyTo(at[0], at[1], z);
    this.follow = true;
  }
  private keepOnCharacter(t: number): void {
    if (!this.follow || this.anim) return;
    const p = this.characterWorld(t);
    if (!p) return;
    if (Math.abs(p.x - this.cx) * this.scale > 0.25 || Math.abs(p.y - this.cy) * this.scale > 0.25) { this.cx = p.x; this.cy = p.y; this.dirty = true; }
  }

  // Frames run while something changes: a redraw is due, the view glides or flies, the character walks, or people are
  // out on the street (zoom 16+). Otherwise the page asks for none (no work and no battery when nothing moves).
  private wake(): void {
    if (this.looping || !this.started) return;
    this.looping = true;
    requestAnimationFrame(this.frame);
  }
  private readonly frame = (t: number): void => {
    this.step(t);
    this.keepOnCharacter(t);
    if (this.dirty) this.draw();
    this.drawStreet(t);
    if (this.redraw || this.anim || this.velocity || this.journey || (this.zoom >= 16 && !this.streetOff) || this.streetShown
      || (this.zoom >= 17 && !!this.sprites)) requestAnimationFrame(this.frame);
    else this.looping = false;
  };

  onSelect(f: (id: number) => void): void {
    this.selectListeners.push(f);
  }
  // A tap on the map that hit no building (a street, a square): its place in degrees.
  onStreet(f: (lon: number, lat: number) => void): void {
    this.streetListeners.push(f);
  }
  // Where a person on the street is now (degrees), or null when not drawn.
  personPlace(id: string): { lon: number; lat: number; person: Person } | null {
    const p = this.street.find(id);
    return p ? { lon: xToLon(p.x), lat: yToLat(p.y), person: p } : null;
  }

  // Keeps a person on the street while the player deals with them, and 2 minutes after (street.ts).
  pinPerson(id: string): void {
    this.street.pinFor(id, Date.now());
  }
  // They stop while the player deals with them (the panel or a game is open), and walk on after.
  holdPerson(id: string): void {
    this.street.hold(id, Date.now());
  }
  releasePerson(id: string): void {
    this.street.release(id, Date.now());
  }

  // The mouse over a person (or over no one: null), with the screen point, for a tooltip.
  private readonly hoverListeners: Array<(p: Person | null, x: number, y: number) => void> = [];
  onHover(f: (p: Person | null, x: number, y: number) => void): void {
    this.hoverListeners.push(f);
  }
  // Gang turf from the server (POST /api/street/gangs), the player's open police report, a crime just done here.
  addTurf(gangs: Array<{ id: string; name: string; colour: string; turf: number[][] }>): void {
    this.street.addTurf(gangs);
    this.dirty = true;
  }
  setReport(r: { id: number; lon: number; lat: number; ped: string | null; dueAt: string } | null): void {
    this.street.setReport(r ? { id: r.id, x: lonToX(r.lon), y: latToY(r.lat), ped: r.ped, from: Date.now(), due: Date.parse(r.dueAt) } : null);
  }
  // The officers after the player, as the server sends them (routes in degrees, times by the server's clock: `now` is
  // its time when it answered).
  setUnits(units: Array<{ id: number; kind: string; name: string; state: string; route: number[]; departAt: string; arriveAt: string }>, now: string): void {
    const skew = Date.now() - Date.parse(now);
    this.street.setUnits(units.map((u) => {
      const pts: number[] = [];
      for (let i = 0; i + 1 < u.route.length; i += 2) pts.push(lonToX(u.route[i]!), latToY(u.route[i + 1]!));
      return { id: u.id, kind: u.kind === "car" ? "car" : "foot", name: u.name, state: u.state, pts,
        depart: Date.parse(u.departAt) + skew, arrive: Date.parse(u.arriveAt) + skew };
    }));
    this.streetDrawn = 0;
  }
  // The player's wanted stars: people on the street keep their distance from a wanted player.
  private wantedStars = 0;
  setWanted(stars: number): void {
    this.wantedStars = stars;
  }
  scareAt(lon: number, lat: number): void {
    this.street.scare(lonToX(lon), latToY(lat), Date.now());
  }
  // The people drawn now within `metres` of a place (witnesses), and the nearest police (metres; Infinity if none).
  around(lon: number, lat: number, metres: number): { people: number; police: number } {
    const x = lonToX(lon), y = latToY(lat);
    const mpu = 40075016.686 * Math.cos((lat * Math.PI) / 180);
    let people = 0, police = Infinity;
    for (const p of this.street.drawn()) {
      const d = Math.hypot(p.x - x, p.y - y) * mpu;
      if ((p.kind === "walker" || p.kind === "gang") && d <= metres && d > 0.5) people++;
      if (p.kind === "police" || p.kind === "car") police = Math.min(police, d);
    }
    return { people, police };
  }

  // A tap on a person or a police patrol: who, and where they are (degrees).
  onPerson(f: (p: Person, lon: number, lat: number) => void): void {
    this.personListeners.push(f);
  }
  // a jump too far to glide: everything there has to load (the page covers the map meanwhile)
  private readonly jumpListeners: Array<() => void> = [];
  onJump(f: () => void): void { this.jumpListeners.push(f); }
  onView(f: (v: ViewInfo) => void): void {
    this.viewListeners.push(f);
  }

  // The middle of the view (degrees).
  get centre(): [number, number] {
    return [xToLon(this.cx), yToLat(this.cy)];
  }
  get currentZoom(): number {
    return this.zoom;
  }

  // The signed-in player (0: none): their buildings are drawn in gold, and buildings for sale that they can buy now
  // (enough cash, level reached) in green.
  // The player's character, drawn at street-level zooms instead of the marker (null: the marker everywhere).
  setSprites(s: Sprites | null): void {
    this.sprites = s;
    this.dirty = true;
  }

  setPlayer(id: number, cash = 0, level = 0): void {
    if (id !== this.me || cash !== this.cash || level !== this.level) this.raster.invalidate();
    this.me = id;
    this.cash = cash;
    this.level = level;
    this.dirty = true;
  }

  select(id: number): void {
    this.selected = id;
    this.dirty = true;
  }

  // Zooms one step in (+1) or out (-1) around the centre.
  zoomBy(step: number): void {
    this.zoomAround(this.width / 2, this.height / 2, Math.round(this.zoom) + step);
    this.changed();
  }

  // ---- the player's character

  // Where the player stands (null: no place yet), and the journey under way: its route as flat lon, lat pairs and its
  // departure and arrival in this browser's clock (performance.now() milliseconds).
  setCharacter(at: [number, number] | null, journey: { route: number[]; depart: number; arrive: number } | null): void {
    this.character = at ? { x: lonToX(at[0]), y: latToY(at[1]) } : null;
    if (journey && journey.route.length >= 4) {
      const pts = project(journey.route);
      const cum = [0];
      for (let i = 2; i + 1 < pts.length; i += 2) {
        cum.push(cum[cum.length - 1]! + Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!));
      }
      this.journey = { pts, cum, depart: journey.depart, arrive: journey.arrive };
    } else {
      this.journey = null;
    }
    this.dirty = true;
    void this.askWorld();   // the map around the player and ahead of them
  }

  // A planned route to show before the player confirms (flat lon, lat pairs), or null.
  setPreview(route: number[] | null): void {
    this.preview = route && route.length >= 4 ? project(route) : null;
    this.dirty = true;
  }

  // The character's place now, in degrees (on a journey: along its route by the time), or null.
  characterAt(now = performance.now()): [number, number] | null {
    const p = this.characterWorld(now);
    return p ? [xToLon(p.x), yToLat(p.y)] : null;
  }

  // How far along the journey (0..1), or null when not travelling.
  journeyProgress(now = performance.now()): number | null {
    const j = this.journey;
    if (!j) return null;
    return Math.max(0, Math.min(1, (now - j.depart) / Math.max(1, j.arrive - j.depart)));
  }

  private characterWorld(now: number): { x: number; y: number } | null {
    const j = this.journey;
    if (!j) return this.character;
    const f = Math.max(0, Math.min(1, (now - j.depart) / Math.max(1, j.arrive - j.depart)));
    const total = j.cum[j.cum.length - 1]!, want = f * total;
    let k = 1;
    while (k < j.cum.length - 1 && j.cum[k]! < want) k++;
    const a = j.cum[k - 1]!, b = j.cum[k]!, t = b > a ? (want - a) / (b - a) : 1;
    const i = (k - 1) * 2;
    return { x: j.pts[i]! + (j.pts[i + 2]! - j.pts[i]!) * t, y: j.pts[i + 1]! + (j.pts[i + 3]! - j.pts[i + 1]!) * t };
  }

  // The loaded road polylines (world units), most detailed tiles first: what the route finder walks on.
  roadLines(): Array<{ k: string; o: number; pts: Float64Array }> {
    const out: Array<{ k: string; o: number; pts: Float64Array }> = [];
    const seen = new Set<string>();
    const tiles = [...this.tiles.values()].filter((t) => t.layer === "roads" && t.state === "ready").sort((a, b) => b.z - a.z);
    const best = tiles.length ? tiles[0]!.z : 0;
    for (const t of tiles) {
      if (t.z !== best) continue;
      for (const r of t.roads) {
        // the same road from two tiles (each tile sends the whole of every road it touches) is one; two roads that only
        // start at the same junction with as many points are not (keyed on the first point alone, one of them was
        // dropped, and the routes found went across the blocks to the next street: "the route leaves the streets")
        const n = r.pts.length, m = (n >> 2) << 1;
        const key = `${n}:${r.pts[0]},${r.pts[1]}:${r.pts[m]},${r.pts[m + 1]}:${r.pts[n - 2]},${r.pts[n - 1]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ k: r.k, o: r.o, pts: r.pts });
      }
    }
    return out;
  }

  // Ownership changed (an event, or our own purchase): recolour without reloading tiles.
  setOwner(id: number, owner: number | null): void {
    this.owners.set(id, owner);
    const rings = this.footprint(id);
    this.raster.invalidate(rings ? this.grow(boundsOf(rings)) : null);
    this.dirty = true;
  }

  // Moves the view to (lon, lat) at zoom `z`, animated. `offsetY` (screen pixels) puts the point that much above the
  // centre, for a bottom sheet covering the lower part of a phone screen.
  flyTo(lon: number, lat: number, z?: number, offsetY = 0): void {
    const me = this.characterAt();
    if (me && Math.hypot((me[0] - lon) * Math.cos(lat * Math.PI / 180), me[1] - lat) * 111320 > 40) this.follow = false;   // (away from the character: let go)
    const zoom = clampZoom(z ?? this.zoom);
    const x = lonToX(lon);
    const y = latToY(lat) + offsetY / (TILE * 2 ** zoom);
    const far = Math.hypot(x - this.cx, y - this.cy) * TILE * 2 ** Math.min(zoom, this.zoom) > this.width * 4;
    if (far && Math.abs(zoom - this.zoom) < 30) for (const f of this.jumpListeners) f();
    this.anim = {
      from: [this.cx, this.cy, this.zoom],
      to: [x, y, zoom],
      start: performance.now(),
      ms: far ? 0 : 450,
    };
    this.velocity = null;
    this.dirty = true;
  }

  fitBox(w: number, s: number, e: number, n: number): void {
    const x1 = lonToX(w), x2 = lonToX(e), y1 = latToY(n), y2 = latToY(s);
    this.cx = (x1 + x2) / 2;
    this.cy = (y1 + y2) / 2;
    const zx = Math.log2(this.width / ((x2 - x1) * TILE));
    const zy = Math.log2(this.height / ((y2 - y1) * TILE));
    this.zoom = clampZoom(Math.min(zx, zy));
    this.changed();
  }

  // Drops cached tiles and loads the view again.
  reload(): void {
    this.tiles.clear();
    this.owners.clear();
    this.raster.invalidate();
    this.changed();
  }

  // ---- view and tiles

  private get scale(): number {
    return TILE * 2 ** this.zoom;
  }
  private sx(x: number): number {
    return (x - this.cx) * this.scale + this.width / 2;
  }
  private sy(y: number): number {
    return (y - this.cy) * this.scale + this.height / 2;
  }
  private wx(sx: number): number {
    return (sx - this.width / 2) / this.scale + this.cx;
  }
  private wy(sy: number): number {
    return (sy - this.height / 2) / this.scale + this.cy;
  }

  private resize(): void {
    // at most 2 device pixels per CSS pixel: a phone's 3 would draw 2.25 times the pixels for little visible gain
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.overlay.width = this.canvas.width;
    this.overlay.height = this.canvas.height;
    this.streetDrawn = 0;
    this.changed();
  }

  private changed(): void {
    this.keepInPlay();
    this.dirty = true;
    window.clearTimeout(this.fetchTimer);
    this.fetchTimer = window.setTimeout(() => this.loadView(), 120);
  }

  // The tiles of `layer` covering the view plus a margin of `pad` screens, at the layer's data zoom.
  private wanted(layer: Layer, pad = 0.25): { tiles: Array<[number, number, number]>; detail: number } {
    const d = dataZoom(layer, this.zoom);
    if (!d) return { tiles: [], detail: 0 };
    const n = 2 ** d.dz;
    const x0 = Math.max(0, Math.floor(this.wx(-this.width * pad) * n));
    const x1 = Math.min(n - 1, Math.floor(this.wx(this.width * (1 + pad)) * n));
    const y0 = Math.max(0, Math.floor(this.wy(-this.height * pad) * n));
    const y1 = Math.min(n - 1, Math.floor(this.wy(this.height * (1 + pad)) * n));
    const tiles: Array<[number, number, number]> = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([d.dz, x, y]);
    // nearest the centre first
    const cxT = this.cx * n, cyT = this.cy * n;
    tiles.sort((a, b) => Math.hypot(a[1] + 0.5 - cxT, a[2] + 0.5 - cyT) - Math.hypot(b[1] + 0.5 - cxT, b[2] + 0.5 - cyT));
    return { tiles, detail: d.detail };
  }

  // Fetches what the view needs, most needed first: the visible tiles of every layer (nearest the centre first), then
  // a margin of a quarter screen around them; at most MAX_IN_FLIGHT requests at once. A new view replaces the queue,
  // so tiles that were only wanted for a view the player has left are never fetched.
  private loadView(): void {
    if (this.width === 0) return;
    const queue: QueuedTile[] = [];
    const seen = new Set<string>();
    for (const pad of [0, 0.25]) {
      const round: Array<QueuedTile & { d: number }> = [];
      for (const layer of ["roads", "areas", "buildings"] as Layer[]) {
        const { tiles, detail } = this.wanted(layer, pad);
        const n = tiles.length > 0 ? 2 ** tiles[0]![0] : 1;
        for (const [z, x, y] of tiles) {
          const key = `${layer}/${z}/${x}/${y}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const t = this.tiles.get(key);
          if (t) {
            t.used = ++this.useClock;
            continue;
          }
          round.push({ layer, z, x, y, detail, d: Math.hypot(x + 0.5 - this.cx * n, y + 0.5 - this.cy * n) / n });
        }
      }
      round.sort((a, b) => a.d - b.d);
      queue.push(...round);
    }
    this.queue = queue;
    this.pump();
    this.evict();
    void this.askWorld();
    this.emitView(this.queue.length + this.inFlight);
  }

  private pump(): void {
    while (this.inFlight < MAX_IN_FLIGHT && this.queue.length > 0) {
      const q = this.queue.shift()!;
      if (this.tiles.has(`${q.layer}/${q.z}/${q.x}/${q.y}`)) continue;
      this.inFlight++;
      const job = blocksMissing ? this.fetchTile(q.layer, q.z, q.x, q.y, q.detail) : this.fetchBlock(q.layer, q.z, q.x, q.y, q.detail);
      void job.finally(() => {
        this.inFlight--;
        this.pump();
      });
    }
  }

  // Tells the view listeners the current state again (e.g. for a hint that changes with time).
  reportView(): void {
    this.emitView(this.queue.length + this.inFlight);
  }

  private emitView(loading: number): void {
    const streaming = this.worldInView().filter((k) => this.world.get(k)?.state !== "done").length;
    for (const f of this.viewListeners) {
      f({ zoom: this.zoom, buildingsShown: this.zoom >= BUILDINGS_FROM, loading, streaming });
    }
  }

  // The streamed world tiles ("14/x/y") covering the view, when zoomed in enough to want them.
  private worldInView(): string[] {
    if (this.cityMode || this.zoom < WANT_FROM || this.width === 0) return [];
    const n = 2 ** WORLD_Z;
    const x0 = Math.max(0, Math.floor(this.wx(0) * n)), x1 = Math.min(n - 1, Math.floor(this.wx(this.width) * n));
    const y0 = Math.max(0, Math.floor(this.wy(0) * n)), y1 = Math.min(n - 1, Math.floor(this.wy(this.height) * n));
    const out: string[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`${WORLD_Z}/${x}/${y}`);
    return out.slice(0, 40);
  }

  // The streamed world tiles around the player's character (the tile they are in and its neighbours) and ahead of
  // them (along the journey under way, to its end), so the map is there before they arrive.
  private worldAround(): string[] {
    if (this.cityMode) return [];
    const n = 2 ** WORLD_Z;
    const out = new Set<string>();
    const add = (wx: number, wy: number, r: number): void => {
      const tx = Math.floor(wx * n), ty = Math.floor(wy * n);
      for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
        const x = tx + dx, y = ty + dy;
        if (x >= 0 && y >= 0 && x < n && y < n) out.add(`${WORLD_Z}/${x}/${y}`);
      }
    };
    const at = this.characterWorld(performance.now());
    if (at) add(at.x, at.y, 1);
    const j = this.journey;
    if (j) {
      // a few points along the rest of the route and its end
      for (let f = 0.25; f <= 1.0001; f += 0.25) {
        const k = Math.min(j.pts.length - 2, Math.floor((j.pts.length / 2 - 1) * f) * 2);
        add(j.pts[k]!, j.pts[k + 1]!, 0);
      }
      add(j.pts[j.pts.length - 2]!, j.pts[j.pts.length - 1]!, 1);
    }
    return [...out].slice(0, 30);
  }

  // World tiles in view or around the player that the server does not have yet: what the map loader should fetch.
  // map data still being fetched for the view (not counting areas the loader has yet to import)
  get fetching(): number { return this.queue.length + this.inFlight; }
  waitingTiles(): number {
    const keys = new Set([...this.worldInView(), ...this.worldAround()]);
    let n = 0;
    for (const k of keys) {
      const st = this.world.get(k)?.state;
      if (st === "wanted" || st === "loading") n++;
    }
    return n;
  }

  // Tells the server which world tiles are in view or around the player (it fetches the missing ones from
  // OpenStreetMap); asks again about a tile that is not done at most every 20 seconds.
  private async askWorld(): Promise<void> {
    const now = performance.now();
    const ask = [...new Set([...this.worldInView(), ...this.worldAround()])].filter((k) => {
      const w = this.world.get(k);
      return !w || (w.state !== "done" && now - w.asked > 20000);
    });
    if (ask.length === 0) return;
    for (const k of ask) this.world.set(k, { state: this.world.get(k)?.state ?? "wanted", asked: now });
    try {
      const r = await post<MapTiles>(`/api/map/want?tiles=${ask.join(",")}`);
      for (const t of r.tiles) {
        const k = `${t.z}/${t.x}/${t.y}`;
        const was = this.world.get(k)?.state;
        this.world.set(k, { state: t.state, asked: now });
        // loaded since we last asked (the live event may not have reached this page): draw it
        if (t.state === "done" && was && was !== "done") this.worldTileLoaded(t.z, t.x, t.y);
      }
    } catch {
      // asked again on a later view change
    }
    this.emitView(0);
  }

  // A world tile has been loaded (a "map.tile" event): cached map data over it is fetched again.
  worldTileLoaded(z: number, x: number, y: number): void {
    this.world.set(`${z}/${x}/${y}`, { state: "done", asked: performance.now() });
    const n = 2 ** z;
    const ax0 = x / n, ax1 = (x + 1) / n, ay0 = y / n, ay1 = (y + 1) / n;
    for (const [key, t] of this.tiles) {
      const m = 2 ** t.z;
      if ((t.x + 1) / m <= ax0 || t.x / m >= ax1 || (t.y + 1) / m <= ay0 || t.y / m >= ay1) continue;
      if (t.state !== "loading") this.tiles.delete(key);
    }
    this.raster.invalidate(this.grow({ minX: ax0, minY: ay0, maxX: ax1, maxY: ay1 }));
    this.freshUntil = performance.now() + 120000;   // blocks fetched from now on skip the browser's cache for a while
    this.changed();
  }

  // ---- the made-up city (server migration 106, cityworld.ts)
  // With the map switched to the city nothing streams in: every piece is there already, so the page never asks the
  // server for pieces of the world (no "Loading this area"), the world outline is not drawn, and the open area is the
  // city's box (playarea.ts setPlayArea). District names are shown over the map when zoomed out.
  private cityMode = false;
  private districts: Array<{ name: string; x: number; y: number }> = [];
  setCityMode(on: boolean, districts: Array<{ name: string; lon: number; lat: number }> = []): void {
    this.cityMode = on;
    this.districts = districts.map((d) => ({ name: d.name, x: lonToX(d.lon), y: latToY(d.lat) }));
    this.playPts = null;
    if (on) this.outline = null;
    this.raster.invalidate();
    this.changed();
  }
  get isCity(): boolean { return this.cityMode; }
  // Part of the map changed (the editor saved, or a "map.tile" event): the tiles over the box (degrees) are fetched again.
  refreshBox(w: number, s: number, e: number, n: number): void {
    const ax0 = lonToX(w), ax1 = lonToX(e), ay0 = latToY(n), ay1 = latToY(s);
    for (const [key, t] of this.tiles) {
      const m = 2 ** t.z;
      if ((t.x + 1) / m <= ax0 || t.x / m >= ax1 || (t.y + 1) / m <= ay0 || t.y / m >= ay1) continue;
      if (t.state !== "loading") this.tiles.delete(key);
    }
    this.raster.invalidate(this.grow({ minX: ax0, minY: ay0, maxX: ax1, maxY: ay1 }));
    this.freshUntil = performance.now() + 120000;
    this.changed();
  }
  // For the editor (cityeditor.ts): screen points and degrees, the zoom, panning and zooming from its own overlay, and a
  // hook to draw over the map after each frame.
  lonLatAt(x: number, y: number): [number, number] { return [xToLon(this.wx(x)), yToLat(this.wy(y))]; }
  screenOf(lon: number, lat: number): [number, number] { return [this.sx(lonToX(lon)), this.sy(latToY(lat))]; }
  metresPerPixel(): number { const lat = this.centre[1]; return 40075016.7 * Math.cos((lat * Math.PI) / 180) / (TILE * 2 ** this.zoom); }
  panBy(dx: number, dy: number): void { this.cx -= dx / this.scale; this.cy -= dy / this.scale; this.changed(); }
  zoomAt(x: number, y: number, z: number): void { this.zoomAround(x, y, z); }
  private readonly frameHooks: Array<() => void> = [];
  onFrame(f: () => void): void { this.frameHooks.push(f); }
  requestDraw(): void { this.dirty = true; }
  get zoomLevel(): number { return this.zoom; }
  private drawDistricts(): void {
    if (!this.cityMode || this.zoom >= 15 || this.zoom < 11.5) return;
    const ctx = this.ctx;
    ctx.save();
    ctx.font = "700 12px Inter, 'Segoe UI', system-ui, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "rgba(232, 243, 242, 0.72)"; ctx.strokeStyle = "rgba(10, 12, 15, 0.85)"; ctx.lineWidth = 3;
    for (const d of this.districts) {
      const x = this.sx(d.x), y = this.sy(d.y);
      if (x < -100 || y < -20 || x > this.width + 100 || y > this.height + 20) continue;
      const t = d.name.toUpperCase();
      ctx.strokeText(t, x, y); ctx.fillText(t, x, y);
    }
    ctx.restore();
  }

  // Fetches the block holding tile (z, x, y): every tile of it not already here is loaded from one answer.
  private async fetchBlock(layer: Layer, z: number, x: number, y: number, detail: number): Promise<void> {
    const size = blockSize(layer), n = 2 ** z;
    const bx = Math.floor(x / size), by = Math.floor(y / size);
    const mine: Tile[] = [];
    for (let i = bx * size; i < Math.min(n, bx * size + size); i++) {
      for (let j = by * size; j < Math.min(n, by * size + size); j++) {
        const key = `${layer}/${z}/${i}/${j}`;
        if (this.tiles.has(key)) continue;
        const t: Tile = { key, layer, z, x: i, y: j, state: "loading", used: ++this.useClock, buildings: [], roads: [], areas: [] };
        this.tiles.set(key, t);
        mine.push(t);
      }
    }
    if (mine.length === 0) return;
    try {
      // (a block kept in the browser shows at once; a newer copy, when it comes, is drawn over it)
      const block = await getBlock<MapBlock>(layer, z, bx, by, detail, performance.now() < this.freshUntil, (fresh) => {
        for (const bt of fresh.tiles) {
          const t = this.tiles.get(`${layer}/${bt.t}`);
          if (t && t.state === "ready") this.fill(t, bt.d, bt.box as [number, number, number, number]);
        }
        this.buildingsVersion++;
        this.dirty = true;
      });
      for (const bt of block.tiles) {
        const t = this.tiles.get(`${layer}/${bt.t}`);
        if (!t || t.state !== "loading" || !mine.includes(t)) continue;
        this.fill(t, bt.d, bt.box as [number, number, number, number]);
      }
      for (const t of mine) if (t.state === "loading") t.state = "ready";
      this.buildingsVersion++;
    } catch (e) {
      for (const t of mine) if (this.tiles.get(t.key) === t) this.tiles.delete(t.key);
      if ((e as { status?: number }).status === 404) {
        blocksMissing = true;   // an older server: per-tile requests from now on
      } else {
        // try again on a later view change
        for (const t of mine) {
          t.state = "failed";
          this.tiles.set(t.key, t);
          window.setTimeout(() => this.tiles.get(t.key) === t && this.tiles.delete(t.key), 5000);
        }
      }
    }
    this.dirty = true;
    if (this.queue.length === 0 && this.inFlight <= 1) this.emitView(0);
  }

  // A tile's data from the server (grid positions over `box`, or degrees from an old server).
  private fill(t: Tile, data: unknown, box: [number, number, number, number]): void {
    const read = (flat: number[], extent: number): Float64Array => (extent > 0 ? decodeGrid(flat, box, extent) : project(flat));
    if (t.layer === "buildings") {
      const m = data as MapBuildings;
      t.buildings = m.buildings.map((b) => {
        const rings = b.rings.map((r) => read(r, m.extent ?? 0));
        return { id: b.id, c: b.c, o: b.o, n: null, v: b.v, l: b.l, k: b.k ?? 100, x: b.x ?? null, s: marketOf(b), rings, ...boundsOf(rings) };
      });
    } else if (t.layer === "roads") {
      const m = data as MapRoads;
      t.roads = m.roads.map((r) => roadOf(r.k, r.n, r.o ?? 0, read(r.line, m.extent ?? 0)));
      t.roads.sort((a, b) => ROAD_ORDER.indexOf(a.k) - ROAD_ORDER.indexOf(b.k));
    } else {
      const m = data as MapAreas;
      t.areas = m.areas.map((a) => areaOf(a.k, a.rings.map((r) => read(r, m.extent ?? 0))));
    }
    this.tileFilled(t);
  }

  // A tile's data is in: drawn from now on. The cached bitmaps over everything it holds (its outlines can reach past
  // its own box) are drawn again.
  private tileFilled(t: Tile): void {
    t.state = "ready";
    this.buildingsVersion++;
    const n = 2 ** t.z;
    const b = { minX: t.x / n, minY: t.y / n, maxX: (t.x + 1) / n, maxY: (t.y + 1) / n };
    for (const list of [t.buildings, t.roads, t.areas] as Bounds[][]) {
      for (const f of list) {
        if (f.minX < b.minX) b.minX = f.minX;
        if (f.minY < b.minY) b.minY = f.minY;
        if (f.maxX > b.maxX) b.maxX = f.maxX;
        if (f.maxY > b.maxY) b.maxY = f.maxY;
      }
    }
    this.raster.invalidate(this.grow(b));
  }

  // A box grown by what is drawn around outlines (strokes, marks, arrows, road names: up to 300 pixels at this zoom).
  private grow(b: Bounds): [number, number, number, number] {
    const m = 300 / this.scale;
    return [b.minX - m, b.minY - m, b.maxX + m, b.maxY + m];
  }

  private async fetchTile(layer: Layer, z: number, x: number, y: number, detail: number): Promise<void> {
    const key = `${layer}/${z}/${x}/${y}`;
    const t: Tile = { key, layer, z, x, y, state: "loading", used: ++this.useClock, buildings: [], roads: [], areas: [] };
    this.tiles.set(key, t);
    const box = tileBox(z, x, y);
    const bbox = box.map((v) => v.toFixed(6)).join(",");
    const url = `/api/map/${layer}?bbox=${bbox}&z=${detail}&enc=q`;
    // enc=q: whole-number positions on a 4096 grid over the box (server migrations 011-012); a server without it sends degrees
    const fbox: [number, number, number, number] = [Number(box[0].toFixed(6)), Number(box[1].toFixed(6)),
      Number(box[2].toFixed(6)), Number(box[3].toFixed(6))];
    const read = (flat: number[], extent: number): Float64Array => (extent > 0 ? decodeGrid(flat, fbox, extent) : project(flat));
    try {
      if (layer === "buildings") {
        const m = await getPublic<MapBuildings>(url);
        t.buildings = m.buildings.map((b) => {
          const rings = b.rings.map((r) => read(r, m.extent ?? 0));
          return { id: b.id, c: b.c, o: b.o, n: b.n, v: b.v, l: b.l, k: b.k ?? 100, x: b.x ?? null, s: marketOf(b), rings, ...boundsOf(rings) };
        });
      } else if (layer === "roads") {
        const m = await getPublic<MapRoads>(url);
        t.roads = m.roads.map((r) => roadOf(r.k, r.n, r.o ?? 0, read(r.line, m.extent ?? 0)));
        t.roads.sort((a, b) => ROAD_ORDER.indexOf(a.k) - ROAD_ORDER.indexOf(b.k));
      } else {
        const m = await getPublic<MapAreas>(url);
        t.areas = m.areas.map((a) => areaOf(a.k, a.rings.map((r) => read(r, m.extent ?? 0))));
      }
      this.tileFilled(t);
    } catch {
      t.state = "failed";
      // try again on a later view change
      window.setTimeout(() => this.tiles.get(key) === t && this.tiles.delete(key), 5000);
    }
    this.dirty = true;
    if (this.queue.length === 0 && this.inFlight <= 1) this.emitView(0);
  }

  // Least recently used tiles go when the cache is full.
  // Unloads the map behind the player: tiles further from the view than twice its half-diagonal go (their buildings,
  // roads and areas, and the people walking on them with the roads), and the oldest beyond MAX_TILES. Walking back
  // a little does not reload, and a long walk keeps memory flat. The server keeps its copy for everyone.
  private evict(): void {
    const s = this.scale;
    if (s > 0) {
      const half = Math.hypot(this.width, this.height) / 2 / s;
      const keep = Math.max(half * 2, 1 / 2 ** 15);
      for (const [key, t] of this.tiles) {
        if (t.state === "loading") continue;
        const n = 2 ** t.z;
        const dx = Math.max(t.x / n - this.cx, 0, this.cx - (t.x + 1) / n);
        const dy = Math.max(t.y / n - this.cy, 0, this.cy - (t.y + 1) / n);
        if (Math.hypot(dx, dy) > keep) this.tiles.delete(key);
      }
    }
    if (this.tiles.size <= MAX_TILES) return;
    const list = [...this.tiles.values()].filter((t) => t.state !== "loading").sort((a, b) => a.used - b.used);
    for (let i = 0; i < list.length && this.tiles.size > MAX_TILES; i++) this.tiles.delete(list[i]!.key);
  }

  // For measuring: how many map tiles (of all layers) the page holds now.
  get tileCount(): number {
    return this.tiles.size;
  }

  // The ready tiles of `layer` to draw: the wanted ones, and while some are missing, cached tiles of other zooms that
  // cover the view (so zooming shows the old data until the new arrives).
  private drawable(layer: Layer): Tile[] {
    const { tiles } = this.wanted(layer);
    const out: Tile[] = [];
    let missing = false;
    for (const [z, x, y] of tiles) {
      const t = this.tiles.get(`${layer}/${z}/${x}/${y}`);
      if (t?.state === "ready") out.push(t);
      else missing = true;
    }
    if (missing && tiles.length > 0) {
      const dz = tiles[0]![0];
      const vx0 = this.wx(0), vx1 = this.wx(this.width), vy0 = this.wy(0), vy1 = this.wy(this.height);
      for (const t of this.tiles.values()) {
        if (t.layer !== layer || t.z === dz || t.state !== "ready") continue;
        const n = 2 ** t.z;
        if ((t.x + 1) / n < vx0 || t.x / n > vx1 || (t.y + 1) / n < vy0 || t.y / n > vy1) continue;
        out.unshift(t);
      }
    }
    return out;
  }

  // ---- drawing

  private ownerOf(b: Building): number | null {
    return this.owners.has(b.id) ? this.owners.get(b.id)! : b.o;
  }

  // Outlines as a path, scaled by `s` CSS pixels per world unit and offset by (ox, oy): the view's by default.
  private ringPath(rings: Float64Array[], ctx = this.ctx, s = this.scale, ox = this.width / 2 - this.cx * s, oy = this.height / 2 - this.cy * s): void {
    for (const r of rings) {
      for (let i = 0; i + 1 < r.length; i += 2) {
        const x = r[i]! * s + ox, y = r[i + 1]! * s + oy;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
    }
  }

  // A frame: the static layers from the cached bitmaps, then what changes over them (the selected building, the
  // loading shimmer, places, the journey and the character).
  private draw(): void {
    this.keepInPlay();
    this.dirty = false;
    const ctx = this.ctx;
    // Everything under the character and the journey is the same while the view and the data stay as they were (the
    // character idling or walking with the map still): drawn once into a kept layer and copied (framecache.ts). Not
    // while tiles load (their shimmer sweeps under the locked land's shade).
    const loading = this.anyLoading();
    const key = loading ? "" : `${this.cx},${this.cy},${this.zoom},${this.width},${this.height},${this.dpr},${this.raster.dataVersion},${this.overlayVersion},`
      + `${this.selected},${this.buildingsVersion},${this.pinching},${this.anim !== null}`;
    let more = false;
    this.under.draw(ctx, key, this.width, this.height, this.dpr, (c) => {
      more = this.raster.draw(c, { cx: this.cx, cy: this.cy, zoom: this.zoom, width: this.width, height: this.height, dpr: this.dpr, now: performance.now(),
        moving: this.pinching || this.anim !== null });
      c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      const sel = this.zoom >= BUILDINGS_FROM ? this.selectedRings() : null;
      if (sel) {
        c.beginPath();
        this.ringPath(sel, c);
        c.strokeStyle = "#ffffff";
        c.lineWidth = 2.5;
        c.stroke();
      }
      if (loading) this.drawLoading(c);
      this.drawLocked(c);
      this.drawRaidZones(c);
      this.drawPlaces(c);
      return !more;
    });
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawJourney();
    this.drawDistricts();
    for (const f of this.frameHooks) f();
    this.moveLabelsOffMarker();
    if (more) this.dirty = true;   // bitmaps still to draw (a new zoom, new data): a few more each frame
  }

  // The view never goes past the open area (owner: "don't allow them to zoom out to outside of Ontario"): the zoom stops
  // where the screen shows the whole of Ontario's box, and the centre stays where the screen is inside that box.
  private keepInPlay(): void {
    if (!this.width || !this.height) return;
    const [w, s, e, n] = PLAY_AREA.bbox;
    const x1 = lonToX(w), x2 = lonToX(e), y1 = latToY(n), y2 = latToY(s);
    const minZ = Math.max(Math.log2(this.width / ((x2 - x1) * TILE)), Math.log2(this.height / ((y2 - y1) * TILE)));
    if (this.zoom < minZ) this.zoom = minZ;
    const hw = this.width / 2 / this.scale, hh = this.height / 2 / this.scale;
    this.cx = x2 - x1 <= hw * 2 ? (x1 + x2) / 2 : Math.min(Math.max(this.cx, x1 + hw), x2 - hw);
    this.cy = y2 - y1 <= hh * 2 ? (y1 + y2) / 2 : Math.min(Math.max(this.cy, y1 + hh), y2 - hh);
  }

  // Outside the open area (playarea.ts: Ontario) the map is greyed out, behind a glowing border; looking at a locked
  // place says so (owner: "make canada the only playable country and focus on ontario. lock everywhere else").
  private playPts: Float64Array | null = null;
  private drawLocked(ctx = this.ctx): void {
    if (!this.playPts) {
      const r = PLAY_AREA.ring, a = new Float64Array(r.length * 2);
      r.forEach(([lon, lat], i) => { a[i * 2] = lonToX(lon); a[i * 2 + 1] = latToY(lat); });
      this.playPts = a;
    }
    const p = this.playPts;
    const ring = (): void => {
      for (let i = 0; i < p.length; i += 2) { const x = this.sx(p[i]!), y = this.sy(p[i + 1]!); if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
      ctx.closePath();
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(-20, -20, this.width + 40, this.height + 40); ring();
    ctx.fillStyle = "rgba(5, 7, 11, 0.72)"; ctx.fill("evenodd");
    ctx.beginPath(); ring();
    if (this.zoom < 12) { ctx.fillStyle = "rgba(79, 209, 197, 0.1)"; ctx.fill(); }   // (far out: the open province lit up)
    ctx.strokeStyle = "rgba(79, 209, 197, 0.9)"; ctx.lineWidth = 2; ctx.shadowColor = "rgba(79, 209, 197, 0.7)"; ctx.shadowBlur = 12; ctx.stroke();
    ctx.restore();
    const [lon, lat] = this.centre;
    if (this.zoom >= 9 && !inPlay(lon, lat)) {   // (zoomed in on a locked place; far out, the province shows itself)
      const text = `🔒  Locked · only ${PLAY_AREA.name} is open for now`;
      ctx.save();
      ctx.font = "700 14px Inter, 'Segoe UI', system-ui, sans-serif";
      const w = ctx.measureText(text).width + 32, x = this.width / 2 - w / 2, y = 86;
      ctx.fillStyle = "rgba(20, 26, 36, 0.86)"; ctx.strokeStyle = "rgba(79, 209, 197, 0.6)"; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.roundRect(x, y, w, 36, 18); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#e8f3f2"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, this.width / 2, y + 18);
      ctx.restore();
    }
  }

  // The player's marker (a 20 px halo) never sits on a road name: the name moves along its street, or waits until the
  // player has walked on (owner, 2026-12-12: the marker hid the street's name). Names are in the cached bitmaps, so
  // each frame only the names near the marker are looked at, and a bitmap is drawn again only when one of them moves.
  private labelMoves: { rz: number; at: Map<Label, [number, number] | null> } = { rz: NaN, at: new Map() };
  private moveLabelsOffMarker(): void {
    const rz = this.raster.zoom;
    const me = rz >= 16 && this.labelCache?.key.startsWith(`${rz}/`) ? this.characterWorld(performance.now()) : null;
    const at = new Map<Label, [number, number] | null>();
    if (me) {
      const s = TILE * 2 ** rz, R = 22;
      const onMe = (cx: number, cy: number, a: number, w: number): boolean => {
        const dx = (me.x - cx) * s, dy = (me.y - cy) * s;
        const along = dx * Math.cos(a) + dy * Math.sin(a), across = -dx * Math.sin(a) + dy * Math.cos(a);
        return Math.abs(along) < w / 2 + R && Math.abs(across) < 7 + R;
      };
      for (const l of this.labelCache!.list) {
        if (Math.abs(l.x - me.x) * s > l.r + R + 8 || Math.abs(l.y - me.y) * s > l.r + R + 8 || !onMe(l.x, l.y, l.a, l.w)) continue;
        const room = (l.w / 2 + 6) / l.len;
        const f = [0.3, 0.7, 0.15, 0.85].find((q) => q >= room && 1 - q >= room &&
          !onMe(l.x1 + (l.x2 - l.x1) * q, l.y1 + (l.y2 - l.y1) * q, l.a, l.w));
        at.set(l, f === undefined ? null : [l.x1 + (l.x2 - l.x1) * f, l.y1 + (l.y2 - l.y1) * f]);
      }
    }
    const was = this.labelMoves;
    const same = was.rz === rz && was.at.size === at.size && [...at].every(([l, p]) => {
      const q = was.at.get(l);
      return q !== undefined && (p === null ? q === null : q !== null && q[0] === p[0] && q[1] === p[1]);
    });
    if (same) return;
    // the bitmaps under the names that moved (where they were and where they are now) are drawn again
    const s = TILE * 2 ** rz;
    for (const l of new Set([...was.at.keys(), ...at.keys()])) {
      const m = (l.r + 4) / s;
      for (const p of [[l.x, l.y], was.at.get(l), at.get(l)]) {
        if (p) this.raster.invalidate([p[0]! - m, p[1]! - m, p[0]! + m, p[1]! + m]);
      }
    }
    this.labelMoves = { rz, at };
    this.dirty = true;
  }

  // The selected building's outline (looked up again only when the selection or the tiles change).
  private selCache: { id: number; v: number; rings: Float64Array[] | null } = { id: 0, v: -1, rings: null };
  private selectedRings(): Float64Array[] | null {
    if (!this.selected) return null;
    const c = this.selCache;
    if (c.id !== this.selected || c.v !== this.buildingsVersion) {
      this.selCache = { id: this.selected, v: this.buildingsVersion, rings: this.footprint(this.selected) };
    }
    return this.selCache.rings;
  }

  // The ready tiles of `layer` over world box `box` at render zoom rz: those of the layer's data zoom, and while some
  // are missing, tiles of other zooms over the box under them (so zooming shows the old data until the new arrives).
  private tilesIn(layer: Layer, rz: number, box: [number, number, number, number]): Tile[] {
    const d = dataZoom(layer, rz);
    if (!d) return [];
    const n = 2 ** d.dz;
    const x0 = Math.max(0, Math.floor(box[0] * n)), x1 = Math.min(n - 1, Math.floor(box[2] * n));
    const y0 = Math.max(0, Math.floor(box[1] * n)), y1 = Math.min(n - 1, Math.floor(box[3] * n));
    const out: Tile[] = [];
    let missing = false;
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const t = this.tiles.get(`${layer}/${d.dz}/${x}/${y}`);
        if (t?.state === "ready") out.push(t);
        else missing = true;
      }
    }
    if (missing) {
      for (const t of this.tiles.values()) {
        if (t.layer !== layer || t.z === d.dz || t.state !== "ready") continue;
        const m = 2 ** t.z;
        if ((t.x + 1) / m < box[0] || t.x / m > box[2] || (t.y + 1) / m < box[1] || t.y / m > box[3]) continue;
        out.unshift(t);
      }
    }
    return out;
  }

  // The outlines of tile `t` (its one list: buildings, roads or areas) whose box may meet world box `box`, in their
  // order in the list (the drawing order). Uses a grid over the tile, made the first time.
  private featuresIn<T extends Bounds>(t: Tile, list: T[], box: [number, number, number, number]): T[] {
    const n = 2 ** t.z, x0 = t.x / n, y0 = t.y / n, cell = 1 / n / GRID;
    const at = (v: number, o: number): number => Math.max(0, Math.min(GRID - 1, Math.floor((v - o) / cell)));
    if (!t.grid) {
      const cells: number[][] = Array.from({ length: GRID * GRID }, () => []);
      list.forEach((f, k) => {
        for (let i = at(f.minX, x0); i <= at(f.maxX, x0); i++) for (let j = at(f.minY, y0); j <= at(f.maxY, y0); j++) cells[i * GRID + j]!.push(k);
      });
      t.grid = { cells: cells.map((c) => Uint32Array.from(c)), seen: new Uint32Array(list.length) };
    }
    const i0 = at(box[0], x0), i1 = at(box[2], x0), j0 = at(box[1], y0), j1 = at(box[3], y0);
    if (i0 === 0 && j0 === 0 && i1 === GRID - 1 && j1 === GRID - 1) return list;
    const stamp = ++gridStamp, seen = t.grid.seen, picked: number[] = [];
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        for (const k of t.grid.cells[i * GRID + j]!) {
          if (seen[k] === stamp) continue;
          seen[k] = stamp;
          picked.push(k);
        }
      }
    }
    picked.sort((a, b) => a - b);
    return picked.map((k) => list[k]!);
  }

  // The static layers for world box `box` at render zoom rz, into a cached bitmap (rastercache.ts): world units are
  // scaled by TILE * 2^rz CSS pixels with the box's top left at (0, 0). Everything here is the same whichever bitmap
  // draws it, so an outline or a name over two bitmaps joins up.
  private drawStatic(ctx: CanvasRenderingContext2D, rz: number, box: [number, number, number, number]): void {
    const s = TILE * 2 ** rz, ox = -box[0] * s, oy = -box[1] * s;
    const W = (box[2] - box[0]) * s, H = (box[3] - box[1]) * s;
    const m = 24 / s;   // strokes and marks reach a little past an outline's box
    const over = (b: Bounds): boolean => b.maxX >= box[0] - m && b.minX <= box[2] + m && b.maxY >= box[1] - m && b.minY <= box[3] + m;
    if (rz < OUTLINE_BELOW) {
      // the whole world: sea, land and borders from the outline
      ctx.fillStyle = SEA;
      ctx.fillRect(0, 0, W, H);
      if (this.outline) {
        ctx.beginPath();
        this.ringPath(this.outline.land, ctx, s, ox, oy);
        ctx.fillStyle = LAND;
        ctx.fill("evenodd");
        ctx.strokeStyle = "#3a4048";
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        for (const b of this.outline.borders) {
          for (let i = 0; i + 1 < b.length; i += 2) {
            const x = b[i]! * s + ox, y = b[i + 1]! * s + oy;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
    }

    // areas: land use first, then green, then water on top
    const areas: Area[] = [];
    for (const t of this.tilesIn("areas", rz, box)) for (const a of this.featuresIn(t, t.areas, box)) if (over(a)) areas.push(a);
    const rank = (k: string): number => (k === "water" ? 2 : k in { park: 1, wood: 1, grass: 1, sand: 1, cemetery: 1 } ? 1 : 0);
    areas.sort((a, b) => rank(a.k) - rank(b.k));
    for (const a of areas) {
      ctx.beginPath();
      this.ringPath(a.rings, ctx, s, ox, oy);
      ctx.fillStyle = AREA_FILL[a.k] ?? LAND;
      ctx.fill("evenodd");
    }

    // roads: one stroke for each run of roads drawn alike (a tile's roads are in drawing order)
    const roadScale = Math.max(0.35, 2 ** (rz - 16));
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const roadTiles = this.tilesIn("roads", rz, box);
    if (rz >= 13) {
      // the dark edge under the big roads: one path for all of them
      ctx.beginPath();
      let w = 0;
      for (const t of roadTiles) {
        for (const r of this.featuresIn(t, t.roads, box)) {
          if (!ROAD_CASED.has(r.k) || !over(r)) continue;
          w = Math.max(w, ROAD_STYLE[r.k]![1]);
          for (let i = 0; i + 1 < r.pts.length; i += 2) {
            const x = r.pts[i]! * s + ox, y = r.pts[i + 1]! * s + oy;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
        }
      }
      if (w > 0) { ctx.strokeStyle = "rgba(10, 12, 15, 0.75)"; ctx.lineWidth = Math.max(0.6, w * roadScale) + 2.4; ctx.stroke(); }
    }
    let style: [string, number] | null = null;
    for (const t of roadTiles) {
      for (const r of this.featuresIn(t, t.roads, box)) {
        if (!over(r)) continue;
        const st = ROAD_STYLE[r.k] ?? ROAD_STYLE.service!;
        if (st !== style) {
          if (style) ctx.stroke();
          style = st;
          ctx.strokeStyle = st[0];
          // zoomed out, the small streets fade back so the big roads carry the map
          ctx.globalAlpha = rz < 15 && st[1] < 4.5 ? Math.max(0.35, 0.55 + (rz - 13) * 0.2) : 1;
          ctx.lineWidth = Math.max(0.6, st[1] * roadScale);
          ctx.beginPath();
        }
        for (let i = 0; i + 1 < r.pts.length; i += 2) {
          const x = r.pts[i]! * s + ox, y = r.pts[i + 1]! * s + oy;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }
      if (style) ctx.stroke();
      style = null;
    }
    ctx.globalAlpha = 1;

    // buildings: one on a tile edge comes in both tiles (all its parts in each); draw it from the first only
    const drawn = new Set<number>();
    const marks: Building[] = [];
    for (const t of this.tilesIn("buildings", rz, box)) {
      const here = new Set<number>();
      for (const b of this.featuresIn(t, t.buildings, box)) {
        if (drawn.has(b.id)) continue;
        here.add(b.id);
        if (!over(b)) continue;
        const owner = this.ownerOf(b);
        const mine = owner !== null && owner === this.me && this.me !== 0;
        // what is on the market (server migration 110): a free building for rent only is blue, one that is not
        // available darker than the rest; a land plot is an empty lot, flat, sandy, with a dashed edge
        const land = b.c === "land", rent = owner === null && b.s === "r", none = owner === null && b.s === "n";
        ctx.beginPath();
        this.ringPath(b.rings, ctx, s, ox, oy);
        // Keep the playable footprint and roof exactly registered. A short southeast extrusion
        // goes underneath the roof and stays inside the raster cache's 24px drawing margin. (Nothing stands on a plot.)
        const rise = land || rz < 16 ? 0 : Math.min(4.5, (rz - 15) * 0.88, (b.maxX - b.minX) * s * 0.12, (b.maxY - b.minY) * s * 0.12);
        if (rise > 0.5) {
          ctx.beginPath(); this.ringPath(b.rings, ctx, s, ox + rise * 1.32, oy + rise * 1.57);
          ctx.fillStyle = "#050b168c"; ctx.fill("evenodd");
          ctx.beginPath(); this.ringPath(b.rings, ctx, s, ox + rise * 0.45, oy + rise);
          ctx.fillStyle = mine ? "#76592a" : owner !== null ? "#4a1c1f" : rent ? "#14233a" : "#15181d"; ctx.fill("evenodd");
          ctx.beginPath(); this.ringPath(b.rings, ctx, s, ox, oy);
        }
        const buyable = owner === null && !rent && !none && this.me !== 0 && b.v <= this.cash && b.l <= this.level;
        ctx.fillStyle = land ? (mine ? "#8a6d2e" : owner !== null ? "#5a2624" : none ? "#25272b" : "#4a4128")
          : mine ? "#d4a843" : owner !== null ? "#7a2a26" : rent ? "#26406a" : none ? "#1c1f24" : buyable ? "#24443a" : "#2a2e35";
        ctx.fill("evenodd");
        if (rise > 1.6) {
          const roof = ctx.createLinearGradient(b.minX * s + ox, b.minY * s + oy, b.maxX * s + ox, b.maxY * s + oy);
          roof.addColorStop(0, "#fff2cc17"); roof.addColorStop(1, "#09193326"); ctx.fillStyle = roof; ctx.fill("evenodd");
        }
        // run down (condition below 35): grimier; cut off or under a lien: a mark at its centre
        if (b.k < 35 && !land) {
          ctx.fillStyle = "rgba(20, 16, 10, 0.45)";
          ctx.fill("evenodd");
        }
        if (b.x && rz >= 16) marks.push(b);
        if (land && rz >= 14) {
          ctx.setLineDash([5, 4]);
          ctx.strokeStyle = mine ? "#f0cf7d" : owner !== null ? "#c9463d" : none ? "#4a4f57" : "#e0c070";
          ctx.lineWidth = rz >= 16 ? 1.6 : 1;
          ctx.stroke();
          ctx.setLineDash([]);
        } else if (rz >= 16) {
          ctx.strokeStyle = mine ? "#f0cf7d" : owner !== null ? "#c9463d" : rent ? "#6c9be0" : none ? "#2b2f36" : buyable ? "#478b6a" : "#363b43";
          ctx.lineWidth = rent ? 1.2 : 0.8;
          ctx.stroke();
        }
      }
      for (const id of here) drawn.add(id);
    }
    for (const b of marks) {
      const cx = ((b.minX + b.maxX) / 2) * s + ox, cy = ((b.minY + b.maxY) / 2) * s + oy;
      const r = Math.max(5, Math.min(12, ((b.maxX - b.minX) * s) / 5));
      if (b.x === "lien") {
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = "#b3261e";
        ctx.fill();
        ctx.fillStyle = "#fff";
        ctx.fillRect(cx - 1, cy - r * 0.55, 2, r * 0.7);
        ctx.fillRect(cx - 1, cy + r * 0.3, 2, 2);
      } else {
        // boarded up: two crossed planks
        ctx.strokeStyle = "#8a6a3a";
        ctx.lineWidth = Math.max(2, r / 3);
        ctx.beginPath();
        ctx.moveTo(cx - r, cy - r * 0.6);
        ctx.lineTo(cx + r, cy + r * 0.6);
        ctx.moveTo(cx - r, cy + r * 0.6);
        ctx.lineTo(cx + r, cy - r * 0.6);
        ctx.stroke();
      }
    }

    if (rz >= 16) this.drawOneWay(ctx, roadTiles.map((t) => this.featuresIn(t, t.roads, box)), rz, s, ox, oy, W, H, over);
    if (rz >= 16) this.drawRoadNames(ctx, rz, s, ox, oy, box);
  }

  // ---- places players can visit (server migration 029)

  private places: MapPlace[] = [];
  private placeColour = new Map<string, string>();
  private placeHidden = new Set<string>();
  private placeDrawn: Array<{ x: number; y: number; r: number; place: MapPlace; group: boolean }> = [];
  private readonly placeListeners: Array<(p: MapPlace) => void> = [];
  setPlaces(list: Array<Omit<MapPlace, "x" | "y">>): void {
    this.places = list.map((p) => ({ ...p, x: lonToX(p.lon), y: latToY(p.lat) }));
    this.overlayVersion++;
    this.dirty = true;
  }
  setPlaceKinds(colours: Map<string, string>, hidden: Set<string>): void {
    this.placeColour = colours;
    this.placeHidden = hidden;
    this.overlayVersion++;
    this.dirty = true;
  }
  onPlace(f: (p: MapPlace) => void): void {
    this.placeListeners.push(f);
  }
  // The game's main destinations (migration 111, modeplaces.ts: the Grand Casino, the Quarantine Zone, The Yard), all
  // of the city's at once (from GET /api/places/city/world), so they show however far the map looks from them.
  private modePlaces: MapPlace[] = [];
  setModePlaces(list: Array<Omit<MapPlace, "x" | "y">>): void {
    this.modePlaces = list.map((p) => ({ ...p, x: lonToX(p.lon), y: latToY(p.lat) }));
    this.overlayVersion++;   // (the kept layer, framecache.ts, draws again)
    this.dirty = true;
  }
  // Raid zones (raidzones.ts): neighbourhoods lit up on the map, a glowing outline and a name; tap one to raid it.
  private raidZones: RaidZone[] = [];
  private zoneCount = new Map<number, number>();   // players raiding each zone now (presence)
  setZoneCounts(c: Map<number, number>): void { this.zoneCount = c; this.overlayVersion++; this.dirty = true; }
  private zoneDrawn: Array<{ x: number; y: number; r: number; zone: RaidZone }> = [];
  private readonly zoneListeners: Array<(z: RaidZone) => void> = [];
  setRaidZones(list: RaidZone[]): void {
    this.raidZones = list;
    this.overlayVersion++;
    this.dirty = true;
  }
  onRaidZone(f: (z: RaidZone) => void): void {
    this.zoneListeners.push(f);
  }
  private drawRaidZones(ctx = this.ctx): void {
    this.zoneDrawn = [];
    if (this.zoom < 11 || this.raidZones.length === 0) return;
    const pulse = 0.5;   // (still: no pulsing glow or moving dashes; owner: "make it so raids arent constantly moving")
    for (const z of this.raidZones) {
      const cx = this.sx(lonToX(z.lon)), cy = this.sy(latToY(z.lat));
      const rpx = Math.abs(this.sx(lonToX(z.lon + z.radius / (111320 * Math.cos(z.lat * Math.PI / 180)))) - cx);
      if (cx < -rpx - 40 || cy < -rpx - 40 || cx > this.width + rpx + 40 || cy > this.height + rpx + 40) continue;
      const col = RARITY[z.rarity].col, big = z.rarity === "legendary" ? 1.8 : z.rarity === "rare" ? 1.3 : 1;
      const rgba = (a: number): string => `rgba(${col[0]},${col[1]},${col[2]},${a})`;
      // the outline: a square, `radius` metres from the centre to each side (owner, 2026-12-18: "i dont want raids to be
      // circles i want them to square"), with the corners only slightly rounded, standing still
      ctx.save();
      ctx.beginPath();
      // (a city zone covers its block exactly: the block's outline; otherwise the square)
      const ring = z.ring && z.ring.length > 2 ? z.ring.map(([lo, la]) => [this.sx(lonToX(lo)), this.sy(latToY(la))] as [number, number]) : null;
      if (ring) { ctx.moveTo(ring[0]![0], ring[0]![1]); for (const q of ring.slice(1)) ctx.lineTo(q[0], q[1]); }
      else ctx.roundRect(cx - rpx, cy - rpx, rpx * 2, rpx * 2, Math.min(10, rpx * 0.06));
      ctx.closePath();
      const g = ctx.createRadialGradient(cx, cy, rpx * 0.1, cx, cy, rpx * 1.1);
      g.addColorStop(0, rgba(0.06)); g.addColorStop(0.7, rgba(0.14)); g.addColorStop(1, rgba(0.26));
      ctx.fillStyle = g; ctx.fill();
      ctx.shadowColor = rgba(0.9); ctx.shadowBlur = (14 + pulse * 10) * big;
      ctx.lineWidth = 2.5; ctx.setLineDash([10, 7]); ctx.strokeStyle = rgba(0.75 + pulse * 0.25); ctx.stroke();
      ctx.restore();
      // its name and danger, on a frosted chip
      if (this.zoom >= 12.5) {
        const label = `${z.name}`, stars = "★".repeat(z.danger) + "☆".repeat(3 - z.danger);
        const top = ring ? Math.min(...ring.map((q) => q[1])) : cy - rpx, ly = top - 26;   // (above the zone, clear of the district's own name in the middle)
        ctx.save();
        ctx.font = "700 13px Inter, 'Segoe UI', system-ui, sans-serif";
        const w = Math.max(ctx.measureText(label).width, 128) + 26;
        ctx.fillStyle = "rgba(20,26,36,.78)"; ctx.strokeStyle = rgba(0.8); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.roundRect(cx - w / 2, ly - 26, w, 42, 12); ctx.fill(); ctx.stroke();
        ctx.textAlign = "center"; ctx.fillStyle = "#fff"; ctx.fillText(label, cx, ly - 8);
        const n = this.zoneCount.get(z.id);
        ctx.font = "700 11px Inter, 'Segoe UI', system-ui, sans-serif"; ctx.fillStyle = rgba(1); ctx.fillText(`${RARITY[z.rarity].label.toUpperCase()} ${stars}  ·  ${n === undefined ? "RAID" : `👥 ${n}`}`, cx, ly + 9);
        ctx.restore();
      }
      this.zoneDrawn.push({ x: cx, y: cy, r: ring ? Math.max(...ring.map((q) => Math.max(Math.abs(q[0] - cx), Math.abs(q[1] - cy)))) : rpx, zone: z });
    }
    this.canvas.dataset.zones = JSON.stringify(this.zoneDrawn.map((d) => ({ id: d.zone.id, name: d.zone.name, x: Math.round(d.x), y: Math.round(d.y), r: Math.round(d.r) })));
  }
  // The places on the map: the mode places, and every other kind close in (into the kept layer, framecache.ts).
  private drawPlaces(ctx = this.ctx): void {
    this.placeDrawn = [];
    this.drawOtherPlaces(ctx);
    this.drawModePlaces(ctx);
    // for the browser tests: one marker of each kind on screen, and the groups
    const ds = this.canvas.dataset;
    ds.places = JSON.stringify(this.placeDrawn.filter((d) => d.x > 40 && d.x < this.width - 40 && d.y > 90 && d.y < this.height - 120)
      .slice(0, 40).map((d) => ({ id: d.place.id, kind: d.group ? "group" : d.place.kind, x: Math.round(d.x), y: Math.round(d.y) })));
  }
  // The three mode places stand out (they are where the game's big modes are): from zoom 11.5, when the whole city is
  // on screen, a bigger marker than any other place with a soft glow in its colour, and from mid zoom (12.5) its name
  // on a frosted chip under it. They are never gathered into a group and are drawn over the other places.
  private drawModePlaces(ctx = this.ctx): void {
    if (this.zoom < 11.5) { this.canvas.dataset.modes = "[]"; return; }
    const seen = new Set<number>(), list: MapPlace[] = [];
    for (const p of [...this.modePlaces, ...this.places]) {
      if (!isModeKind(p.kind) || seen.has(p.id) || this.placeHidden.has(p.kind)) continue;
      seen.add(p.id);
      list.push(p);
    }
    if (!list.length) { this.canvas.dataset.modes = "[]"; return; }
    const r = this.zoom >= 16 ? 19 : this.zoom >= 14 ? 17 : 15;
    const drawn: Array<{ id: number; kind: string; name: string; x: number; y: number }> = [];
    for (const p of list) {
      const x = this.sx(p.x), y = this.sy(p.y);
      if (x < -120 || y < -60 || x > this.width + 120 || y > this.height + 60) continue;
      const colour = this.placeColour.get(p.kind) ?? "#e2b54f";
      ctx.save();
      ctx.shadowColor = colour;
      ctx.shadowBlur = 18;
      ctx.beginPath();
      ctx.arc(x, y, r + 4, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(13, 15, 18, 0.6)";
      ctx.fill();
      ctx.restore();
      drawPlace(ctx, p.kind, colour, x, y, r, true);
      if (this.zoom >= 12.5) {
        ctx.save();
        ctx.font = "800 13px Inter, 'Segoe UI', system-ui, sans-serif";
        const w = ctx.measureText(p.name).width + 22, top = y + r + 7;
        ctx.fillStyle = "rgba(20, 26, 36, 0.82)";
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect(x - w / 2, top, w, 24, 12);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(p.name, x, top + 12.5);
        ctx.restore();
      }
      this.placeDrawn.push({ x, y, r: r + 4, place: p, group: false });
      drawn.push({ id: p.id, kind: p.kind, name: p.name, x: Math.round(x), y: Math.round(y) });
    }
    this.canvas.dataset.modes = JSON.stringify(drawn);
  }
  // Every other place from zoom 14; close in, each its own marker; further out, ones that would overlap are left out.
  private drawOtherPlaces(ctx = this.ctx): void {
    if (this.zoom < 14 || this.places.length === 0) return;
    const shown = this.places.filter((p) => !this.placeHidden.has(p.kind) && !isModeKind(p.kind));
    const colour = (k: string): string => this.placeColour.get(k) ?? "#c9c2b0";
    const r = this.zoom >= 17 ? 12 : 10;
    // markers nearer each other than this (pixels) gather into a group: far apart when zoomed out, just not touching
    // close in
    const near = this.zoom >= 16.5 ? r * 2.1 : 40;
    const groups: Array<{ x: number; y: number; list: MapPlace[] }> = [];
    for (const p of shown) {
      const sx = this.sx(p.x), sy = this.sy(p.y);
      if (sx < -30 || sy < -30 || sx > this.width + 30 || sy > this.height + 30) continue;
      const g = groups.find((q) => Math.hypot(q.x - sx, q.y - sy) < near);
      if (g) {
        g.list.push(p);
        g.x += (sx - g.x) / g.list.length;
        g.y += (sy - g.y) / g.list.length;
      } else groups.push({ x: sx, y: sy, list: [p] });
    }
    for (const { x: gx, y: gy, list: g } of groups) {
      if (g.length === 1) {
        const p = g[0]!, x = this.sx(p.x), y = this.sy(p.y);
        drawPlace(ctx, p.kind, colour(p.kind), x, y, r, p.open);
        this.placeDrawn.push({ x, y, r, place: p, group: false });
        continue;
      }
      // places that would overlap are not drawn at all (owner: "can you remove those circles that have numbers"): zoom
      // in and they come apart into their own markers
      void gx; void gy;
    }
  }
  private placeAt(sx: number, sy: number): { place: MapPlace; group: boolean } | null {
    let best: { place: MapPlace; group: boolean } | null = null, bd = Infinity;
    for (const d of this.placeDrawn) {
      const dist = Math.hypot(d.x - sx, d.y - sy);
      if (dist <= d.r + 6 && dist < bd) {
        bd = dist;
        best = { place: d.place, group: d.group };
      }
    }
    return best;
  }

  // A soft light sweeping over the tiles still loading (instead of a "loading" message); static with reduced motion.
  private anyLoading(): boolean {
    for (const t of this.tiles.values()) if (t.state === "loading" && (t.layer === "buildings" || t.layer === "roads")) return true;
    return false;
  }
  private drawLoading(ctx = this.ctx): void {
    const loading = [...this.tiles.values()].filter((t) => t.state === "loading" && (t.layer === "buildings" || t.layer === "roads"));
    if (loading.length === 0) return;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const now = performance.now();
    const seen = new Set<string>();
    for (const t of loading) {
      const k = `${t.z}/${t.x}/${t.y}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const n = 2 ** t.z;
      const x0 = this.sx(t.x / n), y0 = this.sy(t.y / n), x1 = this.sx((t.x + 1) / n), y1 = this.sy((t.y + 1) / n);
      if (x1 < 0 || y1 < 0 || x0 > this.width || y0 > this.height) continue;
      const w = x1 - x0;
      const p = still ? 0.5 : ((now / 1400) % 1);
      const g = ctx.createLinearGradient(x0 - w + p * 3 * w, y0, x0 + p * 3 * w, y1);
      g.addColorStop(0, "rgba(212, 168, 67, 0)");
      g.addColorStop(0.5, "rgba(212, 168, 67, 0.07)");
      g.addColorStop(1, "rgba(212, 168, 67, 0)");
      ctx.fillStyle = g;
      ctx.fillRect(x0, y0, w, y1 - y0);
    }
    if (!still) this.dirty = true;   // keep sweeping while anything loads
  }

  private linePath(pts: Float64Array, from = 0): void {
    const ctx = this.ctx;
    const s = this.scale, ox = this.width / 2 - this.cx * s, oy = this.height / 2 - this.cy * s;
    for (let i = from; i + 1 < pts.length; i += 2) {
      const x = pts[i]! * s + ox, y = pts[i + 1]! * s + oy;
      if (i === from) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
  }

  // The planned route (dashed), the journey's route ahead (gold), and the character.
  private drawJourney(): void {
    const ctx = this.ctx;
    const now = performance.now();
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    if (this.preview && !this.journey) {
      ctx.beginPath();
      this.linePath(this.preview);
      ctx.setLineDash([2, 9]);
      ctx.strokeStyle = "rgba(230, 189, 90, 0.95)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const at = this.characterWorld(now);
    if (this.journey) {
      ctx.beginPath();
      this.linePath(this.journey.pts);
      ctx.strokeStyle = "rgba(212, 168, 67, 0.35)";
      ctx.lineWidth = 9;
      ctx.stroke();
      ctx.beginPath();
      this.linePath(this.journey.pts);
      ctx.strokeStyle = "#e6bd5a";
      ctx.lineWidth = 3;
      ctx.stroke();
      const end = this.journey.pts;
      const ex = this.sx(end[end.length - 2]!), ey = this.sy(end[end.length - 1]!);
      ctx.beginPath();
      ctx.arc(ex, ey, 6, 0, Math.PI * 2);
      ctx.fillStyle = "#0d0f12";
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = "#e6bd5a";
      ctx.stroke();
    }
    if (!at) return;
    const x = this.sx(at.x), y = this.sy(at.y);
    if (x < -40 || y < -40 || x > this.width + 40 || y > this.height + 120) return;
    // Close in (street level), the player's character itself (Kian, kian.ts) stands there: walking along a journey,
    // facing the way they go, standing still otherwise, over a gold ring on the ground.
    const sp = this.sprites;
    if (sp && this.zoom >= 17) {
      if (this.lastAt) {
        // the step on the screen: one of 8 ways (the man's real walk), and the old left or right
        const r = dir8(this.sx(at.x) - this.sx(this.lastAt.x), this.sy(at.y) - this.sy(this.lastAt.y));
        if (r !== null && Math.hypot(at.x - this.lastAt.x, at.y - this.lastAt.y) > 1e-12) { this.row = r; this.facing = sideOfRow(r, this.facing); }
      }
      this.lastAt = at;
      const h = Math.round(Math.min(110, 56 + (this.zoom - 17) * 22));
      const walking = !!this.journey;
      const { img, w: wf } = pose(sp, walking, this.row, this.facing, now / (1150 / 8), now / 1000, h), w = Math.round(wf), rw = h * sp.w / sp.h;
      ctx.beginPath();
      ctx.ellipse(x, y, rw * 0.42, rw * 0.13, 0, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(212, 168, 67, 0.22)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#d4a843";
      ctx.stroke();
      ctx.drawImage(img, x - w / 2, y - h + h * 0.02, w, h);
      return;
    }
    // the heading: which way the last step went (screen and world y both run down)
    if (this.headAt && Math.hypot(at.x - this.headAt.x, at.y - this.headAt.y) * this.scale > 0.4) this.heading = Math.atan2(at.x - this.headAt.x, -(at.y - this.headAt.y));
    if (!this.headAt || Math.hypot(at.x - this.headAt.x, at.y - this.headAt.y) * this.scale > 0.4) this.headAt = at;
    // a soft halo, then the marker: an arrow pointing the way the player goes (north until they have moved)
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, Math.PI * 2);
    const halo = ctx.createRadialGradient(x, y, 4, x, y, 22);
    halo.addColorStop(0, "rgba(255, 214, 120, 0.32)"); halo.addColorStop(1, "rgba(255, 214, 120, 0)");
    ctx.fillStyle = halo;
    ctx.fill();
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.heading ?? 0);
    ctx.beginPath();
    ctx.moveTo(0, -14);
    ctx.lineTo(10, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-10, 10);
    ctx.closePath();
    ctx.lineJoin = "round";
    ctx.shadowColor = "rgba(0, 0, 0, 0.6)"; ctx.shadowBlur = 6;
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = "#0d0f12";
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#f4c95d";
    ctx.fill();
    ctx.beginPath();   // a lighter left face: the arrow reads as a solid pointer
    ctx.moveTo(0, -14); ctx.lineTo(0, 5); ctx.lineTo(-10, 10); ctx.closePath();
    ctx.fillStyle = "#ffe19a";
    ctx.fill();
    ctx.restore();
  }

  // Arrows along one-way roads, pointing the way traffic may go, about every 140 pixels (counted from each road's
  // start, so every bitmap puts them in the same places). (W, H): the bitmap's size in CSS pixels.
  private drawOneWay(ctx: CanvasRenderingContext2D, tiles: Road[][], rz: number, s: number, ox: number, oy: number, W: number, H: number,
    over: (b: Bounds) => boolean): void {
    const size = Math.max(3.5, Math.min(7, 3.5 * 2 ** (rz - 16)));
    const gap = 140;
    ctx.fillStyle = "rgba(220, 214, 200, 0.55)";
    const seen = new Set<string>();
    for (const roads of tiles) {
      for (const r of roads) {
        if (!r.o || r.pts.length < 4 || !over(r)) continue;
        // the same road from two tiles (each tile sends the whole of every road it touches) is one; two roads that only
        // start at the same junction with as many points are not (keyed on the first point alone, one of them was
        // dropped, and the routes found went across the blocks to the next street: "the route leaves the streets")
        const n = r.pts.length, m = (n >> 2) << 1;
        const key = `${n}:${r.pts[0]},${r.pts[1]}:${r.pts[m]},${r.pts[m + 1]}:${r.pts[n - 2]},${r.pts[n - 1]}`;
        if (seen.has(key)) continue;
        seen.add(key);
        let carry = gap / 2;
        for (let i = 0; i + 3 < r.pts.length; i += 2) {
          const x0 = r.pts[i]! * s + ox, y0 = r.pts[i + 1]! * s + oy;
          const x1 = r.pts[i + 2]! * s + ox, y1 = r.pts[i + 3]! * s + oy;
          const len = Math.hypot(x1 - x0, y1 - y0);
          if (len < 0.01) continue;
          if (Math.max(x0, x1) < -20 || Math.min(x0, x1) > W + 20 || Math.max(y0, y1) < -20 || Math.min(y0, y1) > H + 20) {
            carry = (carry + len) % gap;
            continue;
          }
          const ux = ((x1 - x0) / len) * r.o, uy = ((y1 - y0) / len) * r.o;
          let at = gap - carry;
          while (at < len) {
            const px = x0 + ((x1 - x0) * at) / len, py = y0 + ((y1 - y0) * at) / len;
            // a small filled chevron pointing along (ux, uy)
            ctx.beginPath();
            ctx.moveTo(px + ux * size, py + uy * size);
            ctx.lineTo(px - ux * size - uy * size * 0.8, py - uy * size + ux * size * 0.8);
            ctx.lineTo(px - ux * size * 0.35, py - uy * size * 0.35);
            ctx.lineTo(px - ux * size + uy * size * 0.8, py - uy * size - ux * size * 0.8);
            ctx.closePath();
            ctx.fill();
            at += gap;
          }
          carry = (carry + len) % gap;
        }
      }
    }
  }

  // Road names: each at the middle of its road's longest segment, turned along it; one label per name in each 200 px.
  // Placed once for all loaded roads at a render zoom (so a name over two bitmaps is the same in both), then each bitmap
  // draws the ones over it.
  private labelCache: { key: string; list: Label[] } | null = null;
  private readonly textWidth = new Map<string, number>();
  private roadLabels(ctx: CanvasRenderingContext2D, rz: number): Label[] {
    const key = `${rz}/${this.buildingsVersion}`;
    if (this.labelCache?.key === key) return this.labelCache.list;
    const d = dataZoom("roads", rz);
    const s = TILE * 2 ** rz;
    const tiles = [...this.tiles.values()].filter((t) => t.layer === "roads" && t.state === "ready" && t.z === d?.dz)
      .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    const list: Label[] = [];
    const byName = new Map<string, Array<[number, number]>>();
    for (const t of tiles) {
      for (const r of t.roads) {
        if (!r.n || r.pts.length < 4) continue;
        let best = -1, bestLen = 0;
        for (let i = 0; i + 3 < r.pts.length; i += 2) {
          const len = Math.hypot((r.pts[i + 2]! - r.pts[i]!) * s, (r.pts[i + 3]! - r.pts[i + 1]!) * s);
          if (len > bestLen) {
            bestLen = len;
            best = i;
          }
        }
        let textW = this.textWidth.get(r.n);
        if (textW === undefined) {
          textW = ctx.measureText(r.n).width;
          this.textWidth.set(r.n, textW);
        }
        if (best < 0 || bestLen < textW + 12) continue;
        const x1 = r.pts[best]!, y1 = r.pts[best + 1]!, x2 = r.pts[best + 2]!, y2 = r.pts[best + 3]!;
        const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
        const near = byName.get(r.n) ?? [];
        if (near.some(([px, py]) => Math.hypot((px - mx) * s, (py - my) * s) < 200)) continue;
        near.push([mx, my]);
        byName.set(r.n, near);
        let a = Math.atan2(y2 - y1, x2 - x1);
        if (a > Math.PI / 2) a -= Math.PI;
        else if (a < -Math.PI / 2) a += Math.PI;
        list.push({ n: r.n, x: mx, y: my, a, r: textW / 2 + 8, w: textW, x1, y1, x2, y2, len: bestLen });
      }
    }
    this.labelCache = { key, list };
    return list;
  }

  private drawRoadNames(ctx: CanvasRenderingContext2D, rz: number, s: number, ox: number, oy: number, box: [number, number, number, number]): void {
    ctx.font = "600 11px Inter, 'Segoe UI', system-ui, sans-serif";
    const labels = this.roadLabels(ctx, rz);
    ctx.fillStyle = "#cfd3d8";
    ctx.strokeStyle = "rgba(14, 16, 20, 0.9)";
    ctx.lineWidth = 3;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const moved = this.labelMoves.rz === rz ? this.labelMoves.at : null;
    for (const l of labels) {
      // moved along its street off the player's marker, or waiting until they walk on (null)
      const at = moved?.get(l);
      if (at === null) continue;
      const lx = at ? at[0] : l.x, ly = at ? at[1] : l.y;
      const m = l.r / s;
      if (lx + m < box[0] || lx - m > box[2] || ly + m < box[1] || ly - m > box[3]) continue;
      ctx.save();
      ctx.translate(lx * s + ox, ly * s + oy);
      ctx.rotate(l.a);
      ctx.strokeText(l.n, 0, 0);
      ctx.fillText(l.n, 0, 0);
      ctx.restore();
    }
  }

  // ---- street life

  private personSize(): number {
    return Math.max(2.8, Math.min(10, 2.8 * 2 ** (this.zoom - 16)));
  }

  // The person drawn under the screen point, if any (a generous radius: they are small and moving).
  // Someone (or a car) under the screen point. A finger needs room: about 44 px across on a touch screen.
  private personAt(sx: number, sy: number, tap = false): Person | null {
    if (!this.streetShown) return null;
    const r = Math.max(tap && this.coarse ? 22 : 12, this.personSize() * 2) / this.scale;
    return this.street.personAt(this.wx(sx), this.wy(sy), r, tap);
  }
  private readonly coarse = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)").matches ?? false);

  // The person or car selected (their card is open): a ring round them that follows them as they move.
  private selectedPerson: string | null = null;
  selectPerson(id: string | null): void {
    this.selectedPerson = id;
    this.streetDrawn = 0;
  }

  // How busy a tile of zoom STREET_Z is, from the buildings and land use loaded for it.
  private tileInfo(tx: number, ty: number): TileInfo {
    const key = `${tx}/${ty}/${this.buildingsVersion}`;
    const hit = this.tileInfos.get(key);
    if (hit) return hit;
    if (this.tileInfos.size > 2000) this.tileInfos.clear();
    const n = 2 ** STREET_Z;
    const x0 = tx / n, y0 = ty / n, x1 = (tx + 1) / n, y1 = (ty + 1) / n;
    let buildings = 0, busy = 0, cond = 0;
    const seen = new Set<number>();
    for (const t of this.tiles.values()) {
      if (t.layer !== "buildings" || t.state !== "ready") continue;
      for (const b of t.buildings) {
        const bx = (b.minX + b.maxX) / 2, by = (b.minY + b.maxY) / 2;
        if (bx < x0 || bx >= x1 || by < y0 || by >= y1 || seen.has(b.id)) continue;
        seen.add(b.id);
        buildings++;
        cond += b.k;
        if (BUSY.has(b.c)) busy++;
      }
    }
    let area: string | null = null;
    const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
    // whether this part's building outlines are in yet (nobody is put on the street before: they would walk through them)
    let ready = false;
    for (const t of this.tiles.values()) {
      if (t.layer !== "buildings" || t.state !== "ready") continue;
      const m = 2 ** t.z;
      if (mx >= t.x / m && mx < (t.x + 1) / m && my >= t.y / m && my < (t.y + 1) / m) { ready = true; break; }
    }
    for (const t of this.tiles.values()) {
      if (t.layer !== "areas" || t.state !== "ready") continue;
      for (const a of t.areas) {
        let inside = false;
        for (const r of a.rings) if (inRing(r, mx, my)) inside = !inside;
        // water and parks win over the land use under them
        if (inside && (area === null || a.k === "water" || (a.k in { park: 1, wood: 1, grass: 1 } && area !== "water"))) area = a.k;
      }
    }
    const info: TileInfo = { buildings, busy, condition: buildings ? cond / buildings : 70, area, ready };
    this.tileInfos.set(key, info);
    return info;
  }

  // People on their own canvas, up to 30 times a second, at zoom 16 and closer.
  private zoomMovedAt = -Infinity;
  private lastStreetZoom = NaN;
  private drawStreet(t: number): void {
    if (this.zoom !== this.lastStreetZoom) {
      this.lastStreetZoom = this.zoom;
      this.zoomMovedAt = t;
    }
    const show = this.zoom >= 16 && !this.anim && !this.streetOff;
    if (!show) {
      if (this.streetShown) {
        this.octx.setTransform(1, 0, 0, 1, 0, 0);
        this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
        this.streetShown = false;
        this.overlay.dataset.count = "0";
      }
      return;
    }
    if (t - this.streetDrawn < 33) return;
    this.streetDrawn = t;
    this.street.setRoads(this.roadLinesCached());
    this.street.setBuildings(this.buildingsCached());
    const ctx = this.octx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    this.streetShown = true;
    if (this.street.roadCount === 0) return;
    const pad = 40 / this.scale;
    const box: [number, number, number, number] = [this.wx(0) - pad, this.wy(0) - pad, this.wx(this.width) + pad, this.wy(this.height) + pad];
    const phone = this.width < 700 || (window.matchMedia?.("(pointer: coarse)").matches ?? false);
    // while a pinch or the wheel changes the zoom, the people stay where they are (drawn at the new scale) instead of
    // the street being worked out again for a view that changes every frame
    const zooming = this.pinching || t - this.zoomMovedAt < 160;
    // people keep away from a wanted player (070)
    const me = this.wantedStars > 0 ? this.characterAt() : null;
    this.street.setWary(me ? lonToX(me[0]) : 0, me ? latToY(me[1]) : 0, me ? this.wantedStars : 0);
    const people = zooming && this.street.drawn().length ? [...this.street.drawn()]
      : this.street.people(box, Date.now(), phone ? 80 : 150, (x, y) => this.tileInfo(x, y));
    const size = this.personSize();
    // cars under people
    const onFoot = (x: Person): number => (isVehicle(x.kind) ? 0 : 1);
    people.sort((a, b) => onFoot(a) - onFoot(b));
    if (ROUTES) {
      // the route overlay: everyone's planned way, faintly, with where it ends
      ctx.lineWidth = 1.5;
      for (const p of people) {
        const r = this.street.routeOf(p);
        if (!r || r.length < 4) continue;
        ctx.strokeStyle = isVehicle(p.kind) ? "rgba(120, 180, 255, 0.45)" : p.kind === "police" ? "rgba(90, 120, 255, 0.6)" : "rgba(255, 220, 120, 0.4)";
        ctx.beginPath();
        ctx.moveTo(this.sx(r[0]!), this.sy(r[1]!));
        for (let i = 2; i < r.length; i += 2) ctx.lineTo(this.sx(r[i]!), this.sy(r[i + 1]!));
        ctx.stroke();
        ctx.fillStyle = ctx.strokeStyle;
        ctx.fillRect(this.sx(r[r.length - 2]!) - 2, this.sy(r[r.length - 1]!) - 2, 4, 4);
      }
    }
    for (const p of people) drawPerson(ctx, p, this.sx(p.x), this.sy(p.y), size);
    if (this.selectedPerson) {
      const sel = people.find((p) => p.id === this.selectedPerson);
      if (sel) {
        ctx.beginPath();
        ctx.arc(this.sx(sel.x), this.sy(sel.y), Math.max(9, size * 1.4), 0, Math.PI * 2);
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = "#e6bd5a";
        ctx.stroke();
      }
    }
    // for the browser tests: how many are out, and where one of each kind is on screen (twice a second is plenty)
    if (Date.now() - this.hookAt < 500) return;
    this.hookAt = Date.now();
    const ds = this.overlay.dataset;
    ds.count = String(people.length);
    ds.tiles = String(this.tiles.size);
    // (only where a tap reaches the map: not under a card, the hotbar or a button)
    const r0 = this.canvas.getBoundingClientRect();
    const open = (sx: number, sy: number): boolean => {
      const e = document.elementFromPoint(r0.left + sx, r0.top + sy);
      return e === this.canvas || e === this.overlay;
    };
    const reach = (x: Person): boolean => this.sx(x.x) > 40 && this.sx(x.x) < this.width - 80 && this.sy(x.y) > 80 && this.sy(x.y) < this.height - 120
      && open(this.sx(x.x), this.sy(x.y));
    ds.people = JSON.stringify(people.filter((x) => x.kind === "walker" && x.alpha > 0.9 && reach(x)).slice(0, 12)
      .map((x) => ({ id: x.id, sx: Math.round(this.sx(x.x)), sy: Math.round(this.sy(x.y)), lon: xToLon(x.x), lat: yToLat(x.y) })));
    ds.officers = JSON.stringify(people.filter((x) => x.kind === "police" && !x.unit && x.alpha > 0.9 && reach(x)).slice(0, 6)
      .map((x) => ({ id: x.id, sx: Math.round(this.sx(x.x)), sy: Math.round(this.sy(x.y)), lon: xToLon(x.x), lat: yToLat(x.y) })));
    for (const k of ["walker", "police", "car", "traffic", "gang", "firefighter", "paramedic", "firetruck", "ambulance"]) {
      const q = people.find((x) => x.kind === k && x.alpha > 0.9 && this.sx(x.x) > 40 && this.sx(x.x) < this.width - 40 && this.sy(x.y) > 80 && this.sy(x.y) < this.height - 120
        && open(this.sx(x.x), this.sy(x.y)));
      ds[k] = q ? `${Math.round(this.sx(q.x))},${Math.round(this.sy(q.y))}` : "";
    }
  }

  // roadLines() makes a new array each call; the street keeps its graph while the road tiles stay the same.
  private roadCache: { sig: string; lines: Array<{ k: string; o: number; pts: Float64Array }> } | null = null;
  // The building outlines loaded (for the street: nobody walks through one), the same array while the tiles stay.
  private buildingCache: { sig: string; list: Array<{ minX: number; minY: number; maxX: number; maxY: number; rings: Float64Array[] }> } | null = null;
  private buildingsCached(): Array<{ minX: number; minY: number; maxX: number; maxY: number; rings: Float64Array[] }> {
    let sig = "";
    const ready = [...this.tiles.values()].filter((t) => t.layer === "buildings" && t.state === "ready" && t.buildings);
    for (const t of ready) sig += `${t.key};`;
    if (this.buildingCache && this.buildingCache.sig === sig) return this.buildingCache.list;
    this.buildingCache = { sig, list: ready.flatMap((t) => t.buildings!) };
    return this.buildingCache.list;
  }

  private roadLinesCached(): Array<{ k: string; o: number; pts: Float64Array }> {
    let sig = "";
    for (const t of this.tiles.values()) if (t.layer === "roads" && t.state === "ready") sig += `${t.key};`;
    if (this.roadCache && this.roadCache.sig === sig) return this.roadCache.lines;
    this.roadCache = { sig, lines: this.roadLines() };
    return this.roadCache.lines;
  }

  // ---- animation

  private step(now: number): void {
    if (this.journey) this.dirty = true;   // a moving character is redrawn every frame
    // standing at street level, the character plays its idle loop: redrawn when its frame changes
    else if (this.sprites && this.zoom >= 17 && this.sprites.idle[this.facing]?.length) {
      const f = Math.floor(now / 1000 * this.sprites.idleFps);
      if (f !== this.idleFrame) { this.idleFrame = f; this.dirty = true; }
    }
    if (this.anim) {
      const a = this.anim;
      const k = a.ms <= 0 ? 1 : Math.min(1, (now - a.start) / a.ms);
      const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2;
      this.cx = a.from[0] + (a.to[0] - a.from[0]) * e;
      this.cy = a.from[1] + (a.to[1] - a.from[1]) * e;
      this.zoom = a.from[2] + (a.to[2] - a.from[2]) * e;
      this.dirty = true;
      if (k >= 1) {
        this.anim = null;
        this.changed();
      }
    } else if (this.velocity) {
      const v = this.velocity;
      const dt = Math.min(50, now - v.t);
      v.t = now;
      this.cx -= (v.vx * dt) / this.scale;
      this.cy -= (v.vy * dt) / this.scale;
      const decay = Math.exp(-dt / 180);
      v.vx *= decay;
      v.vy *= decay;
      this.dirty = true;
      if (Math.hypot(v.vx, v.vy) < 0.02) {
        this.velocity = null;
        this.changed();
      }
    }
  }

  // ---- hit testing and input

  // A building's outline as loaded for the map (world coordinates, y down), or null when its tile is not loaded.
  footprint(id: number): Float64Array[] | null {
    for (const t of this.tiles.values()) {
      if (!t.buildings) continue;
      for (const b of t.buildings) if (b.id === id) return b.rings;
    }
    return null;
  }

  // The smallest building containing the screen point (a shop drawn inside a mall wins).
  // The building nearest the screen point within `px` pixels of its outline's box (for a finger just off it).
  private buildingNear(sx: number, sy: number, px: number): number {
    const x = this.wx(sx), y = this.wy(sy), m = px / this.scale;
    let hit = 0, best = Infinity;
    for (const t of this.drawable("buildings")) {
      for (const b of t.buildings) {
        if (x < b.minX - m || x > b.maxX + m || y < b.minY - m || y > b.maxY + m) continue;
        const dx = Math.max(b.minX - x, 0, x - b.maxX), dy = Math.max(b.minY - y, 0, y - b.maxY), d = Math.hypot(dx, dy);
        if (d < best) {
          best = d;
          hit = b.id;
        }
      }
    }
    return hit;
  }

  // Loads the street-level tiles of `layer` covering the box round two points (a route's ends, with a margin), even
  // off screen, so the route finder has every street in between; resolves when they are in (or after `waitMs`).
  // At most `max` tiles (a walk of a few kilometres).
  async loadAround(layer: "roads" | "buildings", a: [number, number], b: [number, number], margin = 0.004, max = 120, waitMs = 12000): Promise<void> {
    const d = dataZoom(layer, 17)!;
    const n = 2 ** d.dz;
    const x0 = Math.floor(lonToX(Math.min(a[0], b[0]) - margin) * n), x1 = Math.floor(lonToX(Math.max(a[0], b[0]) + margin) * n);
    const y0 = Math.floor(latToY(Math.max(a[1], b[1]) + margin) * n), y1 = Math.floor(latToY(Math.min(a[1], b[1]) - margin) * n);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > max) return;
    const keys: string[] = [];
    const jobs: Array<Promise<void>> = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const key = `${layer}/${d.dz}/${x}/${y}`;
      keys.push(key);
      const t = this.tiles.get(key);
      if (t) { t.used = ++this.useClock; continue; }
      jobs.push(blocksMissing ? this.fetchTile(layer, d.dz, x, y, d.detail) : this.fetchBlock(layer, d.dz, x, y, d.detail));
    }
    const until = performance.now() + waitMs;
    await Promise.race([Promise.allSettled(jobs), new Promise((r) => window.setTimeout(r, waitMs))]);
    // tiles another request was already loading: wait for them too
    while (performance.now() < until && keys.some((k) => this.tiles.get(k)?.state === "loading")) await new Promise((r) => window.setTimeout(r, 150));
  }

  // The outline (outer ring, world units) of the building at (lon, lat), or of building `id`; null when not loaded.
  buildingRing(lon: number, lat: number, id = 0): Float64Array | null {
    const x = lonToX(lon), y = latToY(lat);
    for (const t of this.tiles.values()) {
      if (t.layer !== "buildings" || t.state !== "ready") continue;
      for (const b of t.buildings) {
        if (id ? b.id !== id : x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
        if (!id) {
          let inside = false;
          for (const r of b.rings) if (inRing(r, x, y)) inside = !inside;
          if (!inside) continue;
        }
        return b.rings[0] ?? null;
      }
    }
    return null;
  }

  // Where to walk in to reach (lon, lat): the point itself when it is in a loaded building (building `id` when given)
  // or within `m` metres of its outline, else for a given building the nearest point of its outline; null when it is
  // not at a building (or the building is not loaded).
  walkInPoint(lon: number, lat: number, id = 0, m = 4): [number, number] | null {
    const x = lonToX(lon), y = latToY(lat);
    const unit = m / (40075016.686 * Math.cos((lat * Math.PI) / 180));
    let best: { d: number; x: number; y: number } | null = null;
    for (const t of this.drawable("buildings")) {
      for (const b of t.buildings) {
        if (id ? b.id !== id : x < b.minX - unit || x > b.maxX + unit || y < b.minY - unit || y > b.maxY + unit) continue;
        let inside = false;
        for (const r of b.rings) if (inRing(r, x, y)) inside = !inside;
        if (inside) return [lon, lat];
        for (const r of b.rings) {
          for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
            const ax = r[j]!, ay = r[j + 1]!, dx = r[i]! - ax, dy = r[i + 1]! - ay, l2 = dx * dx + dy * dy;
            const k = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
            const px = ax + dx * k, py = ay + dy * k, d = Math.hypot(px - x, py - y);
            if (!best || d < best.d) best = { d, x: px, y: py };
          }
        }
      }
    }
    if (!best) return null;
    if (best.d <= unit) return [lon, lat];
    return id ? [xToLon(best.x), yToLat(best.y)] : null;
  }

  buildingAt(sx: number, sy: number): number {
    const x = this.wx(sx), y = this.wy(sy);
    let hit = 0, hitArea = Infinity;
    for (const t of this.drawable("buildings")) {
      for (const b of t.buildings) {
        if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
        let inside = false;
        for (const r of b.rings) if (inRing(r, x, y)) inside = !inside;
        const area = (b.maxX - b.minX) * (b.maxY - b.minY);
        if (inside && area < hitArea) {
          hit = b.id;
          hitArea = area;
        }
      }
    }
    return hit;
  }

  private zoomAround(sx: number, sy: number, z: number): void {
    const wx = this.wx(sx), wy = this.wy(sy);
    this.zoom = clampZoom(z);
    this.cx = wx - (sx - this.width / 2) / this.scale;
    this.cy = wy - (sy - this.height / 2) / this.scale;
    this.anim = null;
    this.changed();
  }

  private bindInput(): void {
    const c = this.canvas;
    const pointers = new Map<number, { x: number; y: number }>();
    let drag: { x: number; y: number; cx: number; cy: number } | null = null;
    let pinch: { d: number; zoom: number; mx: number; my: number } | null = null;
    let moved = false;
    let lastTap = 0;
    let lastTapAt = { x: 0, y: 0 };   // a double tap is two taps close together in place as well as in time
    const trail: Array<{ x: number; y: number; t: number }> = [];

    c.addEventListener("wheel", (e) => {
      e.preventDefault();
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.zoomAround(e.clientX, e.clientY, this.zoom - delta * 0.0022);
    }, { passive: false });

    c.addEventListener("pointerdown", (e) => {
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      this.anim = null;
      this.velocity = null;
      trail.length = 0;
      if (pointers.size === 1) drag = { x: e.clientX, y: e.clientY, cx: this.cx, cy: this.cy };
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
        this.pinching = true;
        drag = null;
      }
    });

    c.addEventListener("pointermove", (e) => {
      if (!pointers.has(e.pointerId)) {
        // a mouse over someone: who it is (the page shows a tooltip)
        if (e.pointerType === "mouse" && this.hoverListeners.length) {
          const who = this.personAt(e.clientX, e.clientY);
          for (const f of this.hoverListeners) f(who, e.clientX, e.clientY);
        }
        return;
      }
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d > 0 && pinch.d > 0) this.zoomAround(pinch.mx, pinch.my, pinch.zoom + Math.log2(d / pinch.d));
        moved = true;
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 4) {
          moved = true;
          this.follow = false;   // (the player moved the map: stop following until Locate)
          c.classList.add("dragging");
        }
        this.cx = drag.cx - dx / this.scale;
        this.cy = drag.cy - dy / this.scale;
        trail.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (trail.length > 6) trail.shift();
        this.dirty = true;
      }
    });

    const end = (e: PointerEvent): void => {
      pointers.delete(e.pointerId);
      c.classList.remove("dragging");
      if (pointers.size < 2) {
        pinch = null;
        this.pinching = false;
      }
      if (pointers.size > 0) return;
      // what the last tap did, for the browser tests
      this.canvas.dataset.tap = moved ? "drag" : e.type !== "pointerup" ? e.type : e.button !== 0 ? "button" : "";
      if (!moved && e.type === "pointerup" && e.button === 0) {
        const now = performance.now();
        if (now - lastTap < 300 && Math.hypot(e.clientX - lastTapAt.x, e.clientY - lastTapAt.y) < 30) {
          this.zoomAround(e.clientX, e.clientY, Math.round(this.zoom) + 1);
          lastTap = 0;
          this.canvas.dataset.tap = "zoom";
        } else {
          lastTap = now;
          lastTapAt = { x: e.clientX, y: e.clientY };
          // a place's marker under the finger (or a group of them: zoom in on it)
          const pl = this.placeAt(e.clientX, e.clientY);
          // no marker there: a raid zone under the finger (its label, or anywhere inside it close in)
          const zn = pl ? null : this.zoneDrawn.find((d) => { const m = Math.max(34, this.zoom >= 15 ? 0 : d.r * 0.9); return Math.abs(d.x - e.clientX) < m && Math.abs(d.y - e.clientY) < m; });   // (a square zone: a square to tap)
          if (zn) { drag = null; this.canvas.dataset.tap = `zone ${zn.zone.id}`; for (const f of this.zoneListeners) f(zn.zone); this.changed(); return; }
          if (pl) {
            drag = null;
            if (pl.group) {
              this.canvas.dataset.tap = "places";
              this.zoomAround(e.clientX, e.clientY, Math.max(Math.round(this.zoom) + 1, 17));
            } else {
              this.canvas.dataset.tap = `place ${pl.place.id}`;
              for (const f of this.placeListeners) f(pl.place);
            }
            this.changed();
            return;
          }
          // a person under the finger; inside a building's outline only one drawn right there (they walk outside)
          let who = this.personAt(e.clientX, e.clientY, true);
          if (who && this.buildingAt(e.clientX, e.clientY) !== 0 &&
            Math.hypot(this.sx(who.x) - e.clientX, this.sy(who.y) - e.clientY) > Math.max(this.personSize() * 1.5, this.coarse ? 14 : 0)) who = null;
          if (who) {
            this.canvas.dataset.tap = "person";
            for (const f of this.personListeners) f(who, xToLon(who.x), yToLat(who.y));
            drag = null;
            this.changed();
            return;
          }
          // a building under the finger, or (on a touch screen) one just beside it
          const id = this.buildingAt(e.clientX, e.clientY) || (this.coarse ? this.buildingNear(e.clientX, e.clientY, 14) : 0);
          this.canvas.dataset.tap = id ? `building ${id}` : "street";
          this.select(id);
          for (const f of this.selectListeners) f(id);
          if (id === 0) {
            const lon = xToLon(this.wx(e.clientX)), lat = yToLat(this.wy(e.clientY));
            for (const f of this.streetListeners) f(lon, lat);
          }
        }
      } else if (moved && drag && trail.length >= 2) {
        const a = trail[0]!, b = trail[trail.length - 1]!;
        const dt = b.t - a.t;
        if (dt > 0 && performance.now() - b.t < 80) {
          this.velocity = { vx: (b.x - a.x) / dt, vy: (b.y - a.y) / dt, t: performance.now() };
        }
      }
      drag = null;
      this.changed();
    };
    c.addEventListener("pointerup", end);
    c.addEventListener("pointercancel", end);

    window.addEventListener("keydown", (e) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      const step = 120 / this.scale;
      if (e.key === "+" || e.key === "=") this.zoomAround(this.width / 2, this.height / 2, Math.round(this.zoom) + 1);
      else if (e.key === "-" || e.key === "_") this.zoomAround(this.width / 2, this.height / 2, Math.round(this.zoom) - 1);
      else if (e.key === "ArrowLeft") this.cx -= step;
      else if (e.key === "ArrowRight") this.cx += step;
      else if (e.key === "ArrowUp") this.cy -= step;
      else if (e.key === "ArrowDown") this.cy += step;
      else return;
      this.changed();
    });
  }
}

// Points sent as positions on an `extent` grid over box [w, s, e, n] (x from the west edge, y from the north edge)
// back to world units.
function decodeGrid(flat: number[], box: [number, number, number, number], extent: number): Float64Array {
  const [w, s, e, n] = box;
  const out = new Float64Array(flat.length);
  for (let i = 0; i + 1 < flat.length; i += 2) {
    out[i] = lonToX(w + (flat[i]! * (e - w)) / extent);
    out[i + 1] = latToY(n - (flat[i + 1]! * (n - s)) / extent);
  }
  return out;
}

// A road name placed at a render zoom: its middle (x, y), angle, half-diagonal r and text width w in CSS pixels, and
// the stretch (x1, y1)-(x2, y2) of length `len` pixels it sits on (world units otherwise).
interface Label {
  n: string;
  x: number;
  y: number;
  a: number;
  r: number;
  w: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  len: number;
}

function roadOf(k: string, n: string | null, o: number, pts: Float64Array): Road {
  return { k, n, o, pts, ...boundsOf([pts]) };
}
function areaOf(k: string, rings: Float64Array[]): Area {
  return { k, rings, ...boundsOf(rings) };
}

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}
