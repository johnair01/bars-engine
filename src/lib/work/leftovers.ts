/**
 * @file A ticket does not close until what it left over is accounted for. The rule "anything not done becomes a ticket"
 * lived in docs/move-protocol.md, where nothing checked it, and workers closed with the leftovers in prose.
 * @description `leftovers` is a list: `{ticket}` for work filed, `{question}` for a board row asking him, or one
 * `{none: reason}`. Each named ticket and row must be in the store. The accepted list is written on the ticket's result
 * as one `Left over:` line, which graph_doctor reads.
 */
import type { Prisma, PrismaClient } from '@prisma/client'

type Db = PrismaClient | Prisma.TransactionClient

export const LEFTOVERS_MARK = 'Left over: '
export const MIN_NONE_REASON = 12
export const MAX_LEFTOVERS = 20

export const LEFTOVERS_HELP =
  'Say what is left over in `leftovers`: {"ticket": "<id>"} for each piece of work not done (file it with post_ticket, '
  + 'naming this ticket in `from`), {"question": "<row id>"} for what only Wendell can answer (post_rows), or '
  + 'one {"none": "<why nothing is left>"}. Unchecked, unmerged and undeployed work counts as left over.'

export async function parseLeftovers(db: Db, ticketId: string, raw: unknown): Promise<{ line: string } | { error: string }> {
  if (!Array.isArray(raw) || !raw.length) return { error: `this close needs leftovers. ${LEFTOVERS_HELP}` }
  if (raw.length > MAX_LEFTOVERS) return { error: `leftovers takes up to ${MAX_LEFTOVERS} entries` }
  const parts: string[] = []
  for (const item of raw) {
    const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const text = (k: string) => (typeof o[k] === 'string' ? (o[k] as string).replace(/\s+/g, ' ').trim() : '')
    const ticket = text('ticket'), question = text('question'), none = text('none')
    if ([ticket, question, none].filter(Boolean).length !== 1) return { error: `leftovers: ${JSON.stringify(item)} is not one entry. ${LEFTOVERS_HELP}` }
    if (none) {
      if (raw.length > 1) return { error: 'leftovers: {none} stands alone; drop it or drop the other entries' }
      if (none.length < MIN_NONE_REASON) return { error: `leftovers: say why nothing is left over (${MIN_NONE_REASON} characters or more)` }
      parts.push(`none (${none.slice(0, 200)})`)
    } else if (ticket) {
      const id = ticket.replace(/^ticket:/, '')
      if (id === ticketId) return { error: 'leftovers: a ticket cannot be left over from itself' }
      if (!(await db.workTicket.findUnique({ where: { id }, select: { id: true } }))) return { error: `leftovers: ticket ${id} is not in the store` }
      parts.push(`ticket:${id}`)
    } else {
      const id = question.replace(/^row:/, '')
      if (!(await db.boardDocHead.findFirst({ where: { board: 'council', collection: 'rows', docId: id }, select: { docId: true } })))
        return { error: `leftovers: question row ${id} is not on the board` }
      parts.push(`row:${id}`)
    }
  }
  return { line: `${LEFTOVERS_MARK}${parts.join(', ')}` }
}

/** The result with its leftovers line kept whole at the end, within `max` characters. */
export const withLeftovers = (result: string, line: string, max: number) =>
  `${result.slice(0, Math.max(0, max - line.length - 1))}\n${line}`
