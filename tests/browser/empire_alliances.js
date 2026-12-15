// Browser test of the empire screen's Diplomacy tab (server migration 050): two players found organisations; the first
// offers the second a non-aggression pact from the tab's form, the second accepts it from their own tab, the first sees
// the pact and breaks it (the confirm is accepted), and both see the diplomacy log. Then a phone-sized screen.
// Usage: BASE=http://127.0.0.1:18092 DB=openwar_test_b node tests/browser/empire_alliances.js [screenshot folder]
// Three players stay signed in at once: with fewer than about 16 server workers (OPENWAR_WORKERS) the third page
// cannot load while the others hold their live connections.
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
    return { p, id: me.id, token };
  };
  const post = (P, path, body) => P.p.evaluate(async ([t, path, body]) => (await fetch('/api/empire/' + path, {
    method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(), [P.token, path, body]);
  const toast = (p) => p.evaluate(() => document.getElementById('toasts').textContent.replace(/\s+/g, ' ').trim());
  const openTab = async (p) => {
    if (await p.isVisible('#tabbar')) {   // a phone: the section from More (client/src/tabbar.ts)
      await p.click('#tabbar [data-tab=more]'); await p.click('#more [data-sec=alliances]');
      await p.waitForSelector('#gm:not([hidden])[data-section=alliances]', { timeout: 15000 });
    } else {
      if (await p.isHidden('#empire')) await p.click('#btn-empire');
      await p.waitForSelector('#gm:not([hidden]) [data-tab=alliances]', { timeout: 15000 });
      await p.click('[data-tab=overview]');
      await p.click('[data-tab=alliances]'); await p.waitForSelector('[data-tab=alliances].on');
    }
    await p.waitForFunction(() => !/Loading/.test(document.querySelector('#empire .em-body')?.textContent || 'Loading'));
  };
  const n = Date.now() % 100000;
  const tagA = 'A' + (n % 9000 + 1000), tagB = 'B' + (n % 9000 + 1000);

  const A = await page({ viewport: { width: 1280, height: 860 } }, 'envoy' + n);
  // without an organisation the tab explains where to start
  await openTab(A.p);
  check(/Found or join one/.test(await A.p.textContent('#empire .em-body')), 'no organisation: the tab says how to start');
  PSQL(`UPDATE players SET cash = 500000 WHERE id = ${A.id}`);
  await post(A, 'org/create', { name: 'Envoys ' + n, tag: tagA });

  const B = await page({ viewport: { width: 1280, height: 860 } }, 'consul' + n);
  PSQL(`UPDATE players SET cash = 500000 WHERE id = ${B.id}`);
  await post(B, 'org/create', { name: 'Consuls ' + n, tag: tagB });

  // A offers a non-aggression pact from the form
  await openTab(A.p);
  check(!(await A.p.$('#empire .em-err')), 'tab draws');
  await A.p.fill('[data-form="alliances/propose"] input[name=tag]', tagB);
  await A.p.selectOption('[data-form="alliances/propose"] select[name=kind]', 'nap');
  await A.p.fill('[data-form="alliances/propose"] input[name=message]', 'Peace in our time');
  await A.p.click('[data-form="alliances/propose"] button[type=submit]');
  await A.p.waitForFunction(() => /Offered/.test(document.getElementById('toasts').textContent));
  check(/non-aggression pact/.test(await toast(A.p)), 'offer toast: ' + await toast(A.p));
  await A.p.waitForSelector('#em-outgoing [data-act="alliances/withdraw"]');
  await A.p.screenshot({ path: `${out}/alliances-1-offer.png` });

  // B accepts it
  await openTab(B.p);
  await B.p.waitForSelector('#em-incoming [data-act="alliances/accept"]');
  check(/Peace in our time/.test(await B.p.textContent('#em-incoming')), 'the offer shows its message');
  await B.p.click('#em-incoming [data-act="alliances/accept"]');
  await B.p.waitForFunction(() => /signed/.test(document.getElementById('toasts').textContent));
  check(PSQL(`SELECT status FROM org_pacts WHERE org_b = (SELECT id FROM orgs WHERE tag = '${tagB}') ORDER BY id DESC LIMIT 1`) === 'active', 'pact active on the server');
  await B.p.waitForSelector('#em-pacts [data-act="alliances/break"]');
  check(/trust \+5/.test(await B.p.textContent('#em-pacts')), 'trust shown on the pact');
  await B.p.screenshot({ path: `${out}/alliances-2-signed.png` });

  // A sees it and breaks it
  await openTab(A.p);
  await A.p.waitForSelector('#em-pacts [data-act="alliances/break"]');
  await A.p.click('#em-pacts [data-act="alliances/break"]');
  await A.p.waitForFunction(() => /is over/.test(document.getElementById('toasts').textContent));
  check(PSQL(`SELECT status FROM org_pacts WHERE org_a = (SELECT id FROM orgs WHERE tag = '${tagA}') ORDER BY id DESC LIMIT 1`) === 'broken', 'pact broken on the server');
  check(/broke our non-aggression pact/.test(await A.p.textContent('#em-diplolog')), 'the diplomacy log says so');
  check(/cooldown/.test(await A.p.textContent('#em-orgs')), 'the cooldown shows on the other organisation');

  // a phone
  const C = await page({ ...devices['iPhone 13'] }, 'herald' + n);
  PSQL(`UPDATE players SET cash = 500000 WHERE id = ${C.id}`);
  await post(C, 'org/create', { name: 'Heralds ' + n, tag: 'C' + (n % 9000 + 1000) });
  await openTab(C.p);
  await C.p.waitForSelector('[data-form="alliances/propose"]');
  const wide = await C.p.evaluate(() => document.querySelector('#empire .em-body').scrollWidth <= document.querySelector('#empire .em-body').clientWidth + 1);
  check(wide, 'phone: nothing wider than the screen');
  await C.p.screenshot({ path: `${out}/alliances-3-phone.png` });

  await b.close();
  if (errs.length) { console.error('page errors:\n' + errs.join('\n')); process.exitCode = 1; }
  console.log(process.exitCode ? 'empire_alliances: FAILED' : 'empire_alliances: ok');
})();
