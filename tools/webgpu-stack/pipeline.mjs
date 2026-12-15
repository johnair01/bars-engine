#!/usr/bin/env node
// Asset pipeline for the WebGPU starter stack: Sculta (separate GPL-3.0-or-later CLI) -> Hullyeah (MIT OR Apache-2.0)
// -> tools/phone-budget/optimize.mjs (glTF-Transform, already in the repo) -> Directed GLB Viewer check by hand.
// Usage:
//   node tools/webgpu-stack/pipeline.mjs plan --name lantern --script art/lantern.sculta [--class prop]
//   node tools/webgpu-stack/pipeline.mjs run  --name lantern --script art/lantern.sculta [--class prop]
// `plan` prints the steps and writes nothing. `run` executes them in order, stops at the first failure, and writes a
// receipt to out/webgpu-stack/receipts/<name>.json with each command, exit code and output file hash.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const argv = process.argv.slice(2);
const mode = argv[0];
const opt = (flag, fallback) => { const i = argv.indexOf(flag); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const name = opt('--name', '');
const script = opt('--script', '');
const className = opt('--class', 'prop');
const usage = 'usage: node tools/webgpu-stack/pipeline.mjs <plan|run> --name <name> --script <file.sculta> [--class <budget class>]';

if (!['plan', 'run'].includes(mode) || !name || !script) { console.error(usage); process.exit(2); }
if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(name)) { console.error('name must be lowercase letters, digits and hyphens, at most 40 characters'); process.exit(2); }
if (!/^[a-z][a-z0-9-]{0,24}$/.test(className)) { console.error('class must be lowercase letters, digits and hyphens, at most 25 characters'); process.exit(2); }
if (!/\.sculta$/i.test(script) || script.includes('\0')) { console.error('script must be a .sculta file'); process.exit(2); }

const work = `out/webgpu-stack/${name}`;
const scultaOut = `${work}/${name}.sculta.glb`;
const readyOut = `${work}/${name}.ready.glb`;
const finalPrefix = `${work}/${name}`;
const steps = [
  {
    id: 'sculta', licence: 'GPL-3.0-or-later', out: scultaOut,
    command: ['npx', '-y', 'sculta-3d@0.4.7', 'eval', '--strict', '--out', scultaOut, script],
    note: 'Sculta runs as its own npx process (WASM CLI); the app never imports or bundles it.',
  },
  {
    id: 'hullyeah', licence: 'MIT OR Apache-2.0', out: readyOut,
    command: ['npx', '-y', 'hullyeah-3d@0.4.0', 'eval', '--strict', '--quantize', '--out', readyOut, scultaOut],
    note: 'Cleans and quantizes the mesh before the phone-budget step.',
  },
  {
    id: 'gltf-transform', licence: 'MIT', out: `${finalPrefix}.lod*.glb`,
    command: ['node', 'tools/phone-budget/optimize.mjs', readyOut, className, finalPrefix],
    note: 'Existing phone-budget optimiser (dedup, weld, prune, simplify, textures, meshopt/Draco) and its report.',
  },
];
const viewer = { url: 'https://directedgames.com/viewer/', check: `Open the viewer and drop ${finalPrefix}.lod*.glb (and ${finalPrefix}.report.json next to it); confirm it loads, the scale reads in metres and the materials look right.` };

if (mode === 'plan') {
  console.log(JSON.stringify({ name, script, class: className, steps, viewer }, null, 2));
  process.exit(0);
}

if (!existsSync(resolve(root, script))) { console.error(`script not found: ${script}`); process.exit(2); }
mkdirSync(resolve(root, work), { recursive: true });
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const receipts = [];
let failed = false;
for (const step of steps) {
  console.error(`\n[${step.id}] ${step.command.join(' ')}`);
  const r = spawnSync(step.command[0], step.command.slice(1), { cwd: root, stdio: 'inherit' });
  receipts.push({ id: step.id, licence: step.licence, command: step.command, exitCode: r.status ?? 1 });
  if (r.error || r.status !== 0) { receipts[receipts.length - 1].error = r.error ? String(r.error) : undefined; failed = true; break; }
  if (existsSync(resolve(root, finalPrefix + '.report.json'))) receipts[receipts.length - 1].reportSha256 = sha(resolve(root, finalPrefix + '.report.json'));
  for (const suffix of ['.lod0.glb', '.lod1.glb', '.lod2.glb']) {
    const f = resolve(root, finalPrefix + suffix);
    if (existsSync(f)) { (receipts[receipts.length - 1].outputs ||= {})[`${name}${suffix}`] = { bytes: statSync(f).size, sha256: sha(f) }; }
  }
}
const receipt = { name, script, class: className, date: new Date().toISOString(), steps: receipts, viewer: failed ? null : viewer };
mkdirSync(resolve(root, 'out/webgpu-stack/receipts'), { recursive: true });
writeFileSync(resolve(root, `out/webgpu-stack/receipts/${name}.json`), JSON.stringify(receipt, null, 2) + '\n');
if (failed) { console.error(`pipeline stopped; see out/webgpu-stack/receipts/${name}.json`); process.exit(1); }
console.log(`\nwrote out/webgpu-stack/receipts/${name}.json. Next: ${viewer.check}`);
