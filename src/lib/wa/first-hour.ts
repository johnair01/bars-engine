/**
 * The first hour in the Heaven sect, as one story graph (Wendell, 2026-12-11: "a working introductory story graph in
 * the work adventure so that new players have a full loop of things they can do").
 *
 * Every node is a place on the court map (heaven-sect-court.tmj) and an act that already exists there: Master Yun, the
 * six banners, the Shaman Elder's book quest (Embodiment Exercise, the note kept as a private BAR), the Community
 * Garden, the Mission Board and the two book-quest givers. The graph only says which act comes next and whether a
 * player has done it, so the map script, the path panel and the API read the same order.
 *
 * Two kinds of facts feed it. The map's own saved state (banners lit, Yun heard) lives in WorkAdventure and reaches
 * the server as query flags from the player's own script; it is never trusted for anything but drawing the path.
 * Everything that pays or keeps (the accept, the note BAR, a planted BAR, a board quest, vibeulons) is read from the
 * database. Nothing here moves a player or blocks one: every node can be skipped, and walking on costs nothing.
 */
import type { PrismaClient } from '@prisma/client'
import { ELDER_QUEST_SOURCE, buildElderOffer } from './elder-quest'
import { GUIDE_SOURCE } from './guide'
import { LOOP_CAST, type CastNpc } from './loop-cast'
import { WA_QUEST_SOURCE } from './quest-table'
import type { OrientationStepId } from '../orientation/steps'

export type FirstHourNodeId =
  | 'arrive'
  | 'yun'
  | 'light'
  | 'reading'
  | 'elder'
  | 'practice'
  | 'plant'
  | 'board'
  | 'givers'

export type MoveFamily = 'Wake Up' | 'Clean Up' | 'Grow Up' | 'Show Up'

export type FirstHourNode = {
  id: FirstHourNodeId
  title: string
  /** The map area name the act happens in (an area in heaven-sect-court.tmj), or null for "anywhere". */
  place: string | null
  /** Where it is, in words a newcomer can follow from the Gate Court. */
  where: string
  /** How to do it, one sentence. */
  how: string
  /** What the player gets, when anything. */
  gets?: string
  /** A side branch: shown on the path, never the "next step". */
  optional?: boolean
  /** The NPC who speaks at this stop, from the sect's NPC list (loop-cast.ts). */
  npc?: CastNpc
  /** The move family this stop practices (Wake Up, Clean Up, Grow Up, Show Up), so a player sees which move they made. */
  move?: MoveFamily
  /** The orientation step this stop teaches, from the one list every door reads (src/lib/orientation/steps.ts). */
  orientationStep?: OrientationStepId
  next: FirstHourNodeId[]
}

// Lines are agent drafts, in the same plain register as the court's banners; Wendell has not written them.
export const FIRST_HOUR_NODES: FirstHourNode[] = [
  {
    id: 'arrive',
    title: 'Arrive at the Gate Court',
    place: 'Gate Court',
    where: 'Where you start.',
    how: 'Walk with the arrow keys or by clicking where you want to go.',
    next: ['yun'],
  },
  {
    id: 'yun',
    title: 'Hear Master Yun',
    place: 'Master Yun',
    where: 'North of the Gate Court, just inside the dojo door.',
    how: 'Step into his circle and press Space. He helps you say one stuck thing in a line: that line is your first BAR.',
    gets: 'Your first BAR, in your hand.',
    npc: LOOP_CAST.yun,
    move: 'Wake Up',
    orientationStep: 'wake-up',
    next: ['light', 'reading'],
  },
  {
    id: 'light',
    title: 'Light a banner',
    place: 'Dojo',
    where: 'The six banners on the dojo wall, behind Master Yun.',
    how: 'Stand beneath one. It lights for you and stays lit.',
    gets: 'Your first light, kept on the wall for you.',
    next: ['elder'],
  },
  {
    id: 'reading',
    title: 'Choose your nation and archetype',
    place: null,
    where: 'From the path panel; it opens in a new tab.',
    how: 'Answer the character interview. The Elders never need it to give you a quest.',
    gets: 'Your nation and archetype on your character.',
    optional: true,
    next: [],
  },
  {
    id: 'elder',
    title: 'Take the Shaman Elder’s quest',
    place: 'Elder Quest',
    where: 'The north-west hall: up the west lane, on the walk outside her door.',
    how: 'Stand where the gold mark points and press Space to hear her offer.',
    npc: LOOP_CAST.elder,
    move: 'Clean Up',
    orientationStep: 'clean-up',
    next: ['practice'],
  },
  {
    id: 'practice',
    title: 'Do the exercise and write what changed',
    place: null,
    where: 'Anywhere. Come back to her door when you have tried it.',
    how: 'Try the Embodiment Exercise, then write one line about what changed in her panel.',
    gets: 'Your line kept as a private BAR in your hand.',
    npc: LOOP_CAST.elder,
    move: 'Clean Up',
    next: ['plant'],
  },
  {
    id: 'plant',
    title: 'Plant a BAR in the Community Garden',
    place: 'Community Garden',
    where: 'The plots west of the Founder’s Hall, off the west lane.',
    how: 'Press Space by the plots. Olviath Gaelith plants a BAR from your hand with you; tend it on later days and it grows up to a bloom.',
    gets: 'A growing BAR, counted toward the Patreon campaign.',
    npc: LOOP_CAST.garden,
    move: 'Grow Up',
    orientationStep: 'grow-up',
    next: ['board', 'givers'],
  },
  {
    id: 'board',
    title: 'Take today’s quest from the community board',
    place: 'Mission Board',
    where: 'The Mission Board in the Gate Court, by where you arrived. It is the community board: the Elders give sect quests.',
    how: 'Press Space at the board and pick a BAR in your hand. Gavarend Gaelith gives you today’s quest for it.',
    npc: LOOP_CAST.board,
    move: 'Show Up',
    orientationStep: 'show-up',
    next: [],
  },
  {
    id: 'givers',
    title: 'Meet the Village Teacher and the Forest Spirit',
    place: 'Village Teacher',
    where: 'The teacher stands on the road east to Your Village; the spirit waits at the forest edge, top of the west lane.',
    how: 'Each offers a quest card. Come back and tell them what happened.',
    next: [],
  },
]

/** What the map script knows from WorkAdventure's saved state. Only ever used to draw the path. */
export type MapFacts = { metYun: boolean; lit: boolean; elderAccepted: boolean; giverTaken: boolean }

/** What the database knows. A guest has none of it. */
export type ServerFacts = {
  signedIn: boolean
  hasCharacter: boolean
  elderAccepted: boolean
  elderNoted: boolean
  planted: boolean
  boardQuest: boolean
  vibeulonsFromQuests: number
}

export const NO_SERVER_FACTS: ServerFacts = {
  signedIn: false,
  hasCharacter: false,
  elderAccepted: false,
  elderNoted: false,
  planted: false,
  boardQuest: false,
  vibeulonsFromQuests: 0,
}

export type FirstHourProgress = {
  done: Record<FirstHourNodeId, boolean>
  /** The first required node not done, or null when the loop is walked. */
  current: FirstHourNodeId | null
  loopDone: boolean
}

/** Parse the script's query flags: "1" means done, anything else means not. */
export function mapFactsFrom(params: URLSearchParams): MapFacts {
  const on = (k: string) => params.get(k) === '1'
  return { metYun: on('yun'), lit: on('lit'), elderAccepted: on('accepted'), giverTaken: on('giver') }
}

export function firstHourProgress(map: MapFacts, server: ServerFacts): FirstHourProgress {
  const accepted = map.elderAccepted || server.elderAccepted || server.elderNoted
  const done: Record<FirstHourNodeId, boolean> = {
    arrive: true,
    yun: map.metYun || map.lit,
    light: map.lit,
    reading: server.hasCharacter,
    elder: accepted,
    practice: server.elderNoted,
    plant: server.planted,
    board: server.boardQuest,
    givers: map.giverTaken,
  }
  // The loop closes once a planted BAR is followed by a next quest from either branch (the board or a giver).
  const loopDone = done.plant && (done.board || done.givers)
  const order: FirstHourNodeId[] = ['arrive', 'yun', 'light', 'elder', 'practice', 'plant', 'board']
  const current = loopDone ? null : (order.find((id) => !done[id]) ?? null)
  return { done, current, loopDone }
}

/** One line for the map's path banner: where the player stands and what comes next. */
export function pathLine(p: FirstHourProgress): string {
  if (p.loopDone || !p.current) {
    return 'You have walked the first loop. Tend your garden, report back to whoever gave you a quest, and the board has more.'
  }
  const n = FIRST_HOUR_NODES.find((x) => x.id === p.current)!
  return `Next: ${n.title}. ${n.where}`
}

type Db = PrismaClient

/** Read what the database knows about this player's first hour. */
export async function firstHourServerFacts(
  db: Db,
  player: { id: string; nationId: string | null; archetypeId: string | null } | null,
): Promise<ServerFacts> {
  if (!player) return NO_SERVER_FACTS
  const offer = await buildElderOffer(db)
  const [claim, note, guideBars, paid] = await Promise.all([
    offer
      ? db.playerQuest.findFirst({ where: { playerId: player.id, questId: offer.questId }, select: { id: true } })
      : null,
    db.customBar.findFirst({
      where: { creatorId: player.id, plantSnapshot: { path: ['source'], equals: ELDER_QUEST_SOURCE } },
      select: { id: true },
    }),
    db.customBar.findMany({
      where: { creatorId: player.id, inputs: { contains: `"source":"${GUIDE_SOURCE}"` } },
      select: { inputs: true },
      take: 50,
    }),
    db.vibulonEvent.aggregate({
      where: { playerId: player.id, source: WA_QUEST_SOURCE },
      _sum: { amount: true },
    }),
  ])
  let planted = false
  let boardQuest = false
  for (const b of guideBars) {
    try {
      const m = JSON.parse(b.inputs) as { kind?: string; stage?: number }
      if ((m.stage ?? 0) >= 1) planted = true
      if (m.kind === 'quest') boardQuest = true
    } catch {
      /* a BAR with unreadable inputs counts for nothing */
    }
  }
  return {
    signedIn: true,
    hasCharacter: !!player.nationId && !!player.archetypeId,
    elderAccepted: !!claim,
    elderNoted: !!note,
    planted,
    boardQuest,
    vibeulonsFromQuests: paid._sum.amount ?? 0,
  }
}
