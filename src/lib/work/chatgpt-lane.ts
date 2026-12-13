/**
 * The ChatGPT execution lane: an interactive, pull-only lane with its own authenticated identity, leases, checkpoints,
 * renewal, release and completion (council records chatgpt-lane-foundry-001-execution-checkpoint-001 and
 * chatgpt-lane-foundry-001-three-round-contract).
 *
 * What it adds to `lanes.ts`, and what it does not:
 *
 * - Identity is an OAuth principal allowlist, not a name a client gives itself. `CHATGPT_LANE_PLAYER_ID` and
 *   `CHATGPT_LANE_CLIENT_SHA256` name the person and the client's hash; a council token, a read-only grant or an
 *   unknown client is not lane authority. The lane has no WORK_TOKEN_CHATGPT.
 * - A claim is a lease with a fence: `claimId` and the ticket's attempt number. A lapsed claim is recovered by
 *   `returnLapsed` through the ordinary queue, and the recovered ticket's fence is a new attempt number, so the old
 *   claimant's checkpoints, renewals and completion are refused after recovery.
 * - Checkpoints live in the ticket's `basis.laneSession`, so they survive the session and are read back by another
 *   conversation through `inheritContext`. A checkpoint marked `private` is returned only to the principal that wrote
 *   it; another authorized successor sees the public ones.
 * - Every state change is written to `basis.laneSession` and every completion carries a receipt naming the lane, the
 *   principal, the revision and the commands that ran.
 */
import { createHash, randomUUID } from 'node:crypto'
import type { Prisma, PrismaClient } from '@prisma/client'
import { CAP_LIVE_MS, CHATGPT_LANE, LANES, LANE_WORKERS, isLane, leaseMs } from './lanes'
import { claimTicket, HEARTBEAT_LANES, laneState, moveTicket, MAX_ATTEMPTS } from './queue'
import { contractGaps, contractOf, type TicketContract } from './contract'
import { needsOf, NEEDS_IMAGE, releaseDependents } from './concept-art'

type Db = PrismaClient | Prisma.TransactionClient

/** What a caller may ask the lane to do; a ticket may name the subset it needs. */
export const CHATGPT_CAPABILITIES = ['claim', 'checkpoint', 'inherit', 'renew', 'release', 'complete'] as const
export type ChatgptCapability = (typeof CHATGPT_CAPABILITIES)[number]

/** The OAuth grant the lane requires. A read-only grant cannot work the lane. */
export const CHATGPT_SCOPE = 'council'

export type LaneWho = { via: string; playerId?: string; clientId?: string; scope?: string }
export type LaneEnv = Record<string, string | undefined>

export interface ChatgptGrant {
  lane: typeof CHATGPT_LANE
  playerId: string
  clientHash: string
  /** The claimant string on the ticket: attributable to the person, not to the client. */
  claimant: string
  capabilities: readonly ChatgptCapability[]
}

/**
 * Lane authority, from the environment's allowlist. Both values must be set and both must match: a missing setting
 * closes the lane rather than opening it. The client is compared by the SHA-256 of its id, so the id itself is never
 * stored on a ticket.
 */
export function chatgptLaneGrant(who: LaneWho, env: LaneEnv = process.env): ChatgptGrant | null {
  if (who.via !== 'oauth' || who.scope !== CHATGPT_SCOPE) return null
  if (!who.playerId || !who.clientId) return null
  const playerId = (env.CHATGPT_LANE_PLAYER_ID ?? '').trim()
  const clientHash = (env.CHATGPT_LANE_CLIENT_SHA256 ?? '').trim().toLowerCase()
  if (!playerId || !/^[a-f0-9]{64}$/.test(clientHash)) return null
  if (who.playerId !== playerId) return null
  if (createHash('sha256').update(who.clientId).digest('hex') !== clientHash) return null
  return { lane: CHATGPT_LANE, playerId, clientHash, claimant: `chatgpt:${playerId}`, capabilities: CHATGPT_CAPABILITIES }
}

export interface LaneCheckpoint {
  n: number
  at: string
  by: string
  summary: string
  revision?: string
  next?: string
  /** Visible only to the principal that wrote it. */
  private?: boolean
}

export interface LaneReceipt {
  lane: typeof CHATGPT_LANE
  ticket: string
  claimId: string
  fencingToken: number
  principal: string
  claimant: string
  revision: string
  commands: { command: string; exit: number }[]
  summary: string
  checkpoints: number
  contextDigest: string
  completedAt: string
  url?: string
}

export interface LaneClaim {
  claimId: string
  /** The ticket attempt number this claim was taken at. Every later move must present it. */
  fencingToken: number
  claimant: string
  principal: string
  clientHash: string
  claimedAt: string
  leaseUntil: string
  renewals: number
  endedAt?: string
  ended?: 'released' | 'completed' | 'recovered'
  checkpoints: LaneCheckpoint[]
  receipt?: LaneReceipt
}

export type LaneFailure =
  | 'unauthorized-lane-identity'
  | 'unsupported-capability'
  | 'lane-dark'
  | 'duplicate-claim'
  | 'not-chatgpt-lane'
  | 'not-claimed'
  | 'no-claim-session'
  | 'wrong-claim'
  | 'stale-fencing-token'
  | 'wrong-claimant'
  | 'expired-claim'
  | 'invalid-evidence'
  | 'already-done'

export type LaneResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: string; reason: LaneFailure }

const fail = (status: number, reason: LaneFailure, error: string): { ok: false; status: number; error: string; reason: LaneFailure } =>
  ({ ok: false, status, error, reason })

const unauthorized = () => fail(403, 'unauthorized-lane-identity',
  'The chatgpt lane requires its own authenticated identity: an OAuth grant with scope council for the allowlisted principal and client. A council token, a read-only grant or an unknown client is not lane authority.')

/** The lane session on a ticket's basis, or null. */
export function laneSession(basis: unknown): LaneClaim | null {
  const s = (basis as { laneSession?: unknown } | null | undefined)?.laneSession
  if (!s || typeof s !== 'object') return null
  const c = s as Partial<LaneClaim>
  if (typeof c.claimId !== 'string' || typeof c.fencingToken !== 'number' || typeof c.principal !== 'string') return null
  return { ...c, checkpoints: Array.isArray(c.checkpoints) ? c.checkpoints : [] } as LaneClaim
}

const withSession = (basis: unknown, session: LaneClaim): Prisma.InputJsonValue =>
  ({ ...((basis && typeof basis === 'object' ? basis : {}) as Record<string, unknown>), laneSession: session }) as unknown as Prisma.InputJsonValue

/** A stable digest of the checkpoints: what a successor verifies against a receipt. */
export function contextDigest(checkpoints: LaneCheckpoint[]): string {
  return createHash('sha256').update(JSON.stringify(checkpoints)).digest('hex')
}

interface FenceInput { claimId: string; fencingToken: number }

/** Why this caller may not move the ticket now, or null when the fence holds. */
function fence(t: { lane: string; state: string; leaseUntil: Date | null; basis: unknown }, f: FenceInput,
               grant: ChatgptGrant, now: Date): LaneFailure | null {
  if (t.lane !== CHATGPT_LANE) return 'not-chatgpt-lane'
  if (t.state !== 'claimed') return 'not-claimed'
  const s = laneSession(t.basis)
  if (!s) return 'no-claim-session'
  if (s.claimId !== f.claimId) return 'wrong-claim'
  if (s.fencingToken !== f.fencingToken) return 'stale-fencing-token'
  if (s.principal !== grant.playerId) return 'wrong-claimant'
  if (!t.leaseUntil || t.leaseUntil.getTime() <= now.getTime()) return 'expired-claim'
  return null
}

const fenceError: Record<LaneFailure, string> = {
  'unauthorized-lane-identity': 'not lane authority',
  'unsupported-capability': 'the ticket asks for a capability this lane does not hold',
  'lane-dark': "the lane's lamp is out",
  'duplicate-claim': 'the ticket is already claimed',
  'not-chatgpt-lane': 'the ticket is not in the chatgpt lane',
  'not-claimed': 'the ticket is not claimed',
  'no-claim-session': 'the ticket carries no lane claim session',
  'wrong-claim': 'the claim id does not hold this ticket',
  'stale-fencing-token': 'the fence moved: this claim was recovered',
  'wrong-claimant': 'this principal does not hold the claim',
  'expired-claim': 'the lease has lapsed',
  'invalid-evidence': 'the completion evidence is not valid',
  'already-done': 'the ticket is already done',
}

const refused = (reason: LaneFailure, status = 409) => fail(status, reason, `${reason}: ${fenceError[reason]}`)

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** The listed capabilities on a ticket, when it names any. */
function askedCapabilities(basis: unknown): string[] {
  const c = (basis as { capabilities?: unknown } | null | undefined)?.capabilities
  return Array.isArray(c) ? c.filter((x): x is string => typeof x === 'string') : []
}

async function laneIsDark(db: Db, now: Date): Promise<boolean> {
  const row = await db.workLane.findUnique({ where: { lane: CHATGPT_LANE }, select: { dry: true, dryUntil: true } })
  return !!row?.dry && (!row.dryUntil || row.dryUntil > now)
}

export interface ClaimInput {
  who: LaneWho
  by?: string
  ticketId?: string
  now?: Date
  env?: LaneEnv
}

export interface ClaimedView {
  ticket: { id: string; title: string; lane: string; state: string; leaseUntil: string | null }
  claim: { claimId: string; fencingToken: number; claimant: string; claimedAt: string; leaseUntil: string }
  resumed: boolean
  contract: TicketContract
  lacks: string[]
  checkpoints: LaneCheckpoint[]
  note: string
}

/**
 * Take the oldest ready ticket in the lane, or the ticket named. The queue's own `claimTicket` is the one writer, so
 * two conversations claiming at once cannot both win a ticket (`FOR UPDATE SKIP LOCKED`). A second claim by the same
 * principal while it already holds a live claim returns that claim instead of a duplicate; a claim by anyone else on
 * a claimed ticket is refused with `duplicate-claim`.
 */
export async function claimChatgptWork(db: Db, input: ClaimInput): Promise<LaneResult<ClaimedView | { ticket: null; reason: 'empty' }>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const now = input.now ?? new Date()
  const by = clip(input.by, 200) || grant.claimant
  const ticketId = clip(input.ticketId, 40) || undefined
  if (await laneIsDark(db, now)) return refused('lane-dark')
  const live = await db.workTicket.findFirst({
    where: { lane: CHATGPT_LANE, state: 'claimed', claimedBy: grant.claimant, leaseUntil: { gt: now } },
    orderBy: { createdAt: 'asc' },
  })
  if (live) {
    if (ticketId && live.id !== ticketId) return refused('duplicate-claim')
    return okClaim(live, grant, true, 'This conversation already holds a live claim in the lane; continuing it.')
  }
  if (ticketId) {
    const t = await db.workTicket.findUnique({ where: { id: ticketId } })
    if (!t || t.lane === 'box-execution') return fail(404, 'not-chatgpt-lane', `No ticket ${ticketId}`)
    if (t.lane !== CHATGPT_LANE) return refused('not-chatgpt-lane')
    // A lapsed claim is not a duplicate: the queue's returnLapsed recovers it in claimTicket below.
    if (t.state === 'claimed' && t.leaseUntil && t.leaseUntil > now) return refused('duplicate-claim')
    if (t.state === 'done') return refused('already-done')
    const asked = askedCapabilities(t.basis)
    const bad = asked.filter(c => !(CHATGPT_CAPABILITIES as readonly string[]).includes(c))
    if (bad.length) return refused('unsupported-capability')
  }
  const ticket = await claimTicket(db, CHATGPT_LANE, grant.claimant, now, ticketId)
  if (!ticket) return { ok: true, ticket: null, reason: 'empty' }
  const prior = laneSession(ticket.basis)
  const session: LaneClaim = {
    claimId: randomUUID(), fencingToken: ticket.attempts, claimant: grant.claimant, principal: grant.playerId,
    clientHash: grant.clientHash, claimedAt: now.toISOString(),
    leaseUntil: new Date(now.getTime() + leaseMs(CHATGPT_LANE)).toISOString(),
    renewals: 0, checkpoints: prior?.checkpoints ?? [],
  }
  const fresh = await db.workTicket.update({ where: { id: ticket.id }, data: { basis: withSession(ticket.basis, session) } })
  return okClaim(fresh, grant, false,
    prior?.checkpoints.length ? 'Claim taken; the earlier checkpoints travel with the ticket.' : 'Claim taken.')
}

function okClaim(t: { id: string; title: string; brief: string; lane: string; state: string; leaseUntil: Date | null; basis: unknown },
                 grant: ChatgptGrant, resumed: boolean, note: string): LaneResult<ClaimedView> {
  const s = laneSession(t.basis)
  if (!s) return refused('no-claim-session')
  const contract = contractOf(t.basis, t.brief)
  return {
    ok: true, resumed, note,
    ticket: { id: t.id, title: t.title, lane: t.lane, state: t.state, leaseUntil: t.leaseUntil?.toISOString() ?? null },
    claim: { claimId: s.claimId, fencingToken: s.fencingToken, claimant: s.claimant, claimedAt: s.claimedAt, leaseUntil: s.leaseUntil },
    contract, lacks: contractGaps(contract),
    checkpoints: s.checkpoints.filter(c => !c.private || s.principal === grant.playerId),
  }
}

export interface CheckpointInput extends ClaimInput {
  ticketId: string
  claimId: string
  fencingToken: number
  summary: string
  revision?: string
  next?: string
  private?: boolean
}

export interface CheckpointView {
  ticketId: string
  claimId: string
  fencingToken: number
  checkpoint: LaneCheckpoint
  checkpoints: number
  contextDigest: string
  leaseUntil: string
}

/** Append one checkpoint to the claim. The fence must still hold: claim id, attempt number, principal and lease. */
export async function checkpointChatgptWork(db: Db, input: CheckpointInput): Promise<LaneResult<CheckpointView>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const now = input.now ?? new Date()
  const summary = clip(input.summary, 4000)
  if (!summary) return fail(400, 'invalid-evidence', 'checkpoint needs summary')
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, 'not-chatgpt-lane', `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const revision = clip(input.revision, 40)
  if (revision && !/^[a-f0-9]{7,40}$/i.test(revision)) return fail(400, 'invalid-evidence', 'revision must be 7 to 40 hex characters')
  const checkpoint: LaneCheckpoint = {
    n: s.checkpoints.length + 1, at: now.toISOString(), by: s.claimant, summary,
    ...(revision ? { revision } : {}), ...(clip(input.next, 500) ? { next: clip(input.next, 500) } : {}),
    ...(input.private ? { private: true } : {}),
  }
  if (s.checkpoints.length >= 200) return fail(409, 'invalid-evidence', 'checkpoint limit reached: 200 per ticket')
  const checkpoints = [...s.checkpoints, checkpoint]
  await db.workTicket.update({ where: { id: t.id }, data: { basis: withSession(t.basis, { ...s, checkpoints }) } })
  return { ok: true, ticketId: t.id, claimId: s.claimId, fencingToken: s.fencingToken, checkpoint,
    checkpoints: checkpoints.length, contextDigest: contextDigest(checkpoints), leaseUntil: s.leaseUntil }
}

export interface FenceInputBody { ticketId: string; claimId: string; fencingToken: number; who: LaneWho; now?: Date; env?: LaneEnv }

export interface RenewView { ticketId: string; claimId: string; fencingToken: number; leaseUntil: string; renewals: number }

/** Extend the claim's lease. An expired claim is refused before the extension, so renewal cannot revive a recovered one. */
export async function renewChatgptWork(db: Db, input: FenceInputBody): Promise<LaneResult<RenewView>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const now = input.now ?? new Date()
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, 'not-chatgpt-lane', `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const until = new Date(now.getTime() + leaseMs(CHATGPT_LANE))
  const next: LaneClaim = { ...s, leaseUntil: until.toISOString(), renewals: s.renewals + 1 }
  const updated = await db.workTicket.update({ where: { id: t.id }, data: { leaseUntil: until, basis: withSession(t.basis, next) } })
  return { ok: true, ticketId: t.id, claimId: s.claimId, fencingToken: s.fencingToken,
    leaseUntil: (updated.leaseUntil ?? until).toISOString(), renewals: next.renewals }
}

export interface ReleaseView { ticketId: string; state: string; claimId: string; released: boolean }

/**
 * Give the ticket back. A release after `MAX_ATTEMPTS` claims rests held through `moveTicket`, so a ticket cannot be
 * claimed and released for ever. The checkpoints stay on the basis for the next claim.
 */
export async function releaseChatgptWork(db: Db, input: FenceInputBody & { reason?: string }): Promise<LaneResult<ReleaseView>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const now = input.now ?? new Date()
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, 'not-chatgpt-lane', `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const reason = clip(input.reason, 1000) || `released by ${s.claimant}`
  const moved = await moveTicket(db, t.id, CHATGPT_LANE, 'release', reason, now)
  if (!moved.ok) return fail(moved.status, 'not-claimed', moved.error)
  const next: LaneClaim = { ...s, ended: 'released', endedAt: now.toISOString() }
  const updated = await db.workTicket.update({ where: { id: t.id }, data: {
    basis: withSession(moved.ticket.basis, next),
    ...(moved.ticket.state === 'ready' ? { claimedBy: null, leaseUntil: null } : {}),
    ...(moved.ticket.attempts >= MAX_ATTEMPTS ? { result: moved.ticket.result } : {}),
  } })
  return { ok: true, ticketId: t.id, state: updated.state, claimId: s.claimId, released: true }
}

export interface Evidence {
  revision?: string
  commands?: { command: string; exit: number }[]
  summary?: string
  url?: string
  /** For a ticket that needs an image model: the ids of the pictures it stored (put_picture sha256, or a foundry id). */
  pictures?: string[]
}

/** A picture id the store can hold: a sha256 from put_picture, or a foundry-image / foundry-file id. */
export const PICTURE_ID = /^(?:[a-f0-9]{64}|foundry-(?:image|file)-[\w.-]{3,120})$/i

/**
 * The reasons a completion's evidence is not acceptable. Empty means valid. A ticket that needs an image model
 * (`image: true`) is finished by its pictures, so it asks for a summary and picture ids and not for a commit; a code
 * ticket still needs the revision and the commands.
 */
export function evidenceGaps(e: Evidence, image = false): string[] {
  const gaps: string[] = []
  if (!(e.summary ?? '').trim()) gaps.push('summary')
  if (image) {
    const p = Array.isArray(e.pictures) ? e.pictures : []
    if (!p.length) gaps.push('pictures (the ids put_picture returned: a concept ticket is finished by its pictures)')
    else if (p.some(x => typeof x !== 'string' || !PICTURE_ID.test(x))) gaps.push('pictures that are ids (a 64-character sha256 from put_picture, or a foundry-image id)')
    return gaps
  }
  const rev = (e.revision ?? '').trim()
  if (!/^[a-f0-9]{7,40}$/i.test(rev)) gaps.push('revision (7 to 40 hex characters)')
  const commands = Array.isArray(e.commands) ? e.commands : []
  const clean = commands.length > 0 && commands.every(c => c && typeof c.command === 'string' && c.command.trim()
    && Number.isInteger(c.exit))
  if (clean) {
    if (commands.some(c => c.exit !== 0)) gaps.push('every command must exit 0')
  } else if (!/^https:\/\//.test((e.url ?? '').trim())) {
    gaps.push('commands (one or more with their exit status) or an https url')
  }
  return gaps
}

export interface CompleteInput extends FenceInputBody {
  evidence: Evidence
  /** Test seam: does the store hold this picture id? Defaults to the real store. */
  pictureHeld?: (id: string) => Promise<boolean>
}

/** True when the store holds the picture an id names: a sha256 by its bytes, a foundry id by its reference record. */
async function pictureHeld(id: string): Promise<boolean> {
  try {
    if (/^[a-f0-9]{64}$/i.test(id)) return !!(await (await import('@/lib/board/picture-store')).readPictureBytes(id.toLowerCase()))
    const { resolveReference } = await import('@/lib/board/reference-resolver')
    return !!(await resolveReference(id))
  } catch { return false }
}

export interface CompleteView { ticketId: string; state: string; receipt: LaneReceipt; alreadyDone: boolean; released?: { id: string; released: boolean }[] }

/**
 * Finish the ticket with evidence. A repeat of the same completion answers the same receipt and writes nothing
 * (`alreadyDone`), so a retried request has one effect. Evidence is refused unless it names a revision, says what was
 * done, and carries commands with their exit status (all zero) or an https link.
 */
export async function completeChatgptWork(db: Db, input: CompleteInput): Promise<LaneResult<CompleteView>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const now = input.now ?? new Date()
  const t0 = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t0) return fail(404, 'not-chatgpt-lane', `No ticket ${input.ticketId}`)
  const prior = laneSession(t0.basis)
  if (t0.state === 'done' && prior?.receipt) {
    return { ok: true, ticketId: t0.id, state: 'done', receipt: prior.receipt, alreadyDone: true }
  }
  const why = fence(t0, input, grant, now)
  if (why) return refused(why)
  const image = needsOf(t0.basis).includes(NEEDS_IMAGE)
  const gaps = evidenceGaps(input.evidence, image)
  if (gaps.length) return fail(400, 'invalid-evidence', `invalid-evidence: the completion lacks ${gaps.join(', ')}`)
  // A picture id the store does not hold is not evidence. `held` is injectable so the lane can be tested without a store.
  if (image) {
    const missing: string[] = []
    for (const id of input.evidence.pictures ?? []) if (!(await (input.pictureHeld ?? pictureHeld)(id))) missing.push(id)
    if (missing.length) return fail(400, 'invalid-evidence', `invalid-evidence: the store holds no picture ${missing.join(', ')}; put_picture first`)
  }
  const s = laneSession(t0.basis)!
  const receipt: LaneReceipt = {
    lane: CHATGPT_LANE, ticket: t0.id, claimId: s.claimId, fencingToken: s.fencingToken,
    principal: s.principal, claimant: s.claimant,
    revision: input.evidence.revision!.trim(), commands: input.evidence.commands ?? [],
    summary: input.evidence.summary!.trim(), checkpoints: s.checkpoints.length,
    contextDigest: contextDigest(s.checkpoints), completedAt: now.toISOString(),
    ...(input.evidence.url ? { url: input.evidence.url.trim() } : {}),
  }
  const moved = await moveTicket(db, t0.id, CHATGPT_LANE, 'done', JSON.stringify(receipt), now)
  if (!moved.ok) return fail(moved.status, 'not-claimed', moved.error)
  const next: LaneClaim = { ...s, ended: 'completed', endedAt: now.toISOString(), receipt }
  const updated = await db.workTicket.update({ where: { id: t0.id }, data: { basis: withSession(moved.ticket.basis, next) } })
  // A finished concept ticket hands its pictures to the builds waiting on it.
  const released = image ? await releaseDependents(db, t0.id, input.evidence.pictures ?? [], input.evidence.summary, now) : []
  return { ok: true, ticketId: t0.id, state: updated.state, receipt, alreadyDone: false, ...(released.length ? { released } : {}) }
}

export interface InheritedContext {
  ticketId: string
  title: string
  state: string
  claim: { claimId: string; fencingToken: number; claimant: string; claimedAt: string; ended?: string } | null
  checkpoints: LaneCheckpoint[]
  contextDigest: string
  receipt: LaneReceipt | null
  contract: TicketContract
  lacks: string[]
  dependencies: unknown
  withheld: number
  note: string
}

/**
 * The context a successor conversation reads before it claims: the durable checkpoints, the last receipt and the
 * ticket's contract. Private checkpoints are counted but never returned to a different principal.
 */
export async function inheritChatgptContext(db: Db, input: { who: LaneWho; ticketId: string; env?: LaneEnv }): Promise<LaneResult<InheritedContext>> {
  const grant = chatgptLaneGrant(input.who, input.env ?? process.env)
  if (!grant) return unauthorized()
  const ticketId = clip(input.ticketId, 40)
  if (!ticketId) return fail(400, 'not-chatgpt-lane', 'context needs ticketId')
  const t = await db.workTicket.findUnique({ where: { id: ticketId } })
  if (!t || t.lane !== CHATGPT_LANE) return fail(404, 'not-chatgpt-lane', `No chatgpt ticket ${ticketId}`)
  const s = laneSession(t.basis)
  const mine = s ? s.checkpoints.filter(c => !c.private || s.principal === grant.playerId) : []
  const withheld = s ? s.checkpoints.length - mine.length : 0
  const contract = contractOf(t.basis, t.brief)
  return {
    ok: true, ticketId: t.id, title: t.title, state: t.state, checkpoints: mine,
    contextDigest: contextDigest(mine), receipt: s?.receipt ?? null,
    claim: s ? { claimId: s.claimId, fencingToken: s.fencingToken, claimant: s.claimant, claimedAt: s.claimedAt,
      ...(s.ended ? { ended: s.ended } : {}) } : null,
    contract, lacks: contractGaps(contract),
    dependencies: (t.basis as { manifest?: unknown } | null)?.manifest ?? null,
    withheld,
    note: s ? `Claim ${s.claimId} at fence ${s.fencingToken}; ${mine.length} checkpoint(s) visible, ${withheld} private to another principal.`
      : 'No lane claim has run on this ticket yet.',
  }
}

export interface AvailabilityLane {
  lane: string
  kind: 'interactive' | 'unattended'
  available: boolean
  lit: boolean
  deck: number
  claimed: number
  liveClaims: number
  maxWorkers: number
  leaseMs: number
  lastBeatAt: string | null
  needsHeartbeat: boolean
  requiresOwnIdentity: boolean
  note: string
}

/**
 * What each lane can take now, with the interactive lane told apart from the unattended ones. A ChatGPT session is
 * pull-only and cannot be assumed to be running: its lamp, its live claims and the identity requirement are the only
 * capacity signals. An unattended lane's capacity is its own worker count.
 */
export async function laneAvailability(db: Db, now = new Date()): Promise<{ at: string; lanes: AvailabilityLane[] }> {
  const states = await laneState(db, LANES, now)
  const live = await db.workTicket.groupBy({
    by: ['lane'],
    where: { lane: { in: [...LANES] }, state: 'claimed', leaseUntil: { gte: now },
      updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) } },
    _count: { _all: true },
  })
  const liveBy = new Map(live.map(r => [r.lane, r._count._all] as const))
  return {
    at: now.toISOString(),
    lanes: states.map(l => {
      const liveClaims = liveBy.get(l.lane) ?? 0
      const interactive = l.lane === CHATGPT_LANE
      return {
        lane: l.lane,
        kind: interactive ? 'interactive' : 'unattended',
        available: l.lit && liveClaims < LANE_WORKERS,
        lit: l.lit, deck: l.deck, claimed: l.held, liveClaims,
        // The same heartbeat worker_health reads, so the two tools agree (2026-12-12: one said every lane lit, the other no heartbeat).
        lastBeatAt: l.beatAt, needsHeartbeat: HEARTBEAT_LANES.includes(l.lane),
        maxWorkers: LANE_WORKERS, leaseMs: leaseMs(l.lane),
        requiresOwnIdentity: interactive,
        note: interactive
          ? 'Interactive, pull-only: only an allowlisted OAuth principal claims here, and only while the lane is lit. A closed session is not a running worker.'
          : HEARTBEAT_LANES.includes(l.lane) && !l.lit
            ? 'Unattended lane with no worker heartbeat in 45 minutes: its lamp reads out and nothing is routed or steered here.'
            : 'Unattended lane: its workers pull and heartbeat.',
      }
    }),
  }
}

/** True when a lane name exists and is the interactive lane; used by the route to name the lane in refusals. */
export const isChatgptLane = (lane: unknown): boolean => isLane(lane) && lane === CHATGPT_LANE
