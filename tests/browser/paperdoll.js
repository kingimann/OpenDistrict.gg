// Browser test of the character in the inventory: the player's character (client/src/kian.ts) stands between the six things the player
// can wear (head, body, legs | feet, back, hands), with their name and level, playing the idle loop. The Style panel
// changes the look, which is saved to the account (migration 052) and comes back after a reload. Then a phone. Screenshots go to the folder given. Fails on any page error or browser dialog.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', process.env.DB || 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
const check = (cond, what) => { if (!cond) { console.error('FAIL', what); process.exitCode = 1; } else console.log('pass', what); };

(async () => {
  const b = await chromium.launch();
  const errs = [];
  // a phone has the tab bar (client/src/tabbar.ts) in place of the bag button and the menu's close button
  const invBtn = async (p) => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=bag]' : '#btn-inv';
  const closeBtn = async (p) => (await p.isVisible('#tabbar')) ? '#tabbar [data-tab=map]' : '#gm-close';
  const page = async (opts, name) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429|Failed to load resource/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily screen here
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
  // the player's character (client/src/kian.ts, a man or a woman): a canvas that plays the idle loop; until the art loads, the drawn figure
  const open = async (p) => {
    if (await p.isVisible('#inv')) await p.click(await closeBtn(p));
    await p.click(await invBtn(p)); await p.waitForSelector('#inv-doll .kian-canvas', { timeout: 20000 });
  };
  const frame = (p) => p.$eval('#inv-doll .kian-canvas', (c) => c.toDataURL('image/png').length + ':' + c.toDataURL('image/png').slice(-200));
  const look = (p) => p.evaluate(async () => (await (await fetch('/api/empire/look', { headers: { Authorization: 'Bearer ' + localStorage.getItem('openwar.token') } })).json()).look);
  const n = Date.now() % 100000;
  const A = await page({ viewport: { width: 1280, height: 860 } }, 'dresser' + n);
  await open(A.p);
  check(await A.p.isVisible('#inv .doll-wrap .doll .kian-canvas'), 'the character is in the inventory');
  check((await A.p.$$('#inv .doll-wrap .eqs .slot.eq')).length === 6, 'six things to wear around him');
  const cap = (await A.p.textContent('#inv-doll-name')).replace(/\s+/g, ' ');
  check(cap.includes('dresser' + n) && /Level \d/.test(cap), 'name and level: ' + cap);
  const f1 = await frame(A.p); await A.p.waitForTimeout(700); const f2 = await frame(A.p);
  check(f1 !== f2, 'he moves (the idle loop plays)');
  const h = await A.p.$eval('#inv-doll .kian-canvas', (c) => c.getBoundingClientRect().height);
  check(h >= 300, 'drawn large: ' + Math.round(h) + ' px tall');
  await A.p.screenshot({ path: `${out}/doll-1-kian.png` });

  // dress them (straight into the database): the slots fill and the count follows
  PSQL(`INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT id, s, k, 1 FROM inventories,
          (VALUES (-1, 'cap'), (-2, 'hoodie'), (-3, 'jeans'), (-4, 'sneakers'), (-5, 'small_backpack')) v(s, k)
        WHERE player_id = ${A.id} ON CONFLICT (inventory_id, slot) DO UPDATE SET kind = EXCLUDED.kind`);
  await open(A.p);
  check((await A.p.textContent('#inv-doll-name')).includes('5/6 worn'), '5 of 6 worn');
  await A.p.dblclick('#inv .slot.eq[data-slot="-2"] .thing');
  await A.p.waitForFunction(() => /4\/6 worn/.test(document.querySelector('#inv-doll-name')?.textContent || ''), null, { timeout: 8000 });
  check(await A.p.isVisible('#inv-doll .kian-canvas'), 'taking the hoodie off keeps the character on show');

  // the Style panel: the body (man or woman, as painted) is the only choice, and it is saved to the account
  check(JSON.stringify(await look(A.p)) === '{}', 'a new player has the default look');
  const before = await frame(A.p);
  await A.p.click('#inv-style'); await A.p.waitForSelector('#inv-style-panel select[data-look="body"]');
  check((await A.p.$$('#inv-style-panel select[data-look]')).length === 1, 'no drawn-on styles: only the body');
  await A.p.selectOption('select[data-look="body"]', '1');
  // (the save goes a moment after the last change: poll for it)
  let saved = {};
  for (let i = 0; i < 16 && saved.body !== 1; i++) { await A.p.waitForTimeout(500); saved = await look(A.p); }
  check(saved.body === 1, 'the look is saved: ' + JSON.stringify(saved));
  check((await frame(A.p)) !== before, 'and she is drawn');
  await A.p.screenshot({ path: `${out}/doll-2-style.png` });
  const bad = await A.p.evaluate(async () => (await fetch('/api/empire/look', { method: 'POST', headers: { Authorization: 'Bearer ' + localStorage.getItem('openwar.token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ body: 7 }) })).status);
  check(bad === 400, 'a choice that does not exist is refused: ' + bad);

  // a fresh page shows the saved look in the panel
  const again = await A.p.context().newPage();
  await again.goto(BASE + '/'); await again.waitForSelector('#stats:not([hidden])');
  await open(again); await again.click('#inv-style'); await again.waitForSelector('#inv-style-panel');
  check((await again.$eval('select[data-look="body"]', (s) => s.value)) === '1', 'the same look after a reload');

  const B = await page({ ...devices['iPhone 13'] }, 'pocket' + n);
  await open(B.p);
  await B.p.screenshot({ path: `${out}/doll-3-phone.png` });
  const box = await B.p.$eval('#inv-doll .kian-canvas', (e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; });
  check(box[0] > 70 && box[1] > 150 && box[0] <= 390, 'phone: the character fits (smaller, so the pockets show) ' + box.map(Math.round).join('×'));

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'paperdoll: FAILED' : 'paperdoll: ok');
})();
