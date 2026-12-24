#!/usr/bin/env node
// Render a model before and after optimize.mjs, side by side, so a person can see
// what the phone copy lost. One sheet: rows are views (whole, and a close crop),
// columns are the files given, each labelled with its triangle count and file size.
//
//   node compare.mjs <out.jpg> [--yaw -90] [--crop 0.5,0.75,0.35] <a.glb> <b.glb> ...
//   --crop cx,cy,size: centre (0..1 of the bounding box, x across, y up) and the
//   crop's height as a share of the model's height.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = process.argv.slice(2);
const outPath = args.shift();
let yaw = 0, crop = [0.5, 0.75, 0.35];
const files = [];
while (args.length) {
  const a = args.shift();
  if (a === '--yaw') yaw = +args.shift();
  else if (a === '--crop') crop = args.shift().split(',').map(Number);
  else files.push(path.resolve(a));
}
const require = createRequire(import.meta.url);
// CommonJS require so the container's preinstalled Playwright (NODE_PATH) is found.
const { chromium } = require('playwright');
const threeDir = path.resolve(path.dirname(require.resolve('three')), '..');
const type = (f) => ({ '.js': 'text/javascript', '.glb': 'model/gltf-binary', '.wasm': 'application/wasm', '.html': 'text/html' })[path.extname(f)] || 'application/octet-stream';
const server = http.createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  let f = null;
  if (u === '/') return res.end(PAGE);
  if (u.startsWith('/three/')) f = path.join(threeDir, u.slice(7));
  if (u.startsWith('/f/')) f = files[+u.slice(3)];
  if (!f || !fs.existsSync(f)) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', type(f));
  fs.createReadStream(f).pipe(res);
});
const PAGE = `<!doctype html><body style="margin:0;background:#222"><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script>
<script type="module">
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
window.run = async (n, yaw, crop, sizes) => {
  const W = 420, H = 560, LAB = 34;
  const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  r.setSize(W, H); r.outputColorSpace = THREE.SRGBColorSpace;
  const loader = new GLTFLoader();
  const draco = new DRACOLoader(); draco.setDecoderPath('/three/examples/jsm/libs/draco/gltf/');
  loader.setDRACOLoader(draco); loader.setMeshoptDecoder(MeshoptDecoder);
  const sheet = document.createElement('canvas'); sheet.width = W * n; sheet.height = (H + LAB) * 2;
  const g = sheet.getContext('2d'); g.fillStyle = '#1b1814'; g.fillRect(0, 0, sheet.width, sheet.height);
  let box = null;
  for (let i = 0; i < n; i++) {
    const gltf = await loader.loadAsync('/f/' + i);
    const scene = new THREE.Scene(); scene.background = new THREE.Color('#d9d2c3');
    scene.add(new THREE.HemisphereLight(0xffffff, 0x887766, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 3, 4); scene.add(sun);
    const root = gltf.scene; root.rotation.y = yaw * Math.PI / 180; scene.add(root);
    let tris = 0; root.traverse(o => { if (o.isMesh) { const gi = o.geometry; tris += (gi.index ? gi.index.count : gi.attributes.position.count) / 3; if (!gi.attributes.normal) gi.computeVertexNormals(); } });
    root.updateMatrixWorld(true);
    if (!box) box = new THREE.Box3().setFromObject(root, true);
    const size = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
    const views = [
      { h: size.y * 1.08, cx: c.x, cy: c.y },
      { h: size.y * crop[2], cx: box.min.x + size.x * crop[0], cy: box.min.y + size.y * crop[1] },
    ];
    views.forEach((v, row) => {
      const cam = new THREE.PerspectiveCamera(20, W / H, 0.01, 100);
      const dist = v.h / 2 / Math.tan(10 * Math.PI / 180);
      cam.position.set(v.cx, v.cy, c.z + size.z / 2 + dist); cam.lookAt(v.cx, v.cy, c.z);
      r.render(scene, cam);
      g.drawImage(r.domElement, i * W, row * (H + LAB) + LAB);
      g.fillStyle = '#f1e6cf'; g.font = '17px sans-serif';
      g.fillText(Math.round(tris).toLocaleString() + ' tris, ' + sizes[i] + ' KB' + (row ? ' (close)' : ''), i * W + 10, row * (H + LAB) + 23);
    });
  }
  return sheet.toDataURL('image/jpeg', 0.88);
};
</script></body>`;
await new Promise((ok) => server.listen(0, ok));
const port = server.address().port;
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.error('page:', e.message));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.run);
const sizes = files.map((f) => Math.round(fs.statSync(f).size / 1024));
const url = await page.evaluate(([n, y, c, s]) => window.run(n, y, c, s), [files.length, yaw, crop, sizes]);
fs.writeFileSync(outPath, Buffer.from(url.split(',')[1], 'base64'));
await browser.close(); server.close();
console.log('wrote', outPath);
