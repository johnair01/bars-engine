/**
 * What a press on a card carries: the typed choices of one move, read from the JSON Schema that
 * backend/app/contracts/card_moves.py generates (schemas/moves/card-play.schema.json). The card draws its questions from
 * `PLAY_QUESTIONS` and the server refuses a save `checkPlay` does not pass, so the choices live in the Pydantic models
 * and nowhere else.
 *
 * Wendell, 2026-12-24: "This needs to be pydantically typed. We don't want free text like this. It breaks the game".
 */
import { z } from 'zod'
import { getAlchemyStateMeta } from '@/lib/alchemy/alchemy-graph'
import type { AlchemyState } from '@/lib/alchemy/alchemy-graph'
import { ELEMENT_TOKENS } from '@/lib/ui/card-tokens'
import schema from '../../../../schemas/moves/card-play.schema.json'
import { FEELINGS } from './charge'

type Json = Record<string, unknown>
export interface Choice { v: string; label: string; tint?: string }
/** The lists a card itself holds, which the schema names by `x-source`. */
export const HELD = ['ways', 'parts', 'lines', 'records', 'assets', 'people', 'campaigns'] as const
export type Held = Record<(typeof HELD)[number], Choice[]>

export interface Question {
  name: string
  ask: string
  kind: 'one' | 'many' | 'day'
  choices: Choice[]
  /** The card's own list the values come from, when they are not in the schema. */
  source?: keyof Held
  optional: boolean
  /** Asked, and then needed, only when another answer has this value. */
  when?: Record<string, string>
  /** The column names of a grid of choices, filled row by row. */
  grid?: string[]
  /** The word this answer reads back with: "From frustration". */
  lead?: string
  /** What another answer leaves open here: `legal[thatQuestion][itsValue]` lists the values that go with it. */
  legal?: Record<string, Record<string, string[]>>
}

/** A feeling-state wears its element's colour (UI_COVENANT.md: element is colour). */
const tintOf = (v: string) => {
  const [channel, altitude] = v.split(':')
  return ELEMENT_TOKENS[getAlchemyStateMeta({ channel, altitude } as AlchemyState).element].gem
}

/** A play as saved: `move`, its answers, and the three slots any working move may carry. */
export type Play = { move: string; lane?: string; campaign?: string; own_words?: string } & Record<string, unknown>

const DEFS: Record<string, Json> = Object.fromEntries(
  Object.values((schema as unknown as { $defs: Record<string, Json> }).$defs)
    .filter((d) => (d.properties as Json)?.move && ((d.properties as Json).move as Json).const !== 'aesthetic-feedback')
    .map((d) => [((d.properties as Json).move as Json).const as string, d]))
export const PLAY_IDS = Object.keys(DEFS)

/** The visual card is a dedicated two-face interaction. Its shape comes from the same
 * Pydantic CardPlay schema, while named parts come only from the look actually shown. */
export function checkAesthetic(raw: unknown, parts: Choice[]):
  { play: { move: 'aesthetic-feedback'; marks: { part: string; intent: 'keep' | 'adjust'; satisfaction: number }[];
    charges: { feeling: string; strength: number }[]; own_words?: string } } | { error: string } {
  const defs = (schema as unknown as { $defs: Record<string, Json> }).$defs
  const shape = z.fromJSONSchema({ ...defs.AestheticFeedback, $defs: defs } as never)
  const got = shape.safeParse(raw)
  if (!got.success) {
    const allowed = ((defs.AestheticCharge.properties as Json).feeling as Json).enum as string[]
    const charges = (raw as { charges?: { feeling?: unknown }[] } | null)?.charges
    const missing = Array.isArray(charges) && charges.find(c => typeof c?.feeling === 'string' && !allowed.includes(c.feeling))
    if (missing) return { error: `${String(missing.feeling)} is missing from the typed feeling contract. Keep this card open while it is repaired.` }
    return { error: 'The feedback card needs typed parts, Keep/Adjust and satisfaction from 0 to 5.' }
  }
  const play = got.data as { move: 'aesthetic-feedback'; marks: { part: string; intent: 'keep' | 'adjust'; satisfaction: number }[];
    charges?: { feeling: string; strength: number }[]; own_words?: string }
  const allowed = new Set(parts.map(p => p.v))
  if (play.marks.some(m => !allowed.has(m.part))) return { error: 'This look does not hold that visual part.' }
  if (new Set(play.marks.map(m => m.part)).size !== play.marks.length) return { error: 'Mark each visual part once.' }
  const feelings = new Set(FEELINGS.map(f => f.name))
  if ((play.charges ?? []).some(c => !feelings.has(c.feeling))) return { error: 'Choose a canonical felt charge.' }
  if (new Set((play.charges ?? []).map(c => c.feeling)).size !== (play.charges ?? []).length)
    return { error: 'Charge each feeling once.' }
  return { play: { ...play, charges: play.charges ?? [] } }
}

/** An optional field is `anyOf [the shape, null]` in Pydantic's JSON Schema. */
const inner = (p: Json): Json => (Array.isArray(p.anyOf) ? (p.anyOf as Json[]).find((x) => x.type !== 'null')! : p)

function question(def: Json, name: string): Question {
  const outer = (def.properties as Record<string, Json>)[name]
  const shape = inner(outer)
  const item = shape.type === 'array' ? shape.items as Json : shape
  return {
    name,
    ask: (shape['x-ask'] ?? item['x-ask']) as string,
    kind: shape.type === 'array' ? 'many' : shape.format === 'date' ? 'day' : 'one',
    choices: ((item['x-choices'] ?? []) as (Choice & { note: string | null })[]).map(({ v, label }) => ({ v, label, ...(item['x-grid'] ? { tint: tintOf(v) } : {}) })),
    ...(item['x-source'] ? { source: item['x-source'] as keyof Held } : {}),
    // A card that holds answers always needs one picked, so an optional `ways` is optional only on a card with none.
    optional: !(def.required as string[]).includes(name) && item['x-source'] !== 'ways',
    ...(item['x-grid'] ? { grid: item['x-grid'] as string[] } : {}),
    ...(item['x-lead'] ? { lead: item['x-lead'] as string } : {}),
    ...(item['x-legal'] ? { legal: item['x-legal'] as Question['legal'] } : {}),
    ...(shape['x-when'] ? { when: shape['x-when'] as Record<string, string> } : {}),
  }
}

/** Each move's questions, in the order the card asks them. */
export const PLAY_QUESTIONS: Record<string, Question[]> = Object.fromEntries(
  Object.entries(DEFS).map(([id, d]) => [id, (d['x-order'] as string[]).map((n) => question(d, n))]))
export const LANE_CHOICES: Choice[] = question(DEFS.fix, 'lane').choices

const SHAPES = new Map<string, z.ZodType>()
const shapeOf = (id: string) => {
  let s = SHAPES.get(id)
  if (!s) SHAPES.set(id, s = z.fromJSONSchema(DEFS[id] as never))
  return s
}

/** Can this card play this move? Not when the move needs a list the card holds nothing of. */
export const playable = (id: string, held: Held) =>
  (PLAY_QUESTIONS[id] ?? []).every((q) => !q.source || (DEFS[id].required as string[]).includes(q.name) === false || held[q.source].length > 0)

const listOf = (v: unknown): string[] => (v === undefined || v === null ? [] : Array.isArray(v) ? v as string[] : [v as string])

/** The play, or the plain sentence that refuses it: first its shape against the schema, then its values against the card. */
export function checkPlay(raw: unknown, held: Held, max = 1): { play: Play } | { error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'A card is played with a move and its choices' }
  const id = (raw as Json).move
  if (typeof id !== 'string' || !DEFS[id]) return { error: `${String(id)} is not a card move` }
  const got = shapeOf(id).safeParse(raw)
  if (!got.success) {
    const i = got.error.issues[0]
    const at = String(i.path[0] ?? '')
    const q = PLAY_QUESTIONS[id].find((x) => x.name === at)
    if (i.code === 'unrecognized_keys') return { error: `${id} does not take ${i.keys.join(', ')}` }
    return { error: `${q ? `"${q.ask}" needs one of its choices` : `${at || id} is not right`} (${id})` }
  }
  const play = Object.fromEntries(Object.entries(raw as Json).filter(([, v]) => v !== null && v !== undefined && v !== '')) as Play
  for (const q of PLAY_QUESTIONS[id]) {
    const values = listOf(play[q.name])
    const asked = !q.when || Object.entries(q.when).every(([k, v]) => play[k] === v)
    if (!asked && values.length) return { error: `"${q.ask}" does not go with that choice` }
    if (!values.length && asked && (q.when || !q.optional) && (!q.source || held[q.source].length)) return { error: `"${q.ask}" needs one of its choices` }
    if (q.kind === 'many' && new Set(values).size !== values.length) return { error: `"${q.ask}" has the same choice twice` }
    for (const [k, map] of Object.entries(q.legal ?? {}))
      if (values.some((v) => !map[play[k] as string]?.includes(v))) return { error: `"${q.ask}": ${play[k]} does not lead to ${values[0]}` }
    if (q.source === 'ways' && values.length > max) return { error: `Pick at most ${max}` }
    const stray = q.source && values.find((v) => !held[q.source!].some((c) => c.v === v))
    if (stray) return { error: `"${q.ask}": this card does not hold ${stray}` }
  }
  if (play.campaign && !held.campaigns.some((c) => c.v === play.campaign)) return { error: `${play.campaign} is not a campaign this card can join` }
  return { play }
}

const small = (t: string) => t[0].toLowerCase() + t.slice(1)

/** The typed choices as one plain line, without the way he picked (the answer names that) or his own words. */
export function playLine(play: Play, held: Held): string {
  const said = PLAY_QUESTIONS[play.move].filter((q) => q.source !== 'ways' && q.name !== 'lane').map((q) => {
    const from = q.source ? held[q.source] : q.choices
    const t = listOf(play[q.name]).map((v) => from.find((c) => c.v === v)?.label ?? v).join(', ')
    return q.lead && t ? `${q.lead} ${small(t)}` : t
  })
  // These two are sentences broken into their parts, so they read back as sentences.
  if (play.move === 'add-design' || play.move === 'make-rule') return said.map((t, i) => (i ? small(t) : t)).join(play.move === 'make-rule' ? ': ' : ' ')
  if (play.move === 'other-ways') { const [a, b, ...rest] = said; return [`${a} ${small(b)}`, ...rest].filter(Boolean).join('; ') }
  return said.filter(Boolean).join('; ')
}

