/**
 * @file One call to award a vibeulon: a felt shift reported about a piece of work becomes a small BAR record that cites
 * the work, holds the reported charge, and lists a vibeulon held by the person who felt it, when the shift mints one.
 * @description Wendell, 2026-12-16 (main chat): "make it more ergonomic to award vibeulons to my personal sourcecred
 * graph". Before this, the only way was to rewrite a whole record through post_board_docs with a hand-built
 * provenance.charge (vector syntax, ISO time, reporter kind) and a hand-named vibeulon, overwriting the record awarded.
 *
 * The award never touches the work it is about: it is a new record that cites it, so the lineage is appended, not
 * rewritten. Whether it mints is the rule already in charge.ts (mintsVibeulon, Wendell 2026-12-12 and 13: a real
 * player's dissatisfaction dropping by more than 2, or satisfaction rising). An award whose shift does not mint still
 * lands as a BAR with its charge, so the energy shows in the graph either way. The vibeulon names its holder, so the
 * graph walks from `person:<player id>` to every vibeulon that person holds (edge `held_by`, src/lib/board/edges.ts).
 *
 * Wendell, 2026-12-16 (Council Board row vibeulon-award-agent-holder-1): "The agent that did the work gets the
 * vibeulon." So when an agent did the work, the vibeulon your felt shift mints is held by that agent
 * (`person:agent:<name>`): the shift is still yours, and it is what gives the agent's vibeulon its value (his Dec 12
 * words). When no agent did the work, the person who felt the shift holds it.
 * Pure: no database, no language model.
 */
import { createHash } from 'node:crypto'
import { chargeErrors, mintsVibeulon, type Charge, type Reading, type ReporterKind, type VibeulonEntry } from './charge'
import { edgesOfRecord, nodeId, type Edge } from './edges'

/** The node types an award may be about: the work a felt shift can follow. */
export const AWARD_TARGETS = ['record', 'ticket', 'row', 'quest', 'bar'] as const

const CHANNELS = ['fear', 'anger', 'sadness', 'joy', 'neutrality'] as const

export interface AwardInput {
  /** The work the shift is about: `record:<id>`, `ticket:<id>`, `row:<id>`, `quest:<id>`, `bar:<id>`, or a bare record id. */
  target: string
  dissatisfaction?: unknown
  satisfaction?: unknown
  /** The full vector (`fear:dissatisfied->joy:satisfied`), or `channel` for one channel, or `from` and `to`. */
  vector?: unknown
  channel?: unknown
  from?: unknown
  to?: unknown
  /** What happened, in the reporter's own words. Kept as the award's text. */
  note?: unknown
  /** Who felt the shift. A player has a soma; an agent does not and cannot report one (charge.ts). */
  reporter: { kind: ReporterKind; id: string }
  /** When (ISO 8601). */
  at: string
  /** The agent that did the work, when one did: it holds the vibeulon. A lane (`claude`, `chatgpt`) or an agent's name. */
  agent?: string | null
}

export interface Award {
  docId: string
  data: Record<string, unknown>
  charge: Charge
  /** True when the shift mints a vibeulon under the standing rule. */
  mints: boolean
  /** Why it does or does not mint, in a sentence. */
  why: string
  vibeulon: (VibeulonEntry & { holder: string }) | null
  /** The node the work is, and the node the holder is. */
  target: string
  holder: string | null
  /** The links the graph gains when it lands. */
  edges: Edge[]
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const reading = (v: unknown): Reading | null | 'bad' => {
  if (v === undefined || v === null) return null
  return Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1]) ? [v[0], v[1]] : 'bad'
}
const word = (v: unknown) => (typeof v === 'string' ? v.trim().toLowerCase() : '')

/** The target as a typed node, or null when it names a type an award cannot be about. */
export function awardTarget(raw: string): string | null {
  const v = raw.trim()
  if (!v || /\s/.test(v)) return null
  const n = nodeId(v, 'record')
  const type = n.slice(0, n.indexOf(':'))
  return (AWARD_TARGETS as readonly string[]).includes(type) && n.length > type.length + 1 ? n : null
}

/**
 * The vector, from a full vector string, one channel, or a from and to channel. The altitudes follow the shift: the
 * start is dissatisfied when dissatisfaction was reported, else neutral; the end is satisfied when satisfaction rose or
 * dissatisfaction fell, else neutral.
 */
export function awardVector(input: Pick<AwardInput, 'vector' | 'channel' | 'from' | 'to'>, d: Reading | null, s: Reading | null): string | null {
  if (typeof input.vector === 'string' && input.vector.trim()) return input.vector.trim().toLowerCase()
  const one = word(input.channel)
  const from = word(input.from) || one, to = word(input.to) || one
  if (!(CHANNELS as readonly string[]).includes(from) || !(CHANNELS as readonly string[]).includes(to)) return null
  const start = d ? 'dissatisfied' : 'neutral'
  const end = (s && s[1] > s[0]) || (d && d[1] < d[0]) ? 'satisfied' : 'neutral'
  return `${from}:${start}->${to}:${end}`
}

/** An agent's name as a holder id: lower case, letters, digits, dot, dash and underscore. */
export function agentHolder(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)
  return n ? `agent:${n}` : null
}

/**
 * The agent that made a board document, read from the stamp on its first save (src/lib/board/author.ts): the `by`
 * label when the caller gave one, the connector's host for an OAuth sign-in (chatgpt.com reads as chatgpt, claude.ai
 * as claude), `claude` for a session write, and `council-agent` for the council token with no label. Null for his own
 * tap on the board page, or a stamp it cannot read.
 */
export function agentOfSource(source: string | null | undefined): string | null {
  const s = (source ?? '').trim()
  if (!s || s === 'board') return null
  const by = s.match(/ by (\S+)$/)
  if (by) return by[1].split('~')[0] || null
  if (s === 'session') return 'claude'
  const oauth = s.match(/^mcp:oauth:[^@\s]+@(\S+)$/)
  if (oauth) {
    const host = oauth[1].toLowerCase()
    if (/(^|\.)(chatgpt\.com|openai\.com)$/.test(host)) return 'chatgpt'
    if (/(^|\.)(claude\.ai|anthropic\.com)$/.test(host)) return 'claude'
    return host
  }
  if (s === 'mcp:council-token') return 'council-agent'
  return null
}

/** The award's id: the same report about the same work on the same day is the same award, so a repeat writes nothing new. */
export function awardId(target: string, c: Pick<Charge, 'vector' | 'reporter' | 'shift' | 'at'>, note: string): string {
  const day = c.at.slice(0, 10)
  const hash = createHash('sha256')
    .update(JSON.stringify([target, c.reporter.kind, c.reporter.id, c.vector, c.shift ?? null, day, note]))
    .digest('hex').slice(0, 10)
  const slug = target.slice(target.indexOf(':') + 1).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  return `award-${slug}-${day}-${hash}`
}

function whyOf(c: Charge, mints: boolean): string {
  if (c.reporter.kind !== 'player') return 'Only a real player reports a felt shift that mints; this lands as a charge with no vibeulon.'
  const d = c.shift?.dissatisfaction, s = c.shift?.satisfaction
  if (mints) {
    const parts: string[] = []
    if (d && d[0] - d[1] > 2) parts.push(`dissatisfaction dropped ${d[0] - d[1]} (from ${d[0]} to ${d[1]}), more than 2`)
    if (s && s[1] > s[0]) parts.push(`satisfaction rose ${s[1] - s[0]} (from ${s[0]} to ${s[1]})`)
    return `It mints: ${parts.join(', and ')}.`
  }
  const parts: string[] = []
  if (d) parts.push(d[1] < d[0] ? `dissatisfaction dropped ${d[0] - d[1]}, which is not more than 2` : 'dissatisfaction did not drop')
  if (s) parts.push('satisfaction did not rise')
  return `No vibeulon: ${parts.join(', and ')}. It still lands as a BAR with its charge.`
}

/** Build the award, or say why it cannot be built. */
export function buildAward(input: AwardInput): { ok: true; award: Award } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const target = typeof input.target === 'string' ? awardTarget(input.target) : null
  if (!target) errors.push(`target is the work the shift is about: ${AWARD_TARGETS.map(t => `${t}:<id>`).join(', ')}, or a bare record id`)
  const d = reading(input.dissatisfaction), s = reading(input.satisfaction)
  if (d === 'bad') errors.push('dissatisfaction is [before, after], two numbers')
  if (s === 'bad') errors.push('satisfaction is [before, after], two numbers')
  const dr = d === 'bad' ? null : d, sr = s === 'bad' ? null : s
  if (!dr && !sr && d !== 'bad' && s !== 'bad') errors.push('an award reports dissatisfaction or satisfaction as [before, after]')
  const vector = awardVector(input, dr, sr)
  if (!vector) errors.push(`name the vector (fear:dissatisfied->joy:satisfied), or channel, or from and to: one of ${CHANNELS.join(', ')}`)
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > 4000) errors.push('note is at most 4000 characters')
  if (errors.length) return { ok: false, errors }

  const charge: Charge = {
    vector: vector!,
    source: 'reported',
    reporter: input.reporter,
    at: input.at,
    shift: { ...(dr ? { dissatisfaction: dr } : {}), ...(sr ? { satisfaction: sr } : {}) },
  }
  const bad = chargeErrors(charge)
  if (bad.length) return { ok: false, errors: bad }

  const mints = mintsVibeulon(charge)
  const docId = awardId(target!, charge, note)
  const agent = typeof input.agent === 'string' ? agentHolder(input.agent) : null
  const holderId = agent ?? (input.reporter.kind === 'player' ? input.reporter.id : null)
  const holder = holderId ? nodeId(holderId, 'person') : null
  const vibeulon = mints && holderId ? { id: `${docId}-v1`, vested: false, holder: holderId } : null
  const shiftLine = [
    dr ? `dissatisfaction ${dr[0]} to ${dr[1]}` : '',
    sr ? `satisfaction ${sr[0]} to ${sr[1]}` : '',
  ].filter(Boolean).join(', ')
  const body = [
    `# Charge reported on ${target}`,
    '',
    `${input.reporter.kind} ${input.reporter.id} reported ${shiftLine} (${charge.vector}) on ${input.at.slice(0, 10)}.`,
    note ? `\n${note}` : '',
    '',
    whyOf(charge, mints),
    vibeulon && agent ? `The agent that did the work, ${agent.slice('agent:'.length)}, holds the vibeulon.` : '',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const data: Record<string, unknown> = {
    kind: 'bar',
    path: `board/awards/${docId}.md`,
    title: `Charge on ${target}`,
    body,
    links: [{ to: target, kind: 'cites' }],
    provenance: { charge, ...(vibeulon ? { vibeulons: [vibeulon] } : {}) },
  }
  return {
    ok: true,
    award: { docId, data, charge, mints, why: whyOf(charge, mints), vibeulon, target: target!, holder, edges: edgesOfRecord(docId, data) },
  }
}
