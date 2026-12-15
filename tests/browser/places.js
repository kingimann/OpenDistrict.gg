// Browser test of places players can visit (server migration 029): the legend lists every kind with its icon and
// hours; a kind turned off leaves the map; a place's marker opens its card; "Nearest" plans the way to the nearest of a kind,
// and walking it ends inside (server 068), near enough to use it; in person, a bank takes a deposit (the amount asked
// in the game's own box). Desktop, then a phone.
// Screenshots go to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();
const out = process.argv[2] || '.';
const NOON = new Date('2026-06-10T16:30:00Z');
(async () => {
  const b = await chromium.launch();
  for (const [dev, vp, o] of [['desktop', { width: 1280, height: 800 }, {}], ['phone', { width: 390, height: 844 }, { isMobile: true, hasTouch: true }]]) {
    const p = await b.newPage({ viewport: vp, ...o });
    await p.clock.install({ time: NOON });
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    try {
    await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', 'visitor' + Date.now() % 100000); await p.fill('#auth-pass', 'visitor-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    // stand by the restaurant (P-1) and the bank put there for this test, then look at them close up
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    const placed = await p.evaluate(async (t) => (await fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: -79.38395, lat: 43.6499 }) })).status, token);
    if (placed !== 200) throw new Error('could not stand there: ' + placed);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.fill('#search-input', 'P-1'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
    await p.waitForFunction(() => JSON.parse(document.getElementById('map').dataset.places || '[]').length > 0, null, { timeout: 15000 });
    const marks = JSON.parse(await p.$eval('#map', (c) => c.dataset.places));
    console.log(dev, 'on the map:', marks.map((m) => m.kind).join(', '));
    // the legend: every kind, with hours; turn food off and on again
    await p.click('#btn-legend'); await p.waitForSelector('#placelegend:not([hidden])', { timeout: 5000 }).catch(async () => { await p.screenshot({ path: out + '/places-fail.png' }); throw new Error('legend did not open; errors: ' + errs.join('; ') + ' at ' + await p.evaluate(() => { const r = document.getElementById('btn-legend').getBoundingClientRect(); return JSON.stringify([r.x, r.y, r.width, document.elementFromPoint(r.x + 20, r.y + 20)?.id]); })); });
    const rows = await p.$$eval('#placelegend li', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
    console.log(dev, 'legend:', rows.length, 'kinds |', rows.slice(0, 3).join(' | '));
    if (rows.length !== 21) throw new Error('the legend should list 21 kinds (13, six training places from 039, dealers and a social club)');
    await p.screenshot({ path: `${out}/places-1-legend-${dev}.png` });
    await p.click('#placelegend input[data-kind=food]');
    await p.waitForFunction(() => !JSON.parse(document.getElementById('map').dataset.places || '[]').some((m) => m.kind === 'food'));
    console.log(dev, 'food turned off: gone from the map');
    await p.click('#placelegend input[data-kind=food]');
    await p.waitForFunction(() => JSON.parse(document.getElementById('map').dataset.places || '[]').some((m) => m.kind === 'food' || m.kind === 'group'));
    // "Nearest": walk to the nearest bank, from the far end of Test Street, into the building (server 068)
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-79.3852, 43.6498), 4326) WHERE id = ${me.id}`);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#splash', { state: 'detached', timeout: 20000 }).catch(() => {});
    await p.click('#btn-legend'); await p.waitForSelector('#placelegend:not([hidden])');
    await p.click('#placelegend [data-nearest=bank]');
    await p.waitForSelector('#panel .modes', { timeout: 10000 });
    console.log(dev, 'nearest bank:', (await p.textContent('#panel .sub')).trim());
    await p.click('#panel [data-act=go]');
    await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('You arrived'), null, { timeout: 20000 });
    const at = await p.evaluate(async (t) => (await (await fetch('/api/travel', { headers: { Authorization: 'Bearer ' + t } })).json()).loc, token);
    const inBank = PSQL(`SELECT ST_DWithin(ST_SetSRID(ST_MakePoint(${at[0]}, ${at[1]}), 4326)::geography, v.place::geography, 40) FROM venues v WHERE v.kind = 'bank' AND v.property_id = 2`);
    console.log(dev, 'walked to', at.join(', '), '| within reach of the bank:', inBank);
    if (inBank !== 't') throw new Error('the walk should end in the bank');
    await p.screenshot({ path: `${out}/places-1b-arrived-${dev}.png` });
    // the bank's card, in person: a deposit
    await p.waitForFunction(() => JSON.parse(document.getElementById('map').dataset.places || '[]').some((m) => m.kind === 'bank'), null, { timeout: 10000 });
    // (the map may still be moving there: read the marker again before each try)
    for (let tries = 0; tries < 4; tries++) {
      await p.waitForTimeout(700);
      const bank = JSON.parse(await p.$eval('#map', (c) => c.dataset.places)).find((m) => m.kind === 'bank');
      if (!bank) throw new Error('no bank marker on screen');
      if (dev === 'phone') await p.touchscreen.tap(bank.x, bank.y); else await p.mouse.click(bank.x, bank.y);
      if (await p.waitForSelector('#placecard:not([hidden])', { timeout: 3000 }).then(() => true, () => false)) break;
      if (tries === 3) throw new Error('the bank card did not open');
    }
    console.log(dev, 'card:', (await p.textContent('#placecard .talk-main')).replace(/\s+/g, ' ').trim(), '|', await p.$$eval('#pc-acts button', (l) => l.map((x) => x.textContent).join(', ')));
    await p.click('#pc-acts [data-place=deposit]');
    await p.waitForSelector('#ask[open] #ask-input:not([hidden])'); await p.fill('#ask-input', '50'); await p.click('#ask-ok');
    await p.waitForFunction(() => /Deposited \$50/.test(document.getElementById('pc-line').textContent), null, { timeout: 10000 });
    await p.waitForTimeout(1500);   // the cash figure counts down
    console.log(dev, 'deposit:', (await p.textContent('#pc-line')).trim(), '| cash', (await p.textContent('#stat-cash')).trim());
    await p.screenshot({ path: `${out}/places-2-bank-${dev}.png` });
    } catch (e) { await p.screenshot({ path: `${out}/places-fail-${dev}.png` }); throw e; }
    console.log(dev, 'errors', JSON.stringify(errs));
    if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    await p.close();
  }
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
