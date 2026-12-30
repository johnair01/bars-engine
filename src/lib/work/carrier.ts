import type { Prisma, PrismaClient } from '@prisma/client'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { conceptGate } from './concept-art'
import { EXECUTION_LANE } from './execution-fence'
import { dryLanes, pushTicket, unholdTicket } from './queue'
import { alreadyTold, carriedKeys, type TicketDraft } from './ticket'

/**
 * @file One answer, one ticket (ticket cmy3hvr6p0spr9o992dbin46b). His yes to ship batch 3 filed a second ticket beside
 * the batch ticket that had waited for it, and two chats built the same batch (2026-12-25). A question may now name its
 * `carrier`: the ticket that carries out whatever he answers. His answer wakes that ticket, with what he chose on it,
 * and files nothing. `waitsOn` still means only "waits for": other tickets may wait on the same question and stay held.
 *
 * Since 2026-12-30 (ticket cmyagoc5v0aif2jy8r8zzxcir) every ticket that waits on the question hears the answer:
 *   - the question names a carrier: the carrier wakes. The others have the answer written on them and stay held, since
 *     what they wait for is the work the carrier is about to do;
 *   - it names none and one ticket waits, or the question gives the answer no work of its own (`then`): the answer goes to
 *     the tickets that wait, and no new ticket is filed beside them;
 *   - it names none, several wait and it does give the answer work: that work is filed, and the others hear it and stay held.
 * A ticket that hears its last answer goes back to ready. A no or a not yet with no note keeps it held.
 */

type Carrier = { sourceKey: string; state: string; lane: string; lanes: string[]; result: string | null }

/** The answers already on their carrier ticket, by source key, for the reads that look a ticket up by the answer's key. */
export async function carriedTickets(db: PrismaClient, drafts: TicketDraft[]): Promise<Map<string, Carrier>> {
  const ids = [...new Set(drafts.flatMap(d => [d.carrier, d.heardBy].filter((x): x is string => !!x)))]
  if (!ids.length) return new Map()
  const found = await db.workTicket.findMany({ where: { id: { in: ids }, lane: { not: EXECUTION_LANE } }, select: { state: true, lane: true, lanes: true, result: true, basis: true } })
  return new Map(found.flatMap(t => carriedKeys(t.basis).map(k => [k, { sourceKey: k, state: t.state, lane: t.lane, lanes: t.lanes, result: t.result }] as const)))
}

/** Put his answer on the ticket that carries it. Null when that ticket cannot take it, so the caller files one instead. */
async function carry(db: PrismaClient, draft: TicketDraft, to: string | undefined, now: Date, lift: 'always' | 'told' | 'never' = 'always') {
  if (!to) return null
  const t = await db.workTicket.findUnique({ where: { id: to } })
  if (!t || t.lane === EXECUTION_LANE) return null
  if (carriedKeys(t.basis).includes(draft.sourceKey)) return { ticket: t, created: false, carried: false }
  if (!['ready', 'held', 'claimed'].includes(t.state)) return null
  // A held ticket that could not be lifted would keep his answer where no worker claims it.
  if (lift !== 'never' && t.state === 'held' && (conceptGate(t.basis) || (await dryLanes(db, now)).has(t.lane))) return null
  const basis = (t.basis ?? {}) as { rows?: unknown; carried?: unknown }
  const rows = Array.isArray(basis.rows) ? basis.rows : []
  const carried = [...(Array.isArray(basis.carried) ? basis.carried : []),
    { key: draft.sourceKey, answer: draft.basis.answer, label: draft.basis.label, steer: draft.basis.steer, at: now.toISOString() }]
  const on = (t.basis as { waits?: { on?: unknown } } | null)?.waits?.on
  const lifts = lift === 'always' || (lift === 'told' && alreadyTold({ carried }, Array.isArray(on) ? on : []))
  // Conditional on the state that was read. The claim's own fields are not touched, so a chat that holds the ticket keeps it.
  const put = await db.workTicket.updateMany({ where: { id: t.id, state: t.state, updatedAt: t.updatedAt }, data: {
    brief: `${t.brief}\n\n---\nHis answer (${now.toISOString()}):\n${draft.brief}`,
    basis: { ...basis, rows: [...new Set([...rows, ...draft.basis.rows])], carried } as Prisma.InputJsonValue } })
  if (put.count !== 1) return 'moved' as const
  if (t.state === 'held' && lifts) await unholdTicket(db, t.id, `answer:${draft.basis.rows[0] ?? ''}`, now)
  const ticket = await db.workTicket.findUniqueOrThrow({ where: { id: t.id } })
  await writeTicketEdges(db, ticket)
  return { ticket, created: false, carried: true }
}

/** `carry`, tried again when the ticket moved under it. */
async function tell(db: PrismaClient, draft: TicketDraft, to: string | undefined, now: Date, lift: 'always' | 'told' | 'never') {
  let r = await carry(db, draft, to, now, lift)
  for (let i = 0; r === 'moved' && i < 3; i++) r = await carry(db, draft, to, now, lift)
  return r === 'moved' ? null : r
}

/** What an answer starts: its carrier ticket when the question names one that is still open, else a ticket of its own. */
export async function fileAnswer(db: PrismaClient, draft: TicketDraft, now = new Date()) {
  // The same answer saved again: the ticket that waited for it already carries it.
  if (draft.heardBy) {
    const heard = await db.workTicket.findUnique({ where: { id: draft.heardBy } })
    if (heard) return { ticket: heard, created: false, carried: false }
  }
  const r = await tell(db, draft, draft.carrier, now, 'always')
  const others = async () => { for (const id of draft.waiters ?? []) await tell(db, draft, id, now, 'never') }
  if (r) { await others(); return r }
  // A question whose carrier is finished or gone still has work of its own, so a ticket that only waited does not take it.
  if (!draft.carrier && draft.waiters?.length && (draft.waiters.length === 1 || !draft.hasThen)) {
    let first: Awaited<ReturnType<typeof tell>> = null
    for (const id of draft.waiters) first = (await tell(db, draft, id, now, draft.staysHeld ? 'never' : 'told')) ?? first
    if (first) return first
  }
  if (draft.carrierOnly) { if (draft.carrier) await others(); return null }
  const filed = await pushTicket(db, draft)
  if (draft.carrier || (draft.waiters?.length ?? 0) > 1) await others()
  return { ...filed, carried: false }
}
