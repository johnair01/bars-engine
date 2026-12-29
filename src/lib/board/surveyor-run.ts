/** One read-only Surveyor run over existing graph, move/award, queue, and native move seams. */
import type { PrismaClient } from '@prisma/client'
import type { EdgeCoverageReceipt } from '@/lib/graph/surveyor-coverage'
import { nextMove } from './move-rules'
import { projectMoveAwards, type ProvenanceReceipt } from './surveyor-provenance'

export interface SurveyorRunReceipt {
  version: 'surveyor-run-v1'
  ticket: string
  at: string
  status: 'bounded_complete' | 'partial'
  worldCoverage: 'partial'
  graph: EdgeCoverageReceipt
  provenance: ProvenanceReceipt
  nativeNext: { frame: string; next: string; needs: string[] } | null
  queue: { yours: { do: string; ref: string } | null; mine: { do: string; ref: string } | null; unseen: string[] } | null
  unknowns: string[]
}

export function assembleSurveyorRun(input: Omit<SurveyorRunReceipt, 'version' | 'status' | 'worldCoverage' | 'unknowns'>): SurveyorRunReceipt {
  const unknowns = [
    ...input.graph.unknowns.map(x => `graph: ${x}`),
    ...input.provenance.errors.map(x => `provenance: ${x}`),
    ...(input.provenance.nextSeq ? ['provenance: source traversal has unread pages'] : []),
    ...(!input.nativeNext ? ['native next_move unavailable'] : []),
    ...(!input.queue ? ['queue snapshot unavailable'] : input.queue.unseen.map(x => `queue: ${x}`)),
  ]
  return { version: 'surveyor-run-v1', ...input, worldCoverage: 'partial',
    status: input.graph.status === 'complete' && input.provenance.status === 'complete' && input.nativeNext && input.queue && !unknowns.length
      ? 'bounded_complete' : 'partial', unknowns }
}

/** A DB-backed run for an authorized worker. It does not save, award, claim, or change a ticket. */
export async function readSurveyorRun(db: PrismaClient, args: { ticket: string; since: Date; until: Date; lane?: string;
  graphMaxPages?: number; recordMaxPages?: number }): Promise<SurveyorRunReceipt> {
  const [{ serverSubgraphReader }, { runGraphCoverage }, { readMoveAwards }, { readLedger }, { readWhatsNext }] = await Promise.all([
    import('@/lib/graph/subgraph-db'), import('@/lib/graph/surveyor-coverage'), import('./surveyor-provenance'),
    import('./move-log'), import('./whats-next-db'),
  ])
  const [graph, provenance, ledger, queue] = await Promise.all([
    runGraphCoverage(serverSubgraphReader(db), { maxPages: args.graphMaxPages, snapshotAt: args.until }),
    readMoveAwards(db, args.since, args.until, args.recordMaxPages).catch(error =>
      projectMoveAwards([], { since: args.since.toISOString(), until: args.until.toISOString(), highwaterSeq: '0' },
        '0', [`source read failed: ${error instanceof Error ? error.message : String(error)}`])),
    readLedger(db, args.ticket).then(records => nextMove(records)).catch(() => null),
    readWhatsNext(db, { lane: args.lane ?? 'chatgpt' }).catch(() => null),
  ])
  return assembleSurveyorRun({ ticket: args.ticket, at: new Date().toISOString(), graph, provenance,
    nativeNext: ledger, queue: queue && { yours: queue.yours && { do: queue.yours.do, ref: queue.yours.ref },
      mine: queue.mine && { do: queue.mine.do, ref: queue.mine.ref }, unseen: queue.unseen } })
}
