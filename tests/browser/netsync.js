const { chromium } = require('playwright');
// Browser test of the live rooms' netcode (client/src/room.ts, net.ts) over a bad network, with the stand-in relay of
// tests/browser/netrelay.js (Supabase Realtime is not there locally):
// 1. the envelope: reliable messages arrive exactly once through 30% loss and jitter; latest-wins drops old poses.
// 2. the casino floor, three guests, 15% loss, 100-300 ms delay: a player walks to a stool, turns and sits as the
//    others see it (frames), the stool is the server's seat (and the same for everyone), a late joiner sees them seated
//    at once, nobody sees a stand-in in a seat a player just left, and a 5 s disconnect comes back with everyone.
// 3. zombie mode co-op (the test zone), 20% loss, 300 ms delay and jitter: the guests follow the host's zombies, a late
//    joiner gets the world, a guest cut off for 5 s comes back, and when the host leaves mid-wave another one carries on.
// Needs the server (BASE=, default http://127.0.0.1:18080/); frames and screenshots go to the folder given first.
const { useRelay, setNet, cut, counts } = require('./netrelay.js');
const BASE = process.env.BASE || 'http://127.0.0.1:18080/', SH = (process.argv[2] || '.') + '/';
const only = process.env.ONLY || '';
const errors = [];
let fail = 0, pass = 0;
const ok = (cond, what) => { if (cond) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function page(b, tag, url, signIn, old = false) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await useRelay(ctx, tag);
  // an older client: the same page announcing the protocol before this one (room.ts reads __odNetVersion)
  if (old) await ctx.addInitScript(() => { globalThis.__odNetVersion = 2; });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  p.on('dialog', (d) => { errors.push(tag + ': dialog ' + d.message()); d.dismiss(); });
  p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|status of 4\d\d/.test(m.text())) errors.push(tag + ' console: ' + m.text()); });
  if (signIn) { await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 150000 }); await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 150000 }); }
  await p.goto(BASE + url, { waitUntil: 'domcontentloaded', timeout: 150000 });
  return p;
}
const until = async (f, ms, step = 100) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(step); } return v; };

// ---- 1. the envelope ----
async function envelope(b) {
  console.log('envelope: reliable delivery and ordering');
  const A = await page(b, 'e1', 'casino.html'), B = await page(b, 'e2', 'casino.html');
  const open = (p, id) => p.evaluate(async (id) => {
    const R = await import('/dist/room.js');
    R.setRoomConfig({ url: 'ws://relay.test/socket', key: 'test' });
    const r = new R.Room('net-env', { id, name: id });
    window.__r = r; window.__got = []; window.__poses = [];
    r.on('rel', (p, from) => window.__got.push(p.n));
    r.on('pose', (p) => window.__poses.push(p.n), { latest: true });
    await r.present(4000);
  }, id);
  await open(A, 'pa'); await open(B, 'pb');
  await until(() => A.evaluate(() => window.__r.members.size === 1 && window.__r.connected), 8000);
  setNet('*', { loss: 0.3, delay: 60, jitter: 260 });
  await A.evaluate(async () => { for (let n = 0; n < 40; n++) { window.__r.sendReliable('rel', { n }); window.__r.send('pose', { n }); await new Promise((r) => setTimeout(r, 40)); } });
  await sleep(9000);
  const got = await B.evaluate(() => window.__got), poses = await B.evaluate(() => window.__poses);
  const uniq = new Set(got);
  ok(uniq.size === 40 && got.length === 40, `reliable: ${uniq.size}/40 arrived, ${got.length - uniq.size} duplicates (30% loss, jitter)`);
  ok(poses.every((n, i) => i === 0 || n > poses[i - 1]), `latest-wins: ${poses.length} poses applied, never an older one after a newer (${40 - poses.length} lost or stale)`);
  const st = await A.evaluate(() => window.__r.stats);
  console.log('   sender stats', JSON.stringify(st));
  // 60% loss and the receiver cut off for 10 s in the middle: every reliable event still arrives, exactly once
  await B.evaluate(() => { window.__got = []; });
  setNet('*', { loss: 0.6, delay: 60, jitter: 260 });
  await A.evaluate(async () => { for (let n = 100; n < 130; n++) { window.__r.sendReliable('rel', { n }); await new Promise((r) => setTimeout(r, 60)); } });
  cut('e2', 10000);
  await A.evaluate(async () => { for (let n = 130; n < 150; n++) { window.__r.sendReliable('rel', { n }); await new Promise((r) => setTimeout(r, 60)); } });
  const drained = await until(() => A.evaluate(() => window.__r.unacked === 0), 90000, 500);
  await sleep(1500);
  const got2 = await B.evaluate(() => window.__got), u2 = new Set(got2);
  ok(!!drained && u2.size === 50 && got2.length === 50, `reliable through 60% loss and a 10 s outage: ${u2.size}/50 arrived, ${got2.length - u2.size} duplicates, ${await A.evaluate(() => window.__r.unacked)} still unacked`);
  // coalescing: many updates of one entity while the receiver is away leave one event owed, the latest
  cut('e2', 4000); await sleep(300);
  await B.evaluate(() => { window.__got = []; });
  await A.evaluate(() => { for (let n = 200; n < 260; n++) window.__r.sendReliable('rel', { n }, undefined, 'seat-1'); });
  const owed = await A.evaluate(() => window.__r.unacked);
  await until(() => A.evaluate(() => window.__r.unacked === 0), 60000, 500); await sleep(1000);
  const got3 = await B.evaluate(() => window.__got);
  ok(owed <= 1 && got3.includes(259), `coalesced per entity: ${owed} owed for 60 updates, the latest (259) arrived (${got3.length} delivered)`);
  console.log('   sender stats', JSON.stringify(await A.evaluate(() => window.__r.stats)));
  setNet('*', { loss: 0, delay: 0, jitter: 0 });
  await A.context().close(); await B.context().close();
}

// ---- 2. the casino floor ----
const prompt = (p) => p.evaluate(() => { const b = document.querySelector('.cf-prompt'); return b && !b.hidden ? b.textContent.replace(/\s+/g, ' ') : ''; });
async function walk(p, keys, re, max = 6000) {
  for (const k of keys) await p.keyboard.down(k);
  const t0 = Date.now(); let got = '';
  while (Date.now() - t0 < max) { await sleep(40); got = await prompt(p); if (re.test(got)) break; }
  for (const k of keys) await p.keyboard.up(k);
  await sleep(250); got = await prompt(p);
  if (!re.test(got)) throw new Error(`walk ${keys} wanted ${re}, prompt "${got}"`);
  return got;
}
const ns = (p) => p.evaluate(() => document.getElementById('cf').netState());
async function casinoGuest(b, tag) {
  const p = await page(b, tag, 'casino.html', true);
  await p.waitForSelector('.cf-boot[hidden]', { state: 'attached', timeout: 150000 }); await sleep(900);
  return p;
}
const nameOf = (p) => p.evaluate(async () => (await (await fetch('/api/me', { headers: { authorization: 'Bearer ' + (localStorage.getItem('openwar.token') || '') } })).json().catch(() => ({}))).username || '');
async function casino(b) {
  console.log('casino floor: seats, sitting, stand-ins, reconnect');
  const A = await casinoGuest(b, 'A'), B = await casinoGuest(b, 'B');
  setNet('*', { loss: 0.15, delay: 100, jitter: 200 });
  const an = (await ns(A)), aId = await A.evaluate(() => sessionStorage.getItem('openwar.room.id'));
  await until(async () => (await ns(B)).guests.length >= 1, 8000);
  const aName = (await ns(B)).guests[0]?.name || '';
  console.log('   A is', aName, '· B sees', (await ns(B)).guests.length, 'player(s) · badge:', await B.textContent('.od-net'));
  ok(!!aName, 'B sees A on the floor (hello on join)');
  // B watches A walk up and sit: a trace of A's perch as B sees it, and frames
  await B.evaluate(() => { window.__trace = []; window.__ti = setInterval(() => { const s = document.getElementById('cf').netState(); const g = s.guests[0]; window.__trace.push({ t: performance.now(), phase: g?.perch?.phase || '', idx: g?.perch?.idx ?? -1, k: g?.perch?.k ?? 0, x: g?.x, y: g?.y, standIns: s.standIns }); }, 40); });
  console.log('   A walk to blackjack:', await walk(A, ['a', 'w'], /Corner/));
  await A.keyboard.press('e');
  const frames = [];
  for (let i = 0; i < 14; i++) { await sleep(110); const n = `cas-sit-${String(i).padStart(2, '0')}`; await B.screenshot({ path: SH + n + '.png' }); frames.push(n); }
  await A.waitForSelector('#cs-bar', { timeout: 20000 }); await sleep(2500);
  const seatA = await until(async () => (await ns(A)).me.seat, 8000);
  const trace = await B.evaluate(() => { clearInterval(window.__ti); return window.__trace; });
  const phases = trace.map((s) => s.phase).filter((p, i, a) => p && p !== a[i - 1]);
  console.log('   B saw A:', phases.join(' > '), '· A server seat', seatA);
  ok(phases.includes('walk') && phases.includes('turn') && phases.includes('sit') && phases.indexOf('walk') < phases.indexOf('sit'), 'B sees A walk to the stool, turn and sit (no teleport)');
  // no jump bigger than walking pace allows while A walks (positions as drawn, 40 ms apart)
  let worst = 0, wi = 0; for (let i = 1; i < trace.length; i++) if (trace[i].x != null && trace[i - 1].x != null && trace[i].phase !== 'sit') { const d = Math.hypot(trace[i].x - trace[i - 1].x, trace[i].y - trace[i - 1].y) / Math.max(1, (trace[i].t - trace[i - 1].t) / 40); if (d > worst) { worst = d; wi = i; } }
  if (worst >= 60) console.log('   worst step at', JSON.stringify(trace.slice(Math.max(0, wi - 3), wi + 3).map((s) => [Math.round(s.t), s.phase, s.x, s.y])));
  ok(worst < 60, `A moves smoothly as B sees it (largest step between samples ${worst.toFixed(0)} units)`);
  const bView = (await ns(B)).guests.find((g) => g.name === aName);
  const aOwn = (await ns(A)).me.perch;
  ok(seatA >= 1 && aOwn?.idx === seatA - 1 && bView?.perch?.idx === seatA - 1, `A's stool is the server seat for everyone: seat ${seatA}, A's stool ${aOwn?.idx}, B sees stool ${bView?.perch?.idx}`);
  ok(!(await ns(B)).standIns.some((s) => s.endsWith(':' + aName)), 'no roster stand-in for A while A sits (A is in the live room)');
  // a late joiner sees A seated at once
  const C = await casinoGuest(b, 'C');
  const cSees = await until(async () => (await ns(C)).guests.find((g) => g.name === aName && g.perch), 4000);
  ok(cSees?.perch?.phase === 'sit' && cSees.perch.idx === seatA - 1, `late joiner C sees A already seated on stool ${cSees?.perch?.idx} within 4 s`);
  await C.screenshot({ path: SH + 'cas-late-joiner.png' });
  // C takes the next seat: seat 2, for everyone
  console.log('   C walk to blackjack:', await walk(C, ['a', 'w'], /Corner/));
  await C.keyboard.press('e'); await C.waitForSelector('#cs-bar', { timeout: 20000 }); await sleep(3000);
  const seatC = (await ns(C)).me.seat, cName = await until(async () => (await ns(B)).guests.find((g) => g.name !== aName)?.name, 5000);
  const bC = await until(async () => { const g = (await ns(B)).guests.find((g) => g.name === cName); return g?.perch?.phase === 'sit' ? g : null; }, 6000);
  const aC = (await ns(A)).guests.find((g) => g.name === cName);
  ok(seatC >= 1 && seatC !== seatA && bC?.perch?.idx === seatC - 1 && aC?.perch?.idx === seatC - 1, `C gets seat ${seatC} (the lowest free); B sees C on stool ${bC?.perch?.idx}, A sees C on stool ${aC?.perch?.idx}`);
  await B.screenshot({ path: SH + 'cas-two-seated.png' });
  // A at the table: the table view's seats (from the server) put C at the seat after A's
  const tableSeats = await A.evaluate(async () => (await (await fetch('/api/empire/bjtable', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem('openwar.token') || '') }, body: JSON.stringify({ action: 'state' }) })).json()).seats);
  ok(Array.isArray(tableSeats) && tableSeats.some((s) => s.name === aName && s.seat === seatA) && tableSeats.some((s) => s.name === cName && s.seat === seatC), `the table's own seats agree: ${JSON.stringify(tableSeats)}`);
  // B cut off for 5 s: reconnecting, then back with everyone
  cut('B', 5000);
  const rec = await until(async () => (await ns(B)).room.state === 'reconnecting', 3000, 50);
  await B.screenshot({ path: SH + 'cas-reconnecting.png' });
  const badge = await B.textContent('.od-net');
  ok(!!rec && /Reconnecting/.test(badge), `B shows "${badge}" while cut off`);
  const back = await until(async () => (await ns(B)).room.state === 'live', 16000, 200);
  await sleep(2500);
  const bAfter = await ns(B);
  ok(!!back && bAfter.guests.some((g) => g.name === aName && g.perch?.phase === 'sit') && bAfter.guests.some((g) => g.name === cName), `B is back (${bAfter.room.state}) and still sees A and C seated (${bAfter.guests.length} players)`);
  // A gets up: B sees A rise and walk off, and never a stand-in in A's seat
  await B.evaluate(() => { window.__trace = []; window.__ti = setInterval(() => { const s = document.getElementById('cf').netState(); window.__trace.push({ t: performance.now(), g: s.guests.map((g) => ({ n: g.name, phase: g.perch?.phase || '', x: g.x, y: g.y })), standIns: s.standIns }); }, 40); });
  await A.keyboard.press('Escape');
  const upFrames = [];
  for (let i = 0; i < 12; i++) { await sleep(130); const n = `cas-up-${String(i).padStart(2, '0')}`; await B.screenshot({ path: SH + n + '.png' }); upFrames.push(n); }
  await A.waitForFunction(() => !document.getElementById('cf').hidden, null, { timeout: 15000 });
  await A.keyboard.down('s'); await sleep(900); await A.keyboard.up('s');
  await sleep(5000);
  const tr = await B.evaluate(() => { clearInterval(window.__ti); return window.__trace; });
  const aPh = tr.map((s) => s.g.find((g) => g.n === aName)?.phase ?? '').filter((p, i, a) => p !== a[i - 1]);
  const ghost = tr.filter((s) => s.standIns.some((x) => x.endsWith(':' + aName)));
  console.log('   B saw A leave:', aPh.map((p) => p || '(walking)').join(' > '), '· stand-ins seen:', [...new Set(tr.flatMap((s) => s.standIns))].join(', ') || 'none');
  ok(aPh.includes('up') && aPh.at(-1) === '', 'B sees A get up from the stool, then walk');
  let jump = 0, ji = 0; for (let i = 1; i < tr.length; i++) { const p0 = tr[i - 1].g.find((g) => g.n === aName), p1 = tr[i].g.find((g) => g.n === aName); if (p0 && p1) { const d = Math.hypot(p1.x - p0.x, p1.y - p0.y) / Math.max(1, (tr[i].t - tr[i - 1].t) / 40); if (d > jump) { jump = d; ji = i; } } }
  if (jump >= 60) console.log('   worst step at', JSON.stringify(tr.slice(Math.max(0, ji - 4), ji + 3).map((s) => { const g = s.g.find((g) => g.n === aName); return [Math.round(s.t), g?.phase, g?.x, g?.y]; })));
  ok(jump < 60, `A walks off smoothly as B sees it (largest step between 40 ms samples ${jump.toFixed(0)} units)`);
  ok(ghost.length === 0, `no stand-in in A's seat after A leaves (${ghost.length} frames with one)`);
  const aBack = await ns(A);
  ok(!aBack.standIns.some((x) => x.endsWith(':' + cName) || x.endsWith(':' + aName)), `A back on the floor sees no stand-ins for A or C (${aBack.standIns.join(', ') || 'none'})`);
  await A.screenshot({ path: SH + 'cas-A-back.png' });
  console.log('   frames:', frames.length + upFrames.length, '· relay', JSON.stringify(counts));
  setNet('*', { loss: 0, delay: 0, jitter: 0 });
  for (const p of [C, A, B]) { await p.evaluate(async () => { await fetch('/api/empire/bjtable', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + (localStorage.getItem('openwar.token') || '') }, body: JSON.stringify({ action: 'leave' }) }); }).catch(() => {}); await p.context().close(); }
}

// ---- 3. zombie co-op ----
const zs = (p) => p.evaluate(() => document.querySelector('.xr').state());
async function zombie(b, tag, room, old = false) {
  const p = await page(b, tag, `zombies.html?test=1&room=${room}`, false, old);
  await p.waitForFunction(() => document.querySelector('.xr')?.state, null, { timeout: 150000 });
  await until(async () => !(await p.evaluate(() => document.getElementById('bd-loading'))), 30000, 300);
  // can't die (the test zone's switch), so a run is never over
  await p.evaluate(() => { const t = document.getElementById('xr-test'); [...t.querySelectorAll('button')].find((b) => /Can't die: off/.test(b.textContent))?.click(); });
  return p;
}
const test = (p, label) => p.evaluate((label) => [...document.querySelectorAll('#xr-test button')].find((b) => b.textContent.includes(label))?.click(), label);
function spread(host, other) {
  // how far each of the host's zombies is from the same one on the other page (median, tiles)
  const d = []; for (const z of host.zombies) { if (z.state === 'dead') continue; let best = Infinity; for (const q of other.zombies) best = Math.min(best, Math.hypot(q.x - z.x, q.y - z.y)); d.push(best); }
  d.sort((a, b) => a - b); return d.length ? d[Math.floor(d.length / 2)] : 0;
}
async function zombies(b) {
  console.log('zombie co-op: host, guests, late joiner, reconnect, host migration');
  const room = 'nt' + Math.random().toString(36).slice(2, 7);
  setNet('*', { loss: 0.2, delay: 300, jitter: 150 });
  const Z1 = await zombie(b, 'Z1', room), Z2 = await zombie(b, 'Z2', room);
  await until(async () => (await zs(Z1)).peers.length === 1 && (await zs(Z2)).peers.length === 1, 15000);
  let s1 = await zs(Z1), s2 = await zs(Z2);
  ok(s1.peers.length === 1 && s2.peers.length === 1 && s1.host !== s2.host, `two players see each other, one host (Z1 host ${s1.host}, Z2 host ${s2.host})`);
  const [H, G] = s1.host ? [Z1, Z2] : [Z2, Z1];
  await test(H, 'Next wave'); await sleep(2500); await test(H, '+5 zombies'); await sleep(4000);
  let sh = await zs(H), sg = await zs(G);
  ok(sh.wave >= 1 && sg.wave === sh.wave, `the wave reaches the guest: host wave ${sh.wave}, guest wave ${sg.wave}`);
  const alive = (s) => s.zombies.filter((z) => z.state !== 'dead').length;
  ok(alive(sh) > 0 && Math.abs(alive(sh) - alive(sg)) <= 2, `the guest has the host's zombies: ${alive(sh)} vs ${alive(sg)}`);
  const sp = spread(sh, sg);
  ok(sp < 2.5, `zombies are where the host has them, within the network delay (median ${sp.toFixed(2)} tiles at 300-450 ms)`);
  await G.screenshot({ path: SH + 'zed-guest.png' }); await H.screenshot({ path: SH + 'zed-host.png' });
  // a late joiner gets everyone and the world
  const Z3 = await zombie(b, 'Z3', room);
  const s3 = await until(async () => { const s = await zs(Z3); return s.peers.length === 2 && s.zombies.length > 0 && s.wave >= 1 && !s.host ? s : null; }, 12000);
  ok(!!s3, `late joiner (a guest, never the host) sees ${s3?.peers.length} players, ${s3?.zombies.length} zombies, wave ${s3?.wave}`);
  // a guest cut off for 5 s comes back
  cut('Z3', 5000);
  await sleep(1500);
  const mid = await Z3.evaluate(() => document.querySelector('.od-net')?.textContent || '');
  ok(/Reconnecting/.test(mid), `the cut-off guest shows "${mid}"`);
  await Z3.screenshot({ path: SH + 'zed-reconnecting.png' });
  const back = await until(async () => { const s = await zs(Z3); return /ms|Online/.test(await Z3.evaluate(() => document.querySelector('.od-net')?.textContent || '')) && s.peers.length === 2 && !s.host ? s : null; }, 16000, 300);
  ok(!!back, `after 5 s off it is back: ${back?.peers.length} players, a guest again (host ${back?.host})`);
  // the host leaves mid-wave: one of the others carries on, the zombies keep moving
  const waveBefore = (await zs(G)).wave;
  await H.context().close();
  const left = [G, Z3];
  const newHost = await until(async () => { const a = await zs(G), c = await zs(Z3); return a.peers.length === 1 && c.peers.length === 1 && a.host !== c.host ? (a.host ? G : Z3) : null; }, 12000, 200);
  ok(!!newHost, 'after the host left, exactly one of the two is the host');
  if (newHost) {
    const other = newHost === G ? Z3 : G;
    const before = (await zs(other)).zombies.map((z) => [z.x, z.y]);
    await test(newHost, '+5 zombies');
    await sleep(3500);
    const a = await zs(newHost), c = await zs(other);
    const moved = c.zombies.some((z, i) => before[i] && Math.hypot(z.x - before[i][0], z.y - before[i][1]) > 0.3);
    ok(a.wave === waveBefore && c.wave === a.wave, `the wave goes on under the new host (wave ${waveBefore} -> ${a.wave} / ${c.wave})`);
    if (Math.abs(alive(a) - alive(c)) > 2) console.log('   new host', a.host, a.roomName, 'other host', c.host, 'zombies', a.zombies.length, c.zombies.length);
    ok(moved && alive(a) > 0 && Math.abs(alive(a) - alive(c)) <= 2, `zombies keep going under the new host (${alive(a)} vs ${alive(c)} alive, moving on the guest: ${moved})`);
    ok(spread(a, c) < 2.5, `the guest follows the new host (median ${spread(a, c).toFixed(2)} tiles)`);
    await other.screenshot({ path: SH + 'zed-after-migration.png' });
  }
  setNet('*', { loss: 0, delay: 0, jitter: 0 });
  for (const p of left) await p.context().close();
}

// ---- 4. versions: an older client is never the zombie host, and is told to update ----
async function versions(b) {
  console.log('versions: an older client in the room');
  const room = 'nv' + Math.random().toString(36).slice(2, 7);
  setNet('*', { loss: 0.1, delay: 80, jitter: 80 });
  const O = await zombie(b, 'O', room, true);   // (first in: by tenure it would be the host)
  await sleep(6000);
  let navs = 0; O.on('framenavigated', (f) => { if (f === O.mainFrame()) navs++; });
  const oId = await O.evaluate(() => document.querySelector('.xr').state().myId);
  const N1 = await zombie(b, 'N1', room);
  let worst = '';
  for (let i = 0; i < 20; i++) { const s = await zs(N1).catch(() => null); if (s && s.hostId === oId) worst = 'N1 took the old client as host'; await sleep(500); }
  const N2 = await zombie(b, 'N2', room);
  for (let i = 0; i < 16; i++) { for (const p of [N1, N2]) { const s = await zs(p); if (s.hostId === oId) worst = 'a new client took the old client as host'; } await sleep(500); }
  const s1 = await zs(N1), s2 = await zs(N2);
  ok(!worst && s1.hostId === s2.hostId && s1.hostId !== oId && [s1.myId, s2.myId].includes(s1.hostId), `the new clients agree on a new host (${s1.hostId}), never the older client (${oId}) ${worst}`);
  await O.waitForSelector('.od-update', { timeout: 20000 }).catch(() => null);
  const bar = await O.evaluate(() => document.querySelector('.od-update')?.textContent || '').catch(() => '');
  ok(/Update ready/.test(bar) && navs >= 1, `the older client shows "${bar.replace('Reload now', '').trim()}" and reloaded itself (${navs} reload)`);
  await O.screenshot({ path: SH + 'ver-old-client.png' });
  const nb = await N1.evaluate(() => document.querySelector('.od-update')?.textContent || '');
  ok(!nb, 'the new clients show no update bar');
  setNet('*', { loss: 0, delay: 0, jitter: 0 });
  for (const p of [O, N1, N2]) await p.context().close();
}

// ---- 5. a guest who missed events converges to the host's snapshot ----
async function converge(b) {
  console.log('snapshots: a guest that missed 10 s of events converges');
  const room = 'cv' + Math.random().toString(36).slice(2, 7);
  setNet('*', { loss: 0.2, delay: 150, jitter: 150 });
  const Z1 = await zombie(b, 'C1', room), Z2 = await zombie(b, 'C2', room);
  await until(async () => (await zs(Z1)).peers.length === 1 && (await zs(Z2)).peers.length === 1, 15000);
  const [H, G] = (await zs(Z1)).host ? [Z1, Z2] : [Z2, Z1];
  const gTag = G === Z1 ? 'C1' : 'C2';
  await test(H, 'Next wave'); await sleep(3000);
  cut(gTag, 10000);
  await sleep(500);
  await test(H, 'Kill all'); await sleep(800); await test(H, '+5 zombies'); await sleep(1200); await test(H, '+1 zombie');
  await sleep(9000);
  const key = (s) => JSON.stringify(s.zids.map(([id, hp, m]) => [id, hp, m]).sort((a, b) => a[0] - b[0]));
  const same = await until(async () => { const h = await zs(H), g = await zs(G); return h.zids.length && key(h) === key(g) && h.wave === g.wave; }, 15000, 300);
  const h = await zs(H), g = await zs(G);
  ok(!!same, `after 10 s away the guest has the host's zombies exactly (ids, health, limbs): host [${h.zids.map((z) => z[0]).join(',')}], guest [${g.zids.map((z) => z[0]).join(',')}], wave ${h.wave}/${g.wave}`);
  setNet('*', { loss: 0, delay: 0, jitter: 0 });
  for (const p of [Z1, Z2]) await p.context().close();
}

(async () => {
  const b = await chromium.launch();
  try {
    if (!only || only.includes('envelope')) await envelope(b);
    if (!only || only.includes('casino')) await casino(b);
    if (!only || only.includes('zombies')) await zombies(b);
    if (!only || only.includes('versions')) await versions(b);
    if (!only || only.includes('converge')) await converge(b);
  } catch (e) { console.error('FAIL', e); fail++; }
  console.log(`${pass} passed, ${fail} failed`);
  console.log('ERRORS', errors.length ? errors : 'none');
  if (fail || errors.length) process.exitCode = 1;
  await b.close();
})();
