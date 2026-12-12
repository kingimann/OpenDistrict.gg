// Browser test of the update banner: a newer version.json (faked) shows "Update available"; "What's new" lists the
// notes; "Reload" loads the new build. Then a player who last saw 0.3 is told once that the page was updated.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.route(/version\.json/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '9.9', sha: 'newer1234567' }) }));
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]'); await p.click('#auth-cancel');
  await p.waitForSelector('#update:not([hidden])', { timeout: 10000 });
  console.log('banner:', (await p.textContent('#update')).replace(/\s+/g, ' ').trim());
  await p.click('#update-notes'); await p.waitForSelector('#panel:not([hidden]) .news');
  console.log('what\'s new:', (await p.textContent('#panel h3')));
  await p.click('#update-reload'); await p.waitForURL(/\?v=newer1234567/);
  console.log('reloaded to', new URL(p.url()).search);
  // a player who last saw 0.3, now on 0.4 (a new browser context, as after a real update)
  const q = await (await b.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  q.on('pageerror', e => errs.push(e.message));
  await q.addInitScript(() => { if (!sessionStorage.getItem('x')) { localStorage.setItem('openwar.seenVersion', '0.3'); sessionStorage.setItem('x', '1'); } });
  await q.route(/version\.json/, (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ version: '0.4', sha: 'dev' }) }));
  await q.goto('http://127.0.0.1:18080/?street=off'); await q.waitForSelector('#auth[open]'); await q.click('#auth-cancel');
  await q.waitForFunction(() => document.getElementById('toasts').textContent.includes('Updated to version'), null, { timeout: 10000 });
  console.log('after the update:', (await q.textContent('#toasts')).trim());
  console.log('banner shown for the same build:', await q.isVisible('#update'));
  await q.reload(); await q.waitForTimeout(1500);
  console.log('told again on the next load:', (await q.textContent('#toasts')).includes('Updated to version'));
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
