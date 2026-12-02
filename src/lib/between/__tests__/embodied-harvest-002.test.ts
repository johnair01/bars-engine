import { describe, expect, it } from 'vitest'

import * as C0 from '../../../../public/foundry/embodied-harvest/contract.js'
import * as R0 from '../../../../public/foundry/embodied-harvest/rig.js'
import * as L0 from '../../../../public/foundry/first-tree/ledger.js'
// Embodied Harvest 002 (record embodied-harvest-002-horizontal-progressive). The browser modules are plain JS; treat them as untyped.
const C: any = C0
const R: any = R0
const L: any = L0
const P = 'fixture-player'
const ev = { moveId: 'move-1', eaId: 'ea-1', barId: 'bar-1' }
const FIX = { treeYield: 6, requiredHits: 6 }
const hit = () => ({ gap: 0.001, height: 1.02 })
const miss = () => ({ gap: 0.4, height: 1.02 })
const world = () => { let s = L.newWorld({ intention: 'A hall where friends can rest', ...FIX }); s = L.cultivate(s, P, 'tree-1', ev, 'c').state; return s }

// the page's loop in miniature: the contract asks the ledger once per measured hit, and effects are drawn only for accepted hits
function bay() {
  let led = world(); const effects: any[] = []; const a = C.createAction(); C.setStance(a, true)
  const accept = (h: any) => { const r = L.strike(led, P, 'tree-1', 'swing-' + a.swingId); if (!r.ok || r.duplicate) return { ok: false, why: r.why }; led = r.state; effects.push({ hit: r.hit, kind: 'shake' }); if (r.final) effects.push({ hit: r.hit, kind: 'break' }); return { ok: true, final: r.final, hit: r.hit } }
  const run = (secs: number, reach: any = hit) => { const out: any[] = []; const phases = new Set<string>(); for (let t = 0; t < secs; t += 1 / 60) { out.push(...C.tick(a, 1 / 60, reach, accept)); phases.add(a.phase) } return { out, phases } }
  run(C.TIMES.equip + 0.05)
  return { a, effects, run, get led() { return led }, swing(reach: any = hit) { C.press(a); return run(2.2, reach) } }
}

describe('ledger: progressive strikes (fixture 6 hits, 6 timber)', () => {
  it('hits 1 to 5 add damage only; hit 6 alone fells and writes one lot of six; a seventh is refused', () => {
    let s = world()
    for (let k = 1; k <= 5; k++) { const r = L.strike(s, P, 'tree-1', 'k' + k); expect(r.ok).toBe(true); expect(r.final).toBe(false); expect(r.hit).toBe(k); s = r.state; expect(s.trees['tree-1'].harvested).toBe(false); expect(s.lots).toHaveLength(0); expect(s.trees['tree-1'].stock).toBe(6) }
    const r6 = L.strike(s, P, 'tree-1', 'k6'); expect(r6.final).toBe(true); expect(r6.lot.quantity).toBe(6); s = r6.state
    expect(s.trees['tree-1'].harvested).toBe(true); expect(s.lots).toHaveLength(1); expect(s.trees['tree-1'].stock).toBe(0)
    const r7 = L.strike(s, P, 'tree-1', 'k7'); expect(r7.ok).toBe(false); expect(r7.state).toBe(s)
    expect(L.audit(s)).toEqual([])
  })
  it('one earned entitlement covers the six contacts on this tree: capacity is reserved once and spent once', () => {
    let s = world(); expect(s.axe.capacity).toBe(1)
    s = L.strike(s, P, 'tree-1', 'a').state; expect(s.axe).toEqual({ capacity: 0, earned: 1, spent: 1 })
    for (let k = 2; k <= 6; k++) s = L.strike(s, P, 'tree-1', 'a' + k).state
    expect(s.axe).toEqual({ capacity: 0, earned: 1, spent: 1 }); expect(L.audit(s)).toEqual([])
  })
  it('a repeated key is a duplicate and adds no damage', () => {
    let s = world(); s = L.strike(s, P, 'tree-1', 'same').state; const d = L.strike(s, P, 'tree-1', 'same')
    expect(d.duplicate).toBe(true); expect(d.state.trees['tree-1'].hits).toBe(1)
  })
  it('refuses an uncultivated tree, a stranger and a tree with no capacity', () => {
    const raw = L.newWorld({ intention: 'A hall where friends can rest', ...FIX })
    expect(L.strike(raw, P, 'tree-1', 'x').ok).toBe(false)
    expect(L.strike(world(), 'someone-else', 'tree-1', 'x').ok).toBe(false)
    let s = world(); s = L.cultivate(s, P, 'tree-2', ev, 'c2').state // the cap is 2, so tree-2 adds one
    s = L.strike(s, P, 'tree-1', 'a').state; s = L.strike(s, P, 'tree-2', 'b').state; expect(s.axe.capacity).toBe(0)
    expect(L.audit(s)).toEqual([])
  })
  it('survives a save and load at an intermediate and at the final stage', () => {
    let s = world(); for (let k = 1; k <= 3; k++) s = L.strike(s, P, 'tree-1', 'k' + k).state
    let back = L.load(L.save(s)); expect(back.trees['tree-1'].hits).toBe(3); expect(back.lots).toHaveLength(0)
    for (let k = 4; k <= 6; k++) back = L.strike(back, P, 'tree-1', 'k' + k).state
    const fin = L.load(L.save(back)); expect(fin.trees['tree-1'].harvested).toBe(true); expect(fin.lots[0].quantity).toBe(6)
  })
  it('six timber carry the tree, evidence, quest and recipe into the house; the bill completes and conservation holds', () => {
    let s = world(); for (let k = 1; k <= 6; k++) s = L.strike(s, P, 'tree-1', 'k' + k).state
    s = L.deposit(s, P, 'lot-1', 6, 'd').state; s = L.complete(s, P, 'done').state
    expect(s.project.complete).toBe(true); expect(L.audit(s)).toEqual([])
    expect(L.lineage(s)).toEqual([{ quantity: 6, lotId: 'lot-1', treeId: 'tree-1', ownerId: P, evidenceIds: ['move-1', 'ea-1', 'bar-1'], questId: 'quest-first-hearth-fixture', recipeId: 'recipe-small-hall-fixture' }])
  })
  it('the audit catches a tree that fell without its hits or lost timber while standing', () => {
    let s = world(); s = L.strike(s, P, 'tree-1', 'k1').state
    const bad = JSON.parse(JSON.stringify(s)); bad.trees['tree-1'].stock = 5; expect(L.audit(bad)).toContain('tree-1 lost timber while standing')
  })
  it('the original First Tree fixture is unchanged: four timber from one harvest, a 4/6 partial build', () => {
    let s = L.newWorld({ intention: 'A hall where friends can rest' }); s = L.cultivate(s, P, 'tree-1', ev, 'c').state
    const r = L.harvest(s, P, 'tree-1', 'h'); expect(r.lot.quantity).toBe(4); s = r.state
    s = L.deposit(s, P, 'lot-1', 4, 'd').state; expect(s.project.deposited).toBe(4); expect(s.project.bill.timber).toBe(6)
    expect(L.complete(s, P, 'x').ok).toBe(false); expect(L.audit(s)).toEqual([])
  })
})

describe('action contract: elastic contact on hits 1-5, follow-through on hit 6 only', () => {
  it('a non-final hit goes impact -> rebound -> recover, never follow, and shakes once', () => {
    const b = bay(); const { out, phases } = b.swing()
    expect(out.map((e: any) => e.type)).toEqual(['strike', 'contact', 'hit', 'ready'])
    expect([...phases]).toEqual(expect.arrayContaining(['impact', 'rebound', 'recover'])); expect(phases.has('follow')).toBe(false)
    expect(b.effects).toEqual([{ hit: 1, kind: 'shake' }])
  })
  it('the first five hits keep the tree standing; the sixth alone breaks and follows through; each accepted hit shakes', () => {
    const b = bay()
    for (let k = 1; k <= 5; k++) { const { phases } = b.swing(); expect(phases.has('follow')).toBe(false); expect(b.led.trees['tree-1'].harvested).toBe(false); expect(b.led.lots).toHaveLength(0) }
    const { out, phases } = b.swing(); expect(phases.has('follow')).toBe(true); expect(phases.has('rebound')).toBe(false)
    expect(out.map((e: any) => e.type)).toEqual(['strike', 'contact', 'break', 'ready'])
    expect(b.led.lots[0].quantity).toBe(6)
    expect(b.effects.filter((e: any) => e.kind === 'shake').map((e: any) => e.hit)).toEqual([1, 2, 3, 4, 5, 6])
    expect(b.effects.filter((e: any) => e.kind === 'break')).toEqual([{ hit: 6, kind: 'break' }])
  })
  it('a seventh contact at a felled tree is refused with no feedback', () => {
    const b = bay(); for (let k = 0; k < 6; k++) b.swing(); const n = b.effects.length
    const { out } = b.swing(); expect(out.map((e: any) => e.type)).toContain('refused'); expect(b.effects.length).toBe(n); expect(b.led.lots).toHaveLength(1)
  })
  it('a miss sweeps on (miss phase), adds no damage and draws nothing', () => {
    const b = bay(); const { out, phases } = b.swing(miss)
    expect(out.map((e: any) => e.type)).toEqual(['strike', 'miss', 'ready']); expect(phases.has('miss')).toBe(true); expect(phases.has('rebound')).toBe(false)
    expect(b.effects).toEqual([]); expect(b.led.trees['tree-1'].hits).toBe(0)
  })
  it('a cancel in the windup and a double press add nothing', () => {
    const b = bay(); C.press(b.a); b.run(0.2); C.moveIntent(b.a); b.run(1.0); expect(b.led.trees['tree-1'].hits).toBe(0); expect(b.effects).toEqual([])
    C.press(b.a); expect(C.press(b.a)[0].type).toBe('press-ignored'); b.run(2.2); expect(b.led.trees['tree-1'].hits).toBe(1)
  })
  it('moving is ignored from the strike through the rebound', () => {
    const b = bay(); C.press(b.a); b.run(C.TIMES.windup + C.TIMES.strike + 0.03); expect(b.a.phase).toBe('impact')
    expect(C.moveIntent(b.a)[0].type).toBe('move-ignored'); b.run(0.1); expect(b.a.phase).toBe('rebound'); expect(C.moveIntent(b.a)[0].type).toBe('move-ignored')
  })
  it('the shake is damped and deterministic', () => {
    expect(C.shakeAngle(0)).toBe(0); expect(Math.abs(C.shakeAngle(0.08))).toBeGreaterThan(0.02)
    expect(Math.abs(C.shakeAngle(1.2))).toBeLessThan(0.003); expect(C.shakeAngle(2)).toBe(0); expect(C.shakeAngle(0.3)).toBe(C.shakeAngle(0.3))
  })
})

describe('horizontal sweep geometry (stance frame, analytic from the keys)', () => {
  const contact = R.hEdge(R.HKEYS.contact), trunk = [contact.P[0] + contact.e[0] * 0.25, contact.P[1] + contact.e[1] * 0.25]
  const gap = (k: any) => { const E = R.hEdge(k); return Math.hypot(E.P[0] - trunk[0], E.P[1] - trunk[1]) - 0.25 }
  it('the swing plane is level: the edge height changes little through the strike', () => {
    const hs = Array.from({ length: 21 }, (_, i) => R.hEdge(R.hKeyAt('strike', i / 20)).P[2]); expect(Math.max(...hs) - Math.min(...hs)).toBeLessThan(0.25)
  })
  it('the edge never enters the trunk on the strike, the impact hold or the rebound', () => {
    for (const ph of ['strike', 'impact', 'rebound']) for (let i = 0; i <= 100; i++) expect(gap(R.hKeyAt(ph, i / 100, 'rebound'))).toBeGreaterThan(-0.0005)
    expect(Math.abs(gap(R.hKeyAt('strike', 1)))).toBeLessThan(1e-9)
  })
  it('the rebound moves the edge away from the bark, and the recover starts where the rebound ended', () => {
    expect(gap(R.hKeyAt('rebound', 1, 'rebound'))).toBeGreaterThan(0.05)
    expect(R.hKeyAt('recover', 0, 'rebound')).toEqual(R.reboundKey(1))
  })
  it('only the follow branch carries the edge past the trunk line', () => {
    expect(R.hEdge(R.hKeyAt('follow', 1, 'break')).P[1]).toBeLessThan(trunk[1] - 0.3)
  })
})
