import { markMoveLogged } from './progress'
import { randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { contractGaps, contractOf, laneTakes, type TicketContract } from './contract'
import { isAttendedLane, isInteractiveLane, isLane, laneKind, lanePullRefusal, LANE_SLOT_RULE, laneCeiling, laneSlotPolicy, type LaneKind } from './lanes'
import { laneGrant } from './chatgpt-lane'
import { reconcileClaimContext, type ReconciledContext } from '@/lib/board/context-reconcile-db'
import { claimTicket, dryLanes, moveTicket } from './queue'
import { normalizeAgentName } from '@/lib/mcp/agent-name'
import { calledBy, workerName, type WorkerRef } from './worker'
import { liveClaims } from './queue-admit'
import { unmergedRefusal } from './merged-gate'
import {
  cleanExemptions, cleanSkips, closeEvidence, closeResult, exemptionsOf, hashSessionSecret, LOOP_MOVES, loopMove,
  makeSessionSecret, parseSessionKey, planAfter, sessionKeyOf, sessionSecretMatches, type CloseEvidence,
  type StageStep,
} from './loop-rules'
import { homesteadFull } from '@/lib/between/farm-store'

type Db = PrismaClient | Prisma.TransactionClient

/** A loop lease is short so a closed chat gives its ticket back without waiting for the lane's four- or six-hour lease. */
export const LOOP_LEASE_MS = 30 * 60 * 1000

export interface LoopWho {
  via: 'council-token' | 'lane-token' | 'oauth'
  lane?: string
  playerId?: string
  clientId?: string
  scope?: string
  access?: string
}
export interface LoopDeps {
  claimTicket: typeof claimTicket
  moveTicket: typeof moveTicket
  /** The permanent player a worker's name stands for. */
  workerPlayer?: (db: Db, name: string) => Promise<{ id: string }>
}
/** How long an answer waits for the campaign graph: the claim has landed, and its sessionKey must reach the caller. */
export const CONTEXT_READ_MS = 5000
const defaultDeps: LoopDeps = { claimTicket, moveTicket }
const workerPlayer: NonNullable<LoopDeps['workerPlayer']> = async (db, name) =>
  (await import('@/lib/mcp/agent-player')).getOrCreateAgentPlayer(name, db as never)

export type LoopResult<T> = ({ ok: true } & T) | ({ ok: false; status: number; code: string; error: string; details?: Record<string, unknown> })
type Failure = { ok: false; status: number; code: string; error: string; details?: Record<string, unknown> }
const fail = (status: number, code: string, error: string, details?: Record<string, unknown>): Failure =>
  ({ ok: false, status, code, error, ...(details ? { details } : {}) })
const clip = (v: unknown, max: number): string => typeof v === 'string' ? v.trim().slice(0, max) : ''
const json = (v: unknown): Prisma.InputJsonValue => v as Prisma.InputJsonValue
const isUniqueViolation = (e: unknown): boolean => (e as { code?: string } | null)?.code === 'P2002'

class Rollback {
  constructor(readonly failure: Failure) {}
}

/** One database transaction when the client supports it; the fake client in unit tests can opt in. */
async function inTx<T>(db: Db, fn: (tx: Db) => Promise<T>): Promise<T> {
  const raw = db as unknown as { $transaction?: (cb: (tx: Db) => Promise<T>) => Promise<T> }
  return typeof raw.$transaction === 'function' ? raw.$transaction((tx) => fn(tx)) : fn(db)
}

/** Serializes slot checks and claims for one lane inside the transaction. No-op on a test double without raw SQL. */
async function lockLane(db: Db, lane: string): Promise<void> {
  const raw = db as unknown as { $executeRawUnsafe?: (sql: string) => Promise<unknown> }
  if (typeof raw.$executeRawUnsafe !== 'function') return
  await raw.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(hashtext('work_loop_lane:${lane.replace(/[^a-z0-9-]/gi, '')}'))`)
}

interface BeginInput {
  ticketId?: string
  lane?: string
  by?: string
  /** The named worker who takes the ticket, and who called him (worker.ts). A claim without one works as it always did. */
  worker?: string
  summoner?: string
  sessionKey?: string
  who: LoopWho
  now?: Date
  env?: Record<string, string | undefined>
}
interface AdvanceInput {
  sessionKey: string
  claimId: string
  fencingToken: number
  summary: string
  exemptions?: unknown
  skips?: unknown
  evidence?: unknown
  who: LoopWho
  now?: Date
  env?: Record<string, string | undefined>
}
interface FinishInput {
  sessionKey: string
  claimId: string
  fencingToken: number
  summary: string
  evidence: unknown
  who: LoopWho
  now?: Date
  env?: Record<string, string | undefined>
}
interface RecordInput {
  sessionKey: string
  claimId: string
  fencingToken: number
  tool: string
  summary?: string
  evidence?: unknown
  idempotencyKey?: string
  payloadHash?: string
  who: LoopWho
  now?: Date
  env?: Record<string, string | undefined>
}
interface ReleaseInput {
  sessionKey: string
  claimId: string
  fencingToken: number
  reason?: string
  /** Which of the three exits (equip.ts); the MCP tool checks it before this runs. */
  exit?: string
  who: LoopWho
  now?: Date
  env?: Record<string, string | undefined>
}

type SessionRow = {
  id: string; actor: string; lane: string; identityLevel: string; principal: string; principalRef: string | null
  playerId: string; secretHash: string; ticketId: string | null; claimId: string | null
  leaseUntil: Date | null; endReason: string | null; endedAt: Date | null
}
type ClaimRow = {
  id: string; ticketId: string; sessionId: string; playerId: string; actor: string; lane: string; claimant: string
  fencingToken: number; status: string; claimedAt: Date; leaseUntil: Date; endedAt: Date | null; endReason: string | null
}
type MoveRow = {
  id: string; claimId: string; ticketId: string; move: string; ordinal: number; status: string
  exemption: unknown; summary: string | null; evidence: unknown; openedAt: Date; closedAt: Date | null
}
type ReceiptRow = {
  id: string; sessionId: string; claimId: string; ticketId: string; moveId: string | null; kind: string; tool: string
  summary: string | null; evidence: unknown; idempotencyKey: string | null; payloadHash: string | null; createdAt: Date
}

type BeginAnswer = ReturnType<typeof view> & { sessionKey: string; receipt: { id: string }; slots: LaneSlotState }
type AdvanceAnswer = ReturnType<typeof view> & { receipt: { id: string }; steps: StageStep[] }

/** What the claim's surroundings are: the reconciled answer, or why it could not be read. Never a bare null. */
export type LoopContext = { player: string; campaign: string | null; quest: string | null }
  & ({ status: 'reconciled' } & Omit<ReconciledContext, 'campaign' | 'quest'> | { status: 'unavailable'; reason: string })

/**
 * Put the graph's answer on a claim that was just begun, resumed or advanced (ticket cmxmh95f600mz1lobqt9q9mmy). It runs
 * after the claim's transaction, so a failed read leaves the claim standing and says `unavailable` instead of undoing it;
 * the next resume tries again.
 */
async function withContext<T extends ReturnType<typeof view>>(db: Db, r: LoopResult<T>, tool: string, now: Date, who: LoopWho): Promise<LoopResult<T>> {
  if (!r.ok) return r
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${CONTEXT_READ_MS} ms`)), CONTEXT_READ_MS) })
  try {
    return await Promise.race([readContext(db, r, tool, now, who), late])
  } catch (e) {
    console.error('[work-loop] context reconcile failed', e)
    return { ...r, context: { status: 'unavailable' as const, player: r.context.player, campaign: null, quest: null, reason: 'the campaign graph could not be read; resume with your sessionKey to try again' } }
  } finally { clearTimeout(timer) }
}

/** As readNativeCampaign does: a campaign that is not LIVE reads as missing to anyone but a full council caller. */
const seesDrafts = (who: LoopWho) => who.via === 'council-token' || (who.via === 'oauth' && who.scope === 'council' && who.access !== 'member')

async function readContext<T extends ReturnType<typeof view>>(db: Db, r: { ok: true } & T, tool: string, now: Date, who: LoopWho): Promise<LoopResult<T>> {
  const [ticket, claim] = await Promise.all([
    db.workTicket.findUnique({ where: { id: r.ticket.id }, select: { id: true, basis: true, brief: true, state: true } }),
    db.workLoopClaim.findUnique({ where: { id: r.claim.id }, select: { sessionId: true } }),
  ])
  if (!ticket || !claim) throw new Error('the claim or its ticket is gone')
  const c = await reconcileClaimContext(db, { ticket, claimId: r.claim.id, sessionId: claim.sessionId, tool, now })
  const { native } = c.collective
  if (native?.status === 'resolved' && !native.live && !seesDrafts(who)) c.collective = { ...c.collective, native: { status: 'missing', id: null } }
  return { ...r, context: { status: 'reconciled' as const, player: r.context.player, ...c } }
}

function view(input: {
  session: SessionRow; claim: ClaimRow; ticket: { id: string; title: string; state: string; lane: string; basis: unknown; brief?: string }
  contract: TicketContract; move: MoveRow; moves: MoveRow[]; steps?: StageStep[]
  called?: { worker: WorkerRef; summoner: string } | null
}) {
  const { session, claim, ticket, contract, move, moves } = input
  return {
    board: 'council' as const,
    nextStage: move.move,
    session: {
      playerId: session.playerId, actor: session.actor, lane: session.lane, identityLevel: session.identityLevel,
      leaseUntil: claim.leaseUntil.toISOString(),
    },
    claim: {
      id: claim.id, ticketId: claim.ticketId, fencingToken: claim.fencingToken, claimant: claim.claimant,
      leaseUntil: claim.leaseUntil.toISOString(),
    },
    ticket: {
      id: ticket.id, title: ticket.title, state: ticket.state, lane: ticket.lane, contract, lacks: contractGaps(contract),
    },
    context: { status: 'unavailable', reason: 'not read yet', campaign: null, quest: null, player: session.playerId } as LoopContext,
    move: { id: move.id, move: move.move, status: move.status },
    moves: moves.map(m => ({ id: m.id, move: m.move, status: m.status, summary: m.summary, exemption: m.exemption })),
    ...(input.steps ? { steps: input.steps } : {}),
    ...(input.called ? { worker: input.called.worker, summoner: input.called.summoner } : {}),
  }
}

/** Why this caller may not work this lane, or null when it may. Restricted lanes keep their own allowlists. */
function laneAccess(lane: string, who: LoopWho, env: Record<string, string | undefined>): Failure | null {
  if (!isLane(lane)) return fail(400, 'lane-required', 'work_begin needs lane, or a ticketId that names the ticket')
  const attended = isAttendedLane(lane)
  if (who.via === 'lane-token') {
    if (!who.lane || who.lane !== lane)
      return fail(403, 'lane-not-allowed', `this lane token may work only the ${who.lane ?? 'unknown'} lane; ${lane} is refused`)
    if (isInteractiveLane(lane))
      return fail(403, 'unauthorized-lane-identity', `the ${lane} lane requires its own authenticated identity: an OAuth grant with scope council for the allowlisted principal and client. A lane token is not lane authority.`)
    if (attended) return null
    const why = lanePullRefusal(lane, 'lane')
    if (why) return fail(403, 'lane-not-allowed', why)
    return null
  }
  if (isInteractiveLane(lane)) {
    if (who.via === 'oauth' && who.scope === 'council' && laneGrant(lane, who, env)) return null
    return fail(403, 'unauthorized-lane-identity', `the ${lane} lane requires its own authenticated identity: an OAuth grant with scope council for the allowlisted principal and client. A council token, a read-only grant or an unknown client is not lane authority.`)
  }
  if (who.via === 'oauth' && who.scope !== 'council')
    return fail(403, 'read-only-scope', 'work tools need an OAuth grant with scope council; this connection is read-only')
  // An attended lane is started by a signed-in chat or operator session through this authenticated work loop. Its
  // legacy claim fence and its missing heartbeat do not refuse the claim; the slot check below still does.
  if (attended) return null
  const why = lanePullRefusal(lane, 'council')
  if (why) return fail(403, 'lane-not-allowed', why)
  return null
}

/** A session key only works for the principal that opened the session, and only while that caller may work its lane. */
function sessionAccess(session: SessionRow, who: LoopWho, env: Record<string, string | undefined>): Failure | null {
  const denied = laneAccess(session.lane, who, env)
  if (denied) return denied
  if (session.principal !== who.via)
    return fail(403, 'session-principal', `this session key belongs to a ${session.principal} caller, not ${who.via}`)
  if (who.via === 'oauth' && session.principalRef !== (who.playerId ?? null))
    return fail(403, 'session-principal', 'this session key belongs to another player')
  if (who.via === 'lane-token' && session.principalRef !== (who.lane ?? null))
    return fail(403, 'session-principal', 'this session key belongs to another lane')
  return null
}

async function openSession(db: Db, rawKey: string): Promise<{ ok: true; session: SessionRow } | { ok: false; status: number; code: string; error: string }> {
  const parsed = parseSessionKey(rawKey)
  if (!parsed) return fail(400, 'invalid-session-key', 'sessionKey is not valid; begin a new chat with work_begin')
  const session = await db.workLoopSession.findUnique({ where: { id: parsed.id } }) as SessionRow | null
  if (!session || !sessionSecretMatches(parsed.secret, session.secretHash))
    return fail(401, 'invalid-session-key', 'sessionKey does not hold this chat session')
  return { ok: true, session }
}

async function activeClaim(
  db: Db, input: { claimId: string; fencingToken: number; session: SessionRow; now: Date },
): Promise<{ ok: true; claim: ClaimRow; ticket: { id: string; title: string; state: string; lane: string; basis: unknown; brief: string; leaseUntil: Date | null } }
  | { ok: false; status: number; code: string; error: string }> {
  const claim = await db.workLoopClaim.findUnique({ where: { id: input.claimId } }) as ClaimRow | null
  if (!claim || claim.sessionId !== input.session.id) return fail(404, 'no-claim', 'this chat holds no such claim')
  if (claim.status !== 'active') return fail(409, 'claim-ended', `this claim is ${claim.status}`)
  if (claim.fencingToken !== input.fencingToken) return fail(409, 'stale-fencing-token', 'the fence moved: this claim is no longer current')
  if (claim.leaseUntil.getTime() <= input.now.getTime()) return fail(409, 'claim-expired', 'the loop lease has lapsed; begin again to claim the ticket')
  const ticket = await db.workTicket.findUnique({ where: { id: claim.ticketId } }) as
    { id: string; title: string; state: string; lane: string; basis: unknown; brief: string; claimedBy: string | null; leaseUntil: Date | null } | null
  if (!ticket) return fail(404, 'no-ticket', `No ticket ${claim.ticketId}`)
  if (ticket.state !== 'claimed' || ticket.claimedBy !== claim.claimant)
    return fail(409, 'claim-lost', `the ticket is ${ticket.state}; this chat no longer holds it`)
  if (!ticket.leaseUntil || ticket.leaseUntil.getTime() <= input.now.getTime())
    return fail(409, 'claim-expired', 'the ticket lease has lapsed; begin again to claim it')
  return { ok: true, claim, ticket }
}

/** Reuse a live named-player claim for an actual player operation. No display name or
 * caller supplied player id creates authority. The caller must hold the original
 * session key and OAuth principal, and the ticket itself must still have its fence. */
export async function resolveNamedWorkActor(db: Db, input: {
  sessionKey: string; claimId: string; fencingToken: number; ticket: string;
  who: LoopWho; now?: Date; env?: Record<string, string | undefined>
}): Promise<{ok: true; actorPlayerId: string; workerName: string; claimId: string} | {ok: false; reason: string}> {
  if (input.who.via !== 'oauth' || input.who.scope !== 'council' || !input.who.playerId)
    return {ok:false, reason:'authenticated work operator required'}
  const now = input.now ?? new Date()
  const loaded = await openSession(db, input.sessionKey)
  if (!loaded.ok) return {ok:false, reason:loaded.code}
  const session = loaded.session
  const denied = sessionAccess(session, input.who, input.env ?? process.env)
  if (denied) return {ok:false, reason:denied.code}
  if (session.endedAt || session.claimId !== input.claimId || session.ticketId !== input.ticket)
    return {ok:false, reason:'work session is not bound to this original ticket'}
  const active = await activeClaim(db, {session,claimId:input.claimId,fencingToken:input.fencingToken,now})
  if (!active.ok) return {ok:false, reason:active.code}
  const current = await db.workTicket.findUnique({where:{id:input.ticket},select:{attempts:true}})
  if (active.claim.ticketId !== input.ticket || current?.attempts !== input.fencingToken)
    return {ok:false, reason:'stale-fencing-token'}
  const begin = await db.workLoopReceipt.findFirst({where:{claimId:active.claim.id,kind:'begin'}})
  const named = calledBy(begin?.evidence)
  if (!named || named.worker.id !== session.playerId || named.worker.id !== active.claim.playerId)
    return {ok:false, reason:'named worker identity missing or mismatched'}
  return {ok:true,actorPlayerId:named.worker.id,workerName:named.worker.name,claimId:active.claim.id}
}

async function movesOf(db: Db, claimId: string): Promise<MoveRow[]> {
  return await db.workLoopMove.findMany({ where: { claimId }, orderBy: { ordinal: 'asc' } }) as MoveRow[]
}
const openMoveOf = (moves: MoveRow[]): MoveRow | null => moves.find(m => m.status === 'open') ?? null

async function renewLease(db: Db, claim: ClaimRow, session: SessionRow, now: Date): Promise<Date> {
  const until = new Date(now.getTime() + LOOP_LEASE_MS)
  await db.workLoopClaim.update({ where: { id: claim.id }, data: { leaseUntil: until } })
  await db.workLoopSession.update({ where: { id: session.id }, data: { leaseUntil: until } })
  const ticket = await db.workTicket.updateMany({
    where: { id: claim.ticketId, state: 'claimed', claimedBy: claim.claimant, attempts: claim.fencingToken },
    data: { leaseUntil: until },
  })
  if (ticket.count !== 1) throw new Rollback(fail(409, 'claim-lost', 'the ticket changed; this chat no longer holds it'))
  return until
}

async function receiptOut(db: Db, id: string): Promise<ReceiptRow | null> {
  return await db.workLoopReceipt.findUnique({ where: { id } }) as ReceiptRow | null
}

/** An authorized reset of the ticket's retry count, as the ticket's basis keeps it. */
export interface AuthorizedReset { kind: 'recovery' | 'retry'; action: string; at: string; by: string; attemptsBefore: number }

/**
 * The ticket's retry count (`attempts`) is also the loop claim's fencing token, and an authorized recovery resets it:
 * steer and unhold write `basis.recoveries` (#1459), and a reviewed retry writes `basis.attempts`. A lapsed claim whose
 * fence no longer equals the ticket's count is reconciled only when one of those resets explains the gap: it happened
 * after the claim began, no later than now, and it reset a count at or above the claim's fence, so the claim's attempt is
 * one the reset counted. Without such a record the gap stays unexplained and the claim is refused as stale, as before.
 * The reset never grants the old claim authority: it is marked expired, and every loop write names its own claim id.
 */
export function authorizedResetAfter(basis: unknown, claim: { claimedAt: Date; fencingToken: number }, now: Date): AuthorizedReset | null {
  const b = (basis && typeof basis === 'object' ? basis : {}) as Record<string, unknown>
  const entries: AuthorizedReset[] = []
  const take = (kind: AuthorizedReset['kind'], list: unknown, actionOf: (e: Record<string, unknown>) => string | null) => {
    if (!Array.isArray(list)) return
    for (const raw of list) {
      if (!raw || typeof raw !== 'object') continue
      const e = raw as Record<string, unknown>
      const action = actionOf(e)
      if (!action || typeof e.at !== 'string' || typeof e.attemptsBefore !== 'number' || !Number.isInteger(e.attemptsBefore)) continue
      entries.push({ kind, action, at: e.at, by: typeof e.by === 'string' ? e.by : '', attemptsBefore: e.attemptsBefore })
    }
  }
  take('recovery', b.recoveries, e => (e.action === 'steer' || e.action === 'unhold') && e.attemptsAfter === 0 ? e.action : null)
  take('retry', b.attempts, e => typeof e.aar === 'string' && e.aar ? 'retry' : null)
  const begun = claim.claimedAt.getTime()
  return entries.find(e => {
    const at = Date.parse(e.at)
    return Number.isFinite(at) && at > begun && at <= now.getTime() && e.attemptsBefore >= claim.fencingToken
  }) ?? null
}

/** A cross-lane handoff is admissible only with a recorded steer of this already-lapsed claim. */
export function authorizedSteerAfter(basis: unknown, claim: { lane: string; claimedAt: Date; leaseUntil: Date }, to: string, now: Date) {
  const raw = (basis && typeof basis === 'object' ? basis : {}) as Record<string, unknown>
  const s = raw.steered
  if (!s || typeof s !== 'object' || Array.isArray(s)) return null
  const e = s as Record<string, unknown>
  if (e.from !== claim.lane || e.to !== to || e.fromState !== 'ready' ||
      typeof e.by !== 'string' || !e.by.trim() || typeof e.at !== 'string') return null
  const at = Date.parse(e.at)
  if (!Number.isFinite(at) || at <= claim.claimedAt.getTime() || at < claim.leaseUntil.getTime() || at > now.getTime()) return null
  return { from: claim.lane, to, at: e.at, by: e.by, fromState: 'ready' }
}

/**
 * Reconcile one lapsed active loop claim before a fresh claim on its ready ticket. This never touches a live claim, a
 * completed or held ticket, or a session whose lease is still live: the claim, its session and its open move are
 * marked expired under the existing lane lock and ticket fence, the old receipt rows stay in place, and one reconcile
 * receipt records why the fresh Wake Up can be admitted. Absent an expired active claim this is a no-op.
 */
async function reconcileExpiredClaim(db: Db, ticketId: string, lane: string, now: Date): Promise<
  { ok: true; reconciled: boolean; claimId?: string } | Failure
> {
  const active = await db.workLoopClaim.findMany({ where: { ticketId, status: 'active' }, orderBy: { claimedAt: 'asc' } }) as ClaimRow[]
  const claim = active[0]
  if (!claim) return { ok: true, reconciled: false }
  if (claim.leaseUntil.getTime() > now.getTime())
    return fail(409, 'already-claimed', 'another chat holds a live claim on this ticket; wait for it to close, release or lapse')
  const session = await db.workLoopSession.findUnique({ where: { id: claim.sessionId } }) as SessionRow | null
  if (!session || session.claimId !== claim.id || session.ticketId !== claim.ticketId || session.lane !== claim.lane)
    return fail(409, 'claim-lost', 'the expired claim does not match its chat session; refusing to reconcile it')
  const sessionLapsed = session.endedAt !== null || !session.leaseUntil || session.leaseUntil.getTime() <= now.getTime()
  if (!sessionLapsed)
    return fail(409, 'already-claimed', 'the claim lease lapsed but its chat session is still live; refusing to displace it')
  const ticket = await db.workTicket.findUnique({ where: { id: ticketId } }) as
    { id: string; lane: string; state: string; claimedBy: string | null; leaseUntil: Date | null; attempts: number; basis: unknown } | null
  if (!ticket) return fail(404, 'no-ticket', `No ticket ${ticketId}`)
  if (ticket.state !== 'ready' || ticket.claimedBy !== null || ticket.leaseUntil !== null)
    return fail(409, 'claim-lost', `the ticket is ${ticket.state}; only a ready, unowned ticket is reconciled`)
  if (ticket.lane !== lane)
    return fail(409, 'claim-lost', 'the ticket moved again; refusing to reconcile from a different destination lane')
  const handoff = claim.lane === lane ? null : authorizedSteerAfter(ticket.basis, claim, lane, now)
  if (claim.lane !== lane && !handoff)
    return fail(409, 'claim-lost', 'the lapsed claim belongs to a different lane and has no matching authorized steer')
  // An authorized recovery resets attempts, which is also the fence: accept that gap only when the reset is on record.
  const reset = ticket.attempts === claim.fencingToken ? null : authorizedResetAfter(ticket.basis, claim, now)
  if (ticket.attempts !== claim.fencingToken && !reset)
    return fail(409, 'claim-lost', 'the ticket fence moved; the active claim is stale for this ticket and was not reconciled')
  const openMoves = await db.workLoopMove.findMany({ where: { claimId: claim.id, status: 'open' } }) as MoveRow[]
  const changed = await db.workLoopClaim.updateMany({
    where: { id: claim.id, status: 'active', fencingToken: claim.fencingToken, leaseUntil: { lte: now } },
    data: { status: 'expired', endedAt: now, endReason: 'lease-expired' },
  })
  if (changed.count !== 1) throw new Rollback(fail(409, 'conflict', 'the expired claim changed while it was reconciled; retry work_begin'))
  if (session.endedAt === null) {
    await db.workLoopSession.updateMany({
      where: { id: session.id, endedAt: null, claimId: claim.id },
      data: { endedAt: now, endReason: 'lease-expired', leaseUntil: null },
    })
  }
  for (const move of openMoves) {
    await db.workLoopMove.updateMany({
      where: { id: move.id, claimId: claim.id, status: 'open' },
      data: { status: 'expired', closedAt: now, summary: move.summary ?? 'loop lease expired; reconciled before a fresh claim' },
    })
  }
  await db.workLoopReceipt.create({
    data: {
      id: randomUUID(), sessionId: session.id, claimId: claim.id, ticketId, moveId: openMoves[0]?.id ?? null,
      kind: 'reconcile', tool: 'work_begin',
      summary: `expired active claim ${claim.id} (fence ${claim.fencingToken}); reconciled before fresh claim${reset ? ` after authorized ${reset.action} at ${reset.at} reset attempts ${reset.attemptsBefore} to 0` : ''}`,
      evidence: json({
        expiredClaimId: claim.id, expiredFencingToken: claim.fencingToken, expiredLeaseUntil: claim.leaseUntil.toISOString(),
        ticketAttempts: ticket.attempts, ticketState: ticket.state, priorSessionEndedAt: session.endedAt ? session.endedAt.toISOString() : null,
        ...(reset ? { authorizedReset: reset } : {}),
        ...(handoff ? { authorizedSteer: handoff } : {}),
      }), createdAt: now,
    },
  })
  return { ok: true, reconciled: true, claimId: claim.id }
}

/** Start a chat session and claim one ready ticket. No existing write path calls this yet. */
export interface LaneSlotState {
  lane: string; kind: LaneKind; alwaysOpen: boolean
  floor: number; ceiling: number; liveChats: number; capacity: number; liveSlots: number
  heldClaimIds: string[]; nextLeaseExpiresAt: string | null
  limiter: 'environment_at_capacity' | 'usage_limit' | null
  usageResetsAt: string | null
}

/**
 * Capacity follows LANE_SLOT_RULE: the live claims, plus the live chats holding none, plus a chat asking now, never
 * under the lane's floor and never over its declared ceiling. So a chat is refused for room only at the ceiling. A slot
 * is one active claim whose chat session and lease are still live. Lapsed claims free a slot at once. The lane lamp (dryLanes) is the environment's
 * report that usage is up, including a silent standing-worker lane.
 */
export async function laneSlotState(
  db: Db, lane: string, now = new Date(), env: Record<string, string | undefined> = process.env, incomingChats = 0,
): Promise<LaneSlotState> {
  const { floor, ceiling } = laneSlotPolicy(lane, env)
  const attended = isAttendedLane(lane)
  const liveSessions = await db.workLoopSession.findMany({
    where: { lane, endedAt: null, leaseUntil: { gt: now } }, select: { id: true, claimId: true },
  }) as { id: string; claimId: string | null }[]
  const liveIds = liveSessions.map(s => s.id)
  const liveChats = liveSessions.filter(s => !s.claimId).length + incomingChats
  const claims = liveIds.length ? await db.workLoopClaim.findMany({
    where: { lane, status: 'active', leaseUntil: { gt: now }, sessionId: { in: liveIds } },
    select: { id: true, sessionId: true, leaseUntil: true }, orderBy: { leaseUntil: 'asc' },
  }) as { id: string; sessionId: string; leaseUntil: Date }[] : []
  const live = claims.map(c => ({ id: c.id, leaseUntil: c.leaseUntil }))
  live.sort((a, b) => a.leaseUntil.getTime() - b.leaseUntil.getTime())
  const capacity = Math.min(ceiling, Math.max(floor, live.length + liveChats))
  // An attended lane is always open: no heartbeat or lamp check applies, and only the flexible slot capacity limits it.
  // An automated lane keeps the lamp and standing-worker heartbeat check exactly as before.
  const dry = attended ? new Set<string>() : await dryLanes(db, now)
  const usageUp = dry.has(lane)
  const laneRow = usageUp ? await db.workLane.findUnique({ where: { lane }, select: { dry: true, dryUntil: true } }) as
    { dry: boolean; dryUntil: Date | null } | null : null
  const limiter = usageUp ? 'usage_limit' as const
    // Only the ceiling is full. A lane under it opens a slot for the next chat, so it is never reported as at capacity.
    : live.length >= ceiling ? 'environment_at_capacity' as const : null
  return {
    lane, kind: laneKind(lane), alwaysOpen: attended,
    floor, ceiling, liveChats, capacity, liveSlots: live.length, heldClaimIds: live.map(c => c.id),
    nextLeaseExpiresAt: live[0]?.leaseUntil.toISOString() ?? null,
    limiter, usageResetsAt: usageUp && laneRow?.dry && laneRow.dryUntil && laneRow.dryUntil.getTime() > now.getTime()
      ? laneRow.dryUntil.toISOString() : null,
  }
}

function slotRefusal(lane: string, slots: LaneSlotState): Failure {
  const why = slots.limiter === 'usage_limit'
    ? `the environment reported its usage limit is reached${slots.usageResetsAt ? `; usage resets at ${slots.usageResetsAt}` : ''}`
    : `the lane is at its ceiling (${slots.capacity} of ${slots.ceiling} slots)`
  const held = slots.heldClaimIds.length ? slots.heldClaimIds.join(', ') : 'none'
  const frees = slots.nextLeaseExpiresAt ? `a slot frees when the next lease expires at ${slots.nextLeaseExpiresAt}` : 'a slot frees when a claim is released'
  const raise = slots.limiter === 'usage_limit'
    ? 'More slots would not help until usage resets.'
    : `To open more, set WORK_LANE_CEILINGS (${lane}=${slots.ceiling + 1} or higher) in the deployment's environment. ${LANE_SLOT_RULE}`
  const error = `no_slots_available in ${lane}: ${why}. Limiter is ${slots.limiter}. Capacity is ${slots.capacity}, held claims are ${held}; ${frees} or when usage resets. ${raise}`
  return fail(409, 'no_slots_available', error, {
    lane, kind: slots.kind, alwaysOpen: slots.alwaysOpen,
    capacity: slots.capacity, floor: slots.floor, ceiling: slots.ceiling, liveChats: slots.liveChats,
    liveSlots: slots.liveSlots, heldClaimIds: slots.heldClaimIds, limiter: slots.limiter,
    nextLeaseExpiresAt: slots.nextLeaseExpiresAt, usageResetsAt: slots.usageResetsAt,
  })
}

/** Start a chat session and claim one ready ticket. No existing write path calls this yet. */
export async function beginLoopWork(db: Db, input: BeginInput, deps: LoopDeps = defaultDeps): Promise<LoopResult<BeginAnswer>> {
  const now = input.now ?? new Date()
  const by = clip(input.by, 80)
  const env = input.env ?? process.env
  const named = input.worker === undefined ? null : workerName(input.worker)
  if (named && !named.ok) return fail(400, 'worker-name', named.error)
  if (input.sessionKey) {
    try {
      return await withContext<BeginAnswer>(db, await inTx<LoopResult<BeginAnswer>>(db, async (tx) => {
        const loaded = await openSession(tx, input.sessionKey!)
        if (!loaded.ok) return loaded
        const session = loaded.session
        const denied = sessionAccess(session, input.who, env)
        if (denied) return denied
        if (session.endedAt) return fail(409, 'session-ended', `this chat session ended (${session.endReason ?? 'closed'}); call work_begin without sessionKey for a new one`)
        if (!session.claimId || !session.ticketId) return fail(409, 'no-claim', 'this session holds no claim')
        const claim = await tx.workLoopClaim.findUnique({ where: { id: session.claimId } }) as ClaimRow | null
        if (!claim || claim.status !== 'active' || claim.leaseUntil.getTime() <= now.getTime())
          return fail(409, 'claim-ended', 'this session no longer holds a live claim')
        const ctx = await activeClaim(tx, { claimId: claim.id, fencingToken: claim.fencingToken, session, now })
        if (!ctx.ok) return ctx
        const moves = await movesOf(tx, claim.id)
        const move = openMoveOf(moves)
        if (!move) return fail(409, 'no-open-move', 'this claim has no open move')
        const contract = contractOf(ctx.ticket.basis, ctx.ticket.brief)
        const until = await renewLease(tx, claim, session, now)
        const prior = await tx.workLoopReceipt.findFirst({ where: { claimId: claim.id, kind: 'begin' }, orderBy: { createdAt: 'desc' } }) as ReceiptRow | null
        const called = calledBy(prior?.evidence)
        if (named && normalizeAgentName(named.name) !== normalizeAgentName(called?.worker.name ?? ''))
          throw new Rollback(fail(409, 'worker-fixed', `this claim is ${called ? `${called.worker.name}'s` : 'held with no named worker'}; ${named.name} takes a ticket with a fresh work_begin`))
        const slots = await laneSlotState(tx, session.lane, now, env)
        return { ok: true, ...view({ session: { ...session, leaseUntil: until }, claim: { ...claim, leaseUntil: until }, ticket: ctx.ticket, contract, move, moves, called }), sessionKey: input.sessionKey!, receipt: { id: prior?.id ?? '' }, slots }
      }), 'work_begin', now, input.who)
    } catch (e) {
      if (e instanceof Rollback) return e.failure
      if (isUniqueViolation(e)) return fail(409, 'already-claimed', 'another chat already holds a live claim on this ticket or session')
      throw e
    }
  }

  const ticketId = clip(input.ticketId, 64) || undefined
  let lane = clip(input.lane, 40) || (input.who.via === 'lane-token' ? input.who.lane ?? '' : '')
  const ticket = ticketId ? await db.workTicket.findUnique({ where: { id: ticketId } }) as
    { id: string; title: string; brief: string; basis: unknown; lane: string; state: string } | null : null
  if (ticketId && !ticket) return fail(404, 'no-ticket', `No ticket ${ticketId}`)
  if (ticket) lane = ticket.lane
  const denied = laneAccess(lane, input.who, env)
  if (denied) return denied
  if (ticket) {
    if (ticket.state === 'held') return fail(409, 'triage-required', `ticket ${ticket.id} is held; triage it before a normal claim`)
    if (ticket.state !== 'ready') return fail(409, 'ticket-not-ready', `ticket ${ticket.id} is ${ticket.state}; only a ready ticket can be claimed`)
    const contract = contractOf(ticket.basis, ticket.brief)
    if (!laneTakes(lane, contract)) {
      const lacks = contractGaps(contract)
      return fail(409, 'contract-incomplete', `${lane} needs the ticket contract first; lacks ${lacks.join(', ')}. Amend the ticket, then claim it.`)
    }
  }

  // Outside the claim's transaction: two chats calling a new name at once race on its unique index, and the loser reads the winner's row.
  const worker: WorkerRef | null = named ? { id: (await (deps.workerPlayer ?? workerPlayer)(db, named.name)).id, name: named.name } : null
  // Weeds eat capacity: an agent whose every bed is under one clears them before taking anything new (Wendell, 2027-01-01).
  if (worker) {
    const weeds = await homesteadFull(db, worker.id)
    if (weeds) return fail(409, 'homestead-full-of-weeds', `${worker.name}'s every bed is under a weed. Clear one before taking a ticket: ${weeds.slice(0, 5).join('; ')}`, { weeds })
  }

  try {
    return await withContext<BeginAnswer>(db, await inTx<LoopResult<BeginAnswer>>(db, async (tx) => {
      await lockLane(tx, lane)
      const slots = await laneSlotState(tx, lane, now, env, 1)
      if (slots.limiter) return slotRefusal(lane, slots)

      // Reconcile only expired active loop state before claiming, under the same lane lock and ticket fence.
      if (ticketId) {
        const rec = await reconcileExpiredClaim(tx, ticketId, lane, now)
        if (!rec.ok) throw new Rollback(rec)
      } else {
        // Find lapsed claims for ready tickets in this destination, including authorized transfers from other lanes.
        const readyTickets = await tx.workTicket.findMany({ where: { lane, state: 'ready' }, select: { id: true } })
        const expired = await tx.workLoopClaim.findMany({
          where: { ticketId: { in: readyTickets.map(t => t.id) }, status: 'active', leaseUntil: { lte: now } }, select: { ticketId: true },
        }) as { ticketId: string }[]
        for (const row of expired) {
          const ready = await tx.workTicket.findUnique({ where: { id: row.ticketId }, select: { state: true, lane: true } }) as { state: string; lane: string } | null
          if (!ready || ready.state !== 'ready' || ready.lane !== lane) continue
          const rec = await reconcileExpiredClaim(tx, row.ticketId, lane, now)
          if (!rec.ok) throw new Rollback(rec)
        }
      }

      const secret = makeSessionSecret()
      // The lock is this chat's alone, so one worker called in two chats never shares a claim; the identity is the worker's.
      const chatId = `chat-${randomUUID().replace(/-/g, '').slice(0, 12)}`
      const playerId = worker?.id ?? chatId
      const actor = by || (input.who.via === 'oauth' ? `player:${input.who.playerId}` : input.who.via)
      const called = worker ? { worker, summoner: clip(input.summoner, 80) || actor } : null
      const principalRef = input.who.via === 'oauth' ? input.who.playerId ?? null : input.who.via === 'lane-token' ? input.who.lane ?? null : null
      const identityLevel = input.who.via === 'oauth' ? 'oauth-chat' : 'shared-chat'
      const sessionId = randomUUID()
      await tx.workLoopSession.create({
        data: {
          id: sessionId, actor, lane, identityLevel, principal: input.who.via, principalRef, playerId,
          secretHash: hashSessionSecret(secret), leaseUntil: new Date(now.getTime() + LOOP_LEASE_MS),
        },
      })
      const session = await tx.workLoopSession.findUnique({ where: { id: sessionId } }) as SessionRow
      const claimant = `${lane}:${chatId}`
      const claimed = await deps.claimTicket(tx, lane, claimant, now, ticketId)
      if (!claimed) {
        // A full lane also answers null (queue-admit.ts), so say which it was: a ready ticket is not the reason then.
        const holders = await liveClaims(tx, lane, now)
        if (holders.length >= laneCeiling(lane, env)) throw new Rollback(fail(409, 'lane-full',
          `${lane} already holds ${holders.length} live claims, its ceiling of ${laneCeiling(lane, env)}, held by ${[...new Set(holders)].join(', ')}`))
        throw new Rollback(fail(409, 'no-ticket', `no ready ticket is available in ${lane}${ticketId ? ` (${ticketId} was not ready there)` : ''}`))
      }
      const freshContract = contractOf(claimed.basis, claimed.brief)
      if (!laneTakes(lane, freshContract)) {
        const lacks = contractGaps(freshContract)
        throw new Rollback(fail(409, 'contract-incomplete', `${lane} needs the ticket contract first; lacks ${lacks.join(', ')}. Amend the ticket, then claim it.`))
      }
      const until = new Date(now.getTime() + LOOP_LEASE_MS)
      const claimId = randomUUID(), moveId = randomUUID(), receiptId = randomUUID()
      const ticketLease = await tx.workTicket.updateMany({
        where: { id: claimed.id, state: 'claimed', claimedBy: claimant, attempts: claimed.attempts },
        data: { leaseUntil: until },
      })
      if (ticketLease.count !== 1) throw new Rollback(fail(409, 'claim-lost', `the ticket ${claimed.id} changed while this chat was claiming it`))
      const claimRow = await tx.workLoopClaim.create({
        data: {
          id: claimId, ticketId: claimed.id, sessionId, playerId, actor, lane, claimant,
          fencingToken: claimed.attempts, claimedAt: now, leaseUntil: until,
        },
      }) as ClaimRow
      const move = await tx.workLoopMove.create({
        data: { id: moveId, claimId, ticketId: claimed.id, move: 'wakeUp', ordinal: 0, openedAt: now },
      }) as MoveRow
      await tx.workLoopSession.update({
        where: { id: sessionId }, data: { ticketId: claimed.id, claimId, leaseUntil: until },
      })
      await tx.workLoopReceipt.create({
        data: {
          id: receiptId, sessionId, claimId, ticketId: claimed.id, moveId, kind: 'begin', tool: 'work_begin',
          summary: `${worker ? `${worker.name} ` : ''}claimed ${claimed.id} in ${lane}; opened Wake Up`, createdAt: now,
          ...(called ? { evidence: json(called) } : {}),
        },
      })
      const fresh = await tx.workTicket.findUnique({ where: { id: claimed.id } }) as
        { id: string; title: string; state: string; lane: string; basis: unknown; brief: string }
      const contract = contractOf(fresh.basis, fresh.brief)
      const currentSlots = await laneSlotState(tx, lane, now, env)
      return {
        ok: true, ...view({ session: { ...session, ticketId: claimed.id, claimId, leaseUntil: until }, claim: claimRow,
          ticket: fresh, contract, move, moves: [move], called }),
        sessionKey: sessionKeyOf(sessionId, secret), receipt: { id: receiptId }, slots: currentSlots,
      }
    }), 'work_begin', now, input.who)
  } catch (e) {
    if (e instanceof Rollback) return e.failure
    if (isUniqueViolation(e)) return fail(409, 'already-claimed', 'another chat already holds a live claim on this ticket or session; resume with your sessionKey or try another ticket')
    throw e
  }
}

export async function advanceLoopWork(db: Db, input: AdvanceInput): Promise<LoopResult<AdvanceAnswer>> {
  const now = input.now ?? new Date()
  const env = input.env ?? process.env
  const summary = clip(input.summary, 4000)
  if (!summary) return fail(400, 'summary-required', 'work_advance needs summary: what this move found or did')
  try {
    return await withContext<AdvanceAnswer>(db, await inTx<LoopResult<AdvanceAnswer>>(db, async (tx) => {
      const loaded = await openSession(tx, input.sessionKey)
      if (!loaded.ok) return loaded
      const session = loaded.session
      const denied = sessionAccess(session, input.who, env)
      if (denied) return denied
      if (session.endedAt) return fail(409, 'session-ended', `this chat session ended (${session.endReason ?? 'closed'})`)
      const ctx = await activeClaim(tx, { claimId: input.claimId, fencingToken: input.fencingToken, session, now })
      if (!ctx.ok) return ctx
      const moves = await movesOf(tx, ctx.claim.id)
      const current = openMoveOf(moves)
      if (!current) return fail(409, 'no-open-move', 'this claim has no open move')
      const move = loopMove(current.move)
      if (!move) return fail(500, 'bad-move', `the stored move ${current.move} is not a basic move`)
      if (move === 'showUp') return fail(409, 'finish-required', 'Show Up closes the ticket: call work_finish with a check result or https link')

      const exemptions = cleanExemptions(input.exemptions, move)
      if (typeof exemptions === 'string') return fail(400, 'bad-exemption', exemptions)
      const skips = cleanSkips(input.skips)
      if (typeof skips === 'string') return fail(400, 'bad-skip', skips)
      const currentExemption = exemptions.length ? exemptions : current.exemption
      const withCurrent = moves.map(m => m.id === current.id
        ? { ...m, status: 'done', exemption: currentExemption } : m)
      const plan = planAfter(move, exemptionsOf(withCurrent), skips)
      if (!plan.ok) return fail(409, 'move-cannot-skip', plan.error)

      const evidence = input.evidence && typeof input.evidence === 'object' ? input.evidence : null
      await tx.workLoopMove.update({
        where: { id: current.id },
        data: { status: 'done', summary, closedAt: now, ...(currentExemption ? { exemption: json(currentExemption) } : {}), ...(evidence ? { evidence: json(evidence) } : {}) },
      })
      // The stage is a move done under this claim, so the claim does not count toward the three-claim stop.
      if (typeof (tx as { $executeRaw?: unknown }).$executeRaw === 'function') await markMoveLogged(tx as never, ctx.claim.ticketId, move, now)
      const created: MoveRow[] = []
      for (const step of plan.steps) {
        const ordinal = LOOP_MOVES.indexOf(step.move)
        const row = await tx.workLoopMove.create({
          data: {
            id: randomUUID(), claimId: ctx.claim.id, ticketId: ctx.claim.ticketId, move: step.move, ordinal, openedAt: now,
            status: step.status, summary: step.status === 'skipped' ? step.reason ?? null : null, closedAt: step.status === 'skipped' ? now : null,
            ...(step.status === 'skipped' ? { evidence: json({ skipped: true, exemptionBy: step.exemptionBy }) } : {}),
          },
        }) as MoveRow
        created.push(row)
      }
      const next = created.find(m => m.status === 'open')!
      const until = await renewLease(tx, ctx.claim, session, now)
      const receiptId = randomUUID()
      await tx.workLoopReceipt.create({
        data: {
          id: receiptId, sessionId: session.id, claimId: ctx.claim.id, ticketId: ctx.claim.ticketId, moveId: current.id,
          kind: 'move', tool: 'work_advance', summary, evidence: json({ ...(evidence ?? {}), exemptions, skips, next: next.move }), createdAt: now,
        },
      })
      const allMoves = [...withCurrent.map(m => m.id === current.id ? { ...m, status: 'done', summary, closedAt: now, exemption: currentExemption } : m), ...created]
      const contract = contractOf(ctx.ticket.basis, ctx.ticket.brief)
      return {
        ok: true, ...view({ session: { ...session, leaseUntil: until }, claim: { ...ctx.claim, leaseUntil: until },
          ticket: ctx.ticket, contract, move: next, moves: allMoves, steps: plan.steps }),
        receipt: { id: receiptId }, steps: plan.steps,
      }
    }), 'work_advance', now, input.who)
  } catch (e) {
    if (e instanceof Rollback) return e.failure
    if (isUniqueViolation(e)) return fail(409, 'conflict', 'this move collided with another write; read the claim state and retry')
    throw e
  }
}

export async function finishLoopWork(db: Db, input: FinishInput, deps: LoopDeps = defaultDeps): Promise<LoopResult<{
  board: 'council'; ticket: { id: string; state: string; lane: string; result: string | null }
  receipt: { id: string }; alreadyDone: boolean
}>> {
  const now = input.now ?? new Date()
  const env = input.env ?? process.env
  try {
    // Read any pull request named here before the transaction opens, so moveTicket inside it answers from the cache.
    await unmergedRefusal(`${input.summary ?? ''} ${JSON.stringify(input.evidence ?? '')}`)
    return await inTx(db, async (tx) => {
      const loaded = await openSession(tx, input.sessionKey)
      if (!loaded.ok) return loaded
      const session = loaded.session
      const denied = sessionAccess(session, input.who, env)
      if (denied) return denied
      if (session.endedAt) {
        if (session.endReason === 'completed' && session.claimId) {
          const priorClaim = await tx.workLoopClaim.findUnique({ where: { id: session.claimId } }) as ClaimRow | null
          if (priorClaim && priorClaim.id === input.claimId && priorClaim.fencingToken === input.fencingToken) {
            const prior = await tx.workLoopReceipt.findFirst({ where: { claimId: priorClaim.id, kind: 'finish' }, orderBy: { createdAt: 'desc' } }) as ReceiptRow | null
            const ticket = await tx.workTicket.findUnique({ where: { id: priorClaim.ticketId } }) as { id: string; state: string; lane: string; result: string | null }
            if (prior) return { ok: true, board: 'council', ticket: { id: ticket.id, state: ticket.state, lane: ticket.lane, result: ticket.result }, receipt: { id: prior.id }, alreadyDone: true }
          }
        }
        return fail(409, 'session-ended', `this chat session ended (${session.endReason ?? 'closed'})`)
      }
      // A partial finish from before the transaction fix can leave the claim completed with a receipt and no ended session.
      const pre = await tx.workLoopClaim.findUnique({ where: { id: input.claimId } }) as ClaimRow | null
      if (pre && pre.sessionId === session.id && pre.fencingToken === input.fencingToken && pre.status === 'completed') {
        const prior = await tx.workLoopReceipt.findFirst({ where: { claimId: pre.id, kind: 'finish' }, orderBy: { createdAt: 'desc' } }) as ReceiptRow | null
        if (prior) {
          await tx.workLoopSession.update({ where: { id: session.id }, data: { endedAt: now, endReason: 'completed', leaseUntil: null } })
          const ticket = await tx.workTicket.findUnique({ where: { id: pre.ticketId } }) as { id: string; state: string; lane: string; result: string | null }
          return { ok: true, board: 'council', ticket: { id: ticket.id, state: ticket.state, lane: ticket.lane, result: ticket.result }, receipt: { id: prior.id }, alreadyDone: true }
        }
      }
      const summary = clip(input.summary, 4000)
      if (!summary) return fail(400, 'summary-required', 'work_finish needs summary: what the aligned action did')
      const evidence = closeEvidence(input.evidence)
      if (typeof evidence === 'string') return fail(400, 'evidence-required', evidence)
      const ctx = await activeClaim(tx, { claimId: input.claimId, fencingToken: input.fencingToken, session, now })
      if (!ctx.ok) return ctx
      const moves = await movesOf(tx, ctx.claim.id)
      const current = openMoveOf(moves)
      if (!current || current.move !== 'showUp')
        return fail(409, 'show-up-required', `Show Up is the closing stage; the open stage is ${current?.move ?? 'none'}. Finish the required stages first.`)
      const result = closeResult(summary, evidence as CloseEvidence)
      const moved = await deps.moveTicket(tx, ctx.claim.ticketId, ctx.claim.lane, 'done', result, now)
      if (!moved.ok) return fail(moved.status || 409, 'close-refused', moved.error)
      const receiptId = randomUUID()
      await tx.workLoopMove.update({ where: { id: current.id }, data: { status: 'done', summary, evidence: json(evidence), closedAt: now } })
      await tx.workLoopClaim.update({ where: { id: ctx.claim.id }, data: { status: 'completed', endedAt: now, endReason: 'completed' } })
      await tx.workLoopSession.update({ where: { id: session.id }, data: { endedAt: now, endReason: 'completed', leaseUntil: null } })
      await tx.workLoopReceipt.create({
        data: {
          id: receiptId, sessionId: session.id, claimId: ctx.claim.id, ticketId: ctx.claim.ticketId, moveId: current.id,
          kind: 'finish', tool: 'work_finish', summary, evidence: json(evidence), createdAt: now,
        },
      })
      return {
        ok: true, board: 'council',
        ticket: { id: moved.ticket.id, state: moved.ticket.state, lane: moved.ticket.lane, result: moved.ticket.result ?? result },
        receipt: { id: receiptId }, alreadyDone: false,
      }
    })
  } catch (e) {
    if (e instanceof Rollback) return e.failure
    if (isUniqueViolation(e)) return fail(409, 'conflict', 'the finish collided with another write; retry the same finish to read its receipt')
    throw e
  }
}

/**
 * Record a work write against the open move. Enforcement is off in this pull request; the later gate calls this after a
 * write is admitted. Repeating an idempotency key returns the first receipt.
 */
export async function recordLoopWork(db: Db, input: RecordInput): Promise<LoopResult<{ receipt: ReceiptRow; already: boolean; nextStage: string }>> {
  const now = input.now ?? new Date()
  const env = input.env ?? process.env
  const tool = clip(input.tool, 80)
  if (!tool) return fail(400, 'tool-required', 'recordLoopWork needs tool')
  try {
    return await inTx(db, async (tx) => {
      const loaded = await openSession(tx, input.sessionKey)
      if (!loaded.ok) return loaded
      const session = loaded.session
      const denied = sessionAccess(session, input.who, env)
      if (denied) return denied
      if (session.endedAt) return fail(409, 'session-ended', `this chat session ended (${session.endReason ?? 'closed'})`)
      const ctx = await activeClaim(tx, { claimId: input.claimId, fencingToken: input.fencingToken, session, now })
      if (!ctx.ok) return ctx
      const key = clip(input.idempotencyKey, 120) || null
      if (key) {
        const prior = await tx.workLoopReceipt.findFirst({ where: { claimId: ctx.claim.id, idempotencyKey: key } }) as ReceiptRow | null
        if (prior) {
          const moves = await movesOf(tx, ctx.claim.id)
          return { ok: true, receipt: prior, already: true, nextStage: openMoveOf(moves)?.move ?? 'none' }
        }
      }
      const moves = await movesOf(tx, ctx.claim.id)
      const current = openMoveOf(moves)
      if (!current) return fail(409, 'no-open-move', 'this claim has no open move')
      await renewLease(tx, ctx.claim, session, now)
      const row = await tx.workLoopReceipt.create({
        data: {
          id: randomUUID(), sessionId: session.id, claimId: ctx.claim.id, ticketId: ctx.claim.ticketId, moveId: current.id,
          kind: 'write', tool, summary: clip(input.summary, 1000) || `wrote through ${tool}`, evidence: input.evidence === undefined ? undefined : json(input.evidence),
          idempotencyKey: key, payloadHash: clip(input.payloadHash, 128) || null, createdAt: now,
        },
      }) as ReceiptRow
      return { ok: true, receipt: row, already: false, nextStage: current.move }
    })
  } catch (e) {
    if (e instanceof Rollback) return e.failure
    if (isUniqueViolation(e)) return fail(409, 'conflict', 'this idempotency key was just written; read the receipt and retry')
    throw e
  }
}

/** Release a live claim, ending the chat session and freeing its lane slot. The queue's release breaker still applies. */
export async function releaseLoopWork(db: Db, input: ReleaseInput, deps: LoopDeps = defaultDeps): Promise<LoopResult<{
  board: 'council'; ticket: { id: string; state: string; lane: string }; receipt: { id: string }; alreadyDone?: boolean
}>> {
  const now = input.now ?? new Date()
  const env = input.env ?? process.env
  try {
    return await inTx(db, async (tx) => {
      const loaded = await openSession(tx, input.sessionKey)
      if (!loaded.ok) return loaded
      const session = loaded.session
      const denied = sessionAccess(session, input.who, env)
      if (denied) return denied
      if (session.endedAt) {
        if (session.endReason === 'released' && session.claimId) {
          const priorClaim = await tx.workLoopClaim.findUnique({ where: { id: session.claimId } }) as ClaimRow | null
          if (priorClaim && priorClaim.id === input.claimId && priorClaim.fencingToken === input.fencingToken) {
            const prior = await tx.workLoopReceipt.findFirst({ where: { claimId: priorClaim.id, kind: 'release' }, orderBy: { createdAt: 'desc' } }) as ReceiptRow | null
            const ticket = await tx.workTicket.findUnique({ where: { id: priorClaim.ticketId } }) as { id: string; state: string; lane: string }
            if (prior) return { ok: true, board: 'council', ticket: { id: ticket.id, state: ticket.state, lane: ticket.lane }, receipt: { id: prior.id }, alreadyDone: true }
          }
        }
        return fail(409, 'session-ended', `this chat session ended (${session.endReason ?? 'closed'})`)
      }
      const ctx = await activeClaim(tx, { claimId: input.claimId, fencingToken: input.fencingToken, session, now })
      if (!ctx.ok) return ctx
      const reason = clip(input.reason, 1000) || 'released by the chat session'
      const moved = await deps.moveTicket(tx, ctx.claim.ticketId, ctx.claim.lane, 'release', reason, now)
      if (!moved.ok) return fail(moved.status || 409, 'release-refused', moved.error)
      await tx.workLoopClaim.update({ where: { id: ctx.claim.id }, data: { status: 'released', endedAt: now, endReason: 'released', leaseUntil: now } })
      await tx.workLoopSession.update({ where: { id: session.id }, data: { endedAt: now, endReason: 'released', leaseUntil: null } })
      const moves = await movesOf(tx, ctx.claim.id)
      const open = openMoveOf(moves)
      if (open) await tx.workLoopMove.update({ where: { id: open.id }, data: { status: 'released', summary: reason, closedAt: now } })
      const receiptId = randomUUID()
      await tx.workLoopReceipt.create({
        data: {
          id: receiptId, sessionId: session.id, claimId: ctx.claim.id, ticketId: ctx.claim.ticketId, moveId: open?.id ?? null,
          kind: 'release', tool: 'work_release', summary: reason, createdAt: now,
          evidence: input.exit ? json({ exit: input.exit }) : undefined,
        },
      })
      return { ok: true, board: 'council', ticket: { id: moved.ticket.id, state: moved.ticket.state, lane: moved.ticket.lane }, receipt: { id: receiptId }, alreadyDone: false }
    })
  } catch (e) {
    if (e instanceof Rollback) return e.failure
    if (isUniqueViolation(e)) return fail(409, 'conflict', 'the release collided with another write; retry the same release to read its receipt')
    throw e
  }
}

/** Read one receipt by id, for idempotent tool answers and tests. */
export async function loopReceipt(db: Db, id: string): Promise<ReceiptRow | null> {
  return await receiptOut(db, id)
}
