/**
 * Say which of several records of one decision holds (Quest 1, Grow Up, the Regent's capacity).
 *
 * The store can hold two entries for one settled card. On 2026-11-11 a bulk pass stamped old positions `logged`; the
 * stamp says the card left the board, and it is not a decision. So a stamp never outranks a decision, and between
 * decisions the newest holds. Two decisions that disagree with nothing to say which came later are `unsettled`:
 * nobody's answer is picked for them.
 */
export interface Entry { decision?: unknown; saved_at?: unknown; savedAt?: unknown; recorded?: unknown; [field: string]: unknown }
export type Held<T extends Entry> =
  | { state: 'holds'; entry: T; over: T[] }
  | { state: 'unsettled'; between: T[] }
  | { state: 'none' }

const words = (v: unknown) => (typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : '')
const said = (e: Entry) => words(e.decision).replace(/[.!]+$/, '')
export const isStamp = (e: Entry) => said(e) === 'logged'

/** Where, when and how an entry was kept, its status included. Every other field may be what the person said. */
const KEEPING = new Set(['decision', 'id', 'kind', 'label', 'savedAt', 'saved_at', 'recorded', 'record', 'pass', 'faces', 'status', 'via', 'by', 'carriedFrom', 'history'])
const told = (v: unknown) => (v === undefined || v === null || v === '' ? '' : typeof v === 'string' ? words(v) : JSON.stringify(v))
/** Two entries agree when the decision is the same and no field both of them fill says something else. */
const agree = (a: Entry, b: Entry) => said(a) === said(b)
  && Object.keys(a).every((f) => KEEPING.has(f) || !told(a[f]) || !told(b[f]) || told(a[f]) === told(b[f]))

/** When the decision was made, as the span it could fall in: a moment, or the whole day it was recorded. Null when no date reads. */
export function madeAt(e: Entry): [from: number, to: number] | null {
  for (const v of [e.saved_at, e.savedAt, e.recorded]) {
    if (typeof v === 'number' && v > 1e12) return [v, v]
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(v)) continue
    const t = Date.parse(v)
    if (!Number.isNaN(t)) return v.trim().length === 10 ? [t, t + 86_399_999] : [t, t]
  }
  return null
}

export function whichHolds<T extends Entry>(entries: T[]): Held<T> {
  const spoken = entries.filter(said)
  if (!spoken.length) return { state: 'none' }
  const decisions = spoken.filter((e) => !isStamp(e))
  const pool = decisions.length ? decisions : spoken
  // An entry is out only when another was surely made later. One with no date that reads is never surely earlier.
  const last = pool.filter((e) => { const at = madeAt(e); return !at || !pool.some((o) => { const other = madeAt(o); return other && other[0] > at[1] }) })
  if (last.some((a) => last.some((b) => !agree(a, b)))) return { state: 'unsettled', between: last }
  const entry = last.reduce((a, b) => ((madeAt(b)?.[1] ?? 0) > (madeAt(a)?.[1] ?? 0) ? b : a))
  return { state: 'holds', entry, over: spoken.filter((e) => e !== entry) }
}

/**
 * The one entry a page draws from. The page only needs to know whether a card is off the board, so where the decision was
 * to defer and a stamp then took the card off, the stamp stands; and where two answers disagree, the one stored last.
 */
export function drawnFrom<T extends Entry>(original: T | undefined, later: T | undefined): T {
  if (!original || !later) return (original ?? later) as T
  const held = whichHolds([original, later])
  if (held.state !== 'holds' || (said(held.entry) === 'deferred' && isStamp(later))) return later
  return held.entry
}
