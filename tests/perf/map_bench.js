// Map speed bench (docs/MAP_SPEED.md): drives the page in headless Chromium as an iPhone-sized phone (390 x 844, DPR 3,
// touch) with the CPU slowed 4x and the network throttled, against the live Supabase data of downtown Toronto, and
// prints one JSON report:
//   cold load to the first map drawn and to a playable page; each map tile's time from wanted to drawn; frame times
//   (median, p95) and long tasks while panning, pinch-zooming, idling at street zoom and walking; main-thread time by
//   script (renderer map.js, street simulation street.js, ...), JSON parsing, style and layout; JS heap and tiles held
//   over a 5 km walk; bytes per map block and per tile.
//
//   node tests/perf/map_bench.js <site-url> [fast3g|4g|none] [label]
// The site is a folder from tests/perf/site.sh served by tests/perf/serve.js. Nothing here signs in or changes game
// data: the page is used signed out ("Just look around"), and the walk moves the drawn character only.
const { chromium } = require('playwright');
const URL0 = process.argv[2] || 'http://127.0.0.1:8099/';
const NET = process.argv[3] || 'fast3g';
const LABEL = process.argv[4] || '';
const QUICK = process.env.BENCH_QUICK === '1';   // a shorter walk (for trying things out)
const NETS = {
  // Chrome DevTools' presets (latency in ms, throughput in bytes/s)
  fast3g: { latency: 562.5, downloadThroughput: (1.6 * 1024 * 1024 * 0.9) / 8, uploadThroughput: (750 * 1024 * 0.9) / 8 },
  '4g': { latency: 170, downloadThroughput: (9 * 1024 * 1024 * 0.9) / 8, uploadThroughput: (1.5 * 1024 * 1024 * 0.9) / 8 },
  none: null,
};
// downtown Toronto (bulk loaded, docs/MAP_DATA.md)
const SPOT = [-79.3854, 43.6487];
// the walk: a 1.25 km square, so 5 km, inside the loaded centre
const WALK = (() => {
  const [lon, lat] = [-79.4000, 43.6440], dLon = 1250 / (111320 * Math.cos(lat * Math.PI / 180)), dLat = 1250 / 110950;
  return [lon, lat, lon + dLon, lat, lon + dLon, lat + dLat, lon, lat + dLat, lon, lat];
})();

// Runs in the page before its own scripts: frame and callback times, long tasks, JSON parsing, and hooks on the map
// (exposed as window.openwarMap with ?routes=1) for each tile's wanted -> drawn time.
function instrument() {
  const P = (window.__perf = { frames: [], work: new Map(), longs: [], json: [], tiles: { wanted: new Map(), filled: new Map(), done: [] },
    firstFill: 0, firstDraw: 0, phase: 'load', marks: {} });
  const raf = window.requestAnimationFrame.bind(window);
  // the app's frame callbacks, timed (summed per frame)
  window.requestAnimationFrame = (cb) => raf((t) => {
    const s = performance.now();
    try { cb(t); } finally { P.work.set(t, (P.work.get(t) || 0) + performance.now() - s); }
  });
  // our own frame counter: the time between frames the page actually got
  let last = 0;
  const tick = (t) => { if (last) P.frames.push([P.phase, t - last, t]); last = t; raf(tick); };
  raf(tick);
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) P.longs.push([P.phase, e.duration]); }).observe({ entryTypes: ['longtask'] });
  } catch {}
  const json = Response.prototype.json;
  Response.prototype.json = async function () {
    const text = await this.text();
    const s = performance.now();
    const v = JSON.parse(text);
    P.json.push([P.phase, performance.now() - s, text.length, this.url.includes('openwar_tiles') || this.url.includes('/map/')]);
    return v;
  };
  void json;
  const hook = (m) => {
    const proto = Object.getPrototypeOf(m);
    const wrap = (name, after) => {
      const f = proto[name];
      if (typeof f !== 'function') return;
      proto[name] = function (...a) { const r = f.apply(this, a); after.call(this, a, r); return r; };
    };
    wrap('loadView', function () {
      const now = performance.now();
      const queued = new Set();
      for (const q of this.queue || []) { const k = `${q.layer}/${q.z}/${q.x}/${q.y}`; queued.add(k); if (!P.tiles.wanted.has(k)) P.tiles.wanted.set(k, now); }
      // a tile no longer wanted (the view moved on before it was fetched) starts again if it is wanted later
      for (const k of P.tiles.wanted.keys()) if (!queued.has(k) && !this.tiles.has(k) && !P.tiles.filled.has(k)) P.tiles.wanted.delete(k);
    });
    // a tile filled with data: from fill() (the main-thread decoder) or tileFilled() (any other decoder)
    const filled = function (a) { const t = a[0]; if (!P.firstFill) P.firstFill = performance.now(); if (t && t.key && P.tiles.wanted.has(t.key)) P.tiles.filled.set(t.key, performance.now()); };
    wrap('fill', filled);
    wrap('tileFilled', filled);
    wrap('draw', function () {
      const now = performance.now();
      if (P.firstFill && !P.firstDraw) P.firstDraw = now;
      for (const [k, f] of P.tiles.filled) {
        P.tiles.done.push([P.phase, now - P.tiles.wanted.get(k), f - P.tiles.wanted.get(k)]);
        P.tiles.wanted.delete(k);
        P.tiles.filled.delete(k);
      }
    });
  };
  Object.defineProperty(window, 'openwarMap', { configurable: true, get() { return window.__map; }, set(m) { window.__map = m; hook(m); } });
}

const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1); };
const sum = (a) => a.reduce((x, y) => x + y, 0);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await ctx.addInitScript(instrument);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Performance.enable');
  if (NETS[NET]) await cdp.send('Network.emulateNetworkConditions', { offline: false, ...NETS[NET] });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // bytes per request (on the wire and decoded), by kind
  const reqs = new Map(), net = [];
  cdp.on('Network.requestWillBeSent', (e) => reqs.set(e.requestId, { url: e.request.url, method: e.request.method, t0: e.timestamp, bytes: 0 }));
  cdp.on('Network.dataReceived', (e) => { const r = reqs.get(e.requestId); if (r) r.bytes += e.dataLength; });
  cdp.on('Network.loadingFinished', (e) => {
    const r = reqs.get(e.requestId);
    if (r) net.push({ ...r, wire: e.encodedDataLength, ms: (e.timestamp - r.t0) * 1000 });
  });
  const phase = (name) => page.evaluate((n) => { window.__perf.phase = n; }, name);
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const waitQuiet = async (ms = 60000) => {
    // the map's queue empty, nothing in flight, no tile loading, for 1 s
    const t0 = Date.now();
    let quietSince = 0;
    while (Date.now() - t0 < ms) {
      const busy = await page.evaluate(() => { const m = window.openwarMap; if (!m) return true; return m.queue.length + m.inFlight > 0 || [...m.tiles.values()].some((t) => t.state === 'loading'); });
      if (!busy) { if (!quietSince) quietSince = Date.now(); if (Date.now() - quietSince > 1000) return Date.now() - t0 - 1000; }
      else quietSince = 0;
      await page.waitForTimeout(100);
    }
    return null;
  };

  const report = { label: LABEL, net: NET, cpu: '4x', device: 'iPhone-sized 390x844 DPR 3 touch, headless Chromium', at: new Date().toISOString() };

  // ---- cold load
  const nav0 = Date.now();
  await page.goto(URL0 + (URL0.includes('?') ? '&' : '?') + 'routes=1', { waitUntil: 'commit' });
  await page.waitForFunction(() => window.__perf && window.__perf.firstDraw > 0, null, { timeout: 120000 });
  const firstDraw = await page.evaluate(() => window.__perf.firstDraw);
  await page.waitForFunction(() => !document.getElementById('splash'), null, { timeout: 120000 });
  const splashGone = Date.now() - nav0;
  const loadQuiet = await waitQuiet(120000);
  report.coldLoad = { firstMapMs: Math.round(firstDraw), splashGoneMs: splashGone, mapCompleteMs: loadQuiet === null ? null : Date.now() - nav0 - 1000 };
  // signed out: "Just look around"
  if (await page.$('#auth[open]')) await page.click('#auth-cancel');

  // ---- to street zoom in downtown Toronto
  await phase('fly');
  await page.evaluate(([lon, lat]) => window.openwarMap.flyTo(lon, lat, 17), SPOT);
  const flyQuiet = await waitQuiet(90000);
  report.toStreetZoomMs = flyQuiet;
  await page.waitForTimeout(1500);

  // BENCH_FLY_ONLY=1: stop here (cold load and the fly to street zoom only: for many quick runs of the network-bound
  // lines)
  if (process.env.BENCH_FLY_ONLY === '1') {
    report.network = { blocks: net.filter((r) => /openwar_tiles/.test(r.url) && r.method === 'GET').length, preflights: net.filter((r) => r.method === 'OPTIONS').length,
      blockMsMedian: pct(net.filter((r) => /openwar_tiles/.test(r.url) && r.method === 'GET').map((r) => r.ms), 0.5) };
    console.log(JSON.stringify(report));
    await browser.close();
    return;
  }
  const prof = {};
  const m0 = await metrics();
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await cdp.send('Profiler.start');

  // ---- idle at street zoom (people walking, nothing touched)
  await phase('idle');
  await page.waitForTimeout(5000);

  // ---- pan: swipes with a finger (touch events), each followed by its glide
  await phase('pan');
  const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
  for (let s = 0; s < 8; s++) {
    const dir = [[1, 0], [0, 1], [-1, 0], [0, -1]][s % 4];
    const [x0, y0] = [195, 420];
    await touch('touchStart', [[x0, y0]]);
    for (let i = 1; i <= 12; i++) { await touch('touchMove', [[x0 + dir[0] * i * 14, y0 + dir[1] * i * 14]]); await page.waitForTimeout(16); }
    await touch('touchEnd', []);
    await page.waitForTimeout(700);
  }

  // ---- pinch zoom out and in, then a double tap
  await phase('zoom');
  for (let s = 0; s < 3; s++) {
    for (const outIn of [-1, 1]) {
      const [cx, cy] = [195, 420];
      let d = outIn < 0 ? 160 : 40;
      await touch('touchStart', [[cx - d, cy], [cx + d, cy]]);
      for (let i = 0; i < 15; i++) { d += outIn * 8; await touch('touchMove', [[cx - d, cy], [cx + d, cy]]); await page.waitForTimeout(16); }
      await touch('touchEnd', []);
      await page.waitForTimeout(800);
    }
  }
  await page.touchscreen.tap(195, 420); await page.waitForTimeout(120); await page.touchscreen.tap(195, 420);
  await page.waitForTimeout(1500);
  await page.evaluate(([lon, lat]) => window.openwarMap.flyTo(lon, lat, 17), SPOT);
  await waitQuiet(60000);

  // ---- walk: the character along the street at walking pace (1.4 m/s), the view following it, 20 s
  const walk = async (route, metres, ms, name) => {
    await phase(name);
    await page.evaluate(([route, ms]) => {
      const m = window.openwarMap;
      const t0 = performance.now();
      m.setCharacter([route[0], route[1]], { route, depart: t0, arrive: t0 + ms });
      window.__follow && clearInterval(window.__follow);
      let n = 0;
      window.__follow = setInterval(() => {
        const at = m.characterAt();
        if (!at) return;
        m.cx = (at[0] + 180) / 360;
        const s = Math.sin((at[1] * Math.PI) / 180);
        m.cy = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
        m.dirty = true;
        if (m.requestDraw) m.requestDraw();
        if (++n % 25 === 0) m.changed();   // loads what the view needs (as the end of a drag would)
      }, 20);
    }, [route, ms]);
    const heap = [];
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      await page.waitForTimeout(Math.min(5000, ms));
      const h = await cdp.send('Runtime.getHeapUsage');
      // tiles: map data tiles held; bitmapMB: the cached bitmaps' pixels (outside the JS heap), when the page has them
      const held = await page.evaluate(() => { const m = window.openwarMap; return { tiles: m.tiles.size, bitmapMB: m.raster ? +(m.raster.bytes / 1048576).toFixed(1) : 0 }; });
      heap.push({ s: Math.round((Date.now() - t0) / 1000), heapMB: +(h.usedSize / 1048576).toFixed(1), ...held });
    }
    await page.evaluate(() => clearInterval(window.__follow));
    return heap;
  };
  const lon0 = SPOT[0], lat0 = SPOT[1], dl = 28 / (111320 * Math.cos(lat0 * Math.PI / 180));
  await walk([lon0, lat0, lon0 + dl, lat0], 28, 20000, 'walk');
  report.metricsDelta = {};
  const m1 = await metrics();
  const profile = (await cdp.send('Profiler.stop')).profile;
  for (const k of ['ScriptDuration', 'LayoutDuration', 'RecalcStyleDuration', 'TaskDuration']) report.metricsDelta[k + 'Ms'] = Math.round((m1[k] - m0[k]) * 1000);
  // self time by script file
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const self = new Map();
  const dt = profile.timeDeltas;
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]);
    const url = n.callFrame.url;
    const key = url ? url.replace(/.*\//, '').replace(/\?.*/, '') : n.callFrame.functionName || '(native)';
    self.set(key, (self.get(key) || 0) + (dt[i] || 0) / 1000);
  }
  report.mainThreadMsBySource = Object.fromEntries([...self].filter(([k]) => k !== '(idle)').sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v)]));
  const fnSelf = new Map();
  for (let i = 0; i < profile.samples.length; i++) {
    const n = byId.get(profile.samples[i]);
    if (!n.callFrame.url) continue;
    const key = `${n.callFrame.functionName || '(anon)'} ${n.callFrame.url.replace(/.*\//, '')}:${n.callFrame.lineNumber + 1}`;
    fnSelf.set(key, (fnSelf.get(key) || 0) + (dt[i] || 0) / 1000);
  }
  report.topFunctionsMs = Object.fromEntries([...fnSelf].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, Math.round(v)]));

  // ---- the 5 km walk (fast: 150 s), for memory and tiles held
  report.walk5k = await walk(WALK, 5000, QUICK ? 30000 : 150000, 'walk5k');
  await phase('end');

  // ---- collect
  const P = await page.evaluate(() => ({
    frames: window.__perf.frames, work: [...window.__perf.work.entries()], longs: window.__perf.longs, json: window.__perf.json,
    tiles: window.__perf.tiles.done,
  }));
  const phases = ['load', 'fly', 'idle', 'pan', 'zoom', 'walk', 'walk5k'];
  report.frames = {};
  for (const ph of phases) {
    const f = P.frames.filter((x) => x[0] === ph);
    const times = new Set(f.map((x) => x[2]));
    const work = P.work.filter(([t]) => times.has(t)).map(([, w]) => w);
    const longs = P.longs.filter((x) => x[0] === ph).map((x) => x[1]);
    report.frames[ph] = {
      frames: f.length, medianMs: pct(f.map((x) => x[1]), 0.5), p95Ms: pct(f.map((x) => x[1]), 0.95),
      over50ms: f.filter((x) => x[1] > 50).length,
      workMedianMs: pct(work, 0.5), workP95Ms: pct(work, 0.95),
      longTasks: longs.length, longTaskMs: Math.round(sum(longs)),
    };
  }
  const tileTimes = P.tiles.map((x) => x[1]);
  report.tileWantedToDrawnMs = { tiles: tileTimes.length, median: pct(tileTimes, 0.5), p95: pct(tileTimes, 0.95), max: pct(tileTimes, 1) };
  const mapJson = P.json.filter((x) => x[3]);
  report.jsonParse = { mapResponses: mapJson.length, totalMs: Math.round(sum(mapJson.map((x) => x[1]))), p95Ms: pct(mapJson.map((x) => x[1]), 0.95), otherMs: Math.round(sum(P.json.filter((x) => !x[3]).map((x) => x[1]))) };
  const blocks = net.filter((r) => /openwar_tiles|\/map\/block|\/map\/(buildings|roads|areas)/.test(r.url) && r.method === 'GET');
  const pre = net.filter((r) => r.method === 'OPTIONS');
  const layerOf = (u) => (u.match(/layer=(\w+)/) || [])[1] || 'tile';
  report.network = {
    requests: net.length, wireKB: Math.round(sum(net.map((r) => r.wire)) / 1024),
    preflights: pre.length,
    mapBlocks: blocks.length,
    mapWireKB: Math.round(sum(blocks.map((r) => r.wire)) / 1024),
    blockWireBytesMedian: pct(blocks.map((r) => r.wire), 0.5), blockDecodedBytesMedian: pct(blocks.map((r) => r.bytes), 0.5),
    blockMsMedian: pct(blocks.map((r) => r.ms), 0.5), blockMsP95: pct(blocks.map((r) => r.ms), 0.95),
    byLayer: Object.fromEntries(['buildings', 'roads', 'areas'].map((l) => { const b = blocks.filter((r) => layerOf(r.url) === l); return [l, { n: b.length, wireMedian: pct(b.map((r) => r.wire), 0.5), decodedMedian: pct(b.map((r) => r.bytes), 0.5) }]; })),
    loaderCalls: net.filter((r) => r.url.includes('openwar-map')).map((r) => Math.round(r.ms)),
  };
  report.pageErrors = errors;
  console.log(JSON.stringify(report, null, 1));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
