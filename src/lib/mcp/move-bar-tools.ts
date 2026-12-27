/**
 * tools/list metadata for the move-to-BAR-to-vibeulon provenance contract (NPG-14).
 *
 * log_move's handler in council-route-core-b.ts accepts `bar`, and the graph walks the
 * `minted` edge (BAR -> its colorless vibeulon). This adds both facts to the tools/list
 * answer, so an agent reading the tool list finds them.
 */

import { z } from 'zod'
import { NEXT_MOVE_TOOL, RECONCILE_TERMINAL_TOOL } from '@/lib/mcp/loop-tools'
import { MoveRecordSchema, QUESTIONS } from '@/lib/board/move-rules'
import { MOVE_RECORD_FIELDS } from '@/lib/board/move-log'

/**
 * A field as the tool list carries it: without the length limits and closed-object marks, which every chat would pay to
 * read. The server still checks them, and schemas/moves/ publishes them whole.
 */
const LEFT_OUT = new Set(['minLength', 'maxLength', 'maxItems'])
function listed(node: unknown, named = false): unknown {
  if (Array.isArray(node)) return node.map(n => listed(n))
  if (!node || typeof node !== 'object') return node
  // Inside `properties` the keys are field names, so none of them is dropped.
  return Object.fromEntries(Object.entries(node)
    .filter(([k, v]) => named || !(LEFT_OUT.has(k) || (k === 'additionalProperties' && v === false)))
    .map(([k, v]) => [k, listed(v, !named && k === 'properties')]))
}

/** log_move's move-record fields, published from the one rule module's Zod schema so the list and the rules agree (NPG-15). */
const RECORD_PROPS: Record<string, unknown> = (() => {
  const all = (z.toJSONSchema(MoveRecordSchema) as { properties?: Record<string, unknown> }).properties ?? {}
  const fields = Object.fromEntries(MOVE_RECORD_FIELDS.map(k => [k, listed(all[k]) as Record<string, unknown> | undefined]).filter(([, v]) => v)) as Record<string, Record<string, unknown>>
  // One shape repeated six times is sent once, and hand-made rolls, which `roll: true` replaced, name their published shape.
  const { by, source } = (fields.chosenBy as { properties: Record<string, unknown> }).properties
  const { properties: _six, ...answeredBy } = fields.answeredBy
  void _six
  // q4 is shaped as q2, whose descriptions say it once.
  const u = fields.unpacking as { properties: Record<string, Record<string, unknown>> }
  const { feeling } = (u.properties.q4.items as { properties: Record<string, unknown> }).properties
  const q4 = { ...u.properties.q4, items: { type: 'object', properties: { feeling, origin: { enum: ['rolled', 'reported'] }, superseded: { type: 'boolean' } }, required: ['feeling', 'origin'] } }
  return { ...fields, unpacking: { ...u, properties: { ...u.properties, q4 } },
    answeredBy: { ...answeredBy, propertyNames: { enum: QUESTIONS }, additionalProperties: { type: 'object', properties: { by, source }, required: ['by'] } },
    proposedVibeulons: { type: 'array', items: { type: 'object' }, description: 'What a rolled Open Up suggests, each with origin: rolled. Nothing is minted.' },
    rolls: { type: 'array', items: { type: 'object' }, description: 'Prefer roll: true. Otherwise exactly two, [desired, present], shaped as schemas/moves/roll.schema.json.' } }
})()
export const LOG_MOVE_RULES_NOTE = ' next_move names what each move carries; the fields below say which move each belongs to. A move out '
  + 'of order, or missing what it must carry, is refused before anything is written.'

/** The native EA d20 roll (agent-first-ea-d20-native-roll-author-ruling-001): no separate tool, a field of log_move. */
export const LOG_MOVE_ROLL_PROPERTY = {
  type: 'boolean',
  description: 'Open Up only. true: the server rolls the Emotional Alchemy d20 twice (desired, then present), stores a receipt '
    + 'for each, and fills q2 and q4, marked rolled. Send no rolls of your own. A dry call rolls too, so you can write q5 for the '
    + 'rolled feelings; calling again replays the same two. Agents roll first; a player rolls once unlocked. A roll mints nothing.',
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
