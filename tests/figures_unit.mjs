// Unit tests of the figures (client/src/figures.ts): the same person every time, a walk with nearly straight standing
// legs and no knee snapping, feet that stay planted, a run that never over-reaches, and no text or brand in the art.
// Run: node --no-warnings tests/figures_unit.mjs (after tools/build_client.sh).
import { figure, footAt, hipAt, WALK, RUN, G, whoOf } from '../client/dist/figures.js';
let pass = 0, fail = 0;
const ok = (got, want, what) => { if (JSON.stringify(got) === JSON.stringify(want)) { pass++; console.log('  pass  ' + what); } else { fail++; console.log(`  FAIL  ${what}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`); } };
const L1 = 47, L2 = 45, ANK = 8;
const knee = (hx, hy, ax, ay) => { const d = Math.min(Math.hypot(ax - hx, ay - hy), L1 + L2); return 180 - Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)))) * 180 / Math.PI; };
const reach = (g, ph) => { const f = footAt(g, ph); return Math.hypot(f.x, G - ANK - f.h - hipAt(g, ph)); };

ok(figure({ id: 'abc', role: 'ped', mood: 'happy', pose: 'walk' }).svg === figure({ id: 'abc', role: 'ped', mood: 'happy', pose: 'walk' }).svg, true, 'the same id draws the same person');
ok(figure({ id: 'abc', role: 'ped', mood: 'happy' }).svg !== figure({ id: 'abd', role: 'ped', mood: 'happy' }).svg, true, 'another id, another person');
ok(figure({ id: 'x', role: 'ped', mood: 'busy', pose: 'walk' }).view, 'side', 'walking and running are drawn side-on');
ok(figure({ id: 'x', role: 'ped', mood: 'busy', pose: 'talk' }).view, 'front', 'standing and talking face you');
const svg = figure({ id: 'cop', role: 'police', mood: 'angry', pose: 'idle' }).svg;
ok([/<text/.test(svg), /scale\(1\.3/.test(svg), (svg.match(/data-p="(thigh|shin|foot|up|fore|hand)[LRNF]"/g) || []).length], [false, false, 12], 'no text in the art, no stretching, two joints in every limb (12 parts)');
for (const [name, g] of [['walk', WALK], ['run', RUN]]) {
  let maxStep = 0, prev = null, worst = 0, over = 0;
  for (let i = 0; i <= 200; i++) {
    const ph = i / 200, f = footAt(g, ph), k = knee(0, hipAt(g, ph), f.x, G - ANK - f.h);
    if (prev !== null) maxStep = Math.max(maxStep, Math.abs(k - prev));
    prev = k;
    if (f.planted && Math.abs(ph - g.stance / 2) < 0.03) worst = Math.max(worst, k);
    if (f.planted && reach(g, ph) > L1 + L2 + 0.5) over++;
  }
  if (name === 'walk') {
    ok(worst < 10, true, `walk: the standing leg nearly straight at mid-step (knee ${worst.toFixed(1)} degrees)`);
    ok(maxStep < 4, true, `walk: no knee snaps (largest change ${maxStep.toFixed(1)} degrees per half a percent of the stride)`);
  } else ok(maxStep < 6, true, `run: no knee snaps (largest change ${maxStep.toFixed(1)} degrees per half a percent of the stride)`);
  ok(over, 0, `${name}: a planted foot is always within reach (never over-stretched)`);
  // planted: on the ground, sliding back at one speed (the body moving over it at stride / stance time)
  const v = [];
  for (let i = 1; i < 40; i++) { const a = footAt(g, (i / 40) * g.stance * 0.7), b = footAt(g, ((i + 1) / 40) * g.stance * 0.7); v.push(Math.round((b.x - a.x) * 1000)); }
  ok(new Set(v).size, 1, `${name}: a planted foot keeps still on the ground (one speed under the body)`);
}
const p = { id: '9/9/1/0', kind: 'walker', mood: 'tired', look: { skin: '#e2b48e', hair: '#3b2a1c', top: '#3a5a8c', bag: false } };
ok([whoOf(p, 'talk', 'nurse', '25-35').job, whoOf(p, 'talk', 'retiree', '65+').age, whoOf(p, 'talk', 'tourist').bag], ['nurse', 'elderly', true], 'what the server says they look like dresses the figure');
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
