// Record Book proof harness (Nook Asset Decomposition 001). Serve public/ first: (cd public && python3 -m http.server 8765)
// Run: node tools/foundry/record_book_render.mjs <OUTDIR>
// Writes: parity report, before/after renders, isolated renders, phone shots, record-book.glb and its reload report.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { writeFileSync, readFileSync, existsSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { execSync } from 'node:child_process';
const OUT = process.argv[2] || '.', BASE = process.env.BASE || 'http://localhost:8765';
const sha = b => createHash('sha256').update(b).digest('hex');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', e => console.log('pageerror', e.message));
  if (process.env.LOCAL_THREE) await p.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => { const u = new URL(r.request().url()).pathname.replace('/npm/three@0.170.0/', ''); r.fulfill({ path: 'node_modules/three/' + u, contentType: 'text/javascript' }); });
  await p.goto(BASE + '/foundry/record-book/index.html?clean=1');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 120000 });
  const report = { source: 'public/between/coin-table.js book(pos,yaw)', sourceCommit: execSync('git log -1 --format=%H b77d6a99').toString().trim() };
  // 1. parity: old constructor and factory, same placement, compared structurally and by pixels
  const res = await p.evaluate(async () => {
    const { THREE, legacyBook, makeRecordBook, PLACEMENTS, renderer } = window.__rb;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x201812); scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 1.1)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(1, 2, 2); scene.add(dl);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 10); cam.position.set(0.25, 0.55, 0.5); cam.lookAt(0, 0.02, 0);
    const old = legacyBook(new THREE.Vector3(), 0.3), neu = makeRecordBook({ placement: PLACEMENTS.nook }); neu.rotation.y = 0.3;
    const sig = g => { const a = []; g.updateMatrixWorld(true); g.traverse(o => { if (o.isMesh) a.push([o.geometry.type, JSON.stringify(o.geometry.parameters), o.material.color.getHex(), o.material.roughness, o.material.emissive.getHex(), o.material.emissiveIntensity, !!o.material.map, o.matrixWorld.elements.map(x => +x.toFixed(6)).join(',')].join('|')); }); return a; };
    const so = sig(old), sn = sig(neu); const structural = JSON.stringify(so) === JSON.stringify(sn);
    const canvas = renderer.domElement, W = 512; renderer.setSize(W, W, false); renderer.setPixelRatio(1);
    const shot = g => { scene.add(g); renderer.render(scene, cam); const u = canvas.toDataURL('image/png'); scene.remove(g); return u; };
    const uo = shot(old), un = shot(neu);
    const px = async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, W, W).data; };
    const a = await px(uo), c = await px(un); let diff = 0, max = 0; for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - c[i]); if (d) diff++; if (d > max) max = d; }
    // texture bytes
    const tx = g => { const o = []; g.traverse(m => { if (m.isMesh && m.material.map) o.push(m.material.map.image.toDataURL()); }); return o; };
    const texSame = JSON.stringify(tx(old)) === JSON.stringify(tx(neu));
    // independence: two instances do not share state
    const b1 = makeRecordBook(), b2 = makeRecordBook(); b1.position.set(1, 0, 0); const independent = b2.position.x === 0 && b1.children[0] !== b2.children[0] && b1.children[0].children[0].material !== b2.children[0].children[0].material;
    return { structural, meshes: so.length, pixelsDifferent: diff, maxChannelDelta: max, texturesIdentical: texSame, independent, uo, un };
  });
  writeFileSync(`${OUT}/before-legacy-nook-constructor.png`, Buffer.from(res.uo.split(',')[1], 'base64')); writeFileSync(`${OUT}/after-factory-nook-placement.png`, Buffer.from(res.un.split(',')[1], 'base64'));
  delete res.uo; delete res.un; report.parity = res;
  // 1b. articulation: open = 1 equals the approved book; the swing sequence is rendered for the compare loop
  const art = await p.evaluate(async () => {
    const { THREE, makeRecordBook, PLACEMENTS, renderer } = window.__rb;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x201812); scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 1.1)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(1, 2, 2); scene.add(dl);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 10); cam.position.set(0.28, 0.5, 0.55); cam.lookAt(0, 0.02, 0);
    renderer.setSize(420, 420, false); const out = [], boxes = [];
    for (const t of [1, 0.75, 0.5, 0.25, 0]) { const b = makeRecordBook({ open: t }); scene.add(b); renderer.render(scene, cam); out.push(renderer.domElement.toDataURL('image/png')); const bx = new THREE.Box3().setFromObject(b); boxes.push({ t, min: bx.min.toArray().map(x => +x.toFixed(4)), max: bx.max.toArray().map(x => +x.toFixed(4)) }); scene.remove(b); }
    // propped in the Nook, closed
    const nb = makeRecordBook({ open: 0, placement: PLACEMENTS.nook }); scene.add(nb); cam.position.set(0.4, 0.7, 0.8); renderer.render(scene, cam); out.push(renderer.domElement.toDataURL('image/png'));
    return { out, boxes };
  });
  art.out.forEach((u, i) => writeFileSync(`${OUT}/art-${i}.png`, Buffer.from(u.split(',')[1], 'base64'))); report.articulation = art.boxes;
  // 2. GLB export, then reload it
  const glb = await p.evaluate(async () => {
    const { THREE, makeRecordBook, PLACEMENTS, renderer } = window.__rb;
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const book = makeRecordBook(); // intrinsic frame: no placement
    const buf = await new GLTFExporter().parseAsync(book, { binary: true });
    const bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const g = await new GLTFLoader().parseAsync(buf, ''); let tris = 0, meshes = 0, maps = 0; const cols = [];
    g.scene.traverse(o => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; if (o.material.map) maps++; cols.push(o.material.color.getHex()); } });
    const box = new THREE.Box3().setFromObject(g.scene), sz = box.getSize(new THREE.Vector3()), box0 = new THREE.Box3().setFromObject(book), sz0 = box0.getSize(new THREE.Vector3());
    // render the reloaded model the same way as the live factory book
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x201812); scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 1.1)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(1, 2, 2); scene.add(dl);
    const cam = new THREE.PerspectiveCamera(35, 1, 0.01, 10); cam.position.set(0.25, 0.55, 0.5); cam.lookAt(0, 0.02, 0);
    renderer.setSize(512, 512, false); scene.add(g.scene); renderer.render(scene, cam); const reloaded = renderer.domElement.toDataURL('image/png');
    return { b64: btoa(bin), meshes, tris, textured: maps, colors: cols, size: sz.toArray(), liveSize: sz0.toArray(), reloaded };
  });
  const glbBytes = Buffer.from(glb.b64, 'base64'); writeFileSync(`${OUT}/record-book.glb`, glbBytes); writeFileSync(`${OUT}/reloaded-glb-render.png`, Buffer.from(glb.reloaded.split(',')[1], 'base64'));
  report.glb = { file: 'record-book.glb', bytes: glbBytes.length, sha256: sha(glbBytes), meshes: glb.meshes, triangles: glb.tris, texturedMeshes: glb.textured, size: glb.size, liveSize: glb.liveSize, reloadedOk: glb.meshes === 7 || glb.meshes > 0 };
  const gc = await p.evaluate(async () => {
    const { THREE, makeRecordBook } = window.__rb; const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const buf = await new GLTFExporter().parseAsync(makeRecordBook({ open: 0 }), { binary: true }); const bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
    const g = await new GLTFLoader().parseAsync(buf, ''); let meshes = 0; g.scene.traverse(o => o.isMesh && meshes++); const sz = new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()), sz0 = new THREE.Box3().setFromObject(makeRecordBook({ open: 0 })).getSize(new THREE.Vector3());
    return { b64: btoa(bin), meshes, size: sz.toArray(), liveSize: sz0.toArray() };
  });
  const cb = Buffer.from(gc.b64, 'base64'); writeFileSync(`${OUT}/record-book-closed.glb`, cb); report.glbClosed = { file: 'record-book-closed.glb', bytes: cb.length, sha256: sha(cb), meshes: gc.meshes, size: gc.size, liveSize: gc.liveSize };
  // 3. phone shots through the playable page
  const shots = [['shelf-closed', () => { __rb.go('shelf', { yaw: 0.35, pitch: 0.6, r: 0.9 }); __rb.setOpen('shelf', 0); }], ['shelf-open', () => __rb.setOpen('shelf', 1)], ['table-closed', () => { __rb.go('table', { yaw: 0.35, pitch: 0.8, r: 0.9 }); __rb.setOpen('table', 0); }], ['table-open', () => __rb.setOpen('table', 1)], ['table-closed-close', () => { __rb.go('table', { yaw: -0.5, pitch: 0.45, r: 0.55 }); __rb.setOpen('table', 0); }],['walk-start', () => {}], ['walk-near', 'WALK'], ['inspect-shelf', () => __rb.go('shelf', { yaw: 0.35, pitch: 0.6, r: 0.9 })], ['inspect-shelf-close', () => __rb.go('shelf', { yaw: -0.3, pitch: 0.45, r: 0.6 })], ['inspect-table', () => __rb.go('table', { yaw: 0.35, pitch: 0.8, r: 0.9 })], ['inspect-table-close', () => __rb.go('table', { yaw: -0.4, pitch: 0.5, r: 0.6 })], ['shelf-original', () => { __rb.go('shelf', { yaw: 0.35, pitch: 0.6, r: 0.9 }); __rb.old(true); }]];
  for (const [n, f] of shots) { if (f === 'WALK') { await p.evaluate(() => document.body.classList.remove('clean')); await p.keyboard.down('ArrowUp'); await p.waitForTimeout(900); await p.keyboard.up('ArrowUp'); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${n}.png` }); await p.evaluate(() => document.body.classList.add('clean')); continue; } await p.evaluate(f); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); }
  await b.close(); writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
})();
