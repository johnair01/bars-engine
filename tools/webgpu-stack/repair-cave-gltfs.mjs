#!/usr/bin/env node
// Repairs the cave GLBs in content/ontology-game/cave in place (no dependencies):
//   daemons: GLB_CHUNK_LENGTH_UNALIGNED -> JSON and BIN chunks padded to 4 bytes, buffer byteLength updated.
//   spirits: ACCESSOR_MIN_MISMATCH / ACCESSOR_ELEMENT_OUT_OF_MIN_BOUND -> declared accessor min/max recomputed from the data.
//   player:  reported as needing a manual resave (bufferView byteStride below 4 and morph target attribute counts).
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

function inspect(file) {
  const buf = readFileSync(file);
  const glb = parseGlb(buf);
  if (!glb || !glb.json) return { file: rel(file), status: 'skipped', reason: 'not a GLB' };
  const { json, bin } = glb;
  const unaligned = glb.jsonChunkLen % 4 !== 0 || (buf.length >= 20 && ((buf.readUInt32LE(buf.length - 8) % 4) !== 0 || glb.bin.length % 4 !== 0 && false));
  // Parse chunk lengths directly to catch an unaligned BIN chunk.
  let badChunk = false;
  for (let off = 12; off + 8 <= buf.length;) {
    const len = buf.readUInt32LE(off), type = buf.toString('ascii', off + 4, off + 8);
    if (len % 4 !== 0) badChunk = true;
    off += 8 + len;
  }
  const badStride = (json.bufferViews || []).findIndex((b) => b.byteStride !== undefined && (b.byteStride < 4 || b.byteStride > 252 || b.byteStride % 4 !== 0));
  let badMorph = false;
  for (const mesh of json.meshes || []) for (const p of mesh.primitives || []) {
    const t = p.targets || [];
    if (t.length) {
      const counts = new Set([...Object.values(p.attributes), ...t.flatMap((x) => Object.values(x))].map((a) => json.accessors?.[a]?.count));
      if (counts.size > 1) badMorph = true;
    }
  }
  if (badStride >= 0 || badMorph) {
    return { file: rel(file), status: 'unresolved', fixes: [], reason: `needs a resave: ${[badStride >= 0 ? `bufferView ${badStride} byteStride ${json.bufferViews[badStride].byteStride}` : '', badMorph ? 'morph target attribute counts differ' : ''].filter(Boolean).join('; ')}` };
  }
  const fixes = [];
  if (badChunk || glb.jsonChunkLen % 4 !== 0 || (glb.bin && glb.bin.length % 4 !== 0)) fixes.push('pad-chunks-to-4-bytes');
  // BIN chunk padding bytes must be zeros and buffers[0].byteLength must match the BIN chunk.
  let newBin = bin;
  if (bin && json.buffers?.[0] && json.buffers[0].byteLength !== pad4(bin.length)) {
    json.buffers[0].byteLength = pad4(bin.length);
    fixes.push('update-buffer-byteLength');
  }
  if (bin) newBin = bin;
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
