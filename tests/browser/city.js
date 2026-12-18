const { chromium } = require('playwright');
// The made-up city (server migration 106, client/src/cityworld.ts), with the map switched to it (city_go_live): a new
// guest starts in Port Calder, the map draws at once with no Overpass piece ever wanted, no map loader call and no
// "Loading this area" hint, search finds only city things, and the view stays on the city. Desktop and an iPhone.
// Needs the OkayScript server at BASE on a database with the city loaded and live. Screenshots to the folder given first.
const path = require('node:path'), fs = require('node:fs');
const BASE = process.env.BASE || 'http://127.0.0.1:18901/';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 250) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f().catch(() => null); if (v) return v; await sleep(step); } return v; };
const errors = [];

async function open(b, tag, mobile) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
    : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const seen = { want: 0, overpass: 0, loader: 0, blocks: 0 };
  const p = await ctx.newPage();
  await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));
  p.on('request', (q) => {
    const u = q.url();
    if (u.includes('/api/map/want')) seen.want++;
    if (/overpass|nominatim/i.test(u)) seen.overpass++;
    if (u.includes('openwar-map')) seen.loader++;
    if (u.includes('/api/map/block')) seen.blocks++;
  });
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE + '?street=off', { waitUntil: 'domcontentloaded', timeout: 120000 });
  return { p, ctx, seen, tag };
}

async function run(b, mobile) {
  const tag = mobile ? 'phone' : 'desktop';
  console.log(tag);
  const P = await open(b, tag, mobile), p = P.p;
  const world = await until(() => p.evaluate(async () => (await fetch('/api/places/city/world')).json()), 10000);
  ok(world && world.source === 'city' && world.city && world.city.name, `the server says the map is the city (${world && world.city && world.city.name})`);
  await p.click('#auth-guest');
  await p.waitForSelector('#start[open], #stats:not([hidden])', { timeout: 60000 });
  // (in the made-up city there is no choice to make: the game starts the player there at once, app.ts openStart; a
  // picker, if one shows, lists the city alone)
  const list = await until(() => p.$$eval('#start-list li[data-city]', (l) => l.length ? l.map((x) => x.textContent) : null), 4000);
  ok(!list || (list.length === 1 && /Port Calder/.test(list[0])), `no other start city (${JSON.stringify(list)})`);
  const t0 = Date.now();
  if (list) await p.click('#start-list li[data-city]');
  const home = await until(() => p.evaluate(() => [...document.querySelectorAll('.toast')].map((t) => t.textContent).find((t) => /Welcome home/.test(t)) ?? ''), 15000);
  ok(/Welcome home/.test(home || ''), `a home in the city: "${(home || '').slice(0, 80)}"`);
  // the map at street zoom: drawn with nothing left to fetch, quickly
  await sleep(2500);
  const hint = await p.evaluate(() => { const h = document.getElementById('zoom-hint'); return h && !h.hidden ? h.textContent : ''; });
  ok(!/Loading this area|not on the map yet/.test(hint), `no loading hint (hint: "${hint}")`);
  ok(P.seen.want === 0 && P.seen.loader === 0 && P.seen.overpass === 0, `no piece wanted, no loader call, no Overpass (want ${P.seen.want}, loader ${P.seen.loader}, outside ${P.seen.overpass})`);
  ok(P.seen.blocks > 0, `map blocks fetched (${P.seen.blocks}) within ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await p.screenshot({ path: SH + `city-street-${tag}.png` });
  // the canvas has the city's streets on it (pixels that are not background)
  const lit = await p.evaluate(() => { const c = document.querySelector('canvas'); const x = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < x.length; i += 64) if (x[i] + x[i + 1] + x[i + 2] > 200) n++; return n; });
  ok(lit > 50, `streets drawn (${lit} bright samples)`);
  // zoomed right out: the whole city, and the view stops at its edge
  for (let i = 0; i < 8; i++) { await p.mouse.move(mobile ? 195 : 640, mobile ? 420 : 400); await p.mouse.wheel(0, 900); await sleep(150); }
  await sleep(2500);
  await p.screenshot({ path: SH + `city-overview-${tag}.png` });
  // search: a city street is found, a real one is not
  const street = world.city.districts[0].name;
  await p.fill('#search-input', street.slice(0, 6));
  const hits = await until(() => p.$$eval('#search-results li[data-kind]', (l) => l.length ? l.map((x) => x.textContent) : null), 6000);
  ok(hits && hits.length > 0 && hits.some((h) => h.includes(street)), `search finds the district "${street}"`);
  await p.fill('#search-input', 'Toronto');
  await sleep(1500);
  const real = await p.$$eval('#search-results li[data-kind]', (l) => l.map((x) => x.textContent));
  ok(real.length === 0, `search finds nothing real ("Toronto": ${real.length} hits)`);
  await P.ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    await run(b, false);
    await run(b, true);
  } catch (e) { fail++; console.log('  FAIL ', e.message); }
  await b.close();
  ok(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
