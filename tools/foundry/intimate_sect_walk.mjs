// Intimate Sect courtyards greybox: walks the Tripo warrior round route.json at walk and run, then the stair-free legs to the
// shrine (R1) and the pavilion (R2), then both stairs up and down, with the page's own step. Writes walk-report.json and
// follow-camera pictures to OUT. The pattern is bare_mountain_walk.mjs; Bare Mountain's walk is untouched.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/intimate_sect_walk.mjs <OUT>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2];
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('http://localhost:8765/foundry/intimate-sect/index.html?walk=1&clean=1');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
  const res = await p.evaluate(async () => {
    const route = await (await fetch('/foundry/intimate-sect/route.json')).json();
    const t0 = performance.now(), L = __bm.legTo;
    const walk = await __bm.walkRoute(route.legs);
    const runLoop = await __bm.walkRoute(route.legs, { running: true });
    // the stair-free rule: the shrine and the pavilion with no stair, walking and running
    const freeLegs = [L('A-spawn', 'A-shrine-2', { avoidStairs: true }), L('A-shrine-2', 'A-pav-2', { avoidStairs: true }), L('A-pav-2', 'A-spawn', { avoidStairs: true })];
    const free = await __bm.walkRoute(freeLegs), freeRun = await __bm.walkRoute(freeLegs, { running: true });
    // the stairs: S1 up and down (practice to pavilion), S2 up and down (tea court to shrine)
    // two calls: walkRoute places the figure only at its first leg's start, so each call is one connected run
    const stairs = [...await __bm.walkRoute([L('A-practice', 'A-pav-vista'), L('A-pav-vista', 'A-practice')]), ...await __bm.walkRoute([L('A-tea-1', 'A-shrine-3'), L('A-shrine-3', 'A-tea-1')])];
    // every seat and mark, from the spawn
    const seats = [];
    for (const a of __bm.map.anchors.filter(a => a.kind !== 'spawn')) { const r = await __bm.walkRoute([L('A-spawn', a.id)]); seats.push({ id: a.id, arrived: r[0].arrived, stuck: r[0].stuck.length }); }
    return { walk, runLoop, free, freeRun, freeMetres: freeLegs.map(l => l.metres), stairs, seats, wallMs: Math.round(performance.now() - t0), falls: __bm.walker.falls, errors: __bm.state.errors };
  });
  const sum = l => ({ seconds: +l.reduce((a, r) => a + r.seconds, 0).toFixed(1), metres: +l.reduce((a, r) => a + r.metres, 0).toFixed(1), stairSeconds: +l.reduce((a, r) => a + r.stairSeconds, 0).toFixed(1), arrived: l.filter(r => r.arrived).length + '/' + l.length, stuck: l.flatMap(r => r.stuck) });
  res.totals = { walk: sum(res.walk), run: sum(res.runLoop), stairFree: sum(res.free), stairFreeRun: sum(res.freeRun), stairs: sum(res.stairs), anchorsFromSpawn: res.seats.filter(s => s.arrived).length + '/' + res.seats.length };
  await p.evaluate(() => __bm.setMode('walk'));
  for (const [n, x, z, h] of [['walk-gate', 0, 16.0, Math.PI], ['walk-tea', -9, 7.5, Math.PI * 1.5], ['walk-practice', 0, 7.5, Math.PI], ['walk-pavilion-stair', 8.1, 1.5, Math.PI], ['walk-pavilion', -2, -6.6, Math.PI * 0.5], ['walk-ramp', 11.65, 13, Math.PI], ['walk-shrine', -10.6, 4, Math.PI]]) {
    await p.evaluate(([x, z, h]) => { __bm.teleport(x, z, h); __bm.setMode('walk'); }, [x, z, h]); await p.waitForTimeout(1500);
    await p.screenshot({ path: `${OUT}/${n}.png` });
  }
  res.fpsWalk = await p.evaluate(() => __bm.fps(4000));
  fs.writeFileSync(`${OUT}/walk-report.json`, JSON.stringify(res, null, 1));
  console.log(JSON.stringify({ totals: res.totals, falls: res.falls, fps: res.fpsWalk, wallMs: res.wallMs, errors: res.errors, notArrived: res.seats.filter(s => !s.arrived) }, null, 1));
  await b.close();
})();
