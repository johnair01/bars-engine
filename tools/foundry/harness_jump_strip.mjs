// A frame strip of one jump in the T2.2 harness, side view, stepped at fixed times so the frames are the same every run.
// Serve public/ first. Run: node tools/foundry/harness_jump_strip.mjs <OUT_DIR> [stand|run]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || '.', MODE = process.argv[3] || 'stand';
const TIMES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0]; // seconds after the Jump press
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 600 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 }), p = await ctx.newPage();
  await p.goto('http://localhost:8765/foundry/harness/t2/index.html'); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 240000 });
  await p.addStyleTag({ content: '.hud,.dock{display:none!important}' });
  await p.evaluate(mode => { const h = __h; h.renderer.setAnimationLoop(null); h.setMode('orbit'); h.teleport(0, -9, Math.PI / 2); h.rig.yaw = Math.PI / 2 + Math.PI / 2; h.rig.pitch = 0.08; h.rig.dist = 4.2; h.rig.hands = 0;
    for (let i = 0; i < 40; i++) h.step(1 / 60, { x: 0, z: 0 }, false); h.mode = mode; }, MODE);
  let prev = 0;
  await p.evaluate(mode => { const h = __h, d = { x: 1, z: 0 }; if (mode === 'run') for (let i = 0; i < 60; i++) h.step(1 / 60, d, true); h.input.jump = true; }, MODE);
  for (const t of TIMES) {
    await p.evaluate(([n, mode]) => { const h = __h, d = mode === 'run' ? { x: 1, z: 0 } : { x: 0, z: 0 }; for (let i = 0; i < n; i++) h.step(1 / 60, d, mode === 'run'); h.rig.update({ position: h.walker.A.position, rotation: { y: h.walker.heading + Math.PI }, userData: h.walker.A.userData }, 1 / 60, h.walker.speed); h.renderer.render(h.scene, h.cam); }, [Math.round((t - prev) * 60) || 1, MODE]);
    prev = t; await p.screenshot({ path: `${OUT}/jump-${MODE}-t${String(Math.round(t * 100)).padStart(3, '0')}.png`, clip: { x: 45, y: 120, width: 300, height: 380 } });
  }
  await b.close();
})();
