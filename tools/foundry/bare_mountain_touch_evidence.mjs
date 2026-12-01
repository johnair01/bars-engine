// Bare Mountain mobile playtest 001, evidence: frame-by-frame pictures of the figure crossing the Practice Arena in four directions and
// jumping with the stick held, on the dressed page at phone size. The page's own step and follow camera advance by hand (the headless
// renderer draws about one frame a second), 0.4 s of play between crossing pictures. Writes frames to OUT/frames; compose with PIL after.
// Serve public/ first. Run: node tools/foundry/bare_mountain_touch_evidence.mjs <OUT dir>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2]; fs.mkdirSync(OUT + '/frames', { recursive: true });
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true });
  await p.goto('http://localhost:8765/foundry/bare-mountain/index.html?walk=1'); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 240000 });
  await p.evaluate(() => __bm.renderer.setAnimationLoop(null));
  const shot = async name => { await p.evaluate(() => { const B = __bm; B.rig.update({ position: B.walker.A.position, rotation: { y: B.walker.heading + Math.PI }, userData: B.walker.A.userData }, 1 / 6, B.walker.speed); B.renderer.render(B.scene, B.cam); }); await p.screenshot({ path: `${OUT}/frames/${name}.png` }); };
  const meta = { crossings: [], jump: null };
  // four crossings of the arena, each from the arena's edge towards the far edge with the camera behind the figure; dir is the world direction
  for (const [name, from, dir] of [['north', [0, 9], [0, -1]], ['east', [-10, -2], [1, 0]], ['southwest', [8, -10], [-0.707, 0.707]], ['northeast', [-8, 6], [0.707, -0.707]]]) {
    const r = await p.evaluate(([f, d]) => { const B = __bm, w = B.walker, P = w.A.position; B.teleport(f[0], f[1], Math.atan2(d[0], d[1])); w.speed = 0; w.blocked = 0; B.rig.free = false; B.rig.yaw = w.heading + Math.PI; B.rig.pitch = 0.32; B.rig.pivotY = null; B.rig.arm = B.rig.dist;
      for (let i = 0; i < 40; i++) B.rig.update({ position: P, rotation: { y: w.heading + Math.PI }, userData: w.A.userData }, 1 / 60, 0); return [P.x, P.z]; }, [from, dir]);
    for (let k = 0; k < 6; k++) { await shot(`cross-${name}-${k}`); await p.evaluate(d => { for (let i = 0; i < 24; i++) __bm.step(1 / 60, { x: d[0], z: d[1] }, true); }, dir); }
    meta.crossings.push(await p.evaluate(([n, f]) => { const P = __bm.walker.A.position; return { name: n, from: f, to: [+P.x.toFixed(2), +P.z.toFixed(2)], metres: +Math.hypot(P.x - f[0], P.z - f[1]).toFixed(2), blocked_s: +__bm.walker.blocked.toFixed(2) }; }, [name, from]));
  }
  // a jump from a run: running north across the arena, Jump pressed after half a second
  await p.evaluate(() => { const B = __bm, w = B.walker, P = w.A.position; B.teleport(0, 7, 0); w.speed = 0; w.blocked = 0; B.rig.free = false; B.rig.yaw = w.heading + Math.PI; B.rig.pitch = 0.32; B.rig.pivotY = null; B.rig.arm = B.rig.dist;
    for (let i = 0; i < 40; i++) B.rig.update({ position: P, rotation: { y: w.heading + Math.PI }, userData: w.A.userData }, 1 / 60, 0); });
  const ys = [];
  for (let k = 0; k < 8; k++) { await shot(`jump-${k}`); ys.push(await p.evaluate(k => { if (k === 3) __bm.input.jump = true; for (let i = 0; i < 6; i++) __bm.step(1 / 60, { x: 0, z: -1 }, true); return +__bm.walker.A.position.y.toFixed(2); }, k)); }
  meta.jump = { y_after_each_picture: ys, apex_above_floor_m: +(Math.max(...ys) - 0.1714).toFixed(2) };
  fs.writeFileSync(OUT + '/evidence.json', JSON.stringify(meta, null, 1)); console.log(JSON.stringify(meta, null, 1)); await b.close();
})();
