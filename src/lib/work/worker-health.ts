import type { PrismaClient } from '@prisma/client'
import { laneState } from './queue'
import { LANES, LANE_WORKERS, CALRUNIAN_LANE, FREEBB_LANE, DECK_CEILING, type Lane } from './lanes'

/**
 * Worker Health 001: read-only, capacity-aware lane steering (ticket cmxauvc6d02wpi0pd9pps0cci). It extends the lane
 * telemetry the board already keeps (`laneState`: lamp, deck, claims, heartbeat) and adds what a host reports about
 * itself in its heartbeat note as one line, `host: {"diskFreeBytes":…}`. No scheduler, no new table, no writes.
 * Unknown, stale and unavailable are their own verdicts and never read as healthy.
 */
export type Verdict = 'healthy' | 'degraded' | 'stale' | 'unknown' | 'unavailable'

/** Typed reasons a lane cannot take a ticket now. */
export type Rejection =
  | 'lane-dark' | 'heartbeat-stale' | 'heartbeat-unknown' | 'disk-full' | 'inodes-full' | 'memory-low'
  | 'occupied' | 'provider-exhausted' | 'capacity-unknown' | 'queue-over-ceiling' | 'lane-fenced'
  | 'heartbeat-invalid' | 'heartbeat-future' | 'measurement-missing' | 'measurement-invalid' | 'measurement-future' | 'measurement-stale'
  | 'authority-unknown' | 'task-needs-exceed-capacity'

export interface HostReport {
  diskFreeBytes?: number
  diskTotalBytes?: number
  inodesFree?: number
  memFreeBytes?: number
  /** `true` when the provider budget or rate limit is spent; absent when the host does not report it. */
  providerExhausted?: boolean
  verifying?: number
  /** Effective cgroup memory headroom (limit minus current), when a cap exists. Distinct from host MemAvailable. */
  cgroupMemAvailBytes?: number
  /** ISO time the host took these numbers. Independent of the lane heartbeat, which a lamp change also refreshes. */
  measuredAt?: string
  /** Short label of the volumes measured (e.g. "checkout+artifact+tmp"). Free text is dropped beyond 64 safe chars. */
  scope?: string
}

export interface Thresholds {
  /** A heartbeat older than this is stale. */
  staleMs: number
  minDiskBytes: number
  minInodes: number
  minMemBytes: number
  ceiling: number
  workers: number
  /** Allowed clock skew for a timestamp ahead of now. */
  skewMs: number
  /** A host measurement older than this is stale, whatever the heartbeat says. */
  measurementMaxAgeMs: number
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  staleMs: 45 * 60 * 1000,
  minDiskBytes: 5 * 1024 ** 3,
  minInodes: 50_000,
  minMemBytes: 512 * 1024 ** 2,
  ceiling: DECK_CEILING,
  workers: LANE_WORKERS,
  skewMs: 60 * 1000,
  measurementMaxAgeMs: 10 * 60 * 1000,
}

export interface LaneInput {
  lane: string
  lit: boolean
  deck: number
  held: number
  beatAt: string | null
  beatNote: string | null
}

export interface LaneHealth {
  lane: string
  verdict: Verdict
  reasons: Rejection[]
  beatAgeMs: number | null
  measurementAgeMs: number | null
  host: HostReport | null
  occupancy: { claimed: number; workers: number }
  queueDepth: number
  thresholds: Thresholds
}

const NUM = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined)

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
    const cg = NUM(j.cgroupMemAvailBytes); if (cg !== undefined) out.cgroupMemAvailBytes = cg
    if (typeof j.providerExhausted === 'boolean') out.providerExhausted = j.providerExhausted
    if (typeof j.measuredAt === 'string' && j.measuredAt.length <= 40) out.measuredAt = j.measuredAt
    if (typeof j.scope === 'string' && /^[\w+.:/-]{1,64}$/.test(j.scope)) out.scope = j.scope
    return Object.keys(out).length ? out : null
  } catch { return null }
}

/** Pure: one lane's verdict. Missing disk or inode numbers on a lane that reports a host are `capacity-unknown`, never healthy. */
export function assessLane(i: LaneInput, now: Date, t: Thresholds = DEFAULT_THRESHOLDS): LaneHealth {
  const host = parseHost(i.beatNote)
  const reasons: Rejection[] = []
  // Heartbeat time: missing, unparseable and future are each their own verdict; never clamped into "fresh".
  let beatAgeMs: number | null = null
  if (!i.beatAt) reasons.push('heartbeat-unknown')
  else {
    const ms = Date.parse(i.beatAt)
    if (!Number.isFinite(ms)) reasons.push('heartbeat-invalid')
    else if (ms - now.getTime() > t.skewMs) reasons.push('heartbeat-future')
    else { beatAgeMs = Math.max(0, now.getTime() - ms); if (beatAgeMs > t.staleMs) reasons.push('heartbeat-stale') }
  }
  if (!i.lit) reasons.push('lane-dark')
  // Measurement time comes from the host's own report, not the lane row.
  let measurementAgeMs: number | null = null
  if (host) {
    if (host.measuredAt === undefined) reasons.push('measurement-missing')
    else {
      const ms = Date.parse(host.measuredAt)
      if (!Number.isFinite(ms)) reasons.push('measurement-invalid')
      else if (ms - now.getTime() > t.skewMs) reasons.push('measurement-future')
      else { measurementAgeMs = Math.max(0, now.getTime() - ms); if (measurementAgeMs > t.measurementMaxAgeMs) reasons.push('measurement-stale') }
    }
    const unknownNums = host.diskFreeBytes === undefined || host.inodesFree === undefined || (host.memFreeBytes === undefined && host.cgroupMemAvailBytes === undefined)
    if (unknownNums) reasons.push('capacity-unknown')
    if (host.diskFreeBytes !== undefined && host.diskFreeBytes < t.minDiskBytes) reasons.push('disk-full')
    if (host.inodesFree !== undefined && host.inodesFree < t.minInodes) reasons.push('inodes-full')
    const mem = Math.min(host.memFreeBytes ?? Infinity, host.cgroupMemAvailBytes ?? Infinity)
    if (Number.isFinite(mem) && mem < t.minMemBytes) reasons.push('memory-low')
    if (host.providerExhausted) reasons.push('provider-exhausted')
  } else if (i.lane === CALRUNIAN_LANE) {
    // The always-on box must report its disk; silence about it is unknown, not fine.
    reasons.push('capacity-unknown')
  }
  if (i.held >= t.workers) reasons.push('occupied')
  if (i.deck + i.held >= t.ceiling) reasons.push('queue-over-ceiling')
  if (i.lane === FREEBB_LANE) reasons.push('lane-fenced')
  const hard = reasons.filter(r => r !== 'queue-over-ceiling' && r !== 'lane-fenced')
  let verdict: Verdict = 'healthy'
  const UNKNOWN: Rejection[] = ['heartbeat-unknown', 'heartbeat-invalid', 'heartbeat-future', 'capacity-unknown', 'measurement-missing', 'measurement-invalid', 'measurement-future']
  if (reasons.some(r => UNKNOWN.includes(r))) verdict = 'unknown'
  if (reasons.includes('heartbeat-stale') || reasons.includes('measurement-stale')) verdict = 'stale'
  if (reasons.some(r => ['disk-full', 'inodes-full', 'memory-low', 'provider-exhausted', 'occupied'].includes(r))) verdict = 'degraded'
  if (reasons.includes('lane-dark')) verdict = 'unavailable'
  void hard
  return { lane: i.lane, verdict, reasons, beatAgeMs, measurementAgeMs, host, occupancy: { claimed: i.held, workers: t.workers }, queueDepth: i.deck + i.held, thresholds: t }
}

export interface TicketNeed {
  lane: string
  /** The lanes the ticket's own order names; a lane outside it is not offered across a cost or permission boundary unless `equivalent` lists it. */
  lanes: string[]
  /** Lanes with equivalent capabilities and authorization, supplied by the caller from the ticket's brief. Empty offers nothing. */
  equivalent?: string[]
  attempts?: number
  /** What this task needs free on the measured volumes and in effective memory; unset means the lane thresholds only. */
  needDiskBytes?: number
  needMemBytes?: number
}

/** Trusted resolver of a lane's capability and authority, supplied by the caller from the registry (never from the lane's own report). Absent or false = unknown. */
export type TrustedAuthority = (lane: string) => boolean

export interface Preflight {
  ok: boolean
  lane: string
  rejections: Rejection[]
  /** Healthy lanes the ticket may move to without crossing a cost or permission boundary; never applied automatically. */
  alternatives: string[]
  action: 'dispatch' | 'hold' | 'offer-alternative'
  remediationAttempts: { used: number; max: 2 }
  note: string
}

/** Pure: may this ticket go to its lane now? Rejects capacity-incompatible dispatch and offers, never applies, a steer. Holds when capacity is unknown. */
export function preflight(need: TicketNeed, health: LaneHealth[], trusted: TrustedAuthority = () => false): Preflight {
  const by = (l: string) => health.find(h => h.lane === l)
  const here = by(need.lane)
  const used = Math.min(2, need.attempts ?? 0)
  // The queue ceiling blocks: a saturated queue is not dispatchable, here or as an alternative.
  const blocking = (h?: LaneHealth, n: TicketNeed = need) => {
    if (!h) return ['capacity-unknown'] as Rejection[]
    const r = [...h.reasons]
    const x = h.host
    const mem = x ? Math.min(x.memFreeBytes ?? Infinity, x.cgroupMemAvailBytes ?? Infinity) : Infinity
    if (n.needDiskBytes !== undefined && (x?.diskFreeBytes === undefined || x.diskFreeBytes < n.needDiskBytes)) r.push('task-needs-exceed-capacity')
    if (n.needMemBytes !== undefined && !(mem >= n.needMemBytes)) r.push('task-needs-exceed-capacity')
    if (!trusted(h.lane)) r.push('authority-unknown')
    return [...new Set(r)]
  }
  const rej = blocking(here)
  const okHere = here !== undefined && here.verdict === 'healthy' && rej.length === 0
  if (okHere) return { ok: true, lane: need.lane, rejections: [], alternatives: [], action: 'dispatch', remediationAttempts: { used, max: 2 }, note: 'lane has fresh capacity' }
  const pool = (need.equivalent ?? []).filter(l => l !== need.lane && (LANES as readonly string[]).includes(l as Lane))
  const alternatives = pool.filter(l => { const h = by(l); return h !== undefined && blocking(h).length === 0 && h.verdict === 'healthy' })
  const unknown = rej.includes('capacity-unknown') || rej.includes('heartbeat-unknown')
  const note = alternatives.length
    ? `rejected on ${need.lane}: ${rej.join(', ')}; ${alternatives.join(', ')} has fresh capacity and equivalent authorization. Steer it by hand; nothing moved.`
    : `rejected on ${need.lane}: ${rej.join(', ') || 'no report'}; no equivalent lane has fresh capacity, so the ticket holds${unknown ? ' (capacity unknown)' : ''}.`
  return { ok: false, lane: need.lane, rejections: rej, alternatives, action: alternatives.length ? 'offer-alternative' : 'hold', remediationAttempts: { used, max: 2 }, note }
}

/** The read-only capability: every lane's health from the store's own telemetry. */
export async function workerHealth(db: PrismaClient, now = new Date(), t: Thresholds = DEFAULT_THRESHOLDS) {
  const lanes = await laneState(db, LANES, now)
  return { at: now.toISOString(), lanes: lanes.map(l => assessLane(l, now, t)) }
}
