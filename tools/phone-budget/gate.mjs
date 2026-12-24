#!/usr/bin/env node
// The phone budget gate: load a page as an iPhone would (viewport, pixel ratio,
// touch), count what it asks of the GPU and the network, and refuse it when it
// passes budgets.json "page". Exit 0 pass, 1 over budget, 2 could not measure.
//
//   node gate.mjs <url> [--seconds 12] [--json out.json] [--eval "js run after load"]
//                       [--swap <url-part>=<local.glb>]   measure the page with a model replaced
//
// What it measures is hardware-independent: triangles and draw calls per frame,
// texture memory uploaded, bytes downloaded. The cloud has no GPU (SwiftShader),
// so its frame rate is reported for comparison only and never gates. Real frame
// rates come from the phone meter (meter/index.html) on his iPhone.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium, devices } = require('playwright');

const here = path.dirname(new URL(import.meta.url).pathname);
const budget = JSON.parse(fs.readFileSync(path.join(here, 'budgets.json'), 'utf8')).page;
const hook = fs.readFileSync(path.join(here, 'hook.js'), 'utf8');
const args = process.argv.slice(2);
const url = args.shift();
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const seconds = +opt('--seconds', 12);
if (!url) { console.error('usage: node gate.mjs <url> [--seconds 12] [--json out.json] [--eval js]'); process.exit(2); }

const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ ...devices['iPhone 13'] });
await ctx.addInitScript(hook);
const page = await ctx.newPage();
for (let i = 0; i < args.length; i++) if (args[i] === '--swap') {
  const [part, file] = args[i + 1].split('=');
  const body = fs.readFileSync(file);
  await page.route((u) => u.href.includes(part), (route) => route.fulfill({ body, contentType: 'model/gltf-binary', headers: { 'access-control-allow-origin': '*' } }));
}
// download = bytes over the network (compressed, headers included), which is what a phone pays; blob: reads are not network.
// decoded = the same files after decompression (three.js is 1.3 MB decoded, about 0.3 MB on the wire); --decoded gates on that instead.
let bytes = 0, wire = 0;
page.on('response', async (r) => { try { if (r.url().startsWith('blob:')) return; const b = await r.body(); bytes += b.length; const z = await r.request().sizes(); wire += z.responseBodySize + z.responseHeadersSize; } catch {} });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(url, { waitUntil: 'load', timeout: 90000 });
} catch (e) { console.error('could not load:', e.message); await browser.close(); process.exit(2); }
// the page may draw inside an iframe; the hook runs in every frame, so read the busiest
await page.waitForTimeout(3000);
if (opt('--eval')) await page.evaluate(opt('--eval'));
await page.waitForTimeout(seconds * 1000);
const sums = [];
for (const f of page.frames()) { try { const s = await f.evaluate(() => window.__pb && window.__pb.summary(5)); if (s && s.frames) sums.push(s); } catch {} }
await browser.close();
if (!sums.length) { console.error('no WebGL frames drawn in', seconds, 's', errors.slice(0, 3)); process.exit(2); }
const m = sums.sort((a, b) => b.tris_max - a.tris_max)[0];
const result = {
  url, at: new Date().toISOString(),
  measured: { ...m, download_mb: +((args.includes('--decoded') ? bytes : wire) / 1048576).toFixed(1), decoded_mb: +(bytes / 1048576).toFixed(1), wire_mb: +(wire / 1048576).toFixed(1) },
  budget,
  fails: [],
  note: 'fps is SwiftShader (software) and does not gate; use the phone meter for real frame rates',
};
if (m.tris_max > budget.tris_per_frame) result.fails.push(`triangles per frame ${m.tris_max.toLocaleString()} > ${budget.tris_per_frame.toLocaleString()}`);
if (m.draws_max > budget.draws_per_frame) result.fails.push(`draw calls per frame ${m.draws_max} > ${budget.draws_per_frame}`);
if (m.tex_mb > budget.texture_mb) result.fails.push(`texture memory ${m.tex_mb} MB > ${budget.texture_mb} MB`);
if (result.measured.download_mb > budget.first_load_mb) result.fails.push(`first load ${result.measured.download_mb} MB > ${budget.first_load_mb} MB`);
result.pass = result.fails.length === 0;
if (opt('--json')) fs.writeFileSync(opt('--json'), JSON.stringify(result, null, 2));
const x = result.measured;
console.log(`${url}\n  tris/frame ${x.tris_max.toLocaleString()}  draws/frame ${x.draws_max}  textures ${x.textures} (${x.tex_mb} MB)  download ${x.wire_mb} MB on the wire (${x.decoded_mb} MB decoded)  [software fps ${x.fps_median}]`);
console.log(result.pass ? '  PASS' : '  OVER BUDGET: ' + result.fails.join('; '));
process.exit(result.pass ? 0 : 1);
