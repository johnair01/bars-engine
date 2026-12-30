import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { droppedBlocks, WAITS_SOURCE } from '../edges-write'

const edge = (id: string, fromNode: string, toNode: string, source = 'mcp') => ({ id, fromNode, toNode, source })
const db = {
  boardEdge: { findMany: async ({ where }: { where: { fromNode: { in: string[] } } }) => [
    edge('named', 'record:crux', 'ticket:weeding'),
    edge('dropped', 'record:crux', 'ticket:planting'),
    edge('held', 'record:crux', 'ticket:waiting'),
    edge('hold', 'record:crux', 'ticket:other', WAITS_SOURCE),
    edge('silent', 'record:nolinks', 'ticket:planting'),
  ].filter(e => where.fromNode.in.includes(e.fromNode)) },
  workTicket: { findMany: async () => [{ id: 'planting', basis: {} }, { id: 'waiting', basis: { waits: { on: ['record:crux'] } } }] },
} as never

describe('droppedBlocks', () => {
  it('names only the links the record dropped and nothing else holds', async () => {
    const records = new Map<string, Record<string, unknown>>([
      ['record:crux', { links: [{ to: 'ticket:weeding', kind: 'blocks' }] }],
      ['record:nolinks', { body: 'a receipt' }],
    ])
    expect((await droppedBlocks(db, records)).map(e => e.id)).toEqual(['dropped'])
  })
})
