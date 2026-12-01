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
      if (opts.shape) opts.shape(acc, v);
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

// ---------------------------------------------------------------------------------------------------------------
// The dressed garment set as recipe parts. Region (height, bone axis, distance from the centre line) decides the role;
// the painted texture class only separates cloth from skin and light cloth from dark cloth inside a region.
// The A2 recipe is the garment as Tripo made it from Round 3A, so A2 is the identity and a recipe moves the garment
// by its difference from A2 (hem, flare, ease, sash h, tails, trousers loose, wrap ease) and repaints it by role.
export async function addDressParts(F) {
  if (F.dressParts) return F.dressParts;
  F.holder.updateMatrixWorld(true);
  const L = F.lm, B = L.bw, l = F.fr.l, f = F.fr.f, T = await texPixels(F.dress[0].material.map); F.T2 = T;
  const out = [];
  for (const m of F.dress) {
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
    for (let i = 0; i < n; i++) { v.fromArray(world, i * 3); const k = Math.max(1, ccnt[i]); v.userData = { c: [ccol[i * 3] / k, ccol[i * 3 + 1] / k, ccol[i * 3 + 2] / k] }; const r = dressRole(F, v, cls[i]); role[i] = r.role; fore[i] = r.fore; }
    // a UV seam splits a vertex into copies at one position; the copies must take one role, or a deform opens the seam
    { const groups = new Map(); for (let i = 0; i < n; i++) { const k = [0, 1, 2].map(c => Math.round(world[i * 3 + c] * 2e4)).join(','); (groups.get(k) || groups.set(k, []).get(k)).push(i); }
      for (const g of groups.values()) { if (g.length < 2) continue; const cnt = {}; for (const i of g) cnt[role[i]] = (cnt[role[i]] || 0) + 1; const r = Object.entries(cnt).sort((a, b) => b[1] - a[1])[0][0]; for (const i of g) role[i] = r; } }
    out.push({ m, idx: 100, group: 'body', dress: true, cls, role, fore, world, pos0: P.array.slice() });
  }
  F.dressParts = out; F.parts.push(...out);
  return out;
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
  F.resetAll(); F.recipe = R;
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
  for (const pt of parts) { const UV = pt.m.geometry.attributes.uv; for (let i = 0; i < pt.role.length; i++) if (pt.role[i] === want) { const c = sample(useT, UV.getX(i), UV.getY(i)); if (colourClass(c) !== 'skin') continue; acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]; n++; } }
  return new THREE.Color(acc[0] / n, acc[1] / n, acc[2] / n); }
function mean3(F) { if (F.mean3) return F.mean3; const acc = Array.from({ length: 11 }, () => [0, 0, 0, 0]);
  for (const q of F.dressParts) { const UV = q.m.geometry.attributes.uv, used = new Uint8Array(q.role.length); for (const i of q.m.geometry.index.array) used[i] = 1;
    for (let i = 0; i < q.role.length; i++) { const r = DROLE[q.role[i]]; if (!r || !used[i]) continue; const c = new THREE.Color(...sample(F.T2, UV.getX(i), UV.getY(i))).convertSRGBToLinear(); const a = acc[r]; a[0] += c.r; a[1] += c.g; a[2] += c.b; a[3]++; } }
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
    { const B = F.lm.bw, ch = new Float32Array(n), sm = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
      for (let i = 0; i < n; i++) { const p = V().fromArray(pt.world, i * 3), d = p.clone().sub(B.hips), x = Math.abs(d.dot(F.fr.l)), z = d.dot(F.fr.f);
        ch[i] = z > 0.03 ? sm(1.12, 1.18, p.y) * (1 - sm(1.31, 1.36, p.y)) * (1 - sm(0.09, 0.14, x)) : 0; }
      G.setAttribute('lsChest', new THREE.BufferAttribute(ch, 1)); }
    const m3t = mean3(F)[5], trou = m3t ? new THREE.Color(Math.min(1, m3t.r * 1.5 + 0.02), Math.min(1, m3t.g * 1.5 + 0.02), Math.min(1, m3t.b * 1.5 + 0.02)).multiply(new THREE.Color(0.98, 0.97, 1.02)) : new THREE.Color(0.05, 0.05, 0.05);
    const m3 = mean3(F), robeL = m3[1] ? 0.2126 * m3[1].r + 0.7152 * m3[1].g + 0.0722 * m3[1].b : 0.4;
    // the texture is sRGB; the shader works on linear diffuse, so reference values are converted
    if (!F.skinPair) { const vs = avgClass(F.T, F.parts.filter(p => !p.dress && p.group === 'arm'), 'skin', F.T), ds = avgClass(F.T2, F.dressParts, 'skin', F.T2);
      F.skinPair = [vs.clone().convertSRGBToLinear(), ds.clone().convertSRGBToLinear()]; }
    const col = c => new THREE.Color(c); // three converts hex to linear (ColorManagement)
    // A2 is the garment as Tripo painted it from Round 3A, so A2 leaves the paint as made; another recipe moves each role
    // by the ratio of its colour to the A2 colour. Skin takes Vesper's own skin.
    const A = A2, rat = (a, b) => { const x = col(a), y = col(b); return new THREE.Color(Math.min(3, x.r / Math.max(y.r, 1e-3)), Math.min(3, x.g / Math.max(y.g, 1e-3)), Math.min(3, x.b / Math.max(y.b, 1e-3))); };
    const sk = F.skinPair, skinR = new THREE.Color(sk[0].r / sk[1].r, sk[0].g / sk[1].g, sk[0].b / sk[1].b);
    const target = [null, rat(R.robe.color, A.robe.color), rat(R.robe.trim, A.robe.trim), rat(R.robe.underwrap, A.robe.underwrap), rat(R.sash.color, A.sash.color), rat(R.trousers.color, A.trousers.color), rat(R.legwraps.color, A.legwraps.color), rat(R.legwraps.band, A.legwraps.band), rat(R.shoes.color, A.shoes.color), rat(R.robe.bracer, A.robe.bracer), skinR];
    const meanL = new Array(11).fill(1);
    const m = pt.mat0.clone(); m.roughness = 0.9; m.metalness = 0; m.flatShading = pt.mat0.flatShading;
    m.onBeforeCompile = sh => {
      sh.uniforms.lsT = { value: target.map(c => c || new THREE.Color(0, 0, 0)) }; sh.uniforms.lsMean = { value: meanL }; sh.uniforms.lsLift = { value: globalThis.DR_LIFT ?? 1 }; sh.uniforms.lsRobeL = { value: robeL }; sh.uniforms.lsHemMoved = { value: R.robe.hem !== A2.robe.hem ? 1 : 0 }; sh.uniforms.lsTrou = { value: trou };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lsRole; attribute float lsChest; attribute float lsJoin; flat varying float vRole; varying float vChest; varying float vJoin;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRole = lsRole; vChest = lsChest; vJoin = lsJoin;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lsT[11]; uniform float lsMean[11]; uniform float lsLift; uniform float lsRobeL; uniform float lsHemMoved; uniform vec3 lsTrou; flat varying float vRole; varying float vChest; varying float vJoin;')
        .replace('#include <map_fragment>', `#include <map_fragment>
        {
          int rl = int(floor(vRole + 0.5));
          // the texel says slate or not: a cool dark texel in a robe or wrap region is slate cloth (the lapel band, the
          // trouser puff over the wraps), so it takes the trim or the trousers colour of the recipe
          float slateW; { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float warm = clamp((c.r - c.b) / max(lum, 1e-3) * 1.5, 0.0, 1.0); slateW = (1.0 - smoothstep(0.10, 0.24, lum)) * (1.0 - warm); }
          // grade to Round 3A: Tripo painted the slate cloth (trousers, sash, collar trim) near black; 3A draws it as a
          // neutral charcoal. Cool dark texels are lifted to that grey, warm darks (bracers, shoes, wrap bands) are not.
          { vec3 c = diffuseColor.rgb; float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
            float warm = clamp((c.r - c.b) / max(lum, 1e-3) * 1.5, 0.0, 1.0), w = (1.0 - smoothstep(0.03, 0.11, lum)) * (1.0 - warm) * lsLift;
            diffuseColor.rgb = mix(c, (vec3(lum) * 2.2 + 0.045) * vec3(0.98, 0.97, 1.02), w); }
          // the chest: Tripo painted a bust's light and shadow; inside the chest window the robe's painted value is pulled
          // toward the robe's mean so Vesper's flatter chest is not drawn back in by paint
          if (vChest > 0.0 && rl == 1) { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb *= mix(1.0, clamp(lsRobeL / max(lum, 1e-3), 0.7, 1.5), vChest * 0.75); }
          // a moved hem stretches the faces that join it to the trousers: they take the trousers' colour
          if (lsHemMoved > 0.5 && vJoin > 0.99) diffuseColor.rgb = lsTrou;
          else if (rl > 0) {
            vec3 t = lsT[rl];
            if (rl == 1) t = mix(t, lsT[2], slateW);
            else if (rl == 6 || rl == 7) t = mix(t, lsT[5], slateW);
            diffuseColor.rgb *= t;
          }
        }`);
    };
    m.customProgramCacheKey = () => 'lsdress4';
    pt.m.material = m;
  }
}
export function debugDressRoles(F) {
  const C = { skin: '#e9a', robe: '#eee', sleeve: '#fc9', skirt: '#cc8', trim: '#335', sash: '#36c', tail: '#3cf', trousers: '#444', wrap: '#a83', band: '#630', shoe: '#111', bracer: '#c0c' };
  for (const pt of F.dressParts) { const n = pt.role.length, c = new Float32Array(n * 3), k = new THREE.Color();
    for (let i = 0; i < n; i++) { k.set(C[pt.role[i]] || '#f0f'); c.set([k.r, k.g, k.b], i * 3); }
    pt.m.geometry.setAttribute('color', new THREE.BufferAttribute(c, 3)); pt.m.material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }); }
}
// Vesper's own stand collar sits above the A2 neckline, which Round 3A draws open to the skin: it is painted as his neck
export function paintNeck(F, R) {
  const B = F.lm.bw;
  for (const pt of F.parts) {
    if (pt.dress || pt.group !== 'head') continue;
    if (!pt.matN) pt.matN = pt.m.material;
    if (!R) { pt.m.material = pt.matN; continue; }
    const n = pt.role.length, flag = new Float32Array(n); let any = 0;
    for (let i = 0; i < n; i++) { const y = pt.world[i * 3 + 1], c = pt.cls[i]; if (c !== 'skin' && c !== 'dark' && y < B.neck.y + 0.08) { flag[i] = 1; any++; } else if (y < B.neck.y + 0.14) { flag[i] = 0.25; any++; } }
    if (!any) continue;
    pt.m.geometry.setAttribute('lsNeck', new THREE.BufferAttribute(flag, 1));
    const m = pt.matN.clone(), t = F.skinPair ? F.skinPair[0].clone() : new THREE.Color(R.robe.underwrap);
    m.onBeforeCompile = sh => { sh.uniforms.lsU = { value: t };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float lsNeck; varying float vNeck;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvNeck = lsNeck;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 lsU; varying float vNeck;').replace('#include <map_fragment>', `#include <map_fragment>
        if (vNeck > 0.5 || (vNeck > 0.01 && diffuseColor.b > diffuseColor.r * 1.05)) { float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)); diffuseColor.rgb = lsU * clamp(lum / 0.12, 0.6, 1.0); }`); };
    m.customProgramCacheKey = () => 'lsneck3'; pt.m.material = m;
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
