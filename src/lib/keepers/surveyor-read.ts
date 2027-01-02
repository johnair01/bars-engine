/** Server-side read of the existing ticket, move, worker and graph authorities. No writes. */
import { db } from '@/lib/db'
import { ledgerPrefix } from '../board/move-log'
import { blockSnapshot } from '../board/bottlenecks-db'
import { neighbours } from '../board/edges-db'
import { contractOf, contractGaps, laneTakes } from '../work/contract'
import { claimPosition } from '../work/loop-position'
import { calledBy } from '../work/worker'
import { surveyPlot, type SurveyRecords } from './surveyor'

export const PAGE_SIZE = 12
export const STATES = ['active', 'all', 'ready', 'claimed', 'held', 'done', 'failed'] as const
export type SurveyState = typeof STATES[number]
const LEDGER_LIMIT = 500

async function readRecords(id: string): Promise<SurveyRecords> {
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { startsWith: ledgerPrefix(id) } },
    orderBy: [{ receivedAt: 'asc' }, { docId: 'asc' }],
    select: { docId: true, saveId: true }, take: LEDGER_LIMIT + 1,
  })
  if (heads.length > LEDGER_LIMIT) return { records: {}, incomplete: ['Move ledger exceeds the read limit.'] }
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  const missing = heads.filter(h => !byId.has(h.saveId))
  return { records: Object.fromEntries(heads.map(h => [h.docId, byId.get(h.saveId)])),
    incomplete: missing.map(h => `Missing receipt: ${h.docId}`) }
}

export async function readSurveyor(lane: string | undefined, state: SurveyState, page: number) {
  const now = new Date(), asOf = now.toISOString().slice(0, 10)
  const where = { ...(lane ? { lane } : {}), ...(state === 'all' ? {} :
    { state: state === 'active' ? { in: ['ready', 'claimed', 'held'] } : state }) }
  const [total, rows, counts] = await Promise.all([
    db.workTicket.count({ where }),
    db.workTicket.findMany({ where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
    db.workTicket.groupBy({ by: ['lane', 'state'], _count: { _all: true } }),
  ])
  const seeds = rows.map(t => `ticket:${t.id}`)
  // The existing blocker reader also knows whether done work actually shipped, and declared dependencies.
  const snapshot = rows.length ? await blockSnapshot(seeds).catch(() => null) : null
  const plots = await Promise.all(rows.map(async t => {
    const node = `ticket:${t.id}`
    const [records, claim, serves] = await Promise.all([
      readRecords(t.id).catch(() => ({ records: {}, incomplete: ['Move ledger unavailable.'] })),
      db.workLoopClaim.findFirst({ where: { ticketId: t.id, status: 'active' },
        orderBy: { claimedAt: 'desc' }, select: { id: true, lane: true, claimant: true, leaseUntil: true } }),
      neighbours(node, { direction: 'out', kind: 'serves', limit: 100 }).catch(() => null),
    ])
    const [begin, position] = claim ? await Promise.all([
      db.workLoopReceipt.findFirst({ where: { claimId: claim.id, kind: 'begin' }, select: { evidence: true } }),
      claimPosition(db, claim.id, now),
    ]) : [null, null]
    const contract = contractOf(t.basis, t.brief)
    const waits = (t.basis as { waits?: { holdReason?: unknown } } | null)?.waits
    const holdReason = typeof waits?.holdReason === 'string' ? waits.holdReason : null
    const edges = snapshot?.edges.filter(e => e.to === node || e.from === node) ?? []
    const describe = (n: string) => ({ node: n, title: snapshot?.titles.get(n) ?? n, open: snapshot?.open(n) ?? null })
    const incoming = edges.filter(e => e.to === node).map(e => describe(e.from))
    const outgoing = edges.filter(e => e.from === node).map(e => describe(e.to))
    const blockerTickets = await db.workTicket.findMany({
      where: { id: { in: incoming.filter(e => e.node.startsWith('ticket:')).map(e => e.node.slice(7)) } },
      select: { id: true, lane: true },
    })
    return { id: t.id, title: t.title, lane: t.lane, state: t.state, holdReason, claimedBy: t.claimedBy,
      gaps: contractGaps(contract), laneEligible: laneTakes(t.lane, contract),
      ...surveyPlot({ id: t.id, title: t.title, state: t.state, doneAt: t.doneAt?.toISOString() ?? null }, records, asOf),
      claim: claim ? { lane: claim.lane, holder: claim.claimant, live: claim.leaseUntil > now, worker: calledBy(begin?.evidence)?.worker ?? null,
        stage: position?.stage ?? null } : null,
      blockers: incoming.map(e => ({ ...e, lane: blockerTickets.find(b => `ticket:${b.id}` === e.node)?.lane ?? null })),
      unblocks: outgoing, serves,
      graphIncomplete: snapshot ? snapshot.incomplete : ['Blocker graph unavailable.'],
    }
  }))
  return { asOf: now.toISOString(), total, plots, counts }
}
