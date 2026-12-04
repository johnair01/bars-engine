// The First Hearth hall kinds: every stone x every opening from one fixed three-quarter camera (pass first-hearth-moves-1, Sage (f)),
// plus the extra sets named on the command line. Serve public/ first: (cd public && python3 -m http.server 8765).
// Run: node tools/foundry/first_hearth_kinds.mjs <OUT> [cam]   Writes <OUT>/<element>-<opening>[-cam].png and kinds.json.
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2] || 'public/foundry/first-hearth/renders/kinds', CAM = process.argv[3] || 'three-quarter', EXTRA = process.argv[4] || '';
fs.mkdirSync(OUT, { recursive: true });
const ELS = ['metal', 'water', 'wood', 'fire', 'earth', 'bare'], OPS = ['door', 'through', 'open'], made = [];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 720, height: 520 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const sets = EXTRA ? EXTRA.split(';').map(s => Object.fromEntries(new URLSearchParams(s))) : ELS.flatMap(element => OPS.map(opening => ({ element, opening })));
  for (const s of sets) {
    const q = new URLSearchParams({ ...s, cam: s.cam || CAM }); await p.goto('http://localhost:8765/foundry/first-hearth/kinds.html?' + q);
    await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 120000 });
    const name = Object.values(s).join('-') + (CAM !== 'three-quarter' && !s.cam ? '-' + CAM : '');
    await p.screenshot({ path: `${OUT}/${name}.png` }); made.push({ name, ...(await p.evaluate(() => window.__kind)) }); console.log(name);
  }
  fs.writeFileSync(`${OUT}/kinds${CAM === 'three-quarter' ? '' : '-' + CAM}.json`, JSON.stringify({ made, errors: errs }, null, 1)); console.log('errors', errs); await b.close();
})();
