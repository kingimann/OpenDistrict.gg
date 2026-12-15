// Browser test of the inventory (server migration 032), dragging for real: open a store from its card, drag a backpack
// off the shelf onto the pockets (it does not fit: 2×2), then onto the back slot (bought and worn: a 3×2 section), double-click to buy a bottle of
// water, drag it to the strip at the bottom (dropped on the ground), then open the ground from "Nearby" and take it
// all back. Desktop with a mouse, then a phone with touch (hold, then drag). Screenshots go to the folder given as the
// first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const NOON = new Date('2026-06-10T16:30:00Z');
const centre = async (p, sel) => { const b = await (await p.$(sel)).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
(async () => {
  const b = await chromium.launch();
  for (const [dev, vp, o] of [['desktop', { width: 1280, height: 800 }, {}], ['phone', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
    const p = await b.newPage({ viewport: vp, ...o });
    await p.clock.install({ time: NOON });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    const cdp = dev === 'phone' ? await p.context().newCDPSession(p) : null;
    // drag from one element to another: a mouse press-and-drag, or a touch hold-then-drag
    const dragTo = async (from, to) => {
      const [x0, y0] = await centre(p, from), [x1, y1] = await centre(p, to);
      if (!cdp) {
        await p.mouse.move(x0, y0); await p.mouse.down();
        for (let i = 1; i <= 8; i++) await p.mouse.move(x0 + ((x1 - x0) * i) / 8, y0 + ((y1 - y0) * i) / 8);
        await p.mouse.up();
      } else {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
        await p.waitForTimeout(260);
        for (let i = 1; i <= 8; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 8, y: y0 + ((y1 - y0) * i) / 8 }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
    };
    const twice = async (sel) => {
      if (!cdp) { await p.dblclick(sel); return; }
      const [x, y] = await centre(p, sel);
      await p.touchscreen.tap(x, y); await p.waitForTimeout(120); await p.touchscreen.tap(x, y);
    };
    const line = () => p.textContent('#inv-line');
    // a phone has the tab bar (client/src/tabbar.ts) in place of the bag button and the menu's close button
    const invBtn = async () => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=bag]' : '#btn-inv';
    const closeBtn = async () => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=map]' : '#gm-close';
    try {
      await p.goto((process.env.BASE || 'http://127.0.0.1:18080') + '/?street=off'); await p.waitForSelector('#auth[open]');
      await p.fill('#auth-user', 'packer' + Date.now() % 100000); await p.fill('#auth-pass', 'packer-password-1');
      await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
      const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
      await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.38395, lat: 43.6499 }) }), token);
      await p.reload(); await p.waitForSelector('#stats:not([hidden])');
      // your own inventory: what you stand up in, the pockets that gives
      await p.click(await invBtn()); await p.waitForSelector('#inv:not([hidden]) .grid');
      console.log(dev, 'own:', await p.$$eval('#inv .inv-me .grid .slot', (l) => l.length), 'slots |', (await p.textContent('#inv .inv-weight')).trim());
      await p.click(await closeBtn());
      // the store's card: Shop
      await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
      await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
      await p.waitForFunction(() => JSON.parse(document.getElementById('map').dataset.places || '[]').some((m) => m.kind === 'shop'), null, { timeout: 15000 });
      const shop = JSON.parse(await p.$eval('#map', (c) => c.dataset.places)).find((m) => m.kind === 'shop');
      if (cdp) await p.touchscreen.tap(shop.x, shop.y); else await p.mouse.click(shop.x, shop.y);
      await p.waitForSelector('#placecard:not([hidden]) [data-place=shop]'); await p.click('#placecard [data-place=shop]');
      await p.waitForSelector('#inv:not([hidden]) .inv-other .thing');
      await p.screenshot({ path: `${out}/inventory-1-shop-${dev}.png` });
      // a backpack (2×2) dropped on the row of pockets: it does not fit (067), nothing bought
      await dragTo('#inv .inv-other .thing[data-kind=small_backpack]', '#inv .inv-me .grid .slot[data-slot="0"]');
      await p.waitForFunction(() => /does not fit/.test(document.getElementById('inv-line').textContent), null, { timeout: 10000 });
      console.log(dev, 'on the pockets:', (await line()).trim());
      // dragged off the shelf onto the back: bought and worn, a 3×2 section
      await p.waitForTimeout(700);   // (not a double-click)
      await dragTo('#inv .inv-other .thing[data-kind=small_backpack]', '#inv .slot[data-slot="-5"]');
      await p.waitForSelector('#inv .slot[data-slot="-5"] .thing[data-kind=small_backpack]', { timeout: 10000 });
      console.log(dev, 'dragged onto the back:', (await line()).trim() || '(bought)', '| cash', (await p.textContent('#stat-cash')).trim());
      const slots = await p.$$eval('#inv .inv-me .grid .slot', (l) => l.length);
      console.log(dev, 'wearing the backpack:', slots, 'cells');
      if (slots !== 16) throw new Error('the backpack should add six cells');
      if (!(await p.$('#inv .inv-me .grid[data-off="500"][data-cols="3"]'))) throw new Error('no 3×2 section for the backpack');
      // double-click / double-tap: one bottle of water off the shelf
      await twice('#inv .inv-other .thing[data-kind=water]');
      await p.waitForSelector('#inv .inv-me .thing[data-kind=water]', { timeout: 10000 });
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${out}/inventory-2-bought-${dev}.png` });
      await p.click(await closeBtn());
      // drop it on the ground, then pick it up again from "Nearby"
      await p.click(await invBtn()); await p.waitForSelector('#inv:not([hidden]) .inv-me .thing[data-kind=water]');
      await p.$eval('#inv .inv-sec.pockets', (e) => e.scrollIntoView({ block: 'start' }));   // (a phone: scrolled to the grid)
      await dragTo('#inv .inv-me .thing[data-kind=water]', '#inv .inv-drop');
      await p.waitForFunction(() => !document.querySelector('#inv .inv-me .thing[data-kind=water]'), null, { timeout: 10000 });
      await p.click(await closeBtn()); await p.click(await invBtn());
      await p.waitForSelector('#inv [data-open]', { timeout: 10000 });
      await p.click('#inv [data-open]'); await p.waitForSelector('#inv .inv-other .thing[data-kind=water]');
      await p.click('#inv-takeall');
      await p.waitForSelector('#inv .inv-me .thing[data-kind=water]', { timeout: 10000 });
      console.log(dev, 'dropped and taken back');
      await p.screenshot({ path: `${out}/inventory-3-ground-${dev}.png` });
    } catch (e) { await p.screenshot({ path: `${out}/inventory-fail-${dev}.png` }); throw e; }
    console.log(dev, 'errors', JSON.stringify(errs));
    if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    await p.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
