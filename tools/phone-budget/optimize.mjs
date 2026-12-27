#!/usr/bin/env node
// Make an accepted model phone-weight: one LOD file per budget step, textures
// resized to the class limit and re-encoded, meshes welded and simplified, and the
// result compressed with meshopt (default) or Draco. Writes <out>.lod<N>.glb and
// <out>.report.json with before/after numbers and a pass/fail against the class.
//
//   node optimize.mjs <in.glb> <class> <out-prefix> [--compress meshopt|draco] [--webp] [--permissive]
//
// Classes and limits: budgets.json. Nothing here judges how it looks: compare.mjs
// renders before/after crops, and a person (or the thread) looks at them.
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, weld, prune, simplify, textureCompress, draco, meshopt, getSceneVertexCount, VertexCountMethod } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const here = path.dirname(new URL(import.meta.url).pathname);
const budgets = JSON.parse(fs.readFileSync(path.join(here, 'budgets.json'), 'utf8'));

const [inPath, cls, outPrefix, ...flags] = process.argv.slice(2);
if (!inPath || !cls || !outPrefix || !budgets.classes[cls]) {
  console.error('usage: node optimize.mjs <in.glb> <class> <out-prefix> [--compress meshopt|draco] [--webp]');
  console.error('classes: ' + Object.keys(budgets.classes).join(', '));
  process.exit(2);
}
const B = budgets.classes[cls];
const compress = flags.includes('--compress') ? flags[flags.indexOf('--compress') + 1] : 'meshopt';
const webp = flags.includes('--webp');
// Tripo and scanned meshes cut UVs into many islands; meshopt treats every UV seam
// as a wall and stalls (the Lanternroot Mirror stops at 47k of 200k). That stall is
// the safe answer: the texture holds (compare sheet 2026-12-08). --permissive lets
// edges cross seams and reaches any count, but it smeared the Mirror's texture into
// stripes, so it is opt-in and only for things seen from far away. A LOD the
// seam-safe pass cannot reach is reported as needing a rebake (blender/bake_lod.py).
const keepSeams = !flags.includes('--permissive');

await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready;
const simplifier = keepSeams ? MeshoptSimplifier : Object.create(MeshoptSimplifier);
if (!keepSeams) simplifier.simplify = (i, p, s, t, e, f) => MeshoptSimplifier.simplify(i, p, s, t, e, [...(f || []), 'Permissive']);
const io = new NodeIO()
  .registerExtensions(ALL_EXTENSIONS)
  .registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
    'meshopt.decoder': MeshoptDecoder,
    'meshopt.encoder': MeshoptEncoder,
  });

export function stats(doc, bytes) {
  const root = doc.getRoot();
  let tris = 0, prims = 0;
  for (const mesh of root.listMeshes()) {
    for (const p of mesh.listPrimitives()) {
      prims++;
      const idx = p.getIndices();
      const n = idx ? idx.getCount() : p.getAttribute('POSITION').getCount();
      if (p.getMode() === 4) tris += n / 3;
    }
  }
  let texGpu = 0, texMax = 0;
  const textures = root.listTextures().map((t) => {
    const s = t.getSize() || [0, 0];
    texGpu += s[0] * s[1] * 4 * 1.33; // RGBA8 + mips; what a phone holds for a JPEG/PNG/WebP texture
    texMax = Math.max(texMax, s[0], s[1]);
    return `${t.getName() || '?'} ${s[0]}x${s[1]} ${t.getMimeType()}`;
  });
  return {
    file_kb: Math.round(bytes / 1024),
    tris: Math.round(tris),
    draws: prims,
    materials: root.listMaterials().length,
    texture_max_px: texMax,
    texture_gpu_mb: +(texGpu / 1048576).toFixed(1),
    textures,
    skinned: root.listSkins().length > 0,
    animations: root.listAnimations().length,
  };
}

const srcBytes = fs.statSync(inPath).size;
const src = await io.read(inPath);
const before = stats(src, srcBytes);
const report = { input: inPath, class: cls, budget: B, compress, before, lods: [] };

for (let i = 0; i < B.lods.length; i++) {
  const target = B.lods[i];
  const doc = await io.read(inPath); // fresh copy per LOD
  await doc.transform(dedup(), weld());
  const cur = stats(doc, 0).tris;
  if (cur > target) {
    // ratio is of indices; error cap rises per LOD so far LODs can lose more shape.
    const ratio = Math.max(0.002, target / cur);
    const error = [0.01, 0.02, 0.05][Math.min(i, 2)];
    await doc.transform(simplify({ simplifier, ratio, error, lockBorder: false }));
  }
  const px = i === 0 ? B.texture_px : Math.max(128, B.texture_px >> i);
  await doc.transform(
    textureCompress({ encoder: sharp, resize: [px, px], targetFormat: webp ? 'webp' : undefined, quality: 85 }),
    prune(),
  );
  if (compress === 'draco') await doc.transform(draco({ method: 'edgebreaker' }));
  else if (compress === 'meshopt') await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
  const reached = stats(doc, 0).tris;
  const prev = [...report.lods].reverse().find((l) => l.after);
  if (prev && prev.after.tris <= target * 2) {
    // a LOD that saves less than half is not worth a second download; the warrior's
    // 5k body cut to 3k also tore holes in the trousers and smeared the face (2026-12-08)
    report.lods.push({ lod: i, file: null, target_tris: target, distance_m: B.lod_distances_m[i], pass: true, fails: [], note: `not needed: lod${prev.lod} is ${prev.after.tris} tris` });
    continue;
  }
  if (prev && reached > prev.after.tris * 0.8) {
    // the seam-safe pass stalled; another file this size would cost a download and save nothing
    report.lods.push({ lod: i, file: null, target_tris: target, distance_m: B.lod_distances_m[i], reached_tris: reached, pass: false,
      fails: [`seam-safe simplify stalls at ${reached} tris; needs a rebake (blender/bake_lod.py) or an impostor card`] });
    continue;
  }
  const out = `${outPrefix}.lod${i}.glb`;
  fs.mkdirSync(path.dirname(out), { recursive: true });
  await io.write(out, doc);
  const after = stats(doc, fs.statSync(out).size);
  const fails = [];
  if (after.tris > target * 1.05) fails.push(`tris ${after.tris} > ${target}`);
  if (i === 0 && after.draws > B.draws) fails.push(`draws ${after.draws} > ${B.draws}`);
  if (after.texture_max_px > px) fails.push(`texture ${after.texture_max_px}px > ${px}px`);
  if (i === 0 && after.file_kb > B.file_kb) fails.push(`file ${after.file_kb} KB > ${B.file_kb} KB`);
  report.lods.push({ lod: i, file: out, target_tris: target, distance_m: B.lod_distances_m[i], after, pass: fails.length === 0, fails });
}
report.pass = report.lods.every((l) => l.pass);
fs.writeFileSync(`${outPrefix}.report.json`, JSON.stringify(report, null, 2));
console.log(`${path.basename(inPath)} [${cls}] ${before.tris} tris, ${before.draws} draws, ${before.texture_gpu_mb} MB tex, ${before.file_kb} KB`);
for (const l of report.lods) if (!l.after) console.log(`  lod${l.lod}: not written. ${l.note || l.fails[0]}`); else console.log(`  lod${l.lod}: ${l.after.tris} tris, ${l.after.draws} draws, ${l.after.texture_gpu_mb} MB tex, ${l.after.file_kb} KB ${l.pass ? 'PASS' : 'FAIL ' + l.fails.join('; ')}`);
process.exit(report.pass ? 0 : 1);
