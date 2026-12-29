/** A fixed cross-client fixture; no live Council state or invented award is implied. */
import { runGraphCoverage } from '@/lib/graph/surveyor-coverage'
import type { SubgraphReader } from '@/lib/graph/subgraph'
import { projectMoveAwards } from './surveyor-provenance'
import { assembleSurveyorRun } from './surveyor-run'

export async function fixtureSurveyorRun() {
  const at = new Date('2025-01-01T00:00:00.123Z')
  const snapshotAt = new Date('2025-01-02T00:00:00.000Z')
  const edges = Array.from({ length: 5 }, (_, i) => ({ id: String(i), from: `ticket:${i}`, to: `ticket:${i + 1}`,
    kind: 'blocks', source: 'fixture', createdAt: at }))
  const reader: SubgraphReader = {
    edgesTouching: async () => [], allEdges: async () => [], docs: async () => new Map(),
    edgePage: async (asOf, after, take) => edges.filter(e => e.createdAt <= asOf && (!after || e.id > after.id)).slice(0, take),
  }
  const graph = await runGraphCoverage(reader, { pageSize: 2, snapshotAt })
  const provenance = projectMoveAwards([
    { docId: 'move-fixture-1', seq: BigInt(1), data: { provenance: { source: 'log_move', move: 'showUp',
      ticket: 'fixture-ticket', agentPlayerId: 'fixture-worker' } } },
    { docId: 'award-fixture-1', seq: BigInt(2), data: { links: [{ to: 'record:move-fixture-1', kind: 'cites' }],
      provenance: { charge: { reporter: { kind: 'player' } }, vibeulons: [{ id: 'fixture-v1' }] } } },
  ], { since: at.toISOString(), until: snapshotAt.toISOString(), highwaterSeq: '2' }, null)
  return assembleSurveyorRun({ ticket: 'fixture-ticket', at: snapshotAt.toISOString(), graph, provenance,
    nativeNext: { frame: 'root', next: 'showUp', needs: ['shows'] },
    queue: { yours: null, mine: { do: 'Inspect fixture', ref: 'ticket:fixture-ticket' }, unseen: [] } })
}
