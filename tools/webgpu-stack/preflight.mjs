#!/usr/bin/env node
// WebGPU starter stack preflight. No dependencies: reads GLB/glTF files in the repo, Workbench maps and the Calrunia
// import maps, and reports problems. Usage: node tools/webgpu-stack/preflight.mjs [--json] [--network]
// --network also sends HEAD requests to the pinned CDN URLs.
import { readFileSync, readdirSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = new Set(process.argv.slice(2));
const rel = (p) => relative(root, p);
const walk = (dir, out = []) => {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.git' || name === '.next') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(glb|gltf)$/i.test(name)) out.push(p);
  }
  return out;
};

const COMPONENTS = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COUNTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 };

function parseGlb(buf) {
  if (buf.toString('ascii', 0, 4) !== 'glTF') return null;
  const version = buf.readUInt32LE(4), total = buf.readUInt32LE(8);
  let off = 12, json = null, bin = null, chunks = [];
  while (off + 8 <= buf.length) {
    const len = buf.readUInt32LE(off), type = buf.toString('ascii', off + 4, off + 8);
    chunks.push({ type, len, off: off + 8 });
    if (type === 'JSON') json = JSON.parse(buf.toString('utf8', off + 8, off + 8 + len));
    if (type.startsWith('BIN')) bin = buf.subarray(off + 8, off + 8 + len);
    off += 8 + len;
  }
  return { version, declaredLength: total, fileLength: buf.length, chunks, json, bin };
}

function readScalar(dv, off, componentType) {
  switch (componentType) {
    case 5120: return dv.getInt8(off);
    case 5121: return dv.getUint8(off);
    case 5122: return dv.getInt16(off, true);
    case 5123: return dv.getUint16(off, true);
    case 5125: return dv.getUint32(off, true);
    case 5126: return dv.getFloat32(off, true);
  }
  return NaN;
}

// Recompute min/max of one accessor from the BIN chunk (tight buffer views and strided views; sparse is skipped).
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
      const v = readScalar(dv, off, acc.componentType);
      if (Number.isFinite(v)) { if (v < min[c]) min[c] = v; if (v > max[c]) max[c] = v; }
    }
  }
  return { min, max };
}

function checkGlb(file) {
  const issues = [];
  const buf = readFileSync(file);
  const glb = parseGlb(buf);
  let json;
  if (glb) {
    if (glb.fileLength !== glb.declaredLength) issues.push(['GLB_LENGTH_MISMATCH', `header says ${glb.declaredLength}, file is ${glb.fileLength} bytes`]);
    for (const ch of glb.chunks) if (ch.len % 4 !== 0) issues.push(['GLB_CHUNK_LENGTH_UNALIGNED', `${ch.type} chunk length ${ch.len} is not a multiple of 4`]);
    json = glb.json;
  } else {
    try { json = JSON.parse(buf.toString('utf8')); } catch { return { file: rel(file), issues: [['UNREADABLE', 'not a GLB or glTF JSON']], accessors: 0 }; }
  }
  for (const [i, bv] of (json.bufferViews || []).entries()) {
    if (bv.byteStride !== undefined && (bv.byteStride < 4 || bv.byteStride > 252 || bv.byteStride % 4 !== 0)) issues.push(['VALUE_NOT_IN_RANGE', `/bufferViews/${i}/byteStride is ${bv.byteStride}`]);
  }
  for (const [i, mesh] of (json.meshes || []).entries()) {
    for (const prim of mesh.primitives || []) {
      const targets = prim.targets || [];
      if (targets.length) {
        const counts = new Set([prim.attributes.POSITION, ...Object.values(prim.attributes), ...targets.flatMap((t) => Object.values(t))].map((a) => json.accessors?.[a]?.count));
        if (counts.size > 1) issues.push(['MESH_PRIMITIVE_MORPH_TARGET_INVALID_ATTRIBUTE_COUNT', `/meshes/${i}`]);
      }
    }
  }
  if (glb?.bin) {
    for (const [i, acc] of (json.accessors || []).entries()) {
      // Only raw (non-normalized) accessors: quantized files in public/foundry/characters store normalized min/max.
      if ((!acc.min && !acc.max) || acc.normalized) continue;
      const got = accessorBounds(acc, json, glb.bin);
      if (!got) continue;
      for (let c = 0; c < got.min.length; c++) {
        if ((acc.min && got.min[c] < acc.min[c] - 1e-6) || (acc.max && got.max[c] > acc.max[c] + 1e-6)) {
          issues.push(['ACCESSOR_MIN_MISMATCH', `/accessors/${i}: data range [${got.min[c]}, ${got.max[c]}] exceeds declared [${acc.min?.[c]}, ${acc.max?.[c]}]`]);
          break;
        }
      }
    }
  }
  return { file: rel(file), issues, accessors: (json.accessors || []).length };
}

const gltfFiles = [...walk(join(root, 'content')), ...walk(join(root, 'public'))].sort();
const results = gltfFiles.map(checkGlb);
const failing = results.filter((r) => r.issues.length > 0);

const mapsDir = join(root, 'workbench/calrunia');
const workbench = [];
if (existsSync(mapsDir)) {
  const kit = JSON.parse(readFileSync(join(mapsDir, 'kit.json'), 'utf8'));
  const config = join(mapsDir, 'map-editor.config.mjs');
  if (!existsSync(config)) workbench.push(['NO_CONFIG', 'workbench/calrunia/map-editor.config.mjs missing']);
  const maps = join(mapsDir, 'maps');
  for (const name of existsSync(maps) ? readdirSync(maps) : []) {
    const f = join(maps, name, 'layout.json');
    if (!existsSync(f)) continue;
    const m = JSON.parse(readFileSync(f, 'utf8'));
    for (const k of ['id', 'name', 'frame', 'spawn', 'pieces']) if (!(k in m)) workbench.push(['MAP_MISSING_FIELD', `${name}: ${k}`]);
    for (const p of m.pieces || []) if (!kit[p.kind]) workbench.push(['UNKNOWN_KIND', `${name}: ${p.id} uses ${p.kind}`]);
  }
}

const imports = ['scripts/build-calrunia-deck.mjs', 'scripts/build-calrunia-arrive.mjs'].map((f) => {
  const text = existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '';
  return { file: f, pinned: /three@0\.187\.0\/build\/three\.webgpu\.js/.test(text) && /directed-lighting@3fb1aea8cdfeb979918d65e3157dbc85b4dcdb40/.test(text) };
});

const cdn = [
  'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.webgpu.js',
  'https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.tsl.js',
  'https://cdn.jsdelivr.net/gh/directed-games/directed-lighting@3fb1aea8cdfeb979918d65e3157dbc85b4dcdb40/src/index.js',
  'https://cdn.jsdelivr.net/gh/directed-games/directed-ocean@d667dafa296478fa00912642ff32e2e1ddb115b9/app.js',
];

const report = {
  date: new Date().toISOString().slice(0, 10),
  gltf: { files: results.length, failing: failing.length, results: failing },
  workbench: { project: 'workbench/calrunia', problems: workbench },
  importMaps: imports,
};
if (args.has('--network')) {
  report.cdn = [];
  for (const url of cdn) {
    try { const r = await fetch(url, { method: 'HEAD' }); report.cdn.push({ url, status: r.status }); }
    catch (e) { report.cdn.push({ url, status: 0, error: String(e) }); }
  }
}
if (args.has('--json')) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`GLB/glTF files: ${results.length}, failing: ${failing.length}`);
  for (const r of failing) console.log(`  ${r.file}\n    ${r.issues.map(([c, m]) => `${c}: ${m}`).join('\n    ')}`);
  console.log(`Workbench: ${workbench.length} problem(s)`);
  for (const w of workbench) console.log(`  ${w[0]}: ${w[1]}`);
  console.log(`Import maps: ${imports.map((i) => `${i.file}=${i.pinned ? 'pinned' : 'NOT PINNED'}`).join(', ')}`);
  if (report.cdn) for (const c of report.cdn) console.log(`CDN ${c.status} ${c.url}`);
}
const failed = failing.length > 0 || workbench.length > 0 || imports.some((i) => !i.pinned) || (report.cdn || []).some((c) => c.status !== 200);
if (args.has('--write')) writeFileSync(join(root, 'tools/webgpu-stack/preflight-report.json'), JSON.stringify(report, null, 2) + '\n');
process.exit(failed ? 1 : 0);
