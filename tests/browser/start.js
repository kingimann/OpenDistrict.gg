// Browser test of the start (docs/PROGRESSION.md): a new player is asked where to start, picks a city, gets a run-down
// flat (the home button appears), opens the restaurant down the street, walks there, does the odd job (the travel bar
// counts it down) and gets paid, then goes home for free. ui_test.sh makes starter flats available near the fixture and
// the dish-washing job 3 seconds long. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !m.text().includes('429')) errs.push(m.text()); });   // 429: the second free trip home, refused on purpose
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'newbie' + Date.now() % 100000); await p.fill('#auth-pass', 'newbie-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#start[open]');
  console.log('start screen:', (await p.textContent('#start h2')).trim(), '| cities:', await p.$$eval('#start-list li[data-city]', (l) => l.map((x) => x.querySelector('b').textContent).join(', ')));
  await p.screenshot({ path: `${out}/start-1-cities.png` });
  await p.click('#start-list li[data-city]');
  await p.waitForSelector('#start', { state: 'hidden' }); await p.waitForSelector('#btn-home:not([hidden])');
  await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('Welcome home'));
  console.log('home:', (await p.textContent('#toasts')).match(/Welcome home[^.]*\./)[0], '| cash', await p.textContent('#stat-cash'));
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `${out}/start-2-home.png` });
  // the restaurant (P-1) has odd work
  await p.fill('#search-input', 'P-1'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#offers .offer');
  console.log('offer:', (await p.textContent('#offers')).replace(/\s+/g, ' ').trim());
  if (await p.$('#panel button[data-act=walk]')) {
    await p.click('#panel button[data-act=walk]'); await p.waitForSelector('#panel button[data-act=go]');
    console.log('walk sheet:', (await p.textContent('#panel .sub')).trim());
    await p.click('#panel button[data-act=go]');
    await p.waitForSelector('#travelbar:not([hidden])', { timeout: 5000 });
    await p.waitForSelector('#travelbar', { state: 'hidden', timeout: 20000 });
    await p.fill('#search-input', 'P-1'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  }
  await p.waitForSelector('#panel button[data-act=job]', { timeout: 10000 });
  await p.screenshot({ path: `${out}/start-3-work-offer.png` });
  await p.click('#panel button[data-act=job]'); await p.waitForSelector('#travelbar:not([hidden])');
  console.log('working:', (await p.textContent('#travelbar')).replace(/\s+/g, ' ').trim());
  await p.screenshot({ path: `${out}/start-4-working.png` });
  await p.waitForFunction(() => /done\. \+\$/.test(document.getElementById('toasts').textContent), null, { timeout: 15000 });
  console.log('paid:', (await p.textContent('#toasts')).match(/[A-Z][^.]*: done\. \+\$[0-9,]+/)[0]);
  await p.click('#btn-home'); await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('You are home'));
  await p.click('#btn-home'); await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('again in'));
  console.log('home again:', (await p.textContent('#toasts')).match(/you can go home for free again in \d+ min/)[0]);
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
