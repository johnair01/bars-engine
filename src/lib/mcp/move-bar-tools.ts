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

/**
 * The nested fields in words. Every chat that loads the tool list pays for each character, and spelled out
 * these were over 4,000 of log_move's. next_move answers `example` with the shape filled in, schemas/moves/ holds it
 * whole, and parseMoveRecord still checks every field.
 */
const SHORT_FORM: Record<string, { type: string; description: string }> = {
  unpacking: { type: 'object', description: 'Open Up, all six: q1 {answer, sources} what to create; q2 [{feeling, origin}] feelings wanted; q3, as q1, what is true now; q4, as q2, feelings now; q5 [{feeling, logic, simulated}] one per feeling; q6 {answer, simulated} reservations. origin: rolled or reported. An agent sets simulated: true.' },
  rolls: { type: 'array', description: 'Open Up without `roll`: [desired, present], each {die, faceId, dieSha, method, result: {grammar: [three words]}}.' },
  cites: { type: 'array', description: 'Wake Up: the ids it found (ticket, record, BAR or contract).' },
  skipped: { type: 'array', description: 'Clean Up or Grow Up passed over: {move, reason}.' },
  exemptions: { type: 'array', description: 'Wake Up or Open Up: Clean Up or Grow Up exempted ahead, {move, reason}.' },
  frame: { type: 'string', description: 'root (the default) or bar:<id>. A picked Show Up returns its frame; further work opens a child.' },
  parentFrame: { type: 'string', description: 'First move in a new frame: the open frame it nests in.' },
  reached: { type: 'string', description: 'Show Up stage: planted (built), watered (tested), ripened (live), picked (used).' },
  shows: { type: 'array', description: 'Show Up: pull request links, live pages or check commands with their exit status.' },
  proposedVibeulons: { type: 'array', description: 'What a rolled Open Up suggests, each origin: rolled. Mints nothing.' },
  plot: { type: 'object', description: `Open Up: {domain, campaign}. domain: ${DOMAINS.join(', ')}. campaign: a ticket, record, BAR or goal id.` },
  options: { type: 'array', description: 'Open Up: every option, each {option, state, why}. state: offered, chosen, folded or parked.' },
  chosenBy: { type: 'object', description: 'Open Up: {by, source} of who chose. by: person, record, roll or agent. source: where said.' },
  answeredBy: { type: 'object', description: 'Open Up: {q1: {by, source}, ...}. An agent names q1 and q3.' },
  socratic: { type: 'array', description: 'Open Up: each {question, answer, gave: {by, source}}.' },
  feedings: { type: 'array', description: `Grow Up: each {face, compost, capability, seen}. face: ${FACES.join(', ')}. compost: Clean Up record or BAR. capability: new ability.` },
  interview: { type: 'object', description: 'Open Up alternative, verified by owner sign-in. Chat: source, sessionId, answersRecord, answersBodySha, chargeRow, reportedFeelings, approvalRecord, approvalBodySha, goal, assent. Ouroboros: statePath, stateSha, revision, goal/approval. decision: approve, artifactShown: true.' },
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
export const LOG_MOVE_RULES_NOTE = ' next_move names required fields. Open Up: interview or six questions/rolls. Missing or out-of-order fields are refused.'

/** The native EA d20 roll (agent-first-ea-d20-native-roll-author-ruling-001): no separate tool, a field of log_move. */
export const LOG_MOVE_ROLL_PROPERTY = {
  type: 'boolean',
  description: 'Open Up only: true rolls server EA d20 twice (desired, present), saves receipts and fills q2/q4. No caller rolls. Dry rolls too; replays for ticket/frame, no third roll. Agents roll first; players once unlocked. No mint.',
}

export type ToolMeta = {
  name: string
  description?: string
  inputSchema?: { properties?: Record<string, unknown> }
}

export const LOG_MOVE_BAR_PROPERTY = {
  type: 'string',
  description: 'BAR ID from create_custom_bar; graph links move, BAR, colorless vibeulon.',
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
