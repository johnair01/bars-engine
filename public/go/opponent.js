// opponent.js: an NPC sitting cross-legged on the floor behind a Go board, beckoning (Wendell, 2026-12-25: "NPCs sitting in front of a
// board cross legged beckoning the player closer"). The library has no cross-legged clip (its Sitting clips are on a chair), so the legs
// are solved here from each body's own leg lengths; the trunk is the library's idle, so it breathes. The beckon is the whole
// hand, from handcraft's open hand (Halt) to its curl (Beckon): one crooked finger is rude in many of the places Go is played.
//
//   const o = seatOpponent(p, bank);        // p from loadPerson, after swapHands; the body's own frame: seat at 0, floor at 0, facing +z
//   o.group.position.set(...); o.pose(t, { beckon: 0..1, since, look: Vector3 });   // any time t; `since` is seconds into the call; the group may stand anywhere, at any turn
//   o.pose(t, { move: { t: 0..MOVE.end, bowl, point } })                     // takes a stone from the bowl to the point; answers where the stone is
import * as THREE from 'three';
import * as GR from '/live/sect-courts/foundry/people/grip.js';
import * as HC from '/handcraft/handcraft.js';
import { spreadTwist } from './stone-hand.js';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), DEG = Math.PI / 180, X = V(1, 0, 0), Y = V(0, 1, 0);
const wp = b => b.getWorldPosition(V()), wq = b => b.getWorldQuaternion(Q());
const setWorld = (b, q) => { b.quaternion.copy(wq(b.parent).invert().multiply(q)); b.updateMatrixWorld(true); }, turn = (b, dq) => setWorld(b, dq.multiply(wq(b)));
const frame = (dir, hinge) => { const d = dir.clone().normalize(), h = hinge.clone().addScaledVector(d, -hinge.dot(d)).normalize(); return Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(h, d, h.clone().cross(d))); };

// the seat, as shares of the leg: thigh and shin lengths scale it, so a tall man and a short woman both close their legs
export const SEAT = { cushion: 0.07, thighR: 0.075, shinR: 0.05, open: 50, knee: 0.06, tuck: -0.9, yaw: 15, pitch: 20, roll: -10, swing: 25 };

// a call: when the first pull starts, how often, how long the hand takes to come in and how long it stays in, in seconds
export const CALL = { first: 0.85, every: 0.85, times: 3, pull: 0.3, stay: 0.1, raise: 0.8, lower: 0.9 }; CALL.end = CALL.first + CALL.every * CALL.times + CALL.lower;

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
  // the arms the same way: the elbow is a hinge that folds the forearm forward, so the whole upper arm rolls with it at the shoulder
  const arm0 = Object.fromEntries(['L', 'R'].map(s => { const U = B[s + '_Upperarm'], F = B[s + '_Forearm'], H = B[s + '_Hand'], u = wp(F).sub(wp(U)), f = wp(H).sub(wp(F)), h = u.clone().cross(V(0, 0, 1)); return [s, { U, F, H, u0: frame(u, h).invert().multiply(wq(U)), f0: frame(f, h).invert().multiply(wq(F)) }]; }));
  function setArm(s, pos, q, sw) {
    const A = arm0[s], [S0, a, b] = armLen(s), d = pos.clone().sub(S0), short = Math.max(0, d.length() - (a + b) * 0.995), el = elbowAt(s, S0, a, b, pos, sw), out = el.clone().sub(S0); d.normalize(); out.addScaledVector(d, -out.dot(d));
    const h = out.cross(d); setWorld(A.U, frame(el.clone().sub(S0), h).multiply(A.u0)); setWorld(A.F, frame(pos.clone().sub(wp(A.F)), h).multiply(A.f0));
    const ax = pos.clone().sub(wp(A.F)).normalize(), dq = q.clone().multiply(wq(A.H).invert()), tw = 2 * Math.atan2(V(dq.x, dq.y, dq.z).dot(ax), dq.w); turn(A.H, dq); return { short, ax, twist: (((tw + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI) / DEG };
  }
  const hipY = S.cushion + S.thighR + 0.02, lead = legs[1]; // the right shin lies in front
  const G = { R: GR.gripRig(p, 'R'), L: GR.gripRig(p, 'L') };
  const handQ = (s, D, N) => { const g = G[s], n = N.clone().addScaledVector(D, -N.dot(D)).normalize(), a = new THREE.Matrix4().makeBasis(g.D, g.N, g.D.clone().cross(g.N)), b = new THREE.Matrix4().makeBasis(D, n, D.clone().cross(n)); return Q().setFromRotationMatrix(b.multiply(a.invert())); }; // fingers along D, palm facing N
  const rest = { R: HC.holdPose(bank, 'Rest', 'R', 0), L: HC.holdPose(bank, 'Rest', 'L', 0) }, sm = x => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
  const open = HC.holdPose(bank, 'Halt', 'R', 'Hold'), curled = HC.holdPose(bank, 'Beckon', 'R', 'First call'), loose = HC.blendPose(open, rest.R, 0.6), nip = HC.holdPose(bank, 'Pinch', 'R', 'Pinch'), apart = HC.holdPose(bank, 'Pinch', 'R', 'Aim');
  for (const k of [12, 13, 14]) curled[k] = loose[k].clone(); // the thumb stays loose, or thumb and finger close into another sign
  for (const k of [3, 4, 5, 6, 7, 8, 9, 10, 11]) for (const f of [nip, apart]) f[k].slerp(S.tuck < 0 ? open[k] : curled[k], Math.abs(S.tuck)); // the other three fingers held up clear of the board (bank order: index, middle, ring, little, thumb)
  // where the pinch closes, in the hand's frame: between the ends of the thumb and the index finger
  const tip = (() => { HC.setFingers(p, 'R', nip, bank); p.holder.updateMatrixWorld(true); const end = f => { const a = wp(B['R_' + f + '2']), b = wp(B['R_' + f + '3']); return b.clone().addScaledVector(b.clone().sub(a), 0.75); }; return end('Thumb').add(end('Index')).multiplyScalar(0.5).applyMatrix4(GR.handWorld(G.R).invert()); })();
  const out = { group, legs, S, knees: {}, tip };
  { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.285, S.cushion, 40), new THREE.MeshStandardMaterial({ color: S.cloth || 0x5b2f33, roughness: 0.95 })); c.position.set(0, S.cushion / 2, -0.02); c.castShadow = c.receiveShadow = true; group.add(c); }
  // the top of the clothes over a spot on the leg, read from the skin once, so a hand lies on the cloth and not in it
  const clothTop = (x, z, under) => { let y = -1; const v = V(); for (const m of p.meshes) if (m.isSkinnedMesh && !/^hand-/.test(m.name)) { const n = m.geometry.attributes.position.count; for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); m.localToWorld(v); if (v.y < under && v.y > y && Math.hypot(v.x - x, v.z - z) < 0.045) y = v.y; } } return y; };
  let lay = null; const layHands = () => { const at = p.holder.getWorldPosition(V()); lay = {}; for (const s of ['L', 'R']) { const k = out.knees[s], x = k.x * 0.72, z = k.z * 0.62; lay[s] = V(x, Math.max(k.y + 0.05, clothTop(x, z, hipY + 0.16)) + 0.03, z); } return at; };
  const keyed = (keys, t, mix = (a, b, w) => a + (b - a) * w) => { if (t <= keys[0][0]) return keys[0][1]; for (let i = 1; i < keys.length; i++) if (t < keys[i][0]) return mix(keys[i - 1][1], keys[i][1], sm((t - keys[i - 1][0]) / (keys[i][0] - keys[i - 1][0]))); return keys[keys.length - 1][1]; }, mixV = (a, b, w) => a.clone().lerp(b, w);
  const facing = Q().setFromAxisAngle(Y, S.yaw * DEG).multiply(Q().setFromAxisAngle(X, S.pitch * DEG)).multiply(Q().setFromAxisAngle(V(0, 0, 1), S.roll * DEG)), work = handQ('R', V(0, 0, 1).applyQuaternion(facing), V(0, -1, 0).applyQuaternion(facing)), palm = tip.clone().applyQuaternion(work); // the hand over the board, fingers forward and down
  function reach(m, pos0, q0) { // the wrist goes where the pinch must be, less the pinch's place in the hand
    const up = V(0, 0.06, 0), B1 = m.bowl.clone().sub(palm), P1 = m.point.clone().sub(palm), over = B1.clone().add(up), above = P1.clone().add(up), up0 = V(pos0.x + 0.01, pos0.y + 0.12 + (S.pitch - 20) * 0.003, pos0.z - 0.1), t = m.t, K = MOVE;
    const pos = keyed([[0, pos0], [K.lift0, up0], [K.over, over], [K.touch, B1], [K.grip, B1], [K.lift, over], [K.above, above], [K.down, P1], [K.leave, P1.clone().add(V(0, 0.022, 0))], [K.up, above], [K.end - 0.3, up0], [K.end, pos0]], t, mixV);
    const w = keyed([[0, 0], [K.over, 1], [K.up, 1], [K.end, 0]], t), shut = keyed([[0, 0], [K.touch, 0], [K.grip, 1], [K.down, 1], [K.leave, 0.6], [K.up, 0]], t), q = q0.clone().slerp(work, w);
    return { pos, q, w, f: HC.blendPose(rest.R, HC.blendPose(apart, nip, shut), w), stone: t >= K.grip && t < K.down ? pos.clone().add(tip.clone().applyQuaternion(q)) : null };
  }
  // how far to lean in for the hand to arrive: the least that leaves the arm long enough, found once for each place
  const leans = new Map(); function leanFor(c) { const k = [c.x, c.y, c.z].map(v => Math.round(v * 500)).join(); if (leans.has(k)) return leans.get(k); let a = 0; const arm = p.bones.R_Upperarm, full = wp(B.R_Upperarm).distanceTo(wp(B.R_Forearm)) + wp(B.R_Forearm).distanceTo(wp(B.R_Hand)), w = c.clone().sub(palm).add(V(0, 0.0, 0));
    for (; a < 60; a += 2) { stand(0); sit(a); const s = wp(arm); if (s.distanceTo(w) < full * 0.985 && s.distanceTo(w.clone().add(V(0, 0.06, 0))) < full * 0.985) break; }
    if (a === 0) for (; a > -16; a -= 2) { stand(0); sit(a); const [S0, l, m] = armLen('R'); if (S0.distanceTo(w) > full * 0.985) { a += 2; break; } if (inside(spine(), S0, elbowAt('R', S0, l, m, w, clearSwing('R', w, S.swing)), w) < 1e-5) break; } // a point close to the body: sit back from it
    leans.set(k, a); return a; }
  // the trunk's own outline and how thick each part of the arm is, read from the skin once, so an elbow stays outside the clothes
  const spine = () => { const o = wp(B.Waist), ax = wp(B.NeckTwist01).sub(o), len = ax.length(); ax.normalize(); const r = wp(B.L_Upperarm).sub(wp(B.R_Upperarm)); r.addScaledVector(ax, -r.dot(ax)).normalize(); return { o, ax, len, r, f: r.clone().cross(ax) }; };
  const SL = 0.04, AN = 24, slot = (F, v) => { const d = v.clone().sub(F.o), x = d.dot(F.r), y = d.dot(F.f); return { h: d.dot(F.ax) / SL, a: (Math.atan2(y, x) / Math.PI + 1) * AN / 2, R: Math.hypot(x, y) }; };
  let hull = null; const thick = { upper: 0.05, fore: 0.04 };
  function readHull() {
    const F = spine(), H = Math.ceil(F.len / SL), v = V(), far = { upper: [], fore: [] }; hull = Array.from({ length: H }, () => new Array(AN).fill(0));
    for (const m of p.meshes) if (m.isSkinnedMesh && !/^hand-/.test(m.name)) { const g = m.geometry.attributes, n = g.position.count; for (let i = 0; i < n; i++) { let trunk = 0, up = 0, fo = 0; for (let j = 0; j < 4; j++) { const b = m.skeleton.bones[g.skinIndex.getComponent(i, j)].name, w = g.skinWeight.getComponent(i, j); if (/^(Waist|Spine|Hip|Pelvis)/.test(b)) trunk += w; else if (/Upperarm/.test(b)) up += w; else if (/Forearm/.test(b)) fo += w; }
      if (trunk < 0.85 && up < 0.9 && fo < 0.9) continue; m.getVertexPosition(i, v); m.localToWorld(v);
      if (trunk >= 0.85) { const c = slot(F, v), h = Math.floor(c.h); if (h >= 0 && h < H) { const a = Math.floor(c.a) % AN; hull[h][a] = Math.max(hull[h][a], c.R); } }
      else { const s = v.x > 0 ? 'L' : 'R', k = up >= 0.9 ? 'upper' : 'fore', a = wp(B[s + (up >= 0.9 ? '_Upperarm' : '_Forearm')]), d = wp(B[s + (up >= 0.9 ? '_Forearm' : '_Hand')]).sub(a).normalize(), e = v.clone().sub(a); far[k].push(e.addScaledVector(d, -e.dot(d)).length()); } } }
    for (const k in far) if (far[k].length) thick[k] = far[k].sort((a, b) => a - b)[Math.floor(far[k].length * 0.75)];
  }
  const wall = c => { if (c.h < 0 || c.h > hull.length) return 0; let m = 0; const h = Math.min(hull.length - 1, Math.floor(c.h)), a = Math.floor(c.a); for (const i of [h - 1, h, h + 1]) if (hull[i]) for (const j of [a - 1, a, a + 1]) m = Math.max(m, hull[i][(j + AN) % AN] * (j === a ? 1 : 0.94)); return m; };
  // how far an arm with this elbow and wrist sits inside the trunk; the first part of the upper arm belongs to the shoulder
  function inside(F, sh, el, wr) { let sum = 0; for (const [a, b, r, from] of [[sh, el, thick.upper, 0.55], [el, wr, thick.fore, 0]]) for (let k = 0; k <= 5; k++) { const c = slot(F, a.clone().lerp(b, from + (1 - from) * k / 5)), w = wall(c); if (w) sum += Math.max(0, w + r + 0.008 - c.R) ** 2; } return sum; }
  const armLen = s => { const S0 = wp(B[s + '_Upperarm']), E = wp(B[s + '_Forearm']); return [S0, S0.distanceTo(E), E.distanceTo(wp(B[s + '_Hand']))]; };
  const elbowAt = (s, S0, a, b, pos, sw) => { const d = pos.clone().sub(S0), L = Math.min(d.length(), (a + b) * 0.995), c = (a * a + L * L - b * b) / (2 * L), r = Math.sqrt(Math.max(0, a * a - c * c)); d.normalize(); return S0.clone().addScaledVector(d, c).addScaledVector(V(0, -1, 0).addScaledVector(d, d.y).normalize().applyAxisAngle(d, (s === 'R' ? -1 : 1) * sw * DEG), r); };
  // the elbow's swing out from the body, never in across the chest: near `want`, and as much further as keeps the arm out of the trunk
  function clearSwing(s, pos, want) { const F = spine(), [S0, a, b] = armLen(s), cost = w => inside(F, S0, elbowAt(s, S0, a, b, pos, w), pos) * 900 + ((w - want) / 90) ** 2 * 0.12; let best = want, c = Infinity; for (let w = 5; w <= 100; w += 5) { const x = cost(w); if (x < c) { c = x; best = w; } }
    const l = cost(best - 5), h = cost(best + 5), k = l + h - 2 * c; return k > 1e-9 ? best + Math.max(-2.5, Math.min(2.5, 2.5 * (l - h) / k)) : best; }
  // calling someone over: the upper arm hangs a little out and forward and stays there; the forearm draws in, the wrist follows, the fingers last
  let hang = null; const beat = x => CALL.first + (x - CALL.first) * (S.tempo || 1); const pullAt = x => { if (x < 0) return 0; const u = x % CALL.every; return x > CALL.every * (S.calls || CALL.times) ? 0 : u < CALL.pull ? sm(u / CALL.pull) : u < CALL.pull + CALL.stay ? 1 : 1 - sm((u - CALL.pull - CALL.stay) / (CALL.every - CALL.pull - CALL.stay)); };
  function callArm(since) {
    const [S0, a, b] = armLen('R'), F = spine(), at = x => since == null ? 0.35 : pullAt(beat(since) - CALL.first - x), k = at(0), j = at(0.05), f = at(0.1), up = ab => S0.clone().add(V(-Math.sin(ab), -Math.cos(ab) * 0.9, Math.cos(ab) * 0.43).normalize().multiplyScalar(a)), fore = w => { const q = (28 + 34 * w) * DEG; return V(-0.3 + 0.12 * w, Math.sin(q), Math.cos(q)).normalize(); };
    if (hang == null) for (hang = 14; hang < 60; hang += 2) { const e = up(hang * DEG); if (inside(F, S0, e, e.clone().addScaledVector(fore(0), b)) + inside(F, S0, e, e.clone().addScaledVector(fore(1), b)) < 1e-5) break; }
    const el = up((hang + 2 * k) * DEG), d = fore(k), pos = el.clone().addScaledVector(d, b), side = V(0, 0, 1).cross(V(0, 1, 0)), flex = (-14 + 46 * j) * DEG; // side points to the hand's own right; the wrist folds about it
    const D = d.clone().applyAxisAngle(side, flex * 1), N0 = V(0.45, 0.75, -0.5), dir = pos.clone().sub(S0).normalize(), down = V(0, -1, 0).addScaledVector(dir, dir.y).normalize(), oe = el.clone().sub(S0); oe.addScaledVector(dir, -oe.dot(dir)).normalize();
    return { pos, q: handQ('R', D, N0), sw: -Math.atan2(down.clone().cross(oe).dot(dir), down.dot(oe)) / DEG, f: HC.blendPose(loose, curled, 0.08 + 0.62 * f) };
  }
  function sit(lean = 0) {
    const root = B.Hip, mid = wp(legs[0].T).add(wp(legs[1].T)).multiplyScalar(0.5); // hips to the seat
    const to = V(0, hipY, 0).sub(mid), par = root.parent; root.position.copy(par.worldToLocal(wp(root).add(to))); p.holder.updateMatrixWorld(true);
    turn(root, Q().setFromAxisAngle(X, (-6 + lean * 0.5) * DEG)); turn(B.Waist, Q().setFromAxisAngle(X, 8 * DEG)); // the pelvis rolls back, the back comes up over it
    if (lean) for (const [n, w] of [['Waist', 0.2], ['Spine01', 0.15], ['Spine02', 0.15]]) turn(B[n], Q().setFromAxisAngle(Y, (lean > 0 ? lean * 0.2 : -lean * 0.7) * DEG).multiply(Q().setFromAxisAngle(X, lean * w * DEG))); // and the reaching shoulder comes forward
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
  // the elbow's swing at each beat of placing a stone, each near the one before; between beats it eases, so an elbow never snaps
  const leanAt = (m, t) => { const b = leanFor(m.bowl), c = leanFor(m.point); return keyed([[0, 0], [MOVE.over, b], [MOVE.lift, b], [MOVE.above, c], [MOVE.up, c], [MOVE.end, 0]], t); };
  let restSwing = null; const swings = new Map(), KEYS = [MOVE.over, MOVE.touch, MOVE.lift, (MOVE.lift + MOVE.above) / 2, MOVE.above, MOVE.down, MOVE.up]; function swingsFor(m) { const k = [m.point.x, m.point.z].map(v => Math.round(v * 500)).join(); if (swings.has(k)) return swings.get(k); const o = { R: [[0, restSwing.R], [MOVE.lift0, restSwing.R]], L: [[0, restSwing.L]] };
    let was = S.swing; for (const t of KEYS) { stand(0); sit(leanAt(m, t)); was = clearSwing('R', reach({ ...m, t }, lay.R, Q()).pos, was * 0.5 + S.swing * 0.5); o.R.push([t, was]); o.L.push([t, clearSwing('L', lay.L, restSwing.L)]); } o.R.push([MOVE.end - 0.3, restSwing.R]); /* folded close to the body, the elbow hangs down again */ for (const s of ['L', 'R']) o[s].push([MOVE.end, restSwing[s]]); swings.set(k, o); return o; }
  function turnHead(look) { const e = wp(B.Head).add(V(0, 0.08, 0)), l = p.holder.worldToLocal(look.clone()), d = l.sub(p.holder.worldToLocal(e.clone())), y = Math.max(-0.7, Math.min(0.7, Math.atan2(d.x, d.z))), x = Math.max(-0.4, Math.min(0.6, Math.atan2(-d.y, Math.hypot(d.x, d.z))));
    for (const [n, w] of [['NeckTwist01', 0.4], ['Head', 0.6]]) turn(B[n], Q().setFromAxisAngle(Y, y * w).multiply(Q().setFromAxisAngle(X, x * w))); }
  // between two poses the hand is led by the forearm: how far it leans off the forearm and how far it is rolled about it are blended, never its
  // own direction in the room, so the wrist cannot fold while the arm is on its way
  const foreFrame = (s, pos, sw) => { const [S0, a, b] = armLen(s), el = elbowAt(s, S0, a, b, pos, sw), d = pos.clone().sub(S0).normalize(), o = el.clone().sub(S0); o.addScaledVector(d, -o.dot(d)); return frame(pos.clone().sub(el), o.cross(d)); };
  const inFore = (s, F, q) => { const i = F.clone().invert().multiply(q), D = G[s].D.clone().applyQuaternion(i), N = G[s].N.clone().applyQuaternion(i), n = N.applyQuaternion(Q().setFromUnitVectors(D, Y)); return { D, a: Math.atan2(n.z, n.x) }; };
  function led(s, F, A, B1, w) { const D = A.D.clone().lerp(B1.D, w).normalize(), da = Math.atan2(Math.sin(B1.a - A.a), Math.cos(B1.a - A.a)), a = A.a + da * w, N = V(Math.cos(a), 0, Math.sin(a)).applyQuaternion(Q().setFromUnitVectors(Y, D)); return handQ(s, D.applyQuaternion(F), N.applyQuaternion(F)); }
  function solve(t, { beckon = 0, since = null, look = null, move = null }) {
    const pulse = move || beckon <= 0 ? 0 : since == null ? 0.35 : pullAt(beat(since) - CALL.first + 0.04), lean = move ? leanAt(move, move.t) : sm(beckon) * (2.5 + 2 * pulse); // the body and head go along with the call
    stand(t); if (!lay) { sit(0); layHands(); readHull(); stand(t); } sit(lean);
    if (look && !move) turnHead(look); if (pulse) { turn(B.Head, Q().setFromAxisAngle(wp(B.L_Upperarm).sub(wp(B.R_Upperarm)).setY(0).normalize(), 6 * pulse * sm(beckon) * DEG)); }
    const w = sm(beckon), arms = {}, sw0 = restSwing || (restSwing = { L: clearSwing('L', lay.L, 25), R: clearSwing('R', lay.R, 25) }), swing = move && swingsFor(move);
    if (move) { stand(t); sit(lean); if (look) turnHead(look); }
    for (const s of ['L', 'R']) { const d = s === 'L' ? 1 : -1, k = out.knees[s], sh = wp(B[s + '_Upperarm']); // each hand on its own knee
      const D0 = V(d * 0.3, -0.3, 0.9).normalize(), pos0 = lay[s], q0 = handQ(s, D0, V(0, -1, 0)); let pos = pos0, q = q0, sw = null, f = rest[s], lead1 = null; const easy = u => HC.blendPose(rest.R, curled, 0.4 * Math.sin(Math.PI * u)); // on the way the fingers hang loosely closed, not spread as they lie on the knee
      if (s === 'R' && w > 0) { const c = callArm(since); const back = V(pos0.x - 0.03, (pos0.y + c.pos.y) / 2 + 0.04, -0.2), bow = (a, b, c, mix) => mix(mix(a, b, w), mix(b, c, w), w); // up and down close to the body, clear of the table
        pos = bow(pos0, back, c.pos, (a, b, x) => a.clone().lerp(b, x)); f = HC.blendPose(easy(w), c.f, sm(w * 1.6)); sw = c.sw; lead1 = { w, to: inFore('R', foreFrame('R', c.pos, c.sw), c.q) }; }
      if (s === 'R' && move) { const m = reach(move, pos0, q0); pos = m.pos; q = m.q; f = m.w < 1 ? HC.blendPose(easy(m.w), m.f, sm(m.w * 1.6)) : m.f; arms.stone = m.stone; lead1 = m.w < 1 ? { w: m.w } : null; }
      sw = swing ? keyed(swing[s], move.t) : sw == null ? sw0[s] : sw0[s] + (sw - sw0[s]) * w;
      if (lead1) { const F = foreFrame(s, pos, sw); const l = led(s, F, inFore(s, foreFrame(s, pos0, sw0[s]), q0), lead1.to || inFore(s, F, work), lead1.w); q = move ? q.clone().slerp(l, keyed([[0, 0], [0.12, 0], [0.4, 1], [MOVE.end - 0.5, 1], [MOVE.end - 0.2, 0], [MOVE.end, 0]], move.t)) : l; } // leaving the knee and coming back to it the hand stays flat, clear of the table's edge
      const r = setArm(s, pos, q, sw); spreadTwist(p, s, r.ax, r.twist); HC.setFingers(p, s, f, bank); arms[s] = { short: r.short, twist: r.twist, bend: G[s].D.clone().applyQuaternion(q).angleTo(r.ax) / DEG }; }
    p.holder.updateMatrixWorld(true); return arms;
  }
  return Object.assign(out, { pose });
}
