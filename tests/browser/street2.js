// Browser test of street life, phase 2 (server migration 025): tap a person near you and get the action panel; talk
// (a line, and they remember you), ask for directions (the route is shown), give money; play the pickpocket game for
// real (reach in only while they look away) and the mugging game (repeat the moves); see the outcome and the wanted
// level. Screenshots go to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const mode = process.argv[3] || 'pickpocket';   // ui_test.sh runs it twice: pickpocket, then mug
const NOON = new Date('2026-06-10T16:30:00Z');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await p.clock.install({ time: NOON });
  await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily reward box
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('response', async (r) => { if (r.url().includes('/api/street/')) console.log('  ', r.request().method(), r.url().split('18080')[1], r.status(), (await r.text().catch(() => '')).slice(0, 160)); });
  p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });   // refusals on purpose
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'walker' + Date.now() % 100000); await p.fill('#auth-pass', 'walker-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  const goToStreet = async () => {
    await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
    await p.waitForFunction(() => JSON.parse(document.getElementById('street').dataset.people || '[]').length > 0, null, { timeout: 15000 });
  };
  await goToStreet();
  // stand next to someone (the server snaps the place to the street), then find them again after a reload
  const someone = JSON.parse(await p.$eval('#street', c => c.dataset.people))[0];
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  const placed = await p.evaluate(async ([t, s]) => (await fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: s.lon, lat: s.lat }) })).status, [token, someone]);
  console.log('standing by', someone.id, placed);
  await p.reload(); await p.waitForSelector('#stats:not([hidden])'); await goToStreet(); await p.waitForTimeout(500);
  const near = async () => {
    const list = JSON.parse(await p.$eval('#street', c => c.dataset.people));
    const me = await p.evaluate(() => null);
    return list.find((x) => x.id === someone.id) || list[0];
  };
  const tap = async () => { const x = await near(); await p.mouse.click(x.sx, x.sy); await p.waitForSelector('#talk:not([hidden])'); };
  // the mouse over someone: a tooltip with who they are
  { const x = await near(); await p.mouse.move(x.sx, x.sy); await p.waitForSelector('#ptip:not([hidden])', { timeout: 5000 });
    console.log('tooltip:', (await p.textContent('#ptip')).trim()); }
  await tap();
  // what you can see of them: occupation, age, what they carry, risk and reward
  await p.waitForSelector('#talk-info:not([hidden]) .odds', { timeout: 10000 });
  console.log('details:', (await p.$$eval('#talk-info dt', (l) => l.map((x) => x.textContent + ': ' + x.nextElementSibling.textContent).join(' | '))));
  console.log('odds:', (await p.textContent('#talk-info .odds')).trim());
  console.log('panel:', (await p.textContent('#talk-name')).trim(), '|', await p.$$eval('#talk-acts button', l => l.map(x => x.textContent.trim()).join(', ')));
  await p.click('#talk-acts [data-street=talk]'); await p.waitForFunction(() => document.getElementById('talk-line').textContent.length > 3);
  console.log('talk:', (await p.textContent('#talk-line')).trim(), '|', (await p.textContent('#talk-rel')).trim());
  await p.screenshot({ path: `${out}/street2-1-talk.png` });
  // the old lifetime was a minute: 4 minutes on, the person you are talking to is still there and still answers
  await p.clock.fastForward(240000); await p.waitForTimeout(800);
  const still = JSON.parse(await p.$eval('#street', c => c.dataset.people)).some((x) => x.id === someone.id) || !!(await p.evaluate(() => !document.getElementById('talk').hidden));
  console.log('4 minutes later, still there:', still, '| panel open:', !(await p.$eval('#talk', (e) => e.hidden)));
  if (!still) throw new Error('the person disappeared while you were dealing with them');
  await p.click('#talk-acts [data-street=compliment]'); await p.waitForFunction(() => /thanks|Huh/.test(document.getElementById('talk-line').textContent), null, { timeout: 10000 });
  console.log('and answers:', (await p.textContent('#talk-line')).trim());
  await p.waitForTimeout(4200);
  await p.click('#talk-acts [data-street=directions]'); await p.click('#talk-extra [data-to=food]');
  await p.waitForSelector('#panel .modes', { timeout: 10000 });
  console.log('directions: route sheet', (await p.textContent('#panel .sub')).trim());
  await p.click('#panel-close');
  await p.waitForTimeout(4200);
  const cash0 = await p.textContent('#stat-cash');
  await tap(); await p.click('#talk-acts [data-street=give]'); await p.click('#talk-extra [data-amount="50"]');
  await p.waitForFunction((c) => document.getElementById('stat-cash').textContent !== c, cash0);
  console.log('gave $50:', cash0, '->', (await p.textContent('#stat-cash')).trim(), '|', (await p.textContent('#talk-line')).trim());
  if (mode === 'pickpocket') {
  // pickpocket: reach in only while they look away
  await p.click('#talk-acts [data-street=pickpocket]'); await p.waitForSelector('#game:not([hidden]) #gp-reach');
  await p.screenshot({ path: `${out}/street2-2-pickpocket.png` });
  const need = Number((await p.textContent('#gp-reach')).split('/')[1]);
  for (let k = 0; k < need; k++) {
    await p.waitForSelector('#gp-eye.away', { timeout: 9000 });
    await p.waitForTimeout(160);
    await p.click('#gp-reach');
    if (k < need - 1) await p.waitForSelector('#gp-eye:not(.away)', { timeout: 9000 }).catch(() => {});
  }
  await p.waitForSelector('#game', { state: 'hidden', timeout: 15000 });
  await p.waitForFunction(() => /lifted|noticed|felt|walked|real try/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 }).catch(async () => { throw new Error('no outcome; toasts: ' + (await p.textContent('#toasts')) + ' / line: ' + (await p.textContent('#talk-line'))); });
  const toastText = (await p.textContent('#toasts'));
  console.log('pickpocket:', toastText.match(/You lifted \$[0-9,]+[^.]*\.|[^.]*(noticed|felt your hand|walked on)[^.]*\./)?.[0]);
  await p.screenshot({ path: `${out}/street2-3-after.png` });
  } else {
    // mugging: remember the moves while they are shown, then make them in order
    await p.click('#talk-acts [data-street=mug]'); await p.waitForSelector('#game:not([hidden]) #gm-moves');
    const seq = await p.$$eval('#gm-moves span', (l) => l.map((x) => x.textContent));
    await p.screenshot({ path: `${out}/street2-4-mug.png` });
    const dir = { '↑': 'up', '→': 'right', '↓': 'down', '←': 'left' };
    await p.waitForSelector('.pad button[data-d=up]:not([disabled])', { timeout: 6000 });
    for (const a of seq) { await p.click(`.pad button[data-d=${dir[a]}]`); await p.waitForTimeout(220); }
    await p.waitForSelector('#game', { state: 'hidden', timeout: 10000 });
    await p.waitForFunction(() => /handed over|ran|saw through|fumbled|real try/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 });
    console.log('mug:', (await p.textContent('#toasts')).match(/They handed over \$[0-9,]+[^.]*\.|[^.]*(saw through|fumbled)[^.]*\./)?.[0]);
    await p.waitForTimeout(500);
    await p.screenshot({ path: `${out}/street2-5-after-mug.png` });
  }
  // after a crime: notoriety shows, and a witness may have called the police (a countdown until they come)
  await p.waitForSelector('#notoriety:not([hidden])', { timeout: 10000 });
  console.log('HUD:', (await p.textContent('#notoriety')).trim(), '|', await p.$eval('#report', (e) => e.hidden ? 'no report' : e.textContent));
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
