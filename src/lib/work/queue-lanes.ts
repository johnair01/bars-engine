import type { Prisma } from '@prisma/client'
import { DRY_MS, isAttendedLane, isInteractiveLane, isLane, LANE_WORKERS, laneKind, MAX_DRY_MS, leaseMs } from './lanes'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { fileStall } from './stall'
import { EXECUTION_LANE } from './execution-fence'
import { advanceQuest } from './bounce'
import { continueAfterReceipt } from './continuation'
import { vestOnCompletion, ticketEvent } from '@/lib/board/vesting'
import { AUTO_HELD, crashesOf, crashRun, idleClaims, isCrash, MAX_ATTEMPTS, WORKER_CRASH } from './recovery'
import { dryLanes, type Db } from './queue-shared'
import { returnLapsed } from './queue-admit'
import { answeredLine, unanswered } from './notes'
import { unmergedRefusal, WAITING_ON_MERGE } from './merged-gate'

type Move = 'heartbeat' | 'done' | 'release' | 'failed'

/** A worker's move on the ticket it holds. Only the lane that holds the claim may move it. */
export async function moveTicket(db: Db, id: string, lane: string | null, move: Move,
                                 result: string | null, now = new Date(), look: string | null = null, hold = false) {
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.lane === EXECUTION_LANE) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (lane && t.lane !== lane) return { ok: false as const, status: 403, error: `This ticket is in the ${t.lane} lane` }
  if (t.state !== 'claimed') return { ok: false as const, status: 409, error: `The ticket is ${t.state}, not claimed` }
  // `look` is the board row of the look this voyage brought home (homeport FR-006); the ring reads it from the basis.
  // A ticket does not finish silently: `done` carries its result, a pull request link or a note. A pull request link
  // is also kept as `basis.draft`, which the harbour's steer card shows.
  if (move === 'done' && !(result ?? '').trim()) {
    return { ok: false as const, status: 400, error: 'done needs a result: the pull request link, or one line saying no code was needed' }
  }
  if (move === 'done') {
    const unmerged = await unmergedRefusal(result!)
    if (unmerged) return { ok: false as const, status: 409, error: unmerged }
    // Notes left on this work are answered before it is done, and what became of each is read in the result (notes.ts).
    const waiting = await unanswered(db, id, now)
    if (waiting) return { ok: false as const, status: 409, error: waiting }
  }
  const pr = move === 'done' ? (result ?? '').match(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/) : null
  if (move === 'done' && !result!.startsWith('{')) result = [result, await answeredLine(db, id, now)].filter(Boolean).join('\n')
  const draft = pr ? { url: pr[0], label: `${pr[2]} #${pr[3]}` } : null
  const basis = (look || draft) && move === 'done'
    ? { ...((t.basis ?? {}) as object), ...(look ? { look } : {}), ...(draft ? { draft } : {}) } : undefined
  // A worker that crashed did not work the ticket. The claim is kept as a crash and the stop below does not count it.
  const crashed = move === 'release' && !hold && isCrash(result)
    ? { ...((t.basis ?? {}) as object), crashes: [...crashesOf(t), t.attempts].slice(-20) } : null
  const data: Prisma.WorkTicketUpdateInput =
    move === 'heartbeat' ? { leaseUntil: new Date(now.getTime() + leaseMs(t.lane)) }
    : move === 'done' ? { state: 'done', result, doneAt: now, leaseUntil: null, ...(basis ? { basis } : {}) }
    : move === 'failed' ? { state: 'failed', result, leaseUntil: null }
    : move === 'release' && hold && (result ?? '').trim()
      // A hold with a reason sticks: the ticket rests (not re-claimed, not re-announced) until an unhold move.
      ? { state: 'held', claimedBy: null, leaseUntil: null, result,
          basis: { ...((t.basis ?? {}) as object), hold: { reason: (result ?? '').trim(), by: t.claimedBy, at: now.toISOString() } } as Prisma.InputJsonValue }
    : crashed && crashRun({ attempts: t.attempts, basis: crashed }) >= MAX_ATTEMPTS
      // The same worker crashing again and again would claim this ticket for ever, so it rests, and the line says why.
      ? { state: 'held', claimedBy: null, leaseUntil: null, basis: crashed as Prisma.InputJsonValue,
          result: `${WORKER_CRASH}: the worker's session ended ${MAX_ATTEMPTS} times in a row before it could work this ticket (${(result ?? '').trim().slice(0, 80)}). The ticket is not at fault. Fix the worker, then lift the hold.` }
    : crashed ? { state: 'ready', claimedBy: null, leaseUntil: null, result, basis: crashed as Prisma.InputJsonValue }
    : move === 'release' && idleClaims(t) >= MAX_ATTEMPTS
      // The circuit breaker for a plain release. returnLapsed holds a ticket only when its lease lapses, so a worker
      // that claimed and released the same ticket every hour never lapsed it: one ticket reached 106 claims
      // (found 2026-11-20). MAX_ATTEMPTS claims in a row that logged no move rest it held until an unhold or a steer. A claim
      // that logged its move did its round, so it does not count (progress.ts).
      ? { state: 'held', claimedBy: null, leaseUntil: null,
          result: `${AUTO_HELD}: claimed ${idleClaims(t)} times and released with no move logged (last: ${(result ?? '').trim().slice(0, 120) || 'no note'}). Lift the hold or steer it from the board.` }
    : { state: 'ready', claimedBy: null, leaseUntil: null, result }
  // Conditional on the claim that was read (state, claimant and attempt number), so a recovered or re-claimed
  // ticket is never moved or closed by a stale claim.
  const changed = await db.workTicket.updateMany({
    where: { id, state: 'claimed', claimedBy: t.claimedBy, attempts: t.attempts, ...(lane ? { lane } : {}) },
    data,
  })
  if (changed.count !== 1) {
    const current = await db.workTicket.findUnique({ where: { id } })
    return { ok: false as const, status: 409, error: current ? `The ticket changed (it is ${current.state}); this claim no longer holds it` : 'No such ticket' }
  }
  const ticket = await db.workTicket.findUnique({ where: { id } })
  if (!ticket) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (move === 'done') await advanceQuest(db, ticket, now)
  // A finished ticket writes what it built: the live games its result names and the look it brought home.
  if (move === 'done') { await writeTicketEdges(db, ticket); await vestOnCompletion(db, ticketEvent(ticket.id), now) }
  // The terminal receipt is an event: a child's done or failed moves its parent's quest on (continuation.ts).
  if (move === 'done' || move === 'failed') await continueAfterReceipt(db, ticket)
  // A failed or held ticket is work that stopped, so it files its row here, where the stop is seen (2026-12-02,
  // docs/WORK_STOPS_WITHOUT_A_DECISION.md holes 2 and 4).
  if (move === 'failed') await fileStall(db, 'failed', { ids: [t.id], lanes: [t.lane], note: ticket.result ?? undefined }, now)
  // A hold on a finished pull request is a wait for the daily ship, not a stop.
  else if (ticket.state === 'held' && !WAITING_ON_MERGE.test(ticket.result ?? '')) await fileStall(db, 'held', { ids: [t.id], lanes: [t.lane], note: ticket.result ?? undefined }, now)
  return { ok: true as const, ticket }
}

/**
 * Mark a lane dry (its lamp out) or lit. Going dry passes its ready tickets to the next lit lane in each ticket's own
 * order; a ticket with no lit lane after it stays where it is and waits for the lamp.
 *
 * Going dry returns lapsed leases first. A lane whose usage ran out holds the tickets its last worker abandoned, and
 * the only other sweep runs inside claimTicket — which a dry lane never gets, so those tickets were unreachable for
 * good: not in its deck, not in the next lane's, and no claim would ever return them (found 2026-11-11: 35 stranded).
 */
export async function setLaneDry(db: Db, lane: string, dry: boolean, note: string | null, now = new Date(),
                                 until: Date | null = null) {
  if (lane === EXECUTION_LANE) throw new Error('Use execution-specific lane controls')
  // The renewal gate: when the lamp comes back on. Default five hours; he can name the hour instead, so a lane whose
  // usage is out overnight stays out until the morning rather than relighting at 3 a.m. and filling again.
  const dryUntil = !dry ? null
    : until && until > now ? new Date(Math.min(until.getTime(), now.getTime() + MAX_DRY_MS)) : new Date(now.getTime() + DRY_MS)
  await db.workLane.upsert({ where: { lane }, create: { lane, dry, dryUntil, note }, update: { dry, dryUntil, note } })
  // A lamp that comes back on returns the tickets held only because every lamp was out.
  if (!dry) return { lane, dry, moved: '$transaction' in db ? await (await import('./queue-recover')).returnUnlit(db, now) : 0 }
  await returnLapsed(db, now)
  const out = await dryLanes(db, now)
  const ready = await db.workTicket.findMany({ where: { lane, state: 'ready' }, select: { id: true, lanes: true } })
  let moved = 0
  for (const t of ready) {
    const after = t.lanes.slice(t.lanes.indexOf(lane) + 1).filter(l => isLane(l) && !out.has(l) && !isAttendedLane(l))
    if (!after.length) continue
    await db.workTicket.update({ where: { id: t.id }, data: { lane: after[0] } })
    moved++
  }
  return { lane, dry, moved, dryUntil }
}

/** A heartbeat: the note and the time on the lane's row. The lamp (dry, dryUntil) is left exactly as it is. */
export async function beatLane(db: Db, lane: string, note: string, now = new Date()) {
  await db.workLane.upsert({ where: { lane }, create: { lane, note, updatedAt: now }, update: { note, updatedAt: now } })
  return { lane, note, beatAt: now.toISOString() }
}

/** The orchestrator tick's last beat (lane row `tick`): when it ran and its note. Null before the first run. */
export async function tickBeat(db: Db) {
  const row = await db.workLane.findUnique({ where: { lane: 'tick' }, select: { note: true, updatedAt: true } })
  return row?.note != null ? { beatAt: row.updatedAt.toISOString(), beatNote: row.note } : null
}

/** A lane counts as live when it touched a ticket inside this window. */
export const LIVE_MS = 24 * 60 * 60 * 1000

export type LaneStatus = 'live' | 'quiet' | 'dry'

/**
 * Pure: whether a lane is accepting work. Dry (lamp out) wins; a lit lane is live when it claimed or finished a ticket
 * inside the window, and quiet when its lamp is lit but nothing has touched it, which is how a lane looks when its
 * crew never started.
 */
export function laneStatus(lit: boolean, lastClaimAt: Date | null, now = new Date()): LaneStatus {
  if (!lit) return 'dry'
  return lastClaimAt && now.getTime() - lastClaimAt.getTime() <= LIVE_MS ? 'live' : 'quiet'
}

/** Each lane as the board draws it: lamp lit or out, and the height of its deck (ready) and crew's hands (claimed). */
export async function laneState(db: Db, lanes: readonly string[], now = new Date()) {
  const out = await dryLanes(db, now)
  const counts = await db.workTicket.groupBy({ by: ['lane', 'state'], where: { lane: { not: EXECUTION_LANE }, state: { in: ['ready', 'claimed'] } },
    _count: { _all: true } })
  // A ticket with a claimant has been taken by someone; its updatedAt moves on claim, heartbeat and done.
  const since = new Date(now.getTime() - LIVE_MS)
  const touched = await db.workTicket.groupBy({ by: ['lane'], where: { lane: { not: EXECUTION_LANE }, claimedBy: { not: null } },
    _max: { updatedAt: true } })
  const recent = await db.workTicket.groupBy({ by: ['lane'], where: { lane: { not: EXECUTION_LANE }, claimedBy: { not: null }, updatedAt: { gte: since } },
    _count: { _all: true } })
  const rows = await db.workLane.findMany({ select: { lane: true, note: true, updatedAt: true } })
  return lanes.filter(lane => lane !== EXECUTION_LANE).map(lane => {
    const beat = rows.find(r => r.lane === lane)
    const lastClaimAt = touched.find(t => t.lane === lane)?._max?.updatedAt ?? null
    const attended = isAttendedLane(lane)
    // An attended lane is always open: a person opens it, so no lamp or heartbeat state puts it out.
    const lit = attended ? true : !out.has(lane)
    return {
      lane, kind: laneKind(lane), lit,
      deck: counts.find(c => c.lane === lane && c.state === 'ready')?._count._all ?? 0,
      held: counts.find(c => c.lane === lane && c.state === 'claimed')?._count._all ?? 0,
      lastClaimAt: lastClaimAt ? lastClaimAt.toISOString() : null,
      claims24h: recent.find(t => t.lane === lane)?._count._all ?? 0,
      // The lane row's last write (a heartbeat or a lamp change) and its note: how the watchdog sees a silent worker.
      beatAt: beat?.note != null ? beat.updatedAt.toISOString() : null,
      beatNote: beat?.note ?? null,
      // An interactive lane is worked only while a session is open; an attended lane is started by hand and always open.
      mode: attended ? 'attended' as const : isInteractiveLane(lane) ? 'interactive' as const : 'unattended' as const,
      maxWorkers: LANE_WORKERS,
      status: laneStatus(lit, lastClaimAt, now),
    }
  })
}
