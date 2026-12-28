/**
 * What a villager is trying to do to you. Wendell, 2026-12-28: "The NPCs are making emotional alchemy moves on the player.
 * They all have favored satisfied states and their conversation style is them trying to elicit that satisfied state out of
 * the player." He confirmed the six states on card villager-favored-states-q-1.
 *
 * His: the ruling, the six states, and that a villager may break the writing checker only in ways heard in lines he passed
 * (card villager-speech-checker-q-1). The session's design: that a player starts dissatisfied, the two turns, the caps.
 * Held by voices.json under each voice's `pull`. The moves are quest-grammar/move-table.json and nothing is added to them.
 */
import table from '../quest-grammar/move-table.json'
import { scanSentence } from '../live/copy-gate'
import { lineFaults, type Voice } from './voices'

export type Channel = 'fear' | 'sadness' | 'joy' | 'anger' | 'neutrality'
export type Charge = { channel: Channel; state: 'dissatisfied' | 'neutral' | 'satisfied' }
export type Turn = { move: string; line: string }
/** The player says something, the villager moves them, the player answers, the villager moves them again. */
export type Play = { holds: Channel; says: string; turns: [Turn, Turn]; answers: string }
export type Pull = {
  /** `name` is the table's word for the state, or one half of Wonder-Excitement, which two villagers share. */
  favors: { channel: Channel; name: string }
  notices: string; people: string
  funny: { how: string; knows: boolean }
  dodges: string
  /** Words that are this person's and nobody else's. Seasoning: used no more often than in the lines Wendell passed. */
  seasoning: string
  /** Shapes the writing checker refuses and this person may use. `proof` is a line Wendell passed that has the shape. */
  speech: { shape: string; proof: string }[]
  /** Empty until the villager is drafted. Once there is one play there is one for every channel. */
  plays: Play[]
  /** The lines round the moves. Only the player says whether it landed. */
  around?: { opens: string; declined: string; landed: string; missed: string }
}

const STATES = ['dissatisfied', 'neutral', 'satisfied']
/** Where a move leaves a player who holds `at`, or null when the table does not offer that move there. */
export function moved(id: string, at: Charge): Charge | null {
  const m = table.moves.find(x => x.id === id)
  if (!m || m.from !== at.channel) return null
  const state = (table.families as Record<string, { state: Record<string, string | null> }>)[m.family].state[at.state]
  return state ? { channel: m.to as Channel, state: state as Charge['state'] } : null
}
/** The moves that take a dissatisfied player to a villager's favored state in two turns. */
export function routes(holds: Channel, favors: Channel): string[][] {
  return table.moves.flatMap(a => { const mid = moved(a.id, { channel: holds, state: 'dissatisfied' }); return mid ? table.moves.flatMap(b => { const end = moved(b.id, mid); return end?.channel === favors && end.state === 'satisfied' ? [[a.id, b.id]] : [] }) : [] })
}

/** Saying somebody's feeling to their face, or naming the state they are being moved to. */
const TELLS = new RegExp(`\\b(you feel|you're feeling|you must be (sad|angry|scared|bored)|${table.channels.flatMap(c => c.satisfied_name.split('-')).join('|')}|frustrat\\w*|despair\\w*|anxi\\w*|apath\\w*)\\b`, 'i')
const PAY = /\b(you owe|disappointed|shame on|after all i|your loss|suit yourself)\b/i
const share = (n: number, of: number) => (of ? n / of : 0)

export function pullLines(p: Pull): [string, string][] {
  return [...p.plays.flatMap(x => x.turns.map((t, i): [string, string] => [`${x.holds}.${i + 1}`, t.line])), ...Object.entries(p.around || {})]
}

/** What is missing or wrong in how one villager works on a player. It cannot say whether a line is any good. */
export function checkPull(v: Omit<Voice, 'pull'> & { pull?: Pull }): string[] {
  const p = v.pull, n = v.name, bad: string[] = []
  if (!p?.favors) return [`${n} favors no satisfied state`]
  const home = table.channels.find(c => c.id === p.favors.channel)
  if (!home?.satisfied_name.split('-').concat(home.satisfied_name).includes(p.favors.name)) bad.push(`${p.favors.name} is not the satisfied state of ${p.favors.channel}`)
  for (const s of p.speech) {
    if (!v.passed.includes(s.proof)) bad.push(`${n} is let off "${s.shape}" by a line Wendell never passed`)
  }
  if (!p.plays.length) return bad
  for (const c of table.channels) if (p.plays.filter(x => x.holds === c.id).length !== 1) bad.push(`${n} needs one answer to a player who holds ${c.id}`)
  for (const x of p.plays) {
    let at: Charge | null = { channel: x.holds, state: 'dissatisfied' }
    for (const t of x.turns) {
      if (!table.moves.some(m => m.id === t.move)) { bad.push(`${x.holds}: "${t.line}" makes no move in the table`); at = null; break }
      const next: Charge | null = at && moved(t.move, at)
      if (!next) { bad.push(`${x.holds}: ${t.move} cannot start from ${at?.channel}`); at = null; break }
      at = next
    }
    if (at && (at.channel !== p.favors.channel || at.state !== 'satisfied')) bad.push(`${x.holds}: ${n} leaves the player in ${STATES.indexOf(at.state) < 2 ? at.state + ' ' : ''}${at.channel} and not in ${p.favors.name}`)
  }
  if (!p.around) bad.push(`${n} has no words for a player who turns them down`)
  else if (PAY.test(p.around.declined)) bad.push(`${n} makes a player pay for turning them down: "${p.around.declined}"`)
  const lines = pullLines(p).map(x => x[1])
  if (new Set(lines).size < lines.length) bad.push(`${n} says one line twice`)
  for (const l of lines) {
    bad.push(...lineFaults(v as Voice, l))
    if (TELLS.test(l)) bad.push(`${n} tells the player what they feel: "${l}"`)
    for (const h of scanSentence(l)) if (!p.speech.some(s => s.shape === h.label)) bad.push(`${n} has no leave to use "${h.label}": "${l}"`)
  }
  const cap = (what: string, has: (l: string) => boolean) => {
    const his = share(v.passed.filter(has).length, v.passed.length), mine = share(lines.filter(has).length, lines.length)
    if (mine > his) bad.push(`${n} leans on ${what}: ${lines.filter(has).length} of ${lines.length} lines, and ${v.passed.filter(has).length} of ${v.passed.length} that Wendell passed`)
  }
  cap('seasoning', l => new RegExp(p.seasoning, 'i').test(l))
  cap('shapes the checker refuses', l => scanSentence(l).length > 0)
  return bad
}
