// Bare Mountain greybox (Env Foundry Exp 001): walks the Tripo warrior round route.json at walk and run, up and down the summit stair,
// onto the kerbs and the block, with the page's own step; writes walk-report.json and four follow-camera pictures to OUT.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/bare_mountain_walk.mjs <OUT>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright'); // the container's global Playwright, which ESM import cannot resolve
import fs from 'fs';
const OUT = process.argv[2];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('http://localhost:8765/foundry/bare-mountain/index.html?walk=1');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
  const res = await p.evaluate(async () => {
    const route = await (await fetch('/foundry/bare-mountain/route.json')).json();
    const t0 = performance.now();
    const walk = await __bm.walkRoute(route.legs);
    const runLoop = await __bm.walkRoute(route.legs, { running: true });
    const summitLeg = __bm.legTo('A-trav-kerbs', 'A-summit');
    const summit = await __bm.walkRoute([summitLeg]);
    const down = await __bm.walkRoute([__bm.legTo('A-summit', 'A-trav-kerbs')]);
    // map 1.3.0 (his A on efx-dressed-look-9): up the gate stair S8 from the north terrace to the gate deck and back down
    const gateLeg = __bm.legTo('A-north-vista', 'A-gate');
    const gate = await __bm.walkRoute([gateLeg]);
    const gateDown = await __bm.walkRoute([__bm.legTo('A-gate', 'A-north-vista')]);
    const gateRun = await __bm.walkRoute([__bm.legTo('A-north-vista', 'A-gate')], { running: true });
    // the obstacles: walk at kerb-1, kerb-2 and block-1 from the south, then jump block-1
    const obst = [];
    for (const [id, x] of [['kerb-1', 21], ['kerb-2', 24], ['block-1', 27]]) {
      __bm.teleport(x, -9.5, Math.PI); const r = await __bm.walkRoute([{ from: 'south of ' + id, to: id, points: [{ x, z: -9.5 }, { x, z: -12 }] }], { giveUp: 2 });
      obst.push({ id, walkedOnto: r[0].stuck.length === 0, endY: r[0].endY });
    }
    __bm.teleport(27, -9.5, Math.PI); let onTop = false;
    for (let i = 0; i < 240; i++) { if (i === 20) __bm.input.jump = true; __bm.step(1 / 60, { x: 0, z: -1 }, false); if (__bm.walker.A.position.y > 6.45 && Math.abs(__bm.walker.A.position.z + 12) < 1) onTop = true; }
    obst.push({ id: 'block-1 with a jump', walkedOnto: onTop, endY: +__bm.walker.A.position.y.toFixed(3) });
    return { walk, runLoop, summitMetres: summitLeg.metres, summit, down, gateMetres: gateLeg.metres, gate, gateDown, gateRun, obst, wallMs: Math.round(performance.now() - t0), falls: __bm.walker.falls, errors: __bm.state.errors };
  });
  const sum = l => ({ seconds: +l.reduce((a, r) => a + r.seconds, 0).toFixed(1), metres: +l.reduce((a, r) => a + r.metres, 0).toFixed(1), stairSeconds: +l.reduce((a, r) => a + r.stairSeconds, 0).toFixed(1), arrived: l.filter(r => r.arrived).length + '/' + l.length, stuck: l.flatMap(r => r.stuck) });
  res.totals = { walk: sum(res.walk), run: sum(res.runLoop), summit: sum(res.summit), down: sum(res.down), gate: sum(res.gate), gateDown: sum(res.gateDown), gateRun: sum(res.gateRun) };
  // walk-mode pictures: the follow camera at four places on the route
  await p.evaluate(() => __bm.setMode('walk'));
  for (const [n, x, z, h] of [['walk-entrance', 0, 25, Math.PI], ['walk-stair-S1', -22, 0.5, Math.PI], ['walk-ramp', 40.5, 5, Math.PI], ['walk-summit', 36, -23, Math.PI * 1.25], ['walk-gate-stair', 0, -28, Math.PI], ['walk-gate-deck', 0, -40, 0]]) {
    await p.evaluate(([x, z, h]) => { __bm.teleport(x, z, h); __bm.setMode('walk'); }, [x, z, h]); await p.waitForTimeout(1500);
    await p.screenshot({ path: `${OUT}/${n}.png` });
  }
  res.fpsWalk = await p.evaluate(() => __bm.fps(4000));
  fs.writeFileSync(`${OUT}/walk-report.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ totals: res.totals, obst: res.obst, falls: res.falls, fps: res.fpsWalk, wallMs: res.wallMs, errors: res.errors }, null, 1));
  await b.close();
})();
