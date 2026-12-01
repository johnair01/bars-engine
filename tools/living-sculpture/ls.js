// Living Sculpture Compatibility 001 harness: one scene, one light set, one camera rig for every subject.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { makeWalker } from './cult/walker.js';
import * as FG from './cult/make/figure.js';
import * as M from './cult/make/mix.js';
import * as ST from './mods.js';
import { makeKneel } from './cult/kneel.js';
import * as LS from './lsparts.js';
import * as CL from './sect/cult/clips.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = o => o.getWorldPosition(V());
const R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
R.setPixelRatio(1); R.outputColorSpace = THREE.SRGBColorSpace; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
document.body.appendChild(R.domElement);
const BG = new THREE.Color('#e4ddd3');
const scene = new THREE.Scene(); scene.background = BG;
// one light set for all subjects: soft key, cool fill, warm back rim, sky fill (the cultivation kit's own set, cams.js)
scene.add(new THREE.HemisphereLight(0xfff1dc, 0x6b6378, 1.25));
for (const [c, i, p] of [[0xffe6c4, 1.0, [1.5, 2.6, 2.4]], [0xd8e4ff, 0.7, [-2.4, 1.6, 1.2]], [0xffd8b0, 0.75, [0.4, 2.2, -2.6]], [0xe8e0ff, 0.45, [2.6, 1.2, -1.0]], [0xffffff, 0.25, [0, -1, 2]]]) { const l = new THREE.DirectionalLight(c, i); l.position.set(...p); scene.add(l); }
{ const g = new THREE.Mesh(new THREE.CircleGeometry(0.9, 48), new THREE.MeshBasicMaterial({ color: 0xcfc6ba })); g.rotation.x = -Math.PI / 2; g.position.y = -0.001; scene.add(g); }

let S = null;
const VESPER_H = 1.78; // Vesper's GLB is normalised to 1 unit; shown at 1.78 m (male, hair included), the old male body's 1.75 m plus hair // the subject now in the scene
const UP = V(0, 1, 0), DN = V(0, -1, 0);

// ---- subjects -------------------------------------------------------------------------------------------------
async function oldFigure(state) {
  const look = state === 'A0' ? {} : ST.lookFor(state);
  const W = await makeWalker({ who: 'f', outfit: 'A2', ...(look.walker || {}) });
  console.warn('parts', ST.partNames(W.X).join(','), 'bones', Object.keys(W.X.F.bones).join(','));
  const X = W.X, F = X.F;
  if (state !== 'A0') ST.apply(state, X, THREE);
  const holder = W.holder;
  const key = { shoulderL: 'shoulderL', elbowL: 'elbowL', wristL: 'wristL', hipL: 'hipL', kneeL: 'kneeL', ankleL: 'ankleL', shoulderR: 'shoulderR', elbowR: 'elbowR', wristR: 'wristR', hipR: 'hipR', kneeR: 'kneeR', ankleR: 'ankleR' };
  const KN = makeKneel(W); let kneeling = false;
  return {
    name: state, holder, fr: F.fr, X, W,
    kneel() { KN.sit(0); kneeling = true; }, unkneel() { if (kneeling) { KN.stand(); kneeling = false; } },
    reset() { FG.resetPose(F); holder.updateMatrixWorld(true); },
    aim(a, b, d) { FG.aim(F, key[a], key[b], d.clone().normalize()); },
    bone: k => F.bones[key[k] || k],
    moving(m) { M.legsInMotion(X, m); },
    root: F.root,
    pokes() { try { return M.pokes(F, X.parts, 'p'); } catch (e) { return String(e); } },
  };
}
async function vesper() {
  const g = await new GLTFLoader().loadAsync('vesper.glb');
  const root = g.scene; const holder = new THREE.Group(); holder.add(root);
  { const bx = new THREE.Box3().setFromObject(root, true); root.scale.multiplyScalar(VESPER_H / (bx.max.y - bx.min.y)); }
  root.traverse(o => { if (o.isMesh) { o.frustumCulled = false; } });
  holder.updateMatrixWorld(true);
  const B = n => root.getObjectByName(n);
  const map = { shoulder: 'Upperarm', elbow: 'Forearm', wrist: 'Hand', hip: 'Thigh', knee: 'Calf', ankle: 'Foot' };
  const bone = k => { const m = /^(shoulder|elbow|wrist|hip|knee|ankle)([LR])$/.exec(k); return B(m[2] + '_' + map[m[1]]); };
  const rest = new Map(); root.traverse(o => { if (o.isBone) rest.set(o, o.quaternion.clone()); });
  const rootPos = root.position.clone();
  const l = wp(B('L_Thigh')).sub(wp(B('R_Thigh'))).setY(0).normalize(); const f = V().crossVectors(l, UP).normalize();
  // scale to the cultivation figure's stature band is NOT done: both are shown at their own heights in metres
  return {
    name: 'B0', holder, fr: { f, l }, root,
    reset() { for (const [b, q] of rest) b.quaternion.copy(q); root.position.copy(rootPos); holder.updateMatrixWorld(true); },
    aim(a, b, d) { aimBone(bone(a), bone(b), d.clone().normalize()); },
    bone, moving() {}, pokes() { return null; },
  };
}


async function dressed(name) {
  if (!globalThis.__VF) globalThis.__VF = LS.analyse(await LS.loadVesper());
  const F = globalThis.__VF; LS.applyRecipe(F, null);
  if (!F.dress) {
    const S = await LS.loadSource('a2src.glb'); globalThis.__S = S;
    // source landmarks: its own neck and wrists, so the head, hair and hands stay Vesper's
    const sb = n => { let b; S.root.traverse(o => { if (o.isBone && o.name === n) b = o; }); return b.getWorldPosition(new THREE.Vector3()); };
    const neckY = sb('NeckTwist01').y - 0.01, wl = sb('L_Hand'), wr = sb('R_Hand');
    const keep = globalThis.DR_HANDS === 'vesper' ? (v => v.y < neckY && v.distanceTo(wl) > 0.035 && v.distanceTo(wr) > 0.035) : (v => v.y < neckY);
    F.dress = await LS.dressFrom(F, S, globalThis.DR_KEEP ? globalThis.DR_KEEP(sb) : keep, { simplify: globalThis.DR_SIMP ?? 0.28, err: globalThis.DR_ERR ?? 0.05, lock: globalThis.DR_LOCK ?? true, flat: globalThis.DR_FLAT ?? true, shape: globalThis.DR_SHAPE ? globalThis.DR_SHAPE(F, sb) : (globalThis.DR_BODY === false ? LS.chestTo(F, globalThis.DR_CHEST || {}) : LS.bodyTo(F, { ...(globalThis.DR_BODY || {}), chest: globalThis.DR_CHEST || {} })) });
    if (globalThis.DR_PROFILE) globalThis.__PROF = LS.profile(F);
    if (globalThis.DR_SPLIT) { // the second piece: trousers to the waist from the second Tripo garment
      const S2 = await LS.loadSource(globalThis.DR_SPLIT); globalThis.__S2 = S2;
      const b2 = n => { let b; S2.root.traverse(o => { if (o.isBone && o.name === n) b = o; }); return b.getWorldPosition(new THREE.Vector3()); };
      const ax = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return p.distanceTo(a.clone().addScaledVector(ab, t)); };
      const top = (b2('Waist').y + b2('Hip').y) / 2 + 0.03 - (globalThis.DR_TROU_CUT ?? 0.045);
      const arm = ['L', 'R'].map(s => [b2(s + '_Forearm'), b2(s + '_Hand'), b2(s + '_Upperarm')]);
      const ARMB = /Upperarm|Forearm|Hand|Finger|Thumb|Index|Mid|Ring|Pinky|Clavicle/;
      const keep2 = (v, i, sm) => { const SI = sm.geometry.attributes.skinIndex, SW = sm.geometry.attributes.skinWeight; let aw = 0; for (let c = 0; c < 4; c++) if (ARMB.test(sm.skeleton.bones[SI.getComponent(i, c)]?.name || '')) aw += SW.getComponent(i, c); return aw < 0.1 && keep2a(v); };
      const keep2a = v => v.y < top && arm.every(([e, h, u]) => ax(v, e, h) > 0.06 && v.distanceTo(h) > 0.1 && ax(v, u, e) > 0.06);
      const tr = await LS.dressFrom(F, S2, keep2, { simplify: globalThis.DR_SIMP ?? 0.28, err: globalThis.DR_ERR ?? 0.05, lock: true, flat: true });
      for (const m of tr) m.userData.trou = true; F.dress.push(...tr);
    }
  }
  if (!F.dressParts) { await LS.addDressParts(F); if (globalThis.DR_SPLIT) { console.warn('split', JSON.stringify(LS.splitPieces(F, globalThis.DR_SKW || {}))); if (globalThis.DR_PRESS !== false) console.warn('press', JSON.stringify(LS.pressUnder(F, globalThis.DR_PRESS || {}))); } if (globalThis.DR_CROTCH !== false) console.warn('crotch', LS.crotchFix(F, globalThis.DR_CROTCH || {})); if (globalThis.DR_NECK !== false) console.warn('neck', JSON.stringify(LS.neckStitch(F, globalThis.DR_NECK || {}))); if (globalThis.DR_PEND !== false) console.warn('pendant', LS.centrePendant(F, globalThis.DR_PEND || {})); if (globalThis.DR_SPLIT && globalThis.DR_BONES !== false) console.warn('bones', JSON.stringify(LS.skirtBones(F, globalThis.DR_BONES || {}))); } if (globalThis.DR_COLLAR6 !== false) { if (globalThis.DR_COLLAR === undefined) globalThis.DR_COLLAR = false; console.warn('collar', JSON.stringify(LS.collarBand(F))); }
  if (name === 'DRDBG') { LS.applyDressRecipe(F, null); LS.debugDressRoles(F); }
  else { const rc = /^DR(\d*)$/.test(name) && name !== 'DR0' ? JSON.parse(JSON.stringify(LS.A2)) : null;
    const ovr = globalThis.DR_RECIPES?.[name] || globalThis.LS_OVR; if (rc && ovr) for (const k in ovr) Object.assign(rc[k], ovr[k]);
    LS.applyDressRecipe(F, rc); LS.paintNeck(F, rc); if (globalThis.DR_DEBUG) LS.debugDressRoles(F); }
  const HIDE = globalThis.DR_HIDE || [18, 23, 2, 24, 17, 20, 21, 0, 19];
  for (const pt of F.parts) pt.m.visible = !(name !== 'B0' && HIDE.includes(pt.idx));
  if (globalThis.DR_TROURED) for (const m of F.dress) if (m.userData.trou) m.material = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  if (F.collar) F.collar.visible = name !== 'B0' && name !== 'DR0' && !globalThis.DR_HIDEA2;
  for (const m of F.dress) m.visible = name !== 'B0' && !(globalThis.DR_HIDETROU && m.userData.trou) && !(globalThis.DR_HIDEA2 && !m.userData.trou);
  return { name, holder: F.holder, fr: F.fr, root: F.root, F,
    reset() { F.resetAll(); }, aim(a, b, d) { aimBone(F.bones[a], F.bones[b], d.clone().normalize()); },
    bone: k => F.bones[k], moving() {}, pokes() { return LS.pokes(F); } };
}
async function lsSubject(name) {
  if (!globalThis.__VF) { globalThis.__VF = LS.analyse(await LS.loadVesper()); }
  const F = globalThis.__VF; const recipe = name === 'B0' ? null : JSON.parse(JSON.stringify(LS.A2));
  if (globalThis.LS_OVR) for (const k in globalThis.LS_OVR) Object.assign(recipe[k], globalThis.LS_OVR[k]);
  LS.applyRecipe(F, recipe); if (F.dressParts) LS.paintNeck(F, null); for (const pt of F.parts) pt.m.visible = true; for (const m of F.dress || []) m.visible = false; if (name === 'DBG') LS.debugRoles(F); if (name === 'SEG') { LS.applyRecipe(F, null); LS.debugSegments(F); }
  const map = { shoulder: 'shoulder', elbow: 'elbow', wrist: 'wrist', hip: 'hip', knee: 'knee', ankle: 'ankle' };
  return { name, holder: F.holder, fr: F.fr, root: F.root, F,
    reset() { F.resetAll(); }, aim(a, b, d) { aimBone(F.bones[a], F.bones[b], d.clone().normalize()); },
    bone: k => F.bones[k], moving() {}, pokes() { return LS.pokes(F); } };
}
function aimBone(b, c, d) {
  b.updateMatrixWorld(true);
  const p = wp(b), cur = wp(c).sub(p).normalize();
  const dq = new THREE.Quaternion().setFromUnitVectors(cur, d);
  const bw = b.getWorldQuaternion(new THREE.Quaternion()), pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
  b.quaternion.copy(pw.invert().multiply(dq).multiply(bw)); b.updateMatrixWorld(true);
}

// ---- poses: the same directions in each subject's own frame --------------------------------------------------
function ground(s) {
  s.holder.position.set(0, 0, 0); s.holder.updateMatrixWorld(true);
  const box = new THREE.Box3(); s.holder.traverse(o => { if (o.isMesh && o.visible) box.expandByObject(o, true); });
  s.holder.position.y = -box.min.y; s.holder.updateMatrixWorld(true);
  return box;
}
function pose(s, name, ph = 0) {
  if (s.unkneel) s.unkneel();
  if (name === 'kneel' && s.kneel) { s.holder.position.set(0,0,0); s.kneel(); return ground(s); }
  s.reset(); if (name === 'rest') return ground(s); const { f, l } = s.fr;
  const d = (x, y, z) => V().addScaledVector(l, x).addScaledVector(UP, y).addScaledVector(f, z);
  for (const [k, sg] of [['L', 1], ['R', -1]]) {
    const A = (a, b, v) => s.aim(a + k, b + k, v);
    if (name === 'stand') { A('shoulder', 'elbow', d(sg * 0.29, -1, 0.03)); A('elbow', 'wrist', d(sg * 0.16, -1, 0.24)); A('hip', 'knee', d(sg * 0.045, -1, 0)); A('knee', 'ankle', d(sg * 0.03, -1, 0)); }
    if (name === 'walk') { const p = ph + (sg > 0 ? 0 : Math.PI), sw = Math.sin(p), lift = Math.max(0, Math.cos(p)); const th = 0.34 * sw, sh = th - (0.62 * lift * lift + 0.06), arm = -0.2 * sw;
      A('shoulder', 'elbow', d(sg * 0.29, -1, 0.03 + arm)); A('elbow', 'wrist', d(sg * 0.16, -1, 0.24 + arm * 1.3)); A('hip', 'knee', d(sg * 0.045, -1, th)); A('knee', 'ankle', d(sg * 0.03, -1, sh)); }
    if (name === 'horse') { const H = globalThis.DR_HORSE || {}; // Ma Bu as Round 7 draws it (07a): thighs near level, shins upright under the knees, fists met in front of the belly
      A('hip', 'knee', d(sg * (H.tx ?? 0.7), H.ty ?? -0.42, H.tz ?? 0.3)); A('knee', 'ankle', d(sg * (H.sx ?? 0.04), -1, H.sz ?? 0)); A('shoulder', 'elbow', d(sg * (H.ex ?? 0.45), H.ey ?? -0.95, H.ez ?? 0.3)); A('elbow', 'wrist', d(-sg * (H.wx ?? 0.8), H.wy ?? -0.3, H.wz ?? 0.6)); }
    if (name === 'raise') { A('shoulder', 'elbow', d(sg * 0.32, 1, 0.05)); A('elbow', 'wrist', d(-sg * 0.12, 1, 0)); A('hip', 'knee', d(sg * 0.045, -1, 0)); A('knee', 'ankle', d(sg * 0.03, -1, 0)); }
    if (name === 'kneel') { A('hip', 'knee', d(sg * 0.1, -0.12, 1)); A('knee', 'ankle', d(sg * 0.02, -0.08, -1)); A('shoulder', 'elbow', d(sg * 0.16, -1, 0.42)); A('elbow', 'wrist', d(sg * 0.02, -0.3, 1)); }
  }
  s.moving(name !== 'stand');
  return ground(s);
}

// ---- camera ---------------------------------------------------------------------------------------------------
function shot(view, { W = 600, H = 900, ty = 0.88, dist = 7.2, fov = 16, mid = null } = {}) {
  const { f, l } = S.fr;
  const dir = { front: f, back: f.clone().negate(), side: l.clone(), q: f.clone().multiplyScalar(0.75).addScaledVector(l, 0.66).normalize(), qb: f.clone().multiplyScalar(-0.75).addScaledVector(l, 0.66).normalize() }[view];
  const tgt = V(0, ty, 0);
  const cam = new THREE.PerspectiveCamera(fov, W / H, 0.05, 50); cam.position.copy(tgt).addScaledVector(dir, dist).add(V(0, 0.12, 0)); cam.lookAt(tgt);
  R.setSize(W, H); R.render(scene, cam); return R.domElement.toDataURL('image/png');
}

window.LSC = {
  async load(which) { if (S) scene.remove(S.holder); S = /^DR/.test(which) ? await dressed(which) : /^(B0|LS|DBG|SEG)/.test(which) ? await lsSubject(which) : await oldFigure(which); scene.add(S.holder); pose(S, 'stand'); return { h: ground(S).max.y }; },
  pose(name, ph) { if (S.F?.split) LS.restoreDrape(S.F); let b = pose(S, name, ph); if (S.F?.skirtRig && S.name !== 'B0') { console.warn('solve', LS.skirtSolve(S.F)); b = ground(S); } if (S.F?.split && globalThis.DR_DRAPE !== false) { console.warn('drape', LS.drapeOver(S.F)); b = ground(S); } if (S.F?.skirtRig && S.F.split && globalThis.DR_CLOTH !== false && (S.name !== 'B0')) console.warn('cloth', JSON.stringify(LS.clothRelax(S.F))); if (S.F?.skirtRig && globalThis.DR_TUCK !== false) console.warn('tuck', LS.trouserTuck(S.F)); if (S.F?.dressParts && S.name !== 'B0') console.warn('arms', JSON.stringify(LS.armClear(S.F, { key: 'pose:' + name + ':' + (ph || 0) }))); return { h: b.max.y - b.min.y }; },
  async clip(name, t) { const F = S.F; if (!globalThis.__U) globalThis.__U = await CL.loadLib('sect/cult/ual.glb');
    F.resetAll(); const FG = await import('./sect/cult/figure.js'); if (!S.R) { F.mesh.skeleton.update = F.mesh.skeleton.update.bind(F.mesh.skeleton); S.R = CL.retarget(F, globalThis.__U); }
    if (F.split) LS.restoreDrape(F); S.R.apply(S.R.poseOf(name, t)); for (const m of F.meshes) m.skeleton.update(); let b = ground(S); if (F.skirtRig) { console.warn('solve', LS.skirtSolve(F)); b = ground(S); } if (F.split && globalThis.DR_DRAPE !== false) { console.warn('drape', LS.drapeOver(F)); b = ground(S); } if (F?.skirtRig && F.split && globalThis.DR_CLOTH !== false && (S.name !== 'B0')) console.warn('cloth', JSON.stringify(LS.clothRelax(F))); if (F.skirtRig && globalThis.DR_TUCK !== false) console.warn('tuck', LS.trouserTuck(F)); if (F.dressParts) console.warn('arms', JSON.stringify(LS.armClear(F, { key: name + ':' + Math.round(t * 48) }))); return { h: b.max.y - b.min.y }; },
  probe(view, nx, ny, { W = 600, H = 900, ty = 0.88, dist = 7.2, fov = 16 } = {}) { const { f, l } = S.fr;
    const dir = { front: f, back: f.clone().negate(), side: l.clone(), q: f.clone().multiplyScalar(0.75).addScaledVector(l, 0.66).normalize() }[view];
    const tgt = V(0, ty, 0), cam = new THREE.PerspectiveCamera(fov, W / H, 0.05, 50); cam.position.copy(tgt).addScaledVector(dir, dist).add(V(0, 0.12, 0)); cam.lookAt(tgt); cam.updateMatrixWorld(true);
    const rc = new THREE.Raycaster(); rc.setFromCamera({ x: nx, y: ny }, cam); const ms = []; S.holder.traverse(o => { if (o.isMesh && o.visible) ms.push(o); });
    return rc.intersectObjects(ms, false).slice(0, 6).map(h => { const pt = S.F.parts.find(p => p.m === h.object); return [h.object.name, +h.distance.toFixed(3), pt ? [h.face.a, h.face.b, h.face.c].map(k => pt.role[k]).join('/') : '', h.face.normal.dot(rc.ray.direction) > 0 ? 'back' : 'front']; }); },
  shot, pokes: () => S.pokes(), dbg: () => LS.outsideSkirt(S.F), S: () => S, LS, THREE, R, scene,
};
window.READY = true;
