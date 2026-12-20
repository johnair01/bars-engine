/**
 * @file log_move: a Claude thread logs the result of one basic move (Wake Up, Open Up, Clean Up, Grow Up, Show Up)
 * against a ticket, as a record on the council board.
 * @description Wendell, 2026-12-18 (chat ruling): "all Claude threads moving forward must use the basic moves and log
 * their results in the council board as well as any BARs they may create or develop while doing the work as well as
 * being able to metabolize vibeulon counts."
 *
 * Decision (smallest path): the move log is a live write any council caller makes, held by the agent. A vibeulon is
 * different: it speaks for a real player's felt shift (charge.ts), and only the board owner's own sign-in writes one
 * (award_vibeulon). So a thread that has a shift to report puts it in the log as a pending award; the owner's sign-in
 * flushes it by calling award_vibeulon on the move record, which takes the agent as holder from the record's first save.
 * Pure: no database.
 */
import { createHash } from 'node:crypto'

export const MOVES = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
export type Move = (typeof MOVES)[number]
const LABEL: Record<Move, string> = { wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up' }

export interface MoveLogInput {
  ticket: unknown
  move: unknown
  result: unknown
  agent?: unknown
  /** The shift the thread proposes for the owner to award: the same fields award_vibeulon takes. */
  pendingAward?: unknown
  /** The id of the BAR the move made with create_custom_bar. The move record cites it (NPG-14). */
  bar?: unknown
  at: string
}

export function moveKey(raw: unknown): Move | null {
  const k = typeof raw === 'string' ? raw.replace(/[\s_-]+/g, '').toLowerCase() : ''
  return MOVES.find(m => m.toLowerCase() === k) ?? null
}

export function buildMoveLog(input: MoveLogInput):
  | { ok: true; docId: string; data: Record<string, unknown>; move: Move; ticket: string; bar: string | null }
  | { ok: false; errors: string[] } {
  const errors: string[] = []
  const ticket = typeof input.ticket === 'string' ? input.ticket.trim().replace(/^ticket:/, '') : ''
  if (!/^[A-Za-z0-9_-]{3,64}$/.test(ticket)) errors.push('ticket is the ticket id the move served')
  const move = moveKey(input.move)
  if (!move) errors.push(`move is one of ${MOVES.join(', ')}`)
  const result = typeof input.result === 'string' ? input.result.trim() : ''
  if (!result) errors.push('result says what the move found or did, in a sentence or more')
  if (result.length > 4000) errors.push('result is at most 4000 characters')
  const agent = typeof input.agent === 'string' && input.agent.trim() ? input.agent.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 60) : 'claude'
  const pa = input.pendingAward
  if (pa !== undefined && (!pa || typeof pa !== 'object' || Array.isArray(pa))) errors.push('pendingAward is an object with the fields award_vibeulon takes')
  const bar = typeof input.bar === 'string' ? input.bar.trim().replace(/^bar:/, '') : ''
  if (input.bar !== undefined && !/^[A-Za-z0-9_-]{3,64}$/.test(bar)) errors.push('bar is the id of the BAR the move made (from create_custom_bar)')
  if (errors.length || !move) return { ok: false, errors }
  const day = input.at.slice(0, 10)
  const hash = createHash('sha256').update(JSON.stringify([ticket, move, agent, result, day])).digest('hex').slice(0, 10)
  const docId = `move-${ticket.toLowerCase()}-${move.toLowerCase()}-${day}-${hash}`
  const body = [`# ${LABEL[move]} on ticket ${ticket}`, '', `${agent} logged this move on ${day}.`, '', result, '',
    bar ? `The move made BAR \`${bar}\`.` : '',
    pa ? 'A felt shift is waiting for the board owner to award (provenance.pendingAward).' : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const data: Record<string, unknown> = {
    kind: 'bar', path: `board/moves/${docId}.md`, title: `${LABEL[move]}: ticket ${ticket}`, body,
    links: [{ to: `ticket:${ticket}`, kind: 'cites' }, ...(bar ? [{ to: `bar:${bar}`, kind: 'cites' }] : [])],
    provenance: { source: 'log_move', agent, move, ticket, at: input.at, ...(bar ? { bar } : {}), ...(pa ? { pendingAward: pa } : {}) },
  }
  return { ok: true, docId, data, move, ticket, bar: bar || null }
}
