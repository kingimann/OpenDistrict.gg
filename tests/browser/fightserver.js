// Browser test of a fight with money on it settled by the game server (server/migrations/108_server_authority.sql,
// gameserver/src/fight.ts): the battle page starts the fight on the API (the stake taken, the fight's facts given back),
// builds the battle from those facts, records the player's moves, and at the end sends them to the game server, which
// replays them with the same code and settles what the replay says. One fight is played to the end by skipping every
// turn (a sure loss: the replay must agree), one is given up. The OkayScript server (BASE, with the pages) and the game
// server (GS, OPENWAR_API=BASE, GAMESERVER_SECRET whose SHA-256 is in DB's settings) must be running.
// Usage: BASE=http://127.0.0.1:19703/ GS=ws://127.0.0.1:19711 DB=openwar_acx_b node tests/browser/fightserver.js <shots>
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
const out = process.argv[2] || '.';
const BASE = process.env.BASE || 'http://127.0.0.1:18080/', GS = process.env.GS || 'ws://127.0.0.1:18311', DB = process.env.DB || 'openwar_test';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
let pass = 0, fail = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const errors = [];
let b = null;
(async () => {
  const name = 'fgt' + (Date.now() % 100000);
  const reg = await (await fetch(BASE + 'api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: name, password: name + '-password-1' }) })).json();
  const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
  PSQL(`UPDATE players SET cash = 3000 WHERE id = ${id}; UPDATE settings SET value = '1' WHERE key = 'fight.server_authoritative'`);
  // (the pages and the game server are both on this machine here: Chromium's local-network checks would ask first)
  b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,PrivateNetworkAccessRespectPreflightResults'] });
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript((t) => localStorage.setItem('openwar.token', t), reg.token);
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  if (process.env.DEBUG) { p.on('console', (m) => console.log('console:', m.text())); p.on('requestfailed', (r) => console.log('failed:', r.url(), r.failure()?.errorText)); p.on('request', (r) => { if (!r.url().startsWith(BASE)) console.log('request:', r.method(), r.url()); }); }
  p.on('dialog', (d) => d.accept().catch(() => {}));   // (leaving a fight with money on it asks first)
  const fightOver = async () => {
    await p.waitForSelector('#bt-over:not([hidden])', { timeout: 240000 });
    await p.waitForFunction(() => /safe|lost|lose/i.test(document.querySelector('#bt-money')?.textContent ?? '') && !/^You lose \$/.test(document.querySelector('#bt-money')?.textContent ?? 'x'), null, { timeout: 30000 }).catch(() => {});
    await p.waitForTimeout(1500);
  };
  // 1. a fight played to the end by skipping every turn
  await p.goto(`${BASE}battle.html?gs=${encodeURIComponent(GS)}&opp=thug&arena=0`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForSelector('.bt [data-act=end]', { timeout: 60000 });
  const f1 = PSQL(`SELECT id || ' ' || status || ' ' || (setup->>'seed' IS NOT NULL) FROM fights WHERE player_id = ${id} ORDER BY id DESC LIMIT 1`);
  console.log('fight on the server:', f1);
  ok(/ open true$/.test(f1), 'the page started a fight on the API, with the server\'s facts (a seed)');
  await p.screenshot({ path: `${out}/fight-1-start.png` });
  for (let i = 0; i < 400; i++) {
    if (await p.isVisible('#bt-over:not([hidden])')) break;
    const btn = await p.$('.bt [data-act=end]:not([disabled])');
    if (btn) await btn.click().catch(() => {});
    await p.waitForTimeout(250);
  }
  await fightOver();
  const page1 = (await p.textContent('#bt-over h2')).trim();
  const db1 = PSQL(`SELECT status || ' ' || coalesce(settled_by, '-') FROM fights WHERE id = ${f1.split(' ')[0]}`);
  console.log('the page says:', page1, '| the database:', db1, '| money line:', (await p.textContent('#bt-money')).trim());
  ok(page1 === 'Defeat' && db1 === 'lost server', 'the replay agrees with the page: lost, settled by the game server');
  await p.screenshot({ path: `${out}/fight-2-lost.png` });
  // 2. a fight given up
  await p.click('.bt [data-over=again]');
  await p.waitForFunction((n) => true, null);
  await p.waitForTimeout(2500);
  await p.waitForSelector('.bt [data-act=end]', { timeout: 60000 });
  const f2 = PSQL(`SELECT id FROM fights WHERE player_id = ${id} ORDER BY id DESC LIMIT 1`);
  await p.click('#bt-surrender'); await p.waitForSelector('#bt-confirm:not([hidden]) [data-c=yes]'); await p.click('#bt-confirm [data-c=yes]');
  await fightOver();
  const db2 = PSQL(`SELECT status || ' ' || coalesce(settled_by, '-') FROM fights WHERE id = ${f2}`);
  console.log('given up:', db2);
  ok(db2 === 'surrendered server', 'a surrender is replayed and settled by the game server');
  // a page's own "won" is refused while fight.server_authoritative is 1
  const r = await p.evaluate(async ([t, f]) => (await fetch('/api/empire/fight', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'end', fight: f, result: 'won' }) })).json(), [reg.token, Number(f2)]);
  ok(/game server|over/.test(String(r.error)), `a page cannot claim a win itself (${r.error})`);
  ok(errors.length === 0, `no page errors ${JSON.stringify(errors)}`);
  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
})().catch((e) => { console.error(e); process.exitCode = 1; }).finally(async () => {
  try { PSQL(`UPDATE settings SET value = '0' WHERE key = 'fight.server_authoritative'`); } catch { /* */ }
  if (b) await b.close().catch(() => {});
});
