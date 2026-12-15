// Browser test of the crafting and franchise tabs (migration 051): a new player opens the empire screen, the Craft
// tab lists the recipes with what each still needs; with the Workbench researched and materials in storage they craft
// a tool kit (the toast confirms, the job shows with a countdown), and the finished job shows its quality. The
// Franchise tab draws; with a still and the Franchising research they turn it into a brand from the form. Then a
// phone-sized screen. Fails on any page error or dialog.
// Usage: BASE=http://127.0.0.1:18093 DB=openwar_test_c node tests/browser/empire_crafting.js [screenshot dir]
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080';
const DB = process.env.DB || 'openwar_test';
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
    // the daily screen opens by itself for a new player
    await p.waitForSelector('#empire:not([hidden]) .em-ladder', { timeout: 15000 });
    return { p, id: me.id };
  };
  const toast = (p) => p.evaluate(() => document.getElementById('toasts').textContent.replace(/\s+/g, ' ').trim());
  const tab = async (p, t) => {
    await p.click(`[data-tab=${t}]`);
    await p.waitForSelector(`[data-tab=${t}].on`);
    await p.waitForFunction(() => !/Loading/.test(document.querySelector('#empire .em-body')?.textContent || 'Loading'));
  };
  const n = Date.now() % 100000;

  const A = await page({ viewport: { width: 1280, height: 860 } }, 'smith' + n);
  await tab(A.p, 'crafting');
  check(!(await A.p.$('#empire .em-err')), 'craft tab draws');
  check((await A.p.$$('.em-craft')).length === 9, 'nine recipes');
  check(/research: Workbench/.test(await A.p.textContent('.em-craft[data-recipe=tool_kit]')), 'the tool kit says it needs the Workbench');
  check(!(await A.p.$('.em-craft[data-recipe=tool_kit] form')), 'no craft button while locked');

  PSQL(`INSERT INTO player_research (player_id, code) VALUES (${A.id}, 'workshop_basics');
        INSERT INTO player_goods (player_id, good, qty) VALUES (${A.id}, 'scrap_metal', 12), (${A.id}, 'auto_parts', 2);
        UPDATE player_empire SET mods_at = NULL WHERE player_id = ${A.id}; UPDATE players SET cash = 300000, level = 10 WHERE id = ${A.id}`);
  await tab(A.p, 'overview'); await tab(A.p, 'crafting');
  await A.p.click('.em-craft[data-recipe=tool_kit] button[type=submit]');
  await A.p.waitForFunction(() => /Crafting Tool kit/.test(document.getElementById('toasts').textContent));
  check(/Crafting Tool kit x1/.test(await toast(A.p)), 'craft toast: ' + await toast(A.p));
  await A.p.waitForSelector('.em-craft-jobs [data-until]');
  check(PSQL(`SELECT count(*) FROM craft_jobs WHERE player_id = ${A.id}`) === '1', 'a job on the server');
  await A.p.screenshot({ path: `${out}/crafting-1-queue.png` });
  PSQL(`UPDATE craft_jobs SET roll_failed = false, roll_tier = 'fine', ends_at = now() WHERE player_id = ${A.id}`);
  await tab(A.p, 'overview'); await tab(A.p, 'crafting');
  await A.p.waitForSelector('.em-craft-done li');
  check(/Fine/.test(await A.p.textContent('.em-craft-done')), 'the finished job shows its quality');

  // franchise: a still and the research, then the form
  await tab(A.p, 'franchise');
  check(!(await A.p.$('#empire .em-err')), 'franchise tab draws');
  check(/research: Franchising/.test(await A.p.textContent('#empire .em-body')), 'it says the research is needed');
  const prop = PSQL(`SELECT id FROM properties WHERE owner_player_id IS NULL AND id NOT IN (SELECT home_property_id FROM players WHERE home_property_id IS NOT NULL) ORDER BY id LIMIT 1`);
  PSQL(`UPDATE properties SET owner_player_id = ${A.id}, category = 'warehouse' WHERE id = ${prop};
        INSERT INTO businesses (player_id, property_id, type, name) VALUES (${A.id}, ${prop}, 'still', 'Smith Still');
        INSERT INTO player_research (player_id, code) VALUES (${A.id}, 'franchising')`);
  await tab(A.p, 'overview'); await tab(A.p, 'franchise');
  await A.p.fill('[data-form="franchise/create"] input[name=name]', 'Smithy ' + n);
  await A.p.click('[data-form="franchise/create"] button[type=submit]');
  await A.p.waitForSelector('.em-brand');
  check(/is a franchise now/.test(await toast(A.p)), 'brand toast: ' + await toast(A.p));
  check(PSQL(`SELECT count(*) FROM franchises WHERE owner_id = ${A.id}`) === '1', 'a brand on the server');
  await A.p.screenshot({ path: `${out}/crafting-2-franchise.png` });

  // a phone: another player sees the brand on offer (the first window is closed so its live connections are freed)
  await A.p.context().close();
  const B = await page({ ...devices['iPhone 13'] }, 'buyer' + n);
  await tab(B.p, 'franchise');
  check((await B.p.textContent('#empire .em-body')).includes('Smithy ' + n), 'the brand is on offer to others');
  await tab(B.p, 'crafting');
  check((await B.p.$$('.em-craft')).length === 9, 'phone: recipes draw');
  await B.p.screenshot({ path: `${out}/crafting-3-phone.png` });

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'empire_crafting: FAILED' : 'empire_crafting: ok');
})();
