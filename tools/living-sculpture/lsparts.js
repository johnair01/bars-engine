// Living Sculpture parts steered by the cultivation kit's outfit recipe (slice 1, Vesper wearing A2).
// The Living Sculpture vocabulary is the Tripo mesh, its segmentation and its painted texture. The recipe steers it in
// two ways: a parametric deform in the rest pose (hem, ease, flare, sash h, tails, trousers loose, wrap ease, bracer),
// and a palette remap that keeps the painted value of every texel and takes the hue from the recipe colour.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshBVH } from 'three-mesh-bvh';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { MeshoptSimplifier } from 'meshoptimizer/simplifier';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const wp = o => o.getWorldPosition(V());
export const STATURE = 1.78;

// Vesper's Tripo bones under the cultivation kit's names (clips.js MAP keys)
export const VESPER_BONES = { hips: 'Hip', spine01: 'Waist', spine: 'Spine01', spine03: 'Spine02', neck: 'NeckTwist01', head: 'Head',
  clavL: 'L_Clavicle', clavR: 'R_Clavicle', shoulderL: 'L_Upperarm', shoulderR: 'R_Upperarm', elbowL: 'L_Forearm', elbowR: 'R_Forearm',
  wristL: 'L_Hand', wristR: 'R_Hand', hipL: 'L_Thigh', hipR: 'R_Thigh', kneeL: 'L_Calf', kneeR: 'R_Calf', ankleL: 'L_Foot', ankleR: 'R_Foot',
  ballL: 'L_ToeBase', ballR: 'R_ToeBase' };

// The A2 training wrap, as parts.json writes it, with the values the diagnostic's A2 carried (mods.js)
export const A2 = {
  robe: { color: '#cfc5b0', trim: '#3c4658', hem: 0.40, ease: 0.015, flare: 0.0225, bracer: '#4a3b2e', underwrap: '#e8dfcf' },
  sash: { color: '#3c4658', h: 0.085, tails: 0.4 },
  trousers: { color: '#3c4658', loose: 0.04 },
  legwraps: { color: '#a39377', band: '#857660', ease: 0.0 },
  shoes: { color: '#2a2522' },
};
export const NATIVE = null; // Vesper as approved: no deform, no palette

// ---------------------------------------------------------------------------------------------------------------
// classes from the painted texture: each vertex takes the class most of its triangles' centres fall in
function rgb2(c) { const r = c[0], g = c[1], b = c[2], mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  let h = 0; if (mx > mn) { const d = mx - mn; h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return { l, s: mx > 0 ? (mx - mn) / mx : 0, h, r, g, b }; }
export function colourClass(c) { const k = rgb2(c);
  if (k.s > 0.38 && k.h > 8 && k.h < 45 && k.l > 0.3) return 'skin';
  if (k.b > k.r + 0.03 && k.b > k.g) return 'blue';
  if (k.l > 0.5) return 'light';
  if (k.l < 0.3) return 'dark';
  return 'mid'; }

async function texPixels(tex) {
  const im = tex.image, cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
  const cx = cv.getContext('2d'); cx.drawImage(im, 0, 0); return { W: im.width, H: im.height, d: cx.getImageData(0, 0, im.width, im.height).data };
}
const sample = (T, u, v) => { const x = Math.min(T.W - 1, Math.max(0, Math.floor(u * T.W))), y = Math.min(T.H - 1, Math.max(0, Math.floor(v * T.H))), i = (y * T.W + x) * 4; return [T.d[i] / 255, T.d[i + 1] / 255, T.d[i + 2] / 255]; };

// ---------------------------------------------------------------------------------------------------------------
export async function loadVesper(url = 'vesper.glb') {
  const g = await new GLTFLoader().loadAsync(url);
  const root = g.scene, holder = new THREE.Group(), inner = new THREE.Group(); inner.add(root); holder.add(inner);
  { const bx = new THREE.Box3().setFromObject(root, true); root.scale.multiplyScalar(STATURE / (bx.max.y - bx.min.y)); root.position.y -= bx.min.y * STATURE / (bx.max.y - bx.min.y); }
  holder.updateMatrixWorld(true);
  const meshes = []; root.traverse(o => { if (o.isSkinnedMesh) { o.frustumCulled = false; meshes.push(o); } });
  // the adapter's one repair: a few hair and face vertices are weighted to 'neutral_bone', which hangs off the root and so
  // stays behind when the hips drop (a spike in crouch and kneel); they are handed to the head
  for (const m of meshes) { const sk = m.skeleton, nb = sk.bones.findIndex(b => b.name === 'neutral_bone'), hd = sk.bones.findIndex(b => b.name === 'Head');
    if (nb < 0) continue; const SI = m.geometry.attributes.skinIndex; for (let i = 0; i < SI.count; i++) for (let c = 0; c < 4; c++) if (SI.getComponent(i, c) === nb) SI.setComponent(i, c, hd); SI.needsUpdate = true; }
  const bones = {}; for (const k in VESPER_BONES) bones[k] = root.getObjectByName(VESPER_BONES[k]);
  const rest = {}; for (const k in bones) rest[k] = bones[k].quaternion.clone();
  const allRest = new Map(); root.traverse(o => { if (o.isBone) allRest.set(o, [o.quaternion.clone(), o.position.clone()]); });
  const l = wp(bones.shoulderL).sub(wp(bones.shoulderR)).setY(0).normalize(), f = V().crossVectors(l, V(0, 1, 0)).normalize();
  const F = { root: inner, bones, rest, restPos: bones.hips.position.clone(), fr: { f, l }, mesh: meshes[0], meshes, holder, gltf: g,
    resetAll() { for (const [b, [q, p]] of allRest) { b.quaternion.copy(q); b.position.copy(p); } inner.position.set(0, 0, 0); holder.updateMatrixWorld(true); } };
  F.T = await texPixels(meshes[0].material.map);
  return F;
}

// the part list: role by Tripo segment, then class per vertex
const HEAD = new Set([1, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 22]);
const ARMS = new Set([20, 21]);
export function analyse(F) {
  F.holder.updateMatrixWorld(true);
  const bw = {}; for (const k in F.bones) bw[k] = wp(F.bones[k]);
  const waistY = (bw.spine01.y + bw.hips.y) / 2 + 0.03, hipY = bw.hips.y;
  F.lm = { bw, waistY, hipY, kneeY: (bw.kneeL.y + bw.kneeR.y) / 2, ankleY: (bw.ankleL.y + bw.ankleR.y) / 2, chestY: bw.spine03.y };
  F.parts = F.meshes.map(m => {
    const idx = F.gltf.parser.associations.get(m)?.meshes ?? -1, G = m.geometry, P = G.attributes.position, UV = G.attributes.uv, I = G.index.array;
    const n = P.count, votes = Array.from({ length: n }, () => ({}));
    for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2];
      const u = (UV.getX(a) + UV.getX(b) + UV.getX(c)) / 3, v = (UV.getY(a) + UV.getY(b) + UV.getY(c)) / 3;
      const cl = colourClass(sample(F.T, u, v)); for (const x of [a, b, c]) votes[x][cl] = (votes[x][cl] || 0) + 1; }
    const cls = votes.map(o => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0] || 'mid');
    const world = new Float32Array(n * 3), v = V();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); world.set([v.x, v.y, v.z], i * 3); }
    const group = HEAD.has(idx) ? 'head' : ARMS.has(idx) ? 'arm' : 'body';
    const role = new Array(n);
    for (let i = 0; i < n; i++) role[i] = roleOf(F, group, cls[i], world[i * 3 + 1], idx);
    return { m, idx, group, cls, role, world, pos0: P.array.slice() };
  });
  return F;
}
function roleOf(F, group, cl, y, idx) {
  const L = F.lm;
  if (group === 'head') return 'head';
  if (group === 'arm') return cl === 'skin' ? 'skin' : cl === 'blue' ? 'underwrap' : 'sleeve';
  if (cl === 'skin') return 'skin';
  if (y < L.ankleY + 0.045) return 'shoe';
  if (idx === 0 || idx === 19) return cl === 'dark' ? 'band' : 'wrap';
  if (cl === 'blue') return 'underwrap';
  if (idx === 23 || idx === 2 || idx === 24 || idx === 17) return cl === 'light' ? 'skirt' : 'trousers';
  // the torso segment (18): robe above the waist, the sash at the waist, skirt and tails below
  if (Math.abs(y - L.waistY) < 0.06 && cl !== 'light') return 'sash';
  if (y > L.waistY) return cl === 'light' || cl === 'mid' ? 'robe' : 'trim';
  if (y < L.hipY - 0.2 && cl !== 'light') return 'trousers';
  return cl === 'light' || cl === 'mid' ? 'skirt' : 'tail';
}

// ---------------------------------------------------------------------------------------------------------------
// the recipe's deform, in the rest pose (world metres), written back into each mesh's own space
const axisDist = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return { t, o: a.clone().addScaledVector(ab, t) }; };
export function applyRecipe(F, R) {
  F.resetAll(); F.recipe = R;
  for (const pt of F.parts) { pt.m.geometry.attributes.position.array.set(pt.pos0); pt.m.geometry.attributes.position.needsUpdate = true; }
  if (R) deform(F, R);
  for (const pt of F.parts) { pt.m.geometry.computeVertexNormals(); pt.m.geometry.computeBoundingSphere(); }
  paint(F, R);
  F.holder.updateMatrixWorld(true);
}
function deform(F, R) {
  const L = F.lm, B = L.bw, sideOf = p => (p.clone().sub(B.hips).dot(F.fr.l) >= 0 ? 'L' : 'R');
  // measured from the native mesh: hem and sash band
  let hem0 = 9, sTop = -9, sBot = 9, tailLo = 9;
  for (const pt of F.parts) for (let i = 0; i < pt.role.length; i++) { const y = pt.world[i * 3 + 1], r = pt.role[i];
    if (r === 'skirt') hem0 = Math.min(hem0, y); if (r === 'sash') { sTop = Math.max(sTop, y); sBot = Math.min(sBot, y); } if (r === 'tail') tailLo = Math.min(tailLo, y); }
  F.measured = { hem0: hem0 / STATURE, sashH: sTop - sBot, tailLen: (sBot - tailLo) / STATURE };
  const hemY = (R.robe?.hem ?? hem0 / STATURE) * STATURE, top = L.waistY, kHem = (top - hemY) / (top - hem0);
  const sashC = (sTop + sBot) / 2, kSash = (R.sash?.h ?? (sTop - sBot)) / (sTop - sBot);
  const tailK = R.sash?.tails != null ? (R.sash.tails / 0.4) : 1; // 0.4 = the diagnostic's A2 tails, read as Vesper's native tail
  const ease = (R.robe?.ease ?? 0.015) - 0.015, flare = R.robe?.flare ?? 0.0225, loose = R.trousers?.loose ?? 0, wrapE = R.legwraps?.ease ?? 0;
  const tmp = V(), inv = new THREE.Matrix4();
  for (const pt of F.parts) {
    if (pt.group === 'head') continue;
    const P = pt.m.geometry.attributes.position, N = pt.m.geometry.attributes.normal; inv.copy(pt.m.matrixWorld).invert();
    for (let i = 0; i < P.count; i++) {
      const r = pt.role[i]; const p = V(pt.world[i * 3], pt.world[i * 3 + 1], pt.world[i * 3 + 2]), q = p.clone(); const s = sideOf(p);
      const n = V().fromBufferAttribute(N, i).transformDirection(pt.m.matrixWorld);
      if (r === 'skirt' || r === 'tail') { // hem: the skirt below the waist is drawn up (or let down) so its lowest point sits at hem
        if (q.y < top) q.y = top - (top - q.y) * kHem;
        if (r === 'skirt') { const d = V(q.x - B.hips.x, 0, q.z - B.hips.z), depth = Math.max(0, (top - q.y) / (top - hemY)); q.addScaledVector(d, flare * 4 * depth); }
        if (r === 'tail' && q.y < sBot) q.y = sBot - (sBot - q.y) * tailK;
      }
      if (r === 'sash') q.y = sashC + (q.y - sashC) * kSash;
      if (r === 'robe' || r === 'skirt' || r === 'trim' || r === 'sleeve') q.addScaledVector(n, ease);
      if (r === 'trousers' && loose) { const { t, o } = axisDist(q, B['hip' + s], B['ankle' + s]); const d = q.clone().sub(o); d.y = 0; const bell = Math.sin(Math.PI * Math.min(1, t * 1.15)); q.addScaledVector(d.normalize(), loose * bell); }
      if ((r === 'wrap' || r === 'band') && wrapE) { const { o } = axisDist(q, B['knee' + s], B['ankle' + s]); const d = q.clone().sub(o); d.y = 0; q.addScaledVector(d.normalize(), wrapE); }
      if (pt.group === 'arm' && r === 'skin' && R.robe?.bracer) { // the bracer: a band from a quarter below the elbow to the wrist, stood off the skin
        const sd = pt.idx === 20 ? 'L' : 'R', { t } = axisDist(q, B['elbow' + sd], B['wrist' + sd]);
        if (t > 0.3 && t < 0.97) { const { o } = axisDist(q, B['elbow' + sd], B['wrist' + sd]); q.addScaledVector(q.clone().sub(o).normalize(), 0.006); }
      }
      if (q.distanceToSquared(p) > 1e-12) { tmp.copy(q).applyMatrix4(inv); P.setXYZ(i, tmp.x, tmp.y, tmp.z); }
    }
    P.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// palette: each fragment keeps its painted value; the hue comes from the recipe colour of its role
const ROLE_ID = { keep: 0, robe: 1, trim: 2, underwrap: 3, sash: 4, trousers: 5, wrap: 6, band: 7, shoe: 8, bracer: 9, skin: 10 };
function paint(F, R) {
  const col = c => new THREE.Color(c);
  const L = F.lm, B = L.bw;
  const target = R ? [null, col(R.robe.color), col(R.robe.trim), col(R.robe.underwrap || R.robe.color), col(R.sash.color), col(R.trousers.color),
    col(R.legwraps.color), col(R.legwraps.band), col(R.shoes.color), col(R.robe.bracer || '#000'), null] : null;
  for (const pt of F.parts) {
    if (!pt.mat0) pt.mat0 = pt.m.material;
    if (!R || pt.group === 'head') { pt.m.material = pt.mat0; continue; }
    const G = pt.m.geometry, n = G.attributes.position.count, rid = new Float32Array(n), ft = new Float32Array(n);
    for (let i = 0; i < n; i++) { let r = pt.role[i];
      if (r === 'skirt' || r === 'sleeve') r = 'robe'; if (r === 'tail') r = 'sash';
      rid[i] = ROLE_ID[r] ?? 0;
      if (pt.group === 'arm') { const sd = pt.idx === 20 ? 'L' : 'R'; const p = V(pt.world[i * 3], pt.world[i * 3 + 1], pt.world[i * 3 + 2]); ft[i] = axisDist(p, B['elbow' + sd], B['wrist' + sd]).t; if (r === 'skin' && R.robe.bracer) rid[i] = 10; }
    }
    G.setAttribute('lsRole', new THREE.BufferAttribute(rid, 1)); G.setAttribute('lsFore', new THREE.BufferAttribute(ft, 1));
    const m = pt.mat0.clone(); m.roughness = 0.9; m.metalness = 0;
    m.onBeforeCompile = sh => {
      sh.uniforms.lsT = { value: target.map(c => c || new THREE.Color(0, 0, 0)) };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lsRole; attribute float lsFore; varying float vRole; varying float vFore;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRole = lsRole; vFore = lsFore;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lsT[11]; varying float vRole; varying float vFore;')
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float rl = floor(vRole + 0.5);
          if (rl > 9.5 && vFore > 0.3 && vFore < 0.97) rl = 9.0;              // the bracer band on the forearm
          if (rl > 0.5 && rl < 9.5) {
            vec3 t = lsT[int(rl)];
            vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float ref = rl == 1.0 || rl == 3.0 ? 0.58 : rl == 6.0 ? 0.42 : 0.16;   // the painted value each role was drawn at (linear)
            float k = clamp(lum / ref, 0.45, 1.35);
            diffuseColor.rgb = t * mix(1.0, k, 0.7);
          }
        }`);
    };
    m.customProgramCacheKey = () => 'lsparts1';
    pt.m.material = m;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// a debug paint: each role a flat colour
export function debugRoles(F) {
  const C = { head: '#888', skin: '#e9a', robe: '#eee', skirt: '#cc8', trim: '#335', sash: '#36c', tail: '#3cf', underwrap: '#9cf', trousers: '#444', wrap: '#a83', band: '#630', shoe: '#111', sleeve: '#fc9' };
  for (const pt of F.parts) { const n = pt.role.length, c = new Float32Array(n * 3), k = new THREE.Color();
    for (let i = 0; i < n; i++) { k.set(C[pt.role[i]] || '#f0f'); c.set([k.r, k.g, k.b], i * 3); }
    pt.m.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); pt.m.material = new THREE.MeshLambertMaterial({ vertexColors: true }); }
}

// ---------------------------------------------------------------------------------------------------------------
// pokes for a shell figure: a vertex of an inner layer that lies outward of an outer layer's surface, along the ray
// from its bone axis. Layers: trousers 1, skirt 2, robe/trim 3, sash/tail 4.
const LAYER = { trousers: 1, wrap: 1, band: 1, skirt: 2, robe: 3, trim: 3, sleeve: 3, underwrap: 2, sash: 4, tail: 4 };
export function pokes(F) {
  F.holder.updateMatrixWorld(true);
  const posed = F.parts.filter(p => p.group === 'body' && p.m.visible).map(pt => { const G = pt.m.geometry, P = G.attributes.position, n = P.count, w = new Float32Array(n * 3), v = V();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); pt.m.applyBoneTransform(i, v); v.applyMatrix4(pt.m.matrixWorld); w.set([v.x, v.y, v.z], i * 3); }
    const used = new Uint8Array(n); for (const i of G.index.array) used[i] = 1; return { pt, w, used }; });
  // one triangle soup per layer
  const soups = {};
  for (const { pt, w } of posed) { const I = pt.m.geometry.index.array;
    for (let t = 0; t < I.length; t += 3) { const ly = Math.min(...[0, 1, 2].map(k => LAYER[pt.role[I[t + k]]] || 0)); if (!ly) continue; (soups[ly] ||= []).push(...[0, 1, 2].flatMap(k => [w[I[t + k] * 3], w[I[t + k] * 3 + 1], w[I[t + k] * 3 + 2]])); } }
  const bvh = {}; for (const ly in soups) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(soups[ly]), 3)); bvh[ly] = { g, b: new MeshBVH(g) }; }
  const B = {}; for (const k in F.bones) B[k] = wp(F.bones[k]);
  const segs = [['hips', 'spine03'], ['hipL', 'kneeL'], ['kneeL', 'ankleL'], ['hipR', 'kneeR'], ['kneeR', 'ankleR']];
  const ray = new THREE.Ray(); let n = 0; const where = {};
  for (const { pt, w, used } of posed) for (let i = 0; i < pt.role.length; i += 1) { const ly = LAYER[pt.role[i]]; if (!ly || !used[i]) continue;
    const p = V(w[i * 3], w[i * 3 + 1], w[i * 3 + 2]); let best = null;
    for (const [a, b] of segs) { const r = axisDist(p, B[a], B[b]); const d = r.o.distanceTo(p); if (!best || d < best.d) best = { d, o: r.o }; }
    if (best.d < 1e-3) continue; ray.origin.copy(best.o); ray.direction.copy(p).sub(best.o).normalize();
    for (const oly in bvh) { if (+oly <= ly) continue; const h = bvh[oly].b.raycastFirst(ray, THREE.DoubleSide);
      // the outer layer is crossed before this vertex, and the vertex lies more than 4 mm outside it: a poke
      if (h && h.distance < best.d - 0.004) { n++; const k = pt.role[i] + '>' + oly; where[k] = (where[k] || 0) + 1; break; } }
  }
  return { layerPoke: n, where };
}

export function debugSegments(F) {
  const pal = ['#e6194b','#3cb44b','#ffe119','#4363d8','#f58231','#911eb4','#46f0f0','#f032e6','#bcf60c','#fabebe','#008080','#e6beff','#9a6324','#fffac8','#800000','#aaffc3','#808000','#ffd8b1','#000075','#808080','#ff4500','#2e8b57','#daa520','#1e90ff','#ff69b4'];
  for (const pt of F.parts) pt.m.material = new THREE.MeshLambertMaterial({ color: pal[pt.idx % 25] });
}

// ---------------------------------------------------------------------------------------------------------------
// A garment set from another Tripo figure, moved onto this figure's skeleton. Both rigs are Tripo's, so bones match by
// name. Each garment vertex is carried by its own skin weights from the source rest pose to this figure's rest pose
// (p' = sum w_k V_k A_k^-1 p), then bound to this figure's skeleton with the same weights.
export async function loadSource(url) {
  const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url); const root = g.scene;
  const bx = new THREE.Box3().setFromObject(root, true), s = STATURE / (bx.max.y - bx.min.y); root.scale.multiplyScalar(s); root.position.y -= bx.min.y * s;
  root.updateMatrixWorld(true);
  const meshes = []; root.traverse(o => { if (o.isSkinnedMesh) meshes.push(o); });
  return { g, root, meshes };
}
export async function dressFrom(F, S, keep, opts = {}) {
  const target = F.meshes[0], tsk = target.skeleton, byName = new Map(tsk.bones.map((b, i) => [b.name, i]));
  F.holder.updateMatrixWorld(true); S.root.updateMatrixWorld(true);
  const Vw = tsk.bones.map(b => b.matrixWorld.clone()), inv = new THREE.Matrix4().copy(target.matrixWorld).invert();
  const out = [];
  for (const sm of S.meshes) {
    const G = sm.geometry, P = G.attributes.position, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight, n = P.count;
    const sb = sm.skeleton.bones, carry = sb.map(b => { const j = byName.get(b.name); return j == null ? null : Vw[j].clone().multiply(b.matrixWorld.clone().invert()); });
    const pos = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), v = V(), acc = V(), tmp = V(), keepV = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(P, i); sm.applyBoneTransform(i, v); v.applyMatrix4(sm.matrixWorld); // source rest, world
      acc.set(0, 0, 0); let wsum = 0;
      for (let c = 0; c < 4; c++) { const w = SW.getComponent(i, c); if (!w) continue; const b = SI.getComponent(i, c), M = carry[b]; if (!M) continue; acc.addScaledVector(tmp.copy(v).applyMatrix4(M), w); wsum += w; }
      if (wsum > 0) acc.divideScalar(wsum); else acc.copy(v);
      keepV[i] = keep(v, i, sm) ? 1 : 0;
      if (opts.shape) opts.shape(acc, v, i, sm);
      acc.applyMatrix4(inv); pos.set([acc.x, acc.y, acc.z], i * 3);
      for (let c = 0; c < 4; c++) { const b = SI.getComponent(i, c), j = byName.get(sb[b]?.name); si[i * 4 + c] = j ?? 0; sw[i * 4 + c] = j == null ? 0 : SW.getComponent(i, c); }
    }
    // keep only the triangles whose three corners are kept
    const I = G.index.array, idx = []; for (let t = 0; t < I.length; t += 3) if (keepV[I[t]] && keepV[I[t + 1]] && keepV[I[t + 2]]) idx.push(I[t], I[t + 1], I[t + 2]);
    let idxA = Uint32Array.from(idx);
    if (opts.simplify && opts.simplify < 1) { await MeshoptSimplifier.ready;
      const [ni, err] = MeshoptSimplifier.simplify(idxA, pos, 3, Math.floor(idxA.length * opts.simplify / 3) * 3, opts.err ?? 0.02, opts.lock ? ['LockBorder'] : []);
      console.warn('simplify', idxA.length / 3, '->', ni.length / 3, 'err', err); idxA = ni; }
    const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g2.setAttribute('uv', G.attributes.uv.clone());
    g2.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g2.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g2.setIndex(new THREE.BufferAttribute(idxA, 1)); g2.computeVertexNormals();
    const mat = sm.material.clone(); if (opts.flat) mat.flatShading = true; const m = new THREE.SkinnedMesh(g2, mat); m.frustumCulled = false; m.name = 'dress:' + sm.name;
    m.position.copy(target.position); m.quaternion.copy(target.quaternion); m.scale.copy(target.scale);
    target.parent.add(m); m.updateMatrixWorld(true); m.bind(tsk, target.bindMatrix); out.push(m);
  }
  return out;
}

// front-depth profile of the dressed garments in the rest pose: per 2 cm band, the most forward point near the centre line
export function profile(F) {
  F.holder.updateMatrixWorld(true); const B = F.lm.bw, f = F.fr.f, l = F.fr.l, rows = {}, v = V();
  for (const m of F.dress) { const P = m.geometry.attributes.position, I = m.geometry.index.array, used = new Uint8Array(P.count); for (const i of I) used[i] = 1;
    for (let i = 0; i < P.count; i++) { if (!used[i]) continue; v.fromBufferAttribute(P, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld);
      const d = v.clone().sub(B.hips), y = Math.round(v.y * 50) / 50, x = d.dot(l), z = d.dot(f); if (Math.abs(x) > 0.12) continue;
      const k = y.toFixed(2); const r = rows[k] ||= { c: -9, s: -9 }; if (Math.abs(x) < 0.03) r.c = Math.max(r.c, z); else r.s = Math.max(r.s, z); } }
  const vr = {}; for (const pt of F.parts) { if (pt.idx !== 18) continue; for (let i = 0; i < pt.role.length; i++) { v.fromArray(pt.world, i * 3); const d = v.clone().sub(B.hips), x = d.dot(l), z = d.dot(f); if (Math.abs(x) > 0.12) continue; const k = (Math.round(v.y * 50) / 50).toFixed(2); vr[k] = Math.max(vr[k] ?? -9, z); } }
  return { vr, hips: B.hips.y, waist: F.lm.waistY, chest: F.lm.chestY, neck: B.neck.y, rows };
}

// region deform for the source's bust: Vesper's chest is flatter. Front depth above Vesper's own chest line (+ ease) is
// pressed back, inside a window in height (under-bust to collar) and across (between the armpits), so sleeves stay.
export function chestTo(F, { cap = 0.104, keep = 0.15, y0 = 1.15, y1 = 1.34, x0 = 0.10, x1 = 0.15 } = {}) {
  const B = F.lm.bw, f = F.fr.f, l = F.fr.l, sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  return (p) => { const d = p.clone().sub(B.hips), x = Math.abs(d.dot(l)), z = d.dot(f); if (z <= cap) return;
    const wy = sm(y0, y0 + 0.05, p.y) * (1 - sm(y1 - 0.05, y1, p.y)), wx = 1 - sm(x0, x1, x), w = wy * wx; if (!w) return;
    p.addScaledVector(f, -(z - cap) * (1 - keep) * w); };
}

// the body read (his C on lsr-slice1-look-2): the A2 set was cut for Round 3A's feminine study, Vesper is a man.
// Three region deforms on top of chestTo, each matched to Vesper's own measures:
// 1. chest: the bust is pressed back (chestTo) and the hollow under it is filled toward an elliptic chest section, so the
//    front runs straight from the chest to the sash as Vesper's does; 2. waist: the pinch above the sash is let out
//    toward Vesper's waist width; 3. arms: the forearm and the sleeve over the upper arm are thickened about the bone
//    axis (Vesper's forearm is about 12% thicker than the source's), tapering to the wrist so the hands keep their size.
export function bodyTo(F, o = {}) {
  const B = F.lm.bw, f = F.fr.f, l = F.fr.l, press = chestTo(F, { x0: 0.14, x1: 0.19, ...(o.chest || {}) }), sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  const fill = o.fill ?? 0.9, zc = o.zc ?? 0.115, hx = o.hx ?? 0.19, fy0 = o.fy0 ?? 1.06, fy1 = o.fy1 ?? 1.37;
  const wk = o.waist ?? 0.2, wy0 = o.wy0 ?? 0.96, wy1 = o.wy1 ?? 1.08, wy2 = o.wy2 ?? 1.3;
  const fk = o.fore ?? 0.15, uk = o.upper ?? 0.16, ARMB = /Upperarm|Forearm|Hand|Finger|Thumb|Index|Mid|Ring|Pinky/;
  const armW = (i, sm2) => { const SI = sm2.geometry.attributes.skinIndex, SW = sm2.geometry.attributes.skinWeight; let a = 0; for (let c = 0; c < 4; c++) if (ARMB.test(sm2.skeleton.bones[SI.getComponent(i, c)]?.name || '')) a += SW.getComponent(i, c); return a; };
  const thick = (p, a, b, k, t0, t1) => { const ab = b.clone().sub(a), t = p.clone().sub(a).dot(ab) / ab.lengthSq(); if (t < -0.1 || t > 1) return false;
    const w = k * sm(-0.1, t0, t) * (1 - sm(t1, 1, t)); if (!w) return false; const q = a.clone().addScaledVector(ab, t); p.sub(q).multiplyScalar(1 + w).add(q); return true; };
  return (p, v, i, sm2) => {
    const aw = sm2 ? armW(i, sm2) : 0;
    if (aw > 0.5) { const s = p.clone().sub(B.hips).dot(l) >= 0 ? 'L' : 'R';
      if (!thick(p, B['elbow' + s], B['wrist' + s], fk * aw, 0.05, 0.75)) thick(p, B['shoulder' + s], B['elbow' + s], uk * aw, 0.25, 1.0); return; }
    press(p);
    const d = p.clone().sub(B.hips), x = d.dot(l), ax = Math.abs(x), z = d.dot(f);
    // waist: let the pinch out across, away from the centre line
    const ww = wk * sm(wy0, wy1, p.y) * (1 - sm(wy1 + 0.04, wy2, p.y)) * (1 - sm(0.16, 0.2, ax)) * (1 - aw * 2);
    if (ww > 0) p.addScaledVector(l, x * ww);
    // chest: inside the window the front surface is drawn toward an elliptic section of a flat male chest; layers keep
    // a share (keepK) of their own offset from it so the lapel and the wrap overlap do not collapse into one sheet
    if (z > 0.02 && ax < hx) { const zt = zc * Math.sqrt(1 - (ax / hx) ** 2), w = fill * sm(fy0, fy0 + 0.05, p.y) * (1 - sm(fy1 - 0.04, fy1, p.y)) * (1 - sm(hx - 0.04, hx, ax)) * (1 - aw * 2);
      if (w > 0) { const kk = o.keepK ?? 0.12, zn = zt + (z - zt) * kk; p.addScaledVector(f, (zn - z) * w); } }
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The dressed garment set as recipe parts. Region (height, bone axis, distance from the centre line) decides the role;
// the painted texture class only separates cloth from skin and light cloth from dark cloth inside a region.
// The A2 recipe is the garment as Tripo made it from Round 3A, so A2 is the identity and a recipe moves the garment
// by its difference from A2 (hem, flare, ease, sash h, tails, trousers loose, wrap ease) and repaints it by role.
export async function addDressParts(F) {
  if (F.dressParts) return F.dressParts;
  F.holder.updateMatrixWorld(true);
  const L = F.lm, B = L.bw, l = F.fr.l, f = F.fr.f, T0 = await texPixels(F.dress[0].material.map); F.T2 = T0;
  const out = [];
  for (const m of F.dress) {
    const T = m.userData.trou ? await texPixels(m.material.map) : T0;
    const G = m.geometry, P = G.attributes.position, UV = G.attributes.uv, I = G.index.array, n = P.count;
    const votes = Array.from({ length: n }, () => ({}));
    for (let t = 0; t < I.length; t += 3) { const a = I[t], b = I[t + 1], c = I[t + 2];
      const u = (UV.getX(a) + UV.getX(b) + UV.getX(c)) / 3, v = (UV.getY(a) + UV.getY(b) + UV.getY(c)) / 3;
      const cl = colourClass(sample(T, u, v)); for (const x of [a, b, c]) votes[x][cl] = (votes[x][cl] || 0) + 1; }
    const cls = votes.map(o => Object.entries(o).sort((x, y) => y[1] - x[1])[0]?.[0] || 'mid');
    const ccol = new Float32Array(n * 3), ccnt = new Float32Array(n);
    for (let t = 0; t < I.length; t += 3) { const u = (UV.getX(I[t]) + UV.getX(I[t + 1]) + UV.getX(I[t + 2])) / 3, w = (UV.getY(I[t]) + UV.getY(I[t + 1]) + UV.getY(I[t + 2])) / 3, cc = sample(T, u, w);
      for (const x of [I[t], I[t + 1], I[t + 2]]) { ccol[x * 3] += cc[0]; ccol[x * 3 + 1] += cc[1]; ccol[x * 3 + 2] += cc[2]; ccnt[x]++; } }
    const world = new Float32Array(n * 3), v = V();
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i); m.applyBoneTransform(i, v); v.applyMatrix4(m.matrixWorld); world.set([v.x, v.y, v.z], i * 3); }
    const role = new Array(n), fore = new Float32Array(n);
    for (let i = 0; i < n; i++) { v.fromArray(world, i * 3); const k = Math.max(1, ccnt[i]); v.userData = { c: [ccol[i * 3] / k, ccol[i * 3 + 1] / k, ccol[i * 3 + 2] / k] }; const r = m.userData.trou ? trouRole(F, v, cls[i]) : dressRole(F, v, cls[i]); role[i] = r.role; fore[i] = r.fore; }
    // a UV seam splits a vertex into copies at one position; the copies must take one role, or a deform opens the seam
    { const groups = new Map(); for (let i = 0; i < n; i++) { const k = [0, 1, 2].map(c => Math.round(world[i * 3 + c] * 2e4)).join(','); (groups.get(k) || groups.set(k, []).get(k)).push(i); }
      for (const g of groups.values()) { if (g.length < 2) continue; const cnt = {}; for (const i of g) cnt[role[i]] = (cnt[role[i]] || 0) + 1; const r = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0]; for (const i of g) role[i] = r; } }
    const col = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const k = Math.max(1, ccnt[i]); col.set([ccol[i * 3] / k, ccol[i * 3 + 1] / k, ccol[i * 3 + 2] / k], i * 3); }
    out.push({ m, T, col, idx: 100, group: 'body', dress: true, trou: !!m.userData.trou, cls, role, fore, world, pos0: P.array.slice() });
  }
  F.dressParts = out; F.parts.push(...out);
  return out;
}
// the second garment (trousers to the waist): below the knee it is read like the first; above, it is all trousers
function trouRole(F, p, cl) {
  if (p.y < F.lm.kneeY - 0.08) return dressRole(F, p, cl);
  return { role: cl === 'skin' ? 'skin' : 'trousers', fore: 0 };
}
function dressRole(F, p, cl) {
  const L = F.lm, B = L.bw, d = p.clone().sub(B.hips), x = d.dot(F.fr.l), z = d.dot(F.fr.f);
  // arms: nearer an upper-arm or forearm axis than the torso allows
  for (const s of ['L', 'R']) {
    const a = axisDist(p, B['shoulder' + s], B['elbow' + s]), b = axisDist(p, B['elbow' + s], B['wrist' + s]);
    const da = p.distanceTo(a.o), db = p.distanceTo(b.o), side = Math.sign(x) === (s === 'L' ? 1 : -1);
    if (side && Math.abs(x) > 0.15 && p.y < B['shoulder' + s].y + 0.02 && Math.min(da, db) < 0.1) {
      if (cl === 'skin') return { role: 'skin', fore: b.t };
      if (db < 0.07 && b.t > 0.25) return { role: cl === 'light' ? 'sleeve' : 'bracer', fore: b.t };
      return { role: 'sleeve', fore: 0 };
    }
  }
  if (cl === 'skin') return { role: p.y < B.neck.y - 0.03 && p.y > L.waistY ? 'keep' : 'skin', fore: 0 }; // the pendant's cord is skin-coloured paint on the chest
  // inside a region, the painted texel only says light or dark cloth, warm (wraps, bracers) or cool (slate trousers, sash)
  const c = p.userData?.c || [0.5, 0.5, 0.5], lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], warm = c[0] > c[2] + 0.02, light = lum > 0.45;
  if (p.y < L.ankleY + 0.045 || (p.y < L.ankleY + 0.08 && lum < 0.2)) return { role: 'shoe', fore: 0 };
  if (p.y < L.kneeY - 0.08) return { role: warm ? (lum < 0.25 ? 'band' : 'wrap') : 'trousers', fore: 0 };
  // slate cloth is cool; a warm dark texel on the robe or skirt is the robe's own painted shadow
  const slate = !light && !warm;
  if (Math.abs(p.y - L.waistY) < 0.055 && slate) return { role: 'sash', fore: 0 };
  if (p.y > L.waistY) return { role: slate ? 'trim' : 'robe', fore: 0 };
  if (slate && Math.abs(x) < 0.1 && z > 0.085 && p.y > L.kneeY + 0.12) return { role: 'tail', fore: 0 };
  if (slate || (!light && p.y < L.hipY - 0.05)) return { role: 'trousers', fore: 0 };
  return { role: 'skirt', fore: 0 };
}
export function applyDressRecipe(F, R, base = A2) {
  F.resetAll(); F.recipe = R; F.drape0 = null;
  const parts = F.dressParts;
  for (const pt of parts) { pt.m.geometry.attributes.position.array.set(pt.pos0); pt.m.geometry.attributes.position.needsUpdate = true; pt.m.geometry.computeVertexNormals(); }
  if (R) deformDress(F, R, base);
  for (const pt of parts) { pt.m.geometry.computeVertexNormals(); pt.m.geometry.computeBoundingSphere(); }
  paintDress(F, R);
  F.holder.updateMatrixWorld(true);
}
function deformDress(F, R, A) {
  const L = F.lm, B = L.bw, parts = F.dressParts, sideOf = p => (p.clone().sub(B.hips).dot(F.fr.l) >= 0 ? 'L' : 'R');
  let hem0 = 9, sTop = -9, sBot = 9;
  for (const pt of parts) for (let i = 0; i < pt.role.length; i++) { const y = pt.world[i * 3 + 1], r = pt.role[i];
    if (r === 'skirt') hem0 = Math.min(hem0, y); if (r === 'sash') { sTop = Math.max(sTop, y); sBot = Math.min(sBot, y); } }
  F.measured = { hem0: hem0 / STATURE, sashH: sTop - sBot };
  const top = L.waistY, hemY = top - (top - hem0) * ((top / STATURE - R.robe.hem) / (top / STATURE - A.robe.hem)), kHem = (top - hemY) / (top - hem0);
  const sashC = (sTop + sBot) / 2, kSash = R.sash.h / A.sash.h, tailK = R.sash.tails / A.sash.tails;
  const ease = R.robe.ease - A.robe.ease, flare = R.robe.flare - A.robe.flare, loose = R.trousers.loose - A.trousers.loose, wrapE = R.legwraps.ease - A.legwraps.ease;
  const tmp = V(), inv = new THREE.Matrix4();
  for (const pt of parts) {
    const P = pt.m.geometry.attributes.position, N = pt.m.geometry.attributes.normal; inv.copy(pt.m.matrixWorld).invert();
    for (let i = 0; i < P.count; i++) {
      const r = pt.role[i], p = V().fromArray(pt.world, i * 3), q = p.clone(), s = sideOf(p);
      const n = V().fromBufferAttribute(N, i).transformDirection(pt.m.matrixWorld);
      if ((r === 'skirt' || r === 'tail' || r === 'trim') && q.y < top) {
        if (r !== 'tail') q.y = top - (top - q.y) * kHem; // the sash tails hang from the sash, not from the hem
        if (r !== 'tail') { const d = V(q.x - B.hips.x, 0, q.z - B.hips.z), depth = Math.max(0, (top - q.y) / (top - hemY)); q.addScaledVector(d, flare * 4 * depth); }
        if (r === 'tail' && q.y < sBot) q.y = sBot - (sBot - q.y) * tailK;
      }
      if (r === 'sash') q.y = sashC + (q.y - sashC) * kSash;
      if (ease && (r === 'robe' || r === 'skirt' || r === 'trim' || r === 'sleeve')) q.addScaledVector(n, ease);
      if (r === 'trousers' && loose) { const { t, o } = axisDist(q, B['hip' + s], B['ankle' + s]); const d = q.clone().sub(o); d.y = 0; const bell = Math.sin(Math.PI * Math.min(1, t * 1.15)); q.addScaledVector(d.normalize(), loose * bell); }
      if ((r === 'wrap' || r === 'band') && wrapE) { const { o } = axisDist(q, B['knee' + s], B['ankle' + s]); const d = q.clone().sub(o); d.y = 0; q.addScaledVector(d.normalize(), wrapE); }
      if (q.distanceToSquared(p) > 1e-12) { tmp.copy(q).applyMatrix4(inv); P.setXYZ(i, tmp.x, tmp.y, tmp.z); }
    }
    P.needsUpdate = true;
  }
}
// palette: value from the painted texel, hue from the recipe colour of the role; skin takes Vesper's own skin colour
const DROLE = { robe: 1, sleeve: 1, skirt: 1, trim: 2, sash: 4, tail: 4, trousers: 5, wrap: 6, band: 7, shoe: 8, bracer: 9, skin: 10 };
function avgClass(T, parts, want, useT) { const acc = [0, 0, 0]; let n = 0;
  for (const pt of parts) { const UV = pt.m.geometry.attributes.uv; for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === want) { const c = sample(pt.T || useT, UV.getX(i), UV.getY(i)); if (colourClass(c) !== 'skin') continue; acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++; } }
  return new THREE.Color(acc[0] / n, acc[1] / n, acc[2] / n); }
function mean3(F) { if (F.mean3) return F.mean3; const acc = Array.from({ length: 11 }, () => [0, 0, 0, 0]);
  for (const q of F.dressParts) { const UV = q.m.geometry.attributes.uv, used = new Uint8Array(q.role.length); for (const i of q.m.geometry.index.array) used[i] = 1;
    for (let i = 0; i < q.role.length; i++) { const r = DROLE[q.role[i]]; if (!r || !used[i]) continue; const c = new THREE.Color(...sample(q.T || F.T2, UV.getX(i), UV.getY(i))).convertSRGBToLinear(); const a = acc[r]; a[0] += c.r; a[1] += c.g; a[2] += c.b; a[3]++; } }
  return F.mean3 = acc.map(a => a[3] ? new THREE.Color(a[0] / a[3], a[1] / a[3], a[2] / a[3]) : null); }
function paintDress(F, R) {
  for (const pt of F.dressParts) {
    if (!pt.mat0) pt.mat0 = pt.m.material;
    if (!R) { pt.m.material = pt.mat0; continue; }
    const G = pt.m.geometry, n = pt.role.length, rid = new Float32Array(n);
    for (let i = 0; i < n; i++) rid[i] = DROLE[pt.role[i]] ?? 0;
    G.setAttribute('lsRole', new THREE.BufferAttribute(rid, 1));
    { const J = new Float32Array(n), I = G.index.array; // the faces that join the skirt's hem to the trousers
      for (let t = 0; t < I.length; t += 3) { const r = [0, 1, 2].map(k => pt.role[I[t + k]]); if (r.includes('trousers') && (r.includes('skirt') || r.includes('trim'))) for (let k = 0; k < 3; k++) J[I[t + k]] = 1; }
      G.setAttribute('lsJoin', new THREE.BufferAttribute(J, 1)); }
    { const K = new Float32Array(n); if (F.split && !pt.trou) for (let i = 0; i < n; i++) K[i] = pt.role[i] === 'skirt' ? 1 : 0; G.setAttribute('lsSkirt', new THREE.BufferAttribute(K, 1)); }
    { const B = F.lm.bw, ch = new Float32Array(n), sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let i = 0; i < n; i++) { const p = V().fromArray(pt.world, i * 3), d = p.clone().sub(B.hips), x = Math.abs(d.dot(F.fr.l)), z = d.dot(F.fr.f);
        const CW = globalThis.DR_CHESTWIN || [1.08, 1.14, 1.32, 1.37, 0.15, 0.2]; ch[i] = z > 0.02 ? sm(CW[0], CW[1], p.y) * (1 - sm(CW[2], CW[3], p.y)) * (1 - sm(CW[4], CW[5], x)) : 0; }
      G.setAttribute('lsChest', new THREE.BufferAttribute(ch, 1)); }
    G.setAttribute('lsRest', new THREE.BufferAttribute(new Float32Array(pt.world), 3));
    const CP = cordParams();
    const m3t = mean3(F)[5], trou = m3t ? new THREE.Color(Math.min(1, m3t.r * 1.5 + 0.02), Math.min(1, m3t.g * 1.5 + 0.02), Math.min(1, m3t.b * 1.5 + 0.02)).multiply(new THREE.Color(0.98, 0.97, 1.02)) : new THREE.Color(0.05, 0.05, 0.05);
    const m3 = mean3(F), robeL = m3[1] ? 0.2126 * m3[1].r + 0.7152 * m3[1].g + 0.0722 * m3[1].b : 0.4;
    // the texture is sRGB; the shader works on linear diffuse, so reference values are converted
    if (!F.skinPair) { const vs = avgClass(F.T, F.parts.filter(p => !p.dress && p.group === 'arm'), 'skin', F.T), ds = avgClass(F.T2, F.dressParts, 'skin', F.T2);
      F.skinPair = [vs.clone().convertSRGBToLinear(), ds.clone().convertSRGBToLinear()]; }
    const col = c => new THREE.Color(c); // three converts hex to linear (ColorManagement)
    const skinV = F.skinPair[0].clone().multiplyScalar(globalThis.DR_VEESKIN ?? 1); // the V's skin: Vesper's own
    // A2 is the garment as Tripo painted it from Round 3A, so A2 leaves the paint as made; another recipe moves each role
    // by the ratio of its colour to the A2 colour. Skin takes Vesper's own skin.
    const A = A2, rat = (a, b) => { const x = col(a), y = col(b); return new THREE.Color(Math.min(3, x.r / Math.max(y.r, 1e-3)), Math.min(3, x.g / Math.max(y.g, 1e-3)), Math.min(3, x.b / Math.max(y.b, 1e-3))); };
    const sk = F.skinPair, skinR = new THREE.Color(sk[0].r / sk[1].r, sk[0].g / sk[1].g, sk[0].b / sk[1].b);
    const target = [null, rat(R.robe.color, A.robe.color), rat(R.robe.trim, A.robe.trim), rat(R.robe.underwrap, A.robe.underwrap), rat(R.sash.color, A.sash.color), rat(R.trousers.color, A.trousers.color), rat(R.legwraps.color, A.legwraps.color), rat(R.legwraps.band, A.legwraps.band), rat(R.shoes.color, A.shoes.color), rat(R.robe.bracer, A.robe.bracer), skinR];
    const meanL = new Array(11).fill(1);
    const m = pt.mat0.clone(); m.roughness = 0.9; m.metalness = 0; m.flatShading = pt.mat0.flatShading;
    if (F.split) m.side = THREE.DoubleSide; // Tripo wound some skirt faces inward; with trousers under it, a culled face shows them
    m.onBeforeCompile = sh => {
      sh.uniforms.lsT = { value: target.map(c => c || new THREE.Color(0, 0, 0)) }; sh.uniforms.lsMean = { value: meanL }; sh.uniforms.lsLift = { value: globalThis.DR_LIFT ?? 1 }; sh.uniforms.lsRobeL = { value: robeL }; sh.uniforms.lsHemMoved = { value: R.robe.hem !== A2.robe.hem ? 1 : 0 }; sh.uniforms.lsTrou = { value: trou }; sh.uniforms.lsRobeM = { value: m3[1] || new THREE.Color(0.4, 0.35, 0.3) }; sh.uniforms.lsSkinV = { value: skinV };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lsRole; attribute float lsChest; attribute float lsJoin; attribute float lsSkirt; attribute vec3 lsRest; varying vec3 vRest; flat varying float vRole; varying float vChest; varying float vJoin; varying float vSkirt;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRole = lsRole; vChest = lsChest; vJoin = lsJoin; vSkirt = lsSkirt; vRest = lsRest;')
        // the layer bias: the skirt is drawn as if `lsBias` nearer the eye (depth only, it stays where it is on screen), so
        // where the coarse skirt and the coarse trousers cut into each other the skirt's own hem draws the line, not the
        // sawtooth where two meshes cross; a thigh more than lsBias in front of the skirt still shows
        .replace('#include <project_vertex>', '#include <project_vertex>\nif (lsSkirt > 0.5 && lsBias > 0.0) { mvPosition.xyz *= max(0.0, 1.0 - lsBias / length(mvPosition.xyz)); gl_Position = projectionMatrix * mvPosition; }')
        .replace('#include <common>', '#include <common>\nuniform float lsBias;');
      sh.uniforms.lsBias = { value: globalThis.DR_SKIRTBIAS ?? 0.03 };
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lsT[11]; uniform float lsMean[11]; uniform float lsLift; uniform float lsRobeL; uniform float lsHemMoved; uniform vec3 lsTrou; uniform vec3 lsRobeM; uniform vec3 lsSkinV; flat varying float vRole; varying float vChest; varying float vJoin; varying float vSkirt; varying vec3 vRest;' + (globalThis.DR_CORD === false ? '' : cordGLSL(CP)))
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          int rl = int(floor(vRole + 0.5));
          float vee = ${globalThis.DR_CORD === false ? '-1.0' : 'lsVee(vRest)'};
          // the lapel bands take a slate texel, so the grade and the recipe's trim colour below treat them as Tripo's slate
          bool jade = diffuseColor.g > diffuseColor.r * 1.08 && diffuseColor.g > diffuseColor.b * 1.08;
          if (vee > 0.5 && vSkirt < 0.5 && !jade) diffuseColor.rgb = vec3(0.05, 0.05, 0.058);
          // the cut skirt: Tripo painted the trousers it once covered onto the skirt's inside and its back; dark texels on
          // the skirt piece take the robe's mean colour at a shadowed value
          if (vSkirt > 0.5) { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722)), rl0 = dot(lsRobeM, vec3(0.2126, 0.7152, 0.0722));
            diffuseColor.rgb = mix(c, lsRobeM * clamp(lum / max(rl0, 1e-3), 0.86, 1.0), 1.0 - smoothstep(rl0 * 0.5, rl0 * 0.8, lum)); }
          // the texel says slate or not: a cool dark texel in a robe or wrap region is slate cloth (the lapel band, the
          // trouser puff over the wraps), so it takes the trim or the trousers colour of the recipe
          float slateW; { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float warm = clamp((c.r - c.b) / max(lum, 1e-3) * 1.5, 0.0, 1.0); slateW = (1.0 - smoothstep(0.10, 0.24, lum)) * (1.0 - warm); }
          // grade to Round 3A: Tripo painted the slate cloth (trousers, sash, collar trim) near black; 3A draws it as a
          // neutral charcoal. Cool dark texels are lifted to that grey, warm darks (bracers, shoes, wrap bands) are not.
          { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float warm = clamp((c.r - c.b) / max(lum, 1e-3) * 1.5, 0.0, 1.0), w = (1.0 - smoothstep(0.03, 0.11, lum)) * (1.0 - warm) * lsLift;
            diffuseColor.rgb = mix(c, (vec3(lum) * 2.2 + 0.045) * vec3(0.98, 0.97, 1.02), w * (1.0 - step(0.5, vSkirt))); }
          // the chest: Tripo painted a bust's light and shadow; inside the chest window the robe's painted value is pulled
          // toward the robe's mean so Vesper's flatter chest is not drawn back in by paint (green texels are the pendant and slate is the lapel: both kept)
          if (vChest > 0.0 && rl == 1 && diffuseColor.g < diffuseColor.r * 1.02) { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb *= mix(1.0, clamp(lsRobeL / max(lum, 1e-3), 0.4, 2.5), vChest * (1.0 - slateW) * ${(globalThis.DR_CHESTPAINT ?? 1.0).toFixed(3)}); }
          // a moved hem stretches the faces that join it to the trousers: they take the trousers' colour
          if (lsHemMoved > 0.5 && vJoin > 0.99) diffuseColor.rgb = lsTrou;
          else if (rl > 0) {
            vec3 t = lsT[rl];
            if (rl == 1 && vSkirt < 0.5) t = mix(t, lsT[2], slateW);
            else if (rl == 6 || rl == 7) t = mix(t, lsT[5], slateW);
            diffuseColor.rgb *= t;
          }
          // inside the V the garment shows skin (the pendant's green texels are kept), then the cord over it
          if (vee > -0.5 && vee < 0.5 && !jade) diffuseColor.rgb = lsSkinV;
          ${globalThis.DR_CORD === false ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, lsCordC, lsCord(vRest));'}
        }`);
    };
    m.customProgramCacheKey = () => 'lsdress7' + JSON.stringify(globalThis.DR_CORD ?? 1);
    pt.m.material = m;
  }
}
export function debugDressRoles(F) {
  const C = { skin: '#e9a', robe: '#eee', sleeve: '#fc9', skirt: '#cc8', trim: '#335', sash: '#36c', tail: '#3cf', trousers: '#444', wrap: '#a83', band: '#630', shoe: '#111', bracer: '#c0c' };
  for (const pt of F.dressParts) { const n = pt.role.length, c = new Float32Array(n * 3), k = new THREE.Color();
    for (let i = 0; i < n; i++) { k.set(C[pt.role[i]] || '#f0f'); c.set([k.r, k.g, k.b], i * 3); }
    pt.m.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); pt.m.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); }
}
// Round 3A's neckline (his note on lsr-slice1-look-3, "the neck has a number of problems"): skin inside the V down to
// the pendant, a thin cord from each side of the neck to the pendant, and BOTH lapels trimmed dark. Tripo painted one
// dark lapel and a skin flap with the cord on it, which the body fit stretched into a wide ribbon. These are painted in
// rest space (x, y on the front) so the lines stay thin whatever the faces under them do. Tune with DR_CORD.
export function cordParams() { const d = { a: [-0.031, 1.418], b: [0.035, 1.418], e: [0.002, 1.322], w: 0.0017, col: '#b06a2a', vl: [-0.044, 1.428], vr: [0.048, 1.428], va: [0.002, 1.31], lw: 0.028, top: 1.445 };
  // measured on Vesper in the A2 set: neck centre x 0.002, radius 0.046; the pendant's top at (0.002, 1.33) once centred
  return Object.assign(d, globalThis.DR_CORD || {}); }
export function cordGLSL(C) { const f = v => v.toFixed(4), v2 = a => `vec2(${f(a[0])}, ${f(a[1])})`, c = new THREE.Color(C.col);
  return `
  float lsSeg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }
  float lsCord(vec3 p) { if (p.z < 0.0 || p.y < ${f(C.e[1] - 0.01)} || p.y > ${f(C.top)}) return 0.0; float d = min(lsSeg(p.xy, ${v2(C.a)}, ${v2(C.e)}), lsSeg(p.xy, ${v2(C.b)}, ${v2(C.e)}));
    return 1.0 - smoothstep(${f(C.w * 0.6)}, ${f(C.w)}, d); }
  // -1 outside the neckline, 0 inside the V (skin), 1 on a lapel band (both are painted, so they match in width and edge)
  float lsVee(vec3 p) { if (p.z < 0.0 || p.y > ${f(C.top)} || p.y < ${f(C.va[1] - 0.012)}) return -1.0;
    float xl = mix(${f(C.va[0])}, ${f(C.vl[0])}, (p.y - ${f(C.va[1])}) / ${f(C.vl[1] - C.va[1])}), xr = mix(${f(C.va[0])}, ${f(C.vr[0])}, (p.y - ${f(C.va[1])}) / ${f(C.vr[1] - C.va[1])});
    if (p.y > ${f(C.va[1])} && p.x > xl && p.x < xr) return 0.0; if (p.x >= xr && p.x < xr + ${f(C.lw)}) return 1.0; if (p.x <= xl && p.x > xl - ${f(C.lw)}) return 1.0; return -1.0; }
  const vec3 lsCordC = vec3(${f(c.r)}, ${f(c.g)}, ${f(c.b)});`; }
// Round 3A's collar: the dark band of the lapels carries on up round the sides and back of the neck to `top`, a stand
// collar (Wendell 2026-12-01: "the cloth that should be going up the neck in the reference isn't"). Outside the V it is
// painted the lapel's slate on Vesper's neck; `col` is the lapel as rendered, `soft` the edge.
export function collarParams() { return Object.assign({ top: 1.44, soft: 0.003, col: '#4a4b52', front: 0.04 }, globalThis.DR_COLLAR || {}); }
function collarGLSL() { if (globalThis.DR_COLLAR === false || globalThis.DR_CORD === false) return ''; const C = collarParams(), c = new THREE.Color(C.col);
  return `
        { float vq = lsVee(vRest); bool front = vRest.z > ${C.front.toFixed(4)} && vq < 0.5 && vq > -0.5;
          if (!front) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${c.r.toFixed(4)}, ${c.g.toFixed(4)}, ${c.b.toFixed(4)}), 1.0 - smoothstep(${(C.top - C.soft).toFixed(4)}, ${C.top.toFixed(4)}, vRest.y)); }`; }
// Vesper's own stand collar sits above the A2 neckline, which Round 3A draws open to the skin: it is painted as his neck
export function paintNeck(F, R) {
  const B = F.lm.bw;
  for (const pt of F.parts) {
    if (pt.dress || pt.group !== 'head') continue;
    if (!pt.matN) pt.matN = pt.m.material;
    if (!R) { pt.m.material = pt.matN; continue; }
    const n = pt.role.length, flag = new Float32Array(n); let any = 0;
    for (let i = 0; i < n; i++) { const y = pt.world[i * 3 + 1], c = pt.cls[i]; if ((c !== 'skin' && c !== 'dark' && y < B.neck.y + 0.08) || pt.role[i] === 'neckskin' || false) { flag[i] = 1; any++; }  else if (y < B.neck.y + 0.14) { flag[i] = 0.25; any++; } }
    if (!any) continue;
    pt.m.geometry.setAttribute('lsNeck', new THREE.BufferAttribute(flag, 1));
    // the neck's front below the jaw is painted by height in the fragment (rest height and depth are linear across a
    // face, so the edge is a smooth line, not the zigzag of per-vertex flags on low-poly faces)
    const yz = new Float32Array(n * 2); for (let i = 0; i < n; i++) { yz[i * 2] = pt.world[i * 3 + 1]; yz[i * 2 + 1] = pt.world[i * 3 + 2]; } pt.m.geometry.setAttribute('lsYZ', new THREE.BufferAttribute(yz, 2)); pt.m.geometry.setAttribute('lsRest', new THREE.BufferAttribute(new Float32Array(pt.world), 3));
    // the paint takes the neck's own skin (its texture is darker than the arms'), so the painted collar meets it without a seam
    let t = F.skinPair ? F.skinPair[0].clone() : new THREE.Color(R.robe.underwrap);
    { const UV = pt.m.geometry.attributes.uv, a = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i++) { const y = pt.world[i * 3 + 1]; if (pt.cls[i] !== 'skin' || y < B.neck.y + 0.06 || y > B.neck.y + 0.1 || pt.world[i * 3 + 2] < B.neck.z) continue; const c = new THREE.Color(...sample(F.T, UV.getX(i), UV.getY(i))).convertSRGBToLinear(); a[0] += c.r; a[1] += c.g; a[2] += c.b; k++; }
      if (k > 5 && globalThis.DR_NECKTONE !== false) t = new THREE.Color(a[0] / k, a[1] / k, a[2] / k); pt.neckTone = k; }
    const m = pt.matN.clone();
    const NP = globalThis.DR_NECKPAINT || [0.0, 0.07, 0.0]; m.onBeforeCompile = sh => { sh.uniforms.lsU = { value: t }; sh.uniforms.lsP = { value: new THREE.Vector3(B.neck.y + NP[0], B.neck.y + NP[1], B.neck.z + NP[2]) };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lsNeck; attribute vec2 lsYZ; attribute vec3 lsRest; varying float vNeck; varying vec2 vYZ; varying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvNeck = lsNeck; vYZ = lsYZ; vRest = lsRest;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lsU; uniform vec3 lsP; varying float vNeck; varying vec2 vYZ; varying vec3 vRest;' + (globalThis.DR_CORD === false ? '' : cordGLSL(cordParams()))).replace('#include <map_fragment>', `#include <map_fragment>
        float lsW = clamp((vNeck - 0.25) / 0.75, 0.0, 1.0); if (vNeck > 0.01 && diffuseColor.b > diffuseColor.r * 1.05) lsW = 1.0; lsW = max(lsW, (1.0 - smoothstep(lsP.x, lsP.y, vYZ.x)) * smoothstep(lsP.z, lsP.z + 0.02, vYZ.y)); float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = mix(diffuseColor.rgb, lsU * clamp(lum / 0.12, 0.88, 1.0), lsW);${globalThis.DR_CORD === false ? '' : ` // Vesper's own collar flap lies in the garment's V facing up, so it catches the key light as a pale wedge; below the
        // neck's base it takes a shade of the neck tone, close to the garment's skin-painted V around it
        if (lsVee(vRest) > -0.5 && lsVee(vRest) < 0.5 && vRest.y < ${(globalThis.DR_FLAPCUT ?? 1.405).toFixed(3)} && vRest.z > 0.03) diffuseColor.rgb = lsU * ${(globalThis.DR_FLAPK ?? 0.8).toFixed(3)};
        diffuseColor.rgb = mix(diffuseColor.rgb, lsCordC, lsCord(vRest));${collarGLSL()}`}`); };
    m.customProgramCacheKey = () => 'lsneck8' + JSON.stringify(globalThis.DR_CORD ?? 1) + JSON.stringify(globalThis.DR_COLLAR ?? 1); pt.m.material = m;
  }
}
// The crotch of a Tripo rig hangs between the thighs: its vertices are split between both thigh bones, so a wide stance
// pulls it down into a web. Near the centre line under the hips, part of the weight is handed to the hip bone.
export function crotchFix(F, { a = 0.7, xw = 0.09, top = 0.0, bot = 0.28 } = {}) {
  const B = F.lm.bw, sk = F.meshes[0].skeleton, hip = sk.bones.findIndex(b => b.name === 'Hip');
  const thighs = new Set(['L_Thigh', 'R_Thigh', 'L_Calf', 'R_Calf'].map(n => sk.bones.findIndex(b => b.name === n)));
  const sm = (e0, e1, t) => { t = Math.min(1, Math.max(0, (t - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  let n = 0;
  for (const pt of F.dressParts) { const G = pt.m.geometry, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight;
    for (let i = 0; i < pt.role.length; i++) { const p = V().fromArray(pt.world, i * 3), d = p.clone().sub(B.hips), x = Math.abs(d.dot(F.fr.l)), dy = B.hips.y - p.y;
      const skirt = pt.role[i] === 'skirt' || pt.role[i] === 'tail';
      // the skirt panels hang from the hips (his 2026-11-02 ruling keeps the old skirt a plate in horse stance): most of
      // their thigh weight goes to the hip bone, less toward the sides where the skirt must follow the leg
      const k = skirt ? ((globalThis.DR_SKK ?? 0) ? globalThis.DR_SKK * (1 - sm(0.1, 0.2, x)) : 0) : (dy < top || dy > bot) ? 0 : a * (1 - sm(xw * 0.4, xw, x)) * (1 - sm(bot * 0.6, bot, dy)); if (k <= 0) continue;
      const ws = [0, 1, 2, 3].map(c => [SI.getComponent(i, c), SW.getComponent(i, c)]); const tw = ws.filter(([b]) => thighs.has(b)).reduce((s, [, w]) => s + w, 0); if (tw < 0.3) continue;
      // move k of the thigh weight to the hip bone (into the weakest slot, or merged if hip is already there)
      const take = tw * k; for (const e of ws) if (thighs.has(e[0])) e[1] *= 1 - k;
      const h = ws.find(e => e[0] === hip); if (h) h[1] += take; else { ws.sort((p1, p2) => p1[1] - p2[1]); ws[0] = [hip, take + ws[0][1] * 0]; }
      const s = ws.reduce((q, [, w]) => q + w, 0); ws.forEach(([b, w], c) => { SI.setComponent(i, c, b); SW.setComponent(i, c, w / s); }); n++; }
    SI.needsUpdate = SW.needsUpdate = true; }
  return n;
}

// Write a vertex so it renders at a world position under its current weights and the current pose (the loaded pose of a
// Tripo rig is not its bind pose, so new weights or a world-space move must be solved through the blended bone matrix)
const _m = new THREE.Matrix4(), _b = new THREE.Matrix4(), _s = new THREE.Matrix4();
export function setWorld(m, i, w) {
  const sk = m.skeleton, SI = m.geometry.attributes.skinIndex, SW = m.geometry.attributes.skinWeight; _s.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  for (let c = 0; c < 4; c++) { const x = SW.getComponent(i, c); if (!x) continue; const k = SI.getComponent(i, c); _b.multiplyMatrices(sk.bones[k].matrixWorld, sk.boneInverses[k]);
    for (let e = 0; e < 16; e++) _s.elements[e] += _b.elements[e] * x; }
  _m.copy(m.matrixWorld).multiply(m.bindMatrixInverse).multiply(_s).multiply(m.bindMatrix).invert();
  const v = w.clone().applyMatrix4(_m); m.geometry.attributes.position.setXYZ(i, v.x, v.y, v.z);
}

// ---------------------------------------------------------------------------------------------------------------
// Two pieces instead of one shell (his A on lsr-slice1-look-1): the legs come from the second Tripo garment (full
// trousers to the waist), and the first garment keeps only what lies above the legs: robe, sash, tails and the skirt,
// cut where it was stitched to its trousers. The skirt then hangs from the hips: its weight goes from the hip bone at
// the sash toward each thigh by depth, the two sides blended across the centre line like cloth.
export function splitPieces(F, { a = 0.85, xw = 0.08, blend = 0.22, pw = 1.2 } = {}) {
  const LEG = new Set(['trousers', 'wrap', 'band', 'shoe']), L = F.lm, B = L.bw;
  const sk = F.meshes[0].skeleton, bi = n => sk.bones.findIndex(b => b.name === n);
  const HIP = bi('Hip'), TL = bi('L_Thigh'), TR = bi('R_Thigh');
  const sm = (e0, e1, t) => { t = Math.min(1, Math.max(0, (t - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  let hem0 = 9; for (const pt of F.dressParts) if (!pt.trou) for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === 'skirt') hem0 = Math.min(hem0, pt.world[i * 3 + 1]);
  // the trousers' rest positions and weights, for the skirt to borrow
  let TW = null;
  { const pts = []; for (const pt of F.dressParts) { if (!pt.trou) continue; const SI = pt.m.geometry.attributes.skinIndex, SW = pt.m.geometry.attributes.skinWeight;
      for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === 'trousers') { const w = new Map(); for (let c = 0; c < 4; c++) { const x2 = SW.getComponent(i, c); if (x2) w.set(SI.getComponent(i, c), (w.get(SI.getComponent(i, c)) || 0) + x2); } pts.push([pt.world[i * 3], pt.world[i * 3 + 1], pt.world[i * 3 + 2], w]); } }
    if (pts.length) TW = { near(p) { let best = null, bd = 1e9; for (const q of pts) { const d = (q[0] - p.x) ** 2 + (q[1] - p.y) ** 2 * 4 + (q[2] - p.z) ** 2; if (d < bd) { bd = d; best = q[3]; } } return best; } }; }
  F.split = true; const top = L.waistY - 0.03; let cut = 0, rw = 0, back = 0;
  // the trousers carry no arm weight at all: a sliver of it sends trouser faces up with the arms in a raised pose
  { const AR = /Upperarm|Forearm|Hand|Finger|Thumb|Index|Mid|Ring|Pinky|Clavicle/;
    for (const pt of F.dressParts) { if (!pt.trou) continue; const SI = pt.m.geometry.attributes.skinIndex, SW = pt.m.geometry.attributes.skinWeight;
      for (let i = 0; i < pt.role.length; i++) { let s = 0, a = 0; for (let c = 0; c < 4; c++) { const w = SW.getComponent(i, c); if (!w) continue; if (AR.test(sk.bones[SI.getComponent(i, c)]?.name || '')) { a += w; SW.setComponent(i, c, 0); } else s += w; }
        if (!a) continue; if (s < 1e-4) { SI.setComponent(i, 0, HIP); SW.setComponent(i, 0, 1); s = 1; } for (let c = 0; c < 4; c++) SW.setComponent(i, c, SW.getComponent(i, c) / s); setWorld(pt.m, i, V().fromArray(pt.world, i * 3)); }
      SI.needsUpdate = SW.needsUpdate = true; pt.m.geometry.attributes.position.needsUpdate = true; } }
  for (const pt of F.dressParts) {
    if (pt.trou) continue;
    // in the first garment, only slate cloth below the skirt's top is trousers: the skirt's own shadow is warm beige
    const SI0 = pt.m.geometry.attributes.skinIndex, SW0 = pt.m.geometry.attributes.skinWeight, ARMB = /Upperarm|Forearm|Hand|Finger|Thumb|Index|Mid|Ring|Pinky/;
    const armW = i => { let a = 0; for (let c = 0; c < 4; c++) if (ARMB.test(sk.bones[SI0.getComponent(i, c)]?.name || '')) a += SW0.getComponent(i, c); return a; };
    // the hands hang beside the thighs; Tripo also gave the skirt beside them arm weight, which in horse stance drags that
    // cloth forward with the arms into a shelf. Only skin-coloured texels or texels at the wrist stay hand
    const isHand = i => { const p = V().fromArray(pt.world, i * 3); return armW(i) > (globalThis.DR_HANDW ?? 0.6) || pt.cls[i] === 'skin' || p.distanceTo(B.wristL) < 0.07 || p.distanceTo(B.wristR) < 0.07; };
    const hand = new Uint8Array(pt.role.length); for (let i = 0; i < pt.role.length; i++) if (armW(i) > 0.1 && isHand(i)) hand[i] = 1;
    for (let i = 0; i < pt.role.length; i++) if (hand[i] && LEG.has(pt.role[i])) pt.role[i] = 'skin';
    // the one-shell garment has no cloth under its skirt, so any dark texel above the skirt's local hem is the skirt
    // painted dark (Tripo drew the trousers through it): the hem height per 10 degrees around the hips
    const ang = p => { const d = p.clone().sub(B.hips); return Math.floor(((Math.atan2(d.dot(F.fr.l), d.dot(F.fr.f)) + Math.PI) / (2 * Math.PI)) * 36) % 36; };
    const hemA = new Array(36).fill(9); for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === 'skirt') { const p = V().fromArray(pt.world, i * 3), k = ang(p); hemA[k] = Math.min(hemA[k], p.y); }
    for (let k = 0; k < 36; k++) if (hemA[k] > 8) hemA[k] = Math.min(hemA[(k + 35) % 36], hemA[(k + 1) % 36]);
    // ...and only on the outer shell: the stitched crotch bridge inside it lies nearer the hips' axis than the skirt
    const rad = p => { const d = p.clone().sub(B.hips); d.y = 0; return d.length(); }, band = y => Math.round(y / 0.05);
    const rmax = new Map(); for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === 'skirt') { const p = V().fromArray(pt.world, i * 3), key = ang(p) + ':' + band(p.y); rmax.set(key, Math.max(rmax.get(key) || 0, rad(p))); }
    const rOf = p => { let r = 0; for (const dk of [-1, 0, 1]) for (const db of [-1, 0, 1]) r = Math.max(r, rmax.get(((ang(p) + dk + 36) % 36) + ':' + (band(p.y) + db)) || 0); return r; };
    for (let i = 0; i < pt.role.length; i++) { if (pt.role[i] !== 'trousers' || hand[i]) continue; const p = V().fromArray(pt.world, i * 3); const bridge = Math.abs(p.clone().sub(B.hips).dot(F.fr.l)) < 0.09 && p.y < L.hipY - 0.12 && rad(p) < 0.8 * rOf(p); if (p.y > hemA[ang(p)] + 0.015 && !bridge) { pt.role[i] = 'skirt'; back++; } }
    for (let i = 0; i < pt.role.length; i++) { if (pt.role[i] !== 'trousers') continue; const y = pt.world[i * 3 + 1]; if (y < L.kneeY - 0.02) continue;
      const c = pt.col.subarray(i * 3, i * 3 + 3), lum = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      if (c[0] > c[2] + 0.015 && lum > 0.12) { pt.role[i] = 'skirt'; back++; } }
    const G = pt.m.geometry, I = G.index.array, keep = [];
    for (let t = 0; t < I.length; t += 3) { if ([0, 1, 2].some(k => LEG.has(pt.role[I[t + k]]) || pt.world[I[t + k] * 3 + 1] < L.kneeY - 0.02)) { cut++; continue; } keep.push(I[t], I[t + 1], I[t + 2]); }
    // the cut leaves small islands of the old crotch bridge hanging between the legs: drop any piece of few faces that
    // lies wholly below the hips (keyed by position, since seams duplicate vertices)
    { const key = j => pt.world.slice(j * 3, j * 3 + 3).map(x => Math.round(x * 2000)).join(','), par = new Map(), fd = a => { while (par.get(a) !== a) { par.set(a, par.get(par.get(a))); a = par.get(a); } return a; };
      const kv = keep.map(key); for (const k of kv) if (!par.has(k)) par.set(k, k);
      for (let t = 0; t < kv.length; t += 3) { const a = fd(kv[t]); par.set(fd(kv[t + 1]), a); par.set(fd(kv[t + 2]), a); }
      const cnt = new Map(), top = new Map(); for (let t = 0; t < kv.length; t += 3) { const r = fd(kv[t]); cnt.set(r, (cnt.get(r) || 0) + 1); top.set(r, Math.max(top.get(r) ?? -9, ...[0, 1, 2].map(k => pt.world[keep[t + k] * 3 + 1]))); }
      const k2 = []; let isl = 0; for (let t = 0; t < kv.length; t += 3) { const r = fd(kv[t]); if (cnt.get(r) < 60 && top.get(r) < L.hipY - 0.02) { isl++; continue; } k2.push(keep[t], keep[t + 1], keep[t + 2]); }
      keep.length = 0; keep.push(...k2); cut += isl; }
    G.setIndex(new THREE.BufferAttribute(Uint32Array.from(keep), 1));
    const SI = G.attributes.skinIndex, SW = G.attributes.skinWeight;
    for (let i = 0; i < pt.role.length; i++) { const r = pt.role[i]; if (r !== 'skirt' && r !== 'trim' && r !== 'tail') continue;
      const p = V().fromArray(pt.world, i * 3); if (p.y > top) continue;
      const depth = Math.min(1, (top - p.y) / (top - hem0)), x = p.clone().sub(B.hips).dot(F.fr.l);
      const k = r === 'tail' ? 0 : a * Math.pow(depth, pw), tL = sm(-xw, xw, x);
      let want = new Map([[HIP, 1 - k], [TL, k * tL], [TR, k * (1 - tL)]]);
      // cloth over the trousers moves with them: the skirt takes the weights of the nearest trouser vertex, except near
      // the centre line, where the two thighs pull apart and the panel takes the even blend above
      const nt = TW && r !== 'tail' ? TW.near(p) : null;
      if (nt) { const c = sm(xw * 0.6, xw * 1.6, Math.abs(x)), w2 = new Map();
        for (const [b, x1] of want) w2.set(b, x1 * (1 - c));
        for (const [b, x1] of nt) w2.set(b, (w2.get(b) || 0) + x1 * c * k + (b === HIP ? 0 : 0));
        w2.set(HIP, (w2.get(HIP) || 0) + c * (1 - k)); want = w2; }
      const mix = sm(0, blend, depth), w = new Map();
      for (let c = 0; c < 4; c++) { const b = SI.getComponent(i, c), x0 = SW.getComponent(i, c); if (x0 && !ARMB.test(sk.bones[b]?.name || '')) w.set(b, (w.get(b) || 0) + x0 * (1 - mix)); }
      if (!w.size) w.set(HIP, 1e-3);
      for (const [b, x1] of want) if (x1) w.set(b, (w.get(b) || 0) + x1 * mix);
      const e = [...w.entries()].sort((p1, p2) => p2[1] - p1[1]).slice(0, 4), s = e.reduce((q, [, x2]) => q + x2, 0);
      for (let c = 0; c < 4; c++) { SI.setComponent(i, c, e[c] ? e[c][0] : 0); SW.setComponent(i, c, e[c] ? e[c][1] / s : 0); } rw++;
      setWorld(pt.m, i, p); }
    SI.needsUpdate = SW.needsUpdate = true; pt.m.geometry.attributes.position.needsUpdate = true; pt.pos0 = pt.m.geometry.attributes.position.array.slice();
  }
  return { cut, rw, hem0, back };
}

// Layer order trousers < skirt: in the rest pose, a trouser vertex above the hem that lies outward of the skirt along
// the ray from the body's vertical axis is pressed back inside it, so the trousers' hip puff never shows through.
export function pressUnder(F, { gap = 0.008, shrink = globalThis.DR_SHRINK ?? 0.15 } = {}) {
  const sideOf = p => (p.clone().sub(F.lm.bw.hips).dot(F.fr.l) >= 0 ? 'L' : 'R');
  const B = F.lm.bw, tri = [];
  for (const pt of F.dressParts) { if (pt.trou) continue; const I = pt.m.geometry.index.array;
    for (let t = 0; t < I.length; t += 3) { const r = [0, 1, 2].map(k => pt.role[I[t + k]]); if (!r.every(x => x === 'skirt' || x === 'trim' || x === 'tail' || x === 'sash' || x === 'robe')) continue;
      for (let k = 0; k < 3; k++) tri.push(pt.world[I[t + k] * 3], pt.world[I[t + k] * 3 + 1], pt.world[I[t + k] * 3 + 2]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); const bvh = new MeshBVH(g);
  const ray = new THREE.Ray(), inv = new THREE.Matrix4(), tmp = V(); let n = 0;
  const sm = (e0, e1, t) => { t = Math.min(1, Math.max(0, (t - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const ang = p => Math.floor(((Math.atan2(p.x - B.hips.x, p.z - B.hips.z) + Math.PI) / (2 * Math.PI)) * 36) % 36;
  const hemA = new Array(36).fill(9); for (let t = 0; t < tri.length; t += 3) { const p = V(tri[t], tri[t + 1], tri[t + 2]), k = ang(p); hemA[k] = Math.min(hemA[k], p.y); }
  for (let r = 0; r < 3; r++) for (let k = 0; k < 36; k++) if (hemA[k] > 8) hemA[k] = Math.min(hemA[(k + 35) % 36], hemA[(k + 1) % 36]);
  const hemAt = p => hemA[ang(p)];
  for (const pt of F.dressParts) { if (!pt.trou) continue; const P = pt.m.geometry.attributes.position; inv.copy(pt.m.matrixWorld).invert();
    for (let i = 0; i < pt.role.length; i++) { const p = V().fromArray(pt.world, i * 3); if (p.y > F.lm.waistY) continue;
      const o = V(B.hips.x, p.y, B.hips.z), d = p.clone().sub(o), dist = d.length(); if (dist < 1e-3) continue;
      ray.origin.copy(o); ray.direction.copy(d).normalize(); const h = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (!h || h.distance > dist - gap) continue;
      const q = o.clone().addScaledVector(ray.direction, Math.max(0.02, h.distance - gap)); pt.world.set([q.x, q.y, q.z], i * 3);
      setWorld(pt.m, i, q); n++; }
    // a pressed vertex can still span a face that bulges out past a concave stretch of the skirt: test each trouser
    // face's centroid on the same ray and press its corners in by the excess, a few rounds
    const I = pt.m.geometry.index.array, moved = new Set();
    for (let it = 0; it < (globalThis.DR_PRESS_IT ?? 0); it++) { let f = 0;
      for (let t = 0; t < I.length; t += 3) { const c = V(); for (let k = 0; k < 3; k++) c.add(tmp.fromArray(pt.world, I[t + k] * 3)); c.multiplyScalar(1 / 3); if (c.y > F.lm.waistY) continue;
        const o = V(B.hips.x, c.y, B.hips.z), d = c.clone().sub(o), dist = d.length(); if (dist < 1e-3) continue;
        ray.origin.copy(o); ray.direction.copy(d).normalize(); const h = bvh.raycastFirst(ray, THREE.DoubleSide);
        if (!h || h.distance > dist - gap) continue; const ex = dist - (h.distance - gap); f++;
        for (let k = 0; k < 3; k++) { const j = I[t + k], p = V().fromArray(pt.world, j * 3), r = V(p.x - B.hips.x, 0, p.z - B.hips.z), rl = r.length(); if (rl < 0.03) continue;
          p.addScaledVector(r.normalize(), -Math.min(ex, rl - 0.02)); pt.world.set([p.x, p.y, p.z], j * 3); moved.add(j); } }
      if (!f) break; }
    // the rest pose is not a pose she stands in: once the thighs turn, trouser cloth near the skirt can come out through
    // it. Above the skirt's local hem the trousers are hidden anyway, so they are drawn in toward each thigh's axis
    if (shrink) for (let i = 0; i < pt.role.length; i++) { const p = V().fromArray(pt.world, i * 3), hy = hemAt(p); if (p.y > F.lm.waistY + 0.02 || p.y < hy) continue;
      const s = sideOf(p), { o } = axisDist(p, B['hip' + s], B['knee' + s]), k = shrink * sm(hy, hy + 0.06, p.y);
      p.x += (o.x - p.x) * k; p.z += (o.z - p.z) * k; pt.world.set([p.x, p.y, p.z], i * 3); moved.add(i); }
    for (const j of moved) setWorld(pt.m, j, V().fromArray(pt.world, j * 3)); n += moved.size;
    P.needsUpdate = true; pt.pos0 = P.array.slice(); }
  return { pressed: n };
}
export function outsideSkirt(F) { // debug: trousers vertices (rest) still outward of the skirt along the axis ray
  const B = F.lm.bw, tri = []; F.holder.updateMatrixWorld(true);
  const wpos = (pt, i) => { const v = V().fromBufferAttribute(pt.m.geometry.attributes.position, i); pt.m.applyBoneTransform(i, v); return v.applyMatrix4(pt.m.matrixWorld); };
  for (const pt of F.dressParts) { if (pt.trou) continue; const I = pt.m.geometry.index.array;
    for (let t = 0; t < I.length; t += 3) { const r = [0, 1, 2].map(k => pt.role[I[t + k]]); if (!r.every(x => x === 'skirt' || x === 'trim' || x === 'tail')) continue; for (let k = 0; k < 3; k++) { const v = wpos(pt, I[t + k]); tri.push(v.x, v.y, v.z); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); const bvh = new MeshBVH(g), ray = new THREE.Ray();
  const out = []; for (const pt of F.dressParts) { if (!pt.trou) continue; const used = new Uint8Array(pt.role.length); for (const i of pt.m.geometry.index.array) used[i] = 1;
    for (let i = 0; i < pt.role.length; i++) { if (!used[i]) continue; const p = wpos(pt, i); const o = V(B.hips.x, p.y, B.hips.z), d = p.clone().sub(o), dist = d.length(); ray.origin.copy(o); ray.direction.copy(d).normalize(); const h = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (h && h.distance < dist - 0.002) out.push([pt.role[i], +p.x.toFixed(3), +p.y.toFixed(3), +p.z.toFixed(3), +(dist - h.distance).toFixed(3)]); } }
  return { n: out.length, sample: out.slice(0, 12), hips: B.hips.toArray().map(x => +x.toFixed(3)), waistY: F.lm.waistY };
}

// Layer order in a pose (trousers < skirt): after a pose or clip, a skirt vertex that a thigh has come through is laid
// back over it. Along the level ray from the hips' vertical axis, the trousers' farthest surface within reach decides
// where the cloth sits. It writes the posed position through setWorld, so it is undone by restoreDrape before the next pose.
export function drapeOver(F, { reach = globalThis.DR_REACH ?? 0.07, back = 0.12, gap = globalThis.DR_DRAPEGAP ?? (F.skirtRig ? 0.035 : 0.012), maxMove = globalThis.DR_DRAPEMAX ?? (F.skirtRig ? 0.05 : 9) } = {}) {
  F.holder.updateMatrixWorld(true);
  const wpos = (m, i) => { const v = V().fromBufferAttribute(m.geometry.attributes.position, i); m.applyBoneTransform(i, v); return v.applyMatrix4(m.matrixWorld); };
  if (!F.drape0) F.drape0 = F.dressParts.map(pt => pt.m.geometry.attributes.position.array.slice());
  const tri = []; for (const pt of F.dressParts) { if (!pt.trou) continue; const I = pt.m.geometry.index.array, cache = new Map(), w = j => { if (!cache.has(j)) cache.set(j, wpos(pt.m, j)); return cache.get(j); };
    for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) { const v = w(I[t + k]); tri.push(v.x, v.y, v.z); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); const bvh = new MeshBVH(g), ray = new THREE.Ray();
  const bn = nm => F.meshes[0].skeleton.bones.find(b => b.name === nm).getWorldPosition(V()), hips = bn('Hip'); let n = 0, moved = false;
  const legs = ['L', 'R'].map(s => [bn(s + '_Thigh'), bn(s + '_Calf'), bn(s + '_Foot')]);
  const segP = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return a.clone().addScaledVector(ab, t); };
  const axis = p => { let best = null, bd = 9; for (const [t, k, f] of legs) for (const q of [segP(p, t, k), segP(p, k, f)]) { const d = q.distanceTo(p); if (d < bd) { bd = d; best = q; } } return best; };
  const deep = globalThis.DR_DEEP ?? 0.12;
  for (const pt of F.dressParts) { if (pt.trou) continue; const used = new Uint8Array(pt.role.length); for (const i of pt.m.geometry.index.array) used[i] = 1;
    for (let i = 0; i < pt.role.length; i++) { const r = pt.role[i]; if (!used[i] || (r !== 'skirt' && r !== 'trim')) continue;
      const p = wpos(pt.m, i), p0 = p.clone(), o = V(hips.x, p.y, hips.z), d = p.clone().sub(o), dist = d.length(); if (dist < 0.02 || p.y > hips.y + 0.05) continue;
      ray.origin.copy(o); ray.direction.copy(d).normalize(); const hs = bvh.raycast(ray, THREE.DoubleSide);
      let far = 0; for (const h of hs) if (h.distance > dist - back && h.distance < dist + reach) far = Math.max(far, h.distance);
      if (far + gap > dist) { p.copy(o).addScaledVector(ray.direction, far + gap); moved = true; } else moved = false;
      // a thigh raised forward (kneel, a walk stride) runs along that ray: there the cloth is put on the nearest trouser
      // surface, on its outer side (face normal, checked against the thigh axis since Tripo winds some faces inward)
      if (deep) { const c = bvh.closestPointToPoint(p, {}, 0, deep); if (c) { const gi = k => (g.index ? g.index.getX(c.faceIndex * 3 + k) : c.faceIndex * 3 + k) * 3, A = V().fromArray(tri, gi(0)), Bv = V().fromArray(tri, gi(1)), C = V().fromArray(tri, gi(2));
        const nn = Bv.clone().sub(A).cross(C.clone().sub(A)).normalize(), s = p.x - hips.x >= 0 ? 1 : -1, ax = axis(c.point); if (nn.dot(c.point.clone().sub(ax)) < 0) nn.negate();
        if (nn.dot(p.clone().sub(c.point)) < gap) { p.copy(c.point).addScaledVector(nn, gap); moved = true; } } }
      // with skirt bones the bones carry the large moves: the drape only closes the last few centimetres, so a thigh that
      // runs along the ray cannot throw a flap of cloth out sideways
      if (!moved || p.distanceTo(p0) > maxMove) continue; setWorld(pt.m, i, p); n++; }
    pt.m.geometry.attributes.position.needsUpdate = true; }
  return n;
}
// The other half of the layer order in a pose: trouser cloth that still comes out through the skirt (the puffed thigh
// between two skirt columns) is drawn back under it along the same level ray from the hips' axis. Only the last few
// centimetres (maxMove): a thigh that has truly come out in front of the skirt is left for the bones, never crushed.
export function trouserTuck(F, { gap = globalThis.DR_TUCKGAP ?? 0.03, maxMove = globalThis.DR_TUCKMAX ?? 0.16 } = {}) {
  F.holder.updateMatrixWorld(true);
  const wpos = (m, i) => { const v = V().fromBufferAttribute(m.geometry.attributes.position, i); m.applyBoneTransform(i, v); return v.applyMatrix4(m.matrixWorld); };
  if (!F.drape0) F.drape0 = F.dressParts.map(pt => pt.m.geometry.attributes.position.array.slice());
  const tri = []; for (const pt of F.dressParts) { if (pt.trou) continue; const I = pt.m.geometry.index.array, cache = new Map(), w = j => { if (!cache.has(j)) cache.set(j, wpos(pt.m, j)); return cache.get(j); };
    for (let t = 0; t < I.length; t += 3) { if (![0, 1, 2].every(k => { const r = pt.role[I[t + k]]; return r === 'skirt' || r === 'trim'; })) continue; for (let k = 0; k < 3; k++) { const v = w(I[t + k]); tri.push(v.x, v.y, v.z); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); const bvh = new MeshBVH(g), ray = new THREE.Ray();
  const hips = F.meshes[0].skeleton.bones.find(b => b.name === 'Hip').getWorldPosition(V()); let n = 0;
  for (const pt of F.dressParts) { if (!pt.trou) continue; const used = new Uint8Array(pt.role.length); for (const i of pt.m.geometry.index.array) used[i] = 1;
    for (let i = 0; i < pt.role.length; i++) { if (!used[i] || pt.role[i] !== 'trousers') continue; const p = wpos(pt.m, i); if (p.y > hips.y + 0.05) continue;
      const o = V(hips.x, p.y, hips.z), d = p.clone().sub(o), dist = d.length(); if (dist < 0.03) continue;
      ray.origin.copy(o); ray.direction.copy(d).normalize(); const h = bvh.raycastFirst(ray, THREE.DoubleSide);
      if (!h) continue; const want = Math.max(0.03, h.distance - gap); if (want >= dist || dist - want > maxMove) continue;
      setWorld(pt.m, i, o.addScaledVector(ray.direction, want)); n++; }
    pt.m.geometry.attributes.position.needsUpdate = true; }
  return n;
}
export function restoreDrape(F) { if (!F.drape0) return; F.dressParts.forEach((pt, k) => { pt.m.geometry.attributes.position.array.set(F.drape0[k]); pt.m.geometry.attributes.position.needsUpdate = true; }); }

// ---------------------------------------------------------------------------------------------------------------
// One neck (his note on lsr-slice1-look-3, "The neck has a number of problems"). The dressed figure had two necks: the
// A2 garment's own skin-painted neck stub, cut at its neck bone, and Vesper's neck, whose bottom edge sits 7 cm higher at
// the back (the rest of his neck belongs to the hidden torso part) and carries his own stand collar at the front. The
// gap showed as a dark notch at the back and a crease line at the front. Here Vesper's collar is laid onto the neck
// column, and the stub's top edge is carried up to Vesper's neck edge by angle, taking that edge's bone weights.
const posKey = (w, j, s = 2000) => Math.round(w[j * 3] * s) + ',' + Math.round(w[j * 3 + 1] * s) + ',' + Math.round(w[j * 3 + 2] * s);
function boundary(pt) { const I = pt.m.geometry.index.array, E = new Map(), K = j => posKey(pt.world, j);
  for (let t = 0; t < I.length; t += 3) for (const [u, v] of [[0, 1], [1, 2], [2, 0]]) { const a = K(I[t + u]), b = K(I[t + v]), k = a < b ? a + '|' + b : b + '|' + a; E.set(k, (E.get(k) || 0) + 1); }
  const keys = new Set(); for (const [k, c] of E) if (c === 1) for (const s of k.split('|')) keys.add(s);
  const used = new Set(I), out = []; for (const j of used) if (keys.has(K(j))) out.push(j); return out; }
function moveRest(pt, i, p) { setWorld(pt.m, i, p); pt.world[i * 3] = p.x; pt.world[i * 3 + 1] = p.y; pt.world[i * 3 + 2] = p.z; }
export function neckStitch(F, { band = [1.40, 1.44], r0 = 0.046, under = 0.004, out = 0.0015, fall = 0.05, collarY = 0.035, backA = 0.45, smoothY = 1.445, smoothIt = 4, hug = 0.006, tuck = 0.006 } = {}) {
  const B = F.lm.bw, head = F.parts.find(p => p.idx === 1), dr = F.dressParts.find(p => !p.trou); if (!head || !dr) return null;
  F.holder.updateMatrixWorld(true);
  // the neck column: the middle of Vesper's neck skin just under the jaw
  let x0 = 9, x1 = -9, z0 = 9, z1 = -9; for (let i = 0; i < head.role.length; i++) { const y = head.world[i * 3 + 1]; if (y < band[0] || y > band[1] || head.cls[i] !== 'skin') continue; const x = head.world[i * 3], z = head.world[i * 3 + 2]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const C = V((x0 + x1) / 2, 0, (z0 + z1) / 2), rx = Math.max(r0, (x1 - x0) / 2), rz = Math.max(r0, (z1 - z0) / 2);
  F.neckCol = { C, rx, rz };
  const ang = p => Math.atan2(p.x - C.x, p.z - C.z), ell = a => { const s = Math.sin(a), c = Math.cos(a); return 1 / Math.sqrt((s / rx) ** 2 + (c / rz) ** 2); };
  // 1. Vesper's stand collar onto the column. The collar is a folded shell (an outer and an inner layer), so pulling or
  // smoothing it left folds; instead every point below the band is put on the neck's ellipse at its own angle and
  // height, so the layers become one surface (the inner one faces in and is culled), easing back to the neck over the band
  let flat = 0; const yTop = band[1] + 0.01;
  for (let i = 0; i < head.role.length; i++) { const p = V().fromArray(head.world, i * 3); if (p.y > yTop) continue; const r = Math.hypot(p.x - C.x, p.z - C.z); if (r > 0.1 || r < 0.004) continue;
    const a = ang(p), R = ell(a), t = p.y <= band[0] ? 1 : (yTop - p.y) / (yTop - band[0]), w = t * t * (3 - 2 * t), nr = r + (R - r) * w;
    moveRest(head, i, V(C.x + Math.sin(a) * nr, p.y, C.z + Math.cos(a) * nr)); flat++; }
  // 2. Vesper's neck edge, by angle (36 bins), and the bone weights there
  // Vesper's parts are closed shells (Tripo caps each segment), so the neck's edge is the rim of its cap: per angle, the lowest point that stands near the column's ellipse
  const vb = []; for (let i = 0; i < head.role.length; i++) { const p = V().fromArray(head.world, i * 3); if (p.y > band[1] + 0.04) continue; const r = Math.hypot(p.x - C.x, p.z - C.z); if (r > 0.09 || r < 0.75 * ell(ang(p))) continue; vb.push(i); }
  const bins = Array.from({ length: 36 }, () => null), bi = a => ((Math.floor((a + Math.PI) / (2 * Math.PI) * 36) % 36) + 36) % 36;
  for (const i of vb) { const p = V().fromArray(head.world, i * 3), k = bi(ang(p)); if (!bins[k] || p.y < bins[k].p.y) bins[k] = { p, i }; }
  for (let s = 0; s < 3; s++) for (let k = 0; k < 36; k++) if (!bins[k]) { const a = bins[(k + 35) % 36], b = bins[(k + 1) % 36]; if (a && b) bins[k] = { p: a.p.clone().lerp(b.p, 0.5), i: a.i }; else bins[k] = a || b; }
  // 3. the garment's neckline by angle: its highest open edge near the column
  const db = boundary(dr).filter(i => { const p = V().fromArray(dr.world, i * 3); return p.y > band[0] - 0.12 && Math.hypot(p.x - C.x, p.z - C.z) < 0.1; });
  const edge = new Array(36).fill(null); for (const i of db) { const p = V().fromArray(dr.world, i * 3), k = bi(ang(p)); if (!edge[k] || p.y > edge[k].y) edge[k] = p; }
  for (let s = 0; s < 3; s++) for (let k = 0; k < 36; k++) if (!edge[k]) edge[k] = edge[(k + 35) % 36] || edge[(k + 1) % 36];
  F.neckCol.edge = edge.map(p => p && p.clone()); F.neckCol.bins = bins.map(b => b && b.p.clone());
  // 4. where the neckline sits below Vesper's neck edge (the back), the neck goes on down inside the collar: the rim and
  // the cap under it drop to under the neckline, and the neck above eases into it over `fall`
  const drop = bins.map((e, k) => e && edge[k] ? Math.max(0, e.p.y - (edge[k].y - under)) : 0); let moved = 0;
  const back = k => Math.abs((k + 0.5) / 36 * 2 * Math.PI - Math.PI) > backA * Math.PI; // only the back: in front the neckline is the V the garment opens on purpose
  const sm = drop.map((_, k) => { if (!back(k)) return 0; let m = 0; for (let d = -2; d <= 2; d++) m = Math.max(m, drop[(k + d + 36) % 36] * (1 - Math.abs(d) * 0.15)); return m; });
  for (let i = 0; i < head.role.length; i++) { const p = V().fromArray(head.world, i * 3), k = bi(ang(p)), d = sm[k], e = bins[k]; if (!d || !e || p.y > e.p.y + fall) continue;
    const t = p.y <= e.p.y + 0.002 ? 1 : 1 - (p.y - e.p.y) / fall, s2 = t * t * (3 - 2 * t); moveRest(head, i, V(p.x, p.y - d * s2, p.z)); head.role[i] = 'neckskin'; moved++; }
  // 5. at the back the collar stood off the neck, a dark gap at each side: its edge and the cloth under it are drawn in
  // toward the neck, to `hug` off it, easing out over `fall`
  let hugged = 0; { const keyS = new Set(db.map(i => posKey(dr.world, i)));
    for (let i = 0; i < dr.role.length; i++) { const p = V().fromArray(dr.world, i * 3), a = ang(p), k = bi(a); if (!back(k) && !back((k + 2) % 36) && !back((k + 34) % 36)) continue;
      const e = edge[k]; if (!e || p.y > e.y + 0.003 || p.y < e.y - fall) continue; const r = Math.hypot(p.x - C.x, p.z - C.z), R = ell(a) + hug; if (r <= R || r > 0.12) continue;
      const t = keyS.has(posKey(dr.world, i)) ? 1 : 1 - (e.y - p.y) / fall, s2 = t * t * (3 - 2 * t), nr = r + (R - r) * s2;
      moveRest(dr, i, V(C.x + (p.x - C.x) * nr / r, p.y, C.z + (p.z - C.z) * nr / r)); hugged++; } }
  // 6. in front, the garment's own skin-painted neck stub crossed Vesper's neck in a zigzag of two skins: where Vesper's
  // neck covers it, the stub goes inside his neck
  let tucked = 0; for (let i = 0; i < dr.role.length; i++) { if (dr.cls[i] !== 'skin' && dr.role[i] !== 'skin') continue; const p = V().fromArray(dr.world, i * 3), a = ang(p), k = bi(a), e = bins[k]; if (!e || p.y < e.p.y - 0.004) continue;
    const r = Math.hypot(p.x - C.x, p.z - C.z), R = ell(a) - tuck; if (r > 0.1 || r <= R) continue; moveRest(dr, i, V(C.x + (p.x - C.x) * R / r, p.y, C.z + (p.z - C.z) * R / r)); tucked++; }
  const SI = dr.m.geometry.attributes.skinIndex, SW = dr.m.geometry.attributes.skinWeight, sameSk = head.m.skeleton === dr.m.skeleton, ring = db.length, fell = moved + ':' + hugged + ':' + tucked;
  SI.needsUpdate = SW.needsUpdate = true; for (const pt of [head, dr]) { pt.m.geometry.attributes.position.needsUpdate = true; pt.m.geometry.computeVertexNormals(); pt.pos0 = pt.m.geometry.attributes.position.array.slice(); }
  return { C: [+C.x.toFixed(3), +C.z.toFixed(3)], rx: +rx.toFixed(3), rz: +rz.toFixed(3), flat, vEdge: vb.length, ring, fell, sameSk, holes: bins.filter(b => !b).length };
}

// Tripo hung the pendant 2.6 cm to Vesper's right of his centre line; Round 3A hangs it on the centre, at the point of
// the V. The garment's front round it moves over by that much, fully within `r0` of the pendant and easing out by `r1`.
export function centrePendant(F, { c = [-0.024, 1.318], dx = 0.026, r0 = 0.03, r1 = 0.06, z0 = 0.06 } = {}) {
  const dr = F.dressParts.find(p => !p.trou); if (!dr) return 0; let n = 0;
  for (let i = 0; i < dr.role.length; i++) { const p = V().fromArray(dr.world, i * 3); if (p.z < z0) continue; const d = Math.hypot(p.x - c[0], p.y - c[1]); if (d > r1) continue;
    const t = d <= r0 ? 1 : 1 - (d - r0) / (r1 - r0), w = t * t * (3 - 2 * t); moveRest(dr, i, V(p.x + dx * w, p.y, p.z)); n++; }
  dr.m.geometry.attributes.position.needsUpdate = true; dr.m.geometry.computeVertexNormals(); dr.pos0 = dr.m.geometry.attributes.position.array.slice(); return n;
}
// ---------------------------------------------------------------------------------------------------------------
// Skirt panel bones (his A on lsr-slice1-look-3, "Give the skirt panels bones"; the chains of #868 / clothing-bones-look-1
// carried onto Vesper). The skirt hangs on `cols` columns of `n` bones round the hips, children of the hip bone. Each
// frame (skirtSolve) every bone is turned, top down: it starts from where the bone above carries it, leans toward its own
// rest hang (turned only with the body's heading, so the cloth falls instead of swinging with the pelvis), and is then
// pushed out of the leg capsules (thigh and shin, measured off the trousers), keeping its length. A point of the skirt
// follows the two columns either side of it by angle, and in each the two bones either side of it by height.
const sstep = (e0, e1, t) => { t = Math.min(1, Math.max(0, (t - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export function skirtBones(F, { cols = 12, n = 4, top = null, blend = 0.1, gap = 0.014 } = {}) {
  if (F.skirtRig) return F.skirtRig;
  F.resetAll(); F.holder.updateMatrixWorld(true);
  const L = F.lm, B = L.bw, f = F.fr.f, l = F.fr.l, sk = F.meshes[0].skeleton, hip = sk.bones.find(b => b.name === 'Hip'), hipI = sk.bones.indexOf(hip);
  const d = F.dressParts.find(p => !p.trou), used = new Set(d.m.geometry.index.array), y0 = top ?? L.hipY;
  const H = B.hips, ang = p => { const q = p.clone().sub(H); return Math.atan2(q.dot(l), q.dot(f)); }, rad = p => { const q = p.clone().sub(H); return Math.hypot(q.dot(l), q.dot(f)); };
  const step = 2 * Math.PI / cols, wrap = a => ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
  const SK = new Set(['skirt', 'trim', 'tail']), pts = []; for (const i of used) if (d.role[i] === 'skirt' || d.role[i] === 'trim') { const p = V().fromArray(d.world, i * 3); if (p.y < y0 + 0.02) pts.push(p); }
  // each column's hem and its radius by height (the outermost skirt point near its angle)
  const colA = [], hem = [], prof = [];
  for (let c = 0; c < cols; c++) { const a = c * step; colA.push(a); const near = pts.filter(p => Math.abs(wrap(ang(p) - a)) < step * 0.75); let h = 9; for (const p of near) h = Math.min(h, p.y); hem.push(h);
    prof.push(y => { let r = 0, w = 0.035; for (let k = 0; k < 3 && !r; k++, w *= 2) for (const p of near) if (Math.abs(p.y - y) < w) r = Math.max(r, rad(p)); return r || 0.12; }); }
  // the leg capsules: thigh (hip to knee) and shin (knee to ankle), radius by the trousers round each, tapered
  const tr = F.dressParts.filter(p => p.trou), caps = [];
  for (const s of ['L', 'R']) for (const [a, b, ja, jb] of [['hip' + s, 'knee' + s, s + '_Thigh', s + '_Calf'], ['knee' + s, 'ankle' + s, s + '_Calf', s + '_Foot']]) {
    const A = B[a], Bb = B[b], ab = Bb.clone().sub(A), L2 = ab.lengthSq(), r = [[], []];
    for (const pt of tr) { const u2 = new Set(pt.m.geometry.index.array); for (const i of u2) { if (pt.role[i] !== 'trousers') continue; const p = V().fromArray(pt.world, i * 3), t = p.clone().sub(A).dot(ab) / L2; if (t < 0.05 || t > 0.95) continue;
      if ((p.x - H.x) * (s === 'L' ? 1 : -1) * Math.sign(l.x || 1) < -0.02) continue; const o = A.clone().addScaledVector(ab, t), dd = p.distanceTo(o); if (dd > 0.2) continue; r[t < 0.5 ? 0 : 1].push(dd); } }
    const q = a => { a.sort((x, y) => x - y); return a.length ? a[Math.floor(a.length * 0.85)] : 0.07; };
    caps.push({ a: sk.bones.find(x => x.name === ja), b: sk.bones.find(x => x.name === jb), r0: q(r[0]) + gap, r1: q(r[1]) + gap, name: a + '-' + b }); }
  // the bones: made in the rest pose, each with the hip's rotation, so a bone's rest matrix times its inverse matches the hip's
  const M = new THREE.Matrix4().multiplyMatrices(hip.matrixWorld, sk.boneInverses[hipI]), hipQ0 = hip.getWorldQuaternion(new THREE.Quaternion());
  const chains = []; const first = sk.bones.length;
  for (let c = 0; c < cols; c++) { const a = colA[c], dir = f.clone().multiplyScalar(Math.cos(a)).addScaledVector(l, Math.sin(a)), nodes = [];
    for (let j = 0; j <= n; j++) { const y = y0 + (hem[c] - y0) * j / n; nodes.push(V(H.x, y, H.z).addScaledVector(dir, prof[c](y))); }
    let parent = hip; const bones = [];
    for (let j = 0; j < n; j++) { const b = new THREE.Bone(); b.name = `Skirt_${c}_${j}`; parent.add(b); parent.updateMatrixWorld(true); b.position.copy(parent.worldToLocal(nodes[j].clone())); b.updateMatrixWorld(true);
      b.userData.tip = b.worldToLocal(nodes[j + 1].clone()); b.userData.rest = nodes[j + 1].clone().sub(nodes[j]); b.userData.len = b.userData.rest.length(); b.userData.rest.normalize(); b.userData.Q0 = b.getWorldQuaternion(new THREE.Quaternion());
      bones.push(b); parent = b; }
    chains.push({ a, bones, nodes }); }
  // each bone keeps the clearance it has at rest: a capsule shrinks for a bone whose rest tip (or middle) already sits
  // inside it, so standing pushes nothing and only a leg that moves toward the cloth pushes it
  const capD = (c, p) => { const A = wp(c.a), ab = wp(c.b).sub(A), t = Math.max(0, Math.min(1, p.clone().sub(A).dot(ab) / ab.lengthSq())); return [p.distanceTo(A.addScaledVector(ab, t)), c.r0 + (c.r1 - c.r0) * t]; };
  for (const ch of chains) ch.bones.forEach((b, j) => { const tip = ch.nodes[j + 1], mid = ch.nodes[j].clone().lerp(tip, 0.5);
    b.userData.kT = caps.map(c => { const [d0, r] = capD(c, tip); return Math.min(1, 0.97 * d0 / r); }); b.userData.kM = caps.map(c => { const [d0, r] = capD(c, mid); return Math.min(1, 0.97 * d0 / r); }); });
  for (const ch of chains) for (const b of ch.bones) { sk.bones.push(b); sk.boneInverses.push(new THREE.Matrix4().copy(b.matrixWorld).invert().premultiply(M)); }
  sk.boneMatrices = new Float32Array(sk.bones.length * 16); if (sk.boneTexture) { sk.boneTexture.dispose(); sk.boneTexture = null; }
  // the skirt's weights: the chains below y0, eased in from the old weights over `blend`
  const idx = (c, j) => first + ((c + cols) % cols) * n + Math.min(n - 1, Math.max(0, j));
  const SI = d.m.geometry.attributes.skinIndex, SW = d.m.geometry.attributes.skinWeight; let rw = 0;
  for (let i = 0; i < d.role.length; i++) { if (!SK.has(d.role[i])) continue; const p = V().fromArray(d.world, i * 3); if (p.y > y0) continue;
    const w = sstep(0, blend, y0 - p.y), cf = wrap(ang(p)) / step, c0 = Math.floor(cf), fc = cf - c0, want = new Map();
    for (const [c, wc] of [[c0, 1 - fc], [c0 + 1, fc]]) { const cc = (c + cols) % cols, u = Math.min(n, Math.max(0, (y0 - p.y) / (y0 - hem[cc]) * n)), s = Math.min(n - 1, Math.max(0, Math.floor(u - 0.5))), fu = Math.min(1, Math.max(0, u - 0.5 - s));
      for (const [b, x] of [[idx(cc, s), (1 - fu) * wc], [idx(cc, s + 1), fu * wc]]) if (x > 0) want.set(b, (want.get(b) || 0) + x); }
    const all = new Map(); for (let k = 0; k < 4; k++) { const x = SW.getComponent(i, k); if (x) all.set(SI.getComponent(i, k), (all.get(SI.getComponent(i, k)) || 0) + x * (1 - w)); }
    for (const [b, x] of want) all.set(b, (all.get(b) || 0) + x * w);
    const e = [...all.entries()].sort((x, y) => y[1] - x[1]).slice(0, 4), tot = e.reduce((q, [, x]) => q + x, 0);
    for (let k = 0; k < 4; k++) { SI.setComponent(i, k, e[k] ? e[k][0] : 0); SW.setComponent(i, k, e[k] ? e[k][1] / tot : 0); } setWorld(d.m, i, p); rw++; }
  SI.needsUpdate = SW.needsUpdate = true; d.m.geometry.attributes.position.needsUpdate = true; d.pos0 = d.m.geometry.attributes.position.array.slice();
  F.skirtRig = { chains, caps, hip, hipQ0, cols, n, y0, hem, rw, first };
  return { cols, n, y0: +y0.toFixed(3), hem: hem.map(x => +x.toFixed(3)), caps: caps.map(c => [c.name, +c.r0.toFixed(3), +c.r1.toFixed(3)]), rw, bones: sk.bones.length };
}
export function skirtSolve(F, { hang = [0.3, 0.7, 0.9, 1], iters = 3 } = {}) {
  const R = F.skirtRig; if (!R || globalThis.DR_NOSOLVE) return null; const o = globalThis.DR_SOLVE || {}; hang = o.hang || hang; iters = o.iters ?? 6; const capK = o.capK ?? 1, kmin = o.kmin ?? 0.5, smooth = o.smooth ?? 2, droop = o.droop ?? 0.6;
  F.holder.updateMatrixWorld(true);
  const hq = R.hip.getWorldQuaternion(new THREE.Quaternion()), dq = hq.clone().multiply(R.hipQ0.clone().invert());
  const f0 = F.fr.f.clone().setY(0).normalize(), f1 = F.fr.f.clone().applyQuaternion(dq).setY(0).normalize(), yaw = new THREE.Quaternion().setFromUnitVectors(f0, f1);
  const caps = R.caps.map(c => ({ a: wp(c.a), b: wp(c.b), r0: c.r0, r1: c.r1 }));
  const out = (p, k) => { let hit = 0; for (let ci = 0; ci < caps.length; ci++) { const c = caps[ci], kk = Math.max(kmin, k[ci]); const ab = c.b.clone().sub(c.a), t = Math.max(0, Math.min(1, p.clone().sub(c.a).dot(ab) / ab.lengthSq())), q = c.a.clone().addScaledVector(ab, t), r = (c.r0 + (c.r1 - c.r0) * t) * kk * capK, dd = p.distanceTo(q);
      if (dd < r) { const dir = dd > 1e-6 ? p.clone().sub(q).divideScalar(dd) : F.fr.f.clone(); p.copy(q).addScaledVector(dir, r); hit++; } } return hit; };
  // row by row round the hips: each column's tip is pushed out of the legs, then a column's push is spread to its
  // neighbours (the largest of its own, 0.6 of the next, 0.25 of the one after), so a panel lifts as one piece over a thigh
  let hits = 0; const pq = new THREE.Quaternion(), cq = new THREE.Quaternion(), C = R.chains.length, spread = o.spread || [1, 0.3];
  for (let j = 0; j < R.n; j++) {
    const rows = R.chains.map(ch => { const b = ch.bones[j]; b.quaternion.identity(); b.updateMatrixWorld(true);
      const head = wp(b), rigid = b.localToWorld(b.userData.tip.clone()).sub(head).normalize(), len = b.userData.len;
      const want = b.userData.rest.clone().applyQuaternion(yaw), d = rigid.clone().lerp(want, hang[Math.min(j, hang.length - 1)]).normalize();
      const free = head.clone().addScaledVector(d, len), tip = free.clone(), mid = V();
      for (let k = 0; k < iters; k++) { let h = out(tip, b.userData.kT); mid.copy(head).lerp(tip, 0.5); const h2 = out(mid, b.userData.kM); if (h2) tip.copy(head).addScaledVector(mid.sub(head).normalize(), len); h += h2; tip.sub(head).setLength(len).add(head); hits += h; if (!h) break; }
      return { b, head, rigid, len, free, push: tip.clone().sub(free) }; });
    let tips = rows.map((r, c) => { let best = r.push.clone(); for (let s = 1; s < spread.length; s++) for (const cc of [c - s, c + s]) { const q = rows[(cc + C) % C].push.clone().multiplyScalar(spread[s]); if (q.lengthSq() > best.lengthSq()) best = q; }
      const tip = r.free.clone().add(best); out(tip, r.b.userData.kT); return tip.sub(r.head).setLength(r.len).add(r.head); });
    // the cloth is one sheet: each column's direction is eased toward its neighbours', then pushed out of the legs again,
    // so a column that catches a thigh carries its neighbours with it instead of standing out as a spike
    for (let it = 0; it < smooth; it++) { const D = tips.map((tp, c) => tp.clone().sub(rows[c].head).normalize());
      tips = rows.map((r, c) => { const d = D[c].clone().multiplyScalar(2).add(D[(c + 1) % C]).add(D[(c - 1 + C) % C]).normalize(), tp = r.head.clone().addScaledVector(d, r.len); out(tp, r.b.userData.kT); return tp.sub(r.head).setLength(r.len).add(r.head); }); }
    // cloth falls: no tip rises above its head by more than `droop` of its length (droop -1 leaves it free)
    if (droop > -1) tips.forEach((tp, c) => { const r = rows[c], cap = r.head.y - droop * r.len; if (tp.y > cap) { tp.y = cap; const h = tp.clone().sub(r.head); h.y = 0; const rr = Math.sqrt(Math.max(0, r.len * r.len - (cap - r.head.y) ** 2)); tp.copy(r.head).add(h.setLength(rr)).setY(cap); } });
    rows.forEach((r, c) => { const tip = tips[c];
      const nd = tip.clone().sub(r.head).normalize(); r.b.parent.getWorldQuaternion(pq); cq.setFromUnitVectors(r.rigid, nd).multiply(pq); r.b.quaternion.copy(pq.invert().multiply(cq)); r.b.updateMatrixWorld(true); });
  }
  for (const m of F.meshes) m.skeleton.update(); return hits;
}

// ---------------------------------------------------------------------------------------------------------------
// The collar as cloth (his note on lsr-slice1-look-5, "Neck is still pretty bad. It doesn't read as cloth like other
// reference or in the updated models"). Painting the slate up Vesper's neck gave a band with no edge, no thickness and no
// stand-off: in Round 3A and the Round 8 model sheets the collar is a folded strip of cloth with its own thickness. At the
// back it stands up round the neck, a little off it; over the shoulders it turns and lies down; in front it lies on the
// chest as the lapel down to the V. Here that strip is built as its own skinned mesh: two edge curves (the fold, nearest
// the neck, and the seam, where it meets the robe) are laid onto the rest body by rays, a rounded section is swept
// between them, and each vertex takes the bone weights of the nearest robe vertex, so it moves with the robe.
export function collarParams6() { return Object.assign({ yBack: 1.425, ySide: 1.432, gap: 0.006, tuck: 0.006, w: 0.03, T: 0.0065, lift: 0.0015, nU: 26, ring: 0.52, endT: 0.2, col: '#4f5059', over: 0.0025, fold: 0.0012, crease: 0, extend: 0.025, smooth: 6, edgeCol: '#9a9aa2', edgeK: 0.35 }, globalThis.DR_COLLAR6 || {}); }
function rayTris(tris, o, d) { // nearest hit of a ray on a flat list of triangles [ax,ay,az,bx,...] ; returns [t, nx, ny, nz]
  let best = null; const e1 = V(), e2 = V(), pv = V(), tv = V(), qv = V();
  for (let k = 0; k < tris.length; k += 9) {
    e1.set(tris[k + 3] - tris[k], tris[k + 4] - tris[k + 1], tris[k + 5] - tris[k + 2]); e2.set(tris[k + 6] - tris[k], tris[k + 7] - tris[k + 1], tris[k + 8] - tris[k + 2]);
    pv.crossVectors(d, e2); const det = e1.dot(pv); if (Math.abs(det) < 1e-12) continue; const iv = 1 / det;
    tv.set(o.x - tris[k], o.y - tris[k + 1], o.z - tris[k + 2]); const u = tv.dot(pv) * iv; if (u < 0 || u > 1) continue;
    qv.crossVectors(tv, e1); const v = d.dot(qv) * iv; if (v < 0 || u + v > 1) continue; const t = e2.dot(qv) * iv; if (t <= 0) continue;
    if (!best || t < best[0]) { const n = V().crossVectors(e1, e2).normalize(); if (n.dot(d) > 0) n.negate(); best = [t, n]; } }
  return best; }
export function collarBand(F, o = {}) {
  const P = Object.assign(collarParams6(), o), K = cordParams(), dr = F.dressParts.find(p => !p.trou), head = F.parts.find(p => p.idx === 1);
  if (!dr || !head || !F.neckCol) return null; F.holder.updateMatrixWorld(true);
  if (F.collar) { F.collar.parent.remove(F.collar); F.collar = null; }
  const { C, rx, rz } = F.neckCol, ell = a => 1 / Math.sqrt((Math.sin(a) / rx) ** 2 + (Math.cos(a) / rz) ** 2);
  // the triangles near the neck, rest pose: robe (not trousers) and Vesper's neck
  const tris = []; for (const pt of [dr, head]) { const I = pt.m.geometry.index.array, w = pt.world;
    for (let t = 0; t < I.length; t += 3) { let ok = true; for (let c = 0; c < 3; c++) { const j = I[t + c], y = w[j * 3 + 1]; if (y < 1.2 || y > 1.56 || Math.hypot(w[j * 3] - C.x, w[j * 3 + 2] - C.z) > 0.22) ok = false; }
      if (ok) for (let c = 0; c < 3; c++) tris.push(w[I[t + c] * 3], w[I[t + c] * 3 + 1], w[I[t + c] * 3 + 2]); } }
  // where a guide point (x or angle, y) lands: a ray from outside, radial round the neck and straight back on the chest
  const land = (g, dir) => { const o2 = g.clone().addScaledVector(dir, -0.4), h = rayTris(tris, o2, dir); return h ? o2.addScaledVector(dir, h[0]) : g.clone(); };
  const sm = t => t * t * (3 - 2 * t), lerp = (a, b, t) => a + (b - a) * t;
  const E0 = F.neckCol.edge, E = E0.map((_, k) => { let y = 0; for (let d = -2; d <= 2; d++) y += E0[(k + d + 36) % 36].y; return { y: y / 5 }; }), edgeY = a => { const f = (a + Math.PI) / (2 * Math.PI) * 36 - 0.5, k0 = ((Math.floor(f) % 36) + 36) % 36, k1 = (k0 + 1) % 36, t = f - Math.floor(f); return lerp(E[k0].y, E[k1].y, t); };
  const vl = V(K.vl[0], K.vl[1], 0), va = V(K.va[0], K.va[1], 0);
  const sides = [];
  for (const sg of [-1, 1]) { // -1: the lapel on the figure's right (x < 0), which lies under; +1 his left, on top
    const v0 = sg < 0 ? vl : V(K.vr[0], K.vr[1], 0), a1 = Math.atan2(v0.x - C.x, 0.04) , dl = va.clone().sub(v0), perp = V(-dl.y, dl.x, 0).normalize(); if (perp.x * sg < 0) perp.negate();
    const vEnd = va.clone().addScaledVector(dl.clone().normalize(), P.extend);
    const rows = [];
    for (let k = 0; k <= P.nU; k++) { const u = k / P.nU; let gi, go, di, do_;
      if (u <= P.ring) { const t = u / P.ring, a = lerp(sg * Math.PI, a1, sm(t)) , dirR = V(Math.sin(a), 0, Math.cos(a)), yi = lerp(P.yBack, P.ySide, sm(Math.min(1, t * 1.4))) * (1 - sm(Math.max(0, t - 0.6) / 0.4)) + v0.y * sm(Math.max(0, t - 0.6) / 0.4);
        const ao = lerp(sg * Math.PI, Math.atan2(v0.x + perp.x * P.w - C.x, 0.02), sm(t)), eY = edgeY(ao) - P.tuck;
        const yo = lerp(Math.min(eY, yi - 0.03), yi - P.w * 0.9, sm(Math.max(0, t - 0.5) / 0.5));
        const fz = sm(Math.max(0, t - 0.55) / 0.45); // radial to straight back over the shoulder turn
        di = dirR.clone().negate().lerp(V(0, 0, -1), fz).normalize(); do_ = V(Math.sin(ao), 0, Math.cos(ao)).negate().lerp(V(0, 0, -1), fz).normalize();
        gi = V(C.x + Math.sin(a) * ell(a), yi, C.z + Math.cos(a) * ell(a)); go = V(C.x + Math.sin(ao) * ell(ao), yo, C.z + Math.cos(ao) * ell(ao));
        if (fz > 0) { gi.x = lerp(gi.x, v0.x, fz); go.x = lerp(go.x, v0.x + perp.x * P.w, fz); }
      } else { const t = (u - P.ring) / (1 - P.ring); gi = v0.clone().lerp(vEnd, t); go = gi.clone().addScaledVector(perp, P.w); di = do_ = V(0, 0, -1); }
      const pi = land(gi, di), po = land(go, do_);
      rows.push({ u, pi, po, di, do_ }); }
    sides.push({ sg, rows }); }
  // stand the fold off the neck by `gap` and lift the band off the robe by `lift`; the far ends taper to nothing
  const path = [...sides[0].rows.slice().reverse().map(r => ({ ...r, sg: -1 })), ...sides[1].rows.slice(1).map(r => ({ ...r, sg: 1 }))];
  // the rays land on a faceted body: the two edges are eased along the band so the cloth runs in one line
  for (let it = 0; it < P.smooth; it++) for (const key of ['pi', 'po']) { const old = path.map(r => r[key].clone()); for (let r = 1; r < path.length - 1; r++) path[r][key] = old[r - 1].clone().add(old[r + 1]).multiplyScalar(0.25).addScaledVector(old[r], 0.5); }
  // the pendant hangs in front of the crossing (3A): its stone and the cord's end come forward over the band
  let pend = 0; { const c = V(K.va[0], K.va[1] - 0.015, 0); for (let i = 0; i < dr.role.length; i++) { const p = V().fromArray(dr.world, i * 3), q = dr.col; if (Math.hypot(p.x - c.x, p.y - c.y) > 0.045 || p.z < 0.06) continue;
    if (!(q[i * 3 + 1] > q[i * 3] * 1.05 && q[i * 3 + 1] > q[i * 3 + 2] * 1.05)) continue; moveRest(dr, i, p.add(V(0, 0, P.T + P.over + 0.004))); pend++; }
    if (pend) { dr.m.geometry.attributes.position.needsUpdate = true; dr.pos0 = dr.m.geometry.attributes.position.array.slice(); } }
  const nA = 6, sec = []; // section across the band: fold (round), then out to the seam
  const pos = [], Wsrc = [];
  for (let r = 0; r < path.length; r++) { const R = path[r], prev = path[Math.max(0, r - 1)], next = path[Math.min(path.length - 1, r + 1)];
    const tang = next.pi.clone().add(next.po).sub(prev.pi).sub(prev.po).normalize();
    const pi = R.pi.clone().addScaledVector(R.di, -P.gap), po = R.po.clone().addScaledVector(R.do_, -P.lift);
    const across = po.clone().sub(pi), nrm = V().crossVectors(tang, across).normalize(); if (nrm.dot(R.di.clone().negate().add(R.do_.clone().negate())) < 0) nrm.negate();
    const endK = Math.min(1, (1 - R.u) / P.endT), T = P.T * sm(endK) + (R.sg > 0 ? P.over : 0) * (1 - R.u < 0.5 ? 1 : 0);
    const cr = P.crease * Math.max(0, Math.sin(R.u * Math.PI * 7)) * sm(Math.max(0, Math.min(1, (P.ring + 0.05 - Math.abs(R.u - 0.3)) / 0.2))) ; // soft buckles where the band turns over the shoulder
    const ring = [];
    // back face (against the body), out across to the seam, up the front face, round the fold
    for (let a = 0; a <= nA; a++) { const t = a / nA; ring.push(pi.clone().lerp(po, t)); }
    for (let a = nA; a >= 0; a--) { const t = a / nA, bulge = Math.sin(Math.PI * t) * P.fold; ring.push(pi.clone().lerp(po, t).addScaledVector(nrm, T + bulge + cr * (1 - t))); }
    { const m = pi.clone().addScaledVector(nrm, T / 2).addScaledVector(across.clone().normalize(), -T * 0.55); ring.push(m); }
    sec.push(ring); }
  const nr = sec[0].length; for (const ring of sec) for (const p of ring) pos.push(p.x, p.y, p.z);
  // the fold catches the light in 3A: a lighter line along the collar's edge by the neck
  const colA = []; { const base = new THREE.Color(P.col), hi = base.clone().lerp(new THREE.Color(P.edgeCol), P.edgeK); for (const ring of sec) ring.forEach((_, a) => { const c = a === nr - 1 || a === nr - 2 || a === 0 ? hi : base; colA.push(c.r, c.g, c.b); }); }
  const idx = []; for (let r = 0; r < sec.length - 1; r++) for (let a = 0; a < nr; a++) { const a2 = (a + 1) % nr, i0 = r * nr + a, i1 = r * nr + a2, j0 = (r + 1) * nr + a, j1 = (r + 1) * nr + a2; idx.push(i0, j0, i1, i1, j0, j1); }
  // bone weights: the nearest robe vertex (rest), so the collar rides with the robe's neckline
  const n = pos.length / 3, si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), DSI = dr.m.geometry.attributes.skinIndex, DSW = dr.m.geometry.attributes.skinWeight, dn = dr.role.length;
  for (let i = 0; i < n; i++) { let best = -1, bd = 1e9; for (let j = 0; j < dn; j++) { if (dr.role[j] === 'skin') continue; const dx = dr.world[j * 3] - pos[i * 3], dy = dr.world[j * 3 + 1] - pos[i * 3 + 1], dz = dr.world[j * 3 + 2] - pos[i * 3 + 2], d = dx * dx + dy * dy + dz * dz; if (d < bd) { bd = d; best = j; } }
    for (let c = 0; c < 4; c++) { si[i * 4 + c] = DSI.getComponent(best, c); sw[i * 4 + c] = DSW.getComponent(best, c); } }
  const inv = new THREE.Matrix4().copy(dr.m.matrixWorld).invert(), lp = new Float32Array(pos.length), v = V();
  for (let i = 0; i < n; i++) { v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(inv); lp.set([v.x, v.y, v.z], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(lp, 3)); g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); g.setIndex(idx); g.computeVertexNormals(); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(colA), 3));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xffffff, roughness: 0.92, metalness: 0, side: THREE.DoubleSide, flatShading: !!P.flat });
  const m = new THREE.SkinnedMesh(g, mat); m.name = 'collar'; m.frustumCulled = false; m.position.copy(dr.m.position); m.quaternion.copy(dr.m.quaternion); m.scale.copy(dr.m.scale);
  dr.m.parent.add(m); m.updateMatrixWorld(true); m.bind(dr.m.skeleton, dr.m.bindMatrix); F.collar = m; F.meshes.push && 0;
  return { pend, rows: sec.length, verts: n, tris: idx.length / 3, nearTris: tris.length / 9 };
}

// ---------------------------------------------------------------------------------------------------------------
// Hands clear of the body (his note on lsr-slice1-look-5: "In the walking his hands are intersecting his body as well as
// the kneel"; his rule from the weapon swings, 2026-11-26: limbs never intersect the body). The UAL clips were made for
// a slimmer figure; on Vesper in the A2 wrap the forearms and hands sink into the skirt and sash in the walk, and into
// the raised thigh in the kneel. After a pose, the forearm and hand are tested against the posed robe and trousers (arm
// cloth left out), and where one sinks in, the upper arm turns at the shoulder just far enough to bring it out by
// `margin`. The turn per clip and phase is kept (`F.armCache`) so the playable page pays for it once a phase.
const ARMB = /Upperarm|Forearm|Hand|Finger|Thumb|Index|Mid|Ring|Pinky/;
function bodyBVH(F) {
  const tri = [], wv = V();
  for (const pt of F.dressParts) { const m = pt.m, G = m.geometry, SI = G.attributes.skinIndex, SW = G.attributes.skinWeight, bn = m.skeleton.bones, I = G.index.array, n = SI.count;
    const armW = new Float32Array(n); for (let i = 0; i < n; i++) for (let c = 0; c < 4; c++) if (ARMB.test(bn[SI.getComponent(i, c)]?.name || '')) armW[i] += SW.getComponent(i, c);
    const cache = new Map(), w = j => { let v = cache.get(j); if (!v) { v = V().fromBufferAttribute(G.attributes.position, j); m.applyBoneTransform(j, v); v.applyMatrix4(m.matrixWorld); cache.set(j, v); } return v; };
    for (let t = 0; t < I.length; t += 3) { if (armW[I[t]] > 0.25 || armW[I[t + 1]] > 0.25 || armW[I[t + 2]] > 0.25) continue; for (let k = 0; k < 3; k++) { const v = w(I[t + k]); tri.push(v.x, v.y, v.z); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tri), 3)); return new MeshBVH(g);
}
export function armClear(F, { margin = globalThis.DR_ARMGAP ?? 0.016, iters = 14, maxA = 0.7, key = null } = {}) {
  if (globalThis.DR_ARMCLEAR === false) return null;
  const B = F.bones; F.holder.updateMatrixWorld(true);
  if (key && F.armCache?.has(key)) { const c = F.armCache.get(key); for (const s of ['L', 'R']) { const b = B['shoulder' + s]; b.quaternion.premultiply(c[s]); b.updateMatrixWorld(true); } for (const m of F.meshes) m.skeleton.update(); return { cached: true }; }
  const q0 = { L: B.shoulderL.quaternion.clone(), R: B.shoulderR.quaternion.clone() };
  const bvh = bodyBVH(F), tgt = {}, sk = F.meshes[0].skeleton, bw = n => sk.bones.find(b => b.name === n);
  const axes = [['Hip', 'Spine02'], ['Spine02', 'NeckTwist01'], ['L_Thigh', 'L_Calf'], ['R_Thigh', 'R_Calf'], ['L_Calf', 'L_Foot'], ['R_Calf', 'R_Foot']].map(([a, b]) => [bw(a), bw(b)]);
  const segP = (p, a, b) => { const ab = b.clone().sub(a), t = Math.max(0, Math.min(1, p.clone().sub(a).dot(ab) / ab.lengthSq())); return a.clone().addScaledVector(ab, t); };
  const axisAt = q => { let best = null, bd = 9; for (const [a, b] of axes) { const r = segP(q, wp(a), wp(b)), d = r.distanceTo(q); if (d < bd) { bd = d; best = r; } } return best; };
  const out = {};
  for (const s of ['L', 'R']) { let turned = 0, worst0 = null, k = 0;
    for (; k < iters; k++) { const S = wp(B['shoulder' + s]), E = wp(B['elbow' + s]), W = wp(B['wrist' + s]), hb = B['wrist' + s], ch = hb.children.filter(c => c.isBone), Hd = ch.length ? W.clone().addScaledVector(ch.reduce((acc, c) => acc.add(wp(c)), V()).divideScalar(ch.length).sub(W).normalize(), 0.09) : W.clone().addScaledVector(W.clone().sub(E).normalize(), 0.09);
      const pts = [[E, W, 0.35, 0.042], [E, W, 0.6, 0.038], [E, W, 0.85, 0.034], [E, W, 1, 0.031], [W, Hd, 0.35, 0.036], [W, Hd, 0.7, 0.032], [W, Hd, 1, 0.026]].map(([a, b, t, r]) => [a.clone().lerp(b, t), r]);
      let worst = null;
      for (const [p, r] of pts) { bvh.closestPointToPoint(p, tgt); const q = tgt.point.clone(), a = axisAt(q), out2 = q.clone().sub(a); const inside = p.distanceTo(a) < q.distanceTo(a) && p.clone().sub(a).dot(out2) > 0 || p.distanceTo(a) < q.distanceTo(a) * 0.5;
        const sd = (inside ? -1 : 1) * p.distanceTo(q), need = r + margin - sd; if (need > 0 && (!worst || need > worst.need)) worst = { p, need, dir: inside ? out2.normalize() : p.clone().sub(q).normalize() }; }
      if (k === 0) worst0 = worst ? +worst.need.toFixed(3) : 0;
      if (!worst || turned > maxA) break;
      const arm = worst.p.clone().sub(S), ax = V().crossVectors(arm, worst.dir); if (ax.lengthSq() < 1e-10) break; ax.normalize();
      const perp = worst.dir.clone().sub(arm.clone().normalize().multiplyScalar(worst.dir.dot(arm.clone().normalize()))).length() * arm.length(), ang = Math.min(0.15, (worst.need + 0.002) / Math.max(0.05, perp));
      const b = B['shoulder' + s], dq = new THREE.Quaternion().setFromAxisAngle(ax, ang), bwq = b.getWorldQuaternion(new THREE.Quaternion()), pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
      b.quaternion.copy(pw.invert().multiply(dq).multiply(bwq)); b.updateMatrixWorld(true); turned += ang; }
    out[s] = { need0: worst0, turned: +turned.toFixed(3), it: k }; }
  for (const m of F.meshes) m.skeleton.update();
  if (key) { (F.armCache ||= new Map()).set(key, { L: B.shoulderL.quaternion.clone().multiply(q0.L.clone().invert()), R: B.shoulderR.quaternion.clone().multiply(q0.R.clone().invert()) }); }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The skirt as one sheet of cloth (his B on lsr-slice1-look-5: round the walk panel over the forward thigh and close the
// side gap in horse stance). The skirt bones move the cloth in columns, so a column lifted by a thigh stays a flat plate
// past the knee, and neighbouring columns part, opening ragged holes the trousers show through. After the bones, the
// skirt's own vertices are relaxed as cloth: each keeps its rest distance to its mesh neighbours (no tearing), falls
// under a small gravity (a panel past the knee hangs down), stays outside the leg capsules, and the rows at the sash are
// held where the bones put them.
export function clothRelax(F, o = {}) {
  const P = Object.assign({ iters: 40, g: 0.001, gap: 0.008, pin: 0.06, stiff: 1, capK: 1, liftK: 0.5, sew: 0.035, hemBins: 40, hemGap: 0.08, leash: 0, leashUp: 0.03, leashRows: 3, smooth: 5, smoothIters: 12, bend: 0.5 }, globalThis.DR_CLOTH || {}, o);
  if (globalThis.DR_CLOTH === false || !F.skirtRig) return null;
  const dr = F.dressParts.find(p => !p.trou); if (!dr) return null; const m = dr.m, L = F.lm; F.holder.updateMatrixWorld(true);
  if (!dr.cloth) { // particles: one per welded skirt vertex, edges from the skirt's triangles
    const keyOf = j => posKey(dr.world, j, 4000), pid = new Map(), parts = [], vOf = [];
    const isS = j => dr.role[j] === 'skirt' || dr.role[j] === 'tail' || (dr.role[j] === 'trim' && dr.world[j * 3 + 1] < L.waistY);
    const I = m.geometry.index.array; const used = new Set(I);
    for (const j of used) { if (!isS(j)) continue; const k = keyOf(j); let p = pid.get(k); if (p === undefined) { p = parts.length; pid.set(k, p); parts.push({ js: [], y: dr.world[j * 3 + 1] }); } parts[p].js.push(j); vOf[j] = p; }
    const E = new Map(); for (let t = 0; t < I.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const pa = vOf[I[t + a]], pb = vOf[I[t + b]]; if (pa === undefined || pb === undefined || pa === pb) continue; const k = pa < pb ? pa + ',' + pb : pb + ',' + pa; if (!E.has(k)) E.set(k, [Math.min(pa, pb), Math.max(pa, pb)]); }
    // a vertex that shares a triangle with non-skirt cloth (sash, robe) is held
    const held = new Uint8Array(parts.length); for (let t = 0; t < I.length; t += 3) { const s = [0, 1, 2].map(c => isS(I[t + c])); if (s.some(x => x) && !s.every(x => x)) for (let c = 0; c < 3; c++) if (vOf[I[t + c]] !== undefined) held[vOf[I[t + c]]] = 1; }
    const top = Math.max(...parts.map(p => p.y)); parts.forEach((p, k) => { if (p.y > top - P.pin) held[k] = 1; });
    // the side slits: where two open edges of the skirt lie within `sew` of each other at rest and are not already joined,
    // they are sewn (held at their rest distance), so a thigh pushes the cloth out instead of through the opening
    let sewn = 0; { const cnt = new Map(); for (let t = 0; t < I.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const pa = vOf[I[t + a]], pb = vOf[I[t + b]]; if (pa === undefined || pb === undefined || pa === pb) continue; const k = pa < pb ? pa + ',' + pb : pb + ',' + pa; cnt.set(k, (cnt.get(k) || 0) + 1); }
      const bnd = new Set(); for (const [k, c] of cnt) if (c === 1) for (const x of k.split(',')) bnd.add(+x);
      const nb = new Map(); for (const [a, b] of E.values()) { (nb.get(a) || nb.set(a, new Set()).get(a)).add(b); (nb.get(b) || nb.set(b, new Set()).get(b)).add(a); }
      const near2 = (a, b) => { const A = nb.get(a) || new Set(); if (A.has(b)) return true; for (const x of A) if ((nb.get(x) || new Set()).has(b)) return true; return false; };
      const B = [...bnd], pos = k => { const j = parts[k].js[0]; return V(dr.world[j * 3], dr.world[j * 3 + 1], dr.world[j * 3 + 2]); };
      for (let i = 0; i < B.length; i++) { const pa = pos(B[i]); let best = -1, bd = P.sew; for (let k = 0; k < B.length; k++) { if (k === i || near2(B[i], B[k])) continue; const d = pa.distanceTo(pos(B[k])); if (d < bd) { bd = d; best = k; } }
        if (best >= 0 && B[i] < B[best]) { E.set('s' + B[i] + ',' + B[best], [B[i], B[best]]); sewn++; } }
      dr.clothBnd = bnd; }
    const edges = [...E.values()].map(([a, b]) => { const ja = parts[a].js[0], jb = parts[b].js[0]; return [a, b, Math.hypot(dr.world[ja * 3] - dr.world[jb * 3], dr.world[ja * 3 + 1] - dr.world[jb * 3 + 1], dr.world[ja * 3 + 2] - dr.world[jb * 3 + 2])]; });
    // the hem: the skirt is a closed shell, so its hem is the fold at the bottom, not an open edge. Around the hips' axis
    // the skirt is cut into `hemBins` columns; in each, the particles within 2 cm of the column's lowest are the hem. The
    // loop joins each column's hem to the next column's (`hemE`), skipping pairs that sit more than `hemGap` apart at rest
    // (the side slits and the walk panel's sides are cuts, not jags)
    let cx = 0, cz = 0; for (const p of parts) { const j = p.js[0]; cx += dr.world[j * 3]; cz += dr.world[j * 3 + 2]; } cx /= parts.length; cz /= parts.length;
    const NB = P.hemBins, col = parts.map(p => { const j = p.js[0]; return Math.floor(((Math.atan2(dr.world[j * 3 + 2] - cz, dr.world[j * 3] - cx) + Math.PI) / (2 * Math.PI)) * NB) % NB; });
    const low = new Array(NB).fill(9); parts.forEach((p, k) => { if (!held[k]) low[col[k]] = Math.min(low[col[k]], p.y); });
    const hem = new Uint8Array(parts.length), byCol = Array.from({ length: NB }, () => []); parts.forEach((p, k) => { if (!held[k] && p.y < low[col[k]] + 0.02) { hem[k] = 1; byCol[col[k]].push(k); } });
    const rp = k => { const j = parts[k].js[0]; return V(dr.world[j * 3], dr.world[j * 3 + 1], dr.world[j * 3 + 2]); };
    const hemE = []; for (let c = 0; c < NB; c++) { const A = byCol[c], Bc = byCol[(c + 1) % NB]; if (!A.length || !Bc.length) continue;
      let best = null; for (const a of A) for (const b of Bc) { const d = rp(a).distanceTo(rp(b)); if (!best || d < best[2]) best = [a, b, d]; }
      if (best[2] < P.hemGap) hemE.push(best); }
    for (let c = 0; c < NB; c++) { const A = byCol[c]; for (let i = 1; i < A.length; i++) hemE.push([A[0], A[i], rp(A[0]).distanceTo(rp(A[i]))]); }
    const rest = new Float32Array(parts.length * 3); parts.forEach((p, k) => rest.set(rp(k).toArray(), k * 3));
    // rows up from the hem (graph distance through the mesh), so the leash can loosen with height
    const nbr = Array.from({ length: parts.length }, () => []); for (const [a, b] of edges) { nbr[a].push(b); nbr[b].push(a); }
    const ring = new Int16Array(parts.length).fill(99), qq = []; for (let k = 0; k < parts.length; k++) if (hem[k]) { ring[k] = 0; qq.push(k); }
    for (let h = 0; h < qq.length; h++) { const a = qq[h]; for (const b of nbr[a]) if (ring[b] > ring[a] + 1) { ring[b] = ring[a] + 1; qq.push(b); } }
    // bend springs (Lander's third kind): each pair of a particle's neighbours that lie nearly opposite at rest keeps its
    // rest distance, so a panel bends in a curve over a thigh instead of folding sharp at single edges
    const bend = [], seen = new Set(); for (let k = 0; k < parts.length; k++) { const N = nbr[k]; for (let i = 0; i < N.length; i++) for (let j2 = i + 1; j2 < N.length; j2++) { const a = N[i], b = N[j2]; if (nbr[a].includes(b)) continue;
      const pk = rp(k), u = rp(a).sub(pk), w = rp(b).sub(pk); if (u.normalize().dot(w.normalize()) > -0.85) continue; const key = a < b ? a + ',' + b : b + ',' + a; if (seen.has(key)) continue; seen.add(key); bend.push([a, b, rp(a).distanceTo(rp(b))]); } }
    dr.cloth = { parts, edges, held, sewn, hem, hemE, ring, rest, bend }; }
  const { parts, edges, held, sewn, hem, hemE, ring, rest, bend } = dr.cloth, n = parts.length, X = new Float32Array(n * 3), v = V();
  for (let k = 0; k < n; k++) { const j = parts[k].js[0]; v.fromBufferAttribute(m.geometry.attributes.position, j); m.applyBoneTransform(j, v); v.applyMatrix4(m.matrixWorld); X.set([v.x, v.y, v.z], k * 3); }
  const X0 = X.slice(); // where the bones and the drape put each particle: the leash's anchor (Alan Wake's max distance)
  // the trousers puff out most where a thigh is raised (horse stance), so a thigh's capsule grows with its lift from hanging
  const caps = F.skirtRig.caps.map(c => { const a = wp(c.a), b = wp(c.b), lift = Math.min(1, Math.acos(Math.max(-1, Math.min(1, b.clone().sub(a).normalize().y * -1))) / (Math.PI / 2)), k = P.capK + (/^hip/.test(c.name) ? P.liftK * lift * lift : 0); return { a, b, r0: c.r0 * k + P.gap, r1: c.r1 * k + P.gap }; });
  const q = V(), p = V(), ab = V();
  for (let it = 0; it < P.iters; it++) {
    for (let k = 0; k < n; k++) if (!held[k]) X[k * 3 + 1] -= P.g;
    for (const [a, b, r] of edges) { const dx = X[b * 3] - X[a * 3], dy = X[b * 3 + 1] - X[a * 3 + 1], dz = X[b * 3 + 2] - X[a * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-9, c = (d - r) / d * P.stiff, wa = held[a] ? 0 : 1, wb = held[b] ? 0 : 1, ws = wa + wb; if (!ws) continue;
      X[a * 3] += dx * c * wa / ws; X[a * 3 + 1] += dy * c * wa / ws; X[a * 3 + 2] += dz * c * wa / ws; X[b * 3] -= dx * c * wb / ws; X[b * 3 + 1] -= dy * c * wb / ws; X[b * 3 + 2] -= dz * c * wb / ws; }
    if (P.bend) for (const [a, b, r] of bend) { const dx = X[b * 3] - X[a * 3], dy = X[b * 3 + 1] - X[a * 3 + 1], dz = X[b * 3 + 2] - X[a * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-9, c = (d - r) / d * P.bend, wa = held[a] ? 0 : 1, wb = held[b] ? 0 : 1, ws = wa + wb; if (!ws) continue;
      X[a * 3] += dx * c * wa / ws; X[a * 3 + 1] += dy * c * wa / ws; X[a * 3 + 2] += dz * c * wa / ws; X[b * 3] -= dx * c * wb / ws; X[b * 3 + 1] -= dy * c * wb / ws; X[b * 3 + 2] -= dz * c * wb / ws; }
    for (let k = 0; k < n; k++) { if (held[k]) continue; p.fromArray(X, k * 3);
      for (const c of caps) { ab.copy(c.b).sub(c.a); const t = Math.max(0, Math.min(1, p.clone().sub(c.a).dot(ab) / ab.lengthSq())); q.copy(c.a).addScaledVector(ab, t); const r = c.r0 + (c.r1 - c.r0) * t, d = p.distanceTo(q); if (d < r) p.sub(q).setLength(r).add(q); }
      X.set([p.x, p.y, p.z], k * 3); }
    // the leash (research test 1): a hem particle may not leave its anchor by more than `leash`, loosening by `leashUp`
    // a row up from the hem, so a few particles cannot be dragged far from their neighbours
    if (P.leash) for (let k = 0; k < n; k++) { if (held[k] || ring[k] > P.leashRows) continue; const lim = P.leash + P.leashUp * ring[k], dx = X[k * 3] - X0[k * 3], dy = X[k * 3 + 1] - X0[k * 3 + 1], dz = X[k * 3 + 2] - X0[k * 3 + 2], d = Math.hypot(dx, dy, dz);
      if (d > lim) { const f = lim / d; X[k * 3] = X0[k * 3] + dx * f; X[k * 3 + 1] = X0[k * 3 + 1] + dy * f; X[k * 3 + 2] = X0[k * 3 + 2] + dz * f; } } }
  // the hem smoothed along its loop (research test 2): Taubin passes (shrink then inflate) on each hem particle's move
  // from rest, so the hem's own cut (corners, slits) is kept and only the jag between neighbours goes. The two rows above follow
  // at their rest lengths, then the leg capsules push them back out, so smoothing cannot lay the hem into a thigh
  if (P.smooth) { const hn = Array.from({ length: n }, () => []); for (const [a, b] of hemE) { hn[a].push(b); hn[b].push(a); }
    const Y = new Float32Array(n * 3);
    for (let s = 0; s < P.smooth * 2; s++) { const lam = s % 2 ? -0.53 : 0.5; Y.set(X);
      for (let k = 0; k < n; k++) { if (!hem[k] || held[k] || hn[k].length < 1) continue; for (let c = 0; c < 3; c++) { let a = 0; for (const b of hn[k]) a += X[b * 3 + c] - rest[b * 3 + c]; Y[k * 3 + c] = X[k * 3 + c] + lam * (a / hn[k].length - (X[k * 3 + c] - rest[k * 3 + c])); } }
      X.set(Y); }
    for (let it = 0; it < P.smoothIters; it++) {
      for (const [a, b, r] of edges) { if (ring[a] > 2 && ring[b] > 2) continue; const dx = X[b * 3] - X[a * 3], dy = X[b * 3 + 1] - X[a * 3 + 1], dz = X[b * 3 + 2] - X[a * 3 + 2], d = Math.hypot(dx, dy, dz) || 1e-9, c = (d - r) / d, wa = held[a] || hem[a] ? 0 : 1, wb = held[b] || hem[b] ? 0 : 1, ws = wa + wb; if (!ws) continue;
        X[a * 3] += dx * c * wa / ws; X[a * 3 + 1] += dy * c * wa / ws; X[a * 3 + 2] += dz * c * wa / ws; X[b * 3] -= dx * c * wb / ws; X[b * 3 + 1] -= dy * c * wb / ws; X[b * 3 + 2] -= dz * c * wb / ws; } }
    for (let k = 0; k < n; k++) { if (held[k] || ring[k] > 2) continue; p.fromArray(X, k * 3);
      for (const c of caps) { ab.copy(c.b).sub(c.a); const t = Math.max(0, Math.min(1, p.clone().sub(c.a).dot(ab) / ab.lengthSq())); q.copy(c.a).addScaledVector(ab, t); const r = c.r0 + (c.r1 - c.r0) * t, d = p.distanceTo(q); if (d < r) p.sub(q).setLength(r).add(q); }
      X.set([p.x, p.y, p.z], k * 3); } }
  dr.clothX = X; dr.clothX0 = X0;
  let moved = 0; for (let k = 0; k < n; k++) { if (held[k]) continue; v.fromArray(X, k * 3); for (const j of parts[k].js) setWorld(m, j, v); moved++; }
  m.geometry.attributes.position.needsUpdate = true; return { n, edges: edges.length, sewn, moved };
}

// The hem's numbers for the research tests: along the hem loop, the largest change in height step between neighbours
// from rest (`jump`, cm), the mean step (`mean`), and the count of hem edges stretched past 1.5x rest (`long`). Read after a pose or clip.
export function hemStats(F) {
  const dr = F.dressParts?.find(p => !p.trou); if (!dr?.cloth || !dr.clothX) return null; const X = dr.clothX, { hemE } = dr.cloth;
  const R = dr.cloth.rest; let jump = 0, sum = 0, long = 0; for (const [a, b, r] of hemE) { const dy = Math.abs((X[a * 3 + 1] - X[b * 3 + 1]) - (R[a * 3 + 1] - R[b * 3 + 1])), d = Math.hypot(X[a * 3] - X[b * 3], X[a * 3 + 1] - X[b * 3 + 1], X[a * 3 + 2] - X[b * 3 + 2]); jump = Math.max(jump, dy); sum += dy; if (r && d > 1.5 * r) long++; }
  let drift = 0; for (let k = 0; k < dr.cloth.hem.length; k++) if (dr.cloth.hem[k]) drift = Math.max(drift, Math.hypot(X[k * 3] - dr.clothX0[k * 3], X[k * 3 + 1] - dr.clothX0[k * 3 + 1], X[k * 3 + 2] - dr.clothX0[k * 3 + 2]));
  return { hemEdges: hemE.length, jump: +(jump * 100).toFixed(2), mean: +(sum / Math.max(1, hemE.length) * 100).toFixed(2), long, drift: +(drift * 100).toFixed(1) };
}
