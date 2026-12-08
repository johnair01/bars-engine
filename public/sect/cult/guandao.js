// The guandao in the player's hands (weapons-cult-1; Wendell's A on wp-cult-hands-look-7, 2026-11-29: "Yes, the edge is right").
// The weapon rides on the figure's back while she walks; J chops, K thrusts, L sweeps. Each strike plays one baked clip from the
// hold rounds (guandao-clips.json = clips/guandao-clips-v7.json: every bone's local turn, the prop's matrix and, for the lunges,
// the hips per frame, 48 frames at 24 fps), then she settles back to the idle and the weapon goes back over her shoulder.
// No strike is posed by code here: the clips are the ones the swing checks passed (limbs clear the body, reach under 0.98).
// The blade's roll about the shaft is the measured one: the cutting edge is the long curved -x rim of the file (his ruling 2026-12-08; edgecheck.py with EDGE_SIDE=-1), and roll 54
// turns it to face the strike (chop 0.96, thrust 0.90 worst frame). Look 6 used the tip as the edge and was upside down.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as FG from './figure.js';
import { MIX } from './cultwalk.js';

// every number a later round may tune. s: metres tall; ax: the shaft's axis in file units [x, z]; roll: degrees about the shaft
// (54 = the curved -x rim to the strike); back: how far behind the chest bone the shaft rides, and its lean over the right shoulder
export const GUANDAO = {
  file: 'guandao.glb', clips: 'guandao-clips.json', grip: 'guandao-grip.json', s: 1.5, ax: [0.029, 0], roll: 54, edge: { x: -1, z: 0 },
  keys: { j: 'chop', k: 'thrust', l: 'sweep' }, order: ['chop', 'thrust', 'sweep'],
  blendIn: 0.2, blendOut: 0.3, rate: 1,
  back: { off: 0.16, mid: 0.72, lean: 0.22, up: 0.95 },
};

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = b => b.getWorldPosition(V());
const ease = x => x * x * (3 - 2 * x);

// the prop as the hold page builds it: an outer group (the matrix the clips carry) and a pivot that turns the head about the shaft
export async function buildProp(base) {
  const gl = await new GLTFLoader().loadAsync(new URL(GUANDAO.file, base).href);
  const prop = new THREE.Group(), pivot = new THREE.Group(); prop.add(pivot); prop.name = 'guandao';
  gl.scene.traverse(o => { if (o.isMesh) { const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: o.material.map || null });
    if (mat.map) mat.map.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(o.geometry, mat); m.castShadow = true; m.frustumCulled = false; pivot.add(m); } });
  const { s, ax } = GUANDAO; pivot.scale.setScalar(s);
  const roll = deg => { const a = deg * Math.PI / 180, x0 = -ax[0] * s, z0 = -ax[1] * s; pivot.rotation.y = a;
    pivot.position.set(x0 * Math.cos(a) + z0 * Math.sin(a), 0, -x0 * Math.sin(a) + z0 * Math.cos(a)); pivot.updateMatrix(); };
  roll(GUANDAO.roll);
  // the cutting edge's direction in the prop's own frame at this roll (hold7.html edgeAt, before the prop's matrix)
  const a = GUANDAO.roll * Math.PI / 180, e = GUANDAO.edge;
  const edgeLocal = V(e.x * Math.cos(a) + e.z * Math.sin(a), 0, -e.x * Math.sin(a) + e.z * Math.cos(a)).normalize();
  prop.matrixAutoUpdate = false;
  return { prop, roll, edgeLocal };
}

// walker: cultWalker's api (X, CR, live, hold). parent: the group the figure lives in (heaven's scene at the origin).
export async function guandao(walker, base = import.meta.url) {
  const X = walker.X, F = X.F, k = F.stature / 1.75, { f, l } = F.fr, up = V(0, 1, 0);
  const [{ prop, edgeLocal }, CL, GRIP] = await Promise.all([buildProp(base), fetch(new URL(GUANDAO.clips, base)).then(r => r.json()),
    fetch(new URL(GUANDAO.grip, base)).then(r => r.ok ? r.json() : null).catch(() => null)]);
  // the clips were fitted on the female body. Another body (the male: longer arms, wider shoulders) holds the same clip pose with
  // its wrists 5 to 7 cm off the shaft, so GRIP carries where the clip's two wrists sit in the prop's own frame (gR, gL, metres); on
  // such a body the prop is shifted until its right wrist sits there and the left arm is solved onto its own grip point (ikArm)
  const refit = MIX.gender !== 'f' && !!GRIP;
  X.scene.add(prop);
  const names = GUANDAO.order.filter(n => CL[n]);

  // ---- bake, once: the hold page's stand (root unturned, feet on y = 0), each frame's bones, and the prop relative to the right wrist.
  // Riding the wrist keeps the weapon in her right hand on either body; on the body the clips were baked on, it is the clip's own matrix.
  const save = { q: Object.fromEntries(Object.entries(F.bones).map(([n, b]) => [n, b.quaternion.clone()])), hip: F.bones.hips.position.clone(),
    rq: F.root.quaternion.clone(), rp: F.root.position.clone() };
  F.root.quaternion.identity(); FG.pose(F, 'stand'); const rootY = F.root.position.y, hips0 = F.bones.hips.position.clone();
  const Mi = new THREE.Matrix4(), Pm = new THREE.Matrix4();
  const bake = {}, grip = {}, PmI = new THREE.Matrix4();
  for (const n of names) {
    bake[n] = CL[n].frames.map(fr => {
      for (const b in fr.bones) if (F.bones[b]) F.bones[b].quaternion.fromArray(fr.bones[b]);
      F.bones.hips.position.copy(fr.hips ? V().fromArray(fr.hips) : hips0); F.root.updateMatrixWorld(true);
      Pm.fromArray(fr.prop); const rel = Mi.copy(F.bones.wristR.matrixWorld).invert().multiply(Pm).clone();
      const q = {}; for (const b in fr.bones) if (F.bones[b]) q[b] = new THREE.Quaternion().fromArray(fr.bones[b]);
      PmI.copy(Pm).invert(); const gR = wp(F.bones.wristR).applyMatrix4(PmI).toArray(), gL = wp(F.bones.wristL).applyMatrix4(PmI).toArray();
      (grip[n] ||= []).push({ gR, gL });
      return { q, hip: F.bones.hips.position.clone(), rel };
    });
  }
  // the carry: the shaft across her back, blade up behind the right shoulder, the edge turned away from her (backward)
  FG.pose(F, 'stand'); F.root.updateMatrixWorld(true);
  const B = GUANDAO.back, chest = wp(F.bones.spine03), back = f.clone().negate();
  const dir = up.clone().multiplyScalar(B.up).addScaledVector(l, -B.lean).normalize();
  const E = back.clone().addScaledVector(dir, -back.dot(dir)).normalize(), N = V().crossVectors(E, dir);
  const n0 = V().crossVectors(edgeLocal, up);
  const Rw = new THREE.Matrix4().makeBasis(E, dir, N), Rl = new THREE.Matrix4().makeBasis(edgeLocal, up, n0).transpose();
  const carryW = Rw.multiply(Rl); carryW.setPosition(chest.addScaledVector(back, B.off * k).addScaledVector(dir, -B.mid * GUANDAO.s));
  const carryRel = Mi.copy(F.bones.spine03.matrixWorld).invert().multiply(carryW).clone();
  // put the figure back as the walker left it
  for (const n in save.q) F.bones[n].quaternion.copy(save.q[n]); F.bones.hips.position.copy(save.hip);
  F.root.quaternion.copy(save.rq); F.root.position.copy(save.rp); F.root.updateMatrixWorld(true); F.mesh.skeleton.update();

  const pA = V(), pB = V(), qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), sA = V(), sB = V(), M2 = new THREE.Matrix4();
  const mixMat = (a, b, t, out) => { a.decompose(pA, qA, sA); b.decompose(pB, qB, sB); return out.compose(pA.lerp(pB, t), qA.slerp(qB, t), sA.lerp(sB, t)); };
  const carryNow = out => out.multiplyMatrices(F.bones.spine03.matrixWorld, carryRel);
  const handNow = (rel, out) => out.multiplyMatrices(F.bones.wristR.matrixWorld, rel);
  const setProp = m => { prop.matrix.copy(m); prop.matrixWorldNeedsUpdate = true; prop.updateMatrixWorld(true); };
  const poseTo = (q, hip) => { for (const b in q) F.bones[b].quaternion.copy(q[b]); F.bones.hips.position.copy(hip); F.root.updateMatrixWorld(true); };
  const blendPose = (A, Bp, t) => { for (const b in Bp.q) F.bones[b].quaternion.copy(A.q[b] || F.bones[b].quaternion).slerp(Bp.q[b], t); F.bones.hips.position.copy(A.hip).lerp(Bp.hip, t); F.root.updateMatrixWorld(true); };
  const snap = () => ({ q: Object.fromEntries(Object.entries(F.bones).map(([n, b]) => [n, b.quaternion.clone()])), hip: F.bones.hips.position.clone(), y: F.root.position.y });
  // one frame of a strike at clip time ct (seconds): neighbouring frames slerped
  const at = (n, ct) => { const fr = bake[n], fps = CL[n].fps, x = Math.min(ct * fps, fr.length - 1e-4), i = Math.floor(x), j = (i + 1) % fr.length, u = x - i;
    // a plain lerp of the four numbers, not slerp: some baked turns are not unit length (the hold page's wrists), and slerp would
    // normalise them, which moves the hand off the grip the clip was checked with
    const a = fr[i], b = fr[j], q = {}; for (const bn in b.q) { const A = a.q[bn], Bq = b.q[bn], sg = A.dot(Bq) < 0 ? -1 : 1;
      q[bn] = new THREE.Quaternion(A.x + (sg * Bq.x - A.x) * u, A.y + (sg * Bq.y - A.y) * u, A.z + (sg * Bq.z - A.z) * u, A.w + (sg * Bq.w - A.w) * u); }
    // the prop's place on the wrist, lerped number by number: the baked wrist turns are not all unit length, so the matrices carry a
    // little shear that a decompose and compose would drop (it moved the blade by up to 5 cm)
    const rel = new THREE.Matrix4(); for (let e = 0; e < 16; e++) rel.elements[e] = a.rel.elements[e] + (b.rel.elements[e] - a.rel.elements[e]) * u;
    let g = null; if (refit && GRIP[n]) { const ga = GRIP[n][i], gb = GRIP[n][j], mix = (x, y) => V().fromArray(x).lerp(V().fromArray(y), u); g = { gR: mix(ga.gR, gb.gR), gL: mix(ga.gL, gb.gL) }; }
    return { q, hip: a.hip.clone().lerp(b.hip, u), rel, g }; };
  // two-bone arm solve: the wrist goes to T (by weight w), the elbow stays on the side the clip put it. s is 'L' or 'R'
  const ikArm = (s, T, w = 1) => {
    const sh = wp(F.bones['shoulder' + s]), el = wp(F.bones['elbow' + s]), wr = wp(F.bones['wrist' + s]), a = el.distanceTo(sh), b = wr.distanceTo(el);
    const tg = wr.clone().lerp(T, w), dir = tg.clone().sub(sh), d = Math.min(dir.length(), (a + b) * 0.995); dir.normalize();
    const x = (a * a + d * d - b * b) / (2 * d), h = Math.sqrt(Math.max(0, a * a - x * x)), pole = el.clone().sub(sh); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const E = sh.clone().addScaledVector(dir, x).addScaledVector(pole, h);
    FG.aim(F, 'shoulder' + s, 'elbow' + s, E.sub(sh)); FG.aim(F, 'elbow' + s, 'wrist' + s, tg.sub(wp(F.bones['elbow' + s])));
  };
  // the held prop for one frame: on a body the clips were not fitted on, shift it so the right wrist sits at its grip point, then
  // bring the left wrist to its own (weight w eases the left arm in and out of the strike)
  const holdFit = (A, M, w = 1) => {
    if (!A.g) return M;
    const wR = wp(F.bones.wristR), at0 = A.g.gR.clone().applyMatrix4(M); M.elements[12] += wR.x - at0.x; M.elements[13] += wR.y - at0.y; M.elements[14] += wR.z - at0.z;
    ikArm('L', A.g.gL.clone().applyMatrix4(M), w); return M; };

  let S = null; // the strike under way: { name, t, from, ground, dur }
  const idle = () => { const P = walker.CR.poseOf('Idle_Loop', 0); return { q: P.q, hip: P.hip }; };
  function strike(name) {
    if (S || !bake[name] || walker.st.air) return false;
    const from = snap(); walker.hold = true;
    S = { name, t: 0, from, dur: CL[name].frames.length / CL[name].fps / GUANDAO.rate, ground: F.root.position.y - (walker.standY?.() ?? 0) };
    poseTo(from.q, from.hip); return true;
  }
  function update(dt) {
    if (!S) { F.root.updateMatrixWorld(true); setProp(carryNow(M2)); return; } // walking: the weapon rides her back
    S.t += dt; const { blendIn, blendOut } = GUANDAO, t1 = blendIn, t2 = blendIn + S.dur, t3 = t2 + blendOut;
    const yStrike = S.ground + rootY;
    if (S.t < t1) { // into the guard: from wherever she stood to the clip's first frame; the weapon comes off her back into her hands
      const u = ease(S.t / t1), A = at(S.name, 0);
      poseTo(S.from.q, S.from.hip); F.root.position.y = S.from.y; F.root.updateMatrixWorld(true); const c = carryNow(new THREE.Matrix4());
      blendPose(S.from, A, u); F.root.position.y = S.from.y + (yStrike - S.from.y) * u; F.root.updateMatrixWorld(true);
      setProp(mixMat(c, holdFit(A, handNow(A.rel, new THREE.Matrix4()), u), u, M2));
    } else if (S.t < t2) { // the strike: the clip itself
      const A = at(S.name, (S.t - t1) * GUANDAO.rate); poseTo(A.q, A.hip); F.root.position.y = yStrike; F.root.updateMatrixWorld(true); setProp(holdFit(A, handNow(A.rel, M2)));
    } else { // back to the idle, the weapon back over her shoulder
      const u = ease(Math.min(1, (S.t - t2) / blendOut)), A = at(S.name, S.dur * GUANDAO.rate - 1e-3), I = idle(), yIdle = S.ground + (walker.standY?.() ?? rootY);
      poseTo(I.q, I.hip); F.root.position.y = yIdle; F.root.updateMatrixWorld(true); const c = carryNow(new THREE.Matrix4());
      blendPose(A, I, u); F.root.position.y = yStrike + (yIdle - yStrike) * u; F.root.updateMatrixWorld(true);
      setProp(mixMat(holdFit(A, handNow(A.rel, new THREE.Matrix4()), 1 - u), c, u, M2));
      if (S.t >= t3) { S = null; walker.hold = false; }
    }
    F.mesh.skeleton.update(); walker.live.step(dt);
  }
  // the edge's direction in the world now (for checks): the measured rim's outward normal through the prop's matrix
  const edgeWorld = () => edgeLocal.clone().transformDirection(prop.matrixWorld);
  let next = 0; const cycle = () => strike(names[next++ % names.length]);
  return { prop, grip, strike, cycle, update, busy: () => !!S, state: () => S && { name: S.name, t: S.t }, edgeWorld, names, bake };
}
