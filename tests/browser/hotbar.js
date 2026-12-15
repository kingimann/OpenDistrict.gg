// Browser test of the hotbar (server migration 036): the first slots of what you carry along the bottom middle of the
// map (9 on a desktop, 6 on a phone), with energy above them. Number keys and the wheel pick a slot, so does a tap; the
// picked slot again uses it (a bottle of water drunk: energy back, one fewer; a cap put on). Things drag between the
// bar and the open inventory. The bar must not cover the toasts, the attribution or the right-hand buttons, and the
// building colour key now lives in the map key panel. Desktop with a mouse and keys, then a phone with touch.
// Screenshots to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', process.env.DB || 'openwar_test', '-c', q],
  { env: { ...process.env, PGOPTIONS: '-c search_path=openwar,public', PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev' } }).toString().trim();
const box = async (p, sel) => { const e = await p.$(sel); return e && await e.isVisible() ? e.boundingBox() : null; };
const overlap = (a, b) => !!a && !!b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const fail = (m) => { throw new Error(m); };
(async () => {
  const b = await chromium.launch();
  for (const [dev, vp, o] of [['desktop', { width: 1280, height: 800 }, {}], ['phone', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
    const p = await b.newPage({ viewport: vp, ...o });
    // a phone has the tab bar (client/src/tabbar.ts) in place of the bag button and the menu's close button
    const invBtn = async () => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=bag]' : '#btn-inv';
    const closeBtn = async () => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=map]' : '#gm-close';
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    const cdp = dev === 'phone' ? await p.context().newCDPSession(p) : null;
    const tap = async (sel) => {
      const r = await box(p, sel); if (!r) fail('not shown: ' + sel);
      const under = await p.evaluate(([x, y, s]) => { const e = document.elementFromPoint(x, y); if (!e) return 'nothing'; const at = document.querySelector(s); const cell = at && at.dataset.slot !== undefined ? e.closest(`.thing[data-slot]`) : null;
        // a thing lying over a cell (067: things span cells) is the cell's own
        const own = cell && cell.parentElement === at.parentElement && (() => { const a = at.getBoundingClientRect(), c = cell.getBoundingClientRect(); return a.left >= c.left - 1 && a.right <= c.right + 1; })();
        return e.closest(s) || own ? '' : `${e.tagName}#${e.id}.${e.className}`; }, [r.x + r.width / 2, r.y + r.height / 2, sel]);
      if (under) fail(`${sel} is under ${under}`);
      if (cdp) await p.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2); else await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2); };
    const dragTo = async (from, to) => {
      const a = await box(p, from), z = await box(p, to);
      const [x0, y0, x1, y1] = [a.x + a.width / 2, a.y + a.height / 2, z.x + z.width / 2, z.y + z.height / 2];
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
    const item = (id, slot) => PSQL(`SELECT i.kind || ' ' || i.qty FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id} AND i.slot = ${slot}`);
    try {
      const name = 'hotbar' + dev.slice(0, 2) + Date.now() % 100000;
      await p.goto((process.env.BASE || 'http://127.0.0.1:18080') + '/?street=off'); await p.waitForSelector('#auth[open]');
      await p.fill('#auth-user', name); await p.fill('#auth-pass', 'hotbar-password-1');
      await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
      const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
      const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
      await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.38395, lat: 43.6499 }) }), token);   // a start place: no start dialog
      await p.evaluate(async (t) => fetch('/api/inv/me', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: '{}' }), token);
      // three bottles of water in the first pocket, a cap in the second; tired (energy 20)
      PSQL(`INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 0, 'water', 3 FROM inventories WHERE player_id = ${id};
            INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, 1, 'cap', 1 FROM inventories WHERE player_id = ${id};
            UPDATE players SET energy = 20, energy_at = now() WHERE id = ${id}; UPDATE settings SET value = '0' WHERE key = 'energy.use_gap_ms'`);
      await p.reload(); await p.waitForSelector('#stats:not([hidden])');
      await p.waitForSelector('#hotbar:not([hidden]) .hb-slots .slot');
      await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 });   // the first-load screen gone
      const n = await p.$$eval('#hotbar .hb-slots .slot', (l) => l.length);
      const locked = await p.$$eval('#hotbar .slot.locked', (l) => l.length);
      console.log(dev, 'hotbar slots:', n, '| no pocket for:', locked, '| energy', await p.$eval('#hotbar', (e) => e.dataset.energy));
      if (n !== 6) fail('wrong number of hotbar slots: the pockets (067: 6×1)');
      // bottom middle; clear of the attribution, the toasts and the right-hand buttons
      const hb = await box(p, '#hotbar');
      console.log(dev, 'hotbar at', Math.round(hb.x), Math.round(hb.y), Math.round(hb.width), 'x', Math.round(hb.height), '| centre off by', Math.round(hb.x + hb.width / 2 - vp.width / 2), 'px');
      for (const sel of ['#attribution', '#btn-findme', '#btn-legend', '#btn-home', '#btn-inv', '#zoom-hint', '#startpick']) if (overlap(hb, await box(p, sel))) fail('the hotbar covers ' + sel);
      if (await p.isVisible('#legend')) fail('the colour key still sits on the map');
      // pick the water and drink it (the first slot starts picked: pick another one first)
      if (cdp) await tap('#hotbar .slot[data-slot="2"]'); else await p.keyboard.press('3');
      await p.waitForSelector('#hotbar .slot.picked[data-slot="2"]');
      if (cdp) await tap('#hotbar .slot[data-slot="0"]'); else await p.keyboard.press('1');
      await p.waitForSelector('#hotbar .slot.picked[data-slot="0"]');
      if (overlap(hb, await box(p, '#toasts .toast'))) fail('a toast covers the hotbar');
      console.log(dev, 'picked:', (await p.textContent('#hb-name')).trim());
      if (cdp) await tap('#hotbar .slot[data-slot="0"]'); else await p.keyboard.press('1');
      await p.waitForFunction(() => /You drink the bottle of water/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 });
      const tb = await box(p, '#toasts .toast');
      console.log(dev, 'drank:', item(id, 0), '| energy', await p.$eval('#hotbar', (e) => e.dataset.energy), '| toast clear of the hotbar:', !overlap(hb, tb));
      if (overlap(hb, tb)) fail('a toast covers the hotbar');
      if (item(id, 0) !== 'water 2') fail('the bottle was not drunk');
      await p.screenshot({ path: `${out}/hotbar-1-drink-${dev}.png` });
      // the wheel over the bar (desktop) or a tap (phone) picks the cap; again: worn
      if (cdp) await tap('#hotbar .slot[data-slot="1"]');
      else { const r = await box(p, '#hotbar .hb-slots'); await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2); await p.mouse.wheel(0, 100); }
      await p.waitForSelector('#hotbar .slot.picked[data-slot="1"]');
      if (cdp) await tap('#hotbar .slot[data-slot="1"]'); else await p.keyboard.press('2');
      await p.waitForFunction(() => !document.querySelector('#hotbar .thing[data-slot="1"]'), null, { timeout: 10000 });
      console.log(dev, 'cap worn:', item(id, -1));
      if (item(id, -1) !== 'cap 1') fail('the cap was not put on');
      // drag from the bar into the open inventory, and back (a desktop: on a phone the floating bar is hidden in the
      // inventory, whose pockets are its cells, so there is nothing to drag between)
      if (dev === 'phone') {
        await p.click(await invBtn()); await p.waitForSelector('#inv:not([hidden]) .grid');
        if (await p.isVisible('#hotbar')) fail('the floating hotbar should be hidden in the inventory on a phone');
        console.log(dev, 'in the inventory: the floating hotbar is hidden (the pockets are its cells)');
        await tap(await closeBtn()); await p.waitForSelector('#inv', { state: 'hidden' });
      } else {
        await p.click(await invBtn()); await p.waitForSelector('#inv:not([hidden]) .grid');
        const last = 5;   // the last pocket, in the open inventory (067: the pockets are the hotbar)
        await dragTo('#hotbar .thing[data-slot="0"]', `#inv .inv-me .grid .slot[data-slot="${last}"]`);
        await p.waitForFunction((s) => !!document.querySelector(`#inv .inv-me .grid .thing[data-slot="${s}"]`), last, { timeout: 10000 });
        console.log(dev, 'dragged to the inventory:', item(id, last), '| hotbar slot 1 empty:', !(await p.$('#hotbar .thing[data-slot="0"]')));
        await p.screenshot({ path: `${out}/hotbar-2-inventory-${dev}.png` });
        await p.$eval('#inv .inv-sec.pockets', (e) => e.scrollIntoView({ block: 'center' }));   // (a phone: clear of the hotbar)
        await dragTo(`#inv .inv-me .grid .thing[data-slot="${last}"]`, '#hotbar .slot[data-slot="2"]');
        await p.waitForSelector('#hotbar .thing[data-slot="2"]', { timeout: 10000 });
        console.log(dev, 'and back onto the bar:', item(id, 2));
        if (item(id, 2) !== 'water 2') fail('the drag back onto the hotbar did not move it');
        // (a phone: Chrome's touch emulation drops the first click after these two scripted drags in a row; each drag on
        // its own, followed by a tap, clicks normally, checked separately, so a second tap here is the emulation's)
        await tap(await closeBtn()); await p.waitForTimeout(600);
        if (cdp && !(await p.$eval('#gm', (e) => e.hidden))) await tap(await closeBtn());
        await p.waitForSelector('#inv', { state: 'hidden' });
      }
      // the colour key: in the map key panel now
      await tap('#btn-legend');
      await p.waitForSelector('#placelegend:not([hidden]) #legend');
      console.log(dev, 'map key:', (await p.textContent('#placelegend #legend')).replace(/\s+/g, ' ').trim());
      await p.screenshot({ path: `${out}/hotbar-3-key-${dev}.png` });
      await p.click('#legend-close');
    } catch (e) { await p.screenshot({ path: `${out}/hotbar-fail-${dev}.png` }); throw e; }
    console.log(dev, 'errors', JSON.stringify(errs));
    if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    await p.close();
  }
  PSQL(`UPDATE settings SET value = '600' WHERE key = 'energy.use_gap_ms'`);
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
