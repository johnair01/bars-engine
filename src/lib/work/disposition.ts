/**
 * @file What a worker's `release` must do (Wendell, 2026-12-12: "find a way for those bounces to be steers or
 * breakdowns into smaller parts they can actually work using the basic moves and the campaign and quest model").
 * @description A plain release put the ticket back on the deck unchanged, so the next hourly worker met the same wall:
 * cmxk0ayai (robe shapes) was released twice, cmxk1a0p8 (felled pine picture) three times, cmxkb6ihx (gate keeper
 * tunic) "too big", cmxk5iadu (village hair) blocked on a pull request; each was finally solved by a long thread. A
 * release now takes one of three forms, each of which changes the ticket so the next reader meets something different:
 *   - steer: the ticket goes to another lit lane, with a reason (`steer: "chatgpt"`, `result: "needs an image model"`);
 *   - split: the ticket becomes 2 to 6 child tickets, each sized for one hourly run, each tagged with its basic move
 *     (Wake Up, Open Up, Clean Up, Grow Up, Show Up) and its parent quest, each with a `done` line a check can test;
 *   - hold: the ticket rests with a named blocker (`hold: true`, `result: "<what is missing and who has it>"`), with
 *     `waitsOn` naming the node it waits on, or `holdReason` when it waits on nothing (waits-on.ts).
 * A plain release is still taken when the lane's lamp is out (usage ran out: the worker did nothing wrong), and the
 * circuit breaker in queue.ts (MAX_ATTEMPTS) still catches loops. Every disposition is kept in `basis.releases`, so a
 * ticket's bounce history is readable and the worker health check can count bounces by kind.
 */
import type { Prisma, PrismaClient } from '@prisma/client'
import { cleanLanes, isLane, LANES } from './lanes'
import { cleanContract, type TicketContract } from './contract'
import { dryLanes, moveTicket, pushTicket, steerTicket } from './queue'
import { EXECUTION_LANE } from './execution-fence'
import { holdCause, linkBlockers, resolveWaits, HOLD_REASONS } from './waits-on'

type Db = PrismaClient | Prisma.TransactionClient

/** The game loop's five moves, in order (CLAUDE.md "Wake Up / Open Up / Clean Up / Grow Up / Show Up"). */
export const BASIC_MOVES = ['wake up', 'open up', 'clean up', 'grow up', 'show up'] as const
export type BasicMove = (typeof BASIC_MOVES)[number]

/** `Wake Up`, `wake-up`, `wake_up` and `wake` all read as `wake up`; anything else is not a move. */
export function normalizeMove(v: unknown): BasicMove | null {
  if (typeof v !== 'string') return null
  const s = v.trim().toLowerCase().replace(/[-_]+/g, ' ').replace(/\s+/g, ' ')
  return BASIC_MOVES.find(m => m === s || m.split(' ')[0] === s) ?? null
}

export const MIN_REASON = 12
export const MIN_CHILDREN = 2
export const MAX_CHILDREN = 6

export interface ChildDraft { title: string; brief: string; move: BasicMove; lane: string | null; contract: TicketContract }
export type Disposition =
  | { kind: 'steer'; to: string; reason: string }
  | { kind: 'split'; children: ChildDraft[]; quest: string | null; reason: string }
  | { kind: 'hold'; blocker: string }
  | { kind: 'plain'; result: string | null }

export const NEEDS_DISPOSITION =
  'release must do one of three things: steer the ticket to another lane (`steer` a lane + `result` the reason), split it into 2 to 6 '
  + 'child tickets sized for one hourly run (`split`: [{title, brief, move: Wake Up|Open Up|Clean Up|Grow Up|Show Up, done}] + `result` why), '
  + 'or hold it with a named blocker (`hold: true` + `result` naming what is missing and who has it, plus `waitsOn` a node '
  + 'such as record:<id> or ticket:<id>, or `holdReason` when it waits on nothing). A plain release is taken only while the lane\'s lamp is out.'

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Read a release body into one disposition, or the one error that says what to fix. Plain means none was given. */
export function parseRelease(b: Record<string, unknown>): Disposition | { error: string } {
  const result = str(b.result, 2000)
  const forms = [b.steer !== undefined && b.steer !== null && b.steer !== '', Array.isArray(b.split), b.hold === true].filter(Boolean).length
  if (forms > 1) return { error: 'release takes one of steer, split or hold, not several' }
  if (b.steer !== undefined && b.steer !== null && b.steer !== '') {
    const to = str(b.steer, 40)
    if (!isLane(to)) return { error: `steer must be one of ${LANES.join(', ')}` }
    if (result.length < MIN_REASON) return { error: 'a steer needs result: the reason, in a sentence (what the next lane has that this one lacks)' }
    return { kind: 'steer', to, reason: result }
  }
  if (Array.isArray(b.split)) {
    if (result.length < MIN_REASON) return { error: 'a split needs result: why this ticket is too big for one run' }
    if (b.split.length < MIN_CHILDREN || b.split.length > MAX_CHILDREN) return { error: `a split makes ${MIN_CHILDREN} to ${MAX_CHILDREN} children; this one made ${b.split.length}` }
    const children: ChildDraft[] = []
    for (const [i, raw] of b.split.entries()) {
      const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
      const title = str(c.title, 120), brief = str(c.brief, 4000)
      const move = normalizeMove(c.move)
      const contract = cleanContract({ ...(c.contract && typeof c.contract === 'object' ? c.contract : {}), ...(c.done ? { done: c.done } : {}) })
      if (!title) return { error: `split child ${i + 1} needs a title` }
      if (brief.length < 40) return { error: `split child ${i + 1} needs a brief a worker can start from (at least a sentence or two)` }
      if (!move) return { error: `split child ${i + 1} needs move: one of Wake Up, Open Up, Clean Up, Grow Up, Show Up` }
      if (!contract.done) return { error: `split child ${i + 1} needs done: one sentence a check can test` }
      const lane = str(c.lane, 40)
      if (lane && !isLane(lane)) return { error: `split child ${i + 1} lane must be one of ${LANES.join(', ')}` }
      children.push({ title, brief, move, lane: lane || null, contract })
    }
    return { kind: 'split', children, quest: str(b.quest, 160) || null, reason: result }
  }
  if (b.hold === true) {
    if (result.length < MIN_REASON) return { error: 'a hold needs result: the named blocker (what is missing, and who or what has it)' }
    return { kind: 'hold', blocker: result }
  }
  return { kind: 'plain', result: result || null }
}

const logRelease = (basis: unknown, entry: Record<string, unknown>) => {
  const b = (basis ?? {}) as { releases?: unknown[] }
  return { ...b, releases: [...(Array.isArray(b.releases) ? b.releases : []), entry].slice(-10) } as Prisma.InputJsonValue
}

/**
 * A worker's `release`, with its disposition. Only the lane holding the claim may release (council may release any).
 * Returns the same shape as moveTicket, plus `children` for a split.
 */
export async function releaseTicket(db: Db, id: string, lane: string | null, body: Record<string, unknown>, now = new Date()) {
  const d = parseRelease(body)
  if ('error' in d) return { ok: false as const, status: 400, error: d.error }
  const t = await db.workTicket.findUnique({ where: { id } })
  if (!t || t.lane === EXECUTION_LANE) return { ok: false as const, status: 404, error: 'No such ticket' }
  if (lane && t.lane !== lane) return { ok: false as const, status: 403, error: `This ticket is in the ${t.lane} lane` }
  if (t.state !== 'claimed') return { ok: false as const, status: 409, error: `The ticket is ${t.state}, not claimed` }
  const by = t.claimedBy ?? 'worker'
  const at = now.toISOString()

  const waits = d.kind === 'hold' ? { nodes: [] as string[] } : await resolveWaits(db, id, body.waitsOn)
  if ('error' in waits) return { ok: false as const, status: 400, error: waits.error }

  if (d.kind === 'plain') {
    // The lamp is out: the worker ran out of usage and did nothing wrong, so the ticket goes back as it was.
    if (!(await dryLanes(db, now)).has(t.lane)) return { ok: false as const, status: 400, error: NEEDS_DISPOSITION }
    const r = await moveTicket(db, id, lane, 'release', d.result, now)
    if (r.ok) await linkBlockers(db, id, waits.nodes)
    return r
  }
  if (d.kind === 'hold') {
    const cause = await holdCause(db, id, body)
    if ('error' in cause) return { ok: false as const, status: 400, error: cause.error }
    const r = await moveTicket(db, id, lane, 'release', d.blocker, now, null, true)
    if (r.ok) {
      await linkBlockers(db, id, cause.nodes)
      await db.workTicket.update({ where: { id }, data: { basis: logRelease(r.ticket.basis,
        { kind: 'hold', reason: d.blocker, ...(cause.nodes.length ? { waitsOn: cause.nodes } : {}), ...(cause.reason ? { holdReason: cause.reason } : {}), by, at }) } })
    }
    return r
  }
  if (d.kind === 'steer') {
    if (d.to === t.lane) return { ok: false as const, status: 400, error: `steer to a different lane: this ticket is already in ${t.lane}` }
    // A steer into a lane whose lamp is out is refused before the claim is touched: it must not become a silent plain release.
    if ((await dryLanes(db, now)).has(d.to)) return { ok: false as const, status: 409, error: `The ${d.to} lane's lamp is out, so the ticket would wait there with nothing said. Steer it to a lit lane, or hold it with the blocker named.` }
    // steerTicket takes a ready ticket, so the claim lifts first. A steer is a new situation, so the attempt count starts
    // over (else returnLapsed would auto-hold a ticket at MAX_ATTEMPTS).
    await db.workTicket.update({ where: { id }, data: { state: 'ready', claimedBy: null, leaseUntil: null, attempts: 0, result: d.reason } })
    const s = await steerTicket(db, id, d.to, `worker:${by}`, now)
    if (!s.ok) return s
    await linkBlockers(db, id, waits.nodes)
    const ticket = await db.workTicket.update({ where: { id }, data: { result: `steered to ${d.to}: ${d.reason}`.slice(0, 2000),
      basis: logRelease(s.ticket.basis, { kind: 'steer', to: d.to, reason: d.reason, from: t.lane, by, at }) } })
    return { ok: true as const, ticket }
  }

  // split: children first (idempotent by source key), then the parent closes as split.
  const basis = (t.basis ?? {}) as { rows?: string[]; contract?: TicketContract }
  const quest = d.quest ?? t.title
  const ids: string[] = []
  for (const [i, c] of d.children.entries()) {
    const lanes = c.lane ? cleanLanes([c.lane]) : cleanLanes(t.lanes)
    const made = await pushTicket(db, {
      sourceKey: `split:${t.id}:${i + 1}`,
      title: c.title,
      brief: `${c.brief}\n\nPart ${i + 1} of ${d.children.length} of "${t.title}" (${t.id}), move: ${c.move}. Parent quest: ${quest}.\ndone: ${c.contract.done}`,
      basis: { rows: basis.rows ?? [], answer: '', label: `${c.move} of ${t.title}`.slice(0, 120), steer: '', savedAt: at,
        contract: { ...(basis.contract ?? {}), ...c.contract }, parent: t.id, move: c.move, quest, part: i + 1, of: d.children.length },
      lanes,
      explicitLanes: !!c.lane,
    })
    ids.push(made.ticket.id)
  }
  const ticket = await db.workTicket.update({ where: { id }, data: { state: 'done', claimedBy: null, leaseUntil: null, doneAt: now,
    result: `split into ${ids.length} tickets (${ids.join(', ')}): ${d.reason}`.slice(0, 2000),
    basis: { ...(logRelease(t.basis, { kind: 'split', children: ids, reason: d.reason, by, at }) as object), split: { children: ids, quest, by, at } } as Prisma.InputJsonValue } })
  return { ok: true as const, ticket, children: ids }
}
