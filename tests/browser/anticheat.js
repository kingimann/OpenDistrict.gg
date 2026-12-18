// Browser test of the anti-cheat's page side (server migration 071, client/src/guard.ts). A player reports a friend
// from their profile card; the page tells the server it is driven by a webdriver (weak evidence, never past Flag);
// a suspended player sees why on the sign-in screen and appeals there with their password; an admin sees the appeal,
// the report and the players by risk on the Anti-cheat page and accepts the appeal, which lets the player back in;
// a player who is not an admin has no Anti-cheat page. Screenshots go to the folder given. Fails on any page error.
//
// Then the anti-cheat's newer parts (server migrations 108 and 116): the page tells the server its browser (a second
// account made in the same browser shows up as linked by the device); two guest accounts on that browser feeding the
// cheater are an AltFarm; the admin's player page shows the risk this week, the evidence, the linked accounts and the
// money, and freezes the cheater's earnings with a reason from there (one click through the staff system); the review
// queue the system filled is cleared from the overview; and in a live room (a stand-in Realtime relay) a real player
// shows as themselves while a page claiming someone else's account shows as "(unverified)".
// Env: BASE (the API, which also serves the pages; default http://127.0.0.1:18080/), DB (default openwar_test).
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const { useRelay } = require('./netrelay.js');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080/', DB = process.env.DB || 'openwar_test';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 150) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(step); } return v; };
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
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
    // the live rooms through a stand-in relay (config.json), and page files from disk (the API's per-address limit
    // counts them; production serves them from GitHub Pages)
    await useRelay(ctx, name);
    await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/') && !u.href.endsWith('config.json'), (r) => {
      let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
      const file = path.join(CLIENT, f);
      return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
    });
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto(BASE); await p.waitForSelector('#auth[open]');
    await p.click('#auth-tab-new');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id, token, name, ctx };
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

  // ---- 116: the browser, linked accounts, the player page, a freeze from there, the review queue ----
  await C.p.waitForTimeout(1500);
  const dev = PSQL(`SELECT count(*) FROM ac_devices WHERE player_id = ${C.id}`);
  console.log('the cheater\'s browser, as keyed hashes:', dev);
  if (dev !== '2') throw new Error('the page did not tell the server its browser');
  // the system froze their earnings when the risk went past ac.auto_freeze_at (a frozen account takes no gifts either):
  // the admin unfreezes them from their page, with a reason
  await menu(A.p, 'guard'); await A.p.waitForSelector('#guard:not([hidden]) .ac-admin', { timeout: 10000 });
  await A.p.click(`#guard [data-ac-player="${C.id}"]`); await A.p.waitForSelector('#guard [data-ac-back]');
  await A.p.screenshot({ path: `${out}/anticheat-5-autofrozen.png` });
  // the system froze their earnings when the risk went past ac.auto_freeze_at: unfreeze from here, with a reason
  console.log('automatic freeze:', PSQL(`SELECT coalesce(string_agg(reason, '; '), 'none') FROM player_sanctions WHERE player_id = ${C.id} AND kind = 'freeze' AND auto`));
  if (await A.p.$('#guard [data-ac-act="unfreeze"]')) {
    await A.p.click('#guard [data-ac-act="unfreeze"]'); await A.p.waitForSelector('#ask[open]');
    await A.p.fill('#ask-input', 'Looked at it: the ban covers it'); await A.p.click('#ask-ok');
    await A.p.waitForSelector('#guard [data-ac-act="freeze"]', { timeout: 10000 });
    console.log('unfrozen by hand:', PSQL(`SELECT lift_reason FROM player_sanctions WHERE player_id = ${C.id} AND kind = 'freeze' AND lifted_at IS NOT NULL LIMIT 1`));
  }
  await A.p.click('#guard [data-ac-back]');
  // two more accounts made in the cheater's browser (the same random id), guests, each giving them money
  const alts = [];
  for (const k of [1, 2]) {
    const nm = `alt${k}x${n}`;
    const id = await C.p.evaluate(async (nm) => {
      const r = await (await fetch('/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: nm, password: nm + '-password-1' }) })).json();
      const hex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((x) => x.toString(16).padStart(2, '0')).join('');
      const fp = [navigator.userAgent, navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone, `${screen.width}x${screen.height}`, screen.colorDepth, navigator.hardwareConcurrency ?? 0].join('|');
      await fetch('/api/ac/device', { method: 'POST', headers: { Authorization: 'Bearer ' + r.token, 'Content-Type': 'application/json' }, body: JSON.stringify({ d: await hex(localStorage.getItem('ow.device')), f: await hex(fp) }) });
      return (await (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + r.token } })).json()).id;
    }, nm);
    alts.push({ id, name: nm });
    PSQL(`UPDATE players SET is_guest = true WHERE id = ${id}; INSERT INTO party_gives (from_id, to_id, cash) VALUES (${id}, ${C.id}, 900)`);
  }
  // some money over the week for the chart, and the detectors' pass
  PSQL(`INSERT INTO ledger (player_id, amount, balance, kind, created_at) SELECT ${C.id}, 80 + (g * 37) % 400, 0, CASE WHEN g % 3 = 0 THEN 'street_sale' WHEN g % 3 = 1 THEN 'errand' ELSE 'walk_coin' END, now() - make_interval(hours => g * 5) FROM generate_series(1, 30) g;
        INSERT INTO ac_wealth (player_id, at, cash, bank) SELECT ${C.id}, now() - make_interval(hours => g * 8), 400 + g * 30, 1000 - g * 20 FROM generate_series(1, 20) g;
        SELECT ac_tick()`);
  console.log('cheater evidence:', PSQL(`SELECT string_agg(DISTINCT kind, ', ') FROM ac_evidence WHERE player_id = ${C.id}`), '| linked:', PSQL(`SELECT array_to_string(ac_linked(${C.id}, ${alts[0].id}), ',')`));
  if (!/AltFarm/.test(PSQL(`SELECT string_agg(kind, ',') FROM ac_evidence WHERE player_id = ${C.id}`))) throw new Error('no AltFarm evidence');
  // the review queue (the system put the cheater there when the risk crossed ac.auto_flag_at)
  await menu(A.p, 'guard'); await A.p.waitForSelector('#guard:not([hidden]) .ac-admin', { timeout: 10000 });
  const queued = await A.p.$$eval('#guard [data-ac-done]', (l) => l.length);
  console.log('review queue rows:', queued);
  if (!queued) throw new Error('nothing on the review queue');
  await A.p.screenshot({ path: `${out}/anticheat-6-queue.png` });
  // the player page: risk this week, linked accounts, money
  await A.p.click(`#guard [data-ac-player="${C.id}"]`); await A.p.waitForSelector('#guard [data-ac-back]');
  const secs = await A.p.$$eval('#guard .ac-sec h3', (l) => l.map((x) => x.textContent.trim()));
  console.log('player page:', secs.join(' / '));
  for (const want of ['Risk this week', 'Evidence', 'Linked accounts', 'Money this week', 'Sanctions']) if (!secs.some((x) => x.startsWith(want))) throw new Error('no section ' + want);
  const linked = await A.p.$$eval('#guard .ac-sec', (l) => { const s = l.find((x) => x.querySelector('h3')?.textContent === 'Linked accounts'); return s ? [...s.querySelectorAll('li')].map((li) => li.textContent.replace(/\s+/g, ' ').trim()) : []; });
  console.log('linked:', linked.join(' | '));
  if (!linked.some((t) => t.includes(alts[0].name) && t.includes('device'))) throw new Error('the alt is not linked by the device');
  const charts = await A.p.$$eval('#guard svg.ac-chart', (l) => l.length);
  console.log('charts:', charts);
  if (charts < 2) throw new Error('the risk and money charts are missing');
  await A.p.screenshot({ path: `${out}/anticheat-7-player.png` });
  for (const [h, f] of [['Linked accounts', '7b-linked'], ['Money this week', '7c-money']]) {
    await A.p.evaluate((h) => [...document.querySelectorAll('#guard .ac-sec h3')].find((x) => x.textContent === h)?.scrollIntoView({ block: 'start' }), h);
    await A.p.screenshot({ path: `${out}/anticheat-${f}.png` });
  }
  await A.p.evaluate(() => document.querySelector('#guard [data-ac-back]')?.scrollIntoView({ block: 'start' }));
  // freeze their earnings from here, with a reason (the staff system's own action)
  await A.p.click('#guard [data-ac-act="freeze"]'); await A.p.waitForSelector('#ask[open]');
  await A.p.fill('#ask-input', 'Money from two guest accounts on their browser'); await A.p.click('#ask-ok');
  await A.p.waitForFunction(() => document.getElementById('ask').open && document.getElementById('ask-title').textContent === 'How long?', null, { timeout: 20000 })
    .catch(async (e) => { console.log('ask state:', await A.p.evaluate(() => [document.getElementById('ask').open, document.getElementById('ask-title').textContent, document.getElementById('ask-input').value])); await A.p.screenshot({ path: `${out}/anticheat-debug.png` }); throw e; });
  await A.p.fill('#ask-input', '1440'); await A.p.click('#ask-ok');
  await A.p.waitForSelector('#guard .em-tag.warn', { timeout: 10000 });
  await until(async () => (await A.p.textContent('#guard .ac-sec')).includes('earnings frozen'), 8000);
  const frozen = PSQL(`SELECT kind || ' | ' || reason FROM player_sanctions WHERE player_id = ${C.id} AND kind = 'freeze' AND lifted_at IS NULL`);
  console.log('frozen:', frozen, '| staff log:', PSQL(`SELECT action || ' by ' || who FROM staff_log WHERE target = ${C.id} AND action = 'freeze'`));
  if (!frozen.startsWith('freeze')) throw new Error('the freeze did not happen');
  await A.p.screenshot({ path: `${out}/anticheat-8-frozen.png` });
  // review done
  await A.p.click('#guard [data-ac-done]'); await A.p.waitForSelector('#ask[open]');
  await A.p.fill('#ask-input', 'Frozen pending a look at the guests'); await A.p.click('#ask-ok');
  await until(() => PSQL(`SELECT count(*) FROM ac_review WHERE player_id = ${C.id} AND status = 'open'`) === '0', 8000);
  console.log('review closed:', PSQL(`SELECT status || ' | ' || note FROM ac_review WHERE player_id = ${C.id} ORDER BY id DESC LIMIT 1`));

  // ---- 108: who is who in a live room ----
  const join = (x, id, name) => x.p.evaluate(async ([id, name]) => {
    const R = await import('/dist/room.js');
    R.setRoomConfig({ url: 'ws://relay.test/socket', key: 'test' });
    window.__acRoom = new R.Room('acx-room', { id, name });
    await window.__acRoom.present(4000);
  }, [id, name]);
  await join(A, `p${A.id}`, A.name);
  await join(C, `p${C.id}`, C.name);
  // an impostor: signed in as someone else, announcing itself as the first alt
  const M = await page({ viewport: { width: 1280, height: 800 } }, 'mal' + n);
  await join(M, `p${alts[0].id}`, alts[0].name);
  const inRoom = await until(async () => {
    const m = await A.p.evaluate(() => [...window.__acRoom.members.values()].map((x) => ({ id: x.id, name: x.name, v: x.verified === true ? 'yes' : x.unverified === true ? 'no' : '?' })));
    return m.length >= 2 && m.every((x) => x.v !== '?') ? m : null;
  }, 15000);
  console.log("the admin sees in the room:", JSON.stringify(inRoom));
  const real = inRoom && inRoom.find((x) => x.id === `p${C.id}`), fake = inRoom && inRoom.find((x) => x.id === `p${alts[0].id}`);
  if (!real || real.v !== 'yes' || real.name !== C.name) throw new Error('a real player is not shown as verified');
  if (!fake || fake.v !== 'no' || !fake.name.endsWith('(unverified)')) throw new Error('an impostor is not shown as unverified');
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exitCode = 1; }).finally(async () => {
  PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
  if (b) await b.close().catch(() => {});
});
