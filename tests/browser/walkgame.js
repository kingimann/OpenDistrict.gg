// Browser test of the walk as a mini-game (client/src/walkgame.ts, server migration 075): a walk under way opens the
// pop-up with the street in 2.5D; the arrow keys change side; a find on the way (coins, cash, a wallet, a tourist, a
// dog) is tapped when the player reaches it and the server pays it, once; three different trips look different
// (screenshots). Screenshots go to the folder given as the first argument (desktop; "phone" as the second for a phone).
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const phone = process.argv[3] === 'phone';
const dev = phone ? 'phone' : 'desktop';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGOPTIONS: '-c search_path=openwar,public,extensions', PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev' } }).toString().trim();
const RADIUS = PSQL("SELECT value FROM settings WHERE key = 'start.radius_m'");
PSQL("UPDATE settings SET value = '1' WHERE key = 'start.radius_m'");
// a walk for the player along Test Street (about 600 m), under way long enough that any find could be walked to
function walk(id, seedTrip) {
  PSQL(`UPDATE trips SET status = 'cancelled' WHERE player_id = ${id} AND status = 'moving'`);
  const t = PSQL(`INSERT INTO trips (player_id, mode, route, length_m, from_pt, to_pt, to_label, depart_at, arrive_at, idem_key)
    SELECT ${id}, 'walk', ST_SetSRID(ST_MakeLine(ST_MakePoint(-79.3870, 43.6498), ST_MakePoint(-79.3800, 43.6498)), 4326), 600,
      ST_SetSRID(ST_MakePoint(-79.3870, 43.6498), 4326), ST_SetSRID(ST_MakePoint(-79.3800, 43.6498), 4326), 'Larkspur Trust',
      now(), now() + interval '10 minutes', 'wg-${seedTrip}-' || floor(random() * 1e9) RETURNING id`);
  const evs = JSON.parse(PSQL(`SELECT walk_events(t) FROM trips t WHERE id = ${t}`));
  // (the last trip prefers a bin to search, to show it; else any find)
  const find = (seedTrip === 2 && evs.find((e) => e.kind === 'bin')) || evs.find((e) => ['coin', 'cash', 'wallet', 'tourist', 'item', 'bin'].includes(e.kind));
  if (find) {   // move the trip's start back so the find is in reach
    PSQL(`UPDATE trips SET depart_at = now() - make_interval(secs => 600 * ${find.at - 0.01} / (1 - ${find.at - 0.01})),
          arrive_at = now() + make_interval(secs => 600) WHERE id = ${t}`);
  }
  return { t, find, evs };
}
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await p.addInitScript(() => localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)));
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    try {
      const name = 'walker' + Date.now() % 100000;
      await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
      await p.fill('#auth-user', name); await p.fill('#auth-pass', 'walker-password-1');
      await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
      const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
      PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3870, 43.6498), 4326), cash = 100 WHERE id = ${id}`);
      // three trips: each its own street, weather and things on the way
      const looks = [];
      for (let k = 0; k < 3; k++) {
        const w = walk(id, k);
        await p.reload(); await p.waitForSelector('#stats:not([hidden])');
        await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 }).catch(() => {});
        await p.waitForSelector('#walkgame .wg-stage canvas', { timeout: 15000 });
        await p.waitForTimeout(2000);
        const sub = (await p.textContent('#wg-sub')).trim();
        looks.push(sub);
        console.log(dev, `trip ${k + 1}:`, sub, '|', w.evs.map((e) => e.kind).join(', '));
        await p.screenshot({ path: `${out}/walk-${k + 1}-${dev}.png` });
        if (k < 2) continue;
        // the last trip: as in a shop, the player walks where they are told: a tap on the pavement ahead
        const meNow = async () => JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.me || '{}'));
        const box = await p.$eval('#wg-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        const tap = async (x, y) => { if (phone) await p.touchscreen.tap(box.x + x, box.y + y); else await p.mouse.click(box.x + x, box.y + y); };
        const m0 = await meNow();
        const ahead = JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.ahead));
        await tap(ahead.x, ahead.y);
        await p.waitForTimeout(4000);
        const m1 = await meNow();
        console.log(dev, 'walked where tapped:', JSON.stringify(m0), '→', JSON.stringify(m1));
        if (!(m1.x > m0.x + 6)) throw new Error('a tap on the pavement should walk the player there');
        if (!w.find) { console.log(dev, 'no find on this trip'); break; }
        const cash0 = Number(PSQL(`SELECT cash FROM players WHERE id = ${id}`));
        const items0 = Number(PSQL(`SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id}`));
        // walk along until the find is on the screen, then tap it: the player walks over and takes it
        const onScreen = async () => (JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.events || '[]')).find((e) => e.i === w.find.i && e.x > 20 && e.x < box.w - 20 && e.y > 20 && e.y < box.h - 20));
        let ev = await onScreen();
        for (let k = 0; !ev && k < 40; k++) {
          const a = JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.ahead));
          await tap(a.x, a.y); await p.waitForTimeout(2500); ev = await onScreen();
        }
        if (!ev) throw new Error('the find never came into view');
        if (phone) await p.touchscreen.tap(box.x + ev.x, box.y + ev.y); else await p.mouse.click(box.x + ev.x, box.y + ev.y);
        await p.waitForSelector('#wg-toast.show:not(.bad)', { timeout: 20000 });
        const said = (await p.textContent('#wg-toast')).trim();
        const cash1 = Number(PSQL(`SELECT cash FROM players WHERE id = ${id}`));
        console.log(dev, `the ${w.find.kind}:`, said, '| cash', cash0, '→', cash1);
        if (['bin', 'item'].includes(w.find.kind)) {
          const items1 = Number(PSQL(`SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id}`));
          console.log(dev, 'things in the pockets:', items0, '→', items1);
          if (!(items1 === items0 + 1 || /rubbish/.test(said))) throw new Error('a find should be in the pockets (or the bin empty)');
        } else if (cash1 !== cash0 + Math.min(w.find.amount, 100000)) throw new Error('the server should have paid ' + w.find.amount);
        await p.waitForTimeout(400);
        await p.screenshot({ path: `${out}/walk-find-${dev}.png` });
        // once only
        const again = await p.evaluate(async ([t, i]) => (await fetch('/api/travel/claim', { method: 'POST', headers: { Authorization: 'Bearer ' + localStorage.getItem('openwar.token'), 'Content-Type': 'application/json' }, body: JSON.stringify({ trip: t, i }) })).json(), [w.t, w.find.i]);
        console.log(dev, 'again:', again.error);
        if (again.error !== 'already done') throw new Error('a find is paid once');
      }
      if (new Set(looks).size < 2) throw new Error('three trips should not all look the same');
      await p.click('#wg-close');
      await p.waitForSelector('#walkgame', { state: 'detached' });
      await p.waitForSelector('#travel-watch:not([hidden])');
      await p.click('#travel-watch');
      await p.waitForSelector('#walkgame .wg-stage canvas', { timeout: 10000 });
      console.log(dev, 'closed and opened again from the travel bar');
      console.log(dev, 'errors', JSON.stringify(errs));
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    } catch (e) { await p.screenshot({ path: `${out}/walk-fail-${dev}.png` }); throw e; }
  } finally {
    PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
    await b.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
