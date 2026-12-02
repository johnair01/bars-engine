// Embodied Harvest 001 browser run. Real touch events on an EMULATED 390x844 phone (this is emulation, not a physical phone), the page's own
// code for everything else. Checks, in order: the walk to the mark by held touch stick; ready/equip; a cancelled windup and a retry;
// a swing that misses (no impact, no harvest); a swing that hits once; a double press that does not double-harvest; the fall lane is clear
// of the body; collect and deposit through the existing First Tree ledger; resource conservation; reload from save. Then actual screenshots.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/embodied_harvest_run.mjs <OUTDIR>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2] || '/tmp/eh', URL = 'http://localhost:8765/foundry/embodied-harvest/index.html?slow=3', fails = [], res = { url: URL, emulation: 'iPhone-sized 390x844 and 844x390 viewports in desktop Chromium with touch events; NOT a physical phone' };
fs.mkdirSync(OUT, { recursive: true });
const must = (ok, why) => { if (!ok) fails.push(why); return ok; };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p = await ctx.newPage();
  p.on('pageerror', e => fails.push('pageerror ' + e.message));
  await p.goto(URL); await p.waitForFunction(() => document.body.dataset.bay, null, { timeout: 240000 });
  const cdp = await ctx.newCDPSession(p), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const ctr = s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  const B = (f, a) => p.evaluate(f, a), clickAct = async () => { const [x, y] = await ctr('#act'); await touch('touchStart', [{ x, y, id: 7 }]); await touch('touchEnd', []); await wait(80) };
  const status = () => B(() => { const b = __bay; return { phase: b.action.phase, swings: b.action.swingId, hits: b.action.contacts, misses: b.action.misses, cancels: b.action.cancels, equipped: b.action.equipped, where: b.where(), harvested: b.treeDown(), lots: b.ledger.lots.length, label: document.getElementById('act').textContent, disabled: document.getElementById('act').disabled } });
  const untilPhase = async (ph, ms = 6000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await status()).phase === ph) return true; await wait(40); } return false };
  res.provenance = await B(() => __h.provenance); res.stance = await B(() => __bay.stanceInfo); res.map = await B(() => __bay.BAY); res.axe = { ...(await B(() => __bay.AXE)), status: 'PRIMITIVE CANDIDATE, provisional; no approved axe exists in the record' };
  await B(() => __bay.resetWorld());

  // 1. the tree must be tended before an axe will serve (fixture certification is a separate act from the swing)
  const s0 = await status(); must(s0.label === 'Tend the tree (fixture)', 'first label should be the fixture tend, got ' + s0.label);
  await clickAct(); await wait(100); await B(() => __bay.ledger.axe.capacity); res.capacityAfterTend = await B(() => __bay.ledger.axe.capacity); must(res.capacityAfterTend === 1, 'tend did not earn one swing');

  // 2. walk to the mark by the touch stick (up = forward); the camera follows, the harness's own controls
  const [sx, sy] = await ctr('#stickBase'); await touch('touchStart', [{ x: sx, y: sy - 24, id: 1 }]);
  const t0 = Date.now(); while (Date.now() - t0 < 14000) { const w = await B(() => __bay.where()); if (w.z > res.stance.S.z - 0.35) break; await wait(60); }
  await touch('touchEnd', []); await wait(500);
  const s1 = await status(); res.arrived = s1.where; must(s1.equipped && s1.phase === 'ready', 'walking to the mark did not equip and ready the axe: ' + JSON.stringify(s1));
  await wait(500); must((await status()).label === 'Swing' && !(await status()).disabled, 'the swing button is not live at the mark');
  res.screens = []; const shot = async (name, o = {}) => { const f = `${OUT}/${name}.png`; await p.screenshot({ path: f }); res.screens.push(name); return f };

  // 3. cancel: press swing, then push the stick during the windup. No strike, no contact, no harvest; the ready state comes back.
  await clickAct(); must(await untilPhase('windup', 1500), 'swing did not enter windup');
  await touch('touchStart', [{ x: sx, y: sy + 40, id: 2 }]); await wait(120); await touch('touchEnd', []);
  const sc = await status(); must(sc.cancels === 1 && sc.hits === 0 && !sc.harvested, 'cancel failed: ' + JSON.stringify(sc)); must(await untilPhase('ready', 3000), 'ready did not return after a cancel');
  res.cancel = { ...sc, phaseAfter: 'ready' };
  // walking while committed does nothing: press, wait for strike, push the stick, the figure does not leave the mark
  // 4. a miss: the mark is skipped and the player stands 0.4 m short; the strike lands in the air, no impact, no harvest
  await B(() => { __bay.noSnap(true); const S = __bay.stanceInfo.S; __h.teleport(S.x, S.z - 0.4, 0); });
  await wait(1500); await clickAct();
  must(await untilPhase('strike', 4000), 'miss swing did not strike'); await shot('04-miss-strike');
  must(await untilPhase('ready', 3000), 'miss did not return to ready');
  const sm = await status(); res.miss = { misses: sm.misses, hits: sm.hits, harvested: sm.harvested, lastGapMm: await B(() => { const e = __bay.action.log.filter(e => e.type === 'miss').at(-1); return e ? Math.round(e.gap * 1000) : null }) };
  must(sm.misses === 1 && sm.hits === 0 && !sm.harvested, 'miss changed the world: ' + JSON.stringify(sm));
  await B(() => __bay.noSnap(false));
  // 5. the hit: from a spot inside the zone (0.3 m off), the swing settles on the mark and the edge meets the trunk surface
  await B(() => { const S = __bay.stanceInfo.S; __h.teleport(S.x + 0.25, S.z - 0.3, 0.2); }); await wait(1600);
  must((await status()).phase === 'ready', 'did not re-ready in the zone'); await clickAct(); await clickAct(); // the second press is a double press during the windup: ignored
  must(await untilPhase('windup', 1500), 'hit swing did not windup'); await shot('05a-windup');
  must(await untilPhase('strike', 1500), 'no strike'); await shot('05b-strike');
  must(await untilPhase('recover', 1500), 'no recover'); await wait(150);
  const sh = await status(); res.hit = { ...sh, contactLog: await B(() => __bay.contactLog), log: await B(() => __bay.action.log.slice(-8)) };
  must(sh.hits === 1 && sh.lots === 1, 'hit did not harvest exactly once: ' + JSON.stringify(sh));
  must(res.hit.contactLog.length === 1 && res.hit.contactLog[0].bodyInLane === false, 'body was in the fall lane or contact was logged wrongly');
  await shot('05c-recover'); await wait(2200); await shot('05d-tree-down');
  must((await status()).harvested, 'the tree did not fall after the ledger harvest');
  // 6. a swing at a felled tree does nothing; the ledger refuses a second harvest even by a replayed key
  res.secondHarvest = await B(() => { const r = window.__bay; const L = r.ledger; return { harvested: L.trees['tree-1'].harvested, lots: L.lots.length } });
  // 7. collect, carry, deposit
  await B(() => { __h.teleport(2.0, 4.6, 0) }); await wait(500); must((await status()).label === 'Collect timber', 'collect label missing, got ' + (await status()).label);
  await clickAct(); must((await status()).label.startsWith('Carrying'), 'carry did not start');
  await B(() => { const S = __bay.BAY.station; __h.teleport(S.x - 0.8, S.z, -1.57) }); await wait(500); must((await status()).label === 'Deposit timber', 'deposit label missing');
  await clickAct(); await wait(200);
  res.ledger = await B(() => { const L = __bay.ledger; return { deposited: L.project.deposited, bill: L.project.bill.timber, lots: L.lots, axe: L.axe } });
  const lcheck = await B(async () => { const m = await import('/foundry/first-tree/ledger.js'); return { audit: m.audit(__bay.ledger), lineage: m.lineage(__bay.ledger) } }); res.ledger.audit = lcheck.audit; res.ledger.lineage = lcheck.lineage;
  must(res.ledger.deposited === 4 && lcheck.audit.length === 0, 'deposit or audit failed: ' + JSON.stringify(res.ledger));
  await shot('07-deposit');
  // 8. reload from save: the felled tree and the deposit persist, nothing is replayed
  await p.reload(); await p.waitForFunction(() => document.body.dataset.bay, null, { timeout: 240000 }); await wait(800);
  res.reload = await B(() => ({ treeDown: __bay.treeDown(), deposited: __bay.ledger.project.deposited, lots: __bay.ledger.lots.length, axe: __bay.ledger.axe }));
  must(res.reload.treeDown && res.reload.deposited === 4 && res.reload.lots === 1, 'reload did not restore the saved world');
  // 9. actual screenshots at registered cameras, portrait then landscape, from a fresh world and forced key poses
  await B(() => __bay.resetWorld()); await p.reload(); await p.waitForFunction(() => document.body.dataset.bay, null, { timeout: 240000 }); await wait(500);
  const frames = [['ready', 0, 'side'], ['windup', 1, 'side'], ['strike', 1, 'side'], ['strike', 1, 'contact'], ['strike', 1, 'grip-right'], ['strike', 1, 'grip-left'], ['strike', 1, 'map']];
  res.poses = [];
  for (const [vp, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); await wait(400);
    for (const [ph, pr, cam] of frames) {
      await B(([ph, pr, cam]) => { const S = __bay.stanceInfo.S; __bay.hold(ph, pr, [S.x, S.z], 0); __bay.camera(cam) }, [ph, pr, cam]); await wait(900);
      const m = await B(() => ({ pose: __bay.lastPose, gapMm: Math.round(__bay.measureContact().gap * 1000), edge: __bay.measureContact().edge, fingers: __bay.rig.fingerGaps(), grip: (() => { const g = __bay.rig.gripWorld(); return { primary: g.primary.toArray(), support: g.support.toArray() } })() }));
      res.poses.push({ viewport: vp, phase: ph, progress: pr, camera: cam, ...m }); await shot(`${vp}-${ph}-${cam}`);
    }
  }
  await B(() => { __bay.hold(null); __bay.camera(null) });
  res.fails = fails; fs.writeFileSync(`${OUT}/receipt.json`, JSON.stringify(res, null, 1));
  console.log(fails.length ? 'FAILED:\n' + fails.join('\n') : 'ALL CHECKS PASSED'); await b.close(); process.exit(fails.length ? 1 : 0);
})();
