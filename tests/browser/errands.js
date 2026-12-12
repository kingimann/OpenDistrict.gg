// Browser test of the errand mini-games (server migration 030): for each kind of errand, stand at its place, press
// "I'm here", and play the game for real through the page (tapping doors, shelf items, pipe pieces, the Walk/Step
// button and trays), then see the pay. Run as `node errands.js <out> [desktop|phone]`; screenshots go to <out>.
// The errands are put in place with SQL (who gives one is street life's business, tested in street2.js). Fails on
// any page error or browser dialog.
const { chromium, devices } = require('playwright');
const { execFileSync } = require('child_process');
const out = process.argv[2] || '.';
const size = process.argv[3] || 'desktop';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim();
const AT = [-79.3852, 43.6498];

// the pipe puzzle: a path from the tap to the drain, each piece turned to fit (depth first)
function solvePipes(p) {
  const n = p.n, N = 1, E = 2, S = 4, W = 8;
  const rot = (m, k) => { for (let i = 0; i < ((k % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15; return m; };
  const opp = { [N]: S, [S]: N, [E]: W, [W]: E };
  const seen = new Set(); const plan = new Map();
  const go = (x, y, came) => {
    if (x < 0 || y < 0 || x >= n || y >= n) return false;
    const k = y * n + x; if (seen.has(k)) return false;
    seen.add(k);
    const base = p.pieces[k] === 's' ? (N | S) : (N | E);
    for (let r = 0; r < 4; r++) {
      const m = rot(base, r); if (!(m & came)) continue;
      const out = m & ~came & 15;
      plan.set(k, (r - p.turns[k] + 8) % 4);
      if (out === E && x === n - 1) { if (y === p.exit) return true; continue; }
      const [nx, ny] = out === N ? [x, y - 1] : out === E ? [x + 1, y] : out === S ? [x, y + 1] : [x - 1, y];
      if (go(nx, ny, opp[out])) return true;
    }
    plan.delete(k); seen.delete(k);
    return false;
  };
  if (!go(0, p.entry, W)) throw new Error('no pipe path');
  return plan;
}

(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext(size === 'phone' ? { ...devices['iPhone 13'] } : { viewport: { width: 1280, height: 800 } });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/40[0-9]|429/.test(m.text())) errs.push(m.text()); });
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  let game = null;
  p.on('response', async (r) => { if (r.url().includes('/api/street/errand/start')) game = await r.json().catch(() => null); });
  await p.goto('http://127.0.0.1:18080/'); await p.waitForSelector('#auth[open]');
  await p.fill('#auth-user', 'runner' + Date.now() % 100000); await p.fill('#auth-pass', 'runner-password-1');
  await p.click('#auth-submit'); await p.waitForSelector('#stats:not([hidden])');
  const token = await p.evaluate(() => localStorage.getItem('openwar.token'));
  const me = await p.evaluate(async (t) => (await fetch('/api/me', { headers: { Authorization: 'Bearer ' + t } })).json(), token);
  await p.evaluate(async ([t, at]) => fetch('/api/travel/place', { method: 'POST', headers: { Authorization: 'Bearer ' + t, 'Content-Type': 'application/json' }, body: JSON.stringify({ lon: at[0], lat: at[1] }) }), [token, AT]);
  const trays = Object.fromEntries(PSQL("SELECT word || '|' || kind FROM errand_words WHERE kind <> 'item'").split('\n').map((l) => l.split('|')));
  const kinds = size === 'phone' ? ['fixit', 'shopping', 'dogwalk'] : ['delivery', 'shopping', 'fixit', 'dogwalk', 'paperwork', 'moving'];
  for (const kind of kinds) {
    PSQL(`UPDATE street_tasks SET done_at = now() WHERE player_id = ${me.id} AND done_at IS NULL;
          UPDATE players SET loc = ST_SetSRID(ST_MakePoint(${AT[0]}, ${AT[1]}), 4326) WHERE id = ${me.id};
          INSERT INTO street_tasks (player_id, ped, kind, label, dest, pay, expires_at, difficulty)
          VALUES (${me.id}, '1/1/L0', '${kind}', '10 Test Street', ST_SetSRID(ST_MakePoint(${AT[0]}, ${AT[1]}), 4326), 120, now() + interval '15 minutes', 0.3)`);
    await p.reload(); await p.waitForSelector('#stats:not([hidden])');
    await p.waitForSelector('#errand:not([hidden])', { timeout: 10000 });
    const chip = (await p.textContent('#errand-text')).trim();
    const cash0 = (await p.textContent('#stat-cash')).trim();
    game = null;
    await p.click('#errand-done');
    await p.waitForSelector('#game:not([hidden]) .eg', { timeout: 10000 });
    await p.waitForFunction(() => true); while (!game) await p.waitForTimeout(50);
    const shot = `${out}/errand-${size}-${kind}.png`;
    if (game.parcels) {
      for (let k = 0; k < game.parcels.length; k++) {
        await p.waitForTimeout(350);
        const want = (await p.textContent('#eg-parcel span')).replace('No. ', '');
        if (k === 1) await p.screenshot({ path: shot });
        await p.click(`.eg-door:has(span:text-is("${want}"))`);
      }
    } else if (game.shelf) {
      const list = await p.$$eval('#eg-list span', (l) => l.map((x) => x.textContent));
      await p.screenshot({ path: shot.replace('.png', '-list.png') });
      await p.waitForSelector('#eg-shelf:not([hidden])', { timeout: 10000 });
      for (const [i, item] of list.entries()) {
        await p.waitForTimeout(300);
        await p.click(`#eg-shelf button:text-is("${item}")`);
        if (i === 1) await p.screenshot({ path: shot });
      }
    } else if (game.pipes) {
      await p.screenshot({ path: shot.replace('.png', '-start.png') });
      // (the water may get through on the way, by another route: then the game ends there)
      const through = () => p.evaluate(() => !!document.querySelector('.eg-pipes.through'));
      let shotTaken = false;
      for (const [k, times] of solvePipes(game.pipes)) {
        for (let i = 0; i < times && !(await through()); i++) { await p.click(`.eg-pipe[data-k="${k}"]`); await p.waitForTimeout(160); }
        if (await through()) {
          await p.screenshot({ path: shot });
          shotTaken = true;
          break;
        }
      }
      if (!shotTaken) throw new Error('the pipes never connected');
    } else if (game.timing) {
      // tap in the middle of the zone: watched every frame in the page, as a person watches the marker
      for (let k = 0; k < game.timing.rounds.length; k++) {
        // (a person needs a moment after the round begins: no tap in its first 350 ms)
        await p.evaluate(() => new Promise((res) => {
          let since = 0;
          const f = () => {
            const z = document.getElementById('eg-zone'), m = document.getElementById('eg-marker');
            const zl = parseFloat(z.style.left), zw = parseFloat(z.style.width), ml = parseFloat(m.style.left);
            if (m.style.opacity !== '1') since = 0;
            else if (!since) since = performance.now();
            if (since && performance.now() - since > 350 && ml > zl + zw * 0.3 && ml < zl + zw * 0.7) {
              document.getElementById('eg-go').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
              return res();
            }
            requestAnimationFrame(f);
          };
          requestAnimationFrame(f);
        }));
        if (k === 1) await p.screenshot({ path: shot });
        await p.waitForTimeout(150);
      }
    } else if (game.sort) {
      for (let k = 0; k < game.sort.papers.length; k++) {
        await p.waitForTimeout(350);
        const paper = (await p.textContent('#eg-paper')).trim();
        if (k === 1) await p.screenshot({ path: shot });
        await p.click(`.eg-trays button[data-t="${trays[paper]}"]`);
      }
    }
    await p.waitForSelector('#game', { state: 'hidden', timeout: 15000 });
    await p.waitForFunction(() => /Perfect|Good enough|badly|too long|real try/.test(document.getElementById('toasts').textContent), null, { timeout: 10000 });
    const said = (await p.textContent('#toasts')).match(/(Perfect|Good enough|That went badly|You took too long|That was not)[^$]*\$?[0-9]*[^.]*\./)?.[0];
    await p.waitForFunction((c) => document.getElementById('stat-cash').textContent.trim() !== c, cash0, { timeout: 5000 }).catch(() => {});
    console.log(`${kind} (${game.game}): chip "${chip}" | ${said} | cash ${cash0} -> ${(await p.textContent('#stat-cash')).trim()}`);
    if (!/Perfect|Good enough/.test(said || '')) throw new Error(`${kind}: not paid: ${said}`);
    await p.waitForTimeout(400);
  }
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
