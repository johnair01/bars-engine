import { describe, expect, it } from 'vitest'
import { exportGraphPage, type GraphExportPage, type SubgraphReader } from '../subgraph'
import { reconcileGraphPages, runGraphCoverage } from '../surveyor-coverage'

const at = new Date('2025-01-01T00:00:00.123Z')
const rows = Array.from({ length: 5 }, (_, i) => ({ id: String(i), from: `ticket:${i}`, to: `ticket:${i + 1}`,
  kind: 'blocks', source: 'fixture', createdAt: at }))
const reader: SubgraphReader = {
  edgesTouching: async () => [], allEdges: async () => [],
  docs: async () => new Map(),
  edgePage: async (asOf, after, take) => rows.filter(e => e.createdAt <= asOf && (!after || e.id > after.id)).slice(0, take),
}

async function pages(): Promise<GraphExportPage[]> {
  const first = await exportGraphPage(reader, 2)
  const second = await exportGraphPage(reader, 2, first.nextCursor!)
  return [first, second, await exportGraphPage(reader, 2, second.nextCursor!)]
}

describe('Surveyor board-edge coverage', () => {
  it('executes all pages and keeps world coverage partial', async () => {
    const receipt = await runGraphCoverage(reader, { pageSize: 2, snapshotAt: new Date('2025-01-02T00:00:00.000Z') })
    expect(receipt).toMatchObject({ status: 'complete', worldCoverage: 'partial', scope: 'board_edges',
      pages: 3, rawEdges: 5, typedEdges: 5, omitted: 0, nextCursor: null, unknowns: [] })
    expect(receipt.digest).toMatch(/^[a-f0-9]{64}$/)
    expect(receipt.snapshotAt).toBe('2025-01-02T00:00:00.000Z')
  })

  it('reports a bounded unfinished run as partial with its resume cursor', async () => {
    const receipt = await runGraphCoverage(reader, { pageSize: 2, maxPages: 1 })
    expect(receipt.status).toBe('partial')
    expect(receipt.rawEdges).toBe(2)
    expect(receipt.nextCursor).toBeTruthy()
    expect(receipt.unknowns).toContain('cursor chain has not reached a terminal page')
  })

  it('keeps a failed read partial and names the failed page', async () => {
    const failed: SubgraphReader = { ...reader, edgePage: async (asOf, after, take) => {
      if (after) throw new Error('source unavailable')
      return reader.edgePage!(asOf, after, take)
    } }
    const receipt = await runGraphCoverage(failed, { pageSize: 2 })
    expect(receipt.status).toBe('partial')
    expect(receipt.pages).toBe(1)
    expect(receipt.nextCursor).toBeTruthy()
    expect(receipt.unknowns).toContain('page 2 read failed: source unavailable')
  })

  it('refuses a missing page, changed snapshot, duplicate edge, and false counts', async () => {
    const [a, b, c] = await pages()
    expect(reconcileGraphPages([a, c]).unknowns).toContain('page 2 breaks the cursor chain')
    expect(reconcileGraphPages([a, { ...b, snapshotAt: '2025-01-02T00:00:00.000Z' }, c]).unknowns)
      .toContain('page 2 changed snapshot')
    expect(reconcileGraphPages([a, { ...b, graph: { ...b.graph, edges: a.graph.edges } }, c]).status).toBe('partial')
    expect(reconcileGraphPages([a, { ...b, coverage: { ...b.coverage, rawEdges: 1 } }, c]).status).toBe('partial')
  })
})
