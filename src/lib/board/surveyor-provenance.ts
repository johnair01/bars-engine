/** Read-only, explicit move/award provenance. Missing links remain unknown. */
import type { PrismaClient } from '@prisma/client'

export interface SurveyRecord { docId: string; data: unknown; seq: bigint }
export interface ProvenanceEntry {
  awardId: string
  vibeulonIds: string[]
  target: string | null
  moveId: string | null
  ticketId: string | null
  questId: string | null
  workerId: string | null
  workerClass: string | null
}
export interface ProvenanceReceipt {
  version: 'surveyor-move-award-v1'
  status: 'complete' | 'partial'
  source: 'board_saves'
  window: { since: string; until: string; highwaterSeq: string }
  readSaves: number
  distinctMoves: number
  distinctAwards: number
  humanReports: number
  mintedVibeulons: number
  entries: ProvenanceEntry[]
  unknown: { target: number; move: number; ticket: number; quest: number; worker: number; workerClass: number }
  nextSeq: string | null
  errors: string[]
}

const object = (x: unknown): Record<string, unknown> => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {}
const string = (x: unknown) => typeof x === 'string' && x.trim() ? x.trim() : null
const links = (d: unknown) => Array.isArray(object(d).links) ? (object(d).links as unknown[]).map(object) : []
const link = (d: unknown, kind: string) => links(d).map(l => string(l.to)).find(x => x?.startsWith(`${kind}:`)) ?? null

/** No lane-to-worker or worker-to-class inference; each field needs its persisted source. */
export function projectMoveAwards(records: SurveyRecord[], window: ProvenanceReceipt['window'], nextSeq: string | null,
  errors: string[] = []): ProvenanceReceipt {
  const issues = [...errors]
  const latest = new Map<string, SurveyRecord>()
  for (const row of records) if (!latest.has(row.docId) || latest.get(row.docId)!.seq < row.seq) latest.set(row.docId, row)
  const moves = new Map([...latest.values()].filter(r => r.docId.startsWith('move-')).map(r => [r.docId, r]))
  const awards = [...latest.values()].filter(r => r.docId.startsWith('award-'))
  const entries: ProvenanceEntry[] = []
  const seenVibeulons = new Set<string>()
  let humanReports = 0
  for (const award of awards) {
    const p = object(object(award.data).provenance), charge = object(p.charge), reporter = object(charge.reporter)
    if (reporter.kind !== 'player') continue
    humanReports++
    const allIds = Array.isArray(p.vibeulons) ? p.vibeulons.map(v => string(object(v).id)).filter((v): v is string => !!v) : []
    for (const id of allIds) if (seenVibeulons.has(id) || allIds.indexOf(id) !== allIds.lastIndexOf(id))
      issues.push(`duplicate vibeulon id ${id} in ${award.docId}`)
    const vibeulonIds = [...new Set(allIds)].filter(id => !seenVibeulons.has(id))
    vibeulonIds.forEach(id => seenVibeulons.add(id))
    const directMove = links(award.data).map(l => string(l.to)).find(x => x?.startsWith('record:move-'))?.slice('record:'.length)
    const move = directMove && moves.has(directMove) ? moves.get(directMove)! : null
    const mp = object(object(move?.data).provenance)
    const ticketId = string(mp.ticket) ?? link(award.data, 'ticket')?.slice('ticket:'.length) ?? null
    entries.push({ awardId: award.docId, vibeulonIds,
      target: string(links(award.data).find(l => l.kind === 'cites')?.to),
      moveId: move?.docId ?? null, ticketId, questId: link(award.data, 'quest')?.slice('quest:'.length) ?? null,
      workerId: string(mp.agentPlayerId), workerClass: string(mp.workerClass) })
  }
  const unknown = { target: 0, move: 0, ticket: 0, quest: 0, worker: 0, workerClass: 0 }
  for (const e of entries) for (const key of Object.keys(unknown) as (keyof typeof unknown)[])
    if (!e[({ target: 'target', move: 'moveId', ticket: 'ticketId', quest: 'questId', worker: 'workerId', workerClass: 'workerClass' } as const)[key]]) unknown[key]++
  return { version: 'surveyor-move-award-v1', source: 'board_saves', window, status: nextSeq || issues.length ? 'partial' : 'complete',
    readSaves: records.length, distinctMoves: moves.size, distinctAwards: awards.length, humanReports,
    mintedVibeulons: seenVibeulons.size, entries, unknown, nextSeq, errors: [...new Set(issues)] }
}

/** Keyset read of saved move and award documents in one bounded receipt window. */
export async function readMoveAwards(db: PrismaClient, since: Date, until: Date, maxPages = 50, pageSize = 200): Promise<ProvenanceReceipt> {
  if (!(since < until) || !Number.isInteger(maxPages) || maxPages < 1 || maxPages > 1000
    || !Number.isInteger(pageSize) || pageSize < 1 || pageSize > 500) throw new Error('invalid Surveyor window or page budget')
  const highwater = await db.boardSave.findFirst({ where: { board: 'council', receivedAt: { lte: until } },
    orderBy: { seq: 'desc' }, select: { seq: true } })
  const upper = highwater?.seq ?? BigInt(0)
  const records: SurveyRecord[] = [], errors: string[] = []
  let after = BigInt(0), more = false
  for (let i = 0; i < maxPages; i++) {
    try {
      const rows = await db.boardSave.findMany({ where: { board: 'council', collection: 'records',
        docId: { startsWith: 'move-' }, seq: { gt: after, lte: upper }, receivedAt: { gte: since, lte: until } },
        select: { docId: true, data: true, seq: true }, orderBy: { seq: 'asc' }, take: pageSize + 1 })
      // Award records share the same sequence, so a second prefix scan cannot silently be omitted.
      const awardRows = await db.boardSave.findMany({ where: { board: 'council', collection: 'records',
        docId: { startsWith: 'award-' }, seq: { gt: after, lte: upper }, receivedAt: { gte: since, lte: until } },
        select: { docId: true, data: true, seq: true }, orderBy: { seq: 'asc' }, take: pageSize + 1 })
      const ordered = [...rows, ...awardRows].sort((a, b) => a.seq < b.seq ? -1 : a.seq > b.seq ? 1 : 0)
      const page = ordered.slice(0, pageSize)
      records.push(...page)
      more = ordered.length > pageSize
      if (!more) break
      after = page[page.length - 1].seq
    } catch (error) { errors.push(`source page ${i + 1} failed: ${error instanceof Error ? error.message : String(error)}`); more = true; break }
  }
  return projectMoveAwards(records, { since: since.toISOString(), until: until.toISOString(), highwaterSeq: upper.toString() },
    more ? after.toString() : null, errors)
}
