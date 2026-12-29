// contact.js: how a hand touches a thing, read on the skin's SURFACE. grip.js reads the skin's points only; these hands have about 20
// points on a fingertip, 5 to 9 mm apart, so a 9 mm thick stone can sit in the skin between them and still read as clear. This
// spreads samples over every triangle near the thing. Qualified in src/lib/handcraft/__tests__/go-stone.test.ts and stone-lab.html.
import * as THREE from 'three';
const V = () => new THREE.Vector3();
export const DIGITS = ['Thumb', 'Index', 'Mid', 'Ring', 'Pinky'];

// each triangle of the hand mesh, and the part it belongs to: the bone that carries most of it ('Index3', 'Hand', ...)
export function handParts(mesh, side = 'R') {
  const g = mesh.geometry, ix = g.index.array, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = mesh.skeleton.bones.map(b => b.name.replace(side + '_', '')), tris = [];
  for (let f = 0; f < ix.length; f += 3) { const w = {}; for (let e = 0; e < 3; e++) for (let k = 0; k < 4; k++) { const n = names[si.getComponent(ix[f + e], k)]; w[n] = (w[n] || 0) + sw.getComponent(ix[f + e], k); }
    tris.push({ v: [ix[f], ix[f + 1], ix[f + 2]], part: Object.entries(w).sort((a, b) => b[1] - a[1])[0][0] }); }
  return { mesh, tris, count: g.attributes.position.count };
}
// the posed skin in a frame: inv takes world to that frame
export function posed(H, inv, only = null) {
  H.mesh.updateMatrixWorld(true); const M = inv.clone().multiply(H.mesh.matrixWorld), out = new Array(H.count);
  for (let i = 0; i < H.count; i++) { if (only && !only[i]) continue; const v = V(); H.mesh.getVertexPosition(i, v); out[i] = v.applyMatrix4(M); }
  return out;
}
// the least of f(x,y,z) over a triangle, sampled `step` metres apart; returns [value, x, y, z]
export function overTriangle(a, b, c, f, step, best = [Infinity, 0, 0, 0]) {
  const n = Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / step));
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { const u = i / n, v = j / n, w = 1 - u - v, x = a.x * w + b.x * u + c.x * v, y = a.y * w + b.y * u + c.y * v, z = a.z * w + b.z * u + c.z * v, d = f(x, y, z); if (d < best[0]) best = [d, x, y, z]; }
  return best;
}
// the least of f over each part of the hand: { part: { d, at: [x, y, z] } }, metres. `far` skips triangles too far off to matter.
export function readParts(H, inv, f, { step = 0.0005, far = 0.02, parts = null } = {}) {
  const P = posed(H, inv), out = {};
  for (const t of H.tris) { if (parts && !parts.has(t.part)) continue; const [a, b, c] = t.v.map(i => P[i]);
    const near = Math.min(f(a.x, a.y, a.z), f(b.x, b.y, b.z), f(c.x, c.y, c.z)), o = out[t.part] || (out[t.part] = [Infinity, 0, 0, 0]);
    if (near > far && near > o[0]) continue; out[t.part] = overTriangle(a, b, c, f, near > far ? 1 : step, o); }
  return Object.fromEntries(Object.entries(out).map(([k, [d, x, y, z]]) => [k, { d, at: [x, y, z] }]));
}
// is a stone held between thumb and index? The rule, in mm: both pads touch (gap 0.5 or less), no skin is over 1 deep in it, the two
// touches are at least 150 degrees apart round the stone, and both are on its rim (8 mm or more from its middle).
export const HELD = { gap: 0.5, deep: 1, apart: 150, rim: 8 };
export function stoneHold(H, inv, sdf, opt) {
  const r = readParts(H, inv, sdf, opt), mm = x => +(x * 1000).toFixed(2), th = r.Thumb3, ix = r.Index3;
  let deepest = Infinity, where = null; for (const [k, v] of Object.entries(r)) if (v.d < deepest) { deepest = v.d; where = k; }
  let apart = Math.abs(Math.atan2(th.at[2], th.at[0]) - Math.atan2(ix.at[2], ix.at[0])) * 180 / Math.PI; if (apart > 180) apart = 360 - apart;
  const rim = Math.min(Math.hypot(th.at[0], th.at[2]), Math.hypot(ix.at[0], ix.at[2]));
  const o = { thumb: mm(th.d), index: mm(ix.d), apart: +apart.toFixed(0), rim: mm(rim), deepest: mm(deepest), deepestPart: where, at: { thumb: th.at.map(mm), index: ix.at.map(mm) } };
  const why = [o.thumb > HELD.gap && 'thumb off', o.index > HELD.gap && 'index off', o.deepest < -HELD.deep && where + ' sunk in', o.apart < HELD.apart && 'not opposed', o.rim < HELD.rim && 'not on the rim'].filter(Boolean);
  return { ...o, why, held: !why.length };
}
// is a stone held the Go player's way? The middle finger touches its top and the index its underside (gap 0.5 mm or less each), no skin
// is over 1 mm deep, and the two touches are within half a stone of each other, so the stone is squeezed and not levered out.
export const CLAMPED = { gap: 0.5, deep: 1, apart: 11 };
export function clampHold(H, inv, sdf, opt) {
  const r = readParts(H, inv, sdf, opt), mm = x => +(x * 1000).toFixed(2), m = r.Mid3, ix = r.Index3; let deepest = Infinity, where = null; for (const [k, v] of Object.entries(r)) if (v.d < deepest) { deepest = v.d; where = k; }
  const o = { mid: mm(m.d), index: mm(ix.d), apart: +(Math.hypot(m.at[0] - ix.at[0], m.at[2] - ix.at[2]) * 1000).toFixed(1), deepest: mm(deepest), deepestPart: where, at: { mid: m.at.map(mm), index: ix.at.map(mm) } };
  const why = [o.mid > CLAMPED.gap && 'middle off', o.index > CLAMPED.gap && 'index off', o.deepest < -CLAMPED.deep && where + ' sunk in', m.at[1] <= 0 && 'middle not on top', ix.at[1] >= 0 && 'index not underneath', o.apart > CLAMPED.apart && 'levered'].filter(Boolean);
  return { ...o, why, held: !why.length };
}
