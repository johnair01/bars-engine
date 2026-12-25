// stone-hand.js: a seated person takes a Go stone from the bowl and sets it on a named point (Wendell, 2026-12-25: "We can use
// handcraft for creating the go hand moves"). Handcraft's Token take opens and closes the fingers; the baked table below holds the
// contact; the arm is solved so the stone, not the wrist, follows the path. Everything is a function of time, so a frame is repeatable.
//
//   const set = await loadSet();                                  // the four models
//   const seat = seatGo(p, bank, set, { point: 'E5' });           // p from loadPerson(key, {height: HEIGHT}) after swapHands; adds seat.group
//   seat.pose(t);                                                 // any time t, 0 to seat.seconds; seat.stone, seat.phase(t)
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import { STONE, BOARD, BOWL, stoneSDF, stoneProfile, pointXZ } from './stone.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180, UP = V(0, 1, 0);
export const HEIGHT = 1.68; // metres: the height the table below was fitted at. A contact table is good at its own height only.

// The hold, found by stone-bake.js (Token at "Take token", seed 99) on Sect Woman B's right hand. Surface reading: thumb -0.15 mm, index
// -0.15 mm, 177 degrees apart, deepest skin -0.15 mm; the fingertips clear the board by 4 mm and the free fingers clear a stone's top by 2 mm.
export const HOLD = {
  'sect-woman-b': { take: 'Token', open: 'Line up', at: 'Take token',
    fingers: [[-0.0149, -0.9467, 0.1472, 0.2861], [0.3237, -0.123, 0.2681, 0.899], [0.2751, 0, 0.1696, 0.9463], [-0.0633, -0.9558, 0.0192, 0.2864], [0.3164, -0.5518, 0.064, 0.769], [0.1502, 0, -0.0675, 0.9863], [-0.0847, -0.917, 0.1094, -0.3741], [0.2706, -0.1327, -0.2339, 0.9244], [0.1177, 0, -0.1355, 0.9838], [-0.0453, -0.6672, 0.2113, -0.7128], [0.1821, 0.3649, -0.3461, 0.8449], [0.1602, 0, -0.1292, 0.9786], [-0.1606, -0.8317, 0.3522, 0.3981], [-0.1796, 0.0125, 0.0361, 0.983], [-0.0606, -0.0018, -0.0362, 0.9975]],
    inHand: [-0.95762, -0.03611, 0.28576, 0, 0.27103, -0.44874, 0.85157, 0, 0.09748, 0.89293, 0.43951, 0, -0.01515, 0.11815, -0.06059, 1] },
};
// where the set stands, for a person of HEIGHT on the library's chair, facing +z (their right is -x)
export const PLACE = { top: 0.68, table: { x: [-0.36, 0.34], z: [-0.06, 0.46], thick: 0.022 }, board: V(0, 0.68 + BOARD.thick, 0.105), bowl: V(-0.185, 0.68, 0.15) };

export async function loadSet(base = '/go/') {
  const l = new GLTFLoader(), names = ['stone-black', 'stone-white', 'bowl', 'board-9x9'], g = await Promise.all(names.map(n => l.loadAsync(base + n + '.glb')));
  return Object.fromEntries(names.map((n, i) => { g[i].scene.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } }); return [n, g[i].scene]; }));
}
export const pointAt = name => { const { x, z } = pointXZ(name); return V(PLACE.board.x - x, PLACE.board.y + STONE.h, PLACE.board.z + z); }; // the stone's centre when it stands on that point

// ---- the bowl's stones: each let down until it touches the bowl's floor or a stone already there; the last is the one taken ---------
const SKIN = stoneProfile(5, 2).flatMap(([r, y]) => Array.from({ length: r ? 16 : 1 }, (_, k) => V(r * Math.cos(k * Math.PI / 8), y, r * Math.sin(k * Math.PI / 8))));
export function heap(x = 0, z = 0) { // x, z: where the top stone lies
  const out = []; let rs = 5; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647 - 0.5, inv = new THREE.Matrix4(), p = V();
  const drop = (x, z, tilt) => { const q = Q().setFromEuler(new THREE.Euler(tilt * rnd() * DEG, 0, tilt * rnd() * DEG)), pts = SKIN.map(s => s.clone().applyQuaternion(q)), near = out.filter(o => Math.hypot(o.p.x - x, o.p.z - z) < 0.024);
    let lo = BOWL.wall + 0.004, y = 0.12; const hit = h => pts.some(s => h + s.y < BOWL.wall) || near.some(o => { inv.compose(o.p, o.q, V(1, 1, 1)).invert(); return pts.some(s => { p.set(s.x + x, s.y + h, s.z + z).applyMatrix4(inv); return stoneSDF(p.x, p.y, p.z) < 0; }); });
    for (const st of [0.002, 0.0002]) { while (y - st > lo && !hit(y - st)) y -= st; } out.push({ p: V(x, y, z), q }); };
  for (let l = 0; l < 4; l++) { const a = l * 0.9; for (let k = 0; k < 9; k++) drop(0.034 * Math.cos(a + k * 2 * Math.PI / 9), 0.034 * Math.sin(a + k * 2 * Math.PI / 9), 14); for (let k = 0; k < 3; k++) drop(0.0135 * Math.cos(a + k * 2.094), 0.0135 * Math.sin(a + k * 2.094), 8); }
  drop(x, z, 0); return out;
}

// ---- the arm: the wrist put at a place and a turn; the elbow swings round the shoulder-wrist line by `swivel` --------------------------
const wp = b => b.getWorldPosition(V()), wq = b => b.getWorldQuaternion(Q());
function turnWorld(b, dq) { b.quaternion.copy(wq(b.parent).invert().multiply(dq.multiply(wq(b)))); b.updateMatrixWorld(true); }
const aim = (b, from, to) => turnWorld(b, Q().setFromUnitVectors(from.clone().normalize(), to.clone().normalize()));
export function solveArm(p, s, pos, quat, swivel, w = 1) {
  const U = p.bones[s + '_Upperarm'], F = p.bones[s + '_Forearm'], H = p.bones[s + '_Hand'], keep = [U, F, H].map(b => b.quaternion.clone());
  const S = wp(U), E = wp(F), W0 = wp(H), a = S.distanceTo(E), b = E.distanceTo(W0), d = pos.clone().sub(S), L = Math.min(d.length(), (a + b) * 0.995), short = d.length() - L; d.normalize();
  const c = (a * a + L * L - b * b) / (2 * L), r = Math.sqrt(Math.max(0, a * a - c * c)), down = V(0, -1, 0).addScaledVector(d, d.y).normalize(), out = down.applyAxisAngle(d, (s === 'R' ? 1 : -1) * swivel * DEG);
  const el = S.clone().addScaledVector(d, c).addScaledVector(out, r);
  aim(U, E.clone().sub(S), el.clone().sub(S)); aim(F, wp(H).sub(wp(F)), pos.clone().sub(wp(F)));
  const ax = pos.clone().sub(wp(F)).normalize(), rest = wq(H), dq = quat.clone().multiply(rest.clone().invert()), tw = 2 * Math.atan2(V(dq.x, dq.y, dq.z).dot(ax), dq.w); // how far the wrist turns about the forearm
  const twist = ((tw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  turnWorld(H, dq);
  if (w < 1) [U, F, H].forEach((b, i) => { b.quaternion.copy(keep[i].slerp(b.quaternion, w)); b.updateMatrixWorld(true); });
  return { elbow: el, short, twist: twist / DEG, ax };
}
export const SHARE = [0.6, 0.2, 0.15];
// the skin of the forearm turns with the hand: SHARE at the elbow, its middle and the wrist
export function spreadTwist(p, s, ax, twist) {
  const F = p.bones[s + '_Forearm'], A = p.bones[s + '_ForearmTwist01'], B = p.bones[s + '_ForearmTwist02'], H = p.bones[s + '_Hand'], q = wq(H), by = (b, k) => b && turnWorld(b, Q().setFromAxisAngle(ax, twist * k * DEG));
  by(F, SHARE[0]); by(A, SHARE[1]); by(B, SHARE[2]); H.quaternion.copy(wq(H.parent).invert().multiply(q)); H.updateMatrixWorld(true);
}

const sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * x * (x * (6 * x - 15) + 10); };
const track = (keys, t, mix) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys[keys.length - 1][1]; };
const num = (a, b, w) => a + (b - a) * w;

// when each thing happens, in seconds
export const BEATS = { reach: 0.5, over: 1.35, down: 1.75, take: 2.05, lift: 2.15, carry: 2.4, above: 3.3, set: 3.75, open: 3.9, clear: 4.2, away: 4.4, home: 5.4, end: 6 };
export function seatGo(p, bank, set, { point = 'E5', color = 'black', stones = [], lean = 9 } = {}) {
  const T = HOLD[p.key]; if (!T) throw new Error('no stone hold for ' + p.key);
  const G = GR.gripRig(p, 'R'), M = new THREE.Matrix4().fromArray(T.inHand), Minv = M.clone().invert(), B = BEATS, group = new THREE.Group(), P = PLACE;
  // the things
  const put = (o, pos, q) => { const c = o.clone(true); c.position.copy(pos); if (q) c.quaternion.copy(q); group.add(c); return c; };
  const board = put(set['board-9x9'], P.board), bowl = put(set.bowl, P.bowl), pile = heap(), top = pile[pile.length - 1], from = top.p.clone().add(P.bowl), to = pointAt(point);
  const inBowl = pile.slice(0, -1).map(o => put(set['stone-' + color], o.p.clone().add(P.bowl), o.q)), down = stones.map(([n, c]) => put(set['stone-' + c], pointAt(n))), stone = put(set['stone-' + color], from);
  // the fingers: Token's own motion, each joint corrected by the turn that takes its "Take token" frame onto the baked hold
  const ev = Object.fromEntries(HC.events(bank, T.take, 'R').map(e => [e.label, e.t])), hold = T.fingers.map(a => Q().fromArray(a).normalize()), fix = HC.holdPose(bank, T.take, 'R', T.at).map((q, i) => q.clone().invert().multiply(hold[i]));
  const rest = HC.holdPose(bank, 'Rest', 'R', 0), restL = HC.holdPose(bank, 'Rest', 'L', 0);
  const fingers = w => HC.sample(bank, T.take, 'R', num(ev[T.open], ev[T.at], w)).map((q, i) => q.multiply(fix[i])); // w 0 open, 1 on the stone
  const lying = Q().setFromEuler(new THREE.Euler()), handAt = (c, yaw) => { const W = new THREE.Matrix4().compose(c, Q().setFromAxisAngle(UP, yaw * DEG).multiply(lying), V(1, 1, 1)).multiply(Minv), pos = V(), q = Q(); W.decompose(pos, q, V()); return { pos, q }; };
  // the seated body: the library's sitting idle, leaning in, eyes on the work
  // The clip is written to the bones here, not through the mixer: a mixer skips a bone whose clip value has not changed, so turns added
  // on top of it would pile up frame after frame.
  const clip = p.byName.Sitting_Idle_Loop, dur = clip.duration, bind = Object.values(p.bones).map(b => [b, b.position.clone(), b.quaternion.clone()]);
  const tracks = clip.tracks.map(k => { const i = k.name.lastIndexOf('.'), b = p.bones[k.name.slice(0, i)]; return b && [b[k.name.slice(i + 1)], k.createInterpolant()]; }).filter(Boolean);
  function body(t, look) { p.mixer.stopAllAction(); for (const [b, x, q] of bind) { b.position.copy(x); b.quaternion.copy(q); } for (const [v, k] of tracks) v.fromArray(k.evaluate(t % dur)); p.holder.updateMatrixWorld(true);
    const l = track([[0, 0.55], [B.over, 0.8], [B.carry, 0.8], [B.above, 1], [B.away, 1], [B.home, 0.55]], t, num) * lean; for (const n of ['Waist', 'Spine01']) turnWorld(p.bones[n], Q().setFromAxisAngle(V(1, 0, 0), l / 2 * DEG));
    const h = wp(p.bones.Head), d = look.clone().sub(h), yaw = Math.atan2(d.x, d.z), pit = Math.atan2(-d.y, Math.hypot(d.x, d.z)); // eyes take the rest of the way down
    for (const [n, k] of [['NeckTwist01', 0.25], ['Head', 0.35]]) turnWorld(p.bones[n], Q().setFromAxisAngle(UP, yaw * k).multiply(Q().setFromAxisAngle(V(Math.cos(yaw), 0, -Math.sin(yaw)), (pit - 0.35) * k))); }
  // each place's own yaw of the hand and swing of the elbow: the ones that bend and twist the wrist least with the elbow off the body
  const D = G.D.clone(), wrist = (q, ax) => D.clone().applyQuaternion(q).angleTo(ax) / DEG;
  const settle = (c, t) => { let best = null; body(t, c); const save = ['Upperarm', 'Forearm', 'Hand'].map(n => p.bones['R_' + n].quaternion.clone());
    for (let yaw = 90; yaw < 450; yaw += 10) for (let sw = 0; sw <= 80; sw += 10) { const h = handAt(c, yaw), r = solveArm(p, 'R', h.pos, h.q, sw), bend = wrist(h.q, r.ax);
      const e = r.elbow, cost = Math.max(0, bend - 15) + 0.35 * Math.max(0, Math.abs(r.twist) - 30) + 2000 * Math.max(0, r.short) + 400 * Math.max(0, e.x + 0.19) + (e.z > P.table.z[0] - 0.03 ? 400 * Math.max(0, P.top + 0.04 - e.y) : 0) + 0.15 * sw;
      ['Upperarm', 'Forearm', 'Hand'].forEach((n, i) => p.bones['R_' + n].quaternion.copy(save[i])); p.holder.updateMatrixWorld(true);
      if (!best || cost < best.cost) best = { cost, yaw, sw, bend, twist: r.twist, short: r.short }; } return best; };
  const homeC = V(-0.165, P.top + 0.03, 0.015), S0 = settle(homeC, 0), S1 = settle(from, B.take), S2 = settle(to, B.set), near = (a, b) => a + ((b - a + 540) % 360 - 180);
  S1.yaw = near(S0.yaw, S1.yaw); S2.yaw = near(S1.yaw, S2.yaw);
  // the path of the stone's frame, held or not: across and up are timed apart, so the hand arcs and still comes straight down
  const flat = v => v.clone().setY(0), mixV = (a, b, w) => a.clone().lerp(b, w), rise = 0.05;
  const xz = [[0, flat(homeC)], [B.reach, flat(homeC)], [B.over, flat(from)], [B.lift, flat(from)], [B.above, flat(to)], [B.clear, flat(to)], [B.home, flat(homeC)]];
  const ys = [[0, homeC.y], [B.reach, homeC.y], [B.over - 0.2, from.y + rise], [B.down, from.y], [B.take + 0.02, from.y], [B.carry + 0.15, from.y + rise], [B.above - 0.1, to.y + 0.045], [B.set, to.y], [B.open + 0.12, to.y], [B.away + 0.15, to.y + 0.05], [B.home, homeC.y]];
  const yaws = [[0, S0.yaw], [B.reach, S0.yaw], [B.over, S1.yaw], [B.lift, S1.yaw], [B.above, S2.yaw], [B.clear, S2.yaw], [B.home, S0.yaw]], sws = yaws.map(([t], i) => [t, [S0, S0, S1, S1, S2, S2, S0][i].sw]);
  // near the board or the other stones the fingers open only to 0.7: 2 mm off each side of the stone and still above the board. Token's
  // own wide opening would put the thumb 13 mm through the board, so it waits until the hand is up.
  const grip = [[0, 0.3], [B.over - 0.1, 0.45], [B.down - 0.1, 0.7], [B.down, 0.7], [B.take, 1], [B.set + 0.03, 1], [B.open + 0.05, 0.7], [B.clear, 0.7], [B.away + 0.2, 0.4], [B.end, 0.3]], held = t => t >= B.take && t < B.set + 0.03;
  const curl = [[0, 0], [B.reach, 0], [B.over, 1], [B.away, 1], [B.home, 0]]; // 0 resting, 1 at work
  const frame = t => ({ c: track(xz, t, mixV).setY(track(ys, t, num)), yaw: track(yaws, t, num), sw: track(sws, t, num) });
  // the left hand rests on the table's edge
  const left = { pos: null, q: null }; { const DL = V(-0.55, -0.22, 0.8).normalize(), g = GR.gripRig(p, 'L'), N = V(0, -1, 0).addScaledVector(DL, DL.y).normalize(), a = new THREE.Matrix4().makeBasis(g.D, g.N, g.D.clone().cross(g.N)), b = new THREE.Matrix4().makeBasis(DL, N, DL.clone().cross(N)); left.q = Q().setFromRotationMatrix(b.multiply(a.invert())); left.pos = V(0.27, P.top + 0.055, -0.035); }
  let last = null;
  function pose(t) {
    const f = frame(t); body(t, f.c);
    const h = handAt(f.c, f.yaw), r = solveArm(p, 'R', h.pos, h.q, f.sw); spreadTwist(p, 'R', r.ax, r.twist);
    HC.setFingers(p, 'R', HC.blendPose(rest, fingers(track(grip, t, num)), track(curl, t, num)), bank);
    const l = solveArm(p, 'L', left.pos, left.q, 25); spreadTwist(p, 'L', l.ax, l.twist); HC.setFingers(p, 'L', restL, bank);
    p.holder.updateMatrixWorld(true);
    if (t < B.take) { stone.position.copy(from); stone.quaternion.identity(); } else if (held(t)) { const W = GR.handWorld(G).multiply(M); W.decompose(stone.position, stone.quaternion, V()); } else { stone.position.copy(to); stone.quaternion.copy(Q().setFromAxisAngle(UP, (S2.yaw - S1.yaw) * DEG)); }
    stone.updateMatrixWorld(true);
    return (last = { t, held: held(t), bend: wrist(h.q, r.ax), twist: r.twist, short: r.short, elbow: r.elbow, left: { bend: 0, twist: l.twist, short: l.short } });
  }
  return { group, pose, seconds: B.end, stone, board, bowl, inBowl, down, to, from, point, G, M, settled: { home: S0, bowl: S1, point: S2 }, get last() { return last; } };
}
