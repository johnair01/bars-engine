// The First Hearth walk: plays the whole proof on a phone viewport (390x844) with the page's own controls, then writes the report and the renders.
// Assembly (a refusal, then the drag), Manifestation (the hall rises), a walk in on the real step(), a walk into every wall, the lantern, Inscription,
// a reload, Inheritance (a refused copy, then a changed plan) and a walk into the second hall; then the pictures.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/first_hearth_walk.mjs <OUT>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2] || 'public/foundry/first-hearth/renders', URL0 = 'http://localhost:8765/foundry/first-hearth/index.html';
fs.mkdirSync(OUT, { recursive: true });
const rep = { steps: [], checks: {}, errors: [] }; const ok = (name, pass, detail) => { rep.checks[name] = { pass: !!pass, ...(detail !== undefined ? { detail } : {}) }; console.log((pass ? 'PASS ' : 'FAIL ') + name, detail !== undefined ? JSON.stringify(detail) : ''); };
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const p = await ctx.newPage(); p.on('pageerror', e => { rep.errors.push(e.message); console.log('pageerror', e.message); });
  const shot = async n => { await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/${n}.png` }); rep.steps.push(n); };
  const ready = async url => { await p.goto(url); await p.waitForFunction(() => document.body.dataset.ready, null, { timeout: 180000 }); };
  const line = () => p.evaluate(() => document.getElementById('line').textContent);
  await ready(URL0 + '?reset=1');
  // ---- Assembly: a refusal first, then the drag
  await p.screenshot({ path: `${OUT}/01-hand.png` }); rep.steps.push('01-hand');
  await p.tap('[data-wish="bar:fixture:inspiration-call-sister"]'); await p.tap('#plan');
  const refusal = await line(); ok('assembly refuses a wish that asks for an act', /stays in your hand/.test(refusal) && !(await p.evaluate(() => __fh.state.quest)), refusal); await shot('02-refusal');
  const w = await p.locator('[data-wish="bar:fixture:inspiration-read-reflect"]').boundingBox(), pl = await p.locator('#plan').boundingBox();
  await p.mouse.move(w.x + w.width / 2, w.y + w.height / 2); await p.mouse.down(); await p.mouse.move(w.x + w.width / 2, w.y - 30, { steps: 4 }); await p.mouse.move(pl.x + pl.width / 2, pl.y + pl.height / 2, { steps: 8 });
  await p.screenshot({ path: `${OUT}/03-drag.png` }); rep.steps.push('03-drag'); await p.mouse.up();
  const q = await p.evaluate(() => __fh.state.quest); ok('dragging the wish onto the plan makes the quest', q && q.starts.door === 'e' && q.parentIds.length === 2, q && q.starts);
  await shot('04-quest');
  // ---- Manifestation: the hall rises in stages
  // the five-move card: Wake Up (water), Open Up (the ghost door, tapped), Clean Up (first option), Grow Up ("Me and one other"), Show Up (door east), Raise
  const card = async () => (await p.evaluate(() => document.getElementById('tray').innerText)).split('\n')[0];
  ok('the card opens on Wake Up with nothing pre-lit', /Wake Up/.test(await card()) && (await p.locator('.stone.ghost, .stone[aria-pressed=true]').count()) === 0); await shot('04a-wake-up');
  await p.tap('.stone[data-a="water"]'); ok('Wake Up water moves to Open Up', /Open Up/.test(await card()), await card()); await shot('04b-open-up');
  ok('Open Up shows one ghost, a suggestion the player still taps', (await p.locator('[data-move="openUp"].ghost').count()) === 1);
  await p.tap('[data-move="openUp"].ghost'); ok('Clean Up offers the channel\'s three canonical moves by name', /Clean Up/.test(await card()) && (await p.locator('[data-move="cleanUp"]').count()) === 3 && !/Transcend|Generative|Control/.test(await p.evaluate(() => document.getElementById('tray').innerText)), await p.evaluate(() => document.getElementById('tray').innerText)); await shot('04c-clean-up');
  await p.locator('[data-move="cleanUp"]').first().tap(); await shot('04d-grow-up');
  await p.locator('[data-move="growUp"]', { hasText: 'one other' }).tap(); ok('Grow Up leads to Show Up', /Show Up/.test(await card())); await shot('04e-show-up');
  const mid = await p.evaluate(() => __fh.walkedKind ? 0 : (document.querySelector('.kind') || {}).textContent); ok('the card names the kind of hall so far', /lacquer/.test(mid || ''), mid);
  await p.tap('#raise'); await p.waitForTimeout(1500); await p.screenshot({ path: `${OUT}/05-rising-frame.png` }); rep.steps.push('05-rising-frame');
  await p.waitForFunction(() => !__fh.state.raising, null, { timeout: 30000 });
  let st = await p.evaluate(() => { const s = __fh.store(); return { n: Object.keys(s.creations).length, c: Object.values(s.creations)[0] }; });
  ok('one creation raised on plot a', st.n === 1 && st.c.plotId === 'plot-a' && st.c.params.size === 'middle' && st.c.params.door === 'e' && st.c.params.element === 'water' && st.c.sources.moveIds.length === 5, st.c.params);
  const firstId = st.c.id, firstJson = JSON.stringify(st.c);
  await p.evaluate(() => __fh.setMode('walk')); await p.evaluate(() => __fh.render()); await shot('06-standing-walkmode');
  // ---- the stick is wired: a real pointer on the stick moves the walker
  const sb = await p.locator('#stickBase').boundingBox(), p0 = await p.evaluate(() => __fh.walker.A.position.toArray());
  await p.evaluate(([x, y]) => { const e = document.getElementById('stickBase'); const f = t => e.dispatchEvent(new PointerEvent(t, { pointerId: 7, clientX: x, clientY: y, bubbles: true })); f('pointerdown'); }, [sb.x + sb.width / 2, sb.y + 5]);
  await p.waitForTimeout(2500); const p1 = await p.evaluate(() => __fh.walker.A.position.toArray());
  await p.evaluate(() => { document.getElementById('stickBase').dispatchEvent(new PointerEvent('pointerup', { pointerId: 7, bubbles: true })); });
  ok('the stick walks the figure', Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) > 0.2, { from: p0.map(v => +v.toFixed(2)), to: p1.map(v => +v.toFixed(2)) });
  // ---- walk in on the real step(): the button, round to the door, up the stair, onto the floor
  await p.evaluate(() => __fh.teleport(0, 10.5, Math.PI)); await p.waitForTimeout(300);
  const t0 = Date.now(); await p.tap('#walkin'); await p.waitForTimeout(3500); await p.screenshot({ path: `${OUT}/07-walking-in.png` }); rep.steps.push('07-walking-in');
  await p.waitForFunction(() => !__fh.state.walking, null, { timeout: 170000 });
  const inside = await p.evaluate(() => { const h = __fh.insideOf(); const P = __fh.walker.A.position; return { inside: !!h, y: +P.y.toFixed(3), pos: [P.x, P.z].map(v => +v.toFixed(2)), entered: Object.values(__fh.store().creations)[0].evidence.enteredAt != null }; });
  ok('walking in through the door puts the figure on the floor inside, and records it', inside.inside && inside.entered && Math.abs(inside.y - 0.72) < 0.02, { ...inside, wallSeconds: Math.round((Date.now() - t0) / 1000) });
  await shot('08-inside');
  // ---- walk into every wall: from the middle of the floor, out along each local axis for 4 seconds
  const bumps = await p.evaluate(async () => {
    const f = __fh, h = f.halls.values().next().value, F = h.P.F, L = h.L, out = [];
    for (const [name, dx, dz] of [['back wall', 0, -1], ['left wall', -1, 0], ['right wall', 1, 0], ['front (the open bays)', 0, 1]]) {
      const [x, z] = F.toWorld(0, L.size.d / 4); f.teleport(x, z, 0);
      const dir = { x: F.toWorld(dx, dz)[0] - F.toWorld(0, 0)[0], z: F.toWorld(dx, dz)[1] - F.toWorld(0, 0)[1] };
      for (let i = 0; i < 360; i++) f.step(1 / 60, dir, false);
      const P = f.walker.A.position, [lx, lz] = F.toLocal(P.x, P.z);
      out.push({ name, local: [+lx.toFixed(2), +lz.toFixed(2)], y: +P.y.toFixed(2), insideBounds: lx >= -L.size.w / 2 && lx <= L.size.w / 2 && lz >= -L.size.d / 2 && lz <= L.size.d / 2, blockedSeconds: +f.walker.blocked.toFixed(1) });
    }
    return out;
  });
  ok('the back and side walls stop the figure; the open bays let it out', bumps.slice(0, 3).every(r => r.insideBounds) && !bumps[3].insideBounds, bumps);
  // ---- from outside: walk at each side of the hall from 5 m; only the door side gets in
  const sides = await p.evaluate(async () => {
    const f = __fh, h = f.halls.values().next().value, F = h.P.F, out = [];
    for (const [name, lx, lz] of [['behind', 0, -7], ['left', -7, 0], ['right', 7, 0], ['door side', 0, 7]]) {
      const [x, z] = F.toWorld(lx, lz); f.teleport(x, z, 0); const [cx, cz] = F.toWorld(0, 0);
      for (let i = 0; i < 600; i++) { const P = f.walker.A.position; f.step(1 / 60, { x: cx - P.x, z: cz - P.z }, false); }
      out.push({ name, inside: !!f.insideOf(), y: +f.walker.A.position.y.toFixed(2) });
    }
    return out;
  });
  ok('walking at the walls from outside never gets in except by the door', sides.slice(0, 3).every(s => !s.inside) && sides[3].inside, sides);
  // ---- the lantern, Inscription
  await p.evaluate(() => __fh.walkInTo(__fh.creations()[0].id, 'centre', { sync: true })); await p.evaluate(() => __fh.render());
  await p.tap('#hang'); const hung = await p.evaluate(() => Object.values(__fh.store().creations)[0].placed); ok('the earned lantern hangs from the beam hook', hung['beam-hook'] && hung['beam-hook'].item === 'lantern', hung); await shot('09-lantern');
  await p.tap('#write'); const ins = await p.evaluate(() => { const s = __fh.store(), c = Object.values(s.creations)[0]; return { id: c.inscribedRecipeId, recipe: s.bars[c.inscribedRecipeId] }; });
  ok('writing down makes a recipe BAR with the constructor, its version, the values and the evidence, and not the wish’s words', ins.recipe && ins.recipe.constructor.id === 'hall' && ins.recipe.constructor.version === 2 && !('element' in ins.recipe.defaults) && !('heart' in ins.recipe.defaults) && ins.recipe.used.size === 'middle' && ins.recipe.evidence.creationId === firstId && !JSON.stringify(ins.recipe).includes('read and reflect'), ins.recipe);
  await shot('10-written');
  // ---- run, jump and zoom while walking between the halls (Wendell's note on first-hearth-look-2): the same buttons a phone has
  await p.evaluate(() => { __fh.teleport(0, 10.5, Math.PI); __fh.setMode('walk'); });  await p.waitForTimeout(600);
  const mv = await p.evaluate(async () => {
    const f = __fh, P = f.walker.A.position, run = (running, n = 120) => { const x0 = P.x, z0 = P.z; for (let i = 0; i < n; i++) f.step(1 / 60, { x: 0, z: -1 }, running); return Math.hypot(P.x - x0, P.z - z0); };
    f.teleport(8, 14, 0); const walked = run(false); f.teleport(8, 14, 0); const ran = run(true);
    f.teleport(8, 14, 0); const y0 = P.y; let apex = y0; f.input.jump = true; for (let i = 0; i < 60; i++) { f.step(1 / 60, { x: 0, z: 0 }, false); apex = Math.max(apex, P.y); } const landed = P.y;
    return { walked: +walked.toFixed(2), ran: +ran.toFixed(2), apex: +(apex - y0).toFixed(2), landedBack: Math.abs(landed - y0) < 0.01 };
  });
  ok('Run covers more ground than walking, and Jump rises and lands', mv.ran > mv.walked * 2 && mv.apex > 0.5 && mv.landedBack, mv);
  const d0 = await p.evaluate(() => __fh.rig.dist);
  await p.tap('#zoomOut'); const d1 = await p.evaluate(() => __fh.rig.dist); await p.tap('#zoomIn'); await p.tap('#zoomIn'); const d2 = await p.evaluate(() => __fh.rig.dist);
  ok('the zoom buttons move the follow camera out and in', d1 > d0 && d2 < d1, { d0, d1, d2 });
  await p.tap('#runBtn'); const pressed = await p.evaluate(() => ({ run: !!__fh.input.run, run2: __fh.input.run })); await p.tap('#runBtn'); const off = await p.evaluate(() => !!__fh.input.run);
  ok('the Run button toggles running on and off', pressed.run && !off, { pressed, off });
  const hop = await p.evaluate(async () => { const P = __fh.walker.A.position, y0 = P.y; document.getElementById('jumpBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); let top = y0; for (let i = 0; i < 40; i++) { await new Promise(r => setTimeout(r, 25)); top = Math.max(top, P.y); } return +(top - y0).toFixed(2); });
  ok('the Jump button lifts the walking figure', hop > 0.3, { rise: hop });
  await shot('09b-run-jump-zoom');
  // ---- reload: the hall stands from the store
  await ready(URL0); await p.waitForTimeout(800);
  const re = await p.evaluate(() => { const s = __fh.store(); return { halls: __fh.halls.size, ids: Object.keys(s.creations), lantern: [...__fh.halls.values()].every(h => !!h.lantern), plan: Object.values(s.creations)[0].inscribedRecipeId }; });
  ok('after a reload the hall, its lantern and its written plan are still there', re.halls === 1 && re.ids[0] === firstId && re.lantern && !!re.plan, re);
  await p.screenshot({ path: `${OUT}/11-reloaded.png` }); rep.steps.push('11-reloaded');
  // ---- Inheritance: the same values are refused, a changed plan raises on the second plot
  await p.evaluate(() => { __fh.walkInTo(__fh.creations()[0].id, 'centre', { sync: true }); }); await p.waitForTimeout(3000);
  await p.evaluate(() => __fh.render()); await p.tap('#again'); await shot('12-second-tray');
  ok('the second plot asks Wake Up again, nothing copied forward', /Wake Up/.test(await card()) && (await p.locator('.stone[aria-pressed=true]').count()) === 0, await card());
  // Rest here keeps the stage reached; a reload stands it again; Go on building returns to the card
  await p.tap('.stone[data-a="water"]'); await p.tap('#rest');
  const rested = await p.evaluate(() => { const r = Object.values(__fh.store().rests || {}); return { n: r.length, moveIds: r[0] && r[0].moveIds.length, plot: r[0] && r[0].plotId }; });
  ok('Rest here keeps the stage reached (one move) on the plot', rested.n === 1 && rested.moveIds === 1 && rested.plot === 'plot-b', rested); await shot('12b-rested');
  await ready(URL0); await p.waitForTimeout(600);
  ok('after a reload the resting plot stands and offers Go on building', (await p.locator('#goon').count()) === 1 && await p.evaluate(() => Object.keys(__fh.store().rests || {}).length === 1)); await shot('12c-rest-reloaded');
  await p.evaluate(() => __fh.lookAtPlot(__fh.PLOTS[1])); await p.tap('#goon'); ok('Go on building returns to the next card', /Open Up/.test(await card()), await card());
  // the same answers as the plan: refused. one answer changed: raised
  await p.tap('[data-move="openUp"].ghost'); await p.locator('[data-move="cleanUp"]').first().tap(); await p.locator('[data-move="growUp"]', { hasText: 'one other' }).tap();
  await p.evaluate(() => { __fh.state.turn = 'e'; }); await p.evaluate(() => __fh.render());
  await p.tap('#raise'); const same = await line(); ok('raising a hall of the plan\'s own values is refused', /wrote down|Change one answer/.test(same) && Object.keys(await p.evaluate(() => __fh.store().creations)).length === 1, same);
  await p.tap('#back'); await p.locator('[data-move="growUp"]', { hasText: 'gathering' }).tap(); await p.tap('#turn'); await shot('13-second-changed');
  await p.tap('#raise'); await p.waitForFunction(() => !__fh.state.raising, null, { timeout: 30000 });
  const two = await p.evaluate(() => { const s = __fh.store(), cs = __fh.creations(); return { n: cs.length, second: cs[1], first: cs[0], recipe: s.bars[cs[1].sources.recipeId] }; });
  ok('a second building stands on the second plot from the written plan', two.n === 2 && two.second.plotId === 'plot-b' && two.second.sources.recipeId === two.first.inscribedRecipeId && two.second.constructor.id === 'hall' && two.second.constructor.version === 2, { params: two.second.params, constructor: two.second.constructor, recipeId: two.second.sources.recipeId, parentRecipeId: two.recipe.parentRecipeId });
  ok('the second building varies the parameters', JSON.stringify(two.second.params) !== JSON.stringify(two.first.params), { first: two.first.params, second: two.second.params });
  ok('the original farmhouse is unchanged', JSON.stringify(Object.assign({}, two.first, { inscribedRecipeId: null })) === JSON.stringify(Object.assign({}, JSON.parse(firstJson), { inscribedRecipeId: null, placed: two.first.placed, evidence: two.first.evidence })), { hashBefore: firstJson.length, plots: two.first.plotId });
  await shot('14-second-raised');
  const walk2 = await p.evaluate(async () => { const r = await __fh.walkInTo(__fh.creations()[1].id, 'centre', { sync: true }); const h = __fh.insideOf(); return { r, inside: h && h.id === __fh.creations()[1].id, y: +__fh.walker.A.position.y.toFixed(3) }; });
  ok('the figure walks into the second hall', walk2.inside && !walk2.r.stuck, walk2); await shot('15-second-inside');
  rep.fpsWalk = await p.evaluate(() => __fh.fps(3000)); rep.coinEvents = await p.evaluate(() => __fh.H.coinEvents(__fh.store()).length); ok('no coin event was written', rep.coinEvents === 0);
  // ---- the renders: clean frames from fixed cameras
  await ready(URL0 + '?clean=1');
  const frame = async (n, pos, tgt, fov = 50, mode = 'view') => { await p.evaluate(([pos, tgt, fov]) => { __fh.setMode('view'); __fh.cam.fov = fov; __fh.cam.updateProjectionMatrix(); __fh.cam.position.set(...pos); __fh.orbit.target.set(...tgt); __fh.cam.lookAt(...tgt); __fh.orbit.update(); }, [pos, tgt, fov]); await p.waitForTimeout(500); await p.screenshot({ path: `${OUT}/${n}.png` }); rep.steps.push(n); };
  await frame('r1-both-halls', [8, 22, 38], [8, 1.5, -1], 50);
  await frame('r2-first-hall-door', [10.5, 2.4, 3.5], [0, 2, 0], 52);
  await frame('r3-second-hall-door', [16, 2.6, -2 - 12], [16, 2.2, -2], 52);
  await p.evaluate(() => __fh.walkInTo(__fh.creations()[0].id, 'centre', { sync: true })); await p.evaluate(() => { __fh.setMode('walk'); }); await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}/r4-inside-first.png` }); rep.steps.push('r4-inside-first');
  fs.writeFileSync(`${OUT}/walk-report.json`, JSON.stringify(rep, null, 1));
  console.log(JSON.stringify({ pass: Object.values(rep.checks).filter(c => c.pass).length + '/' + Object.keys(rep.checks).length, fps: rep.fpsWalk, errors: rep.errors }, null, 1));
  await b.close();
})();
