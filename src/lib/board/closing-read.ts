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
import { MOVE_LABEL, type Move } from './move-rules'

export interface Read { landed: boolean; feeling: string | null; strength: number }
export interface Proposed { feeling?: unknown; strength?: unknown; why?: unknown }
/** The one logged move a card asks about: its record on the board, and which of the five it was. */
export interface AskedMove { docId: string; move: Move }
export interface ClosingRow {
  kind: 'questions'; cardKind: 'charge'; faces: string[]; q: string; detail: string; options: { v: string; label: string }[]
  eye: 'taste'; ontology: 'decision'; strand: string; pass: 'closing-read'
  links?: { to: string; kind: 'cites' }[]; supersedes?: string[]
  closingRead: { ticket: string; move?: string; reads: Record<string, Read> }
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

export function closingRow(ticket: string, title: string, summary: string, proposed?: Proposed, about?: AskedMove): ClosingRow {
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
    kind: 'questions', cardKind: 'charge', faces: ['sage'], q: about ? `How did the ${MOVE_LABEL[about.move]} on "${one(title, 90)}" land?` : `How did "${one(title, 90)}" land?`,
    detail: `${one(summary, 600)}\n\nSay each feeling and a strength from 0 to 5, for example "Triumph 4, Frustration 2".`,
    options: offered.map((o, i) => ({ v: letters[i], label: o.label })),
    eye: 'taste', ontology: 'decision', strand: `closing-read-${ticket}`, pass: 'closing-read',
    ...(about ? { links: [{ to: `record:${about.docId}`, kind: 'cites' as const }] } : {}),
    closingRead: { ticket, ...(about ? { move: about.docId } : {}), reads: Object.fromEntries(offered.map((o, i) => [letters[i], { landed: o.landed, feeling: o.feeling, strength: o.strength }])) },
  }
}

/** The words the finishing chat shows him: the question and its options. */
export function chatLines(row: ClosingRow, url: string): string {
  return [row.q, ...row.options.map(o => `${o.v}. ${o.label}`), `Or say every feeling you have and 0 to 5 for each, e.g. "Triumph 4, Frustration 2". The sliders are at ${url}`].join('\n')
}

/**
 * His answer as readings: every feeling and number in his note, each once, else the option he pressed. One charge card
 * can carry several (charge.ts). Words after "In his own words:" are kept as words and never read as charges.
 */
export function readAnswers(row: unknown, answer: { choice?: unknown; steer?: unknown; cardMove?: unknown }): Read[] {
  const reads = (row as Partial<ClosingRow> | null)?.closingRead?.reads ?? {}
  const whole = typeof answer.steer === 'string' ? answer.steer : ''
  const note = answer.cardMove === 'charge' ? whole.split('In his own words:')[0] : whole
  const found: Read[] = []
  // He writes it either way round: "Triumph 3" or "+3 triumph".
  const pairs = [...note.matchAll(/\b([A-Za-z]+)\s*\+?\s*([0-5])\b/g)].map(m => [m[1], m[2], m.index] as const)
    .concat([...note.matchAll(/(?<![\w.])\+?([0-5])\s+([A-Za-z]+)\b/g)].map(m => [m[2], m[1], m.index] as const))
  for (const [word, n] of pairs.sort((a, b) => a[2] - b[2])) {
    const f = feelingOf(word)
    if (f && !found.some(r => r.feeling === f.name)) found.push({ landed: Number(n) > 0, feeling: f.name, strength: Number(n) })
  }
  if (found.length) return found
  if (answer.cardMove === 'charge') return [{ landed: false, feeling: null, strength: 0 }]
  const pressed = typeof answer.choice === 'string' ? reads[answer.choice] : undefined
  return pressed ? [pressed] : []
}
