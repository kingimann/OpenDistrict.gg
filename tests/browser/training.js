// Browser test of character training (server migration 039): the character screen with the twelve stats and energy;
// at a gym, pick a stat and an intensity, start, see the session; when the server's time is up it is done (here the
// session's end is moved back with SQL instead of waiting) and the XP shows. Then a player on a phone trains at home.
// Screenshots go to the folder given. Fails on any page error or browser dialog.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', process.env.DB || 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const page = async (opts, name) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto((process.env.BASE || 'http://127.0.0.1:18080') + '/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3852, lat: 43.6498 }) }), token);
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id };
  };
  PSQL(`INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'gym', 3, 'Granite Gym', centroid, 'test' FROM properties WHERE id = 3
        ON CONFLICT (property_id) DO UPDATE SET kind = 'gym', name = 'Granite Gym'; UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'gym'`);
  const n = Date.now() % 100000;
  const A = await page({ viewport: { width: 1280, height: 800 } }, 'lifter' + n);
  PSQL(`UPDATE players SET loc = (SELECT centroid FROM properties WHERE id = 3), cash = 1000 WHERE id = ${A.id};
        INSERT INTO player_stats (player_id, stat, xp) VALUES (${A.id}, 'strength', 2400), (${A.id}, 'charisma', 600), (${A.id}, 'speed', 180)`);
  await A.p.reload(); await A.p.waitForSelector('#btn-train:not([hidden])', { state: 'attached' });
  if (await A.p.isVisible('#tabbar')) { await A.p.click('#tabbar [data-tab=more]'); await A.p.click('#more [data-sec=training]'); } else await A.p.click('#btn-train');
  await A.p.waitForSelector('#training .tr-stats');
  console.log('stats:', await A.p.$$eval('#training .tr-name', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join(', ')));
  console.log('places:', await A.p.$$eval('#training .tr-place b', (l) => l.map((x) => x.textContent).join(', ')));
  await A.p.click('[data-pick$="|strength"]'); await A.p.waitForSelector('[data-int=normal]');
  await A.p.screenshot({ path: `${out}/training-1-gym.png` });
  await A.p.click('[data-int=normal]'); await A.p.waitForSelector('.tr-session');
  console.log('session:', (await A.p.textContent('.tr-session')).replace(/\s+/g, ' ').trim());
  await A.p.screenshot({ path: `${out}/training-2-session.png` });
  // the server's time is up (moved back here): done, whether the screen is open or not
  PSQL(`UPDATE training_sessions SET ends_at = now() - interval '1 second' WHERE player_id = ${A.id} AND done_at IS NULL`);
  await A.p.waitForFunction(() => /Training done/.test(document.getElementById('toasts').textContent), null, { timeout: 20000 });
  console.log('done:', (await A.p.textContent('#toasts')).match(/Training done[^!.]*[!.]/)[0]);
  await A.p.waitForSelector('#training [data-pick]');
  console.log('strength now:', (await A.p.textContent('#training .tr-stats li')).replace(/\s+/g, ' ').trim());
  await A.p.screenshot({ path: `${out}/training-3-done.png` });
  // a player on a phone, at home
  const B = await page({ ...devices['iPhone 13'] }, 'homebody' + n);
  PSQL(`UPDATE players SET home_property_id = 2, loc = (SELECT centroid FROM properties WHERE id = 2) WHERE id = ${B.id}`);
  await B.p.reload(); await B.p.waitForSelector('#btn-train:not([hidden])', { state: 'attached' });
  if (await B.p.isVisible('#tabbar')) { await B.p.click('#tabbar [data-tab=more]'); await B.p.click('#more [data-sec=training]'); } else await B.p.click('#btn-train');
  await B.p.waitForSelector('#training .tr-place');
  await B.p.click('[data-pick="home|intelligence"]'); await B.p.click('[data-int=light]');
  await B.p.waitForSelector('.tr-session');
  console.log('home:', (await B.p.textContent('.tr-session')).replace(/\s+/g, ' ').trim());
  await B.p.screenshot({ path: `${out}/training-4-home-phone.png` });
  PSQL(`DELETE FROM venues WHERE tile = 'test' AND kind = 'gym'; UPDATE venue_kinds SET opens = 6, closes = 23 WHERE code = 'gym'`);
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
