// Bare Mountain: the reference comparison every dressing round runs before its look (Wendell, 2026-12-01, on efx-dressed-look-5:
// "It should be a failure if the work isn't compared to the reference images before getting to me").
// Shoots the dressed scene at phone size (390 x 844) from the views in VIEWS, each framed to match one reference picture, with
// the controls hidden. Then run bare_mountain_compare.py to set them beside the reference and the last round.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/bare_mountain_compare.mjs <OUT> [VIEWS json]
import { createRequire } from 'module'; import { writeFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
export const VIEWS = [ // ref: the Bible picture this view is framed against; position and target in map metres
  { id: 'V-1A', ref: '1E.1A', why: 'gate and arena from the foot of the dais stair, looking up it and over the arena to the gate stair (map 1.2.0; 1E.1A is painted from below a stair that rises to the arena)', position: [0, 2.4, 19], target: [0, 0.6, -40], fov: 80 }, // round 9: back to the foot of S7 (z 19), wider, so its risers fill the foreground and sky shows over the portal, as in 1E.1A,
  { id: 'V-1C', ref: '1E.1C', why: 'the arena at standing height with the gate and the mountains behind (moved back in round 6 so the summit shows over the wall, as in the reference)', position: [-12, 2.4, 20], target: [-13, 14, -45], fov: 80 }, // round 10 (map 1.4.0, the 3 m north terrace): back 4 m and wider, so the gate stair shows under the portal at the right while the summit (x -120) stays top left, as 1E.1C composes them,
  { id: 'V-1E', ref: '1E.1E', why: 'high over the grounds toward the gate and the cliffs', position: [-30, 22, 26], target: [5, 2, -15], fov: 70 },
];
const OUT = process.argv[2] || '.', views = process.argv[3] ? JSON.parse(process.argv[3]) : VIEWS;
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', e => console.log('pageerror', e.message));
await p.goto('http://localhost:8765/foundry/bare-mountain/index.html?clean=1');
await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
for (const v of views) {
  await p.evaluate(v => { const { cam, orbit } = __bm; cam.fov = v.fov; cam.updateProjectionMatrix(); cam.position.fromArray(v.position); orbit.target.fromArray(v.target); cam.lookAt(orbit.target); orbit.update(); }, v);
  await p.waitForTimeout(700); await p.screenshot({ path: `${OUT}/${v.id}.png` });
}
writeFileSync(`${OUT}/views.json`, JSON.stringify(views, null, 1));
await b.close();
