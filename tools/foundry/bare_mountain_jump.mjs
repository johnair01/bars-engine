// Bare Mountain greybox (Env Foundry Exp 001): how close to block-1 (0.5 m) a walking and a running jump must start to land on it.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/bare_mountain_jump.mjs > jump-report.json
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright'); // the container's global Playwright, which ESM import cannot resolve
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  await p.goto('http://localhost:8765/foundry/bare-mountain/index.html');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
  const r = await p.evaluate(() => {
    const out = [];
    for (const running of [false, true]) for (const jz of [-9.6, -9.8, -10.0, -10.2, -10.4]) {
      __bm.teleport(27, -9.3, Math.PI); let jumped = false, onTop = false, maxY = 0;
      for (let i = 0; i < 400; i++) { const P = __bm.walker.A.position; if (!jumped && P.z <= jz) { __bm.input.jump = true; jumped = true; } __bm.step(1 / 60, { x: 0, z: -1 }, running); maxY = Math.max(maxY, P.y); if (P.y > 6.45 && P.z < -11.2 && P.z > -12.8 && !__bm.walker.A.userData.m.air) onTop = true; }
      out.push({ running, jumpAtZ: jz, frontEdgeGap_m: +(jz - 0.35 + 11).toFixed(2), landedOnBlock: onTop, apex: +(maxY - 6).toFixed(2) });
    }
    return out;
  });
  console.log(JSON.stringify(r)); await b.close();
})();
