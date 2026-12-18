const { chromium } = require('playwright');
// Prone, crawl and the eight-direction weapons as a player and a co-op partner see them (zombie mode's test zone, two
// guests in one room over the stand-in relay of tests/browser/netrelay.js; page files straight from disk):
// 1. A lies down (X) and crawls in all eight directions: the stroke follows the travel, the distance crawled drives
//    its clock frame by frame, and B sees A crawl the same way (the stroke's travel and phase from A's snapshots,
//    never flipping back and forth).
// 2. A crawls east with the pistol while firing west: travel and aim stay independent, the shots go out, B sees A
//    firing from the ground.
// 3. A stands and attacks with fists, knuckles, bat, pipe, axe and the pistol in four directions; B sees each with
//    the weapon A held (the axe on the bat's clock with its own artwork).
// Every frame either page draws during a move is kept (a crop around A, in the page itself) and written to the folder
// given first: <n>-<what>-A.png (A's page) and -B.png (B's view of A), one strip per move.
const path = require('node:path'), fs = require('node:fs');
const { useRelay } = require('./netrelay.js');
const BASE = process.env.BASE || 'http://127.0.0.1:18080/', SH = (process.argv[2] || '.') + '/';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 100) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f(); if (v) return v; await sleep(step); } return v; };
const errors = [];
const DIRS = ['S', 'SE', 'E', 'NE', 'N', 'NW', 'W', 'SW'];
// one stroke pair of the crawl in tiles (game.ts CRAWL_TILES: 128 wardrobe units of a 428-unit rig drawn .56 * 1.95 tiles tall)
const CRAWL = 128 * Math.SQRT2 * .56 * 1.95 / 428;
const KEYS = [['s'], ['s', 'd'], ['d'], ['w', 'd'], ['w'], ['w', 'a'], ['a'], ['s', 'a']];   // (screen directions: rows 0-7)

async function page(b, tag, room) {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  await useRelay(ctx, tag);
  await ctx.route((u) => u.href.startsWith(BASE) && !u.pathname.startsWith('/api/') && !u.pathname.endsWith('/config.json'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  // no stand-in inventory (its item list never arrives): the test zone's own armoury, where every weapon stays in hand
  // as picked (with an inventory the held slot decides, and the axe is not an inventory item)
  await ctx.route((u) => u.pathname.endsWith('/data/item-kinds.json'), (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem('ow.xr.zoom', '1.8'); } catch { /* */ } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(`${BASE}zombies.html?test=1&room=${room}`, { waitUntil: 'domcontentloaded', timeout: 150000 });
  await p.waitForFunction(() => document.querySelector('.xr')?.state, null, { timeout: 150000 });
  await until(async () => !(await p.evaluate(() => document.getElementById('bd-loading'))), 30000, 300);
  await p.evaluate(() => { const t = document.getElementById('xr-test'); [...t.querySelectorAll('button')].find((b) => /Can't die: off/.test(b.textContent))?.click(); });
  return p;
}
const st = (p) => p.evaluate(() => document.querySelector('.xr').state());
const xr = (p, fn, arg) => p.evaluate(([fn, arg]) => document.querySelector('.xr')[fn](...arg), [fn, arg]);
// the weapon in the hands, as the inventory's buttons set it ("gun": the pistol out)
const equip = (p, id) => p.evaluate((id) => { const el = document.getElementById('xr-zinv'), b = document.createElement('button'); b.dataset.zequip = id; el.appendChild(b); b.click(); b.remove(); el.hidden = true; }, id);
// both keys of a diagonal in the same instant (one keyboard.down after another can be a frame or more apart)
const press = (p, keys, down) => p.evaluate(([keys, down]) => { for (const k of keys) window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { key: k, code: 'Key' + k.toUpperCase(), bubbles: true })); }, [keys, down]);
// Every frame the page draws for `ms`: A's state (own: true) or B's view of A (the first peer), and a crop of the
// canvas around A (the camera centres the page's own player: game.ts setView).
function record(p, own, ms, keep = 12) {
  return p.evaluate(([own, ms, keep]) => new Promise((done) => {
    const root = document.querySelector('.xr'), c = root.querySelector('canvas'), r = c.getBoundingClientRect(), k = c.width / r.width;
    const TW = Math.max(54, Math.min(96, Math.min(r.width, r.height * 1.6) / 11)) * Number(localStorage.getItem('ow.xr.zoom') || 1);
    const w = TW * 3.2, h = TW * 2.4, frames = [], shots = [], t0 = performance.now();
    const tick = () => {
      const s = root.state(), pr = s.peers[0], who = own ? s : pr;
      if (who) {
        const dx = who.x - s.x, dy = who.y - s.y, x = r.width / 2 + (dx - dy) * TW / 2, y = r.height * 0.56 + (dx + dy) * TW / 4;
        frames.push({ t: performance.now() - t0, pose: own ? root.pose() : null, x: who.x, y: who.y, row: own ? s.row : pr.row,
          crawl: own ? s.crawlGain : pr.crawlGain, cycle: who.crawlCycle, travel: who.crawlTravel, prone: own ? s.prone?.mode ?? null : pr.prone, act: own ? s.act : pr.act, actRow: own ? null : pr.actRow, weapon: own ? s.weapon : pr.actWeapon ?? pr.held });
        const cv = document.createElement('canvas'); cv.width = Math.round(w); cv.height = Math.round(h);
        cv.getContext('2d').drawImage(c, (x - w / 2) * k, (y - h * 0.62) * k, w * k, h * k, 0, 0, cv.width, cv.height);
        shots.push(cv);
      }
      if (performance.now() - t0 < ms) requestAnimationFrame(tick);
      else {
        // an even spread of the frames drawn, as one strip
        const pick = shots.length <= keep ? shots.map((_, i) => i) : Array.from({ length: keep }, (_, i) => Math.round(i * (shots.length - 1) / (keep - 1)));
        const strip = document.createElement('canvas'); strip.width = Math.round(w) * pick.length; strip.height = Math.round(h);
        const g = strip.getContext('2d'); pick.forEach((n, i) => g.drawImage(shots[n], i * Math.round(w), 0));
        done({ frames, strip: pick.length ? strip.toDataURL('image/png') : null });
      }
    };
    requestAnimationFrame(tick);
  }), [own, ms, keep]);
}
// A spot near the start where A can crawl 1.6 tiles every way without touching anything (teleport resolves a point
// out of whatever it is in: a point that stays put is open)
async function open(p) {
  const s = await st(p);
  return p.evaluate(([x0, y0]) => {
    const xr = document.querySelector('.xr'), clear = (x, y) => { xr.teleport(x, y); const q = xr.state(); return Math.hypot(q.x - x, q.y - y) < 1e-3; };
    for (let r = 0; r < 14; r += 0.5) for (let a = 0; a < 16; a++) {
      const x = x0 + r * Math.cos(a * Math.PI / 8), y = y0 + r * Math.sin(a * Math.PI / 8);
      let ok = clear(x, y);
      for (let d = 0; ok && d < 8; d++) for (let k = 1; ok && k <= 8; k++) { const t = k * 0.25, ang = d * Math.PI / 4; ok = clear(x + t * Math.cos(ang) * 1.2, y + t * Math.sin(ang) * 1.2); }
      if (ok) { xr.teleport(x, y); return { x, y }; }
    }
    xr.teleport(x0, y0); return { x: x0, y: y0 };
  }, [s.x, s.y]);
}
let shot = 0;
// both pages recording while `act` runs on A; strips to the folder
// (B a while longer: B draws A from snapshots a little in the past, and on a busy machine that can be a second)
async function watch(A, B, name, ms, act, msB = ms + 1500) {
  const ra = record(A, true, ms), rb = record(B, false, msB, Math.round(12 * msB / ms));
  await sleep(30); await act();
  const [a, b] = await Promise.all([ra, rb]);
  const n = String(++shot).padStart(3, '0');
  for (const [tag, r] of [['A', a], ['B', b]]) if (r.strip) fs.writeFileSync(`${SH}${n}-${name}-${tag}.png`, Buffer.from(r.strip.split(',')[1], 'base64'));
  return [a.frames, b.frames];
}

(async () => {
  fs.mkdirSync(SH, { recursive: true });
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  const room = 'pr' + Math.random().toString(36).slice(2, 7);
  try {
    const A = await page(b, 'A', room), B = await page(b, 'B', room);
    ok(await until(async () => (await st(A)).peers.length === 1 && (await st(B)).peers.length === 1, 20000), 'A and B see each other');
    for (const p of [A, B]) await xr(p, 'calm', []);
    // open pavement, clear of the truck and the lamp posts, with room to crawl a tile every way; B back and to the
    // side, so A is in B's view
    const s0 = await open(A);
    console.log(`   open ground at ${s0.x.toFixed(2)}, ${s0.y.toFixed(2)}`);
    // (and until B's view of A has glided there and stopped, so the next move starts from rest on both pages)
    const home = async () => {
      await xr(A, 'teleport', [s0.x, s0.y]); await xr(B, 'teleport', [s0.x - 1.6, s0.y + 1.6]);
      let still = 0;
      await until(async () => { const p = (await st(B)).peers[0]; still = p && Math.hypot(p.x - s0.x, p.y - s0.y) < 0.02 ? still + 1 : 0; return still >= 4; }, 8000);
    };
    await home();
    await A.mouse.move(640, 300);
    await equip(A, 'fists'); await sleep(600);

    // ---- 1. prone and crawl, eight directions ----
    console.log('prone and crawl: eight directions, A and as B sees A');
    const [ld] = await watch(A, B, 'lowdown', 1600, () => A.keyboard.press('x'));
    ok(ld.some((f) => f.prone === 'lowdown') && (ld.at(-1).prone === 'prone' || await until(async () => (await st(A)).prone?.mode === 'prone', 2000)), `A goes down and lies prone (${[...new Set(ld.map((f) => f.prone))].join(' > ')})`);
    ok(await until(async () => (await st(B)).peers[0]?.prone === 'prone', 3000), 'B sees A prone');
    const travelOk = [], remoteOk = [], perTile = [], flips = [];
    for (let r = 0; r < 8; r++) {
      await home();
      // (A lets go when A's own recording ends, so B's longer one also covers the stop)
      let up;
      const [fa, fb] = await watch(A, B, `crawl-${DIRS[r]}`, 2000, async () => { await press(A, KEYS[r], true); up = sleep(1900).then(() => press(A, KEYS[r], false)); });
      await up;
      const moving = fa.filter((f) => f.crawl >= 1);
      travelOk.push(moving.length > 3 && moving.every((f) => f.travel === r));
      // the stroke advances by the ground crawled each frame (wrapping at 1)
      let ph = 0, dist = 0, worst = 0;
      for (let i = 1; i < fa.length; i++) {
        if (!(fa[i].crawl >= 1 && fa[i - 1].crawl >= 1)) continue;
        const d = (fa[i].cycle - fa[i - 1].cycle + 1) % 1, m = Math.hypot(fa[i].x - fa[i - 1].x, fa[i].y - fa[i - 1].y);
        ph += d; dist += m; if (m > 1e-4) worst = Math.max(worst, Math.abs(d - m / CRAWL) / (m / CRAWL));
      }
      perTile.push({ dir: DIRS[r], perTile: ph / Math.max(1e-6, dist), dist, worst, n: moving.length });
      // B: once B has A heading this way, the stroke it draws keeps A's travel every frame (no flip from a jittery
      // step). (Its first frames can still show the glide B was finishing.)
      const at = fb.findIndex((f) => f.crawl > 0.5 && f.travel === r), seen = at < 0 ? [] : fb.slice(at).filter((f) => f.crawl > 0.5);
      const wrong = seen.filter((f) => f.travel !== r).length;
      remoteOk.push(seen.length > 1 && wrong === 0);
      flips.push(`${DIRS[r]} ${wrong}/${seen.length}`);
      if (wrong || !seen.length || process.env.VERBOSE) console.log(`   ${DIRS[r]} A frames:`, fa.map((f) => `${f.travel}@${f.x.toFixed(2)},${f.y.toFixed(2)} g${f.crawl.toFixed(2)}`).join(" "), `\n   ${DIRS[r]} B frames:`, fb.map((f) => `${f.travel}@${f.x.toFixed(2)},${f.y.toFixed(2)} g${f.crawl.toFixed(2)}`).join(' '));
      await sleep(300);
    }
    ok(travelOk.every(Boolean), `A's crawl stroke follows the travel in all eight directions (${travelOk.map((v, i) => DIRS[i] + (v ? '' : '✗')).join(' ')})`);
    ok(remoteOk.every(Boolean), `B sees A's stroke travel the same way in every frame, all eight directions (frames off after B picked up the heading: ${flips.join(', ')})`);
    console.log('   strokes per tile crawled (want ' + (1 / CRAWL).toFixed(3) + '):', perTile.map((s) => `${s.dir} ${s.perTile.toFixed(3)} over ${s.dist.toFixed(2)} tiles in ${s.n} frames`).join(' · '));
    ok(perTile.every((s) => s.n > 3 && s.dist > 0.1 && Math.abs(s.perTile * CRAWL - 1) < 0.02 && s.worst < 0.05), 'the stroke is driven by the distance crawled, frame by frame, in every direction');
    const still = await until(async () => { const s = await st(A); return s.prone?.mode === 'prone' && s.crawlGain === 0 ? s : null; }, 2000);
    ok(!!still, 'released, A settles back to lying still (the stroke eases out)');

    if (process.env.ONLY === 'crawl') throw new Error('ONLY=crawl: stopping after the crawl');
    // ---- 2. crawl one way, fire another ----
    console.log('crawl east, fire west with the pistol');
    await equip(A, 'gun'); await home();
    await A.mouse.move(640 - 260, 800 * 0.56 - 20);   // (west of A)
    const mag0 = (await xr(A, 'gun', [])).mag;
    await press(A, ['d'], true); await sleep(350);
    const [cfa, cfb] = await watch(A, B, 'crawl-E-fire-W', 1500, async () => { for (let k = 0; k < 4; k++) { await A.mouse.down(); await A.mouse.up(); await sleep(330); } });
    await press(A, ['d'], false);
    const fired = mag0 - (await xr(A, 'gun', [])).mag;
    const crawling = cfa.filter((f) => f.crawl >= 1);
    ok(crawling.length > 3 && crawling.every((f) => f.travel === 2 && f.row === 6), `crawling east while aiming west: the stroke travels E, the body and pistol face W (${crawling.length} frames)`);
    ok(fired >= 3 && cfa.some((f) => f.act === 'pistolfire'), `shots fired from the ground while crawling (${fired})`);
    console.log('   B frames:', cfb.map((f) => `${f.travel}/${f.row}/${f.act}/${f.weapon}/${f.prone}/g${f.crawl.toFixed(2)}`).join(' '));
    ok(cfb.some((f) => f.act === 'pistolfire' && f.prone === 'prone' && f.weapon === 'pistol' && f.row === 6) && cfb.filter((f) => f.crawl > .5).every((f) => f.travel === 2), 'B sees A crawl east and fire west from the ground');
    await A.keyboard.press('x');
    ok(await until(async () => !(await st(A)).prone, 3000), 'A gets up (X)');
    await sleep(600);

    // ---- 3. each weapon in four directions ----
    console.log('weapons: four directions each, A and as B sees A');
    const AIMS = [[0, [1, 1]], [2, [1, -1]], [4, [-1, -1]], [6, [-1, 1]]];   // (row, ground vector)
    const want = { fists: ['punch', 'fists'], knuckles: ['punch', 'knuckles'], bat: ['batswing', 'bat'], pipe: ['pipeswing', 'pipe'], axe: ['batswing', 'axe'] };
    for (const w of Object.keys(want)) {
      await equip(A, w); await sleep(400);
      const rows = [], remote = [];
      for (const [row, [gx, gy]] of AIMS) {
        await home();
        const s = await st(A);
        const [fa, fb] = await watch(A, B, `${w}-${DIRS[row]}`, 900, () => xr(A, 'punchAt', [s.x + gx, s.y + gy]));
        const poses = fa.map((f) => f.pose).filter((q) => /punch|swing/.test(q));
        rows.push(poses.length > 0 && poses.every((q) => q.endsWith(':' + row)));
        remote.push(fb.some((f) => f.act === want[w][0] && f.weapon === want[w][1] && f.actRow === row));   // (the way the blow is drawn: the act's row)
        await sleep(500);
      }
      ok(rows.every(Boolean), `${w}: A's attack is drawn facing each of S, E, N, W (${rows})`);
      ok(remote.every(Boolean), `${w}: B sees A's ${want[w][0]} with the ${want[w][1]} facing each way (${remote})`);
    }
    // the pistol: one shot each way, aimed with the mouse
    await equip(A, 'gun'); await sleep(400);
    const prow = [], premote = [];
    for (const [row, [gx, gy]] of AIMS) {
      await home();
      await A.mouse.move(640 + (gx - gy) * 155, 800 * 0.56 + (gx + gy) * 78 - 30);
      await sleep(200);
      const m0 = (await xr(A, 'gun', [])).mag;
      const [fa, fb] = await watch(A, B, `pistol-${DIRS[row]}`, 900, async () => { await A.mouse.down(); await A.mouse.up(); });
      const m1 = (await xr(A, 'gun', [])).mag;
      prow.push(m1 === m0 - 1 && fa.some((f) => f.row === row) && fa.every((f) => f.row === row || f.act !== 'pistolfire'));
      if (!prow.at(-1)) console.log(`   pistol ${DIRS[row]}: mag ${m0} -> ${m1}, A frames`, fa.map((f) => `${f.row}/${f.act}`).join(' '));
      premote.push(fb.some((f) => f.act === 'pistolfire' && f.weapon === 'pistol' && f.row === row));
      await sleep(400);
    }
    ok(prow.every(Boolean), `pistol: A fires facing each of S, E, N, W (${prow})`);
    ok(premote.every(Boolean), `pistol: B sees each shot facing the same way (${premote})`);
    ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  } catch (e) { fail++; console.log('  FAIL  threw', e); }
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
