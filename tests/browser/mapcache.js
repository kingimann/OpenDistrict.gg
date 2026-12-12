// The map's cached bitmaps (client/src/rastercache.ts, docs/MAP_SPEED.md) on a phone (390 x 844, device pixel ratio 3,
// touch), on the fixture's streets: the canvas is capped at 2 device pixels per CSS pixel; a finger drag draws only
// the bitmaps coming into view; the map after panning away and back is pixel for pixel the map drawn from scratch (no
// seams, no stale bitmaps); a building changing owner is recoloured at once; a road name moves off the player's marker;
// at city zoom with nothing moving, the page asks for no frames. Screenshots to the folder given as the first argument.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
  const check = (ok, what) => { if (!ok) throw new Error(what); console.log('  ok', what); };
  try {
    // ?routes=1 exposes the map as window.openwarMap; ?street=off: no people over the map (the pixels are compared)
    await p.goto('http://127.0.0.1:18080/?routes=1&street=off'); await p.waitForSelector('#auth[open]');
    await p.click('#auth-cancel');
    const settle = async () => {
      await p.waitForFunction(() => { const m = window.openwarMap; return m.queue.length + m.inFlight === 0 && ![...m.tiles.values()].some((t) => t.state === 'loading'); }, null, { timeout: 15000 });
      await p.waitForTimeout(600);   // the zoom settles and every bitmap is drawn
    };
    await p.evaluate(() => window.openwarMap.flyTo(-79.3844, 43.6501, 17));
    await settle();
    check(await p.$eval('#map', (c) => c.width) === 390 * 2, 'the canvas has 2 device pixels per CSS pixel on a 3x phone');
    const hash = () => p.evaluate(() => {
      const c = document.getElementById('map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let h = 2166136261;
      for (let i = 0; i < d.length; i += 7) h = Math.imul(h ^ d[i], 16777619);
      return h >>> 0;
    });
    const rendered = () => p.evaluate(() => window.openwarMap.raster.rendered);
    // a finger drag of 120 px to the left: only the bitmaps coming into view are drawn (a first drag there and back
    // loads the map data around, which rightly redraws the bitmaps under it; the second is measured)
    const cdp = await p.context().newCDPSession(p);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const drag = async (dx, dy) => {
      await touch('touchStart', [[200, 400]]);
      for (let i = 1; i <= 10; i++) { await touch('touchMove', [[200 + (dx * i) / 10, 400 + (dy * i) / 10]]); await p.waitForTimeout(20); }
      await p.waitForTimeout(150);   // no glide: the finger stops before it lifts
      await touch('touchEnd', []);
    };
    await drag(-120, 0);
    await settle();
    await drag(120, 0);
    await settle();
    const r0 = await rendered();
    await drag(-120, 0);
    await settle();
    const drawn = (await rendered()) - r0;
    console.log('  bitmaps drawn for a 120 px drag:', drawn);
    check(drawn <= 6, 'a drag draws only the bitmaps coming into view (at most a column)');
    await drag(120, 0);
    await settle();
    const cached = await hash();
    await p.screenshot({ path: `${out}/mapcache-1-cached.png` });
    // the same view drawn from scratch
    await p.evaluate(() => { const m = window.openwarMap; m.raster.clear(); m.dirty = true; });
    await p.waitForTimeout(400);
    const fresh = await hash();
    check(cached === fresh, 'after panning away and back, the map is pixel for pixel the map drawn from scratch');
    // a building changes owner (as a live event does): recoloured at once
    const at = await p.evaluate(() => {
      const m = window.openwarMap;
      for (const t of m.tiles.values()) {
        for (const b of t.buildings || []) {
          const x = m.sx((b.minX + b.maxX) / 2), y = m.sy((b.minY + b.maxY) / 2);
          if (x > 20 && x < 370 && y > 120 && y < 720 && m.buildingAt(x, y) === b.id && (b.maxX - b.minX) * m.scale > 14) return { id: b.id, x, y, w: (b.maxX - b.minX) * m.scale, h: (b.maxY - b.minY) * m.scale };
        }
      }
      return null;
    });
    check(at !== null, 'a building in view to recolour');
    // the colours at points inside the building away from its middle (a place's marker sits on the middle; a name or an
    // arrow may lie over one)
    const pixel = () => p.evaluate(({ x, y, w, h }) => [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3], [0, -0.35]].map(([fx, fy]) => [fx * w, fy * h]).map(([dx, dy]) =>
      [...document.getElementById('map').getContext('2d').getImageData(Math.round((x + dx) * 2), Math.round((y + dy) * 2), 1, 1).data].slice(0, 3).join(',')), at);
    const before = await pixel();
    await p.evaluate(({ id }) => { const m = window.openwarMap; m.setPlayer(424242, 0, 0); m.setOwner(id, 424242); }, at);
    await p.waitForTimeout(300);
    const after = await pixel();
    console.log('  building', at.id, 'colour', before[0], '->', after[0]);
    check(after.filter((c) => c === '212,168,67').length >= 3 && before.every((c) => c !== '212,168,67'), 'a building the player now owns is drawn gold at once');
    await p.screenshot({ path: `${out}/mapcache-2-owner.png` });
    // the player's marker on a road name: the name moves along its street (or waits)
    const label = await p.evaluate(() => {
      const m = window.openwarMap;
      const l = m.labelCache && m.labelCache.list.find((q) => { const x = m.sx(q.x), y = m.sy(q.y); return x > 40 && x < 350 && y > 150 && y < 700; });
      if (!l) return null;
      m.setCharacter([l.x * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * l.y))) * 180 / Math.PI], null);
      return l.n;
    });
    check(label !== null, 'a road name in view');
    await p.waitForTimeout(300);
    check(await p.evaluate(() => window.openwarMap.labelMoves.at.size) > 0, `the name "${label}" moves off the player's marker`);
    await p.screenshot({ path: `${out}/mapcache-3-marker.png` });
    await p.evaluate(() => window.openwarMap.setCharacter(null, null));
    // city zoom, nothing moving: no frames asked for
    await p.evaluate(() => window.openwarMap.flyTo(-79.3844, 43.6501, 14));
    await settle();
    await p.waitForTimeout(800);
    check(await p.evaluate(() => window.openwarMap.looping) === false, 'at city zoom with nothing moving, no frames are asked for');
    // and a drag wakes the map again
    await drag(-80, 0);
    await settle();
    check(await p.evaluate(() => window.openwarMap.raster.size) > 0, 'a drag draws again');
    if (errs.length) throw new Error('page errors: ' + errs.join(' | '));
    console.log('map cache test passed');
  } catch (e) {
    await p.screenshot({ path: `${out}/mapcache-fail.png` }).catch(() => {});
    console.error(e);
    process.exitCode = 1;
  } finally {
    await b.close();
  }
})();
