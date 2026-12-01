// Any Foundry place: every camera stop in its map at phone size (390 x 844, 2x); a copy of bare_mountain_shots.mjs with the place
// as an argument. Serve public/ first: (cd public && python3 -m http.server 8765).
// Run: node tools/foundry/place_shots.mjs <place> <OUT> [clean]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright'); // the container's global Playwright, which ESM import cannot resolve
const PLACE = process.argv[2], OUT = process.argv[3] || '.', clean = process.argv[4] === 'clean';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto(`http://localhost:8765/foundry/${PLACE}/index.html?cam=CAM-01` + (clean ? '&clean=1' : ''));
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 120000 });
  for (const id of await p.evaluate(() => __bm.map.cameras.map(c => c.id))) {
    await p.evaluate(id => __bm.setCam(id), id); await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/${id}.png` });
  }
  await b.close();
})();
