/**
 * The interactive execution lanes, ChatGPT first and Claude Team (`claude-team`, 2026-12-15) built the same way: each
 * an interactive, pull-only lane with its own authenticated identity, leases, checkpoints,
 * renewal, release and completion (council records chatgpt-lane-foundry-001-execution-checkpoint-001 and
 * chatgpt-lane-foundry-001-three-round-contract).
 *
 * What it adds to `lanes.ts`, and what it does not:
 *
 * - Identity is an OAuth principal allowlist, not a name a client gives itself. `CHATGPT_LANE_PLAYER_ID` and
 *   `CHATGPT_LANE_CLIENT_SHA256` name the person and the client's hash; a council token, a read-only grant or an
 *   unknown client is not lane authority. The lane has no WORK_TOKEN_CHATGPT. The claude-team lane reads
 *   `CLAUDE_TEAM_LANE_PLAYER_ID` and `CLAUDE_TEAM_LANE_CLIENT_SHA256` the same way (see `LANE_SPECS`), and a grant for
 *   one lane is no authority in the other.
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
import { CAP_LIVE_MS, LANE_SLOT_RULE, CHATGPT_LANE, CLAUDE_TEAM_LANE, GEMINI_LANE, LANES, laneCeiling, isAttendedLane, isInteractiveLane, isLane, leaseMs,
  type InteractiveLane } from './lanes'
import { claimTicket, HEARTBEAT_LANES, laneState, moveTicket, MAX_ATTEMPTS } from './queue'
import { contractGaps, contractOf, type TicketContract } from './contract'
import { checkInvocation, parseInvocation, storedRuns, type PracticeFinding, type PracticeInvocation } from './practice-gate'
import { needsOf, NEEDS_IMAGE, releaseDependents } from './concept-art'

type Db = PrismaClient | Prisma.TransactionClient

/** What a caller may ask the lane to do; a ticket may name the subset it needs. */
export const CHATGPT_CAPABILITIES = ['claim', 'checkpoint', 'inherit', 'renew', 'release', 'complete'] as const
export type ChatgptCapability = (typeof CHATGPT_CAPABILITIES)[number]

/** The OAuth grant the lane requires. A read-only grant cannot work the lane. */
export const CHATGPT_SCOPE = 'council'

export type LaneWho = { via: string; playerId?: string; clientId?: string; scope?: string }
export type LaneEnv = Record<string, string | undefined>

/**
 * What tells one interactive lane from another: its allowlist settings, its claimant prefix, its tool names and how it
 * reads to a person. A claimant is `<lane>:<player>`, so the same person signed in to both lanes holds two claimants.
 */
export interface InteractiveLaneSpec {
  lane: InteractiveLane
  label: string
  playerEnv: string
  clientEnv: string
  toolPrefix: string
  /**
   * Allowlist entries kept in code beside the settings, for a lane enrolled by ruling rather than by a settings change.
   * They are not secrets: a client hash is what whoami shows its own caller, and the player id is a player's id. The
   * settings still add to them, and a malformed settings entry still closes the lane.
   */
  builtIn?: { playerId: string; clientHashes: readonly string[] }
}

/**
 * The Google OAuth client Gemini signs in with, enrolled 2026-12-20 (ticket cmxwplfbn03kb9o99fh0o2yek): whoami read
 * `player: test-admin, scope: council, access: admin` and this `clientSha256` with `workLane: null`.
 */
export const GEMINI_ENROLLED_CLIENT_SHA256 = 'eb0084f2f5fe6f4df28dd284605c930377377b62f038663f67e00c962a06b069'

export const LANE_SPECS: Record<InteractiveLane, InteractiveLaneSpec> = {
  [CHATGPT_LANE]: { lane: CHATGPT_LANE, label: 'ChatGPT', playerEnv: 'CHATGPT_LANE_PLAYER_ID',
    clientEnv: 'CHATGPT_LANE_CLIENT_SHA256', toolPrefix: 'chatgpt_' },
  [CLAUDE_TEAM_LANE]: { lane: CLAUDE_TEAM_LANE, label: 'Claude Team', playerEnv: 'CLAUDE_TEAM_LANE_PLAYER_ID',
    clientEnv: 'CLAUDE_TEAM_LANE_CLIENT_SHA256', toolPrefix: 'claude_team_' },
  [GEMINI_LANE]: { lane: GEMINI_LANE, label: 'Gemini', playerEnv: 'GEMINI_LANE_PLAYER_ID',
    clientEnv: 'GEMINI_LANE_CLIENT_SHA256', toolPrefix: 'gemini_',
    builtIn: { playerId: 'test-admin', clientHashes: [GEMINI_ENROLLED_CLIENT_SHA256] } },
}

/** Every interactive lane, in the order whoami reads their allowlists. */
export const INTERACTIVE_LANE_ORDER = Object.keys(LANE_SPECS) as InteractiveLane[]

/** The interactive lane a tool name belongs to (`chatgpt_claim` → chatgpt, `claude_team_claim` → claude-team), or null. */
export function laneOfTool(name: string): InteractiveLane | null {
  for (const spec of Object.values(LANE_SPECS)) if (name.startsWith(spec.toolPrefix)) return spec.lane
  return null
}

export interface ChatgptGrant {
  lane: InteractiveLane
  playerId: string
  clientHash: string
  /** The claimant string on the ticket: attributable to the person, not to the client. */
  claimant: string
  capabilities: readonly ChatgptCapability[]
}

/** The SHA-256 of an OAuth client id, as the allowlist settings hold it. `whoami` shows it so a session can be allowlisted. */
export const clientSha256 = (clientId: string): string => createHash('sha256').update(clientId).digest('hex')

/**
 * Lane authority, from the environment's allowlist. Both values must be set and both must match: a missing setting
 * closes the lane rather than opening it. The client is compared by the SHA-256 of its id, so the id itself is never
 * stored on a ticket. The client setting may list several hashes separated by commas (one person's clients on more
 * than one device); every entry must be a full hash, or the lane stays closed.
 */
export function laneGrant(lane: InteractiveLane, who: LaneWho, env: LaneEnv = process.env,
                          /** The client's hash when it is already known (tests of a client whose id is not ours to hold). */
                          knownClientHash?: string): ChatgptGrant | null {
  const spec = LANE_SPECS[lane]
  if (!spec) return null
  if (who.via !== 'oauth' || who.scope !== CHATGPT_SCOPE) return null
  if (!who.playerId || !who.clientId) return null
  const playerId = (env[spec.playerEnv] ?? '').trim() || (spec.builtIn?.playerId ?? '')
  const set = (env[spec.clientEnv] ?? '').split(',').map(h => h.trim().toLowerCase()).filter(Boolean)
  if (!set.every(h => /^[a-f0-9]{64}$/.test(h))) return null
  // The built-in clients belong to the built-in player: a settings player of someone else does not inherit them.
  const builtIn = spec.builtIn && playerId === spec.builtIn.playerId ? spec.builtIn.clientHashes : []
  const hashes = [...set, ...builtIn]
  if (!playerId || !hashes.length) return null
  if (who.playerId !== playerId) return null
  const clientHash = knownClientHash ?? clientSha256(who.clientId)
  if (!hashes.includes(clientHash)) return null
  return { lane, playerId, clientHash, claimant: `${lane}:${playerId}`, capabilities: CHATGPT_CAPABILITIES }
}

/** The first interactive lane whose allowlist admits this caller: what whoami reports as `workLane`, or null. */
export function workLaneGrant(who: LaneWho, env: LaneEnv = process.env, knownClientHash?: string): ChatgptGrant | null {
  for (const lane of INTERACTIVE_LANE_ORDER) {
    const grant = laneGrant(lane, who, env, knownClientHash)
    if (grant) return grant
  }
  return null
}

export const chatgptLaneGrant = (who: LaneWho, env: LaneEnv = process.env): ChatgptGrant | null => laneGrant(CHATGPT_LANE, who, env)

export interface LaneCheckpoint {
  n: number
  at: string
  by: string
  summary: string
  revision?: string
  next?: string
  /** Visible only to the principal that wrote it. */
  private?: boolean
  /** The typed practice invocation this checkpoint carried, and any flags the practice gate raised (practice-gate.ts). */
  practice?: PracticeInvocation
  flags?: PracticeFinding[]
}

export interface LaneReceipt {
  lane: InteractiveLane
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
  | 'not-claude-team-lane'
  | 'not-gemini-lane'
  | 'not-claimed'
  | 'no-claim-session'
  | 'wrong-claim'
  | 'stale-fencing-token'
  | 'wrong-claimant'
  | 'expired-claim'
  | 'invalid-evidence'
  | 'invalid-practice'
  | 'inheritance-missing'
  | 'already-done'

export type LaneResult<T> = ({ ok: true } & T) | { ok: false; status: number; error: string; reason: LaneFailure }

const fail = (status: number, reason: LaneFailure, error: string): { ok: false; status: number; error: string; reason: LaneFailure } =>
  ({ ok: false, status, error, reason })

const unauthorized = (lane: InteractiveLane = CHATGPT_LANE) => fail(403, 'unauthorized-lane-identity',
  `The ${lane} lane requires its own authenticated identity: an OAuth grant with scope council for the allowlisted principal and client (${LANE_SPECS[lane].playerEnv} and ${LANE_SPECS[lane].clientEnv}). A council token, a read-only grant or an unknown client is not lane authority.`)

/** The refusal for a ticket that is not in this lane. */
const notLane = (lane: InteractiveLane): LaneFailure =>
  (lane === CHATGPT_LANE ? 'not-chatgpt-lane' : lane === GEMINI_LANE ? 'not-gemini-lane' : 'not-claude-team-lane')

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
  if (t.lane !== grant.lane) return notLane(grant.lane)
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
  'not-claude-team-lane': 'the ticket is not in the claude-team lane',
  'not-gemini-lane': 'the ticket is not in the gemini lane',
  'not-claimed': 'the ticket is not claimed',
  'no-claim-session': 'the ticket carries no lane claim session',
  'wrong-claim': 'the claim id does not hold this ticket',
  'stale-fencing-token': 'the fence moved: this claim was recovered',
  'wrong-claimant': 'this principal does not hold the claim',
  'expired-claim': 'the lease has lapsed',
  'invalid-evidence': 'the completion evidence is not valid',
  'invalid-practice': 'the practice invocation failed the practice gate',
  'already-done': 'the ticket is already done',
  'inheritance-missing': 'the ticket pins inheritance this completion has not met',
}

const refused = (reason: LaneFailure, status = 409) => fail(status, reason, `${reason}: ${fenceError[reason]}`)

const clip = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** The listed capabilities on a ticket, when it names any. */
function askedCapabilities(basis: unknown): string[] {
  const c = (basis as { capabilities?: unknown } | null | undefined)?.capabilities
  return Array.isArray(c) ? c.filter((x): x is string => typeof x === 'string') : []
}

async function laneIsDark(db: Db, now: Date, lane: InteractiveLane): Promise<boolean> {
  const row = await db.workLane.findUnique({ where: { lane }, select: { dry: true, dryUntil: true } })
  return !!row?.dry && (!row.dryUntil || row.dryUntil > now)
}

export interface ClaimInput {
  /** Which interactive lane; chatgpt when not named. */
  lane?: InteractiveLane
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
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const now = input.now ?? new Date()
  const by = clip(input.by, 200) || grant.claimant
  const ticketId = clip(input.ticketId, 40) || undefined
  if (await laneIsDark(db, now, lane)) return refused('lane-dark')
  const live = await db.workTicket.findFirst({
    where: { lane, state: 'claimed', claimedBy: grant.claimant, leaseUntil: { gt: now } },
    orderBy: { createdAt: 'asc' },
  })
  if (live) {
    if (ticketId && live.id !== ticketId) return refused('duplicate-claim')
    return okClaim(live, grant, true, 'This conversation already holds a live claim in the lane; continuing it.')
  }
  if (ticketId) {
    const t = await db.workTicket.findUnique({ where: { id: ticketId } })
    if (!t || t.lane === 'box-execution') return fail(404, notLane(lane), `No ticket ${ticketId}`)
    if (t.lane !== lane) return refused(notLane(lane))
    // A lapsed claim is not a duplicate: the queue's returnLapsed recovers it in claimTicket below.
    if (t.state === 'claimed' && t.leaseUntil && t.leaseUntil > now) return refused('duplicate-claim')
    if (t.state === 'done') return refused('already-done')
    const asked = askedCapabilities(t.basis)
    const bad = asked.filter(c => !(CHATGPT_CAPABILITIES as readonly string[]).includes(c))
    if (bad.length) return refused('unsupported-capability')
  }
  const ticket = await claimTicket(db, lane, grant.claimant, now, ticketId)
  if (!ticket) return { ok: true, ticket: null, reason: 'empty' }
  const prior = laneSession(ticket.basis)
  const session: LaneClaim = {
    claimId: randomUUID(), fencingToken: ticket.attempts, claimant: grant.claimant, principal: grant.playerId,
    clientHash: grant.clientHash, claimedAt: now.toISOString(),
    leaseUntil: new Date(now.getTime() + leaseMs(lane)).toISOString(),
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
  /** A typed practice invocation (practice-gate.ts). Optional; when present it is checked before the checkpoint is written. */
  practice?: unknown
  /** Reads the moves logged on the ticket; injectable so the lane can be tested without a store. */
  moveReader?: typeof ticketMoves
}

/** The Implementation runs on a ticket's checkpoints, oldest first, each named `checkpoint:<n>`. */
const runsOn = (checkpoints: LaneCheckpoint[]) => {
  const held = checkpoints.filter((c): c is LaneCheckpoint & { practice: PracticeInvocation } => !!c.practice)
  return storedRuns(held.map(c => c.practice), i => `checkpoint:${held[i].n}`)
}

/** The basic move each log_move record on this ticket holds, by record id. A move composted from before the rules is not one. */
async function ticketMoves(db: Db, ticketId: string) {
  const { readLedgerWitnesses } = await import('@/lib/board/move-log')
  const held = await readLedgerWitnesses(db as unknown as Parameters<typeof readLedgerWitnesses>[0], ticketId)
  const moves = new Map(held.filter(w => !w.record.legacy).map(w => [w.docId, w.record.move]))
  return (id: string) => moves.get(id.replace(/^record:/, '')) ?? null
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
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const now = input.now ?? new Date()
  const summary = clip(input.summary, 4000)
  if (!summary) return fail(400, 'invalid-evidence', 'checkpoint needs summary')
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, notLane(lane), `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const revision = clip(input.revision, 40)
  if (revision && !/^[a-f0-9]{7,40}$/i.test(revision)) return fail(400, 'invalid-evidence', 'revision must be 7 to 40 hex characters')
  let practice: PracticeInvocation | undefined
  let flags: PracticeFinding[] = []
  if (input.practice !== undefined) {
    const inv = parseInvocation(input.practice)
    if (!inv) return fail(400, 'invalid-practice', 'invalid-practice: practice needs move (Wake Up, Open Up, Clean Up, Grow Up or Show Up) and mode (observation or execution)')
    const known = [...s.checkpoints.map(c => c.revision).filter((r): r is string => !!r), ...(revision ? [revision] : [])]
    // An Implementation run is checked against this ticket: its contract, every run stored on it by any claim, and its moves.
    const implementation = inv.implementation === undefined ? undefined : {
      ticketId: t.id, contract: contractOf(t.basis, t.brief), prior: runsOn(s.checkpoints), moveOf: await (input.moveReader ?? ticketMoves)(db, t.id),
    }
    const verdict = checkInvocation(inv, { history: s.checkpoints.map(c => c.practice).filter((p): p is PracticeInvocation => !!p), knownRevisions: known, implementation })
    if (!verdict.ok) {
      return fail(422, 'invalid-practice', `invalid-practice: ${verdict.findings.filter(f => f.severity === 'reject').map(f => `${f.rule}: ${f.message}`).join(' | ')}`)
    }
    practice = inv
    flags = verdict.findings
  }
  const checkpoint: LaneCheckpoint = {
    ...(practice ? { practice } : {}), ...(flags.length ? { flags } : {}),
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

export interface FenceInputBody { lane?: InteractiveLane; ticketId: string; claimId: string; fencingToken: number; who: LaneWho; now?: Date; env?: LaneEnv }

export interface RenewView { ticketId: string; claimId: string; fencingToken: number; leaseUntil: string; renewals: number }

/** Extend the claim's lease. An expired claim is refused before the extension, so renewal cannot revive a recovered one. */
export async function renewChatgptWork(db: Db, input: FenceInputBody): Promise<LaneResult<RenewView>> {
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const now = input.now ?? new Date()
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, notLane(lane), `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const until = new Date(now.getTime() + leaseMs(lane))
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
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const now = input.now ?? new Date()
  const t = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t) return fail(404, notLane(lane), `No ticket ${input.ticketId}`)
  const why = fence(t, input, grant, now)
  if (why) return refused(why)
  const s = laneSession(t.basis)!
  const reason = clip(input.reason, 1000) || `released by ${s.claimant}`
  const moved = await moveTicket(db, t.id, lane, 'release', reason, now)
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
  evidence: Evidence & { inheritance?: import('./inheritance-boundary').InheritanceEvidence }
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
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const now = input.now ?? new Date()
  const t0 = await db.workTicket.findUnique({ where: { id: input.ticketId } })
  if (!t0) return fail(404, notLane(lane), `No ticket ${input.ticketId}`)
  const prior = laneSession(t0.basis)
  // The repeat answer is the lane's own receipt to the principal that earned it, never another lane's.
  if (t0.state === 'done' && prior?.receipt && t0.lane === lane && prior.principal === grant.playerId) {
    return { ok: true, ticketId: t0.id, state: 'done', receipt: prior.receipt, alreadyDone: true }
  }
  const why = fence(t0, input, grant, now)
  if (why) return refused(why)
  // Production that stopped short is not a finished ticket, whatever the completion says.
  const run = runsOn(laneSession(t0.basis)?.checkpoints ?? []).at(-1)
  if (run && run.run.exit !== 'ready-for-qualification') {
    return fail(409, 'invalid-evidence', `invalid-evidence: Implementation ${run.receipt} ended ${run.run.exit} (${run.run.exit_detail}); it was never ready for qualification`)
  }
  const image = needsOf(t0.basis).includes(NEEDS_IMAGE)
  const gaps = evidenceGaps(input.evidence, image)
  if (gaps.length) return fail(400, 'invalid-evidence', `invalid-evidence: the completion lacks ${gaps.join(', ')}`)
  // A picture id the store does not hold is not evidence. `held` is injectable so the lane can be tested without a store.
  if (image) {
    const missing: string[] = []
    for (const id of input.evidence.pictures ?? []) if (!(await (input.pictureHeld ?? pictureHeld)(id))) missing.push(id)
    if (missing.length) return fail(400, 'invalid-evidence', `invalid-evidence: the store holds no picture ${missing.join(', ')}; put_picture first`)
  }
  // A ticket that pins inheritance finishes only through the gate (inheritance-boundary.ts); its receipt keeps the four
  // tiers apart and rides on the ticket so close_ticket and the board can read it.
  let inheritance: unknown = null
  if ((t0.basis as { inheritance?: unknown } | null)?.inheritance) {
    const { gateCompletion } = await import('./inheritance-boundary')
    const g = await gateCompletion(t0.basis, input.evidence.inheritance)
    if (!g.ok) return fail(412, 'inheritance-missing', g.error)
    inheritance = g.receipt
  }
  const s = laneSession(t0.basis)!
  const receipt: LaneReceipt = {
    lane, ticket: t0.id, claimId: s.claimId, fencingToken: s.fencingToken,
    principal: s.principal, claimant: s.claimant,
    revision: input.evidence.revision!.trim(), commands: input.evidence.commands ?? [],
    summary: input.evidence.summary!.trim(), checkpoints: s.checkpoints.length,
    contextDigest: contextDigest(s.checkpoints), completedAt: now.toISOString(),
    ...(input.evidence.url ? { url: input.evidence.url.trim() } : {}),
  }
  const moved = await moveTicket(db, t0.id, lane, 'done', JSON.stringify(receipt), now)
  if (!moved.ok) return fail(moved.status, 'not-claimed', moved.error)
  const next: LaneClaim = { ...s, ended: 'completed', endedAt: now.toISOString(), receipt }
  let basis = withSession(moved.ticket.basis, next)
  if (inheritance) basis = { ...(basis as object), inheritance: { ...((basis as { inheritance?: object }).inheritance ?? {}), receipt: inheritance } } as typeof basis
  const updated = await db.workTicket.update({ where: { id: t0.id }, data: { basis } })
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
  /** The pinned inheritance (inheritance-gate.ts) and, once complete passes, its four-tier receipt. */
  inheritance: unknown
  withheld: number
  note: string
  /** Where this lane files its work evidence: a record, never a causes row. */
  filing: string
}

/**
 * How the lane files work evidence. Causes to name is retired (council records/2026-12-14-causes-routes): from
 * 2026-12-21 00:00 UTC the MCP board gate refuses a new causes row and bars-engine refuses one without an ontology
 * kind. Evidence is a record in the store, written with post_board_docs (collection `records`); no new capability is
 * needed, since the lane already holds the council scope that tool needs.
 */
export const CHATGPT_FILING_NOTE =
  'File work evidence (a Heaven architecture pass, a research note, a concept-art receipt) as a record: post_board_docs '
  + 'with collection "records" and a docId such as <strand>-<ticket>-evidence. Never post it as a kind "causes" row; '
  + 'causes rows are refused from 2026-12-21 00:00 UTC. Questions for Wendell stay board rows (post_rows) and carry eye, '
  + 'ontology and strand. Pass the record id to chatgpt_complete.'

/**
 * The context a successor conversation reads before it claims: the durable checkpoints, the last receipt and the
 * ticket's contract. Private checkpoints are counted but never returned to a different principal.
 */
export async function inheritChatgptContext(db: Db, input: { lane?: InteractiveLane; who: LaneWho; ticketId: string; env?: LaneEnv }): Promise<LaneResult<InheritedContext>> {
  const lane = input.lane ?? CHATGPT_LANE
  const grant = laneGrant(lane, input.who, input.env ?? process.env)
  if (!grant) return unauthorized(lane)
  const ticketId = clip(input.ticketId, 40)
  if (!ticketId) return fail(400, notLane(lane), 'context needs ticketId')
  const t = await db.workTicket.findUnique({ where: { id: ticketId } })
  if (!t || t.lane !== lane) return fail(404, notLane(lane), `No ${lane} ticket ${ticketId}`)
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
    inheritance: (t.basis as { inheritance?: unknown } | null)?.inheritance ?? null,
    withheld, filing: CHATGPT_FILING_NOTE,
    note: s ? `Claim ${s.claimId} at fence ${s.fencingToken}; ${mine.length} checkpoint(s) visible, ${withheld} private to another principal.`
      : 'No lane claim has run on this ticket yet.',
  }
}

export interface AvailabilityLane {
  lane: string
  kind: 'interactive' | 'unattended' | 'attended'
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
      const interactive = isInteractiveLane(l.lane)
      const attended = isAttendedLane(l.lane)
      return {
        lane: l.lane,
        kind: attended ? 'attended' : interactive ? 'interactive' : 'unattended',
        available: (attended || l.lit) && liveClaims < laneCeiling(l.lane),
        lit: attended ? true : l.lit, deck: l.deck, claimed: l.held, liveClaims,
        // The same heartbeat worker_health reads, so the two tools agree (2026-12-12: one said every lane lit, the other no heartbeat).
        // An attended lane has no always-on worker to beat, so it needs no heartbeat and is always open.
        lastBeatAt: l.beatAt, needsHeartbeat: !attended && HEARTBEAT_LANES.includes(l.lane),
        maxWorkers: laneCeiling(l.lane), leaseMs: leaseMs(l.lane),
        requiresOwnIdentity: interactive,
        note: attended
          ? 'Attended pull lane: a signed-in chat or operator session starts its work through work_begin. It is always open and needs no heartbeat; ' + LANE_SLOT_RULE
          : interactive
            ? `Interactive, pull-only: only an allowlisted OAuth principal claims here (${LANE_SPECS[l.lane as InteractiveLane].toolPrefix}claim), and only while the lane is lit. A closed session is not a running worker.`
            : HEARTBEAT_LANES.includes(l.lane) && !l.lit
              ? 'Unattended lane with no worker heartbeat in 45 minutes: its lamp reads out and nothing is routed or steered here.'
              : 'Unattended lane: its workers pull and heartbeat.',
      }
    }),
  }
}

/** True when a lane name exists and is the interactive lane; used by the route to name the lane in refusals. */
export const isChatgptLane = (lane: unknown): boolean => isLane(lane) && lane === CHATGPT_LANE
