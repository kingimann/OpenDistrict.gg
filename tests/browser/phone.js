// Browser test of the phone (server migration 031): with no phone, the phone button offers the four models; at a
// phone shop, buy the flip phone, read the welcome text, call the police with the keypad; then upgrade through the keypad
// phone (its map), the early smartphone (the bank) and the modern one (the camera); a dead battery and a smashed
// screen. Run as `node phone.js <out> [desktop|phone]`; screenshots go to <out>. Fails on any page error or dialog.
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
  await p.fill('#auth-user', 'dialer' + Date.now() % 100000); await p.fill('#auth-pass', 'dialer-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
  // stand at the fixture's shop (P-4), with cash for every phone
  await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3852, lat: 43.6498 }) }), token);
  PSQL(`UPDATE players SET cash = 10000, loc = (SELECT centroid FROM properties WHERE id = 4), home_property_id = 2 WHERE id = ${me.id};
        INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'phone', 4, 'Handset Line', centroid, 'test' FROM properties WHERE id = 4
        ON CONFLICT (property_id) DO UPDATE SET kind = 'phone'; UPDATE venue_kinds SET opens = 0, closes = 24 WHERE code = 'phone'`);
  await p.reload(); await p.waitForSelector('#stats:not([hidden])');   // with a start place: no start dialog
  await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 });
  await p.waitForSelector('#btn-phone:not([hidden])', { state: 'attached', timeout: 10000 });   // (a phone: the tab bar's Phone tab instead)
  const shot = (name) => p.screenshot({ path: `${out}/phone-${size}-${name}.png` });
  await p.click(((await p.isVisible('#tabbar')) ? '#tabbar [data-tab=phone]' : '#btn-phone')); await p.waitForSelector('#phone:not([hidden]) .ph-models');
  const models = await p.$$eval('.ph-models li b', (l) => l.map((x) => x.textContent));
  console.log('no phone: models', models.join(', '));
  await shot('0-none');
  // a flip phone
  await p.click('[data-buy="1"]'); await p.waitForSelector('.ph-dev.flip');
  console.log('bought:', (await p.textContent('#toasts')).match(/New phone[^.]*\./)?.[0]);
  await shot('1-flip');
  // the keypad: down to Texts, OK
  await p.click('.ph-nav [data-k=down]'); await p.click('.ph-nav .ph-okk');
  await p.waitForSelector('.ph-title:text-is("Texts")');
  console.log('texts:', (await p.textContent('.ph-list li')).trim().replace(/\s+/g, ' '));
  await p.click('.ph-soft[data-k=back]');
  await p.click('.ph-list li[data-app=calls]'); await p.waitForSelector('.ph-list li[data-call=police]');
  await p.click('.ph-list li[data-call=police]'); await p.waitForFunction(() => /Police/.test(document.querySelector('.ph-calling p')?.textContent || '') && !/Calling/.test(document.querySelector('.ph-calling p').textContent), null, { timeout: 8000 });
  console.log('called the police:', (await p.textContent('.ph-calling p')).trim());
  await shot('2-flip-call');
  // the keypad phone: a map
  await p.click('.ph-under [data-k=shop]'); await p.click('[data-buy="2"]'); await p.waitForSelector('.ph-dev.bar');
  await p.click('.ph-list li[data-app=map]'); await p.waitForSelector('#ph-map');
  console.log('map:', (await p.$$eval('.ph-list.small li', (l) => l.map((x) => x.textContent.trim().replace(/\s+/g, ' ')))).join(' | '));
  await shot('3-keypad-map');
  // the early smartphone: the bank
  await p.click('.ph-under [data-k=shop]'); await p.click('[data-buy="3"]'); await p.waitForSelector('.ph-dev.slab .ph-grid');
  await shot('4-smart-home');
  await p.click('.ph-app[data-app=bank]'); await p.waitForSelector('.ph-big');
  console.log('bank:', (await p.textContent('.ph-big')).trim(), '|', (await p.$$eval('.ph-list li', (l) => l.slice(0, 3).map((x) => x.textContent.trim().replace(/\s+/g, ' ')))).join(' | '));
  await p.click('.ph-homebtn');
  // the modern smartphone: the camera, the news
  await p.click('.ph-under [data-k=shop]'); await p.click('[data-buy="4"]'); await p.waitForSelector('.ph-dev.glass .ph-grid');
  console.log('apps on the modern phone:', (await p.$$eval('.ph-app span', (l) => l.map((x) => x.textContent))).join(', '));
  await shot('5-modern-home');
  await p.click('.ph-app[data-app=camera]'); await p.click('[data-shoot]'); await p.waitForSelector('.ph-photos img', { timeout: 8000 });
  console.log('pictures:', await p.$$eval('.ph-photos img', (l) => l.length));
  await shot('6-modern-camera');
  await p.click('.ph-gesture');
  // charge at home: not here (a shop); then a dead battery, then a smashed screen
  await p.click('.ph-under [data-k=charge]');
  await p.waitForFunction(() => /charge it/.test(document.getElementById('toasts').textContent), null, { timeout: 5000 });
  PSQL(`UPDATE player_phones SET battery = 0 WHERE player_id = ${me.id} AND state = 'held'`);
  await p.click('.ph-under [data-k=close]'); await p.click(((await p.isVisible('#tabbar')) ? '#tabbar [data-tab=phone]' : '#btn-phone')); await p.waitForSelector('.ph-msg.dead');
  await shot('7-dead');
  PSQL(`UPDATE players SET loc = (SELECT centroid FROM properties WHERE id = 2) WHERE id = ${me.id}`);
  await p.click('.ph-under [data-k=charge]'); await p.waitForSelector('.ph-under [data-k=unplug]');
  console.log('charging at home:', (await p.textContent('.ph-info')).trim());
  PSQL(`UPDATE player_phones SET battery = 60, condition = 0, state = 'broken', charging_since = NULL WHERE player_id = ${me.id} AND state = 'held'`);
  await p.click('.ph-under [data-k=close]'); await p.click(((await p.isVisible('#tabbar')) ? '#tabbar [data-tab=phone]' : '#btn-phone')); await p.waitForSelector('.ph-crack');
  await shot('8-broken');
  console.log('broken:', (await p.textContent('.ph-msg')).trim().replace(/\s+/g, ' '));
  await p.click('.ph-under [data-k=close]');
  await p.waitForSelector('#phone', { state: 'hidden' });
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
