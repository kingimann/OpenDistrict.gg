// Lighting primitives in screen space and projected tile space. No dependence on a global camera.
type C = CanvasRenderingContext2D;
type XY = [number, number];
type Project = (x: number, y: number, z?: number) => XY;

export function pool(c: C, x: number, y: number, rx: number, ry: number, rgb: string, power: number, angle = 0): void {
  if (rx <= 0 || ry <= 0 || power <= 0) return;
  c.save();
  c.translate(x, y);
  if (angle) c.rotate(angle);
  c.scale(rx, ry);
  c.drawImage(poolSprite(rgb, power), -1, -1, 2, 2);
  c.restore();
}
// each colour and strength painted once as a small picture and reused (a fresh gradient per light per frame was costly)
const pools = new Map<string, HTMLCanvasElement>();
function poolSprite(rgb: string, power: number): HTMLCanvasElement {
  const key = rgb + '|' + Math.round(power * 100);
  let cv = pools.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = cv.height = 96;
  const c = cv.getContext('2d')!, g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  g.addColorStop(0, 'rgba(' + rgb + ',' + power + ')');
  g.addColorStop(0.47, 'rgba(' + rgb + ',' + power * 0.52 + ')');
  g.addColorStop(1, 'rgba(' + rgb + ',0)');
  c.fillStyle = g; c.fillRect(0, 0, 96, 96);
  if (pools.size > 400) pools.clear();
  pools.set(key, cv);
  return cv;
}

export function footLight(c: C, x: number, y: number, radius: number, intensity = 1): void {
  pool(c, x + radius * 0.84, y + radius * 0.24, radius * 1.78, radius * 0.48, '9,18,33', intensity * 0.32, 0.24);
  pool(c, x, y, radius * 1.12, radius * 0.48, '5,9,21', 0.63);
}

// Ground occlusion and a cast silhouette in the direction of the window light. The footprint
// corners stay in the original camera and the penumbra widens as the object gets taller.
export function cast(c: C, p: Project, x: number, y: number, w: number, d: number, h: number, power = 1): void {
  const reach = Math.min(5, h) * 0.74, drift = -reach * 0.18;
  const a = p(x, y), b = p(x + w, y), e = p(x + w, y + d), f = p(x, y + d);
  const at = p(x + reach, y + drift), bt = p(x + w + reach, y + drift), et = p(x + w + reach, y + d + drift);
  c.save();
  c.globalAlpha *= power;
  c.beginPath(); c.moveTo(...a); c.lineTo(...at); c.lineTo(...bt); c.lineTo(...et); c.lineTo(...e); c.lineTo(...f); c.closePath();
  const g = c.createLinearGradient(a[0], a[1], bt[0], bt[1]);
  g.addColorStop(0, 'rgba(9,22,45,.34)'); g.addColorStop(1, 'rgba(13,25,44,.13)');
  c.fillStyle = g; c.fill();
  c.beginPath(); c.moveTo(...a); c.lineTo(...b); c.lineTo(...e); c.lineTo(...f); c.closePath();
  c.lineJoin = 'round';
  const pen = Math.max(1, Math.min(9, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.13));
  c.lineWidth = pen * 2; c.strokeStyle = 'rgba(12,20,38,.08)'; c.stroke();
  c.lineWidth = pen; c.strokeStyle = 'rgba(6,13,24,.18)'; c.stroke();
  c.restore();
}

// Uses a face's own vertical axis. A long wall's lower edge should stay uniformly dark.
export function wallShade(c: C, base: XY, rim: XY, end: XY, dark = false): void {
  const dx = end[0] - base[0], dy = end[1] - base[1], denom = dx * dx + dy * dy;
  if (denom < 16 || Math.abs(rim[1] - base[1]) < 4) return;
  const k = (rim[1] - base[1]) * dx / denom;
  const g = c.createLinearGradient(base[0], base[1], base[0] - k * dy, base[1] + k * dx);
  g.addColorStop(0, dark ? 'rgba(5,13,32,.4)' : 'rgba(9,21,42,.27)');
  g.addColorStop(0.27, dark ? 'rgba(16,34,60,.16)' : 'rgba(19,38,65,.06)');
  g.addColorStop(0.86, dark ? 'rgba(62,99,141,.07)' : 'rgba(255,238,192,.11)');
  g.addColorStop(1, 'rgba(255,237,198,.19)');
  c.fillStyle = g; c.fill();
}

// Light through four panes. Project the sill and the frame onto the actual floor.
export function sunPanes(c: C, p: Project, side: 'left' | 'back', u: number, v: number, w: number, h: number): void {
  const ray = (i: number, j: number): XY => side === 'left' ? p(j * 1.45, i - j * 0.24) : p(i + j * 0.8, j * 0.96);
  const g = c.createLinearGradient(...ray(u + w / 2, v), ...ray(u + w / 2, v + h));
  g.addColorStop(0, 'rgba(255,225,152,.43)'); g.addColorStop(1, 'rgba(255,235,188,.20)');
  c.fillStyle = g;
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    const x = u + i * w / 2 + 0.03, y = v + j * h / 2 + 0.03;
    const right = x + w / 2 - 0.06, top = y + h / 2 - 0.06;
    c.beginPath(); c.moveTo(...ray(x, y)); c.lineTo(...ray(right, y)); c.lineTo(...ray(right, top)); c.lineTo(...ray(x, top)); c.closePath(); c.fill();
  }
}

// Radius and edge thickness follow the local table transform including zoom.
export function chipDepth(c: C, x: number, y: number, width: number): void {
  pool(c, x + width * 0.07, y + width * 0.097, width * 0.56, width * 0.49, '3,8,17', 0.78);
}
