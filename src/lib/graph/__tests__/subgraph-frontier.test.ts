import { describe, expect, it } from 'vitest'
import { MAX_NODES, subgraph, type BoardEdge, type SubgraphReader } from '../subgraph'

/** One record that 600 rows answer: more than a subgraph holds. */
const star: BoardEdge[] = Array.from({ length: 600 }, (_, i) => ({ from: `row:r${i}`, to: 'record:hub', kind: 'answers', source: 'row', createdAt: '2026-12-30T00:00:00Z' }))
const reader: SubgraphReader = {
  edgesTouching: async nodes => star.filter(e => nodes.includes(e.from) || nodes.includes(e.to)),
  allEdges: async limit => star.slice(0, limit),
  docs: async () => new Map(),
}

describe('subgraph frontier', () => {
  it('2026-12-30: a cut subgraph names how many nodes it left out and where to walk on from', async () => {
    const got = await subgraph('record:hub', 1, reader)
    expect(got.truncated).toBe(true)
    expect(got.frontier?.count).toBe(601 - MAX_NODES)
    expect(got.frontier?.nodes.every(n => n.startsWith('row:'))).toBe(true)
  })

  it('an uncut subgraph has no frontier', async () => {
    expect((await subgraph('row:r1', 1, reader)).frontier).toBeUndefined()
  })
})
