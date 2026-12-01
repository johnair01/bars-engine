// Intimate Sect courtyards: the reference comparison every dressing round runs before its look (Bible v1.1, the compare loop).
// Shoots the scene at phone size (390 x 844) from the views in VIEWS, each framed to match one reference picture, with the
// controls hidden. Then run tools/foundry/place_compare.py to set them beside the reference and the last round.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/intimate_sect_compare.mjs <OUT> [VIEWS json] [query]
import { createRequire } from 'module'; import { writeFileSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');
export const VIEWS = [ // ref: the Bible picture this view is framed against; position and target in map metres
  { id: 'V-1D', ref: '1E.1D', why: 'from a tea table: the shrine on its steps at the left, the sunken ring in the centre, the pavilion on the arcade at the top right (map 1.3.0; map 1.2.0 stood at (-12, 2.4, 1))', position: [-8.4, 2.1, 5.2], target: [2.0, 1.8, -6.0], fov: 64 },
  { id: 'C-tea', ref: '1E.1D', why: 'CAM-10 (map 1.4.1, his note on look-5): a seat among the tea drinkers, the faces across the first table as 1E.1D paints its foreground', position: [-7.9, 1.856, 6.3], target: [-7.3, 1.25, 1.0], fov: 54 },
];
const OUT = process.argv[2] || '.', views = process.argv[3] ? JSON.parse(process.argv[3]) : VIEWS, extra = process.argv[4] || '';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const LAND = process.env.LAND === '1'; // LAND=1: the phone held sideways (844 x 390), the frame that holds 1E.1D's whole width
const p = await b.newPage({ viewport: LAND ? { width: 844, height: 390 } : { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
p.on('pageerror', e => console.log('pageerror', e.message));
await p.goto('http://localhost:8765/foundry/intimate-sect/index.html?clean=1&marks=0' + extra);
await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
for (const v of views) {
  await p.evaluate(v => { const { cam, orbit } = __bm; cam.fov = v.fov; cam.updateProjectionMatrix(); cam.position.fromArray(v.position); orbit.target.fromArray(v.target); cam.lookAt(orbit.target); orbit.update(); }, v);
  await p.waitForTimeout(900); await p.screenshot({ path: `${OUT}/${v.id}${LAND ? '-land' : ''}.png` });
}
writeFileSync(`${OUT}/views.json`, JSON.stringify(views, null, 1));
await b.close();
