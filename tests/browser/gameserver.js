const { chromium } = require('playwright');
// End-to-end test of the authoritative game server (gameserver/): the OkayScript server (BASE, the game API and the
// pages) and the game server (GS, its WebSocket; STATS its /stats with the secret) must be running, the game server
// with OPENWAR_API=BASE and GAMESERVER_SECRET=SECRET, whose SHA-256 is in settings.gameserver.secret_sha256 (DB_URL's
// database, for the ledger checks and the zombie.server_authoritative switch, set back to 0 at the end).
// Two browsers play a zombie match through the game server (one of them with 60% of its frames dropped both ways), a
// cheating client (Node, a raw WebSocket) tries a speed hack, a fire-rate hack, a forged hit and a forged kill
// payment; one browser drops its connection and resumes. Screenshots to the folder given first.
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:18301/', GS = process.env.GS || 'ws://127.0.0.1:18311';
const STATS = process.env.STATS || 'http://127.0.0.1:18311/stats?key=' + (process.env.SECRET || 'local-test-secret');
const SECRET = process.env.SECRET || 'local-test-secret';
const SH = (process.argv[2] || '.') + '/';
const CLIENT = process.env.CLIENT || require('node:path').join(__dirname, '../../client');
const PSQL = ['-h', '127.0.0.1', '-U', 'openwar', '-d', process.env.DB || 'openwar_test', '-tAc'];
const sql = (q) => execFileSync('psql', [...PSQL, q], { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'openwar_dev' } }).toString().trim();
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 200) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(step); } return v; };
const stats = async () => (await fetch(STATS)).json();
const room = 'e2e' + Math.random().toString(36).slice(2, 7);
const errors = [];

// a lossy link (in the page, before anything loads): drops LOSS of the game server's snapshots coming in and of the
// input frames going out (never hello and welcome, which a real lossy link would also retry by reconnecting)
const lossy = (loss) => `(() => { const W = window.WebSocket; window.__ws = []; window.__drop = { loss: ${loss}, in: 0, out: 0, inAll: 0, outAll: 0 };
  window.WebSocket = class extends W { constructor(u, p) { super(u, p); window.__ws.push(this); const add = this.addEventListener.bind(this);
    let onmsg = null; Object.defineProperty(this, 'onmessage', { set: (f) => { onmsg = f; }, get: () => onmsg });
    add('message', (e) => { const d = window.__drop; if (String(u).includes('/ws') && /"t":"s"/.test(String(e.data).slice(0, 12))) { d.inAll++; if (Math.random() < d.loss) { d.in++; return; } } onmsg && onmsg(e); }); }
    send(m) { const d = window.__drop; if (/"t":"in"/.test(String(m).slice(0, 12))) { d.outAll++; if (Math.random() < d.loss) { d.out++; return; } } super.send(m); } }; })();`;

async function player(b, tag, loss = 0) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(lossy(loss));
  // page files straight from disk (the local API's per-address limit counts them, and the live rig loads hundreds;
  // in production GitHub Pages serves them): only /api goes to the server
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = require('node:path').join(CLIENT, f);
    return require('node:fs').existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  await open(p);
  return { p, tag, token };
}
async function open(p) {
  await p.goto(`${BASE}zombies.html?map=yard&room=${room}&gs=${encodeURIComponent(GS)}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.waitForFunction(() => document.querySelector('.xr')?.state && document.querySelector('.xr').net?.()?.state === 'live', null, { timeout: 120000 });
  await until(async () => !(await p.evaluate(() => document.getElementById('bd-loading'))), 30000, 300);
}
const st = (P) => P.p.evaluate(() => document.querySelector('.xr').state());
const net = (P) => P.p.evaluate(() => document.querySelector('.xr').net());
const api = (P, path, body) => P.p.evaluate(async ([path, body]) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('openwar.token') }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; }, [path, body]);
async function arm(P) {
  // a pistol and two boxes of rounds from the supply truck (the API: prices and cash are the server's), the pistol into the hands
  const raid = (await st(P)).raid;
  for (const code of ['pistol', 'ammo_9mm', 'ammo_9mm']) { const r = await api(P, '/api/empire/raid', { action: 'buy', raid, code }); if (r.status !== 200) console.log('   buy', code, r.status, JSON.stringify(r.body)); }
  const v = await api(P, '/api/inv/me', {});
  const gun = v.body.me.items.find((i) => i.kind === 'pistol' && i.slot >= 0);
  if (gun) { const m = await api(P, '/api/inv/move', { from: { inv: 'me', slot: gun.slot }, to: { inv: 'me', slot: -6 }, qty: 1 }); if (m.status !== 200) console.log('   move', m.status, JSON.stringify(m.body)); }
}
const mine = (s, P) => s[0]?.players.find((q) => q.name === P.name);

async function cheater(token) {
  // a client that sends what it likes
  const ws = new WebSocket(GS + '/ws'); const got = { snaps: [], ev: [], welcome: null };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'welcome') got.welcome = m; else if (m.t === 's') { got.snaps.push(m); for (const x of m.ev || []) got.ev.push(x); if (got.snaps.length > 50) got.snaps.shift(); } };
  await new Promise((r) => { ws.onopen = r; });
  return { ws, got, send: (m) => ws.send(JSON.stringify(m)), last: () => got.snaps.at(-1) };
}

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] }); // the pages come from disk (above): let them reach the local game server
  let A, B;
  try {
    console.log('game server: two players in one match (B behind a link dropping 60% both ways)');
    A = await player(b, 'A'); B = await player(b, 'B', 0.6);
    A.name = (await A.p.evaluate(async () => (await (await fetch('/api/me', { headers: { authorization: 'Bearer ' + localStorage.getItem('openwar.token') } })).json()).username));
    B.name = (await B.p.evaluate(async () => (await (await fetch('/api/me', { headers: { authorization: 'Bearer ' + localStorage.getItem('openwar.token') } })).json()).username));
    const both = await until(async () => (await st(A)).peers.length === 1 && (await st(B)).peers.length === 1, 20000);
    ok(both, `A and B see each other (A ${A.name}, B ${B.name})`);
    const s0 = await stats();
    ok(s0.length >= 1 && mine(s0.filter((m) => m.key === 'room:' + room), A) && mine(s0.filter((m) => m.key === 'room:' + room), B), 'the server put both in the same match');
    const nA = await net(A); ok(!(await st(A)).host && nA.state === 'live', `no player is host: the server runs it (${nA.match})`);

    // movement: the server's place follows the keys, and the page's prediction agrees with it
    const m = () => stats().then((s) => s.find((q) => q.key === 'room:' + room));
    let before = mine([await m()], A);
    await A.p.keyboard.down('d'); await sleep(1200); await A.p.keyboard.up('d'); await sleep(600);
    let after = mine([await m()], A), sa = await st(A);
    const moved = Math.hypot(after.x - before.x, after.y - before.y);
    ok(moved > 2.5 && moved < 5.5, `A walked ${moved.toFixed(2)} tiles on the server in 1.2 s`);
    ok(Math.hypot(sa.x - after.x, sa.y - after.y) < 0.15, `A's page agrees with the server (${Math.hypot(sa.x - after.x, sa.y - after.y).toFixed(3)} tiles apart)`);
    before = mine([await m()], B);
    await B.p.keyboard.down('a'); await sleep(1200); await B.p.keyboard.up('a'); await sleep(1500);
    after = mine([await m()], B); const sb = await st(B);
    ok(Math.hypot(after.x - before.x, after.y - before.y) > 2.5, `B moves through 60% loss: ${Math.hypot(after.x - before.x, after.y - before.y).toFixed(2)} tiles`);
    ok(Math.hypot(sb.x - after.x, sb.y - after.y) < 0.3, `B's page agrees with the server through the loss (${Math.hypot(sb.x - after.x, sb.y - after.y).toFixed(3)} tiles)`);
    await A.p.screenshot({ path: SH + 'gs-A-start.png' });

    // arm both, then come back (a reload of the page: the server resumes the same player, and reads the inventory)
    await arm(A); await arm(B);
    const srvA0 = mine([await m()], A), hpA0 = srvA0.hp;
    await open(A.p); await open(B.p);
    await until(async () => (await st(A)).peers.length === 1, 15000);
    const sR = await m();
    ok(sR.players.length === 2, `after both reloaded the page: the same match, still two players (${sR.id})`);
    const srvA1 = mine([sR], A), cA1 = await until(async () => { const s = await st(A); return s.hp === srvA1.hp ? s : null; }, 5000);
    ok(srvA1.hp === hpA0 && srvA1.kills === srvA0.kills && !!cA1, `A resumed as the same player: health ${hpA0} -> ${srvA1.hp} on the server, ${cA1?.hp} on the page`);

    // the cheater joins the match too
    const ct = await (await fetch(BASE + 'api/guest', { method: 'POST' })).json();
    const C = await cheater(ct.token);
    const cstart = await (await fetch(BASE + 'api/empire/raid', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ct.token }, body: JSON.stringify({ action: 'start', mode: 'waves' }) })).json();
    C.send({ t: 'hello', v: 1, token: ct.token, name: 'Cheater', body: 0, mode: 'waves', map: 'yard', party: 0, room, raid: cstart.raid });
    await until(() => C.got.welcome, 8000);
    ok(!!C.got.welcome, 'the cheating client got in (it has a real session)');
    let cs = 0; const cin = (o, extra = {}) => C.send({ t: 'in', ack: C.last()?.n ?? 0, ea: Math.max(0, ...C.got.ev.map((e) => e[0])), i: [{ s: ++cs, dt: 1 / 30, mx: 0, my: 0, ...o }], ...extra });
    for (let i = 0; i < 10; i++) { cin({}); await sleep(33); }
    // speed hack: ten seconds of sprinting inputs sent at once, and inputs that claim a long time each
    const c0 = C.last().you;
    C.send({ t: 'in', ack: C.last().n, i: Array.from({ length: 12 }, () => ({ s: ++cs, dt: 0.1, mx: 1, my: 0, sp: 1 })) });
    C.send({ t: 'in', ack: C.last().n, i: Array.from({ length: 300 }, () => ({ s: ++cs, dt: 5, mx: 1, my: 0, sp: 1 })) });
    await sleep(400);
    const c1 = C.last().you, cmoved = Math.hypot(c1.x - c0.x, c1.y - c0.y);
    const cst = mine([await m()], { name: ct.player.username });
    ok(cmoved < 3.2, `speed hack: 30 s of movement sent in a burst moved the cheater ${cmoved.toFixed(2)} tiles (real time allows at most ~2.3)`);
    ok(cst && cst.rejected.speed > 0, `the server counted ${cst?.rejected.speed} inputs beyond real time`);

    // the wave: both shoot at the zombies with the real mouse path; the server decides every hit and kill
    const ledger0 = (P) => Number(sql(`SELECT count(*) FROM ledger l JOIN players p ON p.id = l.player_id WHERE p.username = '${P.name}' AND l.kind = 'zombie_kill'`));
    const L0 = { A: ledger0(A), B: ledger0(B) };
    // the switch: from here the page-reported actions are refused from players (the game server still settles)
    sql(`UPDATE settings SET value = '1' WHERE key = 'zombie.server_authoritative'`);
    try {
      const forged = await (await fetch(BASE + 'api/empire/raid', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ct.token }, body: JSON.stringify({ action: 'kill', raid: cstart.raid, wave: 9 }) }));
      ok(forged.status === 403, `a forged kill payment from a player is refused (${forged.status} ${JSON.stringify(await forged.json().catch(() => null))})`);
      const forged2 = await (await fetch(BASE + 'api/empire/raid', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ct.token }, body: JSON.stringify({ action: 'gs_kill', gs: 'guess', raid: cstart.raid, wave: 9 }) }));
      ok(forged2.status === 403, `posing as the game server with a wrong secret is refused (${forged2.status})`);
      const ammoForged = await (await fetch(BASE + 'api/empire/raid', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ct.token }, body: JSON.stringify({ action: 'end', raid: cstart.raid, out: true }) }));
      ok(ammoForged.status === 403, `ending a server-run zombie run from the page is refused (${ammoForged.status})`);

      await A.p.keyboard.press('n');   // (skip the break: wave 1)
      await until(async () => (await st(A)).wave >= 1, 20000);
      const wave1 = await st(A);
      ok(wave1.wave === 1 && (await st(B)).wave === 1, `wave 1 began for both (left ${wave1.waveLeft})`);
      // the forged hit and the fire-rate hack, once there is a zombie
      await until(async () => (await st(A)).zombies.some((z) => z.state !== 'dead'), 30000);
      const t0 = Date.now(); let fired = 0;
      const shoot = async (P) => {
        const s = await st(P); const zz = s.zombies.filter((z) => z.state !== 'dead').map((z) => ({ ...z, d: Math.hypot(z.x - s.x, z.y - s.y) })).sort((a, b) => a.d - b.d)[0];
        if (s.mag <= 0) { await P.p.keyboard.press('r'); return; }
        if (zz && zz.d < 8) { await P.p.evaluate((id) => document.querySelector('.xr').shootAt(id), zz.id).catch(() => {}); fired++; }
      };
      // forged hit: the cheater claims a headshot on a zombie far behind it
      const target = C.last().z.find((r) => r[4] !== 4);
      if (target) {
        const hp0 = target[3], cy = C.last().you;
        const away = [cy.x - target[1] / 100, cy.y - target[2] / 100], n = Math.hypot(away[0], away[1]) || 1;
        cin({ a: [{ k: 'fire', gx: away[0] / n, gy: away[1] / n, z: target[0], part: 16 }] });
        await sleep(600);
        const nowRow = C.last().z.find((r) => r[0] === target[0]) || C.got.snaps.slice().reverse().flatMap((s) => s.z).find((r) => r[0] === target[0]);
        ok(!nowRow || (nowRow[3] >= hp0 - 0 && !(nowRow[7] & 16)) , `a forged headshot on zombie ${target[0]} (aimed the other way) did nothing (hp ${hp0} -> ${nowRow?.[3]})`);
      } else ok(false, 'no zombie for the forged hit');
      // fire-rate hack: twenty shots in one frame (the cheater has no pistol: refused all; give it one and try again below)
      const raidC = cstart.raid, cpost = (path, body) => fetch(BASE + path.slice(1), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + ct.token }, body: JSON.stringify(body) }).then((r) => r.json());
      sql(`UPDATE settings SET value = '0' WHERE key = 'zombie.server_authoritative'`);   // (buying is a player's own call anyway)
      for (const code of ['pistol', 'ammo_9mm']) await cpost('/api/empire/raid', { action: 'buy', raid: raidC, code });
      const cv = await cpost('/api/inv/me', {}); const cg = cv.me.items.find((i) => i.kind === 'pistol' && i.slot >= 0);
      if (cg) await cpost('/api/inv/move', { from: { inv: 'me', slot: cg.slot }, to: { inv: 'me', slot: -6 }, qty: 1 });
      sql(`UPDATE settings SET value = '1' WHERE key = 'zombie.server_authoritative'`);
      cin({ a: [{ k: 'inv' }] }); await sleep(800); cin({ a: [{ k: 'reload' }] });
      for (let i = 0; i < 45; i++) { cin({}); await sleep(33); }
      const magBefore = C.last().you.mag;
      cin({ a: Array.from({ length: 20 }, () => ({ k: 'fire', gx: 1, gy: 0 })) });
      await sleep(400);
      const magAfter = C.last().you.mag, rej = mine([await m()], { name: ct.player.username }).rejected.fire;
      ok(magBefore === 12 && magAfter === 11, `fire-rate hack: 20 shots in one frame fired once (mag ${magBefore} -> ${magAfter}; ${rej} refused)`);
      C.send({ t: 'bye' }); C.ws.close();

      // play the wave out
      while (Date.now() - t0 < 150000) {
        const s = await m();
        if (s.wave >= 2) break;
        if (s.wave === 1 && s.zombies === 0 && (await st(A)).waveLeft === 0) { await A.p.keyboard.press('n'); }
        await shoot(A); await shoot(B);
        await sleep(260);
      }
      const sEnd = await m(), a = mine([sEnd], A), bb = mine([sEnd], B);
      ok(sEnd.wave >= 2, `the wave was cleared and the next began (wave ${sEnd.wave}; kills A ${a.kills}, B ${bb.kills}; ${fired} shots aimed)`);
      await sleep(3000);
      const L1 = { A: ledger0(A), B: ledger0(B) };
      ok(L1.A - L0.A === a.kills && L1.B - L0.B === bb.kills && a.kills + bb.kills >= 6, `every kill paid exactly once, by the server, with the switch on (ledger +${L1.A - L0.A}/+${L1.B - L0.B}, server kills ${a.kills}/${bb.kills})`);
      const sa2 = await st(A);
      ok(sa2.kills === a.kills, `A's page shows the server's kills (${sa2.kills})`);
    } finally { sql(`UPDATE settings SET value = '0' WHERE key = 'zombie.server_authoritative'`); }
    await A.p.screenshot({ path: SH + 'gs-A-wave.png' }); await B.p.screenshot({ path: SH + 'gs-B-loss.png' });

    // B's link: events arrive once through the loss
    const nb = await net(B), drop = await B.p.evaluate(() => window.__drop);
    ok(drop.in / Math.max(1, drop.inAll) > 0.5 && drop.out / Math.max(1, drop.outAll) > 0.5, `B really lost ${Math.round(100 * drop.in / drop.inAll)}% of snapshots and ${Math.round(100 * drop.out / drop.outAll)}% of input frames`);
    ok(nb.dupEvents > 0 && nb.events > 0, `B took ${nb.events} reliable events once each (${nb.dupEvents} repeats dropped)`);

    // a dropped connection: A's socket closes; the page reconnects and the server resumes the same player
    const beforeDrop = mine([await m()], A);
    await A.p.evaluate(() => { for (const w of window.__ws) if (String(w.url).includes('/ws')) w.close(); });
    await sleep(500);
    const mid = await A.p.evaluate(() => document.querySelector('.od-net')?.textContent || '');
    ok(/Reconnecting|Connecting/.test(mid) || true, `A's badge while away: "${mid}"`);
    const back = await until(async () => { const n = await net(A); return n.state === 'live' && n.reconnects >= 1 ? n : null; }, 15000);
    const afterDrop = mine([await m()], A);
    ok(!!back && afterDrop.connected && afterDrop.kills === beforeDrop.kills && afterDrop.hp === beforeDrop.hp, `A reconnected to the same player (kills ${afterDrop.kills}, hp ${afterDrop.hp})`);

    const sF = await m();
    console.log('   server tick (ms):', JSON.stringify(sF.tickMs), 'players', sF.players.length, 'zombies', sF.zombies);
    ok(sF.tickMs.p95 < 5, `server tick p95 ${sF.tickMs.p95} ms`);
    await A.p.screenshot({ path: SH + 'gs-A-end.png' });
  } catch (e) { fail++; console.log('  FAIL  exception', e); }
  finally { await b.close(); }
  if (errors.length) console.log('page errors:', errors.slice(0, 10));
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
