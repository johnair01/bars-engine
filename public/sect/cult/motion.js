// Cultivation parts round 5 (2026-10-31-cultivation-parts-4): drag at the parts that move. The stop-and-turn test
// (walk, stop, turn 180, stop) as frames. Every garment is skinned as before; on top of the skinning, the parts that
// should trail (sleeve ends below the elbow, the skirt below the knee, the sash tails, the long hair and the braid) lag
// behind their skinned place on a damped spring stepped at a fixed 1/240 s (docs/3d-math.md rule 5), then the skirt is
// pushed off the leg capsules after each frame (rule 8, as mix.js settle). How much a point trails is its drag weight:
// 0 where the part is held (above the knee, above the elbow, at the knot, at the nape), rising to 1 at the free end.
import * as THREE from 'three';
import * as FG from './figure.js';
import * as M from './mix.js';
import { MeshBVH } from 'three-mesh-bvh';
import { REGALIA_CHAINS } from './chains.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = b => b.getWorldPosition(V());
const ramp = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export let CHAIN_ON = true; export function chains(on) { CHAIN_ON = on; }
export let SKIRT_ON = true; export function skirtChains(on) { SKIRT_ON = on; } // clothing-bones-look-1: the outer robe's skirt on bone chains (false = the per-vertex springs it had)
export const SPRING = { hz: 2.2, zeta: 0.4, dt: 1 / 240 };
export const SCRIPT = { end: 4.4 };

// heaven-clips-only (anim-robe-look-5 B): the hand-written stop-and-turn walk (poseAt) is gone. run() below takes its `pose` from the caller (a library clip).

// drag weight per vertex, from the fit-pose positions (pt.world)
function dragWeights(X, pt) {
  const F = X.F, n = pt.world.length / 3, w = new Float32Array(n), y = i => pt.world[i * 3 + 1];
  const yKnee = (wp(F.bones.kneeL).y + wp(F.bones.kneeR).y) / 2, yNeck = wp(F.bones.neck).y, yHip = X.yHip;
  const nm = pt.name; let max = 0.1;
  if (/^(robe|innerrobe|outer)(-trim)?$/.test(nm)) for (let i = 0; i < n; i++) w[i] = ramp(yKnee + 0.03, yKnee - 0.3, y(i)), max = 0.1;
  else if (/^(robe|outer)-sleeve[LR]$/.test(nm)) { const s = nm.slice(-1), el = wp(F.bones['elbow' + s]), wr = wp(F.bones['wrist' + s]), d = wr.clone().sub(el).normalize(), p = V();
    for (let i = 0; i < n; i++) { p.fromArray(pt.world, i * 3); w[i] = 0.6 * ramp(0.04, 0.3, p.sub(el).dot(d)); } max = 0.05; } // a sleeve trails a little; more and the forearm comes through
  else if (nm === 'sash-tail') { for (let i = 0; i < n; i++) w[i] = ramp(yHip + 0.08, yHip - 0.3, y(i)); return { w, max: 0.16, hz: 1.1, zeta: 0.22 }; }
  else if (/^hair-(long|braid|tie)$/.test(nm)) { for (let i = 0; i < n; i++) w[i] = ramp(yNeck + 0.02, yNeck - 0.35, y(i)); return { w, max: 0.14, hz: 1.2, zeta: 0.25 }; }
  else return null;
  return { w, max }; // round 5 finish: the free ends (sash tails, hair) swing slower and freer than the cloth on the body, so the lag reads
}

// round 5 finish, part 2: after the springs (and the leg push on the skirt), a swinging sash tail or hair point is
// pushed back off the posed robe it hangs over: the closest point on that robe, out along its face normal to its rest
// offset (at least 6 mm, at most 1.5 cm), as `drape` does; the spring's state goes with it.
const FREE = { 'sash-tail': /^(robe|innerrobe)(-trim)?$/, 'whisk-hair': /^(robe|innerrobe)(-trim)?$/, 'hair-long': /^(robe|cape|outer)$/, 'hair-braid': /^(robe|cape|outer)$/, 'hair-tie': /^(robe|cape|outer)$/ };
const KEEPOFF = 0.015; const ONES = n => new Float32Array(n).fill(1);
function pushOff(X, st, gap = 0.006) {
  const tri = new THREE.Triangle(), nrm = V(), q = V(), q0 = V(), hit = {}, hit0 = {}, cache = new Map(); let moved = 0;
  const colOf = pt => { if (cache.has(pt)) return cache.get(pt); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(Float32Array.from(M.partWorld(pt)), 3)); g.setIndex(pt.geo.index.clone());
    const c = { g, bvh: new MeshBVH(g) }; cache.set(pt, c); return c; };
  const side = (c, p, h) => { if (!c.bvh.closestPointToPoint(p, h, 0, 0.08)) return null; const I = c.g.index.array, f = h.faceIndex * 3; tri.setFromAttributeAndIndices(c.g.attributes.position, I[f], I[f + 1], I[f + 2]); tri.getNormal(nrm); return p.clone().sub(h.point).dot(nrm); };
  for (const s of st) { const re = FREE[s.pt.name]; if (!re || !(s.d || s.ch) || !s.T1) continue; const W = s.pt.settled, T1 = s.T1, w = s.d ? s.d.w : ONES(W.length / 3);
    for (const o of X.parts.filter(x => re.test(x.name))) { const c = colOf(o);
      for (let i = 0; i < w.length; i++) { if (!w[i]) continue; q.fromArray(W, i * 3); q0.fromArray(T1, i * 3);
        const d0 = side(c, q0, hit0); if (d0 == null) continue; const g = Math.max(gap, Math.min(d0, KEEPOFF)), d = side(c, q, hit); if (d == null || d >= g) continue;
        q.copy(hit.point).addScaledVector(nrm, g); W[i * 3] = q.x; W[i * 3 + 1] = q.y; W[i * 3 + 2] = q.z; moved++;
        // the spring's own state goes where the point now is, and loses its speed into the robe, so the next frame starts
        // outside it (otherwise the lag builds up behind the robe and the tail ends inside it)
        if (s.d && w[i] > 0.05) { let vn = 0; for (let c = 0; c < 3; c++) { s.x[i * 3 + c] = T1[i * 3 + c] + (W[i * 3 + c] - T1[i * 3 + c]) / w[i]; vn += s.v[i * 3 + c] * nrm.getComponent(c); }
          if (vn < 0) for (let c = 0; c < 3; c++) s.v[i * 3 + c] -= vn * nrm.getComponent(c); } } } }
  return moved;
}

// direction C, convention 18: the sleeves, the sash tails and ribbon and the whisk's horsehair hang on bone chains. Each
// chain is N nodes down the part (a tail by height, a sleeve along the forearm from the elbow); a node's target is the
// mean of its skinned points each frame. Node 0 is held; every other node is a damped spring toward its target, then
// kept at its rest distance from the node above (so the chain swings from its root instead of stretching) and within
// max of its target. A point follows its two nearest nodes, turned with each node's segment (linear blend, like bones).
// accessories round 2 (rule 1, at most three bones): the carved tails and the whisk's lock swing on three nodes, so each
// piece turns as a whole and keeps the fold carved into it
export const CHAINS = { 'sash-tail': { n: 3, hz: 1.1, zeta: 0.22, max: 0.14 }, 'whisk-hair': { n: 3, hz: 1.3, zeta: 0.25, max: 0.1 },
  sleeve: { n: 5, hz: 1.6, zeta: 0.3, max: 0.07, from: 0.04, soft: [0.15, 0.6] } }; // soft: a sleeve's points near the elbow stay skinned (the elbow came through it)
Object.assign(CHAINS, REGALIA_CHAINS); // elder regalia round 3: the beard, the bells and the stole hang on chains too
function chainOf(X, pt) {
  if (SKIRT_ON && pt.name === 'robe') return skirtOf(X, pt);
  const F = X.F, n = pt.world.length / 3, m = /^(robe|outer)-(sleeve|bell)([LR])$/.exec(pt.name), cfg = m && m[2] === 'sleeve' ? CHAINS.sleeve : CHAINS[pt.name]; if (!cfg) return null; // elder regalia round 3: a bell takes its own entry (make/chains.js) and runs along the forearm like a sleeve
  const u = new Float32Array(n), p = V();
  if (m) { const el = wp(F.bones['elbow' + m[3]]), wr = wp(F.bones['wrist' + m[3]]), d = wr.clone().sub(el).normalize(); let hi = 0;
    for (let i = 0; i < n; i++) { u[i] = p.fromArray(pt.world, i * 3).sub(el).dot(d); hi = Math.max(hi, u[i]); }
    for (let i = 0; i < n; i++) u[i] = THREE.MathUtils.clamp((u[i] - cfg.from) / (hi - cfg.from), 0, 1); }
  else { let y0 = -1e9, y1 = 1e9; for (let i = 0; i < n; i++) { const y = pt.world[i * 3 + 1]; y0 = Math.max(y0, y); y1 = Math.min(y1, y); }
    for (let i = 0; i < n; i++) u[i] = (y0 - pt.world[i * 3 + 1]) / (y0 - y1 || 1); }
  const N = cfg.n, j0 = new Uint16Array(n), wj = new Float32Array(n);
  for (let i = 0; i < n; i++) { const f = u[i] * (N - 1); j0[i] = Math.min(N - 2, Math.floor(f)); wj[i] = f - j0[i]; }
  const r = cfg.soft ? Float32Array.from(u, x => ramp(cfg.soft[0], cfg.soft[1], x)) : null;
  return { cfg, N, j0, wj, r, x: null, v: null, T0: null, len: null };
}
function chainTargets(ch, W) { const N = ch.N, T = new Float32Array(N * 3), c = new Float32Array(N);
  for (let i = 0; i < ch.j0.length; i++) for (const [j, w] of [[ch.j0[i], 1 - ch.wj[i]], [ch.j0[i] + 1, ch.wj[i]]]) { if (w <= 0) continue; c[j] += w; for (let k = 0; k < 3; k++) T[j * 3 + k] += w * W[i * 3 + k]; }
  for (let j = 0; j < N; j++) for (let k = 0; k < 3; k++) T[j * 3 + k] /= c[j] || 1; return T; }
function chainStep(ch, T1, fps, dt) {
  const N = ch.N, { hz, zeta, max } = ch.cfg, air = ch.cfg.air || 0, w0 = 2 * Math.PI * hz, sub = Math.round(1 / fps / dt);
  if (!ch.x) { ch.x = Float32Array.from(T1); ch.v = new Float32Array(N * 3); ch.T0 = T1; ch.len = []; for (let j = 1; j < N; j++) ch.len.push(Math.hypot(T1[j * 3] - T1[j * 3 - 3], T1[j * 3 + 1] - T1[j * 3 - 2], T1[j * 3 + 2] - T1[j * 3 - 1])); }
  const x = ch.x, v = ch.v, T0 = ch.T0, a = V(), b = V(), t = V();
  for (let s = 1; s <= sub; s++) { const f = s / sub;
    for (let k = 0; k < 3; k++) x[k] = T0[k] + (T1[k] - T0[k]) * f; // the root is held
    for (let j = 1; j < N; j++) for (let k = 0; k < 3; k++) { const q = j * 3 + k, T = T0[q] + (T1[q] - T0[q]) * f, vT = (T1[q] - T0[q]) * fps;
      v[q] += (w0 * w0 * (T - x[q]) + 2 * zeta * w0 * (vT - v[q]) - air * j / (N - 1) * v[q]) * dt; x[q] += v[q] * dt; } // air: still air drags the lower nodes
    for (let j = 1; j < N; j++) { a.fromArray(x, j * 3 - 3); b.fromArray(x, j * 3); const d = b.clone().sub(a), L = d.length() || 1; b.copy(a).addScaledVector(d, ch.len[j - 1] / L); // the bone keeps its length
      t.set(T0[j * 3] + (T1[j * 3] - T0[j * 3]) * f, T0[j * 3 + 1] + (T1[j * 3 + 1] - T0[j * 3 + 1]) * f, T0[j * 3 + 2] + (T1[j * 3 + 2] - T0[j * 3 + 2]) * f);
      const o = b.clone().sub(t), lim = max * j / (N - 1); if (o.length() > lim) b.copy(t).addScaledVector(o.normalize(), lim);
      // robe-run-1, the swing limit: a segment turns at most ang[0] (root) to ang[1] (hem) radians off its skinned direction
      if (ch.cfg.ang) { const tp = V(T0[j * 3 - 3] + (T1[j * 3 - 3] - T0[j * 3 - 3]) * f, T0[j * 3 - 2] + (T1[j * 3 - 2] - T0[j * 3 - 2]) * f, T0[j * 3 - 1] + (T1[j * 3 - 1] - T0[j * 3 - 1]) * f);
        const want = t.clone().sub(tp).normalize(), has = b.clone().sub(a), L = has.length() || 1, am = ch.cfg.ang[0] + (ch.cfg.ang[1] - ch.cfg.ang[0]) * (j - 1) / Math.max(1, N - 2), th = want.angleTo(has);
        if (th > am) { const ax = V().crossVectors(want, has); if (ax.lengthSq() > 1e-12) b.copy(a).addScaledVector(want.applyAxisAngle(ax.normalize(), am), L); } }
      // robe-run-1, the leg capsules: a node inside a thigh or shin (the leg's own outline plus a gap) goes out of it, and loses its speed into the leg
      const nrm = ch.collide ? ch.collide(b, j, ch) : null; if (nrm) { const vn = v[j * 3] * nrm.x + v[j * 3 + 1] * nrm.y + v[j * 3 + 2] * nrm.z; if (vn < 0) { v[j * 3] -= vn * nrm.x; v[j * 3 + 1] -= vn * nrm.y; v[j * 3 + 2] -= vn * nrm.z; } }
      b.toArray(x, j * 3); } }
  ch.T0 = T1;
}
function chainSkin(ch, W) { // the points follow their nodes, each node turned from its target segment to its swung one
  const N = ch.N, T = ch.T0, x = ch.x, q = [], a = V(), b = V(), out = new Float32Array(W.length), p = V(), o = V();
  for (let j = 0; j < N; j++) { if (!j) { q.push(new THREE.Quaternion()); continue; }
    a.set(T[j * 3] - T[j * 3 - 3], T[j * 3 + 1] - T[j * 3 - 2], T[j * 3 + 2] - T[j * 3 - 1]).normalize(); b.set(x[j * 3] - x[j * 3 - 3], x[j * 3 + 1] - x[j * 3 - 2], x[j * 3 + 2] - x[j * 3 - 1]).normalize();
    q.push(new THREE.Quaternion().setFromUnitVectors(a, b)); }
  for (let i = 0; i < W.length / 3; i++) { o.set(0, 0, 0);
    for (const [j, w] of [[ch.j0[i], 1 - ch.wj[i]], [ch.j0[i] + 1, ch.wj[i]]]) { p.fromArray(W, i * 3).sub(a.fromArray(T, j * 3)).applyQuaternion(q[j]).add(b.fromArray(x, j * 3)); o.addScaledVector(p, w); }
    if (ch.r) o.lerp(p.fromArray(W, i * 3), 1 - ch.r[i]); o.toArray(out, i * 3); }
  return out;
}

// clothing-bones-look-1 (his A on 2026-11-14: chains on the outer robe only, over the trousers, one walk clip): the skirt
// of the `robe` part below the knee hangs on SKIRT.cols chains of SKIRT.n bones, a ring of columns round the legs. A point
// follows the two columns on either side of it (by its angle about the hips) and, in each, the two nodes either side of it
// (by its height); the trousers stay their own layer, so legPush after the chains keeps the cloth off the leg capsules.
export const SKIRT = { cols: 16, n: 5, hz: 1.7, zeta: 0.32, max: 0.15, from: 0.38, off: 0, soft: 0.25,
  // clothing-bones-look-5: his note, "the skirt chains are getting closer. A slit down the side and the front should solve for a lot of the issues".
  // The chains hang closer (max 0.13 -> 0.085) and the skirt is cut open at the front and both sides: a point either side of a cut follows
  // only its own column, so the two edges swing apart instead of dragging one another through the legs. slits are the column gaps (k = between column k and k+1).
  slits: [15, 3, 7], slitHalf: 0.02,
  // robe-run-1 (his A on robe-research-look-1, 2026-11-20: "Bone chains with leg capsules and a leash"). The leash is `max` above, a node's
  // reach off its skinned place growing from the waist to the hem; `ang` caps how far a segment turns off its skinned direction (radians,
  // first segment to hem); `cap` turns on the leg capsules, which push every chain node out of the thigh and shin it hangs over, `gap` clear.
  ang: [0.3, 0.75], cap: true, gap: 0.02, skin: 0.02, /* robe-sprint-look-4: was 0.006, under the trousers' own thickness (up to 1.7 cm off the leg skin), so the grey cloth shook through the robe */
  // robe-sprint-look-1 C (2026-11-21, "fix the robe on the legs first"): one leg push per frame leaves points inside a thigh or knee at the
  // sprint (the left leg's push can shove a point into the right, and the tent hands a point a neighbour's push). Each pass starts from the
  // last, so four settle it: 0 points inside a leg in 190 frames (one pass: 5 in 38).
  passes: 6,
  // robe-sprint-look-6 B (2026-11-23, "Better, but it swings too stiffly"): air, the still air's drag on a chain node, per second, growing from
  // 0 at the waist to this at the hem. The springs pull each node to its skinned place and damp only its speed relative to that place, so
  // at a steady sprint the hem had nothing to trail behind and hung under the pelvis like a turned tube. 0 keeps the old swing.
  // robe-sprint round 8 (target R1, a side-view sprint photograph; critic deepseek-flash): air 3 and ring [0.7, 1.1, 3] took the sprint's
  // front swing from 1 to 9 degrees and the back to 41 with the tears down (1428 -> 1086). 8 nodes a column (round 3) scored no better.
  air: 3,
  // wp-cult-robe-fix-1 (his answer, 2026-11-29: "a mix of light gathering of the front panels as the knee bends and pushing the leg out with
  // capsules"). In a lunge the front thigh runs forward and out while the panels hang from the pelvis, and the slits part round it, so the
  // grey trouser shows at the knee. The capsules (cap, above) keep the cloth off the leg; this adds the gathering, scaled by how far a thigh
  // has swung (from..full, as a fraction of the thigh's length): the front columns' targets move `fwd` m forward over the knee and `lat` m
  // sideways (lat is negative: the front panels spread to wrap the thigh's width). The slits are left to open by themselves (ring, below).
  // cone is the degrees either side of straight ahead that count as front, eased to the sides. on: false is the robe without the gathering.
  gather: { fwd: 0.14, lat: -0.17, from: 0.12, full: 0.7, cone: 70, on: true },
  // wp-cult-robe-fix-1, round 2 (his note: "the slits on the side of the robe aren't acting as slits. The hem is still holding things together and
  // so the cloth isn't moving around it"). The cause is this ring: it held every node between 0.7 and 1.1 times its distance to the next
  // column's node, so in a lunge the two sides of a slit could not part more than 10 percent and the leg pushed through the sheet instead of out
  // of the slit. Rendered with the ring off or at 1.8 (frame 34 of the chop), the slits open and the leg leaves through them; 1.8 keeps the
  // ring's work against spikes (a node still cannot run away from its neighbour) and lets a slit open as wide as a stepped-out leg needs.
  tri: { cols: 5, rows: 6 }, // lunge-look-3: triangles near a slit are kept out of the legs too (triPush); null = vertices only
  ring: [0.7, 1.8, 3] }; // [lo, hi, sweeps]; null keeps the columns free (the old robe) // skin: the robe points' own clearance off the legs (the backstop)
// anim-robe-look-4: below the hip the robe is half re-hung from the thighs to the pelvis (a robe is not a pair of trousers): a point's skin
// weights move `hm` of the way to the hips bone, from just under the hips (u = 0) to the knee (u = 1). A front panel then goes with its
// thigh only partway and trails. Call once after the figure is built, before the first frame.
// robe-sprint-look-4 steer (2026-11-23, "the robe isnt moving properly or is stuck to the trousers somehow"): at hm 0.5 the hem kept 45% of
// its skin weight on the thigh bones, so in the sprint it moved 62% as far as the shin under it did: the robe swung as a second pair of
// trousers, and the chains, whose targets are those skinned places, swung with it. At hm 1 the robe below the knee hangs from the pelvis
// alone (the hem moves 1% with the shin); between hip and knee the weight still eases from the thigh, and the leg push and the chains'
// leg capsules move the cloth where a leg actually meets it.
// robe-sprint-look-6 B (2026-11-23, "it swings too stiffly"), against the reference photos (robe-run/refs, R1): in a real sprint the
// leading knee drives the front of a robe forward while the back trails, so the hem opens as a bell. At hm 1 everywhere the front hung
// from the pelvis too and the whole skirt leaned back as one piece. `front` is the hm of the front panel (within `cone` degrees of the
// feet's forward line, eased to the sides); the back and sides keep hm. front = hm is the old robe. The skin weights the figure was built
// with are kept on the part (pt.skin0), so a second call re-hangs from them instead of compounding.
export const ROBE_HANG = { hm: 1, front: 0.55, cone: 70 }; // front 0.55: round 8, the front panel keeps some thigh weight so the knee pushes it
export function rehangRobe(X, hm = ROBE_HANG.hm, front = ROBE_HANG.front) {
  const F = X.F, yK = X.yHip - wp(F.bones.hipL).distanceTo(wp(F.bones.kneeL)); // the knee in the fit frame, as skirtOf finds it
  // the feet's forward line, read once at the build (the fit frame), and the hips' centre from the robe's own points, as skirtOf finds it
  const fw = X.robeFw || (X.robeFw = wp(F.bones.ballL).add(wp(F.bones.ballR)).sub(wp(F.bones.ankleL)).sub(wp(F.bones.ankleR)).setY(0).normalize());
  const cone = THREE.MathUtils.degToRad(ROBE_HANG.cone), p = V();
  for (const pt of X.parts) { if (!/^robe/.test(pt.name)) continue;
    const SI = pt.mesh.geometry.attributes.skinIndex, SW = pt.mesh.geometry.attributes.skinWeight, hi = pt.mesh.skeleton.bones.findIndex(b => b.name === 'hips'); if (hi < 0) continue;
    let cx = 0, cz = 0, cn = 0; for (let i = 0; i < pt.world.length / 3; i++) if (Math.abs(pt.world[i * 3 + 1] - X.yHip) < 0.06) { cx += pt.world[i * 3]; cz += pt.world[i * 3 + 2]; cn++; }
    const hc = V(cx / (cn || 1), 0, cz / (cn || 1)); let nf = 0;
    if (!pt.skin0) pt.skin0 = [Float32Array.from(SI.array), Float32Array.from(SW.array)]; SI.array.set(pt.skin0[0]); SW.array.set(pt.skin0[1]);
    for (let i = 0; i < SI.count; i++) { p.fromArray(pt.world, i * 3).sub(hc).setY(0); const a = p.lengthSq() > 1e-8 ? p.normalize().angleTo(fw) : Math.PI;
      const h = hm + (front - hm) * (1 - ramp(cone * 0.6, cone, a)); if (h < hm - 0.01) nf++; const u = h * THREE.MathUtils.clamp((X.yHip - 0.06 - pt.world[i * 3 + 1]) / (X.yHip - 0.06 - yK), 0, 1); if (u <= 0) continue;
      const idx = [SI.getX(i), SI.getY(i), SI.getZ(i), SI.getW(i)], w = [SW.getX(i), SW.getY(i), SW.getZ(i), SW.getW(i)].map(x => x * (1 - u));
      let k = idx.indexOf(hi); if (k < 0) { k = w.indexOf(Math.min(...w)); idx[k] = hi; w[k] = 0; } w[k] += u; SI.setXYZW(i, ...idx); SW.setXYZW(i, ...w); }
    SI.needsUpdate = SW.needsUpdate = true; pt.frontPts = nf; } }
// wp-cult-robe-lunge-look-3 (his note on look 2: "the slits on the side of the robe aren't acting as slits. The hem is still holding things together").
// Cause, measured: the columns were found from each point's angle about the hips, but the mesh's cuts (shells.js skirt: one dropped quad column at the
// front and each side) sit at column CENTRES on that angle (a = 4.0, 8.0, 16.0), not at the gaps skirt.slits names (3.5, 7.5, 15.5). So both edges of
// every cut followed the same single chain column: the cut was drawn but the two sides of it were one panel and could not part. Here the cuts are read
// from the index buffer (a quad column with no diagonal at the hem row is a cut), matched in order to SKIRT.slits, and the columns are laid out by the
// mesh's own ring index between them, so each cut lands exactly on a gap and its two edges follow different columns.
function ringColumns(pt, hips, K) {
  const nT = 72, n = pt.world.length / 3; if (n % nT || !pt.geo || !pt.geo.index) return null;
  const rows = n / nT, I = pt.geo.index.array, has = new Set(); for (let k = 0; k < I.length; k += 3) for (let c = 0; c < 3; c++) { const p = I[k + c], q = I[k + (c + 1) % 3]; has.add(Math.min(p, q) * 65536 + Math.max(p, q)); }
  const absent = (r, t) => { const b = r * nT + (t + 1) % nT, c = (r + 1) * nT + t; return !has.has(Math.min(b, c) * 65536 + Math.max(b, c)); };
  const r = rows - 2, cut = []; for (let t = 0; t < nT; t++) if (absent(r, t)) cut.push(t);
  if (cut.length !== K.slits.length) return null;
  const top = cut.map(t => { let rr = r; while (rr > 0 && absent(rr - 1, t)) rr--; return rr; }); // the first row of dropped quads, per cut (the slit's top)
  const ang = t => { const i = (rows - 1) * nT + t, a = ((Math.atan2(pt.world[i * 3 + 2] - hips.z, pt.world[i * 3] - hips.x) / (2 * Math.PI) + 1) % 1 * K.cols + (K.off ?? 0.5)) % K.cols; return a; };
  const dir = Math.sign(((ang(1) - ang(0) + K.cols * 1.5) % K.cols) - K.cols / 2) || 1; // +1 when the column number grows with the mesh's ring index
  const A = cut.map(t => ang(t)), order = A.map((a, i) => i).sort((p, q) => A[p] - A[q]), gaps = [...K.slits].sort((p, q) => p - q), tgt = new Array(cut.length);
  order.forEach((ci, k) => { tgt[ci] = gaps[k] + 0.5; });
  const aT = new Float32Array(nT), m = cut.length; // cut centres, ascending in t: tgt[i] at u = cut[i] + 0.5
  for (let s = 0; s < m; s++) { const s2 = (s + 1) % m, u0 = cut[s] + 0.5; let arc = cut[s2] + 0.5 - u0; if (arc <= 0) arc += nT;
    const dist = (((tgt[s2] - tgt[s]) * dir) % K.cols + K.cols) % K.cols || K.cols;
    for (let t = 0; t < nT; t++) { let du = t - u0; if (du < 0) du += nT; if (du < arc) aT[t] = ((tgt[s] + dir * dist * du / arc) % K.cols + K.cols) % K.cols; } }
  // the cut's separate columns fade in from the slit's top down: above it the mesh is whole, and two edges pulled apart there would tear the quads between them
  const sf = new Float32Array(n).fill(1), fade = K.slitFade ?? 4;
  for (let i = 0; i < n; i++) { const t = i % nT, ri = (i / nT) | 0; let best = 0; for (let s = 0; s < m; s++) { let d = Math.abs(t - (cut[s] + 0.5)); d = Math.min(d, nT - d); if (d < 3) best = Math.max(best, 1 - d / 3); if (d < 3) { const f = THREE.MathUtils.clamp((ri - (top[s] - fade)) / fade, 0, 1); sf[i] = Math.min(sf[i], f); } } }
  const out = new Float32Array(n); for (let i = 0; i < n; i++) out[i] = aT[i % nT]; return { a: out, sf, cut, top };
}
// wp-cult-robe-lunge-look-3: the leg push moves points, not the cloth between them. Beside a slit the two edges of a panel straddle a thigh, and a triangle
// whose three points are all outside the leg can still run through it (measured: 7 cm deep at the side slit's top, in the lunge). After each push pass, the
// middle of every triangle near a slit, and of its edges, is tested against the legs' own outline (mix.js legOut); a sample inside it moves out, and the
// triangle's points move with it, so the cloth between them is clear of the leg too.
const _tp = V();
function triPush(X, ch, W) {
  if (!ch.tris || !W) return 0; const I = ch.tris, g = SKIRT.skin * 0.5 * X.F.stature / 1.75; let moved = 0; const o = V(), p = V(), D = V();
  const sample = (ids, wts) => { p.set(0, 0, 0); for (let k = 0; k < ids.length; k++) { p.x += W[ids[k] * 3] * wts; p.y += W[ids[k] * 3 + 1] * wts; p.z += W[ids[k] * 3 + 2] * wts; }
    for (const s of ['L', 'R']) { const q = M.legOut(X.legR[s], p); if (!q) continue; const r = q.r + g; if (q.d < r && q.d > 1e-5) { D.copy(p).sub(q.o).multiplyScalar(r / q.d - 1); for (const id of ids) { W[id * 3] += D.x; W[id * 3 + 1] += D.y; W[id * 3 + 2] += D.z; } moved++; p.add(D); } } };
  for (let k = 0; k < I.length; k += 3) { const a = I[k], b = I[k + 1], c = I[k + 2]; sample([a, b, c], 1 / 3); sample([a, b], 0.5); sample([b, c], 0.5); sample([a, c], 0.5); }
  return moved;
}
function skirtOf(X, pt) {
  // pt.world is in the figure's fit frame, the bones are in heaven's: take the knee and the hips' centre from the fit frame itself
  const F = X.F, n = pt.world.length / 3, K = SKIRT, hip = wp(F.bones.hipL), leg = hip.distanceTo(wp(F.bones.kneeL));
  const yTop = X.yHip - leg + K.from; let yLow = 1e9, cx = 0, cz = 0, cn = 0;
  for (let i = 0; i < n; i++) { const y = pt.world[i * 3 + 1]; yLow = Math.min(yLow, y); if (Math.abs(y - X.yHip) < 0.06) { cx += pt.world[i * 3]; cz += pt.world[i * 3 + 2]; cn++; } }
  const hips = V(cx / (cn || 1), 0, cz / (cn || 1));
  const j0 = new Uint16Array(n), wj = new Float32Array(n), c0 = new Uint16Array(n), wc = new Float32Array(n), r = new Float32Array(n);
  const aRing = ringColumns(pt, hips, K); // wp-cult-robe-lunge-look-3: the column a mesh point follows, read from the mesh's own cuts
  for (let i = 0; i < n; i++) { const x = pt.world[i * 3], y = pt.world[i * 3 + 1], z = pt.world[i * 3 + 2];
    const u = THREE.MathUtils.clamp((yTop - y) / (yTop - yLow || 1), 0, 1), f = u * (K.n - 1); j0[i] = Math.min(K.n - 2, Math.floor(f)); wj[i] = f - j0[i];
    const a = aRing ? aRing.a[i] : ((Math.atan2(z - hips.z, x - hips.x) / (2 * Math.PI) + 1) % 1 * K.cols + (K.off ?? 0.5)) % K.cols; c0[i] = Math.floor(a) % K.cols; wc[i] = a - Math.floor(a);
    if (K.slits.includes(c0[i])) wc[i] += (ramp(0.5 - K.slitHalf, 0.5 + K.slitHalf, wc[i]) - wc[i]) * (aRing ? aRing.sf[i] : 1); // the cut: a point beside it follows one column only; a narrow band blends so no long sliver spans the gap
    r[i] = ramp(0, K.soft, u); } // the first quarter of the drop stays skinned
  const cfg = { n: K.n, hz: K.hz, zeta: K.zeta, max: K.max, ang: K.ang };
  // each column's place round the hips against the feet's forward line (fit frame): frontness 1 straight ahead, side = which side of the midline
  const fw = X.robeFw || V(0, 0, 1), gcone = THREE.MathUtils.degToRad(K.gather?.cone ?? 70), front = new Float32Array(K.cols), side = new Float32Array(K.cols);
  const dirX = new Float32Array(K.cols), dirZ = new Float32Array(K.cols); if (aRing) for (let i = 0; i < n; i++) { const w = [[c0[i], 1 - wc[i]], [(c0[i] + 1) % K.cols, wc[i]]], vx = pt.world[i * 3] - hips.x, vz = pt.world[i * 3 + 2] - hips.z, l = Math.hypot(vx, vz) || 1; for (const [c, ww] of w) { dirX[c] += ww * vx / l; dirZ[c] += ww * vz / l; } }
  for (let c = 0; c < K.cols; c++) { const ang = (c - (K.off ?? 0.5)) / K.cols * 2 * Math.PI, dl = Math.hypot(dirX[c], dirZ[c]), dx = aRing && dl > 1e-6 ? dirX[c] / dl : Math.cos(ang), dz = aRing && dl > 1e-6 ? dirZ[c] / dl : Math.sin(ang);
    front[c] = 1 - ramp(gcone * 0.6, gcone, Math.acos(THREE.MathUtils.clamp(dx * fw.x + dz * fw.z, -1, 1))); side[c] = Math.sign(dz * fw.x - dx * fw.z) || 0; }
  const collide = X.legR ? legCapsules(X) : null;
  let tris = null; if (aRing) { const nT = 72, I = pt.geo.index.array, near = i => { const t = i % nT, ri = (i / nT) | 0; for (let s = 0; s < aRing.cut.length; s++) { let d = Math.abs(t - (aRing.cut[s] + 0.5)); d = Math.min(d, nT - d); if (d <= (K.tri?.cols ?? 5) && ri >= aRing.top[s] - (K.tri?.rows ?? 6)) return true; } return false; };
    const out = []; for (let k = 0; k < I.length; k += 3) if (near(I[k]) || near(I[k + 1]) || near(I[k + 2])) out.push(I[k], I[k + 1], I[k + 2]); tris = Uint32Array.from(out); }
  return { skirt: true, tris, X, cfg, front, side, N: K.n, j0, wj, c0, wc, r, cols: Array.from({ length: K.cols }, () => ({ cfg, N: K.n, x: null, v: null, T0: null, len: null, collide })) };
}
// robe-run-1: the capsules are the legs' own outlines (mix.js legProfile, per 2 cm and 15 degrees round the bone), not round tubes.
// A node closer to a thigh or shin bone than that leg's skin that way plus SKIRT.gap is moved straight out from the bone; the
// unit push direction goes back to chainStep, which takes the node's speed into the leg away.
function legCapsules(X) {
  const o = V(), g = SKIRT.gap * X.F.stature / 1.75;
  return (b, j, col) => { if (!SKIRT.cap) return null; let n = null;
    for (const s of ['L', 'R']) { const q = M.legOut(X.legR[s], b); if (!q) continue; const r = q.r + g; const mem = M.SIDE.on && col ? (col.mem || (col.mem = { L: new Float32Array(col.N * 3), R: new Float32Array(col.N * 3) }))[s] : null;
      if (q.d < r && q.d > 1e-5) { o.copy(b).sub(q.o); const sd = mem ? M.legSide(X, s, mem, j) : null; // lunge-look-3: a node goes out on the side it hung on at the stand
        if (sd && o.dot(sd) < 0) { b.copy(q.o).addScaledVector(sd, r); n = sd.clone(); } else { b.copy(q.o).addScaledVector(o, r / q.d); n = o.normalize().clone(); } }
      else if (mem && !mem[j * 3]) M.legRemember(X, s, mem, j, q); }
    return n; };
}
// clothing-bones-look-5: in the air the hem may swing wider (it lags the body's fall and opens, as the gate figure's try 3 did);
// for a quarter second after a landing it is damped harder so it settles instead of ringing. cultwalk.js calls skirtMood each frame.
export const MOOD = { air: false, land: 1 }; export function skirtMood(air, land) { MOOD.air = !!air; MOOD.land = land; }
function skirtOut(ch, W, fps, dt) {
  if (ch.X && ch.X.legR) M.legFrame(ch.X); // the capsules read the posed legs, one matrix inverse per segment per frame
  try { return skirtSwing(ch, W, fps, dt); } finally { if (ch.X && ch.X.legR) M.legFrame(ch.X, false); }
}
// wp-cult-robe-fix-1: the gathering, once a frame. flex is how far the more forward thigh has swung ahead of the feet's forward line (as a
// fraction of the thigh, eased from..full); 0 at a stand.
const _lat = V();
function gatherFlex(ch) {
  const G = SKIRT.gather, F = ch.X.F; if (!G || !G.on || !ch.front) return null;
  const fw = (ch.X.robeFw || V(0, 0, 1)).clone().applyQuaternion(F.root.quaternion).setY(0).normalize();
  let fx = 0; for (const s of ['L', 'R']) { const h = wp(F.bones['hip' + s]), k = wp(F.bones['knee' + s]), len = h.distanceTo(k) || 1; fx = Math.max(fx, k.sub(h).dot(fw) / len); }
  return { fw, flex: ramp(G.from, G.full, fx) };
}
function gatherFront(ch, T, c, gf) {
  if (!gf) return;
  const G = SKIRT.gather, { fw, flex } = gf, N = ch.N, w = ch.front[c] * flex; _lat.set(-fw.z, 0, fw.x);
  if (w <= 0) return;
  for (let j = 1; j < N; j++) { const h = Math.min(1, j / (N - 2)) * 0.6 + 0.4; // the first node (the waist) stays; the lower ones take most of it
    for (let k = 0; k < 3; k++) T[j * 3 + k] += h * (w * (G.fwd * fw.getComponent(k) - G.lat * ch.side[c] * _lat.getComponent(k))); }
}
function skirtSwing(ch, W, fps, dt) {
  ch.cfg.max = SKIRT.max * (MOOD.air ? 1.6 : 1); ch.cfg.ang = SKIRT.ang; ch.cfg.zeta = SKIRT.zeta + 0.4 * (1 - MOOD.land); ch.cfg.hz = SKIRT.hz; ch.cfg.air = SKIRT.air;
  const { N, cols } = ch, C = cols.length, n = W.length / 3, T = cols.map(() => new Float32Array(N * 3)), cnt = cols.map(() => new Float32Array(N));
  for (let i = 0; i < n; i++) for (const [c, wc] of [[ch.c0[i], 1 - ch.wc[i]], [(ch.c0[i] + 1) % C, ch.wc[i]]]) for (const [j, wj] of [[ch.j0[i], 1 - ch.wj[i]], [ch.j0[i] + 1, ch.wj[i]]]) {
    const w = wc * wj; if (w <= 0) continue; cnt[c][j] += w; for (let k = 0; k < 3; k++) T[c][j * 3 + k] += w * W[i * 3 + k]; }
  const gf = gatherFlex(ch);
  for (let c = 0; c < C; c++) { for (let j = 0; j < N; j++) for (let k = 0; k < 3; k++) T[c][j * 3 + k] /= cnt[c][j] || 1;
    // a node nobody points at (a gap in the robe, a slit) takes the line down from the node above
    for (let j = 1; j < N; j++) if (!cnt[c][j]) for (let k = 0; k < 3; k++) T[c][j * 3 + k] = T[c][j * 3 - 3 + k] + (k === 1 ? -0.1 : 0);
    gatherFront(ch, T[c], c, gf);
    chainStep(cols[c], T[c], fps, dt); }
  if (SKIRT.ring) ringPass(ch, fps);
  // each column's segments, turned from their target to their swung place
  const Q = cols.map(col => { const q = [new THREE.Quaternion()], a = V(), b = V(); for (let j = 1; j < N; j++) {
    a.set(col.T0[j * 3] - col.T0[j * 3 - 3], col.T0[j * 3 + 1] - col.T0[j * 3 - 2], col.T0[j * 3 + 2] - col.T0[j * 3 - 1]).normalize();
    b.set(col.x[j * 3] - col.x[j * 3 - 3], col.x[j * 3 + 1] - col.x[j * 3 - 2], col.x[j * 3 + 2] - col.x[j * 3 - 1]).normalize(); q.push(new THREE.Quaternion().setFromUnitVectors(a, b)); } return q; });
  const out = new Float32Array(W.length), p = V(), o = V(), a = V(), b = V(), s = V();
  for (let i = 0; i < n; i++) { o.set(0, 0, 0); s.fromArray(W, i * 3);
    for (const [c, wc] of [[ch.c0[i], 1 - ch.wc[i]], [(ch.c0[i] + 1) % C, ch.wc[i]]]) { const col = cols[c];
      for (const [j, wj] of [[ch.j0[i], 1 - ch.wj[i]], [ch.j0[i] + 1, ch.wj[i]]]) { p.copy(s).sub(a.fromArray(col.T0, j * 3)).applyQuaternion(Q[c][j]).add(b.fromArray(col.x, j * 3)); o.addScaledVector(p, wc * wj); } }
    o.lerp(s, 1 - ch.r[i]); o.toArray(out, i * 3); }
  return out;
}
// robe-sprint-look-6 B, round 8 (the critic on the reference: "a flat, stiff board", "spiky points along the hem"): each column swung on
// its own, so the cloth between two columns was a rigid plate and neighbouring columns drew apart into spikes. `ring` ties each node to the
// same node of the columns either side (not across a slit), held between ring[0] and ring[1] times their distance at the first frame, a few
// sweeps a frame, each followed by the columns' own bone lengths again. The node's speed takes the move, so the sheet swings as one cloth.
function ringPass(ch, fps) {
  const { cols, N } = ch, C = cols.length, [lo, hi, sweeps] = SKIRT.ring, a = V(), b = V(), d = V();
  if (!ch.ring) ch.ring = cols.map((col, c) => { const nx = cols[(c + 1) % C], r = new Float32Array(N); for (let j = 0; j < N; j++) r[j] = a.fromArray(col.x, j * 3).distanceTo(b.fromArray(nx.x, j * 3)); return r; });
  const before = cols.map(col => Float32Array.from(col.x));
  for (let s = 0; s < sweeps; s++) {
    for (let c = 0; c < C; c++) { if (SKIRT.slits.includes(c)) continue; const A = cols[c].x, B = cols[(c + 1) % C].x;
      for (let j = 1; j < N; j++) { a.fromArray(A, j * 3); b.fromArray(B, j * 3); d.subVectors(b, a); const L = d.length() || 1e-6, r0 = ch.ring[c][j], L1 = THREE.MathUtils.clamp(L, r0 * lo, r0 * hi);
        if (L1 === L) continue; d.multiplyScalar((L - L1) / L / 2); a.add(d); b.sub(d); a.toArray(A, j * 3); b.toArray(B, j * 3); } }
    for (const col of cols) for (let j = 1; j < N; j++) { a.fromArray(col.x, j * 3 - 3); b.fromArray(col.x, j * 3); d.subVectors(b, a); b.copy(a).addScaledVector(d, col.len[j - 1] / (d.length() || 1)); b.toArray(col.x, j * 3); } }
  cols.forEach((col, c) => { for (let q = 3; q < N * 3; q++) col.v[q] += (col.x[q] - before[c][q]) * fps; });
}
function chainOut(ch, T1, fps, dt) { if (ch.skirt) return skirtOut(ch, T1, fps, dt); chainStep(ch, chainTargets(ch, T1), fps, dt); return chainSkin(ch, T1); }

function skinnedWorld(pt) { pt.settled = null; return Float32Array.from(M.partWorld(pt)); }

// run the script; drag on or off. Calls shot(t, i) after each frame is posed and the cloth is placed.
export async function run(X, { drag = true, fps = 30, frames = null, pose, end = null, pre = null, show = null }, shot) { /* gate round 11: pose, end, pre (a part's target before the springs) and show can be passed in */
  const F = X.F, S = SCRIPT, sp = SPRING, sub = Math.round(1 / fps / sp.dt);
  if (!F.ground) F.ground = F.root.position.clone();
  const st = X.parts.map(pt => { const ch = drag && CHAIN_ON ? chainOf(X, pt) : null; return { pt, ch, d: drag && !ch && !pt.noDrag ? dragWeights(X, pt) : null }; }); /* run-jump-cloth: a part the robe lattice drives (pt.noDrag) has no per-vertex spring */
  let prev = null; const N = Math.round((end ?? S.end) * fps);
  for (let fi = 0; fi <= N; fi++) {
    const t = fi / fps; pose(F, t);
    for (const s of st) {
      let T1 = skinnedWorld(s.pt); if (pre) T1 = pre(s.pt, T1, t) || T1; let out = T1; s.T1 = T1;
      if (s.ch) { out = chainOut(s.ch, T1, fps, sp.dt); s.chainOut = out; }
      else if (s.d) { const mx = s.d.max, w0 = 2 * Math.PI * (s.d.hz || sp.hz), zeta = s.d.zeta || sp.zeta; if (!s.x) { s.x = Float32Array.from(T1); s.v = new Float32Array(T1.length); s.T0 = T1; }
        const T0 = s.T0, x = s.x, v = s.v, n = T1.length;
        for (let k = 1; k <= sub; k++) { const u = k / sub;
          for (let j = 0; j < n; j++) { const T = T0[j] + (T1[j] - T0[j]) * u, vT = (T1[j] - T0[j]) * fps;
            const a = w0 * w0 * (T - x[j]) + 2 * zeta * w0 * (vT - v[j]); v[j] += a * sp.dt; x[j] += v[j] * sp.dt;
            const o = x[j] - T; if (o > mx) x[j] = T + mx; else if (o < -mx) x[j] = T - mx; } }
        s.T0 = T1; out = new Float32Array(n); for (let j = 0; j < n; j++) { const q = (j / 3) | 0; out[j] = T1[j] + s.d.w[q] * (x[j] - T1[j]); } }
      s.pt.settled = out; }
    M.legPush(X); if (drag) pushOff(X, st); (show || M.showSettled)(X, t);
    if (!frames || frames.includes(fi)) await shot(t, fi);
  }
  for (const s of st) s.pt.settled = null;
}

// heaven round 19: one frame of run() for a live page. The caller poses the bones; step(dt) skins each part, swings the
// chains and drag springs over dt at SPRING.dt substeps, pushes the cloth off the legs and draws it (M.showLive keeps one
// geometry per part). reset() drops the springs' state, for a jump to a new place.
// robe-sprint-look-4 (his steer: "the robe bottoms' geometry won't load right"): the leg push tents a point with its neighbours' push, and the
// chains swing columns apart, so edges of the robe's mesh stretch to 8 cm past their rest length and more (238 in one sprint frame, torn
// hem triangles). relaxEdges pulls the two ends of an edge that has stretched past `slack` (a fraction of its rest length, plus `free` metres)
// back together by half the excess each, a few sweeps; it runs between leg-push passes, and the last pass is the push, so no point is pulled into a leg.
export const RELAX = { rounds: 2, sweeps: 3, slack: 1.25, free: 0.02 };
const edgesOf = pt => { if (pt.edges) return pt.edges; const I = pt.geo.index.array, seen = new Set(), out = [], R = pt.world;
  for (let k = 0; k < I.length; k += 3) for (let c = 0; c < 3; c++) { const a = I[k + c], b = I[k + (c + 1) % 3], lo = Math.min(a, b), hi = Math.max(a, b), key = lo * 65536 + hi; if (seen.has(key)) continue; seen.add(key);
    out.push(lo, hi, Math.hypot(R[lo * 3] - R[hi * 3], R[lo * 3 + 1] - R[hi * 3 + 1], R[lo * 3 + 2] - R[hi * 3 + 2])); }
  return pt.edges = Float32Array.from(out); };
function relaxEdges(pt) {
  const W = pt.settled; if (!W) return; const E = edgesOf(pt), { sweeps, slack, free } = RELAX;
  for (let sw = 0; sw < sweeps; sw++) for (let k = 0; k < E.length; k += 3) { const a = E[k] * 3, b = E[k + 1] * 3, lim = E[k + 2] * slack + free;
    const dx = W[b] - W[a], dy = W[b + 1] - W[a + 1], dz = W[b + 2] - W[a + 2], d = Math.hypot(dx, dy, dz); if (d <= lim || d < 1e-9) continue;
    const m = (d - lim) / d * 0.5; W[a] += dx * m; W[a + 1] += dy * m; W[a + 2] += dz * m; W[b] -= dx * m; W[b + 1] -= dy * m; W[b + 2] -= dz * m; } }
export function live(X, { drag = true } = {}) {
  const sp = SPRING; let st = null;
  const reset = () => { if (st) for (const s of st) s.pt.settled = null; st = X.parts.map(pt => { const ch = drag && CHAIN_ON ? chainOf(X, pt) : null; return { pt, ch, d: drag && !ch && !pt.noDrag ? dragWeights(X, pt) : null }; }); };
  reset();
  const step = dt => {
    const fps = 1 / Math.min(Math.max(dt, 1 / 240), 1 / 15), sub = Math.max(1, Math.round(1 / fps / sp.dt));
    for (const s of st) {
      s.pt.settled = null; const T1 = skinnedWorld(s.pt); let out = T1;
      if (s.ch) out = chainOut(s.ch, T1, fps, sp.dt);
      else if (s.d) { const mx = s.d.max, w0 = 2 * Math.PI * (s.d.hz || sp.hz), zeta = s.d.zeta || sp.zeta; if (!s.x) { s.x = Float32Array.from(T1); s.v = new Float32Array(T1.length); s.T0 = T1; }
        const T0 = s.T0, x = s.x, v = s.v, n = T1.length;
        for (let k = 1; k <= sub; k++) { const u = k / sub;
          for (let j = 0; j < n; j++) { const T = T0[j] + (T1[j] - T0[j]) * u, vT = (T1[j] - T0[j]) * fps;
            const a = w0 * w0 * (T - x[j]) + 2 * zeta * w0 * (vT - v[j]); v[j] += a * sp.dt; x[j] += v[j] * sp.dt;
            const o = x[j] - T; if (o > mx) x[j] = T + mx; else if (o < -mx) x[j] = T - mx; } }
        s.T0 = T1; out = new Float32Array(n); for (let j = 0; j < n; j++) { const q = (j / 3) | 0; out[j] = T1[j] + s.d.w[q] * (x[j] - T1[j]); } }
      s.pt.settled = out; }
    // robe-run-1: the backstop. The capsules hold the chain bones off the legs; the points between two bones can still cut a corner
    // into a thigh, so with SKIRT.cap the robe's own points are pushed off the legs as well (mix.js pushLegs, outward only, tented)
    if (SKIRT.cap && SKIRT_ON) M.PUSH.robe = SKIRT.skin; else delete M.PUSH.robe;
    M.legFrame(X); for (let k = 0; k < SKIRT.passes; k++) { M.legPush(X); if (SKIRT.tri) for (const s of st) if (s.pt.name === 'robe' && s.ch && s.ch.tris) triPush(X, s.ch, s.pt.settled); if (k < RELAX.rounds && RELAX.sweeps) for (const pt of X.parts) if (pt.name === 'robe') relaxEdges(pt); } M.legFrame(X, false); if (drag) pushOff(X, st); M.showLive(X);
  };
  return { step, reset };
}
