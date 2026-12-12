// Browser test of friends and parties (server migrations 035 and 037), two players at once: one on a desktop, one on
// a phone. Add a friend by name, accept, send a message and read it, start a party, invite, join, see each other on the
// map, set a meeting point, chat, and give cash in person. Screenshots go to the folder given. Fails on any page error.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();
const AT = [-79.3852, 43.6498];

(async () => {
  const b = await chromium.launch();
  const errs = [];
  const page = async (opts, name) => {
    const ctx = await b.newContext(opts);
    const p = await ctx.newPage();
    p.on('pageerror', e => errs.push(name + ': ' + e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(name + ': ' + m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
    await p.fill('#auth-user', name); await p.fill('#auth-pass', name + '-password-1');
    await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
    const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
    await p.evaluate(async ([t, at]) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: at[0], lat: at[1] }) }), [token, AT]);
    const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
    return { p, id: me.id };
  };
  const n = Date.now() % 100000;
  const A = await page({ viewport: { width: 1280, height: 800 } }, 'ana' + n);
  const B = await page({ ...devices['iPhone 13'] }, 'ben' + n);
  // ben stands 8 m from ana; both accounts a month old, with cash
  PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${AT[0]}, ${AT[1]}), 4326), cash = 2000, created_at = now() - interval '30 days' WHERE id = ${A.id};
        UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${AT[0] + 0.0001}, ${AT[1]}), 4326), cash = 2000, created_at = now() - interval '30 days' WHERE id = ${B.id}`);
  for (const x of [A, B]) { await x.p.reload(); await x.p.waitForSelector('#btn-social:not([hidden])', { timeout: 10000 }); }
  // ana adds ben by name
  await A.p.click('#btn-social'); await A.p.waitForSelector('#so-add');
  await A.p.fill('#so-name', 'ben' + n); await A.p.click('#so-add button');
  await A.p.waitForFunction(() => /Friend request sent/.test(document.getElementById('toasts').textContent)).catch(async (e) => { console.log('DEBUG toasts:', await A.p.textContent('#toasts')); throw e; });
  console.log('ana:', (await A.p.textContent('#toasts')).match(/Friend request sent[^.]*\./)[0]);
  // ben sees it (the badge), accepts
  await B.p.waitForSelector('#social-badge:not([hidden])', { timeout: 40000 });
  await B.p.click('#btn-social'); await B.p.waitForSelector('[data-accept]');
  await B.p.screenshot({ path: `${out}/social-1-request-phone.png` });
  await B.p.click('[data-accept]'); await B.p.waitForSelector('#social [data-card]');
  console.log('ben friends:', await B.p.$$eval('#social [data-card] b', (l) => l.map((x) => x.textContent).join(', ')));
  // ana opens ben's card and sends a message
  await A.p.click('[data-tab=friends]'); await A.p.waitForSelector('#social [data-card]', { timeout: 10000 });
  await A.p.click('#social [data-card]'); await A.p.waitForSelector('.so-card');
  console.log('card:', (await A.p.textContent('.so-kv')).replace(/\s+/g, ' ').trim());
  await A.p.screenshot({ path: `${out}/social-2-card.png` });
  await A.p.click('[data-chat]'); await A.p.waitForSelector('#so-text');
  await A.p.fill('#so-text', 'Meet me by the diner?'); await A.p.click('#so-send button');
  await A.p.waitForSelector('.so-msg.mine');
  // ben reads it
  await B.p.waitForFunction(() => /[1-9]/.test(document.querySelector('#social [data-card] .so-n')?.textContent || ''), null, { timeout: 15000 });
  await B.p.click('#social [data-card]'); await B.p.click('[data-chat]'); await B.p.waitForSelector('.so-msg:not(.mine)');
  console.log('ben reads:', (await B.p.textContent('.so-msg:not(.mine)')).replace(/\d+ min ago|just now/, '').trim());
  await B.p.fill('#so-text', 'On my way'); await B.p.click('#so-send button'); await B.p.waitForSelector('.so-msg.mine');
  await B.p.screenshot({ path: `${out}/social-3-messages-phone.png` });
  // ana starts a party and invites ben
  await A.p.click('[data-back]'); await A.p.click('[data-tab=party]'); await A.p.click('[data-create]');
  await A.p.waitForSelector('[data-invite-sel]'); await A.p.click('[data-invite-sel]');
  await A.p.waitForFunction(() => /Invited/.test(document.getElementById('toasts').textContent));
  await B.p.click('[data-back]'); await B.p.click('[data-tab=party]');
  await B.p.waitForSelector('[data-join]', { timeout: 15000 }); await B.p.click('[data-join]');
  await B.p.waitForSelector('#so-pchat');
  console.log('ben in the party:', await B.p.$$eval('#social .so-list b', (l) => l.map((x) => x.textContent).join(', ')));
  await B.p.fill('#so-ptext', 'Here!'); await B.p.click('#so-pchat button');
  // ana sees ben on the map and sets a meeting point
  await A.p.click('#social [data-close]');
  await A.p.evaluate(() => document.getElementById('btn-findme')?.click());
  await A.p.waitForTimeout(1500);
  await A.p.waitForSelector('#party-layer .pl-mark', { timeout: 15000 });
  console.log('on ana\'s map:', await A.p.$$eval('#party-layer .pl-mark span', (l) => l.map((x) => x.textContent).join(', ')));
  await A.p.click('#btn-social'); await A.p.waitForSelector('[data-setway]'); await A.p.click('[data-setway]');
  await A.p.waitForSelector('[data-goway]');
  // ana gives ben $100 in person
  await A.p.click(`[data-give="${B.id}"]`); await A.p.fill('#so-amount', '100'); await A.p.click('#so-cash button');
  await A.p.waitForFunction(() => /You gave/.test(document.getElementById('toasts').textContent));
  console.log('gave:', (await A.p.textContent('#toasts')).match(/You gave[^.]*\./)[0]);
  await A.p.waitForTimeout(600);
  await A.p.screenshot({ path: `${out}/social-4-party.png` });
  await A.p.click('#social [data-close]'); await A.p.waitForTimeout(400);
  await A.p.screenshot({ path: `${out}/social-5-map.png` });
  await B.p.waitForFunction(() => /gave/.test(document.querySelector('.so-thread.party')?.textContent || ''), null, { timeout: 15000 });
  console.log('ben\'s party chat:', (await B.p.$$eval('.so-thread.party p', (l) => l.map((x) => x.textContent.trim()))).join(' | '));
  await B.p.screenshot({ path: `${out}/social-6-party-phone.png` });
  console.log('cash:', PSQL(`SELECT string_agg(username || ' ' || cash, ', ' ORDER BY id) FROM players WHERE id IN (${A.id}, ${B.id})`));
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
