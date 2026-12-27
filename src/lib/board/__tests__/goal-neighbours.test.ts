import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db', () => ({ db: {} }))
import { neighbours } from '../edges-db'

// The live split of 2026-12-22: 35 links on the goal's row id, 6 on its stable key, and neither read showed the other's.
const GOAL = { id: 'g-row', stableKey: 'g-key', playerId: 'p', title: 'NPC agents can take every step' }
const EDGES = [
  { fromNode: 'ticket:atlas', toNode: 'goal:g-key', kind: 'serves', source: 'ticket' },
  { fromNode: 'ticket:village', toNode: 'goal:g-row', kind: 'serves', source: 'ticket' },
  { fromNode: 'ticket:both', toNode: 'goal:g-row', kind: 'serves', source: 'ticket' },
  { fromNode: 'ticket:both', toNode: 'goal:g-key', kind: 'serves', source: 'ticket' },
  { fromNode: 'ticket:other', toNode: 'goal:unrelated', kind: 'serves', source: 'ticket' },
]
const hit = (w: unknown, v: string) => (typeof w === 'string' ? w === v : w && typeof w === 'object' ? (w as { in: string[] }).in.includes(v) : true)
const db = {
  lensGoal: { findFirst: async ({ where }: { where: { OR: { id?: string; stableKey?: string }[] } }) =>
    where.OR.some(o => o.id === GOAL.id || o.stableKey === GOAL.stableKey) ? GOAL : null },
  boardEdge: { findMany: async ({ where }: { where: { fromNode?: unknown; toNode?: unknown } }) =>
    EDGES.filter(e => (where.fromNode === undefined || hit(where.fromNode, e.fromNode)) && (where.toNode === undefined || hit(where.toNode, e.toNode))) },
} as never

describe('a goal answers for both its ids', () => {
  it('gives the same links from the row id and the stable key, each once', async () => {
    const byId = await neighbours('goal:g-row', {}, db), byKey = await neighbours('goal:g-key', {}, db)
    expect(byId).toEqual(byKey)
    expect(byId.map(l => l.node).sort()).toEqual(['ticket:atlas', 'ticket:both', 'ticket:village'])
  })
  it('leaves the stored edge as written, so the ticket still names the id it was given', async () => {
    expect(await neighbours('ticket:atlas', { direction: 'out' }, db)).toEqual([{ node: 'goal:g-key', kind: 'serves', direction: 'out', source: 'ticket' }])
  })
  it('reads an unknown goal under the one id it was given', async () => {
    expect((await neighbours('goal:unrelated', {}, db)).map(l => l.node)).toEqual(['ticket:other'])
  })
})
