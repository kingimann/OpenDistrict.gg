// Browser test of walking (docs/MOVEMENT.md, phase 1): a new player is asked to pick where they start, taps the street,
// opens a building, sees the route and the time, walks there (the travel bar counts down), arrives inside it (068: not
// on the street outside), is told "You are here" and inspects the building in person. Screenshots go to the folder given as the first argument. Fails on any page error.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const W = 1280, H = 800, Z = 18;
const lonToX = (lon) => (lon + 180) / 360;
const latToY = (lat) => { const c = lat * Math.PI / 180; return (1 - Math.log(Math.tan(c) + 1 / Math.cos(c)) / Math.PI) / 2; };
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: W, height: H } });
  await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily reward box
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/40[0-9]/.test(m.text())) errs.push(m.text()); });   // (the dev server has no /api/online, /api/auth/check)
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'mover' + Date.now() % 100000); await p.fill('#auth-pass', 'mover-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  await p.waitForSelector('#startpick:not([hidden])');
  console.log('asked to pick a start:', (await p.textContent('#startpick')).trim());
  // go to the fixture's street at street level: P-2 is at (-79.38395, 43.65005), Test Street runs along 43.6498
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close'); await p.waitForTimeout(1500);
  const sx = (lon) => W / 2 + (lonToX(lon) - lonToX(-79.38395)) * 256 * 2 ** Z;
  const sy = (lat) => H / 2 + (latToY(lat) - latToY(43.65005)) * 256 * 2 ** Z;
  await p.mouse.click(sx(-79.3852), sy(43.6498));
  await p.waitForSelector('#ask[open]'); console.log('start dialog:', (await p.textContent('#ask-title')).trim());
  await p.click('#ask-ok'); await p.waitForSelector('#startpick', { state: 'hidden' });
  await p.waitForSelector('#btn-findme:not([hidden])');
  await p.screenshot({ path: `${out}/move-1-start.png` });
  // open the building and walk there
  await p.mouse.click(sx(-79.38395), sy(43.65005));
  await p.waitForSelector('#panel button[data-act=walk]');
  console.log('card offers:', (await p.textContent('#panel button[data-act=walk]')).trim());
  await p.click('#panel button[data-act=walk]'); await p.waitForSelector('#panel .modes');
  console.log('sheet:', (await p.textContent('#panel .sub')).trim(), '|', (await p.textContent('#panel .modes li.on')).replace(/\s+/g, ' ').trim());
  console.log('locked modes:', await p.$$eval('#panel .modes li.off', (l) => l.length));
  await p.screenshot({ path: `${out}/move-2-sheet.png` });
  await p.click('#panel button[data-act=go]'); await p.waitForSelector('#travelbar:not([hidden])');
  await p.waitForTimeout(1500);
  console.log('travelling:', (await p.textContent('#travelbar')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: `${out}/move-3-walking.png` });
  await p.waitForSelector('#travelbar', { state: 'hidden', timeout: 20000 });
  await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('You arrived'), null, { timeout: 5000 });
  console.log('arrived:', (await p.textContent('#toasts')).match(/You arrived[^.]*\./)[0]);
  // inside the building (server 068), not on the street outside it
  const loc = await p.evaluate(async () => (await (await fetch('/api/travel', { headers: { Authorization: 'Bearer ' + localStorage.getItem('openwar.token') } })).json()).loc);
  console.log('stands at', loc.join(', '));
  if (Math.abs(loc[1] - 43.65005) > 0.0001) throw new Error('the walk should end inside P-2, not on Test Street');
  // in person now: inspect (the camera followed the walk, so open the building from search)
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel .here');   // "You are here."
  await p.waitForSelector('#panel button[data-act=inspect]');
  await p.click('#panel button[data-act=inspect]'); await p.waitForSelector('#inspection .notes li');
  console.log('inspection:', await p.$$eval('#inspection .notes li', (l) => l.map((x) => x.textContent).join(' / ')));
  await p.screenshot({ path: `${out}/move-4-inspect.png` });
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
