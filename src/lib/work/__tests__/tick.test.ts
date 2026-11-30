import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { deckEmptyDraft, costOf, decideFires, passRank, pickNextLook, shouldWake, strandOf } from '../tick'

describe('orchestrator tick: how many workers to start', () => {
  const base = { ready: 8, live: 0, dry: false, cooldownOpen: false }
  it('starts up to four when tickets wait and slots are free', () => expect(decideFires(base)).toBe(4))
  it('starts one when one ticket waits', () => expect(decideFires({ ...base, ready: 1 })).toBe(1))
  it('starts none when nothing is ready', () => expect(decideFires({ ...base, ready: 0 })).toBe(0))
  it('respects the eight-worker cap', () => {
    expect(decideFires({ ...base, live: 8 })).toBe(0)
    expect(decideFires({ ...base, live: 7 })).toBe(1)
  })
  it('starts none while the lane is dry or the cooldown is open', () => {
    expect(decideFires({ ...base, dry: true })).toBe(0)
    expect(decideFires({ ...base, cooldownOpen: true })).toBe(0)
  })
})

describe('self-started looks: which held "Next look:" ticket the idle tick lifts', () => {
  const mk = (strand: string, n: number, day: number, title = 'Next look: step') =>
    ({ sourceKey: `next-look:${strand}:${n}`, title, createdAt: new Date(2026, 10, day) })
  const base = { held: [mk('robe', 1, 2), mk('dojo', 1, 1)], open: new Set<string>(), unheldToday: 0, idle: true }
  it('reads the strand from the sourceKey', () => {
    expect(strandOf('next-look:robe:3')).toBe('robe')
    expect(strandOf('answer:abc')).toBeNull()
  })
  it('lifts the oldest held look', () => expect(pickNextLook(base)?.sourceKey).toBe('next-look:dojo:1'))
  it('lifts nothing when the lane is busy', () => expect(pickNextLook({ ...base, idle: false })).toBeNull())
  it('lifts nothing past four a day', () => expect(pickNextLook({ ...base, unheldToday: 4 })).toBeNull())
  it('skips a strand that already has one open', () => expect(pickNextLook({ ...base, open: new Set(['dojo']) })?.sourceKey).toBe('next-look:robe:1'))
  const withGoal = (strand: string, day: number, goal?: string, costUsd?: number) =>
    ({ ...mk(strand, 1, day), id: `t-${strand}`, basis: { ...(goal ? { goal } : {}), ...(costUsd !== undefined ? { costUsd } : {}) } })
  it('lifts in the order of today\'s pass moves, not age', () => {
    const held = [withGoal('robe', 1, 'money-w1'), withGoal('dojo', 2, 'allyship-w1')]
    const moves = [{ goal: 'allyship-w1', ref: 'x' }, { goal: 'money-w1', ref: 'y' }]
    expect(pickNextLook({ ...base, held, moves })?.sourceKey).toBe('next-look:dojo:1')
  })
  it('lifts oldest first when no pass ran', () => {
    const held = [withGoal('dojo', 2, 'allyship-w1'), withGoal('robe', 1, 'money-w1')]
    expect(pickNextLook({ ...base, held, moves: [] })?.sourceKey).toBe('next-look:robe:1')
  })
  it('puts a goal-less look after the ranked ones', () => {
    const held = [withGoal('robe', 1), withGoal('dojo', 2, 'allyship-w1')]
    expect(pickNextLook({ ...base, held, moves: [{ goal: 'allyship-w1', ref: 'x' }] })?.sourceKey).toBe('next-look:dojo:1')
  })
  it('ranks a ticket named in a move ref', () => {
    expect(passRank({ id: 'abc' }, [{ goal: 'g', ref: 'held ticket abc' }])).toBe(0)
    expect(passRank({ id: 'abc' }, [])).toBe(Number.MAX_SAFE_INTEGER)
  })
  it('holds a look that would pass the $5 day cap', () => {
    const held = [withGoal('robe', 1)]
    expect(pickNextLook({ ...base, held, spentUsd: 3.76 })).toBeNull()
    expect(pickNextLook({ ...base, held, spentUsd: 3.75 })?.sourceKey).toBe('next-look:robe:1')
  })
  it('uses the ticket\'s own cost, else the estimate', () => {
    expect(costOf({ basis: { costUsd: 2 } })).toBe(2)
    expect(costOf({ basis: {} })).toBe(1.25)
    expect(pickNextLook({ ...base, held: [withGoal('robe', 1, undefined, 4)], spentUsd: 2 })).toBeNull()
  })
  it('ignores tickets not titled Next look:', () => expect(pickNextLook({ ...base, held: [mk('robe', 1, 1, 'Fix it')] })).toBeNull())
})

describe('orchestrator tick: the wake backstop', () => {
  const now = new Date('2026-11-24T20:00:00Z')
  const ago = (m: number) => new Date(now.getTime() - m * 60_000)
  it('wakes when the oldest ready ticket has waited over 20 minutes', () =>
    expect(shouldWake({ oldestReadyAt: ago(21), now, dry: false })).toBe(true))
  it('waits while the ticket is younger than 20 minutes', () =>
    expect(shouldWake({ oldestReadyAt: ago(19), now, dry: false })).toBe(false))
  it('does nothing when no ticket is ready or on a dry run', () => {
    expect(shouldWake({ oldestReadyAt: null, now, dry: false })).toBe(false)
    expect(shouldWake({ oldestReadyAt: ago(90), now, dry: true })).toBe(false)
  })
})

describe('empty deck: the tick files its own restock ticket', () => {
  it('files one ready Claude-lane ticket per empty hour', () => {
    const a = deckEmptyDraft(new Date('2026-11-30T03:07:00Z'))
    const b = deckEmptyDraft(new Date('2026-11-30T09:07:00Z'))
    expect(a.sourceKey).toBe('deck-empty:2026-11-30T03')
    expect(b.sourceKey).toBe('deck-empty:2026-11-30T09')
    expect(deckEmptyDraft(new Date('2026-11-30T03:52:00Z')).sourceKey).toBe(a.sourceKey)
    expect(a.lanes).toEqual(['claude'])
    expect(a.state).toBeUndefined()
  })
})
