// The countryside map (extraction.html?map=farm) can be played through: from the spawn, every stash spot, car, room door
// and way out can be reached on foot (a 0.5 m walk grid, tested with the scene's own collision), and the page has no
// errors. Usage: node tests/farm-map.cjs [http://127.0.0.1:18080] [screenshot folder]   (a dev server; Playwright)
const { chromium } = require('playwright');
const BASE = process.argv[2] || 'http://127.0.0.1:18080', OUT = process.argv[3] || null;
const SPOTS = [[25.5, 31.0], [30.5, 36.8], [15.5, 8.0], [36.0, 9.6], [41.6, 36.6], [27.8, 13.2], [6.0, 39.6], [23.8, 43.0], [13.5, 12.5], [42.0, 21.0], [2.5, 20.5], [14.8, 33.0], [6.0, 17.5], [39.8, 18.0], [8.4, 36.1], [32.0, 3.5], [18.5, 21.5], [24.0, 20.0]];
const CARS = [[22.6, 28.2], [22.6, 37.6], [37.4, 29.6], [17.6, 36.6], [17.6, 28.4], [17.6, 15.0]].map(([x, y]) => [x + 0.9, y + 1.7]);
const DOORS = [[32, 33.95], [27, 42.45], [11, 35.95], [4, 39.45], [35.2, 42.2], [41.0, 42.2], [16.7, 41.15]];
const ZONES = [[11, 7.6], [21, 1.2], [42.8, 35]];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const bad = []; p.on('pageerror', (e) => bad.push(e.message));
  await p.route('**/config.json', (r) => r.fulfill({ json: {} }));
  await p.goto(`${BASE}/extraction.html?map=farm`);
  await p.waitForFunction(() => document.querySelector('.xr')?.teleport && !document.getElementById('bd-loading'), null, { timeout: 60000 });
  await p.waitForTimeout(1500);
  // walkable grid (0.5 m) and what the spawn reaches
  const res = await p.evaluate(([SPOTS, CARS, DOORS, ZONES]) => {
    const r = document.querySelector('.xr'), st0 = r.state(), S = 0.5, n = 88, ok = new Uint8Array(n * n), seen = new Uint8Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = i * S + 0.25, y = j * S + 0.25; r.teleport(x, y); const s = r.state(); ok[j * n + i] = Math.hypot(s.x - x, s.y - y) < 0.03 ? 1 : 0; }
    const q = [[Math.floor(st0.x / S), Math.floor(st0.y / S)]];
    while (q.length) { const [i, j] = q.pop(); if (i < 0 || j < 0 || i >= n || j >= n || seen[j * n + i] || !ok[j * n + i]) continue; seen[j * n + i] = 1; q.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]); }
    const reach = (x, y, rad) => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (seen[j * n + i] && Math.hypot(i * S + 0.25 - x, j * S + 0.25 - y) <= rad) return true; return false; };
    r.teleport(st0.x, st0.y);
    return { spawn: [st0.x, st0.y], spots: SPOTS.map(([x, y], k) => reach(x, y, 1.3) ? null : k + 1).filter(Boolean), cars: CARS.map(([x, y], k) => reach(x, y, 2.2) ? null : k + 1).filter(Boolean),
      doors: DOORS.map(([x, y], k) => reach(x, y, 0.6) ? null : k + 1).filter(Boolean), zones: ZONES.map(([x, y], k) => reach(x, y, 1.0) ? null : k + 1).filter(Boolean),
      walkable: ok.reduce((a, b) => a + b, 0), reached: seen.reduce((a, b) => a + b, 0) };
  }, [SPOTS, CARS, DOORS, ZONES]);
  console.log('unreachable', JSON.stringify(res));
  const shot = async (name, x, y) => { await p.evaluate(([x, y]) => document.querySelector('.xr').teleport(x, y), [x, y]); await p.waitForTimeout(900); if (OUT) await p.screenshot({ path: `${OUT}/${name}.png` }); };
  await shot('farm-spawn', 21, 42);
  await shot('farm-yard', 33, 36);
  await shot('farm-house', 11, 38);
  await shot('farm-bridge', 21, 27.5);
  await shot('farm-lake', 13, 13);
  await shot('farm-camp', 22.5, 14);
  await shot('farm-forest', 36, 12);
  console.log('errors', bad);
  await b.close();
  const fail = res.spots.length + res.cars.length + res.doors.length + res.zones.length + bad.length;
  console.log(fail ? 'FAIL' : 'PASS');
  process.exit(fail ? 1 : 0);
})();
