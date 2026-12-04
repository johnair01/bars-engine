import 'server-only'
import type { PrismaClient } from '@prisma/client'
import { dryLanes, beatLane, returnLapsed, unholdTicket, pushTicket, steerTicket } from './queue'
import { LANE_WORKERS, FREEBB_LANE, isLane } from './lanes'
import { EXECUTION_LANE } from './execution-fence'
import { openWakeWindow, wakePickup } from './wake'
import { fileStall } from './stall'
import { ROAD_STRANDS, nextStage, stageDraft } from './stage-road'
import { readText } from '@/lib/board/content-store'

/**
 * The orchestrator's tick (Wendell, 2026-11-19). It reads the Claude lane (ready tickets, live claims, the cooldown) and
 * says how many workers it wants, on the `tick` beat shown in GET /api/work/lanes. It does not start workers: the hourly
 * :07 scheduled task "Council worker (hourly :07)" does. The routine API refused every start call from here with 403
 * "this project is paused" on 2026-11-21 (anthropics/claude-code#102874), so the fire call was removed.
 */
export const TICK_LANE = 'claude'
export const TICK_MAX_FIRES = 4
export const TICK_COOLDOWN_MS = 15 * 60 * 1000
export const TICK_LOCK_LANE = 'tick:claude'
/** A ready Claude ticket that has waited this long means the save wake missed it (2026-11-24, st-answers-wake-3). */
export const TICK_WAKE_AFTER_MS = 20 * 60 * 1000
/** After a backstop wake the tick stays quiet this long, so a box curl every hour cannot fire a session every hour. */
export const TICK_WAKE_QUIET_MS = 60 * 60 * 1000
export const TICK_WAKE_LANE = 'tick:wake'

/** Pure: should the tick fire the save wake? True when the oldest ready ticket has waited past the limit. */
export function shouldWake(i: { oldestReadyAt: Date | null; now: Date; dry: boolean; afterMs?: number }): boolean {
  if (i.dry || !i.oldestReadyAt) return false
  return i.now.getTime() - i.oldestReadyAt.getTime() > (i.afterMs ?? TICK_WAKE_AFTER_MS)
}

/** Pure: how many workers to start now. */
export function decideFires(i: { ready: number; live: number; dry: boolean; cooldownOpen: boolean; max?: number }): number {
  if (i.dry || i.cooldownOpen) return 0
  const slots = Math.max(0, LANE_WORKERS - i.live)
  return Math.max(0, Math.min(i.ready, slots, i.max ?? TICK_MAX_FIRES))
}

/**
 * Self-started looks (Wendell, 2026-11-24, board row looks-self-start-1, answer A). A thread that finishes the work his yes
 * started files the strand's following look as a held ticket titled "Next look: <step>", with sourceKey
 * `next-look:<strand>:<n>`. When the Claude lane is idle the tick lifts one. It never writes a brief.
 */
export const NEXT_LOOK_PREFIX = 'Next look:'
export const NEXT_LOOK_DAILY_CAP = 4
/**
 * Money cap (Wendell, 2026-11-25, board row sr-daily-cap-1: "It should be more more than $10 a day, and honestly that's a
 * bit much. Let's start at $5"; store position self-start-daily-cap-5usd). A ticket's cost is `basis.costUsd`, else the
 * estimate below, so the old four-a-day count and the $5 cap agree until a ticket says what it costs.
 */
export const SELF_START_DAILY_CAP_USD = 5
export const NEXT_LOOK_COST_USD = 1.25

export function strandOf(sourceKey: string): string | null {
  const m = /^next-look:([^:]+):/.exec(sourceKey)
  return m ? m[1] : null
}

type HeldLook = { id?: string; sourceKey: string; title: string; createdAt: Date; basis?: unknown }
/** One goal-pass move, as the morning pass files it in the store record `goal-pass-<date>`. */
export type PassMove = { goal?: string; ref?: string }

function basisOf(t: { basis?: unknown }): { goal?: string; costUsd?: number } {
  return t.basis && typeof t.basis === 'object' ? (t.basis as { goal?: string; costUsd?: number }) : {}
}
export function costOf(t: { basis?: unknown }): number {
  const c = basisOf(t).costUsd
  return typeof c === 'number' && c >= 0 ? c : NEXT_LOOK_COST_USD
}

/** Pure: where a held look stands in today's pass. The first move naming its goal (or its ticket id in `ref`) wins; no pass or no match ranks last. */
export function passRank(t: { id?: string; basis?: unknown }, moves: PassMove[]): number {
  const goal = basisOf(t).goal
  const i = moves.findIndex(m => (goal && m.goal === goal) || (t.id && typeof m.ref === 'string' && m.ref.includes(t.id)))
  return i < 0 ? Number.MAX_SAFE_INTEGER : i
}

/** Pure: the held "Next look:" ticket to lift, or null. `open` holds the strands that already have a self-started look ready or claimed. Order: today's pass moves, then oldest first. */
export function pickNextLook<T extends HeldLook>(i: {
  held: T[]; open: Set<string>; unheldToday: number; idle: boolean; cap?: number
  moves?: PassMove[]; spentUsd?: number; capUsd?: number
}): T | null {
  if (!i.idle || i.unheldToday >= (i.cap ?? NEXT_LOOK_DAILY_CAP)) return null
  const moves = i.moves ?? []
  return [...i.held]
    .sort((a, b) => passRank(a, moves) - passRank(b, moves) || a.createdAt.getTime() - b.createdAt.getTime())
    .find(t => {
      const strand = strandOf(t.sourceKey)
      return t.title.startsWith(NEXT_LOOK_PREFIX) && strand !== null && !i.open.has(strand)
        && (i.spentUsd ?? 0) + costOf(t) <= (i.capUsd ?? SELF_START_DAILY_CAP_USD)
    }) ?? null
}

/** Today's pass moves from the store, by Pacific date (the pass fires 7:23 Pacific). No record, or one that does not parse, means no pass ran. */
async function todaysMoves(db: PrismaClient, now: Date): Promise<PassMove[]> {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now)
  try {
    const doc = await db.boardSave.findFirst({
      where: { board: 'council', collection: 'records', docId: `goal-pass-${date}` },
      orderBy: [{ receivedAt: 'desc' }, { id: 'desc' }], select: { data: true },
    })
    const body = (doc?.data as { body?: string } | null)?.body
    const moves = body ? (JSON.parse(body) as { moves?: unknown }).moves : null
    return Array.isArray(moves) ? (moves as PassMove[]) : []
  } catch { return [] }
}

async function unholdNextLook(db: PrismaClient, now: Date): Promise<string | null> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const where = { lane: TICK_LANE, title: { startsWith: NEXT_LOOK_PREFIX } }
  const [held, active, today, moves] = await Promise.all([
    db.workTicket.findMany({ where: { ...where, state: 'held', attempts: 0 }, orderBy: { createdAt: 'asc' }, take: 50 }),
    db.workTicket.findMany({ where: { ...where, state: { in: ['ready', 'claimed'] } }, select: { sourceKey: true } }),
    db.workTicket.findMany({ where: { ...where, state: { in: ['ready', 'claimed', 'done', 'failed'] }, updatedAt: { gt: since } }, select: { basis: true } }),
    todaysMoves(db, now),
  ])
  const open = new Set(active.map(t => strandOf(t.sourceKey)).filter((s): s is string => !!s))
  const spentUsd = today.reduce((n, t) => n + costOf(t), 0)
  const pick = pickNextLook({ held, open, unheldToday: today.length, idle: true, moves, spentUsd })
  if (!pick) return null
  const r = await unholdTicket(db, pick.id)
  return r.ok ? pick.title : null
}


/**
 * Self-ticket for an empty deck (Wendell, 2026-11-30: "How will you know when a failure has happened and when you open a
 * ticket to solve it"). An idle tick with nothing ready, nothing live and no held "Next look:" to lift is the failure:
 * on 2026-11-29/30 about a dozen hourly workers reported "deck empty" and nobody acted. The tick files one ready ticket
 * an empty hour, and none while an earlier one is still open, so the next worker restocks the deck instead of reporting it.
 */
export function deckEmptyDraft(now: Date) {
  const day = now.toISOString().slice(0, 13) // the UTC hour: the tick runs hourly, so one restock ticket per empty hour
  return {
    sourceKey: `deck-empty:${day}`,
    title: `Restock the empty Claude lane (${day}:00Z)`,
    brief: [
      `The tick found nothing ready, nothing live and no held "Next look:" ticket to lift at ${day}:00Z. The deck is empty and no one has restocked it.`,
      'In six-faces-council: read the live goals with python3 council/goal_pass.py cascade, then write up to four goal-tied looks for his game as',
      'a JSON list of {goal, strand, step, brief} (each goal said, picked or live; strands he has said yes to; each brief ends in a look row with a picture)',
      'and file them with python3 council/goal_pass.py hold <file>. Then steer them ready. Name in your close why the goal pass had not filed any.',
      'Do not file more than four, and stay under the $5 a day cap (position self-start-daily-cap-5usd).',
    ].join('\n'),
    basis: { rows: [], answer: 'tick', label: 'Deck empty', steer: '', savedAt: day },
    lanes: ['claude' as const],
  }
}

/**
 * The restock road (pass restock-road-ouroboros-2026-11-26, step 3). Reads the stage tickets again at filing time, files
 * one stage for the first yes-strand with nothing open, and stays under the $5 day cap counted over every self-started ticket.
 */
export async function fileStage(db: PrismaClient, now: Date): Promise<string | null> {
  const since = new Date(now.getTime() - 24 * 60 * 60 * 1000)
  const spent = await db.workTicket.findMany({
    where: { lane: TICK_LANE, state: { in: ['ready', 'claimed', 'done', 'failed'] }, updatedAt: { gt: since },
      OR: [{ title: { startsWith: NEXT_LOOK_PREFIX } }, { sourceKey: { startsWith: 'stage:' } }] },
    select: { basis: true },
  })
  const spentUsd = spent.reduce((n, t) => n + costOf(t), 0)
  const tickets = await db.workTicket.findMany({ where: { lane: TICK_LANE, sourceKey: { startsWith: 'stage:' } }, select: { sourceKey: true, state: true, result: true, createdAt: true } })
  const nextLooks = await db.workTicket.findMany({ where: { lane: TICK_LANE, title: { startsWith: NEXT_LOOK_PREFIX }, state: { in: ['ready', 'claimed'] } }, select: { sourceKey: true } })
  const busy = new Set(nextLooks.map(t => strandOf(t.sourceKey)).filter((s): s is string => !!s))
  for (const strand of ROAD_STRANDS) {
    if (busy.has(strand)) continue
    const sheet = await readText(`council/callsheets/${strand}.md`)
    if (!sheet) continue
    const step = nextStage(strand, sheet, tickets)
    if (!step || 'stop' in step) continue // a stop is posted as a stop card by the worker that sees the third redirect
    const draft = stageDraft(strand, step.stage, step.round, now)
    if (spentUsd + costOf(draft) > SELF_START_DAILY_CAP_USD) return null
    const { ticket, created } = await pushTicket(db, draft)
    if (created) return ticket.id
  }
  return null
}

/**
 * Rescue stuck claims, no model: a claimed ticket whose lane lamp is dry, or whose lease has lapsed with no heartbeat, is
 * steered (forced) to the next lit lane after its own in its `lanes` list, the reason filed on it. With no lit lane
 * to go to it is held if its lane is dry; a lapsed ticket in a lit lane with nowhere else to go is left to returnLapsed.
 * Runs before returnLapsed, which would otherwise take every lapsed lease first.
 */
export async function rescueStuckClaims(db: PrismaClient, now: Date): Promise<{ id: string; to: string; reason: string }[]> {
  const out = await dryLanes(db, now)
  const claimed = await db.workTicket.findMany({ where: { lane: { not: EXECUTION_LANE }, state: 'claimed' } })
  const moved: { id: string; to: string; reason: string }[] = []
  for (const t of claimed) {
    const dry = out.has(t.lane)
    const lapsed = !!t.leaseUntil && t.leaseUntil < now
    if (!dry && !lapsed) continue
    const reason = dry ? `lane ${t.lane} is dry` : `lease lapsed with no heartbeat in ${t.lane}`
    const next = t.lanes.slice(t.lanes.indexOf(t.lane) + 1).find(l => isLane(l) && !out.has(l) && l !== FREEBB_LANE && l !== t.lane)
    if (!next && !dry) continue
    const to = next ?? 'hold'
    const r = await steerTicket(db, t.id, to, 'tick', now, `${reason}; ${next ? `steered to ${next}` : 'no lit lane, held'}`)
    if (r.ok) moved.push({ id: t.id, to, reason })
  }
  return moved
}

export type TickResult = { fired: number; ready: number; live: number; reason: string; woke?: string; unheld?: string; filed?: string }

export async function tick(db: PrismaClient, opts: { now?: Date; dry?: boolean } = {}): Promise<TickResult> {
  const now = opts.now ?? new Date()
  if (!opts.dry) await rescueStuckClaims(db, now)
  await returnLapsed(db, now)
  // The road runs every tick, not only an idle one (2026-12-01): a strand's next stage is filed when its last is done.
  const road = opts.dry ? null : await fileStage(db, now)
  const [ready, live, out, lock] = await Promise.all([
    db.workTicket.count({ where: { lane: TICK_LANE, state: 'ready' } }),
    db.workTicket.count({ where: { lane: TICK_LANE, state: 'claimed', leaseUntil: { gt: now } } }),
    dryLanes(db, now),
    db.workLane.findUnique({ where: { lane: TICK_LOCK_LANE } }),
  ])
  const cooldownOpen = !!lock?.dryUntil && lock.dryUntil > now
  // Backstop for the save wake: the box curls this tick, and a Claude ticket that has waited 20 minutes starts one session.
  let woke: string | undefined
  if (ready > 0 && !opts.dry) {
    const oldest = await db.workTicket.findFirst({ where: { lane: TICK_LANE, state: 'ready' }, orderBy: { createdAt: 'asc' }, select: { createdAt: true } })
    if (shouldWake({ oldestReadyAt: oldest?.createdAt ?? null, now, dry: !!opts.dry }) && await openWakeWindow(db, now, TICK_WAKE_QUIET_MS, TICK_WAKE_LANE)) {
      woke = await wakePickup(`${ready} Claude ticket(s) ready more than 20 minutes (tick backstop)`)
    }
  }
  const n = decideFires({ ready, live, dry: out.has(TICK_LANE), cooldownOpen })
  const base = { ready, live, ...(woke ? { woke } : {}), ...(road ? { filed: road } : {}) }
  if (road) await beatLane(db, 'tick', `road: filed ${road}`, now)
  if (n === 0) {
    if (ready === 0 && live === 0 && !out.has(TICK_LANE) && !opts.dry) {
      const unheld = await unholdNextLook(db, now)
      if (unheld) {
        await beatLane(db, 'tick', `idle: lifted "${unheld}"`, now)
        return { ...base, fired: 0, reason: 'lifted-next-look', unheld }
      }
      // Level-triggered (research-restock-road-commons-2026-11-26): look at the state, not the last event. One open at a time.
      const open = await db.workTicket.findFirst({ where: { lane: TICK_LANE, sourceKey: { startsWith: 'deck-empty:' }, state: { in: ['ready', 'claimed', 'held'] } }, select: { id: true } })
      if (!open) {
        const { ticket } = await pushTicket(db, deckEmptyDraft(now))
        await beatLane(db, 'tick', `deck empty: filed ${ticket.id}`, now)
        return { ...base, fired: 0, reason: 'deck-empty', filed: ticket.id }
      }
    }
    const reason = ready === 0 ? 'nothing-ready' : out.has(TICK_LANE) ? 'lane-dry' : cooldownOpen ? 'cooldown' : 'no-free-slot'
    await beatLane(db, 'tick', `${reason}: ${ready} ready, ${live} live`, now)
    return { ...base, fired: 0, reason }
  }
  // A lane that wants workers and starts none is the one stop the tick sees for itself, and it used to say so only on
  // the `tick` beat, which the next tick overwrote. It files a board row once a day instead (2026-12-02, hole 10).
  const wanting = await db.workTicket.findMany({ where: { lane: TICK_LANE, state: 'ready' },
    orderBy: { createdAt: 'asc' }, select: { id: true }, take: 10 })
  await fileStall(db, 'wants-workers', { ids: wanting.map(t => t.id), lanes: [TICK_LANE],
    note: `${n} worker(s) wanted, none started by the tick: ${ready} ready, ${live} live` }, now)
  // Workers are started by the hourly :07 scheduled task "Council worker (hourly :07)", not by this tick. The routine API
  // refused every fire from here with 403 "this project is paused" (2026-11-21), so the tick only reports what it sees.
  await beatLane(db, 'tick', `${n} worker(s) wanted, started by the scheduled task: ${ready} ready, ${live} live`, now)
  return { ...base, fired: 0, reason: opts.dry ? `dry-run: would want ${n}` : `wants-${n}` }
}
