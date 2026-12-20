import type { Prisma, PrismaClient } from '@prisma/client'
import { DRY_MS, firstLitLane, isLane, LANES, LANE_WORKERS, CAP_LIVE_MS, isInteractiveLane, FREEBB_LANE, CALRUNIAN_LANE, CHATGPT_LANE, leaseMs, MAX_DRY_MS, routeLane, ticketKind, kindBars } from './lanes'
import type { TicketDraft } from './ticket'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { CONTRACT_LANES, contractOf, laneTakes, lanesForContract } from './contract'
import { fileStall } from './stall'
import { EXECUTION_LANE, quarantineExpiredExecutions } from './execution-fence'
import { wakeClaudeAfter } from './claude-wake'
import { advanceQuest, breakdownTicket, classifyBounce } from './bounce'
import { AUDIO_LANES, conceptGate, IMAGE_LANES, isAudioLane, isImageLane, needsAudio, needsImage, needsOf, NEEDS_AUDIO, NEEDS_IMAGE, NO_AUDIO_LANE, releaseDependents, splitForConcept } from './concept-art'
import { continueAfterReceipt } from './continuation'
import { AUTO_HELD, MAX_ATTEMPTS, invalidLaneBoundary, notFoundBoundary, recoveryRecord, ticketBoundary, withRecovery,
  type BoundaryCause, type RecoveryRecord, type TicketBoundary } from './recovery'

export { AUTO_HELD, MAX_ATTEMPTS } from './recovery'

type Db = PrismaClient | Prisma.TransactionClient

export interface ClaimedTicket {
  id: string; title: string; brief: string; basis: unknown; lanes: string[]; lane: string
  claimedBy: string | null; leaseUntil: Date | null; attempts: number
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
  if (!HEARTBEAT_LANES.includes(lane)) return false
  if (!row || row.note == null || !row.updatedAt) return true
  return now.getTime() - row.updatedAt.getTime() > HEARTBEAT_STALE_MS
}

/** The lanes whose lamp is out now: a dry mark not yet lapsed, or a standing-worker lane that has gone silent. */
export async function dryLanes(db: Db, now = new Date()): Promise<Set<string>> {
  const rows = await db.workLane.findMany({})
  const out = new Set(rows.filter(r => r.dry && (!r.dryUntil || r.dryUntil > now)).map(r => r.lane))
  for (const lane of HEARTBEAT_LANES) if (silentLane(lane, rows.find(r => r.lane === lane), now)) out.add(lane)
  return out
}

/** Ready plus claimed, per lane: the number a ceiling is measured against, so a lane holding a crew's hands counts as full. */
export async function laneDepth(db: Db): Promise<Record<string, number>> {
  const rows = await db.workTicket.groupBy({ by: ['lane'], where: { lane: { not: EXECUTION_LANE }, state: { in: ['ready', 'claimed'] } }, _count: { _all: true } })
  return Object.fromEntries(rows.map(r => [r.lane, r._count._all]))
}

/** The result line on a ticket admitted while every lane in its order has its lamp out. */
export const NO_ELIGIBLE_LANE = 'admission-hold: no eligible lane; every lane in this ticket\'s order has its lamp out. Hold it, or light a lane and unhold it.'

/**
 * Put a ticket in the queue: into the first lane of its order that is lit and under the ceiling, else the
 * lit lane with the shortest deck. When no lane in the order is lit, the ticket rests held with a reason rather than
 * being placed in an exhausted lane (dispatch-admission-root-cause-001). A second push of the same answer is a no-op.
 */
export async function pushTicket(db: Db, t: TicketDraft) {
  if (t.sourceKey.startsWith('box-execution:')) throw new Error('Reserved execution source key')
  if (t.lanes.some(l => String(l) === EXECUTION_LANE)) throw new Error('Use execution-specific submission')
  const dry = await dryLanes(db)
  const lit = new Set(LANES.filter(l => !dry.has(l)))
  // A ticket whose work is a drawing starts only in a lane that has an image model, whatever lane the poster named
  // (concept-art.ts). The named lane is kept on the basis so the move is visible, never silent.
  if (needsImage(t.title, t.brief, t.basis) && !t.lanes.every(isImageLane)) {
    t = { ...t, lanes: [IMAGE_LANES[0]] as typeof t.lanes, explicitLanes: true,
      basis: { ...t.basis, needs: [NEEDS_IMAGE], routedToImageLane: { from: t.lanes, at: new Date().toISOString() } } as never }
  } else if (needsImage(t.title, t.brief, t.basis) && needsOf(t.basis).length === 0) {
    t = { ...t, basis: { ...t.basis, needs: [NEEDS_IMAGE] } as never }
  }
  // A ticket that makes sound goes to an audio lane; with none named it rests held with the reason (concept-art.ts).
  let noAudio = false
  if (needsAudio(t.title, t.basis)) {
    if (AUDIO_LANES.length) t = { ...t, lanes: [AUDIO_LANES[0]] as typeof t.lanes, explicitLanes: true, basis: { ...t.basis, needs: [NEEDS_AUDIO] } as never }
    else { noAudio = true; t = { ...t, state: 'held', basis: { ...t.basis, needs: [NEEDS_AUDIO] } as never } }
  }
  const kind = ticketKind(t.title, t.brief, t.basis?.rows ?? [])
  // Picture builds and design questions never enter DeepAI (it timed out on 43 of 48, 2026-11-21); the stored order drops it.
  const order = kindBars(kind).length ? (t.lanes.filter(l => !kindBars(kind).includes(l)).length ? t.lanes.filter(l => !kindBars(kind).includes(l)) : ['claude' as const]) : t.lanes
  // A ticket whose contract lacks repo, files or done stays in the lanes that can finish it (contract.ts).
  // A ticket that names one lane alone is a steer and stays there (the Freebuff steer, 2026-12-02); its gaps still show in ticket_check.
  t = { ...t, lanes: order.length === 1 ? order : lanesForContract(order, contractOf(t.basis, t.brief)) }
  const routed = routeLane(t.lanes, lit, await laneDepth(db), undefined, kind, t.explicitLanes)?.lane
  // A ticket naming one lane alone is a steer or a filing from that environment: it stays there while that lamp is lit.
  const solo = t.lanes.length === 1 ? firstLitLane(t.lanes, dry) : undefined
  const lane = routed ?? solo ?? null
  const admitted = lane !== null
  const resting = lane ?? t.lanes[t.lanes.length - 1]
  const existing = await db.workTicket.findUnique({ where: { sourceKey: t.sourceKey } })
  if (existing) return { ticket: existing, created: false, admission: null }
  const ticket = await db.workTicket.create({
    data: { sourceKey: t.sourceKey, title: t.title, brief: t.brief, basis: t.basis as object, lanes: t.lanes, lane: resting,
      ...(noAudio ? { state: 'held', result: NO_AUDIO_LANE } : admitted ? (t.state === 'held' ? { state: 'held' } : {}) : { state: 'held', result: NO_ELIGIBLE_LANE }) },
  })
  await writeTicketEdges(db, ticket)
  wakeClaudeAfter(db, ticket, `filed: ${t.sourceKey}`)
  return { ticket, created: true, admission: admitted ? null : 'held-no-eligible-lane' as const }
}

type BoundaryFailure = { ok: false; status: number; error: string; cause: BoundaryCause; boundary: TicketBoundary }
const refuse = (status: number, boundary: TicketBoundary, error = boundary.reason): BoundaryFailure =>
  ({ ok: false, status, error, cause: boundary.cause, boundary })

/**
 * Lapsed leases go back to ready, so a worker that died mid-ticket never strands it. A ticket whose lease has lapsed
 * MAX_ATTEMPTS times is held instead, with a result naming why (2026-11-18: the hourly pickup claimed the same twenty
 * tickets every two hours because nothing closed them; a lapse is the proof nobody did). A held ticket waits for an
 * unhold or a steer from the board; it is not announced again.
 */
export async function returnLapsed(db: Db, now = new Date()): Promise<number> {
  await quarantineExpiredExecutions(db, now)
  const lapsed = { lane: { not: EXECUTION_LANE }, state: 'claimed', leaseUntil: { lt: now } }
  const stalled = await db.workTicket.updateMany({
    where: { ...lapsed, attempts: { gte: MAX_ATTEMPTS } },
    data: { state: 'held', claimedBy: null, leaseUntil: null,
      result: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} times and never closed. Lift the hold or steer it from the board.` },
  })
  // A READY ticket already past the limit (released before the circuit breaker existed, found 2026-11-21: twenty
  // tickets at 90 to 106 claims sat at the head of the oldest-first deck, so every worker took one and ended with
  // nothing, and the 16 newer tickets never reached a lane) is held too, so it stops heading the deck.
  const stale = await db.workTicket.updateMany({
    where: { lane: { not: EXECUTION_LANE }, state: 'ready', attempts: { gte: MAX_ATTEMPTS } },
    data: { state: 'held', claimedBy: null, leaseUntil: null,
      result: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} or more times and never closed. Lift the hold or steer it from the board.` },
  })
  const r = await db.workTicket.updateMany({
    where: lapsed,
    data: { state: 'ready', claimedBy: null, leaseUntil: null },
  })
  const held = stalled.count + stale.count
  // A hold is work that stopped: the row goes on the board, where he rules, instead of waiting for him to open
  // /board/work (2026-12-02, docs/WORK_STOPS_WITHOUT_A_DECISION.md hole 2).
  if (held) {
    const rows = await db.workTicket.findMany({
      where: { lane: { not: EXECUTION_LANE }, state: 'held', result: { startsWith: AUTO_HELD } }, orderBy: { updatedAt: 'desc' },
      select: { id: true, lane: true }, take: 50,
    })
    await fileStall(db, 'held', { ids: rows.map(t => t.id), lanes: [...new Set(rows.map(t => t.lane))],
      note: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} times and never closed` }, now)
  }
  return r.count + held
}

/**
 * Claim the oldest ready ticket in a lane (or the one named by `id`, if it is ready in that lane), inside one UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED), so two
 * workers in one lane never take the same ticket. Null when the lane's deck is empty.
 */
export async function claimTicket(db: Db, lane: string, by: string, now = new Date(), id?: string): Promise<ClaimedTicket | null> {
  if (lane === EXECUTION_LANE) throw new Error('Use execution-specific claim')
  await returnLapsed(db, now)
  await rehomeIncomplete(db, lane)
  await rehomeImageNeeds(db, lane)
  // A lane holds at most LANE_WORKERS live claims; the settle pass claims only to close, so it is not counted out.
  if (by !== 'settle') {
    const live = await db.workTicket.count({ where: { lane, state: 'claimed', leaseUntil: { gte: now },
      updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) } } })
    if (live >= LANE_WORKERS) return null
  }
  const until = new Date(now.getTime() + leaseMs(lane))
  // With an id, only that ticket may be taken (still ready, still in this lane); otherwise the lane's oldest.
  const rows = await db.$queryRaw<ClaimedTicket[]>`
    UPDATE "work_tickets" SET "state" = 'claimed', "claimed_by" = ${by}, "lease_until" = ${until},
      "attempts" = "attempts" + 1, "updated_at" = ${now}
    WHERE "id" = (
      SELECT "id" FROM "work_tickets" WHERE "lane" = ${lane} AND "state" = 'ready'
        AND (${id ?? null}::text IS NULL OR "id" = ${id ?? null}::text)
        -- A ticket that needs an image model starts only in a lane that has one (concept-art.ts).
        AND (${isImageLane(lane)}::boolean OR NOT COALESCE(jsonb_exists("basis"->'needs', ${NEEDS_IMAGE}), false))
        AND (${isAudioLane(lane)}::boolean OR NOT COALESCE(jsonb_exists("basis"->'needs', ${NEEDS_AUDIO}), false))
        -- A build split from a concept ticket starts only once the concept has pictures on it.
        AND (("basis"->>'conceptRequired') IS DISTINCT FROM 'true'
          OR COALESCE(jsonb_array_length(CASE WHEN jsonb_typeof("basis"#>'{concept,pictures}') = 'array'
            THEN "basis"#>'{concept,pictures}' ELSE '[]'::jsonb END), 0) > 0)
      ORDER BY "created_at" ASC LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING "id", "title", "brief", "basis", "lanes", "lane", "claimed_by" AS "claimedBy",
      "lease_until" AS "leaseUntil", "attempts"`
  return rows[0] ?? null
}

/**
 * Move ready tickets that a lane without the project's context cannot start (no repo, files or done) into the next lane
 * in their order that can finish them (Claude when none is left), before that lane claims. Found 2026-12-01: 22 such tickets sat ready in freebuff for up to two weeks, refused
 * on every wake, while workers reported an empty deck. A ticket keeps its result line so the move is visible.
 */
export async function rehomeIncomplete(db: Db, lane: string): Promise<number> {
  if (!(CONTRACT_LANES as readonly string[]).includes(lane)) return 0
  const ready = await db.workTicket.findMany({ where: { lane, state: 'ready' }, select: { id: true, brief: true, basis: true, lanes: true }, take: 200 })
  let dry: Set<string> | null = null
  let moved = 0
  for (const t of ready) {
    const c = contractOf(t.basis, t.brief)
    if (laneTakes(lane, c)) continue
    // Never rehome into a dark lane: the ticket would wait there with no claim able to reach it.
    dry ??= await dryLanes(db)
    const lanes = lanesForContract(t.lanes, c).filter(l => !dry!.has(l))
    if (!lanes.length) continue
    await db.workTicket.update({ where: { id: t.id }, data: { lane: lanes[0], lanes } })
    moved++
  }
  return moved
}

/**
 * Move ready tickets that need an image model out of a lane that has none, into the first image lane, before that lane
 * claims. A ticket is flagged by its `needs` tag or, for tickets filed before the tag existed, by its title's own words
 * (concept-art.ts). The claim's SQL refuses a tagged ticket in the wrong lane too; this is what makes the move happen
 * without anyone steering, so a concept ticket posted to claude is in the image lane at the next claim.
 */
export async function rehomeImageNeeds(db: Db, lane: string): Promise<number> {
  if (isImageLane(lane) || lane === EXECUTION_LANE) return 0
  const ready = await db.workTicket.findMany({ where: { lane, state: 'ready' }, select: { id: true, title: true, brief: true, basis: true, lanes: true }, take: 200 })
  let moved = 0
  for (const t of ready) {
    if (!needsImage(t.title, t.brief, t.basis)) continue
    const to = IMAGE_LANES[0]
    await db.workTicket.update({ where: { id: t.id }, data: { lane: to, lanes: [to],
      basis: { ...((t.basis ?? {}) as object), needs: [NEEDS_IMAGE], routedToImageLane: { from: t.lanes, at: new Date().toISOString() } } as Prisma.InputJsonValue } })
    moved++
  }
  return moved
}

type Move = 'heartbeat' | 'done' | 'release' | 'failed'

/** Lift a hold: a held ticket goes back to ready, in the lane it rests in. Any other state is left alone. */
export async function unholdTicket(db: Db, id: string, by = 'council', now = new Date()) {
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return refuse(404, notFoundBoundary(id), 'No such ticket')
  if (t.lane === EXECUTION_LANE) return refuse(404, notFoundBoundary(id), 'No such ticket')
  const dry = await dryLanes(db, now)
  if (t.state !== 'held') {
    const boundary = ticketBoundary(t, { now, dry })
    return refuse(409, boundary, `The ticket is ${t.state}, not held`)
  }
  const gate = conceptGate(t.basis)
  if (gate) return refuse(409, ticketBoundary(t, { now, dry, targetLane: t.lane }), gate)
  // A hold lifts only into a lit lane: readying a ticket in a dark lane put it back where no claim could reach it
  // (dispatch-admission-root-cause-001 names this bypass beside pushTicket).
  if (dry.has(t.lane))
    return refuse(409, ticketBoundary(t, { now, dry, targetLane: t.lane }),
      `The ${t.lane} lane's lamp is out: light it, or steer this ticket to a lit lane, before lifting the hold.`)
  // The recovery is an explicit authorized move: keep the prior hold, attempts and fence in basis.recoveries.
  const recovery: RecoveryRecord = recoveryRecord(t, 'unhold', by, now, t.lane)
  const basis = withRecovery(t.basis, recovery)
  const ticket = await db.workTicket.update({ where: { id }, data: { state: 'ready', attempts: 0, result: null, basis: basis as Prisma.InputJsonValue } })
  wakeClaudeAfter(db, ticket, 'unheld')
  return { ok: true as const, ticket, recovery, boundary: ticketBoundary(ticket, { now, dry }) }
}

/**
 * Close a ticket the work behind it is already done for, whatever state it rests in (held, failed, ready or claimed).
 * Found 2026-11-19: a held or failed ticket answers `release` and `done` with 409, so a ticket built by hand stayed in
 * the queue for good. Council only. Needs a result (a pull request link, or one line saying no code was needed); a
 * pull request link is kept as `basis.draft`, as `done` does. A ticket already done is left alone.
 */
export async function closeTicket(db: Db, id: string, result: string, by: string, now = new Date(), pictures: string[] = []) {
  if (!result.trim()) return { ok: false as const, status: 400, error: 'close needs a result: the pull request link, or one line saying no code was needed' }
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.lane === EXECUTION_LANE) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.state === 'done') return { ok: false as const, status: 409, error: 'The ticket is already done' }
  if ((t.basis as { inheritance?: unknown } | null)?.inheritance) {
    const { closeRefusal } = await import('./inheritance-boundary')
    const why = closeRefusal(t.basis)
    if (why) return { ok: false as const, status: 412, error: why }
  }
  {
    const { contractFinding, contractGatesEnforced } = await import('./shadow')
    const c = contractGatesEnforced() ? contractFinding(t, 'close', now) : null
    if (c?.wouldRefuse) return { ok: false as const, status: 412, error: `contract-gate: ${c.findings.join('; ')}` }
  }
  const pr = result.match(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/)
  const basis = { ...((t.basis ?? {}) as object), closed: { by, at: now.toISOString(), from: t.state },
    ...(pr ? { draft: { url: pr[0], label: `${pr[2]} #${pr[3]}` } } : {}) }
  const ticket = await db.workTicket.update({ where: { id }, data: {
    state: 'done', result, doneAt: now, leaseUntil: null, basis: basis as Prisma.InputJsonValue } })
  await writeTicketEdges(db, ticket)
  // A concept ticket the council closes with the picture ids releases the builds waiting on it.
  const released = pictures.length ? await releaseDependents(db, id, pictures, result, now) : []
  await advanceQuest(db, ticket, now)
  await continueAfterReceipt(db, ticket)
  const { recordCloseShadow } = await import('./shadow')
  await recordCloseShadow(db, ticket, now)
  return { ok: true as const, ticket, released }
}

/**
 * Return a failed ticket to the deck, but only through a review. The move carries the name of the after-action
 * review that explains the failure (`aar`, a path or a link), and the failure it replaces is appended to the
 * basis so the retry does not erase what went wrong. A ticket that was not failed is left alone: `release`
 * already gives a held one back, and nothing else needs a second run.
 */
export async function retryTicket(db: Db, id: string, aar: string, by: string, now = new Date()) {
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.lane === EXECUTION_LANE) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (t.state !== 'failed') return { ok: false as const, status: 409, error: `The ticket is ${t.state}, not failed` }
  if ((await dryLanes(db)).has(t.lane))
    return { ok: false as const, status: 409, error: `The ${t.lane} lane's lamp is out: a retry would rest in a lane no claim can reach. Light it, or steer the ticket first.` }
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const attempts = Array.isArray(basis.attempts) ? (basis.attempts as unknown[]) : []
  const past = [...attempts, { at: now.toISOString(), by, aar, failed: t.result ?? null }]
  const ticket = await db.workTicket.update({ where: { id }, data: {
    state: 'ready', claimedBy: null, leaseUntil: null, result: null, attempts: 0,
    basis: { ...basis, attempts: past } as Prisma.InputJsonValue,
  } })
  wakeClaudeAfter(db, ticket, 'retried after review')
  return { ok: true as const, ticket }
}

/**
 * Steer a ticket he has not started: a ready or held ticket goes to another lane (`to` a lane name) or is held back
 * (`to` 'hold'). The ticket keeps its other lanes after the one it is steered to, so a dry lane still hands it on. A
 * claimed, done or failed ticket is left alone: its crew holds it, and the crew's own `release` gives it back. Fleet
 * by altitude, his A + C on fleet-altitude-look-1 (2026-11-13). Both the harbour page and the MCP tool come here.
 */
export async function steerTicket(db: Db, id: string, to: string, by: string, now = new Date()) {
  const dry = await dryLanes(db, now)
  if (!['hold', 'split', 'breakdown', 'unbounce'].includes(to) && !isLane(to))
    return refuse(400, invalidLaneBoundary(to, LANES), `to must be hold, split, breakdown, unbounce or one of ${LANES.join(', ')}`)
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t) return refuse(404, notFoundBoundary(id), 'No such ticket')
  if (t.lane === EXECUTION_LANE) return refuse(404, notFoundBoundary(id), 'No such ticket')
  if (t.state !== 'ready' && t.state !== 'held')
    return refuse(409, ticketBoundary(t, { now, dry, targetLane: to }), `The ticket is ${t.state}; only a ready or held ticket can be steered`)
  // `unbounce` reads why the ticket bounced and makes the move that reason calls for (bounce.ts): a split behind a concept
  // ticket, a steer to the box lane, or a breakdown into five quests. A wait, a step only he can take, or a stale ticket
  // is reported and left held, since nothing a lane does fixes those.
  if (to === 'unbounce') {
    const b = classifyBounce(t.result)
    if (b.move === 'split') return steerTicket(db, id, 'split', by, now)
    if (b.move === 'steer' && b.lane) return steerTicket(db, id, b.lane, by, now)
    if (b.move === 'breakdown') return steerTicket(db, id, 'breakdown', by, now)
    return { ok: true as const, ticket: t, bounce: b, recovery: null, boundary: ticketBoundary(t, { now, dry }) }
  }
  if (to === 'breakdown') {
    const r = await breakdownTicket(db, id, { by, now })
    if (!r.ok) return refuse(r.status, ticketBoundary(t, { now, dry }), r.error)
    const ticket = await db.workTicket.findUniqueOrThrow({ where: { id } })
    return { ok: true as const, ticket, bounce: r.bounce, quests: r.quests, recovery: null, boundary: ticketBoundary(ticket, { now, dry }) }
  }
  // `split` breaks the ticket into a concept ticket in an image lane and this ticket as the build, held until the concept has pictures.
  if (to === 'split') {
    const lit = IMAGE_LANES.filter(l => !dry.has(l))
    const r = await splitForConcept(db, id, { by, litImageLanes: lit, now })
    if (!r.ok) return refuse(r.status, ticketBoundary(t, { now, dry }), r.error)
    const ticket = await db.workTicket.findUniqueOrThrow({ where: { id } })
    return { ok: true as const, ticket, split: r.split, recovery: null, boundary: ticketBoundary(ticket, { now, dry }) }
  }
  // A ticket that needs an image model goes only to a lane that has one; the way past is a concept ticket first (`split`).
  if (to !== 'hold' && !isImageLane(to) && needsImage(t.title, t.brief, t.basis))
    return refuse(409, ticketBoundary(t, { now, dry, targetLane: to }),
      `This ticket needs an image model, which the ${to} lane does not have. Steer it to ${IMAGE_LANES.join(' or ')}, or steer it to split to make a concept ticket there and keep this one as the build.`)
  if (to !== 'hold' && !isImageLane(to)) {
    const g = conceptGate(t.basis)
    if (g) return refuse(409, ticketBoundary(t, { now, dry, targetLane: to }), g)
  }
  // A steer into a lane whose lamp is out parks the ticket for the whole dry window (five hours, or the gate he set by
  // hand) with nothing said: setLaneDry moves only the tickets already there (2026-12-02, hole 7).
  if (to !== 'hold' && dry.has(to))
    return refuse(409, ticketBoundary(t, { now, dry, targetLane: to }),
      `The ${to} lane's lamp is out, so the ticket would wait there with nothing said. Steer it to a lit lane, or hold it.`)
  const steered = { ...((t.basis ?? {}) as object), steered: { to, by, at: now.toISOString(), from: t.lane },
    ...(isImageLane(to) && needsImage(t.title, t.brief, t.basis) ? { needs: [NEEDS_IMAGE] } : {}) }
  // Lifting an auto-held ticket into a lane is the authorized recovery the hold told the caller to use. Reset the retry
  // count only on this move, and keep the prior hold, attempts and fence in basis.recoveries so nothing is silent.
  const recovery = to !== 'hold' && t.attempts >= MAX_ATTEMPTS ? recoveryRecord(t, 'steer', by, now, to) : null
  const basis = recovery ? withRecovery(steered, recovery) : steered
  // Calrunian receives work only when named alone (routeLane's solo rule), so a steer to it makes it the only lane.
  const data: Prisma.WorkTicketUpdateInput = to === 'hold'
    ? { state: 'held', claimedBy: null, leaseUntil: null, basis: basis as Prisma.InputJsonValue }
    : { state: 'ready', lane: to, lanes: to === CALRUNIAN_LANE || to === CHATGPT_LANE ? [to] : [to, ...t.lanes.filter(l => l !== to)], claimedBy: null, leaseUntil: null,
        basis: basis as Prisma.InputJsonValue, ...(recovery ? { attempts: 0, result: null } : {}) }
  const ticket = await db.workTicket.update({ where: { id }, data })
  wakeClaudeAfter(db, ticket, `steered to ${to}`)
  return { ok: true as const, ticket, recovery, boundary: ticketBoundary(ticket, { now, dry }) }
}

/** Why a named claim returned nothing, in the same boundary contract as steer and read. */
export async function claimRefusal(db: Db, lane: string, id: string, now = new Date()): Promise<BoundaryFailure | null> {
  if (!id) return null
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t || t.lane === EXECUTION_LANE) return refuse(404, notFoundBoundary(id), `No ticket ${id}`)
  const dry = await dryLanes(db, now)
  const base = ticketBoundary(t, { now, dry })
  if (t.lane !== lane) {
    const boundary: TicketBoundary = { ...base, cause: 'wrong-lane',
      reason: `This ticket is in the ${t.lane} lane, not ${lane}. Claim it from its lane, or steer it to ${lane} first.`,
      remediation: [...base.remediation, { action: 'steer', permitted: true, authority: ['council', 'owner'],
        operation: 'POST /api/work/:id/steer or MCP steer_ticket', detail: `Steer the ticket to ${lane}.` }],
      continuation: `Claim from ${t.lane}, or steer the ticket to ${lane} first.` }
    return refuse(409, boundary)
  }
  if (t.state === 'ready' && base.cause === 'ready') {
    const boundary: TicketBoundary = { ...base, cause: 'lane-full',
      reason: `The ${lane} lane is at its live-claim cap, so this ready ticket was not claimed. Wait for a live claim to finish or expire, then claim again.`,
      remediation: [{ action: 'wait', permitted: true, authority: ['lane token', 'council'], operation: `POST /api/work/claim?lane=${lane}&id=${id}`,
        detail: 'Retry after a live claim heartbeats, finishes, releases or expires.' }],
      continuation: `Retry the claim in ${lane} when a worker slot is free.` }
    return refuse(409, boundary)
  }
  return refuse(409, base)
}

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
  const pr = move === 'done' ? (result ?? '').match(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/) : null
  const draft = pr ? { url: pr[0], label: `${pr[2]} #${pr[3]}` } : null
  const basis = (look || draft) && move === 'done'
    ? { ...((t.basis ?? {}) as object), ...(look ? { look } : {}), ...(draft ? { draft } : {}) } : undefined
  const data: Prisma.WorkTicketUpdateInput =
    move === 'heartbeat' ? { leaseUntil: new Date(now.getTime() + leaseMs(t.lane)) }
    : move === 'done' ? { state: 'done', result, doneAt: now, leaseUntil: null, ...(basis ? { basis } : {}) }
    : move === 'failed' ? { state: 'failed', result, leaseUntil: null }
    : move === 'release' && hold && (result ?? '').trim()
      // A hold with a reason sticks: the ticket rests (not re-claimed, not re-announced) until an unhold move.
      ? { state: 'held', claimedBy: null, leaseUntil: null, result,
          basis: { ...((t.basis ?? {}) as object), hold: { reason: (result ?? '').trim(), by: t.claimedBy, at: now.toISOString() } } as Prisma.InputJsonValue }
    : move === 'release' && t.attempts >= MAX_ATTEMPTS
      // The circuit breaker for a plain release. returnLapsed holds a ticket only when its lease lapses, so a worker
      // that claimed and released the same ticket every hour never lapsed it: one ticket reached 106 claims
      // (found 2026-11-20). A ticket released after MAX_ATTEMPTS claims rests held until an unhold or a steer.
      ? { state: 'held', claimedBy: null, leaseUntil: null,
          result: `${AUTO_HELD}: claimed ${t.attempts} times and released without a result (last: ${(result ?? '').trim().slice(0, 120) || 'no note'}). Lift the hold or steer it from the board.` }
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
  if (move === 'done') await writeTicketEdges(db, ticket)
  // The terminal receipt is an event: a child's done or failed moves its parent's quest on (continuation.ts).
  if (move === 'done' || move === 'failed') await continueAfterReceipt(db, ticket)
  // A failed or held ticket is work that stopped, so it files its row here, where the stop is seen (2026-12-02,
  // docs/WORK_STOPS_WITHOUT_A_DECISION.md holes 2 and 4).
  if (move === 'failed') await fileStall(db, 'failed', { ids: [t.id], lanes: [t.lane], note: ticket.result ?? undefined }, now)
  else if (ticket.state === 'held') await fileStall(db, 'held', { ids: [t.id], lanes: [t.lane], note: ticket.result ?? undefined }, now)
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
  if (!dry) return { lane, dry, moved: 0 }
  await returnLapsed(db, now)
  const out = await dryLanes(db, now)
  const ready = await db.workTicket.findMany({ where: { lane, state: 'ready' }, select: { id: true, lanes: true } })
  let moved = 0
  for (const t of ready) {
    const after = t.lanes.slice(t.lanes.indexOf(lane) + 1).filter(l => isLane(l) && !out.has(l) && l !== FREEBB_LANE)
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
    const lit = !out.has(lane)
    return {
      lane, lit,
      deck: counts.find(c => c.lane === lane && c.state === 'ready')?._count._all ?? 0,
      held: counts.find(c => c.lane === lane && c.state === 'claimed')?._count._all ?? 0,
      lastClaimAt: lastClaimAt ? lastClaimAt.toISOString() : null,
      claims24h: recent.find(t => t.lane === lane)?._count._all ?? 0,
      // The lane row's last write (a heartbeat or a lamp change) and its note: how the watchdog sees a silent worker.
      beatAt: beat?.note != null ? beat.updatedAt.toISOString() : null,
      beatNote: beat?.note ?? null,
      // An interactive lane is worked only while a session is open; it is never counted as an unattended worker.
      mode: isInteractiveLane(lane) ? 'interactive' as const : 'unattended' as const,
      maxWorkers: LANE_WORKERS,
      status: laneStatus(lit, lastClaimAt, now),
    }
  })
}
