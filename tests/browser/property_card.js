const { chromium } = require('playwright');
// The property card (client/src/app.ts propertyHtml; owner, 2026-12-18: "can you improve the UI for when you click on
// properties"), on the made-up city, desktop and iPhone:
// * for sale: a status chip, the price, ONE main button "Buy · $X"; the small buttons side by side; tabs Overview,
//   Money, Building, the last one remembered (after a reload too); no OpenStreetMap footer in the made-up city;
// * a level-locked one: "Reach level 4 to buy", disabled, and why; a guest: "Create an account to buy";
// * for rent only (migration 110): "Rent · $Y/h"; not available: no main button, why; a land plot: "Land for sale";
// * bought through the card: "Yours", Go inside, Upgrade (works), Sell (works);
// * on the phone the "Here for you" rows do not run into each other.
// Needs the server at BASE on a database with the city live (city_go_live) and psql access (DB). Screenshots to argv[2].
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
  const u = 'pc' + Date.now().toString(36) + Math.floor(Math.random() * 1000);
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
  await ctx.addInitScript((t) => { localStorage.setItem('openwar.token', t); (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')); }, who.token);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(BASE + '?street=off&maptest=1', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForSelector('#stats:not([hidden])', { timeout: 60000 });
  await p.waitForFunction(() => !!window.openwarMap && window.openwarMap.isCity, null, { timeout: 30000 });
  return { p, ctx };
}
const centre = (id) => psql(`SELECT ST_X(ST_PointOnSurface(footprint)) || ',' || ST_Y(ST_PointOnSurface(footprint)) FROM properties WHERE id = ${id}`).split(',').map(Number);
// opens the card of building `id` by tapping it on the map; the card's main facts
async function card(p, id, mobile) {
  const c = centre(id);
  await p.evaluate(() => document.getElementById('panel-close')?.click());
  await p.evaluate(([lon, lat]) => window.openwarMap.flyTo(lon, lat, 17.6), c);
  await sleep(1800);
  const [x, y] = await p.evaluate(([lon, lat]) => window.openwarMap.screenOf(lon, lat), c);
  if (mobile) await p.touchscreen.tap(x, y); else await p.mouse.click(x, y);
  return until(() => p.evaluate((id) => {
    const body = document.querySelector('#panel-body');
    if (document.querySelector('#panel').hidden || !body || body.querySelector('.skel') || !new RegExp('P-' + id + '\\b').test(body.querySelector('.sub')?.textContent ?? '')) return null;
    const main = body.querySelector('.pc-main button');
    return { chip: [...body.querySelectorAll('.chips .badge')].map((e) => e.textContent.trim()).join(' | '), fig: body.querySelector('.price b')?.textContent ?? '',
      main: main ? main.textContent.trim() : null, disabled: main ? main.disabled : null, why: body.querySelector(':scope > p.lock')?.textContent.trim() ?? '',
      small: [...body.querySelectorAll('.pc-small button')].map((e) => e.textContent.trim()), tabs: [...body.querySelectorAll('.pc-tabs button')].map((e) => e.textContent.trim()),
      tab: body.querySelector('.pc-tabs .on')?.dataset.tab, src: !!body.querySelector('.src') };
  }, id), 8000);
}

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    const buyer = await player(true), newbie = await player(true), guest = await player(false);
    psql(`UPDATE players SET level = 20, cash = 50000000 WHERE id = ${buyer.id}`);
    // buildings near the buyer: a free house for sale, one for rent only, one not available; a land plot (put down by an admin)
    const FREE = `SELECT p.id FROM properties p, players pl WHERE pl.id = ${buyer.id} AND p.region_id = city_region() AND p.category = 'house'
      AND rent_tier(p) = 'rundown' AND city_property_held(p.id) IS NULL AND p.for_sale AND NOT p.rent_only AND p.price_override IS NULL ORDER BY p.centroid <-> pl.loc`;
    const [hs, hr, hn] = psql(`SELECT string_agg(id::text, ',') FROM (${FREE} OFFSET 3 LIMIT 3) x`).split(',').map(Number);
    psql(`UPDATE properties SET rent_only = true WHERE id = ${hr}; UPDATE properties SET for_sale = false WHERE id = ${hn}`);
    const admin = await player(true);
    psql(`INSERT INTO staff_members (player_id, role) VALUES (${admin.id}, 'admin') ON CONFLICT (player_id) DO UPDATE SET role = 'admin'`);
    const spot = psql(`SELECT ST_X(q) || ',' || ST_Y(q) FROM (SELECT loc FROM players WHERE id = ${buyer.id}) pl,
        LATERAL (SELECT ST_SetSRID(ST_MakePoint(ST_X(pl.loc) + i * 0.0003, ST_Y(pl.loc) + j * 0.0003), 4326) q FROM generate_series(-40, 40) i, generate_series(-40, 40) j) g
        WHERE ST_Intersects(q, city_bounds())
          AND NOT EXISTS (SELECT 1 FROM roads r WHERE r.region_id = city_region() AND ST_DWithin(r.geom, q, 0.0003))
          AND NOT EXISTS (SELECT 1 FROM properties o WHERE o.region_id = city_region() AND ST_DWithin(o.footprint, q, 0.0003))
          AND NOT EXISTS (SELECT 1 FROM areas w WHERE w.region_id = city_region() AND w.kind = 'water' AND ST_DWithin(w.geom, q, 0.0003))
        ORDER BY q <-> pl.loc LIMIT 1`).split(',').map(Number);
    const ring = [spot[0] - 0.0001, spot[1] - 0.0001, spot[0] + 0.0001, spot[1] - 0.0001, spot[0] + 0.0001, spot[1] + 0.0001, spot[0] - 0.0001, spot[1] + 0.0001];
    const la = await api('POST', '/api/places/city/edit', admin.token, { op: 'land.add', ring });
    const plot = Number(la.body?.changes?.[0]?.id);
    ok(la.status === 200 && plot > 0, `a land plot to look at (${la.status} ${la.body?.error ?? ''})`);
    const price = (id) => Number(psql(`SELECT property_value(p) FROM properties p WHERE id = ${id}`));
    const $$ = (n) => '$' + n.toLocaleString('en-US');

    for (const mobile of [false, true]) {
      const dev = mobile ? 'phone' : 'desktop';
      console.log(dev);
      const B = await page(b, buyer, mobile), p = B.p;
      const s = await card(p, hs, mobile);
      ok(s && /For sale/.test(s.chip) && s.fig === $$(price(hs)) && s.main === `Buy · ${$$(price(hs))}` && !s.disabled,
        `for sale: chip, price, one main button "Buy · $X" (${JSON.stringify(s && { chip: s.chip, fig: s.fig, main: s.main })})`);
      ok(s && s.small.some((t) => /View inside/.test(t)) && s.small.some((t) => /Walk|Inspect/.test(t)), `small buttons side by side: ${s && s.small.join(', ')}`);
      ok(s && s.tabs.join(',') === 'Overview,Money,Building' && s.tab === 'overview', `tabs, Overview first (${s && s.tab})`);
      ok(s && !s.src, 'no OpenStreetMap footer in the made-up city');
      if (!mobile) {
        const tall = await p.evaluate(() => document.querySelector('#panel').scrollHeight);
        ok(tall < 760, `the card is compact (${tall} px tall)`);
      } else {
        // the "Here for you" rows wrap rather than overlap
        await p.click('.pc-tabs [data-tab="overview"]');
        await until(() => p.evaluate(() => document.querySelectorAll('#offers .offer').length > 0), 5000);
        const clash = await p.evaluate(() => [...document.querySelectorAll('#offers .offer')].some((o) => {
          const a = o.querySelector(':scope > div')?.getBoundingClientRect(), z = o.querySelector(':scope > small, :scope > button, :scope > .badge')?.getBoundingClientRect();
          return a && z && a.right > z.left + 1 && a.bottom > z.top + 1 && z.bottom > a.top + 1;
        }));
        ok(!clash, 'on the phone the "Here for you" rows do not overlap');
        const fits = await p.evaluate(() => { const r = document.querySelector('#panel').getBoundingClientRect(), t = document.querySelector('#tabbar'); return !t || t.hidden || r.bottom <= t.getBoundingClientRect().top + 1; });
        ok(fits, 'the sheet stops above the tab bar');
      }
      await p.screenshot({ path: SH + `card-sale-${dev}.png` });
      if (!mobile) {
        await p.click('.pc-tabs [data-tab="money"]');
        ok(await p.evaluate(() => !document.querySelector('[data-pane="money"]').hidden && document.querySelector('[data-pane="overview"]').hidden), 'the Money tab shows earnings');
        await p.screenshot({ path: SH + `card-money-${dev}.png` });
        await p.click('.pc-tabs [data-tab="building"]');
        ok(await p.evaluate(() => /Floors/.test(document.querySelector('[data-pane="building"]').textContent) && localStorage.getItem('ow.prop.tab') === 'building'), 'the Building tab, remembered');
      }
      if (!mobile) {
        const again = await card(p, hs, mobile);
        ok(again && again.tab === 'building', `the next card opens on the tab chosen last (${again && again.tab})`);
      }
      const r = await card(p, hr, mobile);
      const rent = Number(psql(`SELECT rent_per_hour FROM rent_tiers WHERE tier = 'rundown'`));
      ok(r && /For rent/.test(r.chip) && r.main === `Rent · ${$$(rent)}/h` && /cannot be bought/.test(r.why), `for rent only: "${r && r.main}", ${r && r.why}`);
      await p.screenshot({ path: SH + `card-rent-${dev}.png` });
      const n = await card(p, hn, mobile);
      ok(n && /Not available/.test(n.chip) && n.main === null && /Not available/.test(n.why), `not available: no main button (${n && n.why})`);
      const l = await card(p, plot, mobile);
      ok(l && /Land for sale/.test(l.chip) && l.main === `Buy · ${$$(price(plot))}` && !l.small.some((t) => /View inside/.test(t)), `land: "${l && l.chip}", "${l && l.main}", nothing to view inside`);
      await p.screenshot({ path: SH + `card-land-${dev}.png` });
      await B.ctx.close();

      const L = await page(b, newbie, mobile), lp = L.p;
      const k = await card(lp, hs, mobile);
      ok(k && k.main === 'Reach level 4 to buy' && k.disabled && /level 4/.test(k.why) && /Level 4/.test(k.chip), `level-locked: "${k && k.main}" (disabled), ${k && k.why}`);
      await lp.screenshot({ path: SH + `card-locked-${dev}.png` });
      await L.ctx.close();
      const G = await page(b, guest, mobile), gp = G.p;
      const g = await card(gp, hs, mobile);
      ok(g && g.main === 'Create an account to buy' && /Guests/.test(g.why), `a guest: "${g && g.main}"`);
      await gp.screenshot({ path: SH + `card-guest-${dev}.png` });
      await G.ctx.close();
    }

    console.log('owned: buy, upgrade, sell through the card');
    const O = await page(b, buyer, false), o = O.p;
    const before = (await card(o, hs, false)) ?? (await card(o, hs, false));
    if (process.env.DEBUG) { console.log(JSON.stringify(before)); await o.screenshot({ path: SH + 'debug-owned.png' }); }
    await o.click('.pc-main [data-act="buy"]');
    ok(await until(async () => psql(`SELECT owner_player_id FROM properties WHERE id = ${hs}`) === String(buyer.id), 6000), 'Buy on the card buys it');
    const own = await until(() => o.evaluate(() => /Yours/.test(document.querySelector('#panel-body .chips')?.textContent ?? '') && [...document.querySelectorAll('#panel-body .actions button')].map((e) => e.textContent.trim())), 6000);
    ok(own && own.some((t) => /Go inside/.test(t)) && own.some((t) => /Upgrade/.test(t)) && own.some((t) => /Sell/.test(t)), `owned: Yours, ${own && own.join(', ')}`);
    await o.screenshot({ path: SH + 'card-owned-desktop.png' });
    await o.click('#panel-body [data-act="upgrade"]');
    ok(await until(async () => psql(`SELECT upgrade_level FROM properties WHERE id = ${hs}`) === '1', 6000), 'Upgrade on the card upgrades it');
    await o.click('#panel-body [data-act="sell"]');
    await o.click('#ask-ok');
    ok(await until(async () => psql(`SELECT owner_player_id IS NULL FROM properties WHERE id = ${hs}`) === 't', 6000), 'Sell on the card (confirmed) sells it');
    await O.ctx.close();
    const OM = await page(b, buyer, true), om = OM.p;
    psql(`UPDATE properties SET owner_player_id = ${buyer.id} WHERE id = ${hs}`);
    const ow = await card(om, hs, true);
    ok(ow && /Yours/.test(ow.chip), 'owned on the phone');
    await om.screenshot({ path: SH + 'card-owned-phone.png' });
    await OM.ctx.close();
  } catch (e) { fail++; console.log('  FAIL ', e.message); }
  await b.close();
  ok(errors.length === 0, `no page errors ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
