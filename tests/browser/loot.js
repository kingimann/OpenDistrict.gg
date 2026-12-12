// Browser test of loot spots and finds (server migration 041): at close zoom the spots show; tap a bin by you to
// search it (a few seconds, the server's clock), and what was found opens in the inventory; break into a parked car
// with the lockpick game (played for real); a lost wallet found on a walk can be kept. On a desktop and a phone.
// Screenshots go to the folder given. Fails on any page error or browser dialog.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const size = process.argv[3] || 'desktop';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext(size === 'phone' ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
  const name = 'scav' + size[0] + Date.now() % 100000;
  await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3852, lat: 43.6498 }) }), token);
  const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
  // the spots near the fixture's street, and the player by a bin; a bin and a car that always give something
  await p.evaluate(async (t) => fetch('/api/loot/near', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3852, lat: 43.6498 }) }), token);
  const bin = PSQL(`SELECT id FROM loot_spots WHERE kind = 'bin' AND NOT EXISTS (SELECT 1 FROM loot_searches s WHERE s.spot_id = loot_spots.id AND s.player_id = ${me.id}) ORDER BY id LIMIT 1`);
  PSQL(`UPDATE players SET loc = (SELECT place FROM loot_spots WHERE id = ${bin}), created_at = now() - interval '30 days' WHERE id = ${me.id};
        UPDATE settings SET value = '1500' WHERE key = 'loot.search_ms'; UPDATE settings SET value = '0' WHERE key = 'loot.car.seen';
        UPDATE settings SET value = '0' WHERE key = 'street.crime_cooldown_s';
        UPDATE loot_table SET chance = 1 WHERE (spot = 'bin' AND item = 'empty_bottle') OR (spot = 'car' AND item = 'headphones')`);
  await p.reload(); await p.waitForSelector('#stats:not([hidden])');
  await p.waitForSelector('#btn-findme:not([hidden])', { timeout: 15000 });
  await p.evaluate(() => document.getElementById('btn-findme')?.click());
  await p.waitForTimeout(1500);
  for (let i = 0; i < 2; i++) { await p.evaluate(() => document.getElementById('btn-zoomin')?.click()); await p.waitForTimeout(300); }
  await p.waitForSelector(`.lt-spot[data-spot="${bin}"]`, { timeout: 15000 });
  console.log('spots on the map:', await p.$$eval('.lt-spot', (l) => [...new Set(l.map((x) => x.className.split(' ')[1]))].join(', ')));
  await p.screenshot({ path: `${out}/loot-1-spots-${size}.png` });
  await p.waitForSelector(`#loot-near [data-spot="${bin}"]`, { timeout: 8000 }); await p.click(`#loot-near [data-spot="${bin}"]`);
  await p.waitForSelector('.lt-spot i', { timeout: 5000 });
  await p.screenshot({ path: `${out}/loot-2-searching-${size}.png` });
  await p.waitForFunction(() => /You find|Nothing worth/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 });
  console.log('search:', (await p.textContent('#toasts')).match(/You find[^.]*\.|Nothing worth taking\./)[0]);
  await p.waitForSelector('#inv:not([hidden])', { timeout: 8000 });
  await p.screenshot({ path: `${out}/loot-3-found-${size}.png` });
  await p.keyboard.press('Escape'); await p.evaluate(() => { const i = document.getElementById('inv'); if (i && !i.hidden) document.getElementById('inv-close')?.click(); });
  if (size === 'desktop') {
    // a parked car: break in with the lockpick (played for real), then take what is inside
    const car = PSQL(`SELECT id FROM loot_spots WHERE kind = 'car' AND NOT EXISTS (SELECT 1 FROM loot_searches s WHERE s.spot_id = loot_spots.id AND s.player_id = ${me.id}) ORDER BY id LIMIT 1`);
    PSQL(`UPDATE players SET loc = (SELECT place FROM loot_spots WHERE id = ${car}) WHERE id = ${me.id}`);
    await p.reload(); await p.waitForSelector('#btn-findme:not([hidden])', { timeout: 15000 });
    await p.evaluate(() => document.getElementById('btn-findme')?.click()); await p.waitForTimeout(1500);
    for (let i = 0; i < 2; i++) { await p.evaluate(() => document.getElementById('btn-zoomin')?.click()); await p.waitForTimeout(300); }
    await p.waitForSelector(`#loot-near [data-spot="${car}"]`, { timeout: 10000 }); await p.click(`#loot-near [data-spot="${car}"]`);
    await p.waitForSelector('#ask[open]'); await p.click('#ask-ok');
    await p.waitForSelector('#game:not([hidden]) #eg-go');
    let k = 0;
    while (await p.$('#game:not([hidden]) #eg-go')) {
      const done = await p.evaluate(() => new Promise((res) => {
        let since = 0; const t0 = performance.now();
        const f = () => {
          const z = document.getElementById('eg-zone'), m = document.getElementById('eg-marker');
          if (!z || !m || document.getElementById('game').hidden) return res(true);
          const zl = parseFloat(z.style.left), zw = parseFloat(z.style.width), ml = parseFloat(m.style.left);
          if (m.style.opacity !== '1') since = 0; else if (!since) since = performance.now();
          if (since && performance.now() - since > 350 && ml > zl + zw * 0.3 && ml < zl + zw * 0.7) {
            document.getElementById('eg-go').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return res(false);
          }
          if (performance.now() - t0 > 8000) return res(true);
          requestAnimationFrame(f);
        };
        requestAnimationFrame(f);
      }));
      if (k++ === 1) await p.screenshot({ path: `${out}/loot-4-lockpick.png` });
      if (done) break;
      await p.waitForTimeout(200);
    }
    await p.waitForFunction(() => /The lock gives|alarm/.test(document.getElementById('toasts').textContent), null, { timeout: 15000 });
    console.log('break-in:', (await p.textContent('#toasts')).match(/The lock gives[^.]*\.[^.]*\.|The alarm goes off[^.]*\./)[0]);
    await p.waitForSelector('#inv:not([hidden])', { timeout: 8000 });
    await p.screenshot({ path: `${out}/loot-5-car-${size}.png` });
    await p.evaluate(() => document.getElementById('inv-close')?.click());
  }
  // a lost wallet found on a walk: the find is told, and the wallet can be kept
  PSQL(`UPDATE settings SET value = '1' WHERE key = 'loot.find_per_100m'; UPDATE loot_table SET chance = 100 WHERE spot = 'walk' AND item = 'lost_wallet';
        DELETE FROM loot_finds WHERE player_id = ${me.id};
        INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, idem_key)
        SELECT ${me.id}, 'walk', ST_MakeLine(loc, loc), 120, loc, loc, 'x', now() - interval '2 minutes', now() - interval '1 second', 'loot-ui' FROM players WHERE id = ${me.id};
        SELECT travel_settle(${me.id})`);
  await p.waitForSelector('#lostfound:not([hidden])', { timeout: 45000 });   // told on the next look round (up to 30 s)
  console.log('found:', (await p.textContent('#toasts')).match(/You found [^.]*\./)?.[0], '|', (await p.textContent('#lostfound')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: `${out}/loot-6-wallet-${size}.png` });
  await p.click('#lostfound [data-keep]'); await p.waitForSelector('#ask[open]'); await p.click('#ask-ok');
  await p.waitForFunction(() => /You keep the/.test(document.getElementById('toasts').textContent), null, { timeout: 8000 });
  console.log('kept:', (await p.textContent('#toasts')).match(/You keep the [^.]*\./)[0]);
  PSQL(`UPDATE settings SET value = '3000' WHERE key = 'loot.search_ms'; UPDATE settings SET value = '0.2' WHERE key = 'loot.car.seen';
        UPDATE settings SET value = '120' WHERE key = 'street.crime_cooldown_s'; UPDATE settings SET value = '0.05' WHERE key = 'loot.find_per_100m';
        UPDATE loot_table SET chance = CASE WHEN spot = 'bin' THEN 0.45 WHEN spot = 'car' THEN 0.2 ELSE 0.1 END
        WHERE (spot = 'bin' AND item = 'empty_bottle') OR (spot = 'car' AND item = 'headphones') OR (spot = 'walk' AND item = 'lost_wallet')`);
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
