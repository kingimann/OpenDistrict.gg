// Browser test of the anti-cheat's page side (server migration 071, client/src/guard.ts). A player reports a friend
// from their profile card; the page tells the server it is driven by a webdriver (weak evidence, never past Flag);
// a suspended player sees why on the sign-in screen and appeals there with their password; an admin sees the appeal,
// the report and the players by risk on the Anti-cheat page and accepts the appeal, which lets the player back in;
// a player who is not an admin has no Anti-cheat page. Screenshots go to the folder given. Fails on any page error.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
const RADIUS = PSQL("SELECT value FROM settings WHERE key = 'start.radius_m'") || '8000';
PSQL("UPDATE settings SET value = '1' WHERE key = 'start.radius_m'");   // no start-city screen
const menu = async (p, t) => {
  if (!(await p.isVisible('#gm'))) await p.$eval('#btn-empire', (e) => e.click());
  await p.$eval(`#gm [data-tab=${t}]`, (e) => e.click());
};
let b = null;
(async () => {
  b = await chromium.launch();
  const errs = [];
  const page = async (opts, name) => {
    const ctx = await b.newContext(opts);
    await ctx.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
    await p.click('#auth-tab-new');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id, token, name };
  };
  const api = (x, path, body) => x.p.evaluate(async ([t, path, body]) => (await fetch(path, { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json(), [x.token, path, body]);
  const n = Date.now() % 100000;
  const A = await page({ viewport: { width: 1280, height: 800 } }, 'mod' + n);
  const C = await page({ ...devices['iPhone 13'] }, 'cheat' + n);
  // the page said it is driven by a webdriver (Playwright's is): weak evidence, at most Flag
  await C.p.waitForTimeout(800);
  console.log('webdriver signal:', PSQL(`SELECT kind || ' ' || detail FROM ac_evidence WHERE player_id = ${C.id}`));
  if (!/Client webdriver/.test(PSQL(`SELECT kind || ' ' || detail FROM ac_evidence WHERE player_id = ${C.id}`))) throw new Error('no webdriver signal');
  // friends, so the report button is on the card
  await api(A, '/api/friends/request', { name: C.name }); await api(C, '/api/friends/accept', { id: A.id });
  await menu(A.p, 'friends'); await A.p.waitForSelector('#social [data-card]', { timeout: 10000 });
  await A.p.click('#social [data-card]'); await A.p.waitForSelector('#social [data-report]');
  await A.p.click('#social [data-report]'); await A.p.waitForSelector('#acreport[open]');
  await A.p.check('#acreport input[value=bot]'); await A.p.fill('#ac-note', 'Clicks every 2 seconds all night.');
  await A.p.screenshot({ path: `${out}/anticheat-1-report.png` });
  await A.p.click('#ac-report-send'); await A.p.waitForFunction(() => !document.getElementById('acreport').open);
  console.log('report:', PSQL(`SELECT reason || ' | ' || note FROM ac_reports WHERE subject_id = ${C.id}`));
  await A.p.click('#gm-close');
  // not an admin yet: no Anti-cheat page
  const seen = await A.p.$eval('#gm [data-tab=guard]', (e) => getComputedStyle(e).display !== 'none');
  console.log('a player sees the Anti-cheat page:', seen);
  if (seen) throw new Error('a player who is not an admin sees the Anti-cheat page');
  // caught: an automatic ban (two server detectors), then trying to sign in
  PSQL(`SELECT ac_record(${C.id}, 'Teleport', 4, 1, 'browser test', NULL) FROM generate_series(1, 6); SELECT ac_record(${C.id}, 'EconomyDelta', 4, 1, 'browser test', NULL)`);
  console.log('ladder:', PSQL(`SELECT action FROM ac_risk WHERE player_id = ${C.id}`), '| ban:', PSQL(`SELECT reason FROM ac_bans WHERE player_id = ${C.id}`));
  await C.p.reload(); await C.p.waitForTimeout(3000); await C.p.screenshot({ path: `${out}/anticheat-kicked-phone.png` });
  if (!(await C.p.isVisible('#auth[open]'))) await C.p.$eval('#btn-signin', (e) => e.click());
  await C.p.waitForSelector('#auth[open]', { timeout: 15000 });
  await C.p.click('#auth-tab-in');
  await C.p.fill('#auth-user', C.name); await C.p.fill('#auth-pass', C.name + '-password-1');
  await C.p.click('#auth-submit');
  await C.p.waitForSelector('#auth-error #ac-appeal-text', { timeout: 15000 });
  console.log('suspended:', (await C.p.textContent('#auth-error')).replace(/\s+/g, ' ').trim());
  await C.p.$eval('#auth-error', (e) => e.scrollIntoView({ block: 'center' })); await C.p.screenshot({ path: `${out}/anticheat-2-suspended-phone.png` });
  await C.p.fill('#ac-appeal-text', 'I was on a train and the map jumped, I did not cheat.');
  await C.p.click('#ac-appeal-send');
  await C.p.waitForSelector('#auth-error .ac-wait', { timeout: 15000 });
  console.log('appealed:', (await C.p.textContent('#auth-error .ac-wait')).trim());
  // the admin's page
  PSQL(`INSERT INTO staff_members (player_id, role) VALUES (${A.id}, 'admin')`);   // (an admin: staff roles, 104)
  await A.p.reload(); await A.p.waitForSelector('#stats:not([hidden])');
  await menu(A.p, 'guard'); await A.p.waitForSelector('#guard:not([hidden]) .ac-admin', { timeout: 10000 });
  console.log('admin page:', (await A.p.$$eval('#guard .ac-sec h3', (l) => l.map((x) => x.textContent + ' ' + x.nextElementSibling.querySelectorAll('li').length))).join(', '));
  await A.p.screenshot({ path: `${out}/anticheat-3-admin.png` });
  await A.p.click(`#guard [data-ac-player="${C.id}"]`); await A.p.waitForSelector('#guard [data-ac-back]');
  console.log('player page:', (await A.p.$$eval('#guard .ac-sec h3', (l) => l.map((x) => x.textContent.trim()))).join(' / '));
  await A.p.screenshot({ path: `${out}/anticheat-4-player.png` });
  await A.p.click('#guard [data-ac-back]'); await A.p.waitForSelector('#guard [data-ac-accept]');
  await A.p.click('#guard [data-ac-accept]'); await A.p.waitForSelector('#ask[open]');
  await A.p.fill('#ask-input', 'Checked the trip: a GPS jump.'); await A.p.click('#ask-ok');
  await A.p.waitForFunction(() => !document.querySelector('#guard [data-ac-accept]'), null, { timeout: 10000 });
  console.log('after accepting:', PSQL(`SELECT status || ' | ' || decision_note FROM ac_appeals WHERE player_id = ${C.id}`), '| banned:', PSQL(`SELECT coalesce(banned_until > now(), false) FROM players WHERE id = ${C.id}`));
  // back in
  await C.p.click('#auth-submit'); await C.p.waitForSelector('#stats:not([hidden])', { timeout: 15000 });
  console.log('signed in again');
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
  if (b) await b.close().catch(() => {});
});
