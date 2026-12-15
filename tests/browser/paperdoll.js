// Browser test of the character preview in the inventory: the player's own figure stands between the six things they
// can wear (head, body, legs | feet, back, hands), with their name and level. Wearing things changes it (a cap, a
// hoodie, jeans, sneakers, a backpack), taking one off (double-click) changes it back, and the same name always gets
// the same face. Then a phone. Screenshots go to the folder given. Fails on any page error or browser dialog.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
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
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.addInitScript(() => localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)));   // no daily screen here
    await p.goto(BASE + '/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#start[open]', { timeout: 5000 }).then(async () => {
      await p.click('#start-list li[data-city]'); await p.waitForSelector('#start', { state: 'hidden' });
    }).catch(() => {});
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id };
  };
  // the drawing without the pose (it breathes and blinks, so transforms and the lids change from frame to frame)
  const doll = (p) => p.$eval('#inv-doll svg', (s) => s.outerHTML.replace(/ transform="[^"]*"/g, '').replace(/(data-p="lids") opacity="[^"]*"/g, "$1"));
  const open = async (p) => {
    if (await p.isVisible('#inv')) await p.click('#inv-close');
    await p.click('#btn-inv'); await p.waitForSelector('#inv-doll svg');
  };
  const n = Date.now() % 100000;
  const A = await page({ viewport: { width: 1280, height: 860 } }, 'dresser' + n);
  await open(A.p);
  check(await A.p.isVisible('#inv .doll-wrap .doll'), 'the figure is in the inventory');
  check((await A.p.$$('#inv .doll-wrap .eqs .slot.eq')).length === 6, 'six things to wear around it');
  const cap = (await A.p.textContent('#inv-doll-name')).replace(/\s+/g, ' ');
  check(cap.includes('dresser' + n) && /Level \d/.test(cap), 'name and level: ' + cap);
  const plain = await doll(A.p);
  await A.p.screenshot({ path: `${out}/doll-1-plain.png` });

  // dress them (straight into the database) and open again
  PSQL(`INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, s, k, 1 FROM inventories,
          (VALUES (-1, 'cap'), (-2, 'hoodie'), (-3, 'jeans'), (-4, 'sneakers'), (-5, 'small_backpack')) v(s, k)
        WHERE player_id = ${A.id} ON CONFLICT (inventory_id, slot) DO UPDATE SET kind = EXCLUDED.kind`);
  await open(A.p);
  const dressed = await doll(A.p);
  check(dressed !== plain, 'wearing things changes the figure');
  check(/#4a5a72/i.test(dressed), 'the hoodie shows');
  check(/#2e3a52/i.test(dressed), 'the jeans show');
  check((await A.p.textContent('#inv-doll-name')).includes('5/6 worn'), '5 of 6 worn');
  await A.p.screenshot({ path: `${out}/doll-2-dressed.png` });

  // take the hoodie off (double-click): the figure follows
  await A.p.dblclick('#inv .slot.eq[data-slot="-2"] .thing');
  await A.p.waitForFunction(() => !/#4a5a72/i.test(document.querySelector('#inv-doll svg')?.outerHTML || '#4a5a72'), null, { timeout: 8000 });
  check(true, 'taking the hoodie off changes it back');

  // the same name, the same face: a fresh page draws the same figure
  const again = await A.p.context().newPage();
  await again.goto(BASE + '/'); await again.waitForSelector('#stats:not([hidden])');
  await again.click('#btn-inv'); await again.waitForSelector('#inv-doll svg');
  check((await doll(again)) === (await doll(A.p)), 'the same figure after a reload');

  const B = await page({ ...devices['iPhone 13'] }, 'pocket' + n);
  await open(B.p);
  await B.p.screenshot({ path: `${out}/doll-3-phone.png` });
  const box = await B.p.$eval('#inv .doll', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  check(box[0] > 120 && box[1] > 150, 'phone: room for the figure ' + box.join('×'));

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'paperdoll: FAILED' : 'paperdoll: ok');
})();
