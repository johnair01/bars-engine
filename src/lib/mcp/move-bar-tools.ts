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

/** Keep the transport shape for required receipts. A description alone is not a callable argument in every MCP client.
 * The rule module remains the validator; these compact shapes let clients submit what next_move requires.
 */
const gave = { type: 'object', properties: { by: { type: 'string', enum: ['person', 'record', 'roll', 'agent'] }, source: { type: 'string' } }, required: ['by'] }
const answer = { type: 'object', properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'string' } } }, required: ['answer', 'sources'] }
const charge = { type: 'array', items: { type: 'object', properties: { feeling: { type: 'string' }, origin: { type: 'string', enum: ['rolled', 'reported'] }, superseded: { type: 'boolean' } }, required: ['feeling', 'origin'] } }
const SHORT_FORM: Record<string, Record<string, unknown>> = {
  unpacking: { type: 'object', description: 'Open Up: six questions. Agents use server rolls for q2/q4 and simulate q5/q6.', properties: {
    q1: answer, q2: charge, q3: answer, q4: charge,
    q5: { type: 'array', items: { type: 'object', properties: { feeling: { type: 'string' }, logic: { type: 'string' }, simulated: { type: 'boolean' } }, required: ['feeling', 'logic'] } },
    q6: { type: 'object', properties: { answer: { type: 'string' }, simulated: { type: 'boolean' } }, required: ['answer'] },
  // q2/q4 are filled by the server when roll:true; the rule module requires them in the final receipt.
  }, required: ['q1', 'q3', 'q5', 'q6'] },
  rolls: { type: 'array', description: 'Open Up without `roll`: [desired, present], each {die, faceId, dieSha, method, result: {grammar: [three words]}}.' },
  cites: { type: 'array', description: 'Wake Up: the ids it found (ticket, record, BAR or contract).' },
  skipped: { type: 'array', description: 'Clean Up or Grow Up passed over: {move, reason}.' },
  exemptions: { type: 'array', description: 'Wake Up or Open Up: Clean Up or Grow Up exempted ahead, {move, reason}.' },
  frame: { type: 'string', description: 'root (the default) or bar:<id>. A picked Show Up returns its frame; further work opens a child.' },
  parentFrame: { type: 'string', description: 'First move in a new frame: the open frame it nests in.' },
  reached: { type: 'string', description: 'Show Up: planted (built), watered (tested and shown), ripened (live) or picked (used, and how it landed is known).' },
  shows: { type: 'array', description: 'Show Up: pull request links, live pages or check commands with their exit status.' },
  proposedVibeulons: { type: 'array', description: 'What a rolled Open Up suggests, each origin: rolled. Mints nothing.' },
  plot: { type: 'object', description: 'Open Up: the seed’s domain and campaign.', properties: {
    domain: { type: 'string', enum: [...DOMAINS] }, campaign: { type: 'string' },
  }, required: ['domain', 'campaign'] },
  options: { type: 'array', description: 'Open Up: options and their disposition.', items: { type: 'object', properties: {
    option: { type: 'string' }, state: { type: 'string', enum: ['offered', 'chosen', 'folded', 'parked'] }, why: { type: 'string' },
  }, required: ['option', 'state', 'why'] } },
  chosenBy: { ...gave, description: 'Open Up: who chose an option; name the source for a person.' },
  answeredBy: { type: 'object', description: 'Open Up: who gave each answer; an agent names q1 and q3.', properties:
    Object.fromEntries(['q1', 'q2', 'q3', 'q4', 'q5', 'q6'].map(q => [q, gave])) },
  socratic: { type: 'array', description: 'Open Up: optional questions and answer provenance.', items: { type: 'object', properties: {
    question: { type: 'string' }, answer: { type: 'string' }, gave,
  }, required: ['question', 'answer', 'gave'] } },
  feedings: { type: 'array', description: 'Grow Up: face, composted weed and new capability.', items: { type: 'object', properties: {
    face: { type: 'string', enum: [...FACES] }, compost: { type: 'string' }, capability: { type: 'string' }, seen: { type: 'string' },
  }, required: ['face', 'compost', 'capability'] } },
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
export const LOG_MOVE_RULES_NOTE = ' next_move names what each move carries. A move out of order, or missing any of it, is refused before anything is written.'

/** The native EA d20 roll (agent-first-ea-d20-native-roll-author-ruling-001): no separate tool, a field of log_move. */
export const LOG_MOVE_ROLL_PROPERTY = {
  type: 'boolean',
  description: 'Open Up. true: the server rolls the Emotional Alchemy d20 twice (desired, then present) and fills q2 and q4. A dry call '
    + 'rolls too, so q5 can be written; calling again replays the same two. Agents roll first; a player rolls once unlocked. Mints nothing.',
}

export type ToolMeta = {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

export const LOG_MOVE_BAR_PROPERTY = {
  type: 'string',
  description: 'The BAR the move made with create_custom_bar. The graph links the record to it, and it to its colorless vibeulon.',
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
