/**
 * The checks that answer each orientation step (NPG-4's list), worked out from what the player made, and the two MCP
 * tools that read and add to them for a newcomer: orientation_status and orientation_walk.
 *
 * Steven MVP (ticket cmy94xdzc0106jidjwxnji9zo, Wendell 2026-12-29: "Then I need an MVP for getting Steven MCP access
 * and orientation"). The Open Up chose to work the steps out from the player's own BARs, so a newcomer sees progress the
 * day the newcomer scope ships, with no new table. NPG-5's OrientationProgress table can later be filled from these
 * same checks; NPG-6 stays the full version.
 *
 * A step counts only when something the player made shows it:
 * - a basic move: a BAR by this player whose moveType is that move;
 * - first BAR: any BAR by this player;
 * - own quest: a BAR of type `quest` by this player;
 * - own campaign: a BAR by this player whose campaignRef names one of this player's own BARs (itself included);
 * - walk the game: a BAR by this player that orientation_walk wrote from a finished orientation quest link.
 */
import { randomUUID } from 'node:crypto'
import { db } from '@/lib/db'
import { ORIENTATION_STEPS, type OrientationStepId } from '@/lib/orientation/steps'
import { ORIENTATION_QUEST, readQuestWalk } from '@/lib/orientation/quest-walk'
import { bad, ok, type Principal, type ToolResult } from '@/lib/mcp/council-route-core-a'
import { SCOPE, SCOPE_NEWCOMER } from '@/lib/mcp-oauth'

/** The fields a check reads from a BAR. */
export type OrientationBar = {
  id: string
  type: string
  moveType: string | null
  campaignRef: string | null
  strandMetadata: string | null
}

export type OrientationStepStatus = {
  id: OrientationStepId
  title: string
  done: boolean
  /** The BAR that shows it, when done. */
  bar?: string
  /** What to do when it is not done yet. */
  how?: string
}

export type OrientationStatus = { done: number; of: number; finished: boolean; steps: OrientationStepStatus[] }

/** The provenance source orientation_walk writes, so the walk check knows its own BARs. */
export const WALK_SOURCE = 'orientation_walk'

function walkOf(bar: OrientationBar): boolean {
  if (!bar.strandMetadata) return false
  try {
    const meta = JSON.parse(bar.strandMetadata) as { provenance?: { source?: unknown; orientationWalk?: { link?: unknown } } }
    const prov = meta?.provenance
    if (!prov || prov.source !== WALK_SOURCE) return false
    // Read the saved link again, so a BAR that only claims a walk does not count.
    return typeof prov.orientationWalk?.link === 'string' && readQuestWalk(prov.orientationWalk.link).ok
  } catch {
    return false
  }
}

const HOW: Record<OrientationStepId, string> = {
  'wake-up': 'Make a BAR with create_custom_bar and moveType wakeUp: what you notice about your situation.',
  'open-up': 'Make a BAR with create_custom_bar and moveType openUp: the ways open to you.',
  'clean-up': 'Make a BAR with create_custom_bar and moveType cleanUp: what is in your way.',
  'grow-up': 'Make a BAR with create_custom_bar and moveType growUp: the capacity you are growing.',
  'show-up': 'Make a BAR with create_custom_bar and moveType showUp: what you did.',
  'first-bar': 'Make any BAR with create_custom_bar.',
  'own-quest': 'Make a BAR with create_custom_bar and type quest: something you want to do.',
  'own-campaign': 'Make a BAR whose campaignRef is the id of one of your own BARs, so it starts a campaign of yours.',
  'walk-the-game': `Walk the orientation quest in the Commons at /live/${ORIENTATION_QUEST.game}/commons.html to its end, then give orientation_walk the address the page shows.`,
}

/** Work out every orientation step from one player's BARs. Pure: the tests call it with plain objects. */
export function orientationStatus(bars: OrientationBar[]): OrientationStatus {
  const own = new Set(bars.map((b) => b.id))
  const first = (pred: (b: OrientationBar) => boolean) => bars.find(pred)
  const finders: Record<OrientationStepId, () => OrientationBar | undefined> = {
    'wake-up': () => first((b) => b.moveType === 'wakeUp'),
    'open-up': () => first((b) => b.moveType === 'openUp'),
    'clean-up': () => first((b) => b.moveType === 'cleanUp'),
    'grow-up': () => first((b) => b.moveType === 'growUp'),
    'show-up': () => first((b) => b.moveType === 'showUp'),
    'first-bar': () => first((b) => !walkOf(b)),
    'own-quest': () => first((b) => b.type === 'quest'),
    'own-campaign': () => first((b) => !!b.campaignRef && own.has(b.campaignRef.replace(/^bar:/, ''))),
    'walk-the-game': () => first(walkOf),
  }
  const steps = ORIENTATION_STEPS.map((step): OrientationStepStatus => {
    const bar = finders[step.id]()
    return bar ? { id: step.id, title: step.title, done: true, bar: bar.id } : { id: step.id, title: step.title, done: false, how: HOW[step.id] }
  })
  const done = steps.filter((s) => s.done).length
  return { done, of: steps.length, finished: done === steps.length, steps }
}

type BarReader = { customBar: { findMany: (q: unknown) => Promise<OrientationBar[]> } }

/** The player's own live BARs, the fields the checks read. */
export async function loadOrientationBars(playerId: string, store: BarReader = db as unknown as BarReader): Promise<OrientationBar[]> {
  return store.customBar.findMany({
    where: { creatorId: playerId, archivedAt: null },
    select: { id: true, type: true, moveType: true, campaignRef: true, strandMetadata: true },
    orderBy: { createdAt: 'asc' },
    take: 2000,
  })
}

// ---- the MCP tools ----------------------------------------------------------------------------------------------

export const ORIENTATION_STATUS_TOOL = {
  name: 'orientation_status',
  title: 'Where you are in orientation',
  description: 'Your nine orientation steps, each done only when something you made shows it, with what to do for each step still open. Reads your own BARs; writes nothing.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
} as const

export const ORIENTATION_WALK_TOOL = {
  name: 'orientation_walk',
  title: 'Count your walk through the orientation quest',
  description: 'Give the address the orientation quest page shows when your walk ends (it holds #oq=...). If it reaches the end with every stop, a BAR in your own account records the walk.',
  inputSchema: {
    type: 'object',
    properties: { link: { type: 'string', description: 'The quest page address after the walk, or its #oq= part.' } },
    required: ['link'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
} as const

export const ORIENTATION_TOOLS = [ORIENTATION_STATUS_TOOL, ORIENTATION_WALK_TOOL] as const

/** Orientation is a signed-in person's own: a council or lane token has no player behind it. */
function playerOf(who: Principal): string | null {
  return who.via === 'oauth' && who.playerId ? who.playerId : null
}

export async function callOrientationStatus(_args: Record<string, unknown>, who: Principal, store?: BarReader): Promise<ToolResult> {
  const playerId = playerOf(who)
  if (!playerId) return bad('orientation_status needs a signed-in player: a council or lane token has no orientation')
  return ok({ player: playerId, ...orientationStatus(await loadOrientationBars(playerId, store)) })
}

type BarWriter = BarReader & { customBar: { create: (q: unknown) => Promise<{ id: string }> } }

export async function callOrientationWalk(args: Record<string, unknown>, who: Principal, store: BarWriter = db as unknown as BarWriter): Promise<ToolResult> {
  const playerId = playerOf(who)
  if (!playerId) return bad('orientation_walk needs a signed-in player: a council or lane token has no orientation')
  if (who.via === 'oauth' && who.scope !== SCOPE_NEWCOMER && who.scope !== SCOPE)
    return bad('orientation_walk writes a BAR, so a read-only connection is refused')
  const link = typeof args.link === 'string' ? args.link : ''
  const walk = readQuestWalk(link)
  if (!walk.ok) return bad(`orientation_walk refused, nothing written: ${walk.error}`)
  const bars = await loadOrientationBars(playerId, store)
  const already = bars.find(walkOf)
  if (already) return ok({ recorded: false, bar: already.id, line: 'Your walk was already counted.', ...orientationStatus(bars) })
  const id = `orientation-walk-${randomUUID()}`
  const bar = await store.customBar.create({
    data: {
      id,
      creatorId: playerId,
      title: 'I walked the orientation quest',
      description: `Walked "${ORIENTATION_QUEST.game}" to its end, through ${walk.walk.done.length} stops.`,
      type: 'vibe',
      visibility: 'private',
      status: 'active',
      strandMetadata: JSON.stringify({
        provenance: {
          source: WALK_SOURCE,
          date: new Date().toISOString(),
          orientationWalk: { link: `#${ORIENTATION_QUEST.hashKey}=${link.trim().replace(/^.*[#&?]oq=/, '').replace(/[&#\s].*$/, '')}`, ...walk.walk },
        },
      }),
      rootId: id,
    },
    select: { id: true },
  })
  const after = await loadOrientationBars(playerId, store)
  return ok({ recorded: true, bar: bar.id, ...orientationStatus(after) })
}
