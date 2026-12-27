/**
 * @file Charge in provenance: what makes a stored record a BAR, and what ties BARs together through vibeulons.
 * @description Wendell, 2026-12-12 (main chat and the look-to-BAR research thread):
 * - "A doesn't become a bar until it's bound to a bar." Practices, moves, recipes and looks are assets.
 * - "it doesn't become a bar until one can report the charge it's holding in its provenance."
 * - "A vibeulon being an asset is what ties bars together and allows the asset graph to be legible."
 * - Agents reading research simulate Emotional Alchemy vectors into the initial provenance of the BAR and its vibeulons.
 * - "for a real player a >2 shift in reported dissatisfaction or and increase in satisfaction produces a vibeulon."
 * - "The vibeulons don't 'vest' until the work that they used to buy completes a milestone."
 * - Agents follow a different rule: they "don't have a soma to express charge aside from throughput movement. OR self
 *   purported charge from a human agent." "The satisfaction I feel when the agents do dope transformative work is what
 *   gives their vibeulons charge value."
 *
 * So a record's charge lives in one field, `provenance.charge`, beside the record's text (the body is never touched).
 * Research records stay the BARs: no new record kind and no new BAR type. Everything here is pure, so the rules are
 * tested without a database and work with no language model (the simulated vector comes from the record's type and
 * words, through the quest grammar's own resolver).
 */
import { resolveEmotionalVector } from '@/lib/quest-grammar/emotional-vector-resolver'
import { ELEMENTS, ELEMENT_KEYS, type ElementKey } from '@/lib/quest-grammar/elements'
import { parseVectorString, vectorToString, type EmotionalVector } from '@/lib/quest-grammar/types'

/** Who can report a charge: a real player (has a soma), an agent (has none), or a human reporting for an agent. */
export const REPORTER_KINDS = ['player', 'agent', 'human'] as const
export type ReporterKind = (typeof REPORTER_KINDS)[number]

/** A charge an agent works out while reading is `simulated`; a charge a person reports after a felt shift is `reported`. */
export const CHARGE_SOURCES = ['simulated', 'reported'] as const
export type ChargeSource = (typeof CHARGE_SOURCES)[number]

/** A before and after reading on one scale, as the person reported it. */
export type Reading = [before: number, after: number]

/** One number for each side of a felt shift: what changed, after minus before. Null when nobody reported it. */
export interface ShiftChange { dissatisfaction: number | null; satisfaction: number | null }

export interface Charge {
  /** The Emotional Alchemy vector, in the quest grammar's form: `fear:dissatisfied->joy:satisfied`. */
  vector: string
  source: ChargeSource
  reporter: { kind: ReporterKind; id: string }
  /** When it was reported or simulated (ISO 8601). */
  at: string
  /** What a simulated vector was worked out from, so the guess can be checked against a felt shift later. */
  basis?: string
  /**
   * A player's reported shift: dissatisfaction and satisfaction, each as [before, after], or `delta`, the change they gave
   * in one number. Wendell, 2026-12-21: "The charge given IS the collapsing of the before and after". A delta stands alone:
   * the readings it came from stay absent when nobody gave them, and are never filled in.
   */
  shift?: { dissatisfaction?: Reading; satisfaction?: Reading; delta?: { dissatisfaction?: number; satisfaction?: number } }
  /** The feeling named with the delta, by its channel's own word (Poignance, Triumph). */
  emotion?: string
  /** The node of the moment the charge was given in. One event and one feeling settle once. */
  event?: string
  /** An agent's own charge: the work it moved (throughput), in words. It gives no vibeulon value by itself. */
  throughput?: string
  /** A human's reported satisfaction with an agent's work: the only thing that gives an agent's vibeulon charge value. */
  value?: { satisfaction: number; by: string; at: string }
}

/** A vibeulon a BAR minted, as its provenance lists it: unvested until the work it bought completes a milestone. */
export interface VibeulonEntry {
  id: string
  /** False until the milestone of the work it bought is recorded. */
  vested: boolean
  /** The node of the work it bought (`ticket:…`, `record:…`, a row id), once it buys something. */
  bought?: string
  /** The player who holds it, by player id: who felt the shift that minted it (src/lib/board/award.ts). */
  holder?: string
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const isReading = (v: unknown): v is Reading => Array.isArray(v) && v.length === 2 && isNum(v[0]) && isNum(v[1])
const obj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null

const SIDES = ['dissatisfaction', 'satisfaction'] as const
const same = (a: number, b: number) => Math.abs(a - b) < 1e-9

/** What changed on each side, from the stated delta or else the paired readings. A side nobody reported is null, never 0. */
export function shiftChange(c: Pick<Charge, 'shift'>): ShiftChange {
  const of = (k: (typeof SIDES)[number]) => {
    const r = c.shift?.[k]
    return c.shift?.delta?.[k] ?? (r ? r[1] - r[0] : null)
  }
  return { dissatisfaction: of('dissatisfaction'), satisfaction: of('satisfaction') }
}

/** Whether two reports say the same thing, whichever way each was given: every side both report must match, and one must. */
export function sameChange(a: Pick<Charge, 'shift'>, b: Pick<Charge, 'shift'>): boolean {
  const x = shiftChange(a), y = shiftChange(b)
  const both = SIDES.filter(k => x[k] !== null && y[k] !== null)
  return both.length > 0 && both.every(k => same(x[k]!, y[k]!))
}

/** Why a charge would be refused, or none. */
export function chargeErrors(c: unknown): string[] {
  const o = obj(c)
  if (!o) return ['a charge is an object']
  const errors: string[] = []
  if (typeof o.vector !== 'string' || !parseVectorString(o.vector))
    errors.push('a charge names its vector as channel:altitude->channel:altitude, e.g. fear:dissatisfied->joy:satisfied')
  if (!(CHARGE_SOURCES as readonly unknown[]).includes(o.source)) errors.push(`a charge's source is ${CHARGE_SOURCES.join(' or ')}`)
  const r = obj(o.reporter)
  if (!r || !(REPORTER_KINDS as readonly unknown[]).includes(r.kind) || typeof r.id !== 'string' || !r.id.trim())
    errors.push(`a charge names its reporter: kind (${REPORTER_KINDS.join(', ')}) and id`)
  if (typeof o.at !== 'string' || !ISO.test(o.at)) errors.push('a charge says when, as an ISO time')
  if (o.source === 'simulated') {
    if (r && r.kind !== 'agent') errors.push('only an agent simulates a charge')
    if (typeof o.basis !== 'string' || !o.basis.trim()) errors.push('a simulated charge names its basis')
  }
  if (o.source === 'reported' && r?.kind === 'agent') errors.push('an agent has no soma to report a felt shift: its own charge is throughput')
  if (o.shift !== undefined) {
    const s = obj(o.shift)
    const d = s && s.delta !== undefined ? obj(s.delta) : null
    const deltaBad = !!s && s.delta !== undefined && (!d || SIDES.every(k => d[k] === undefined) || SIDES.some(k => d[k] !== undefined && !isNum(d[k])))
    if (deltaBad) errors.push('a shift\'s delta gives dissatisfaction or satisfaction as one number, the change')
    if (!s || (!d && SIDES.every(k => !isReading(s[k]))) || SIDES.some(k => s[k] !== undefined && !isReading(s[k])))
      errors.push('a shift gives dissatisfaction or satisfaction as [before, after], or a delta')
    else if (d) for (const k of SIDES) {
      const r = s[k]
      if (isReading(r) && isNum(d[k]) && !same(r[1] - r[0], d[k]))
        errors.push(`the ${k} readings [${r[0]}, ${r[1]}] change by ${r[1] - r[0]}, but the delta says ${d[k]}: ask the person which one stands`)
    }
  }
  for (const k of ['emotion', 'event'] as const) if (o[k] !== undefined && (typeof o[k] !== 'string' || !(o[k] as string).trim())) errors.push(`${k} is a word or an id`)
  if (o.throughput !== undefined && (typeof o.throughput !== 'string' || !o.throughput.trim())) errors.push('throughput is the work moved, in words')
  if (o.value !== undefined) {
    const v = obj(o.value)
    if (!v || !isNum(v.satisfaction) || typeof v.by !== 'string' || !v.by.trim() || typeof v.at !== 'string' || !ISO.test(v.at))
      errors.push('a value is a human\'s reported satisfaction: satisfaction (a number), by and at')
  }
  return errors
}

/** The record's charge, when its provenance holds a valid one; null otherwise. */
export function chargeOf(data: Record<string, unknown>): Charge | null {
  const c = obj(obj(data.provenance)?.charge)
  return c && chargeErrors(c).length === 0 ? (c as unknown as Charge) : null
}

/** Whether a record is a BAR: its provenance holds a charge someone can report. Until then it is an asset. */
export function isBar(data: Record<string, unknown>): boolean {
  return chargeOf(data) !== null
}

/**
 * Whether a charge mints a vibeulon. A real player's reported shift does when dissatisfaction drops by more than 2
 * (Wendell, Dec 13: "Only when it drops") or satisfaction rises. A simulated vector never does by itself, and an agent's throughput never does.
 */
export function mintsVibeulon(c: Charge): boolean {
  if (c.source !== 'reported' || c.reporter.kind !== 'player' || !c.shift) return false
  const { dissatisfaction: d, satisfaction: s } = shiftChange(c)
  return (d !== null && d < -2) || (s !== null && s > 0)
}

/**
 * Where a vibeulon's charge value comes from: a player's minting shift, or a human's reported satisfaction with an
 * agent's work. Null when nothing gives it value yet (a simulated vector, an agent's throughput alone).
 */
export function chargeValueOf(c: Charge): 'player-shift' | 'human-satisfaction' | null {
  if (mintsVibeulon(c)) return 'player-shift'
  if (c.value && c.reporter.kind !== 'player') return 'human-satisfaction'
  return null
}

/** The vibeulons a record's provenance lists, well-formed ones only. */
export function vibeulonsOf(data: Record<string, unknown>): VibeulonEntry[] {
  const list = obj(data.provenance)?.vibeulons
  if (!Array.isArray(list)) return []
  return list.map(obj).filter((v): v is Record<string, unknown> => !!v && typeof v.id === 'string' && !!v.id.trim())
    .map(v => ({ id: String(v.id).trim(), vested: v.vested === true,
      ...(typeof v.bought === 'string' && v.bought.trim() ? { bought: v.bought.trim() } : {}),
      ...(typeof v.holder === 'string' && v.holder.trim() && !/\s/.test(v.holder.trim()) ? { holder: v.holder.trim() } : {}) }))
}

/** The record's body read as JSON when it is a JSON object; null for prose. */
export function bodyJson(data: Record<string, unknown>): Record<string, unknown> | null {
  if (typeof data.body !== 'string') return null
  const t = data.body.trim()
  if (!t.startsWith('{')) return null
  try { return obj(JSON.parse(t)) } catch { return null }
}

const ID = /[a-z0-9][a-z0-9_]*(?:-[a-z0-9_]+)+/gi
const HEX = /^[0-9a-f]{32,}$/i
const strings = (v: unknown): string[] =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(',') : []).filter((x): x is string => typeof x === 'string').map(x => x.trim()).filter(Boolean)

/**
 * The ids a record says it inherits, in the order it names them: a top-level `inherits`, `provenance.inherits`, a JSON
 * body's `inherits` and its `relations` of an inherit type, and "Inherit" or "Inherits" followed by ids in prose. These
 * are candidates: the write path links only the ids that exist as records, so a hyphenated word is never a link.
 */
export function inheritsOf(docId: string, data: Record<string, unknown>): string[] {
  const out: string[] = []
  const add = (v: string) => { const id = v.trim().replace(/^record:/, ''); if (id && id !== docId && !HEX.test(id) && /-/.test(id) && !out.includes(id)) out.push(id) }
  strings(data.inherits).forEach(add)
  strings(obj(data.provenance)?.inherits).forEach(add)
  const j = bodyJson(data)
  if (j) {
    strings(j.inherits).forEach(add)
    if (Array.isArray(j.relations)) for (const r of j.relations.map(obj))
      if (r && typeof r.type === 'string' && /inherit/i.test(r.type) && typeof r.target === 'string') add(r.target)
  } else if (typeof data.body === 'string') {
    for (const m of data.body.matchAll(/\bInherits?\b:?\s+((?:actual contents of\s+)?[^.\n]{0,600})/gi))
      for (const id of m[1].match(ID) ?? []) add(id.toLowerCase())
  }
  return out
}

/** The words a simulated vector reads: the record's title and its descriptive fields, never hashes or paths. */
function readingText(data: Record<string, unknown>): { title: string; text: string; type: string } {
  const j = bodyJson(data)
  const pick = (o: Record<string, unknown> | null, keys: string[]) =>
    o ? keys.map(k => o[k]).flatMap(v => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === 'string') : []
  const title = typeof data.title === 'string' ? data.title : (typeof j?.title === 'string' ? j.title : '')
  const text = j
    ? pick(j, ['title', 'type', 'facet', 'facets', 'observation', 'intent', 'authority']).join(' ')
    : (typeof data.body === 'string' ? data.body.slice(0, 2000) : '')
  const type = typeof j?.type === 'string' ? j.type : ''
  return { title, text, type }
}

/** The quest grammar's BAR type for a record: `story` or `vibe` when its type says so, else `insight` (research reads as insight). */
export function barTypeOf(data: Record<string, unknown>): 'story' | 'vibe' | 'insight' {
  const { type } = readingText(data)
  return /\bstory\b/i.test(type) ? 'story' : /\bvibe\b/i.test(type) ? 'vibe' : 'insight'
}

/** The element a record's title or facet names as a whole word, when it names exactly one. */
export function elementOf(data: Record<string, unknown>): ElementKey | null {
  const j = bodyJson(data)
  const where = [typeof data.title === 'string' ? data.title : '', ...strings(j?.facet)].join(' ').toLowerCase()
  const found = ELEMENT_KEYS.filter(k => new RegExp(`\\b${k}\\b`).test(where))
  return found.length === 1 ? found[0] : null
}

/**
 * A reading agent's simulated charge for a record, from its type and its own words (Wendell: agents "should be able to
 * generate data based on type"). The vector is data: it makes the record a BAR and gives no vibeulon value. The basis
 * says what it came from, so a later felt shift can confirm or correct it.
 */
export function simulateCharge(docId: string, data: Record<string, unknown>, opts: { agent: string; at: string; throughput?: string }): Charge {
  const { title, text } = readingText(data)
  const barType = barTypeOf(data)
  let v: EmotionalVector = resolveEmotionalVector({ title, description: text, barType })
  const element = elementOf(data)
  const basis = [`type ${barType}`]
  if (element) {
    const ch = ELEMENTS[element].channel
    v = { ...v, channelFrom: ch, channelTo: ch }
    basis.push(`element ${element} named in title or facet`)
  }
  basis.push(`words of ${docId}`)
  return {
    vector: vectorToString(v),
    source: 'simulated',
    reporter: { kind: 'agent', id: opts.agent },
    at: opts.at,
    basis: basis.join('; '),
    ...(opts.throughput ? { throughput: opts.throughput } : {}),
  }
}
