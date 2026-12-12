// Browser test of "in-game UI only" (owner, 2026-12-12): no browser dialog (alert, confirm, prompt, beforeunload) opens
// during the main flows (guest play, buying, selling through the game's own dialog, the menu views, signing out), the
// browser's context menu is blocked, text outside fields cannot be selected, and the page has a web app manifest.
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  const dialogs = []; p.on('dialog', d => { dialogs.push(d.type() + ': ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto('http://127.0.0.1:18080/?street=off'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'ingame' + Date.now() % 100000); await p.fill('#auth-pass', 'ingame-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  await p.fill('#search-input', 'P-2'); await p.waitForSelector('#search-results li[data-kind]'); await p.click('#search-results li[data-kind]');
  await p.waitForSelector('#panel button[data-act]');
  if (await p.$('#panel button[data-act=buy]:not([disabled])')) { await p.click('#panel button[data-act=buy]'); await p.waitForSelector('#panel .badge.mine'); await p.waitForSelector('#bills h3'); }
  // selling asks in the game's own dialog: cancel keeps it, confirm sells
  await p.click('#panel button[data-act=sell]'); await p.waitForSelector('#ask[open]');
  console.log('own dialog:', (await p.textContent('#ask-title')).trim());
  await p.click('#ask-cancel'); await p.waitForSelector('#ask', { state: 'hidden' });
  console.log('still mine after cancel:', await p.isVisible('#panel .badge.mine'));
  await p.click('#panel button[data-act=sell]'); await p.waitForSelector('#ask[open]'); await p.click('#ask-ok');
  await p.waitForSelector('#panel .badge.free'); console.log('sold through the game dialog');
  for (const v of ['properties', 'ledger', 'leaderboard', 'profile', 'news']) {
    await p.click('#btn-menu'); await p.click(`[data-view=${v}]`); await p.waitForSelector('#panel:not([hidden])');
  }
  console.log('full screen item:', await p.isVisible('#menu-fullscreen') || 'hidden (menu closed)');
  // the context menu and selection
  const blocked = await p.evaluate(() => {
    const out = {};
    for (const id of ['map', 'hud', 'panel']) {
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
      document.getElementById(id).dispatchEvent(ev); out[id] = ev.defaultPrevented;
    }
    out.selectBody = getComputedStyle(document.body).userSelect;
    out.selectInput = getComputedStyle(document.getElementById('search-input')).userSelect;
    out.manifest = !!document.querySelector('link[rel=manifest]');
    return out;
  });
  console.log('blocked:', JSON.stringify(blocked));
  await p.click('#map', { button: 'right', position: { x: 600, y: 400 } });
  await p.click('#btn-menu'); await p.click('[data-view=signout]'); await p.waitForSelector('#btn-signin:not([hidden])');
  const man = await (await p.request.get('http://127.0.0.1:18080/manifest.webmanifest')).json();
  console.log('manifest:', man.name, man.display, man.icons.length, 'icons');
  // leaving the page asks nothing
  await p.goto('about:blank');
  console.log('browser dialogs:', JSON.stringify(dialogs));
  const bad = dialogs.length > 0 || !blocked.map || !blocked.hud || !blocked.panel || blocked.selectBody !== 'none'
    || blocked.selectInput === 'none' || !blocked.manifest;
  console.log('errors', JSON.stringify(errs));
  if (errs.length || bad) throw new Error('in-game UI check failed: ' + JSON.stringify({ dialogs, blocked, errs }));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
