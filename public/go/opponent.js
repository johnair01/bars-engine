// opponent.js: an NPC sitting cross-legged on the floor behind a Go board, beckoning (Wendell, 2026-12-25: "NPCs sitting in front of a
// board cross legged beckoning the player closer"). The library has no cross-legged clip (its Sitting clips are on a chair), so the legs
// are solved here from each body's own leg lengths; the trunk is the library's idle, so it breathes. The beckon is the whole
// hand, from handcraft's open hand (Halt) to its curl (Beckon): one crooked finger is rude in many of the places Go is played.
//
//   const o = seatOpponent(p, bank);        // p from loadPerson, after swapHands; the body's own frame: seat at 0, floor at 0, facing +z
//   o.group.position.set(...); o.pose(t, { beckon: 0..1, look: Vector3 });   // any time t; the group may stand anywhere, at any turn
//   o.pose(t, { move: { t: 0..MOVE.end, bowl, point } })                     // takes a stone from the bowl to the point; answers where the stone is
import * as THREE from 'three';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import { solveArm, spreadTwist } from './stone-hand.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180, X = V(1, 0, 0), Y = V(0, 1, 0);
const wp = b => b.getWorldPosition(V()), wq = b => b.getWorldQuaternion(Q());
const setWorld = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (b, dq) => setWorld(b, dq.multiply(wq(b)));
const frame = (dir, hinge) => { const d = dir.clone().normalize(), h = hinge.clone().addScaledVector(d, -hinge.dot(d)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(h, d, h.clone().cross(d))); };

// the seat, as shares of the leg: thigh and shin lengths scale it, so a tall man and a short woman both close their legs
export const SEAT = { cushion: 0.07, thighR: 0.075, shinR: 0.05, open: 50, knee: 0.06, tuck: -0.9, yaw: 15, pitch: 20, roll: -10, swing: 20 };

// when each part of placing a stone happens, in seconds
export const MOVE = { lift0: 0.25, over: 0.75, touch: 0.95, grip: 1.05, lift: 1.25, above: 1.8, down: 2.05, leave: 2.15, up: 2.35, end: 3 };

export function seatOpponent(p, bank, opts = {}) {
  const S = { ...SEAT, ...opts }, B = p.bones, group = new THREE.Group(); p.holder.position.set(0, 0, 0); p.holder.rotation.set(0, 0, 0); group.add(p.holder);
  const all = Object.values(B), bind = all.map(b => [b, b.position.clone(), b.quaternion.clone()]);
  const tracks = p.byName.Idle_Loop.tracks.map(k => { const i = k.name.lastIndexOf('.'), b = B[k.name.slice(0, i)]; return b && [b[k.name.slice(i + 1)], k.createInterpolant(), k.name]; }).filter(Boolean), dur = p.byName.Idle_Loop.duration;
  const stand = t => { for (const [b, x, q] of bind) { b.position.copy(x); b.quaternion.copy(q); } for (const [v, k] of tracks) v.fromArray(k.evaluate(((t % dur) + dur) % dur)); p.holder.updateMatrixWorld(true); };
  // the legs straight down once, to read their lengths and which way each bone's own knee bends
  for (const [b, x, q] of bind) { b.position.copy(x); b.quaternion.copy(q); } p.holder.updateMatrixWorld(true);
  const legs = ['L', 'R'].map(s => { const T = B[s + '_Thigh'], C = B[s + '_Calf'], F = B[s + '_Foot'], O = B[s + '_ToeBase'], h = wp(T), k = wp(C), a = wp(F), o = wp(O), toe = o.clone().sub(a), flat = toe.clone().setY(0);
    const own = (b, dir, hinge) => frame(dir, hinge).invert().multiply(wq(b)); // the bone's turn inside its (direction, hinge) frame
    return { s, side: s === 'L' ? 1 : -1, T, C, F, a: h.distanceTo(k), b: k.distanceTo(a), foot: toe.length(), t0: own(T, k.clone().sub(h), X), c0: own(C, a.clone().sub(k), X), f0: own(F, toe, V(1, 0, 0)) }; });
  const hipY = S.cushion + S.thighR + 0.02, lead = legs[1]; // the right shin lies in front
  const G = { R: GR.gripRig(p, 'R'), L: GR.gripRig(p, 'L') };
  const handQ = (s, D, N) => { const g = G[s], n = N.clone().addScaledVector(D, -N.dot(D)).normalize(), a = new THREE.Matrix4().makeBasis(g.D, g.N, g.D.clone().cross(g.N)), b = new THREE.Matrix4().makeBasis(D, n, D.clone().cross(n)); return Q().setFromRotationMatrix(b.multiply(a.invert())); }; // fingers along D, palm facing N
  const rest = { R: HC.holdPose(bank, 'Rest', 'R', 0), L: HC.holdPose(bank, 'Rest', 'L', 0) }, sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const open = HC.holdPose(bank, 'Halt', 'R', 'Hold'), curled = HC.holdPose(bank, 'Beckon', 'R', 'First call'), nip = HC.holdPose(bank, 'Pinch', 'R', 'Pinch'), apart = HC.holdPose(bank, 'Pinch', 'R', 'Aim');
  for (const k of [3, 4, 5, 6, 7, 8, 9, 10, 11]) for (const f of [nip, apart]) f[k].slerp(S.tuck < 0 ? open[k] : curled[k], Math.abs(S.tuck)); // the other three fingers held up clear of the board (bank order: index, middle, ring, little, thumb)
  // where the pinch closes, in the hand's frame: between the ends of the thumb and the index finger
  const tip = (() => { HC.setFingers(p, 'R', nip, bank); p.holder.updateMatrixWorld(true); const end = f => { const a = wp(B['R_' + f + '2']), b = wp(B['R_' + f + '3']); return b.clone().addScaledVector(b.clone().sub(a), 0.75); }; return end('Thumb').add(end('Index')).multiplyScalar(0.5).applyMatrix4(GR.handWorld(G.R).invert()); })();
  const out = { group, legs, S, knees: {}, tip };
  { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.285, S.cushion, 40), new THREE.MeshStandardMaterial({ color: S.cloth || 0x5b2f33, roughness: 0.95 })); c.position.set(0, S.cushion / 2, -0.07); c.castShadow = c.receiveShadow = true; group.add(c); }
  // the top of the clothes over a spot on the leg, read from the skin once, so a hand lies on the cloth and not in it
  const clothTop = (x, z, under) => { let y = -1; const v = V(); for (const m of p.meshes) if (m.isSkinnedMesh && !/^hand-/.test(m.name)) { const n = m.geometry.attributes.position.count; for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); m.localToWorld(v); if (v.y < under && v.y > y && Math.hypot(v.x - x, v.z - z) < 0.045) y = v.y; } } return y; };
  let lay = null; const layHands = () => { const at = p.holder.getWorldPosition(V()); lay = {}; for (const s of ['L', 'R']) { const k = out.knees[s], x = k.x * 0.72, z = k.z * 0.62; lay[s] = V(x, Math.max(k.y + 0.05, clothTop(x, z, hipY + 0.16)) + 0.03, z); } return at; };
  const keyed = (keys, t, mix = (a, b, w) => a + (b - a) * w) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys[keys.length - 1][1]; }, mixV = (a, b, w) => a.clone().lerp(b, w);
  const facing = Q().setFromAxisAngle(Y, S.yaw * DEG).multiply(Q().setFromAxisAngle(X, S.pitch * DEG)).multiply(Q().setFromAxisAngle(V(0, 0, 1), S.roll * DEG)), work = handQ('R', V(0, 0, 1).applyQuaternion(facing), V(0, -1, 0).applyQuaternion(facing)), palm = tip.clone().applyQuaternion(work); // the hand over the board, fingers forward and down
  function reach(m, pos0, q0) { // the wrist goes where the pinch must be, less the pinch's place in the hand
    const up = V(0, 0.06, 0), B1 = m.bowl.clone().sub(palm), P1 = m.point.clone().sub(palm), over = B1.clone().add(up), above = P1.clone().add(up), t = m.t, K = MOVE;
    const pos = keyed([[0, pos0], [K.lift0, pos0.clone().add(V(0, 0.12, -0.02))], [K.over, over], [K.touch, B1], [K.grip, B1], [K.lift, over], [K.above, above], [K.down, P1], [K.leave, P1], [K.up, above], [K.end - 0.3, pos0.clone().add(V(0, 0.12, -0.02))], [K.end, pos0]], t, mixV);
    const w = keyed([[0, 0], [K.over, 1], [K.up, 1], [K.end, 0]], t), shut = keyed([[0, 0], [K.touch, 0], [K.grip, 1], [K.down, 1], [K.leave, 0]], t), q = q0.clone().slerp(work, w);
    return { pos, q, sw: 25 + (S.swing - 25) * w, f: HC.blendPose(rest.R, HC.blendPose(apart, nip, shut), w), stone: t >= K.grip && t < K.down ? pos.clone().add(tip.clone().applyQuaternion(q)) : null };
  }
  // how far to lean in for the hand to arrive: the least that leaves the arm long enough, found once for each place
  const leans = new Map(); function leanFor(c) { const k = [c.x, c.y, c.z].map(v => Math.round(v * 500)).join(); if (leans.has(k)) return leans.get(k); let a = 0; const arm = p.bones.R_Upperarm, full = wp(B.R_Upperarm).distanceTo(wp(B.R_Forearm)) + wp(B.R_Forearm).distanceTo(wp(B.R_Hand)), w = c.clone().sub(palm).add(V(0, 0.0, 0));
    for (; a < 60; a += 2) { stand(0); sit(a); const s = wp(arm); if (s.distanceTo(w) < full * 0.985 && s.distanceTo(w.clone().add(V(0, 0.06, 0))) < full * 0.985) break; } leans.set(k, a); return a; }
  function sit(lean = 0) {
    const root = B.Hip, mid = wp(legs[0].T).add(wp(legs[1].T)).multiplyScalar(0.5); // hips to the seat
    const to = V(0, hipY, 0).sub(mid), par = root.parent; root.position.copy(par.worldToLocal(wp(root).add(to))); p.holder.updateMatrixWorld(true);
    turn(root, Q().setFromAxisAngle(X, (-6 + lean * 0.5) * DEG)); turn(B.Waist, Q().setFromAxisAngle(X, 8 * DEG)); // the pelvis rolls back, the back comes up over it
    if (lean) for (const [n, w] of [['Waist', 0.2], ['Spine01', 0.15], ['Spine02', 0.15]]) turn(B[n], Q().setFromAxisAngle(Y, lean * 0.2 * DEG).multiply(Q().setFromAxisAngle(X, lean * w * DEG))); // and the reaching shoulder comes forward
    for (const g of legs) {
      const h = wp(g.T), front = g === lead, ang = S.open * DEG, kneeY = S.shinR + S.knee + (front ? 0.035 : 0.02);
      const flatLen = Math.sqrt(g.a * g.a - (h.y - kneeY) ** 2), k = V(h.x + g.side * Math.sin(ang) * flatLen, kneeY, h.z + Math.cos(ang) * flatLen);
      // the ankle: across the middle line, as far forward as the shin's length allows
      const ax = -g.side * 0.05, ay = S.shinR + (front ? 0.012 : 0), dz2 = g.b * g.b - (k.x - ax) ** 2 - (k.y - ay) ** 2, az = dz2 > 0 ? k.z - Math.sqrt(dz2) + (front ? 0.0 : 0) : k.z;
      const want = V(ax, ay, Math.max(az, h.z + 0.12)), d = want.sub(k).normalize(), td = k.clone().sub(h).normalize(), hinge = td.clone().cross(d).normalize();
      setWorld(g.T, frame(td, hinge).multiply(g.t0)); setWorld(g.C, frame(d, hinge).multiply(g.c0));
      const toe = d.clone().applyAxisAngle(hinge, -35 * DEG); toe.y = Math.max(toe.y, 0.02); // the foot lies along the floor
      setWorld(g.F, frame(toe, hinge).multiply(g.f0)); out.knees[g.s] = wp(g.C);
    }
  }
  // the solving is done with the body in its own frame, then the group goes back where it stands
  function pose(t, o = {}) {
    group.updateWorldMatrix(true, false); const inv = group.matrixWorld.clone().invert(), M = group.matrixWorld.clone(), home = group.parent, at = group.position.clone(), q = group.quaternion.clone(), mine = v => v && v.clone().applyMatrix4(inv);
    group.removeFromParent(); group.position.set(0, 0, 0); group.quaternion.identity(); group.updateMatrixWorld(true);
    const a = solve(t, { ...o, look: mine(o.look), move: o.move && { t: o.move.t, bowl: mine(o.move.bowl), point: mine(o.move.point) } });
    if (home) home.add(group); group.position.copy(at); group.quaternion.copy(q); group.updateMatrixWorld(true); if (a.stone) a.stone.applyMatrix4(M); return a;
  }
  function solve(t, { beckon = 0, look = null, move = null }) {
    let lean = 0; if (move) { const b = leanFor(move.bowl), c = leanFor(move.point); lean = keyed([[0, 0], [MOVE.over, b], [MOVE.lift, b], [MOVE.above, c], [MOVE.up, c], [MOVE.end, 0]], move.t); }
    stand(t); if (!lay) { sit(0); layHands(); stand(t); } sit(lean);
    if (look) { const e = wp(B.Head).add(V(0, 0.08, 0)), l = p.holder.worldToLocal(look.clone()), d = l.sub(p.holder.worldToLocal(e.clone())), yaw = Math.atan2(d.x, d.z), pitch = Math.atan2(-d.y, Math.hypot(d.x, d.z)); const y = Math.max(-0.7, Math.min(0.7, yaw)), x = Math.max(-0.4, Math.min(0.6, pitch));
      for (const [n, w] of [['NeckTwist01', 0.4], ['Head', 0.6]]) turn(B[n], Q().setFromAxisAngle(Y, y * w).multiply(Q().setFromAxisAngle(X, x * w))); }
    const w = sm(beckon), arms = {};
    for (const s of ['L', 'R']) { const d = s === 'L' ? 1 : -1, k = out.knees[s], sh = wp(B[s + '_Upperarm']); // each hand on its own knee
      const D0 = V(d * 0.3, -0.3, 0.9).normalize(), pos0 = lay[s], q0 = handQ(s, D0, V(0, -1, 0)); let pos = pos0, q = q0, sw = 25, f = rest[s];
      if (s === 'R' && w > 0) { const pull = 0.5 - 0.5 * Math.cos(t * 2 * Math.PI / 0.95), D1 = V(0.1, 0.3 + 0.7 * pull, 0.95 - 0.95 * pull).normalize(), pos1 = V(sh.x - 0.06, sh.y - 0.1 + 0.05 * pull, sh.z + 0.32 - 0.07 * pull); q = q0.clone().slerp(handQ('R', D1, V(0.05, 1 - pull, -0.35 - pull)), w); pos = pos0.clone().lerp(pos1, w).add(V(-0.05 * Math.sin(w * Math.PI), 0, 0.08 * Math.sin(w * Math.PI))); sw = 25 + 5 * w; f = HC.blendPose(rest.R, HC.blendPose(open, curled, 0.12 + 0.6 * pull), w); }
      if (s === 'R' && move) { const m = reach(move, pos0, q0); pos = m.pos; q = m.q; sw = m.sw; f = m.f; arms.stone = m.stone; }
      const r = solveArm(p, s, pos, q, sw); spreadTwist(p, s, r.ax, r.twist); HC.setFingers(p, s, f, bank); arms[s] = { short: r.short, twist: r.twist, bend: G[s].D.clone().applyQuaternion(q).angleTo(r.ax) / DEG }; }
    p.holder.updateMatrixWorld(true); return arms;
  }
  return Object.assign(out, { pose });
}
