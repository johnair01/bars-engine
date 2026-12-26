/**
 * The deed check: a story step may only ask for something a player can already do.
 *
 * Wendell, 2026-12-26: "The issue is you are pitching moves that aren't in the set of things a player can do they game and
 * you aren't building stories out of loops they CAN do." The first Grove had three such steps ("Measure between the roots",
 * "Water the oldest tree", "Build one small bench"). Each showed those words on a button, and the button only made the
 * figure kneel. The old check passed them, because it never read the words.
 *
 * The list of deeds is backend/app/contracts/player-deeds.json. The Pydantic contract reads the same file.
 * `says` holds the words a button may open with. `quest` is how a story asks for the deed (a farm act or a world verb), or null
 * when the quest player cannot run it yet. `kind` splits hands from talking and walking. Add a deed only after a player can do it.
 */
import registry from '../../../backend/app/contracts/player-deeds.json'
import type { Choice, Effect, Node, Quest } from './runner'

export type Deed = { id: string; kind: string; says: string[]; quest: string | null; place: string; uses: string[]; makes: string[]; source: string }
export const DEEDS = registry.deeds as Deed[]

const opens = (label: string, d: Deed) => d.says.some(s => label === s || label.startsWith(s + ' '))
/** The deed a button's words promise. */
export const promised = (label: string) => DEEDS.find(d => opens(label, d))
const verbs = (fx?: Effect[]) => (fx || []).flatMap(e => Object.keys(e))
/** A line a player says: a question, or something about themselves. */
const spoken = (label: string) => label.endsWith('?') || /^I(['’](ll|d|m))? /.test(label)

/** What is wrong with the words on one button, or undefined. `farm` and `fx` are what the button really does. */
function fault(label: string, farm: string | undefined, fx: string[]): string | undefined {
  const d = promised(label)
  if (!d) return `says "${label}", and no player can do that`
  if (d.kind !== 'hands') return farm ? `says "${label}" and does ${farm}` : undefined
  if (!d.quest) return `says "${label}", which a quest cannot run yet`
  return farm === d.quest || fx.includes(d.quest) ? undefined : `says "${label}" and nothing in the game does it`
}

/** Every step that asks for, or claims, something a player cannot do. Reads a quest whose scenes are written out as nodes. */
export function checkDeeds(q: Quest): string[] {
  const bad: string[] = [], say = (n: Node, why?: string) => { if (why) bad.push(`${n.id} ${why}`) }
  // The effects of a farm step's own choices count, because the button only opens the talk that performs them.
  const all = (n: Node) => [...verbs(n.do), ...(n.choices || []).flatMap(c => verbs(c.do))]
  const free = (n: Node, c: Choice) => spoken(c.label) || !!n.line?.trim().endsWith('?') || !!c.set?.seed && c.label === 'Take the seed'
  for (const n of q.nodes) {
    if (n.act && !n.end) say(n, fault(n.act, n.farm, all(n)))
    for (const c of n.choices || []) {
      if (c.farm) say(n, fault(c.label, c.farm, verbs(c.do)))
      // A story with scenes is held to its words on every choice. An answer to a question is the player's own.
      else if (q.scenes?.length && !free(n, c)) say(n, fault(c.label, n.farm && promised(c.label)?.quest === n.farm ? n.farm : undefined, verbs(c.do)))
      if (c.turn === 'up' && !c.farm) bad.push(`${n.id} opens the upward way with words alone`)
    }
    if (verbs(n.do).some(v => v === 'grove' || v === 'trail') && !n.farm) bad.push(`${n.id} changes the world and the player did nothing`)
  }
  const acts = new Set(q.nodes.flatMap(n => [n.farm, ...(n.choices || []).map(c => c.farm)]))
  if (acts.has('plant') && !acts.has('pick')) bad.push('a seed is planted and never harvested')
  if (acts.has('pick') && !acts.has('give')) bad.push('a harvest is picked and never used')
  return bad
}
