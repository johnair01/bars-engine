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
  minDiskBytes: number
  minInodes: number
  minMemBytes: number
  ceiling: number
  workers: number
}

export const DEFAULT_THRESHOLDS: Thresholds = {
  staleMs: 45 * 60 * 1000,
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
  held: number
  beatAt: string | null
  beatNote: string | null
}

export interface LaneHealth {
  lane: string
  verdict: Verdict
  reasons: Rejection[]
  beatAgeMs: number | null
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
    if (typeof j.providerExhausted === 'boolean') out.providerExhausted = j.providerExhausted
    return Object.keys(out).length ? out : null
  } catch { return null }
}

/** Pure: one lane's verdict. Missing disk or inode numbers on a lane that reports a host are `capacity-unknown`, never healthy. */
export function assessLane(i: LaneInput, now: Date, t: Thresholds = DEFAULT_THRESHOLDS): LaneHealth {
  const host = parseHost(i.beatNote)
  const beatAgeMs = i.beatAt ? Math.max(0, now.getTime() - new Date(i.beatAt).getTime()) : null
  const reasons: Rejection[] = []
  if (!i.lit) reasons.push('lane-dark')
  if (beatAgeMs === null) reasons.push('heartbeat-unknown')
  else if (beatAgeMs > t.staleMs) reasons.push('heartbeat-stale')
  if (host) {
    if (host.diskFreeBytes === undefined || host.inodesFree === undefined) reasons.push('capacity-unknown')
    if (host.diskFreeBytes !== undefined && host.diskFreeBytes < t.minDiskBytes) reasons.push('disk-full')
    if (host.inodesFree !== undefined && host.inodesFree < t.minInodes) reasons.push('inodes-full')
    if (host.memFreeBytes !== undefined && host.memFreeBytes < t.minMemBytes) reasons.push('memory-low')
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
  if (reasons.includes('heartbeat-unknown') || reasons.includes('capacity-unknown')) verdict = 'unknown'
  if (reasons.includes('heartbeat-stale')) verdict = 'stale'
  if (reasons.some(r => ['disk-full', 'inodes-full', 'memory-low', 'provider-exhausted', 'occupied'].includes(r))) verdict = 'degraded'
  if (reasons.includes('lane-dark')) verdict = 'unavailable'
  if (!hard.length && verdict === 'healthy' && reasons.length) verdict = 'healthy'
  return { lane: i.lane, verdict, reasons, beatAgeMs, host, occupancy: { claimed: i.held, workers: t.workers }, queueDepth: i.deck + i.held, thresholds: t }
}

export interface TicketNeed {
  lane: string
  /** The lanes the ticket's own order names; a lane outside it is not offered across a cost or permission boundary unless `equivalent` lists it. */
  lanes: string[]
  /** Lanes with equivalent capabilities and authorization, supplied by the caller from the ticket's brief. Empty offers nothing. */
  equivalent?: string[]
  attempts?: number
}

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
export function preflight(need: TicketNeed, health: LaneHealth[]): Preflight {
  const by = (l: string) => health.find(h => h.lane === l)
  const here = by(need.lane)
  const used = Math.min(2, need.attempts ?? 0)
  const blocking = (h?: LaneHealth) => !h ? (['capacity-unknown'] as Rejection[]) : h.reasons.filter(r => r !== 'queue-over-ceiling')
  const rej = blocking(here)
  const okHere = here !== undefined && here.verdict === 'healthy' && !rej.includes('lane-fenced')
  if (okHere) return { ok: true, lane: need.lane, rejections: [], alternatives: [], action: 'dispatch', remediationAttempts: { used, max: 2 }, note: 'lane has fresh capacity' }
  const pool = (need.equivalent ?? []).filter(l => l !== need.lane && (LANES as readonly string[]).includes(l as Lane))
  const alternatives = pool.filter(l => { const h = by(l); return h && h.verdict === 'healthy' && !h.reasons.includes('lane-fenced') })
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
