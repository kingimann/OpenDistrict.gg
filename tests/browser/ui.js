// Browser test: sign up, search, open a property, buy it, select by clicking the map, open a menu view; on a desktop
// and a phone-sized screen. Fails on any page error. Run through tests/ui_test.sh.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch();
  const out = process.argv[2] || '.';
  for (const [name, vp] of [["desk", {width: 1280, height: 800}], ["phone", {width: 390, height: 780}]]) {
    const p = await b.newPage({ viewport: vp });
    const errs = [];
    p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' || m.type()==='warning') errs.push(m.text()); });
    await p.goto('http://127.0.0.1:18080/?street=off');
    await p.waitForSelector('#auth[open]');
    await p.click('#auth-submit'); // validation blocks empty
    await p.fill('#auth-user', 'ui' + name + Date.now() % 100000);
    await p.fill('#auth-pass', 'ui-password-1');
    await p.click('#auth-submit');
    await p.waitForSelector('#stats:not([hidden])');
    console.log(name, 'cash', await p.textContent('#stat-cash'));
    // a start place, so the start dialog is not up (it came after this test)
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.38395, lat: 43.6499 }) }), token);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 });
    await p.fill('#search-input', 'Silver Ladle');   // P-1's made-up name (migration 023)
    await p.waitForSelector('#search-results li[data-kind]');
    await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel:not([hidden]) h2');
    console.log(name, 'panel', await p.textContent('#panel h2'), '|', await p.textContent('.actions'));
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${out}/${name}-1.png` });
    // close and tap a free building on the map: find the house via search by code
    await p.fill('#search-input', 'P-2');
    await p.waitForTimeout(500);
    await p.click('#search-results li[data-kind]');
    await p.waitForFunction(() => (document.querySelector('#panel .sub') || {}).textContent?.includes('P-2'));
    const act = await p.evaluate(() => { const b = document.querySelector('#panel button[data-act]'); return b ? b.dataset.act : 'none'; });
    console.log(name, 'P-2 action', act, await p.textContent('#panel .badge'));
    if (act === 'buy' && await p.isEnabled('#panel button[data-act=buy]')) {
      // (too dear for a new player: not bought)
      await p.click('#panel button[data-act=buy]'); await p.waitForSelector('.badge.mine'); console.log(name, 'bought; cash', await p.textContent('#stat-cash')); }
    await p.waitForTimeout(800);
    await p.screenshot({ path: `${out}/${name}-2.png` });
    // click centre of the map to hit-test selection
    await p.click('#panel-close');
    // The selected building sits at the centre (or a quarter screen above it on a phone): click it on the map.
    const box = await p.evaluate(() => [innerWidth/2, innerWidth < 640 ? innerHeight/4 : innerHeight/2]);
    await p.mouse.click(box[0], box[1]);
    await p.waitForSelector('#panel:not([hidden]) h2');
    console.log(name, 'map click opened', await p.textContent('#panel h2'));
    if (await p.isVisible('#tabbar')) { await p.click('#tabbar [data-tab=more]'); await p.click('#more [data-view=properties]'); }   // a phone: More
    else { await p.click('#btn-menu'); await p.click('#menu [data-view=properties]'); }
    await p.waitForTimeout(400);
    console.log(name, 'menu', (await p.textContent('#panel .sub')));
    await p.screenshot({ path: `${out}/${name}-3.png` });
    console.log(name, 'errors', JSON.stringify(errs));
    if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
