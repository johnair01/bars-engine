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
import { chargeOf, type Charge } from '@/lib/board/charge'
import { moveById } from '@/lib/cultivation/contract'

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
  /** The EA d20 receipt records this Open Up's server rolls came from (ea-roll.ts). The move record cites them. */
  receipts?: string[]
  /** Clean Up: the card (EA move id) played and the open charge BAR it works. The move record cites both. */
  card?: string | null
  chargeBar?: string | null
  /** Wake Up cites, for callers that pass them beside the parsed record. */
  cites?: string[]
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
  const card = typeof input.card === 'string' && input.card.trim() ? input.card.trim()
    : typeof input.record?.card === 'string' && input.record.card.trim() ? input.record.card.trim() : ''
  const chargeBar = typeof input.chargeBar === 'string' && input.chargeBar.trim() ? input.chargeBar.trim().replace(/^bar:/, '').replace(/^record:/, '')
    : typeof input.record?.chargeBar === 'string' && input.record.chargeBar.trim() ? input.record.chargeBar.trim().replace(/^bar:/, '').replace(/^record:/, '') : ''
  if (move === 'cleanUp') {
    if (!card && !bar) errors.push('Clean Up names the card it played (card): an Emotional Alchemy move id such as fire_earth')
    else if (card && !moveById(card)) errors.push(`card ${card} is not an Emotional Alchemy move on the contract`)
  }
  if (errors.length || !move) return { ok: false, errors }
  const day = input.at.slice(0, 10)
  // A move in a child frame (NPG-15b) hashes its frame too, so the same words in two frames are two records; root ids are unchanged.
  const frame = input.record?.frame && input.record.frame !== ROOT_FRAME ? [input.record.frame] : []
  const hash = createHash('sha256').update(JSON.stringify([ticket, move, agent, result, day, ...frame])).digest('hex').slice(0, 10)
  const docId = `move-${ticket.toLowerCase()}-${move.toLowerCase()}-${day}-${hash}`
  const body = [`# ${LABEL[move]} on ticket ${ticket}`, '', `${agent} logged this move on ${day}.`, '', result, '',
    bar ? `The move made BAR \`${bar}\`.` : '',
    pa ? 'A felt shift is waiting for the board owner to award (provenance.pendingAward).' : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const cites = (input.record?.cites ?? input.cites ?? []).filter(c => c.trim() && c !== 'frame:legacy').map(c => citeNode(c, ticket))
  const data: Record<string, unknown> = {
    kind: 'bar', path: `board/moves/${docId}.md`, title: `${LABEL[move]}: ticket ${ticket}`, body,
    links: [{ to: `ticket:${ticket}`, kind: 'cites' }, ...cites.map(to => ({ to, kind: 'cites' })), ...(bar ? [{ to: `bar:${bar}`, kind: 'cites' }] : []),
      ...(chargeBar ? [{ to: `bar:${chargeBar}`, kind: 'cites' }] : []),
      ...(card ? [{ to: `move:${card}`, kind: 'cites' }] : []),
      ...(input.receipts ?? []).map(id => ({ to: `record:${id}`, kind: 'cites' }))],
    provenance: { source: 'log_move', agent, move, ticket, at: input.at, ...(bar ? { bar } : {}), ...(chargeBar ? { chargeBar } : {}), ...(card ? { card } : {}), ...(pa ? { pendingAward: pa } : {}),
      ...(input.receipts?.length ? { rollReceipts: input.receipts } : {}),
      ...(input.record ? { rules: MOVE_RULES_VERSION, record: input.record } : {}) },
  }
  return { ok: true, docId, data, move, ticket, bar: bar || null }
}

/** A cite as its graph node: a typed node keeps its type, the ticket's own id names the ticket, anything else a record. */
export function citeNode(raw: string, ticket: string): string {
  const c = raw.trim().replace(/^ticket:/, '')
  if (c === ticket.trim().replace(/^ticket:/, '')) return `ticket:${c}`
  if (/^(ticket|record|bar|row|goal|milestone|move|pr|live|frame):/.test(raw.trim())) return raw.trim()
  return `record:${raw.trim()}`
}

/**
 * Resolve every cite of a Wake Up to a node the board holds: a ticket, a record, a BAR or a goal. Returns a line for
 * each cite that does not resolve. The log_move handler and tests call this with the store's tables.
 */
export async function wakeUpCiteErrors(db: LedgerDb & { workTicket?: { findMany: (a: unknown) => Promise<{ id: string }[]> }; customBar?: { findMany: (a: unknown) => Promise<{ id: string }[]> } }, ticket: string, record: MoveRecord): Promise<string[]> {
  const cites = record.cites ?? []
  if (!cites.length) return []
  const recordIds: string[] = []; const ticketIds: string[] = []; const other: string[] = []
  for (const c of cites) {
    if (c === 'frame:legacy') continue
    if (c.startsWith('ticket:')) ticketIds.push(c.slice('ticket:'.length))
    else if (c.startsWith('record:')) recordIds.push(c.slice('record:'.length))
    else if (c === ticket) ticketIds.push(c)
    else if (/^(bar|row|goal|milestone|move|pr|live|frame):/.test(c)) other.push(c)
    else recordIds.push(c)
  }
  const errors: string[] = []
  if (recordIds.length) {
    const id = ticket.trim().replace(/^ticket:/, '')
    const heads = await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records', docId: { in: recordIds } } as never, select: { docId: true, saveId: true }, take: 100 })
    const found = new Set(heads.map(h => h.docId)); void id
    for (const r of recordIds) if (!found.has(r)) errors.push(`cite record:${r} does not resolve to a node the board holds`)
  }
  if (ticketIds.length) {
    const found = db.workTicket ? new Set((await db.workTicket.findMany({ where: { id: { in: ticketIds } }, select: { id: true } })).map(t => t.id)) : new Set(ticketIds.filter(t => t === ticket))
    for (const t of ticketIds) if (!found.has(t)) errors.push(`cite ticket:${t} does not resolve to a node the board holds`)
  }
  for (const o of other) errors.push(`cite ${o} does not resolve to a node the board holds`)
  return errors
}

// ---- the ledger: a ticket's move records under the rules, oldest first (NPG-15) --------------------------------------

/** The prefix every move record on a ticket shares: `move-<ticket id lowercased>-`. */
export const ledgerPrefix = (ticket: string) => `move-${ticket.trim().replace(/^ticket:/, '').toLowerCase()}-`

/** The tables the ledger reads; passed in so the reader stays testable without a database. */
export interface LedgerDb {
  boardDocHead: { findMany: (args: {
    where: { board: string; collection: string; docId?: { startsWith?: string; in?: string[] } }
    orderBy?: { receivedAt: 'asc' | 'desc' }; select: { docId: true; saveId: true }; take: number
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

export type LedgerWitness = { docId: string; saveId: string; record: MoveRecord }

export async function readLedgerWitnesses(db: LedgerDb, ticket: string): Promise<LedgerWitness[]> {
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
  return heads.flatMap(h => {
    const data = byId.get(h.saveId)
    const record = ticketOf(data) === own ? ledgerEntry(data) : null
    return record ? [{ ...h, record }] : []
  })
}


export async function readLedger(db: LedgerDb, ticket: string): Promise<MoveRecord[]> {
  return (await readLedgerWitnesses(db, ticket)).map(w => w.record)
}

/** An open charge BAR that cites a ticket: its record id, its charge and its stored data. */
export interface OpenChargeBar { id: string; charge: Charge; data: Record<string, unknown> }

/** The charge BARs that cite this ticket and still hold an open charge, newest first. Pure read; no edge is required. */
export async function readOpenChargeBars(db: LedgerDb, ticket: string): Promise<OpenChargeBar[]> {
  const own = ticket.trim().replace(/^ticket:/, '')
  const ticketNode = `ticket:${own}`
  let ids: string[] = []
  try {
    const edges = await (db as unknown as { boardEdge?: { findMany: (a: unknown) => Promise<{ fromNode: string }[]> } }).boardEdge?.findMany({
      where: { board: 'council', kind: 'cites', retiredAt: null, toNode: ticketNode, fromNode: { startsWith: 'record:' } },
      select: { fromNode: true },
    }) ?? []
    ids = [...new Set(edges.map(e => e.fromNode.replace(/^record:/, '')).filter(id => !id.startsWith('move-')))]
  } catch { /* fall back to the latest records */ }
  if (!ids.length) {
    // A caller that has the record but not its edge (or a small fake store) still gets the hand: read recent records.
    const heads = await db.boardDocHead.findMany({
      where: { board: 'council', collection: 'records' } as never,
      orderBy: { receivedAt: 'desc' }, select: { docId: true, saveId: true }, take: 300,
    })
    ids = [...new Set(heads.map(h => h.docId).filter(id => !id.startsWith('move-')))]
  }
  if (!ids.length) return []
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { in: ids } } as never,
    orderBy: { receivedAt: 'desc' }, select: { docId: true, saveId: true }, take: 300,
  })
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  const out: OpenChargeBar[] = []
  const seen = new Set<string>()
  for (const h of heads) {
    if (seen.has(h.docId)) continue
    const data = byId.get(h.saveId) as Record<string, unknown> | undefined
    if (!data || typeof data !== 'object') continue
    const charge = chargeOf(data)
    if (!charge) continue
    const links = Array.isArray(data.links) ? data.links as { to?: unknown }[] : []
    const cites = links.some(l => l && (l.to === ticketNode || l.to === `record:${own}`))
    const fromEdge = ids.includes(h.docId)
    if (!cites && !fromEdge) continue
    seen.add(h.docId)
    out.push({ id: h.docId, charge, data })
  }
  return out
}

/** A historical receipt is a witness, not a claim, a legal offer, or a practice record. */
type ReceiptWitness = { id: string; ticketId: string; claimId: string; sessionId: string; moveId: string | null; kind: string; tool: string; evidence: unknown }
type NativeMoveWitness = { id: string; ticketId: string; claimId: string; move: string; status: string; evidence: unknown }
type ClaimWitness = { id: string; ticketId: string; sessionId: string }
type WorkFrameStatus = 'matched' | 'unbound' | 'contradictory'
export type WorkFrameProjection = {
  source: 'workLoopReceipt'; policy: 'fenced'; practicePolicy: 'practice'; frame: string
  status: WorkFrameStatus; reason: string; remediation: string; authority: 'none'
  receiptId: string | null; moveId: string | null; completedMove: Move | null; nativeNextAtReceipt: Move | null
}
const objectOf = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null

/**
 * Explicit receipt evidence practiceWitness v1 names an already accepted, immutable practice save.
 * Merely sharing a ticket, move name, or prose is never a binding. This is a read-only consistency
 * check, not acceptance of a new practice record; the existing practice resolver remains authoritative.
 */
export function projectWorkFrame(
  ticket: string, frame: string, ledger: LedgerWitness[],
  receipt: ReceiptWitness | null, native: NativeMoveWitness | null, claim: ClaimWitness | null,
): WorkFrameProjection {
  const evidence = objectOf(receipt?.evidence)
  const completedMove = native ? moveKey(native.move) : null
  const base = {
    source: 'workLoopReceipt' as const, policy: 'fenced' as const, practicePolicy: 'practice' as const, frame,
    authority: 'none' as const, receiptId: receipt?.id ?? null, moveId: receipt?.moveId ?? null,
    completedMove: null, nativeNextAtReceipt: null,
  }
  const result = (status: WorkFrameStatus, reason: string, remediation: string, verified = false): WorkFrameProjection =>
    ({ ...base, status, reason, remediation, ...(verified ? {
      completedMove, nativeNextAtReceipt: receipt?.kind === 'move' ? moveKey(evidence?.next) : null,
    } : {}) })
  if (!receipt) return result('unbound', 'no_native_completion', 'Use the practice offer or a separately authorized work claim.')
  if (!native || !claim || receipt.ticketId !== ticket || native.ticketId !== ticket ||
      claim.ticketId !== ticket || claim.id !== receipt.claimId || claim.sessionId !== receipt.sessionId ||
      native.id !== receipt.moveId || native.claimId !== receipt.claimId || native.status !== 'done' || !completedMove ||
      !((receipt.kind === 'move' && receipt.tool === 'work_advance' && completedMove !== 'showUp' && moveKey(evidence?.next)) ||
        (receipt.kind === 'finish' && receipt.tool === 'work_finish' && completedMove === 'showUp'))) {
    return result('contradictory', 'native_receipt_context', 'Inspect the authoritative receipt, claim and move; do not replay or advance.')
  }
  const binding = objectOf(evidence?.practiceWitness)
  if (!binding) return result('unbound', 'missing_practice_witness', 'Recover explicit practice frame/intent and accepted save provenance; do not repeat the native act or synthesize practice evidence.', true)
  if (binding.version !== 1 || binding.policy !== 'practice' || binding.intent !== 'same-move' ||
      binding.ticket !== ticket || typeof binding.frame !== 'string' ||
      typeof binding.docId !== 'string' || typeof binding.saveId !== 'string') {
    return result('contradictory', 'invalid_practice_witness', 'Inspect the claimed practice binding; do not import it.', true)
  }
  // Advance writes the same caller evidence into the move and receipt. Finish need not carry it:
  // work_finish's existing evidence contract is unchanged and no binding is inferred for it.
  const moveBinding = objectOf(objectOf(native.evidence)?.practiceWitness)
  if (receipt.kind !== 'move' || !moveBinding ||
      ['version', 'policy', 'intent', 'ticket', 'frame', 'docId', 'saveId'].some(k => moveBinding[k] !== binding[k])) {
    return result('contradictory', 'native_binding_mismatch', 'Recover matching authoritative evidence; do not import it.', true)
  }
  const witness = ledger.find(w => w.docId === binding.docId)
  if (!witness) return result('unbound', 'practice_save_not_found', 'Recover the accepted practice save without fabricating it.', true)
  if (witness.saveId !== binding.saveId || frameOf(witness.record) !== binding.frame ||
      witness.record.legacy || witness.record.move !== completedMove || binding.frame === LEGACY_FRAME) {
    return result('contradictory', 'practice_save_mismatch', 'Inspect stale or conflicting practice provenance; leave both histories intact.', true)
  }
  if (binding.frame !== frame) return result('unbound', 'different_practice_frame', 'Read the bound frame separately; this frame has its own legal continuation.', true)
  return result('matched', 'same_explicit_witness', 'Inherit the existing witness; follow the practice offer, not a new execution or award.', true)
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
export const MOVE_RECORD_FIELDS = ['cites', 'newFact', 'unpacking', 'rolls', 'proposedVibeulons', 'block', 'card', 'chargeBar', 'sources', 'findings', 'outside', 'builds', 'shows', 'skipped', 'exemptions', 'frame', 'parentFrame'] as const

export function recordArgs(move: unknown, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { move }
  for (const k of MOVE_RECORD_FIELDS) if (args[k] !== undefined) out[k] = args[k]
  return out
}
