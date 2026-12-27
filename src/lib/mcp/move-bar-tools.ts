/**
 * tools/list metadata for the move-to-BAR-to-vibeulon provenance contract (NPG-14).
 *
 * log_move's handler in council-route-core-b.ts accepts `bar`, and the graph walks the
 * `minted` edge (BAR -> its colorless vibeulon). This adds both facts to the tools/list
 * answer, so an agent reading the tool list finds them.
 */

import { z } from 'zod'
import { NEXT_MOVE_TOOL, RECONCILE_TERMINAL_TOOL } from '@/lib/mcp/loop-tools'
import { MoveRecordSchema } from '@/lib/board/move-rules'
import { MOVE_RECORD_FIELDS } from '@/lib/board/move-log'

/**
 * The two nested Open Up fields in words. Every chat that loads the tool list pays for each character, and spelled out
 * these were over 4,000 of log_move's. next_move answers `example` with the shape filled in, schemas/moves/ holds it
 * whole, and parseMoveRecord still checks every field.
 */
const SHORT_FORM: Record<string, { type: string; description: string }> = {
  unpacking: { type: 'object', description: 'Open Up, all six: q1 {answer, sources: []} what to create; q2 [{feeling, origin}] satisfied feelings '
    + 'wanted; q3 {answer, sources: []} current reality; q4 [{feeling, origin}] dissatisfied feelings now; q5 [{feeling, logic, simulated}] '
    + 'one per feeling in q2 and q4; q6 {answer, simulated} reservations. origin is rolled or reported. An agent sets simulated: true. '
    + 'next_move answers an `example`.' },
  rolls: { type: 'array', description: 'Open Up, only when not using `roll`: exactly two, [desired, present], each {die, faceId, dieSha, method, result: {grammar: [three words]}}.' },
}

/** Length limits and closed-object marks are the server's to check; a chat reading the list does not act on them. */
const CHECKED_HERE = new Set(['minLength', 'maxLength', 'minItems', 'maxItems', 'additionalProperties'])
function slim(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(slim)
  if (!node || typeof node !== 'object') return node
  return Object.fromEntries(Object.entries(node).filter(([k]) => !CHECKED_HERE.has(k)).map(([k, v]) => [k, slim(v)]))
}

/** log_move's move-record fields, published from the one rule module's Zod schema so the list and the rules agree (NPG-15). */
const RECORD_PROPS: Record<string, unknown> = (() => {
  const all = (z.toJSONSchema(MoveRecordSchema) as { properties?: Record<string, unknown> }).properties ?? {}
  return Object.fromEntries(MOVE_RECORD_FIELDS.filter(k => all[k]).map(k => [k, SHORT_FORM[k] ?? slim(all[k])]))
})()
export const LOG_MOVE_RULES_NOTE = ' Each move carries what the board\'s one rule module asks (next_move names it): Wake Up cites, '
  + 'Open Up all six unpacking questions (an agent\'s q2 and q4 rolled from two die rolls), Clean Up its block, Grow Up what it '
  + 'builds, Show Up what it shows. A move out of order, or missing what it must carry, is refused before anything is written.'

/** The native EA d20 roll (agent-first-ea-d20-native-roll-author-ruling-001): no separate tool, a field of log_move. */
export const LOG_MOVE_ROLL_PROPERTY = {
  type: 'boolean',
  description: 'Open Up only. true: the server rolls the Emotional Alchemy d20 twice (desired, then present), stores a receipt for '
    + 'each, and fills q2 and q4 with the rolled feelings, marked rolled. Send no rolls of your own. Calling again on the same '
    + 'ticket and frame replays the same two receipts (a dry call rolls too, so you can write q5 for the rolled feelings '
    + 'before the live call); there is no third roll. Agents roll first; a player rolls once unlocked. A roll mints nothing.',
}

export type ToolMeta = {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

export const LOG_MOVE_BAR_PROPERTY = {
  type: 'string',
  description: 'Optional id of the BAR the move made with create_custom_bar. The record cites the BAR, and the graph links the move record to the BAR and the BAR to its colorless vibeulon.',
}

export const MINTED_KIND_DOC = 'minted (BAR to the colorless vibeulon it minted), '

export function withMoveBarTools<T extends ToolMeta>(tools: T[]): ToolMeta[] {
  // NPG-15: next_move joins the list here (dispatched by loop-tools.ts), beside the work-loop tools it does not belong to:
  // it is read only, and they each write a claim stage. Terminal attribution reconciliation joins beside it: it writes
  // only a context receipt and never claims, reopens or awards.
  const joined = [NEXT_MOVE_TOOL, RECONCILE_TERMINAL_TOOL].filter(t => !tools.some(x => x.name === t.name))
  const withNext: ToolMeta[] = joined.length ? [...tools, ...joined] : tools
  return withNext.map((tool): ToolMeta => {
    if (tool.name === 'log_move' && tool.inputSchema?.properties && !('cites' in tool.inputSchema.properties)) {
      return {
        ...tool,
        description: (tool.description ?? '') + LOG_MOVE_RULES_NOTE,
        inputSchema: { ...tool.inputSchema, properties: { ...tool.inputSchema.properties, bar: LOG_MOVE_BAR_PROPERTY, roll: LOG_MOVE_ROLL_PROPERTY, ...RECORD_PROPS } },
      }
    }
    if (tool.name === 'graph_neighbors' && typeof tool.description === 'string'
      && !tool.description.includes(MINTED_KIND_DOC)) {
      const at = tool.description.indexOf('minted_by (')
      const end = at >= 0 ? tool.description.indexOf(', ', at) : -1
      if (end > at) {
        const description = tool.description.slice(0, end + 2) + MINTED_KIND_DOC + tool.description.slice(end + 2)
        return { ...tool, description }
      }
    }
    return tool
  })
}
