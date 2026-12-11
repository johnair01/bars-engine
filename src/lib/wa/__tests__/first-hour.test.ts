import { describe, expect, it, vi } from 'vitest'
import {
  FIRST_HOUR_NODES,
  NO_SERVER_FACTS,
  firstHourProgress,
  firstHourServerFacts,
  mapFactsFrom,
  pathLine,
  type MapFacts,
} from '../first-hour'

const NONE: MapFacts = { metYun: false, lit: false, elderAccepted: false, giverTaken: false }

describe('first-hour story graph', () => {
  it('every edge points at a node, and every node but the first is reached', () => {
    const ids = new Set(FIRST_HOUR_NODES.map((n) => n.id))
    const reached = new Set(['arrive'])
    for (const n of FIRST_HOUR_NODES) for (const m of n.next) {
      expect(ids.has(m)).toBe(true)
      reached.add(m)
    }
    expect([...ids].every((id) => reached.has(id))).toBe(true)
  })

  it('a new player is sent to Master Yun first', () => {
    const p = firstHourProgress(NONE, NO_SERVER_FACTS)
    expect(p.current).toBe('yun')
    expect(pathLine(p)).toMatch(/^Next: Hear Master Yun\./)
  })

  it('walks the loop in order and closes it after a plant and a next quest', () => {
    const steps: [Partial<MapFacts>, Partial<typeof NO_SERVER_FACTS>, string | null][] = [
      [{ metYun: true }, {}, 'light'],
      [{ metYun: true, lit: true }, {}, 'elder'],
      [{ metYun: true, lit: true, elderAccepted: true }, {}, 'practice'],
      [{ metYun: true, lit: true }, { signedIn: true, elderAccepted: true, elderNoted: true }, 'plant'],
      [{ metYun: true, lit: true }, { signedIn: true, elderNoted: true, planted: true }, 'board'],
      [{ metYun: true, lit: true, giverTaken: true }, { signedIn: true, elderNoted: true, planted: true }, null],
      [{ metYun: true, lit: true }, { signedIn: true, elderNoted: true, planted: true, boardQuest: true }, null],
    ]
    for (const [m, s, want] of steps) {
      const p = firstHourProgress({ ...NONE, ...m }, { ...NO_SERVER_FACTS, ...s })
      expect(p.current).toBe(want)
      expect(p.loopDone).toBe(want === null)
    }
  })

  it('the reading is a side branch, never the next step', () => {
    const p = firstHourProgress(NONE, { ...NO_SERVER_FACTS, hasCharacter: false })
    expect(p.current).not.toBe('reading')
    expect(FIRST_HOUR_NODES.find((n) => n.id === 'reading')?.optional).toBe(true)
  })

  it('reads only "1" as a map flag', () => {
    expect(mapFactsFrom(new URLSearchParams('yun=1&lit=true&accepted=1'))).toEqual({
      metYun: true,
      lit: false,
      elderAccepted: true,
      giverTaken: false,
    })
  })

  it('reads the Elder note, the garden and the board from the database', async () => {
    const db = {
      book: { findFirst: vi.fn(async () => null) },
      customBar: {
        findFirst: vi.fn(async () => ({ id: 'note1' })),
        findMany: vi.fn(async () => [
          { inputs: JSON.stringify({ source: 'patreon_guide', kind: 'stuck', stage: 1 }) },
          { inputs: JSON.stringify({ source: 'patreon_guide', kind: 'quest', stage: 0 }) },
          { inputs: 'not json' },
        ]),
      },
      playerQuest: { findFirst: vi.fn(async () => null) },
      vibulonEvent: { aggregate: vi.fn(async () => ({ _sum: { amount: 3 } })) },
    }
    const facts = await firstHourServerFacts(db as never, { id: 'p1', nationId: 'n', archetypeId: null })
    expect(facts).toMatchObject({ signedIn: true, hasCharacter: false, elderNoted: true, planted: true, boardQuest: true, vibeulonsFromQuests: 3 })
    expect(db.customBar.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { creatorId: 'p1', plantSnapshot: { path: ['source'], equals: 'elder_book_quest' } } }),
    )
  })

  it('a guest has no server facts', async () => {
    expect(await firstHourServerFacts({} as never, null)).toEqual(NO_SERVER_FACTS)
  })
})
