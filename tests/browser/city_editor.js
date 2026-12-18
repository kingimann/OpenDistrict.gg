const { chromium } = require('playwright');
// The owner's map editor (server migration 107, client/src/cityeditor.ts) on the made-up city:
// * a player without the 'map.edit' permission sees no editor and every editor call answers 403;
// * the owner (staff_can granted in the test database) opens it, draws a road and puts down a house, which are saved,
//   selects the house and removes it, then undoes that (the house is back), and redoes and undoes again;
// * a second player's open map shows the new road without reloading (the "map.tile" event);
// * a building a player owns cannot be removed (the panel says why; the API answers 409);
// * on an iPhone the bar and panel fit and a tap puts a building down.
// Needs the server at BASE on a database with the city live (city_go_live) and psql access (PSQL). Screenshots to argv[2].
const path = require('node:path'), fs = require('node:fs'), { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:18901/';
const DB = process.env.DB || 'openwar_city';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 250) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f().catch(() => null); if (v) return v; await sleep(step); } return v; };
const errors = [];
const psql = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
const api = async (method, p, token, body) => {
  const r = await fetch(BASE.replace(/\/$/, '') + p, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function player(registered) {
  // (guests cannot buy property: the player who buys is a registered one)
  const u = 'ed' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
  const t = registered ? (await api('POST', '/api/register', null, { username: u, password: u + '-password-1' })).body.token : (await api('POST', '/api/guest')).body.token;
  const cities = (await api('GET', '/api/travel/cities', t)).body;
  await api('POST', '/api/travel/start', t, { city: cities[0].id });
  const me = (await api('GET', '/api/me', t)).body;
  return { token: t, id: me.id };
}

async function page(b, who, mobile) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }
    : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  await ctx.addInitScript((t) => { localStorage.setItem('openwar.token', t); localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)); }, who.token);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + '?street=off&maptest=1', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForSelector('#stats:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => !!window.openwarMap && window.openwarMap.isCity, null, { timeout: 30000 });
  return { p, ctx };
}
const fly = (p, lon, lat, z) => p.evaluate(([lon, lat, z]) => { window.openwarMap.flyTo(lon, lat, z); }, [lon, lat, z]);
const scr = (p, lon, lat) => p.evaluate(([lon, lat]) => window.openwarMap.screenOf(lon, lat), [lon, lat]);
const status = (p) => p.evaluate(() => document.querySelector('#city-edit-panel .ce-status')?.textContent ?? '');
const bright = (p, pts) => p.evaluate((pts) => { const cv = document.querySelector('#map'); const d = window.devicePixelRatio || 1; const c = cv.getContext('2d');
  return pts.map(([x, y]) => { const v = c.getImageData(Math.round(x * d), Math.round(y * d), 1, 1).data; return v[0] + v[1] + v[2]; }); }, pts);
const features = async (tok, box) => (await api('POST', '/api/places/city/features', tok, { bbox: box })).body;

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    const owner = await player(false), other = await player(true);
    // the map editor's gate is the roles system's staff_can (migration 104): admins (and the owner) have map.edit
    psql(`INSERT INTO staff_members (player_id, role) VALUES (${owner.id}, 'admin') ON CONFLICT (player_id) DO UPDATE SET role = 'admin'`);
    const world = (await api('GET', '/api/places/city/world', owner.token)).body;
    ok(world.editor === true, 'the server says the owner may edit');
    ok((await api('GET', '/api/places/city/world', other.token)).body.editor === false, '... and the other player may not');
    // a quiet corner of the park to draw in
    const park = world.city.districts.find((d) => d.name === 'Calder Park');
    // a clear spot (no road or building in it, so a run never draws over what an earlier one left)
    let lon = 0, lat = 0;
    for (let i = 0; i < 40; i++) {
      lon = park.lon - 0.003 + Math.random() * 0.003; lat = park.lat - 0.0025 + Math.random() * 0.0035;
      const f = await features(owner.token, [lon - 0.0003, lat - 0.0009, lon + 0.0019, lat + 0.0006]);
      if (f.roads.length === 0 && f.buildings.length === 0) break;
    }
    const box = [lon - 0.002, lat - 0.002, lon + 0.002, lat + 0.002];

    console.log('not the owner');
    const P2 = await page(b, other, false);
    await sleep(1500);
    ok(await P2.p.evaluate(() => document.getElementById('city-edit-open')?.hidden !== false), 'no editor button for another player');
    const r403 = await api('POST', '/api/places/city/edit', other.token, { op: 'road.add', kind: 'residential', pts: [lon, lat, lon + 0.001, lat] });
    const f403 = await api('POST', '/api/places/city/features', other.token, { bbox: box });
    ok(r403.status === 403 && f403.status === 403, `the editor's calls answer 403 to them (${r403.status}, ${f403.status})`);
    await fly(P2.p, lon + 0.0008, lat, 17.5);
    await sleep(3000);

    console.log('the owner, desktop');
    const P = await page(b, owner, false), p = P.p;
    const btn = await until(() => p.evaluate(() => document.getElementById('city-edit-open')?.hidden === false), 10000);
    ok(btn, 'the owner sees the Edit map button');
    await fly(p, lon + 0.0008, lat, 17.5);
    await sleep(2500);
    await p.click('#city-edit-open');
    ok(await p.isVisible('#city-edit-bar'), 'the editor opens: tool bar');
    await until(() => p.evaluate(() => !!document.querySelector('#city-edit-panel .ce-hint') && !/Loading|Zoom in/.test(document.querySelector('#city-edit-panel').textContent)), 10000);
    // a road across the corner of the park, joined to nothing at first
    const name = 'Editor Test Way ' + Date.now() % 100000;
    await p.click('#city-edit-bar [data-tool="road"]');
    await p.fill('#ce-name', name);
    // points along where the road will go, on the second player's map: dark (park) now
    const probes = [];
    for (let i = 1; i <= 7; i++) probes.push(await scr(P2.p, lon + 0.0002 * i, lat));
    const before = await bright(P2.p, probes);
    const a = await scr(p, lon, lat), c = await scr(p, lon + 0.0016, lat);
    await p.mouse.click(a[0], a[1]); await sleep(150);
    await p.mouse.click(c[0], c[1]); await sleep(150);
    await p.click('#city-edit-panel [data-do="finish"]');
    const s1 = await until(async () => /added road/.test(await status(p)) && status(p), 8000);
    ok(s1, `a road is drawn and saved ("${s1}")`);
    const f1 = await features(owner.token, box);
    const road = f1.roads.find((r) => r.name === name);
    ok(!!road, 'the server has the road, with its name');
    // the other player's open map shows it (pixels on the road's line change)
    const seen = await until(async () => {
      const now = await bright(P2.p, probes);
      const lit = now.filter((v, i) => before[i] < 150 && v > 200).length;
      return lit >= 2 ? lit : null;
    }, 15000, 500);
    ok(seen, `a second player's open map draws the new road without reloading (${seen} of 7 points along it lit)`);
    await P2.p.screenshot({ path: SH + 'editor-second-player.png' });
    // a house from the presets
    await p.click('#city-edit-bar [data-tool="building"]');
    await p.click('#city-edit-panel [data-preset="0"]');
    const h = await scr(p, lon + 0.0008, lat + 0.0004);
    if (process.env.DEBUG) console.log('house at', h, await p.evaluate(([x, y]) => window.openwarMap.lonLatAt(x, y), h), lon + 0.0008, lat + 0.0004, JSON.stringify((await features(owner.token, [lon + 0.0006, lat + 0.0002, lon + 0.001, lat + 0.0006])).roads.map((r) => r.name)));
    await p.mouse.move(h[0], h[1]); await sleep(100);
    await p.mouse.click(h[0], h[1]);
    const s2 = await until(async () => /added house/.test(await status(p)) && status(p), 8000);
    ok(s2, `a house is put down and saved ("${s2 || await status(p)}")`);
    const hid = Number(/P-(\d+)/.exec(s2 || '')?.[1]);
    ok(hid > 0 && psql(`SELECT category || '|' || for_sale || '|' || (region_id = city_region()) FROM properties WHERE id = ${hid}`) === 'house|true|true', 'it is a city property players can buy');
    await p.screenshot({ path: SH + 'editor-desktop.png' });
    // select it, remove it, undo, redo, undo
    await p.click('#city-edit-bar [data-tool="select"]');
    await sleep(800);
    await p.mouse.click(h[0], h[1]);
    ok(await until(() => p.evaluate(() => /Building P-/.test(document.querySelector('#city-edit-panel h4')?.textContent ?? '')), 4000), 'tapping it selects it: its panel');
    await p.screenshot({ path: SH + 'editor-selected.png' });
    await p.keyboard.press('Delete');
    ok(await until(async () => /removed house/.test(await status(p)), 6000), 'Delete removes it');
    ok(psql(`SELECT count(*) FROM properties WHERE id = ${hid}`) === '0', '... and it is gone from the database');
    await p.keyboard.press('Control+z');
    ok(await until(async () => /Undone/.test(await status(p)) && psql(`SELECT count(*) FROM properties WHERE id = ${hid}`) === '1', 6000), 'Ctrl+Z: the house is back, same id');
    await p.keyboard.press('Control+Shift+z');
    ok(await until(async () => /Redone/.test(await status(p)) && psql(`SELECT count(*) FROM properties WHERE id = ${hid}`) === '0', 6000), 'Ctrl+Shift+Z: removed again');
    await sleep(300);
    await p.click('#city-edit-bar [data-act="undo"]');
    ok(await until(async () => psql(`SELECT count(*) FROM properties WHERE id = ${hid}`) === '1', 6000), 'the Undo button: back again');
    // a building a player owns
    psql(`UPDATE players SET level = 20, cash = 10000000 WHERE id = ${other.id}`);
    const bought = await api('POST', `/api/properties/${hid}/buy`, other.token, {});
    ok(bought.status === 200, `the other player buys the house (${bought.status} ${bought.body && bought.body.error || ''})`);
    await p.evaluate(() => window.dispatchEvent(new Event('resize')));
    await sleep(1500);
    await p.mouse.click(h[0], h[1]);
    await sleep(600);
    ok(await p.evaluate(() => /a player owns it/.test(document.querySelector('#city-edit-panel')?.textContent ?? '')), 'its panel says a player owns it');
    await p.keyboard.press('Delete');
    ok(await until(async () => /cannot be removed/.test(await status(p)), 4000), `Delete is refused ("${await status(p)}")`);
    const r409 = await api('POST', '/api/places/city/edit', owner.token, { op: 'building.delete', id: hid });
    ok(r409.status === 409 && psql(`SELECT owner_player_id FROM properties WHERE id = ${hid}`) === String(other.id), `the API refuses too (${r409.status}: ${r409.body && r409.body.error}); still theirs`);
    // undo past the sale is refused as well (the undo would remove a building that is someone's now)
    const pre = psql(`SELECT count(*) FROM city_edits WHERE player_id = ${owner.id} AND undone_at IS NULL`);
    await api('POST', '/api/places/city/undo', owner.token, {});   // (undoes the earlier re-add: would remove the house)
    ok(psql(`SELECT owner_player_id FROM properties WHERE id = ${hid}`) === String(other.id), `an undo never removes a building that has been bought (edits in force: ${pre})`);
    await P.ctx.close();

    console.log('the owner, iPhone');
    const M = await page(b, owner, true), m = M.p;
    await until(() => m.evaluate(() => document.getElementById('city-edit-open')?.hidden === false), 10000);
    await fly(m, lon + 0.0008, lat - 0.0006, 17.5);
    await sleep(2500);
    await m.tap('#city-edit-open');
    await m.tap('#city-edit-bar [data-tool="building"]');
    await m.tap('#city-edit-panel [data-preset="1"]');
    const t = await scr(m, lon + 0.0006, lat - 0.0005);
    await m.touchscreen.tap(t[0], t[1]);
    const s3 = await until(async () => /added retail/.test(await status(m)) && status(m), 8000);
    ok(s3, `on the phone a tap puts a shop down ("${s3 || await status(m)}")`);
    const fits = await m.evaluate(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const bar = r('#city-edit-bar'), pan = r('#city-edit-panel');
      return bar.bottom <= innerHeight + 1 && pan.right <= innerWidth + 1 && pan.bottom <= bar.top + 1; });
    ok(fits, 'the bar and the panel fit the phone screen');
    await m.screenshot({ path: SH + 'editor-phone.png' });
    await M.ctx.close();
    await P2.ctx.close();
  } catch (e) { fail++; console.log('  FAIL ', e.message); }
  await b.close();
  ok(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
