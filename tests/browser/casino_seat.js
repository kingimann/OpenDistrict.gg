const { chromium, devices } = require('playwright');
const fs = require('fs'), path = require('path');
// Browser test of taking a seat at a casino table (owner, 2026-12-18: "he doesnt sit at the right chair as in game vs if
// your not at the table", "in multiplayer the player just teleports to his seat", "he doesn't walk to the seats, he
// slides"). Guest A on an iPhone taps "Sit down" at the roulette table and walks (legs moving) to the stool of the
// seat the server gives, sits, and the table view shows "You" in that same chair, seated; then guest B on a desktop
// sits at the same table and each sees the other in the same seat, on the floor and in the table view; then both get
// up, with no stand-in left on the stool. The same for a blackjack table. Needs the API server (BASE=, default :18601);
// the live room is stood in by a small relay in the test. Screenshots go to the folder given as the first argument.
const BASE = process.env.BASE || 'http://127.0.0.1:18601/', SH = (process.argv[2] || '.') + '/';
const CLIENT = path.join(__dirname, '..', '..', 'client');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails.push(what); };
fs.mkdirSync(SH, { recursive: true });

// the live room: the stand-in relay of tests/browser/netrelay.js (Supabase Realtime is not there locally)
const { useRelay } = require('./netrelay.js');

async function guest(b, tag, opts) {
  const ctx = await b.newContext(opts);
  // page files from disk (the local API's per-address limit counts them); the relay's config.json after, so it wins
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  await useRelay(ctx, tag);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 150000 }); await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 150000 });
  await p.goto(BASE + 'casino.html', { waitUntil: 'domcontentloaded', timeout: 150000 }); await p.waitForSelector('.cf-boot[hidden]', { state: 'attached', timeout: 150000 }); await sleep(1500);
  p.tag = tag;
  return p;
}
const prompt = (p) => p.evaluate(() => { const b = document.querySelector('.cf-prompt'); return b && !b.hidden ? b.textContent.replace(/\s+/g, ' ') : ''; });
const net = (p) => p.evaluate(() => document.getElementById('cf').netState());
const room = (p) => p.evaluate(() => { const r = document.getElementById('casino'); return r && r.roomState ? r.roomState() : null; });
async function walk(p, keys, re, max = 6000) {
  for (const k of keys) await p.keyboard.down(k);
  const t0 = Date.now(); let got = '';
  while (Date.now() - t0 < max) { await sleep(40); got = await prompt(p); if (re.test(got)) break; }
  for (const k of keys) await p.keyboard.up(k);
  await sleep(300); got = await prompt(p);
  if (!re.test(got)) throw new Error(`${p.tag} walk ${keys} wanted ${re}, prompt "${got}"`);
  return got;
}
const shot = (p, n) => p.screenshot({ path: SH + n + '.png' });

// Taps "Sit down" and follows the walk to the stool and the sitting down, a screenshot every few frames; returns the
// floor's samples. Checks the legs move on the way (the walk cycle advances while the feet move) and the stool is the
// seat the server gave.
async function sitDown(p, name, kind) {
  await p.click('.cf-prompt');
  const samples = []; let n = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 6000) {
    const s = await net(p); samples.push(s.me);
    // (every other sample, a picture around your feet: the walk's poses and the way round the stools, frame by frame)
    if (n < 30 && (s.me.moving || (s.me.perch && s.me.perch.phase !== 'walk')) && samples.length % 2) {
      const vp = p.viewportSize(), [fx, fy] = s.me.screen, x = Math.max(0, Math.min(vp.width - 240, fx - 120)), y = Math.max(0, Math.min(vp.height - 260, fy - 200));
      await p.screenshot({ path: `${SH}${name}-walk-${String(n++).padStart(2, '0')}.png`, clip: { x, y, width: 240, height: 260 } });
    }
    if (s.me.perch && s.me.perch.phase === 'sit' && s.me.perch.k >= .4) break;
    if (await p.$('#casino:not([hidden]) .od-layer')) break;
    await sleep(30);
  }
  const walking = samples.filter((m) => m.moving && m.perch && m.perch.phase === 'walk');
  const frames = new Set(walking.map((m) => Math.floor(m.cycle * 8) % 8));
  check(walking.length >= 3, `${name}: walks to the stool (${walking.length} samples on the move)`);
  // (a short way, a few samples: two poses; a longer one, at least three)
  check(frames.size >= (walking.length >= 4 ? 3 : 2), `${name}: the legs move on the way (${frames.size} different walk poses: ${[...frames].join(',')})`);
  const moved = walking.length >= 2 ? Math.hypot(walking.at(-1).x - walking[0].x, walking.at(-1).y - walking[0].y) : 0;
  const cyc = walking.length >= 2 ? walking.at(-1).cycle - walking[0].cycle : 0;
  check(moved < 1 || cyc > moved / 72 * .6, `${name}: the walk cycle keeps pace with the feet (moved ${moved.toFixed(0)}, cycle +${cyc.toFixed(2)})`);
  const dirs = new Set(walking.map((m) => m.dir));
  console.log(`  ${name}: facing on the way ${[...dirs].join(',')}, then ${samples.at(-1).dir}`);
  // the table view opens as you settle
  await p.waitForSelector(kind === 'roulette' ? '#rl-bar [data-chip]' : '#cs-bar', { timeout: 60000 });
  return samples;
}
async function tableSeat(p, name) {
  let r = null;
  for (let i = 0; i < 40; i++) { r = await room(p); if (r && r.seat != null && r.chairs.some((c) => c.you && c.sat >= 1)) break; await sleep(150); }
  const me = await net(p);
  const you = r && r.chairs.find((c) => c.you);
  console.log(`  ${name}: server seat ${r && r.seat}, floor stool ${me.me.perch && me.me.perch.idx}, table-view chair ${you && you.i}`);
  check(!!r && r.seat != null, `${name}: the server gave a seat`);
  check(!!me.me.perch && me.me.perch.idx === r.seat - 1, `${name}: the floor's stool is the server's seat`);
  check(!!you && you.i === r.seat - 1, `${name}: the table view's "You" is in the same chair`);
  check(!!you && you.sat >= 1 && !you.sitting, `${name}: seated in the table view (sat ${you && you.sat})`);
  check(!!me.me.perch && me.me.perch.phase === 'sit' && me.me.perch.k >= 1, `${name}: seated on the floor (${JSON.stringify(me.me.perch)})`);
  return r.seat;
}
async function getUp(p, name, other) {
  await p.keyboard.press('Escape');
  const seen = [];
  for (let i = 0; i < 30; i++) {
    await sleep(110);
    if (i % 3 === 0) await shot(p, `${name}-up-${String(i / 3).padStart(2, '0')}`);
    const s = await net(p).catch(() => null); if (s) seen.push(s);
    if (other) { const o = await net(other).catch(() => null); if (o) seen.push({ other: o }); }
  }
  const stand = seen.filter((s) => s.standIns && s.standIns.length).map((s) => s.standIns);
  check(!stand.length, `${name}: no stand-in on a stool while getting up (${JSON.stringify(stand[0] || [])})`);
  const walking = seen.filter((s) => s.me && s.me.moving);
  const frames = new Set(walking.map((s) => Math.floor(s.me.cycle * 8) % 8));
  check(!walking.length || frames.size >= 2, `${name}: the legs move stepping away (${frames.size} walk poses)`);
}

(async () => {
  const b = await chromium.launch();
  const A = await guest(b, 'A', { ...devices['iPhone 15 Pro'] });
  await shot(A, '01-A-floor');
  // ---- roulette: A (phone) sits down ----
  console.log('A walk to roulette:', await walk(A, ['s'], /Roulette/));
  await shot(A, '02-A-at-roulette');
  await sitDown(A, 'A-rl', 'roulette');
  await sleep(2200); await shot(A, '03-A-roulette-table-view');
  const seatA = await tableSeat(A, 'A-rl');
  await A.click('.od-close'); await sleep(900); await shot(A, '03b-A-betting-layout'); await A.click('.od-close'); await sleep(900);

  // ---- B (desktop) comes, sees A on A's stool, and sits at the same table ----
  await sleep(4000);
  const B = await guest(b, 'B', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  console.log('B walk to roulette:', await walk(B, ['s'], /Roulette/));
  await sleep(1500);
  let gb = (await net(B)).guests.find((g) => g.perch);
  console.log('  B sees', JSON.stringify(gb));
  check(!!gb && gb.perch.idx === seatA - 1 && gb.perch.phase === 'sit', 'B: sees A on the floor on A\'s stool, seated');
  await shot(B, '04-B-sees-A-seated');
  await sitDown(B, 'B-rl', 'roulette');
  await sleep(2200); await shot(B, '05-B-roulette-table-view');
  const seatB = await tableSeat(B, 'B-rl');
  check(seatB !== seatA, 'A and B have different seats');
  const rb = await room(B), ra = await (async () => { for (let i = 0; i < 30; i++) { const r = await room(A); if (r && r.chairs.length >= 2) return r; await sleep(300); } return room(A); })();
  await shot(A, '06-A-table-view-with-B');
  const a2 = rb.chairs.find((c) => c.seat === seatA), b2 = ra && ra.chairs.find((c) => c.seat === seatB);
  check(!!a2 && a2.i === seatA - 1 && !a2.you, 'B\'s table view: A in A\'s chair');
  check(!!b2 && b2.i === seatB - 1 && !b2.you, 'A\'s table view: B in B\'s chair');

  // ---- A gets up (B on the floor would see it; B is at the table, so A's own floor is checked) ----
  await getUp(A, 'A-rl');
  await sleep(1500); await shot(A, '07-A-back-on-floor');
  let gA = (await net(A)).guests.find((g) => g.perch);
  console.log('  A sees', JSON.stringify(gA));
  check(!!gA && gA.perch.idx === seatB - 1, 'A (back on the floor): sees B on B\'s stool');
  await getUp(B, 'B-rl', A);
  await sleep(1500);

  // ---- blackjack, the same on the desktop ----
  await B.reload({ waitUntil: 'domcontentloaded', timeout: 150000 }); await B.waitForSelector('.cf-boot[hidden]', { state: 'attached', timeout: 150000 }); await sleep(1500);
  console.log('B walk to blackjack:', await walk(B, ['a', 'w'], /Corner|Blackjack/));
  await sitDown(B, 'B-bj', 'blackjack');
  await sleep(2500); await shot(B, '08-B-blackjack-table-view');
  await tableSeat(B, 'B-bj');
  // a chip from the bar lands on your own place on the felt (your seat's, not the middle one)
  await B.click('#cs-bar [data-chip="25"]:not([disabled])', { timeout: 10000 }).catch(() => {}); await sleep(1200); await shot(B, '08b-B-blackjack-chip-on-own-place');
  await getUp(B, 'B-bj');
  await shot(B, '09-B-blackjack-back');

  console.log('ERRORS', errors.length ? errors : 'none');
  console.log(fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL OK');
  if (errors.length || fails.length) process.exitCode = 1;
  await b.close();
})().catch((e) => { console.error('FAIL', e); console.log('ERRORS', errors); process.exit(1); });
