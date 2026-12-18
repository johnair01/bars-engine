// Bare Mountain (Env Foundry Exp 001), mobile playtest 001 regression: drives the page with real touch events (Chrome DevTools
// Input.dispatchTouchEvent on an emulated phone), because bare_mountain_walk.mjs calls the page's step() directly and so never touches
// the on-screen stick or the Jump button. Checks: a tap on Jump leaps; Jump still leaps while another finger holds the stick (the
// iPhone failure: a click never arrives with a second finger down); the stick answers a new touch after the page lost focus; a held
// stick carries the figure across the arena in eight directions at run speed with no wall; and, on the dressed page, a straight run
// through every statue mark is never held back (decorative figures own no collision).
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/bare_mountain_touch.mjs <OUT.json>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2], URL = 'http://localhost:8765/foundry/bare-mountain/index.html', fails = [], res = {};
const must = (ok, why) => { if (!ok) fails.push(why); return ok; };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async q => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await ctx.newPage();
    p.on('pageerror', e => fails.push('pageerror ' + e.message)); await p.goto(URL + q); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 240000 }); return { p, cdp: await ctx.newCDPSession(p) }; };
  // ---- the touch controls, on the greybox (same input code, fast enough to run in real time)
  const { p, cdp } = await open('?walk=1&grey=1');
  const ctr = s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  const [sx, sy] = await ctr('#stickBase'), [jx, jy] = await ctr('#jump');
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const pos = () => p.evaluate(() => { const P = __bm.walker.A.position; return { x: P.x, y: P.y, z: P.z, blocked: __bm.walker.blocked }; });
  await p.evaluate(() => { window.__hi = 0; window.__y0 = 0; setInterval(() => { window.__hi = Math.max(window.__hi, __bm.walker.A.position.y - window.__y0); }, 10); }); // the page records its own apex, so a slow frame cannot hide a leap
  const apexAfter = async (ms, y0) => { await p.evaluate(y => { window.__y0 = y; window.__hi = 0; }, y0); return null; };
  const readApex = async ms => { await p.waitForTimeout(ms); return +(await p.evaluate(() => window.__hi)).toFixed(2); };
  const tapJump = async held => { const f = held ? [{ x: sx, y: sy - 40, id: 1 }] : []; await touch('touchStart', [...f, { x: jx, y: jy, id: 2 }]); await touch('touchEnd', f); };
  await p.evaluate(() => __bm.teleport(0, -2, Math.PI)); const y0 = (await pos()).y;
  await apexAfter(0, y0); await tapJump(false); res.jumpAlone_apex_m = await readApex(1500); must(res.jumpAlone_apex_m >= 0.5, 'a tap on Jump with no other finger did not leap: ' + res.jumpAlone_apex_m + ' m');
  const jumps = []; // finger 1 holds the stick forward, finger 2 comes down on Jump, three times (touchEnd lifts every finger, as the protocol has it)
  for (let i = 0; i < 3; i++) { await p.evaluate(() => __bm.teleport(0, -2, Math.PI)); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await p.waitForTimeout(700); const y = (await pos()).y; await apexAfter(0, y);
    await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }, { x: jx, y: jy, id: 2 }]); jumps.push(await readApex(1500)); await touch('touchEnd', []); }
  res.jumpWhileStickHeld_apex_m = jumps; must(jumps.every(a => a >= 0.5), 'Jump with the stick held did not leap each time: ' + jumps.join(', ') + ' m');
  // the stick after the page loses focus mid-hold: the next touch must still steer
  await p.evaluate(() => __bm.teleport(0, -2, Math.PI)); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await p.waitForTimeout(300);
  await p.evaluate(() => dispatchEvent(new Event('blur'))); await touch('touchEnd', []); await p.waitForTimeout(200);
  const a0 = await pos(); await touch('touchStart', [{ x: sx + 40, y: sy, id: 1 }]); await p.waitForTimeout(1500); const a1 = await pos(); await touch('touchEnd', []);
  res.stickAfterBlur_m = +Math.hypot(a1.x - a0.x, a1.z - a0.z).toFixed(2); must(res.stickAfterBlur_m > 1, 'the stick did not answer a new touch after a blur: ' + res.stickAfterBlur_m + ' m');
  // the arena crossed in eight stick directions, 2.5 s each, at run speed (3.4 m/s less the start-up): at least 5 m, never held back
  res.arena = [];
  for (let d = 0; d < 8; d++) {
    const ang = d * Math.PI / 4, dx = Math.round(Math.sin(ang) * 46), dy = Math.round(-Math.cos(ang) * 46);
    await p.evaluate(() => { __bm.teleport(0, -2, Math.PI); __bm.walker.blocked = 0; __bm.walker.speed = 0; }); const s0 = await pos();
    await touch('touchStart', [{ x: sx, y: sy, id: 1 }]); await touch('touchMove', [{ x: sx + dx, y: sy + dy, id: 1 }]); await p.waitForTimeout(2500); const s1 = await pos(); await touch('touchEnd', []);
    const r = { stick_deg: d * 45, metres: +Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(2), blocked_s: +s1.blocked.toFixed(2) }; res.arena.push(r);
    must(r.metres >= 5, 'the stick at ' + r.stick_deg + ' deg carried the figure only ' + r.metres + ' m in 2.5 s'); must(r.blocked_s < 0.2, 'the figure was held back ' + r.blocked_s + ' s at stick ' + r.stick_deg + ' deg');
  }
  await p.context().close();
  // ---- the dressed page: a straight run through every statue and practice mark, eight directions, with the page's own step
  const D = await open('?walk=1');
  res.statues = await D.p.evaluate(() => { const out = []; for (const a of __bm.map.anchors.filter(q => q.kind === 'practice' || q.kind === 'partner'))
    for (let k = 0; k < 8; k++) { const dir = { x: Math.sin(k * Math.PI / 4), z: Math.cos(k * Math.PI / 4) }; __bm.teleport(a.x - dir.x * 1.5, a.z - dir.z * 1.5); const w = __bm.walker; w.blocked = 0; w.speed = 0; const P = w.A.position, x0 = P.x, z0 = P.z;
      for (let i = 0; i < 90; i++) __bm.step(1 / 60, dir, true); out.push({ at: a.id, dir_deg: k * 45, metres: +Math.hypot(P.x - x0, P.z - z0).toFixed(2), blocked_s: +w.blocked.toFixed(2) }); } return out; });
  must(res.statues.every(r => r.metres >= 3.5 && r.blocked_s < 0.05), 'a run through a statue mark was held back: ' + JSON.stringify(res.statues.find(r => r.metres < 3.5 || r.blocked_s >= 0.05)));
  await b.close();
  res.result = fails.length ? 'fail' : 'pass'; res.failures = fails; if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1)); process.exit(fails.length ? 1 : 0);
})();
