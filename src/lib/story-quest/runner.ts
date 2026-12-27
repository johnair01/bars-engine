/**
 * The rules that play a story quest (live/orientation-quest-001/runner.js, moved here and extended for 0.2).
 * Pure: no page, no three.js, no network. A world, a chat or a test can run it. `scripts/build-story-quest.mjs`
 * bundles this file into live/orientation-quest-004/runner.js.
 *
 * New in 0.2 (council pass 6FACE_PASS_story-graph-integrate_2026-12-25):
 * - a `farm` act on a node, answered by the farm's own rules (src/lib/between/farm.ts). No farm number is written here.
 * - one Player (farm, harvests, turns) that every quest reads, so a harvest from one quest can open a choice in another.
 * - `when` on a choice: a choice that is not earned is not offered, and is refused if it is sent anyway.
 * - `turn` on a choice (up, down or recover): the direction a polarity took, kept on the Player.
 * - `toIf` on a node: the next step depends on what the player chose before.
 * - `polarity` on a quest: the whole map of one tension. A quest with turns is refused without it, and the seed a player
 *   grows is the one from the pole named in their `seed` answer.
 *
 * New in 0.3 (Wendell's answers of 2026-12-26):
 * - `scenes`: the contract for meeting a person, made of the five basic moves. scenes.ts turns each scene into nodes.
 * - the farm acts take the plot the player stands on, anywhere on the homestead's 720 plots. No quest brings its own bed.
 * - the upward way of a polarity earns one more vibeulon, once per quest.
 *
 * New in 0.4 (Wendell, 2026-12-26: "you aren't building stories out of loops they CAN do"):
 * - deeds.ts refuses a button whose words no player can do, or that does something else.
 * - a choice can be a farm act, so handing over a harvest is how a player takes a side.
 * - `mend` on a polarity: the seed a player grows to go back to the person they left out.
 * - `people` on a quest: the first walk meets its residents through scenes too, and has no polarity to play from.
 * - the upward way pays when it is taken, because the harvest now comes before the choice.
 *
 * New in 0.5 (Wendell, 2026-12-26: "none of the polarities block the main progression of the game"):
 * - `main` on a quest: the step the wider story needs. `check` refuses a story where taking a side is the only way there, or
 *   where a player can finish without it. A polarity changes what the way costs and who stands with the player.
 * - `around` as a turn: the player took neither side and went past. It is kept on the Player like the other turns.
 * - `gather` and `repair`: the forest's resin and crystals, and the village mirror.
 *
 * New in 0.6 (Wendell, 2026-12-27: "a contract for how NPCs interface with players in dynamic ways"):
 * - voices.ts refuses a person with no voice and a meeting that ignores what the player did, in a story of schema 0.4.
 * - `remembers`: what the player did in another story, read from the turns kept on the Player, is an answer like any other.
 * - a scene keeps which question was asked first.
 */
import { checkDeeds } from './deeds'
import { checkScenes, compile, type Scene } from './scenes'
import { checkVoices, wasKey } from './voices'
import * as Farm from '../between/farm'

export const VERBS = ['carry', 'drop', 'open', 'kneel', 'ring', 'till', 'plant', 'water', 'weeds', 'ripen', 'pick', 'give', 'spirit', 'rest', 'grove', 'trail', 'gather', 'repair', 'bonus']
export const FARM_ACTS = ['till', 'plant', 'water', 'reclear', 'ripen', 'pick', 'give'] as const
export const TURNS = ['up', 'down', 'recover', 'around'] as const
/** A node may lead back to the step the weeds interrupted. */
export const BACK = '@back'
/** Every plot of the homestead (30 by 24, homestead-greybox-006). farm.ts keeps the first 154 for the app's own farm page. */
export const HOMESTEAD_PLOTS = 720
/** grove-upward-bonus-q-1, answered A 2026-12-26: "One extra vibeulon. The upward way earns two." */
export const UPWARD_BONUS = 1

export type FarmAct = (typeof FARM_ACTS)[number]
export type Dir = (typeof TURNS)[number]
export type Vars = Record<string, string>
export type Effect = Record<string, unknown>
/** `unless` closes a choice when any of its answers has been given. */
export type When = { vars?: Vars; harvest?: boolean; unless?: Vars }
export type Choice = { id: string; label: string; to: string; set?: Vars; do?: Effect[]; when?: When; turn?: Dir; farm?: 'give' }
export type Node = {
  id: string; stop: string; toIf?: { when: Vars; to: string }[]; act?: string; line?: string; lineIf?: { when: Vars; line: string }[]; choices?: Choice[]
  pick?: { from: string; set: string; ifEmpty?: string }; to?: string; set?: Vars; do?: Effect[]; repeat?: number; scene?: string; beat?: string; answers?: string
  farm?: FarmAct; move?: string; end?: boolean; recap?: [string, string, Record<string, Record<string, string>>?][]
}
/** `with` names the people who come and stand here while this stop is played. */
export type Stop = { id: string; name: string; cue: string; place?: string; with?: string[]; cueIf?: { when: Vars; cue: string }[] }
/** The answer that holds which way a polarity went first in this run. */
export const WAY = 'way'
/** The `seed` answer that means the player is growing for the person they left out. */
export const MEND = 'mend'
type Entry = { id: string; label: string; color?: string }
export type Seed = { id: string; line: string }
export type Pole = { id: string; name: string; resident: string; upsides: string[]; downsides: string[]; practice: string; warnings: string[]; seed: Seed; voice?: string }
export type Polarity = { id: string; name: string; purpose: string; poles: Pole[]; mend?: Seed }
/** Who a resident is, in a story with no polarity: what they want, what stops them, what would help, and where they stand with a neighbour. */
export type Person = { id: string; resident: string; voice: string; wants: string; blocked: string; helps: string; tie: string }
export type Quest = {
  polarity?: Polarity; people?: Person[]
  schema: string; id: string; version: string; title: string; start: string; main?: string; weeds?: string
  /** Other stories the residents speak of: a short name for each, and the quest's id. */
  remembers?: Record<string, string>
  seed?: Seed; places: string[]; stops: Stop[]; content: Record<string, (string | Entry)[]>; nodes: Node[]
  scenes?: Scene[]
}
export type Turn = { quest: string; node: string; choice: string; dir: Dir }
/** `cleared` holds the homestead plots pulled free of weeds or stones and not dug yet. `upward` holds the quests whose upward way has paid. */
export type Player = { v: 1; farm: Farm.Farm; turns: Turn[]; finished: string[]; cleared?: number[]; upward?: string[]; toured?: boolean }
export type State = {
  quest: string; version: string; at: string; vars: Vars; times: number; done: string[]; entered?: string | null
  beds: number[]; plot: number | null; back?: string | null; player: Player
}
export type Clock = { now: string; today: string }
export type Binding = { places: Record<string, unknown> }
export { compile } from './scenes'
export { DYNAMIC, hasHabit, lineFaults, linesOf, VOICES, wasKey } from './voices'

/** The player's own calendar day, as the farm counts days. */
export const clock = (d = new Date()): Clock => ({ now: d.toISOString(), today: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })
export const newPlayer = (): Player => ({ v: 1, farm: { ...Farm.newFarm(), field: HOMESTEAD_PLOTS }, turns: [], finished: [] })
/** Every vibeulon this player has earned by harvest and by an upward way. */
export const vibeulons = (p: Player) => p.farm.harvests.length + (p.upward?.length || 0) * UPWARD_BONUS

const list = (q: Quest, key: string): Entry[] => (q.content[key] || []).map(x => (typeof x === 'string' ? { id: x, label: x } : x))
const fits = (when: Vars, vars: Vars) => Object.entries(when).every(([k, v]) => vars[k] === v)
export const nodeOf = (q: Quest, id: string) => q.nodes.find(n => n.id === id)
const node = (q: Quest, id: string) => { const n = nodeOf(q, id); if (!n) throw new Error('No node ' + id); return n }
export const stopOf = (q: Quest, id: string) => q.stops.find(s => s.id === id)
export const placeOf = (s: Stop) => s.place || s.id

/** Harvests the player carries: picked, and not yet given to anyone. */
export const basket = (p: Player) => p.farm.harvests.filter(h => !h.quests.length)
const earned = (w: When | undefined, s: State) => !w || (fits(w.vars || {}, s.vars) && (!w.harvest || basket(s.player).length > 0) && !Object.entries(w.unless || {}).some(([k, v]) => s.vars[k] === v))
const waits = (n: Node) => n.farm === 'water' || n.farm === 'ripen'

/** The seed this player grows: the quest's one seed, or the one from the pole they were offered. */
export const seedOf = (q: Quest, s: State): Seed | undefined => q.seed || (s.vars.seed === MEND ? q.polarity?.mend : q.polarity?.poles.find(p => p.id === s.vars.seed)?.seed)

/** Every way a node can lead on. */
export function edges(q: Quest, n: Node): string[] {
  const out = (n.choices || []).map(c => c.to)
  if (n.to) out.push(n.to)
  out.push(...(n.toIf || []).map(t => t.to))
  if (n.pick?.ifEmpty) out.push(n.pick.ifEmpty)
  if (waits(n) && q.weeds) out.push(q.weeds)
  return out.flatMap(t => (t === BACK ? q.nodes.filter(waits).map(x => x.id) : [t]))
}

/** True when the choices ask only about one earlier answer, and every answer a player could have given has a choice. */
function covers(q: Quest, n: Node): boolean {
  const asks = n.choices!.map(c => (c.when!.harvest ? [] : Object.entries(c.when!.vars || {})))
  const key = asks[0]?.[0]?.[0]
  if (!key || asks.some(a => a.length !== 1 || a[0][0] !== key)) return false
  const answers = new Set(q.nodes.flatMap(x => [x.set?.[key], ...(x.choices || []).map(c => c.set?.[key])]).filter(Boolean) as string[])
  const first = nodeOf(q, q.start)
  return !!first?.choices?.every(c => c.set?.[key]) && [...answers].every(v => asks.some(a => a[0][1] === v))
}

/** True when no road reaches this node without a harvest in hand, so a choice that needs one is always open. */
function carries(q: Quest, id: string): boolean {
  const seen = new Set<string>(), walk = (at: string, has: boolean): boolean => {
    const n = nodeOf(q, at), key = at + has
    if (!n || seen.has(key)) return true
    if (at === id && !has) return false
    seen.add(key)
    const after = n.farm === 'pick' || (has && n.farm !== 'give')
    return [n.to, ...(n.toIf || []).map(t => t.to)].every(t => !t || walk(t, after)) && (n.choices || []).every(c => walk(c.to, after && c.farm !== 'give'))
  }
  return walk(q.start, false)
}

/** Where a polarity stands between the player and the step the wider story needs. */
function checkMain(q: Quest): string[] {
  if (!q.main) return []
  if (!nodeOf(q, q.main)) return ['the main step is missing']
  const reach = (next: (n: Node) => string[]) => { const seen = new Set<string>(), walk = (id: string) => { const n = nodeOf(q, id); if (!n || seen.has(id)) return; seen.add(id); next(n).forEach(walk) }; walk(q.start); return seen }
  const bad: string[] = [], sided = (c: Choice) => !!c.turn && c.turn !== 'around'
  // A road that takes no side and hands over no harvest. A choice the player must earn does not count, because it can be shut.
  const free = reach(n => (n.farm === 'give' ? [] : [...(n.to ? [n.to] : []), ...(n.choices || []).filter(c => !c.when && !c.farm && !sided(c)).map(c => c.to)]))
  if (!free.has(q.main)) bad.push(`a player who takes no side cannot reach ${q.main}`)
  const without = reach(n => (n.id === q.main ? [] : edges(q, n)))
  for (const n of q.nodes) if (n.end && without.has(n.id)) bad.push(`a player can finish at ${n.id} without ${q.main}`)
  return bad
}

/** Problems a player would hit. An empty list means every step can be reached and the end is always ahead. */
export function check(written: Quest, binding?: Binding): string[] {
  const q = compile(written), bad: string[] = [...checkScenes(q), ...checkDeeds(q), ...checkVoices(q)], ids = new Set(q.nodes.map(n => n.id))
  if (ids.size !== q.nodes.length) bad.push('two nodes share an id')
  if (!ids.has(q.start)) bad.push('no start node')
  if (q.weeds && !ids.has(q.weeds)) bad.push('the weeds node is missing')
  const acts = q.nodes.map(n => n.farm).filter(Boolean)
  if (acts.includes('plant') && !q.seed && !q.polarity) bad.push('the quest plants a seed without naming it')
  if (q.nodes.some(waits) && !q.weeds) bad.push('a plant can be covered by weeds and no node clears them')
  if (!q.polarity && q.nodes.some(n => n.choices?.some(c => c.turn))) bad.push('this quest turns a polarity without holding its map')
  if (!q.polarity?.mend && q.nodes.some(n => n.choices?.some(c => c.set?.seed === MEND))) bad.push('the polarity has no mend seed for a player who goes back')
  if (q.polarity) {
    if (q.polarity.poles.length !== 2) bad.push('a polarity needs two poles')
    for (const p of q.polarity.poles) for (const k of ['upsides', 'downsides', 'practice', 'warnings', 'seed'] as const) if (!p[k] || (Array.isArray(p[k]) && !p[k].length)) bad.push(`the ${p.id} pole has no ${k}`)
  }
  for (const s of q.stops) if (!q.places.includes(placeOf(s))) bad.push(s.id + ' stands at an unlisted place')
  for (const n of q.nodes) {
    if (!stopOf(q, n.stop)) bad.push(n.id + ' names no stop')
    if (!n.end && !edges(q, n).length) bad.push(n.id + ' leads nowhere')
    for (const t of edges(q, n)) if (!ids.has(t)) bad.push(n.id + ' leads to missing ' + t)
    if (n.pick && !q.content[n.pick.from]) bad.push(n.id + ' picks from missing ' + n.pick.from)
    if (n.pick && q.content[n.pick.from] && !q.content[n.pick.from].length && !n.pick.ifEmpty) bad.push(n.id + ' picks from an empty list')
    if (n.farm && !FARM_ACTS.includes(n.farm)) bad.push(n.id + ' uses unknown farm act ' + n.farm)
    if ((n.farm === 'ripen' || n.farm === 'reclear') && !n.choices) bad.push(n.id + ' needs one line from the player')
    if (n.choices?.length && n.choices.every(c => c.when) && !covers(q, n) && !(n.choices.some(c => c.when!.harvest && !Object.keys(c.when!.vars || {}).length && !c.when!.unless) && carries(q, n.id))) bad.push(n.id + ' can leave a player with no choice')
    for (const c of n.choices || []) if (c.turn && !TURNS.includes(c.turn)) bad.push(n.id + ' turns an unknown way ' + c.turn)
    for (const d of [...(n.do || []), ...(n.choices || []).flatMap(c => c.do || [])]) for (const v of Object.keys(d)) if (!VERBS.includes(v)) bad.push(n.id + ' uses unknown verb ' + v)
  }
  bad.push(...checkMain(q))
  if (bad.length) return bad
  const seen = new Set<string>(), walk = (id: string) => { if (seen.has(id)) return; seen.add(id); edges(q, node(q, id)).forEach(walk) }
  walk(q.start)
  for (const id of ids) if (!seen.has(id)) bad.push(id + ' cannot be reached')
  const ends = new Set(q.nodes.filter(n => n.end).map(n => n.id))
  for (let grew = true; grew;) { grew = false; for (const n of q.nodes) if (!ends.has(n.id) && edges(q, n).some(t => ends.has(t))) { ends.add(n.id); grew = true } }
  for (const id of ids) if (!ends.has(id)) bad.push(id + ' has no road to an end')
  if (binding) for (const p of q.places) if (!binding.places[p]) bad.push('this world has no place for ' + p)
  return bad
}

const bare = (f: Farm.Farm) => Object.keys(f.slots).map(Number).filter(k => !f.slots[String(k)].plant)
/** Step past a list that has no entries yet, and past digging one plot when the player already has a dug plot with nothing in it. */
function settle(q: Quest, s: State): State {
  const n = node(q, s.at)
  if (n.farm === 'till' && !n.repeat && n.to && bare(s.player.farm).length) return { ...s, at: n.to }
  return n.pick?.ifEmpty && !list(q, n.pick.from).length ? { ...s, at: n.pick.ifEmpty, entered: s.entered || n.act || null } : s
}
/** What a player did in another story: the way it went last, `done` for a story with no sides, or nothing. */
export const WAS = ['up', 'down', 'mended', 'around', 'done'] as const
export function was(p: Player, quest: string): string | undefined {
  const last = p.turns.filter(t => t.quest === quest).at(-1)
  return last ? (last.dir === 'recover' ? 'mended' : last.dir) : p.finished.includes(quest) ? 'done' : undefined
}
const recall = (q: Quest, p: Player): Vars => Object.fromEntries(Object.entries(q.remembers || {}).flatMap(([k, id]) => { const w = was(p, id); return w ? [[wasKey(k), w]] : [] }))
export const initial = (q: Quest, player: Player = newPlayer()): State =>
  settle(q, { quest: q.id, version: q.version, at: q.start, vars: recall(q, player), times: 0, done: [], beds: [], plot: null, player })

/** Days may have passed. Settles the farm, and sends the player to the weeds first when they cover this quest's plant. */
export function wake(q: Quest, s: State, t: Clock = clock()): State {
  const farm = Farm.settle(s.player.farm, t.today)
  const w = farm === s.player.farm ? s : { ...s, player: { ...s.player, farm } }
  return q.weeds && waits(node(q, w.at)) && farm.slots[String(w.plot)]?.state === 'weeded' ? { ...w, back: w.at, at: q.weeds } : w
}

const label = (q: Quest, k: string, v: string) => { for (const key of Object.keys(q.content)) { const f = list(q, key).find(x => x.id === v); if (f) return f.label } return v }
export function fill(q: Quest, text: string, vars: Vars, who?: string) { return String(text).replace(/\{(\w+)\}/g, (_, k) => (k === 'who' ? who || '' : label(q, k, vars[k]) ?? '')) }

/** What the world should show now. `who` is the name this world gives the person at the stop. */
export function view(q: Quest, s: State, who?: string) {
  const n = node(q, s.at), stop = stopOf(q, n.stop)!, v = s.vars
  const said = n.lineIf?.findIndex(x => fits(x.when, v)) ?? -1, line = said < 0 ? n.line : n.lineIf![said].line, cue = stop.cueIf?.find(x => fits(x.when, v))?.cue ?? stop.cue
  const choices = n.pick ? list(q, n.pick.from).map(o => ({ id: o.id, label: o.label, color: o.color }))
    : (n.choices || []).filter(c => earned(c.when, s)).map(c => ({ id: c.id, label: c.label, color: undefined as string | undefined }))
  return {
    id: n.id, stop: stop.id, place: placeOf(stop), name: stop.name, step: q.stops.indexOf(stop) + 1, of: q.stops.length, end: !!n.end,
    cue: fill(q, cue, v, who), act: n.act || s.entered ? fill(q, (n.act || s.entered)!, v, who) : null, line: line ? fill(q, line, v, who) : null,
    said, choices, left: n.repeat ? n.repeat - s.times : 0,
    recap: (n.recap || []).map(([k, t, map]) => { const key = map && Object.keys(map)[0]; return [k, key ? map![key][v[key]] : fill(q, t, v, who)] }),
  }
}

/** Three neighbouring beds with nothing growing. Soil already dug is used first, because it costs nothing. */
function findBeds(f: Farm.Farm, need: number): number[] {
  let best: number[] = [], cost = Infinity
  for (let i = 0; i < Farm.SLOTS; i++) {
    if ((i % Farm.COLS) + need > Farm.COLS) continue
    const beds = Array.from({ length: need }, (_, k) => i + k)
    if (beds.some(b => f.slots[b]?.plant)) continue
    const c = beds.filter(b => !f.slots[b]).length
    if (c < cost) { best = beds; cost = c }
  }
  return best
}

type Did = { farm: Farm.Farm; beds?: number[]; plot?: number; why?: string }
/** One farm act, answered by farm.ts. `bed` is the plot the player stands on; without one the first plot that fits is used. A `why` is a refusal and nothing has changed. */
function tend(q: Quest, s: State, n: Node, line: string, t: Clock, bed?: number): Did {
  const f = s.player.farm, today = t.today, seed = seedOf(q, s), no = (why: string): Did => ({ farm: f, why })
  const from = (r: Farm.Result): Did => (r.ok ? { farm: Farm.credit(r.farm, r.mint, today) } : no(r.why || 'Not now'))
  if (n.farm === 'till') {
    const beds = bed === undefined && !s.times ? findBeds(f, n.repeat || 1) : s.beds, at = bed ?? beds[s.times]
    if (at === undefined) return no('Every plot is full')
    if (bed !== undefined && (f.slots[String(bed)]?.plant || (s.times && beds.includes(bed)))) return no('Pick another plot')
    const all = bed === undefined ? beds : [...(s.times ? beds : []), bed]
    return f.slots[String(at)] ? { farm: f, beds: all } : { ...from(Farm.till(f, at, t.now)), beds: all }
  }
  if (n.farm === 'plant') {
    if (!seed) return no('You carry no seed')
    const held = Object.entries(f.slots).find(([, x]) => x.plant?.barId === seed.id)
    if (held) return { farm: f, plot: Number(held[0]) }
    const free = bare(f), at = bed ?? [s.beds[1], s.beds[0], ...free].find(b => free.includes(b))
    if (at === undefined || !free.includes(at)) return no('Dig this plot first')
    return { ...from(Farm.plant(f, at, seed.id, seed.line, t.now, today)), plot: at }
  }
  if (n.farm === 'give') {
    const i = f.harvests.findIndex(h => !h.quests.length)
    if (i < 0) return no('You carry no harvest')
    return { farm: { ...f, harvests: f.harvests.map((h, k) => (k === i ? { ...h, quests: [q.id] } : h)) } }
  }
  const plot = s.plot ?? -1, p = f.slots[String(plot)]?.plant
  if (bed !== undefined && bed !== plot) return no('Your seed is in another plot')
  switch (n.farm) {
    case 'water': return p && (p.ripe || p.lastTendedOn === today) ? { farm: f } : from(Farm.water(f, plot, 'mana', today))
    case 'reclear': return from(Farm.reclear(f, plot, line, today))
    case 'ripen': return p?.ripe ? { farm: f } : from(Farm.ripen(f, plot, line, today))
    case 'pick': return from(Farm.pick(f, plot, today))
    default: return { farm: f }
  }
}
/** Why this plot cannot take the player's next farm act, asked before any words are shown. */
export function plotWhy(q: Quest, s: State, bed: number, t: Clock = clock()): string | undefined {
  const n = node(q, s.at)
  return n.farm ? tend(q, s, n, 'x', t, bed).why : 'Not now'
}
/** Pull the weeds or lift the stone on a plot that was never dug. It costs nothing and opens no new step. */
export const clearPlot = (s: State, bed: number): State => ({ ...s, player: { ...s.player, cleared: [...new Set([...(s.player.cleared || []), bed])] } })

/** One move by the player. Returns the next state, what the world should do, and `why` when the farm refuses. */
export function act(q: Quest, s0: State, choiceId?: string, t: Clock = clock(), bed?: number): { state: State; effects: Effect[]; why?: string } {
  const s = wake(q, s0, t)
  if (s.at !== s0.at) return { state: s, effects: [{ weeds: true }] }
  const n = node(q, s.at), stay = { state: s0, effects: [] as Effect[] }
  if (n.end) return stay
  let to = n.to!, line = '', farm = n.farm
  const set: Vars = { ...(n.set || {}) }
  let effects: Effect[] = [...(n.do || [])], player = s.player, upward = false
  if (n.pick) { const o = list(q, n.pick.from).find(x => x.id === choiceId); if (!o) return stay; set[n.pick.set] = o.id }
  else if (n.choices) {
    const c = n.choices.find(x => x.id === choiceId)
    if (!c || !earned(c.when, s)) return stay
    to = c.to; line = c.label; farm = c.farm || farm; Object.assign(set, c.set || {}); effects.push(...(c.do || []))
    if (c.turn && c.turn !== 'recover' && !s.vars[WAY]) set[WAY] = c.turn
    // Only the first turn of a run can pay, and once per quest: a player who had to go back earns what every harvest earns.
    if (c.turn === 'up' && set[WAY] === 'up' && !(player.upward || []).includes(q.id)) upward = true
    if (c.turn) player = { ...player, turns: [...player.turns, { quest: q.id, node: n.id, choice: c.id, dir: c.turn }] }
  }
  const did: Did = farm ? tend(q, { ...s, player }, { ...n, farm }, line, t, bed) : { farm: player.farm }
  if (did.why) return { state: s, effects: [], why: did.why }
  if (did.farm !== player.farm) player = { ...player, farm: did.farm }
  if (farm === 'give') set.given = placeOf(stopOf(q, n.stop)!)
  if (upward) { player = { ...player, upward: [...(player.upward || []), q.id], farm: Farm.credit(player.farm, UPWARD_BONUS, t.today) }; effects.push({ bonus: UPWARD_BONUS }) }
  const vars: Vars = { ...s.vars, ...set }, times = s.times + 1, beds = did.beds || s.beds, plot = did.plot ?? s.plot
  effects = effects.map(e => (e.spirit ? { spirit: list(q, 'feelings').find(f => f.id === vars[e.spirit as string])?.color || '#ffd98a' } : e.till ? { till: times } : e.give && set.given ? { give: set.given } : e))
  if (n.repeat && times < n.repeat) return { state: { ...s, vars, times, beds, plot, player }, effects }
  if (!n.choices) to = n.toIf?.find(x => fits(x.when, vars))?.to ?? to
  if (to === BACK) to = s.back || q.start
  const next = settle(q, { ...s, at: to, vars, times: 0, entered: null, back: null, beds, plot, player })
  if (node(q, to).stop !== n.stop) next.done = [...new Set([...s.done, n.stop])]
  if (node(q, next.at).end) {
    next.done = [...new Set([...next.done, n.stop])]
    next.player = { ...next.player, finished: [...new Set([...next.player.finished, q.id])] }
  }
  return { state: next, effects }
}

/** What the world must rebuild when a player comes back part way: the last lasting effects. */
export function standing(q: Quest, s: State): Effect[] {
  const out: Effect[] = [], v = s.vars, past = (id: string) => s.done.includes(id), two = v.sacks === 'two' ? 2 : 1
  const slot = s.player.farm.slots[String(s.plot)], mine = slot?.plant && slot.plant.barId === seedOf(q, s)?.id ? slot : undefined
  if (v.sacks && s.at === 'court.drop') out.push({ carry: two })
  if (past('court') && v.sacks !== 'none') out.push({ drop: true, count: two })
  if (past('gate')) out.push({ open: 'gate' })
  const dug = s.beds.filter(b => s.player.farm.slots[String(b)]).length
  if (dug) out.push({ till: dug })
  if (mine) out.push({ plant: true })
  if (mine?.plant?.lastTendedOn) out.push({ water: true })
  if (mine?.state === 'weeded') out.push({ weeds: true })
  if (mine?.plant?.ripe) out.push({ ripen: true })
  if (v.picked) out.push(basket(s.player).length ? { pick: true } : { give: v.given || true })
  if (v.grove) out.push({ grove: v.grove })
  if (v.trail) out.push({ trail: v.trail })
  if (v.mirror) out.push({ repair: true })
  else for (const k of ['resin', 'crystal']) for (let i = 0; i < (nodeOf(q, s.at)?.do?.some(e => e.gather === k) ? s.times : v[k] ? 2 : 0); i++) out.push({ gather: k })
  if (v.wall) out.push(past('stone') ? { rest: true } : { spirit: list(q, 'feelings').find(f => f.id === v.charge)?.color })
  return out
}

export const pack = (s: State) => btoa(unescape(encodeURIComponent(JSON.stringify(s)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const read = (t: string): State | null => { try { const s = JSON.parse(decodeURIComponent(escape(atob(t.replace(/-/g, '+').replace(/_/g, '/'))))); return s && typeof s === 'object' ? s : null } catch { return null } }
const isPlayer = (p: Player | undefined): p is Player => p?.v === 1 && !!p.farm?.slots && Array.isArray(p.farm.harvests) && Array.isArray(p.turns) && Array.isArray(p.finished)
/** A save of this same quest and version, or null. */
export function unpack(q: Quest, t: string): State | null { const s = read(t); return s && s.quest === q.id && s.version === q.version && nodeOf(q, s.at) && s.vars && Array.isArray(s.beds) && 'plot' in s && isPlayer(s.player) ? s : null }
/** Open a save. The same quest carries on where it stopped. A save from another quest starts this one with the same player. */
export function start(q: Quest, save?: string | null, t: Clock = clock()): State {
  const same = save ? unpack(q, save) : null
  if (same) return wake(q, same, t)
  const other = save ? read(save)?.player : undefined
  const p = isPlayer(other) ? { ...other, farm: { ...other.farm, field: HOMESTEAD_PLOTS } } : newPlayer()
  return wake(q, initial(q, p), t)
}
