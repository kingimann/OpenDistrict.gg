const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');
// Browser test of the casino's seated motion (the casino motion pack on the live rig, client/src/casinoSit.ts): guest A
// (desktop, 1920 x 1080) takes a seat at the corner blackjack table while guest B stands by and watches. A's floor
// plays the whole sit_down before the table view opens (no cut in the middle of it); the table view shows A seated in
// the pack's chair (idle loop), a bet plays place_bet, a hit tap_table, a stand wave_flat; back on the floor A plays
// stand_up and walks off. B sees A's sit and rise on the floor (through the live room: the relay of netrelay.js).
// Also measures the frame time (requestAnimationFrame) on the floor and in the table view; PERF_ONLY=1 measures only
// (for a before/after comparison: CLIENT= serves another build). Needs the API server (BASE=, default :18601).
// Screenshots go to the folder given as the first argument.
const BASE = process.env.BASE || 'http://127.0.0.1:18601/', SH = (process.argv[2] || '.') + '/';
const CLIENT = process.env.CLIENT || path.join(__dirname, '..', '..', 'client');
const PERF_ONLY = !!process.env.PERF_ONLY;
// FRAMES=1: the page's clock is stepped (Playwright's clock) through the sit and the rise, a picture of A's figure
// every 1/15 s (A's poses do not reach B on time then: B's checks are skipped)
const FRAMES = !!process.env.FRAMES;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [], fails = [];
const check = (ok, what) => { console.log((ok ? 'ok   ' : 'FAIL ') + what); if (!ok) fails.push(what); };
fs.mkdirSync(SH, { recursive: true });
const { useRelay } = require('./netrelay.js');

const marks = {};   // (when things happened, seconds into each guest's video: tests/browser/casino_sit_pack frames)
async function guest(b, tag, opts) {
  if (process.env.VIDEO) opts = { ...opts, recordVideo: { dir: SH + 'video-' + tag, size: { width: Math.round(opts.viewport.width / 2), height: Math.round(opts.viewport.height / 2) } } };
  const ctx = await b.newContext(opts);
  marks[tag] = { t0: Date.now() };
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  await useRelay(ctx, tag);
  // (the time spent in the page's frame callbacks, its drawing: steadier than the frame intervals on a busy machine)
  await ctx.addInitScript(() => {
    const raf = window.requestAnimationFrame.bind(window); window.__cb = { ms: 0, n: 0 };
    window.requestAnimationFrame = (f) => raf((t) => { const a = performance.now(); try { f(t); } finally { window.__cb.ms += performance.now() - a; window.__cb.n++; } });
  });
  if (FRAMES && tag === 'A') await ctx.clock.install();
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 150000 }); await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 150000 });
  await p.goto(BASE + 'casino.html', { waitUntil: 'domcontentloaded', timeout: 150000 }); await p.waitForSelector('.cf-boot[hidden]', { state: 'attached', timeout: 150000 }); await sleep(2500);
  p.tag = tag;
  return p;
}
const prompt = (p) => p.evaluate(() => { const b = document.querySelector('.cf-prompt'); return b && !b.hidden ? b.textContent.replace(/\s+/g, ' ') : ''; });
const net = (p) => p.evaluate(() => document.getElementById('cf').netState());
const room = (p) => p.evaluate(() => { const r = document.getElementById('casino'); return r && r.roomState ? r.roomState() : null; });
const tableOpen = (p) => p.evaluate(() => !!document.querySelector('#casino:not([hidden]) .od-layer'));
async function walk(p, keys, re, max = 6000) {
  for (const k of keys) await p.keyboard.down(k);
  const t0 = Date.now(); let got = '';
  while (Date.now() - t0 < max) { await sleep(40); got = await prompt(p); if (re.test(got)) break; }
  for (const k of keys) await p.keyboard.up(k);
  await sleep(300); got = await prompt(p);
  if (!re.test(got)) throw new Error(`${p.tag} walk ${keys} wanted ${re}, prompt "${got}"`);
  return got;
}
// frame times over `ms` (requestAnimationFrame deltas): mean, 95th percentile, and the share over 20 ms
async function frames(p, ms) {
  return p.evaluate((ms) => new Promise((ok) => {
    const d = []; let last = 0; const end = performance.now() + ms; const c0 = { ...window.__cb };
    const f = (t) => { if (last) d.push(t - last); last = t; if (t < end) requestAnimationFrame(f); else {
      d.sort((a, b) => a - b); const mean = d.reduce((a, b) => a + b, 0) / d.length;
      ok({ n: d.length, mean: +mean.toFixed(2), p95: +d[Math.floor(d.length * .95)].toFixed(2), slow: +(d.filter((x) => x > 20).length / d.length).toFixed(3), drawMsPerFrame: +((window.__cb.ms - c0.ms) / Math.max(1, d.length)).toFixed(2) }); } };
    requestAnimationFrame(f);
  }), ms);
}
const crop = (p, name, cx, cy, w = 260, h = 300) => { const vp = p.viewportSize(); const x = Math.max(0, Math.min(vp.width - w, cx - w / 2)), y = Math.max(0, Math.min(vp.height - h, cy - h * .72)); return p.screenshot({ path: SH + name + '.png', clip: { x, y, width: w, height: h } }); };

(async () => {
  const b = await chromium.launch();
  const A = await guest(b, 'A', { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  console.log('A walk to blackjack:', await walk(A, ['a', 'w'], /Corner|Blackjack/));
  await sleep(1500);
  const floorBefore = await frames(A, 4000);
  console.log('PERF floor (standing by the table):', JSON.stringify(floorBefore));
  let B = null;
  if (!PERF_ONLY) {
    B = await guest(b, 'B', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    console.log('B walk to blackjack:', await walk(B, ['a', 'w'], /Corner|Blackjack/));
    await sleep(1500);
  }
  // ---- A sits down: the floor plays the whole sit, then the table opens ----
  const mark = (what) => { for (const t of Object.keys(marks)) marks[t][what] = (Date.now() - marks[t].t0) / 1000; };
  marks.A.heroAtSit = (await net(A)).me.screen; mark('sit');
  await A.click('.cf-prompt');
  let framesK = 0;
  if (FRAMES) {
    await A.clock.pauseAt(await A.evaluate(() => Date.now() + 400));
    for (let i = 0; i < 260; i++) {
      await A.clock.runFor(1000 / 15);
      const s = await net(A).catch(() => null);
      if (await tableOpen(A)) break;
      if (s && s.me.perch && s.me.perch.phase === 'sit') framesK = s.me.perch.k;
      if (s && s.me.perch && (s.me.perch.phase !== 'walk' || i % 3 === 0)) await crop(A, `F-sit-${String(i).padStart(3, '0')}-${s.me.perch.phase}-${s.me.perch.k}`, s.me.screen[0], s.me.screen[1], 220, 250);
    }
    await A.clock.resume();
  }
  const seen = [], bSaw = []; let n = 0, opened = false, kAtOpen = null, lastK = framesK;
  const t0 = Date.now();
  while (Date.now() - t0 < 12000) {
    const s = await net(A).catch(() => null);
    if (s) { seen.push(s.me); if (s.me.perch) lastK = s.me.perch.phase === 'sit' ? s.me.perch.k : lastK; }
    if (await tableOpen(A)) { opened = true; kAtOpen = lastK; mark('table'); break; }
    if (!PERF_ONLY && s && s.me.perch && s.me.perch.phase !== 'walk' && n < 40) await crop(A, `A-sit-${String(n++).padStart(2, '0')}`, s.me.screen[0], s.me.screen[1]);
    if (B) { const o = await net(B).catch(() => null); const ga = o && o.guests.find((g) => g.perch); if (ga) bSaw.push(ga.perch.phase + ':' + ga.perch.k); }
  }
  const sitting = seen.filter((m) => m.perch && m.perch.phase === 'sit');
  console.log(`  A: ${sitting.length} samples sitting, k ${sitting.map((m) => m.perch.k).join(',')}; table opened at k ${kAtOpen}`);
  check(opened, 'A: the table view opens');
  check(kAtOpen !== null && kAtOpen >= .99, `A: the table opens only once the sit has played out on the floor (k ${kAtOpen})`);
  if (!FRAMES) check(sitting.filter((m) => m.perch.k > .05 && m.perch.k < .95).length >= 2, 'A: the sit plays on the floor (samples in the middle of it)');
  await A.waitForSelector('#cs-bar', { timeout: 60000 });
  await sleep(1800);
  let r = null;
  for (let i = 0; i < 30; i++) { r = await room(A); if (r && r.chairs.some((c) => c.you && c.sat >= 1)) break; await sleep(200); }
  const me = r && r.chairs.find((c) => c.you);
  console.log('  A table view chair', JSON.stringify(me));
  check(!!me && me.sat >= 1 && !me.sitting, 'A: seated in the table view as it opens (no second sit there)');
  await A.screenshot({ path: SH + 'A-table-view.png' });
  await sleep(+(process.env.SETTLE || 0)); const tableSeated = await frames(A, 4000);
  console.log('PERF table view (seated, idle):', JSON.stringify(tableSeated));
  if (!PERF_ONLY && me && me.at) {
    const [x, y, H] = me.at;
    for (let i = 0; i < 4; i++) { await crop(A, `A-table-idle-${i}`, x, y, Math.round(H * 1.1), Math.round(H * 1.25)); await sleep(700); }
    // ---- seated actions: a bet, then hit and stand while the hand lasts ----
    const acts = new Set();
    const chairShots = async (tag, count, gap) => { for (let i = 0; i < count; i++) { const now = await actNow(); if (now) acts.add(now); await crop(A, `A-${tag}-${String(i).padStart(2, '0')}`, x, y, Math.round(H * 1.1), Math.round(H * 1.25)); await sleep(gap); } };
    const actNow = async () => ((await room(A)) || { chairs: [] }).chairs.find((c) => c.you)?.act ?? null;
    const tap = (sel) => A.evaluate((sel) => { const b = document.querySelector(sel); if (b) b.click(); return !!b; }, sel);
    console.log('  chip 25:', await tap('#cs-bar [data-chip="25"]:not([disabled])'));
    await sleep(250);
    const a1 = await actNow(); console.log('  after the bet chip lands, the act:', a1);
    if (a1) acts.add(a1);
    await chairShots('bet', 10, 110);
    await sleep(600); console.log('  place bet:', await tap('#cs-bar [data-a="bet"]:not([disabled])')); await sleep(2500);
    // the hand: hit once, then stand (as the buttons come up), watching the act until the result has played
    var did = new Set(); const tEnd = Date.now() + 14000;
    while (Date.now() < tEnd) {
      const act = await actNow(); if (act) acts.add(act);
      for (const a of ['hit', 'stand']) {
        if (did.has(a) || (a === 'stand' && !did.has('hit'))) continue;
        if (await tap(`#cs-bar [data-a="${a}"]:not([disabled])`)) { did.add(a); await sleep(200); const got = await actNow(); console.log(`  after ${a}: act ${got}`); if (got) acts.add(got); await chairShots(a, 8, 110); break; }
      }
      if ((acts.has('small_cheer') || acts.has('slump')) && did.size) break;
      await sleep(150);
    }
    await sleep(1500);
    const late = await actNow(); if (late) acts.add(late); console.log('  after the result: act', late);
    await chairShots('result', 8, 150);
    console.log('  seated acts seen:', [...acts].join(','));
    check(acts.has('place_bet'), 'A: the bet plays place_bet');
    const more = acts.has('tap_table') || acts.has('wave_flat') || acts.has('small_cheer') || acts.has('slump');
    if (!more && !did.size) console.log('  (the hand ended at once, a push or a blackjack: no hit, stand or win/loss act to see this time)');
    else check(more, 'A: a hit, stand or the result plays its seated action');
  }
  // ---- A gets up: stand_up on the floor, B sees it ----
  mark('up'); await A.keyboard.press('Escape');
  if (FRAMES) {
    await A.clock.pauseAt(await A.evaluate(() => Date.now() + 400));
    for (let i = 0; i < 60; i++) {
      await A.clock.runFor(1000 / 15);
      const s = await net(A).catch(() => null);
      if (s && s.me.perch) await crop(A, `F-up-${String(i).padStart(3, '0')}-${s.me.perch.phase}-${s.me.perch.k}`, s.me.screen[0], s.me.screen[1], 220, 250);
      if (s && !s.me.perch) break;
    }
    await A.clock.resume();
  }
  const up = []; let m = 0;
  for (let i = 0; i < 40; i++) {
    const s = await net(A).catch(() => null); if (s) up.push(s.me);
    if (!PERF_ONLY && s && i % 2 === 0) await crop(A, `A-up-${String(m++).padStart(2, '0')}`, s.me.screen[0], s.me.screen[1]);
    if (B) { const o = await net(B).catch(() => null); const ga = o && o.guests.find((g) => g.perch); if (ga) bSaw.push(ga.perch.phase + ':' + ga.perch.k); }
    await sleep(60);
  }
  const rising = up.filter((x) => x.perch && x.perch.phase === 'up' && x.perch.k > .05 && x.perch.k < .95);
  if (!FRAMES) check(rising.length >= 3, `A: stand_up plays on the floor (${rising.length} samples in the middle of it)`);
  if (B && !FRAMES) {
    console.log('  B saw A:', bSaw.join(' '));
    check(bSaw.some((x) => /^sit:0\.[1-9]/.test(x)), 'B: sees A sitting down (in the middle of the sit)');
    check(bSaw.some((x) => /^up:0\.[1-9]/.test(x)), 'B: sees A getting up (in the middle of the rise)');
  }
  mark('end');
  if (B) { const g = (await net(B)).guests; marks.B.seenA = g.map((x) => x.screen || null); }
  fs.writeFileSync(SH + 'marks.json', JSON.stringify(marks, null, 1));
  console.log('ERRORS', errors.length ? errors : 'none');
  console.log(fails.length ? `FAILED ${fails.length}: ${fails.join(' | ')}` : 'ALL OK');
  if (errors.length || fails.length) process.exitCode = 1;
  for (const c of b.contexts()) await c.close();
  await b.close();
})().catch((e) => { console.error('FAIL', e); console.log('ERRORS', errors); process.exit(1); });
