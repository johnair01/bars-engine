// Booca clip decode and retarget onto the 78-bone Commons Village rig.
//
// Booca All Sports (https://github.com/marcohildebrandmh-ops/booca-all-sports): code Apache 2.0;
// motions, muscle data and figure CC BY 4.0. Credit: "Motions and muscle data: Booca All Sports,
// booca.org, CC BY 4.0". See booca/LICENSE, booca/LICENSE-DATA and booca/NOTICE.
//
// A Booca clip (app/a/clips/<key>.bin) holds, per frame:
//   uint32 header bytes, JSON header {n, fps, frei, fest, ding, phasen, kreis, kontakt}
//   Int16 quaternions (x, y, z, w) for the `frei` bones, every frame   (normalised on read)
//   Int16 quaternions (x, y, z, w) for the `fest` bones, once
//   pad to 4 bytes, then Float32 x, y, z root (m_Hips) position, every frame
//   per `ding` (equipment) its position and rotation, every frame
// Bone indices are indices into the figure's skeleton (muskel.glb, 66 bones).
//
// Retarget (what turns Booca angles into motion on the Commons rig):
//   1. Both rigs are read at rest. Booca stands in a T-pose, the Commons Tripo rig in an
//      A-pose, and their rest bone rotations differ, so raw local angles cannot be copied.
//   2. Every mapped target bone gets a rest swing `align` that turns its rest bone direction
//      onto the source bone's rest direction (parent first, so children inherit it).
//   3. Each frame, the source bone's world rotation change from rest (its "delta") is applied
//      on top:  W_target = delta_src * align * restW_target.  The target local rotation is
//      then W_target relative to the target parent's actual world rotation.
//   4. Root translation: the source hips offset from rest, yawed into the target's frame and
//      scaled by the hip-height ratio, is added to the target's rest hip position. The clip
//      is then shifted vertically so its lowest foot touches the ground at the rest contact
//      height. Amplitude ("size") scales source local rotations about rest and the root
//      offset about the rest hip position.
//   5. Target bones with no source counterpart stay at rest (see bone-map.json / BONE-MAP.md).
import * as THREE from 'three';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const wq = o => o.getWorldQuaternion(Q());
const wp = o => o.getWorldPosition(V());
const FOOT_SRC = ['m_LeftFoot', 'm_RightFoot', 'm_LeftToeBase', 'm_RightToeBase'];
const FOOT_TGT = ['L_Foot', 'R_Foot', 'L_ToeBase', 'R_ToeBase'];

/** Decode one Booca clip .bin. */
export function decodeClip(buffer) {
  const dv = new DataView(buffer);
  const hl = dv.getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, hl)));
  const o0 = 4 + hl, F = h.frei.length, T_ = h.fest.length, n = h.n;
  const at = (o, size) => o + ((size - (o % size)) % size); // aligned like Booca's own reader
  const o1 = at(o0, 2), fr = new Int16Array(buffer, o1, n * F * 4), o2 = o1 + n * F * 8;
  const fe = new Int16Array(buffer, o2, T_ * 4), o3 = at(o2 + T_ * 8, 4);
  const ro = new Float32Array(buffer, o3, n * 3);
  return { n, fps: h.fps, frei: h.frei, fest: h.fest, fr, fe, ro, phasen: h.phasen || [], kreis: h.kreis || null, ding: h.ding || [] };
}

/** Bones, parents, rest pose of a loaded skeleton (world space, root at rest). */
export function rigInfo(root) {
  root.updateMatrixWorld(true);
  const byName = {}, order = [], rest = new Map();
  root.traverse(o => { if (o.isBone) { byName[o.name] = o; order.push(o); } });
  for (const b of order) rest.set(b, { q: b.quaternion.clone(), p: b.position.clone(), wq: wq(b), wp: wp(b) });
  return { root, byName, order, rest, skeleton: null };
}

function skeletonOf(info) {
  if (info.skeleton) return info.skeleton;
  let sk = null;
  info.root.traverse(o => { if (!sk && o.isSkinnedMesh) sk = o.skeleton; });
  info.skeleton = sk;
  return sk;
}

function forward(info, footA, toeA, footB, toeB) {
  const d = info.rest.get(info.byName[toeA]).wp.clone().sub(info.rest.get(info.byName[footA]).wp)
    .add(info.rest.get(info.byName[toeB]).wp.clone().sub(info.rest.get(info.byName[footB]).wp));
  d.y = 0; return d.normalize();
}

function hipHeight(info, hips, footA, footB) {
  return info.rest.get(info.byName[hips]).wp.y - Math.min(info.rest.get(info.byName[footA]).wp.y, info.rest.get(info.byName[footB]).wp.y);
}

/**
 * Prepare the map from the Booca rig (sourceRoot, at rest) to a Commons rig (targetRoot, at rest).
 * map: { sourceBoneName: targetBoneName }, hipsSrc, hipsTgt. Returns the rig used by bakeTarget.
 */
export function createRetargeter(targetRoot, sourceRoot, map, hipsSrc, hipsTgt) {
  const T = rigInfo(targetRoot), S = rigInfo(sourceRoot);
  const mapOfTarget = new Map(Object.entries(map).map(([s, t]) => [t, s]));
  const mapped = T.order.filter(b => mapOfTarget.has(b.name));
  const yaw = Q().setFromUnitVectors(forward(S, 'm_LeftFoot', 'm_LeftToeBase', 'm_RightFoot', 'm_RightToeBase'),
    forward(T, 'L_Foot', 'L_ToeBase', 'R_Foot', 'R_ToeBase'));
  const yawI = yaw.clone().invert();
  const sc = hipHeight(T, hipsTgt, 'L_Foot', 'R_Foot') / hipHeight(S, hipsSrc, 'm_LeftFoot', 'm_RightFoot');
  const align = new Map();
  for (const b of mapped) {
    let p = b.parent; while (p && p.isBone && !align.has(p.name)) p = p.parent;
    const up = p && align.has(p.name) ? align.get(p.name) : null;
    if (b.name === hipsTgt || !up) { align.set(b.name, Q()); continue; }
    const kids = mapped.filter(c => c.parent === b);
    if (!kids.length) { align.set(b.name, up.clone()); continue; }
    const k = kids[0], s = mapOfTarget.get(b.name), sk = mapOfTarget.get(k.name);
    const ours = T.rest.get(k).wp.clone().sub(T.rest.get(b).wp).normalize().applyQuaternion(up);
    const theirs = S.rest.get(S.byName[sk]).wp.clone().sub(S.rest.get(S.byName[s]).wp).normalize().applyQuaternion(yaw);
    align.set(b.name, Q().setFromUnitVectors(ours, theirs).multiply(up));
  }
  const restFootY = Math.min(...FOOT_TGT.map(n => T.rest.get(T.byName[n]).wp.y));
  return { T, S, mapOfTarget, mapped, align, yaw, yawI, sc, hipsSrc, hipsTgt, restFootY };
}

function quatFromInt16(arr, o, out) {
  return out.set(arr[o], arr[o + 1], arr[o + 2], arr[o + 3]).normalize();
}

/**
 * Bake a Booca clip onto the Commons rig as a THREE.AnimationClip.
 * size: motion amplitude, 1 = as authored; rotations and root travel are scaled about rest.
 */
export function bakeTarget(rig, clip, size = 1) {
  const { T, S, mapOfTarget, mapped, align, yaw, yawI, sc, hipsSrc, hipsTgt } = rig;
  const srcBones = skeletonOf(S).bones, n = clip.n, F = clip.frei.length, Tn = clip.fest.length;
  const tHips = T.byName[hipsTgt], sHips = S.byName[hipsSrc];
  for (const b of T.order) { const r = T.rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); }
  T.root.updateMatrixWorld(true);

  const srcLocal = new Map(), srcWorld = new Map();
  const qi = Q(), delta = Q(), X = Q();
  const invParent = new Map();
  for (const b of T.order) if (b.parent) invParent.set(b, b.parent.matrixWorld.clone().invert());

  const tracks = new Map(mapped.map(b => [b.name, new Float32Array(n * 4)]));
  const hipWorld = new Float32Array(n * 3);
  const restHipSrc = S.rest.get(sHips).wp, restHipTgt = T.rest.get(tHips).wp;
  let minFoot = Infinity;
  const srcW = name => srcWorld.get(name) || qi;
  // source hierarchy order (parents first) and rest world rotation per source bone
  const sOrder = S.order, sRestWI = new Map(sOrder.map(b => [b.name, S.rest.get(b).wq.clone().invert()]));

  for (let i = 0; i < n; i++) {
    // ---- source pose at frame i, amplitude-scaled about rest ----
    for (const sb of S.order) srcLocal.set(sb.name, qi);
    for (let j = 0; j < F; j++) {
      const bone = srcBones[clip.frei[j]], o = (i * F + j) * 4;
      srcLocal.set(bone.name, quatFromInt16(clip.fr, o, Q()).slerp(qi, 1 - size));
    }
    for (let j = 0; j < Tn; j++) {
      const bone = srcBones[clip.fest[j]];
      srcLocal.set(bone.name, quatFromInt16(clip.fe, j * 4, Q()).slerp(qi, 1 - size));
    }
    for (const sb of S.order) {
      const par = sb.parent && sb.parent.isBone ? srcW(sb.parent.name) : qi;
      srcWorld.set(sb.name, par.clone().multiply(srcLocal.get(sb.name)));
    }
    // ---- target at rest, then posed top-down ----
    for (const b of T.order) { const r = T.rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); }
    const ro = V(clip.ro[i * 3], clip.ro[i * 3 + 1], clip.ro[i * 3 + 2]);
    const roam = size === 1 ? ro : restHipSrc.clone().add(ro.sub(restHipSrc).multiplyScalar(size));
    const hipW = restHipTgt.clone().add(roam.sub(restHipSrc).applyQuaternion(yaw).multiplyScalar(sc));
    hipWorld.set([hipW.x, hipW.y, hipW.z], i * 3);
    tHips.position.copy(hipW.applyMatrix4(invParent.get(tHips)));
    tHips.updateMatrixWorld(true);
    for (const b of mapped) {
      const sName = mapOfTarget.get(b.name);
      X.copy(srcW(sName)).multiply(sRestWI.get(sName));            // source world change from rest
      delta.copy(yaw).multiply(X).multiply(yawI);                   // into the target's facing
      const W = delta.clone().multiply(align.get(b.name)).multiply(T.rest.get(b).wq);
      b.quaternion.copy(wq(b.parent).invert().multiply(W));
      b.updateMatrixWorld(true);
      tracks.get(b.name).set(b.quaternion.toArray(), i * 4);
    }
    for (const fn of FOOT_TGT) minFoot = Math.min(minFoot, wp(T.byName[fn]).y);
  }

  // ground the clip: shift every frame vertically so its lowest foot meets the rest contact height
  const shift = rig.restFootY - minFoot;
  const hipLocal = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const p = V(hipWorld[i * 3], hipWorld[i * 3 + 1] + shift, hipWorld[i * 3 + 2]).applyMatrix4(invParent.get(tHips));
    hipLocal.set([p.x, p.y, p.z], i * 3);
  }
  // restore the rest pose on the scene bones; the mixer poses them from here on
  for (const b of T.order) { const r = T.rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); }
  T.root.updateMatrixWorld(true);

  const times = Float32Array.from({ length: n }, (_, i) => i / clip.fps);
  const out = [...tracks].map(([name, arr]) => new THREE.QuaternionKeyframeTrack(name + '.quaternion', times, arr));
  out.push(new THREE.VectorKeyframeTrack(hipsTgt + '.position', times, hipLocal));
  return new THREE.AnimationClip('booca', n / clip.fps, out);
}

/** Bake a Booca clip for Booca's own 66-bone figure (raw angles, same tuning). */
export function bakeSource(S, clip, size = 1) {
  const srcBones = skeletonOf(S).bones, n = clip.n, F = clip.frei.length, Tn = clip.fest.length;
  const hip = S.byName.m_Hips, hipParentInv = hip.parent.matrixWorld.clone().invert();
  const restHip = S.rest.get(hip).wp, restFootY = Math.min(...FOOT_SRC.map(n => S.rest.get(S.byName[n]).wp.y));
  const tracks = new Map(clip.frei.map(j => [srcBones[j].name, new Float32Array(n * 4)]));
  const hipLocal = new Float32Array(n * 3);
  const qi = Q(), q = Q();
  let minFoot = Infinity;
  for (const b of S.order) { const r = S.rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p); }
  // constant pose of the fest bones, amplitude-scaled
  for (let j = 0; j < Tn; j++) {
    const b = srcBones[clip.fest[j]];
    b.quaternion.copy(quatFromInt16(clip.fe, j * 4, q).slerp(qi, 1 - size));
  }
  S.root.updateMatrixWorld(true);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < F; j++) {
      const b = srcBones[clip.frei[j]], o = (i * F + j) * 4;
      const qq = quatFromInt16(clip.fr, o, q).slerp(qi, 1 - size);
      b.quaternion.copy(qq);
      tracks.get(b.name).set(qq.toArray(), i * 4);
    }
    const ro = V(clip.ro[i * 3], clip.ro[i * 3 + 1], clip.ro[i * 3 + 2]);
    if (size !== 1) ro.copy(restHip).add(ro.sub(restHip).multiplyScalar(size));
    hip.position.copy(ro.applyMatrix4(hipParentInv));
    S.root.updateMatrixWorld(true);
    hipLocal.set(hip.position.toArray(), i * 3);
    for (const fn of FOOT_SRC) minFoot = Math.min(minFoot, wp(S.byName[fn]).y);
  }
  const shift = restFootY - minFoot;
  const shiftLocal = V(0, shift, 0).applyQuaternion(wq(hip.parent).invert());
  for (let i = 0; i < n; i++) { hipLocal[i * 3] += shiftLocal.x; hipLocal[i * 3 + 1] += shiftLocal.y; hipLocal[i * 3 + 2] += shiftLocal.z; }
  // leave the figure in a clean rest pose; the mixer poses the frei bones from here
  for (const b of S.order) {
    const r = S.rest.get(b); b.quaternion.copy(r.q); b.position.copy(r.p);
  }
  for (let j = 0; j < Tn; j++) {
    const b = srcBones[clip.fest[j]];
    b.quaternion.copy(quatFromInt16(clip.fe, j * 4, q).slerp(qi, 1 - size));
  }
  S.root.updateMatrixWorld(true);
  const times = Float32Array.from({ length: n }, (_, i) => i / clip.fps);
  const out = [...tracks].map(([name, arr]) => new THREE.QuaternionKeyframeTrack(name + '.quaternion', times, arr));
  out.push(new THREE.VectorKeyframeTrack('m_Hips.position', times, hipLocal));
  return new THREE.AnimationClip('booca-source', n / clip.fps, out);
}
