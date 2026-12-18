// Browser test of the walk as a mini-game (client/src/walkgame.ts, server migration 075): a walk under way opens the
// scene with the street in 2.5D; WASD (a drag stick on a phone) walks, Shift runs; a find on the way (coins, cash, a
// wallet, a tourist, a dog) is used with E (or its prompt) once the player reaches it and the server pays it, once; three different trips look different
// (screenshots). Screenshots go to the folder given as the first argument (desktop; "phone" as the second for a phone).
const { chromium } = require('playwright');
const { walkUp } = require('./steer.js');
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
    await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));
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
        // the last trip: the player walks as in the other modes: WASD / the arrows (a drag stick on a phone), no tap to walk
        const meNow = async () => JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.me || '{}'));
        const box = await p.$eval('#wg-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
        // a short push in a screen direction (dx, dy in -1..1): keys on a desktop, the drag stick (touch pointer events) on a phone
        const push = async (dx, dy, ms, run = false) => {
          if (!phone) {
            const ks = [dx > 0.3 && 'KeyD', dx < -0.3 && 'KeyA', dy > 0.3 && 'KeyS', dy < -0.3 && 'KeyW', run && 'ShiftLeft'].filter(Boolean);
            for (const k of ks) await p.keyboard.down(k);
            await p.waitForTimeout(ms);
            for (const k of ks) await p.keyboard.up(k);
            return;
          }
          const cx = box.x + box.w / 2, cy = box.y + box.h / 2, r = run ? 90 : 40, n = Math.hypot(dx, dy) || 1;
          await p.$eval('#wg-stage canvas', (c, [cx, cy, tx, ty, ms]) => new Promise((res) => {
            const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true }));
            ev('pointerdown', cx, cy); ev('pointermove', cx + (tx - cx) / 2, cy + (ty - cy) / 2); ev('pointermove', tx, ty);
            setTimeout(() => { ev('pointerup', tx, ty); res(); }, ms);
          }), [cx, cy, cx + dx / n * r, cy + dy / n * r, ms]);
        };
        // a tap on the pavement no longer walks anywhere
        const m0 = await meNow();
        const ahead = JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.ahead));
        if (phone) await p.touchscreen.tap(box.x + ahead.x, box.y + ahead.y); else await p.mouse.click(box.x + ahead.x, box.y + ahead.y);
        await p.waitForTimeout(1500);
        const mt = await meNow();
        if (Math.abs(mt.x - m0.x) > 0.5) throw new Error('a tap should not walk the player (WASD only)');
        // along the street (screen down-right is +x): walking, then running further in the same time
        await push(1, 0.5, 1500);
        const m1 = await meNow();
        await push(1, 0.5, 1500, true);
        const m2 = await meNow();
        console.log(dev, 'walked:', JSON.stringify(m0), '→', JSON.stringify(m1), '→ ran →', JSON.stringify(m2));
        if (!(m1.x > m0.x + 0.8)) throw new Error('WASD (or the stick) should walk the player along the street');
        if (!(m2.x - m1.x > (m1.x - m0.x) * 1.2)) throw new Error('Shift (or a long drag) should run');
        if (!w.find) { console.log(dev, 'no find on this trip'); break; }
        const cash0 = Number(PSQL(`SELECT cash FROM players WHERE id = ${id}`));
        const items0 = Number(PSQL(`SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id}`));
        // steer to the find (its spot on the screen against the player's) until the E prompt shows it, then use it
        const findOf = async () => JSON.parse(await p.$eval('#wg-stage', (e) => e.dataset.events || '[]')).find((e) => e.i === w.find.i);
        const findXY = async () => { let ev = await findOf(); for (let k = 0; !ev && k < 120; k++) { await push(1, 0.5, 900, true); ev = await findOf(); } if (!ev) throw new Error('the find never came into view'); return [ev.x, ev.y]; };
        await walkUp(p, '#wg-stage', phone, findXY, 14);
        let me = await meNow();
        for (let k = 0; me.near !== w.find.kind && k < 6; k++) { await walkUp(p, '#wg-stage', phone, findXY, 4).catch(() => {}); me = await meNow(); }
        if (me.near !== w.find.kind) throw new Error('never got within reach of the ' + w.find.kind + ' ' + JSON.stringify(me));
        const prompt = (await p.textContent('#wg-prompt')).trim();
        console.log(dev, 'prompt:', prompt);
        if (phone) await p.tap('#wg-prompt'); else await p.keyboard.press('e');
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
