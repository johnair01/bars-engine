import 'server-only'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import type { PrismaClient, Prisma } from '@prisma/client'
import { latestDoc } from './store'
import { groupKey, groupedBasis, groupedLine, planLookSave, rehomedBasis, rehomeLine, type LookRow, type LookPlan } from './look-group'

/** The rows of a look's group: the head and every row naming it. The newest save of each, read by id, never the whole board. */
async function groupRows(db: PrismaClient, board: string, group: string): Promise<LookRow[]> {
  const rows = await db.$queryRaw<{ doc_id: string; data: Record<string, unknown> }[]>`
    SELECT DISTINCT ON (doc_id) doc_id, data FROM board_saves
    WHERE board = ${board} AND collection = 'rows' AND (doc_id = ${group} OR data->>'group' = ${group})
    ORDER BY doc_id, received_at DESC, id DESC`
  return rows.map(r => ({ ...r.data, id: r.doc_id }))
}

/** Plan a look answer against its group, from the store. Null when the save is not a look in a group. */
export async function planFromStore(db: PrismaClient, board: string, id: string, row: Record<string, unknown> | null,
                                    doc: Record<string, unknown>): Promise<LookPlan | null> {
  if (board !== 'council' || !row || row.look !== true) return null
  const members = await groupRows(db, board, groupKey({ id, group: row.group }, id))
  const open = new Set<string>()
  for (const m of members) if (m.id !== id && !(await latestDoc(board, 'questions', m.id))) open.add(m.id)
  return planLookSave(id, { ...row, id } as LookRow, doc, members.some(m => m.id === id) ? members : [...members, { id }], open)
}

/** Write his one answer onto each open look it covers. Not a ticket of its own: the group has the one ticket. */
export async function carryAnswer(db: PrismaClient, board: string, from: string, to: string[], doc: Record<string, unknown>) {
  const label = typeof doc.choice === 'string' && doc.choice ? doc.choice : 'his note'
  for (const id of to) {
    const carried = { steer: `Answered together with ${from} (${label}).${typeof doc.steer === 'string' && doc.steer ? ' His note: ' + doc.steer : ''}`,
      carriedFrom: from, savedAt: typeof doc.savedAt === 'string' ? doc.savedAt : new Date().toISOString() }
    await db.boardSave.create({ data: { board, collection: 'questions', docId: id, recordedAt: null,
      record: 'board state; not recorded on main', data: carried as Prisma.InputJsonValue } })
  }
}

const open = (id: string) => ({ state: { not: 'done' }, basis: { path: ['rows'], array_contains: id } }) as Prisma.WorkTicketWhereInput

/** Open tickets that name any look in `from` now also rest on `to`. Nothing is deleted or orphaned. */
export async function rehomeTickets(db: PrismaClient, from: string[], to: string, now = new Date()) {
  const found = (await db.workTicket.findMany({ where: { lane: { not: EXECUTION_LANE }, OR: from.map(open) } }))
    .filter(t => !((t.basis as { rows?: string[] } | null)?.rows ?? []).includes(to))
  for (const t of found) {
    await db.workTicket.updateMany({ where: { id: t.id, lane: { not: EXECUTION_LANE } }, data: {
      basis: rehomedBasis(t.basis, from, to, now.toISOString()) as Prisma.InputJsonValue, brief: t.brief + rehomeLine(from, to) } })
  }
  return found.length
}

/** The ticket this answer made names every look it covers. */
export async function groupTicket(db: PrismaClient, ticketId: string, covered: string[]) {
  const t = await db.workTicket.findUnique({ where: { id: ticketId } })
  if (!t || t.lane === EXECUTION_LANE || !covered.length) return
  await db.workTicket.updateMany({ where: { id: t.id, lane: { not: EXECUTION_LANE } }, data: {
    basis: groupedBasis(t.basis, covered) as Prisma.InputJsonValue, brief: t.brief + groupedLine(covered) } })
}
