import { withUiBible } from './interface-work'
import type { Prisma } from '@prisma/client'
import { CAP_LIVE_MS, LANES, firstLitLane, kindBars, laneCeiling, leaseMs, routeLane, ticketKind } from './lanes'
import type { TicketDraft } from './ticket'
import { writeTicketEdges } from '@/lib/board/edges-write'
import { CONTRACT_LANES, contractOf, laneTakes, lanesForContract } from './contract'
import { fileStall } from './stall'
import { EXECUTION_LANE, quarantineExpiredExecutions } from './execution-fence'
import { wakeClaudeAfter } from './claude-wake'
import { AUDIO_LANES, IMAGE_LANES, isAudioLane, isImageLane, needsAudio, needsImage, needsOf, NEEDS_AUDIO, NEEDS_IMAGE, NEEDS_LOCAL_PG, needsLocalPg, NO_AUDIO_LANE } from './concept-art'
import { AUTO_HELD, idleClaims, MAX_ATTEMPTS } from './recovery'
import { dryLanes, laneDepth, NO_ELIGIBLE_LANE, qualificationFit, type ClaimedTicket, type Db } from './queue-shared'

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
  // A ticket that needs a disposable database goes only to a lane proven for it now, else rests held naming what is unmet.
  // Its key is its content, so the same obligation filed twice is one ticket.
  const fit = await qualificationFit(db, t, { named: t.explicitLanes ? t.lanes : undefined })
  if (fit) {
    t = { ...t, ...(fit.key ? { sourceKey: `qualify:${fit.key}` } : {}), ...(fit.lane ? { lanes: [fit.lane] as typeof t.lanes, explicitLanes: true } : { state: 'held' as const }),
      basis: { ...t.basis, needs: [...new Set([...needsOf(t.basis), NEEDS_LOCAL_PG])], ...(fit.obligation ? { qualification: fit.obligation } : {}) } as never }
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
    data: { sourceKey: t.sourceKey, title: t.title, brief: withUiBible(t.title, t.brief), basis: t.basis as object, lanes: t.lanes, lane: resting,
      ...(noAudio ? { state: 'held', result: NO_AUDIO_LANE } : fit && !fit.lane ? { state: 'held', result: fit.reason } : admitted ? (t.state === 'held' ? { state: 'held' } : {}) : { state: 'held', result: NO_ELIGIBLE_LANE }) },
  })
  await writeTicketEdges(db, ticket)
  wakeClaudeAfter(db, ticket, `filed: ${t.sourceKey}`)
  return { ticket, created: true, admission: admitted ? null : 'held-no-eligible-lane' as const }
}

/**
 * Lapsed leases go back to ready, so a worker that died mid-ticket never strands it. A ticket whose lease has lapsed
 * MAX_ATTEMPTS times in a row with no move logged is held instead, with a result naming why (2026-11-18: the hourly pickup claimed the same twenty
 * tickets every two hours because nothing closed them; a lapse is the proof nobody did). A held ticket waits for an
 * unhold or a steer from the board; it is not announced again.
 */
export async function returnLapsed(db: Db, now = new Date()): Promise<number> {
  await quarantineExpiredExecutions(db, now)
  // Verified qualification results go back to the tickets that asked, on the pass every lane already makes. Never inside a
  // claim's own transaction, where a failed write would undo the claim.
  if ('$transaction' in db) {
    const { returnQualifications, returnUnlit } = await import('./queue-recover')
    await returnQualifications(db, now).catch(e => console.error('qualification return', e))
    // A lamp also relights by itself when its dry window ends, with no call to say so, so each pass looks.
    await returnUnlit(db, now).catch(e => console.error('unlit return', e))
  }
  // A ticket whose recent claims logged a move is being worked, however many claims it has had (recovery.ts idleClaims).
  const past = await db.workTicket.findMany({
    where: { lane: { not: EXECUTION_LANE }, state: { in: ['claimed', 'ready'] }, attempts: { gte: MAX_ATTEMPTS }, OR: [{ basis: { path: ['moveLogged', 'attempt'], gte: 1 } }, { basis: { path: ['crashes', '0'], gte: 1 } }] },
    select: { id: true, attempts: true, basis: true } })
  const worked = past.filter(t => idleClaims(t) < MAX_ATTEMPTS).map(t => t.id)
  const idle = { attempts: { gte: MAX_ATTEMPTS }, ...(worked.length ? { id: { notIn: worked } } : {}) }
  const lapsed = { lane: { not: EXECUTION_LANE }, state: 'claimed', leaseUntil: { lt: now } }
  const stalled = await db.workTicket.updateMany({
    where: { ...lapsed, ...idle },
    data: { state: 'held', claimedBy: null, leaseUntil: null,
      result: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} times in a row with no move logged, and never closed. Lift the hold or steer it from the board.` },
  })
  // A READY ticket already past the limit (released before the circuit breaker existed, found 2026-11-21: twenty
  // tickets at 90 to 106 claims sat at the head of the oldest-first deck, so every worker took one and ended with
  // nothing, and the 16 newer tickets never reached a lane) is held too, so it stops heading the deck.
  const stale = await db.workTicket.updateMany({
    where: { lane: { not: EXECUTION_LANE }, state: 'ready', ...idle },
    data: { state: 'held', claimedBy: null, leaseUntil: null,
      result: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} or more times in a row with no move logged, and never closed. Lift the hold or steer it from the board.` },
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
      note: `${AUTO_HELD}: claimed ${MAX_ATTEMPTS} times in a row with no move logged` }, now)
  }
  return r.count + held
}

/** The claims that count against a lane's limit. */
const liveWhere = (lane: string, now: Date) => ({ lane, state: 'claimed', leaseUntil: { gte: now },
  updatedAt: { gte: new Date(now.getTime() - CAP_LIVE_MS) } })

/** Who holds each of them. */
export async function liveClaims(db: Db, lane: string, now = new Date()): Promise<string[]> {
  const rows = await db.workTicket.findMany({ where: liveWhere(lane, now), select: { claimedBy: true } })
  return rows.map(r => r.claimedBy ?? 'unknown')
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
  const proven = await restUnqualified(db, lane, now)
  // A lane holds at most its ceiling of live claims; the settle pass claims only to close, so it is not counted out.
  if (by !== 'settle') {
    const live = await db.workTicket.count({ where: liveWhere(lane, now) })
    if (live >= laneCeiling(lane)) return null
  }
  const until = new Date(now.getTime() + leaseMs(lane))
  // With an id, only that ticket may be taken (still ready, still in this lane); otherwise the lane's oldest.
  const rows = await db.$queryRaw<ClaimedTicket[]>`
    UPDATE "work_tickets" SET "state" = 'claimed', "claimed_by" = ${by}, "lease_until" = ${until},
      "attempts" = "attempts" + 1, "updated_at" = ${now},
      -- The first claim after a reset drops the old move mark: its number belongs to the count that was reset.
      "basis" = CASE WHEN "attempts" = 0 AND jsonb_typeof("basis") = 'object' THEN "basis" - 'moveLogged' - 'crashes' ELSE "basis" END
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
        -- A database check starts only in a lane proven for it at this claim (restUnqualified).
        AND (NOT COALESCE(jsonb_exists("basis"->'needs', ${NEEDS_LOCAL_PG}), false) OR "id" = ANY(${proven}::text[]))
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

/**
 * Before a lane claims, ask again whether it is still proven for each database check resting in it. One that has lost its
 * proof (expired, revoked, unverified) goes held with the reason, so it is never claimed on an old receipt. Answers the ids
 * this lane may take.
 */
export async function restUnqualified(db: Db, lane: string, now = new Date()): Promise<string[]> {
  const ready = await db.workTicket.findMany({
    where: { lane, state: 'ready', OR: [{ basis: { path: ['needs'], array_contains: [NEEDS_LOCAL_PG] } }, { brief: { contains: '```qualification' } }] },
    select: { id: true, brief: true, basis: true }, take: 200 })
  const proven: string[] = []
  for (const t of ready.filter(x => needsLocalPg(x.basis, x.brief ?? ''))) {
    const fit = await qualificationFit(db, t, { now })
    if (fit?.offers.includes(lane)) { proven.push(t.id); continue }
    const reason = fit?.lane ? `needs-local-postgres-build: ${lane} is no longer proven for this check; ${fit.offers.join(' or ')} is. Steer it there.` : fit?.reason
    await db.workTicket.updateMany({ where: { id: t.id, lane, state: 'ready' }, data: { state: 'held', result: reason } })
  }
  return proven
}
