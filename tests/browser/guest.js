// Browser test: play as a guest with one click (a Guest badge; buying is offered as "Create an account to buy"; the
// leaderboard shows the guest's would-be rank), reload (the guest stays), save progress from the leaderboard, buy, appear
// on the leaderboard by name, and sign in again with the name and password. Fails on any page error.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])');
  const toast = await p.textContent('#toasts'); console.log('guest:', toast.trim().slice(0, 70));
  const save = await p.isVisible('#btn-save'); console.log('save button shown:', save);
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel button[data-act]');
  console.log('guest badge shown:', await p.isVisible('#guest-badge'));
  console.log('guest is offered:', (await p.textContent('#panel .actions')).trim(), '| buy button:', !!(await p.$('#panel button[data-act=buy]')));
  await p.reload(); await p.waitForSelector('#stats:not([hidden])');
  console.log('still the guest after reload:', await p.isVisible('#btn-save'));
  await p.click('#btn-menu'); await p.click('[data-view=leaderboard]'); await p.waitForSelector('#panel .list li.you');
  console.log('leaderboard for a guest:', (await p.textContent('#panel .list li.you')).replace(/\s+/g, ' ').trim());
  const name = 'saved' + Date.now() % 100000;
  // "Create an account" from the leaderboard saves the guest's progress
  await p.click('#panel button[data-act=claim]'); await p.waitForSelector('#auth[open]');
  console.log('dialog:', await p.textContent('#auth-title'));
  await p.fill('#auth-user', name); await p.fill('#auth-pass', 'saved-password-1'); await p.click('#auth-submit');
  await p.waitForSelector('#btn-save', { state: 'hidden' });
  console.log('saved as', name, '| save button gone | guest badge:', await p.isVisible('#guest-badge'));
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel button[data-act=buy]');
  console.log('after saving, P-2 offers:', (await p.textContent('#panel .actions')).trim(), '|', ((await p.textContent('#panel .lock')) || '').trim());
  await p.click('#btn-menu'); await p.click('[data-view=leaderboard]'); await p.waitForTimeout(600);
  console.log('on the leaderboard by name:', (await p.textContent('#panel .list')).includes(name));
  await p.click('#btn-menu'); await p.click('[data-view=signout]'); await p.waitForSelector('#btn-signin:not([hidden])');
  await p.click('#btn-signin'); await p.fill('#auth-user', name); await p.fill('#auth-pass', 'saved-password-1'); await p.click('#auth-submit');
  await p.waitForSelector('#stats:not([hidden])');
  await p.click('#btn-menu'); await p.click('[data-view=properties]'); await p.waitForTimeout(500);
  console.log('after signing in by name:', (await p.textContent('#panel .sub')));
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
