// Browser test of the police (server migration 034): a witness's call sends officers, drawn on the map along the
// server's routes; in a chase their car's lights flash and the top chip says so; when they reach the player a dialog
// offers a bribe, coming quietly or running; a bribe sends them away. The test moves the officers in the database
// (as time would). Screenshots to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGOPTIONS: '-c search_path=openwar,public', PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev' } }).toString().trim();
(async () => {
  const b = await chromium.launch();
  for (const [dev, vp, o] of [['desktop', { width: 1280, height: 800 }, {}], ['phone', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
    const p = await b.newPage({ viewport: vp, ...o });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    try {
      const name = 'runner' + dev + Date.now() % 100000;
      await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
      await p.fill('#auth-user', name); await p.fill('#auth-pass', 'runner-password-1');
      await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
      const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
      await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3850, lat: 43.6498 }) }), token);
      const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
      // seen robbing someone: two officers come (foot and car)
      PSQL(`UPDATE players SET wanted = 1, wanted_at = now(), cash = 5000 WHERE id = ${id}; SELECT street_report(${id}, 'x', ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), 'mug')`);
      await p.reload(); await p.waitForSelector('#stats:not([hidden])');
      await p.click('#btn-findme').catch(() => {});
      await p.waitForSelector('#report:not([hidden])');
      console.log(dev, 'chip:', (await p.textContent('#report')).trim());
      // they get close and see the player: a chase (lights flashing)
      PSQL(`UPDATE police_units SET state = 'chasing', route = ST_MakeLine(ST_SetSRID(ST_MakePoint(-79.3838, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3846, 43.6498), 4326)),
            route_wanted = false, depart_at = now(), arrive_at = now() + interval '20 seconds', target = ST_SetSRID(ST_MakePoint(-79.3842, 43.6498), 4326)
            WHERE player_id = ${id} AND state <> 'done'`);
      await p.waitForFunction(() => /after you/.test(document.getElementById('report').textContent), null, { timeout: 15000 });
      await p.waitForTimeout(1200);
      console.log(dev, 'chase chip:', (await p.textContent('#report')).trim());
      await p.screenshot({ path: `${out}/police-1-chase-${dev}.png` });
      // they reach the player: stopped
      PSQL(`UPDATE police_units SET from_pt = ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326), route = ST_MakeLine(ST_SetSRID(ST_MakePoint(-79.3851, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3850, 43.6498), 4326)),
            depart_at = now() - interval '1 minute', arrive_at = now() - interval '1 second' WHERE player_id = ${id} AND state <> 'done'; UPDATE settings SET value = '0' WHERE key IN ('police.bribe_refuse', 'police.bribe_refuse_per_notoriety', 'police.bribe_big_refuse')`);
      await p.waitForSelector('#stop:not([hidden])', { timeout: 15000 });
      if (!(await p.$('#stop-fig canvas.p3d-preview'))) throw new Error('no officer figure on the stop');
      console.log(dev, 'stopped:', (await p.textContent('#stop')).replace(/\s+/g, ' ').trim().slice(0, 140));
      await p.screenshot({ path: `${out}/police-2-stopped-${dev}.png` });
      await p.click('#stop-bribe');
      await p.waitForFunction(() => /looks the other way/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 });
      await p.waitForSelector('#stop', { state: 'hidden' });
      console.log(dev, 'bribed:', PSQL(`SELECT wanted || ' stars, ' || (SELECT count(*) FROM police_units WHERE player_id = ${id} AND state <> 'done') || ' officers left' FROM players WHERE id = ${id}`));
      PSQL(`UPDATE settings SET value = '0.12' WHERE key = 'police.bribe_refuse'; UPDATE settings SET value = '0.004' WHERE key = 'police.bribe_refuse_per_notoriety'; UPDATE settings SET value = '0.2' WHERE key = 'police.bribe_big_refuse'`);
    } catch (e) { await p.screenshot({ path: `${out}/police-fail-${dev}.png` }); throw e; }
    console.log(dev, 'errors', JSON.stringify(errs));
    if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    await p.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
