// stone.js: the Go set's sizes and the stone's surface, in metres. One source for the models (scripts/handcraft/go-props.mjs), the
// contact measure (contact.js) and the hand (stone-hand.js), so what is measured is what is drawn.
//
// The stone is a lens 22 mm across and 9 mm thick, its rim rounded to 1 mm. Its frame: centre at the origin, +Y through the flat way.
import { Matrix4 } from 'three';
export const STONE = { a: 0.011, h: 0.0045, r: 0.001 };
// 9x9 board: lines 22 mm apart across and 23.7 mm deep (a point is a little longer than wide, as on a full board)
export const BOARD = { n: 9, dx: 0.022, dz: 0.0237, margin: 0.014, thick: 0.02 };
// the bowl: outer radius, height, wall
export const BOWL = { r: 0.056, h: 0.042, wall: 0.005 };

const ai = STONE.a - STONE.r, hi = STONE.h - STONE.r, R = (ai * ai + hi * hi) / (2 * hi), C = R - hi; // the inner lens the rim rounding grows from
// signed distance to the stone's surface (negative inside), exact
export function stoneSDF(x, y, z) {
  const q = Math.hypot(x, z), v = Math.abs(y), l = Math.hypot(q, v + C) || 1e-12;
  const onArc = -C + R * (v + C) / l >= 0;
  return (onArc ? l - R : Math.hypot(q - ai, v)) - STONE.r;
}
// the stone's half outline as [radius, height], foot to crown, for a lathe
export function stoneProfile(arc = 14, rim = 6) {
  const th = Math.asin(ai / R), top = [];
  for (let i = 0; i <= arc; i++) { const t = th * i / arc; top.push([(R + STONE.r) * Math.sin(t), (R + STONE.r) * Math.cos(t) - C]); }
  for (let i = 1; i <= rim; i++) { const t = th + (Math.PI / 2 - th) * i / rim; top.push([ai + STONE.r * Math.sin(t), STONE.r * Math.cos(t)]); }
  const bottom = top.slice(0, -1).map(([a, b]) => [a, -b]);
  top[0][0] = bottom[0][0] = 0;
  return [...bottom, ...top.reverse()];
}
// a point's name from the player's side: columns A to J (no I) from the player's left, rows 1 to 9 from the player's edge
const COLS = 'ABCDEFGHJ';
export function pointXZ(name) { // metres from the board's middle: x to the player's right, z away from the player
  const c = COLS.indexOf(name[0].toUpperCase()), r = +name.slice(1) - 1;
  if (c < 0 || !(r >= 0 && r < BOARD.n) || !Number.isInteger(r)) throw new Error('no point ' + name + ' on a 9x9 board');
  return { x: (c - 4) * BOARD.dx, z: (r - 4) * BOARD.dz };
}
export function nearestPoint(x, z) { const c = Math.round(x / BOARD.dx) + 4, r = Math.round(z / BOARD.dz) + 4; return c < 0 || r < 0 || c > 8 || r > 8 ? null : COLS[c] + (r + 1); }
// a stone tipped `deg` about the crosswise axis, its far rim on the board, as a matrix from the stone's frame to its point's frame
export function stoneTilt(deg) {
  const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t); let low = 0; for (const [r, y] of stoneProfile()) low = Math.max(low, r * s + Math.abs(y) * c);
  return new Matrix4().makeRotationX(-t).setPosition(0, low - STONE.h, 0);
}
