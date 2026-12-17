import { selectLayers, type Motion } from "./layers.js";
import { crouchRoot } from "./lowPose.js";

// Each pistol socket is the grip's rigid transform multiplied by [0,-51,17,1].
// Frames 0 and 1 cover a 120 ms tracer at 16 fps. Keep the full track for recoil.
const muzzle = [
  [-10.067417, -154.595062, 287.665131],
  [-9.974031, -153.930595, 287.721252],
  [-8.972086, -129.651735, 309.738575],
  [-9.099764, -132.225491, 307.773426],
  [-9.735521, -146.546653, 295.447174],
  [-10.160094, -155.243671, 287.619230],
  [-10.199375, -155.533997, 287.576996],
  [-10.160739, -155.259087, 287.603882],
  [-10.067417, -154.595062, 287.665131],
] as const;

const unit = .543 * 586 / (626 * 215.2);
const elevation = 23 * Math.PI / 180;
// drawMe starts at py - h + .03 * tileWidth, drawClip anchors 604/626 down.
const ground = -1 + .03 / (.56 * 1.95) + 604 / 626;

export function flashOffset(m: Motion, crouch: number): {x: number, y: number} {
  const upper = selectLayers(m);
  const offset = crouch > 0 ? crouchRoot(m, Math.min(1,crouch)).offset : upper;
  const frame = m.action === "pistolfire" ? Math.max(0, Math.min(muzzle.length - 1, Math.floor(m.frame))) : 0;
  const [x,y,z] = muzzle[frame]!;
  const a = upper.face * Math.PI / 4;
  const right = x * Math.cos(a) - y * Math.sin(a);
  const back = x * Math.sin(a) + y * Math.cos(a);
  return {
    x: offset.x + unit * right,
    y: offset.y + ground - unit * (back * Math.sin(elevation) + z * Math.cos(elevation)),
  };
}
