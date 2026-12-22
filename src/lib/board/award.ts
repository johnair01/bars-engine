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
 *
 * Wendell, 2026-12-22 (Council Board row ea-charge-yield-1): "One vibeulon for each point, so +3 gives three." Each is
 * its own numbered entry, the way the store's earlier +3 and +5 awards are kept.
 * Pure: no database, no language model.
 */
import { createHash } from 'node:crypto'
import { chargeErrors, chargeOf, mintsVibeulon, sameChange, shiftChange, type Charge, type Reading, type ReporterKind, type VibeulonEntry } from './charge'
import { elementDef, elementOfFeeling, type Element } from '../cultivation/contract'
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
  /** The change in one number, as the player gave it ("+3 poignance" is delta 3, emotion poignance). Needs `emotion` and `event`. */
  delta?: unknown
  /** The feeling the delta is of. A satisfied feeling moves satisfaction, a dissatisfied one moves dissatisfaction. */
  emotion?: unknown
  /** The moment the charge was given in, as a node like `target`. One event and one feeling settle once, whatever the day. */
  event?: unknown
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
  /** One for each point satisfaction rose, numbered -v1, -v2 and on. Empty when the shift mints none. */
  vibeulons: (VibeulonEntry & { holder: string })[]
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

export interface Feeling { name: string; element: Element; channel: string; side: 'satisfaction' | 'dissatisfaction' }

/** The feeling a word names, with its channel and side: Poignance is sadness satisfied, Despair is sadness dissatisfied. */
export function feelingOf(raw: unknown): Feeling | null {
  const w = word(raw).split('-')[0]
  for (const state of ['satisfied', 'dissatisfied'] as const) {
    const element = elementOfFeeling(w, state)
    if (!element) continue
    const def = elementDef(element)
    return { name: def[state].name, element, channel: def.channel, side: state === 'satisfied' ? 'satisfaction' : 'dissatisfaction' }
  }
  return null
}

/** The feeling a charge settles, named or read off its vector: where it landed when satisfaction moved, else where it began. */
export function settledFeeling(c: Charge): string {
  if (c.emotion) return c.emotion
  const [from, to] = c.vector.split('->').map(p => p.split(':')[0])
  const up = shiftChange(c).satisfaction !== null
  const el = ({ fear: 'metal', anger: 'fire', sadness: 'water', joy: 'wood', neutrality: 'earth' } as Record<string, Element>)[up ? to : from]
  return el ? elementDef(el)[up ? 'satisfied' : 'dissatisfied'].name : (up ? to : from)
}

/** The id of the one award an event and a feeling can have, for one person. The amount is left out, so two amounts collide. */
export function eventAwardId(event: string, reporterId: string, feeling: string): string {
  const hash = createHash('sha256').update(JSON.stringify([event, reporterId, feeling.toLowerCase()])).digest('hex').slice(0, 10)
  const slug = event.slice(event.indexOf(':') + 1).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60)
  return `award-${slug}-${feeling.toLowerCase()}-${hash}`
}

export type PriorSettlement = { state: 'none' } | { state: 'settled' | 'conflict'; docId: string; why: string }

/**
 * Whether this charge already settled. `docs` are the stored records that could hold it: the award at this id, the event's
 * own record, and earlier awards about the same work. An equal report is a replay and settles nothing more. A different
 * amount for the same event and feeling is a conflict, and the person who felt it says which stands.
 */
export function priorSettlement(award: Pick<Award, 'docId' | 'charge'>, docs: { docId: string; data: Record<string, unknown> }[]): PriorSettlement {
  const c = award.charge, feeling = settledFeeling(c)
  for (const { docId, data } of docs) {
    const old = chargeOf(data)
    if (docId === award.docId) {
      if (old && sameChange(old, c)) return { state: 'settled', docId, why: `${docId} already settled this charge.` }
      return { state: 'conflict', docId, why: `${docId} already settled ${feeling} for ${c.event ?? 'this work'} with a different change. The person who felt it says which one stands.` }
    }
    if (!c.event) continue
    const prov = (data.provenance ?? {}) as { vibeulons?: { id?: unknown; emotion?: unknown }[] }
    const held = Array.isArray(prov.vibeulons) ? prov.vibeulons.find(v => v && feelingOf(v.emotion)?.name === feeling) : undefined
    if (`record:${docId}` === c.event && held) return { state: 'settled', docId, why: `${docId} already lists a ${feeling} vibeulon (${String(held.id)}).` }
    // An award from before events were kept: the same person, feeling and change on the same work is the same charge.
    if (docId.startsWith('award-') && old && !old.event && old.reporter.id === c.reporter.id && settledFeeling(old) === feeling && sameChange(old, c))
      return { state: 'settled', docId, why: `${docId} already settled this charge, before awards named their event.` }
  }
  return { state: 'none' }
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
  const dr = c.shift?.dissatisfaction, sr = c.shift?.satisfaction
  const { dissatisfaction: d, satisfaction: s } = shiftChange(c)
  const read = (r?: Reading) => (r ? ` (from ${r[0]} to ${r[1]})` : '')
  if (mints) {
    const parts: string[] = []
    if (d !== null && d < -2) parts.push(`dissatisfaction dropped ${-d}${read(dr)}, more than 2`)
    if (s !== null && s > 0) parts.push(`satisfaction rose ${s}${read(sr)}`)
    return `It mints: ${parts.join(', and ')}.`
  }
  const parts: string[] = []
  if (d !== null) parts.push(d < 0 ? `dissatisfaction dropped ${-d}, which is not more than 2` : 'dissatisfaction did not drop')
  if (s !== null) parts.push('satisfaction did not rise')
  return `No vibeulon: ${parts.join(', and ')}. It still lands as a BAR with its charge.`
}

/** More points than this in one award reads as a slip of the keyboard, and is refused before anything is listed. */
const MOST_POINTS = 100

/**
 * How many vibeulons a shift gives: one for each whole point satisfaction rose. A rise under one point still gives one,
 * as any rise always has. A drop in dissatisfaction on its own still gives one: the ruling was about points gained.
 */
export function vibeulonCount(c: Charge): number {
  if (!mintsVibeulon(c)) return 0
  return Math.max(1, Math.floor((shiftChange(c).satisfaction ?? 0) + 1e-9))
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
  const given = input.delta !== undefined && input.delta !== null
  const delta = given && isNum(input.delta) ? input.delta : null
  if (given && delta === null) errors.push('delta is one number, the change the player gave, e.g. 3')
  const feeling = input.emotion === undefined || input.emotion === null ? null : feelingOf(input.emotion)
  if (input.emotion !== undefined && input.emotion !== null && !feeling) errors.push('emotion is one of the ten feelings, e.g. Triumph, Poignance or Despair')
  if (given && !feeling && (input.emotion === undefined || input.emotion === null)) errors.push('a delta names its emotion, e.g. Poignance')
  const hasEvent = input.event !== undefined && input.event !== null
  const event = typeof input.event === 'string' ? awardTarget(input.event) : null
  if (hasEvent && !event) errors.push(`event is the moment the charge was given in: ${AWARD_TARGETS.map(t => `${t}:<id>`).join(', ')}, or a bare record id`)
  if (given && !hasEvent) errors.push('a delta names its event, so the same charge never settles twice')
  if (!given && !dr && !sr && d !== 'bad' && s !== 'bad') errors.push('an award reports dissatisfaction or satisfaction as [before, after], or a delta with its emotion and event')
  const named = [input.vector, input.channel, input.from, input.to].some(v => typeof v === 'string' && v.trim())
  // The vector needs a from and to state. For a bare delta those follow its sign and the award convention; the readings stay absent.
  const asRead: Reading | null = delta === null ? null : [0, delta]
  const vector = awardVector(feeling && !named ? { channel: feeling.channel } : input,
    dr ?? (feeling?.side === 'dissatisfaction' ? asRead : null), sr ?? (feeling?.side === 'satisfaction' ? asRead : null))
  if (feeling && named && vector && !vector.split('->').some(p => p.startsWith(`${feeling.channel}:`)))
    errors.push(`${feeling.name} is ${feeling.channel}, and the vector ${vector} does not touch it`)
  if (!vector) errors.push(`name the vector (fear:dissatisfied->joy:satisfied), or channel, or from and to: one of ${CHANNELS.join(', ')}`)
  const note = typeof input.note === 'string' ? input.note.trim() : ''
  if (note.length > 4000) errors.push('note is at most 4000 characters')
  if (errors.length) return { ok: false, errors }

  const charge: Charge = {
    vector: vector!,
    source: 'reported',
    reporter: input.reporter,
    at: input.at,
    shift: { ...(dr ? { dissatisfaction: dr } : {}), ...(sr ? { satisfaction: sr } : {}),
      ...(delta !== null && feeling ? { delta: { [feeling.side]: delta } } : {}) },
    ...(feeling ? { emotion: feeling.name } : {}),
    ...(event ? { event } : {}),
    ...(delta !== null && !dr && !sr ? { basis: 'The player gave the change in one number. No before or after reading was given; the vector\'s states follow the award convention.' } : {}),
  }
  const bad = chargeErrors(charge)
  if (bad.length) return { ok: false, errors: bad }

  const count = vibeulonCount(charge), mints = count > 0
  if (count > MOST_POINTS) return { ok: false, errors: [`a rise of ${count} points would list ${count} vibeulons: check the number (at most ${MOST_POINTS})`] }
  const docId = event ? eventAwardId(event, input.reporter.id, settledFeeling(charge)) : awardId(target!, charge, note)
  const agent = typeof input.agent === 'string' ? agentHolder(input.agent) : null
  const holderId = agent ?? (input.reporter.kind === 'player' ? input.reporter.id : null)
  const holder = holderId ? nodeId(holderId, 'person') : null
  const vibeulons = holderId ? Array.from({ length: count }, (_, i) => ({ id: `${docId}-v${i + 1}`, vested: false, holder: holderId })) : []
  const shiftLine = [
    dr ? `dissatisfaction ${dr[0]} to ${dr[1]}` : '',
    sr ? `satisfaction ${sr[0]} to ${sr[1]}` : '',
    delta !== null && feeling ? `${delta > 0 ? '+' : ''}${delta} ${feeling.name}` : '',
  ].filter(Boolean).join(', ')
  const body = [
    `# Charge reported on ${target}`,
    '',
    `${input.reporter.kind} ${input.reporter.id} reported ${shiftLine} (${charge.vector}) on ${input.at.slice(0, 10)}.`,
    note ? `\n${note}` : '',
    '',
    whyOf(charge, mints),
    vibeulons.length ? `It gives ${vibeulons.length} vibeulon${vibeulons.length === 1 ? '' : 's'}.` : '',
    vibeulons.length && agent ? `The agent that did the work, ${agent.slice('agent:'.length)}, holds ${vibeulons.length === 1 ? 'the vibeulon' : 'them'}.` : '',
  ].join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n'
  const data: Record<string, unknown> = {
    kind: 'bar',
    path: `board/awards/${docId}.md`,
    title: `Charge on ${target}`,
    body,
    links: [{ to: target, kind: 'cites' }, ...(event && event !== target ? [{ to: event, kind: 'cites' }] : [])],
    provenance: { charge, ...(vibeulons.length ? { vibeulons } : {}) },
  }
  return {
    ok: true,
    award: { docId, data, charge, mints, why: whyOf(charge, mints), vibeulons, target: target!, holder, edges: edgesOfRecord(docId, data) },
  }
}
