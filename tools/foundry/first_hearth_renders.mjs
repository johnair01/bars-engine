// The First Hearth renders: builds the finished state through the page's own functions (fast stages), then shoots clean frames. Run after first_hearth_walk.mjs.
// Serve public/ first. Run: node tools/foundry/first_hearth_renders.mjs <OUT>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
const OUT = process.argv[2] || 'public/foundry/first-hearth/renders';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await (await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true })).newPage();
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('http://localhost:8765/foundry/first-hearth/index.html?reset=1&fast=1&clean=1'); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
  await p.evaluate(async () => { const f = __fh; f.layWish('bar:fixture:inspiration-read-reflect'); await f.raiseHall(f.state.picked);
    await f.walkInTo(f.creations()[0].id, 'centre', { sync: true }); f.hang(); f.writeDown(); f.openSecond(); f.choose('size', 'large'); f.choose('door', 'n'); await f.raiseHall(f.state.picked); });
  const frame = async (n, pos, tgt, fov = 50) => { await p.evaluate(([pos, tgt, fov]) => { __fh.setMode('view'); __fh.cam.fov = fov; __fh.cam.updateProjectionMatrix(); __fh.cam.position.set(...pos); __fh.orbit.target.set(...tgt); __fh.cam.lookAt(...tgt); __fh.orbit.update(); }, [pos, tgt, fov]); await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}/${n}.png` }); };
  await frame('r1-both-halls', [8, 52, 74], [8, 0, -1], 50);
  await frame('r2-first-hall-door', [10.5, 2.4, 3.5], [0, 2, 0], 52);
  await frame('r3-second-hall-door', [16, 2.6, -14], [16, 2.2, -2], 52);
  const loc = async (i, a, t) => p.evaluate(([i, a, t]) => { const h = [...__fh.halls.values()][i], F = h.P.F; const [ax, az] = F.toWorld(a[0], a[2]), [tx, tz] = F.toWorld(t[0], t[2]); return [[ax, a[1], az], [tx, t[1], tz]]; }, [i, a, t]);
  const L1 = await loc(0, [-1.6, 1.9, 1.6], [0, 2.9, -0.8]); await frame('r5-first-hall-lantern', L1[0], L1[1], 62);
  const L2 = await loc(1, [-1.8, 1.9, 1.6], [0.5, 1.8, -1.5]); await frame('r6-second-hall-inside', L2[0], L2[1], 62);
  await p.evaluate(async () => { const f = __fh; f.walkInTo(f.creations()[0].id, 'centre', { sync: true }); });
  await p.waitForTimeout(2500); await p.evaluate(() => __fh.setMode('walk')); await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/r4-inside-first.png` });
  await b.close();
})();
