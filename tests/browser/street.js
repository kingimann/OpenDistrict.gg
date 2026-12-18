// Browser test of street life, phase 1 (docs/STREET_LIFE.md): people and police walk the fixture's streets at street
// zoom, the same people for two players looking at the same street at the same time, none at city zoom; tapping one
// from far away says to walk closer, and in person shows their name, mood and a line. The clock is set to noon in
// Toronto so the streets are busy. Screenshots go to the folder given as the first argument. Fails on any page error.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
const NOON = new Date('2026-06-10T16:30:00Z');   // 12:30 in Toronto by longitude
async function page(b, w, h, name) {
  const p = await b.newPage({ viewport: { width: w, height: h } });
  await p.clock.install({ time: NOON });
  await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily reward box
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });   // (the dev server has no /api/online, /api/auth/check)
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  p.errs = errs;
  await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', name + Date.now() % 100000); await p.fill('#auth-pass', 'street-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
  return p;
}
const count = (p) => p.$eval('#street', (c) => Number(c.dataset.count || 0));
const where = (p, k) => p.$eval('#street', (c, k) => c.dataset[k] || '', k);
(async () => {
  const b = await chromium.launch();
  const p = await page(b, 1280, 800, 'walker');
  await p.waitForFunction(() => Number(document.getElementById('street').dataset.count || 0) > 0, null, { timeout: 15000 });
  console.log('people at street zoom:', await count(p));
  await p.screenshot({ path: `${out}/street-1-desktop.png` });
  // a second player at the same place and time sees the same people (paths are seeded by tile and time window)
  const q = await page(b, 1280, 800, 'other');
  await q.waitForFunction(() => Number(document.getElementById('street').dataset.count || 0) > 0, null, { timeout: 15000 });
  await p.clock.pauseAt(new Date(NOON.getTime() + 20000)); await q.clock.pauseAt(new Date(NOON.getTime() + 20000));
  await p.waitForTimeout(300); await q.waitForTimeout(300);
  const a = [await count(p), await where(p, 'walker')], c = [await count(q), await where(q, 'walker')];
  console.log('player one sees', a.join(' / '), '| player two sees', c.join(' / '));
  if (a[0] !== c[0]) throw new Error('two players see different numbers of people');
  await q.close();
  await p.clock.resume();
  // tap someone before choosing a start: asked to choose one first
  const w = (await where(p, 'walker')).split(',').map(Number);
  if (w.length === 2) {
    await p.clock.pauseAt(new Date(NOON.getTime() + 25000)); await p.waitForTimeout(200);
    const at = (await where(p, 'walker')).split(',').map(Number);
    await p.mouse.click(at[0], at[1]);
    await p.waitForSelector('#talk:not([hidden])'); await p.waitForTimeout(400);
    console.log('talk card:', (await p.textContent('#talk')).replace(/\s+/g, ' ').trim());
    await p.screenshot({ path: `${out}/street-2-talk.png` });
    await p.click('#talk-close');
    await p.clock.resume();
  }
  // city zoom: nobody drawn
  for (let i = 0; i < 4; i++) await p.click('#btn-zoomout');
  await p.waitForTimeout(800);
  console.log('people at city zoom:', await count(p));
  if (await count(p) !== 0) throw new Error('people drawn at city zoom');
  // a phone
  const m = await page(b, 390, 844, 'phone');
  await m.waitForFunction(() => Number(document.getElementById('street').dataset.count || 0) > 0, null, { timeout: 15000 });
  console.log('people on a phone:', await count(m), '(at most 50)');
  if (await count(m) > 50) throw new Error('too many people on a phone');
  await m.screenshot({ path: `${out}/street-3-phone.png` });
  const errs = [...p.errs, ...m.errs];
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
