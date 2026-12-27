// Coin table set proof harness (Nook Asset Decomposition 002). Serve public/ first: (cd public && python3 -m http.server 8765)
// Run: node tools/foundry/coin_table_set_render.mjs <OUTDIR>   (LOCAL_THREE=1 reads three from ./node_modules when the CDN is closed)
// Writes: parity report, before/after renders, close-ups, phone shots, GLBs and their reload report.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import { writeFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import { execSync } from 'node:child_process';
const OUT = process.argv[2] || '.', BASE = process.env.BASE || 'http://localhost:8765';
const sha = b => createHash('sha256').update(b).digest('hex');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', e => console.log('pageerror', e.message));
  if (process.env.LOCAL_THREE) await p.route('https://cdn.jsdelivr.net/npm/three@0.170.0/**', r => { const u = new URL(r.request().url()).pathname.replace('/npm/three@0.170.0/', ''); r.fulfill({ path: 'node_modules/three/' + u, contentType: 'text/javascript' }); });
  await p.goto(BASE + '/foundry/coin-table-set/index.html?clean=1');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 120000 });
  const report = { source: 'public/between/coin-table.js lines 112-127 and 138-144', sourceCommit: execSync('git log -1 --format=%H b77d6a99').toString().trim() };
  // 1. parity: the frozen constructor and the factory set, same placement, compared structurally and by pixels, from three cameras
  const res = await p.evaluate(async () => {
    const { THREE, legacySet, factorySet, renderer } = window.__ct;
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0x201812); scene.add(new THREE.HemisphereLight(0xfff0d8, 0x2a1c14, 1.1)); const dl = new THREE.DirectionalLight(0xffffff, 1.2); dl.position.set(1, 2, 2); scene.add(dl);
    const T = new THREE.Vector3(0.2, 0, 0.1), seat = new THREE.Vector3(0.9, 0, 0.55), yaw = 0.9;
    const sig = g => { const a = []; g.updateMatrixWorld(true); g.traverse(o => { if (o.isMesh) a.push([o.geometry.type, JSON.stringify(o.geometry.parameters).replace(/"uuid":"[^"]*"/g, ''), o.geometry.attributes.position.count, o.material.color.getHex(), o.material.roughness, o.material.metalness, o.material.emissive.getHex(), o.material.emissiveIntensity, o.matrixWorld.elements.map(x => +x.toFixed(6)).join(',')].join('|')); }); return a; };
    const cams = [[0.2, 0.95, 1.0, 0.2, 0.2, 0.1], [0.5, 0.55, 0.75, 0.25, 0.3, 0.1], [0.4, 0.4, 0.3, 0.2, 0.32, 0.1]];
    const canvas = renderer.domElement, W = 512; renderer.setSize(W, W, false); renderer.setPixelRatio(1);
    const px = async u => { const i = new Image(); i.src = u; await i.decode(); const c = document.createElement('canvas'); c.width = c.height = W; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, W, W).data; };
    const old = legacySet(T, seat, yaw), neu = factorySet(T, seat, yaw), so = sig(old.group), sn = sig(neu.group);
    const views = []; let diff = 0, max = 0; const old64 = [], new64 = [];
    for (const c of cams) { const cam = new THREE.PerspectiveCamera(40, 1, 0.01, 10); cam.position.set(c[0], c[1], c[2]); cam.lookAt(c[3], c[4], c[5]);
      const shot = g => { scene.add(g); renderer.render(scene, cam); const u = canvas.toDataURL('image/png'); scene.remove(g); return u; };
      const uo = shot(old.group), un = shot(neu.group), a = await px(uo), d = await px(un); for (let i = 0; i < a.length; i++) { const e = Math.abs(a[i] - d[i]); if (e) diff++; if (e > max) max = e; } old64.push(uo); new64.push(un); }
    const mesh = g => { let n = 0; g.traverse(o => o.isMesh && n++); return n; };
    // independence: two sets do not share state, and the coins within one set share geometry and materials as the Nook does
    const s1 = factorySet(T, seat, yaw), s2 = factorySet(T, seat, yaw); s1.group.position.set(2, 0, 0);
    const independent = s2.group.position.x === 0 && s1.coins[0].m.children[0].material !== s2.coins[0].m.children[0].material;
    const shared = s1.coins[0].m.children[0].geometry === s1.coins[1].m.children[0].geometry && s1.coins[0].m.children[0].material === s1.coins[2].m.children[0].material;
    const coinPos = [old.coins.map(c => c.rest.toArray()), neu.coins.map(c => c.rest.toArray())]; const coinsSame = JSON.stringify(coinPos[0]) === JSON.stringify(coinPos[1]);
    return { structural: JSON.stringify(so) === JSON.stringify(sn), meshes: so.length, meshesFactory: mesh(neu.group), cameras: cams.length, pixelsDifferent: diff, maxChannelDelta: max, independent, coinsShareGeometryAndMaterial: shared, coinPositionsSame: coinsSame, old64, new64 };
  });
  res.old64.forEach((u, i) => writeFileSync(`${OUT}/before-legacy-${i}.png`, Buffer.from(u.split(',')[1], 'base64'))); res.new64.forEach((u, i) => writeFileSync(`${OUT}/after-factory-${i}.png`, Buffer.from(u.split(',')[1], 'base64')));
  delete res.old64; delete res.new64; report.parity = res;
  // 2. GLB export of each piece and the set, then reload
  const glb = await p.evaluate(async () => {
    const { THREE, makeCoin, makeLowTable, makeCushion, factorySet } = window.__ct;
    const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js'); const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const out = {}; const items = { coin: makeCoin(), 'low-table': makeLowTable(), cushion: makeCushion(), set: (() => { const s = factorySet(new THREE.Vector3(), new THREE.Vector3(0.9, 0, 0.45), 0.9); return s.group; })() };
    for (const [k, o] of Object.entries(items)) {
      const buf = await new GLTFExporter().parseAsync(o, { binary: true }), bytes = new Uint8Array(buf); let bin = ''; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      const g = await new GLTFLoader().parseAsync(buf, ''); let tris = 0, meshes = 0; g.scene.traverse(m => { if (m.isMesh) { meshes++; tris += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; } });
      const sz = new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3()), sz0 = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3());
      out[k] = { b64: btoa(bin), meshes, tris, size: sz.toArray(), liveSize: sz0.toArray() };
    } return out;
  });
  report.glb = {};
  for (const [k, v] of Object.entries(glb)) { const bytes = Buffer.from(v.b64, 'base64'); writeFileSync(`${OUT}/${k}.glb`, bytes); report.glb[k] = { file: `${k}.glb`, bytes: bytes.length, sha256: sha(bytes), meshes: v.meshes, triangles: v.tris, size: v.size, liveSize: v.liveSize }; }
  // 3. phone shots through the playable page
  const shots = [['walk-start', () => {}], ['walk-near', 'WALK'],
    ['nook-table', () => __ct.go('nook', { yaw: 0.4, pitch: 0.6, r: 1.1 })], ['nook-coins-close', () => __ct.go('nook', { yaw: 0.3, pitch: 0.75, r: 0.55 })], ['nook-table-side', () => __ct.go('nook', { yaw: -1.2, pitch: 0.25, r: 1.2 })], ['nook-cushion', () => { const s = __ct.stations.nook; __ct.go('nook', { yaw: -0.4, pitch: 0.55, r: 0.95, cushion: 1 }); }],
    ['nook-original', () => { __ct.go('nook', { yaw: 0.4, pitch: 0.6, r: 1.1 }); __ct.old('nook', true); }], ['nook-original-close', () => __ct.go('nook', { yaw: 0.3, pitch: 0.75, r: 0.55 })], ['nook-recovered-close', () => { __ct.old('nook', false); __ct.go('nook', { yaw: 0.3, pitch: 0.75, r: 0.55 }); }],
    ['grey-table', () => __ct.go('grey', { yaw: 0.4, pitch: 0.6, r: 1.1 })], ['grey-cushion', () => __ct.go('grey', { yaw: -0.3, pitch: 0.55, r: 0.95, cushion: 1 })], ['grey-coins-close', () => __ct.go('grey', { yaw: 0.3, pitch: 0.75, r: 0.55 })],
    ['toss-mid', async () => { __ct.go('nook', { yaw: 0.4, pitch: 0.55, r: 1.1 }); __ct.toss('nook', [true, false, true]); await new Promise(r => setTimeout(r, 420)); }], ['toss-landed', async () => { await new Promise(r => setTimeout(r, 800)); }]];
  for (const [n, f] of shots) { if (f === 'WALK') { await p.evaluate(() => document.body.classList.remove('clean')); await p.keyboard.down('ArrowUp'); await p.waitForTimeout(700); await p.keyboard.up('ArrowUp'); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/${n}.png` }); await p.evaluate(() => document.body.classList.add('clean')); continue; } await p.evaluate(f); await p.waitForTimeout(n.startsWith('toss') ? 50 : 500); await p.screenshot({ path: `${OUT}/${n}.png` }); }
  await b.close(); writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2)); console.log(JSON.stringify(report, null, 2));
})();
