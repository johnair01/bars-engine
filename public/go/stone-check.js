// stone-check.js: reads a whole turn, frame by frame: is the stone held, where does it land, and does any skin of the hand go into the
// stone, the other stones, the bowl, the board or the table. Millimetres; negative is inside. `thumb` is the finger opposite the
// index: the middle finger in first-hand.js's hold.
import * as THREE from 'three';
import * as C from './contact.js';
import { stoneSDF, nearestPoint, STONE, BOARD, BOWL } from './stone.js';
import { PLACE } from './stone-hand.js';
const box = (x, y, z, c, h) => { const a = Math.abs(x - c[0]) - h[0], b = Math.abs(y - c[1]) - h[1], d = Math.abs(z - c[2]) - h[2]; return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(Math.max(a, b, d), 0); };
const T = PLACE.table, W = (BOARD.n - 1) * BOARD.dx / 2 + BOARD.margin, D = (BOARD.n - 1) * BOARD.dz / 2 + BOARD.margin;
export const SOLIDS = {
  board: (x, y, z) => box(x, y, z, [PLACE.board.x, PLACE.board.y - BOARD.thick / 2, PLACE.board.z], [W, BOARD.thick / 2, D]),
  table: (x, y, z) => box(x, y, z, [(T.x[0] + T.x[1]) / 2, PLACE.top - T.thick / 2, (T.z[0] + T.z[1]) / 2], [(T.x[1] - T.x[0]) / 2, T.thick / 2, (T.z[1] - T.z[0]) / 2]),
};
export function measureTurn(p, go, { fps = 30, from = 0, to = go.seconds, step = 0.001 } = {}) {
  const H = C.handParts(go.G.hand), other = C.handParts(p.meshes.find(m => m.name === 'hand-L'), 'L'), mm = x => +(x * 1000).toFixed(2), rows = [], I = new THREE.Matrix4();
  const low = (f, inv = I) => { const r = C.readParts(H, inv, f, { step, far: 0.01 }); let d = Infinity, k = ''; for (const [n, v] of Object.entries(r)) if (v.d < d) { d = v.d; k = n; } return [mm(d), k]; };
  const bowlInv = new THREE.Matrix4().makeTranslation(...go.bowl.position.clone().negate().toArray()), bowl = bowlSolid(go.bowl);
  for (let i = Math.round(from * fps); i <= Math.round(to * fps); i++) {
    const t = i / fps, s = go.pose(t), inv = go.stone.matrixWorld.clone().invert(), h = (go.hold || C.stoneHold)(H, inv, stoneSDF, { step });
    const others = [...go.inBowl, ...go.down].map(o => { o.updateMatrixWorld(true); return o; }).filter(o => o.position.distanceTo(new THREE.Vector3().setFromMatrixPosition(p.bones.R_Index3.matrixWorld)) < 0.09);
    let st = [Infinity, '']; for (const o of others) { const r = low(stoneSDF, o.matrixWorld.clone().invert()); if (r[0] < st[0]) st = r; }
    const A = C.posed(H, I), B = C.posed(other, I); let hands = Infinity; for (const a of A) for (const b of B) hands = Math.min(hands, a.distanceToSquared(b)); // skin point to skin point, enough to see a clash
    const c = go.stone.position; rows.push({ swap: !!s.swap, hands: mm(Math.sqrt(hands)), t: +t.toFixed(3), holds: s.held, thumb: h.thumb ?? h.mid, index: h.index, apart: h.apart, deepest: h.deepest, part: h.deepestPart, why: h.why.join(), pressed: !!s.touching, seated: h.held, stones: st[0], stonePart: st[1], board: low(SOLIDS.board)[0], table: low(SOLIDS.table)[0], bowl: low(bowl, bowlInv)[0], bend: +s.bend.toFixed(0), twist: +s.twist.toFixed(0), short: mm(s.short), stone: [c.x, c.y, c.z].map(mm) });
  }
  const hold = rows.filter(r => r.holds), min = k => Math.min(...rows.map(r => r[k])), end = go.stone.position, dx = PLACE.board.x - end.x, dz = end.z - PLACE.board.z;
  let jump = 0; for (let i = 1; i < rows.length; i++) jump = Math.max(jump, Math.hypot(...rows[i].stone.map((v, k) => v - rows[i - 1].stone[k])));
  return { rows, sum: { framesHeld: hold.length, seated: hold.filter(r => r.seated).length, swap: (l => l.length ? { deepest: Math.min(...l.map(r => r.deepest)), loosest: Math.max(...l.map(r => r.deepest)) } : null)(rows.filter(r => r.swap)), off_while_pressed: Math.max(0, ...rows.filter(r => r.pressed).map(r => r.thumb)), thumb: [Math.min(...hold.map(r => r.thumb)), Math.max(...hold.map(r => r.thumb))], index: [Math.min(...hold.map(r => r.index)), Math.max(...hold.map(r => r.index))], deepest: min('deepest'), stones: min('stones'), board: min('board'), table: min('table'), bowl: min('bowl'), hands: min('hands'), bend: Math.max(...rows.map(r => r.bend)), twist: Math.max(...rows.map(r => Math.abs(r.twist))), short: Math.max(...rows.map(r => r.short)), jump: +jump.toFixed(1),
    named: go.point, landed: nearestPoint(dx, dz), off: mm(Math.hypot(end.x - go.to.x, end.z - go.to.z)), foot: mm(end.y - STONE.h - PLACE.board.y) } };
}
// the bowl as a solid of turning, read off its own model's outline
function bowlSolid(obj) {
  const seen = new Map(); obj.traverse(o => { if (!o.isMesh) return; const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) if (Math.abs(a.getZ(i)) < 1e-6 && a.getX(i) >= -1e-9) seen.set(i, [a.getX(i), a.getY(i)]); });
  const pts = [...seen.values()].filter((q, i, l) => !i || Math.hypot(q[0] - l[i - 1][0], q[1] - l[i - 1][1]) > 1e-6);
  return (x, y, z) => { const r = Math.hypot(x, z); if (r > BOWL.r + 0.02 || y > BOWL.h + 0.02) return 0.02; let d = Infinity, s = 1;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [ax, ay] = pts[j], [bx, by] = pts[i], ex = bx - ax, ey = by - ay, wx = r - ax, wy = y - ay, l = ex * ex + ey * ey, t = l ? Math.max(0, Math.min(1, (wx * ex + wy * ey) / l)) : 0; d = Math.min(d, Math.hypot(wx - ex * t, wy - ey * t)); if ((ay > y) !== (by > y) && r < ex * (y - ay) / (ey || 1e-12) + ax) s = -s; }
    return s * d; };
}
