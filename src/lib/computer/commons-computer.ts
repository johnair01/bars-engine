/**
 * The Commons computer: where a qualified character marks a weed.
 *
 * Wendell, 2027-01-02: "One can only mark weed on the computer not at the homestead. They emerge in the homestead the
 * record of the homestead and the computer should match but weeds emerge from the code and the players can't affect the
 * code directly." Then: "Open the computer to all qualified characters and have a quest/campaign that qualifies
 * characters to use it."
 *
 * Qualified: a character whose player has finished orientation (src/lib/orientation/checks.ts), the nine steps every
 * door reads. The orientation is the qualifying quest; nothing else opens the computer, and an admin needs no
 * qualification. A newcomer connection that is qualified reaches COMPUTER_TOOLS besides NEWCOMER_TOOLS.
 *
 * mark_weed writes one weed record, marked by the signed-in player at the computer. It never edits another record and
 * never touches code. computer_status answers whether the caller may use the computer and which steps are left.
 */
import { randomBytes } from 'node:crypto'
import { bad, ok, type Principal, type ToolResult } from '@/lib/mcp/council-route-core-a'
import { loadOrientationBars, orientationStatus, type OrientationStatus } from '@/lib/orientation/checks'
import { COMPUTER_TOOLS, SCOPE, SCOPE_NEWCOMER } from '@/lib/mcp-oauth'

export const COMPUTER_PLACE = 'commons-computer'
export { COMPUTER_TOOLS }

export type ComputerQualification = { qualified: boolean; done: number; of: number; stepsLeft: string[] }

export function qualificationOf(status: OrientationStatus): ComputerQualification {
  return {
    qualified: status.finished,
    done: status.done,
    of: status.of,
    stepsLeft: status.steps.filter((s) => !s.done).map((s) => s.title),
  }
}

type BarReader = Parameters<typeof loadOrientationBars>[1]

export async function computerQualification(playerId: string, store?: BarReader): Promise<ComputerQualification> {
  return qualificationOf(orientationStatus(await loadOrientationBars(playerId, store)))
}

/** The Principal carries the answer once, from authenticate, so the sync tool gate can read it. */
export const isComputerQualified = (who: Principal): boolean => who.via === 'oauth' && who.computerQualified === true

export const COMPUTER_STATUS_TOOL = {
  name: 'computer_status',
  title: 'May you use the Commons computer',
  description: 'Whether your character may use the Commons computer, and the orientation steps still between you and it. Reads your own BARs; writes nothing.',
  inputSchema: { type: 'object', properties: {} },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
} as const

export const MARK_WEED_TOOL = {
  name: 'mark_weed',
  title: 'Mark a weed at the Commons computer',
  description: 'As a qualified character at the Commons computer, mark one weed: a fault or blocker you met in the game. The weed is recorded under your player and emerges in the Homestead. It changes no code and no other record.',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'One line naming the weed, e.g. "Named workers have no accounts of their own".' },
      observed: { type: 'string', description: 'What your character met: where, what it did, what it refused.' },
      where: { type: 'string', description: 'The place in the game where it was met, e.g. "Commons village, Council MCP desk".' },
      character: { type: 'string', description: 'The name of the character who met it, when it is not your player name.' },
      blocks: { type: 'string', description: 'BAR id of the planted seed it blocks; with none it takes a free bed.' },
      player: { type: 'string', description: 'The character whose Homestead it is.' },
      again: { type: 'string', description: 'An earlier weed, same cause.' },
    },
    required: ['title', 'observed'],
  },
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
} as const

export const COMPUTER_MCP_TOOLS = [COMPUTER_STATUS_TOOL, MARK_WEED_TOOL] as const

const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')

export const slugOf = (title: string) =>
  title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'weed'

export type WeedDoc = { collection: 'records'; docId: string; data: Record<string, unknown> }

/** The record mark_weed writes. Pure, so a test can read it. */
export function weedRecord(input: { title: string; observed: string; where?: string; character?: string; playerId: string; homestead?: string; blocks?: string; again?: string; now: Date; tag: string }): WeedDoc {
  const day = input.now.toISOString().slice(0, 10).replace(/-/g, '')
  const docId = `weed-${slugOf(input.title)}-${day}-${input.tag}`
  const where = input.where || 'Commons computer'
  const who = input.character || input.playerId
  const body = [
    `# Weed — ${input.title}`,
    '',
    `Marked at the Commons computer by ${who} (player ${input.playerId}) on ${input.now.toISOString()}.`,
    `Met at: ${where}.`,
    '',
    input.observed,
    '',
    'This weed emerges in the Homestead. A player cannot change code; the fix is built in a Show Up.',
  ].join('\n')
  return {
    collection: 'records',
    docId,
    data: {
      id: docId,
      title: `Weed — ${input.title}`,
      kind: 'research',
      status: 'weed',
      path: `council/weeds/${docId}.md`,
      body,
      markedAt: COMPUTER_PLACE,
      markedBy: { player: input.playerId, ...(input.character ? { character: input.character } : {}) },
      metAt: where,
      emergesIn: 'homestead',
      homestead: { player: input.homestead || input.playerId, ...(input.blocks ? { blocks: input.blocks } : {}), ...(input.again ? { again: input.again } : {}) },
      date: input.now.toISOString(),
    },
  }
}

const playerOf = (who: Principal): string | null => (who.via === 'oauth' && who.playerId ? who.playerId : null)

export async function callComputerStatus(_args: Record<string, unknown>, who: Principal, store?: BarReader): Promise<ToolResult> {
  const playerId = playerOf(who)
  if (!playerId) return bad('computer_status needs a signed-in player: a council or lane token has no character')
  const q = await computerQualification(playerId, store)
  return ok({
    player: playerId,
    ...q,
    line: q.qualified
      ? 'You may use the Commons computer. Mark a weed with mark_weed.'
      : `Finish orientation to use the Commons computer: ${q.stepsLeft.join('; ')}.`,
  })
}

export type WeedWriter = (doc: WeedDoc, source: string) => Promise<{ written: string[]; refused: string[] }>

/** Grows the marked weed in the Homestead it was marked for, so the computer's record and the farm agree. */
export type WeedGrower = (weed: { id: string; title: string; playerId: string; blocks?: string; again?: string }) => Promise<{ ok: true; slot?: number } | { ok: false; why: string }>

export async function callMarkWeed(args: Record<string, unknown>, who: Principal, deps: { write: WeedWriter; grow?: WeedGrower; actsFor?: (playerId: string) => Promise<boolean>; store?: BarReader; now?: () => Date; tag?: () => string }): Promise<ToolResult> {
  const playerId = playerOf(who)
  if (!playerId) return bad('mark_weed needs a signed-in character: a council or lane token stands at no computer')
  if (who.via === 'oauth' && who.scope !== SCOPE && who.scope !== SCOPE_NEWCOMER)
    return bad('mark_weed writes a weed, so a read-only connection is refused')
  const admin = who.via === 'oauth' && who.access === 'admin'
  if (!admin) {
    // Read again here: the gate's answer came from the token's sign-in, and orientation can only grow, but a handler
    // never trusts a flag alone.
    const q = await computerQualification(playerId, deps.store)
    if (!q.qualified) return bad(`mark_weed refused, nothing written: finish orientation first (${q.stepsLeft.join('; ')})`)
  }
  const title = text(args.title, 140)
  const observed = text(args.observed, 4000)
  if (!title) return bad('mark_weed needs title: one line naming the weed')
  if (!observed) return bad('mark_weed needs observed: what your character met')
  const homestead = text(args.player, 120) || playerId
  if (homestead !== playerId && !(await deps.actsFor?.(homestead)))
    return bad('mark_weed refused, nothing written: a real player\'s Homestead takes weeds only from that player. The admin account marks for characters')
  const blocks = text(args.blocks, 120).replace(/^bar:/, ''), again = text(args.again, 200).replace(/^record:/, '')
  const doc = weedRecord({
    homestead, blocks, again,
    title, observed, where: text(args.where, 200), character: text(args.character, 80), playerId,
    now: (deps.now ?? (() => new Date()))(), tag: (deps.tag ?? (() => randomBytes(3).toString('hex')))(),
  })
  const r = await deps.write(doc, `player:${playerId}@${COMPUTER_PLACE}`)
  if (!r.written.includes(`records/${doc.docId}`)) return bad(`mark_weed refused: ${r.refused.join('; ') || 'nothing written'}`)
  const grown = deps.grow ? await deps.grow({ id: doc.docId, title, playerId: homestead, ...(blocks ? { blocks } : {}), ...(again ? { again } : {}) }) : null
  return ok({ marked: doc.docId, title: doc.data.title, emergesIn: 'homestead',
    ...(grown ? grown.ok ? { grew: true, bed: grown.slot } : { grew: false, why: grown.why } : {}),
    line: grown?.ok ? `Weed marked at the Commons computer. It grows in bed ${grown.slot} of the Homestead.` : 'Weed marked at the Commons computer.' })
}
