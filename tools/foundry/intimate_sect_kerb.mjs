// Intimate Sect courtyards: can a figure jump the pavilion kerb (two risers, 0.34 m) above the 3.09 m drop to the practice
// court? Bible v1.1 gap 1 (fresh-agent test, 2026-12-01). Runs the page's own step at the fixed 1/60 s of bars-engine #1128,
// then the same run through the page's loop with real key presses (W held, Space pressed), so the answer covers the input path.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/intimate_sect_kerb.mjs <OUT>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2] || '.';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 390, height: 844 } });
  p.on('pageerror', e => console.log('pageerror', e.message));
  await p.goto('http://localhost:8765/foundry/intimate-sect/index.html?walk=1&clean=1');
  await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 });
  const stepRuns = await p.evaluate(() => {
    const T = __bm.map.levels.find(l => l.id === 'L3').y, out = [];
    // start on the terrace 1 m back from the kerb's inner face (z -14.3), facing the practice court (+z)
    const run = (label, { x = 6.22, z = -15.3, running = false, jumpAtZ = null, dir = { x: 0, z: 1 }, frames = 360 } = {}) => {
      __bm.state.mode = 'view'; __bm.teleport(x, z, 0); const P = __bm.walker.A.position, m = __bm.motion(__bm.walker.A);
      __bm.walker.falls.length = 0; let jumped = false, maxY = P.y, crossed = false, minKerbGap = 9;
      for (let i = 0; i < frames; i++) {
        if (jumpAtZ != null && !jumped && P.z >= jumpAtZ) { __bm.input.jump = true; jumped = true; }
        __bm.step(1 / 60, dir, running); maxY = Math.max(maxY, P.y);
        if (P.z > -14.0) crossed = true;
        if (P.z > -14.3 - 0.4 && P.z < -14.0 + 0.4) minKerbGap = Math.min(minKerbGap, P.y - 3.4286);
      }
      out.push({ label, running, jumpAtZ, crossedKerb: crossed, endZ: +P.z.toFixed(2), endY: +P.y.toFixed(2), landedOn: P.y < 0.5 ? 'practice court (L0)' : P.y > 3 ? 'pavilion terrace (L3)' : 'between',
        apexAboveTerrace: +(maxY - T).toFixed(2), clearanceOverKerbTop: minKerbGap < 9 ? +minKerbGap.toFixed(2) : null, falls: __bm.walker.falls.slice(), air: m.air });
    };
    run('walk into the kerb, no jump, 6 s');
    run('run into the kerb, no jump, 6 s', { running: true });
    for (const jz of [-15.2, -15.0, -14.9]) run(`walk, jump ${(-14.3 - jz).toFixed(1)} m before the kerb`, { jumpAtZ: jz });
    for (const jz of [-15.6, -15.2, -14.9]) run(`run, jump ${(-14.3 - jz).toFixed(1)} m before the kerb`, { running: true, jumpAtZ: jz, z: -17 });
    run('stand at the kerb and jump straight up', { z: -14.66, dir: { x: 0, z: 0 }, jumpAtZ: -99 });
    run('walk into a post (x 4.9), jump', { x: 4.9, jumpAtZ: -15.0 });
    // from below: can a figure in the practice court get onto the terrace by jumping? (3.09 m against a 0.74 m apex)
    __bm.teleport(6.22, -12.5, Math.PI); const P = __bm.walker.A.position; __bm.input.jump = true; let maxY = 0;
    for (let i = 0; i < 300; i++) { if (i === 60) __bm.input.jump = true; __bm.step(1 / 60, { x: 0, z: -1 }, true); maxY = Math.max(maxY, P.y); }
    out.push({ label: 'from the practice court, run at the terrace face and jump', endZ: +P.z.toFixed(2), endY: +P.y.toFixed(2), apex: +maxY.toFixed(2), reachedTerrace: P.y > 3 });
    return out;
  });
  // the same through the page's own loop: W held, Space pressed 0.6 s later, the follow camera pointed at the court
  await p.evaluate(() => { __bm.teleport(6.22, -16.5, 0); __bm.setMode('walk'); __bm.rig.yaw = Math.PI; __bm.walker.falls.length = 0; });
  await p.waitForTimeout(800);
  await p.screenshot({ path: `${OUT}/kerb-before.png` });
  const startedAt = await p.evaluate(() => ({ ...__bm.walker.A.position }));
  await p.keyboard.down('w'); await p.waitForTimeout(600); await p.keyboard.press(' ');
  await p.waitForTimeout(250); await p.screenshot({ path: `${OUT}/kerb-airborne.png` });
  await p.waitForTimeout(1400); await p.keyboard.up('w'); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/kerb-after.png` });
  const loop = await p.evaluate(() => ({ end: { x: +__bm.walker.A.position.x.toFixed(2), y: +__bm.walker.A.position.y.toFixed(2), z: +__bm.walker.A.position.z.toFixed(2) }, falls: __bm.walker.falls.slice() }));
  loop.start = startedAt; loop.landedOn = loop.end.y < 0.5 ? 'practice court (L0)' : 'pavilion terrace (L3)';
  const rep = { stepRuns, keyLoop: loop };
  fs.writeFileSync(`${OUT}/kerb-report.json`, JSON.stringify(rep, null, 1)); console.log(JSON.stringify(rep, null, 1));
  await b.close();
})();
