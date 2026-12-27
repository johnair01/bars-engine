/**
 * @file Where a chat is in its loop, and how fast loops move. Both read the stages the work loop already stores.
 * @description A stage's time runs from when it opened to when it closed. A worker who records several stages at once,
 * after doing the work, leaves times of seconds; such a loop is counted apart and left out of the stage times, or the
 * speed would be a fiction.
 */
import type { PrismaClient } from '@prisma/client'
import { LOOP_MOVES } from './loop-rules'

export const STAGE_NAMES: Record<string, string> = { wakeUp: 'Wake Up', openUp: 'Open Up', cleanUp: 'Clean Up', growUp: 'Grow Up', showUp: 'Show Up' }
/** Two stages before Show Up, each open less than this, mean the loop was written down after the work. */
export const BACKFILL_SECONDS = 60
export const DEFAULT_DAYS = 14
export const MAX_CLAIMS = 1000

interface Move { claimId: string; move: string; status: string; openedAt: Date; closedAt: Date | null; exemption?: unknown }

/** The stages Wake Up or Open Up excused: passed through, not worked, so their times mean nothing. */
const excused = (moves: Move[]) => new Set(moves.flatMap(m => (Array.isArray(m.exemption) ? m.exemption : []).map(e => (e as { move?: string })?.move)))
/** The stages of one loop that were worked. */
const worked = (moves: Move[]) => { const skip = excused(moves); return moves.filter(m => !skip.has(m.move)) }

const minutes = (from: Date, to: Date) => Math.max(0, Math.round((to.getTime() - from.getTime()) / 6000) / 10)

export function position(moves: Move[], claimedAt: Date, now: Date, title: string) {
  const open = moves.find(m => m.status === 'open')
  const marks = LOOP_MOVES.map(name => {
    const m = moves.find(x => x.move === name)
    const mark = !m ? '' : m.status === 'open' ? ' (now)' : m.status === 'skipped' ? ' (skipped)' : ' ✓'
    return `${STAGE_NAMES[name]}${mark}`
  })
  const inStage = open ? minutes(open.openedAt, now) : 0, inLoop = minutes(claimedAt, now)
  return {
    stage: open?.move ?? null,
    minutesInStage: inStage,
    minutesInLoop: inLoop,
    line: open
      ? `Loop on "${title.slice(0, 80)}": ${marks.join(' · ')}. ${inStage} min in this stage, ${inLoop} min in the loop.`
      : `Loop on "${title.slice(0, 80)}": ${marks.join(' · ')}. Closed.`,
  }
}

/** The position of one claim, or null when the store holds no such claim. */
export async function claimPosition(db: PrismaClient, claimId: string, now = new Date()) {
  const claim = await db.workLoopClaim.findUnique({ where: { id: claimId }, select: { id: true, ticketId: true, claimedAt: true, status: true, endedAt: true } })
  if (!claim) return null
  const [moves, ticket] = await Promise.all([
    db.workLoopMove.findMany({ where: { claimId }, orderBy: { ordinal: 'asc' } }),
    db.workTicket.findUnique({ where: { id: claim.ticketId }, select: { title: true } }),
  ])
  return { ticketId: claim.ticketId, claimStatus: claim.status, ...position(moves as Move[], claim.claimedAt, claim.endedAt ?? now, ticket?.title ?? claim.ticketId) }
}

/** The open loops, for a chat that lost its session key: it finds its own by the name it gave in work_begin. */
export async function openLoops(db: PrismaClient, by?: string, now = new Date()) {
  const claims = await db.workLoopClaim.findMany({ where: { status: 'active', leaseUntil: { gt: now }, ...(by ? { actor: by } : {}) },
    orderBy: { claimedAt: 'asc' }, take: 20, select: { id: true, actor: true, lane: true } })
  return Promise.all(claims.map(async c => ({ by: c.actor, lane: c.lane, ...(await claimPosition(db, c.id, now)) })))
}

const spread = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b)
  const at = (q: number) => (s.length ? s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)] : null)
  return { n: s.length, median: at(0.5), p90: at(0.9) }
}

export async function velocity(db: PrismaClient, opts: { days?: number; lane?: string; now?: Date } = {}) {
  const now = opts.now ?? new Date()
  const days = Math.min(Math.max(Math.floor(opts.days ?? DEFAULT_DAYS), 1), 90)
  const claims = await db.workLoopClaim.findMany({
    where: { claimedAt: { gte: new Date(now.getTime() - days * 86_400_000) }, ...(opts.lane ? { lane: opts.lane } : {}) },
    orderBy: { claimedAt: 'desc' }, take: MAX_CLAIMS,
    select: { id: true, status: true, claimedAt: true, endedAt: true, endReason: true, leaseUntil: true },
  })
  const moves = claims.length ? await db.workLoopMove.findMany({ where: { claimId: { in: claims.map(c => c.id) } } }) as Move[] : []
  const byClaim = new Map<string, Move[]>()
  for (const m of moves) (byClaim.get(m.claimId) ?? byClaim.set(m.claimId, []).get(m.claimId)!).push(m)

  const finished = claims.filter(c => c.status === 'completed' && c.endedAt)
  const open = claims.filter(c => c.status === 'active' && c.leaseUntil > now)
  const backfilled = new Set(finished.filter(c => worked(byClaim.get(c.id) ?? []).filter(m => m.move !== 'showUp' && m.status === 'done' && m.closedAt
    && m.closedAt.getTime() - m.openedAt.getTime() < BACKFILL_SECONDS * 1000).length >= 2).map(c => c.id))
  const live = finished.filter(c => !backfilled.has(c.id))
  const stages = Object.fromEntries(LOOP_MOVES.map(name => [name, spread(live.flatMap(c => worked(byClaim.get(c.id) ?? [])
    .filter(m => m.move === name && m.status === 'done' && m.closedAt).map(m => minutes(m.openedAt, m.closedAt!))))]))
  return {
    days,
    ...(opts.lane ? { lane: opts.lane } : {}),
    started: claims.length,
    finished: finished.length,
    finishedPerDay: Math.round((finished.length / days) * 10) / 10,
    dropped: claims.length - finished.length - open.length,
    open: open.length,
    recordedAfterTheFact: backfilled.size,
    minutesClaimToClose: spread(live.map(c => minutes(c.claimedAt, c.endedAt!))),
    minutesByStage: stages,
    note: 'Times cover only loops recorded as they ran. A claim made after the work started measures less than the work took.',
    ...(claims.length >= MAX_CLAIMS ? { incomplete: [`only the newest ${MAX_CLAIMS} claims were read`] } : {}),
  }
}
