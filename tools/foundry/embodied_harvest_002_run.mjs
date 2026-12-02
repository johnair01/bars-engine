// Embodied Harvest 002 browser run (record embodied-harvest-002-horizontal-progressive). Real touch events on an EMULATED phone
// (390x844 and 844x390 in desktop Chromium; this is emulation, not a physical phone); everything else is the page's own code.
// The swing clock can be frozen and stepped (__bay.freeze / advance) so each impact frame is the real reducer, ledger and pose at a
// known instant: the pictures are frames of the running page, not generated images.
// Serve public/ first: (cd public && python3 -m http.server 8765). Run: node tools/foundry/embodied_harvest_002_run.mjs <OUTDIR>
import { createRequire } from 'module'; const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'fs';
const OUT = process.argv[2] || '/tmp/eh2', BASE = process.env.EH2_URL || 'http://localhost:8765/foundry/embodied-harvest-002/index.html', fails = [], res = { url: BASE, emulation: 'iPhone-sized 390x844 and 844x390 viewports in desktop Chromium with touch events; NOT a physical phone' };
fs.mkdirSync(OUT, { recursive: true });
const must = (ok, why) => { if (!ok) fails.push(why); return ok; };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true }), p = await ctx.newPage();
  p.on('pageerror', e => fails.push('pageerror ' + e.message));
  const boot = async () => { await p.waitForFunction(() => document.body.dataset.bay, null, { timeout: 240000 }); await wait(400) };
  await p.goto(BASE); await boot();
  const cdp = await ctx.newCDPSession(p), touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const ctr = s => p.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }, s);
  const B = (f, a) => p.evaluate(f, a), tapAct = async () => { const [x, y] = await ctr('#act'); await touch('touchStart', [{ x, y, id: 7 }]); await touch('touchEnd', []); await wait(80) };
  const status = () => B(() => { const b = __bay, t = b.ledger.trees['tree-1']; return { phase: b.action.phase, outcome: b.action.outcome, swings: b.action.swingId, contacts: b.action.contacts, misses: b.action.misses, cancels: b.action.cancels, equipped: b.action.equipped, hits: t.hits, felled: t.harvested, stock: t.stock, lots: b.ledger.lots.length, axe: b.ledger.axe, upper: b.upperAngle(), notch: b.notchScale(), lotVisible: b.lotVisible(), effects: b.effects.length, label: document.getElementById('act').textContent, disabled: document.getElementById('act').disabled } });
  const untilPhase = async (ph, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if ((await status()).phase === ph) return true; await wait(30); } return false };
  const settle = async () => { const t0 = Date.now(); while (Date.now() - t0 < 5000) { if ((await B(() => __bay.pending)) === 0) return; await wait(20) } };
  const advance = async sec => { await B(s => __bay.advance(s), sec); await settle(); await wait(60) };
  res.screens = []; const shot = async name => { await wait(120); const f = `${OUT}/${name}.png`; await p.screenshot({ path: f }); res.screens.push(name); return f };
  res.provenance = await B(() => __h.provenance.character); res.stance = await B(() => __bay.stanceInfo); res.keys = await B(() => __bay.HKEYS); res.fixture = await B(() => __bay.FIX);
  await B(() => __bay.resetWorld());

  // 1. tend: one earned entitlement for this tree
  must((await status()).label === 'Tend the tree (fixture)', 'first label is not the fixture tend'); await tapAct(); await wait(100)
  must((await status()).axe.capacity === 1, 'tend did not earn the axe work')
  // 2. walk to the mark by the touch stick (portrait phone emulation)
  const [sx, sy] = await ctr('#stickBase'); await touch('touchStart', [{ x: sx, y: sy - 24, id: 1 }])
  { const t0 = Date.now(); while (Date.now() - t0 < 16000) { const w = await B(() => __bay.where()); if (w.z > res.stance.S.z - 0.3 && Math.abs(w.x - res.stance.S.x) < 0.45) break; await wait(50) } }
  await touch('touchEnd', []); await wait(900)
  const s1 = await status(); res.arrived = await B(() => __bay.where()); must(s1.equipped && s1.phase === 'ready' && s1.label === 'Swing', 'walking to the mark did not ready the axe: ' + JSON.stringify(s1))
  await shot('00-portrait-gameplay-ready')

  // 3. cancel during the windup (frozen clock, real touch stick): no strike, no hit
  await B(() => __bay.freeze(true)); await tapAct(); await advance(0.2); must((await status()).phase === 'windup', 'no windup')
  await touch('touchStart', [{ x: sx, y: sy + 40, id: 2 }]); await wait(150); await touch('touchEnd', [])
  { const s = await status(); must(s.cancels === 1 && s.hits === 0 && s.effects === 0, 'cancel failed ' + JSON.stringify(s)) }
  await advance(0.7); must((await status()).phase === 'ready', 'ready did not return after cancel')

  // 4. a miss from 0.4 m short: the edge sweeps through air, no damage, no shake, no notch, no effect; a distinct miss recovery
  await B(() => { __bay.noSnap(true); const S = __bay.stanceInfo.S; __h.teleport(S.x, S.z - 0.4, 0) }); await wait(600); await advance(0.4)
  await tapAct(); await advance(0.45 + 0.2 + 0.01); { const s = await status(); res.miss = { ...s, gapMm: await B(() => Math.round(__bay.action.log.filter(e => e.type === 'miss').at(-1)?.gap * 1000)) }; must(s.phase === 'miss' && s.outcome === 'miss' && s.hits === 0 && s.effects === 0 && s.notch === 0, 'miss changed the tree ' + JSON.stringify(s)) }
  await B(() => __bay.camera('side')); await advance(0.1); await shot('04-miss-sweep-through-air'); await B(() => __bay.camera(null))
  await advance(0.9); must((await status()).phase === 'ready' && (await status()).effects === 0, 'miss did not recover cleanly')
  await B(() => { __bay.noSnap(false); const S = __bay.stanceInfo.S; __h.teleport(S.x, S.z, 0) }); await advance(0.5)

  // 5. hit 1, frame by frame: windup, strike, the instant of contact (edge on the bark), impact hold, rebound, recover. Gap measured every frame.
  const frameRun = async (tag, cams, final) => {
    const rows = []; await tapAct(); res[tag + 'ButtonDuringSwing'] = await B(() => document.getElementById('act').disabled); await B(() => __bay.press()) // the button is disabled mid-swing; a direct second press is the double press, ignored
    const marks = { 'windup': 0.3, 'strike-mid': 0.45 + 0.1, 'contact': 0.45 + 0.2 + 0.001, 'impact': 0.45 + 0.2 + 0.04, 'rebound': 0.45 + 0.2 + 0.07 + 0.1, 'rebound-end': 0.45 + 0.2 + 0.07 + 0.19, 'recover': 0.45 + 0.2 + 0.07 + 0.2 + 0.25 }
    const fmarks = { 'windup': 0.3, 'strike-mid': 0.55, 'contact': 0.651, 'break-follow': 0.65 + 0.12, 'follow-end': 0.65 + 0.38, 'falling': 0.65 + 0.9, 'down': 0.65 + 2.0 }
    const M = final ? fmarks : marks; let t = 0
    const step = 1 / 60
    for (const [name, at] of Object.entries(M)) {
      while (t + step < at) { await B(s => __bay.advance(s), step); await settle(); t += step; const g = await B(() => ({ ph: __bay.action.phase, gap: __bay.measureContact().gap, sh: __bay.shakeNow() })); rows.push({ t: +t.toFixed(3), ...g }) }
      await B(s => __bay.advance(s), at - t); await settle(); t = at
      const g = await B(() => ({ ph: __bay.action.phase, outcome: __bay.action.outcome, gap: __bay.measureContact().gap, pose: __bay.lastPose, sh: __bay.shakeNow(), upper: __bay.upperAngle() })); rows.push({ t: +t.toFixed(3), mark: name, ...g })
      for (const cam of cams) { await B(c => __bay.camera(c), cam); await wait(80); await shot(`${tag}-${String(Object.keys(M).indexOf(name)).padStart(2, '0')}-${name}-${cam}`) }
    }
    await B(() => __bay.camera(null)); return rows
  }
  const keep = { effects: [], contacts: [] }, bank = async () => { const r = await B(() => ({ e: __bay.effects.slice(), c: __bay.contactLog.slice() })); keep.effects.push(...r.e); keep.contacts.push(...r.c) }
  await p.setViewportSize({ width: 844, height: 390 }); await wait(400)
  res.hit1 = await frameRun('hit1', ['top', 'impact'], false)
  { const s = await status(); res.afterHit1 = s; must(s.hits === 1 && !s.felled && s.lots === 0 && s.upper === 0 && s.axe.capacity === 0 && s.axe.spent === 1, 'hit 1 wrong ' + JSON.stringify(s)) }
  const during = res.hit1.filter(r => ['strike', 'impact', 'rebound'].includes(r.ph)), minGap = Math.min(...during.map(r => r.gap))
  res.hit1Summary = { minGapMmStrikeToRebound: +(minGap * 1000).toFixed(1), contactGapMm: +(res.hit1.find(r => r.mark === 'contact').gap * 1000).toFixed(1), phases: [...new Set(res.hit1.map(r => r.ph))], maxShakeRad: Math.max(...res.hit1.map(r => Math.hypot(r.sh.x, r.sh.z))), worstLeftGripMm: Math.max(...res.hit1.filter(r => r.pose).map(r => r.pose.lGripErr * 1000)) }
  must(minGap > -0.003, 'the edge went into the trunk on a non-final hit: ' + minGap)
  must(!res.hit1Summary.phases.includes('follow'), 'non-final hit followed through')
  must(res.hit1Summary.maxShakeRad > 0.01, 'no visible shake on hit 1')
  must((await B(() => __bay.action.log.filter(e => e.type === 'press-ignored').length)) >= 1, 'double press was not seen and ignored')
  await advance(1.2)
  // 6. hits 2 and 3 at the real clock; each shakes, deepens the notch, keeps the tree standing
  await B(() => __bay.freeze(false)); res.notch = [await B(() => __bay.notchScale())]
  for (let k = 2; k <= 3; k++) { await untilPhase('ready'); await tapAct(); must(await untilPhase('rebound', 6000) || (await status()).hits === k, 'hit ' + k + ' did not rebound'); const sh = await B(() => Math.hypot(__bay.shakeNow().x, __bay.shakeNow().z)); await untilPhase('ready'); const s = await status(); res.notch.push(s.notch); must(s.hits === k && !s.felled && s.lots === 0, `hit ${k} wrong ` + JSON.stringify(s)); res['shakeSeenHit' + k] = sh }
  // 7. reload at an intermediate stage: three hits persist, nothing replays
  await bank(); await p.reload(); await boot(); res.reloadMid = await status(); must(res.reloadMid.hits === 3 && !res.reloadMid.felled && res.reloadMid.lots === 0 && Math.abs(res.reloadMid.notch - res.notch[2]) < 1e-6, 'reload at hit 3 lost progress ' + JSON.stringify(res.reloadMid))
  await B(() => { const S = __bay.stanceInfo.S; __h.teleport(S.x, S.z, 0) }); await wait(900); await untilPhase('ready')
  await shot('07-reload-after-3-hits')
  for (let k = 4; k <= 5; k++) { await untilPhase('ready'); await tapAct(); await untilPhase('rebound', 6000); await untilPhase('ready'); const s = await status(); res.notch.push(s.notch); must(s.hits === k && !s.felled && s.lots === 0 && s.upper === 0, `hit ${k} wrong ` + JSON.stringify(s)) }
  must(res.notch.every((v, i) => i === 0 || v > res.notch[i - 1]), 'the notch did not deepen with each hit ' + res.notch)
  await B(() => __bay.camera('impact')); await wait(200); await shot('08-after-5-hits-notch'); await B(() => __bay.camera(null))
  // 8. hit 6, frame by frame: break, follow-through, fall; six timber only once it is down
  await untilPhase('ready'); await B(() => __bay.freeze(true))
  res.hit6 = await frameRun('hit6', ['top', 'fall'], true); await bank()
  { const s = await status(); res.afterHit6 = s; must(s.hits === 6 && s.felled && s.lots === 1 && s.upper > 1.5 && s.lotVisible, 'hit 6 wrong ' + JSON.stringify(s)) }
  res.hit6Summary = { phases: [...new Set(res.hit6.map(r => r.ph))], lot: await B(() => __bay.ledger.lots[0]), lotMeshes: await B(() => __bay.lotCount()), effects: keep.effects }
  must(res.hit6Summary.phases.includes('follow') && res.hit6Summary.lot.quantity === 6 && res.hit6Summary.lotMeshes === 6, 'final hit did not break, follow through and release six')
  const contactLog = keep.contacts; res.contactLog = contactLog
  must(contactLog.filter(c => c.hit).length === 6 && contactLog.filter(c => c.final).length === 1 && contactLog.every(c => !c.bodyInLane), 'contact log wrong')
  const effects = res.hit6Summary.effects; for (let k = 1; k <= 6; k++) must(effects.some(e => e.hit === k && e.kind === 'shake'), 'no shake on hit ' + k)
  must(effects.filter(e => e.kind === 'break').length === 1 && effects.find(e => e.kind === 'break').hit === 6, 'break effect not on hit 6 alone')
  // 9. a seventh strike is refused; a replayed key is a duplicate and changes nothing
  res.seventh = await B(() => { const L = __bay.L, r = L.strike(__bay.ledger, 'fixture-player', 'tree-1', 'seventh'), d = L.strike(__bay.ledger, 'fixture-player', 'tree-1', Object.keys(__bay.ledger.keys).find(k => k.startsWith('swing-'))); return { ok: r.ok, why: r.why, dupOk: d.ok, dup: d.duplicate, hitsAfter: (d.state || r.state).trees['tree-1'].hits } })
  must(!res.seventh.ok && res.seventh.hitsAfter === 6, 'seventh strike not refused'); must((await status()).label !== 'Swing', 'swing still offered at a felled tree')
  await B(() => __bay.freeze(false)); await p.setViewportSize({ width: 390, height: 844 }); await wait(400)
  // 10. collect six, carry, deposit six, raise the hall; audit and lineage
  await B(() => __h.teleport(2.0, 4.6, 0)); await wait(500); must((await status()).label === 'Collect 6 timber', 'collect label wrong: ' + (await status()).label); await tapAct()
  await B(() => { const S = __bay.BAY.station; __h.teleport(S.x - 0.8, S.z, -1.57) }); await wait(500); must((await status()).label === 'Deposit timber', 'deposit label missing'); await tapAct(); await wait(150)
  must((await status()).label === 'Raise the hall', 'complete label missing: ' + (await status()).label); await tapAct(); await wait(200)
  res.ledger = await B(() => { const L = __bay.L, s = __bay.ledger; return { deposited: s.project.deposited, complete: s.project.complete, lots: s.lots, axe: s.axe, audit: L.audit(s), lineage: L.lineage(s) } })
  must(res.ledger.deposited === 6 && res.ledger.complete && res.ledger.audit.length === 0 && res.ledger.axe.spent === 1, 'deposit, completion or audit failed ' + JSON.stringify(res.ledger))
  await B(() => __bay.camera('fall')); await wait(300); await shot('10-hall-raised'); await B(() => __bay.camera(null))
  // 11. reload at the final stage
  await p.reload(); await boot(); res.reloadFinal = await status(); const lf = await B(() => __bay.ledger.project)
  must(res.reloadFinal.felled && res.reloadFinal.hits === 6 && lf.deposited === 6 && lf.complete && res.reloadFinal.upper > 1.5, 'reload at the end lost state ' + JSON.stringify(res.reloadFinal))
  // 12. registered cameras on forced key poses, portrait then landscape: side, top and the follow (gameplay) view
  await B(() => __bay.resetWorld()); await p.reload(); await boot()
  const frames = [['ready', 1, null], ['windup', 1, null], ['strike', 1, 'rebound'], ['rebound', 1, 'rebound'], ['follow', 1, 'break']]; res.poses = []
  for (const [vp, w, h] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    await p.setViewportSize({ width: w, height: h }); await wait(400)
    for (const [ph, pr, oc] of frames) for (const cam of ['side', 'top', 'back']) {
      await B(([ph, pr, oc, cam]) => { const S = __bay.stanceInfo.S; __bay.hold(ph, pr, [S.x, S.z], 0, oc); __bay.camera(cam) }, [ph, pr, oc, cam]); await wait(500)
      const m = await B(() => ({ pose: __bay.lastPose, gapMm: Math.round(__bay.measureContact().gap * 1000), edge: __bay.measureContact().edge, fingers: __bay.rig.fingerGaps() }))
      res.poses.push({ viewport: vp, phase: ph, camera: cam, ...m }); await shot(`${vp}-${ph}-${cam}`)
    }
  }
  await B(() => { __bay.hold(null); __bay.camera(null) })
  res.fails = fails; fs.writeFileSync(`${OUT}/receipt.json`, JSON.stringify(res, null, 1))
  console.log(fails.length ? 'FAILED:\n' + fails.join('\n') : 'ALL CHECKS PASSED'); await b.close(); process.exit(fails.length ? 1 : 0)
})();
