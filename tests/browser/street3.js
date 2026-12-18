// Browser test of the new street interactions (server migration 070): a passer-by's panel has "Ask for their number",
// "Sell something" and "Seen any police?"; selling picks from your pockets and pays you; an officer's panel has
// "Am I in trouble?", "Report a crime", "Tip off a gang" and, when wanted, "Turn yourself in". Screenshots go to the
// folder given as the first argument (desktop, and a phone with "phone" as the second). Fails on any page error.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const phone = process.argv[3] === 'phone';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGOPTIONS: '-c search_path=openwar,public', PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev' } }).toString().trim();
let page = null;
const START = new Date(Date.now() - 50 * 60000);   // behind real time, so fast-forwarding to a patrol stays in the past
const AGE = PSQL("SELECT value FROM settings WHERE key = 'street.ped_max_age_s'") || '600';
PSQL("UPDATE settings SET value = '3600' WHERE key = 'street.ped_max_age_s'");   // (the test's clock runs behind the server's)
const restore = () => PSQL(`UPDATE settings SET value = '${AGE}' WHERE key = 'street.ped_max_age_s'`);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1280, height: 800 } });
  page = p;
  await p.clock.install({ time: START });
  await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily reward box
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });   // refusals on purpose
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  const tapAt = async (x, y) => (phone ? p.touchscreen.tap(x, y) : p.mouse.click(x, y));
  const name = 'chatty' + Date.now() % 100000;
  await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', name); await p.fill('#auth-pass', 'chatty-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
  const goToStreet = async () => {
    await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
    await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
    // (the street is thin at times: let time pass until someone is in reach)
    for (let i = 0; i < 20; i++) {
      if (await p.waitForFunction(() => JSON.parse(document.getElementById('street').dataset.people || '[]').length > 0, null, { timeout: 3000 }).then(() => true, () => false)) return;
      await p.clock.fastForward(30000);
    }
    throw new Error('nobody on the street');
  };
  await goToStreet();
  const someone = JSON.parse(await p.$eval('#street', c => c.dataset.people))[0];
  PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${someone.lon}, ${someone.lat}), 4326) WHERE id = ${id}`);
  // a cap in the pockets to sell
  PSQL(`WITH i AS (SELECT inv_player(${id}) AS inv) INSERT INTO inv_items (inventory_id, slot, kind, qty) SELECT inv, inv_place(inv, 1, 1, -1), 'cap', 1 FROM i`);
  await p.reload(); await p.waitForSelector('#stats:not([hidden])'); await goToStreet(); await p.waitForTimeout(500);
  const near = async () => { const l = JSON.parse(await p.$eval('#street', c => c.dataset.people)); return l.find((x) => x.id === someone.id) || l[0]; };
  { const x = await near(); await tapAt(x.sx, x.sy); await p.waitForSelector('#talk:not([hidden])'); }
  await p.waitForSelector('#talk-acts [data-street=number]', { timeout: 10000 });
  const acts = await p.$$eval('#talk-acts button', l => l.map(x => x.textContent.trim()));
  console.log('walker panel:', acts.join(', '));
  for (const want of ['Ask for their number', 'Sell something', 'Seen any police?', 'Threaten']) if (!acts.includes(want)) throw new Error('no ' + want);
  const say = async (act) => {
    const before = await p.textContent('#talk-line');
    await p.click(`#talk-acts [data-street=${act}]`);
    await p.waitForFunction((b) => { const t = document.getElementById('talk-line').textContent; return t.length > 3 && t !== b; }, before, { timeout: 10000 });
    const line = (await p.textContent('#talk-line')).trim(); console.log(act + ':', line); await p.waitForTimeout(4200); return line;
  };
  await say('ask_police');
  await say('number');
  await p.click('#talk-acts [data-street=sell]');
  await p.waitForSelector('#talk-extra [data-street=sellslot]', { timeout: 10000 });
  console.log('sell picker:', (await p.textContent('#talk-line')).trim(), '|', await p.$$eval('#talk-extra button', l => l.map(x => x.textContent.trim()).join(', ')));
  await p.screenshot({ path: `${out}/street3-1-sell${phone ? '-phone' : ''}.png` });
  await p.click('#talk-extra [data-street=sellslot]');
  await p.waitForFunction(() => /Cap|buying|bought|interested|No thanks/i.test(document.getElementById('talk-line').textContent), null, { timeout: 10000 });
  console.log('sold:', (await p.textContent('#talk-line')).trim());
  await p.screenshot({ path: `${out}/street3-2-sold${phone ? '-phone' : ''}.png` });
  // an officer on patrol: wanted, so "Turn yourself in" is offered too
  PSQL(`UPDATE players SET wanted = 1, wanted_at = now() WHERE id = ${id}`);
  await p.click('#talk-acts [data-street=ignore]'); await p.waitForSelector('#talk', { state: 'hidden' });
  // patrols come and go with time (the same time gives the same street): wait for one to be on screen
  let cop = null, waited = 0;
  for (let i = 0; i < 80 && !cop; i++) {
    cop = JSON.parse(await p.$eval('#street', c => c.dataset.officers || '[]'))[0] || null;
    if (!cop) { await p.clock.fastForward(30000); waited += 30000; await p.waitForTimeout(400); }
  }
  if (!cop) throw new Error('no officer came by in 40 minutes');
  {
    // stand next to them (wanted: the client learns it when it loads), and find yourself on the map
    PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${cop.lon} + 0.0001, ${cop.lat}), 4326) WHERE id = ${id}; DELETE FROM rate_limits WHERE key = 'player:${id}'`);   // (the fast-forward above was a burst of requests)
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.click('#btn-findme'); await p.waitForTimeout(1500);
    const vp = p.viewportSize();
    let c2 = null;
    for (let i = 0; i < 10 && !c2; i++) {
      const l = JSON.parse(await p.$eval('#street', c => c.dataset.officers || '[]'));
      c2 = l.find((x) => x.id === cop.id) || l.sort((x, y) => Math.hypot(x.sx - vp.width / 2, x.sy - vp.height / 2) - Math.hypot(y.sx - vp.width / 2, y.sy - vp.height / 2))[0] || null;
      if (!c2) await p.waitForTimeout(500);
    }
    if (!c2) throw new Error('the officer went out of sight');
    await tapAt(c2.sx, c2.sy); await p.waitForSelector('#talk:not([hidden])');
    console.log('tapped:', (await p.textContent('#talk-name')).trim(), '|', (await p.textContent('#talk-line')).trim());
    const oa = await p.$$eval('#talk-acts button', l => l.map(x => x.textContent.trim()));
    console.log('officer panel:', oa.join(', '));
    for (const want of ['Am I in trouble?', 'Report a crime', 'Tip off a gang', 'Turn yourself in']) if (!oa.includes(want)) throw new Error('no ' + want);
    if (oa.includes('Threaten') || oa.includes('Pickpocket')) throw new Error('crimes offered against an officer');
    await say('record');
    await p.screenshot({ path: `${out}/street3-3-officer${phone ? '-phone' : ''}.png` });
    await say('report');
  }
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close(); restore();
})().catch(async (e) => { restore(); if (page) await page.screenshot({ path: `${out}/street3-failed${phone ? '-phone' : ''}.png` }).catch(() => {}); console.error(e); process.exit(1); });
