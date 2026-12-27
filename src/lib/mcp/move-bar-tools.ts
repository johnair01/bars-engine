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
  unpacking: { type: 'object', description: 'Open Up, all six: q1 {answer, sources: []} what to create; q2 [{feeling, origin}] feelings '
    + 'wanted; q3, as q1, what is true now; q4, as q2, feelings now; q5 [{feeling, logic, simulated}] one per feeling; '
    + 'q6 {answer, simulated} reservations. origin: rolled or reported. An agent sets simulated: true. next_move answers an `example`.' },
  rolls: { type: 'array', description: 'Open Up without `roll`: [desired, present], each {die, faceId, dieSha, method, result: {grammar: [three words]}}.' },
  cites: { type: 'array', description: 'Wake Up: the ids it found (ticket, record, BAR or contract).' },
  skipped: { type: 'array', description: 'Clean Up or Grow Up passed over: {move, reason}.' },
  exemptions: { type: 'array', description: 'Wake Up or Open Up: Clean Up or Grow Up exempted ahead, {move, reason}.' },
  frame: { type: 'string', description: 'root (the default) or bar:<id>. A picked Show Up returns its frame; further work opens a child.' },
  parentFrame: { type: 'string', description: 'First move in a new frame: the open frame it nests in.' },
  reached: { type: 'string', description: 'Show Up: planted (built), watered (tested and shown), ripened (live) or picked (used, and how it landed is known).' },
  shows: { type: 'array', description: 'Show Up: pull request links, live pages or check commands with their exit status.' },
  proposedVibeulons: { type: 'array', description: 'What a rolled Open Up suggests, each origin: rolled. Mints nothing.' },
  plot: { type: 'object', description: `Open Up: {domain, campaign}. domain: ${DOMAINS.join(', ')}. campaign: a ticket, record, BAR or goal id.` },
  options: { type: 'array', description: 'Open Up: every option, each {option, state, why}. state: offered, chosen, folded or parked.' },
  chosenBy: { type: 'object', description: 'Open Up: {by, source} of who chose. by: person, record, roll or agent. For a person, source is where they said it.' },
  answeredBy: { type: 'object', description: 'Open Up: {q1: {by, source}, ...}, as chosenBy. An agent names q1 and q3.' },
  socratic: { type: 'array', description: 'Open Up: each {question, answer, gave: {by, source}}.' },
  feedings: { type: 'array', description: `Grow Up: each {face, compost, capability, seen}. face: ${FACES.join(', ')}. compost: the Clean Up record or BAR fed. capability: what can be done now.` },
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

/**
 * A chat keeps the tool list it read when it connected. When a deploy adds a field to log_move (batch 9 added feedings,
 * reached, plot, options and answeredBy), a chat that read the older list does not know the field's shape, and its client
 * sends the value as text: `feedings: expected array, received string`. log_move reads such text as the JSON it is, and
 * refuses text that is not, with a message that says the chat's list is stale and how to get the current one.
 */
export const STALE_LIST_RECOVERY = 'Reconnect the Council Board connector, or open a new chat, so the client reads the current tool list.'

/** The JSON type log_move publishes for each move-record field. */
const PUBLISHED_TYPE: Record<string, string | undefined> = Object.fromEntries(
  Object.entries(RECORD_PROPS).map(([k, v]) => [k, (v as { type?: string }).type]))

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

export type StaleArgs =
  | { ok: true; args: Record<string, unknown>; readAsJson: string[] }
  | { ok: false; error: string }

/** Read a move-record field that came as text where the server publishes an array or object. `version` is the server's. */
export function unstaleMoveArgs(args: Record<string, unknown>, version: string): StaleArgs {
  const out: Record<string, unknown> = { ...args }
  const readAsJson: string[] = []
  for (const [field, type] of Object.entries(PUBLISHED_TYPE)) {
    const value = args[field]
    if (typeof value !== 'string' || (type !== 'array' && type !== 'object')) continue
    let parsed: unknown
    try { parsed = JSON.parse(value) } catch { parsed = undefined }
    if (type === 'array' ? Array.isArray(parsed) : isPlainObject(parsed)) {
      out[field] = parsed
      readAsJson.push(field)
      continue
    }
    return { ok: false, error: `log_move: ${field} came as text, and the server takes ${type === 'array' ? 'an array' : 'an object'}. `
      + `This chat's tool list is older than the server's (version ${version}), so the client did not know ${field}'s shape. `
      + `${STALE_LIST_RECOVERY} Nothing was written.` }
  }
  return { ok: true, args: out, readAsJson }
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
