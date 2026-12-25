// first-hand.js: the player's own hands at the Go board, seen from the player's eyes (Wendell, 2026-12-25: "This can also be first person
// so you can see your own hands but we don't need to render the players character aside from their hands"). The body is loaded for its
// arm and hidden; the hands and a plain sleeve are drawn. The hold is the Go player's: the stone between the middle fingertip and the
// back of the index fingertip, so the stone stays in sight and the hand clears the stones already down.
//
//   const go = firstHand(p, bank, set, { point: 'E5' });   // p, bank and set as for stone-hand.js; adds go.group, and go.eye for the camera
//   go.pose(t);                                            // any time t, 0 to go.seconds; go.stone
import * as THREE from 'three';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import { stoneTilt } from './stone.js';
import { clampHold } from './contact.js';
import { PLACE, pointAt, heap, solveArm, spreadTwist } from './stone-hand.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180, UP = V(0, 1, 0);

// Three keys found by clamp-bake.js (seed 77): stone flat with the index drawn out, half tipped, and held. `point` is the frame of the
// stone's resting place in the hand frame. Good at HEIGHT (stone-hand.js) on this hand only.
export const CLAMP = {
  'sect-woman-b': [{ tilt: 0, point: [0.94977, -0.20164, 0.23934, 0, -0.27528, -0.17445, 0.9454, 0, -0.14888, -0.9638, -0.22119, 0, -5e-05, 0.16532, -0.0434, 1],
      fingers: [[-0.055, -0.9468, 0.0408, 0.3144], [0.222, -0.132, 0.1769, 0.9497], [0.1485, 0, 0.0879, 0.985], [-0.0253, -0.9506, 0.1461, 0.2729], [0.0657, -0.5772, 0.0086, 0.8139], [0.1399, 0, -0.074, 0.9874], [-0.0674, -0.9188, 0.0991, -0.3762], [0.183, -0.1379, -0.1582, 0.9605], [0.0743, 0, -0.0855, 0.9936], [-0.0502, -0.6579, 0.192, -0.7265], [0.1244, 0.382, -0.2365, 0.8847], [0.0949, 0, -0.0765, 0.9925], [-0.025, -0.504, 0.327, 0.799], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] },
    { tilt: 26.06, point: [0.95352, -0.19918, 0.22612, 0, -0.26199, -0.17725, 0.94865, 0, -0.14888, -0.9638, -0.22119, 0, 0.00036, 0.16371, -0.04336, 1],
      fingers: [[-0.0454, -0.9474, 0.045, 0.3137], [0.2175, -0.1322, 0.1733, 0.9514], [0.1448, 0, 0.0858, 0.9857], [-0.0253, -0.9506, 0.1461, 0.2729], [0.0657, -0.5772, 0.0086, 0.8139], [0.1247, 0, -0.0659, 0.99], [-0.0674, -0.9188, 0.0991, -0.3762], [0.183, -0.1379, -0.1582, 0.9605], [0.0743, 0, -0.0855, 0.9936], [-0.0502, -0.6579, 0.192, -0.7265], [0.1244, 0.382, -0.2365, 0.8847], [0.0949, 0, -0.0765, 0.9925], [-0.025, -0.504, 0.327, 0.799], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] },
    { tilt: 52.12, point: [0.94977, -0.20164, 0.23934, 0, -0.27528, -0.17445, 0.9454, 0, -0.14888, -0.9638, -0.22119, 0, -0.00152, 0.15848, -0.04379, 1],
      fingers: [[-0.0771, -0.9452, 0.0269, 0.316], [0.222, -0.132, 0.1769, 0.9497], [0.1706, 0, 0.101, 0.9801], [-0.0253, -0.9506, 0.1461, 0.2729], [0.0657, -0.5772, 0.0086, 0.8139], [0.1094, 0, -0.0578, 0.9923], [-0.0674, -0.9188, 0.0991, -0.3762], [0.183, -0.1379, -0.1582, 0.9605], [0.0743, 0, -0.0855, 0.9936], [-0.0502, -0.6579, 0.192, -0.7265], [0.1244, 0.382, -0.2365, 0.8847], [0.0949, 0, -0.0765, 0.9925], [-0.025, -0.504, 0.327, 0.799], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] }],
};
export const BOWL_AT = V(-0.235, PLACE.top, 0.125); // farther out than the seated set's, so the hand clears it at the board's right edge
export const EYE = { at: V(-0.045, 1.12, -0.19), to: V(-0.045, 0.7, 0.115), fov: 47 };
export const BEATS = { reach: 0.25, over: 0.95, touch: 1.25, held: 1.6, lift: 1.68, up: 2.0, above: 2.65, down: 2.95, flat: 3.1, leave: 3.3, clear: 3.65, home: 4.5, end: 5 };
const sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); };
const track = (keys, t, mix = (a, b, w) => a + (b - a) * w) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys[keys.length - 1][1]; };

function sleeve(color) { // a cloth tube round the forearm, its cuff over the edge where the hand is cut
  const g = new THREE.LatheGeometry([[0.026, 0.02], [0.034, 0.016], [0.036, 0.0], [0.035, -0.03], [0.042, -0.14], [0.05, -0.3]].map(a => new THREE.Vector2(...a)), 28), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide }));
  m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m;
}
export function firstHand(p, bank, set, { point = 'E5', color = 'black', stones = [], cloth = 0x8f3d36 } = {}) {
  const K = CLAMP[p.key]; if (!K) throw new Error('no first-person hold for ' + p.key);
  const B = BEATS, P = { ...PLACE, bowl: BOWL_AT }, G = GR.gripRig(p, 'R'), group = new THREE.Group(), put = (o, pos, q) => { const c = o.clone(true); c.position.copy(pos); if (q) c.quaternion.copy(q); group.add(c); return c; };
  put(set['board-9x9'], P.board); const bowl = put(set.bowl, P.bowl), pile = heap(0, 0.01), from = pile[pile.length - 1].p.clone().add(P.bowl), to = pointAt(point);
  const inBowl = pile.slice(0, -1).map(o => put(set['stone-' + color], o.p.clone().add(P.bowl), o.q)), down = stones.map(([n, c]) => put(set['stone-' + c], pointAt(n))), stone = put(set['stone-' + color], from);
  for (const m of p.meshes) if (!/^hand-/.test(m.name)) m.visible = false; // only the hands are drawn
  const cuffs = { R: sleeve(cloth), L: sleeve(cloth) }; group.add(cuffs.R, cuffs.L);
  // the hold: hand in the point's frame, fingers and tilt, at any w from 0 (flat) to 1 (held)
  const keys = K.map(k => { const pos = V(), q = Q(); new THREE.Matrix4().fromArray(k.point).invert().decompose(pos, q, V()); return { tilt: k.tilt, pos, q, f: k.fingers.map(a => Q().fromArray(a).normalize()) }; });
  const hold = w => { const x = Math.max(0, Math.min(1, w)) * 2, i = Math.min(1, Math.floor(x)), u = x - i, a = keys[i], b = keys[i + 1]; const tilt = a.tilt + (b.tilt - a.tilt) * u, ease = i ? 4 * u * (1 - u) * 0.0012 : 0; // between the last two keys a straight blend would press the finger 1.2 mm into the stone
    return { tilt, pos: a.pos.clone().lerp(b.pos, u).add(V(0, Math.cos(tilt * DEG), Math.sin(tilt * DEG)).multiplyScalar(ease)), q: a.q.clone().slerp(b.q, u), f: HC.blendPose(a.f, b.f, u) }; };
  const rest = HC.holdPose(bank, 'Rest', 'R', 0), restL = HC.holdPose(bank, 'Rest', 'L', 0);
  // the unseen body gives the shoulders: the library's sitting idle, held still, leaning over the board
  p.mixer.stopAllAction(); const clip = p.byName.Sitting_Idle_Loop; for (const k of clip.tracks) { const i = k.name.lastIndexOf('.'), b = p.bones[k.name.slice(0, i)]; if (b) b[k.name.slice(i + 1)].fromArray(k.createInterpolant().evaluate(0)); } p.holder.updateMatrixWorld(true);
  for (const n of ['Waist', 'Spine01']) { const b = p.bones[n], w = b.getWorldQuaternion(Q()); b.quaternion.copy(b.parent.getWorldQuaternion(Q()).invert().multiply(Q().setFromAxisAngle(V(1, 0, 0), 5 * DEG)).multiply(w)); b.updateMatrixWorld(true); }
  const armBones = ['R', 'L'].flatMap(s => ['Upperarm', 'Forearm', 'ForearmTwist01', 'ForearmTwist02', 'Hand'].map(n => p.bones[s + '_' + n])).filter(Boolean), still = armBones.map(b => b.quaternion.clone()), reset = () => { armBones.forEach((b, i) => b.quaternion.copy(still[i])); p.holder.updateMatrixWorld(true); };
  // a point's frame in the world: +X to the player's right, +Z toward the player, turned by yaw so the wrist lies off to the right
  const frameQ = yaw => Q().setFromAxisAngle(UP, (180 + yaw) * DEG), handAt = (c, yaw, h) => { const q = frameQ(yaw); return { pos: h.pos.clone().applyQuaternion(q).add(c), q: q.clone().multiply(h.q) }; };
  const wrist = (q, ax) => G.D.clone().applyQuaternion(q).angleTo(ax) / DEG;
  const settle = (c, h, lean = 35) => { let best = null; for (let yaw = -50; yaw <= 70; yaw += 5) for (let sw = 0; sw <= 80; sw += 10) { reset(); const a = handAt(c, yaw, h), r = solveArm(p, 'R', a.pos, a.q, sw), bend = wrist(a.q, r.ax), e = r.elbow;
    const cost = Math.max(0, bend - 15) + 0.35 * Math.max(0, Math.abs(r.twist) - 30) + 2000 * Math.max(0, r.short) + 400 * Math.max(0, e.x + 0.19) + 0.15 * sw + 0.5 * Math.abs(yaw - lean); if (!best || cost < best.cost) best = { cost, yaw, sw, bend, twist: r.twist, short: r.short }; } return best; };
  const homeC = V(-0.15, P.top + 0.03, 0.062), S0 = settle(homeC, hold(0), 0), S1 = settle(from, hold(1), -10), S2 = settle(to, hold(1));
  const flat = v => v.clone().setY(0), mixV = (a, b, w) => a.clone().lerp(b, w), rise = 0.045;
  const xz = [[0, flat(homeC)], [B.reach, flat(homeC)], [B.over, flat(from)], [B.lift, flat(from)], [B.above, flat(to)], [B.leave, flat(to)], [B.home, flat(homeC)]];
  const ys = [[0, homeC.y], [B.reach, homeC.y], [B.over - 0.1, from.y + rise], [B.touch, from.y], [B.lift, from.y], [B.up, from.y + rise], [B.above, to.y + 0.035], [B.down, to.y], [B.leave, to.y], [B.clear, to.y + 0.05], [B.home, homeC.y]];
  const at = [[0, S0], [B.reach, S0], [B.over, S1], [B.lift, S1], [B.above, S2], [B.leave, S2], [B.home, S0]], yaws = at.map(([t, s]) => [t, s.yaw]), sws = at.map(([t, s]) => [t, s.sw]);
  const tip = [[0, 0], [B.touch, 0], [B.held, 1], [B.down, 1], [B.flat, 0]], work = [[0, 0], [B.reach, 0], [B.over, 1], [B.leave, 1], [B.home, 0]];
  const left = {}; { const DL = V(-0.55, -0.22, 0.8).normalize(), g = GR.gripRig(p, 'L'), N = V(0, -1, 0).addScaledVector(DL, DL.y).normalize(), a = new THREE.Matrix4().makeBasis(g.D, g.N, g.D.clone().cross(g.N)), b = new THREE.Matrix4().makeBasis(DL, N, DL.clone().cross(N)); left.q = Q().setFromRotationMatrix(b.multiply(a.invert())); left.pos = V(0.25, P.top + 0.055, -0.02); }
  const dress = (s, ax) => { cuffs[s].position.copy(p.bones[s + '_Hand'].getWorldPosition(V())); cuffs[s].quaternion.setFromUnitVectors(UP, ax); };
  function pose(t) {
    reset(); const w = track(tip, t), h = hold(w), c = track(xz, t, mixV).setY(track(ys, t)), yaw = track(yaws, t), a = handAt(c, yaw, h), r = solveArm(p, 'R', a.pos, a.q, track(sws, t)); spreadTwist(p, 'R', r.ax, r.twist);
    HC.setFingers(p, 'R', HC.blendPose(rest, h.f, track(work, t)), bank); const l = solveArm(p, 'L', left.pos, left.q, 25); spreadTwist(p, 'L', l.ax, l.twist); HC.setFingers(p, 'L', restL, bank); p.holder.updateMatrixWorld(true); dress('R', r.ax); dress('L', l.ax);
    const mine = t >= B.touch && t < B.flat, W = mine ? new THREE.Matrix4().compose(c, frameQ(yaw), V(1, 1, 1)).multiply(stoneTilt(h.tilt)) : null;
    if (mine) W.decompose(stone.position, stone.quaternion, V()); else { stone.position.copy(t < B.touch ? from : to); stone.quaternion.identity(); } stone.updateMatrixWorld(true);
    return { t, w, held: t >= B.held && t <= B.down, touching: mine, bend: wrist(a.q, r.ax), twist: r.twist, short: r.short };
  }
  return { group, pose, seconds: B.end, stone, bowl, inBowl, down, to, from, point, G, eye: EYE, hold: clampHold, settled: { home: S0, bowl: S1, point: S2 } };
}
