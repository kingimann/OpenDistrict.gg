// Browser test of the phone's tab bar (client/src/tabbar.ts): on a phone, signed in, five tabs along the bottom (Map,
// Bag, Empire, Phone, More) in place of the floating buttons and the ☰ menu; each opens its screen and lights; a section
// from More has a back button to More; the phone's Back goes back a screen; screens, the hotbar and the map's
// attribution all end above the bar; an account item opens its panel. On a desktop there is no bar and the buttons stay.
// Screenshots go to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium, devices } = require('playwright');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080';
let failed = 0;
const check = (ok, what) => { console.log(ok ? '  pass' : '  FAIL', what); if (!ok) failed++; };
(async () => {
  const b = await chromium.launch();
  const errs = [];
  const page = async (o) => {
    const ctx = await b.newContext(o);
    await ctx.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', (d) => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto(BASE + '/?street=off'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', 'tabs' + Date.now() % 100000); await p.fill('#auth-pass', 'tabs-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.38395, lat: 43.6499 }) }), token);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 });
    return p;
  };
  const box = (p, sel) => p.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, h: r.height }; });
  const on = async (p) => { await p.waitForTimeout(120); return p.$eval('#tabbar', (n) => n.querySelector('.on')?.dataset.tab ?? ''); };
  const shown = (p, sel) => p.isVisible(sel);

  console.log('phone');
  const p = await page({ ...devices['iPhone 13'] });
  try {
    await p.waitForSelector('#tabbar:not([hidden])');
    check((await p.$$eval('#tabbar [data-tab]', (l) => l.map((x) => x.dataset.tab).join(','))) === 'map,bag,empire,phone,more', 'five tabs: map, bag, empire, phone, more');
    check(await on(p) === 'map', 'on the map: Map is lit');
    let hidden = true;
    for (const s of ['#btn-inv', '#btn-empire', '#btn-phone', '#btn-train', '#btn-menu']) hidden = hidden && !(await shown(p, s));
    check(hidden, 'the floating buttons and the ☰ menu are gone');
    const bar = await box(p, '#tabbar');
    check(Math.abs(bar.bottom - devices['iPhone 13'].viewport.height) < 1, 'the bar is at the bottom of the screen');
    check((await box(p, '#hotbar')).bottom <= bar.top, 'the hotbar sits above the bar');
    check((await box(p, '#attribution')).bottom <= bar.top + 1, "the map's attribution sits above the bar");
    await p.screenshot({ path: `${out}/tabbar-1-map.png` });

    await p.tap('#tabbar [data-tab=bag]');
    await p.waitForSelector('#gm:not([hidden])[data-section=inventory]');
    check(await on(p) === 'bag', 'Bag: the inventory, and Bag is lit');
    check((await box(p, '#gm .gm-win')).bottom <= bar.top + 1, 'the screen ends above the bar');
    check(!(await shown(p, '#gm .gm-side')) && !(await shown(p, '#gm .gm-x')), 'no strip of tabs and no close button: the bar moves between screens');
    await p.screenshot({ path: `${out}/tabbar-2-bag.png` });

    await p.tap('#tabbar [data-tab=empire]');
    await p.waitForSelector('#gm:not([hidden])[data-section=overview]');
    check(await on(p) === 'empire', 'Empire: the overview, and Empire is lit');
    check(!(await shown(p, '#gm .tb-back')), 'no back button on a tab of its own');

    await p.tap('#tabbar [data-tab=more]');
    await p.waitForSelector('#more:not([hidden])');
    check(await on(p) === 'more', 'More: the sheet, and More is lit');
    const n = await p.$$eval('#more [data-sec]', (l) => l.length), nav = await p.$$eval('#gm .gm-nav [data-tab]', (l) => l.length);
    check(n === nav && n > 10, `every section of the game menu is in More (${n})`);
    check((await p.$$eval('#more [data-view]', (l) => l.length)) === 7, "and the ☰ menu's account items");
    await p.screenshot({ path: `${out}/tabbar-3-more.png` });

    await p.tap('#more [data-sec=bank]');
    await p.waitForSelector('#gm:not([hidden])[data-section=bank]');
    check(await p.isHidden('#more') && await on(p) === 'more', 'a section from More opens, and More stays lit');
    check(await shown(p, '#gm .tb-back'), 'with a back button');
    await p.screenshot({ path: `${out}/tabbar-4-bank.png` });
    await p.tap('#gm .tb-back');
    await p.waitForSelector('#more:not([hidden])');
    check(await p.isHidden('#gm'), 'back: More again');

    await p.tap('#more [data-sec=stocks]');
    await p.waitForSelector('#gm:not([hidden])[data-section=stocks]');
    await p.goBack();
    await p.waitForSelector('#more:not([hidden])', { timeout: 5000 });
    check(await p.isHidden('#gm'), "the phone's Back from a More section: More");
    await p.goBack();
    await p.waitForSelector('#more', { state: 'hidden', timeout: 5000 });
    check(await on(p) === 'map', 'Back again: the map');

    await p.tap('#tabbar [data-tab=phone]');
    await p.waitForSelector('#phone:not([hidden])');
    check(await on(p) === 'phone', 'Phone: the phone, and Phone is lit');
    await p.tap('#tabbar [data-tab=bag]');
    await p.waitForSelector('#gm:not([hidden])[data-section=inventory]');
    check(await p.isHidden('#phone'), 'another tab puts the phone away');
    await p.tap('#tabbar [data-tab=map]');
    await p.waitForSelector('#gm', { state: 'hidden' });
    check(await on(p) === 'map' && await p.isHidden('#phone') && await p.isHidden('#more'), 'Map: everything put away');

    await p.tap('#tabbar [data-tab=more]');
    await p.tap('#more [data-view=ledger]');
    await p.waitForSelector('#panel:not([hidden]) h2');
    check((await p.textContent('#panel h2')).trim() === 'Transactions', 'an account item opens its panel');
    await p.waitForTimeout(400);   // (its slide-in done)
    const pb = await box(p, '#panel');
    check(pb.bottom <= bar.top + 1, `above the bar (${Math.round(pb.bottom)} / ${Math.round(bar.top)})`);
    await p.screenshot({ path: `${out}/tabbar-5-panel.png` });
    await p.tap('#tabbar [data-tab=map]');
    await p.waitForSelector('#panel', { state: 'hidden' });
    check(true, 'Map closes it');
  } catch (e) { await p.screenshot({ path: `${out}/tabbar-fail-phone.png` }); throw e; }

  console.log('desktop');
  const d = await page({ viewport: { width: 1280, height: 800 } });
  check(await d.isHidden('#tabbar'), 'no tab bar on a desktop');
  check(await shown(d, '#btn-inv') && await shown(d, '#btn-menu'), 'the buttons and the ☰ menu stay');
  check(!(await d.evaluate(() => document.body.classList.contains('tabbed'))), 'the page is the whole screen');

  check(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  await b.close();
  console.log(failed ? `tabbar: ${failed} failed` : 'tabbar: ok');
  process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
