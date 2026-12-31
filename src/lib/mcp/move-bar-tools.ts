/**
 * tools/list metadata for the move-to-BAR-to-vibeulon provenance contract (NPG-14).
 *
 * log_move's handler in council-route-core-b.ts accepts `bar`, and the graph walks the
 * `minted` edge (BAR -> its colorless vibeulon). This adds both facts to the tools/list
 * answer, so an agent reading the tool list finds them.
 */

import { z } from 'zod'
import { NEXT_MOVE_TOOL, RECONCILE_TERMINAL_TOOL } from '@/lib/mcp/loop-tools'
import { DOMAINS, FACES, MoveRecordSchema } from '@/lib/board/move-rules'
import { MOVE_RECORD_FIELDS } from '@/lib/board/move-log'
import { readOldForm, staleLine, STALE_LIST_RECOVERY, type PublishedTypes } from '@/lib/mcp/stale-args'

/** Keep the transport shape for required receipts. A description alone is not a callable argument in every MCP client.
 * The rule module remains the validator; these compact shapes let clients submit what next_move requires.
 */

const gave = { type: 'object', properties: { by: { type: 'string', enum: ['person', 'record', 'roll', 'agent'] }, source: { type: 'string' } }, required: ['by'] }
const answer = { type: 'object', properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } }, required: ['answer', 'sources'] }
const charge = { type: 'array', items: { type: 'object', properties: { feeling: { type: 'string' }, origin: { type: 'string', enum: ['rolled', 'reported'] }, superseded: { type: 'boolean' } }, required: ['feeling', 'origin'] } }
const SHORT_FORM: Record<string, Record<string, unknown>> = {
  unpacking: { type: 'object', properties: {
    q1: answer, q2: charge, q3: answer, q4: charge,
    q5: { type: 'array', items: { type: 'object', properties: { feeling: { type: 'string' }, logic: { type: 'string' }, simulated: { type: 'boolean' } }, required: ['feeling', 'logic'] } },
    q6: { type: 'object', properties: { answer: { type: 'string' }, simulated: { type: 'boolean' } }, required: ['answer'] },
  // q2/q4 are filled by the server when roll:true; the rule module requires them in the final receipt.
  }, required: ['q1', 'q3', 'q5', 'q6'] },
  rolls: { type: 'array' },
  cites: { type: 'array', description: 'Wake Up source ids.' },
  skipped: { type: 'array', description: 'Passed stages: {move, reason}.' },
  exemptions: { type: 'array', description: 'Early: {move, reason}.' },
  frame: { type: 'string', description: 'root or bar:<id>.' },
  parentFrame: { type: 'string', description: 'New frame parent.' },
  reached: { type: 'string', enum: ['planted', 'watered', 'ripened', 'picked'] },
  shows: { type: 'array', description: 'Show Up evidence.' },
  proposedVibeulons: { type: 'array' },
  plot: { type: 'object', properties: {
    domain: { type: 'string', enum: [...DOMAINS] }, campaign: { type: 'string' },
  }, required: ['domain', 'campaign'] },
  options: { type: 'array', items: { type: 'object', properties: {
    option: { type: 'string' }, state: { type: 'string', enum: ['offered', 'chosen', 'folded', 'parked'] }, why: { type: 'string' },
  }, required: ['option', 'state', 'why'] } },
  chosenBy: gave,
  // q2/q4 follow the rolls. q5/q6 may be agent-simulated or unmodified answers relayed with a person's source.
  answeredBy: { type: 'object', properties: { q1: gave, q3: gave, q5: gave, q6: gave } },
  socratic: { type: 'array' },
  feedings: { type: 'array', items: { type: 'object', properties: {
    face: { type: 'string', enum: [...FACES] }, compost: { type: 'string' }, capability: { type: 'string' }, seen: { type: 'string' },
  }, required: ['face', 'compost', 'capability'] } },
  interview: { type: 'object', description: 'Owner-verified Open Up: chat or Ouroboros.' },
}

/** Length limits and closed-object marks are the server's to check; a chat reading the list does not act on them. */
const CHECKED_HERE = new Set(['minLength', 'maxLength', 'minItems', 'maxItems', 'additionalProperties', 'pattern'])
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
export const LOG_MOVE_RULES_NOTE = ' See next_move; interview or rolled unpacking. Invalid moves refuse.'

/** The native EA d20 roll (agent-first-ea-d20-native-roll-author-ruling-001): no separate tool, a field of log_move. */
export const LOG_MOVE_ROLL_PROPERTY = {
  type: 'boolean',
  description: 'Open Up: server rolls and fills q2/q4 even dry; replay reuses receipts; no mint.',
}

export type ToolMeta = {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

export const LOG_MOVE_BAR_PROPERTY = {
  type: 'string',
  description: 'BAR id: links move, BAR and minted vibeulon.',
}

export const MINTED_KIND_DOC = 'minted (BAR to the colorless vibeulon it minted), '

// Keep the callable schema, including each provenance field, within the catalog budget.
// Only trim hints repeated by the field name or next_move; the rule schema remains authoritative.
const COMPACT_HINTS: Record<string, string | null> = {
  ticket: null, result: 'Finding or action.', agent: 'Defaults to claude.', dry: 'False writes.',
  newFact: 'Repeated Wake Up: new fact.', block: null, card: 'EA move ID, e.g. fire_earth.',
  chargeBar: 'Open charge BAR.', builds: 'Show Up: artifact or action.', stillOpen: null,
  buildStarted: 'ISO start; flags late Wake/Open Up.',
}
function compactHints(properties: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(properties).map(([field, value]) => {
    if (!Object.hasOwn(COMPACT_HINTS, field) || !value || typeof value !== 'object') return [field, value]
    const hint = COMPACT_HINTS[field]
    const shape = Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'description'))
    return [field, hint === null ? shape : { ...shape, description: hint }]
  }))
}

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
        inputSchema: { ...tool.inputSchema, properties: compactHints({ ...tool.inputSchema.properties, bar: LOG_MOVE_BAR_PROPERTY, roll: LOG_MOVE_ROLL_PROPERTY, ...RECORD_PROPS }) },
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

/** The stale-list recovery lives in one place (stale-args.ts); log_move holds its published fields to it strictly. */
export { STALE_LIST_RECOVERY } from '@/lib/mcp/stale-args'

/** The JSON type log_move publishes for each move-record field. */
const PUBLISHED_TYPE: PublishedTypes = Object.fromEntries(
  Object.entries(RECORD_PROPS).map(([k, v]) => [k, (v as { type?: string }).type]))

export type StaleArgs =
  | { ok: true; args: Record<string, unknown>; readAsJson: string[] }
  | { ok: false; error: string }

/**
 * log_move, called directly or through tools/call: a move-record field sent as JSON text is read as that JSON, and text
 * that is not the published shape is refused before anything is written, since a move record is checked whole.
 */
export function unstaleMoveArgs(args: Record<string, unknown>, version: string): StaleArgs {
  const old = readOldForm(args, PUBLISHED_TYPE)
  if (old.unread.length) return { ok: false, error: `log_move: ${staleLine(old.unread, version)} Nothing was written.` }
  return { ok: true, args: old.args, readAsJson: old.readAsJson }
}

/** Fields whose names also read as plain words in refusals, so naming them is no sign of a stale list. */
const COMMON_WORDS = new Set(['frame', 'parentFrame'])

/**
 * A refusal that names a move-record field the call did not send gets one line on recovery: a chat that cannot send the
 * field may hold an older tool list. The line is added once, only to refusals, and ahead of the rolls a refused Open Up
 * reports, so that part still ends the text.
 */
export function withStaleHint(text: string, version: string, sent: Iterable<string> = []): string {
  if (text.includes(STALE_LIST_RECOVERY)) return text
  const given = new Set(sent)
  const named = Object.keys(PUBLISHED_TYPE).filter(f => !COMMON_WORDS.has(f) && !given.has(f) && new RegExp(`\\b${f}\\b`).test(text))
  if (!named.length) return text
  const fields = named.length === 1 ? `${named[0]} field` : `${named.slice(0, -1).join(', ')} or ${named.at(-1)} field`
  const hint = ` | If this chat's tool list has no ${fields}, it is older than the server's (version ${version}). ${STALE_LIST_RECOVERY}`
  const rolls = text.indexOf(' | rolled: ')
  return rolls < 0 ? text + hint : text.slice(0, rolls) + hint + text.slice(rolls)
}
