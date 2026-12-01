// Camera stop check for any Foundry place (Art Bible v1.0, the camera stop rule); a copy of bare_mountain_cams.mjs with the place
// as an argument. Run: node tools/foundry/place_cams.mjs <place> [report.json], where <place> is a folder in public/foundry.
// The rule: every perspective stop in map.cameras is tested at a phone held
// upright (390 x 844) and a landscape screen (16:9). A stop passes when (1) it stands inside the map bounds, at least 0.25 m
// above the ground under it; (2) every must_see item is in the frame in both shapes with at least half of its sample points
// unblocked; (3) no solid within 2 m of the lens covers more than one fifth of the picture.
// Serve public/ first: (cd public && python3 -m http.server 8765). 
import { createRequire } from 'module'; import { writeFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const PLACE = process.argv[2], OUT = process.argv[3], TRY = process.env.CAMS ? JSON.parse(process.env.CAMS) : null; // CAMS: a JSON list of candidate stops to test in place of map.cameras
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto(`http://localhost:8765/foundry/${PLACE}/index.html?cam=CAM-01&clean=1`);
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 120000 });
  const res = await p.evaluate(async TRY => {
    const THREE = await import('three'); const { map, W, scene } = window.__bm; if (TRY) map.cameras = TRY;
    const solids = []; const byId = new Map();
    scene.traverse(o => { if (o.userData?.solid) { solids.push(o); byId.set(o.userData.solid.id, o); } else if (o.userData?.decor && o.isMesh) solids.push(o); }); // decor that can hide something (gate roof, tree boughs) counts as an occluder
    const ray = new THREE.Raycaster(); const FRAMES = { portrait: 390 / 844, landscape: 16 / 9 };
    const pts = id => { // sample points of one must_see item
      const a = map.anchors.find(k => k.id === id);
      if (a) { const g = W.groundAt(a.x, a.z), r = a.radius_m, o = [[0, 0.3], [0, 1.0], [0, 1.6]].map(([, h]) => [a.x, g + h, a.z]);
        for (const [dx, dz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) o.push([a.x + dx, g + 0.05, a.z + dz]); return o; }
      const m = byId.get(id); if (!m) throw new Error('must_see item not found: ' + id);
      const bb = new THREE.Box3().setFromObject(m), o = []; // a 3 x 3 grid over the item's footprint, dropped onto its own top surface
      for (const fx of [0.08, 0.5, 0.92]) for (const fz of [0.08, 0.5, 0.92]) {
        const x = bb.min.x + fx * (bb.max.x - bb.min.x), z = bb.min.z + fz * (bb.max.z - bb.min.z);
        ray.set(new THREE.Vector3(x, bb.max.y + 50, z), new THREE.Vector3(0, -1, 0)); const h = ray.intersectObject(m, false)[0]; if (h) o.push([x, h.point.y, z]);
      } return o;
    };
    const out = [];
    for (const c of map.cameras) {
      if (c.ortho) continue; const rec = { id: c.id, tag: c.tag, fails: [], frames: {} };
      const [px, py, pz] = c.position, B = map.bounds, g = W.groundAt(px, pz);
      if (px < B.x0 || px > B.x1 || pz < B.z0 || pz > B.z1) rec.fails.push(`lens outside the map (${px}, ${pz})`);
      if (py < g + 0.25) rec.fails.push(`lens ${py} is under ${g + 0.25} (ground ${g})`);
      for (const [fname, aspect] of Object.entries(FRAMES)) {
        const cam = new THREE.PerspectiveCamera(c.fov, aspect, 0.1, 400); cam.position.fromArray(c.position); cam.lookAt(...c.target); cam.updateMatrixWorld(true); cam.updateProjectionMatrix();
        const f = { items: {}, near: 0 };
        for (const id of c.must_see || []) {
          let vis = 0, inframe = 0; const P = pts(id), own = byId.get(id);
          for (const q of P) {
            const v = new THREE.Vector3(...q), n = v.clone().project(cam);
            if (n.z > 1 || Math.abs(n.x) > 0.97 || Math.abs(n.y) > 0.97) continue; inframe++;
            const d = v.distanceTo(cam.position); ray.set(cam.position, v.clone().sub(cam.position).normalize());
            const hit = ray.intersectObjects(solids, false).find(h => h.object !== own && h.distance < d - 0.15);
            if (!hit) vis++;
          }
          f.items[id] = { points: P.length, inframe, visible: vis };
          if (inframe < P.length * 0.5 || vis < P.length * 0.5) rec.fails.push(`${fname}: ${id} ${vis}/${P.length} points visible`);
        }
        // near occluder: share of a 16 x 28 screen grid whose first hit is within 2 m of the lens
        let near = 0, tot = 0;
        for (let i = 0; i < 16; i++) for (let j = 0; j < 28; j++) {
          ray.setFromCamera(new THREE.Vector2(-1 + (i + 0.5) / 8, -1 + (j + 0.5) / 14), cam); const h = ray.intersectObjects(solids, false)[0]; tot++; if (h && h.distance < 2) near++;
        }
        f.near = +(near / tot).toFixed(3); if (f.near > 0.2) rec.fails.push(`${fname}: a solid within 2 m covers ${(f.near * 100).toFixed(0)}% of the picture`);
        rec.frames[fname] = f;
      }
      if (!(c.must_see || []).length) rec.fails.push('no must_see list');
      rec.pass = rec.fails.length === 0; out.push(rec);
    }
    return out;
  }, TRY);
  for (const r of res) console.log(r.pass ? 'PASS' : 'FAIL', r.id, r.tag || '', r.fails.join('; '));
  if (OUT) writeFileSync(OUT, JSON.stringify(res, null, 1));
  await b.close(); process.exitCode = res.every(r => r.pass) ? 0 : 1;
})();
