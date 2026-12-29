/**
 * The contract for a resident who answers the player (Wendell, 2026-12-27: "We need a way to punch up dialogue and a
 * contract for how NPCs interface with players in dynamic ways"). A story asks for it by its schema, playable-quest-0.4.
 *
 * 1. Voice. Every person has one from voices.json, and every line they say alone is read against it: how long a sentence
 *    runs and the words they never use. It once asked for a habit word in most lines, and the writing filled up with them, so
 *    pull.ts now caps those words at what the lines Wendell passed carry.
 * 2. Answers. A meeting must change with the player in three places: how the person greets them, what the person says
 *    when a question is asked in a different order, and how they part from somebody who agreed or who walked off.
 * 3. Memory. A story names the other stories it `remembers`, and somebody must say something about each of them.
 *
 * What it cannot do is tell a good line from a dull one. scripts/punch-up.mjs puts each line beside the lines Wendell passed.
 * The three places and the numbers are the session's design, not his ruling.
 */
import type { Quest, Vars } from './runner'
import type { Life } from './life'
import type { Pull } from './pull'
import held from './voices.json'

export type Voice = { id: string; resident: string; name: string; personality: string; diction: string; wants: string; keepsBack: string; longest: number; never: string[]; records: string[]; passed: string[]; pull: Pull; life: Life }
export const VOICES = held.voices as unknown as Record<string, Voice>
export const DYNAMIC = 'playable-quest-0.4'
/** The answer that holds which question the player asked first, e.g. `gate.first` is `cleanUp`. */
export const firstKey = (scene: string) => `${scene}.first`
/** The answer that holds what a player did in another story, e.g. `was.grove` is `up`, `down`, `mended`, `around` or `done`. */
export const wasKey = (name: string) => `was.${name}`

type Spoken = { node: string; line: string; when?: Vars }
/** Every line one person says alone, with what makes them say it. */
export function linesOf(q: Quest, voice: string): Spoken[] {
  const here = new Set([...(q.polarity?.poles || []), ...(q.people || [])].filter(p => p.voice === voice).map(p => p.id))
  const scenes = new Set((q.scenes || []).filter(s => here.has(s.pole || s.person || '')).map(s => s.id))
  return q.nodes.filter(n => scenes.has(n.scene || n.answers || '') && n.line).flatMap(n => [{ node: n.id, line: n.line! }, ...(n.lineIf || []).map(x => ({ node: n.id, ...x }))])
}

const sentences = (l: string) => l.split(/(?<=[.!?]["”]?)\s+/)
/** What is wrong with one line in this voice, whatever the others say. */
export function lineFaults(v: Voice, line: string): string[] {
  return [
    ...sentences(line).filter(s => s.split(/\s+/).length > v.longest).map(s => `${v.name} runs ${s.split(/\s+/).length} words in one sentence and stops at ${v.longest}: "${s}"`),
    ...v.never.filter(x => line.toLowerCase().includes(x.toLowerCase())).map(x => `${v.name} never says "${x}": "${line}"`),
  ]
}

/** Where a written-out story breaks the contract. Older stories are not read. */
export function checkVoices(q: Quest): string[] {
  if (q.schema !== DYNAMIC) return []
  const bad: string[] = [], cast = [...(q.polarity?.poles || []), ...(q.people || [])]
  for (const p of cast) {
    const v = VOICES[p.voice || '']
    if (!v) { bad.push(`${p.id} has no voice`); continue }
    for (const s of linesOf(q, v.id)) bad.push(...lineFaults(v, s.line).map(f => `${s.node}: ${f}`))
  }
  const reads = (id: string) => (q.nodes.find(n => n.id === id)?.lineIf || []).flatMap(x => Object.keys(x.when))
  for (const s of (q.scenes || []).filter(x => x.kind === 'meet')) {
    if (!reads(s.id).length) bad.push(`${s.id} greets every player the same way`)
    const own = (k: string) => k.startsWith(s.id + '.')
    if (![`${s.id}.openUp`, `${s.id}.cleanUp`, `${s.id}.growUp`].some(b => reads(b).some(own))) bad.push(`${s.id} answers the same whatever was asked first`)
    if (s.leave && !reads(s.leave.to).includes(`${s.id}.showUp`)) bad.push(`${s.id} parts the same way from a player who agreed and one who walked off`)
  }
  const read = new Set(q.nodes.flatMap(n => [...(n.lineIf || []).flatMap(x => Object.keys(x.when)), ...(n.toIf || []).flatMap(x => Object.keys(x.when)), ...(n.choices || []).flatMap(c => [...Object.keys(c.when?.vars || {}), ...Object.keys(c.when?.unless || {})])]))
  for (const k of Object.keys(q.remembers || {})) if (!read.has(wasKey(k))) bad.push(`the story remembers ${k} and nobody speaks of it`)
  return bad
}
