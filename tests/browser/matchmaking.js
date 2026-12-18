const { chromium } = require('playwright');
// End-to-end test of Find match (client/src/extract/matchmaking.ts, gameserver/src/queue.ts): the OkayScript server
// (BASE) and the game server (GS, run with OPENWAR_API=BASE) must be running. Two guests pick Find match in the zombie
// lobby, both see the queue, then the match lobby with both names, ready up and land in the same zombie match on the
// game server; a third cancels from the queue; two raiders do the same in the extraction lobby and get the same room
// in their addresses. Screenshots to the folder given first.
const path = require('node:path'), fs = require('node:fs');
const BASE = process.env.BASE || 'http://127.0.0.1:18321/', GS = process.env.GS || 'ws://127.0.0.1:18331';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 250) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f().catch(() => null); if (v) return v; await sleep(step); } return v; };
const errors = [];

async function guest(b, tag, mobile = false) {
  const ctx = await b.newContext(mobile ? { viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  // page files from disk (the local API's per-address limit counts them; production serves them from GitHub Pages)
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
  return { p, tag };
}
async function lobby(P, page) {
  await P.p.goto(`${BASE}${page}?gs=${encodeURIComponent(GS)}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await P.p.waitForSelector('.zl [data-play="match"]', { timeout: 60000 });
  await P.p.click('.zl [data-play="match"]');
  await P.p.click('.zl [data-go]');
}
const text = (P) => P.p.evaluate(() => document.querySelector('.mm')?.textContent ?? '');

(async () => {
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    console.log('zombies: Find match');
    const A = await guest(b, 'A'), B = await guest(b, 'B'), C = await guest(b, 'C', true);
    await lobby(A, 'zombies.html');
    const s1 = await until(async () => /Searching/.test(await text(A)) && /1\s*of 4/.test(await text(A)), 15000);
    ok(s1, 'A sees "Searching… 1 of 4"');
    await A.p.screenshot({ path: SH + 'mm-searching.png' });
    await lobby(C, 'zombies.html');
    const s2 = await until(async () => /2\s*of 4/.test(await text(A)), 10000);
    ok(s2, 'when C queues, A sees 2 of 4 at once');
    await C.p.screenshot({ path: SH + 'mm-searching-phone.png' });
    await C.p.click('.mm [data-cancel]');
    const back = await until(async () => !(await C.p.$('.mm')) && !!(await C.p.$('.zl [data-go]')) && /1\s*of 4/.test(await text(A)), 10000);
    ok(back, 'C cancels: back in the zombie lobby, and A sees 1 of 4 again');
    const counts = await until(async () => /searching/.test(await C.p.evaluate(() => document.querySelector('.zl [data-play="match"]')?.innerText ?? '')), 12000);
    ok(counts, `the lobby shows the live count on Find match ("${(await C.p.evaluate(() => document.querySelector('.zl [data-play="match"] small')?.innerText ?? '')).trim()}")`);
    await lobby(B, 'zombies.html');
    // two of four: after the fill time (30 s) they become a match lobby together
    const lob = await until(async () => /Get ready|Starting/.test(await text(A)) && /Get ready|Starting/.test(await text(B)), 45000, 500);
    ok(lob, 'after the fill time, A and B are put in a match lobby together');
    const names = await text(A);
    ok((names.match(/Not ready|Ready/g) || []).length >= 2, 'the match lobby lists both players');
    await A.p.screenshot({ path: SH + 'mm-lobby.png' });
    await A.p.keyboard.press('Enter'); await B.p.click('.mm [data-ready]');
    const t0 = Date.now();
    const gone = await until(async () => /room=mm/.test(A.p.url()) && /room=mm/.test(B.p.url()), 15000);
    ok(gone && Date.now() - t0 < 8000, `both ready: the match starts in ${((Date.now() - t0) / 1000).toFixed(1)} s, not the whole lobby time`);
    const ra = new URL(A.p.url()).searchParams.get('room'), rb = new URL(B.p.url()).searchParams.get('room');
    ok(ra && ra === rb, `both have the same private room (${ra})`);
    const live = await until(async () => {
      const [na, nb] = await Promise.all([A.p.evaluate(() => document.querySelector('.xr')?.net?.()), B.p.evaluate(() => document.querySelector('.xr')?.net?.())]);
      return na?.state === 'live' && nb?.state === 'live' && na.match === nb.match && na;
    }, 90000, 500);
    ok(!!live, `both are in the same zombie match on the game server (${live?.match})`);
    const peers = await until(async () => (await A.p.evaluate(() => document.querySelector('.xr').state().peers.length)) === 1, 20000);
    ok(peers, 'A sees B in the match');
    await A.p.screenshot({ path: SH + 'mm-in-match.png' });

    console.log('extraction: Find match');
    await lobby(A, 'extraction.html'); await lobby(C, 'extraction.html');
    const xs = await until(async () => /2\s*of 6/.test(await text(A)), 10000);
    ok(xs, 'two raiders searching: "2 of 6"');
    const xl = await until(async () => /Get ready|Starting/.test(await text(C)), 45000, 500);
    ok(xl, 'after the fill time, a match lobby for the raid');
    await C.p.screenshot({ path: SH + 'mm-lobby-phone.png' });
    await A.p.click('.mm [data-ready]'); await C.p.click('.mm [data-ready]');
    const xg = await until(async () => /room=mm/.test(A.p.url()) && /room=mm/.test(C.p.url()), 15000);
    const xa = new URL(A.p.url()).searchParams.get('room'), xc = new URL(C.p.url()).searchParams.get('room');
    ok(xg && xa === xc && /extraction/.test(A.p.url()), `both raiders get the same room (${xa})`);
    const raid = await until(async () => !!(await A.p.evaluate(() => document.querySelector('.xr')?.state?.())), 60000, 500);
    ok(raid, 'the raid opens');
    const stats = await (await fetch(GS.replace(/^ws/, 'http') + '/mm/stats')).json();
    ok(stats.waves.searching === 0 && stats.extract.searching === 0, `nobody left in the queues (${JSON.stringify(stats)})`);
  } catch (e) { fail++; console.log('  FAIL  exception', e); }
  ok(errors.length === 0, `no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  await b.close();
  console.log(`${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
