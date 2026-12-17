// Project the barrel tip from the same nine transforms as the prone firing sheet.
// Return a normalized offset from the map position. No change to attack vectors.
const tip = [
 [
  -37.0,
  -232.34406,
  64.7245
 ],
 [
  -37.0,
  -221.39214,
  78.31312
 ],
 [
  -37.0,
  -210.03919,
  91.20701
 ],
 [
  -37.0,
  -218.37487,
  81.85069
 ],
 [
  -37.0,
  -229.08468,
  68.89784
 ],
 [
  -37.0,
  -232.34406,
  64.7245
 ],
 [
  -37.0,
  -232.34406,
  64.7245
 ],
 [
  -37.0,
  -232.34406,
  64.7245
 ],
 [
  -37.0,
  -232.34406,
  64.7245
 ]
] as const;
export function proneMuzzle(row: number, phase: number) {
  const [x,y,z] = tip[Math.min(8, Math.max(0, Math.round((phase || 0)*8)))]!;
  const a = row * Math.PI / 4, el = 23 * Math.PI / 180;
  const k = .543 * 586 / (626 * 215.2);
  return { x:k*(x*Math.cos(a) - y*Math.sin(a)),
    y:604/626 - 1 + .03/(.56 * 1.95) - k*((x*Math.sin(a)+y*Math.cos(a))*Math.sin(el) + z*Math.cos(el)) };
}
