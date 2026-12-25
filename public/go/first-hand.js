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
import { STONE, stoneSDF, stoneTilt } from './stone.js';
import { clampHold, stoneHold, handParts, posed, overTriangle } from './contact.js';
import { swinger } from './clamp-bake.js';
import { PLACE, pointAt, heap, solveArm, spreadTwist } from './stone-hand.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180, UP = V(0, 1, 0);

// Three keys found by clamp-bake.js (seed 21): stone flat with the index drawn out, half tipped, and held. `point` is the frame of the
// stone's resting place in the hand frame. Good at HEIGHT (stone-hand.js) on this hand only.
export const CLAMP = {
  'sect-woman-b': [{ tilt: 0, point: [0.94697, -0.20589, 0.24668, 0, -0.28831, -0.20558, 0.93521, 0, -0.14184, -0.95674, -0.25404, 0, 0.00294, 0.16857, -0.04221, 1],
      fingers: [[-0.0958, -0.9383, 0.1065, 0.3148], [0.1153, -0.1362, 0.0919, 0.9796], [0.0771, 0, 0.0457, 0.996], [-0.0187, -0.9523, 0.1331, 0.274], [0.0803, -0.5766, 0.0105, 0.813], [0.1626, 0, -0.086, 0.9829], [-0.1366, -0.9046, 0.0088, -0.4038], [0.0738, -0.1385, -0.0638, 0.9855], [0.0298, 0, -0.0342, 0.999], [-0.1614, -0.6191, 0.127, -0.758], [0.0503, 0.3905, -0.0956, 0.9142], [0.038, 0, -0.0307, 0.9988], [-0.0253, -0.5029, 0.3274, 0.7996], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] },
    { tilt: 14.449, point: [0.9528, -0.19629, 0.23162, 0, -0.25779, -0.12002, 0.95872, 0, -0.16039, -0.97317, -0.16495, 0, 0.00167, 0.16495, -0.04251, 1],
      fingers: [[-0.0902, -0.9387, 0.1106, 0.3138], [0.1079, -0.1363, 0.086, 0.981], [0.0715, 0, 0.0424, 0.9965], [-0.0187, -0.9523, 0.1331, 0.274], [0.0803, -0.5766, 0.0105, 0.813], [0.1641, 0, -0.0868, 0.9826], [-0.1366, -0.9046, 0.0088, -0.4038], [0.0738, -0.1385, -0.0638, 0.9855], [0.0298, 0, -0.0342, 0.999], [-0.1614, -0.6191, 0.127, -0.758], [0.0503, 0.3905, -0.0956, 0.9142], [0.038, 0, -0.0307, 0.9988], [-0.0253, -0.5029, 0.3274, 0.7996], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] },
    { tilt: 28.897, point: [0.98337, -0.162, 0.08204, 0, -0.12751, -0.29433, 0.94716, 0, -0.12929, -0.94187, -0.31009, 0, 0.00187, 0.16064, -0.04256, 1],
      fingers: [[-0.1148, -0.9361, 0.0981, 0.3177], [0.1275, -0.1358, 0.1016, 0.9772], [0.1626, 0, 0.0963, 0.982], [-0.0187, -0.9523, 0.1331, 0.274], [0.0803, -0.5766, 0.0105, 0.813], [0.1657, 0, -0.0876, 0.9823], [-0.1366, -0.9046, 0.0088, -0.4038], [0.0738, -0.1385, -0.0638, 0.9855], [0.0298, 0, -0.0342, 0.999], [-0.1614, -0.6191, 0.127, -0.758], [0.0503, 0.3905, -0.0956, 0.9142], [0.038, 0, -0.0307, 0.9988], [-0.0253, -0.5029, 0.3274, 0.7996], [-0.1556, 0.0025, -0.0158, 0.9877], [-0.0607, 0, -0.0063, 0.9981]] }],
};
// The pinch at the bowl (stone-bake.js, seed 424, pitch 34 to 42): thumb and index on the stone's rim, the hand hanging over it.
export const PINCH = {
  'sect-woman-b': { take: 'Token', open: 'Line up', at: 'Take token',
    fingers: [[-0.1394, -0.9087, 0.2893, 0.2666], [0.2102, -0.1317, 0.178, 0.9523], [0.1773, -0.0007, 0.1117, 0.9778], [-0.1996, -0.8882, 0.3026, 0.2822], [0.3163, -0.5518, 0.064, 0.769], [0.1502, 0, -0.0675, 0.9863], [0.0108, -0.8595, 0.4047, -0.312], [0.2706, -0.1327, -0.2339, 0.9244], [0.1177, 0, -0.1355, 0.9838], [0.1817, -0.6509, 0.414, -0.6098], [0.1821, 0.3649, -0.3461, 0.8449], [0.1602, 0, -0.1292, 0.9786], [-0.1669, -0.7903, 0.398, 0.4351], [-0.1814, -0.0018, -0.0419, 0.9825], [-0.0558, 0.0108, 0.174, 0.9831]],
    inHand: [-0.99855, 0.04558, 0.02864, 0, -0.00401, -0.59356, 0.80478, 0, 0.05368, 0.8035, 0.59288, 0, -0.00973, 0.11366, -0.07303, 1] },
};
// Where the stone lies in the hand while the hold changes, pinch first, clamp last (clamp-bake.js, bakeSwap): place, then turn.
export const SWAP = { 'sect-woman-b': [[-0.00973, 0.11366, -0.07303, -0.8905, 0.0335, 0.062, -0.4496, 0, 0, 0, 0, 0, 0], [-0.00983, 0.11454, -0.07337, -0.8967, -0.0524, 0.1149, -0.4241, 0, 4.5, 0.9, 0, 0.9, 1.8], [-0.01248, 0.11811, -0.07071, -0.8317, -0.0665, 0.1333, -0.5349, 0, 4.5, 4.5, 0, 0.9, 5.4], [-0.00313, 0.12364, -0.06804, -0.8533, 0.0395, 0.0607, -0.5164, 0, 0, 9.9, 0, 0, 1.4], [-0.00083, 0.12707, -0.06628, -0.8514, 0.0334, 0.0762, -0.5178, 0, 1.8, 9, -9, 0, 0], [-0.00168, 0.13544, -0.06272, -0.8236, 0.099, -0.0215, -0.558, 0, 0, 0, 0, 0, 0], [-0.00103, 0.13782, -0.06006, -0.7822, 0.1324, -0.0114, -0.6087, 0, 0, 0, 0, 0, 0], [-0.00008, 0.1405, -0.0574, -0.7522, 0.1424, -0.0214, -0.643, 0, 0, 0, 0, 0, 0], [0.00087, 0.14407, -0.05473, -0.7429, 0.1435, -0.0293, -0.6532, 0, 0, 0, 0, 0, 0], [0.00182, 0.14855, -0.05207, -0.756, 0.0939, 0.0296, -0.6471, -2.3, 3.1, 0, 0, 0, 0], [0.00277, 0.15393, -0.04941, -0.7555, 0.0878, 0.0265, -0.6487, 0, 0.9, 0, 0, 0, 0], [0.00372, 0.15706, -0.0445, -0.6782, 0.0785, 0.0355, -0.7298, 0, 0, 0, 0, 0, 0], [0.00167, 0.16018, -0.04109, 0.6324, -0.0835, -0.0367, 0.7693, 0, 0, 0, 0, 0, 0]] };
// How far the pinch is tipped up from the angle it was baked at. Wendell, 2026-12-25: "Wrist bends down unnaturally before picking up
// the stones": the hand hung 33 degrees down off a forearm climbing 33, a 66 degree fold. Hand and stone turn together about the stone, so
// the baked grip is unchanged. The angle is a choice, picked from the measured wrist bend; see README.
export const TIP = 25;
export const BOWL_AT = V(-0.235, PLACE.top, 0.125); // farther out than the seated set's, so the hand clears it at the board's right edge
export const EYE = { at: V(-0.07, 1.13, -0.17), to: V(-0.07, 0.7, 0.115), fov: 50 };
export const BEATS = { reach: 0.2, over: 0.85, touch: 1.1, pinched: 1.3, lift: 1.36, swap: 1.5, up: 1.75, held: 2.05, above: 2.45, down: 2.72, flat: 2.84, leave: 3.1, clear: 3.45, home: 4.3, end: 4.8 };
const sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); };
const track = (keys, t, mix = (a, b, w) => a + (b - a) * w) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys[keys.length - 1][1]; };

function sleeve(color) { // a cloth tube round the forearm, its cuff over the edge where the hand is cut
  const g = new THREE.LatheGeometry([[0.025, 0.014], [0.032, 0.011], [0.033, 0.0], [0.034, -0.03], [0.041, -0.14], [0.047, -0.3], [0.049, -0.42]].map(a => new THREE.Vector2(...a)), 28), m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.9, side: THREE.DoubleSide }));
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
  // the pinch at the bowl: thumb and index on the stone's rim, the hand hanging over it (PINCH, on handcraft's Token)
  const T = PINCH[p.key], Pinv = new THREE.Matrix4().fromArray(T.inHand).invert(), ev = Object.fromEntries(HC.events(bank, T.take, 'R').map(e => [e.label, e.t])), fix = HC.holdPose(bank, T.take, 'R', T.at).map((q, i) => q.clone().invert().multiply(Q().fromArray(T.fingers[i]).normalize()));
  const pinchF = w => HC.sample(bank, T.take, 'R', ev[T.open] + (ev[T.at] - ev[T.open]) * w).map((q, i) => q.multiply(fix[i])), pin = { pos: V(), q: Q() }; Pinv.decompose(pin.pos, pin.q, V());
  const tipped = Q().setFromAxisAngle(G.D.clone().applyQuaternion(pin.q).cross(UP).normalize(), TIP * DEG); pin.q.premultiply(tipped); pin.pos.applyQuaternion(tipped);
  // a point's frame in the world: +X to the player's right, +Z toward the player, turned by yaw so the wrist lies off to the right
  const frameQ = yaw => Q().setFromAxisAngle(UP, (180 + yaw) * DEG), handAt = (c, yaw, h) => { const q = frameQ(yaw); return { pos: h.pos.clone().applyQuaternion(q).add(c), q: q.clone().multiply(h.q) }; };
  const wrist = (q, ax) => G.D.clone().applyQuaternion(q).angleTo(ax) / DEG;
  const settle = (c, h, lean = 35, lo = -50, hi = 70, more = () => 0, swLo = 0) => { let best = null; for (let yaw = lo; yaw <= hi; yaw += 5) for (let sw = swLo; sw <= 80; sw += 10) { reset(); const a = handAt(c, yaw, h), r = solveArm(p, 'R', a.pos, a.q, sw), bend = wrist(a.q, r.ax), e = r.elbow;
    const cost = Math.max(0, bend - 15) + 0.35 * Math.max(0, Math.abs(r.twist) - 30) + 2000 * Math.max(0, r.short) + 400 * Math.max(0, e.x + 0.19) + 0.15 * Math.abs(sw) + 0.5 * Math.abs(yaw - lean) + more(yaw); if (!best || cost < best.cost) best = { cost, yaw, sw, bend, twist: r.twist, short: r.short }; } return best; };
  // the hand turns to fit between the stones already down, as a player's does: how deep its skin would go into them at each yaw
  function crowd() {
    const near = stones.map(([n]) => pointAt(n).sub(to)).filter(o => o.length() < 0.09); if (!near.length) return () => 0; const H = handParts(G.hand), pts = [];
    for (const w of [1, 0.75, 0.5, 0.25, 0]) { const h = hold(w); HC.setFingers(p, 'R', h.f, bank); p.holder.updateMatrixWorld(true); const P = posed(H, new THREE.Matrix4().compose(h.pos, h.q, V(1, 1, 1)).multiply(GR.handWorld(G).invert())); for (const { v } of H.tris) { const [a, b, c] = v.map(i => P[i]); if (Math.min(a.y, b.y, c.y) < STONE.h) overTriangle(a, b, c, (x, y, z) => { if (y < STONE.h) pts.push([x, y, z]); return 0; }, 0.002); } }
    return yaw => { const q = frameQ(yaw).invert(); let d = Infinity; for (const o of near) { const n = o.clone().applyQuaternion(q); for (const [x, y, z] of pts) d = Math.min(d, stoneSDF(x - n.x, y, z - n.z)); } return 25 * Math.max(0, 0.0003 - d) * 1000; };
  }
  const homeC = V(-0.15, P.top + 0.03, 0.062), S0 = settle(homeC, hold(0), 0), S1 = settle(from, pin, 180, 100, 260, undefined, -40), S2 = settle(to, hold(1), 35, -50, 70, crowd());
  const flat = v => v.clone().setY(0), mixV = (a, b, w) => a.clone().lerp(b, w), rise = 0.045;
  const SC = settle(mixV(from, to, 0.4).setY(from.y + 0.06), hold(1), 15); // the clamp, part way over
  const xz = [[0, flat(homeC)], [B.reach, flat(homeC)], [B.over, flat(from)], [B.lift, flat(from)], [B.above, flat(to)], [B.leave, flat(to)], [B.home, flat(homeC)]];
  const ys = [[0, homeC.y], [B.reach, homeC.y], [B.over - 0.1, from.y + rise], [B.touch, from.y], [B.lift, from.y], [B.up, from.y + rise], [B.above, to.y + 0.04], [B.down, to.y], [B.leave, to.y], [B.clear, to.y + 0.05], [B.home, homeC.y]];
  const yaws = [[0, S0.yaw], [B.reach, S0.yaw], [B.swap, S0.yaw], [B.held, SC.yaw], [B.above, S2.yaw], [B.leave, S2.yaw], [B.home, S0.yaw]], sws = [[0, S0.sw], [B.reach, S0.sw], [B.over, S1.sw], [B.lift, S1.sw], [B.held, SC.sw], [B.above, S2.sw], [B.leave, S2.sw], [B.home, S0.sw]];
  const tip = [[0, 0], [B.reach, 0], [B.over, 1], [B.down, 1], [B.flat, 0]], work = [[0, 0], [B.reach, 0], [B.over, 1], [B.leave, 1], [B.home, 0]];
  const pinch = [[0, 0], [B.reach, 0], [B.over, 1], [B.swap, 1], [B.held, 0]], close = [[0, 0.3], [B.over, 0.7], [B.touch, 0.7], [B.pinched, 1]]; // pinch: 1 the pinch, 0 the clamp
  const left = {}; { const DL = V(-0.55, -0.22, 0.8).normalize(), g = GR.gripRig(p, 'L'), N = V(0, -1, 0).addScaledVector(DL, DL.y).normalize(), a = new THREE.Matrix4().makeBasis(g.D, g.N, g.D.clone().cross(g.N)), b = new THREE.Matrix4().makeBasis(DL, N, DL.clone().cross(N)); left.q = Q().setFromRotationMatrix(b.multiply(a.invert())); left.pos = V(0.25, P.top + 0.055, -0.02); }
  const dress = (s, ax) => { cuffs[s].position.copy(p.bones[s + '_Hand'].getWorldPosition(V())); cuffs[s].quaternion.setFromUnitVectors(UP, ax); };
  const roll = SWAP[p.key].map(a => ({ p: V(...a.slice(0, 3)), q: Q().fromArray(a, 3).normalize(), o: a.slice(7) })), swing = swinger(G, bank.bones);
  const lying = frameQ(S1.yaw).multiply(tipped).multiply(frameQ(S1.yaw).invert()); // the stone as it waits in the bowl, tipped as the hand takes it
  let how = 'pinch';
  function pose(t) {
    reset(); const w = track(tip, t), h = hold(w), c = track(xz, t, mixV).setY(track(ys, t)), yaw = track(yaws, t), k = track(pinch, t), a = handAt(c, yaw, h);
    if (k > 0) { const b = handAt(c, S1.yaw, pin); a.pos.lerp(b.pos, k); a.q.slerp(b.q, k); }
    const r = solveArm(p, 'R', a.pos, a.q, track(sws, t)); spreadTwist(p, 'R', r.ax, r.twist);
    const x = (1 - k) * (roll.length - 1), i = Math.min(roll.length - 2, Math.floor(x)), u = x - i, A = roll[i], Z = roll[i + 1]; // where the change of hold is
    HC.setFingers(p, 'R', HC.blendPose(rest, k > 0 ? swing(HC.blendPose(h.f, pinchF(track(close, t)), k), A.o.map((v, j) => t < B.swap ? 0 : v + (Z.o[j] - v) * u)) : h.f, track(work, t)), bank); const l = solveArm(p, 'L', left.pos, left.q, 25); spreadTwist(p, 'L', l.ax, l.twist); HC.setFingers(p, 'L', restL, bank); p.holder.updateMatrixWorld(true); dress('R', r.ax); dress('L', l.ax);
    const mine = t >= B.pinched && t < B.flat, W = mine ? new THREE.Matrix4().compose(c, k === 1 ? lying.clone().multiply(frameQ(yaw)) : frameQ(yaw), V(1, 1, 1)).multiply(stoneTilt(h.tilt * (1 - k))) : null; how = t < B.held ? 'pinch' : 'clamp';
    if (mine && t > B.swap && k > 0) W.compose(A.p.clone().lerp(Z.p, u), A.q.clone().slerp(Z.q, u), V(1, 1, 1)).premultiply(GR.handWorld(G));
    if (mine) W.decompose(stone.position, stone.quaternion, V()); else { stone.position.copy(t < B.pinched ? from : to); if (t < B.pinched) stone.quaternion.copy(lying); else stone.quaternion.identity(); } stone.updateMatrixWorld(true);
    return { t, w, held: (t >= B.pinched && t <= B.swap) || (t >= B.held && t <= B.down), swap: t > B.swap && t < B.held, touching: t > B.down && t < B.flat, bend: wrist(a.q, r.ax), twist: r.twist, short: r.short };
  }
  return { group, pose, seconds: B.end, stone, bowl, inBowl, down, to, from, point, G, eye: EYE, hold: (...a) => how === 'pinch' ? stoneHold(...a) : clampHold(...a), settled: { home: S0, bowl: S1, point: S2 } };
}
