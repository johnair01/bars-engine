#!/usr/bin/env node
// Repairs the cave GLBs in content/ontology-game/cave in place (no dependencies):
//   daemons: GLB_CHUNK_LENGTH_UNALIGNED -> JSON and BIN chunks padded to 4 bytes, buffer byteLength updated.
//   spirits: ACCESSOR_MIN_MISMATCH / ACCESSOR_ELEMENT_OUT_OF_MIN_BOUND -> declared accessor min/max recomputed from the data.
//   player:  VALUE_NOT_IN_RANGE byteStride 3 -> quantized VEC3 views repacked to stride 4;
//            MESH_PRIMITIVE_MORPH_TARGET_INVALID_ATTRIBUTE_COUNT -> mismatched targets removed (weights 0);
//            ACCESSOR_WEIGHTS_NON_NORMALIZED / ACCESSOR_JOINTS_USED_ZERO_WEIGHT -> weights normalized, zero-weight
//            joint indices zeroed; NODE_SKINNED_MESH_NON_ROOT -> skinned mesh nodes moved to the scene root; unused
//            accessors and bufferViews dropped.
// Usage: node tools/webgpu-stack/repair-cave-gltfs.mjs [--write] [--json] [files...]
// Without --write nothing is changed. Run the preflight after --write: node tools/webgpu-stack/preflight.mjs
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const write = args.includes('--write');
const jsonOut = args.includes('--json');
const given = args.filter((a) => !a.startsWith('--'));
const rel = (p) => relative(root, p);
const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (name.toLowerCase().endsWith('.glb')) out.push(p);
  }
  return out;
};
const COMPONENTS = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };
const pad4 = (n) => (n + 3) & ~3;

function parseGlb(buf) {
  if (buf.toString('ascii', 0, 4) !== 'glTF') return null;
  let off = 12; let json = null; let bin = null; let jsonChunkLen = 0;
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off), type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'JSON') { jsonChunkLen = len; json = JSON.parse(buf.toString('utf8', off + 8, off + 8 + len)); }
    if (type.startsWith('BIN')) bin = Buffer.from(buf.subarray(off + 8, off + 8 + len));
    off += 8 + len;
  }
  return { json, bin, jsonChunkLen, version: buf.readUInt32LE(4) };
}

function buildGlb(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  if (js.length % 4) js = Buffer.concat([js, Buffer.alloc(pad4(js.length) - js.length, 0x20)]);
  const binLen = bin.length;
  const chunks = [js];
  if (binLen) {
    const b = Buffer.alloc(pad4(binLen)); bin.copy(b);
    chunks.push(b);
  }
  const total = 12 + chunks.reduce((n, c) => n + 8 + c.length, 0);
  const out = Buffer.alloc(total);
  out.write('glTF', 0, 'ascii'); out.writeUInt32LE(2, 4); out.writeUInt32LE(total, 8);
  let off = 12;
  out.writeUInt32LE(js.length, off); out.write('JSON', off + 4, 'ascii'); js.copy(out, off + 8); off += 8 + js.length;
  if (binLen) { out.writeUInt32LE(pad4(binLen), off); out.write('BIN\0', off + 4, 'ascii'); chunks[1].copy(out, off + 8); }
  return out;
}

function scalar(dv, off, ct) {
  switch (ct) {
    case 5120: return dv.getInt8(off);
    case 5121: return dv.getUint8(off);
    case 5122: return dv.getInt16(off, true);
    case 5123: return dv.getUint16(off, true);
    case 5125: return dv.getUint32(off, true);
    case 5126: return dv.getFloat32(off, true);
  }
  return NaN;
}

function accessorBounds(acc, json, bin) {
  if (acc.sparse) return null;
  const bv = json.bufferViews?.[acc.bufferView];
  if (!bv || !bin) return null;
  const n = COUNTS[acc.type], size = COMPONENTS[acc.componentType], stride = bv.byteStride || n * size;
  const base = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const min = new Array(n).fill(Infinity), max = new Array(n).fill(-Infinity);
  for (let i = 0; i < acc.count; i++) {
    for (let c = 0; c < n; c++) {
      const off = base + i * stride + c * size;
      if (off + size > bin.byteLength) return null;
      const v = scalar(dv, off, acc.componentType);
      if (Number.isFinite(v)) { if (v < min[c]) min[c] = v; if (v > max[c]) max[c] = v; }
    }
  }
  if (!min.every(Number.isFinite) || !max.every(Number.isFinite)) return null;
  return { min, max };
}

// Drop accessors and bufferViews that nothing references (after removing invalid morph targets).
function pruneUnused(json) {
  const usedAcc = new Set();
  const addAcc = (a) => { if (a !== undefined) usedAcc.add(a); };
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    for (const a of Object.values(prim.attributes || {})) addAcc(a);
    addAcc(prim.indices);
    for (const t of prim.targets || []) for (const a of Object.values(t)) addAcc(a);
  }
  for (const skin of json.skins || []) addAcc(skin.inverseBindMatrices);
  for (const anim of json.animations || []) for (const s of anim.samplers || []) { addAcc(s.input); addAcc(s.output); }
  const accMap = new Map();
  json.accessors.forEach((a, i) => { if (usedAcc.has(i)) accMap.set(i, accMap.size); });
  const removedAccessors = json.accessors.length - accMap.size;
  if (removedAccessors) {
    for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
      for (const k of Object.keys(prim.attributes || {})) prim.attributes[k] = accMap.get(prim.attributes[k]);
      if (prim.indices !== undefined) prim.indices = accMap.get(prim.indices);
      for (const t of prim.targets || []) for (const k of Object.keys(t)) t[k] = accMap.get(t[k]);
    }
    for (const skin of json.skins || []) if (skin.inverseBindMatrices !== undefined) skin.inverseBindMatrices = accMap.get(skin.inverseBindMatrices);
    for (const anim of json.animations || []) for (const s of anim.samplers || []) { s.input = accMap.get(s.input); s.output = accMap.get(s.output); }
    json.accessors = json.accessors.filter((a, i) => usedAcc.has(i));
  }
  const usedBv = new Set();
  for (const a of json.accessors) {
    if (a.bufferView !== undefined) usedBv.add(a.bufferView);
    if (a.sparse) { usedBv.add(a.sparse.indices.bufferView); usedBv.add(a.sparse.values.bufferView); }
  }
  for (const img of json.images || []) if (img.bufferView !== undefined) usedBv.add(img.bufferView);
  const bvMap = new Map();
  json.bufferViews.forEach((b, i) => { if (usedBv.has(i)) bvMap.set(i, bvMap.size); });
  const removedBufferViews = json.bufferViews.length - bvMap.size;
  if (removedBufferViews) {
    for (const a of json.accessors) {
      if (a.bufferView !== undefined) a.bufferView = bvMap.get(a.bufferView);
      if (a.sparse) { a.sparse.indices.bufferView = bvMap.get(a.sparse.indices.bufferView); a.sparse.values.bufferView = bvMap.get(a.sparse.values.bufferView); }
    }
    for (const img of json.images || []) if (img.bufferView !== undefined) img.bufferView = bvMap.get(img.bufferView);
    json.bufferViews = json.bufferViews.filter((b, i) => usedBv.has(i));
  }
  return { removedAccessors, removedBufferViews };
}

function inspect(file) {
  const buf = readFileSync(file);
  const glb = parseGlb(buf);
  if (!glb || !glb.json) return { file: rel(file), status: 'skipped', reason: 'not a GLB' };
  const { json } = glb;
  let bin = glb.bin ? Buffer.from(glb.bin) : Buffer.alloc(0);
  const fixes = [];
  const unresolved = [];

  // Mismatched morph targets (attribute counts differ from the base primitive) are dropped.
  let removedTargets = 0, removedTargetMeshes = 0;
  for (const mesh of json.meshes || []) {
    let removed = false;
    for (const prim of mesh.primitives || []) {
      if (!prim.targets?.length) continue;
      const base = json.accessors?.[prim.attributes?.POSITION]?.count;
      const mismatch = prim.targets.some((t) => Object.values(t).some((a) => json.accessors?.[a]?.count !== base));
      if (!mismatch) continue;
      removed = true; removedTargets += prim.targets.length;
      delete prim.targets;
    }
    if (removed) {
      removedTargetMeshes++;
      delete mesh.weights;
      if (mesh.extras?.targetNames) {
        delete mesh.extras.targetNames;
        if (!Object.keys(mesh.extras).length) delete mesh.extras;
      }
    }
  }
  if (removedTargets) fixes.push(`remove-mismatched-morph-targets (${removedTargets} on ${removedTargetMeshes} meshes)`);

  if (removedTargets) {
    const { removedAccessors, removedBufferViews } = pruneUnused(json);
    if (removedAccessors) fixes.push(`prune-unused-accessors (${removedAccessors})`);
    if (removedBufferViews) fixes.push(`prune-unused-bufferViews (${removedBufferViews})`);
  }

  // Normalize quantized skin weights to sum 1 and zero joint indices whose weight is 0.
  let fixedWeights = 0, fixedJoints = 0;
  for (const mesh of json.meshes || []) for (const prim of mesh.primitives || []) {
    const ji = prim.attributes?.JOINTS_0, wi = prim.attributes?.WEIGHTS_0;
    if (ji === undefined || wi === undefined) continue;
    const ja = json.accessors?.[ji], wa = json.accessors?.[wi];
    if (!ja || !wa || ja.type !== 'VEC4' || wa.type !== 'VEC4' || ja.componentType !== wa.componentType) continue;
    const ct = wa.componentType, size = COMPONENTS[ct];
    if ((ct !== 5121 && ct !== 5123) || !wa.normalized) continue;
    const maxW = ct === 5121 ? 255 : 65535;
    const jbv = json.bufferViews[ja.bufferView], wbv = json.bufferViews[wa.bufferView];
    if (!jbv || !wbv) continue;
    const jOff = (jbv.byteOffset || 0) + (ja.byteOffset || 0);
    const wOff = (wbv.byteOffset || 0) + (wa.byteOffset || 0);
    const stride = wbv.byteStride || 4 * size;
    const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
    const get = (o) => (size === 1 ? dv.getUint8(o) : dv.getUint16(o, true));
    const set = (o, v) => { if (size === 1) dv.setUint8(o, v); else dv.setUint16(o, v, true); };
    for (let i = 0; i < wa.count; i++) {
      const wb = wOff + i * stride, jb = jOff + i * stride;
      const ws = [get(wb), get(wb + size), get(wb + 2 * size), get(wb + 3 * size)];
      const sum = ws[0] + ws[1] + ws[2] + ws[3];
      if (sum !== maxW) {
        let k = 0;
        for (let c = 1; c < 4; c++) if (ws[c] > ws[k]) k = c;
        const nv = ws[k] + (maxW - sum);
        if (nv >= 0 && nv <= maxW) { ws[k] = nv; set(wb + k * size, nv); fixedWeights++; }
      }
      for (let c = 0; c < 4; c++) {
        if (ws[c] === 0 && get(jb + c * size) !== 0) { set(jb + c * size, 0); fixedJoints++; }
      }
    }
  }
  if (fixedWeights) fixes.push(`normalize-skin-weights (${fixedWeights} vertices)`);
  if (fixedJoints) fixes.push(`zero-zero-weight-joints (${fixedJoints} components)`);

  // Skinned mesh nodes must be scene roots; parent transforms do not affect them.
  const skinnedNodes = [];
  for (const [ni, node] of (json.nodes || []).entries()) {
    if (node.skin !== undefined && node.mesh !== undefined) skinnedNodes.push(ni);
  }
  let movedNodes = 0;
  if (skinnedNodes.length) {
    let parented = false;
    for (const node of json.nodes) {
      if (!node.children) continue;
      const kept = node.children.filter((c) => !skinnedNodes.includes(c));
      if (kept.length !== node.children.length) {
        parented = true;
        if (kept.length) node.children = kept;
        else delete node.children;
      }
    }
    if (parented) {
      for (const scene of json.scenes || []) {
        scene.nodes = scene.nodes || [];
        for (const ni of skinnedNodes) {
          if (!scene.nodes.includes(ni)) { scene.nodes.push(ni); movedNodes++; }
        }
      }
    }
  }
  if (movedNodes) fixes.push(`move-skinned-mesh-nodes-to-root (${movedNodes})`);

  // Parse chunk lengths directly to catch unaligned chunks.
  let badChunk = false;
  for (let off = 12; off + 8 <= buf.length;) {
    const len = buf.readUInt32LE(off), type = buf.toString('ascii', off + 4, off + 8);
    if (len % 4 !== 0) badChunk = true;
    off += 8 + len;
  }
  if (badChunk || glb.jsonChunkLen % 4 !== 0 || (glb.bin && glb.bin.length % 4 !== 0)) fixes.push('pad-chunks-to-4-bytes');

  // A bufferView may hold one accessor at offset 0; a stride of 3 bytes can be widened to 4.
  const accByView = new Map();
  for (const acc of json.accessors || []) {
    if (acc.bufferView === undefined) continue;
    if (accByView.has(acc.bufferView)) accByView.set(acc.bufferView, null);
    else accByView.set(acc.bufferView, acc);
  }
  let stride3Views = 0;
  for (const [vi, bv] of (json.bufferViews || []).entries()) {
    if (bv.byteStride === undefined) continue;
    if (bv.byteStride >= 4 && bv.byteStride <= 252 && bv.byteStride % 4 === 0) continue;
    const acc = accByView.get(vi);
    if (bv.byteStride === 3 && acc && (acc.byteOffset || 0) === 0 && COMPONENTS[acc.componentType] === 1) stride3Views++;
    else unresolved.push(`bufferView ${vi} byteStride ${bv.byteStride} is not repairable`);
  }

  // Rebuild the BIN chunk when stride-3 views are widened; otherwise keep its bytes.
  let newBin = bin;
  if (stride3Views) {
    const chunks = [];
    let offset = 0;
    for (const [vi, bv] of json.bufferViews.entries()) {
      const start = bv.byteOffset || 0;
      let data = bin.subarray(start, start + bv.byteLength);
      if (bv.byteStride === 3) {
        const acc = accByView.get(vi);
        const count = acc.count;
        const out = Buffer.alloc(count * 4);
        for (let i = 0; i < count; i++) data.copy(out, i * 4, i * 3, i * 3 + 3);
        data = out;
        bv.byteLength = count * 4;
        bv.byteStride = 4;
      }
      offset = pad4(offset);
      chunks.push({ vi, offset, data });
      offset += data.length;
    }
    newBin = Buffer.alloc(pad4(offset));
    for (const { offset: o, data } of chunks) data.copy(newBin, o);
    for (const { vi, offset: o } of chunks) json.bufferViews[vi].byteOffset = o;
    fixes.push(`repack-stride-3-to-4 (${stride3Views} bufferViews)`);
  }
  if (newBin.length) newBin = Buffer.from(newBin);
  if (json.buffers?.[0] && json.buffers[0].byteLength !== pad4(newBin.length)) {
    json.buffers[0].byteLength = pad4(newBin.length);
    if (!fixes.includes('update-buffer-byteLength')) fixes.push('update-buffer-byteLength');
  }
  // Declared accessor min/max must match the data.
  let boundsFixed = 0;
  for (const [i, acc] of (json.accessors || []).entries()) {
    if (!acc.min && !acc.max) continue;
    const got = accessorBounds(acc, json, newBin);
    if (!got) continue;
    let differs = false;
    for (let c = 0; c < got.min.length; c++) {
      if (!acc.min || !acc.max || Math.abs(acc.min[c] - got.min[c]) > 1e-6 || Math.abs(acc.max[c] - got.max[c]) > 1e-6) differs = true;
    }
    if (differs) { acc.min = got.min; acc.max = got.max; boundsFixed++; }
  }
  if (boundsFixed) fixes.push(`recompute-accessor-min-max (${boundsFixed} accessors)`);

  if (unresolved.length) return { file: rel(file), status: 'unresolved', fixes: [], reason: unresolved.join('; ') };
  if (!fixes.length) return { file: rel(file), status: 'ok', fixes: [] };
  if (write) writeFileSync(file, buildGlb(json, newBin));
  return { file: rel(file), status: write ? 'repaired' : 'would-repair', fixes };
}

const files = given.length ? given.map((f) => resolve(f)) : walk(join(root, 'content/ontology-game/cave'));
const results = files.map(inspect);
const unresolved = results.filter((r) => r.status === 'unresolved');
if (jsonOut) console.log(JSON.stringify({ write, results }, null, 2));
else {
  const counts = results.reduce((m, r) => ((m[r.status] = (m[r.status] || 0) + 1), m), {});
  console.log(JSON.stringify(counts));
  for (const r of results) if (r.status !== 'ok') console.log(`  ${r.status} ${r.file}${r.fixes?.length ? ': ' + r.fixes.join(', ') : ''}${r.reason ? ': ' + r.reason : ''}`);
}
process.exit(unresolved.length ? 1 : 0);
