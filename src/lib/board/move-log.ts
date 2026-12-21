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
import { LEGACY_FRAME, MOVE_LABEL as LABEL, MOVE_RULES_VERSION, MOVES, ROOT_FRAME, frameOf, moveKey, type Move, type MoveRecord } from '@/lib/board/move-rules'

// The move list and its spellings live in the one rule module (NPG-15); re-exported for the callers that import them here.
export { MOVES, moveKey, type Move }

export interface MoveLogInput {
  ticket: unknown
  move: unknown
  result: unknown
  agent?: unknown
  /** The shift the thread proposes for the owner to award: the same fields award_vibeulon takes. */
  pendingAward?: unknown
  /** The id of the BAR the move made with create_custom_bar. The move record cites it (NPG-14). */
  bar?: unknown
  /** The move record checkMove accepted (NPG-15): stored on the log so the ticket's ledger can be read back. */
  record?: MoveRecord
  at: string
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
  // A move in a child frame (NPG-15b) hashes its frame too, so the same words in two frames are two records; root ids are unchanged.
  const frame = input.record?.frame && input.record.frame !== ROOT_FRAME ? [input.record.frame] : []
  const hash = createHash('sha256').update(JSON.stringify([ticket, move, agent, result, day, ...frame])).digest('hex').slice(0, 10)
  const docId = `move-${ticket.toLowerCase()}-${move.toLowerCase()}-${day}-${hash}`
  const body = [`# ${LABEL[move]} on ticket ${ticket}`, '', `${agent} logged this move on ${day}.`, '', result, '',
    bar ? `The move made BAR \`${bar}\`.` : '',
    pa ? 'A felt shift is waiting for the board owner to award (provenance.pendingAward).' : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const data: Record<string, unknown> = {
    kind: 'bar', path: `board/moves/${docId}.md`, title: `${LABEL[move]}: ticket ${ticket}`, body,
    links: [{ to: `ticket:${ticket}`, kind: 'cites' }, ...(bar ? [{ to: `bar:${bar}`, kind: 'cites' }] : [])],
    provenance: { source: 'log_move', agent, move, ticket, at: input.at, ...(bar ? { bar } : {}), ...(pa ? { pendingAward: pa } : {}),
      ...(input.record ? { rules: MOVE_RULES_VERSION, record: input.record } : {}) },
  }
  return { ok: true, docId, data, move, ticket, bar: bar || null }
}

// ---- the ledger: a ticket's move records under the rules, oldest first (NPG-15) --------------------------------------

/** The prefix every move record on a ticket shares: `move-<ticket id lowercased>-`. */
export const ledgerPrefix = (ticket: string) => `move-${ticket.trim().replace(/^ticket:/, '').toLowerCase()}-`

/** The tables the ledger reads; passed in so the reader stays testable without a database. */
export interface LedgerDb {
  boardDocHead: { findMany: (args: {
    where: { board: string; collection: string; docId: { startsWith: string } }
    orderBy: { receivedAt: 'asc' }; select: { docId: true; saveId: true }; take: number
  }) => Promise<{ docId: string; saveId: string }[]> }
  boardSave: { findMany: (args: { where: { id: { in: string[] } }; select: { id: true; data: true } }) => Promise<{ id: string; data: unknown }[]> }
}

/**
 * The ledger reader. A move record logged under these rules carries `provenance.rules` and `provenance.record`, and is
 * read as it was written. One logged before the rules is upcast (NPG-15b): read, never rewritten, into the composted
 * frame `legacy` with only what it already holds, its move. It is history: it takes no new move, never closes the root,
 * and the root frame's first Wake Up cites it. A record that names no move is not a move and is skipped. Pure.
 */
export function ledgerEntry(data: unknown): MoveRecord | null {
  const p = data && typeof data === 'object' ? (data as { provenance?: Record<string, unknown> }).provenance : undefined
  if (!p) return null
  if (p.rules === MOVE_RULES_VERSION && p.record && typeof p.record === 'object') {
    const r = p.record as MoveRecord
    return moveKey(r.move) ? { ...r, move: moveKey(r.move)! } : null
  }
  const move = p.source === 'log_move' ? moveKey(p.move) : null
  return move ? { move, frame: LEGACY_FRAME, legacy: true } : null
}

/**
 * The frame a new BAR frame nests in when the caller does not name it: the frame of the BAR's own parent (BARs carry
 * parentId, NPG-14) when that frame is on the ticket, else the root. A record in an existing frame, or in root, is
 * returned as it is.
 */
export async function withParentFrame(
  ledger: MoveRecord[], record: MoveRecord, parentIdOf: (barId: string) => Promise<string | null>,
): Promise<MoveRecord> {
  const frame = frameOf(record)
  if (record.parentFrame || !frame.startsWith('bar:') || ledger.some(r => frameOf(r) === frame)) return record
  const parent = await parentIdOf(frame.slice('bar:'.length))
  const candidate = parent ? `bar:${parent}` : null
  return { ...record, parentFrame: candidate && ledger.some(r => frameOf(r) === candidate) ? candidate : ROOT_FRAME }
}

export async function readLedger(db: LedgerDb, ticket: string): Promise<MoveRecord[]> {
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { startsWith: ledgerPrefix(ticket) } },
    orderBy: { receivedAt: 'asc' }, select: { docId: true, saveId: true }, take: 500,
  })
  if (!heads.length) return []
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  // The prefix also matches a ticket whose id begins `<ticket>-`; a record counts only when it names this ticket.
  const own = ledgerPrefix(ticket).slice('move-'.length, -1)
  const ticketOf = (d: unknown) => String((d as { provenance?: { ticket?: unknown } } | null)?.provenance?.ticket ?? '').replace(/^ticket:/, '').toLowerCase()
  return heads.map(h => byId.get(h.saveId)).filter(d => ticketOf(d) === own)
    .map(ledgerEntry).filter((r): r is MoveRecord => !!r)
}

/**
 * Who is moving, for checkMove. An `agent` argument, a token (no person behind it) or a Player whose creatorType is
 * `agent` (NPG-1) is an agent; a person signed in as themselves with no `agent` argument is a person.
 */
export async function actorOf(
  who: { via: string; playerId?: string },
  agentArg: unknown,
  creatorTypeOf: (playerId: string) => Promise<string | null>,
): Promise<'agent' | 'person'> {
  if (typeof agentArg === 'string' && agentArg.trim()) return 'agent'
  if (who.via !== 'oauth' || !who.playerId) return 'agent'
  return (await creatorTypeOf(who.playerId)) === 'agent' ? 'agent' : 'person'
}

/** The move-record fields log_move takes beside ticket, move and result. */
export const MOVE_RECORD_FIELDS = ['cites', 'newFact', 'unpacking', 'rolls', 'proposedVibeulons', 'block', 'builds', 'shows', 'skipped', 'exemptions', 'frame', 'parentFrame'] as const

export function recordArgs(move: unknown, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { move }
  for (const k of MOVE_RECORD_FIELDS) if (args[k] !== undefined) out[k] = args[k]
  return out
}
