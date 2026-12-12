// Browser test of business names (server migration 023): a restaurant shows a made-up name, never its real one; the
// owner names it from the card through the game's own dialog, and the card and search show the new name. Screenshots go
// to the folder given as the first argument. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const out = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !m.text().includes('400')) errs.push(m.text()); });   // 400: the refused name, on purpose
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'owner' + Date.now() % 100000); await p.fill('#auth-pass', 'owner-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  await p.fill('#search-input', 'P-1'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel .prop-head h2');
  console.log('card:', (await p.textContent('#panel .prop-head h2')).trim(), '|', (await p.textContent('#panel .prop-head .sub')).trim());
  await p.click('#panel button[data-act=buy]'); await p.waitForSelector('#panel button[data-act=rename]');
  await p.click('#panel button[data-act=rename]'); await p.waitForSelector('#ask[open] #ask-input:not([hidden])');
  console.log('dialog:', (await p.textContent('#ask-title')).trim(), '| prefilled:', await p.inputValue('#ask-input'));
  await p.fill('#ask-input', 'Visit www.example');
  await p.click('#ask-ok'); await p.waitForFunction(() => document.getElementById('toasts').textContent.includes('choose another name'));
  console.log('refused: choose another name');
  await p.waitForSelector('#panel button[data-act=rename]'); await p.click('#panel button[data-act=rename]');
  await p.waitForSelector('#ask[open] #ask-input:not([hidden])'); await p.fill('#ask-input', 'Golden Goose Noodles');
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${out}/names-1-dialog.png` });
  await p.click('#ask-ok'); await p.waitForFunction(() => document.querySelector('#panel .prop-head h2')?.textContent.includes('Golden Goose'));
  console.log('renamed:', (await p.textContent('#panel .prop-head h2')).trim());
  await p.screenshot({ path: `${out}/names-2-card.png` });
  await p.fill('#search-input', 'golden goose'); await p.waitForSelector('#search-results li[data-kind=property]');
  console.log('search:', (await p.textContent('#search-results li[data-kind=property]')).trim());
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
