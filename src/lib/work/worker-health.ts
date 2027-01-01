import { Prisma, type PrismaClient } from '@prisma/client'
import { laneState } from './queue'
import { tallyShadow } from './shadow'
import { LANES, LANE_WORKERS, CAP_LIVE_MS, CALRUNIAN_LANE, FREEMILK_LANE, FREEBB_LANE, DECK_CEILING, isLane, isInteractiveLane, laneKind, type LaneKind } from './lanes'

/**
 * Worker Health 001: read-only, capacity-aware lane preflight (ticket cmxauvc6d02wpi0pd9pps0cci). It extends the lane
 * telemetry the board already keeps (`laneState`: lamp, deck, claims, heartbeat) and adds what a host reports about
 * itself in its heartbeat note as one line, `host: {"diskFreeBytes":…}`. No scheduler, no new table, no writes.
 *
 * Occupancy is the live-claim count `claimTicket` itself applies (state claimed, a held lease, touched within
 * `CAP_LIVE_MS`), not every claimed ticket, and `workerHealth` repeats that test verbatim. Routing new work and claiming
 * work already in the lane are separate eligibilities. A lane whose host reports nothing reads `unmeasured`, never
 * healthy. Remediation counts are advisory: nothing records or enforces them.
 */
export type Verdict = 'healthy' | 'degraded' | 'stale' | 'unknown' | 'unmeasured' | 'unavailable'

/** Typed reasons a lane is not eligible to route new work or to claim the work already in it. */
export type Rejection =
  | 'lane-dark' | 'lane-unlisted'
  | 'heartbeat-missing' | 'heartbeat-unreadable' | 'heartbeat-in-future' | 'heartbeat-stale'
  | 'disk-full' | 'inodes-full' | 'memory-low' | 'provider-exhausted'
  | 'occupied' | 'queue-over-ceiling'
  | 'capacity-unreported' | 'capacity-partial'
  | 'attended-pull-only' | 'interactive-pull-only'

export interface HostReport {
  diskFreeBytes?: number
  diskTotalBytes?: number
  inodesFree?: number
  memFreeBytes?: number
  /** `true` when the provider budget or rate limit is spent; absent when the host does not report it. */
  providerExhausted?: boolean
  verifying?: number
}

export interface Thresholds {
  /** A heartbeat older than this is stale. */
  staleMs: number
  /** A heartbeat this far ahead of the reader's clock is a broken clock, not a fresh signal. */
  clockSkewMs: number
  minDiskBytes: number
  minInodes: number
  minMemBytes: number
  ceiling: number
  workers: number
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  staleMs: 45 * 60 * 1000,
  clockSkewMs: 5 * 60 * 1000,
  minDiskBytes: 5 * 1024 ** 3,
  minInodes: 50_000,
  minMemBytes: 512 * 1024 ** 2,
  ceiling: DECK_CEILING,
  workers: LANE_WORKERS,
}

export interface LaneInput {
  lane: string
  lit: boolean
  deck: number
  /** Every claimed ticket in the lane, live or not. */
  held: number
  /** Claims that fill a worker slot now: the same test `claimTicket` applies. */
  live: number
  beatAt: string | null
  beatNote: string | null
  /** Lane kind; when omitted the lane name decides (`laneKind`). */
  kind?: LaneKind
}

/** Whether the lane's host reported enough to measure it: `measured` numbers, `partial` numbers, or `unreported`. */
export type Capacity = 'measured' | 'partial' | 'unreported'

export interface Eligibility {
  allowed: boolean
  reasons: Rejection[]
}

export interface LaneHealth {
  lane: string
  kind: LaneKind | 'interactive'
  /** Interactive claims require the native work-loop's own authenticated identity; this report grants nothing. */
  requiresOwnIdentity: boolean
  /** True for an attended lane: it is always open and no heartbeat is required. */
  alwaysOpen: boolean
  verdict: Verdict
  reasons: Rejection[]
  capacity: Capacity
  beatAgeMs: number | null
  host: HostReport | null
  occupancy: { liveClaims: number; claimedTickets: number; workers: number }
  queueDepth: number
  /** New work may be routed here now. */
  eligibility: { routing: Eligibility; claiming: Eligibility }
  thresholds: Thresholds
}

const NUM = (v: unknown): number | undefined =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

/** A count read from telemetry or a caller: a finite, non-negative whole number, else 0. */
const COUNT = (v: unknown): number =>
  (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)

/** Reads the `host: {json}` line of a heartbeat note. Anything malformed is null, and only numbers and one flag are kept, so nothing sensitive passes through. */
export function parseHost(note: string | null): HostReport | null {
  const m = note ? /^host:\s*(\{.*\})\s*$/m.exec(note) : null
  if (!m) return null
  try {
    const j = JSON.parse(m[1]) as Record<string, unknown>
    const out: HostReport = {}
    for (const k of ['diskFreeBytes', 'diskTotalBytes', 'inodesFree', 'memFreeBytes', 'verifying'] as const) {
      const n = NUM(j[k]); if (n !== undefined) out[k] = n
    }
    if (typeof j.providerExhausted === 'boolean') out.providerExhausted = j.providerExhausted
    return Object.keys(out).length ? out : null
  } catch { return null }
}

/**
 * How old the heartbeat is, or the typed reason it cannot be read. A missing timestamp, one `Date.parse` refuses, one
 * far in the future and one past `staleMs` are each their own reason; only the first two leave the lane's state unknown.
 */
function beatAge(beatAt: string | null, now: Date, t: Thresholds): { ageMs: number | null; reason: Rejection | null } {
  if (typeof beatAt !== 'string' || !beatAt.trim()) return { ageMs: null, reason: 'heartbeat-missing' }
  const at = Date.parse(beatAt)
  if (!Number.isFinite(at)) return { ageMs: null, reason: 'heartbeat-unreadable' }
  const ageMs = now.getTime() - at
  if (ageMs < -t.clockSkewMs) return { ageMs: null, reason: 'heartbeat-in-future' }
  if (ageMs > t.staleMs) return { ageMs, reason: 'heartbeat-stale' }
  return { ageMs: Math.max(0, ageMs), reason: null }
}

/** What the host line lets us measure. No line is `unreported`, and only disk plus inodes together are `measured`. */
function capacityOf(host: HostReport | null): { state: Capacity; reasons: Rejection[] } {
  if (!host) return { state: 'unreported', reasons: ['capacity-unreported'] }
  if (host.diskFreeBytes !== undefined && host.inodesFree !== undefined) return { state: 'measured', reasons: [] }
  return { state: 'partial', reasons: ['capacity-partial'] }
}

/** Reasons that stop a lane claiming work already in it. The lane's own deck and an unmeasured host do not. */
const CLAIM_BLOCKING: readonly Rejection[] = [
  'lane-dark', 'lane-unlisted',
  'heartbeat-missing', 'heartbeat-unreadable', 'heartbeat-in-future', 'heartbeat-stale',
  'disk-full', 'inodes-full', 'memory-low', 'provider-exhausted',
  'occupied', 'capacity-partial',
]

/**
 * Reasons that stop new work being routed to a lane: everything above, plus its deck and an unmeasured host. An
 * attended lane is pull-only (a person starts its work by hand), so new work is never routed to it, but that never
 * stops a signed-in session claiming the work already in it.
 */
const ROUTE_BLOCKING: readonly Rejection[] = [...CLAIM_BLOCKING, 'queue-over-ceiling', 'capacity-unreported', 'attended-pull-only', 'interactive-pull-only']

function eligibilityOf(reasons: Rejection[]): { routing: Eligibility; claiming: Eligibility } {
  const claiming = reasons.filter(r => CLAIM_BLOCKING.includes(r))
  const routing = reasons.filter(r => ROUTE_BLOCKING.includes(r))
  return { routing: { allowed: routing.length === 0, reasons: routing }, claiming: { allowed: claiming.length === 0, reasons: claiming } }
}

function verdictOf(lit: boolean, reasons: Rejection[]): Verdict {
  if (!lit) return 'unavailable'
  if (reasons.some(r => r === 'heartbeat-missing' || r === 'heartbeat-unreadable' || r === 'heartbeat-in-future' || r === 'capacity-partial')) return 'unknown'
  if (reasons.includes('heartbeat-stale')) return 'stale'
  if (reasons.includes('capacity-unreported')) return 'unmeasured'
  if (reasons.some(r => r === 'disk-full' || r === 'inodes-full' || r === 'memory-low' || r === 'provider-exhausted' || r === 'occupied')) return 'degraded'
  return 'healthy'
}

/**
 * Pure: one lane's verdict and its two eligibilities. Missing disk or inode numbers are `capacity-partial`, and a missing
 * host line is `capacity-unreported`; neither is healthy. Occupancy counts only live claims, so finished tickets still
 * inside their lease do not read as hands at work.
 */
export function assessLane(i: LaneInput, now: Date, t: Thresholds = DEFAULT_THRESHOLDS): LaneHealth {
  // Interactive identity is canonical by lane name, not caller-supplied kind or unattended heartbeat.
  const interactive = isInteractiveLane(i.lane)
  const kind = interactive ? 'interactive' : i.kind ?? laneKind(i.lane)
  const attended = kind === 'attended'
  const pullOnly = attended || interactive
  const host = parseHost(i.beatNote)
  const beat = beatAge(i.beatAt, now, t)
  const capacity = capacityOf(host)
  const liveClaims = COUNT(i.live)
  const claimedTickets = COUNT(i.held)
  const deck = COUNT(i.deck)
  const reasons: Rejection[] = []
  // An attended lane is always open: it has no always-on worker, so a missing or stale heartbeat and an unreported host
  // are not blockers. It reports its real occupancy and state, and its claims are limited only by slots and occupancy.
  const lit = attended ? true : i.lit
  if (!lit) reasons.push('lane-dark')
  if (!pullOnly) {
    if (beat.reason) reasons.push(beat.reason)
    reasons.push(...capacity.reasons)
  }
  if (host) {
    if (host.diskFreeBytes !== undefined && host.diskFreeBytes < t.minDiskBytes) reasons.push('disk-full')
    if (host.inodesFree !== undefined && host.inodesFree < t.minInodes) reasons.push('inodes-full')
    if (host.memFreeBytes !== undefined && host.memFreeBytes < t.minMemBytes) reasons.push('memory-low')
    if (host.providerExhausted) reasons.push('provider-exhausted')
  }
  if (liveClaims >= t.workers) reasons.push('occupied')
  if (deck + claimedTickets >= t.ceiling) reasons.push('queue-over-ceiling')
  if (attended) reasons.push('attended-pull-only')
  if (interactive) reasons.push('interactive-pull-only')
  return {
    lane: i.lane,
    kind,
    requiresOwnIdentity: interactive,
    alwaysOpen: attended,
    verdict: interactive && !host && lit && reasons.every(r => r === 'interactive-pull-only' || r === 'queue-over-ceiling') ? 'unmeasured' : verdictOf(lit, reasons),
    reasons,
    capacity: capacity.state,
    beatAgeMs: pullOnly ? null : beat.ageMs,
    host,
    occupancy: { liveClaims, claimedTickets, workers: t.workers },
    queueDepth: deck + claimedTickets,
    eligibility: eligibilityOf(reasons),
    thresholds: t,
  }
}

export interface TicketNeed {
  lane: string
  /** The ticket's own lane order as the caller passed it; recorded for context, never used to widen an offer. */
  lanes?: string[]
  /**
   * Lanes the caller asserts have the same capabilities and authorization as `lane`. This is the caller's assertion; the
   * tool does not verify it, and an assertion here is not an authorization to steer.
   */
  equivalent?: string[]
  /** Remediation attempts the caller says were already used; advisory, not enforced. */
  attempts?: number
}

/** A lane offered as an alternative, named for what is and is not established about it. */
export interface Alternative {
  lane: string
  equivalence: 'caller-asserted'
  authorization: 'unverified'
}

export interface Remediation {
  mode: 'advisory'
  enforced: false
  attempts: number
  max: number
  /** False when the caller's count was not a non-negative whole number; the count then reads 0. */
  inputValid: boolean
  note: string
}

export interface Preflight {
  lane: string
  ok: boolean
  action: 'dispatch' | 'hold' | 'offer-alternative'
  /** New work may be routed to the lane now. */
  routing: Eligibility
  /** The lane may claim work already in it now, even when its deck is over the ceiling. */
  claiming: Eligibility
  alternatives: Alternative[]
  equivalence: { source: 'caller-asserted'; verified: false }
  remediation: Remediation
  note: string
}

export const REMEDIATION_MAX = 2

/**
 * Lanes the existing routing never sends new work to by overflow: Freebuff and FreeMilk are worked only from their own
 * environment (`lanePullRefusal`), and Zo and the Calrunian box take only tickets whose own order names them
 * (`routeLane`). A caller assertion does not override those restrictions, so they are never offered as alternatives.
 */
const NEVER_OFFERED: readonly string[] = ['zo', FREEBB_LANE, FREEMILK_LANE, CALRUNIAN_LANE]

function remediationOf(attempts: unknown): Remediation {
  const inputValid = attempts === undefined || (typeof attempts === 'number' && Number.isInteger(attempts) && attempts >= 0)
  const count = inputValid && typeof attempts === 'number' ? Math.min(attempts, REMEDIATION_MAX) : 0
  return {
    mode: 'advisory',
    enforced: false,
    attempts: count,
    max: REMEDIATION_MAX,
    inputValid,
    note: 'Advisory only: the count is reported, never recorded, capped or enforced by this tool.',
  }
}

/**
 * Pure: may this ticket go to its lane now? Offers, never applies, an alternative the caller asserts is equivalent, and
 * only one that reads healthy and routable. Holds when capacity is unknown or unmeasured. Nothing moves.
 */
export function preflight(need: TicketNeed, health: LaneHealth[]): Preflight {
  const by = (l: string) => health.find(h => h.lane === l)
  const lane = typeof need.lane === 'string' ? need.lane : ''
  const here = lane ? by(lane) : undefined
  const routing: Eligibility = here ? here.eligibility.routing : { allowed: false, reasons: ['lane-unlisted'] }
  const claiming: Eligibility = here ? here.eligibility.claiming : { allowed: false, reasons: ['lane-unlisted'] }
  const remediation = remediationOf(need.attempts)
  const pool = [...new Set(Array.isArray(need.equivalent) ? need.equivalent.filter((l): l is string => typeof l === 'string') : [])]
  const alternatives: Alternative[] = pool
    .filter(l => l !== lane && isLane(l) && !NEVER_OFFERED.includes(l) && !isInteractiveLane(l))
    .filter(l => by(l)?.eligibility.routing.allowed === true)
    .map(l => ({ lane: l, equivalence: 'caller-asserted', authorization: 'unverified' }))
  const equivalence = { source: 'caller-asserted', verified: false } as const
  // A viable attended/interactive pull is not a reason to steer away. Claim admission still requires
  // the native work-loop's identity, slots, lease/fence, and ticket checks; no authority is granted here.
  if (here && (here.kind === 'interactive' || here.kind === 'attended') && claiming.allowed) {
    return { lane, ok: false, action: 'hold', routing, claiming, alternatives: [], equivalence, remediation,
      note: `Lane ${lane} is pull-only; claiming may be attempted through the authenticated work loop. No automatic dispatch or operation authorization. Nothing moved.` }
  }
  if (routing.allowed && here) {
    return {
      lane, ok: true, action: 'dispatch', routing, claiming, alternatives: [], equivalence, remediation,
      note: `capacity on ${lane} is measured and fresh: ${here.occupancy.liveClaims}/${here.occupancy.workers} live claims, `
        + `${here.queueDepth} ready or claimed. Nothing moved.`,
    }
  }
  const reasons = routing.reasons.length ? routing.reasons.join(', ') : 'no health row for this lane'
  const offered = alternatives.map(a => a.lane).join(', ')
  return {
    lane,
    ok: false,
    action: alternatives.length ? 'offer-alternative' : 'hold',
    routing,
    claiming,
    alternatives,
    equivalence,
    remediation,
    note: alternatives.length
      ? `rejected on ${lane}: ${reasons}. ${offered} reads healthy and is equivalent by the caller's assertion, not by a `
        + 'check here, and authorization is unverified. Nothing moved; steer by hand if that assertion is right.'
      : `rejected on ${lane}: ${reasons}. No lane the caller asserts is equivalent reads healthy and routable, so the ticket `
        + 'holds. Nothing moved.',
  }
}

/** The read-only capability: every lane's health from the store's own telemetry, with live-claim occupancy. */
export const REPEAT_RELEASES = 3
export interface BounceCount {
  lane: string
  /** Releases in the window, by kind (`basis.releases`: steer, split or hold). */
  steer: number; split: number; hold: number
  /** Tickets in this lane released three or more times, ever (the log keeps the last 10). */
  repeated: string[]
  /** Done moves in the window that cited no context receipt (`tallyShadow` noContext): the evidence for CONTEXT_RECEIPT=require. */
  noContext: number
}

/** Pure: per-lane release counts by kind over the window, tickets released three or more times, and the context-receipt misses. */
export function bounceCounts(rows: { id: string; lane: string; basis: unknown }[], since: Date): BounceCount[] {
  const by = new Map<string, BounceCount>()
  const at = (lane: string) => {
    let c = by.get(lane)
    if (!c) by.set(lane, c = { lane, steer: 0, split: 0, hold: 0, repeated: [], noContext: 0 })
    return c
  }
  for (const r of rows) {
    const b = (r.basis ?? {}) as { releases?: unknown }
    const log = (Array.isArray(b.releases) ? b.releases : []).filter((e): e is Record<string, unknown> => !!e && typeof e === 'object')
    if (log.length >= REPEAT_RELEASES) at(r.lane).repeated.push(r.id)
    for (const e of log) {
      const when = typeof e.at === 'string' ? Date.parse(e.at) : NaN
      if (!Number.isFinite(when) || when < since.getTime()) continue
      // A steer moved the ticket, so the lane it left is the lane that bounced it.
      const lane = e.kind === 'steer' && typeof e.from === 'string' ? e.from : r.lane
      if (e.kind === 'steer' || e.kind === 'split' || e.kind === 'hold') at(lane)[e.kind]++
    }
  }
  for (const s of tallyShadow(rows, since)) at(s.lane).noContext = s.noContext
  return [...by.values()].sort((a, b) => a.lane.localeCompare(b.lane))
}

/** Read only the JSON fields bounceCounts consumes. Keep each response bounded independently of the
 * ticket history size; no need to send answers, amendments, contracts or artifact data to the reader. */
export const BOUNCE_PAGE_SIZE = 128
export async function readBounceCounts(db: PrismaClient, since: Date): Promise<BounceCount[]> {
  const counts = new Map<string, BounceCount>()
  let after: string | null = null
  for (;;) {
    const cursor = after === null ? Prisma.empty : Prisma.sql`AND id > ${after}`
    const page: { id: string; lane: string; basis: unknown }[] = await db.$queryRaw(Prisma.sql`
      SELECT id, lane, jsonb_build_object(
        'releases', COALESCE((SELECT jsonb_agg(jsonb_build_object(
          'kind', entry->'kind', 'at', entry->'at', 'from', entry->'from') ORDER BY ord)
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(basis->'releases') = 'array'
            THEN basis->'releases' ELSE '[]'::jsonb END) WITH ORDINALITY AS release(entry, ord)
          WHERE jsonb_typeof(entry) IN ('object', 'array')), '[]'::jsonb),
        'shadow', CASE WHEN COALESCE(basis->'shadow', 'null'::jsonb) IN ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '""'::jsonb)
          THEN NULL ELSE jsonb_build_object('context', jsonb_build_object(
            'at', basis->'shadow'->'context'->'at', 'ok', basis->'shadow'->'context'->'ok')) END
      ) AS basis
      FROM work_tickets
      WHERE lane IN (${Prisma.join([...LANES])}) AND (updated_at >= ${since} OR attempts >= 1)
        ${cursor}
      ORDER BY id LIMIT ${BOUNCE_PAGE_SIZE}`)
    for (const b of bounceCounts(page, since)) {
      const old = counts.get(b.lane)
      if (!old) counts.set(b.lane, b)
      else {
        old.steer += b.steer; old.split += b.split; old.hold += b.hold
        old.noContext += b.noContext; old.repeated.push(...b.repeated)
      }
    }
    if (page.length < BOUNCE_PAGE_SIZE) break
    after = page[page.length - 1].id
  }
  return [...counts.values()].sort((a, b) => a.lane.localeCompare(b.lane))
}

export async function workerHealth(db: PrismaClient, now = new Date(), t: Thresholds = DEFAULT_THRESHOLDS) {
  const rows = await laneState(db, LANES, now)
  const live = await db.workTicket.groupBy({
    by: ['lane'],
    // ClaimTicket's test, verbatim (queue.ts): the lease still holds and the claim was touched within CAP_LIVE_MS.
    where: {
      lane: { in: [...LANES] },
      state: 'claimed',
      leaseUntil: { gte: now },
      updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) },
    },
    _count: { _all: true },
  })
  const liveBy = new Map(live.map(r => [r.lane, r._count._all] as const))
  const since = new Date(now.getTime() - 86_400_000)
  // Preserve old repeat counts without selecting any ticket's full basis payload.
  const bounces = await readBounceCounts(db, since)
  return { at: now.toISOString(), lanes: rows.map(l => assessLane({ ...l, live: liveBy.get(l.lane) ?? 0 }, now, t)), bounces: { since: since.toISOString(), lanes: bounces } }
}
