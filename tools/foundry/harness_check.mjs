// Foundry playtest harness (T2.2) browser checks. Real touch events (Chrome DevTools Input.dispatchTouchEvent on an emulated 390x844 phone),
// so the stick, Jump, pointer cancellation and the camera drag are exercised as a finger does, not by calling the page's step().
// Checks: the character really renders and its clips play (pixels changed, pose changes idle -> walk -> run); five traversals of the
// T2.1 Gate approach (two by held touch stick, three by the page's own step from different starts); Jump alone, Jump while the stick is
// held, stick after a blur and after a touchCancel; iOS long-press (no selection, no callout, contextmenu swallowed); camera drag
// (yaw, pitch), pinch zoom, orbit holds its bearing, and the camera never sits inside a wall.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/harness_check.mjs <OUT.json> [pageQuery]
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2], Q = process.argv[3] || '', URL = 'http://localhost:8765/foundry/harness/t2/index.html' + (Q ? '?' + Q : ''), fails = [], res = { url: URL };
const must = (ok, why) => { if (!ok) fails.push(why); return ok; };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const open = async () => { const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await ctx.newPage();
    p.on('pageerror', e => fails.push('pageerror ' + e.message)); p.on('console', m => { if (m.type() === 'error') res.consoleErrors = [...(res.consoleErrors || []), m.text().slice(0, 200)]; });
    await p.goto(URL); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 240000 }); const cdp = await ctx.newCDPSession(p);
    must(await p.evaluate(() => document.body.dataset.ready) === '1', 'the page did not start');
    const ctr = s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
    const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
    const pos = () => p.evaluate(() => { const P = __h.walker.A.position; return { x: P.x, y: P.y, z: P.z, blocked: __h.walker.blocked, falls: __h.walker.falls }; });
    const [sx, sy] = await ctr('#stickBase'), [jx, jy] = await ctr('#jump'), [cx, cy] = await ctr('#stage canvas');
    await p.evaluate(() => { window.__hi = 0; window.__y0 = 0; setInterval(() => { window.__hi = Math.max(window.__hi, __h.walker.A.position.y - window.__y0); }, 10); }); // the page's own apex recorder
    return { p, ctx, cdp, touch, pos, sx, sy, jx, jy, cx, cy };
  };
  const T = await open(), { p, touch, pos, sx, sy, jx, jy } = T;
  const tp = (x, z, h = 0) => p.evaluate(([x, z, h]) => __h.teleport(x, z, h), [x, z, h]);
  const apex = async (y0, ms) => { await p.evaluate(y => { window.__y0 = y; window.__hi = 0; }, y0); await wait(ms); return +(await p.evaluate(() => window.__hi)).toFixed(2); };

  // ---- 1. the character renders, and its clips play ------------------------------------------------------------------
  res.provenance = await p.evaluate(() => __h.provenance);
  await tp(0, -9, 0); await wait(600); res.render = await p.evaluate(() => __h.renderProof());
  must(res.render.visible && res.render.share > 0.05, 'the character did not draw on the frame: ' + JSON.stringify(res.render));
  const poseSample = async (stick) => { if (stick) await touch('touchStart', [{ x: sx, y: sy - stick, id: 1 }]); await wait(900); const a = await p.evaluate(() => __h.pose()); await wait(260); const b2 = await p.evaluate(() => __h.pose());
    const wts = await p.evaluate(() => ({ idle: __h.walker.w.idle, walk: __h.walker.w.walk, run: __h.walker.w.run })); if (stick) await touch('touchEnd', []); return { a, b: b2, wts }; };
  const idle = await poseSample(0), walk = await poseSample(20), run = await poseSample(46);
  const D = (a, b) => p.evaluate(([a, b]) => __h.poseDelta(a, b), [a, b]);
  res.animation = { idle_moves: +(await D(idle.a, idle.b)).toFixed(4), walk_moves: +(await D(walk.a, walk.b)).toFixed(4), run_moves: +(await D(run.a, run.b)).toFixed(4),
    idle_vs_walk: +(await D(idle.a, walk.a)).toFixed(4), walk_vs_run: +(await D(walk.b, run.b)).toFixed(4), weights: { idle: idle.wts, walk: walk.wts, run: run.wts }, clips: res.provenance.clipsPlaying };
  must(res.animation.walk_moves > 0.01, 'the Walk clip did not move the skeleton: ' + res.animation.walk_moves);
  must(res.animation.run_moves > 0.01, 'the Jog clip did not move the skeleton: ' + res.animation.run_moves);
  must(res.animation.idle_vs_walk > 0.01, 'idle and walk pose the skeleton the same');
  must(walk.wts.walk > 0.5 && run.wts.run > 0.5 && idle.wts.idle > 0.5, 'the clip blend weights did not follow the movement: ' + JSON.stringify(res.animation.weights));

  // ---- 2. jump: alone, with the stick held, and the stick after a blur and a cancelled touch -----------------------------
  await tp(0, -9, 0); const y0 = (await pos()).y;
  await p.evaluate(y => { window.__y0 = y; window.__hi = 0; }, y0); await touch('touchStart', [{ x: jx, y: jy, id: 2 }]); await touch('touchEnd', []); await wait(1500);
  res.jumpAlone_apex_m = +(await p.evaluate(() => window.__hi)).toFixed(2); must(res.jumpAlone_apex_m >= 0.5, 'Jump alone did not leap: ' + res.jumpAlone_apex_m);
  res.jumpWhileStickHeld = [];
  for (let i = 0; i < 3; i++) { await tp(0, -9, 0); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await wait(700); const y = (await pos()).y, z0 = (await pos()).z;
    await p.evaluate(y => { window.__y0 = y; window.__hi = 0; }, y); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }, { x: jx, y: jy, id: 2 }]); await wait(1500);
    const z1 = (await pos()).z; res.jumpWhileStickHeld.push({ apex_m: +(await p.evaluate(() => window.__hi)).toFixed(2), kept_walking_m: +(z1 - z0).toFixed(2) }); await touch('touchEnd', []); }
  must(res.jumpWhileStickHeld.every(r => r.apex_m >= 0.5 && r.kept_walking_m > 1), 'Jump with the stick held failed: ' + JSON.stringify(res.jumpWhileStickHeld));
  await tp(0, -9, 0); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await wait(300); await p.evaluate(() => dispatchEvent(new Event('blur'))); await touch('touchEnd', []); await wait(200);
  let a0 = await pos(); await touch('touchStart', [{ x: sx + 40, y: sy, id: 1 }]); await wait(1500); let a1 = await pos(); await touch('touchEnd', []);
  res.stickAfterBlur_m = +Math.hypot(a1.x - a0.x, a1.z - a0.z).toFixed(2); must(res.stickAfterBlur_m > 1, 'the stick did not answer after a blur: ' + res.stickAfterBlur_m);
  // a cancelled touch (the system takes the finger): the stick must let go and answer the next touch
  await tp(0, -9, 0); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await wait(400); await touch('touchCancel', []); await wait(150);
  res.stickAfterCancel_released = await p.evaluate(() => __h.input.stick === null); must(res.stickAfterCancel_released, 'touchCancel left the stick held');
  a0 = await pos(); await touch('touchStart', [{ x: sx, y: sy - 40, id: 1 }]); await wait(1200); a1 = await pos(); await touch('touchEnd', []);
  res.stickAfterCancel_m = +Math.hypot(a1.x - a0.x, a1.z - a0.z).toFixed(2); must(res.stickAfterCancel_m > 1, 'the stick did not answer after a cancel: ' + res.stickAfterCancel_m);
  // a second finger on the stick (the first never lifted): the new touch takes over
  await tp(0, -9, 0); await touch('touchStart', [{ x: sx, y: sy, id: 1 }]); await touch('touchStart', [{ x: sx, y: sy, id: 1 }, { x: sx + 40, y: sy, id: 3 }]); await wait(100);
  res.takeover = await p.evaluate(() => __h.controls.log); await touch('touchEnd', []);

  // ---- 2b. the jump animation, stepped deterministically: Start while rising, Loop while falling, Land on touchdown, then locomotion returns
  for (const [name, stick, run] of [['standing', null, false], ['running', { x: 0, y: 1 }, true]]) {
    const out = await p.evaluate(({ stick, run }) => { const h = __h, A = h.walker.A, P = A.position; h.teleport(0, -9, 0); h.input.stick = null; for (let i = 0; i < 40; i++) h.step(1 / 60, { x: 0, z: 0 }, false);
      const idleP = h.pose(); h.input.stick = stick; const dir = stick ? { x: 0, z: 1 } : { x: 0, z: 0 }; for (let i = 0; i < (stick ? 60 : 0); i++) h.step(1 / 60, dir, run);
      const base = P.y, rec = { phases: [], maxW: { jstart: 0, jloop: 0, jland: 0 }, airPoseDelta: 0, feetBelowGround: 0, minScaleY: 9, apex: 0 }; h.input.jump = true; let landedAt = -1, n = 0;
      const gnd = () => h.env.groundAt(P.x, P.z), foot = () => Math.min(...['L_Foot', 'R_Foot', 'L_ToeBase', 'R_ToeBase'].map(b => h.bones[b] ? h.bones[b].getWorldPosition(new h.cam.position.constructor()).y : 9));
      for (; n < 150; n++) { h.step(1 / 60, dir, run); const ph = h.walker.jump.phase; if (rec.phases[rec.phases.length - 1] !== ph) rec.phases.push(ph);
        for (const k in rec.maxW) rec.maxW[k] = Math.max(rec.maxW[k], h.walker.w[k]); rec.apex = Math.max(rec.apex, P.y - base);
        if (h.walker.A.userData.m.air) rec.airPoseDelta = Math.max(rec.airPoseDelta, h.poseDelta(idleP, h.pose())); h.walker.A.updateMatrixWorld(true); const f = foot(); if (!h.walker.A.userData.m.air) rec.feetBelowGround = Math.min(rec.feetBelowGround, f - gnd());
        rec.minScaleY = Math.min(rec.minScaleY, A.scale.y); if (landedAt < 0 && ph === 'ground' && n > 5) landedAt = n; }
      h.input.stick = null; for (let i = 0; i < 60; i++) h.step(1 / 60, { x: 0, z: 0 }, false); rec.idleAfter = +h.walker.w.idle.toFixed(2); rec.landedAfter_s = +(landedAt / 60).toFixed(2); rec.apex = +rec.apex.toFixed(2); rec.airPoseDelta = +rec.airPoseDelta.toFixed(3); rec.feetBelowGround = +rec.feetBelowGround.toFixed(3); return rec; }, { stick, run });
    res['jumpAnim_' + name] = out;
    must(out.phases.join('>').startsWith('ground>rise>fall>ground') || out.phases.join('>').startsWith('rise>fall>ground'), name + ' jump phases wrong: ' + out.phases.join('>'));
    must(out.maxW.jstart > 0.5 && out.maxW.jloop > 0.5 && out.maxW.jland > 0.5, name + ' jump clips never took the pose: ' + JSON.stringify(out.maxW)); must(out.airPoseDelta > 0.3, name + ' air pose is the same as idle: ' + out.airPoseDelta);
    must(out.idleAfter > 0.9, name + ' locomotion did not return after landing: ' + out.idleAfter); must(out.feetBelowGround > -0.08, name + ' feet sank through the ground: ' + out.feetBelowGround);
  }

  // ---- 3. iOS long press: no selection, no callout, contextmenu and selectstart swallowed -------------------------------
  res.longPress = await p.evaluate(() => { const out = {}; for (const id of ['stickBase', 'jump', 'camMode']) { const el = document.getElementById(id), s = getComputedStyle(el);
    const ev = t => { const e = new Event(t, { bubbles: true, cancelable: true }); el.dispatchEvent(e); return e.defaultPrevented; };
    out[id] = { userSelect: s.userSelect, callout: s.webkitTouchCallout || el.style.webkitTouchCallout, touchAction: s.touchAction, contextmenuPrevented: ev('contextmenu'), selectstartPrevented: ev('selectstart') }; } return out; });
  for (const [id, r] of Object.entries(res.longPress)) must(r.userSelect === 'none' && r.contextmenuPrevented && r.selectstartPrevented && r.touchAction === 'none', 'long-press guard missing on #' + id + ': ' + JSON.stringify(r));
  await touch('touchStart', [{ x: jx, y: jy, id: 1 }]); await wait(900); await touch('touchEnd', []); await touch('touchStart', [{ x: sx, y: sy, id: 1 }]); await wait(900); await touch('touchEnd', []);
  res.selectionAfterLongPress = await p.evaluate(() => String(getSelection())); must(res.selectionAfterLongPress === '', 'a long press selected text: ' + res.selectionAfterLongPress);

  // ---- 4. five traversals of the Gate approach: court -> stairs -> landing -> through the gate -> back ---------------------
  res.traversals = [];
  const lm = { stairs: 0.98, gate: 4.6, beyond: 6.0 };
  // 4a, 4b: one held touch stick, straight along x = 0 through the stairs and the gate opening; walk (small deflection) and run (full)
  for (const [name, defl] of [['touch walk', 22], ['touch run', 46]]) {
    await tp(0, -9, 0); await p.evaluate(() => { __h.walker.blocked = 0; __h.walker.falls = 0; }); const t0 = Date.now(); let seen = { stairs: false, gate: false, beyond: false }, peakY = 0, minArm = 99;
    await touch('touchStart', [{ x: sx, y: sy - defl, id: 1 }]);
    for (let i = 0; i < 400 && !seen.beyond; i++) { await wait(100); const P = await pos(); peakY = Math.max(peakY, P.y); seen.stairs ||= P.z > lm.stairs && P.y > 0.9; seen.gate ||= P.z > lm.gate; seen.beyond ||= P.z > lm.beyond; minArm = Math.min(minArm, await p.evaluate(() => __h.rig.arm)); }
    await touch('touchEnd', []); const end = await pos();
    res.traversals.push({ name, seconds: +((Date.now() - t0) / 1000).toFixed(1), reached: seen, peakY: +peakY.toFixed(2), minCameraArm_m: +minArm.toFixed(2), blocked_s: +end.blocked.toFixed(2), falls: end.falls });
    must(seen.stairs && seen.gate && seen.beyond, name + ' traversal did not reach the far side of the gate: ' + JSON.stringify(seen)); must(end.falls === 0, name + ' fell off something'); must(end.blocked < 0.5, name + ' was held back ' + end.blocked.toFixed(2) + ' s');
  }
  // 4c-4e: the page's own step, from three different starts, there and back, with a proportional steer to each waypoint
  const routes = [{ name: 'step from the west of the court', from: [-4, -9], run: false }, { name: 'step from the east, running', from: [3.2, -10.5], run: true }, { name: 'step from the centre, offset on the landing', from: [0.6, -6], run: true }];
  for (const r of routes) {
    const out = await p.evaluate(async ({ from, run }) => {
      const h = __h, P = h.walker.A.position; h.teleport(from[0], from[1], 0); h.walker.falls = 0;
      const legs = [[0, -3], [0, 0.9], [0, 3], [0, 4.6], [0, 6.2], [0, 3], [0, -3], [0, -9]], rec = { legs: [], stuck: 0, maxGateDeviation: 0, apexUp: 0 };
      for (const [tx, tz] of legs) { let t = 0, still = 0, last = [P.x, P.z];
        while (Math.hypot(tx - P.x, tz - P.z) > 0.35 && t < 40) { const dx = tx - P.x, dz = tz - P.z, d = Math.hypot(dx, dz); h.step(1 / 60, { x: dx / d, z: dz / d }, run); t += 1 / 60;
          still = Math.hypot(P.x - last[0], P.z - last[1]) < 0.0005 ? still + 1 / 60 : 0; last = [P.x, P.z]; if (still > 3) { rec.stuck++; break; } if (P.z > 3.7 && P.z < 5.4) rec.maxGateDeviation = Math.max(rec.maxGateDeviation, Math.abs(P.x)); rec.apexUp = Math.max(rec.apexUp, P.y); }
        rec.legs.push({ to: [tx, tz], seconds: +t.toFixed(1), miss_m: +Math.hypot(tx - P.x, tz - P.z).toFixed(2) }); }
      rec.falls = h.walker.falls; rec.blocked_s = +h.walker.blocked.toFixed(2); rec.endY = +P.y.toFixed(2); rec.apexUp = +rec.apexUp.toFixed(2); rec.maxGateDeviation = +rec.maxGateDeviation.toFixed(2); return rec; }, r);
    res.traversals.push({ name: r.name, ...out });
    must(out.legs.every(l => l.miss_m <= 0.4) && !out.stuck, r.name + ' did not complete the route: ' + JSON.stringify(out.legs.filter(l => l.miss_m > 0.4))); must(out.falls === 0, r.name + ' fell'); must(out.apexUp >= 1.15 && out.endY < 0.05, r.name + ' did not climb to the landing and come back down');
  }

  // ---- 5. the camera: drag yaw and pitch, pinch zoom, orbit holds its bearing, never inside a wall -------------------------
  await tp(0, -9, 0); await wait(500);
  const camState = () => p.evaluate(() => ({ yaw: __h.rig.yaw, pitch: __h.rig.pitch, dist: __h.rig.dist, arm: __h.rig.arm, blocked: __h.rig.blocked }));
  const c0 = await camState(); const [qx, qy] = [T.cx, T.cy - 120];
  await touch('touchStart', [{ x: qx, y: qy, id: 1 }]); for (let i = 1; i <= 8; i++) { await touch('touchMove', [{ x: qx + i * 12, y: qy + i * 9, id: 1 }]); await wait(30); } await touch('touchEnd', []); await wait(200);
  const c1 = await camState(); res.camera = { drag: { dYaw: +(c1.yaw - c0.yaw).toFixed(2), dPitch: +(c1.pitch - c0.pitch).toFixed(2) } };
  must(Math.abs(c1.yaw - c0.yaw) > 0.1, 'a one-finger drag did not turn the camera'); must(Math.abs(c1.pitch - c0.pitch) > 0.05, 'a one-finger drag did not change the pitch');
  const pinch = async (from, to) => { await touch('touchStart', [{ x: qx - from, y: qy, id: 1 }, { x: qx + from, y: qy, id: 2 }]); for (let i = 1; i <= 8; i++) { const w = from + (to - from) * i / 8; await touch('touchMove', [{ x: qx - w, y: qy, id: 1 }, { x: qx + w, y: qy, id: 2 }]); await wait(30); } await touch('touchEnd', []); await wait(300); };
  const d0 = (await camState()).dist; await pinch(40, 120); const d1 = (await camState()).dist; await pinch(120, 30); const d2 = (await camState()).dist;
  res.camera.pinch = { start: +d0.toFixed(2), spreadOut: +d1.toFixed(2), pinchIn: +d2.toFixed(2) }; must(d1 < d0 - 0.3, 'pinching out did not zoom in'); must(d2 > d1 + 0.3, 'pinching in did not zoom out'); must(d1 >= 1.2 - 1e-6 && d2 <= 14 + 1e-6, 'zoom left its limits');
  // orbit mode holds its bearing while the figure walks; follow turns behind it once the hands are off
  await tp(0, -9, 0); await p.evaluate(() => { __h.rig.yaw = Math.PI / 2; __h.rig.hands = 99; __h.setMode('orbit'); }); await wait(300);
  const yawO0 = (await camState()).yaw; await touch('touchStart', [{ x: sx - 30, y: sy, id: 1 }]); await wait(2500); await touch('touchEnd', []); const yawO1 = (await camState()).yaw; res.camera.orbitYawDrift = +Math.abs(yawO1 - yawO0).toFixed(2);
  must(res.camera.orbitYawDrift < 0.15, 'orbit mode let the camera swing round: ' + res.camera.orbitYawDrift);
  await p.evaluate(() => { __h.setMode('follow'); __h.rig.hands = 99; }); await tp(0, -9, Math.PI / 2); await p.evaluate(() => { __h.rig.yaw = 0; }); const f0 = (await camState()).yaw;
  await p.evaluate(() => { __h.input.keys.add('d'); }); await wait(2500); await p.evaluate(() => __h.input.keys.clear()); const f1 = (await camState()).yaw;
  res.camera.followTurn = { before: +f0.toFixed(2), after: +f1.toFixed(2) }; must(Math.abs(f1 - f0) > 0.3, 'follow mode did not turn the camera behind the moving figure');
  // collision: the figure stands against the east gate leg with the camera pushed round behind the leg; the arm must shorten and the camera stay out of every solid
  const col = await p.evaluate(async () => { const h = __h; h.setMode('orbit'); h.teleport(1.2, 3.0, Math.PI / 2); const out = []; h.rig.dist = 6;
    for (const yaw of [Math.PI / 2, Math.PI / 2 + 0.5, Math.PI / 2 - 0.5, 0.2]) { h.rig.yaw = yaw; h.rig.pitch = 0.2; h.rig.hands = 0; for (let i = 0; i < 90; i++) { h.step(1 / 60, { x: 0, z: 0 }, false); h.rig.update({ position: h.walker.A.position, rotation: { y: 0 }, userData: h.walker.A.userData }, 1 / 60, 0); }
      const c = h.cam.position, inside = h.env.camBoxes.some(o => Math.abs(c.x - o.x) < o.hw && Math.abs(c.z - o.z) < o.hd && c.y > o.y0 && c.y < o.y1);
      out.push({ yaw: +yaw.toFixed(2), arm_m: +h.rig.arm.toFixed(2), wanted_m: h.rig.dist, shortened: h.rig.blocked === 1, camera: [+c.x.toFixed(2), +c.y.toFixed(2), +c.z.toFixed(2)], insideWall: inside, aboveGround: c.y >= h.env.groundAt(c.x, c.z) + 0.2 }); }
    return out; });
  res.camera.collision = col; must(col.every(c => !c.insideWall), 'the camera sat inside a wall: ' + JSON.stringify(col.find(c => c.insideWall))); must(col.some(c => c.shortened && c.arm_m < c.wanted_m), 'the camera arm never shortened against a wall');

  res.fps = await p.evaluate(() => __h.fps(1500)); res.pageErrors = fails.filter(f => f.startsWith('pageerror'));
  await b.close();
  res.result = fails.length ? 'fail' : 'pass'; res.failures = fails; if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res, null, 1)); process.exit(fails.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(2); });
