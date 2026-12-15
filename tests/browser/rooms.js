// Browser test of the rooms inside every kind of place (client/src/rooms.ts, opened by visit.ts as the bank is): each
// kind's room opens, and every kind of counter in it, tapped, walks the player there and opens its sheet, whose main
// button calls the service it stands for: the shop (the inventory's shop pane), training, jobs and vehicles (the game
// menu), the phone, the police desk, the job board, the hospital's treatment, a drink or a sit-down (POST
// /api/places/use), a notice to read. The server is stubbed (recorded calls): the services themselves have their own
// tests. Screenshots of every room go to the folder given as the first argument (desktop; "phone" as the second).
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const phone = process.argv[3] === 'phone';
const dev = phone ? 'phone' : 'desktop';
const KINDS = ['food', 'shop', 'gas', 'garage', 'chop', 'hospital', 'police', 'pawn', 'black', 'jobs', 'phone', 'cars', 'bikes',
  'gym', 'boxing', 'track', 'library', 'university', 'school', 'social'];
// what the main button of each kind of counter should do: [kind of call, what it names]
const EXPECT = {
  shop: ['shop', 1], train: ['menu', 'training'], jobs: ['menu', 'activities'], vehicles: ['menu', 'vehicles'], phone: ['phone'],
  pay: ['post', 'pay'], errand: ['post', 'errand'], look: ['post', 'look'], water: ['post', 'water'], rest: ['post', 'rest'],
  treat: ['post', '/api/empire/hospital/treat'], info: ['note'],
  shelf: ['post', 'counter'], till: ['post', 'counter'], pump: ['post', 'pump'], inside: ['room', 'Till'],
};
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  let fail = 0, pass = 0;
  const ok = (cond, what) => { if (cond) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
  try {
    await p.goto('http://127.0.0.1:18080/walk.html');
    await p.waitForTimeout(400);
    const enter = (kind) => p.evaluate(async (kind) => {
      (await import('/dist/walkgame.js')).closeWalk();
      const V = await import('/dist/visit.js');
      V.leave();
      window.__calls = [];
      const rec = (c) => window.__calls.push(c);
      V.enterPlace({ id: 1, name: 'Test ' + kind, kind }, {
        post: async (path, body) => { rec({ k: 'post', path, action: body.action });
          return { line: 'Done.', cash: 100, bank: 0, task: null, stock: [{ kind: 'water', label: 'Bottle of water', icon: 'bottle', qty: 5, price: 2, use: 'drink', hunger: 0, thirst: 35, energy: 0, health: 0 }],
            pockets: [], wallet: { cash: 100, debit: null, credit: null }, store: null, vehicles: [], priceL: 1.7, yesterday: 1.6, spillMax: 3 }; },
        get: async () => ({ cost: 42, vitals: { health: 60 } }), key: () => 'k' + Math.random(), money: () => ({ cash: 100, bank: 0 }),
        onMoney() {}, openMenu: (id) => rec({ k: 'menu', id }), look: () => ({ body: 1 }), message: (e) => String(e),
        openShop: (v) => rec({ k: 'shop', v }), openPhone: () => rec({ k: 'phone' }), onTask() {}, refresh() {},
      });
    }, kind);
    const things = async () => JSON.parse(await p.$eval('#vi-stage', (e) => e.dataset.things || '[]'));
    const box = async () => p.$eval('#vi-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    for (const kind of KINDS) {
      console.log(dev, kind);
      await enter(kind);
      await p.waitForFunction(() => JSON.parse(document.getElementById('vi-stage')?.dataset.things || '[]').length >= 1, null, { timeout: 8000 });
      await p.waitForTimeout(900);
      await p.screenshot({ path: `${out}/room-${kind}-${dev}.png` });
      // someone to talk to
      const people = JSON.parse(await p.$eval('#vi-stage', (e) => e.dataset.people || '[]'));
      ok(people.length >= 1, `${kind}: ${people.map((q) => `${q.name} (${q.role})`).join(', ')}`);
      const codes = [...new Set((await things()).map((t) => t.use))];
      ok(codes.length >= 2, `${kind}: ${codes.length} kinds of thing to use (${codes.join(', ')})`);
      for (const code of codes) {
        if (!EXPECT[code]) { ok(false, `${kind}: an unknown use "${code}"`); continue; }
        await enter(kind);
        await p.waitForTimeout(600);
        const bx = await box();
        // the thing, on screen (a phone: the room may be wider than the screen; the camera follows the player)
        const nearest = async () => (await things()).filter((x) => x.use === code).sort((a, c) => Math.abs(a.x - bx.w / 2) - Math.abs(c.x - bx.w / 2))[0];
        let t = await nearest();
        // off the edge (a phone): drag the room until it shows, as a player would (as tests/browser/inside.js)
        for (let i = 0; i < 4 && (t.x < 30 || t.x > bx.w - 30); i++) {
          const by = Math.min(bx.w * 0.6, Math.abs(bx.w / 2 - t.x)) * Math.sign(bx.w / 2 - t.x), yy = bx.y + bx.h * 0.85;
          await p.mouse.move(bx.x + bx.w / 2, yy); await p.mouse.down();
          await p.mouse.move(bx.x + bx.w / 2 + by / 2, yy, { steps: 4 }); await p.mouse.move(bx.x + bx.w / 2 + by, yy, { steps: 4 });
          await p.mouse.up(); await p.waitForTimeout(500);
          t = await nearest();
        }
        const x = Math.max(8, Math.min(bx.w - 8, t.x)), y = Math.max(8, Math.min(bx.h - 8, t.y));
        if (phone) await p.touchscreen.tap(bx.x + x, bx.y + y); else await p.mouse.click(bx.x + x, bx.y + y);
        try {
          if (code === 'inside') await p.waitForFunction(() => JSON.parse(document.getElementById('vi-stage').dataset.things || '[]').some((x) => x.label === 'Till'), null, { timeout: 9000 });
          else await p.waitForSelector('#vi-sheet:not([hidden])', { timeout: 9000 });
        } catch {
          ok(false, `${kind}: tapping "${t.label}" (${code}) opened nothing`); continue;
        }
        const [kindOfCall, name] = EXPECT[code];
        if (kindOfCall === 'room') {   // a door to another room (a gas station's shop): its things show
          const inRoom = (await things()).some((x) => x.label === name);
          ok(inRoom, `${kind}: "${t.label}" (${code}) leads into the room with the ${name}`);
          continue;
        }
        if (kindOfCall === 'note') {
          const text = (await p.textContent('#vi-sheet .vi-line')).trim();
          ok(text.length > 10, `${kind}: "${t.label}" reads "${text.slice(0, 50)}"`);
          continue;
        }
        // water and rest act at once; the others wait for the main button
        if (code !== 'water' && code !== 'rest') {
          await p.waitForSelector('#vi-sheet [data-go]', { timeout: 4000 }).catch(() => {});
          const btn = await p.$('#vi-sheet [data-go].gold') ?? await p.$('#vi-sheet [data-go]');
          if (btn && code !== 'look' && !(await btn.isDisabled())) await btn.click();
        }
        await p.waitForTimeout(500);
        const calls = await p.evaluate(() => window.__calls);
        const hit = calls.some((c) => c.k === kindOfCall && (name === undefined || c.v === name || c.id === name || c.action === name || c.path === name));
        ok(hit, `${kind}: "${t.label}" (${code}) → ${kindOfCall}${name !== undefined ? ' ' + name : ''}${hit ? '' : ' (calls: ' + JSON.stringify(calls) + ')'}`);
      }
    }
    await p.evaluate(async () => (await import('/dist/visit.js')).leave());
    ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
  } finally {
    await b.close();
  }
  console.log(`${dev}: passed ${pass}, failed ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
