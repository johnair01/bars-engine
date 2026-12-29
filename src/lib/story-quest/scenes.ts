/**
 * The contract for a scene: how a player meets a person (Wendell, 2026-12-26: "We don't have a contract for how scenes
 * should work. Interact with a character wake up to the scenario open up to the possibilities clean up any blockers to
 * showing up finding out what capabilities are needed to succeed and then showing up by taking on the quest").
 *
 * An author writes one scene. `compile` turns it into the nodes the runner plays, so every scene keeps the same pace:
 * - Wake Up: the person speaks first, about what is happening to them.
 * - Open Up and Clean Up are both open at once. The player picks which to ask first, or walks on.
 * - Grow Up opens once the blocker is known, and Show Up once the player knows what is needed.
 * - Nothing asked twice is offered again. A player can leave from any beat, and leaving is remembered.
 *
 * Every beat says which part of the polarity map it `plays`. That is what makes the polarity produce the encounter:
 * `check` refuses a map whose people have no scene, and a scene that plays nothing from the map.
 */
import type { Dir, Effect, Node, Quest, Vars } from './runner'
import { firstKey } from './voices'

export const BEATS = ['wakeUp', 'openUp', 'cleanUp', 'growUp', 'showUp'] as const
export type Beat = (typeof BEATS)[number]
export const LINE_MAX = 150
export const CHOICES_MAX = 4
/** Two talks may follow each other. Then the player's hands get something to do. */
export const TALKS_IN_A_ROW = 2

type Said = { line: string; plays: string; lineIf?: { when: Vars; line: string }[] }
/** `needs` closes a beat until the player has played others, e.g. ["tea.showUp"]. */
type Asked = Said & { ask: string; do?: Effect[]; needs?: string[] }
/** One way to show up. `needs` lists what the player must have done first, by scene and beat, e.g. "tea.showUp". */
export type Offer = { id: string; ask: string; plays: string; needs?: string[]; line?: string; to: string; set?: Vars; do?: Effect[]; turn?: Dir; farm?: 'give' }
export type Scene = {
  id: string; stop: string; kind: 'meet' | 'crossing'; pole?: string; person?: string; act: string; shift: { from: string; to: string }
  wakeUp: Said; openUp: Asked; cleanUp: Asked; growUp: Asked; showUp: Offer[]; leave?: { ask: string; to: string; set?: Vars }
}

const YES = 'yes'
/** The answer that remembers a beat was played, e.g. `tea.cleanUp`. */
export const beatKey = (scene: string, beat: string) => `${scene}.${beat}`

/** `heeds` is true when a line asks which question came first. Kept only then, since every kept answer doubles the ways a story can go. */
function nodesOf(s: Scene, heeds: boolean): Node[] {
  const k = (b: string) => beatKey(s.id, b), ask = (b: 'openUp' | 'cleanUp' | 'growUp') => ({ id: b, label: s[b].ask, to: k(b), do: s[b].do })
  // Each beat node plays the beat and then offers what is still open. `now` is the beat being played.
  const offers = (now: Beat): Node['choices'] => {
    const known: Vars = { [k(now)]: YES }, has = (b: Beat) => now === b
    const out: NonNullable<Node['choices']> = []
    for (const b of ['openUp', 'cleanUp'] as const) if (!has(b)) out.push({ ...ask(b), set: heeds && now === 'wakeUp' ? { [firstKey(s.id)]: b } : undefined, when: { unless: { [k(b)]: YES } } })
    if (now !== 'growUp') out.push({ ...ask('growUp'), when: { vars: Object.fromEntries([k('cleanUp'), ...(s.growUp.needs || [])].map(x => [x, YES])), unless: { [k('growUp')]: YES } } })
    for (const o of s.showUp) {
      const vars: Vars = {}
      for (const need of o.needs || (s.kind === 'meet' ? [k('growUp')] : [])) vars[need] = YES
      out.push({ id: o.id, label: o.ask, to: o.line ? `${s.id}.${o.id}` : o.to, set: { ...(o.set || {}), [k('showUp')]: YES }, do: o.do, turn: o.turn, farm: o.farm, when: o.farm || Object.keys(vars).length ? { vars, harvest: !!o.farm } : undefined })
    }
    if (s.leave) out.push({ id: 'leave', label: s.leave.ask, to: s.leave.to, set: s.leave.set })
    return out.map(c => ({ ...c, set: { ...known, ...(c.set || {}) }, when: c.when?.vars && k(now) in c.when.vars ? { ...c.when, vars: Object.fromEntries(Object.entries(c.when.vars).filter(([x]) => x !== k(now))) } : c.when }))
  }
  const beat = (id: string, b: Beat, said: Said, act?: string): Node => ({ id, stop: s.stop, scene: s.id, beat: b, move: b, act, line: said.line, lineIf: said.lineIf, choices: offers(b) })
  return [
    beat(s.id, 'wakeUp', s.wakeUp, s.act),
    ...(['openUp', 'cleanUp', 'growUp'] as const).map(b => beat(k(b), b, s[b])),
    ...s.showUp.filter(o => o.line).map((o): Node => ({ id: `${s.id}.${o.id}`, stop: s.stop, scene: s.id, beat: 'showUp', move: 'showUp', line: o.line, choices: [{ id: 'on', label: 'Go', to: o.to }] })),
  ]
}

/** The quest with every scene written out as nodes. A quest with no scenes, or one already written out, is returned as it is. */
export function compile(q: Quest): Quest {
  if (!q.scenes?.length || q.nodes.some(n => n.beat)) return q
  const asked = new Set([...q.scenes.flatMap(s => [s.wakeUp, s.openUp, s.cleanUp, s.growUp]), ...q.nodes].flatMap(x => x.lineIf || []).flatMap(x => Object.keys(x.when)))
  return { ...q, nodes: [...q.scenes.flatMap(s => nodesOf(s, asked.has(firstKey(s.id)))), ...q.nodes] }
}

/** The words of the map a beat plays, e.g. "keep.downsides.0" or "purpose". A story with no polarity plays its people instead, e.g. "lamp.wants". */
export function played(q: Quest, ref: string): string | undefined {
  if (ref === 'purpose') return q.polarity?.purpose
  const [who, part, i] = ref.split('.'), p = (q.polarity?.poles.find(x => x.id === who) || q.people?.find(x => x.id === who)) as Record<string, unknown> | undefined, v = p?.[part]
  const got = Array.isArray(v) ? v[Number(i)] : part === 'seed' ? (v as { line?: string })?.line : v
  return typeof got === 'string' ? got : undefined
}

/** Where a written-out quest breaks the scene contract. */
export function checkScenes(q: Quest): string[] {
  const bad: string[] = [], scenes = q.scenes || [], at = (id: string) => q.stops.find(s => s.id === id), placeOf = (id: string) => at(id)?.place || id
  for (const p of q.people || []) if (!scenes.some(s => s.person === p.id && placeOf(s.stop) === p.resident)) bad.push(`the ${p.id} person has no scene`)
  if (q.polarity) {
    for (const p of q.polarity.poles) if (!scenes.some(s => s.kind === 'meet' && s.pole === p.id && placeOf(s.stop) === p.resident)) bad.push(`the ${p.id} pole has no scene with its person`)
    if (scenes.filter(s => s.kind === 'crossing').length !== 1) bad.push('a polarity needs one scene where both people meet')
  }
  if (q.polarity || q.people) {
    const people = new Set([...(q.polarity?.poles || []), ...(q.people || [])].map(p => p.resident))
    for (const n of q.nodes) if (n.line && !n.end && !n.scene && !n.farm && !n.answers && people.has(placeOf(n.stop))) bad.push(`${n.id} speaks for a person outside a scene`)
  }
  for (const s of scenes) {
    if (s.shift.from === s.shift.to) bad.push(`${s.id} changes nothing`)
    if (!s.showUp.length) bad.push(`${s.id} gives the player nothing to take on`)
    if (s.kind === 'crossing') {
      const here = at(s.stop)?.with || []
      for (const p of q.polarity?.poles || []) if (!here.includes(p.resident)) bad.push(`the ${p.resident} is not at the ${s.id} scene`)
    }
    const said: [string, string][] = [['wakeUp', s.wakeUp.plays], ['openUp', s.openUp.plays], ['cleanUp', s.cleanUp.plays], ['growUp', s.growUp.plays], ...s.showUp.map((o): [string, string] => [o.id, o.plays])]
    for (const [b, ref] of said) if (!played(q, ref)) bad.push(`${s.id} ${b} plays "${ref}", which the map does not hold`)
  }
  for (const n of q.nodes) if (n.scene) {
    for (const said of [n.line || '', ...(n.lineIf || []).map(x => x.line)]) if (said.length > LINE_MAX) bad.push(`${n.id} says ${said.length} letters and a scene line holds ${LINE_MAX}`)
    const open = n.choices!.filter(c => !c.when?.vars || !Object.keys(c.when.vars).length).length
    if (n.beat === 'wakeUp' && open > CHOICES_MAX) bad.push(`${n.id} opens with ${open} choices and a scene opens with ${CHOICES_MAX} at most`)
  }
  // Pace: walk every road and count the scenes met since the player last did something with their hands.
  const byId = new Map(q.nodes.map(n => [n.id, n])), seen = new Set<string>(), long = new Set<string>()
  const walk = (id: string, talks: string[]) => {
    const n = byId.get(id); if (!n) return
    const hands = !n.line || !!n.farm, now = hands ? [] : n.scene && !talks.includes(n.scene) ? [...talks, n.scene] : talks, key = id + '|' + now.join()
    if (seen.has(key)) return
    seen.add(key)
    if (now.length > TALKS_IN_A_ROW) { long.add(n.scene!); return }
    for (const to of [n.to, ...(n.toIf || []).map(t => t.to), ...(n.choices || []).map(c => c.to)]) if (to) walk(to, now)
  }
  if (scenes.length) walk(q.start, [])
  for (const s of long) bad.push(`${s} is a third talk in a row with nothing to do between`)
  return bad
}
