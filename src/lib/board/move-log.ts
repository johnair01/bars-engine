/**
 * @file log_move: a Claude thread logs the result of one basic move (Wake Up, Open Up, Clean Up, Grow Up, Show Up)
 * against a ticket, as a record on the council board.
 */
import { createHash } from 'node:crypto'
import { LEGACY_FRAME, MOVE_LABEL as LABEL, MOVE_RULES_VERSION, MOVES, ROOT_FRAME, isAgentInterview, isChatInterview, frameOf, moveKey, type LedgerRecord, type Move, type MoveRecord } from '@/lib/board/move-rules'
import { chargeOf, shiftChange, type Charge } from '@/lib/board/charge'
import { moveById } from '@/lib/cultivation/contract'

export { MOVES, moveKey, type Move }

export interface MoveLogInput {
  ticket: unknown
  move: unknown
  result: unknown
  agent?: unknown
  pendingAward?: unknown
  bar?: unknown
  record?: MoveRecord
  receipts?: string[]
  card?: string | null
  chargeBar?: string | null
  cites?: string[]
  /** NPG-2: the agent's own player id, resolved by the caller from getOrCreateAgentPlayer. */
  agentPlayerId?: string | null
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
  const rawPa = input.pendingAward as Record<string, unknown> | undefined
  const carriedAgentPlayerId = typeof input.agentPlayerId === 'string' && input.agentPlayerId.trim() ? input.agentPlayerId.trim()
    : rawPa && typeof rawPa === 'object' && !Array.isArray(rawPa) && typeof rawPa._agentPlayerId === 'string' ? rawPa._agentPlayerId.trim() : ''
  let pa = input.pendingAward
  if (rawPa && typeof rawPa === 'object' && !Array.isArray(rawPa) && '_agentPlayerId' in rawPa) {
    const { _agentPlayerId: _drop, ...rest } = rawPa
    void _drop
    pa = Object.keys(rest).length ? rest : undefined
  }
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
  const frame = input.record?.frame && input.record.frame !== ROOT_FRAME ? [input.record.frame] : []
  const interview = input.record?.interview
  // Stable across dates, hosts and result wording. The receiver rejects a changed witness on replay.
  const identity = interview ? [ticket, move, input.record?.frame ?? ROOT_FRAME, interview.sessionId] : [ticket, move, agent, result, day, ...frame]
  const hash = createHash('sha256').update(JSON.stringify(identity)).digest('hex').slice(0, interview ? 24 : 10)
  const docId = `move-${ticket.toLowerCase()}-${move.toLowerCase()}-${interview ? 'interview' : day}-${hash}`
  const body = [`# ${LABEL[move]} on ticket ${ticket}`, '', `${agent} logged this move on ${day}.`, '', result, '',
    bar ? `The move made BAR \`${bar}\`.` : '',
    interview && 'reportedFeelings' in interview ? `His reported feelings: ${interview.reportedFeelings.map(f => `${f.feeling} ${f.strength}`).join(', ')}.` : '',
    pa ? 'A felt shift is waiting for the board owner to award (provenance.pendingAward).' : ''].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const cites = (input.record?.cites ?? input.cites ?? []).filter(c => c.trim() && c !== 'frame:legacy').map(c => citeNode(c, ticket))
  const named = [...new Set([...(input.record?.plot ? [input.record.plot.campaign] : []), ...(input.record?.feedings ?? []).map(f => f.compost)]
    .map(c => citeNode(c, ticket)))].filter(to => to !== `ticket:${ticket}`)
  const data: Record<string, unknown> = {
    kind: 'bar', path: `board/moves/${docId}.md`, title: `${LABEL[move]}: ticket ${ticket}`, body,
    links: [{ to: `ticket:${ticket}`, kind: 'cites' }, ...cites.filter(to => to !== `ticket:${ticket}`).map(to => ({ to, kind: 'cites' })), ...(bar ? [{ to: `bar:${bar}`, kind: 'cites' }] : []),
      ...(chargeBar ? [{ to: `bar:${chargeBar}`, kind: 'cites' }] : []),
      ...(card ? [{ to: `move:${card}`, kind: 'cites' }] : []),
      ...named.map(to => ({ to, kind: 'cites' })),
      ...(input.receipts ?? []).map(id => ({ to: `record:${id}`, kind: 'cites' })),
      ...(interview ? [{ to: `record:${isAgentInterview(interview) ? interview.sourceRecord : interview.approvalRecord}`, kind: 'cites' }, ...(isChatInterview(interview) ? [
        { to: `record:${interview.answersRecord}`, kind: 'cites' },
        { to: `row:${interview.chargeRow}`, kind: 'cites' },
      ] : [])] : [])],
    provenance: { source: 'log_move', agent, move, ticket, at: input.at, ...(carriedAgentPlayerId ? { agentPlayerId: carriedAgentPlayerId } : {}), ...(bar ? { bar } : {}), ...(chargeBar ? { chargeBar } : {}), ...(card ? { card } : {}), ...(pa ? { pendingAward: pa } : {}),
      ...(input.receipts?.length ? { rollReceipts: input.receipts } : {}),
      ...(input.record ? { rules: MOVE_RULES_VERSION, record: input.record } : {}) },
  }
  return { ok: true, docId, data, move, ticket, bar: bar || null }
}

export function citeNode(raw: string, ticket: string): string {
  const c = raw.trim().replace(/^ticket:/, '')
  if (c === ticket.trim().replace(/^ticket:/, '')) return `ticket:${c}`
  if (/^(ticket|record|bar|row|goal|milestone|move|pr|live|frame):/.test(raw.trim())) return raw.trim()
  return `record:${raw.trim()}`
}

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
    const heads = await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records', docId: { in: recordIds } } as never, select: { docId: true, saveId: true }, take: 100 })
    const found = new Set(heads.map(h => h.docId))
    for (const r of recordIds) if (!found.has(r)) errors.push(`cite record:${r} does not resolve to a node the board holds`)
  }
  if (ticketIds.length) {
    const found = db.workTicket ? new Set((await db.workTicket.findMany({ where: { id: { in: ticketIds } }, select: { id: true } })).map(t => t.id)) : new Set(ticketIds.filter(t => t === ticket))
    for (const t of ticketIds) if (!found.has(t)) errors.push(`cite ticket:${t} does not resolve to a node the board holds`)
  }
  for (const o of other) errors.push(`cite ${o} does not resolve to a node the board holds`)
  return errors
}

type RefDb = LedgerDb & {
  workTicket: { findUnique: (a: { where: { id: string }; select: { id: true } }) => Promise<unknown> }
  customBar: { findUnique: (a: { where: { id: string }; select: { id: true; moveType: true } }) => Promise<{ moveType?: string | null } | null> }
  lensGoal?: { findFirst: (a: { where: { OR: { id?: string; stableKey?: string }[] }; select: { id: true } }) => Promise<unknown> }
}

/** Split `kind:id`; a bare id has no kind and may be any of them. */
const refOf = (raw: string): { kind: string | null; id: string } => {
  const m = raw.trim().match(/^(ticket|record|bar|goal):(.+)$/)
  return m ? { kind: m[1], id: m[2] } : { kind: null, id: raw.trim() }
}

async function recordData(db: LedgerDb, id: string): Promise<unknown | undefined> {
  const [head] = await db.boardDocHead.findMany({ where: { board: 'council', collection: 'records', docId: { in: [id] } }, select: { docId: true, saveId: true }, take: 1 })
  if (!head) return undefined
  return (await db.boardSave.findMany({ where: { id: { in: [head.saveId] } }, select: { id: true, data: true } }))[0]?.data ?? null
}

/**
 * The ids a receipt names, checked against the store and written out in full (`record:<id>`, `bar:<id>`), so the graph
 * links to the thing meant: an Open Up's campaign is something the board holds, and what a Grow Up fed is a record or BAR
 * that no other move made. A record that is not itself a logged move (a weed, or a hand-written Clean Up receipt) is
 * taken as given.
 */
export async function resolveReceiptRefs(db: RefDb, record: MoveRecord): Promise<{ record: MoveRecord; errors: string[] }> {
  const errors: string[] = []
  if (record.move === 'openUp' && record.plot) {
    const { kind, id } = refOf(record.plot.campaign), is = (k: string) => kind === null || kind === k
    const held = is('ticket') && await db.workTicket.findUnique({ where: { id }, select: { id: true } }) ? 'ticket'
      : is('record') && await recordData(db, id) !== undefined ? 'record'
      : is('bar') && await db.customBar.findUnique({ where: { id }, select: { id: true, moveType: true } }) ? 'bar'
      : is('goal') && await db.lensGoal?.findFirst({ where: { OR: [{ id }, { stableKey: id }] }, select: { id: true } }) ? 'goal' : null
    if (!held) errors.push(`plot.campaign ${record.plot.campaign} is not a ticket, record, BAR or goal the board holds`)
    else return { record: { ...record, plot: { ...record.plot, campaign: `${held}:${id}` } }, errors }
  }
  if (record.move === 'growUp' && record.feedings) {
    const feedings = await Promise.all(record.feedings.map(async f => {
      const { kind, id } = refOf(f.compost)
      const data = kind === null || kind === 'record' ? await recordData(db, id) : undefined
      const bar = data === undefined && (kind === null || kind === 'bar')
        ? await db.customBar.findUnique({ where: { id }, select: { id: true, moveType: true } }) : null
      if (data === undefined && !bar) {
        errors.push(`compost ${f.compost} (${f.face}) is not a record or BAR the board holds`)
        return f
      }
      const made = moveKey(bar ? bar.moveType : (data as { provenance?: { move?: unknown } } | null)?.provenance?.move)
      if (made && made !== 'cleanUp') errors.push(`compost ${f.compost} (${f.face}) is from ${made === 'openUp' ? 'an' : 'a'} ${LABEL[made]}; Grow Up is fed what a Clean Up pulled`)
      return { ...f, compost: `${bar ? 'bar' : 'record'}:${id}` }
    }))
    return { record: { ...record, feedings }, errors }
  }
  return { record, errors }
}

export const ledgerPrefix = (ticket: string) => `move-${ticket.trim().replace(/^ticket:/, '').toLowerCase()}-`

export interface LedgerDb {
  boardDocHead: { findMany: (args: {
    where: { board: string; collection: string; docId?: { startsWith?: string; in?: string[] } }
    orderBy?: { receivedAt: 'asc' | 'desc' }; select: { docId: true; saveId: true }; take: number
  }) => Promise<{ docId: string; saveId: string }[]> }
  boardSave: { findMany: (args: { where: { id: { in: string[] } }; select: { id: true; data: true } }) => Promise<{ id: string; data: unknown }[]> }
}

export function ledgerEntry(data: unknown): LedgerRecord | null {
  const p = data && typeof data === 'object' ? (data as { provenance?: Record<string, unknown> }).provenance : undefined
  if (!p) return null
  if (p.rules === MOVE_RULES_VERSION && p.record && typeof p.record === 'object') {
    const r = p.record as MoveRecord
    return moveKey(r.move) ? { ...r, move: moveKey(r.move)!, ...(typeof p.at === 'string' ? { loggedAt: p.at } : {}) } : null
  }
  const move = p.source === 'log_move' ? moveKey(p.move) : null
  return move ? { move, frame: LEGACY_FRAME, legacy: true } : null
}

export async function withParentFrame(
  ledger: MoveRecord[], record: MoveRecord, parentIdOf: (barId: string) => Promise<string | null>,
): Promise<MoveRecord> {
  const frame = frameOf(record)
  if (record.parentFrame || !frame.startsWith('bar:') || ledger.some(r => frameOf(r) === frame)) return record
  const parent = await parentIdOf(frame.slice('bar:'.length))
  const candidate = parent ? `bar:${parent}` : null
  return { ...record, parentFrame: candidate && ledger.some(r => frameOf(r) === candidate) ? candidate : ROOT_FRAME }
}

export type LedgerWitness = { docId: string; saveId: string; record: LedgerRecord }

export async function readLedgerWitnesses(db: LedgerDb, ticket: string): Promise<LedgerWitness[]> {
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { startsWith: ledgerPrefix(ticket) } },
    orderBy: { receivedAt: 'asc' }, select: { docId: true, saveId: true }, take: 500,
  })
  if (!heads.length) return []
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  const own = ledgerPrefix(ticket).slice('move-'.length, -1)
  const ticketOf = (d: unknown) => String((d as { provenance?: { ticket?: unknown } } | null)?.provenance?.ticket ?? '').replace(/^ticket:/, '').toLowerCase()
  return heads.flatMap(h => {
    const data = byId.get(h.saveId)
    const record = ticketOf(data) === own ? ledgerEntry(data) : null
    return record ? [{ ...h, record }] : []
  })
}

export async function readLedger(db: LedgerDb, ticket: string): Promise<LedgerRecord[]> {
  return (await readLedgerWitnesses(db, ticket)).map(w => w.record)
}

export interface OpenChargeBar { id: string; charge: Charge; data: Record<string, unknown> }

/** How big the change was, on whichever side moved most. A simulated charge reports no change, so it counts 0. */
export function chargeSize(c: Charge): number {
  const { dissatisfaction, satisfaction } = shiftChange(c)
  return Math.max(Math.abs(dissatisfaction ?? 0), Math.abs(satisfaction ?? 0))
}

/**
 * The charges on this ticket's own work, strongest first and newest first among equals: a record that cites the ticket
 * or one of its logged moves. A ticket nothing cites has none; another ticket's charge is never lent to it.
 */
export async function readOpenChargeBars(db: LedgerDb, ticket: string): Promise<OpenChargeBar[]> {
  const own = ticket.trim().replace(/^ticket:/, '')
  const movePrefix = `record:${ledgerPrefix(own)}`
  const isOwn = (node: unknown) => typeof node === 'string' && (node === `ticket:${own}` || node.startsWith(movePrefix))
  const edges = await (db as unknown as { boardEdge: { findMany: (a: unknown) => Promise<{ fromNode: string }[]> } }).boardEdge.findMany({
    where: { board: 'council', kind: 'cites', retiredAt: null, fromNode: { startsWith: 'record:' },
      OR: [{ toNode: `ticket:${own}` }, { toNode: { startsWith: movePrefix } }] },
    select: { fromNode: true },
  })
  const ids = [...new Set(edges.map(e => e.fromNode.replace(/^record:/, '')).filter(id => !id.startsWith('move-')))]
  if (!ids.length) return []
  const heads = await db.boardDocHead.findMany({
    where: { board: 'council', collection: 'records', docId: { in: ids } },
    orderBy: { receivedAt: 'desc' }, select: { docId: true, saveId: true }, take: 300,
  })
  const saves = await db.boardSave.findMany({ where: { id: { in: heads.map(h => h.saveId) } }, select: { id: true, data: true } })
  const byId = new Map(saves.map(s => [s.id, s.data]))
  return heads.flatMap(h => {
    const data = byId.get(h.saveId) as Record<string, unknown> | undefined
    const charge = data && typeof data === 'object' ? chargeOf(data) : null
    const links = Array.isArray(data?.links) ? data.links as { to?: unknown }[] : []
    return data && charge && links.some(l => isOwn(l?.to)) ? [{ id: h.docId, charge, data }] : []
  }).sort((a, b) => chargeSize(b.charge) - chargeSize(a.charge))
}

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

export async function actorOf(
  who: { via: string; playerId?: string },
  agentArg: unknown,
  creatorTypeOf: (playerId: string) => Promise<string | null>,
): Promise<'agent' | 'person'> {
  if (typeof agentArg === 'string' && agentArg.trim()) return 'agent'
  if (who.via !== 'oauth' || !who.playerId) return 'agent'
  return (await creatorTypeOf(who.playerId)) === 'agent' ? 'agent' : 'person'
}

export const MOVE_RECORD_FIELDS = ['cites', 'newFact', 'interview', 'unpacking', 'rolls', 'proposedVibeulons', 'block', 'clearance', 'card', 'chargeBar', 'builds', 'feedings', 'shows', 'reached', 'plot', 'options',
  'chosenBy', 'answeredBy', 'socratic', 'stillOpen', 'buildStarted', 'skipped', 'exemptions', 'frame', 'parentFrame'] as const

export function recordArgs(move: unknown, args: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { move }
  for (const k of MOVE_RECORD_FIELDS) if (args[k] !== undefined) out[k] = args[k]
  return out
}
