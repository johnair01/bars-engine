import type { Prisma, PrismaClient } from '@prisma/client'
import { chargeOf, vibeulonsOf } from '@/lib/board/charge'
import { COLORLESS_ORIGIN_SOURCE } from '@/lib/economy/colorless'
import { TOOL_TABLE } from '@/lib/mcp/work-gate'

/**
 * Which of the fifteen development lines a worker has grown in, and which line each board tool sits under.
 *
 * Wendell, 2026-12-24: the fifteen lines are the branches for builders as well as players (record
 * capacity-lines-trunk-and-emergence-ruling-001). 2026-12-26, asked what size the board should keep: "A line is the
 * right size" (record tool-shed-lines-grain-ruling-001). Of the table below: "Table is right for now".
 *
 * Nothing here is stored. A line is read from two things the board already holds: a Grow Up the worker signed that names
 * the tool it used (`builds: ["tool:<name>"]`), and the charge a person gave that move. Nothing here refuses a call.
 * There is no total and no rank: each line is read on its own.
 */
export const LINES = [
  'emotional', 'somatic', 'interpretive', 'epistemic', 'relational', 'integrity', 'strategic', 'creative',
  'narrative_agency', 'helping', 'stewardship', 'authorship', 'collective', 'systemic_participation', 'rest_refusal_release',
] as const
export type Line = (typeof LINES)[number]

/** The tools a worker grows into, by line. */
export const SHED: Partial<Record<Line, readonly string[]>> = {
  creative: ['put_picture', 'compose_sprite', 'greybox_transform', 'greybox_insert', 'register_asset', 'blockbench_register', 'instantiate_environment',
    'open_upload', 'put_live_files', 'revert_live_file', 'remove_live_file', 'put_kit_files', 'revert_kit_file', 'remove_kit_file'],
  stewardship: ['farm_world_change', 'foundry_file_put_chunk', 'foundry_file_finalize', 'foundry_file_export_drive', 'ledger_edit',
    'ledger_publish', 'graph_backfill', 'reconcile_terminal_attribution', 'propose_bar_cross_link', 'open_campaign', 'steward_world'],
  authorship: ['put_content', 'post_board_docs', 'publish_research_image', 'register_existing_bible_reference', 'import_custom_bar'],
  strategic: ['post_ticket', 'amend_ticket', 'steer_ticket', 'close_ticket'],
}

/** Every worker starts with these, beside every tool the gate table calls a read that is not in the shed. */
export const STARTING_TOOLS: readonly string[] = [
  'work_begin', 'work_advance', 'work_finish', 'work_release', 'log_move', 'create_custom_bar', 'claude_context', 'post_feedback',
  'post_rows', 'ask_look',
  // These look things up; the gate table files them under board management.
  'farm_world_read', 'graph_doctor', 'close_read', 'foundry_file_verify',
]

/** A person's own answers and awards. No worker grows into them. */
export const PERSONS_OWN: readonly string[] = [
  // A BAR's creator grants it to a player's satchel, or attaches private photo evidence to it; council OAuth only.
  'satchel_insight_grant', 'attach_private_bar_photo',
  'answer_row', 'answer_look', 'fold_look', 'award_vibeulon', 'invest_charge', 'close_say', 'play_say', 'play_record_reading',
  // A newcomer's own walk through the orientation quest (src/lib/orientation/checks.ts).
  'orientation_walk',
  // A qualified character's own weed, marked at the Commons computer (src/lib/computer/commons-computer.ts).
  'mark_weed',
  // Only the Board owner's OAuth grant can check out and release a disposable test player.
  'checkout_test_player', 'recheckout_test_player', 'release_test_player', 'play_as_test_player',
]

/** A lane's own way to claim and hand back a ticket. Only that lane sees them, and they are how it does its work. */
const LANE_CLAIM = /^(chatgpt|claude_team|gemini)_(claim|checkpoint|renew|release|complete)$/

const LINE_OF = new Map<string, Line>(LINES.flatMap(line => (SHED[line] ?? []).map((tool): [string, Line] => [tool, line])))

export type Place = { at: 'start' } | { at: 'shed'; line: Line } | { at: 'person' } | { at: 'unplaced' }

/** Where a tool sits. A tool nobody has placed says so. */
export function placeOf(tool: string): Place {
  const line = LINE_OF.get(tool)
  if (line) return { at: 'shed', line }
  if (PERSONS_OWN.includes(tool)) return { at: 'person' }
  if (STARTING_TOOLS.includes(tool) || LANE_CLAIM.test(tool) || (Object.hasOwn(TOOL_TABLE, tool) && TOOL_TABLE[tool] === 'read')) return { at: 'start' }
  return { at: 'unplaced' }
}

export interface GrownLine { line: Line; tools: string[]; records: string[]; since: string }
export interface SignedGrowUp { docId: string; at: string; builds: string[] }

/** The lines these charged Grow Ups grew, in the order of LINES. One Grow Up grows the line of each shed tool it names. */
export function grownLines(growUps: readonly SignedGrowUp[]): GrownLine[] {
  const grown = new Map<Line, GrownLine>()
  for (const g of [...growUps].sort((a, b) => a.at.localeCompare(b.at))) {
    for (const built of g.builds) {
      const tool = /^tool:([a-z0-9_]+)$/.exec(built.trim())?.[1]
      const line = tool && LINE_OF.get(tool)
      if (!tool || !line) continue
      const held = grown.get(line) ?? { line, tools: [], records: [], since: g.at }
      if (!held.tools.includes(tool)) held.tools.push(tool)
      if (!held.records.includes(g.docId)) held.records.push(g.docId)
      grown.set(line, held)
    }
  }
  return LINES.flatMap(line => grown.get(line) ?? [])
}

type Db = PrismaClient | Prisma.TransactionClient
const obj = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {}
const text = (v: unknown): string => typeof v === 'string' ? v : ''

/** A person reported this charge and it gave at least one vibeulon. An agent's simulated charge never counts. */
const personCharged = (data: Record<string, unknown>): boolean => {
  const c = chargeOf(data)
  return !!c && c.source === 'reported' && c.reporter.kind !== 'agent' && vibeulonsOf(data).length > 0
}

/**
 * The lines one worker has grown in. A Grow Up counts when he signed it while holding the ticket, it names the shed tool
 * it used, and a person charged that move or the BAR it made. A charge on the whole ticket does not say which move earned
 * it, so it does not count.
 */
export async function readGrownLines(db: Db, playerId: string): Promise<GrownLine[]> {
  const live = { board: 'council', collection: 'records' }
  const claims = await db.workLoopClaim.findMany({ where: { playerId }, distinct: ['ticketId'], select: { ticketId: true } })
  if (!claims.length) return []
  const heads = await db.boardDocHead.findMany({
    where: { ...live, OR: claims.map(c => ({ docId: { startsWith: `move-${c.ticketId.toLowerCase()}-growup-` } })) },
    select: { docId: true, saveId: true },
  })
  if (!heads.length) return []
  const read = async (ids: string[]) => new Map((await db.boardSave.findMany({ where: { id: { in: ids } }, select: { id: true, data: true } }))
    .map(s => [s.id, obj(s.data)]))
  const saves = await read(heads.map(h => h.saveId))
  const signed = heads.flatMap(h => {
    const p = obj(saves.get(h.saveId)?.provenance)
    const builds = obj(p.record).builds
    if (p.move !== 'growUp' || obj(p.worker).id !== playerId || !Array.isArray(builds)) return []
    return [{ docId: h.docId, at: text(p.at), bar: text(p.bar), builds: builds.filter((b): b is string => typeof b === 'string') }]
  })
  if (!signed.length) return []

  const bars = signed.map(g => g.bar).filter(Boolean)
  const [cites, coins] = await Promise.all([
    db.boardEdge.findMany({
      where: { board: 'council', retiredAt: null, kind: 'cites', fromNode: { startsWith: 'record:award-' },
        toNode: { in: signed.flatMap(g => [`record:${g.docId}`, ...(g.bar ? [`bar:${g.bar}`] : [])]) } },
      select: { fromNode: true, toNode: true },
    }),
    bars.length ? db.vibulon.findMany({ where: { originSource: COLORLESS_ORIGIN_SOURCE, originId: { in: bars } }, select: { originId: true, energy: true } }) : [],
  ])
  const awards = cites.length ? await db.boardDocHead.findMany({
    where: { ...live, docId: { in: cites.map(c => c.fromNode.slice('record:'.length)) } }, select: { docId: true, saveId: true },
  }) : []
  const awardSaves = awards.length ? await read(awards.map(a => a.saveId)) : new Map<string, Record<string, unknown>>()
  const counted = new Set(awards.filter(a => personCharged(awardSaves.get(a.saveId) ?? {})).map(a => `record:${a.docId}`))
  const charged = new Set([
    ...cites.filter(c => counted.has(c.fromNode)).map(c => c.toNode),
    // invest_charge: only the signed-in person who holds a colorless vibeulon can give it its charge.
    ...coins.filter(c => c.energy !== null).map(c => `bar:${c.originId}`),
  ])
  return grownLines(signed.filter(g => charged.has(`record:${g.docId}`) || (g.bar && charged.has(`bar:${g.bar}`))))
}
