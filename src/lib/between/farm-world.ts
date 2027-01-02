/**
 * The farm's world data, the part an agent may change (six-faces-council .specify/specs/farm-world-write).
 *
 * The farm doc (`farm.ts`) is the player's own save: the grid, the mana, the plants. This file is a second doc,
 * BetweenPrivate key "farm-world" on the same homeroom, that an agent writes through the board MCP so a player's
 * capture changes the place without a deploy. It is a separate key on purpose: the player's every act reads and
 * rewrites the whole farm doc, and an agent write inside it would be lost to the next act.
 *
 * The line (Wendell, ntw-tier-look-1, A: "Data at once, rules to me"). DATA is something the running page already
 * draws: a labeled seed on a slot, a note on a slot, a small object from the list below. An agent applies it at once and
 * logs it. A RULE is anything that changes how the farm plays or needs code: mana, costs, days to grow, the grid, a
 * new act, a new kind of object. A rule request is refused here, kept on the capture as "not yet" with its reason,
 * and goes to Wendell as one board row. Pure: no database, so a test clock and a test farm run it as it is.
 */
import { SLOTS } from './farm'

/** What the page draws today. Adding a name here needs the matching mesh in public/between/farm/farm.js, so it is code. */
export const OBJECTS = ['lantern', 'bench', 'stone', 'flowers', 'scarecrow'] as const
export type WorldObject = (typeof OBJECTS)[number]
export const DATA_KINDS = ['seed', 'note', 'object'] as const
export type DataKind = (typeof DATA_KINDS)[number]

export const SIGN_MAX = 60 // a seed's label
export const NOTE_MAX = 280
export const MAX_CHANGES = 40

export type Change = {
  id: string
  slot: number
  kind: DataKind
  text: string
  object: WorldObject | null
  /** The capture (BAR or backlog item) the change answers; the jar on the shelf opens on it. */
  captureId: string
  /** Pictures of the place before and after, as board or Blob links. The after is added when the change has been shot. */
  before: string | null
  after: string | null
  lane: string
  at: string
  status: 'applied' | 'reverted'
}
export type NotYet = { id: string; captureId: string; slot: number | null; ask: string; why: string; lane: string; at: string }
/**
 * A seed an agent writes arrives as a parcel (farm-world-write-look-2 steer: a container the player opens into their own
 * satchel, then plants). It is written whole, so it is sealed when written; it has no slot and counts no days.
 */
export type Parcel = {
  id: string; captureId: string; label: string; line: string | null; before: string | null; lane: string; at: string
  state: 'sealed' | 'opened' | 'composted'
}
export const MAX_PARCELS = 40
export const LINE_MAX = 280
export type WorldDoc = { changes: Change[]; notYet: NotYet[]; parcels: Parcel[]; log: { at: string; lane: string; did: string }[] }

export const newWorld = (): WorldDoc => ({ changes: [], notYet: [], parcels: [], log: [] })

export type Input = {
  slot?: unknown; kind?: unknown; text?: unknown; object?: unknown; captureId?: unknown
  before?: unknown; lane?: unknown; ask?: unknown; line?: unknown
}
export type Outcome =
  | { ok: true; tier: 'data'; doc: WorldDoc; change: Change; parcel?: undefined }
  | { ok: true; tier: 'data'; doc: WorldDoc; parcel: Parcel; change?: undefined }
  | { ok: false; tier: 'rule'; doc: WorldDoc; notYet: NotYet; why: string }
  | { ok: false; tier: 'invalid'; why: string }

const clean = (s: unknown, max: number) =>
  typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max) : ''
const link = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s]{1,400}$/.test(v) ? v : null)
const inGrid = (i: unknown): i is number => Number.isInteger(i) && (i as number) >= 0 && (i as number) < SLOTS
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const stamp = (n: number) => n.toString(36)

/** Kinds a capture can ask for that change how the farm plays. Named so the refusal can say why, in the player's words. */
const RULE_WORDS: [RegExp, string][] = [
  [/mana|cost|price|vibeulon|harvest/i, 'it changes what things cost or give'],
  [/day|grow|weed|water|till|plant|ripen/i, 'it changes how plants grow'],
  [/grid|row|column|field|fence|gate|portal|stream/i, 'it changes the shape of the land'],
  [/tool|shed|hoe|act|button|rule|mechanic/i, 'it needs a new tool or a new rule'],
]

/**
 * One agent change. A data kind with valid fields is applied at once. Anything else that names a farm rule is kept as a
 * not-yet with its reason (the jar says it kindly and specifically, and never names an agent). A malformed data change is
 * `invalid`: nothing is kept and the caller fixes the call.
 */
export function change(doc: WorldDoc, input: Input, now: string): Outcome {
  const lane = clean(input.lane, 40) || 'agent'
  const captureId = clean(input.captureId, 120)
  if (!captureId) return { ok: false, tier: 'invalid', why: 'Every change answers a capture: name captureId' }
  // A seed carries the words a signpost used to carry; `sign` is still accepted and means the same seed.
  const kind = input.kind === 'sign' ? 'seed' : input.kind
  const isData = typeof kind === 'string' && (DATA_KINDS as readonly string[]).includes(kind)

  if (!isData) {
    const ask = clean(input.ask ?? input.text ?? kind, 280)
    if (!ask) return { ok: false, tier: 'invalid', why: `kind is one of ${DATA_KINDS.join(', ')}, or send ask for a rule request` }
    const why = RULE_WORDS.find(([re]) => re.test(ask))?.[1] ?? 'it is not a seed, a note or one of the farm\'s objects'
    const w = clone(doc)
    if (w.notYet.length >= MAX_CHANGES) return { ok: false, tier: 'invalid', why: 'Too many open requests on this farm' }
    const notYet: NotYet = { id: `ny-${stamp(Date.parse(now))}-${w.notYet.length}`, captureId, slot: inGrid(input.slot) ? input.slot : null, ask, why, lane, at: now }
    w.notYet.push(notYet)
    w.log.push({ at: now, lane, did: `not yet (${why}): ${ask}` })
    return { ok: false, tier: 'rule', doc: w, notYet, why }
  }

  if (kind === 'seed') {
    const label = clean(input.text, SIGN_MAX)
    if (!label) return { ok: false, tier: 'invalid', why: 'a seed needs its label in text' }
    const w = clone(doc)
    if (w.parcels.filter(p => p.state === 'sealed').length >= MAX_PARCELS) return { ok: false, tier: 'invalid', why: 'This farm already holds the most parcels it can show' }
    const parcel: Parcel = {
      id: `pcl-${stamp(Date.parse(now))}-${w.parcels.length}`, captureId, label, line: clean(input.line, LINE_MAX) || null,
      before: link(input.before), lane, at: now, state: 'sealed',
    }
    w.parcels.push(parcel)
    w.log.push({ at: now, lane, did: `parcel: ${label}` })
    return { ok: true, tier: 'data', doc: w, parcel }
  }
  if (!inGrid(input.slot)) return { ok: false, tier: 'invalid', why: `slot is a whole number from 0 to ${SLOTS - 1}` }
  const k = kind as DataKind
  let text = ''
  let object: WorldObject | null = null
  if (k === 'note') text = clean(input.text, NOTE_MAX)
  if (k === 'object') {
    if (typeof input.object !== 'string' || !(OBJECTS as readonly string[]).includes(input.object))
      return { ok: false as const, tier: 'rule' as const, ...ruleFor(doc, input, now, lane, captureId, `an object called "${clean(input.object, 40)}"`, 'the farm has no such object yet; a new one needs a new drawing') }
    object = input.object as WorldObject
    text = clean(input.text, SIGN_MAX)
  }
  if (k === 'note' && !text) return { ok: false, tier: 'invalid', why: `a ${k} needs its words in text` }

  const w = clone(doc)
  const live = w.changes.filter(c => c.status === 'applied')
  if (live.length >= MAX_CHANGES) return { ok: false, tier: 'invalid', why: 'This farm already holds the most changes it can show' }
  const c: Change = {
    id: `chg-${stamp(Date.parse(now))}-${w.changes.length}`, slot: input.slot, kind: k, text, object, captureId,
    before: link(input.before), after: null, lane, at: now, status: 'applied',
  }
  w.changes.push(c)
  w.log.push({ at: now, lane, did: `${k} on slot ${input.slot}${object ? ` (${object})` : ''}${text ? `: ${text}` : ''}` })
  return { ok: true, tier: 'data', doc: w, change: c }
}

function ruleFor(doc: WorldDoc, input: Input, now: string, lane: string, captureId: string, ask: string, why: string) {
  const w = clone(doc)
  const notYet: NotYet = { id: `ny-${stamp(Date.parse(now))}-${w.notYet.length}`, captureId, slot: inGrid(input.slot) ? input.slot : null, ask, why, lane, at: now }
  w.notYet.push(notYet)
  w.log.push({ at: now, lane, did: `not yet (${why}): ${ask}` })
  return { doc: w, notYet, why }
}

/** Attach the after-picture once the changed place has been shot, so the jar can show the pair. */
export function attachAfter(doc: WorldDoc, id: string, after: unknown, now: string): { ok: boolean; doc: WorldDoc; why?: string } {
  const url = link(after)
  if (!url) return { ok: false, doc, why: 'after is an https link to the picture' }
  const w = clone(doc)
  const c = w.changes.find(x => x.id === id)
  if (!c) return { ok: false, doc, why: 'No such change' }
  c.after = url
  w.log.push({ at: now, lane: c.lane, did: `after picture on ${id}` })
  return { ok: true, doc: w }
}

/** Take a change back. The record stays; the page stops drawing it. */
export function revert(doc: WorldDoc, id: string, lane: string, now: string): { ok: boolean; doc: WorldDoc; why?: string } {
  const w = clone(doc)
  const c = w.changes.find(x => x.id === id)
  if (!c) return { ok: false, doc, why: 'No such change' }
  if (c.status === 'reverted') return { ok: true, doc }
  c.status = 'reverted'
  w.log.push({ at: now, lane: clean(lane, 40) || 'agent', did: `reverted ${id}` })
  return { ok: true, doc: w }
}

/** Read whatever the store holds into a well-formed doc. */
export function asWorld(raw: unknown): WorldDoc {
  const r = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Partial<WorldDoc>) : {}
  return {
    changes: Array.isArray(r.changes) ? r.changes : [],
    notYet: Array.isArray(r.notYet) ? r.notYet : [],
    parcels: Array.isArray(r.parcels) ? r.parcels : [],
    log: Array.isArray(r.log) ? r.log.slice(-200) : [],
  }
}

/** What the player's page gets: applied changes and the not-yets, never the agent's lane or the log. */
export function forPlayer(doc: WorldDoc) {
  return {
    changes: doc.changes.filter(c => c.status === 'applied').map(({ lane: _l, ...c }) => c),
    notYet: doc.notYet.map(({ lane: _l, ...n }) => n),
    parcels: doc.parcels.filter(p => p.state === 'sealed').map(({ lane: _l, before: _b, ...p }) => p),
  }
}

/** A satchel seed. `parcelId` names the parcel it was opened from, or is null for a seed stowed straight in the satchel. */
export type Seed = { id: string; parcelId: string | null; captureId: string; label: string; at: string }

/** What a full satchel answers. placeOpenUpSeed reads it to take the next rung of the ladder. */
export const FULL_SATCHEL = 'This satchel already holds the most seeds it can'

/** The most seeds one satchel pouch holds; a stow past it is refused, never dropped. */
export const MAX_SEEDS = 24

/**
 * Stow a seed straight in the satchel, with no parcel (Wendell, 2026-12-30: "These seeds would go in satchels").
 * One seed per `captureId`: a repeat changes nothing and answers the seed already there, so a replay never makes a second.
 */
export function stowSeed(seeds: Seed[], input: { captureId?: unknown; label?: unknown }, now: string):
  { ok: boolean; changed: boolean; seeds: Seed[]; seed?: Seed; why?: string } {
  const captureId = typeof input.captureId === 'string' ? input.captureId.trim() : ''
  if (!/^[A-Za-z0-9_.:-]{1,75}$/.test(captureId)) return { ok: false, changed: false, seeds, why: 'a satchel seed needs captureId: the id of the BAR it grows from' }
  const label = clean(input.label, SIGN_MAX)
  if (!label) return { ok: false, changed: false, seeds, why: 'a seed needs its label in text' }
  const held = seeds.find(s => s.captureId === captureId)
  if (held) return { ok: true, changed: false, seeds, seed: held }
  if (seeds.length >= MAX_SEEDS) return { ok: false, changed: false, seeds, why: FULL_SATCHEL }
  const seed: Seed = { id: `seed-${captureId}`, parcelId: null, captureId, label, at: now }
  return { ok: true, changed: true, seeds: [...seeds, seed], seed }
}
export const asSeeds = (raw: unknown): Seed[] => (Array.isArray(raw) ? raw.filter(s => s && typeof s === 'object' && typeof (s as Seed).id === 'string') : []) as Seed[]

/**
 * Open a parcel. `take` marks it opened and adds one seed to the satchel; `compost` marks it composted and adds nothing.
 * A parcel that is no longer sealed changes nothing, so a second take (or a take from a second tab) leaves one seed.
 */
export function openParcel(doc: WorldDoc, seeds: Seed[], id: string, act: unknown, now: string):
  { ok: boolean; changed: boolean; doc: WorldDoc; seeds: Seed[]; why?: string; state?: Parcel['state'] } {
  if (act !== 'take' && act !== 'compost') return { ok: false, changed: false, doc, seeds, why: 'act is take or compost' }
  const at = doc.parcels.findIndex(p => p.id === id)
  if (at < 0) return { ok: false, changed: false, doc, seeds, why: 'No such parcel' }
  const cur = doc.parcels[at]
  if (cur.state !== 'sealed') return { ok: true, changed: false, doc, seeds, state: cur.state }
  const w = clone(doc)
  const p = w.parcels[at]
  p.state = act === 'take' ? 'opened' : 'composted'
  w.log.push({ at: now, lane: 'player', did: `${act} ${id}` })
  const out = act === 'take' ? [...seeds, { id: `seed-${id}`, parcelId: id, captureId: p.captureId, label: p.label, at: now }] : seeds
  return { ok: true, changed: true, doc: w, seeds: out, state: p.state }
}

/**
 * Where an Open Up's seed goes (Wendell, 2027-01-01: "instead of being dropped it forces an integration OR goes to the
 * campaign seed library for another agent to pick up"; "Seeds don't go missing they have no agency").
 *
 * 1. The satchel of the worker whose claim signed the move, or the BAR's owner when no worker signed it.
 * 2. That satchel is full: the seed rests in the campaign seed library, where a worker in the same campaign draws it.
 *    When a seed already in the satchel grew in the same campaign, the answer also names it and asks for an integration
 *    that braids the two into one seed, which frees a place (the integrate skill). Both originals are kept.
 * A refusal other than a full satchel is thrown, so the move is not written with its seed nowhere.
 */
export type SeedPlacement =
  | { where: 'satchel' | 'plot'; owner: string; added: boolean; seedId: string | null; slot?: number }
  | { where: 'library'; owner: string; record: string; kin: string[]; next: string }
export type SeedLadder = {
  stow: (owner: string) => Promise<{ ok: true; changed: boolean; where: 'satchel' | 'plot'; seed: Seed | null; slot?: number } | { ok: false; why: string }>
  held: (owner: string) => Promise<Seed[]>
  kinOf: (captureIds: string[], campaign: string) => Promise<string[]>
  rest: (entry: { bar: string; label: string; campaign: string | null; ticket: string; owner: string; kin: string[] }) => Promise<string>
}
export async function placeOpenUpSeed(ladder: SeedLadder, input: { worker: string | null; owner: string; bar: string; label: string; campaign: string | null; ticket: string }): Promise<SeedPlacement> {
  const owner = input.worker || input.owner
  const s = await ladder.stow(owner)
  if (s.ok) return { where: s.where, owner, added: s.changed, seedId: s.seed?.id ?? null, ...(s.where === 'plot' && s.slot !== undefined ? { slot: s.slot } : {}) }
  if (s.why !== FULL_SATCHEL) throw new Error(s.why)
  const held = (await ladder.held(owner)).map(x => x.captureId).filter(id => id !== input.bar)
  const kin = input.campaign && held.length ? await ladder.kinOf(held, input.campaign) : []
  const record = await ladder.rest({ bar: input.bar, label: input.label, campaign: input.campaign, ticket: input.ticket, owner, kin })
  const draw = `A worker in this campaign draws it with farm_world_change kind seed, captureId ${input.bar}, into its own satchel.`
  const next = kin.length
    ? `The satchel of ${owner} is full. Integrate: braid seed-${input.bar} with seed-${kin[0]} (same campaign) into one seed, keeping both originals, and the freed place takes it. Until then it rests in the seed library (record ${record}). ${draw}`
    : `The satchel of ${owner} is full. The seed rests in the campaign seed library (record ${record}). ${draw}`
  return { where: 'library', owner, record, kin, next }
}
