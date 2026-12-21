import type { Prisma, PrismaClient } from '@prisma/client'
import { EXECUTION_LANE } from './execution-fence'
import { isAttendedLane } from './lanes'

export type Db = PrismaClient | Prisma.TransactionClient


export interface ClaimedTicket {
  id: string; title: string; brief: string; basis: unknown; lanes: string[]; lane: string
  claimedBy: string | null; leaseUntil: Date | null; attempts: number
  /** Durable fencing authority after this claim: incremented by every claim, never reset by recovery. */
  fence: number
}

/**
 * Lanes that only a standing worker can empty. Their lamp reads out when no worker has beaten in HEARTBEAT_STALE_MS, so
 * nothing is routed or steered there to wait out a 45-minute lease for nobody (2026-12-12: DeepAI has no worker; seven
 * village fixes were routed to it and failed "lane timed out after 2700s", while lane_availability read every lane lit).
 * The Claude lane is woken per ticket and the others are named alone, so they are not listed; add a lane here once it
 * heartbeats. Override with WORKER_HEARTBEAT_LANES (comma-separated).
 */
export const HEARTBEAT_LANES: readonly string[] = (process.env.WORKER_HEARTBEAT_LANES ?? 'deepai').split(',').map(x => x.trim()).filter(Boolean)
/** The same 45 minutes worker-health calls a heartbeat stale. */
export const HEARTBEAT_STALE_MS = 45 * 60 * 1000

/** True when a standing-worker lane has no heartbeat inside HEARTBEAT_STALE_MS (a lane row with no note never beat). */
export function silentLane(lane: string, row: { note?: string | null; updatedAt?: Date | null } | undefined, now: Date): boolean {
  if (isAttendedLane(lane)) return false
  if (!HEARTBEAT_LANES.includes(lane)) return false
  if (!row || row.note == null || !row.updatedAt) return true
  return now.getTime() - row.updatedAt.getTime() > HEARTBEAT_STALE_MS
}

/**
 * The lanes whose lamp is out now: a dry mark not yet lapsed, or a standing-worker lane that has gone silent. An
 * attended lane is always open, so neither a dry mark nor a missing heartbeat ever puts it out.
 */
export async function dryLanes(db: Db, now = new Date()): Promise<Set<string>> {
  const rows = await db.workLane.findMany({})
  const out = new Set(rows.filter(r => r.dry && (!r.dryUntil || r.dryUntil > now) && !isAttendedLane(r.lane)).map(r => r.lane))
  for (const lane of HEARTBEAT_LANES) if (!isAttendedLane(lane) && silentLane(lane, rows.find(r => r.lane === lane), now)) out.add(lane)
  return out
}

/** Ready plus claimed, per lane: the number a ceiling is measured against, so a lane holding a crew's hands counts as full. */
export async function laneDepth(db: Db): Promise<Record<string, number>> {
  const rows = await db.workTicket.groupBy({ by: ['lane'], where: { lane: { not: EXECUTION_LANE }, state: { in: ['ready', 'claimed'] } }, _count: { _all: true } })
  return Object.fromEntries(rows.map(r => [r.lane, r._count._all]))
}

/** The result line on a ticket admitted while every lane in its order has its lamp out. */
export const NO_ELIGIBLE_LANE = 'admission-hold: no eligible lane; every lane in this ticket\'s order has its lamp out. Hold it, or light a lane and unhold it.'
