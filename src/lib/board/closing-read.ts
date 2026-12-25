/**
 * @file The closing read (ticket cmy23kqlr0qto9o99wo1jjuz4): every finished move loop asks how it landed.
 * @description Wendell, 2026-12-24: "What you just called should be able to be called by every move loop that's
 * completed as part of our feedback loop. This will allow us to int vibeulons". One question row with proposed
 * answers, the agent's own read first, and the same words handed back to the chat that finished, so the question
 * never sits on the board alone. His answer is read back as a feeling and a strength an award can take.
 *
 * Pure: the row, the chat words and the reading of an answer. closing-read-db.ts does the writing.
 */
import { feelingOf } from './award'

export interface Read { landed: boolean; feeling: string | null; strength: number }
export interface Proposed { feeling?: unknown; strength?: unknown; why?: unknown }
export interface ClosingRow {
  kind: 'questions'; faces: string[]; q: string; detail: string; options: { v: string; label: string }[]
  eye: 'taste'; ontology: 'decision'; strand: string; pass: 'closing-read'
  closingRead: { ticket: string; reads: Record<string, Read> }
}

const one = (s: string, max: number) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }
const clamp = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(5, Math.max(0, Math.round(n))) : null)

/** The agent's own read, when it gave a real feeling and a strength; anything less is left out rather than guessed. */
function own(p?: Proposed): (Read & { why: string }) | null {
  const f = feelingOf(p?.feeling), n = clamp(p?.strength)
  if (!f || n === null) return null
  return { landed: n > 0, feeling: f.name, strength: n, why: typeof p?.why === 'string' ? one(p.why, 140) : '' }
}

const said = (r: Read) => (r.landed ? `${r.feeling} ${r.strength} of 5` : 'Not yet')

export function closingRow(ticket: string, title: string, summary: string, proposed?: Proposed): ClosingRow {
  const mine = own(proposed)
  const offered: (Read & { label: string })[] = [
    ...(mine ? [{ ...mine, label: `My read: ${said(mine)}${mine.why ? `, because ${mine.why}` : ''}` }] : []),
    ...[['Triumph', 3], ['Excitement', 3]].map(([feeling, strength]) =>
      ({ landed: true, feeling: String(feeling), strength: Number(strength), label: `It landed: ${feeling} ${strength} of 5` })),
    { landed: false, feeling: null, strength: 0, label: 'Not yet. I have not met it, or nothing moved (say why)' },
    { landed: true, feeling: 'Frustration', strength: 3, label: 'It is worse: Frustration 3 of 5' },
  ]
  const letters = 'ABCDE'
  return {
    kind: 'questions', faces: ['sage'], q: `How did "${one(title, 90)}" land?`,
    detail: `${one(summary, 600)}\n\nPick one, or say another feeling and a strength from 0 to 5, for example "Poignance 4".`,
    options: offered.map((o, i) => ({ v: letters[i], label: o.label })),
    eye: 'taste', ontology: 'decision', strand: `closing-read-${ticket}`, pass: 'closing-read',
    closingRead: { ticket, reads: Object.fromEntries(offered.map((o, i) => [letters[i], { landed: o.landed, feeling: o.feeling, strength: o.strength }])) },
  }
}

/** The words the finishing chat shows him: the question and its options. */
export function chatLines(row: ClosingRow, url: string): string {
  return [row.q, ...row.options.map(o => `${o.v}. ${o.label}`), `Or say a feeling and 0 to 5. Answer here or at ${url}`].join('\n')
}

/** His answer as a reading: a feeling and number in his note win over the option he pressed. */
export function readAnswer(row: unknown, answer: { choice?: unknown; steer?: unknown }): Read | null {
  const reads = (row as Partial<ClosingRow> | null)?.closingRead?.reads
  if (!reads) return null
  const note = typeof answer.steer === 'string' ? answer.steer : ''
  for (const m of note.matchAll(/\b([A-Za-z]+)\s*\+?\s*([0-5])\b/g)) {
    const f = feelingOf(m[1])
    if (f) return { landed: Number(m[2]) > 0, feeling: f.name, strength: Number(m[2]) }
  }
  return (typeof answer.choice === 'string' && reads[answer.choice]) || null
}
