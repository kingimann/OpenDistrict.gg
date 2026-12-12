// OpenWar's map renderer: draws OpenStreetMap building footprints and roads from the game API on a canvas, in the
// Web Mercator projection (EPSG:3857, the projection web maps use). Pan with a drag, zoom with the wheel or a pinch,
// tap a building to select it. No map library: projection, hit testing and drawing are written here.
"use strict";

const GameMap = (() => {
  const TILE = 256;
  const MIN_ZOOM = 3, MAX_ZOOM = 20;
  const BUILDINGS_FROM = 15;   // buildings are fetched and drawn from this zoom on
  const ROADS_FROM = 13;

  const canvas = document.getElementById("map");
  const ctx = canvas.getContext("2d");
  let dpr = window.devicePixelRatio || 1;
  let width = 0, height = 0;

  // The view: the centre in world units (0..1 across the whole Mercator square) and a fractional zoom.
  let cx = 0.5, cy = 0.5, zoom = 4;
  let buildings = [];   // {id, c, o, m, n, rings: [Float64Array of x,y,...], minX, minY, maxX, maxY}
  let roads = [];       // {k, n, pts: Float64Array}
  let selected = 0;
  let dirty = true;
  let fetchTimer = 0, fetchSeq = 0;
  let loadedKey = "";
  const listeners = { select: [], view: [], loading: [] };

  const lonToX = (lon) => (lon + 180) / 360;
  const latToY = (lat) => {
    const c = Math.max(-85.05112878, Math.min(85.05112878, lat)) * Math.PI / 180;
    return (1 - Math.log(Math.tan(c) + 1 / Math.cos(c)) / Math.PI) / 2;
  };
  const xToLon = (x) => x * 360 - 180;
  const yToLat = (y) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  const scale = () => TILE * Math.pow(2, zoom);
  const toScreenX = (x) => (x - cx) * scale() + width / 2;
  const toScreenY = (y) => (y - cy) * scale() + height / 2;
  const toWorldX = (sx) => (sx - width / 2) / scale() + cx;
  const toWorldY = (sy) => (sy - height / 2) / scale() + cy;

  function emit(name, value) { for (const f of listeners[name]) f(value); }

  function resize() {
    dpr = window.devicePixelRatio || 1;
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    dirty = true;
    scheduleFetch();
  }

  function bounds(pad) {
    const w = toWorldX(-width * pad), e = toWorldX(width * (1 + pad));
    const n = toWorldY(-height * pad), s = toWorldY(height * (1 + pad));
    return [xToLon(w), yToLat(s), xToLon(e), yToLat(n)];
  }

  // ---- data

  function projectRing(coords) {
    const a = new Float64Array(coords.length * 2);
    for (let i = 0; i < coords.length; i++) {
      a[i * 2] = lonToX(coords[i][0]);
      a[i * 2 + 1] = latToY(coords[i][1]);
    }
    return a;
  }

  function readBuildings(fc) {
    const out = [];
    for (const f of fc.features || []) {
      const g = f.geometry;
      if (!g) continue;
      const polys = g.type === "MultiPolygon" ? g.coordinates : g.type === "Polygon" ? [g.coordinates] : [];
      const rings = [];
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const poly of polys) {
        for (const ring of poly) {
          const r = projectRing(ring);
          for (let i = 0; i < r.length; i += 2) {
            if (r[i] < minX) minX = r[i];
            if (r[i] > maxX) maxX = r[i];
            if (r[i + 1] < minY) minY = r[i + 1];
            if (r[i + 1] > maxY) maxY = r[i + 1];
          }
          rings.push(r);
        }
      }
      const p = f.properties || {};
      out.push({ id: f.id, c: p.c, o: p.o, m: !!p.m, n: p.n, rings, minX, minY, maxX, maxY });
    }
    return out;
  }

  function readRoads(fc) {
    const out = [];
    for (const f of fc.features || []) {
      const g = f.geometry;
      if (!g) continue;
      const lines = g.type === "MultiLineString" ? g.coordinates : g.type === "LineString" ? [g.coordinates] : [];
      for (const line of lines) out.push({ k: f.properties.k, n: f.properties.n, pts: projectRing(line) });
    }
    return out;
  }

  function scheduleFetch() {
    clearTimeout(fetchTimer);
    fetchTimer = setTimeout(fetchView, 220);
  }

  async function fetchView() {
    if (width === 0) return;
    const z = Math.round(zoom);
    if (z < ROADS_FROM) {
      if (buildings.length || roads.length) { buildings = []; roads = []; dirty = true; }
      loadedKey = "";
      emit("view", { zoom, buildingsShown: false });
      return;
    }
    const b = bounds(0.25).map((v) => v.toFixed(6));
    // A view inside the last loaded box at the same zoom needs no new request.
    const key = z + ":" + b.join(",");
    if (key === loadedKey) return;
    const seq = ++fetchSeq;
    emit("loading", true);
    try {
      const bbox = b.join(",");
      const [r, bl] = await Promise.all([
        Api.get(`/api/map/roads?bbox=${bbox}&z=${z}`),
        z >= BUILDINGS_FROM ? Api.get(`/api/map/buildings?bbox=${bbox}&z=${z}`) : Promise.resolve({ features: [] }),
      ]);
      if (seq !== fetchSeq) return;   // a newer request was made meanwhile
      roads = readRoads(r);
      buildings = readBuildings(bl);
      loadedKey = key;
      dirty = true;
    } catch (e) {
      console.warn("map fetch failed:", e.message);
    } finally {
      if (seq === fetchSeq) emit("loading", false);
    }
    emit("view", { zoom, buildingsShown: z >= BUILDINGS_FROM });
  }

  // ---- drawing

  const ROAD_STYLE = {
    motorway: ["#6b5a2e", 5], trunk: ["#6b5a2e", 4.5], primary: ["#5a5141", 4], secondary: ["#4b4740", 3.4],
    tertiary: ["#43413c", 3], residential: ["#393a3d", 2.2], unclassified: ["#393a3d", 2.2],
    living_street: ["#35363a", 2], pedestrian: ["#33343a", 1.8], service: ["#2e3034", 1.2],
  };

  function fillFor(b) {
    if (b.m) return "#d4a843";
    if (b.o) return "#8f2a24";
    return "#2a2e36";
  }

  function draw() {
    dirty = false;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#0d0f12";
    ctx.fillRect(0, 0, width, height);
    const s = scale();
    const roadScale = Math.max(0.35, Math.pow(2, zoom - 16));

    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const r of roads) {
      const st = ROAD_STYLE[r.k] || ROAD_STYLE.service;
      ctx.strokeStyle = st[0];
      ctx.lineWidth = Math.max(0.6, st[1] * roadScale);
      ctx.beginPath();
      for (let i = 0; i < r.pts.length; i += 2) {
        const x = (r.pts[i] - cx) * s + width / 2, y = (r.pts[i + 1] - cy) * s + height / 2;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    for (const b of buildings) {
      if ((b.maxX - cx) * s + width / 2 < 0 || (b.minX - cx) * s + width / 2 > width ||
          (b.maxY - cy) * s + height / 2 < 0 || (b.minY - cy) * s + height / 2 > height) continue;
      ctx.beginPath();
      for (const r of b.rings) {
        for (let i = 0; i < r.length; i += 2) {
          const x = (r[i] - cx) * s + width / 2, y = (r[i + 1] - cy) * s + height / 2;
          if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
      }
      ctx.fillStyle = fillFor(b);
      ctx.fill("evenodd");
      if (b.id === selected) {
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2.5;
        ctx.stroke();
      } else if (zoom >= 16) {
        ctx.strokeStyle = b.m ? "#f0cf7d" : b.o ? "#c9463d" : "#3c414b";
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    if (zoom >= 16) drawRoadNames(s);
  }

  // A road's name at the middle of its longest segment, turned along it; one label per name in each 200 px.
  function drawRoadNames(s) {
    ctx.font = "12px Georgia, serif";
    ctx.fillStyle = "#b9b3a6";
    ctx.strokeStyle = "rgba(13,15,18,0.85)";
    ctx.lineWidth = 3;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const placed = [];
    for (const r of roads) {
      if (!r.n || r.pts.length < 4) continue;
      let best = -1, bestLen = 0;
      for (let i = 0; i + 3 < r.pts.length; i += 2) {
        const dx = (r.pts[i + 2] - r.pts[i]) * s, dy = (r.pts[i + 3] - r.pts[i + 1]) * s;
        const len = Math.hypot(dx, dy);
        if (len > bestLen) { bestLen = len; best = i; }
      }
      const textW = ctx.measureText(r.n).width;
      if (best < 0 || bestLen < textW + 12) continue;
      const x1 = (r.pts[best] - cx) * s + width / 2, y1 = (r.pts[best + 1] - cy) * s + height / 2;
      const x2 = (r.pts[best + 2] - cx) * s + width / 2, y2 = (r.pts[best + 3] - cy) * s + height / 2;
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      if (mx < 0 || my < 0 || mx > width || my > height) continue;
      if (placed.some((p) => p.n === r.n && Math.hypot(p.x - mx, p.y - my) < 200)) continue;
      placed.push({ n: r.n, x: mx, y: my });
      let a = Math.atan2(y2 - y1, x2 - x1);
      if (a > Math.PI / 2) a -= Math.PI; else if (a < -Math.PI / 2) a += Math.PI;
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(a);
      ctx.strokeText(r.n, 0, 0);
      ctx.fillText(r.n, 0, 0);
      ctx.restore();
    }
  }

  function frame() {
    if (dirty) draw();
    requestAnimationFrame(frame);
  }

  // ---- hit testing

  function inRing(r, x, y) {
    let inside = false;
    for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
      const xi = r[i], yi = r[i + 1], xj = r[j], yj = r[j + 1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function buildingAt(sx, sy) {
    const x = toWorldX(sx), y = toWorldY(sy);
    // The smallest building that contains the point wins (a shop drawn inside a mall).
    let hit = null, hitArea = Infinity;
    for (const b of buildings) {
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
      let inside = false;
      for (const r of b.rings) if (inRing(r, x, y)) inside = !inside;
      const area = (b.maxX - b.minX) * (b.maxY - b.minY);
      if (inside && area < hitArea) { hit = b; hitArea = area; }
    }
    return hit;
  }

  // ---- input

  const pointers = new Map();
  let dragStart = null, pinch = null, moved = false;

  function zoomAround(sx, sy, newZoom) {
    newZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, newZoom));
    const wx = toWorldX(sx), wy = toWorldY(sy);
    zoom = newZoom;
    cx = wx - (sx - width / 2) / scale();
    cy = wy - (sy - height / 2) / scale();
    dirty = true;
    scheduleFetch();
  }

  canvas.addEventListener("wheel", (e) => {
    e.preventDefault();
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    zoomAround(e.clientX, e.clientY, zoom - delta * 0.0022);
  }, { passive: false });

  canvas.addEventListener("pointerdown", (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    moved = false;
    if (pointers.size === 1) dragStart = { x: e.clientX, y: e.clientY, cx, cy };
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
      dragStart = null;
    }
  });

  canvas.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0 && pinch.d > 0) zoomAround(pinch.mx, pinch.my, pinch.zoom + Math.log2(d / pinch.d));
      moved = true;
    } else if (dragStart) {
      const dx = e.clientX - dragStart.x, dy = e.clientY - dragStart.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) { moved = true; canvas.classList.add("dragging"); }
      cx = dragStart.cx - dx / scale();
      cy = dragStart.cy - dy / scale();
      dirty = true;
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    canvas.classList.remove("dragging");
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) {
      if (!moved && e.type === "pointerup") {
        const b = buildingAt(e.clientX, e.clientY);
        select(b ? b.id : 0);
        emit("select", b ? b.id : 0);
      }
      dragStart = null;
      scheduleFetch();
    }
  }
  canvas.addEventListener("pointerup", endPointer);
  canvas.addEventListener("pointercancel", endPointer);
  window.addEventListener("resize", resize);

  function select(id) { selected = id; dirty = true; }

  return {
    start() { resize(); requestAnimationFrame(frame); },
    on(name, f) { listeners[name].push(f); },
    // Centres the map on a point; `offsetY` (screen pixels) puts the point that much above the centre, for when a
    // bottom sheet covers the lower half of a phone screen.
    flyTo(lon, lat, z, offsetY) {
      if (z !== undefined) zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
      cx = lonToX(lon); cy = latToY(lat) + (offsetY || 0) / scale();
      dirty = true;
      loadedKey = "";
      scheduleFetch();
    },
    fitBox(w, s, e, n) {
      const x1 = lonToX(w), x2 = lonToX(e), y1 = latToY(n), y2 = latToY(s);
      cx = (x1 + x2) / 2; cy = (y1 + y2) / 2;
      const zx = Math.log2(width / ((x2 - x1) * TILE)), zy = Math.log2(height / ((y2 - y1) * TILE));
      zoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(zx, zy)));
      dirty = true;
      scheduleFetch();
    },
    select,
    refresh() { loadedKey = ""; scheduleFetch(); },
    // Ownership changed (an event, or our own purchase): recolour without a new request.
    setOwner(id, owner, mine) {
      for (const b of buildings) if (b.id === id) { b.o = owner; b.m = mine; dirty = true; }
    },
    get zoom() { return zoom; },
  };
})();
