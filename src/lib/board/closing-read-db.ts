/** @file Writes the closing read's question after a finished loop, and records his answer beside the ticket. */
import type { PrismaClient } from '@prisma/client'
import { latestDoc } from './store'
import { sessionWriteGoverned } from './session-write-governed'
import { edgesAfterWrite } from './edges-write'
import { lookUrl } from './look-app/link'
import { chatLines, closingRow, readAnswers, type AskedMove, type ClosingRow, type Proposed } from './closing-read'

export interface Asked { id: string; url: string; say: string; then: string }

/** The most rounds of one ticket that are looked through for an unanswered question. */
const ROUNDS = 30

/** What a finishing chat does with the card: draw it, or give him its link where no card can be drawn. */
const asked = (id: string, row: ClosingRow): Asked => {
  const url = lookUrl(id)
  return { id, url, say: chatLines(row, url),
    then: `Call show_look with id ${id} now, so he can press it here. If your client draws no cards, give him the link ${url}. If he answers in words, save only his own words, with answer_row.` }
}

const cardPrefix = (ticket: string) => `move-charge-${ticket.toLowerCase()}-`

/** The move cards on this ticket he has not answered. The next card replaces them, so a ticket keeps one card open. */
async function openMoveCards(db: PrismaClient, ticket: string, except: string): Promise<string[]> {
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'rows', docId: { startsWith: cardPrefix(ticket) } }, select: { docId: true }, take: 100 })
  const ids = heads.map(h => h.docId).filter(id => id !== except)
  if (!ids.length) return []
  const answered = new Set((await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'questions', docId: { in: ids } }, select: { docId: true } })).map(h => h.docId))
  return ids.filter(id => !answered.has(id))
}

async function postCard(db: PrismaClient, id: string, ticket: string, row: ClosingRow, source: string): Promise<Asked | { error: string }> {
  const older = await openMoveCards(db, ticket, id)
  const data = older.length ? { ...row, supersedes: older } : row
  const written = await sessionWriteGoverned(db, [{ collection: 'rows', docId: id, mode: 'set', data: data as unknown as Record<string, unknown> }], false, undefined, undefined, source)
  if (written.refused.length) return { error: written.refused.join('; ') }
  await edgesAfterWrite(db, [{ collection: 'rows', docId: id, data }], written.written, source).catch(() => {})
  return asked(id, row)
}

/** The charge card for one logged move, citing its record. One move has one card. Never throws: a logged move stays logged. */
export async function askMoveCharge(db: PrismaClient, ticket: string, about: AskedMove, result: string, source: string): Promise<Asked | { error: string }> {
  try {
    const id = `move-charge-${about.docId.replace(/^move-/, '')}`
    const standing = await latestDoc('council', 'rows', id) as ClosingRow | null
    if (standing) return asked(id, standing)
    const t = await db.workTicket.findUnique({ where: { id: ticket }, select: { title: true } })
    if (!t) return { error: `no ticket ${ticket}` }
    return await postCard(db, id, ticket, closingRow(ticket, t.title, result, undefined, about), source)
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/** Post the question for this ticket, or hand back the one still unanswered. Never throws: a finished loop stays finished. */
export async function askClosingRead(db: PrismaClient, ticket: string, summary: string, source: string, proposed?: Proposed, about?: AskedMove): Promise<Asked | { error: string }> {
  try {
    const t = await db.workTicket.findUnique({ where: { id: ticket }, select: { title: true } })
    if (!t) return { error: `no ticket ${ticket}` }
    for (let n = 1; n <= ROUNDS; n++) {
      const id = `closing-read-${ticket}-${n}`
      if (await latestDoc('council', 'questions', id)) continue
      const standing = await latestDoc('council', 'rows', id)
      if (standing) return asked(id, standing as unknown as ClosingRow)
      return await postCard(db, id, ticket, closingRow(ticket, t.title, summary, proposed, about), source)
    }
    return { error: `${ROUNDS} rounds already answered` }
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) }
  }
}

/** His answer to a charge card, kept as one record on the work with the award each feeling would take. Mints nothing itself. */
export async function recordClosingRead(db: PrismaClient, id: string, answer: Record<string, unknown>): Promise<void> {
  const row = await latestDoc('council', 'rows', id)
  const reads = row ? readAnswers(row, answer) : []
  if (!reads.length) return
  const { ticket, move } = (row as unknown as Partial<ClosingRow>).closingRead ?? {}
  const about = ticket ? `ticket:${ticket}` : `row:${id}`
  const docId = `closeread-${id}`
  const felt = reads.filter(r => r.landed)
  const awards = felt.map(r => `award_vibeulon target ${about}, emotion ${r.feeling}, delta ${r.strength}, event record:${docId}`)
  const doc = { collection: 'records' as const, docId, mode: 'set' as const, data: {
    kind: 'bar', path: `board/closing-reads/${docId}.md`, title: `Charge on ${about}`,
    body: [`# Charge on ${about}`, felt.length ? felt.map(r => `${r.feeling} ${r.strength} of 5.`).join('\n') : 'Not yet.',
      typeof answer.steer === 'string' && answer.steer.trim() ? `His words: ${answer.steer.trim()}` : '',
      ...awards.map(a => `To mint it: ${a}.`)].filter(Boolean).join('\n\n') + '\n',
    links: [{ to: about, kind: 'cites' }, ...(move ? [{ to: `record:${move}`, kind: 'cites' }] : [])],
    // A new bar record is refused without this. The work it cites carries the campaign.
    alignment: { status: 'unaligned', reason: 'A charge on finished work; the work it cites carries its campaign.' },
    provenance: { source: 'closing-read', row: id, ...(ticket ? { ticket } : {}), ...(move ? { move } : {}), reads },
  } }
  const written = await sessionWriteGoverned(db, [doc], false, undefined, undefined, 'closing-read')
  // A refusal is returned, not thrown: without this his charge is lost and nothing says so.
  if (written.refused.length) throw new Error(written.refused.join('; '))
  await edgesAfterWrite(db, [doc], written.written, 'closing-read')
}
