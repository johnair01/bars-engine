/**
 * The three village guides read a player's real BARs (look pg-guide-look-1, answered A 2026-12-04).
 * Yun-side guide captures a stuck sentence as a private BAR and names the move that fits it; the garden keeper plants
 * and tends BARs toward the Patreon campaign; the board guide gives a quest and puts the quest BAR in the hand.
 *
 * Seams from the First Spark audit (first-spark-follow-the-bar-004) are closed here: a plant takes only the caller's own
 * BAR that is still in the hand, a refused action costs nothing (there is no mana), and a quest BAR lands in the hand.
 * Storage is the existing CustomBar: `inputs` carries { source, move, stage, ... } and `seedMetabolization.maturity`
 * follows the stage. No new table. Guide lines are agent drafts, not Wendell's words.
 */
import type { PrismaClient } from '@prisma/client'
import { mergeSeedMetabolization } from '@/lib/bar-seed-metabolization/parse'
import { PATREON_GOALS, PATREON_REF, goalKeyOf, goalTitleOf, type GoalKey } from '@/lib/patreon-goals/tally'

type Db = PrismaClient

export const GUIDE_SOURCE = 'patreon_guide'
export const PLOTS = 3
export const STAGES = 3 // seed(1) -> tended(2) -> bloomed(3)
export const CAMPAIGN_GOAL = 25
export const CHAPTER1_URL = 'https://bars-engine.vercel.app/live/ch1-route/index.html'

export type Move = 'wake' | 'clean' | 'grow' | 'show'
export const MOVE_LABEL: Record<Move, string> = {
  wake: 'Wake Up: notice it',
  clean: 'Clean Up: face what blocks it',
  grow: 'Grow Up: learn the skill',
  show: 'Show Up: do the visible thing',
}
export const MOVE_QUEST: Record<Move, string> = {
  wake: 'Notice it three times today and write what you felt.',
  clean: 'Name the one thing you are avoiding, then do the first five minutes.',
  grow: 'Find one person who can show you how, and ask them.',
  show: 'Show one finished piece of it to one person.',
}

/** Deterministic: no model call. Keywords pick the move; Wake Up is the default. */
export function readMove(text: string): Move {
  const t = text.toLowerCase()
  if (/afraid|scared|fear|anx|avoid|stuck|numb|dread/.test(t)) return 'clean'
  if (/learn|don.t know|how to|skill|practice|figure out/.test(t)) return 'grow'
  if (/ready|ship|share|launch|show|tell|publish|post/.test(t)) return 'show'
  return 'wake'
}

type Meta = { source: string; kind: 'stuck' | 'quest'; move: Move; stage: number; goal?: GoalKey; lastTend?: string; plantedAt?: string }

const today = () => new Date().toISOString().slice(0, 10)
const parseMeta = (raw: string): Meta | null => {
  try {
    const o = JSON.parse(raw)
    return o && o.source === GUIDE_SOURCE ? (o as Meta) : null
  } catch {
    return null
  }
}
const maturityFor = (stage: number) => (stage >= STAGES ? 'integrated' : stage >= 1 ? 'shared_or_acted' : 'captured')

export type GuideBar = {
  id: string
  text: string
  kind: 'stuck' | 'quest'
  move: Move
  moveLabel: string
  stage: number
  goal: GoalKey | null
  place: 'hand' | 'plot' | 'bloomed'
  canTend: boolean
  plantedAt?: string
}
export type GuideState = {
  authenticated: boolean
  bars: GuideBar[]
  plotsFree: number
  questToday: boolean
  campaign: { mine: number; total: number; goal: number; goals: { key: GoalKey; title: string; planted: number }[] }
  chapter1Url: string | null
  next: NextMove
}

/** One verb-first step for this player, with a concrete thing they hold named in it. */
export type NextMove = { move: Move; line: string; barId: string | null }

const toBar = (row: { id: string; description: string; inputs: string }): GuideBar | null => {
  const m = parseMeta(row.inputs)
  if (!m) return null
  const place = m.stage >= STAGES ? 'bloomed' : m.stage >= 1 ? 'plot' : 'hand'
  return {
    id: row.id,
    text: row.description,
    kind: m.kind,
    move: m.move,
    moveLabel: MOVE_LABEL[m.move],
    stage: m.stage,
    goal: m.goal ?? null,
    place,
    canTend: place === 'plot' && m.lastTend !== today(),
    plantedAt: m.plantedAt,
  }
}

const clip = (t: string, n = 40) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t)

/**
 * Names the player's next move from their BAR state (Wake, Open, Clean, Grow, Show Up). Every branch returns one
 * verb-first line that names a BAR title, a quest or a Patreon goal the player holds. Pure: no model call.
 * States: none, captured (hand), quest in hand, planted, tended today, bloomed, returning after a day.
 */
export function nextMoveFor(s: Pick<GuideState, 'authenticated' | 'bars' | 'plotsFree' | 'questToday' | 'chapter1Url'>): NextMove {
  if (!s.authenticated) {
    return { move: 'wake', line: 'Sign in to capture the one thing you keep avoiding as your first BAR.', barId: null }
  }
  const stuck = s.bars.filter((b) => b.kind === 'stuck')
  const hand = stuck.filter((b) => b.place === 'hand')
  const plot = stuck.filter((b) => b.place === 'plot')
  const bloomed = stuck.filter((b) => b.place === 'bloomed')
  const quests = s.bars.filter((b) => b.kind === 'quest' && b.place === 'hand')

  const ready = plot.find((b) => b.canTend)
  if (ready) {
    return { move: ready.move, line: `Tend "${clip(ready.text)}" today to grow it toward ${goalTitleOf(ready.goal) ?? 'a Patreon goal'}.`, barId: ready.id }
  }
  if (hand.length) {
    const b = hand[0]
    if (s.plotsFree < 1) {
      return { move: b.move, line: `Free a plot before you plant "${clip(b.text)}": tend a planted BAR until it blooms.`, barId: b.id }
    }
    return { move: b.move, line: `Plant "${clip(b.text)}" on one of ${PATREON_GOALS.map((g) => g.title).join(', ')}.`, barId: b.id }
  }
  if (quests.length) {
    return { move: quests[0].move, line: `Do ${quests[0].text.replace(/^Quest:\s*/, 'your quest: ')}`, barId: quests[0].id }
  }
  if (plot.length) {
    const b = plot[0]
    return { move: b.move, line: `Come back tomorrow to tend "${clip(b.text)}" toward ${goalTitleOf(b.goal) ?? 'a Patreon goal'}.`, barId: b.id }
  }
  if (bloomed.length) {
    const b = bloomed[0]
    return s.chapter1Url
      ? { move: 'show', line: `Walk into Chapter 1 with "${clip(b.text)}" in your hand.`, barId: b.id }
      : { move: 'show', line: `Show "${clip(b.text)}" to one person today.`, barId: b.id }
  }
  return { move: 'wake', line: 'Capture the one thing you keep avoiding as a BAR.', barId: null }
}

export async function guideState(db: Db, playerId: string | null): Promise<GuideState> {
  const all = await db.customBar.findMany({
    where: { inputs: { contains: `"source":"${GUIDE_SOURCE}"` }, status: 'active' },
    select: { id: true, creatorId: true, description: true, inputs: true },
    take: 5000,
  })
  let total = 0
  let mine = 0
  const goals = PATREON_GOALS.map((g) => ({ key: g.key, title: g.title, planted: 0 }))
  const bars: GuideBar[] = []
  for (const r of all) {
    const m = parseMeta(r.inputs)
    if (!m) continue
    total += m.stage
    if (m.goal && m.stage >= 1) goals.find((g) => g.key === m.goal)!.planted++
    if (r.creatorId === playerId) {
      mine += m.stage
      const b = toBar(r)
      if (b) bars.push(b)
    }
  }
  const plotted = bars.filter((b) => b.place === 'plot').length
  const questToday = await hadQuestToday(db, playerId)
  const base = {
    authenticated: !!playerId,
    bars,
    plotsFree: Math.max(0, PLOTS - plotted),
    questToday,
    campaign: { mine, total, goal: CAMPAIGN_GOAL, goals },
    chapter1Url: mine >= STAGES ? CHAPTER1_URL : null,
  }
  return { ...base, next: nextMoveFor(base) }
}

async function hadQuestToday(db: Db, playerId: string | null): Promise<boolean> {
  if (!playerId) return false
  const start = new Date(`${today()}T00:00:00.000Z`)
  const n = await db.customBar.count({
    where: { creatorId: playerId, createdAt: { gte: start }, inputs: { contains: `"kind":"quest"` }, AND: { inputs: { contains: `"source":"${GUIDE_SOURCE}"` } } },
  })
  return n > 0
}

export type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string }

async function createBar(db: Db, playerId: string, text: string, meta: Meta, title: string) {
  return db.customBar.create({
    data: {
      creatorId: playerId,
      title,
      description: text,
      type: 'bar',
      reward: 0,
      visibility: 'private',
      status: 'active',
      moveType: meta.move === 'wake' ? 'wakeUp' : meta.move === 'clean' ? 'cleanUp' : meta.move === 'grow' ? 'growUp' : 'showUp',
      plantSnapshot: { source: GUIDE_SOURCE, kind: meta.kind, move: meta.move },
      seedMetabolization: mergeSeedMetabolization(null, { soilKind: 'campaign', maturity: 'captured' }),
      inputs: JSON.stringify(meta),
    },
    select: { id: true },
  })
}

export async function captureBar(db: Db, playerId: string, raw: string): Promise<Result<{ barId: string; move: Move }>> {
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, 280)
  if (!text) return { ok: false, error: 'Say the stuck thing in one line first.' }
  const move = readMove(text)
  const bar = await createBar(db, playerId, text, { source: GUIDE_SOURCE, kind: 'stuck', move, stage: 0 }, text.slice(0, 60))
  return { ok: true, barId: bar.id, move }
}

async function ownBar(db: Db, playerId: string, barId: string) {
  const row = await db.customBar.findFirst({
    where: { id: String(barId ?? ''), creatorId: playerId, status: 'active' },
    select: { id: true, description: true, inputs: true, seedMetabolization: true },
  })
  const meta = row ? parseMeta(row.inputs) : null
  return row && meta ? { row, meta } : null
}

async function save(db: Db, id: string, meta: Meta, prior: string | null) {
  await db.customBar.update({
    where: { id },
    data: {
      ...(meta.goal ? { campaignRef: PATREON_REF, campaignGoal: meta.goal } : {}),
      inputs: JSON.stringify(meta),
      seedMetabolization: mergeSeedMetabolization(prior, { maturity: maturityFor(meta.stage) }),
    },
  })
}

/** A plant names the Patreon goal it serves (look ppg-plant-goal-look-1, answer A); the BAR is tagged so the goal counts move. */
export async function plantBar(db: Db, playerId: string, barId: string, goalRaw?: string): Promise<Result<{ stage: number; goal: GoalKey }>> {
  const goal = goalKeyOf(goalRaw)
  if (!goal) return { ok: false, error: 'Pick the Patreon goal it serves.' }
  const own = await ownBar(db, playerId, barId)
  if (!own) return { ok: false, error: 'That BAR is not in your hand.' }
  if (own.meta.stage !== 0) return { ok: false, error: 'That BAR is already planted.' }
  const st = await guideState(db, playerId)
  if (st.plotsFree < 1) return { ok: false, error: 'Every plot is full. Tend one to bloom first.' }
  const meta = { ...own.meta, stage: 1, goal, plantedAt: new Date().toISOString() }
  await save(db, own.row.id, meta, own.row.seedMetabolization)
  return { ok: true, stage: 1, goal }
}

export async function tendBar(db: Db, playerId: string, barId: string): Promise<Result<{ stage: number }>> {
  const own = await ownBar(db, playerId, barId)
  if (!own || own.meta.stage < 1) return { ok: false, error: 'Plant that BAR first.' }
  if (own.meta.stage >= STAGES) return { ok: false, error: 'It already bloomed.' }
  if (own.meta.lastTend === today()) return { ok: false, error: 'You tended it today. It grows again tomorrow.' }
  const meta = { ...own.meta, stage: own.meta.stage + 1, lastTend: today() }
  await save(db, own.row.id, meta, own.row.seedMetabolization)
  return { ok: true, stage: meta.stage }
}

/** One quest a day, read from the move of the BAR the player names; the quest BAR lands in the hand. */
export async function takeQuest(db: Db, playerId: string, barId: string): Promise<Result<{ barId: string; quest: string }>> {
  const own = await ownBar(db, playerId, barId)
  if (!own || own.meta.kind !== 'stuck') return { ok: false, error: 'Pick one of your own BARs for the quest.' }
  if (await hadQuestToday(db, playerId)) return { ok: false, error: 'You took today\'s quest already.' }
  const quest = MOVE_QUEST[own.meta.move]
  const bar = await createBar(db, playerId, `Quest: ${quest}`, { source: GUIDE_SOURCE, kind: 'quest', move: own.meta.move, stage: 0 }, `Quest: ${quest.slice(0, 50)}`)
  return { ok: true, barId: bar.id, quest }
}
