/** @file Writes the closing read's question after a finished loop, and records his answer beside the ticket. */
import type { PrismaClient } from '@prisma/client'
import { latestDoc } from './store'
import { sessionWriteGoverned } from './session-write-governed'
import { edgesAfterWrite } from './edges-write'
import { lookUrl } from './look-app/link'
import { chatLines, closingRow, readAnswers, type Proposed } from './closing-read'

export interface Asked { id: string; url: string; say: string; then: string }

/** The most rounds of one ticket that are looked through for an unanswered question. */
const ROUNDS = 30

/** Post the question for this ticket, or hand back the one still unanswered. Never throws: a finished loop stays finished. */
export async function askClosingRead(db: PrismaClient, ticket: string, summary: string, source: string, proposed?: Proposed): Promise<Asked | { error: string }> {
  try {
    const t = await db.workTicket.findUnique({ where: { id: ticket }, select: { title: true } })
    if (!t) return { error: `no ticket ${ticket}` }
    for (let n = 1; n <= ROUNDS; n++) {
      const id = `closing-read-${ticket}-${n}`
      if (await latestDoc('council', 'questions', id)) continue
      const standing = await latestDoc('council', 'rows', id)
      const row = (standing as ReturnType<typeof closingRow> | null) ?? closingRow(ticket, t.title, summary, proposed)
      if (!standing) {
        const written = await sessionWriteGoverned(db, [{ collection: 'rows', docId: id, mode: 'set', data: row as unknown as Record<string, unknown> }], false, undefined, undefined, source)
        if (written.refused.length) return { error: written.refused.join('; ') }
        await edgesAfterWrite(db, [{ collection: 'rows', docId: id, data: row }], written.written, source).catch(() => {})
      }
      const url = lookUrl(id)
      return { id, url, say: chatLines(row, url), then: `Show him \`say\` in your reply now (or call show_look with id ${id}). Save only his own words, with answer_row.` }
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
  const ticket = (row as unknown as Partial<ReturnType<typeof closingRow>>).closingRead?.ticket
  const about = ticket ? `ticket:${ticket}` : `row:${id}`
  const docId = `closeread-${id}`
  const felt = reads.filter(r => r.landed)
  const awards = felt.map(r => `award_vibeulon target ${about}, emotion ${r.feeling}, delta ${r.strength}, event record:${docId}`)
  const doc = { collection: 'records' as const, docId, mode: 'set' as const, data: {
    kind: 'bar', path: `board/closing-reads/${docId}.md`, title: `Charge on ${about}`,
    body: [`# Charge on ${about}`, felt.length ? felt.map(r => `${r.feeling} ${r.strength} of 5.`).join('\n') : 'Not yet.',
      typeof answer.steer === 'string' && answer.steer.trim() ? `His words: ${answer.steer.trim()}` : '',
      ...awards.map(a => `To mint it: ${a}.`)].filter(Boolean).join('\n\n') + '\n',
    links: [{ to: about, kind: 'cites' }],
    // A new bar record is refused without this. The work it cites carries the campaign.
    alignment: { status: 'unaligned', reason: 'A charge on finished work; the work it cites carries its campaign.' },
    provenance: { source: 'closing-read', row: id, ...(ticket ? { ticket } : {}), reads },
  } }
  const written = await sessionWriteGoverned(db, [doc], false, undefined, undefined, 'closing-read')
  // A refusal is returned, not thrown: without this his charge is lost and nothing says so.
  if (written.refused.length) throw new Error(written.refused.join('; '))
  await edgesAfterWrite(db, [doc], written.written, 'closing-read')
}
