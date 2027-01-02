// Character Foundry core (Experiment 003): load a GLB character, measure it, stand it on the ground at a set height, and
// carry the shared Universal Animation Library clips (public/sect/cult/ual.glb, the library Heaven's cultivation figure
// already plays) onto a skeleton that is not the UBC rig. The page code (proving-grounds.js) and the Triangle Dojo's
// ?character= hook (public/dojo/lab.js) both use this one file, so a character is loaded one way everywhere.
//
// Needs an import map for 'three' and 'three/addons/'. Never writes to a character file; every call clones.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';

export const CHAR_BASE = '/foundry/characters/';
export const UAL_URL = '/sect/cult/ual.glb';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion();
const wq = o => o.getWorldQuaternion(Q()), wp = o => o.getWorldPosition(V());

let manifestP;
export const manifest = () => manifestP || (manifestP = fetch(CHAR_BASE + 'manifest.json').then(r => r.json()));
const loader = () => { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); return l; };

// Load one GLB. Returns the parsed glTF and what loading cost.
export async function loadGLB(url) {
  const t0 = performance.now(), buf = await (await fetch(url)).arrayBuffer(), t1 = performance.now();
  const gltf = await new Promise((res, rej) => loader().parse(buf, url.replace(/[^/]*$/, ''), res, rej));
  return { gltf, bytes: buf.byteLength, fetchMs: t1 - t0, parseMs: performance.now() - t1 };
}

// What the asset is: triangles, joints, materials, textures, clips, height. Read from the loaded scene, not the file.
export function measure(gltf) {
  const m = { triangles: 0, vertices: 0, meshes: 0, skinned: 0, joints: 0, materials: new Set(), textures: [], clips: [] };
  const seen = new Set();
  gltf.scene.traverse(o => {
    if (o.isMesh) {
      m.meshes++; const g = o.geometry;
      m.vertices += g.attributes.position.count; m.triangles += (g.index ? g.index.count : g.attributes.position.count) / 3;
      if (o.isSkinnedMesh) { m.skinned++; m.joints = Math.max(m.joints, o.skeleton.bones.length); }
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(mat => {
        m.materials.add(mat.uuid);
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) {
          const t = mat[k]; if (t && !seen.has(t.uuid)) { seen.add(t.uuid); const i = t.image; m.textures.push({ slot: k, w: i && i.width, h: i && i.height }); }
        }
      });
    }
  });
  m.materials = m.materials.size; m.clips = gltf.animations.map(a => ({ name: a.name, seconds: +a.duration.toFixed(2), tracks: a.tracks.length }));
  const box = new THREE.Box3().setFromObject(gltf.scene), s = box.getSize(V());
  m.size = { x: +s.x.toFixed(3), y: +s.y.toFixed(3), z: +s.z.toFixed(3) }; m.triangles = Math.round(m.triangles);
  return m;
}

// A fresh copy of the character, turned to face +z, scaled so its standing height is `height` metres and its feet are on y = 0. The returned
// holder carries the scale; the figure inside keeps its own bones, so animation clips still bind by bone name.
export function stand(gltf, height = 1.7, yawDeg = 0) {
  const figure = cloneSkinned(gltf.scene); figure.rotation.y = yawDeg * Math.PI / 180; figure.updateMatrixWorld(true); // yawDeg turns a model that faces another way onto +z, on our copy only
  const box = new THREE.Box3().setFromObject(figure), h = box.getSize(V()).y || 1, k = height / h;
  const holder = new THREE.Group(); holder.add(figure); holder.scale.setScalar(k); figure.position.y -= box.min.y;
  const meshes = [], bones = {}; figure.traverse(o => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = true; o.receiveShadow = true; meshes.push(o); } if (o.isBone) bones[o.name] = o; });
  return { holder, figure, meshes, bones, scale: k };
}

// ---- the shared animation adapter ----------------------------------------------------------------------------------
// Our own bone -> the library's bone (GLTFLoader drops the dots: DEF-thigh.L is DEF-thighL). Only the bones both rigs share
// are driven; twist, finger, eye and face bones stay at rest. A different character rig adds its own table here.
const MAPS = {
  'ual-tripo': (() => {
    const m = { Hip: 'DEF-hips', Waist: 'DEF-spine001', Spine01: 'DEF-spine002', Spine02: 'DEF-spine003', NeckTwist01: 'DEF-neck', Head: 'DEF-head' };
    for (const s of ['L', 'R']) Object.assign(m, { [s + '_Clavicle']: 'DEF-shoulder' + s, [s + '_Upperarm']: 'DEF-upper_arm' + s, [s + '_Forearm']: 'DEF-forearm' + s,
      [s + '_Hand']: 'DEF-hand' + s, [s + '_Thigh']: 'DEF-thigh' + s, [s + '_Calf']: 'DEF-shin' + s, [s + '_Foot']: 'DEF-foot' + s, [s + '_ToeBase']: 'DEF-toe' + s });
    // twist chains (ticket cmxemet5l): Tripo rigs carry two twist bones in each upper arm and forearm with no weight on them.
    // weightTwists() gives them the skin along the bone and bakeShared() rolls them, so a turn of the hand spreads along the
    // forearm and the shoulder's turn spreads down the upper arm, the way a real arm turns, and no one joint is wrung.
    const twists = ['L', 'R'].flatMap(s => [{ bone: s + '_Upperarm', end: s + '_Forearm', chain: [s + '_UpperarmTwist01', s + '_UpperarmTwist02'], from: 'parent' },
      { bone: s + '_Forearm', end: s + '_Hand', chain: [s + '_ForearmTwist01', s + '_ForearmTwist02'], from: 'child' }]);
    return { twists, shoulderShare: 0.7, forearmShare: 0.47, hinges: [['L_Upperarm', 'L_Forearm', 'L_Hand'], ['R_Upperarm', 'R_Forearm', 'R_Hand']], map: m, hips: 'Hip', footL: 'L_Foot', footR: 'R_Foot', toeL: 'L_ToeBase', toeR: 'R_ToeBase',
      limbs: ['L', 'R'].flatMap(s => [[s + '_Upperarm', s + '_Forearm'], [s + '_Forearm', s + '_Hand'], [s + '_Thigh', s + '_Calf'], [s + '_Calf', s + '_Foot']]) };
  })(),
};
export const adapterNames = () => Object.keys(MAPS);

let ualP;
export function loadUal() {
  return ualP || (ualP = (async () => {
    const g = await new GLTFLoader().loadAsync(UAL_URL), root = g.scene; root.updateMatrixWorld(true);
    const B = {}; root.traverse(o => { if (o.isBone) B[o.name] = o; });
    const rq = {}, rp = {}; for (const k in B) { rq[k] = wq(B[k]); rp[k] = wp(B[k]); }
    return { root, B, rq, rp, clips: Object.fromEntries(g.animations.map(a => [a.name, a])), mixer: new THREE.AnimationMixer(root) };
  })());
}

// Give each twist chain its share of the skin. A vertex weighted to `bone` is measured along the bone (0 at its head, 1 at
// `end`) and its weight is split by hat functions over the chain's levels: for a forearm the levels are the forearm itself
// (0), Twist01 (0.5) and Twist02 (1, at the wrist); for an upper arm Twist01 (0, at the shoulder, a third of the turn), Twist02 (0.5,
// two thirds) and the upper arm itself (1, at the elbow). Neighbouring levels then differ by a third or half of the turn, so the arm keeps its girth where they blend.
// The weights live on the shared geometry, so every copy of the model gets them once.
function weightTwists(fig, A) {
  if (!A.twists) return 0; let moved = 0;
  for (const m of fig.meshes) {
    if (!m.isSkinnedMesh || m.geometry.userData.twistWeighted) continue;
    const sk = m.skeleton, idx = n => sk.bones.findIndex(b => b.name === n), g = m.geometry;
    const SI = g.attributes.skinIndex, SW = g.attributes.skinWeight, P = g.attributes.position, bp = i => V().setFromMatrixPosition(sk.boneInverses[i].clone().invert());
    for (const t of A.twists) {
      const ib = idx(t.bone), ie = idx(t.end), ic = t.chain.map(idx); if (ib < 0 || ie < 0 || ic.some(i => i < 0)) continue;
      const a = bp(ib), ab = bp(ie).sub(a), L2 = ab.lengthSq(), lv = t.from === 'child' ? [ib, ic[0], ic[1]] : [ic[0], ic[1], ib];
      for (let v = 0; v < P.count; v++) {
        let k = -1; for (let j = 0; j < 4; j++) if (SI.getComponent(v, j) === ib && SW.getComponent(v, j) > 0) k = j;
        if (k < 0) continue;
        const w = SW.getComponent(v, k), x = V().fromBufferAttribute(P, v).applyMatrix4(m.bindMatrix).sub(a), s = Math.min(1, Math.max(0, x.dot(ab) / L2));
        const inf = []; for (let j = 0; j < 4; j++) if (j !== k && SW.getComponent(v, j) > 0) inf.push([SI.getComponent(v, j), SW.getComponent(v, j)]);
        const h = s < 0.5 ? [[lv[0], 1 - 2 * s], [lv[1], 2 * s]] : [[lv[1], 2 - 2 * s], [lv[2], 2 * s - 1]];
        for (const [i, f] of h) if (f > 0) inf.push([i, w * f]);
        inf.sort((p, q) => q[1] - p[1]); const top = inf.slice(0, 4), sum = top.reduce((u, p) => u + p[1], 0);
        for (let j = 0; j < 4; j++) { SI.setComponent(v, j, top[j] ? top[j][0] : 0); SW.setComponent(v, j, top[j] ? top[j][1] / sum : 0); }
        moved++;
      }
    }
    SI.needsUpdate = SW.needsUpdate = true; g.userData.twistWeighted = true;
  }
  return moved;
}

// Bake library clips onto `fig` (from stand()), for the named adapter. Each frame the library skeleton is posed, and each
// shared bone takes the world turn the library bone made from its rest (torso, head, hands, feet), limbs then aimed along the
// library's own bone direction. Returns { clips, report }; report has the per-clip foot and hip numbers the page records.
export async function bakeShared(fig, adapter, names, fps = 30) {
  const A = MAPS[adapter], U = await loadUal(); if (!A) throw new Error('no adapter ' + adapter);
  const S = fig.figure, bones = fig.bones, hs = fig.holder.scale.clone();
  fig.holder.scale.setScalar(1); fig.holder.updateMatrixWorld(true); // measure in the file's own units; call this before the holder is placed in a scene
  const order = []; S.traverse(o => { if (o.isBone) order.push(o); });
  const rest = new Map(order.map(b => [b, { q: b.quaternion.clone(), p: b.position.clone() }]));
  const mapped = order.filter(b => A.map[b.name]), restW = {}, restP = {};
  for (const b of mapped) { restW[b.name] = wq(b); restP[b.name] = wp(b); }
  const hips = bones[A.hips];
  // yaw that turns the library's forward (heel to toe) onto ours
  const fwd = (a, b) => b.clone().sub(a);
  const sf = fwd(U.rp['DEF-footL'], U.rp['DEF-toeL']).add(fwd(U.rp['DEF-footR'], U.rp['DEF-toeR'])); sf.y = 0; sf.normalize();
  const of = fwd(restP[A.footL], restP[A.toeL]).add(fwd(restP[A.footR], restP[A.toeR])); of.y = 0; of.normalize();
  const yaw = Q().setFromUnitVectors(sf, of), yawI = yaw.clone().invert();
  const minY = (...n) => Math.min(...n);
  const hipH = restP[A.hips].y - minY(restP[A.footL].y, restP[A.footR].y), srcH = U.rp['DEF-hips'].y - minY(U.rp['DEF-footL'].y, U.rp['DEF-footR'].y);
  const sc = hipH / srcH;
  const sample = (c, t) => { if (!U.act || U.act.getClip() !== c) { if (U.act) U.act.stop(); U.act = U.mixer.clipAction(c); U.act.play(); } U.mixer.setTime(t % c.duration); U.root.updateMatrixWorld(true); };
  const D = n => yaw.clone().multiply(wq(U.B[n])).multiply(U.rq[n].clone().invert()).multiply(yawI);
  const sdir = (a, b) => wp(U.B[b]).sub(wp(U.B[a])).applyQuaternion(yaw).normalize();
  // Rest alignment. The library mannequin stands in a T-pose and a Tripo body in an A-pose, so the same world turn from rest
  // lands their arms in different places. Each limb bone is first swung, at rest, from our rest direction onto the library's
  // rest direction (child after parent, so a forearm inherits its upper arm's swing), and every other mapped bone carries its
  // nearest mapped ancestor's swing (a hand rides its forearm). The clip's turn is applied on top of that, so the elbow hinge,
  // the forearm roll and the wrist keep the library's own relation and the mesh is not wrung between joints.
  const align = {};
  { const lim = new Map(A.limbs.map(x => [x[0], x[1]])), rdir = (a, b) => U.rp[b].clone().sub(U.rp[a]).applyQuaternion(yaw).normalize();
    for (const b of mapped) {
      let p = b.parent; while (p && p.isBone && !align[p.name]) p = p.parent;
      const up = p && align[p.name] ? align[p.name] : Q(), c = lim.get(b.name);
      if (!c || !restP[c]) { align[b.name] = up.clone(); continue; }
      const ours = restP[c].clone().sub(restP[b.name]).applyQuaternion(up).normalize();
      align[b.name] = Q().setFromUnitVectors(ours, rdir(A.map[b.name], A.map[c])).multiply(up);
    } }
  // Elbow hinges. An elbow only bends one way, and a forearm rolls (the wrist turns) along its length, not at the elbow. The
  // library clips put much of the hand's roll into the forearm bone itself, so a body whose forearm is skinned to one bone
  // (every Tripo rig: its twist bones carry no weight) got wrung at the elbow and the arm thinned there. Here the upper arm
  // is rolled so the forearm folds forward, the way our own elbow flexes, and the forearm takes only `share` of the hand's roll;
  // the wrist takes the rest. Shoulder, elbow and wrist still land where the library puts them, and the hand keeps its turn.
  const hinge = new Map(), share = A.forearmShare ?? 0.5, shoulderShare = A.shoulderShare ?? 1 / 3;
  for (const [up, lo, end] of A.hinges || []) {
    if (!restP[up] || !restP[lo] || !restP[end]) continue;
    const u = restP[lo].clone().sub(restP[up]).normalize(), f = of.clone().sub(u.clone().multiplyScalar(of.dot(u))).normalize();
    const iU = restW[up].clone().invert(), aL = u.clone().applyQuaternion(iU), bL = f.applyQuaternion(iU);
    const qSrc = Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(aL, bL, aL.clone().cross(bL)));
    const endLocal = bones[end].position.clone().normalize();
    hinge.set(up, { lo, end, qSrcI: qSrc.invert() }); hinge.set(lo, { up, end, endLocal });
  }
  const smooth = (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const twistAbout = (q, ax) => { let a = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); if (a > Math.PI) a -= 2 * Math.PI; if (a < -Math.PI) a += 2 * Math.PI; return a; };
  const setW = (b, want) => { b.quaternion.copy(wq(b.parent).invert().multiply(want)); b.updateMatrixWorld(true); };
  weightTwists(fig, A);
  // twist chains: each level rolls about its own bone, by the turn of `bone` against its parent (upper arm, from='parent':
  // Twist01 keeps a third of it, Twist02 two thirds, so the shoulder turns a little and the steps stay small) or of `end` against `bone` (forearm, from='child': each takes half the hand's)
  const tw = (A.twists || []).filter(t => bones[t.bone] && bones[t.end] && t.chain.every(n => bones[n])).map(t => ({ ...t,
    axis: bones[t.end].position.clone().normalize(), ax: t.chain.map(n => (bones[n].children.find(c => c.isBone) || bones[t.end]).position.clone().normalize()) }));
  const twB = tw.flatMap(t => t.chain.map(n => bones[n]));
  const rollOf = (b, ax) => twistAbout(b.quaternion.clone().multiply(rest.get(b).q.clone().invert()), ax);
  const clips = [], report = {};
  for (const name of names) {
    const src = U.clips[name]; if (!src) continue;
    const n = Math.max(2, Math.ceil(src.duration * fps)), times = new Float32Array(n + 1), qs = {}, hp = [];
    mapped.forEach(b => qs[b.name] = []); twB.forEach(b => qs[b.name] = []);
    let lowToe = Infinity, lowFoot = Infinity, hipLo = Infinity, hipHi = -Infinity;
    for (let i = 0; i <= n; i++) {
      times[i] = i * src.duration / n; sample(src, times[i]);
      for (const b of order) { const r = rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); } S.updateMatrixWorld(true);
      const d = wp(U.B['DEF-hips']).sub(U.rp['DEF-hips']).applyQuaternion(yaw).multiplyScalar(sc);
      hips.position.copy(hips.parent.worldToLocal(restP[A.hips].clone().add(d))); S.updateMatrixWorld(true);
      for (const b of order) {
        const s = A.map[b.name]; if (!s) continue;
        const h = hinge.get(b.name);
        if (h && h.up) { // forearm: fold at the elbow only, then take a share of the hand's roll
          b.quaternion.copy(rest.get(b).q); b.updateMatrixWorld(true);
          const c = bones[h.end], cur = wp(c).sub(wp(b)).normalize(), tgt = sdir(A.map[b.name], A.map[h.end]);
          const F0 = Q().setFromUnitVectors(cur, tgt).multiply(wq(b)), H = D(A.map[h.end]).multiply(align[h.end]).multiply(restW[h.end]);
          const rel = F0.clone().invert().multiply(H).multiply(rest.get(c).q.clone().invert());
          setW(b, F0.multiply(Q().setFromAxisAngle(h.endLocal, share * twistAbout(rel, h.endLocal)))); continue;
        }
        setW(b, D(s).multiply(align[b.name]).multiply(restW[b.name]));
        const lim = A.limbs.find(x => x[0] === b.name);
        if (h && lim) { // upper arm: aim it, then roll it so the forearm folds forward
          const c = bones[lim[1]], cur = wp(c).sub(wp(b)).normalize(), u = sdir(A.map[b.name], A.map[lim[1]]);
          const Wf = Q().setFromUnitVectors(cur, u).multiply(wq(b)), l = sdir(A.map[lim[1]], A.map[h.end]);
          const bend = u.angleTo(l), n = l.clone().sub(u.clone().multiplyScalar(l.dot(u)));
          // a near-straight arm has no fold to read its roll from, so the shoulder takes `shoulderShare` of the hand's roll and the
          // forearm and wrist split the rest (a straight arm turned at the shoulder looks the same as one turned along the forearm;
          // spreading the turn over three joints keeps any one of them from being wrung)
          const lo = bones[lim[1]], H = D(A.map[h.end]).multiply(align[h.end]).multiply(restW[h.end]), qf = rest.get(lo).q, qh = rest.get(bones[h.end]).q, eL = bones[h.end].position.clone().normalize();
          const wristTwist = W => { const F = W.clone().multiply(qf); F.premultiply(Q().setFromUnitVectors(eL.clone().applyQuaternion(F).normalize(), l)); return twistAbout(F.invert().multiply(H).multiply(qh.clone().invert()), eL); };
          Wf.premultiply(Q().setFromAxisAngle(u, shoulderShare * wristTwist(Wf)));
          if (n.lengthSq() > 1e-8) { n.normalize(); const Wh = Q().setFromRotationMatrix(new THREE.Matrix4().makeBasis(u, n, u.clone().cross(n))).multiply(h.qSrcI);
            Wf.slerp(Wh, smooth(bend, 0.14, 0.44)); }
          setW(b, Wf); continue;
        }
        if (lim) { const c = bones[lim[1]], cur = wp(c).sub(wp(b)).normalize(), tgt = sdir(A.map[lim[0]], A.map[lim[1]]); setW(b, Q().setFromUnitVectors(cur, tgt).multiply(wq(b))); }
      }
      S.updateMatrixWorld(true);
      for (const t of tw) {
        const r = t.from === 'parent' ? twistAbout(rest.get(bones[t.bone]).q.clone().invert().multiply(bones[t.bone].quaternion), t.axis) : rollOf(bones[t.end], t.axis);
        const [b1, b2] = t.chain.map(n => bones[n]), a1 = t.from === 'parent' ? -2 * r / 3 : r / 2, a2 = t.from === 'parent' ? r / 3 : r / 2;
        b1.quaternion.copy(rest.get(b1).q).multiply(Q().setFromAxisAngle(t.ax[0], a1)); b2.quaternion.copy(rest.get(b2).q).multiply(Q().setFromAxisAngle(t.ax[1], a2));
      }
      S.updateMatrixWorld(true);
      for (const b of mapped) qs[b.name].push(...b.quaternion.toArray());
      for (const b of twB) qs[b.name].push(...b.quaternion.toArray());
      hp.push(...hips.position.toArray());
      lowToe = Math.min(lowToe, wp(bones[A.toeL]).y, wp(bones[A.toeR]).y); lowFoot = Math.min(lowFoot, wp(bones[A.footL]).y, wp(bones[A.footR]).y);
      const hy = wp(hips).y; hipLo = Math.min(hipLo, hy); hipHi = Math.max(hipHi, hy);
    }
    const tracks = mapped.concat(twB).map(b => new THREE.QuaternionKeyframeTrack(b.name + '.quaternion', times, qs[b.name]));
    tracks.push(new THREE.VectorKeyframeTrack(hips.name + '.position', times, hp));
    clips.push(new THREE.AnimationClip(name, src.duration, tracks));
    report[name] = { seconds: +src.duration.toFixed(2), frames: n + 1, lowestToe_m: +(lowToe * fig.scale).toFixed(3), lowestFoot_m: +(lowFoot * fig.scale).toFixed(3), hipTravel_m: +((hipHi - hipLo) * fig.scale).toFixed(3) };
  }
  for (const b of order) { const r = rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); }
  fig.holder.scale.copy(hs); fig.holder.updateMatrixWorld(true);
  return { clips, report, mapped: mapped.map(b => b.name) };
}

// The one call the Triangle Dojo makes: the named character, stood at `height`, with a Walk and an Idle clip (its own, or
// carried from the library when its adapter says so). Resolves { holder, mixer, walk, idle, notes, bank } or throws.
// bank (sect/cult/clipbank.js, 2026-12-13) plays any of the library's 46 clips on it by name, baked the first time each is
// asked for; null for a character with no adapter.
export async function loadPortable(key, height = 1.55) {
  const man = (await manifest()).characters.find(c => c.key === key); if (!man) throw new Error('no character ' + key);
  const { gltf } = await loadGLB(CHAR_BASE + man.file), fig = stand(gltf, height, man.yaw || 0);
  const mixer = new THREE.AnimationMixer(fig.figure);
  let bank = null; // made before anything plays, so it reads the rest pose
  if (man.adapter && fig.meshes.some(m => m.isSkinnedMesh)) bank = (await import('../sect/cult/clipbank.js')).foundryBank(fig, man.adapter, { key: man.file, mixer });
  const clips = Object.fromEntries(gltf.animations.map(a => [a.name, a])), notes = [];
  if (man.adapter && fig.meshes.some(m => m.isSkinnedMesh)) {
    const b = await bakeShared(fig, man.adapter, ['Walk_Loop', 'Idle_Loop']); b.clips.forEach(c => clips[c.name] = c); if (bank) bank.adopt(b.clips); notes.push('Walk and Idle carried from the shared library');
  }
  const pick = re => Object.values(clips).find(c => re.test(c.name));
  const walk = pick(/^walk/i), idle = pick(/^idle/i);
  if (!walk) notes.push('no walk clip: the figure glides');
  if (bank) notes.push('every library clip on request (clip bank)');
  return { ...fig, mixer, walk, idle, notes, bank };
}
