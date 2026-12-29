/** A read-only Surveyor receipt for one board-edge snapshot. It never claims coverage of other stores. */
import { createHash } from 'node:crypto'
import { exportGraphPage, type GraphExportPage, type SubgraphReader } from './subgraph'

export const SURVEYOR_COVERAGE_VERSION = 'surveyor-board-edges-v1'

export interface EdgeCoverageReceipt {
  version: typeof SURVEYOR_COVERAGE_VERSION
  scope: 'board_edges'
  status: 'complete' | 'partial'
  worldCoverage: 'partial'
  snapshotAt: string | null
  pages: number
  rawEdges: number
  typedEdges: number
  omitted: number
  redacted: number
  distinctTypedNodes: number
  digest: string
  nextCursor: string | null
  unknowns: string[]
}

/** Verify a consecutive cursor chain. A terminal page establishes only board-edge traversal. */
export function reconcileGraphPages(pages: GraphExportPage[]): EdgeCoverageReceipt {
  const unknowns: string[] = []
  const digest = createHash('sha256')
  const nodes = new Set<string>(), edges = new Set<string>()
  let rawEdges = 0, typedEdges = 0, omitted = 0, redacted = 0, accepted = 0
  let expected: string | null = null, snapshotAt: string | null = null, terminal = false
  for (const page of pages) {
    if (terminal) { unknowns.push('pages follow the terminal page'); break }
    if (page.cursor !== expected) { unknowns.push(`page ${accepted + 1} breaks the cursor chain`); break }
    if (snapshotAt !== null && page.snapshotAt !== snapshotAt) { unknowns.push(`page ${accepted + 1} changed snapshot`); break }
    if (page.coverage.scope !== 'board_edges' || page.coverage.metadata !== 'current_at_read'
      || page.coverage.rawEdges < page.coverage.includedEdges
      || page.coverage.includedEdges !== page.graph.edges.length
      || page.coverage.omitted !== page.omitted.length || page.coverage.redacted !== page.redacted
      || page.hasMore !== Boolean(page.nextCursor)
      || page.coverage.status !== (page.hasMore ? 'partial' : 'terminal_page')) {
      unknowns.push(`page ${accepted + 1} has an inconsistent coverage receipt`); break
    }
    const keys = page.graph.edges.map(e => `${e.src}|${e.dst}|${e.kind}|${e.source}`)
    if (keys.some(k => edges.has(k)) || new Set(keys).size !== keys.length) {
      unknowns.push(`page ${accepted + 1} repeats a typed edge`); break
    }
    keys.forEach(k => edges.add(k))
    page.graph.nodes.forEach(n => nodes.add(n.id))
    digest.update(JSON.stringify({ cursor: page.cursor, nextCursor: page.nextCursor, rawEdges: page.coverage.rawEdges,
      edges: keys, omitted: page.omitted, redacted: page.redacted }))
    snapshotAt = page.snapshotAt
    expected = page.nextCursor
    terminal = !page.hasMore
    accepted++
    rawEdges += page.coverage.rawEdges
    typedEdges += page.coverage.includedEdges
    omitted += page.coverage.omitted
    redacted += page.coverage.redacted
  }
  if (!terminal && !unknowns.length) unknowns.push(pages.length ? 'cursor chain has not reached a terminal page' : 'no pages read')
  return { version: SURVEYOR_COVERAGE_VERSION, scope: 'board_edges', status: terminal && !unknowns.length ? 'complete' : 'partial',
    worldCoverage: 'partial', snapshotAt, pages: accepted, rawEdges, typedEdges, omitted, redacted,
    distinctTypedNodes: nodes.size, digest: digest.digest('hex'), nextCursor: terminal ? null : expected, unknowns }
}

/** Execute a bounded read through the existing graph reader. A budget exit stays partial and resumable. */
export async function runGraphCoverage(reader: SubgraphReader, opts: { pageSize?: number; maxPages?: number; snapshotAt?: Date } = {}): Promise<EdgeCoverageReceipt> {
  const pageSize = opts.pageSize ?? 100, maxPages = opts.maxPages ?? 250
  if (!Number.isInteger(maxPages) || maxPages < 1 || maxPages > 1000) throw new Error('maxPages must be 1..1000')
  const pages: GraphExportPage[] = []
  let cursor: string | undefined
  for (let i = 0; i < maxPages; i++) {
    let page: GraphExportPage
    try { page = await exportGraphPage(reader, pageSize, cursor, opts.snapshotAt) }
    catch (error) {
      const receipt = reconcileGraphPages(pages)
      return { ...receipt, status: 'partial', unknowns: [...receipt.unknowns,
        `page ${i + 1} read failed: ${error instanceof Error ? error.message : String(error)}`] }
    }
    pages.push(page)
    if (!page.hasMore) break
    cursor = page.nextCursor ?? undefined
  }
  return reconcileGraphPages(pages)
}
