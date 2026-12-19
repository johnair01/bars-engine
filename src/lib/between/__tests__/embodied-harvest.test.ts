import { describe, expect, it } from 'vitest'

import * as C0 from '../../../../public/foundry/embodied-harvest/contract.js'
import * as L0 from '../../../../public/foundry/first-tree/ledger.js'
// The browser modules are plain JS; treat them as untyped here.
const C: any = C0
const L: any = L0
const P = 'fixture-player'
const ev = { moveId: 'move-1', eaId: 'ea-1', barId: 'bar-1' }
const hit = () => ({ gap: 0.002, height: 1.27 })
const run = (s: any, secs: number, reach: any = hit) => { const out: any[] = []; for (let t = 0; t < secs; t += 1 / 60) out.push(...C.tick(s, 1 / 60, reach)); return out }
const ready = () => { const s = C.createAction(); C.setStance(s, true); run(s, C.TIMES.equip + 0.05); return s }

describe('Embodied Harvest action contract', () => {
  it('equips in the stance zone, swings only when ready, and returns to ready', () => {
    const s = C.createAction(); expect(s.phase).toBe('idle'); expect(C.press(s)[0].type).toBe('press-ignored')
    C.setStance(s, true); expect(s.phase).toBe('ready'); expect(C.press(s)[0].type).toBe('press-ignored') // equip not finished
    run(s, C.TIMES.equip + 0.05); C.press(s); expect(s.phase).toBe('windup')
    const ev1 = run(s, 2); expect(ev1.map((e: any) => e.type)).toEqual(['strike', 'contact', 'ready']); expect(s.phase).toBe('ready')
  })

  it('reports contact once per swing, with the measured gap and height', () => {
    const s = ready(); C.press(s); const e = run(s, 2).filter((x: any) => x.type === 'contact')
    expect(e).toHaveLength(1); expect(e[0].gap).toBeCloseTo(0.002); expect(s.contacts).toBe(1); expect(s.misses).toBe(0)
  })

  it('a double press during the swing starts no second swing', () => {
    const s = ready(); C.press(s); const again = C.press(s); expect(again[0].type).toBe('press-ignored'); expect(s.swingId).toBe(1)
    run(s, 2); expect(s.contacts).toBe(1)
  })

  it('a miss (edge farther than the tolerance, or off the chopping band) causes no impact', () => {
    for (const r of [{ gap: C.TOLERANCE.gap + 0.01, height: 1.2 }, { gap: -0.2, height: 1.2 }, { gap: 0, height: 0.2 }, { gap: 0, height: 2.4 }]) {
      const s = ready(); C.press(s); const e = run(s, 2, () => r); expect(e.some((x: any) => x.type === 'contact')).toBe(false); expect(s.misses).toBe(1); expect(s.contacts).toBe(0)
    }
  })

  it('moving during the windup cancels it before any strike; a retry then works and counts once', () => {
    const s = ready(); C.press(s); run(s, 0.2); const c = C.moveIntent(s); expect(c[0].type).toBe('cancel'); expect(s.phase).toBe('recover')
    const after = run(s, 1); expect(after.map((e: any) => e.type)).toEqual(['ready']); expect(s.contacts).toBe(0)
    C.press(s); run(s, 2); expect(s.contacts).toBe(1); expect(s.cancels).toBe(1); expect(s.swingId).toBe(2)
  })

  it('a committed strike ignores movement and still lands once', () => {
    const s = ready(); C.press(s); run(s, C.TIMES.windup + 0.05); expect(s.phase).toBe('strike')
    expect(C.moveIntent(s)[0].type).toBe('move-ignored'); expect(C.locked(s)).toBe(true); run(s, 1); expect(s.contacts).toBe(1)
  })

  it('leaving the zone unequips; the stance mark is placed from the measured reach', () => {
    const s = ready(); expect(C.setStance(s, false)[0].type).toBe('unequip'); expect(s.equipped).toBe(false)
    expect(C.stanceDistance({ edgeForward: 0.935, trunkRadius: 0.25 })).toBeCloseTo(1.185)
  })
})

describe('Embodied Harvest ledger path (the existing First Tree fixture, unchanged)', () => {
  const world = () => L.newWorld({ intention: 'A hall where friends can rest after the long walk' })
  it('one contact makes exactly one lot; a replayed key and a second swing at a felled tree make none', () => {
    let r = L.cultivate(world(), P, 'tree-1', ev, 'c1'); expect(r.ok).toBe(true)
    r = L.harvest(r.state, P, 'tree-1', 'swing-3'); expect(r.ok).toBe(true); expect(r.state.lots).toHaveLength(1)
    const again = L.harvest(r.state, P, 'tree-1', 'swing-3'); expect(again.state.lots).toHaveLength(1) // same key: no second lot
    const felled = L.harvest(r.state, P, 'tree-1', 'swing-4'); expect(felled.ok).toBe(false); expect(C.treeFalls(r.state, 'tree-1')).toBe(true)
  })
  it('collect, deposit and reload conserve the timber', () => {
    let r = L.cultivate(world(), P, 'tree-1', ev, 'c1'); r = L.harvest(r.state, P, 'tree-1', 'h1'); r = L.deposit(r.state, P, 'lot-1', 4, 'd1')
    expect(r.ok).toBe(true); expect(L.audit(r.state)).toEqual([]); expect(L.audit(L.load(L.save(r.state)))).toEqual([])
    expect(r.state.project.deposited).toBe(4); expect(r.state.axe.capacity).toBe(0)
  })
  it('without a certified action there is no axe capacity, so no harvest', () => { expect(L.harvest(world(), P, 'tree-1', 'h').ok).toBe(false) })
})

import refs from '../../../../public/foundry/embodied-harvest/references.json'
describe('Embodied Harvest missing-reference report (negative preflight)', () => {
  it('lists the axe, the swing clip and the grip reference as missing, and claims no approval without a source hash', () => {
    const ids = (refs as any).missing.map((m: any) => m.id)
    for (const id of ['approved-axe', 'axe-swing-clip', 'grip-reference', 'physical-phone-run']) expect(ids).toContain(id)
    for (const v of Object.values((refs as any).present) as any[]) if (/approved/i.test(v.status) && !/not an approved|no approval/i.test(v.status)) expect(v.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect((refs as any).present.character.sha256).toMatch(/^[0-9a-f]{64}$/)
  })
})
