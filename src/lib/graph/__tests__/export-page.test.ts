import { describe, expect, it } from 'vitest'
import { exportGraphPage, type BoardEdge, type SubgraphReader, type GraphExportPage } from '../subgraph'

type Row = BoardEdge & { id: string; retiredAt?: Date | null }
const at = new Date('2025-01-01T00:00:00.123Z')
const rows: Row[] = [
  { id: 'a', from: 'ticket:a', to: 'ticket:b', kind: 'blocks', source: 'board', createdAt: at },
  { id: 'b', from: 'ticket:b', to: 'ticket:c', kind: 'blocks', source: 'board', createdAt: at },
  { id: 'c', from: 'bar:c', to: 'ticket:c', kind: 'cites', source: 'board', createdAt: at },
  { id: 'd', from: 'ticket:c', to: 'ticket:d', kind: 'blocks', source: 'board', createdAt: at },
  { id: 'e', from: 'ticket:d', to: 'ticket:e', kind: 'blocks', source: 'board', createdAt: at },
]
const reader: SubgraphReader = {
  edgesTouching: async () => [],
  allEdges: async () => [],
  docs: async nodes => new Map(nodes.map(n => [n, { title: n }])),
  edgePage: async (asOf, after, take) => rows
    .filter(e => new Date(e.createdAt) <= asOf && (!e.retiredAt || e.retiredAt > asOf))
    .filter(e => !after || new Date(e.createdAt) > after.createdAt
      || (new Date(e.createdAt).getTime() === after.createdAt.getTime() && e.id > after.id))
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id.localeCompare(b.id))
    .slice(0, take),
}

describe('paged graph export coverage', () => {
  it('walks tied timestamps without gaps or repeats and labels each bounded receipt', async () => {
    const pages: GraphExportPage[] = []
    let cursor: string | undefined
    do {
      const page = await exportGraphPage(reader, 2, cursor)
      pages.push(page)
      cursor = page.nextCursor ?? undefined
    } while (cursor)
    expect(pages.map(p => p.coverage.rawEdges)).toEqual([2, 2, 1])
    expect(pages.map(p => p.coverage.status)).toEqual(['partial', 'partial', 'terminal_page'])
    expect(pages.every(p => p.coverage.scope === 'board_edges' && p.coverage.metadata === 'current_at_read')).toBe(true)
    expect(pages.every(p => p.snapshotAt === pages[0].snapshotAt)).toBe(true)
    expect(pages[1].cursor).toBe(pages[0].nextCursor)
    expect(pages[2].cursor).toBe(pages[1].nextCursor)
    expect(pages.flatMap(p => p.graph.edges.map(e => `${e.src}|${e.dst}`))).toEqual([
      'council:ticket:a|council:ticket:b', 'council:ticket:b|council:ticket:c',
      'council:ticket:c|council:ticket:d', 'council:ticket:d|council:ticket:e',
    ])
    expect(pages.reduce((n, p) => n + p.coverage.omitted, 0)).toBeGreaterThan(0)
  })

  it('excludes later inserts and retains edges retired after the snapshot', async () => {
    const first = await exportGraphPage(reader, 2)
    rows.push({ id: 'f', from: 'ticket:e', to: 'ticket:f', kind: 'blocks', source: 'board',
      createdAt: new Date(Date.parse(first.snapshotAt) + 1000) })
    rows[2].retiredAt = new Date(Date.parse(first.snapshotAt) + 1000)
    try {
      const second = await exportGraphPage(reader, 2, first.nextCursor!)
      const third = await exportGraphPage(reader, 2, second.nextCursor!)
      expect(second.coverage.rawEdges).toBe(2)
      expect(third.coverage.rawEdges).toBe(1)
      expect(third.hasMore).toBe(false)
    } finally {
      rows.pop()
      rows[2].retiredAt = null
    }
  })

  it('rejects invalid cursor and out-of-range page size', async () => {
    await expect(exportGraphPage(reader, 0)).rejects.toThrow('pageSize')
    await expect(exportGraphPage(reader, 2, 'not-a-cursor')).rejects.toThrow('invalid graph export cursor')
  })
})
