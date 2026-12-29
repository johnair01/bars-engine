import { describe, expect, it } from 'vitest'
import { assembleSurveyorRun } from '../surveyor-run'
import type { EdgeCoverageReceipt } from '@/lib/graph/surveyor-coverage'
import type { ProvenanceReceipt } from '../surveyor-provenance'

const graph: EdgeCoverageReceipt = { version: 'surveyor-board-edges-v1', scope: 'board_edges', status: 'complete',
  worldCoverage: 'partial', snapshotAt: '2025-01-01T00:00:00.000Z', pages: 1, rawEdges: 1, typedEdges: 1,
  omitted: 0, redacted: 0, distinctTypedNodes: 2, digest: 'a'.repeat(64), nextCursor: null, unknowns: [] }
const provenance: ProvenanceReceipt = { version: 'surveyor-move-award-v1', source: 'board_saves', status: 'complete',
  window: { since: '2025-01-01T00:00:00.000Z', until: '2025-01-02T00:00:00.000Z', highwaterSeq: '10' },
  readSaves: 1, distinctMoves: 1, distinctAwards: 0, humanReports: 0, mintedVibeulons: 0, entries: [],
  unknown: { target: 0, move: 0, ticket: 0, quest: 0, worker: 0, workerClass: 0 }, nextSeq: null, errors: [] }
const input = { ticket: 'ticket-1', at: '2025-01-02T00:00:00.000Z', graph, provenance,
  nativeNext: { frame: 'root', next: 'showUp', needs: ['shows'] },
  queue: { yours: null, mine: { do: 'Read the receipt', ref: 'ticket:ticket-1' }, unseen: [] } }

describe('Surveyor run receipt', () => {
  it('composes the existing read seams without claiming world coverage', () => {
    expect(assembleSurveyorRun(input)).toMatchObject({ status: 'bounded_complete', worldCoverage: 'partial',
      nativeNext: { next: 'showUp' }, unknowns: [] })
  })
  it('preserves unavailable queue and incomplete graph as unknown', () => {
    const result = assembleSurveyorRun({ ...input, graph: { ...graph, status: 'partial', unknowns: ['missing page'] }, queue: null })
    expect(result.status).toBe('partial')
    expect(result.unknowns).toContain('graph: missing page')
    expect(result.unknowns).toContain('queue snapshot unavailable')
  })
})
