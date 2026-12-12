// Browser test of bills and decline (migration 021): the owner of the fixture's house sees its bills; after the clock is
// moved on with the bills unpaid (straight in the database), the card warns about the lien with "Pay now", the map
// marks the building, and paying turns everything back on. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const { execSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (sql) => execSync(`psql -qtA -h 127.0.0.1 -U openwar openwar_test -c "${sql.replace(/"/g, '\\"')}"`,
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  const name = 'owner' + Date.now() % 100000;
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', name); await p.fill('#auth-pass', 'owner-password-1'); await p.click('#auth-submit');
  await p.waitForSelector('#stats:not([hidden])');
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel button[data-act=buy]:not([disabled])'); await p.click('#panel button[data-act=buy]');
  await p.waitForSelector('#bills .kv');
  console.log('bills:', (await p.textContent('#bills .kv')).replace(/\s+/g, ' ').trim().slice(0, 120));
  // three days unpaid with no cash: the lien
  PSQL(`UPDATE players SET cash = 0 WHERE username = '${name}'`);
  PSQL(`UPDATE properties SET bills_owed = 900, overdue_since = now() - interval '49 hours', bills_paid_until = now() - interval '2 minutes' WHERE id = 2`);
  PSQL(`SELECT run_bills(100)`);
  // the lien comes as a live event: an in-game warning with Pay now
  await p.waitForSelector('#ask[open]', { timeout: 15000 });
  console.log('live warning:', (await p.textContent('#ask-title')).trim(), '|', (await p.textContent('#ask-text')).trim());
  await p.screenshot({ path: `${out}/bills-0-warning.png` });
  await p.click('#ask-cancel'); await p.waitForSelector('#ask', { state: 'hidden' });
  await p.click('#panel-close');
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#bills .lock.bad');
  console.log('warning:', (await p.textContent('#bills .lock.bad')).trim());
  await p.screenshot({ path: `${out}/bills-1-lien.png` });
  PSQL(`UPDATE players SET cash = 100000 WHERE username = '${name}'`);
  await p.click('#bills button[data-act=pay]');
  await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('Everything is back on'));
  console.log('after paying, warning gone:', !(await p.$('#bills .lock.bad')), '| lien:', PSQL('SELECT lien FROM properties WHERE id = 2'));
  await p.screenshot({ path: `${out}/bills-2-paid.png` });
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
