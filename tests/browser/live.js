// Browser test: a page showing a property sees another player's purchase through the event stream (SSE).
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]'); await p.click('#auth-cancel');
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel .badge'); console.log('before:', await p.textContent('#panel .badge'));
  await p.waitForTimeout(1500);
  const r = await (await fetch('http://127.0.0.1:18080/api/register',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'live'+Date.now()%100000,password:'live-password'})})).json();
  const t0 = Date.now();
  await fetch('http://127.0.0.1:18080/api/properties/2/buy',{method:'POST',headers:{Authorization:'Bearer '+r.token}});
  await p.waitForSelector('#panel .badge.taken', {timeout: 5000});
  console.log('after:', await p.textContent('#panel .badge'), 'in', Date.now()-t0, 'ms');
  await b.close();
})().catch(e => { console.error(e.message); process.exit(1); });
