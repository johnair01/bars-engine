// clamp-bake.js: the search that found the Go player's hold in first-hand.js: the stone lies between the pad of the middle finger (on
// top) and the nail side of the index (underneath), out ahead of the hand, so the player sees it. Run once per hand; the result is frozen.
//
// Setting a stone down is one motion in three keys, in the frame of the point it lands on (origin at the resting stone's centre, +Y up,
// +Z toward the player): `hold`, the far rim on the board and the stone tilted up toward the hand; `half`; and `flat`, the stone down,
// the middle finger still on it and the index drawn out. Played backwards it takes a stone off the heap.
import * as THREE from 'three';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import * as C from './contact.js';
import { STONE, BOARD, stoneSDF, stoneTilt } from './stone.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180;

const hinge = (G, f, j) => G.digits[f].F.clone().cross(G.N).normalize().applyQuaternion(G.digits[f].flatQ[j].clone().invert());
// 15 rotations: index and middle set by absolute degrees from a flat hand; the thumb, ring and little finger from handcraft's Rest
export function clampFingers(G, rest, bones, x) {
  const out = rest.map(q => q.clone()), at = n => bones.indexOf(n);
  for (const [f, a] of [['Index', 'i'], ['Mid', 'm']]) { const D = G.digits[f];
    for (let j = 0; j < 3; j++) { const q = j ? D.flatQ[j - 1].clone().invert().multiply(D.flatQ[j]) : D.flatQ[0].clone();
      if (!j) q.multiply(Q().setFromAxisAngle(G.N.clone().applyQuaternion(D.flatQ[0].clone().invert()), x[a + 's'] * DEG)); // toward or away from its neighbour
      out[at(f + (j + 1))].copy(q.multiply(Q().setFromAxisAngle(hinge(G, f, j), x[a + (j + 1)] * DEG))); } }
  for (const f of ['Ring', 'Pinky']) out[at(f + 1)].multiply(Q().setFromAxisAngle(hinge(G, f, 0), -x.lift * DEG));
  out[at('Thumb1')].multiply(Q().setFromAxisAngle(G.digits.Thumb.along[0].clone().cross(V(0, 1, 0)).normalize(), x.ta * DEG)).multiply(Q().setFromAxisAngle(V(0, 1, 0), x.tb * DEG));
  return out;
}
export function pointM(G, x) { // the point's frame in the hand frame
  const P = x.pitch * DEG, L = x.roll * DEG, Y = G.N.clone().multiplyScalar(-Math.cos(P)).addScaledVector(G.D, -Math.sin(P)).normalize();
  Y.multiplyScalar(Math.cos(L)).addScaledVector(G.K, Math.sin(L)).normalize();
  const X = G.K.clone().addScaledVector(Y, -G.K.dot(Y)).normalize().negate(), Z = X.clone().cross(Y); // X to the player's right, Z toward the player
  return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(G.palmC.clone().addScaledVector(G.K, x.k).addScaledVector(G.D, x.d).addScaledVector(G.N, x.n));
}
const NEXT = [-3, -2, -1, 0, 1, 2, 3].flatMap(a => [-3, -2, -1, 0, 1, 2, 3].map(b => [a * BOARD.dx, b * BOARD.dz])).filter(([a, b]) => a || b); // every point the hand can lie over, all of them taken
const segs = (a0, a1, b0, b1) => { let m = Infinity; for (let i = 0; i <= 6; i++) for (let j = 0; j <= 6; j++) m = Math.min(m, a0.clone().lerp(a1, i / 6).distanceTo(b0.clone().lerp(b1, j / 6))); return m; };
const R = { k: [-0.03, 0.045], d: [0.03, 0.13], n: [-0.02, 0.09], pitch: [10, 65], roll: [-25, 25], i1: [0, 85], i2: [5, 95], i3: [0, 65], is: [-14, 14], m1: [-5, 75], m2: [0, 80], m3: [-5, 50], ms: [-14, 14], lift: [-10, 45], ta: [-25, 25], tb: [-25, 25], tilt: [22, 60] };

export function bakeClamp(G, bank, { n = 4000, seed = 7, keep = 4 } = {}) {
  const rest = HC.holdPose(bank, 'Rest', 'R', 0), H = C.handParts(G.hand), HB = G.HB, setF = q => { HC.setFingers(G.p, 'R', q, bank); HB.updateMatrixWorld(true); };
  const tips = new Set(['Index2', 'Index3', 'Mid2', 'Mid3']), all = new Set(H.tris.map(t => t.part)), wp = b => b.getWorldPosition(V()), keys = Object.keys(R), S = { k: 1e-3, d: 1e-3, n: 1e-3 };
  // the pads' own directions, so the middle finger's pad and the index's nail do the touching
  const padOf = f => G.N.clone().applyQuaternion(G.digits[f].flatQ[2].clone().invert());
  const pads = { Index: padOf('Index'), Mid: padOf('Mid') };
  const ev = (x, key, near, step = 0.0015) => {
    const tilt = key === 'hold' ? x.tilt : key === 'half' ? near.tilt / 2 : 0; setF(clampFingers(G, rest, bank.bones, x));
    const W = GR.handWorld(G).multiply(pointM(G, x)), inv = W.clone().invert(), St = stoneTilt(tilt), r = C.readParts(H, W.clone().multiply(St).invert(), stoneSDF, { step, parts: tips }), m = r.Mid3, i = r.Index3, mm = 1000;
    let low = Infinity, side = 0; for (const p of C.posed(H, inv)) { low = Math.min(low, p.y + STONE.h); if (p.y < STONE.h + 0.001) for (const [a, b] of NEXT) { if (Math.abs(p.x - a) > 0.012 || Math.abs(p.z - b) > 0.012) continue; const d = stoneSDF(p.x - a, p.y, p.z - b); if (d < 0.0006) side += (0.0006 - d) * mm; } }
    const b = f => G.digits[f].bones, tipP = f => { const e = b(f)[2]; return wp(e).add(G.digits[f].along[2].clone().applyQuaternion(e.getWorldQuaternion(Q())).multiplyScalar(G.digits[f].len[2])); };
    const I = [wp(b('Index')[1]), wp(b('Index')[2]), tipP('Index')], M = [wp(b('Mid')[1]), wp(b('Mid')[2]), tipP('Mid')]; let gap = Infinity; for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) gap = Math.min(gap, segs(I[a], I[a + 1], M[c], M[c + 1]));
    const up = V(0, 1, 0).transformDirection(W.clone().multiply(St)), dir = f => pads[f].clone().applyQuaternion(b(f)[2].getWorldQuaternion(Q())).dot(up); // middle: pad looks down at the stone (-1); index: nail looks up at it (pad down, -1)
    const pm = dir('Mid'), pi = dir('Index'), deep = Math.min(...Object.values(r).map(v => v.d)), mr = Math.hypot(m.at[0], m.at[2]), ir = Math.hypot(i.at[0], i.at[2]), apart = Math.hypot(m.at[0] - i.at[0], m.at[2] - i.at[2]);
    const tipZ = tipP('Mid').applyMatrix4(inv).z * mm; // how far over the stone the middle fingertip reaches: the far rim is at -11
    const pos = (v, w = 1) => w * Math.max(0, v); let cost = 5 * Math.abs(m.d * mm + 0.15) + pos(1 - m.at[1] * mm, 8) + pos(mr * mm - 7.5, 2) + pos(-0.4 - deep * mm, 40) + pos(0.5 - low * mm, 12) + 1.5 * side + pos(12.5 - gap * mm, 6) + pos(pm + 0.8, 20) + pos(-6 - tipZ, 0.4) + pos(x.pitch - 35, 0.15)
      + 0.04 * Math.abs(x.i3 - 0.6 * x.i2) + 0.04 * Math.abs(x.m3 - 0.6 * x.m2) + 0.02 * Math.abs(x.roll) + 0.015 * (Math.abs(x.ta) + Math.abs(x.tb)) + 0.02 * Math.abs(x.lift - 10) + 0.05 * (Math.abs(x.is) + Math.abs(x.ms));
    if (key === 'hold') cost += 5 * Math.abs(i.d * mm + 0.15) + pos(1 + i.at[1] * mm, 8) + pos(ir * mm - 9.5, 2) + pos(apart * mm - 6, 1) + pos(pi + 0.55, 20);
    else { cost += pos(0.3 - i.d * mm, 10) + pos(i.d * mm - (key === 'half' ? 3 : 6), 0.6) + 0.12 * 1000 * Math.hypot(x.k - near.k, x.d - near.d, x.n - near.n) + 0.15 * (Math.abs(x.pitch - near.pitch) + Math.abs(x.roll - near.roll)); for (const k of ['i1', 'i2', 'i3', 'is', 'm1', 'm2', 'm3', 'ms', 'lift', 'ta', 'tb']) cost += 0.02 * Math.abs(x[k] - near[k]); }
    return { x, cost, tilt, mid: m.d * mm, ix: i.d * mm, deep: deep * mm, low: low * mm, side, tipZ, gap: gap * mm, pm, pi, apart: apart * mm, midAt: m.at.map(v => +(v * mm).toFixed(1)), ixAt: i.at.map(v => +(v * mm).toFixed(1)) };
  };
  let rs = seed; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647, cl = (k, v) => Math.max(R[k][0], Math.min(R[k][1], v));
  const walk = (s0, key, near) => { let cur = ev(s0, key, near); for (const st of [8, 4, 2, 1, 0.5, 0.2]) { let mv = true, g = 0; while (mv && g++ < 25) { mv = false; for (const k of keys) for (const sg of [-1, 1]) { const e = ev({ ...cur.x, [k]: cl(k, cur.x[k] + sg * st * (S[k] || 1)) }, key, near); if (e.cost < cur.cost - 1e-5) { cur = e; mv = true; } } } } return cur; };
  // a start: random angles, with the stone put just under the middle fingertip those angles give
  const start = () => { const x = Object.fromEntries(keys.map(k => [k, R[k][0] + rnd() * (R[k][1] - R[k][0])])); setF(clampFingers(G, rest, bank.bones, x)); const e = G.digits.Mid.bones[2], w = wp(e).add(G.digits.Mid.along[2].clone().multiplyScalar(G.digits.Mid.len[2] * 0.6).add(pads.Mid.clone().multiplyScalar(0.012)).applyQuaternion(e.getWorldQuaternion(Q()))).applyMatrix4(GR.handWorld(G).invert()).sub(G.palmC); x.k = cl('k', w.dot(G.K)); x.d = cl('d', w.dot(G.D)); x.n = cl('n', w.dot(G.N)); return ev(x, 'hold', null, 0.004); };
  const pool = Array.from({ length: n }, start).sort((a, b) => a.cost - b.cost), done = pool.slice(0, keep).map(s => walk(s.x, 'hold')).sort((a, b) => a.cost - b.cost), hold = done[0];
  const flat = walk(hold.x, 'flat', hold.x), mid = Object.fromEntries(keys.map(k => [k, (hold.x[k] + flat.x[k]) / 2])), half = walk(mid, 'half', { ...mid, tilt: hold.x.tilt });
  const key = e => ({ tilt: +e.tilt.toFixed(3), fingers: clampFingers(G, rest, bank.bones, e.x).map(q => q.toArray().map(v => +v.toFixed(4))), point: pointM(G, e.x).toArray().map(v => +v.toFixed(5)) });
  return { hold, half, flat, others: done.slice(1).map(d => +d.cost.toFixed(1)), keys: [flat, half, hold].map(key), all: all.size };
}
