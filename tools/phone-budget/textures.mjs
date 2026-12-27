#!/usr/bin/env node
// Cut a model's textures to a phone size and re-encode them, leaving the mesh alone.
// Tripo bodies ship a 2048 px texture (22 MB of GPU memory each with mips); the character class asks for 512.
//
//   node textures.mjs <in.glb> <out.glb> <px> [jpeg-quality]
//
// Works on meshopt, Draco and plain GLBs. Output is meshopt-compressed.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { textureCompress, prune } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const [inPath, outPath, px, q] = process.argv.slice(2);
if (!inPath || !outPath || !px) { console.error('usage: node textures.mjs <in.glb> <out.glb> <px> [quality]'); process.exit(2); }
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'draco3d.decoder': await draco3d.createDecoderModule(),
  'draco3d.encoder': await draco3d.createEncoderModule(),
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});
const doc = await io.read(inPath);
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [+px, +px], quality: +(q || 82) }), prune());
await io.write(outPath, doc);
