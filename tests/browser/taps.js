// Taps on a phone (the owner, 2026-12-12: taps on houses, people and cars started walks and showed "No street route"):
// with touch, a little off target as a finger is, a tap on a person, a car and a house selects it (its card or panel
// opens, no walk, no route message); the person stays selected (a ring round them) while they and the clock move on;
// a tap on the empty map lets them go and offers the walk there. Screenshots to the folder given as the first argument.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const NOON = new Date('2026-06-10T16:30:00Z');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await p.clock.install({ time: NOON });
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  const toasts = () => p.textContent('#toasts');
  const noRouteToast = async (what) => { const t = await toasts(); if (/No street route|No way there/.test(t)) throw new Error(`${what}: a route message: ${t}`); };
  try {
    await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', 'tapper' + Date.now() % 100000); await p.fill('#auth-pass', 'tapper-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    await p.evaluate(async (t) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.3844, lat: 43.6499 }) }), token);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
    // a person, tapped 9 px off the dot (the test town is quiet: wait for someone to walk into view)
    let who = '';
    for (let i = 0; i < 40 && !who; i++) {
      await p.clock.runFor(15000); await p.waitForTimeout(250);
      who = await p.$eval('#street', (c) => c.dataset.walker || c.dataset.police || '');
    }
    if (!who) throw new Error('nobody walked into view');
    let [x, y] = who.split(',').map(Number);
    await p.touchscreen.tap(x + 9, y + 4);
    await p.waitForSelector('#talk:not([hidden])', { timeout: 5000 });
    await noRouteToast('tap on a person');
    console.log('person:', (await p.textContent('#talk-name')).trim(), '| tap:', await p.$eval('#map', (c) => c.dataset.tap));
    // their figure on the card, moving (this test drives the page clock, animation frames included)
    await p.waitForSelector('#talk-fig:not([hidden]) svg.rig');
    const pose1 = await p.$eval('#talk-fig [data-p=upR], #talk-fig [data-p=upN]', (g) => g.getAttribute('transform'));
    await p.clock.runFor(700); await p.waitForTimeout(100);
    const pose2 = await p.$eval('#talk-fig [data-p=upR], #talk-fig [data-p=upN]', (g) => g.getAttribute('transform'));
    console.log('figure on the card:', await p.$eval('#talk-fig svg', (s) => s.dataset.who), '| moving:', pose1 !== pose2);
    if (pose1 === pose2) throw new Error('the figure on the card does not move');
    await p.screenshot({ path: `${out}/taps-1-person.png` });
    // they stay selected while time goes on (and they would have walked on)
    await p.clock.runFor(30000); await p.waitForTimeout(500);
    if (await p.$eval('#talk', (e) => e.hidden)) throw new Error('the person card closed by itself');
    console.log('30 s later: still selected');
    // a car (the person's card first closed: on a phone it covers most of the map)
    await p.click('#talk-close');
    let car = '';
    for (let i = 0; i < 40 && !car; i++) {
      await p.clock.runFor(5000); await p.waitForTimeout(200);
      car = await p.$eval('#street', (c) => c.dataset.traffic || c.dataset.car || '');
    }
    if (car) {
      [x, y] = car.split(',').map(Number);
      await p.touchscreen.tap(x + 6, y - 6);
      await p.waitForFunction(() => /car|patrol/i.test(document.getElementById('talk-name').textContent), null, { timeout: 5000 });
      await noRouteToast('tap on a car');
      console.log('car:', (await p.textContent('#talk-name')).trim(), '|', (await p.textContent('#talk-mood')).trim());
    } else throw new Error('no car came by');
    // a house: P-9, tapped just below its outline (a finger's width off)
    const house = await p.evaluate(() => { const c = document.getElementById('map'); return [c.width / devicePixelRatio / 2, c.height / devicePixelRatio / 4]; });
    await p.click('#talk-close');
    await p.fill('#search-input', 'P-9'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close'); await p.waitForTimeout(600);
    await p.touchscreen.tap(house[0], house[1] + 20);
    await p.waitForSelector('#panel:not([hidden]) .prop-head', { timeout: 5000 });
    await noRouteToast('tap on a house');
    console.log('house:', (await p.textContent('#panel .prop-head')).replace(/\s+/g, ' ').trim().slice(0, 60), '| tap:', await p.$eval('#map', (c) => c.dataset.tap));
    await p.screenshot({ path: `${out}/taps-2-house.png` });
    await p.click('#panel-close');
    // the empty map: the walk there is offered (a sheet with Go), nothing selected
    await p.touchscreen.tap(250, 300);
    await p.waitForSelector('#panel .modes', { timeout: 15000 });
    console.log('empty map:', (await p.textContent('#panel h2')).trim(), '|', (await p.textContent('#panel .sub')).trim());
    await p.screenshot({ path: `${out}/taps-3-street.png` });
  } catch (e) { await p.screenshot({ path: `${out}/taps-fail.png` }); throw e; }
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
