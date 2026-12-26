import type { Prisma, PrismaClient } from '@prisma/client'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { conceptGate } from './concept-art'
import { EXECUTION_LANE } from './execution-fence'
import { dryLanes, pushTicket, unholdTicket } from './queue'
import { carriedKeys, type TicketDraft } from './ticket'

/**
 * @file One answer, one ticket (ticket cmy3hvr6p0spr9o992dbin46b). His yes to ship batch 3 filed a second ticket beside
 * the batch ticket that had waited for it, and two chats built the same batch (2026-12-25). A question may now name its
 * `carrier`: the ticket that carries out whatever he answers. His answer wakes that ticket, with what he chose on it,
 * and files nothing. `waitsOn` still means only "waits for": other tickets may wait on the same question and stay held.
 */

type Carrier = { sourceKey: string; state: string; lane: string; lanes: string[]; result: string | null }

/** The answers already on their carrier ticket, by source key, for the reads that look a ticket up by the answer's key. */
export async function carriedTickets(db: PrismaClient, drafts: TicketDraft[]): Promise<Map<string, Carrier>> {
  const ids = [...new Set(drafts.flatMap(d => d.carrier ?? []))]
  if (!ids.length) return new Map()
  const found = await db.workTicket.findMany({ where: { id: { in: ids }, lane: { not: EXECUTION_LANE } }, select: { state: true, lane: true, lanes: true, result: true, basis: true } })
  return new Map(found.flatMap(t => carriedKeys(t.basis).map(k => [k, { sourceKey: k, state: t.state, lane: t.lane, lanes: t.lanes, result: t.result }] as const)))
}

/** Put his answer on the ticket that carries it. Null when that ticket cannot take it, so the caller files one instead. */
async function carry(db: PrismaClient, draft: TicketDraft, now: Date) {
  if (!draft.carrier) return null
  const t = await db.workTicket.findUnique({ where: { id: draft.carrier } })
  if (!t || t.lane === EXECUTION_LANE) return null
  if (carriedKeys(t.basis).includes(draft.sourceKey)) return { ticket: t, created: false, carried: false }
  if (!['ready', 'held', 'claimed'].includes(t.state)) return null
  // A held ticket that could not be lifted would keep his answer where no worker claims it.
  if (t.state === 'held' && (conceptGate(t.basis) || (await dryLanes(db, now)).has(t.lane))) return null
  const basis = (t.basis ?? {}) as { rows?: unknown; carried?: unknown }
  const rows = Array.isArray(basis.rows) ? basis.rows : []
  // Conditional on the state that was read. The claim's own fields are not touched, so a chat that holds the ticket keeps it.
  const put = await db.workTicket.updateMany({ where: { id: t.id, state: t.state, updatedAt: t.updatedAt }, data: {
    brief: `${t.brief}\n\n---\nHis answer (${now.toISOString()}):\n${draft.brief}`,
    basis: { ...basis, rows: [...new Set([...rows, ...draft.basis.rows])], carried: [...(Array.isArray(basis.carried) ? basis.carried : []),
      { key: draft.sourceKey, answer: draft.basis.answer, label: draft.basis.label, steer: draft.basis.steer, at: now.toISOString() }] } as Prisma.InputJsonValue } })
  if (put.count !== 1) return 'moved' as const
  if (t.state === 'held') await unholdTicket(db, t.id, `answer:${draft.basis.rows[0] ?? ''}`, now)
  const ticket = await db.workTicket.findUniqueOrThrow({ where: { id: t.id } })
  await writeTicketEdges(db, ticket)
  return { ticket, created: false, carried: true }
}

/** What an answer starts: its carrier ticket when the question names one that is still open, else a ticket of its own. */
export async function fileAnswer(db: PrismaClient, draft: TicketDraft, now = new Date()) {
  let r = await carry(db, draft, now)
  for (let i = 0; r === 'moved' && i < 3; i++) r = await carry(db, draft, now)
  if (r && r !== 'moved') return r
  if (draft.carrierOnly) return null
  return { ...(await pushTicket(db, draft)), carried: false }
}
