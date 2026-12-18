// Browser test of going inside a place (client/src/visit.ts, interior.ts): at a bank, its card offers "Go inside",
// which opens a pop-up over the map with the bank's 2.5D room. Tapping a counter walks the character there first (round
// the queue rope); the teller takes a deposit, the ATM pays out cash (debit) or an advance (credit), the loans desk lends and
// issues credit cards, and the teller takes the card's payment and moves savings. All
// the money moves are the server's (POST /api/places/use). Screenshots go to the folder given as the first argument
// (desktop, and a phone with "phone" as the second). Fails on any page error.
const { chromium } = require('playwright');
const { walkUp } = require('./steer.js');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const phone = process.argv[3] === 'phone';
const dev = phone ? 'phone' : 'desktop';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGOPTIONS: '-c search_path=openwar,public,extensions', PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev' } }).toString().trim();
const NOON = new Date('2026-06-10T16:30:00Z');
const RADIUS = PSQL("SELECT value FROM settings WHERE key = 'start.radius_m'");
const WAS = PSQL("SELECT kind || '|' || name FROM venues WHERE property_id = 2");
PSQL("UPDATE settings SET value = '1' WHERE key = 'start.radius_m'");   // no start-city screen
(async () => {
  const b = await chromium.launch();
  try {
    const p = await b.newPage(phone ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
    await p.clock.install({ time: NOON });
    await p.addInitScript(() => (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1')));   // no daily reward box
    const errs = []; p.on('pageerror', e => errs.push(e.message));
    p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });
    p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
    const tap = async ([x, y]) => (phone ? p.touchscreen.tap(x, y) : p.mouse.click(x, y));
    try {
      const name = 'saver' + Date.now() % 100000;
      await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
      await p.fill('#auth-user', name); await p.fill('#auth-pass', 'saver-password-1');
      await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
      const id = PSQL(`SELECT id FROM players WHERE username = '${name}'`);
      const look = async () => {   // the map on the bank's building
        await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
        await p.waitForSelector('#panel .prop-head'); await p.click('#panel-close');
        await p.waitForFunction(() => JSON.parse(document.getElementById('map').dataset.places || '[]').some((m) => m.kind === 'bank'), null, { timeout: 15000 });
      };
      // stand in the bank, with $200 in cash and nothing in the bank
      // a bank on property 2, as the API test puts there (what was there comes back after)
      PSQL("INSERT INTO venues (kind, property_id, name, place, tile) SELECT 'bank', 2, 'Larkspur Trust', centroid, 'test' FROM properties WHERE id = 2 ON CONFLICT (property_id) DO UPDATE SET kind = 'bank', name = 'Larkspur Trust'");
      const v = PSQL("SELECT id || ',' || ST_X(place) || ',' || ST_Y(place) FROM venues WHERE kind = 'bank' AND property_id = 2").split(',');
      if (v.length !== 3) throw new Error('no bank on property 2');
      PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${v[1]}, ${v[2]}), 4326), cash = 200, bank = 0 WHERE id = ${id}`);
      await p.reload(); await p.waitForSelector('#stats:not([hidden])');
      await look();
      for (let tries = 0; ; tries++) {
        await p.waitForTimeout(700);
        const bank = JSON.parse(await p.$eval('#map', (c) => c.dataset.places)).find((m) => m.kind === 'bank');
        await tap([bank.x, bank.y]);
        if (await p.waitForSelector('#placecard:not([hidden])', { timeout: 3000 }).then(() => true, () => false)) break;
        if (tries === 3) throw new Error('the bank card did not open');
      }
      const acts = await p.$$eval('#pc-acts button', (l) => l.map((x) => x.textContent.trim()));
      console.log(dev, 'card:', (await p.textContent('#pc-name')).trim(), '|', acts.join(', '));
      if (!acts.includes('Go inside')) throw new Error('the bank card should offer Go inside');
      await p.screenshot({ path: `${out}/inside-1-card-${dev}.png` });

      // inside: the pop-up, over the map
      await p.click('#pc-acts [data-place=inside]');
      await p.waitForSelector('#visit .vi-stage canvas');
      await p.waitForFunction(() => JSON.parse(document.getElementById('vi-stage').dataset.things || '[]').length >= 5, null, { timeout: 10000 });
      await p.waitForTimeout(1500);   // the characters' pictures
      await p.screenshot({ path: `${out}/inside-2-room-${dev}.png` });
      const box = await p.$eval('#vi-stage', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
      const find = async (label) => {
        const t = JSON.parse(await p.$eval('#vi-stage', (e) => e.dataset.things)).find((x) => x.label === label);
        if (!t) throw new Error('nothing called ' + label + ' inside');
        return t;
      };
      // where a thing is on the screen; off the edge (a phone), drag the room until it shows, as a player would
      // walk up to a thing with the keys (the stick on a phone), then where it is on the screen (a tap on it in reach uses it)
      const thing = async (label) => {
        await walkUp(p, '#vi-stage', phone, async () => { const t = await find(label); return [t.gx, t.gy]; }, 5);
        const t = await find(label);
        return [box.x + t.x, box.y + t.y];
      };
      // talking: anyone in the room can be tapped; the character walks up and the conversation opens
      const who = async (name) => {
        const l = JSON.parse(await p.$eval('#vi-stage', (e) => e.dataset.people || '[]'));
        const t = l.find((x) => x.name === name);
        if (!t) throw new Error(name + ' is not on screen: ' + l.map((x) => x.name).join(', '));
        return t;
      };
      const person = async (name) => {   // walk up to them first (their counter, or beside them)
        await walkUp(p, '#vi-stage', phone, async () => (await who(name)).g, 6).catch(() => {});
        const t = await who(name);
        return [box.x + t.x, box.y + t.y];
      };
      const talkTo = async (name) => {
        for (let i = 0; i < 8; i++) {   // (customers walk about: aim again if they moved away), then E (the prompt on a phone)
          const prompted = async () => (await p.$eval('#vi-stage', (e) => e.querySelector('.in-prompt:not([hidden])')?.textContent || '')).includes(name);
          await walkUp(p, '#vi-stage', phone, async () => (await who(name)).g, 6, prompted).catch(() => {});
          if (await prompted()) { if (phone) await p.tap('#vi-stage .in-prompt'); else await p.keyboard.press('e'); } else await tap(await person(name));
          if (await p.waitForFunction((n) => { const h = document.querySelector('#vi-sheet:not([hidden]) h4'); return h && h.textContent.startsWith(n); }, name, { timeout: 8000 }).then(() => true, () => false)) return;
        }
        throw new Error('could not talk to ' + name);
      };
      await talkTo('Dez');
      const asks = await p.$$eval('#vi-sheet [data-ask]', (l) => l.map((x) => x.textContent.trim()));
      console.log(dev, 'the guard:', (await p.textContent('#vi-sheet .vi-said')).trim(), '|', asks.join(' / '));
      if (!asks.includes('Any trouble lately?')) throw new Error('the guard should be asked about trouble');
      await p.click('#vi-sheet [data-ask="0"]');
      await p.waitForTimeout(700);
      console.log(dev, 'guard answers:', (await p.textContent('#vi-sheet .vi-said')).trim());
      await p.screenshot({ path: `${out}/inside-2b-talk-${dev}.png` });
      await p.click('#vi-sheet [data-ask=bye]');
      await talkTo('Lena');
      await p.click('#vi-sheet [data-ask="2"]');
      await p.waitForTimeout(700);
      console.log(dev, 'a customer\'s tip:', (await p.textContent('#vi-sheet .vi-said')).trim());
      await p.screenshot({ path: `${out}/inside-2c-customer-${dev}.png` });
      await p.click('#vi-sheet [data-ask=bye]');
      // a teller's "I'd like to bank some money" leads to their window
      await talkTo('Theo');
      await p.click('#vi-sheet [data-ask="2"]');
      // a new player has no account: the counter opens one, and hands over a debit card
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-act=open_account]', { timeout: 5000 });
      console.log(dev, 'Theo took us to', (await p.textContent('#vi-sheet h4')).trim(), '|', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.screenshot({ path: `${out}/inside-2d-no-account-${dev}.png` });
      await p.click('#vi-sheet [data-act=open_account]');
      await p.waitForSelector('#vi-sheet .vi-acct', { timeout: 10000 });
      console.log(dev, 'opened:', (await p.textContent('#vi-sheet .vi-line')).trim(), '|', (await p.textContent('#vi-sheet .vi-acct')).replace(/\s+/g, ' ').trim());
      const card = PSQL(`SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id} AND i.kind = 'debit_card'`);
      if (card !== '1') throw new Error('the debit card should be in the pockets');
      await p.screenshot({ path: `${out}/inside-2e-account-${dev}.png` });
      await p.click('#vi-sheet [data-close]');
      // window 2: the character walks there first (round the rope), then the teller's sheet; pay in $50
      await tap(await thing('Window 2'));
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-act=deposit]', { timeout: 10000 });
      await p.waitForFunction(() => !JSON.parse(document.getElementById('vi-stage').dataset.me).walking, null, { timeout: 5000 });
      const stood = JSON.parse(await p.$eval('#vi-stage', (e) => e.dataset.me));
      console.log(dev, 'walked to the teller:', JSON.stringify(stood));
      if (Math.hypot(stood.x - 5.5, stood.y - 3) > 0.3) throw new Error('the character should stand at window 2');
      await p.fill('#vi-sheet input', '50'); await p.click('#vi-sheet [data-act=deposit]');
      await p.waitForFunction(() => /Deposited \$50/.test(document.querySelector('#vi-sheet .vi-line').textContent), null, { timeout: 10000 });
      console.log(dev, 'teller:', (await p.textContent('#vi-sheet .vi-line')).trim(), '|', (await p.textContent('#vi-money')).replace(/\s+/g, ' ').trim());
      await p.waitForTimeout(400);
      await p.screenshot({ path: `${out}/inside-3-teller-${dev}.png` });
      // more than they have: refused by the server, said in the sheet
      await p.fill('#vi-sheet input', '5000'); await p.click('#vi-sheet [data-act=deposit]');
      await p.waitForSelector('#vi-sheet .vi-line.bad', { timeout: 10000 });
      console.log(dev, 'too much:', (await p.textContent('#vi-sheet .vi-line')).trim());
      // the ATM: take out $20
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('ATM'));
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-act="cash:20"]', { timeout: 10000 });
      await p.click('#vi-sheet [data-act="cash:20"]');
      await p.waitForFunction(() => /\$20/.test(document.querySelector('#vi-sheet .vi-line').textContent), null, { timeout: 10000 });
      console.log(dev, 'ATM:', (await p.textContent('#vi-sheet .vi-line')).trim(), '|', (await p.textContent('#vi-money')).replace(/\s+/g, ' ').trim());
      await p.screenshot({ path: `${out}/inside-4-atm-${dev}.png` });
      const money = PSQL(`SELECT cash || ',' || bank FROM players WHERE id = ${id}`);
      console.log(dev, 'server: cash,bank =', money);
      if (money !== '170,30') throw new Error('after paying in 50 and taking out 20: cash 170, bank 30, not ' + money);
      // the water cooler: a cup of water (thirst, by the server)
      PSQL(`UPDATE players SET thirst = 40, vitals_at = now() WHERE id = ${id}`);
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('Water cooler'));
      await p.waitForFunction(() => /cold water/.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'water:', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.screenshot({ path: `${out}/inside-4b-water-${dev}.png` });
      // the loans desk: this bank's loans (borrow one), then a credit card (approved on the score: an item, and a limit)
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('Loans & credit'));
      await p.waitForSelector('#vi-sheet:not([hidden]) .vi-tabs [data-tab=loans].on', { timeout: 10000 });
      await p.waitForSelector('#vi-sheet [data-borrow]', { timeout: 10000 });
      const offers = await p.$$eval('#vi-sheet .vi-offer b', (l) => l.map((x) => x.textContent.trim()));
      console.log(dev, 'loans here:', offers.join(', '));
      await p.fill('#vi-sheet input', '500');
      await p.click('#vi-sheet [data-borrow]:not([disabled])');
      await p.waitForFunction(() => /\$500 at /.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'borrowed:', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.screenshot({ path: `${out}/inside-5-loans-${dev}.png` });
      await p.click('#vi-sheet [data-tab=card]');
      await p.waitForSelector('#vi-sheet [data-bank=card_apply]');
      console.log(dev, 'card offer:', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.click('#vi-sheet [data-bank=card_apply]');
      await p.waitForFunction(() => /^Approved!/.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'card:', (await p.textContent('#vi-sheet .vi-line')).trim(), '|', (await p.textContent('#vi-sheet .vi-acct')).replace(/\s+/g, ' ').trim());
      if (PSQL(`SELECT count(*) FROM inv_items i JOIN inventories v ON v.id = i.inventory_id WHERE v.player_id = ${id} AND i.kind = 'credit_card'`) !== '1') throw new Error('the credit card should be in the pockets');
      await p.screenshot({ path: `${out}/inside-6-card-${dev}.png` });
      // a cash advance at the ATM, on the card
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('ATM'));
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-tab=credit]', { timeout: 10000 });
      await p.click('#vi-sheet [data-tab=credit]');
      await p.click('#vi-sheet [data-adv="20"]');
      await p.waitForFunction(() => /Cash advance: \$20/.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'ATM credit:', (await p.textContent('#vi-sheet .vi-line')).trim());
      // the teller: the card's bill paid from chequing; savings
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('Window 1'));
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-tab=card]', { timeout: 10000 });
      await p.click('#vi-sheet [data-tab=card]');
      await p.waitForSelector('#vi-sheet [data-bank=card_pay]', { timeout: 10000 });
      console.log(dev, 'the bill:', (await p.textContent('#vi-sheet .vi-acct')).replace(/\s+/g, ' ').trim());
      await p.click('#vi-sheet [data-chip]:nth-child(2)');   // all of it
      await p.click('#vi-sheet [data-bank=card_pay]');
      await p.waitForFunction(() => /Paid \$/.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'paid:', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.click('#vi-sheet [data-tab=savings]');
      await p.waitForSelector('#vi-sheet .vi-acct', { timeout: 10000 });
      console.log(dev, 'savings:', (await p.textContent('#vi-sheet .vi-line')).trim());
      await p.screenshot({ path: `${out}/inside-7-savings-${dev}.png` });
      // the statement: every move on chequing, newest first
      await p.click('#vi-sheet [data-tab=history]');
      await p.waitForSelector('#vi-sheet .vi-hist > div', { timeout: 10000 });
      const hist = await p.$$eval('#vi-sheet .vi-hist > div', (l) => l.map((x) => x.textContent.replace(/\s+/g, ' ').trim()));
      console.log(dev, 'history:', hist.slice(0, 5).join(' | '));
      for (const want of ['Deposit', 'Withdrawal', 'Loan', 'Credit card payment']) if (!hist.some((h) => h.startsWith(want))) throw new Error('no ' + want + ' on the statement');
      await p.screenshot({ path: `${out}/inside-8-history-${dev}.png` });
      // an overdraft, applied for at the desk (the score decides)
      await p.click('#vi-sheet [data-close]');
      await tap(await thing('Loans & credit'));
      await p.waitForSelector('#vi-sheet:not([hidden]) [data-tab=od]', { timeout: 10000 });
      await p.click('#vi-sheet [data-tab=od]');
      PSQL(`UPDATE player_empire SET credit = 85 WHERE player_id = ${id}`);   // a good score, for a yes
      await p.click('#vi-sheet [data-bank=od_apply]');
      await p.waitForFunction(() => /^Approved! You can go up to/.test(document.querySelector('#vi-sheet .vi-line')?.textContent || ''), null, { timeout: 10000 });
      console.log(dev, 'overdraft:', (await p.textContent('#vi-sheet .vi-line')).trim(), '|', (await p.textContent('#vi-sheet .vi-acct')).replace(/\s+/g, ' ').trim());
      await p.screenshot({ path: `${out}/inside-9-overdraft-${dev}.png` });
      // leaving closes the pop-up and the map is back
      await p.click('#vi-leave');
      await p.waitForSelector('#visit', { state: 'detached' });
      console.log(dev, 'left the bank');
      console.log(dev, 'errors', JSON.stringify(errs));
      if (errs.length) throw new Error('page errors: ' + errs.join('; '));
    } catch (e) { await p.screenshot({ path: `${out}/inside-fail-${dev}.png` }); throw e; }
  } finally {
    PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
    if (WAS) { const [k, n] = WAS.split('|'); PSQL(`UPDATE venues SET kind = '${k}', name = '${n.replace(/'/g, "''")}' WHERE property_id = 2`); }
    await b.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
