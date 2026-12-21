import { db } from '@/lib/db'
import { EXECUTION_LANE } from '@/lib/work/execution-fence'
import { memberCanReadTicket, memberTicketRefusal } from '@/lib/council/access'
import { contractGaps, contractLine, contractOf } from '@/lib/work/contract'
import { freebuffBatchThreshold, projectFreebuffDeck, stagedFreebuffLaunch } from '@/lib/work/harbour-send'
import { claimRefusal, dryLanes, steerTicket } from '@/lib/work/queue'
import { ticketBoundary } from '@/lib/work/recovery'
import { neighbours } from '@/lib/board/edges-db'
import { bad, isMember, memberScopeOf, ok, type Principal, type ToolResult } from './council-route-core-a'

// Older partial test doubles may not stub the lane table; production always has it.
const dryFor = async () => (typeof (db as { workLane?: { findMany?: unknown } }).workLane?.findMany === 'function' ? dryLanes(db) : new Set<string>())

export async function listTickets(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const lane = typeof args.lane === 'string' && args.lane ? args.lane : undefined
  const state = typeof args.state === 'string' && args.state ? args.state : undefined
  const words = typeof args.query === 'string' ? args.query.trim().split(/\s+/).filter(Boolean).slice(0, 8) : []
  const take = typeof args.limit === 'number' ? Math.max(1, Math.min(Math.floor(args.limit), 100)) : 100
  const cursor = typeof args.cursor === 'string' && args.cursor.trim() ? args.cursor.trim() : undefined
  const memberScope = isMember(who) ? memberScopeOf(who) : null
  if (memberScope && memberScope.lanes.length === 0) return ok({ board: 'council', tickets: [], next: null })
  const laneScope = memberScope
    ? [{ OR: [{ lane: { in: memberScope.lanes } }, { lanes: { hasSome: memberScope.lanes } }] }]
    : []
  const allowed: Array<{
    id: string; title: string; brief: string; basis: unknown; lane: string; lanes: string[];
    state: string; claimedBy: string | null; attempts: number; result: string | null; createdAt: Date; leaseUntil: Date | null;
  }> = []
  let cursorForBatch = cursor
  while (allowed.length <= take) {
    const batch = await db.workTicket.findMany({
      where: { AND: [{ lane, state }, { lane: { not: EXECUTION_LANE } }, ...laneScope, ...words.map(w => ({ title: { contains: w, mode: 'insensitive' as const } }))] },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: take + 1, ...(cursorForBatch ? { cursor: { id: cursorForBatch }, skip: 1 } : {}),
      select: { id: true, title: true, brief: true, basis: true, lane: true, lanes: true, state: true, claimedBy: true, attempts: true, result: true, createdAt: true, leaseUntil: true } })
    if (batch.length === 0) break
    allowed.push(...(memberScope
      ? batch.filter((t) => memberCanReadTicket(memberScope, { lane: t.lane, lanes: t.lanes, basis: t.basis }))
      : batch))
    // A full take+1 batch may have lost rows to the personal-ticket filter; read on so older allowed tickets are
    // not hidden behind it. Stop once there is a full page plus one for lookahead, or the queue runs out.
    if (allowed.length > take || batch.length <= take) break
    cursorForBatch = batch[batch.length - 1].id
  }
  const dry = await dryFor()
  const page = allowed.slice(0, take)
  const next = allowed.length > take ? page[page.length - 1].id : null
  // A scoped member's list remains exactly as before: do not expose additional
  // contract or cross-ticket data through a projection of the wider queue.
  const canLaunch = !isMember(who) && (who.via !== 'lane-token' || who.lane === 'freebuff')
  const threshold = freebuffBatchThreshold()
  const completeDeck = lane === 'freebuff' && state === 'ready' && !cursor && !next && words.length === 0
  const batchPlan = canLaunch && completeDeck && threshold !== null && !dry.has('freebuff')
    ? await projectFreebuffDeck(db, page, threshold) : null
  return ok({ board: 'council', tickets: page.map(({ brief, basis, ...t }) => ({
    ...t, lacks: contractGaps(contractOf(basis, brief)), boundary: ticketBoundary({ ...t, basis }, { dry }),
    ...(canLaunch && t.lane === 'freebuff' && t.state === 'ready'
      ? { humanStart: stagedFreebuffLaunch({ ...t, brief, basis }) } : {}),
  })), next, ...(batchPlan ? { humanStartBatch: { threshold: batchPlan.threshold, batches: batchPlan.batches } } : {}) })
}

export async function readTicket(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('read_ticket needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  if (isMember(who)) {
    const refusal = memberTicketRefusal(memberScopeOf(who), { lane: t.lane, lanes: t.lanes, basis: t.basis })
    if (refusal) return bad(refusal)
  }
  const contract = contractOf(t.basis, t.brief)
  const links = await neighbours(`ticket:${t.id}`, { direction: 'both', limit: 40 }).catch(() => [])
  return ok({ board: 'council', ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes,
    claimedBy: t.claimedBy, attempts: t.attempts, createdAt: t.createdAt, doneAt: t.doneAt, brief: t.brief, result: t.result,
    basis: t.basis }, contract, lacks: contractGaps(contract), line: contractLine(contract), links, boundary: ticketBoundary(t, { dry: await dryFor() }) })
}

export async function ticketCheck(args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  if (typeof args.id !== 'string' || !args.id.trim()) return bad('ticket_check needs id')
  const t = await db.workTicket.findUnique({ where: { id: args.id.trim() } })
  if (!t || t.lane === EXECUTION_LANE) return bad(`No ticket ${args.id}`)
  if (isMember(who)) {
    const refusal = memberTicketRefusal(memberScopeOf(who), { lane: t.lane, lanes: t.lanes, basis: t.basis })
    if (refusal) return bad(refusal)
  }
  const contract = contractOf(t.basis, t.brief)
  return ok({ board: 'council', ticket: { id: t.id, title: t.title, state: t.state, lane: t.lane, lanes: t.lanes },
    contract, lacks: contractGaps(contract), line: contractLine(contract), boundary: ticketBoundary(t, { dry: await dryFor() }) })
}

export async function steerTool(args: Record<string, unknown>): Promise<ToolResult> {
  if (typeof args.id !== 'string' || typeof args.lane !== 'string') return bad('steer_ticket needs id and lane')
  const r = await steerTicket(db, args.id, args.lane, 'mcp')
  if (!r.ok) return bad(JSON.stringify({ error: r.error, cause: r.cause, boundary: r.boundary }))
  return ok({ board: 'council', ticket: { id: r.ticket.id, state: r.ticket.state, lane: r.ticket.lane, lanes: r.ticket.lanes, attempts: r.ticket.attempts }, recovered: r.recovery !== null, recovery: r.recovery, boundary: r.boundary, ...(r.ticket.lane === 'freebuff' && r.ticket.state === 'ready' ? { humanStart: stagedFreebuffLaunch(r.ticket) } : {}), ...('split' in r && r.split ? { split: r.split } : {}), ...('quests' in r && r.quests ? { quests: r.quests } : {}), ...('bounce' in r && r.bounce ? { bounce: r.bounce } : {}) })
}

export async function chatgptTool(name: string, args: Record<string, unknown>, who: Principal): Promise<ToolResult> {
  const L = await import('@/lib/work/chatgpt-lane')
  if (name === 'lane_availability') return ok({ board: 'council', ...(await L.laneAvailability(db)) })
  const lane = L.laneOfTool(name)
  if (!lane) return bad(`unknown tool: ${name}`)
  const verb = name.slice(L.LANE_SPECS[lane].toolPrefix.length)
  const fence = {
    lane, ticketId: String(args.ticketId ?? ''), claimId: String(args.claimId ?? ''),
    fencingToken: typeof args.fencingToken === 'number' ? args.fencingToken : Number.NaN, who,
  }
  const r = await (async () => {
    if (verb === 'claim') return L.claimChatgptWork(db, { lane, who, ticketId: typeof args.ticketId === 'string' ? args.ticketId : undefined,
      by: typeof args.by === 'string' ? args.by : undefined })
    if (verb === 'checkpoint') return L.checkpointChatgptWork(db, { ...fence, summary: String(args.summary ?? ''),
      revision: typeof args.revision === 'string' ? args.revision : undefined,
      next: typeof args.next === 'string' ? args.next : undefined, private: args.private === true })
    if (verb === 'context') return L.inheritChatgptContext(db, { lane, who, ticketId: String(args.ticketId ?? '') })
    if (verb === 'renew') return L.renewChatgptWork(db, fence)
    if (verb === 'release') return L.releaseChatgptWork(db, { ...fence, reason: typeof args.reason === 'string' ? args.reason : undefined })
    if (verb === 'complete') return L.completeChatgptWork(db, { ...fence,
      evidence: (args.evidence && typeof args.evidence === 'object' ? args.evidence : {}) as {
        revision?: string; summary?: string; url?: string; commands?: { command: string; exit: number }[]; pictures?: string[]; inheritance?: never } })
    return null
  })()
  if (!r) return bad(`unknown tool: ${name}`)
  if (verb === 'claim' && r.ok && 'ticket' in r && r.ticket === null && typeof args.ticketId === 'string') {
    const refusal = await claimRefusal(db, lane, args.ticketId)
    if (refusal) return ok({ board: 'council', ...r, cause: refusal.cause, boundary: refusal.boundary })
  }
  return r.ok ? ok({ board: 'council', ...r }) : bad(r.error)
}
