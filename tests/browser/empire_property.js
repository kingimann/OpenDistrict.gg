// Browser test of the empire's Property tab (migration 049): a new player who owns a building opens the tab, rents the
// building out, bids on a city auction and insures the building; then the tab on a phone. Fails on any page error or
// unexpected dialog. BASE (http://127.0.0.1:18091) and DB (openwar_test_a) say which server and database.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18091';
const DB = process.env.DB || 'openwar_test_a';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
const check = (cond, what) => { if (!cond) { console.error('FAIL', what); process.exitCode = 1; } else console.log('pass', what); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const page = async (opts, name) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429|Failed to load resource/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { if (d.type() === 'confirm') { d.accept(); return; } errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto(BASE + '/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#start[open]', { timeout: 5000 }).then(async () => {
      await p.click('#start-list li[data-city]'); await p.waitForSelector('#start', { state: 'hidden' });
    }).catch(() => {});
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id, ctx };
  };
  const toast = (p) => p.evaluate(() => document.getElementById('toasts').textContent.replace(/\s+/g, ' ').trim());
  const openTab = async (p) => {
    if (await p.isVisible('#tabbar')) {   // a phone: the section from More (client/src/tabbar.ts)
      await p.click('#tabbar [data-tab=more]'); await p.click('#more [data-sec=property]');
      await p.waitForSelector('#gm:not([hidden])[data-section=property]');
    } else {
      if (await p.isHidden('#empire')) await p.click('#btn-empire');
      await p.waitForSelector('#gm:not([hidden]) [data-tab=property]');
      await p.click('[data-tab=property]');
      await p.waitForSelector('[data-tab=property].on');
    }
    await p.waitForSelector('#empire .em-leases');
  };
  const n = Date.now() % 100000;
  for (const k of ['fire_day', 'burglary_day', 'robbery_day', 'raid_day', 'vehicle_theft_day', 'vehicle_crash_day', 'arrival_hour'])
    PSQL(`UPDATE settings SET value = '0' WHERE key = 'property.${k}'`);

  const A = await page({ viewport: { width: 1280, height: 860 } }, 'landlord' + n);
  const region = PSQL(`SELECT coalesce(home_region_id, (SELECT min(id) FROM regions)) FROM players WHERE id = ${A.id}`);
  // a free building, in the player's city if it has one
  const prop = PSQL(`SELECT id FROM properties WHERE owner_player_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM property_auctions a WHERE a.property_id = properties.id AND a.status = 'open')
    AND NOT EXISTS (SELECT 1 FROM businesses b WHERE b.property_id = properties.id)
    ORDER BY region_id = ${region} DESC, area_m2 DESC LIMIT 1`);
  check(prop !== '', 'a free building to give the player');
  PSQL(`UPDATE players SET level = 20, bank = 5000000 WHERE id = ${A.id}`);
  PSQL(`UPDATE properties SET owner_player_id = ${A.id}, acquired_at = now(), income_paid_at = now() WHERE id = ${prop}`);
  await A.p.waitForSelector('#empire:not([hidden])', { timeout: 15000 }).catch(() => {});
  await openTab(A.p);
  check((await A.p.$$(`.em-leases li[data-prop="${prop}"]`)).length === 1, 'the owned building is listed');
  check((await A.p.$$('.em-auctions li[data-auction]')).length >= 1, 'city auctions are shown');
  await A.p.screenshot({ path: `${out}/property-1-tab.png` });

  // rent it out at the suggested market rent
  await A.p.click(`.em-leases li[data-prop="${prop}"] button[type=submit]`);
  await A.p.waitForFunction(() => /up for rent/.test(document.getElementById('toasts').textContent));
  check(PSQL(`SELECT status FROM property_leases WHERE property_id = ${prop}`) === 'listed', 'listed for rent on the server');
  await A.p.waitForSelector(`.em-leases li[data-prop="${prop}"] [data-act="property/unlist"]`);
  check(/Vacant, asking/.test(await A.p.textContent(`.em-leases li[data-prop="${prop}"]`)), 'the row shows it vacant and asking');

  // bid on the first auction at its minimum
  const auction = await A.p.getAttribute('.em-auctions li[data-auction]:not(.leading)', 'data-auction');
  await A.p.click(`.em-auctions li[data-auction="${auction}"] button[type=submit]`);
  await A.p.waitForFunction(() => /You lead/.test(document.getElementById('toasts').textContent));
  check(PSQL(`SELECT high_bidder FROM property_auctions WHERE id = ${auction}`) === String(A.id), 'leading the auction on the server');
  await A.p.waitForSelector(`.em-auctions li.leading[data-auction="${auction}"]`);
  check(/held in your bids/.test(await A.p.textContent('#empire .em-body')), 'the escrow is shown');

  // insure the building
  await A.p.selectOption('#em-insure select[name=pick]', `property:${prop}`);
  await A.p.selectOption('#em-insure select[name=coverage]', '0.9');
  await A.p.click('#em-insure button[type=submit]');
  await A.p.waitForFunction(() => /insured/.test(document.getElementById('toasts').textContent));
  check(PSQL(`SELECT coverage FROM insurance_policies WHERE player_id = ${A.id} AND kind = 'property' AND ref_id = ${prop} AND status = 'active'`) === '0.9', '90% cover bought');
  await A.p.waitForSelector('.em-policies li[data-policy]');
  // a fire, paid by the insurance, shows in the claims list
  PSQL(`SELECT emp_insurance_claim(${A.id}, 'property', ${prop}, 1000000, 'fire')`);
  await A.p.click('[data-tab=overview]'); await openTab(A.p);
  check(/insurance paid/.test(await A.p.textContent('.em-incidents')), 'the claim is shown: ' + (await A.p.textContent('.em-incidents')).trim().slice(0, 80));
  await A.p.screenshot({ path: `${out}/property-2-done.png`, fullPage: true });
  console.log('toast:', await toast(A.p));

  // a phone (the desktop page is closed first: its live connections would hold the small server's workers)
  await A.ctx.close();
  const B = await page({ ...devices['iPhone 13'] }, 'pocketlord' + n);
  await B.p.waitForSelector('#empire:not([hidden])', { timeout: 15000 }).catch(() => {});
  await openTab(B.p);
  check(!(await B.p.$('#empire .em-err')), 'phone: the tab draws');
  await B.p.screenshot({ path: `${out}/property-3-phone.png` });

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'empire_property: FAILED' : 'empire_property: ok');
})();
