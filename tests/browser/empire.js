// Browser test of the empire screen (server migrations 043-048), daily rewards and the daily spin first: a new player
// signs up and the daily screen opens by itself; they claim day 1 (the ladder marks it, the button turns into a
// countdown), spin the wheel (it turns to the prize the server chose and the toast says what it was), then buy a
// spin. Each other tab is opened once and must draw without an error, and a few actions are taken (a job, hiring,
// buying goods). Then a phone-sized screen. Screenshots go to the folder given. Fails on any page error or dialog.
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
    p.on('dialog', d => { if (d.type() === 'confirm') { d.accept(); return; } errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto(BASE + '/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    // a new player picks a start city first; the daily screen waits for that dialog to close
    await p.waitForSelector('#start[open]', { timeout: 5000 }).then(async () => {
      await p.click('#start-list li[data-city]'); await p.waitForSelector('#start', { state: 'hidden' });
    }).catch(() => {});
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id };
  };
  const toast = (p) => p.evaluate(() => document.getElementById('toasts').textContent.replace(/\s+/g, ' ').trim());
  const n = Date.now() % 100000;

  const A = await page({ viewport: { width: 1280, height: 860 } }, 'tycoon' + n);
  // the daily screen opens by itself the first time today
  await A.p.waitForSelector('#empire:not([hidden]) .em-ladder', { timeout: 15000 });
  check(await A.p.isVisible('#empire-dot'), 'the button shows something to claim');
  check((await A.p.$$('.em-ladder li')).length === 7, 'seven days on the ladder');
  await A.p.screenshot({ path: `${out}/empire-1-daily.png` });
  await A.p.click('[data-act="daily/claim"]');
  await A.p.waitForSelector('.em-ladder li.today.done');
  check(/Day 1/.test(await toast(A.p)), 'claim toast: ' + await toast(A.p));
  check(await A.p.isVisible('.em-streak [data-until]'), 'a countdown to the next claim');
  check(PSQL(`SELECT streak FROM player_daily WHERE player_id = ${A.id}`) === '1', 'streak 1 on the server');

  // the free spin: the wheel turns to the server's prize
  await A.p.click('#em-spin-btn');
  await A.p.waitForTimeout(600);
  const mid = await A.p.$eval('#em-wheel', (w) => w.style.transform);
  await A.p.screenshot({ path: `${out}/empire-2-spinning.png` });
  await A.p.waitForSelector('#em-prize.win, #em-prize.jackpot', { timeout: 10000 });
  const prize = PSQL(`SELECT value->>'label' FROM spin_log WHERE player_id = ${A.id} ORDER BY id DESC LIMIT 1`);
  check(/rotate\(\d/.test(mid), 'the wheel turned (' + mid + ')');
  check((await A.p.textContent('#em-prize')).includes(prize), `prize shown: ${prize}`);
  // where the wheel stopped is the server's segment: the pointer (top) is inside it
  const landed = await A.p.evaluate(() => {
    const w = document.getElementById('em-wheel');
    const deg = parseFloat(/rotate\((-?[\d.]+)deg\)/.exec(w.style.transform)[1]);
    const nSeg = w.querySelectorAll('path').length;
    const at = ((360 - (deg % 360)) % 360) / (360 / nSeg);
    return w.querySelectorAll('text')[Math.floor(at)].textContent;
  });
  check(prize.startsWith(landed.replace('…', '')), `the pointer is on "${landed}"`);
  await A.p.screenshot({ path: `${out}/empire-3-prize.png` });

  // no free spin left: buy one (enough money first)
  PSQL(`UPDATE players SET cash = 50000 WHERE id = ${A.id}`);
  await A.p.click('[data-tab=overview]'); await A.p.click('[data-tab=daily]');
  await A.p.waitForSelector('#em-spin-btn');
  const label = await A.p.textContent('#em-spin-btn');
  check(/Buy a spin|Spin!/.test(label), 'next spin: ' + label);
  await A.p.click('#em-spin-btn');
  await A.p.waitForSelector('#em-prize.win, #em-prize.jackpot', { timeout: 10000 });
  check(PSQL(`SELECT count(*) FROM spin_log WHERE player_id = ${A.id}`) === '2', 'two spins logged');

  // every other tab draws
  PSQL(`UPDATE players SET cash = 200000, level = 6, energy = 100, energy_at = now() WHERE id = ${A.id}`);
  for (const t of ['overview', 'activities', 'staff', 'businesses', 'market', 'vehicles', 'research', 'hq', 'bank', 'contracts', 'goals', 'territory']) {
    await A.p.click(`[data-tab=${t}]`);
    await A.p.waitForSelector(`[data-tab=${t}].on`);
    await A.p.waitForFunction(() => !/Loading/.test(document.querySelector('#empire .em-body')?.textContent || 'Loading'));
    check(!(await A.p.$('#empire .em-err')), `tab ${t} draws`);
  }
  await A.p.click('[data-tab=activities]'); await A.p.waitForSelector('[data-act="activities/start"][data-code=flyers]');
  await A.p.click('[data-act="activities/start"][data-code=flyers]');
  await A.p.waitForSelector('.em-busy');
  check(/Hand out flyers/.test(await A.p.textContent('.em-busy')), 'a job under way');
  await A.p.click('[data-tab=staff]'); await A.p.waitForSelector('[data-act="staff/hire"]');
  await A.p.click('[data-act="staff/hire"]');
  await A.p.waitForFunction(() => /joined you/.test(document.getElementById('toasts').textContent));
  check(Number(PSQL(`SELECT count(*) FROM staff WHERE player_id = ${A.id}`)) === 1, 'hired one');
  await A.p.click('[data-tab=market]'); await A.p.waitForSelector('[data-form="market/buy"][data-good=flour]');
  await A.p.click('[data-form="market/buy"][data-good=flour] button[type=submit]:not([name])');
  await A.p.waitForFunction(() => /Bought/.test(document.getElementById('toasts').textContent));
  check(Number(PSQL(`SELECT qty FROM player_goods WHERE player_id = ${A.id} AND good = 'flour'`)) === 10, 'bought 10 flour');
  await A.p.click('[data-tab=research]'); await A.p.waitForSelector('[data-act="research/start"]');
  await A.p.screenshot({ path: `${out}/empire-4-research.png` });

  // a phone
  const B = await page({ ...devices['iPhone 13'] }, 'pocket' + n);
  await B.p.waitForSelector('#empire:not([hidden]) .em-ladder', { timeout: 15000 });
  await B.p.screenshot({ path: `${out}/empire-5-phone.png` });
  await B.p.click('[data-act="daily/claim"]'); await B.p.waitForSelector('.em-ladder li.today.done');
  await B.p.click('#em-spin-btn'); await B.p.waitForSelector('#em-prize.win, #em-prize.jackpot', { timeout: 10000 });
  await B.p.screenshot({ path: `${out}/empire-6-phone-spin.png` });
  check(PSQL(`SELECT claims || '/' || spins_total FROM player_daily WHERE player_id = ${B.id}`) === '1/1', 'phone: claimed and spun');

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'empire: FAILED' : 'empire: ok');
})();
