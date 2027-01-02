import { alreadyTold } from './ticket'
import { answeredLine, unanswered } from './notes'
import { unmergedRefusal } from './merged-gate'
import { linkBlockers, type HoldCause } from './waits-on'
import type { Prisma } from '@prisma/client'
import { CALRUNIAN_LANE, CHATGPT_LANE, isLane, LANES } from './lanes'
import { EXECUTION_LANE } from './execution-fence'
import { wakeClaudeAfter } from './claude-wake'
import { advanceQuest, breakdownTicket, classifyBounce } from './bounce'
import { conceptGate, IMAGE_LANES, isImageLane, needsImage, NEEDS_IMAGE, obligationOf, releaseDependents, splitForConcept } from './concept-art'
import { continueAfterReceipt } from './continuation'
import { vestOnCompletion, ticketEvent } from '@/lib/board/vesting'
import { invalidLaneBoundary, notFoundBoundary, recoveryRecord, stoppedByLimit, ticketBoundary, withRecovery,
  type BoundaryCause, type RecoveryRecord, type TicketBoundary } from './recovery'
import { contractOf, lanesForContract } from './contract'
import { bareTicket, dryLanes, evidenceOf, NO_ELIGIBLE_LANE, qualificationRefusal, qualificationSnapshot, verdictOn, type Db, type Obligation } from './queue-shared'
import { writeEdges, writeTicketEdges } from '@/lib/board/edges-write'
import { readQualification, receiptKey, settleQualification } from '../../../scripts/box/capability-routing.mjs'

type BoundaryFailure = { ok: false; status: number; error: string; cause: BoundaryCause; boundary: TicketBoundary }
const refuse = (status: number, boundary: TicketBoundary, error = boundary.reason): BoundaryFailure =>
  ({ ok: false, status, error, cause: boundary.cause, boundary })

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
  const unproven = await qualificationRefusal(db, t, t.lane, now)
  if (unproven) return refuse(409, ticketBoundary(t, { now, dry, targetLane: t.lane }), unproven)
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
  const unmerged = await unmergedRefusal(result)
  if (unmerged) return { ok: false as const, status: 409, error: unmerged }
  // The owner may close over an open note. Anyone else answers it first (notes.ts).
  if (by !== 'owner') {
    const waiting = await unanswered(db, id, now)
    if (waiting) return { ok: false as const, status: 409, error: waiting }
  }
  const pr = result.match(/https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/)
  result = [result, await answeredLine(db, id, now)].filter(Boolean).join('\n')
  const basis = { ...((t.basis ?? {}) as object), closed: { by, at: now.toISOString(), from: t.state },
    ...(pr ? { draft: { url: pr[0], label: `${pr[2]} #${pr[3]}` } } : {}) }
  const ticket = await db.workTicket.update({ where: { id }, data: {
    state: 'done', result, doneAt: now, leaseUntil: null, basis: basis as Prisma.InputJsonValue } })
  await writeTicketEdges(db, ticket)
  await vestOnCompletion(db, ticketEvent(ticket.id), now)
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
  const unproven = await qualificationRefusal(db, t, t.lane, now)
  if (unproven) return { ok: false as const, status: 409, error: unproven }
  const basis = (t.basis ?? {}) as Record<string, unknown>
  const attempts = Array.isArray(basis.attempts) ? (basis.attempts as unknown[]) : []
  // attemptsBefore lets the loop reconcile a lapsed claim whose fence this reset moved (loop.ts authorizedResetAfter).
  const past = [...attempts, { at: now.toISOString(), by, aar, failed: t.result ?? null, attemptsBefore: t.attempts }]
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
export async function steerTicket(db: Db, id: string, to: string, by: string, now = new Date(), cause: HoldCause | null = null) {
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
  if (to === 'hold' && cause && alreadyTold(t.basis, cause.nodes))
    return refuse(409, ticketBoundary(t, { now, dry }), 'He has already answered what this would wait on, and his answer is on the ticket. Claim it and carry the answer out.')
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
  const unproven = to === 'hold' ? null : await qualificationRefusal(db, t, to, now)
  if (unproven) return refuse(409, ticketBoundary(t, { now, dry, targetLane: to }), unproven)
  const steered = { ...((t.basis ?? {}) as object), steered: { to, by, at: now.toISOString(), from: t.lane, fromState: t.state },
    ...(isImageLane(to) && needsImage(t.title, t.brief, t.basis) ? { needs: [NEEDS_IMAGE] } : {}) }
  // Lifting an auto-held ticket into a lane is the authorized recovery the hold told the caller to use. Reset the retry
  // count only on this move, and keep the prior hold, attempts and fence in basis.recoveries so nothing is silent.
  const recovery = to !== 'hold' && stoppedByLimit(t) ? recoveryRecord(t, 'steer', by, now, to) : null
  const moved = recovery ? withRecovery(steered, recovery) : steered
  const basis = to === 'hold' && cause
    ? { ...(moved as object), waits: { ...(cause.nodes.length ? { on: cause.nodes } : {}), ...(cause.reason ? { holdReason: cause.reason } : {}), by, at: now.toISOString() } } : moved
  // Calrunian receives work only when named alone (routeLane's solo rule), so a steer to it makes it the only lane.
  const data: Prisma.WorkTicketUpdateInput = to === 'hold'
    ? { state: 'held', claimedBy: null, leaseUntil: null, ...(cause && t.result === NO_ELIGIBLE_LANE ? { result: null } : {}), basis: basis as Prisma.InputJsonValue }
    : { state: 'ready', lane: to, lanes: to === CALRUNIAN_LANE || to === CHATGPT_LANE ? [to] : [to, ...t.lanes.filter(l => l !== to)], claimedBy: null, leaseUntil: null,
        basis: basis as Prisma.InputJsonValue, ...(recovery ? { attempts: 0, result: null } : t.result === NO_ELIGIBLE_LANE ? { result: null } : {}) }
  const ticket = await db.workTicket.update({ where: { id }, data })
  if (to === 'hold' && cause) await linkBlockers(db, id, cause.nodes)
  wakeClaudeAfter(db, ticket, `steered to ${to}`)
  return { ok: true as const, ticket, recovery, boundary: ticketBoundary(ticket, { now, dry }) }
}

/** Tickets returned in one pass, so a lamp that relights over a long pile does not wake a crowd of workers at once. */
export const UNLIT_PER_PASS = 10
/**
 * Return the tickets that pushTicket held because every lamp in their order was out, once one of those lamps is lit
 * (ticket cmyagoc5v0aif2jy8r8zzxcir: 39 of them sat held for two weeks after the lamp came back on). Each goes through
 * steerTicket, so every other gate still speaks. One that was since pointed at a ticket or a question waits for that, and
 * only loses the old line.
 */
export async function returnUnlit(db: Db, now = new Date()): Promise<number> {
  const resting = await db.workTicket.findMany({ where: { state: 'held', lane: { not: EXECUTION_LANE }, result: NO_ELIGIBLE_LANE },
    orderBy: { createdAt: 'asc' }, take: 100, select: { id: true, lanes: true, basis: true, brief: true } })
  if (!resting.length) return 0
  const has = (t: { basis: unknown }, k: string) => !!(t.basis as Record<string, unknown> | null)?.[k]
  const pointed = resting.filter(t => has(t, 'waits')).map(t => t.id)
  if (pointed.length) await db.workTicket.updateMany({ where: { id: { in: pointed }, state: 'held', result: NO_ELIGIBLE_LANE }, data: { result: null } })
  const dry = await dryLanes(db, now)
  let back = 0
  for (const t of resting) {
    if (back >= UNLIT_PER_PASS) break
    if (has(t, 'waits') || has(t, 'hold')) continue
    const lane = lanesForContract(t.lanes, contractOf(t.basis, t.brief)).find(l => isLane(l) && !dry.has(l))
    if (lane && (await steerTicket(db, t.id, lane, 'lamp-lit', now)).ok) back++
  }
  return back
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

type LoopRow = { id: string; sessionId: string; claimId: string; ticketId: string; evidence: unknown; createdAt: Date }
export type QualificationReturn = { ticket: string; origin: string; state: string; reasons: string[]; written: boolean }
/**
 * Carry each finished qualification back to the ticket that asked for it. The run is read from a receipt written under a
 * live claim and fence, the yes from another chat's receipt, and both are checked again now. A pass or a fail is written
 * once to the origin's basis with the move the engine names next; an unverified run writes nothing and stays to be
 * reconciled. The origin's state, lane, claim, attempts and hold are never touched.
 */
export async function returnQualifications(db: Db, now = new Date(), env: Record<string, string | undefined> = process.env): Promise<QualificationReturn[]> {
  const open = await db.workTicket.findMany({
    where: { sourceKey: { startsWith: 'qualify:' }, state: { in: ['claimed', 'done'] }, updatedAt: { gt: new Date(now.getTime() - 7 * 86_400_000) } },
    orderBy: { updatedAt: 'desc' }, take: 50 })
  const out: QualificationReturn[] = []
  for (const t of open) {
    const rows = await db.workLoopReceipt.findMany({ where: { ticketId: t.id, kind: 'move' }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 20 }) as LoopRow[]
    const run = rows.find(r => evidenceOf(r, 'qualification'))
    if (!run) continue
    const say = (origin: string, state: string, reasons: string[], written = false) => { out.push({ ticket: t.id, origin, state, reasons, written }) }
    let origin = ''
    try {
      const o = readQualification('Obligation', obligationOf(t.basis, t.brief)) as Obligation
      origin = bareTicket(o.origin.ticket_ref)
      const receipt = readQualification('ExecutionReceipt', evidenceOf(run, 'qualification')) as { route_id: string }
      const receipt_key = receiptKey(receipt) as string
      const claim = await db.workLoopClaim.findUnique({ where: { id: run.claimId } })
      const newest = await db.workLoopClaim.findFirst({ where: { ticketId: t.id }, orderBy: { fencingToken: 'desc' } })
      const begin = await db.workLoopReceipt.findFirst({ where: { claimId: run.claimId, kind: 'begin' } })
      if (!claim || !begin) { say(origin, 'unverified', ['no-claim-behind-the-run']); continue }
      const { key, snapshot, gaps } = await qualificationSnapshot(db, o, { now, asOf: claim.claimedAt, env })
      const route = snapshot.routes.find(r => r.lane === claim.lane)
      if (!route) { say(origin, 'unverified', gaps); continue }
      const verdict = await verdictOn(db, run, receipt_key)
      if (!verdict) { say(origin, 'unverified', ['awaiting-independent-verdict']); continue }
      const until = claim.endedAt ?? claim.leaseUntil
      const start = { request_key: key, route_id: route.route_id, instrument_id: route.instrument_id, principal: route.principal, grant_ref: route.grant_ref, kind: route.kind,
        started_at: claim.claimedAt.toISOString(), start_receipt_ref: `loop-receipt:${begin.id}`, claim_id: claim.id, fencing_token: claim.fencingToken }
      const verification = { request_key: key, receipt_key, verifier: verdict.by, evidence_readback_ref: verdict.ref, authority_readback_ref: `loop-receipt:${verdict.id}`,
        checked_at: verdict.at.toISOString(), expires_at: new Date(verdict.at.getTime() + 86_400_000).toISOString(), evidence_verified: true, grant_not_revoked: true,
        // The run was written while its claim was live, and nobody has claimed the ticket since.
        start_fence_or_job_verified: claim.ticketId === t.id && newest?.id === claim.id && run.createdAt >= claim.claimedAt && run.createdAt <= until,
        persisted_receipt_ref: `loop-receipt:${run.id}`, origin_link_ref: `ticket:${t.id}`, verified_origin: o.origin }
      const settled = settleQualification({ obligation: o, snapshot, route, start, receipt, verification, at: now.toISOString() }) as
        { state: string; reasons: string[]; continuation: string; persisted_receipt_ref: string | null }
      if (settled.state === 'unverified') { say(origin, settled.state, settled.reasons); continue }
      const home = await db.workTicket.findUniqueOrThrow({ where: { id: origin } })
      const basis = (home.basis ?? {}) as Record<string, unknown>
      const past = Array.isArray(basis.qualificationReturns) ? basis.qualificationReturns as { receipt_key?: string }[] : []
      if (past.some(p => p.receipt_key === receipt_key)) { say(origin, settled.state, settled.reasons); continue }
      const { readLedgerWitnesses } = await import('@/lib/board/move-log')
      const { nextMove } = await import('@/lib/board/move-rules')
      const frame = o.origin.native_offer_ref.split('#')[1]
      const next = nextMove((await readLedgerWitnesses(db as never, origin)).map(w => w.record), frame)
      const entry = { request_key: key, receipt_key, from: `ticket:${t.id}`, state: settled.state, reasons: settled.reasons, continuation: settled.continuation,
        receipt: settled.persisted_receipt_ref, at: now.toISOString(), nextMove: { frame, next: next.next } }
      // Written against the row that was read: two passes at once, or a claim in between, leave one return.
      const saved = await db.workTicket.updateMany({ where: { id: origin, updatedAt: home.updatedAt },
        data: { basis: { ...basis, qualificationReturns: [...past, entry] } as Prisma.InputJsonValue } })
      if (saved.count) await writeEdges(db, [{ from: `ticket:${t.id}`, to: `ticket:${origin}`, kind: 'cites' }], 'qualification')
      say(origin, settled.state, settled.reasons, saved.count === 1)
    } catch (e) { say(origin, 'unverified', [(e as Error).message]) }
  }
  return out
}
