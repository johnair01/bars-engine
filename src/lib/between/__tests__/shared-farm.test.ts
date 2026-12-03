import { describe, it, expect } from 'vitest'
import * as S from '../shared-farm'
import * as W from '../world-graph'
import { newFarm, till, plant, type Farm } from '../farm'

/* Five roles, kept apart by name. These are fixture players, not real accounts. */
const KEEPER = 'p-keeper', B = 'p-bram', C = 'p-cedar', D = 'p-dune', E = 'p-elm', SIXTH = 'p-sixth', OUTSIDER = 'p-outsider'
const day = (n: number) => new Date(Date.UTC(2026, 11, 1 + n)).toISOString().slice(0, 10)
const must = (o: S.Out) => { expect(o.why).toBeUndefined(); expect(o.ok).toBe(true); return o.farm }
const five = () => {
  let f = S.newSharedFarm('sf-1', KEEPER, 'n')
  for (const p of [B, C, D, E]) { f = must(S.invite(f, KEEPER, p, day(0))); f = must(S.answer(f, p, true, 'n')) }
  return f
}
let n = 0
const op = (o: Omit<S.Op, 'opId'>): S.Op => ({ opId: `op-${++n}`, ...o })

describe('membership: five consenting members, no more', () => {
  it('five join by invite and their own yes; the sixth is refused', () => {
    let f = five()
    expect(f.members.map(m => m.playerId)).toEqual([KEEPER, B, C, D, E])
    expect(S.invite(f, KEEPER, SIXTH, day(0)).why).toBe('Five tend this farm already')
  })
  it('an invitation made at four still cannot seat a sixth', () => {
    let f = S.newSharedFarm('sf', KEEPER, 'n')
    for (const p of [B, C, D, E, SIXTH]) f = must(S.invite(f, KEEPER, p, day(0)))
    for (const p of [B, C, D, E]) f = must(S.answer(f, p, true, 'n'))
    expect(S.answer(f, SIXTH, true, 'n').why).toBe('Five tend this farm already')
    expect(f.members).toHaveLength(5)
  })
  it('nobody joins without being invited, and only the keeper invites', () => {
    const f = S.newSharedFarm('sf', KEEPER, 'n')
    expect(S.answer(f, OUTSIDER, true, 'n').why).toBe('No invitation waiting')
    const g = must(S.invite(f, KEEPER, B, day(0)))
    expect(S.invite(must(S.answer(g, B, true, 'n')), B, C, day(0)).why).toMatch(/keeper/)
  })
  it('a declined invitation seats nobody', () => {
    const f = must(S.answer(must(S.invite(S.newSharedFarm('sf', KEEPER, 'n'), KEEPER, B, day(0))), B, false, 'n'))
    expect(S.isMember(f, B)).toBe(false)
  })
  it('a member who leaves keeps their crops in the ground and loses the view', () => {
    let f = five()
    f = must(S.act(f, B, op({ act: 'till', i: 3 }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'plant', i: 3, barId: 'bar-b', line: 'call my sister' }), 'n', day(0)))
    f = must(S.leave(f, B))
    expect(S.inspect(f, B, 3, day(0)).ok).toBe(false)
    const v = S.inspect(f, C, 3, day(0))
    expect(v.ok && v.view.plantedBy).toBe(B)
  })
})

describe('outsiders', () => {
  it('cannot act, inspect or view', () => {
    const f = five()
    expect(S.act(f, OUTSIDER, op({ act: 'till', i: 0 }), 'n', day(0)).why).toBe('Only members tend this farm')
    expect(S.inspect(f, OUTSIDER, 0, day(0)).ok).toBe(false)
    expect(S.viewFor(f, OUTSIDER, day(0))).toBeNull()
  })
})

describe('shared crop inspection with redaction', () => {
  const grown = () => {
    let f = five()
    f = must(S.act(f, KEEPER, op({ act: 'till', i: 10 }), 'n', day(0)))
    f = must(S.act(f, C, op({ act: 'plant', i: 10, barId: 'bar-cedar-private', line: 'finish the grant letter', crop: { family: 'joy', form: 'Gather Resource' } }), 'n', day(0)))
    f = must(S.act(f, D, op({ act: 'water', i: 10 }), 'n', day(1)))
    f = must(S.act(f, E, op({ act: 'water', i: 10 }), 'n', day(2)))
    return f
  }
  it('every member sees the crop, its growth and who tended it', () => {
    const f = grown()
    for (const who of [KEEPER, B, C, D, E]) {
      const r = S.inspect(f, who, 10, day(2))
      expect(r.ok).toBe(true)
      if (!r.ok) continue
      expect(r.view.crop).toEqual({ family: 'joy', form: 'Gather Resource' })
      expect(r.view.tendedDays).toBe(2)
      expect(r.view.plantedBy).toBe(C)
      expect(r.view.tendedBy).toEqual({ [D]: 1, [E]: 1 })
    }
  })
  it('the BAR id, line and notes show to the planter only', () => {
    const f = grown()
    const mine = S.inspect(f, C, 10, day(2))
    expect(mine.ok && mine.view.line).toBe('finish the grant letter')
    expect(mine.ok && mine.view.barId).toBe('bar-cedar-private')
    for (const who of [KEEPER, B, D, E]) {
      const r = S.inspect(f, who, 10, day(2))
      if (!r.ok) throw new Error(r.why)
      expect(r.view.line).toBeUndefined()
      expect(r.view.notes).toBeUndefined()
      expect(r.view.barId).toBeUndefined()
      expect(JSON.stringify(S.viewFor(f, who, day(2)))).not.toContain('grant letter')
      expect(JSON.stringify(S.viewFor(f, who, day(2)))).not.toContain('bar-cedar-private')
    }
  })
  it('the planter can share the line, and only the planter can', () => {
    let f = grown()
    expect(S.act(f, D, op({ act: 'share', i: 10, share: { line: true } }), 'n', day(2)).why).toMatch(/planter/)
    f = must(S.act(f, C, op({ act: 'share', i: 10, share: { line: true } }), 'n', day(2)))
    const r = S.inspect(f, D, 10, day(2))
    expect(r.ok && r.view.line).toBe('finish the grant letter')
    expect(r.ok && r.view.barId).toBeUndefined()
  })
})

describe('actor provenance', () => {
  it('every act is an event naming its actor, in order', () => {
    let f = five()
    f = must(S.act(f, B, op({ act: 'till', i: 1 }), 't1', day(0)))
    f = must(S.act(f, C, op({ act: 'plant', i: 1, barId: 'x', line: 'one' }), 't2', day(0)))
    f = must(S.act(f, E, op({ act: 'water', i: 1 }), 't3', day(1)))
    expect(f.events.map(e => [e.seq, e.actor, e.act])).toEqual([[1, B, 'till'], [2, C, 'plant'], [3, E, 'water']])
    expect(f.events[0].cost).toBe(5)
    expect(f.events[2].cost).toBe(1)
  })
})

describe('concurrent acts', () => {
  const ready = () => {
    let f = five()
    f = must(S.act(f, KEEPER, op({ act: 'till', i: 7 }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'plant', i: 7, barId: 'bar-7', line: 'seven' }), 'n', day(0)))
    return must(S.act(f, B, op({ act: 'ripen', i: 7, line: 'did it' }), 'n', day(0)))
  }
  it('two members pick the same ripe crop from the same version: one harvest, one reward', () => {
    const f = ready()
    const v = f.version
    const a = S.act(f, C, op({ act: 'pick', i: 7 }), 'n', day(1), v)
    expect(a.ok).toBe(true)
    // D's screen showed version v too. The store refuses the stale write; D reloads and tries again.
    const stale = S.act(a.farm, D, op({ act: 'pick', i: 7 }), 'n', day(1), v)
    expect(stale.why).toBe('stale')
    const retry = S.act(a.farm, D, op({ act: 'pick', i: 7 }), 'n', day(1), a.farm.version)
    expect(retry.why).toBe('Not full yet')
    expect(retry.farm.field.harvests).toHaveLength(1)
    expect(retry.farm.rewards.filter(r => r.act === 'pick')).toHaveLength(1)
  })
  it('two members water the same crop the same day: it counts one tended day', () => {
    let f = ready()
    f = must(S.act(f, KEEPER, op({ act: 'till', i: 8 }), 'n', day(0)))
    f = must(S.act(f, C, op({ act: 'plant', i: 8, barId: 'bar-8', line: 'eight' }), 'n', day(0)))
    const v = f.version
    const a = must(S.act(f, D, op({ act: 'water', i: 8 }), 'n', day(1), v))
    expect(S.act(a, E, op({ act: 'water', i: 8 }), 'n', day(1), v).why).toBe('stale')
    expect(S.act(a, E, op({ act: 'water', i: 8 }), 'n', day(1), a.version).why).toBe('Watered today')
    expect(a.field.slots['8'].plant!.tendedDays).toBe(1)
  })
})

describe('reward idempotency, with no allocation invented', () => {
  it('replaying an operation id answers the first result and mints nothing more', () => {
    let f = five()
    f = must(S.act(f, KEEPER, op({ act: 'till', i: 2 }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'plant', i: 2, barId: 'b2', line: 'two' }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'ripen', i: 2, line: 'done' }), 'n', day(0)))
    const pickOp = op({ act: 'pick', i: 2 })
    const once = must(S.act(f, C, pickOp, 'n', day(1)))
    const again = S.act(once, C, pickOp, 'n', day(1))
    expect(again.replay).toBe(true)
    expect(again.ok).toBe(true)
    expect(again.farm).toBe(once)
    // Even another member resending the same id (a shared retry queue) changes nothing.
    expect(S.act(once, D, pickOp, 'n', day(1)).farm).toBe(once)
    expect(once.rewards).toEqual([{ opId: pickOp.opId, act: 'pick', i: 2, actor: C, amount: 1, fromBarId: 'b2', recipient: null }])
  })
  it('an aligned watering records its mint once and pays nobody', () => {
    let f = five()
    f = must(S.act(f, KEEPER, op({ act: 'till', i: 4 }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'plant', i: 4, barId: 'b4', line: 'four' }), 'n', day(0)))
    const w = op({ act: 'water', i: 4, aligned: 'walked the dog for a neighbour' })
    f = must(S.act(f, E, w, 'n', day(1)))
    f = S.act(f, E, w, 'n', day(1)).farm
    expect(f.rewards).toHaveLength(1)
    expect(f.rewards[0].recipient).toBeNull()
  })
})

describe('private farms and saves are untouched', () => {
  it('a member’s private farm is a separate document the shared farm never reads or writes', () => {
    let mine: Farm = newFarm()
    mine = till(mine, 0, 'n').farm
    mine = plant(mine, 0, 'private-bar', 'my own', 'n', day(0)).farm
    const snapshot = JSON.stringify(mine)
    let f = five()
    f = must(S.act(f, B, op({ act: 'till', i: 0 }), 'n', day(0)))
    f = must(S.act(f, B, op({ act: 'plant', i: 0, barId: 'shared-bar', line: 'ours' }), 'n', day(0)))
    expect(JSON.stringify(mine)).toBe(snapshot)
    expect(JSON.stringify(f)).not.toContain('private-bar')
  })
})

describe('world graph: separate home and farm routes, remote Between portals', () => {
  const base: W.Graph = {
    places: {
      'home:p-keeper': { id: 'home:p-keeper', kind: 'home', label: 'Nook', owner: KEEPER, spawn: 'door' },
      'farm:p-keeper': { id: 'farm:p-keeper', kind: 'farm', label: 'Your farm', owner: KEEPER, spawn: 'gate' },
      'shared-farm:sf-1': { id: 'shared-farm:sf-1', kind: 'shared-farm', label: 'The commons field', spawn: 'gate' },
      'village:vsf-003': { id: 'village:vsf-003', kind: 'village', label: 'Village', spawn: 'court' },
      'between:g-ab': { id: 'between:g-ab', kind: 'between', label: 'A Between', spawn: 'fire' },
      'between:g-cd': { id: 'between:g-cd', kind: 'between', label: 'Another Between', spawn: 'fire' },
    },
    portals: {},
  }
  let g = base
  g = W.join(g, { id: 'home>farm', from: 'home:p-keeper', arrive: 'gate' }, { id: 'farm>home', from: 'farm:p-keeper', arrive: 'door' })
  g = W.join(g, { id: 'home>village', from: 'home:p-keeper', arrive: 'court' }, { id: 'village>home', from: 'village:vsf-003', arrive: 'door' })
  g = W.join(g, { id: 'home>shared', from: 'home:p-keeper', arrive: 'gate' }, { id: 'shared>home', from: 'shared-farm:sf-1', arrive: 'door' })
  g = W.join(g, { id: 'village>ab', from: 'village:vsf-003', arrive: 'fire' }, { id: 'ab>village', from: 'between:g-ab', arrive: 'court' })
  // Remote: the two Betweens are not near each other on any map; the edge alone joins them.
  g = W.join(g, { id: 'ab>cd', from: 'between:g-ab', arrive: 'fire' }, { id: 'cd>ab', from: 'between:g-cd', arrive: 'fire' })
  const tables: Record<string, string[]> = { 'between:g-ab': [KEEPER, B], 'between:g-cd': [KEEPER, C] }
  const access: W.Access = { betweenMembers: id => tables[id] ?? [], sharedFarmMembers: () => [KEEPER, B, C, D, E] }

  it('every portal has a working way back', () => { expect(W.check(g)).toEqual([]) })
  it('round trip: home, village, one Between, a remote Between, and back home', () => {
    let t: W.Traveller = { playerId: KEEPER, at: 'home:p-keeper', trail: [] }
    for (const p of ['home>village', 'village>ab', 'ab>cd']) {
      const r = W.travel(g, access, t, p); if (!r.ok) throw new Error(r.why); t = r.t
    }
    expect(t.at).toBe('between:g-cd')
    for (let k = 0; k < 3; k++) { const r = W.goBack(g, access, t); if (!r.ok) throw new Error(r.why); t = r.t }
    expect(t).toEqual({ playerId: KEEPER, at: 'home:p-keeper', trail: [] })
  })
  it('a portal does not grant entry: the Between stays a table for its two', () => {
    const r = W.travel(g, access, { playerId: B, at: 'between:g-ab', trail: [] }, 'ab>cd')
    expect(r.ok).toBe(false)
    expect(!r.ok && r.why).toMatch(/two/)
  })
  it('home and private farm open to their owner only; the shared farm to its members', () => {
    expect(W.mayEnter(g, access, B, 'farm:p-keeper').ok).toBe(false)
    expect(W.mayEnter(g, access, B, 'home:p-keeper').ok).toBe(false)
    expect(W.mayEnter(g, access, E, 'shared-farm:sf-1').ok).toBe(true)
    expect(W.mayEnter(g, access, OUTSIDER, 'shared-farm:sf-1').ok).toBe(false)
  })
  it('a portal used from the wrong place is refused', () => {
    expect(W.travel(g, access, { playerId: KEEPER, at: 'home:p-keeper', trail: [] }, 'ab>cd').ok).toBe(false)
  })
  it('a one-way edge is caught at load', () => {
    const bad: W.Graph = { places: g.places, portals: { ...g.portals, 'x': { id: 'x', from: 'home:p-keeper', to: 'between:g-cd', arrive: 'fire', back: 'cd>ab' } } }
    expect(W.check(bad)).toEqual(['x: return edge cd>ab does not lead back'])
  })
})
