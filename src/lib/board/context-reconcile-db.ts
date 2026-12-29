/**
 * @file Load what context-reconcile.ts compares, from the graph the store already keeps, and keep a receipt of it
 * (ticket cmxmh95f600mz1lobqt9q9mmy; qualified on Player Context ticket cmxntz6vw02ickv9n1uxrceew, whose claim answered
 * a null campaign and quest because the loop read only the ticket's basis).
 * @description No second graph: it walks `board_edges`, reads the same records and tickets, and asks bar-alignment.ts
 * what a campaign is and subgraph.ts what is private. Rules:
 *   - Ancestry is typed. Only `parent` and `serves` edges, and a campaign or quest the basis declares, are walked.
 *     A `cites` edge is reported as something a repair could look at and never read as identity.
 *   - An id is an identity only when the store holds it. A record that is private ends the walk there.
 *   - The nearest campaign wins when one sits inside the other; two that do not are ambiguous, and nobody picks here.
 *   - The collective campaign and the personal LensGoal are resolved apart, and each says how it resolved.
 * The only write is a `context` receipt on the caller's own claim, or on the ticket's last claim for terminal
 * attribution (a terminal reconciliation never claims, reopens, executes or awards).
 */
import { createHash, randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { isPrivateDoc } from '@/lib/graph/subgraph'
import { contractOf } from '@/lib/work/contract'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { isCampaign, MAX_ANCESTRY, type Doc } from './bar-alignment'
import { nodeId } from './edges'
import {
  reconcile, resolveGoal, type AlignmentStatus, type Current, type Delta, type Inherited, type PersonalAlignment,
} from './context-reconcile'

type Db = PrismaClient | Prisma.TransactionClient
const BOARD = 'council'
const MAX_WALK_NODES = 200
/** A record named as a campaign itself; `campaign-milestone-gate-001` only mentions one. */
const NAMED_CAMPAIGN = /(^|-)(sub)?campaign(-\d+)?$/

export interface CollectiveAlignment {
  status: AlignmentStatus
  campaign: string | null
  quest: string | null
  /** The Campaign row bound to the record. A record campaign with none is named here and stays unbound. */
  native: { status: 'resolved' | 'missing'; id: string | null; live?: boolean } | null
  /** Campaigns that contain the resolved one, by id. */
  within: string[]
  candidates?: string[]
  /** Ids the ticket only cites: where a repair might look, never evidence of ancestry. */
  citedOnly?: string[]
  reason?: string
}
export interface ContextSnapshot { collective: CollectiveAlignment; personal: PersonalAlignment; current: Current }
export interface TicketForContext { id: string; basis: unknown; brief?: string | null; state?: string }

type Placed = { state: 'placed' | 'unplaced' | 'unauthorized'; doc: Doc | null }
const bare = (node: string) => node.slice(node.indexOf(':') + 1)
const typeOf = (node: string) => node.slice(0, node.indexOf(':'))
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const sorted = (a: Iterable<string>) => [...new Set(a)].sort()

/** Whether the store holds a node and this reader may see it. A type the store cannot answer for is unplaced. */
export async function place(db: Db, node: string): Promise<Placed> {
  const type = typeOf(node), id = bare(node)
  if (type === 'record' || type === 'row') {
    const row = await db.boardSave.findFirst({
      where: { board: BOARD, collection: type === 'record' ? 'records' : 'rows', docId: id },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true },
    })
    const doc = row?.data && typeof row.data === 'object' && !Array.isArray(row.data) ? row.data as Doc : null
    if (!doc) return { state: 'unplaced', doc: null }
    return isPrivateDoc(doc) ? { state: 'unauthorized', doc: null } : { state: 'placed', doc }
  }
  if (type === 'ticket') return { state: await db.workTicket.findUnique({ where: { id }, select: { id: true } }) ? 'placed' : 'unplaced', doc: null }
  return { state: 'unplaced', doc: null }
}

export const isCampaignNode = (node: string, p: Placed | undefined) => {
  if (typeOf(node) !== 'record' || p?.state !== 'placed' || !isCampaign(bare(node), p.doc)) return false
  return NAMED_CAMPAIGN.test(bare(node)) || p.doc?.barType === 'campaign' || p.doc?.kind === 'campaign' || p.doc?.isCampaign === true
}
const isQuestNode = (node: string, p: Placed | undefined) =>
  p?.state === 'placed' && (p.doc?.barType === 'quest' || p.doc?.kind === 'quest')

/** Every node reachable from `start` along `up`, without `start` unless a loop comes back to it. */
function above(start: string, up: Map<string, string[]>): Set<string> {
  const seen = new Set<string>(), stack = [...(up.get(start) ?? [])]
  while (stack.length) { const n = stack.pop()!; if (seen.has(n)) continue; seen.add(n); stack.push(...(up.get(n) ?? [])) }
  return seen
}
/** The members no other member sits below: the nearest ones. */
const nearest = (nodes: string[], up: Map<string, string[]>) => nodes.filter(n => !nodes.some(m => m !== n && above(m, up).has(n)))

/** Resolve a ticket's collective campaign, personal goal and dependencies from the store. Reads only. */
export async function loadContext(db: Db, ticket: TicketForContext, opts: { asOf: string; owners: string[]; inherited?: Inherited | null; purpose?: 'work' | 'terminal' }): Promise<ContextSnapshot> {
  const start = `ticket:${ticket.id}`
  const basis = (ticket.basis && typeof ticket.basis === 'object' ? ticket.basis : {}) as Record<string, unknown>
  const placed = new Map<string, Placed>([[start, { state: 'placed', doc: null }]])
  const up = new Map<string, string[]>()
  const link = (from: string, to: string) => { const l = up.get(from) ?? []; if (from !== to && !l.includes(to)) up.set(from, [...l, to]) }

  // What the ticket declares joins the walk as a link of its own, so a contradiction with the graph is visible as two campaigns.
  const declared: string[] = []
  for (const k of ['campaign', 'quest'] as const) {
    const v = text(basis[k]).replace(/^(campaign|quest):/, '')
    // Prose ("Dress the village") is not an id, and a declared id still has to be found below.
    if (v && !/\s/.test(v)) { const n = nodeId(v, 'record'); declared.push(n); link(start, n) }
  }
  let ring = [start], truncated = false
  for (let d = 0; d <= MAX_ANCESTRY && ring.length; d++) {
    const edges = await db.boardEdge.findMany({
      where: { board: BOARD, fromNode: { in: ring }, kind: { in: ['parent', 'serves'] }, retiredAt: null },
      select: { fromNode: true, toNode: true }, orderBy: [{ fromNode: 'asc' }, { toNode: 'asc' }],
    })
    // A goal is a personal alignment; it is resolved below and is no part of the collective walk.
    for (const e of edges) if (typeOf(e.toNode) !== 'goal') link(e.fromNode, e.toNode)
    const fresh = sorted(ring.flatMap(n => up.get(n) ?? [])).filter(n => !placed.has(n))
    if (fresh.length && (d === MAX_ANCESTRY || placed.size + fresh.length > MAX_WALK_NODES)) { truncated = true; for (const n of fresh) placed.set(n, { state: 'unplaced', doc: null }); break }
    await Promise.all(fresh.map(async n => { placed.set(n, await place(db, n)) }))
    // Nothing is learned through a node that is missing or private.
    ring = fresh.filter(n => placed.get(n)!.state === 'placed')
  }

  const nodes = [...placed.keys()].filter(n => n !== start)
  const campaigns = nodes.filter(n => isCampaignNode(n, placed.get(n)))
  const roots = nearest(campaigns, up)
  const quests = nearest(nodes.filter(n => isQuestNode(n, placed.get(n))), up)
  const withheld = nodes.filter(n => placed.get(n)!.state === 'unauthorized')
  const missing = nodes.filter(n => placed.get(n)!.state === 'unplaced')
  const base = { campaign: null, quest: quests.length === 1 ? bare(quests[0]) : null, native: null, within: [] }
  let collective: CollectiveAlignment
  if (truncated) collective = { ...base, status: 'unresolved', reason: 'the ancestry is longer than one read follows' }
  else if (roots.length === 1) {
    const id = bare(roots[0])
    // An exact id or slug only. A near match is not a binding.
    const native = await db.campaign.findMany({ where: { OR: [{ id }, { slug: id }] }, select: { id: true, status: true }, take: 2 })
    collective = {
      ...base, status: 'resolved', campaign: id,
      native: native.length === 1 ? { status: 'resolved', id: native[0].id, live: native[0].status === 'LIVE' } : { status: 'missing', id: null },
      within: sorted([...above(roots[0], up)].filter(n => campaigns.includes(n)).map(bare)),
    }
  } else if (campaigns.length) collective = { ...base, status: 'ambiguous', candidates: sorted((roots.length ? roots : campaigns).map(bare)),
    reason: roots.length ? 'typed links reach campaigns that are not inside one another' : 'the campaigns contain each other in a loop' }
  else if (withheld.length) collective = { ...base, status: 'unauthorized', reason: 'the typed ancestry leads into a private record' }
  else {
    const cites = await db.boardEdge.findMany({ where: { board: BOARD, fromNode: start, kind: 'cites', retiredAt: null }, select: { toNode: true }, orderBy: { toNode: 'asc' }, take: 10 })
    const lost = declared.filter(n => missing.includes(n))
    collective = { ...base, status: 'unresolved', ...(cites.length ? { citedOnly: cites.map(c => c.toNode) } : {}),
      reason: lost.length ? `the ticket declares ${lost.map(bare).join(', ')}, which the store does not hold`
        : missing.length ? 'the typed ancestry names an id the store does not hold'
          : nodes.length ? 'the typed ancestry reaches no campaign' : 'the ticket has no parent or serves link to a campaign or quest' }
  }

  const goal = contractOf(ticket.basis, ticket.brief ?? '').goal
  const key = goal?.replace(/^goal:/, '')
  const rows = key ? await db.lensGoal.findMany({
    where: { OR: [{ id: key }, { stableKey: key }] }, take: 3,
    select: { id: true, stableKey: true, playerId: true, title: true, cadence: true, status: true, supersededById: true },
  }) : []
  const personal = resolveGoal(goal, rows, opts.owners, { purpose: opts.purpose === 'terminal' ? 'historical' : 'future' })

  // Dependencies are what blocks this ticket; a supersedes edge says what replaced one.
  const blocks = await db.boardEdge.findMany({ where: { board: BOARD, toNode: start, kind: 'blocks', retiredAt: null }, select: { fromNode: true }, orderBy: { fromNode: 'asc' }, take: MAX_WALK_NODES })
  const dependencies = sorted(blocks.map(b => b.fromNode))
  const watched = sorted([...dependencies, ...(opts.inherited?.dependencies ?? [])])
  const replaced = watched.length ? await db.boardEdge.findMany({ where: { board: BOARD, toNode: { in: watched }, kind: 'supersedes', retiredAt: null }, select: { fromNode: true, toNode: true }, orderBy: [{ toNode: 'asc' }, { fromNode: 'asc' }] }) : []
  const supersededBy: Record<string, string> = {}, twice: { subject: string; ids: string[] }[] = []
  for (const to of sorted(replaced.map(r => r.toNode))) {
    const by = sorted(replaced.filter(r => r.toNode === to).map(r => r.fromNode))
    if (by.length === 1) supersededBy[to] = by[0]; else twice.push({ subject: `supersedes:${to}`, ids: by })
  }
  // Ids inherited earlier are placed again, so one that has since vanished or turned private is caught.
  const before = opts.inherited ? [...opts.inherited.ancestors, ...(opts.inherited.campaign ? [`record:${opts.inherited.campaign}`] : [])] : []
  const recheck = sorted([...watched, ...Object.values(supersededBy), ...before]).filter(n => !placed.has(n))
  await Promise.all(recheck.map(async n => { placed.set(n, await place(db, n)) }))

  const listed = (state: Placed['state']) => {
    const hit = [...placed].filter(([, p]) => p.state === state).map(([n]) => n)
    // `campaign` is carried by its bare id, so a blocked campaign record is blocked under both spellings.
    return sorted([...hit, ...hit.filter(n => n.startsWith('record:')).map(bare)])
  }
  const current: Current = {
    asOf: opts.asOf,
    campaign: collective.campaign ?? undefined,
    personalGoal: personal.goal ?? undefined,
    ancestors: sorted(nodes), dependencies, supersededBy,
    rulings: [], creations: [], bars: [],
    unplaced: listed('unplaced'), unauthorized: listed('unauthorized'),
    ambiguous: [...(collective.status === 'ambiguous' ? [{ subject: 'campaign', ids: collective.candidates ?? [] }] : []),
      ...(quests.length > 1 ? [{ subject: 'quest', ids: quests.map(bare) }] : []), ...twice],
    // Recorded regression living-binding-m1-m2-reconcile-regression-001: a missing native binding stays a typed
    // unresolved root, and new evidence under it refreshes nothing.
    unresolvedRoot: collective.status !== 'resolved' ? `collective campaign ${collective.status}: ${collective.reason}`
      : collective.native?.status === 'missing' ? `campaign record ${collective.campaign} has no native Campaign bound to it` : undefined,
  }
  return { collective, personal, current }
}

export interface ReconciledContext {
  campaign: string | null
  quest: string | null
  collective: CollectiveAlignment
  personal: PersonalAlignment
  reconcile: Pick<Delta, 'status' | 'proposal' | 'changes' | 'conflicts' | 'held'> & { withheld: number; event: string; receiptId: string; replayed: boolean }
}

/** The people whose LensGoals the council serves: the ids /api/lenses/goals and the board page already use. */
export const goalOwners = (env: Record<string, string | undefined> = process.env) =>
  [env.COUNCIL_MENU_PLAYER_ID, env.BOARD_OWNER_PLAYER_ID].filter((x): x is string => !!x)

const EMPTY: Inherited = { at: '', ancestors: [], dependencies: [], rulings: [], creations: [], bars: [] }

/**
 * Reconcile the ticket a claim holds against the graph now, and keep a receipt. The last receipt on the ticket says what
 * was inherited before; this one carries it forward, refreshed only when the delta allows it. The receipt holds before,
 * after, evidence and `event`, a digest of the repair itself (no time, claim or reader in it), so the same repair is
 * recognised in any later claim. A replay is a repeat of the ticket's latest receipt: a context that changes and changes
 * back is a new change and gets its own receipt. It records no price, payee or award: those are not decided.
 */
export async function reconcileClaimContext(db: Db, input: {
  ticket: TicketForContext; claimId: string; sessionId: string; tool: string; now: Date; owners?: string[]
}): Promise<ReconciledContext> {
  const { ticket, claimId } = input
  const last = await db.workLoopReceipt.findFirst({ where: { ticketId: ticket.id, kind: 'context' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
  const held = (last?.evidence as { inherited?: Inherited } | null | undefined)?.inherited
  const before = held && Array.isArray(held.ancestors) ? held : null
  const snap = await loadContext(db, ticket, { asOf: input.now.toISOString(), owners: input.owners ?? goalOwners(), inherited: before })
  const { collective, personal, current } = snap
  // The caller holds this claim, so it is not another worker's quest: its own context may be refreshed.
  const delta = reconcile({ id: ticket.id, state: ticket.state ?? 'claimed', desireSubject: `ticket:${ticket.id}`, inherited: before ?? EMPTY }, current)
  const blocked = { unplaced: current.unplaced ?? [], unauthorized: current.unauthorized ?? [] }
  const event = createHash('sha256').update(JSON.stringify([ticket.id, delta.changes, delta.conflicts, delta.status, collective, personal, blocked])).digest('hex')
  // The last receipt is in the key, so two callers who read the same one still write one receipt between them.
  const key = `context:${event}:${last?.id ?? 'first'}`
  const answer = (receiptId: string, replayed: boolean): ReconciledContext => ({
    campaign: collective.campaign, quest: collective.quest, collective, personal,
    reconcile: { status: delta.status, proposal: delta.proposal, changes: delta.changes, conflicts: delta.conflicts, held: delta.held,
      withheld: new Set([...blocked.unplaced, ...blocked.unauthorized].map(n => n.replace(/^record:/, ''))).size, event, receiptId, replayed },
  })
  if (last?.claimId === claimId && (last.evidence as { event?: string } | null)?.event === event) return answer(last.id, true)
  const receipt = await persistContextReceipt(db, {
    claimId, sessionId: input.sessionId, ticketId: ticket.id, tool: input.tool, now: input.now, idempotencyKey: key,
    summary: `context ${delta.status}: ${delta.proposal}; collective ${collective.status}, personal ${personal.status}`,
    evidence: {
      schema: 'context-reconcile-1', event, before, inherited: delta.refreshed ?? before,
      delta: { status: delta.status, proposal: delta.proposal, changes: delta.changes, conflicts: delta.conflicts, held: delta.held },
      collective, personal, withheld: blocked,
    },
  })
  return answer(receipt.id, receipt.replayed)
}

/** The one receipt writer both the work loop and terminal attribution use: the same repair is recognised by its key. */
async function persistContextReceipt(db: Db, input: {
  claimId: string; sessionId: string; ticketId: string; tool: string; now: Date; idempotencyKey: string; summary: string; evidence: Record<string, unknown>
}): Promise<{ id: string; replayed: boolean }> {
  const prior = await db.workLoopReceipt.findFirst({ where: { claimId: input.claimId, idempotencyKey: input.idempotencyKey } })
  if (prior) return { id: prior.id, replayed: true }
  const id = randomUUID()
  try {
    await db.workLoopReceipt.create({ data: {
      id, claimId: input.claimId, sessionId: input.sessionId, ticketId: input.ticketId, kind: 'context', tool: input.tool,
      idempotencyKey: input.idempotencyKey, createdAt: input.now, summary: input.summary,
      evidence: JSON.parse(JSON.stringify(input.evidence)) as Prisma.InputJsonValue,
    } })
  } catch (e) {
    // Two callers at once: the first receipt stands and both answer it.
    if ((e as { code?: string } | null)?.code !== 'P2002') throw e
    const won = await db.workLoopReceipt.findFirst({ where: { claimId: input.claimId, idempotencyKey: input.idempotencyKey } })
    if (won) return { id: won.id, replayed: true }
    throw e
  }
  return { id, replayed: false }
}

/** A ticket whose work is over: terminal attribution reads it and records what it finds; it never reopens it. */
export const TERMINAL_TICKET_STATES = ['done', 'failed'] as const

export interface HistoricalGoal {
  status: AlignmentStatus
  goal: string | null
  /** False for a closed goal: its identity is history, and it cannot take future work. */
  eligibleForFutureWork: boolean
  goalStatus?: string
  supersededBy?: string | null
  historicalOnly?: boolean
  reason?: string
}

export interface TerminalAttributionResult {
  ok: true
  board: 'council'
  ticket: { id: string; state: string; lane: string; doneAt: string | null; claimedBy: string | null }
  attribution: {
    schema: 'terminal-attribution-1'
    event: string
    collective: CollectiveAlignment
    personal: PersonalAlignment
    historicalGoal: HistoricalGoal
    reconcile: Pick<Delta, 'status' | 'proposal' | 'changes' | 'conflicts' | 'held'> & { fingerprint: string }
    before: Inherited | null
    /** Terminal reconciliation proposes and applies no refresh; nothing on the ticket is rewritten. */
    applied: false
  }
  preserved: { reopened: false; claimed: false; executed: false; awarded: false }
  receipt: { id: string; replayed: boolean }
}
export interface TerminalAttributionRefusal {
  ok: false
  board: 'council'
  status: number
  code: 'no-ticket' | 'not-terminal'
  error: string
}

/**
 * Reconcile the historical attribution of a terminal ticket through the same loader, resolver and reconcile rules the
 * work loop uses. A closed LensGoal resolves as historical identity with eligibleForFutureWork false; a missing,
 * ambiguous, private or citation-only attribution stays as it resolved. The ticket keeps its state, doneAt, ownership,
 * contract, edges and practice ledger. One `context` receipt is written on the ticket's last claim, or under a stable
 * terminal scope when no claim exists, with an event digest that makes an identical replay return that same receipt.
 */
export async function reconcileTerminalAttribution(db: Db, input: {
  ticketId: string; now: Date; owners?: string[]; tool?: string
}): Promise<TerminalAttributionResult | TerminalAttributionRefusal> {
  const ticket = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!ticket || ticket.lane === EXECUTION_LANE) return { ok: false, board: 'council', status: 404, code: 'no-ticket', error: `No ticket ${input.ticketId}` }
  if (!(TERMINAL_TICKET_STATES as readonly string[]).includes(ticket.state))
    return { ok: false, board: 'council', status: 409, code: 'not-terminal', error: `The ticket is ${ticket.state}; terminal attribution applies only to a done or failed ticket.` }

  const last = await db.workLoopReceipt.findFirst({ where: { ticketId: ticket.id, kind: 'context' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] })
  const held = (last?.evidence as { inherited?: Inherited } | null | undefined)?.inherited
  const before = held && Array.isArray(held.ancestors) ? held : null
  const snap = await loadContext(db, ticket, { asOf: input.now.toISOString(), owners: input.owners ?? goalOwners(), inherited: before, purpose: 'terminal' })
  const { collective, personal, current } = snap
  const delta = reconcile({ id: ticket.id, state: ticket.state, desireSubject: `ticket:${ticket.id}`, inherited: before ?? EMPTY }, current)
  const blocked = { unplaced: current.unplaced ?? [], unauthorized: current.unauthorized ?? [] }
  const event = createHash('sha256').update(JSON.stringify(['terminal-attribution-1', ticket.id, delta.changes, delta.conflicts, delta.status, collective, personal, blocked])).digest('hex')
  const key = `context:${event}`
  const historicalGoal: HistoricalGoal = {
    status: personal.status, goal: personal.goal, eligibleForFutureWork: personal.eligibleForFutureWork === true,
    ...(personal.goalStatus ? { goalStatus: personal.goalStatus } : {}),
    ...(personal.supersededBy !== undefined ? { supersededBy: personal.supersededBy } : {}),
    ...(personal.historicalOnly ? { historicalOnly: true } : {}),
    ...(personal.reason ? { reason: personal.reason } : {}),
  }
  const claim = await db.workLoopClaim.findFirst({ where: { ticketId: ticket.id }, orderBy: [{ claimedAt: 'desc' }, { id: 'desc' }] })
  const claimId = claim?.id ?? `terminal:${ticket.id}`
  const sessionId = claim?.sessionId ?? `terminal:${ticket.id}`
  const doneAt = ticket.doneAt ? ticket.doneAt.toISOString() : null
  const receipt = await persistContextReceipt(db, {
    claimId, sessionId, ticketId: ticket.id, tool: input.tool ?? 'reconcile_terminal_attribution', now: input.now, idempotencyKey: key,
    summary: `terminal attribution ${personal.status}: historical goal ${personal.goal ?? 'unresolved'}; collective ${collective.status}; reconcile ${delta.status}`,
    evidence: {
      schema: 'terminal-attribution-1', event, before, inherited: before, applied: false,
      delta: { status: delta.status, proposal: delta.proposal, changes: delta.changes, conflicts: delta.conflicts, held: delta.held, fingerprint: delta.fingerprint },
      collective, personal, historicalGoal, withheld: blocked,
      preserved: { state: ticket.state, doneAt, lane: ticket.lane, claimedBy: ticket.claimedBy ?? null },
    },
  })
  return {
    ok: true, board: 'council',
    ticket: { id: ticket.id, state: ticket.state, lane: ticket.lane, doneAt, claimedBy: ticket.claimedBy ?? null },
    attribution: {
      schema: 'terminal-attribution-1', event, collective, personal, historicalGoal,
      reconcile: { status: delta.status, proposal: delta.proposal, changes: delta.changes, conflicts: delta.conflicts, held: delta.held, fingerprint: delta.fingerprint },
      before, applied: false,
    },
    preserved: { reopened: false, claimed: false, executed: false, awarded: false },
    receipt,
  }
}
