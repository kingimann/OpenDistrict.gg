// Walking in a scene as a player does (WASD on a desktop, the drag stick on a phone), for browser tests: the scenes
// have no tap or click to walk. walkUp steers the player (the stage's data-me: sx, sy on the screen) to a point on the
// screen given by goal() (asked again each step, as things and people move), until within a few pixels of it.
async function push(p, sel, phone, dx, dy, ms) {
  if (!phone) {
    const ks = [dx > 0.38 && 'KeyD', dx < -0.38 && 'KeyA', dy > 0.38 && 'KeyS', dy < -0.38 && 'KeyW'].filter(Boolean);
    for (const k of ks) await p.keyboard.down(k);
    await p.waitForTimeout(ms);
    for (const k of ks) await p.keyboard.up(k);
    return;
  }
  await p.$eval(`${sel} canvas`, (c, [dx, dy, ms]) => new Promise((res) => {
    const r = c.getBoundingClientRect(), cx = r.x + r.width / 2, cy = r.y + r.height * 0.7, n = Math.hypot(dx, dy) || 1;
    const tx = cx + dx / n * 40, ty = cy + dy / n * 40;
    const ev = (t, x, y) => c.dispatchEvent(new PointerEvent(t, { pointerId: 9, pointerType: 'touch', isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true }));
    ev('pointerdown', cx, cy); ev('pointermove', (cx + tx) / 2, (cy + ty) / 2); ev('pointermove', tx, ty);
    setTimeout(() => { ev('pointerup', tx, ty); res(); }, ms);
  }), [dx, dy, ms]);
}
async function walkUp(p, sel, phone, goal, near = 6, done = null) {
  let last = null, stuck = 0, side = 1, detours = 0;
  for (let k = 0; k < 120; k++) {
    const me = JSON.parse(await p.$eval(sel, (e) => e.dataset.me || '{}'));
    if (done && await done(me)) return me;   // (the scene already offers what we came for: its E prompt)
    const [tx0, ty0] = await goal();
    // the scene's own route round what is in the way, where it offers one (the rooms); else straight at it
    const [gx, gy] = await p.$eval(sel, (e, [x, y]) => (e.route ? e.route(x, y) : [x, y]), [tx0, ty0]);
    const final = gx === tx0 && gy === ty0;
    let dx = gx - me.sx, dy = gy - me.sy;
    const d = Math.hypot(dx, dy);
    if (d <= (final ? near : 8)) { if (final) return me; continue; }
    if (last && Math.hypot(me.sx - last.sx, me.sy - last.sy) < 1) stuck++; else stuck = 0;
    last = me;
    if (stuck >= 2) {   // round what is in the way: back off a little, then a longer leg to one side (the other side next time)
      side = -side; stuck = 0; last = null;
      await push(p, sel, phone, -dx / d, -dy / d, 200);
      await push(p, sel, phone, side * dy / d, -side * dx / d, 500 + 150 * detours++);
      await p.waitForTimeout(180);
      continue;
    }
    await push(p, sel, phone, dx / d, dy / d, Math.max(45, Math.min(450, d * 2.2)));
    await p.waitForTimeout(180);
  }
  throw new Error('could not walk up to ' + JSON.stringify(await goal()));
}
module.exports = { push, walkUp };
