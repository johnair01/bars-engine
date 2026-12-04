// Pictures of the T2.2 harness on a phone-sized screen: the figure at the start, mid-stairs, in the gate, and the camera pulled in by a wall.
// Serve public/ first. Run: node tools/foundry/harness_shots.mjs <OUT_DIR>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }), p = await ctx.newPage();
  await p.goto('http://localhost:8765/foundry/harness/t2/index.html'); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 240000 });
  const shots = [['1-start', 0, -9, 0, 'idle'], ['2-stairs-walking', 0, 0.2, 0, 'walk'], ['3-gate-running', 0, 4.0, 0, 'run'], ['4-wall-pulls-camera-in', 1.2, 3.0, Math.PI / 2, 'idle']];
  for (const [name, x, z, h, mode] of shots) {
    await p.evaluate(([x, z, h, mode]) => { __h.teleport(x, z, h); __h.setMode('orbit'); __h.rig.hands = 0; __h.rig.dist = 6; if (mode !== 'idle') { __h.walker.speed = mode === 'run' ? 4 : 1.6; __h.walker.w = { idle: 0, walk: mode === 'walk' ? 1 : 0, run: mode === 'run' ? 1 : 0 }; for (const k in __h.act) __h.act[k].setEffectiveWeight(__h.walker.w[k]); } if (name.startsWith('4')) { __h.rig.yaw = 1.07; __h.rig.pitch = 0.2; } }, [x, z, h, mode]);
    await p.evaluate(mode => { for (let i = 0; i < 40; i++) __h.step(1 / 60, { x: 0, z: 0 }, false); }, mode);
    await p.waitForTimeout(1200); await p.screenshot({ path: `${OUT}/${name}.png` });
  }
  await b.close();
})();
