const { chromium } = require('playwright');
// The title screen (client/src/titlescreen.ts) and the three mode places on the map (server migration 111,
// client/src/modeplaces.ts), desktop and an iPhone:
// * a new guest signs in and the title shows (logo, the player chip, Play / Settings / Sign out, no mode buttons), over
//   the map with the HUD and chat hidden and no key reaching the game; Play closes it, then the daily rewards open;
//   Esc on the map brings the title back, but not while a panel or the game menu was open;
// * the game menu (and the phone's More sheet, built from the same list) has no Extraction, Zombie mode or Casino;
// * the Grand Casino, the Quarantine Zone and The Yard are on the map with their icons, named at mid zoom;
// * away from one its card has only "Walk here"; walking there (the travel sheet, a real walk) opens its card again with
//   Go in, which opens casino.html; at the other two, Go in opens zombies.html and extraction.html;
// * coming back (the pages' back links go to "./") lands on the map at the place, with its card.
// Needs the OkayScript server at BASE on a database (DB, for psql) with the city loaded, live and migration 111.
// Screenshots to the folder given first.
const path = require('node:path'), fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:20101/';
const DB = process.env.DB || 'openwar_tp';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 250) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f().catch(() => null); if (v) return v; await sleep(step); } return v; };
const errors = [];

async function open(b, mobile) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1' }
    : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => { if (!/\.html/.test(p.url())) errors.push((mobile ? 'phone' : 'desktop') + ': ' + e.message); });
  return { p, ctx };
}

const titleUp = (p) => p.evaluate(() => !!document.getElementById('titlescreen'));
const cardText = (p) => p.evaluate(() => { const c = document.getElementById('placecard'); return c && !c.hidden ? c.textContent.replace(/\s+/g, ' ').trim() : ''; });
const acts = (p) => p.$$eval('#pc-acts button', (l) => l.map((x) => x.dataset.place));
const modesOnMap = async (p) => JSON.parse(await p.$eval('#map', (c) => c.dataset.modes || '[]'));
// the map on a mode place and its card (what the daily rewards' "Walk to the Grand Casino" does)
const showPlace = async (p, kind) => {
  await p.evaluate((k) => window.dispatchEvent(new CustomEvent('od-place', { detail: k })), kind);
  return until(async () => (await cardText(p)) || null, 6000);
};
const backToMap = async (p) => {
  // the pages' own back links: location.href = "./" (casino.ts toMap, zombiesdemo/extractdemo back, the lobby's ✕)
  await p.evaluate(() => { location.href = new URL('./', document.baseURI).href; });
  await p.waitForURL((u) => !/\.html/.test(u.pathname), { timeout: 20000 });
  await p.waitForSelector('#stats:not([hidden])', { state: 'attached', timeout: 60000 });
};

async function run(b, mobile) {
  const tag = mobile ? 'phone' : 'desktop';
  console.log(tag);
  const { p, ctx } = await open(b, mobile);
  await p.goto(BASE + '?street=off', { waitUntil: 'domcontentloaded', timeout: 120000 });
  const world = await until(() => p.evaluate(async () => (await fetch('/api/places/city/world')).json()), 10000);
  const modes = (world && world.city && world.city.modes) || [];
  ok(modes.length === 3 && ['casino', 'zombies', 'extraction'].every((k) => modes.some((m) => m.kind === k)),
    `the server lists the three mode places (${modes.map((m) => m.name).join(', ')})`);
  // ---- the title after "Play now as a guest"
  await p.waitForSelector('#auth[open]', { timeout: 60000 });
  await p.click('#auth-guest');
  await p.waitForSelector('#stats:not([hidden])', { state: 'attached', timeout: 60000 });
  ok(await until(() => titleUp(p), 20000), 'the title screen shows after signing in as a guest');
  await sleep(1500);
  const t = await p.evaluate(() => {
    const el = document.getElementById('titlescreen');
    const vis = (e) => (e ? getComputedStyle(e).visibility : 'none');
    return { text: el.textContent.replace(/\s+/g, ' '), buttons: [...el.querySelectorAll('button')].map((b) => b.textContent.trim()),
      hud: vis(document.getElementById('hud')), chat: vis(document.getElementById('odchat')), tabbar: vis(document.getElementById('tabbar')),
      daily: !document.getElementById('empire')?.hidden };
  });
  ok(/OPENDISTRICT/.test(t.text) && /Level \d+/.test(t.text) && /Guest/.test(t.text), `the logo and the player chip (${t.text.slice(0, 100)})`);
  ok(JSON.stringify(t.buttons) === JSON.stringify(['Play', 'Settings', 'Sign out', "What's new"]), `Play, Settings, Sign out, What's new, no mode buttons (${t.buttons})`);
  ok(t.hud === 'hidden' && t.chat === 'hidden' && t.tabbar !== 'visible', `the HUD, chat and tab bar do not show through (hud ${t.hud}, chat ${t.chat}, tabbar ${t.tabbar})`);
  ok(!t.daily, 'the daily rewards wait for Play');
  await p.screenshot({ path: SH + `title-${tag}.png` });
  // no key reaches the game: I (inventory) does nothing
  await p.keyboard.press('i');
  await sleep(400);
  ok(await p.evaluate(() => document.getElementById('inv').hidden && !!document.getElementById('titlescreen')), 'keys stay with the title (I does not open the inventory)');
  // Settings opens on top; closing it leaves the title
  await p.click('#titlescreen [data-t=settings]');
  ok(await until(() => p.evaluate(() => !!document.querySelector('.ods') && !!document.getElementById('titlescreen')), 3000), 'Settings opens over the title');
  await p.screenshot({ path: SH + `title-settings-${tag}.png` });
  await p.click('.ods [data-close]');
  await p.focus('#titlescreen [data-t=play]');
  // Enter is Play
  await p.keyboard.press('Enter');
  ok(await until(async () => !(await titleUp(p)), 3000), 'Enter (Play) closes the title');
  const daily = await until(() => p.evaluate(() => !document.getElementById('empire').hidden), 8000);
  ok(daily, 'the daily rewards open after Play');
  await sleep(800);
  await p.screenshot({ path: SH + `title-daily-${tag}.png` });
  // the game menu has no mode shortcuts (nor the phone's More sheet: both are built from gamemenu.ts NAV)
  const menu = await p.evaluate(() => ({ tabs: [...document.querySelectorAll('#gm .gm-nav [data-tab]')].map((b) => b.dataset.tab),
    any: document.querySelectorAll('[data-tab="extract"], [data-tab="zombies"], [data-tab="casino"]').length,
    daily: document.querySelector('#empire [data-casino]')?.textContent.trim() ?? '' }));
  ok(menu.tabs.length > 5 && !menu.tabs.some((x) => ['extract', 'zombies', 'casino'].includes(x)) && menu.any === 0 && menu.tabs.includes('duel'),
    `the game menu has no Extraction, Zombie mode or Casino (Duel a friend stays): ${menu.tabs.join(',')}`);
  ok(menu.daily === 'Walk to the Grand Casino', `the daily wheel button points at the casino on the map ("${menu.daily}")`);
  // Esc with the game menu open closes the menu, not into the title
  await p.keyboard.press('Escape');
  await sleep(500);
  ok(!(await titleUp(p)) && await p.evaluate(() => document.getElementById('gm').hidden), 'Esc with the game menu open closes it and does not bring the title back');
  if (mobile) {
    await p.click('#tabbar [data-tab="more"]').catch(() => {});
    await sleep(600);
    const sheet = await p.evaluate(() => document.body.innerText);
    ok(/Duel a friend/.test(sheet) && !/Zombie mode|\bExtraction\b/.test(sheet), "the phone's More sheet has no mode shortcuts");
    await p.screenshot({ path: SH + `title-more-${tag}.png` });
    await p.click('#tabbar [data-tab="map"]').catch(() => {}); await sleep(1000);
  }
  // a panel open: Esc closes it, no title
  await p.evaluate(() => window.dispatchEvent(new CustomEvent('od-menu', { detail: 'news' })));
  await p.waitForSelector('#panel:not([hidden])', { timeout: 5000 });
  await p.keyboard.press('Escape');
  await sleep(400);
  ok(await p.evaluate(() => document.getElementById('panel').hidden) && !(await titleUp(p)), 'Esc closes the open panel and does not open the title');
  await p.evaluate(() => document.activeElement?.blur());
  await p.keyboard.press('Escape');
  ok(await until(() => titleUp(p), 2000), 'Esc on the map with nothing open brings the title back');
  await p.click('#titlescreen [data-t=play]');
  ok(!(await titleUp(p)), 'Play closes it');

  // ---- the three places on the map: the whole city
  for (let i = 0; i < 8; i++) { await p.mouse.move(mobile ? 195 : 640, mobile ? 420 : 400); await p.mouse.wheel(0, 900); await sleep(150); }
  // (a phone, zoomed right out, still shows only part of the city: the places in view; each is checked close up below)
  const want = mobile ? 1 : 3;
  const over = await until(async () => { const m = await modesOnMap(p); return m.length >= want ? m : null; }, 8000);
  ok(over && over.length >= want, `the mode places are drawn zoomed right out, named (${(over || []).map((m) => `${m.name}@${m.x},${m.y}`).join(' ')})`);
  await sleep(1500);
  await p.screenshot({ path: SH + `places-overview-${tag}.png` });
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  const me = await p.evaluate(async (tk) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + tk } })).json(), token);
  const casino = modes.find((m) => m.kind === 'casino');
  // ---- away: only "Walk here"
  PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${casino.lon + 0.0006}, ${casino.lat + 0.0003}), 4326), loc_at = now() WHERE id = ${me.id}`);
  await p.reload(); await p.waitForSelector('#stats:not([hidden])', { state: 'attached', timeout: 60000 });
  await sleep(2500);
  ok(!(await titleUp(p)), 'the title shows once per session (not again on reload)');
  for (const m of modes) {
    const c = await showPlace(p, m.kind);
    await sleep(2200);
    const shown = (await modesOnMap(p)).find((x) => x.kind === m.kind);
    ok(!!shown, `${m.name} has its marker on the map (${JSON.stringify(shown)})`);
    if (m.kind === 'casino') {
      const a = await acts(p);
      ok(/Grand Casino/.test(c || '') && a.includes('walk') && !a.includes('enter'), `away from the casino: Walk here only (${a}; "${(c || '').slice(0, 90)}")`);
    }
    await p.screenshot({ path: SH + `place-${m.kind}-${tag}.png` });
  }
  // ---- walking there: the travel sheet, a real walk, then the card with Go in
  await showPlace(p, 'casino');
  await p.click('#pc-acts [data-place=walk]');
  await p.waitForSelector('#panel [data-act=go]:not([disabled])', { timeout: 30000 });
  await p.click('#panel [data-act=go]');
  const arrived = await until(() => p.evaluate(() => document.getElementById('toasts').textContent.includes('You arrived')), 150000, 500);
  ok(arrived, 'the walk to the casino arrives');
  const card = await until(async () => (await acts(p)).includes('enter') ? await cardText(p) : null, 8000);
  ok(card && /Grand Casino/.test(card), `arriving opens the casino's card with Go in ("${(card || '').slice(0, 90)}")`);
  await p.screenshot({ path: SH + `place-casino-enter-${tag}.png` });
  await p.evaluate(() => document.querySelector('#pc-acts [data-place=enter]').click());   // (the walk scene may still cover the map)
  await p.waitForURL(/casino\.html/, { timeout: 20000 });
  ok(/casino\.html/.test(p.url()), `Go in opens the casino (${p.url().split('/').pop()})`);
  await sleep(1500);
  await backToMap(p);
  const back = await until(() => cardText(p), 10000);
  ok(/Grand Casino/.test(back || ''), `back from the casino: its card on the map ("${(back || '').slice(0, 60)}")`);
  await sleep(2500);
  const centre = (await modesOnMap(p)).find((x) => x.kind === 'casino');
  const vp = p.viewportSize();
  ok(centre && Math.abs(centre.x - vp.width / 2) < vp.width * 0.4 && Math.abs(centre.y - vp.height / 2) < vp.height * 0.4, `the map is at the casino (${JSON.stringify(centre)})`);
  await p.screenshot({ path: SH + `place-casino-back-${tag}.png` });
  // ---- the quarantine zone and the yard: standing at them, Go in opens their lobbies
  for (const kind of ['zombies', 'extraction']) {
    const m = modes.find((x) => x.kind === kind);
    PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${m.lon}, ${m.lat}), 4326), loc_at = now() WHERE id = ${me.id}`);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])', { state: 'attached', timeout: 60000 });
    await sleep(1500);
    await showPlace(p, kind);
    await sleep(1500);
    const a = await acts(p);
    ok(a.includes('enter') && !a.includes('walk'), `at ${m.name}: Go in (${a})`);
    await p.screenshot({ path: SH + `place-${kind}-enter-${tag}.png` });
    await p.click('#pc-acts [data-place=enter]');
    const page = kind === 'zombies' ? /zombies\.html/ : /extraction\.html/;
    await p.waitForURL(page, { timeout: 20000 });
    ok(page.test(p.url()), `Go in at ${m.name} opens ${p.url().split('/').pop()}`);
    await sleep(2000);
    await backToMap(p);
    const c = await until(() => cardText(p), 10000);
    ok(c && c.includes(m.name), `back from ${kind}: the map at ${m.name} ("${(c || '').slice(0, 50)}")`);
  }
  await ctx.close();
}

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  for (const mobile of [false, true]) {
    try { await run(b, mobile); } catch (e) { fail++; console.log('  FAIL ', e.message.split('\n')[0]); }
  }
  await b.close();
  ok(errors.length === 0, `no page errors on the map ${errors.length ? JSON.stringify(errors.slice(0, 3)) : ''}`);
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
