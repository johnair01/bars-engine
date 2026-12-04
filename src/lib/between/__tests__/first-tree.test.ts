import { describe, expect, it } from 'vitest'

import * as L0 from '../../../../public/foundry/first-tree/ledger.js'
import * as F0 from '../../../../public/foundry/first-tree/frame.js'
// The browser modules are plain JS; treat them as untyped here.
const L: any = L0
const F: any = F0
import { newFarm, enter, till, plant, water, ripen, pick } from '../farm'

const P = 'fixture-player'
const ev = { moveId: 'move-1', eaId: 'ea-1', barId: 'bar-1' }
const world = () => L.newWorld({ intention: 'A hall where friends can rest after the long walk' })

/** Drive one tree through cultivate and harvest. */
function lot(state: any, tree: string, n: number) {
  let r = L.cultivate(state, P, tree, ev, `c${n}`); expect(r.ok).toBe(true)
  r = L.harvest(r.state, P, tree, `h${n}`); expect(r.ok).toBe(true)
  return r
}

describe('First Tree ledger', () => {
  it('needs an intention, an aligned action and earned capacity before an axe falls', () => {
    const bare = L.newWorld()
    expect(L.cultivate(bare, P, 'tree-1', ev, 'k').ok).toBe(false)
    const w = world()
    expect(L.cultivate(w, P, 'tree-1', {}, 'k').ok).toBe(false)
    expect(L.harvest(w, P, 'tree-1', 'k').ok).toBe(false)
  })

  it('one tree cannot finish the house; deposits persist across a reload', () => {
    let r = lot(world(), 'tree-1', 1)
    expect(r.lot.quantity).toBe(4)
    let s = L.deposit(r.state, P, 'lot-1', 3, 'd1').state
    s = L.load(L.save(s))
    expect(s.project.deposited).toBe(3)
    expect(L.complete(s, P, 'x').ok).toBe(false)
    expect(L.audit(s)).toEqual([])
  })

  it('completes with a second earned lot and every consumed unit traces back to evidence', () => {
    let s = lot(world(), 'tree-1', 1).state
    s = L.deposit(s, P, 'lot-1', 4, 'd1').state
    s = lot(s, 'tree-2', 2).state
    s = L.deposit(s, P, 'lot-2', 2, 'd2').state
    const c = L.complete(s, P, 'done')
    expect(c.ok).toBe(true)
    expect(L.audit(c.state)).toEqual([])
    const lin = L.lineage(c.state)
    expect(lin.map((d: any) => d.quantity)).toEqual([4, 2])
    for (const d of lin) { expect(d.evidenceIds).toEqual(['move-1', 'ea-1', 'bar-1']); expect(d.questId).toBeTruthy(); expect(d.recipeId).toBeTruthy() }
    expect(c.state.lots[1].remaining).toBe(2) // leftover stays in the lot, not lost
  })

  it('refuses duplicate harvest, over-deposit, foreign actors and gives no mint', () => {
    const r = lot(world(), 'tree-1', 1)
    expect(L.harvest(r.state, P, 'tree-1', 'again').ok).toBe(false)
    expect(L.deposit(r.state, P, 'lot-1', 5, 'o').ok).toBe(false)
    expect(L.deposit(r.state, 'someone-else', 'lot-1', 1, 'o').ok).toBe(false)
    expect(L.cultivate(r.state, 'someone-else', 'tree-2', ev, 'o').ok).toBe(false)
    const d1 = L.deposit(r.state, P, 'lot-1', 2, 'same')
    const d2 = L.deposit(d1.state, P, 'lot-1', 2, 'same') // retried request: no second deposit
    expect(d2.duplicate).toBe(true)
    expect(d2.state.project.deposited).toBe(2)
    for (const x of [r, d1, d2]) expect(x.mint).toBe(0)
  })

  it('bounds axe capacity and keeps the tent', () => {
    let w = world()
    expect(w.tent.present).toBe(true)
    w = L.cultivate(w, P, 'tree-1', ev, 'a').state
    expect(w.axe.capacity).toBe(1)
    w = L.cultivate(w, P, 'tree-2', ev, 'b').state
    expect(w.axe.capacity).toBe(2)
    expect(w.axe.capacity).toBeLessThanOrEqual(L.FIXTURE.axeCapacityCap)
    expect(w.fixture.noncanon).toBe(true)
  })
})

describe('First Tree stays off the live farm rules', () => {
  it('existing farm.ts is unchanged in behaviour: aligned water mints 1 there, the proof ledger never does', () => {
    let f = enter(newFarm(), '2026-12-01')
    f = till(f, 0, '2026-12-01').farm
    f = plant(f, 0, 'bar-1', 'a line', '2026-12-01', '2026-12-01').farm
    const w = water(f, 0, { aligned: 'move-1' }, '2026-12-01')
    expect(w.mint).toBe(1)
    expect(ripen).toBeTypeOf('function'); expect(pick).toBeTypeOf('function')
    expect(L.cultivate(world(), P, 'tree-1', ev, 'k').mint).toBe(0)
  })
})

describe('First Tree camera framing', () => {
  const rooms = {
    small: { cx: 0, cz: 0, w: 4, d: 4, h: 3, walled: true },
    medium: { cx: 0, cz: 0, w: 7, d: 7, h: 4, walled: true },
    large: { cx: 0, cz: 0, w: 14, d: 12, h: 6, walled: true },
    open: { cx: 0, cz: 0, w: 14, d: 14, h: 6, walled: false },
  } as const
  it('classifies the four room sizes', () => {
    expect(Object.fromEntries(Object.entries(rooms).map(([k, r]) => [k, F.classify(r)]))).toEqual({ small: 'small', medium: 'medium', large: 'large', open: 'open' })
  })
  it('keeps the camera inside the walls and the avatar visible, heading unchanged', () => {
    for (const [k, room] of Object.entries(rooms)) {
      for (const heading of [0, 1, 2.4, -1.3, 3.1]) {
        const avatar = { x: 0.3, z: -0.4 }
        const fr = F.frameRoom({ room, avatar, heading })
        expect(fr.kind).toBe(k)
        expect(fr.heading).toBe(heading)
        expect(F.avatarVisible(fr, room)).toBe(true)
        if (room.walled) { expect(fr.height).toBeLessThan(room.h); expect(Math.abs(fr.pos.x)).toBeLessThanOrEqual(room.w / 2); expect(Math.abs(fr.pos.z)).toBeLessThanOrEqual(room.d / 2) }
      }
    }
  })
  it('a manual distance overrides but is still held inside a small room', () => {
    const open = F.frameRoom({ room: rooms.open, avatar: { x: 0, z: 0 }, heading: 0, manual: 9 })
    expect(open.dist).toBe(9)
    const small = F.frameRoom({ room: rooms.small, avatar: { x: 0, z: 0 }, heading: 0, manual: 9 })
    expect(small.dist).toBeLessThan(9)
  })
  it('eases toward the next room instead of snapping', () => {
    const a = F.frameRoom({ room: rooms.small, avatar: { x: 0, z: 0 }, heading: 0 })
    const b = F.frameRoom({ room: rooms.open, avatar: { x: 0, z: 0 }, heading: 0 })
    const mid = F.stepFrame(a, b, 0.2)
    expect(mid.dist).toBeGreaterThan(a.dist); expect(mid.dist).toBeLessThan(b.dist)
  })
})
