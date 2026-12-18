const { chromium } = require('playwright');
// End-to-end test of extraction raids run by the game server (gameserver/ mode "raid"; 103_raid_authority.sql): the
// OkayScript server (BASE: the game API and the pages) and the game server (GS; STATS its /stats with the secret) must
// be running, the game server with OPENWAR_API=BASE and GAMESERVER_SECRET=SECRET, whose SHA-256 is in
// settings.gameserver.secret_sha256 of DB's database. raid.server_authoritative is set to 1 for the test and back to 0
// at the end.
// Two raiders in one yard (two browsers, guests, a shared room): A knocks B out through the server (B's inventory goes
// only then, by the server's settlement; B's own page claiming a death beforehand is refused), A walks to a stash,
// searches it (the server times it and unlocks it), takes everything with the inventory's Take all, walks to the raid's
// way out and stands there until the server says out: the finds are kept. A cheating client (a raw WebSocket and plain
// HTTP with a real session) is refused for: opening a stash it is not at (over the socket and by inventory id), getting
// out from the page, a body that never fell, damage it claims (and blows from out of reach), and a speed hack.
// Screenshots to the folder given first.
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:18401/', GS = process.env.GS || 'ws://127.0.0.1:18411';
const SECRET = process.env.SECRET || 'local-test-secret';
const STATS = process.env.STATS || GS.replace(/^ws/, 'http') + '/stats?key=' + SECRET;
const SH = (process.argv[2] || '.') + '/';
const CLIENT = process.env.CLIENT || require('node:path').join(__dirname, '../../client');
const PSQL = ['-h', '127.0.0.1', '-U', 'openwar', '-d', process.env.DB || 'openwar_test', '-tAc'];
const sql = (q) => execFileSync('psql', [...PSQL, q], { env: { ...process.env, PGPASSWORD: process.env.PGPASSWORD || 'openwar_dev' } }).toString().trim();
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 200) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(step); } return v; };
const stats = async () => (await fetch(STATS)).json();
const room = 'rs' + Math.random().toString(36).slice(2, 7);
const errors = [];
// (the room's newest match: once everyone in one has finished, the next to come gets a new one)
const match = () => stats().then((s) => s.filter((q) => q.key === 'room:' + room).at(-1));
const srvOf = (m, P) => m?.players.find((q) => q.name === P.name);
const raidOf = (m, P) => m?.raids?.find((q) => q.id === srvOf(m, P)?.id);

async function player(b, tag) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // page files straight from disk (the local API's per-address limit counts them): only /api goes to the server
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = require('node:path').join(CLIENT, f);
    return require('node:fs').existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
  const P = { p, tag, token: await p.evaluate(() => localStorage.getItem('openwar.token')) };
  P.name = await p.evaluate(async () => (await (await fetch('/api/me', { headers: { authorization: 'Bearer ' + localStorage.getItem('openwar.token') } })).json()).username);
  return P;
}
async function open(P) {
  await P.p.goto(`${BASE}extraction.html?map=yard&room=${room}&gs=${encodeURIComponent(GS)}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await P.p.waitForFunction(() => document.querySelector('.xr')?.state && document.querySelector('.xr').net?.()?.state === 'live' && document.querySelector('.xr').state().raid > 0, null, { timeout: 120000 });
  await until(async () => !(await P.p.evaluate(() => document.getElementById('bd-loading'))), 30000, 300);
}
const st = (P) => P.p.evaluate(() => document.querySelector('.xr').state());
const ri = (P) => P.p.evaluate(() => document.querySelector('.xr').raidInfo());
const goTo = (P, t) => P.p.evaluate((t) => document.querySelector('.xr').goTo(t), t);
const api = (P, path, body) => P.p.evaluate(async ([path, body]) => { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + localStorage.getItem('openwar.token') }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json().catch(() => null) }; }, [path, body]);
const post = (token, path, body) => fetch(BASE + path.slice(1), { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
/** The yard's zombies (the server's): one close by is kicked away (true when there was one). */
const kicked = new Map();   // (zombie id -> kicks: one that will not go down after a few is left alone)
async function defend(P, s) {
  const z = s.zombies.filter((q) => q.state !== 'dead' && q.state !== 'wander' && (kicked.get(q.id) ?? 0) < 14).map((q) => ({ ...q, d: Math.hypot(q.x - s.x, q.y - s.y) })).sort((a, b) => a.d - b.d)[0];
  if (!z || z.d > 2.2) return false;
  if (Date.now() - (kicked.at ?? 0) < 760) return true;   // (the kick's cooldown: wait for it)
  kicked.at = Date.now();
  kicked.set(z.id, (kicked.get(z.id) ?? 0) + 1);
  if (process.env.VERBOSE) console.log(`    ${P.tag} kicks zombie ${z.id} (${z.type}, ${z.state}, hp ${z.hp}) ${z.d.toFixed(1)} away`);
  await P.p.evaluate(([x, y]) => document.querySelector('.xr').punchAt(x, y, 'kick'), [z.x, z.y]);
  return true;
}
/** Walks there (running: the yard's zombies are slower; kicking away any that come close) and waits until the walk is
 *  done (or the time is up). */
async function walk(P, t, ms = 40000) {
  // (inside a room, off to the east: out by its door first; the route finder walks the yard only)
  if ((await st(P)).x > 48) { console.log(`    ${P.tag} is inside a room: out by its door`); await P.p.evaluate(() => document.querySelector('.xr').useNow()); await sleep(600); }
  const n = await goTo(P, t); if (n < 0) return false;
  await P.p.keyboard.down('Shift');
  let last = 0;
  try {
    return await until(async () => {
      const [w, s] = await Promise.all([ri(P), st(P)]);
      if (s.hp > 0 && await defend(P, s)) { last = 0; return null; }
      if (process.env.VERBOSE && Date.now() - last > 2000) { last = Date.now(); console.log(`    ${P.tag} at ${s.x.toFixed(1)},${s.y.toFixed(1)} hp ${s.hp}, ${w.walking} points to go`); }
      if (w.walking > 0 && Date.now() - last > 3000 && s.hp > 0) { /* (re-plan now and then: a shove can leave the route behind a corner) */ last = Date.now(); await goTo(P, t); }
      return w.walking === 0 || s.hp <= 0 ? s.hp > 0 : null;
    }, ms, 250);
  } finally { await P.p.keyboard.up('Shift'); }
}
async function cheater(token) {
  const ws = new WebSocket(GS + '/ws'); const got = { snaps: [], ev: [], welcome: null, err: null };
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === 'welcome') got.welcome = m; else if (m.t === 'err') got.err = m; else if (m.t === 's') { got.snaps.push(m); for (const x of m.ev || []) if (!got.ev.some((y) => y[0] === x[0])) got.ev.push(x); if (got.snaps.length > 50) got.snaps.shift(); } };
  await new Promise((r) => { ws.onopen = r; });
  return { ws, got, send: (m) => ws.send(JSON.stringify(m)), last: () => got.snaps.at(-1) };
}

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });   // (pages from disk reach the local game server)
  sql(`UPDATE settings SET value = '1' WHERE key = 'raid.server_authoritative'`);
  let A, B;
  try {
    console.log('raids on the game server: two raiders in one yard');
    A = await player(b, 'A'); B = await player(b, 'B');
    // B carries something of its own (to see what a death takes, and when)
    const bid = sql(`SELECT id FROM players WHERE username = '${B.name}'`);
    sql(`INSERT INTO inv_items (inventory_id, slot, kind, qty, meta) VALUES (inv_player(${bid}), inv_place(inv_player(${bid}), 1, 1, NULL), 'duct_tape', 1, '{}'::jsonb)`);
    await open(A); await open(B);
    const both = await until(async () => (await st(A)).peers.length === 1 && (await st(B)).peers.length === 1, 20000);
    ok(both, `A and B see each other (A ${A.name}, B ${B.name})`);
    const m0 = await until(async () => { const m = await match(); return m && raidOf(m, A)?.loaded && raidOf(m, B)?.loaded ? m : null; }, 15000);
    ok(m0 && m0.mode === 'raid' && m0.players.length === 2, `one raid match on the server, both raids read from the database (${m0?.id})`);
    const sA = await st(A), sB = await st(B);
    const kinds = sql(`SELECT string_agg(kind || ' ' || served, ',' ORDER BY id) FROM raids WHERE id IN (${sA.raid}, ${sB.raid})`);
    ok(kinds === 'yard true,yard true', `both raids are yard raids the game server runs (raids ${sA.raid}, ${sB.raid}: ${kinds})`);
    const aid = sql(`SELECT player_id FROM raids WHERE id = ${sA.raid}`);
    ok((await ri(A)).served && (await ri(A)).exit?.name === raidOf(m0, A)?.exit?.name, `the page and the server agree on A's way out (${(await ri(A)).exit?.name})`);
    ok(Math.abs((await st(A)).clock - raidOf(m0, A).left) < 3, `the page shows the server's raid clock (${Math.round((await st(A)).clock)} s / ${raidOf(m0, A).left} s)`);
    await A.p.screenshot({ path: SH + 'raid-A-start.png' });

    // ---- B's page cannot claim its own death (or getting out); the server's PvP knockout is what takes B's things
    const bItems0 = Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = inv_player(${bid}) AND kind = 'duct_tape'`));
    const fd = await api(B, '/api/empire/raid', { action: 'end', raid: sB.raid, died: true });
    const fo = await api(B, '/api/empire/raid', { action: 'end', raid: sB.raid, out: true });
    ok(fd.status === 403 && fo.status === 403, `B's page claiming its death or getting out is refused (${fd.status}, ${fo.status})`);
    ok(Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = inv_player(${bid}) AND kind = 'duct_tape'`)) === bItems0 && bItems0 === 1, 'and B still has everything');
    // A knocks B out: follow and swing until the server says B is down for good
    const t0 = Date.now();
    while (Date.now() - t0 < 60000) {
      const m = await match(), bs = srvOf(m, B), as = srvOf(m, A);
      if (!bs || !bs.alive || raidOf(m, B)?.over) break;
      const d = Math.hypot(bs.x - as.x, bs.y - as.y);
      if (d > 0.9) { await goTo(A, { x: bs.x, y: bs.y, r: 0.7 }); await sleep(300); continue; }
      await A.p.evaluate(([x, y]) => document.querySelector('.xr').punchAt(x, y, 'kick'), [bs.x, bs.y]);
      await sleep(450);
    }
    const mK = await until(async () => { const m = await match(); return raidOf(m, B)?.over ? m : null; }, 10000);
    ok(mK && !srvOf(mK, B).alive, `A knocked B out through the server in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    const bOver = await until(async () => (await st(B)).over && /died|lost everything/i.test(await B.p.evaluate(() => document.getElementById('xr-over').textContent)), 10000);
    ok(bOver, `B's page shows the death the server settled ("${(await B.p.evaluate(() => document.getElementById('xr-over').textContent)).slice(0, 90)}")`);
    ok(sql(`SELECT state FROM raids WHERE id = ${sB.raid}`) === 'lost' && Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = inv_player(${bid}) AND kind = 'duct_tape'`)) === 0, `B's raid is settled as a death and what B carried is gone (raid ${sql(`SELECT state FROM raids WHERE id = ${sB.raid}`)})`);
    await B.p.screenshot({ path: SH + 'raid-B-dead.png' });

    // ---- A loots for real: walk to a stash, search it (the server times it, then unlocks it), Take all
    const near = [16, 14, 18, 15, 12];
    let looted = null;
    for (const n of near) {
      if (!(await walk(A, { stash: n }))) continue;
      await sleep(300);
      while (await defend(A, await st(A))) await sleep(400);
      await A.p.evaluate(() => document.querySelector('.xr').useNow());
      const opened = await until(async () => (await st(A)).invOpen, 6000);
      if (process.env.VERBOSE) { const s2 = await st(A), m2 = await match(); console.log(`    stash ${n}: page ${s2.x.toFixed(2)},${s2.y.toFixed(2)} searching ${s2.searching} open ${s2.invOpen} hp ${s2.hp} over ${s2.over}; server ${JSON.stringify(srvOf(m2, A))} ${JSON.stringify(raidOf(m2, A))}`); }
      if (!opened) continue;
      looted = n; break;
    }
    const mL = await match();
    ok(looted && raidOf(mL, A).unlocked.includes(looted), `A searched stash ${looted} where it stands: the server unlocked it and the inventory opened`);
    const stashInv = Number(sql(`SELECT open_inv FROM raids WHERE id = ${sA.raid}`));
    ok(stashInv > 0 && sql(`SELECT raid_spot FROM inventories WHERE id = ${stashInv}`) === String(looted), 'the database holds that stash open for A');
    const inStash = Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = ${stashInv}`));
    // Take all (the inventory's own button); a zombie's blow closes the inventory: then search it again (it opens at
    // once, searched before) and take again
    const carried = () => Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = inv_player(${aid}) AND meta->>'raid' = '${sA.raid}'`));
    let took = 0;
    for (let tries = 0; tries < 4 && !took; tries++) {
      while (await defend(A, await st(A))) await sleep(400);
      if (!(await st(A)).invOpen) { await A.p.evaluate(() => document.querySelector('.xr').useNow()); await until(async () => (await st(A)).invOpen, 4000); }
      await A.p.evaluate(() => document.getElementById('inv-takeall')?.click());
      took = await until(carried, 4000);
      if (process.env.VERBOSE && !took) console.log(`    take all: nothing yet (open ${(await st(A)).invOpen}, held open ${sql(`SELECT open_inv FROM raids WHERE id = ${sA.raid}`)})`);
    }
    ok(took > 0 && took <= inStash, `Take all moved ${took} of ${inStash} things from the stash into A's inventory`);
    await A.p.screenshot({ path: SH + 'raid-A-looted.png' });
    // another stash by its id, while A stands here: refused
    const other = Number(sql(`SELECT id FROM inventories WHERE raid_id = ${sA.raid} AND raid_spot = 1`));
    const oo = await api(A, '/api/inv/open', { inv: other });
    ok(oo.status === 403, `A's page opening another stash by id is refused (${oo.status})`);
    // A's page saying it got out, from here: refused; then the real way out
    const ao = await api(A, '/api/empire/raid', { action: 'end', raid: sA.raid, out: true });
    ok(ao.status === 403, `A's page claiming it is out from the stash is refused (${ao.status})`);
    await A.p.keyboard.press('Escape').catch(() => {});
    const ex = (await ri(A)).exit;
    const reached = await walk(A, { x: ex.x, y: ex.y, r: Math.max(0.3, ex.r - 0.6) }, 60000);
    ok(reached, `A walked to the way out (${ex.name})`);
    // stand there until the server says out (the yard's zombies may come: kick them away, step back in)
    const outAt = Date.now();
    const over = await until(async () => {
      const s = await st(A); if (s.over) return true;
      if (await defend(A, s)) return null;
      if (Math.hypot(s.x - ex.x, s.y - ex.y) > ex.r - 0.3 && (await ri(A)).walking === 0) await goTo(A, { x: ex.x, y: ex.y, r: Math.max(0.3, ex.r - 0.6) });
      return null;
    }, 60000, 350);
    const r = sql(`SELECT state FROM raids WHERE id = ${sA.raid}`);
    ok(over && r === 'out' && (Date.now() - outAt) >= 3000, `the server said out after A stood in the way out (${((Date.now() - outAt) / 1000).toFixed(1)} s; raid ${r})`);
    const findSlots = sql(`SELECT string_agg(slot::text, ',') FROM inv_items WHERE inventory_id = inv_player(${aid}) AND meta->>'raid' = '${sA.raid}'`) || '-999';
    const shown = await until(async () => /Extracted/.test(await A.p.evaluate(() => document.getElementById('xr-over').textContent)), 8000);
    ok(shown, 'A sees the cash-out with the finds');
    await A.p.screenshot({ path: SH + 'raid-A-out.png' });
    // Keep all, then the cash-out button (the raider's own call: 'cash' needs a raid the server settled as out)
    await A.p.evaluate(() => document.querySelector('#xr-over [data-x="keepall"]')?.click());
    await A.p.evaluate(() => document.querySelector('#xr-over [data-x="cash"]')?.click());
    const kept = await until(async () => sql(`SELECT state FROM raids WHERE id = ${sA.raid}`) === 'done' ? Number(sql(`SELECT count(*) FROM inv_items WHERE inventory_id = inv_player(${aid}) AND slot IN (${findSlots}) AND NOT (meta ? 'raid')`)) : 0, 10000);
    ok(kept === findSlots.split(',').length && kept >= took, `A kept the finds: ${kept} things now A's own, the raid settled`);
    // ---- the cheater, in the same yard
    const ct = await (await fetch(BASE + 'api/guest', { method: 'POST' })).json();
    const cstart = await post(ct.token, '/api/empire/raid', { action: 'start', kind: 'yard' });
    ok(cstart.status === 200 && cstart.body.served === true, `the cheater has a real raid, run by the game server (${cstart.body?.raid})`);
    const C = await cheater(ct.token);
    C.send({ t: 'hello', v: 1, token: ct.token, name: 'Cheater', body: 0, mode: 'raid', map: 'yard', party: 0, room });
    await until(() => C.got.welcome, 8000);
    ok(!!C.got.welcome, 'the cheating client got in (a real session)');
    let cs = 0; const cin = (o, extra = {}) => C.send({ t: 'in', ack: C.last()?.n ?? 0, ea: Math.max(0, ...C.got.ev.map((e) => e[0])), i: [{ s: ++cs, dt: 1 / 30, mx: 0, my: 0, ...o }], ...extra });
    cin({ a: [{ k: 'raid', id: cstart.body.raid }] });
    for (let i = 0; i < 20; i++) { cin({}); await sleep(33); }
    await until(async () => raidOf(await match(), { name: ct.player.username })?.loaded, 5000);
    // a stash it is not at: over the socket (searched where it stands, so nothing), and by inventory id (403)
    const far = cstart.body.stashes.find((q) => q.n === 1);
    cin({ a: [{ k: 'search', n: 1 }, { k: 'search', n: 7 }] });
    for (let i = 0; i < 60; i++) { cin({}); await sleep(33); }
    const cm = await match(), cr = raidOf(cm, { name: ct.player.username });
    ok(cr && cr.unlocked.length === 0 && !C.got.ev.some((e) => e[1] === 'unlock') && srvOf(cm, { name: ct.player.username }).rejected.reach >= 2, `searching stashes from across the yard unlocks nothing (refused ${srvOf(cm, { name: ct.player.username }).rejected.reach})`);
    const io = await post(ct.token, '/api/inv/open', { inv: far.inv });
    const it = await post(ct.token, '/api/inv/take', { inv: far.inv });
    ok(io.status === 403 && it.status === 403, `opening or emptying that stash by its id is refused (${io.status} ${io.body?.error}, ${it.status})`);
    // getting out, a body, a death, from the page; posing as the game server
    const eo = await post(ct.token, '/api/empire/raid', { action: 'end', raid: cstart.body.raid, out: true });
    ok(eo.status === 403, `"I got out" from the page is refused (${eo.status} ${eo.body?.error})`);
    const bo = await post(ct.token, '/api/empire/raid', { action: 'body', raid: cstart.body.raid, zombie: 3 });
    cin({ a: [{ k: 'search', z: 99999 }, { k: 'body', z: 1 }] });
    for (let i = 0; i < 50; i++) { cin({}); await sleep(33); }
    ok(bo.status === 403 && !C.got.ev.some((e) => e[1] === 'body'), `a body that never fell: refused by the database (${bo.status}) and by the server (no body opened)`);
    const gso = await post(ct.token, '/api/empire/raid', { action: 'gs_open', gs: 'guess', raid: cstart.body.raid, spot: 1 });
    const gse = await post(ct.token, '/api/empire/raid', { action: 'gs_end', gs: 'guess', raid: cstart.body.raid, out: true });
    ok(gso.status === 403 && gse.status === 403, `posing as the game server with a wrong secret is refused (${gso.status}, ${gse.status})`);
    // forged damage on another raider (V, a second plain client in the same yard): messages the server does not take,
    // and blows from out of reach
    const vt = await (await fetch(BASE + 'api/guest', { method: 'POST' })).json();
    const vstart = await post(vt.token, '/api/empire/raid', { action: 'start', kind: 'yard' });
    const V = await cheater(vt.token);
    V.send({ t: 'hello', v: 1, token: vt.token, name: 'Victim', body: 0, mode: 'raid', map: 'yard', party: 0, room, raid: vstart.body.raid });
    await until(() => V.got.welcome, 8000);
    for (let i = 0; i < 45; i++) { cin({ mx: -1 }); await sleep(33); }   // (the cheater steps away along the wall)
    for (let i = 0; i < 10; i++) { cin({}); await sleep(33); }
    const vName = vt.player.username, cName = ct.player.username;
    const mv0 = await match(), vs0 = srvOf(mv0, { name: vName }), cs0 = srvOf(mv0, { name: cName });
    const gap = Math.hypot(vs0.x - cs0.x, vs0.y - cs0.y), aim = [(vs0.x - cs0.x) / gap, (vs0.y - cs0.y) / gap];
    C.send({ t: 'pvp', to: vs0.id, dmg: 90 }); C.send({ t: 'hurt', to: vs0.id, dmg: 90 });
    for (let k = 0; k < 4; k++) { cin({ a: [{ k: 'hurt', to: vs0.id, dmg: 90 }, { k: 'punch', gx: aim[0], gy: aim[1] }, { k: 'kick', gx: aim[0], gy: aim[1] }] }); for (let i = 0; i < 25; i++) { cin({}); await sleep(33); } }
    const vs1 = srvOf(await match(), { name: vName });
    ok(gap > 2 && vs1.hp === vs0.hp && vs1.alive, `forged damage and blows from ${gap.toFixed(1)} tiles away do nothing to another raider (hp ${vs0.hp} -> ${vs1.hp})`);
    V.send({ t: 'bye' }); V.ws.close();
    // speed hack: seconds of sprinting sent at once, and inputs that claim a long time each
    const c0 = C.last().you;
    C.send({ t: 'in', ack: C.last().n, i: Array.from({ length: 12 }, () => ({ s: ++cs, dt: 0.1, mx: -1, my: 0, sp: 1 })) });
    C.send({ t: 'in', ack: C.last().n, i: Array.from({ length: 300 }, () => ({ s: ++cs, dt: 5, mx: -1, my: 0, sp: 1 })) });
    await sleep(400);
    const c1 = C.last().you, cmoved = Math.hypot(c1.x - c0.x, c1.y - c0.y);
    ok(cmoved < 3.2 && srvOf(await match(), { name: ct.player.username }).rejected.speed > 0, `speed hack: 30 s of running sent in a burst moved the cheater ${cmoved.toFixed(2)} tiles (real time allows ~2.3)`);
    C.send({ t: 'bye' }); C.ws.close();

    ok(!errors.length, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { console.log('  ERROR', e); fail++; }
  finally {
    sql(`UPDATE settings SET value = '0' WHERE key = 'raid.server_authoritative'`);
    await b.close();
  }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
